import asyncio
import unittest

from quarterclass.audio_bridge import AudioFrame, bridge_audio
from quarterclass.guests import MockTeacher, Turn
from quarterclass.turns import Segmenter


def frame(amplitude: int = 0) -> bytes:
    import struct
    return struct.pack("<480h", *([amplitude] * 480))


class SegmenterTests(unittest.TestCase):
    def test_sustained_voice_starts_and_silence_finishes_segment(self):
        segmenter = Segmenter()
        starts = 0
        result = None
        for _ in range(12):
            started, result = segmenter.feed(frame(1400))
            starts += int(started)
        self.assertEqual(starts, 1)
        self.assertIsNone(result)
        for _ in range(25):
            _, result = segmenter.feed(frame())
        self.assertIsNotNone(result)
        self.assertTrue(result.interrupted)
        self.assertGreater(len(result.pcm), 0)

    def test_rejects_wrong_frame_size(self):
        with self.assertRaises(ValueError):
            Segmenter().feed(b"\0\0")


class MockTeacherTests(unittest.IsolatedAsyncioTestCase):
    async def test_mock_is_deterministic_and_local(self):
        teacher = MockTeacher()
        answer = await teacher.respond(Turn("learner", "fractions"))
        self.assertEqual(answer, "Let's unpack this: fractions. What part should we look at first?")
        self.assertIn("short question", await teacher.respond(Turn("learner", " ")))
        await teacher.close()


class BridgeTests(unittest.IsolatedAsyncioTestCase):
    async def test_audio_flows_both_ways_and_cancellation_interrupts_provider(self):
        class Provider:
            def __init__(self):
                self.sent = []
                self.interrupted = False
            async def send_audio(self, item):
                self.sent.append(item)
            async def receive_audio(self):
                yield AudioFrame(b"reply", 24000)
                await asyncio.Event().wait()
            async def interrupt(self):
                self.interrupted = True

        async def source():
            yield AudioFrame(b"question", 16000)

        provider = Provider()
        received = []
        cancelled = asyncio.Event()
        async def sink(item):
            received.append(item)
            cancelled.set()

        await bridge_audio(source(), provider, sink, cancelled=cancelled)
        self.assertEqual(provider.sent, [AudioFrame(b"question", 16000)])
        self.assertEqual(received, [AudioFrame(b"reply", 24000)])
        self.assertTrue(provider.interrupted)


if __name__ == "__main__":
    unittest.main()
