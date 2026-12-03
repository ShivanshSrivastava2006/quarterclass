import asyncio
import unittest
from unittest.mock import patch

from quarterclass.audio_bridge import AudioFrame, bridge_audio
from quarterclass.guests import MockTeacher, Turn
from quarterclass.turns import Segmenter
from quarterclass.board_sync import BoardRoom, validate_item
from server import board_origin_allowed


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


class SharedBoardTests(unittest.IsolatedAsyncioTestCase):
    def test_board_schema_accepts_known_kinds_and_rejects_untrusted_markup(self):
        self.assertEqual(validate_item({"kind": "note", "text": "  Idea  ", "extra": "discarded"}), {"kind": "note", "text": "Idea"})
        self.assertEqual(validate_item({"kind": "equation", "expression": "x = 2"}), {"kind": "equation", "expression": "x = 2", "explanation": ""})
        self.assertIsNone(validate_item({"kind": "note", "text": "x" * 501}))
        self.assertIsNone(validate_item({"kind": "equation", "expression": "x = 2", "explanation": None}))
        self.assertIsNone(validate_item({"kind": "html", "text": "<img src=x>"}))
        self.assertIsNone(validate_item({"kind": "diagram", "title": "Bad", "nodes": [{"id": "a", "label": "A"}], "edges": [{"from": "a", "to": "missing"}]}))

    async def test_broadcast_fans_out_and_drops_closed_connections(self):
        class Client:
            def __init__(self, fail=False): self.messages, self.fail = [], fail
            async def send_json(self, message):
                if self.fail: raise ConnectionError("closed")
                self.messages.append(message)

        room, first, second = BoardRoom(), Client(), Client(fail=True)
        room.clients.update({first, second})
        await room.broadcast({"type": "presence", "count": 1})
        self.assertEqual(first.messages, [{"type": "presence", "count": 1}])
        self.assertEqual(room.clients, {first})

    def test_board_origin_defaults_to_loopback_and_supports_exact_allowlist(self):
        with patch.dict("os.environ", {"BOARD_ALLOWED_ORIGINS": ""}):
            self.assertTrue(board_origin_allowed("http://localhost:8000"))
            self.assertFalse(board_origin_allowed("https://class.example"))
        with patch.dict("os.environ", {"BOARD_ALLOWED_ORIGINS": "https://class.example"}):
            self.assertTrue(board_origin_allowed("https://class.example"))
            self.assertFalse(board_origin_allowed("https://other.example"))


if __name__ == "__main__":
    unittest.main()
