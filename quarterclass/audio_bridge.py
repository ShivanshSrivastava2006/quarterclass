"""Provider-neutral audio frame bridge with explicit cancellation and backpressure."""
from __future__ import annotations

import asyncio
from collections.abc import AsyncIterable, Awaitable, Callable
from dataclasses import dataclass


@dataclass(frozen=True)
class AudioFrame:
    pcm_s16le: bytes
    sample_rate: int
    channels: int = 1


class LiveAudioProvider:
    """Adapter contract: implementations stream audio and expose interruption."""

    async def send_audio(self, frame: AudioFrame) -> None:
        raise NotImplementedError

    def receive_audio(self) -> AsyncIterable[AudioFrame]:
        raise NotImplementedError

    async def interrupt(self) -> None:
        raise NotImplementedError


async def bridge_audio(source: AsyncIterable[AudioFrame], provider: LiveAudioProvider,
                       sink: Callable[[AudioFrame], Awaitable[None]], *,
                       cancelled: asyncio.Event, queue_limit: int = 8) -> None:
    """Forward both directions with bounded queues; cancellation closes both pumps."""
    if queue_limit < 1:
        raise ValueError("queue_limit must be positive")
    outgoing: asyncio.Queue[AudioFrame | None] = asyncio.Queue(queue_limit)

    async def capture() -> None:
        async for frame in source:
            await outgoing.put(frame)
        await outgoing.put(None)

    async def send() -> None:
        while (frame := await outgoing.get()) is not None:
            if cancelled.is_set():
                break
            await provider.send_audio(frame)

    async def play() -> None:
        async for frame in provider.receive_audio():
            if cancelled.is_set():
                break
            await sink(frame)

    pumps = {asyncio.create_task(capture()), asyncio.create_task(send()),
             asyncio.create_task(play())}
    cancel_task = asyncio.create_task(cancelled.wait())
    try:
        while pumps and not cancelled.is_set():
            done, _ = await asyncio.wait(pumps | {cancel_task}, return_when=asyncio.FIRST_COMPLETED)
            if cancel_task in done:
                break
            for task in done:
                pumps.discard(task)
                error = task.exception() if not task.cancelled() else None
                if error:
                    raise error
        if cancelled.is_set():
            await provider.interrupt()
    finally:
        for task in pumps | {cancel_task}:
            if not task.done():
                task.cancel()
        await asyncio.gather(*pumps, cancel_task, return_exceptions=True)
