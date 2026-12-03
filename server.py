"""Local-first Quarterclass room with an ephemeral mock teacher."""
from __future__ import annotations

import asyncio
import os
from pathlib import Path

from aiohttp import WSMsgType, web

from quarterclass.guests import MockTeacher, Turn

ROOT = Path(__file__).resolve().parent
MAX_MESSAGE = 4096


async def index(_: web.Request) -> web.FileResponse:
    return web.FileResponse(ROOT / "static" / "index.html")


async def assets(request: web.Request) -> web.FileResponse:
    name = request.match_info["name"]
    if name not in {"app.js", "styles.css", "board.js"}:
        raise web.HTTPNotFound()
    return web.FileResponse(ROOT / "static" / name)


async def room(request: web.Request) -> web.WebSocketResponse:
    ws = web.WebSocketResponse(max_msg_size=MAX_MESSAGE, heartbeat=20)
    await ws.prepare(request)
    teacher = MockTeacher()
    await ws.send_json({"type": "ready", "mode": "mock"})
    try:
        async for message in ws:
            if message.type == WSMsgType.TEXT:
                if len(message.data) > MAX_MESSAGE:
                    await ws.close(code=1009, message=b"Message too large")
                    break
                try:
                    payload = message.json()
                except ValueError:
                    await ws.send_json({"type": "error", "message": "Invalid message."})
                    continue
                kind = payload.get("type") if isinstance(payload, dict) else None
                if kind == "ask" and isinstance(payload.get("text"), str):
                    text = payload["text"].strip()
                    if len(text) > 1000:
                        await ws.send_json({"type": "error", "message": "Keep questions under 1,000 characters."})
                        continue
                    answer = await teacher.respond(Turn(speaker="learner", text=text))
                    await ws.send_json({"type": "answer", "text": answer})
                elif kind == "leave":
                    break
                else:
                    await ws.send_json({"type": "error", "message": "Unsupported room message."})
            elif message.type in (WSMsgType.ERROR, WSMsgType.CLOSE):
                break
    finally:
        await teacher.close()
    return ws


def create_app() -> web.Application:
    app = web.Application(client_max_size=MAX_MESSAGE)
    app.router.add_get("/", index)
    app.router.add_get("/static/{name}", assets)
    app.router.add_get("/room", room)
    return app


def main() -> None:
    env_file = ROOT / ".env"
    if env_file.is_file():
        for line in env_file.read_text(encoding="utf-8").splitlines():
            key, separator, value = line.partition("=")
            key = key.strip()
            if separator and key in {"HOST", "PORT", "TEACHER_MODE"} and key not in os.environ:
                os.environ[key] = value.strip().strip("\"'")
    host = os.getenv("HOST", "127.0.0.1")
    port = int(os.getenv("PORT", "8780"))
    if os.getenv("TEACHER_MODE", "mock") != "mock":
        raise SystemExit("Only TEACHER_MODE=mock is available in this first public extraction.")
    web.run_app(create_app(), host=host, port=port, print=None)


if __name__ == "__main__":
    main()
