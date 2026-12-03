import unittest

from aiohttp.test_utils import TestClient, TestServer

from server import create_app


class RoomSocketTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.client = TestClient(TestServer(create_app()))
        await self.client.start_server()

    async def asyncTearDown(self):
        await self.client.close()

    async def test_home_page_and_local_mock_room(self):
        response = await self.client.get("/")
        self.assertEqual(response.status, 200)
        self.assertIn("Quarterclass", await response.text())
        async with self.client.ws_connect("/room") as ws:
            self.assertEqual(await ws.receive_json(), {"type": "ready", "mode": "mock"})
            await ws.send_json({"type": "ask", "text": "fractions"})
            self.assertEqual(await ws.receive_json(), {
                "type": "answer",
                "text": "Let's unpack this: fractions. What part should we look at first?",
            })
            await ws.send_json({"type": "leave"})

    async def test_shared_board_broadcast_validates_items_and_clears(self):
        async with self.client.ws_connect("/board") as first, self.client.ws_connect("/board") as second:
            await first.send_json({"type": "join", "room": "quarterclassroomcode"})
            self.assertEqual(await first.receive_json(), {"type": "snapshot", "items": []})
            await second.send_json({"type": "join", "room": "quarterclassroomcode"})
            self.assertEqual(await second.receive_json(), {"type": "snapshot", "items": []})
            self.assertEqual(await first.receive_json(), {"type": "presence", "count": 2})
            await first.send_json({"type": "add", "speaker": "Teacher", "item": {"kind": "equation", "expression": "x + 2 = 5"}})
            added = await first.receive_json()
            self.assertEqual(added["type"], "add")
            self.assertEqual(added["card"]["item"], {"kind": "equation", "expression": "x + 2 = 5", "explanation": ""})
            self.assertEqual(await second.receive_json(), added)
            await second.send_json({"type": "add", "speaker": "bad", "item": {"kind": "html", "text": "<script>"}})
            self.assertEqual((await second.receive_json())["type"], "error")
            await second.send_json({"type": "clear"})
            self.assertEqual(await first.receive_json(), {"type": "clear"})
            self.assertEqual(await second.receive_json(), {"type": "clear"})

    async def test_shared_board_rejects_unconfigured_remote_origin(self):
        response = await self.client.get("/board", headers={"Origin": "https://not-allowed.example"})
        self.assertEqual(response.status, 403)

    async def test_shared_board_rejects_short_room_code(self):
        async with self.client.ws_connect("/board") as ws:
            await ws.send_json({"type": "join", "room": "too-short"})
            self.assertIn("16–48", (await ws.receive_json())["message"])


if __name__ == "__main__":
    unittest.main()
