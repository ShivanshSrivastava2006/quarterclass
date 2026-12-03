"""Optional teacher/guest adapter contracts. No provider is required by the room."""
from __future__ import annotations

from dataclasses import dataclass
from typing import Protocol


@dataclass(frozen=True)
class Turn:
    speaker: str
    text: str


class Guest(Protocol):
    """A turn-scoped participant that can be interrupted and closed."""

    async def respond(self, turn: Turn) -> str: ...
    async def interrupt(self) -> None: ...
    async def close(self) -> None: ...


class Teacher(Guest, Protocol):
    """The primary voice adapter; implementations own provider credentials server-side."""


class MockTeacher:
    """Deterministic local response used by the no-key demo."""

    async def respond(self, turn: Turn) -> str:
        topic = turn.text.strip()
        if not topic:
            return "Try asking a short question, or say what you would like to explore."
        return f"Let's unpack this: {topic}. What part should we look at first?"

    async def interrupt(self) -> None:
        return None

    async def close(self) -> None:
        return None
