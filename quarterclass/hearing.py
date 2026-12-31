"""Hearing: Nemotron on the laptop, in its own program, and a backup recogniser that gets the whole sound when that fails.

ears = Nemotron(); turn = Turn(ears, accept, backup); turn.feed(pcm16_16khz) ...; text = turn.finish().result()"""
import json
import os
import struct
import subprocess
import sys
import threading
import time
from concurrent.futures import Future
from pathlib import Path

HOME = Path(os.environ.get('QUARTERCLASS_HEARING', Path.home() / '.local/share/quarterclass/hearing'))
RATE = 16000
LATE_S = 1.5  # after the last sound, beyond what is still unread
SETTLED_S = .25  # the words have not changed for this long: perhaps that was all


class Nemotron:
    def __init__(self):
        self.lock, self.proc, self.ready, self.turns, self.number, self.failed = threading.Lock(), None, threading.Event(), {}, 0, 0
        self.start()

    def start(self):
        python = HOME / 'env/bin/python'
        if python.exists():
            self.proc = subprocess.Popen([str(python), '-u', __file__], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
            threading.Thread(target=self._read, args=(self.proc,), daemon=True, name='nemotron').start()

    def usable(self):
        return self.ready.is_set() and self.proc.poll() is None

    def _read(self, proc):
        for line in proc.stdout:
            event = json.loads(line)
            if 'ready' in event:
                self.ready.set()
                print('Nemotron ready', flush=True)
            elif turn := self.turns.get(event['id']):
                turn.heard(event['text'], event['done'])
        self.ready.clear()
        for turn in list(self.turns.values()):
            turn.failed()
        self.failed += 1
        if proc is self.proc and self.failed < 3:
            self.start()

    def write(self, number, data):
        with self.lock:
            self.proc.stdin.write(struct.pack('<II', number, len(data)) + data)
            self.proc.stdin.flush()

    def close(self):
        self.failed = 9
        if self.proc and self.proc.poll() is None:
            self.proc.kill()
            self.proc.wait(2)


class Turn:
    """What was said in one turn. feed() and finish() never wait.

    accept(text) -> the text, or '' to refuse it. backup() -> an object with feed() and finish(), or None.
    settled(text) is called when the words stop changing: a chance to start on the answer early."""

    def __init__(self, ears, accept, backup, settled=None):
        self.result = Future()
        self.result.by = 'nemotron'
        self.accept, self.backup, self.settled = accept, backup, settled
        self.sound, self.interim, self.over, self.moved = [], '', threading.Event(), False
        self.timer = self.watch = None
        self.ended = time.monotonic()
        self.owner = ears
        self.lock = threading.Lock()
        self.owner.number += 1
        self.number = self.owner.number
        self.owner.turns[self.number] = self

    def so_far(self):
        return self.interim

    def feed(self, data):
        self.sound.append(data)
        if not self.moved:
            try:
                self.owner.write(self.number, data)
            except (OSError, ValueError):
                self.failed()

    def heard(self, text, done):
        if done:
            text = self.accept(text)
            if text:
                self._set(text)
            else:
                self.failed()
        elif text != self.interim:
            self.interim = text
            if self.timer:
                self.timer.cancel()
            if self.settled:
                self.timer = threading.Timer(SETTLED_S, self._settled, (text,))
                self.timer.daemon = True
                self.timer.start()

    def _settled(self, text):
        try:
            if not self.result.done():
                self.settled(text)
        except Exception as exc:
            print('Early answer:', type(exc).__name__, str(exc)[:80], flush=True)

    def finish(self):
        self.over.set()
        self.ended = time.monotonic()
        if not self.moved:
            try:
                self.owner.write(self.number, b'')
                self.watch = threading.Timer(LATE_S, self.failed)
                self.watch.daemon = True
                self.watch.start()
            except (OSError, ValueError):
                self.failed()
        return self.result

    def failed(self):
        """The backup gets the whole sound, once."""
        with self.lock:
            if self.moved or self.result.done():
                return
            self.moved = True
        threading.Thread(target=self._backup, daemon=True, name='hearing-backup').start()

    def _backup(self):
        text = None
        try:
            self.over.wait(125)
            print('Hearing: Nemotron gave nothing, asking the backup', flush=True)
            self.result.by = 'backup'
            if turn := self.backup():
                for data in list(self.sound):
                    turn.feed(data)
                text = turn.finish().result(8)
        except BaseException as exc:  # a cancelled result is one too
            print('Hearing backup:', type(exc).__name__, flush=True)
        self._set(text or '')

    def _set(self, text):
        with self.lock:
            if not self.result.done():
                print(f'Hearing: {self.result.by}, {time.monotonic() - self.ended:.2f}s after the last sound', flush=True)
                self.result.set_result(text)
        self.owner.turns.pop(self.number, None)
        for timer in (self.timer, self.watch):
            if timer:
                timer.cancel()


def serve():
    import numpy as np
    import sherpa_onnx
    model = next((HOME / 'model').glob('*160ms*/'))
    find = lambda name: str(next(model.glob(name + '*.onnx')))
    ears = sherpa_onnx.OnlineRecognizer.from_transducer(tokens=str(model / 'tokens.txt'), encoder=find('encoder'), decoder=find('decoder'),
                                                        joiner=find('joiner'), num_threads=3, model_type='', decoding_method='greedy_search')
    streams, last = {}, {}

    def tell(**event):
        sys.stdout.write(json.dumps(event) + '\n')
        sys.stdout.flush()

    def read(stream):
        while ears.is_ready(stream):
            ears.decode_stream(stream)
        return ears.get_result(stream).strip()
    warm = ears.create_stream()
    warm.accept_waveform(RATE, np.zeros(RATE, np.float32))
    read(warm)
    tell(ready=True)
    source = sys.stdin.buffer
    while len(head := source.read(8)) == 8:
        number, size = struct.unpack('<II', head)
        if number not in streams:
            streams.clear()  # one person speaks at a time; a sentence nobody finished is forgotten
            streams[number], last[number] = ears.create_stream(), ''
        stream = streams[number]
        if size:
            stream.accept_waveform(RATE, np.frombuffer(source.read(size), '<i2').astype(np.float32) / 32768)
            text = read(stream)
            if text != last[number]:
                last[number] = text
                tell(id=number, text=text, done=False)
        else:
            stream.accept_waveform(RATE, np.zeros(int(.35 * RATE), np.float32))
            stream.input_finished()
            tell(id=number, text=read(stream), done=True)
            streams.pop(number)
            last.pop(number)


if __name__ == '__main__':
    serve()
