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

    def test_board_matrices_accept_only_bounded_square_integer_inputs(self):
        matrix = [[1, 2], [3.0, -4]]
        self.assertEqual(
            validate_item({"kind": "determinant", "matrix": matrix, "result": 0}),
            {"kind": "determinant", "matrix": [[1, 2], [3, -4]]},
        )
        for invalid in ([], [[1, 2]], [[True]], [[1.5]], [[1000]], [["1"]], [[float("nan")]], [None]):
            with self.subTest(matrix=invalid):
                self.assertIsNone(validate_item({"kind": "determinant", "matrix": invalid}))
        self.assertIsNone(validate_item({"kind": "determinant", "matrix": [[0] * 6] * 6}))

    def test_board_limits_diagram_and_step_cards_to_seven_boxes(self):
        nodes = [{"id": f"example-diagram-stage-{i}-node", "label": "Stage"} for i in range(8)]
        steps = [{"title": "Stage", "detail": "Details"} for _ in nodes]
        self.assertIsNotNone(validate_item({"kind": "steps", "title": "Sequence", "steps": steps[:7]}))
        self.assertIsNone(validate_item({"kind": "steps", "title": "Sequence", "steps": steps}))
        diagram = {"kind": "diagram", "title": "Flow", "nodes": nodes, "edges": []}
        self.assertIsNone(validate_item(diagram))
        diagram["nodes"] = nodes[:7]
        diagram["edges"] = [{"from": nodes[0]["id"], "to": nodes[1]["id"]}]
        cleaned = validate_item(diagram)
        self.assertEqual(cleaned["edges"][0]["label"], "")
        self.assertEqual(validate_item(cleaned), cleaned)
        equation = validate_item({"kind": "equation", "expression": "x = 2"})
        self.assertEqual(validate_item(equation), equation)

    def test_board_highlight_updates_only_the_target_diagram_and_is_additive(self):
        first = "flow-example-branch-left-node-12"
        second = "flow-example-branch-right-node-13"
        item = validate_item({
            "kind": "diagram", "title": "Flow",
            "nodes": [{"id": first, "label": "Start"}, {"id": second, "label": "Finish"}],
            "edges": [],
        })
        room = BoardRoom(items=[
            {"id": 1, "item": item},
            {"id": 2, "item": item},
            {"id": 3, "item": {"kind": "note", "text": "Summary"}},
        ])
        for card_id, ids in ((True, [first]), (3, [first]), (4, [first]), (1, []), (1, [first, "missing"])):
            self.assertIsNone(room.highlight(card_id, ids))
        self.assertNotIn("highlighted", room.items[0])
        self.assertEqual(room.highlight(1, [first, first]), {
            "type": "highlight", "cardId": 1, "nodeIds": [first],
        })
        room.highlight(1, [second])
        self.assertEqual(room.items[0]["highlighted"], [first, second])
        self.assertNotIn("highlighted", room.items[1])
        self.assertNotIn("highlighted", item)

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
