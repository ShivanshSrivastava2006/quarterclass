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


if __name__ == "__main__":
    unittest.main()
