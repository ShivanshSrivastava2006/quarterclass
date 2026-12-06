"""Local-first Quarterclass room with an ephemeral mock teacher."""
from __future__ import annotations

import logging
import os
import re
from pathlib import Path
from urllib.parse import urlsplit

from aiohttp import WSMsgType, web

from quarterclass.guests import MockTeacher, Turn
from quarterclass.board_sync import BoardRoom, validate_item

ROOT = Path(__file__).resolve().parent
MAX_MESSAGE = 4096
MAX_BOARD_MESSAGE = 48 * 1024
BOARD_LOG = logging.getLogger("quarterclass.board")
ROOM_CODE = re.compile(r"^[A-Za-z0-9_-]{16,48}$")
BOARD_ROOMS = web.AppKey("board_rooms", dict)


def board_origin_allowed(origin: str | None) -> bool:
    if not origin:
        return True  # Non-browser clients may omit Origin; room code remains required.
    configured = {item.strip().rstrip("/") for item in os.getenv("BOARD_ALLOWED_ORIGINS", "").split(",") if item.strip()}
    if origin.rstrip("/") in configured:
        return True
    try:
        parsed = urlsplit(origin)
    except ValueError:
        return False
    return parsed.scheme in {"http", "https"} and parsed.hostname in {"localhost", "127.0.0.1", "::1"}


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


async def board_sync(request: web.Request) -> web.WebSocketResponse:
    """Ephemeral, in-memory board rooms. Room codes are shared by participants."""
    if not board_origin_allowed(request.headers.get("Origin")):
        raise web.HTTPForbidden(text="This browser origin is not allowed for the board server.")
    ws = web.WebSocketResponse(max_msg_size=MAX_BOARD_MESSAGE, heartbeat=20)
    await ws.prepare(request)
    room_code = None
    board_room = None
    board_rooms: dict[str, BoardRoom] = request.app[BOARD_ROOMS]

    async def reject(reason: str, message: str) -> None:
        BOARD_LOG.warning("Board request rejected (%s)", reason)
        await ws.send_json({"type": "error", "message": message})

    try:
        async for message in ws:
            if message.type != WSMsgType.TEXT:
                if message.type in (WSMsgType.ERROR, WSMsgType.CLOSE):
                    break
                continue
            try:
                payload = message.json()
            except ValueError:
                await reject("invalid message", "Invalid board message.")
                continue
            if not isinstance(payload, dict):
                await reject("invalid message", "Invalid board message.")
                continue
            kind = payload.get("type")
            if kind == "join":
                code = payload.get("room")
                if board_room is not None or not isinstance(code, str) or not ROOM_CODE.fullmatch(code):
                    await reject("invalid join", "Use a room code with 16–48 letters, numbers, _ or -.")
                    continue
                while True:
                    candidate = board_rooms.setdefault(code, BoardRoom())
                    async with candidate.lock:
                        if board_rooms.get(code) is not candidate:
                            continue
                        if len(candidate.clients) >= 24:
                            await reject("connection limit", "This board already has 24 connections.")
                            break
                        room_code, board_room = code, candidate
                        await ws.send_json({"type": "snapshot", "items": board_room.items})
                        board_room.clients.add(ws)
                        await board_room.broadcast({"type": "presence", "count": len(board_room.clients)}, exclude=ws)
                        break
                continue
            if board_room is None:
                await reject("room required", "Join a board room first.")
                continue
            async with board_room.lock:
                if kind == "add":
                    item = validate_item(payload.get("item"))
                    if item is None:
                        await reject("invalid item", "That board item is not supported.")
                        continue
                    if len(board_room.items) >= 100:
                        await reject("item limit", "This board has reached its 100-item limit. Clear it to continue.")
                        continue
                    speaker = payload.get("speaker", "Class")
                    if not isinstance(speaker, str) or len(speaker) > 32:
                        speaker = "Class"
                    card = {"id": board_room.next_id, "speaker": speaker, "item": item}
                    board_room.next_id += 1
                    board_room.items.append(card)
                    await board_room.broadcast({"type": "add", "card": card})
                elif kind == "highlight":
                    update = board_room.highlight(payload.get("cardId"), payload.get("nodeIds"))
                    if update is None:
                        await reject("invalid highlight", "Highlight an existing diagram using its node IDs.")
                        continue
                    await board_room.broadcast(update)
                elif kind == "clear":
                    board_room.items.clear()
                    await board_room.broadcast({"type": "clear"})
                else:
                    await reject("unsupported operation", "Unsupported board message.")
    finally:
        if board_room is not None:
            async with board_room.lock:
                board_room.clients.discard(ws)
                if board_room.clients:
                    await board_room.broadcast({"type": "presence", "count": len(board_room.clients)})
                if not board_room.clients and board_rooms.get(room_code) is board_room:
                    del board_rooms[room_code]
    return ws


def create_app() -> web.Application:
    app = web.Application(client_max_size=MAX_MESSAGE)
    app[BOARD_ROOMS] = {}
    app.router.add_get("/", index)
    app.router.add_get("/static/{name}", assets)
    app.router.add_get("/room", room)
    app.router.add_get("/board", board_sync)
    return app


def main() -> None:
    env_file = ROOT / ".env"
    if env_file.is_file():
        for line in env_file.read_text(encoding="utf-8").splitlines():
            key, separator, value = line.partition("=")
            key = key.strip()
            if separator and key in {"HOST", "PORT", "TEACHER_MODE", "BOARD_ALLOWED_ORIGINS"} and key not in os.environ:
                os.environ[key] = value.strip().strip("\"'")
    host = os.getenv("HOST", "127.0.0.1")
    port = int(os.getenv("PORT", "8780"))
    if os.getenv("TEACHER_MODE", "mock") != "mock":
        raise SystemExit("Only TEACHER_MODE=mock is available in this first public extraction.")
    web.run_app(create_app(), host=host, port=port, print=None)


if __name__ == "__main__":
    main()
