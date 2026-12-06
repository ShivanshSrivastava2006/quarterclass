"""Small, bounded board schema and ephemeral room fan-out."""
from __future__ import annotations

import asyncio
from dataclasses import dataclass, field
from typing import Any

MAX_BOXES = 7
MAX_NODE_ID = 64
MAX_MATRIX_SIZE = 5
MAX_MATRIX_ENTRY = 999


def _text(value: Any, maximum: int) -> str | None:
    if not isinstance(value, str):
        return None
    cleaned = value.strip()
    return cleaned if cleaned and len(cleaned) <= maximum else None


def _optional_text(value: Any, maximum: int) -> str | None:
    return "" if value == "" else _text(value, maximum)


def _matrix(value: Any) -> list[list[int]] | None:
    if not isinstance(value, list) or not 1 <= len(value) <= MAX_MATRIX_SIZE:
        return None
    for row in value:
        if not isinstance(row, list) or len(row) != len(value):
            return None
        for entry in row:
            if type(entry) not in (int, float) or not -MAX_MATRIX_ENTRY <= entry <= MAX_MATRIX_ENTRY or int(entry) != entry:
                return None
    return [[int(entry) for entry in row] for row in value]


def _node_ids(value: Any) -> list[str] | None:
    if not isinstance(value, list) or not 1 <= len(value) <= MAX_BOXES:
        return None
    ids = [_text(node_id, MAX_NODE_ID) for node_id in value]
    if any(node_id is None for node_id in ids):
        return None
    return list(dict.fromkeys(ids))


def validate_item(value: Any) -> dict[str, Any] | None:
    if not isinstance(value, dict):
        return None
    kind = value.get("kind")
    if kind == "note":
        text = _text(value.get("text"), 500)
        return {"kind": kind, "text": text} if text else None
    if kind == "equation":
        expression = _text(value.get("expression"), 240)
        explanation = _optional_text(value.get("explanation", ""), 300)
        if expression and explanation is not None:
            return {"kind": kind, "expression": expression, "explanation": explanation}
        return None
    if kind == "determinant":
        matrix = _matrix(value.get("matrix"))
        return {"kind": kind, "matrix": matrix} if matrix else None
    if kind == "steps":
        title = _text(value.get("title"), 100)
        steps = value.get("steps")
        if not title or not isinstance(steps, list) or not 1 <= len(steps) <= MAX_BOXES:
            return None
        clean_steps = []
        for step in steps:
            if not isinstance(step, dict):
                return None
            step_title = _text(step.get("title"), 80)
            detail = _text(step.get("detail"), 240)
            if not step_title or not detail:
                return None
            clean_steps.append({"title": step_title, "detail": detail})
        return {"kind": kind, "title": title, "steps": clean_steps}
    if kind == "diagram":
        title = _text(value.get("title"), 100)
        nodes, edges = value.get("nodes"), value.get("edges")
        if not title or not isinstance(nodes, list) or not 1 <= len(nodes) <= MAX_BOXES or not isinstance(edges, list) or len(edges) > 12:
            return None
        clean_nodes = []
        for node in nodes:
            if not isinstance(node, dict):
                return None
            node_id, label = _text(node.get("id"), MAX_NODE_ID), _text(node.get("label"), 80)
            if not node_id or not label:
                return None
            clean_nodes.append({"id": node_id, "label": label})
        ids = {node["id"] for node in clean_nodes}
        if len(ids) != len(clean_nodes):
            return None
        clean_edges = []
        for edge in edges:
            if not isinstance(edge, dict):
                return None
            source, target = _text(edge.get("from"), MAX_NODE_ID), _text(edge.get("to"), MAX_NODE_ID)
            label = _optional_text(edge.get("label", ""), 60)
            if source not in ids or target not in ids or label is None:
                return None
            clean_edges.append({"from": source, "to": target, "label": label})
        return {"kind": kind, "title": title, "nodes": clean_nodes, "edges": clean_edges}
    return None


@dataclass
class BoardRoom:
    items: list[dict[str, Any]] = field(default_factory=list)
    clients: set[Any] = field(default_factory=set)
    next_id: int = 1
    lock: asyncio.Lock = field(default_factory=asyncio.Lock)

    def highlight(self, card_id: Any, raw_ids: Any) -> dict[str, Any] | None:
        ids = _node_ids(raw_ids)
        if type(card_id) is not int or not ids:
            return None
        card = next((card for card in self.items if card["id"] == card_id), None)
        if card is None or card["item"]["kind"] != "diagram":
            return None
        available = {node["id"] for node in card["item"]["nodes"]}
        if not available.issuperset(ids):
            return None
        card["highlighted"] = list(dict.fromkeys([*card.get("highlighted", []), *ids]))
        return {"type": "highlight", "cardId": card_id, "nodeIds": ids}

    async def broadcast(self, message: dict[str, Any], *, exclude: Any = None) -> None:
        stale = []
        for client in tuple(self.clients):
            if client is exclude:
                continue
            try:
                await client.send_json(message)
            except (ConnectionError, RuntimeError):
                stale.append(client)
        for client in stale:
            self.clients.discard(client)
