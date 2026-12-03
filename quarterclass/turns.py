"""Dependency-free PCM16 voice activity segmentation for 30 ms mono frames."""
from __future__ import annotations

from dataclasses import dataclass
import math
import struct


@dataclass(frozen=True)
class Segment:
    pcm: bytes
    interrupted: bool


class Segmenter:
    """Energy segmenter with adaptive noise floor, pre-roll, and interruption onset.

    Feed mono signed 16-bit PCM frames. The caller should resample to 16 kHz;
    at that rate each 30 ms frame contains 480 samples.
    """

    def __init__(self, *, sample_rate: int = 16000, frame_ms: int = 30,
                 end_ms: int = 750, start_ms: int = 360, min_ms: int = 240,
                 max_seconds: int = 25) -> None:
        self.sample_rate = sample_rate
        self.frame_bytes = sample_rate * frame_ms // 1000 * 2
        self.frame_ms = frame_ms
        self.end_frames = max(1, end_ms // frame_ms)
        self.start_frames = max(1, start_ms // frame_ms)
        self.min_frames = max(1, min_ms // frame_ms)
        self.max_frames = max(1, max_seconds * 1000 // frame_ms)
        self.noise = 60.0
        self._pre: list[bytes] = []
        self._frames: list[bytes] = []
        self._quiet = 0
        self._loud = 0
        self._talking = False
        self._interrupted = False

    def _rms(self, frame: bytes) -> float:
        samples = struct.unpack(f"<{len(frame) // 2}h", frame)
        return math.sqrt(sum(sample * sample for sample in samples) / max(1, len(samples)))

    def _finish(self) -> Segment | None:
        if self._loud < self.min_frames and not self._interrupted:
            self._reset()
            return None
        result = Segment(b"".join(self._frames), self._interrupted)
        self._reset()
        return result

    def _reset(self) -> None:
        self._frames = []
        self._quiet = self._loud = 0
        self._talking = self._interrupted = False

    def feed(self, frame: bytes) -> tuple[bool, Segment | None]:
        """Return (interruption_started, completed_segment)."""
        if len(frame) != self.frame_bytes:
            raise ValueError(f"expected {self.frame_bytes} bytes per PCM frame")
        rms = self._rms(frame)
        threshold = max(250.0, self.noise * 3)
        loud = rms > threshold
        interrupted = False
        if not self._talking:
            self._pre = (self._pre + [frame])[-8:]
            if loud:
                self._talking = True
                self._frames = list(self._pre)
                self._loud = 1
                self._quiet = 0
            else:
                self.noise = self.noise * 0.95 + rms * 0.05
            return False, None

        self._frames.append(frame)
        self._loud += int(loud)
        self._quiet = 0 if loud else self._quiet + 1
        if not self._interrupted and self._loud >= self.start_frames:
            self._interrupted = interrupted = True
        if self._quiet >= self.end_frames or len(self._frames) >= self.max_frames:
            return interrupted, self._finish()
        return interrupted, None
