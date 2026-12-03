"""Small, bounded board schema and ephemeral room fan-out."""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any


def _text(value: Any, maximum: int) -> str | None:
    if not isinstance(value, str):
        return None
    cleaned = value.strip()
    return cleaned if cleaned and len(cleaned) <= maximum else None


def validate_item(value: Any) -> dict[str, Any] | None:
    if not isinstance(value, dict):
        return None
    kind = value.get("kind")
    if kind == "note":
        text = _text(value.get("text"), 500)
        return {"kind": kind, "text": text} if text else None
    if kind == "equation":
        expression = _text(value.get("expression"), 240)
        explanation = "" if "explanation" not in value else _text(value.get("explanation"), 300)
        if expression and explanation is not None:
            return {"kind": kind, "expression": expression, "explanation": explanation}
        return None
    if kind == "steps":
        title = _text(value.get("title"), 100)
        steps = value.get("steps")
        if not title or not isinstance(steps, list) or not 1 <= len(steps) <= 8:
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
        if not title or not isinstance(nodes, list) or not 1 <= len(nodes) <= 8 or not isinstance(edges, list) or len(edges) > 12:
            return None
        clean_nodes = []
        for node in nodes:
            if not isinstance(node, dict):
                return None
            node_id, label = _text(node.get("id"), 24), _text(node.get("label"), 80)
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
            source, target = _text(edge.get("from"), 24), _text(edge.get("to"), 24)
            label = "" if "label" not in edge else _text(edge.get("label"), 60)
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
