"""Pure turn-taking floor policy for a spoken class.

Feed decide(state, event) ordered event dicts with monotonic t_ms.
State is immutable and per session. Actions are ordered dicts tagged by
"decision":
- "floor" grants one playback token (turn_id); its text is floor context.
- Only the following "answer", "ask_who", "ask_what", or "say_no_answer"
  action requests output on that turn_id.
- "drop" with a turn_id revokes playback, and "queue" describes a multi-voice
  round.
- Report actual output with "ai_start"/"ai_end" carrying turn_id and who.
- Empty ai_start text acts as a dispatch marker unless audible=True.
- Send "tick" at State.next_deadline_ms even if no audio or transcript arrives.
"""
from __future__ import annotations

from dataclasses import dataclass, replace
import re


LISTENING = "LISTENING"
HOLDING = "HOLDING"
SPEAKING = "SPEAKING"
ENDING = "ENDING"

HOST = "teacher"
ROSTER = (HOST, "mira", "leo")
NAMES = dict(zip(ROSTER, ("Teacher", "Mira", "Leo")))

HOLD_MS = 3_000
FIRST_AUDIO_MS = 6_000
GOODBYE_MS = 5_000
GOODBYE_ANSWER_MS = 4_000
PLAYBACK_MS = 30_000
PROMPT_MS = 3_000
FINAL_TRANSCRIPT_MS = 12_000
IDLE_NUDGE_MS = 60_000
IDLE_END_MS = 120_000

_ALIAS_GROUPS = {
    HOST: r"teacher",
    "mira": r"mira",
    "leo": r"leo",
}
_ALIAS = re.compile(
    "|".join(rf"(?P<{who}>{names})(?!\w)" for who, names in _ALIAS_GROUPS.items()),
    re.I,
)
_ADDRESS = re.compile(
    r"^(?:(?:hey|hi|hello)\s*,?\s+)?"
    r"(?:(?:now|okay|actually|please)\s*,?\s+)*"
    r"(?:(?:can you\s+)?(?:ask|tell|have)\s+|(?:let['’]s\s+)?hear from\s+)?",
    re.I,
)
_NEXT_NAME = re.compile(r"(?:\s*[,/&+]\s*|\s+)(?:and\s+)?", re.I)
_ALL = re.compile(r"^(?:every(?:one|body)|all of you)\b", re.I)
_TOPIC = re.compile(r"\b(?:views? on|thoughts? on|opinions? on|take on|about)\s*(.*)", re.I)
_VIEWS_ON = re.compile(r"\b(views?|thoughts?|opinions?|take)\s+on$", re.I)
_TRAILING_NAME = re.compile(r"[,;]\s*([^,;]+?)\s*[.!?]*$")
_REQUEST = re.compile(
    r"(?:^|[,.!]\s+)(?:(?:and|now|please|actually|wait|then|also)\s+)*"
    r"(?:what|why|when|where|which|who|whose|how|explain|show|summari[sz]e|recap|"
    r"give|tell|ask|describe|compare|walk|answer|say|repeat|continue|draw|list|"
    r"define|help|clarify|do|does|did|is|are|was|were|"
    r"can|could|would|will|should|may|has|i (?:need|want|would like))\b",
    re.I,
)
_STOP = re.compile(
    r"(?:please )?(?:stop(?: the (?:round|answers))?|cancel(?: the round)?|never mind)(?: please)?",
    re.I,
)
_BYE = re.compile(
    r"(?:\bgood\s*bye|\bbye(?:[ -]bye)?|\bsee you(?: later)?|\btalk to you later|"
    r"\b(?:please )?(?:hang up|end the (?:call|class)))[\s.!…]*$",
    re.I,
)
_BYE_ADDRESSEE = re.compile(r"^(?:good\s*bye|bye)[,.]?\s+(.+?)[.!…]*$", re.I)
_COURTESY = re.compile(
    r"(?:\bthanks(?: everyone| all)?|\bthank you(?: all)?|\bhave a (?:good|great|nice) day)"
    r"[,\s.!?…]*$",
    re.I,
)
_NOISE = {
    "", "ah", "cough", "hmm", "hm", "hmmm", "mm", "mhm", "mm hmm",
    "okay", "ok", "right", "sure", "uh", "um", "uh huh", "yes", "yeah", "yep", "no",
    "thanks", "thank you", "hello", "hi", "hey",
}
_PLACEHOLDER = re.compile(r"_{2,}|\[(?:inaudible|unintelligible|noise|cough|whispered|silence)\]", re.I)


@dataclass(frozen=True)
class Request:
    """A single addressed or implicit turn request."""

    who: str
    text: str
    max_sentences: int | None = None
    preface: str = ""
    line: str = ""
    later_in_round: bool = False


@dataclass(frozen=True)
class Turn:
    """The single active floor grant."""

    request: Request
    turn_id: int
    deadline_ms: int
    kind: str
    audible: bool = False


@dataclass(frozen=True)
class Draft:
    """A buffered partial or incomplete utterance waiting for completion."""

    text: str
    reason: str
    deadline_ms: int
    onset_ms: int | None = None


@dataclass(frozen=True)
class State:
    """Immutable turn-taking state for one class session."""

    now_ms: int = 0
    current_speaker: str = HOST
    active: Turn | None = None
    queue: tuple[Request, ...] = ()
    draft: Draft | None = None
    clarification: Draft | None = None
    ending_at_ms: int | None = None
    closed: bool = False
    last_caller_ms: int = 0
    nudged: bool = False
    next_turn_id: int = 1

    @classmethod
    def start(cls, t_ms: int = 0) -> State:
        """Create an initial listening state anchored at t_ms."""
        return cls(now_ms=t_ms, last_caller_ms=t_ms)

    @property
    def phase(self) -> str:
        """Return one of LISTENING, HOLDING, SPEAKING, or ENDING."""
        if self.closed or self.ending_at_ms is not None:
            return ENDING
        if self.draft:
            return HOLDING
        return SPEAKING if self.active else LISTENING

    @property
    def next_deadline_ms(self) -> int | None:
        """Return the earliest timestamp where a tick will advance state, or None if closed."""
        if self.closed:
            return None
        if self.ending_at_ms is not None:
            return min(self.ending_at_ms, self.active.deadline_ms) if self.active else self.ending_at_ms
        if self.active:
            return self.active.deadline_ms
        if self.draft:
            return self.draft.deadline_ms
        return self.last_caller_ms + (IDLE_END_MS if self.nudged else IDLE_NUDGE_MS)


def _clean(text: str) -> str:
    return " ".join(_PLACEHOLDER.sub(" ", text).split()).strip(" ,;:…")


def _noise(text: str) -> bool:
    words = " ".join(re.findall(r"[^\W_]+", text.lower()))
    return words in _NOISE


def _is_request(text: str) -> bool:
    return len(text.split()) > 1 or text.endswith("?") or bool(_REQUEST.search(text))


def _address(text: str) -> tuple[tuple[str, ...], str, bool]:
    prefix = _ADDRESS.match(text)
    opening = text[prefix.end():]
    if match := _ALL.match(opening):
        return ROSTER, opening[match.end():].lstrip(" ,:.-"), True
    directive = bool(re.search(r"\b(?:ask|tell|have|hear from)\b", prefix[0], re.I))
    names = []
    while match := _ALIAS.match(opening):
        rest = opening[match.end():]
        separator = _NEXT_NAME.match(rest)
        followed_by_name = separator and _ALIAS.match(rest, separator.end())
        names.append(match.lastgroup)
        opening = rest
        if not followed_by_name:
            break
        opening = opening[separator.end():]
    body = opening.lstrip(" ,:.-")
    body = re.sub(r"^please\b\s*[,.:]?\s*", "", body, flags=re.I)
    if not names and (trailing := _TRAILING_NAME.search(body)):
        clause = body[:trailing.start()]
        if (name := _ALIAS.fullmatch(trailing[1])) and _REQUEST.search(clause):
            return (name.lastgroup,), clause, directive
    return tuple(dict.fromkeys(names)), body, directive


def _end_parts(text: str) -> tuple[str, bool]:
    if recipient := _BYE_ADDRESSEE.fullmatch(text):
        if _ALIAS.fullmatch(recipient[1]) or _ALL.fullmatch(recipient[1]):
            return "", True
    if match := _BYE.search(text):
        prefix = text[:match.start()].rstrip()
        before = prefix.rstrip(" ,.!?;")
        if before and prefix[-1] not in ",.!?;":
            if not _COURTESY.search(before) and not re.match(r"^(?:thanks|thank you|okay|ok|alright)\b", before, re.I):
                return text, False
        if re.search(r"\b(?:say|said|saying|means?|word)$", before, re.I):
            return text, False
        before = re.sub(r"^(?:okay|ok|alright)$", "", before, flags=re.I)
        while courtesy := _COURTESY.search(before):
            before = before[:courtesy.start()].rstrip(" ,.!?;")
        return before, True
    return text, False


def _action(actions: list[dict], decision: str, **fields) -> None:
    actions.append(dict(decision=decision, **fields))


def _start(state: State, request: Request, actions: list[dict], *,
           kind: str = "reply", budget: int = FIRST_AUDIO_MS,
           select: bool = False, **fields) -> State:
    token = state.next_turn_id
    deadline = state.now_ms + budget
    if state.ending_at_ms is not None:
        deadline = min(deadline, state.ending_at_ms)
    turn = Turn(request, token, deadline, kind)
    state = replace(
        state,
        active=turn,
        next_turn_id=token + 1,
        current_speaker=request.who if select else state.current_speaker,
    )
    _action(actions, "floor", who=request.who, text=request.text, turn_id=token)
    decision = "answer" if kind in {"reply", "signoff"} else kind
    _action(
        actions,
        decision,
        who=request.who,
        turn_id=token,
        text=request.text,
        line=request.line,
        preface=request.preface,
        max_sentences=request.max_sentences,
        deadline_ms=deadline,
        **fields,
    )
    return state


def _revoke(state: State, actions: list[dict], reason: str, *, clear_queue: bool = True) -> State:
    active = state.active
    if active or (clear_queue and state.queue):
        fields: dict = dict(reason=reason)
        if active:
            fields.update(turn_id=active.turn_id, who=active.request.who)
        if clear_queue and state.queue:
            fields["guests"] = [request.who for request in state.queue]
        _action(actions, "drop", **fields)
    return replace(state, active=None, queue=() if clear_queue else state.queue)


def _next(state: State, actions: list[dict]) -> State:
    state = replace(state, active=None)
    if state.queue:
        request, *remaining = state.queue
        return _start(replace(state, queue=tuple(remaining)), request, actions)
    return state


def _end(state: State, actions: list[dict], reason: str) -> State:
    state = _revoke(state, actions, reason)
    _action(actions, "end_call", reason=reason)
    return replace(state, closed=True, ending_at_ms=None, draft=None, clarification=None)


def _hold(state: State, text: str, reason: str, actions: list[dict], *, who: str | None = None) -> State:
    draft = Draft(text, reason, state.now_ms + HOLD_MS)
    _action(actions, "hold", text=text, reason=reason, who=who, deadline_ms=draft.deadline_ms)
    return replace(state, draft=draft, clarification=None)


def _ask(state: State, kind: str, line: str, actions: list[dict], *, reason: str, candidates=()) -> State:
    return _start(
        state,
        Request(HOST, line, line=line),
        actions,
        kind=kind,
        budget=PROMPT_MS,
        reason=reason,
        candidates=list(candidates),
        prompt=line,
    )


def _timeout(state: State, actions: list[dict], *, reason: str = "ai_timeout") -> State:
    turn = state.active
    state = _revoke(state, actions, reason, clear_queue=False)
    if turn.kind != "reply":
        return _next(state, actions)
    request = turn.request
    name = NAMES[request.who]
    if request.who == HOST:
        line = "I couldn't complete an answer." if turn.audible else "I couldn't get an answer out."
    else:
        line = f"{name} couldn't finish the answer." if turn.audible else f"{name} didn't answer."
    return _start(
        state,
        Request(HOST, request.text, line=line),
        actions,
        kind="say_no_answer",
        budget=PROMPT_MS,
        missing_who=request.who,
        failed_turn_id=turn.turn_id,
    )


def _route(state: State, text: str, actions: list[dict], *,
           continuation: bool = False, name_intended: bool = False, closing: bool = False) -> State:
    names, body, directive = _address(text)
    views = _VIEWS_ON.search(text.rstrip(".!? "))
    if not closing and (views or (directive and names and not body)):
        reason = "unfinished_views" if views else "incomplete_group_request"
        return _hold(state, text, reason, actions)
    if names and not body and not closing:
        who = names[0] if len(names) == 1 and names[0] in ROSTER else None
        if who:
            state = replace(state, current_speaker=who)
        return _hold(state, text, "bare_address", actions, who=who)
    if not closing and continuation:
        return _hold(
            state,
            text,
            "continuation_barge",
            actions,
            who=(names or (state.current_speaker,))[0],
        )
    if not names and name_intended:
        return _ask(state, "ask_who", "Who would you like to hear from?", actions, reason="unclear_address")
    speakers = tuple(who for who in names if who in ROSTER) or (state.current_speaker,)
    group = len(speakers) > 1
    limit = 2 if group or closing else None
    requests = tuple(
        Request(who, text, limit, later_in_round=i > 0)
        for i, who in enumerate(speakers)
    )
    if group and not closing:
        topic = _TOPIC.search(body)
        _action(
            actions,
            "queue",
            guests=list(speakers),
            topic=topic[1].rstrip(".!? ") if topic else "",
            merged_text=text,
            max_sentences=limit,
        )
        state = replace(state, queue=requests[1:])
    return _start(
        state,
        requests[0],
        actions,
        select=bool(names) and not group,
        budget=GOODBYE_ANSWER_MS if closing else FIRST_AUDIO_MS,
    )


def _expire_draft(state: State, actions: list[dict]) -> State:
    draft = state.draft
    state = replace(state, draft=None)
    if draft.reason == "unfinished_views":
        subject = _VIEWS_ON.search(draft.text.rstrip(".!? "))[1].capitalize()
        prompt = f"{subject} on what?"
    elif draft.reason == "bare_address":
        prompt = "Go ahead. What would you like to ask?"
    else:
        prompt = "Could you finish your question?"
    clarification = replace(draft, deadline_ms=state.now_ms + IDLE_NUDGE_MS)
    return _ask(replace(state, clarification=clarification), "ask_what", prompt, actions, reason=draft.reason)


def _advance(state: State, actions: list[dict]) -> State:
    if state.active and state.now_ms >= state.active.deadline_ms:
        state = _timeout(state, actions)
    if state.ending_at_ms is not None:
        if state.now_ms >= state.ending_at_ms:
            return _end(state, actions, "caller_goodbye")
        return state
    if state.active:
        return state
    if state.draft and state.now_ms >= state.draft.deadline_ms:
        return _expire_draft(state, actions)
    if state.draft:
        return state
    elapsed = state.now_ms - state.last_caller_ms
    if elapsed >= IDLE_END_MS:
        return _end(state, actions, "caller_silence")
    if elapsed >= IDLE_NUDGE_MS and not state.nudged:
        return _ask(
            replace(state, nudged=True),
            "ask_what",
            "Are you still there?",
            actions,
            reason="caller_silence_nudge",
        )
    return state


def _substantive(text: str) -> bool:
    names, body, _ = _address(text)
    return bool(
        _REQUEST.search(body if names else text)
        or body.endswith("?")
        or (names and _is_request(body))
        or re.match(r"^(?:your (?:view|opinion|take|thoughts)|one more question)\b", body, re.I)
    )


def _goodbye(state: State, text: str, actions: list[dict]) -> State:
    if state.ending_at_ms is not None and not text:
        return state
    active = state.active
    draft = state.draft or state.clarification
    if not text and draft and draft.reason == "continuation_barge" and _substantive(draft.text):
        text = draft.text
    retry = (
        not text
        and active
        and active.kind == "reply"
        and not active.audible
        and not active.request.later_in_round
    )
    state = _revoke(state, actions, "caller_goodbye")
    state = replace(
        state,
        draft=None,
        clarification=None,
        ending_at_ms=state.ending_at_ms or state.now_ms + GOODBYE_MS,
    )
    if text and _substantive(text) and not _VIEWS_ON.search(text.rstrip(".!? ")):
        return _route(state, text, actions, closing=True)
    if retry:
        request = replace(active.request, max_sentences=2)
        return _start(state, request, actions, budget=GOODBYE_ANSWER_MS)
    return _start(state, Request(HOST, "", line="Goodbye."), actions, kind="signoff", budget=PROMPT_MS)


def _merge(draft: Draft, text: str) -> str:
    names, body, directive = _address(text)
    if draft.reason == "bare_address" and not names:
        return f"{draft.text.rstrip(' ,.!?')}, {text}"
    topic = not names and not _substantive(text)
    list_continuation = (
        draft.reason == "incomplete_group_request"
        and names
        and not directive
        and not _REQUEST.match(body)
    )
    if draft.reason in {"unfinished_views", "incomplete_group_request"} and (topic or list_continuation):
        return f"{draft.text.rstrip(' ,.!?')} {text}"
    if draft.reason in {"continuation_barge", "new_caller_onset"} and not names and not directive:
        return f"{draft.text} {text}"
    return text


def _caller(state: State, event: dict, actions: list[dict]) -> State:
    text = _clean(event.get("text", ""))
    text, goodbye = _end_parts(text)
    if goodbye or event["type"] == "goodbye":
        return _goodbye(state, text, actions)
    if event.get("unclear") and not event.get("name_intended"):
        _action(actions, "drop", reason="unclear_speech")
        return state
    plain = text.lower().strip(" .!?")
    draft = state.draft
    if state.clarification and state.now_ms < state.clarification.deadline_ms:
        draft = state.clarification
    if _noise(text) and not event.get("name_intended"):
        _action(actions, "drop", reason="backchannel" if text else "noise")
        return state

    stop = _STOP.fullmatch(plain)
    names, body, directive = _address(text)
    name_intended = event.get("name_intended", False) or (directive and not names and not body)
    if state.ending_at_ms is not None and (not _substantive(text) or stop):
        _action(actions, "drop", reason="signoff_fragment")
        return state
    if not (stop or names or _is_request(text) or draft or name_intended):
        _action(actions, "drop", reason="noise")
        return state
    if not (stop or names or draft or _substantive(text) or name_intended):
        if not text.endswith((".", "!", "?")) and len(text.split()) >= 5 and state.active is None:
            return _hold(
                replace(state, last_caller_ms=state.now_ms, nudged=False),
                text,
                "new_caller_onset",
                actions,
                who=state.current_speaker,
            )
        if len(text.split()) < 3 or state.active:
            _action(actions, "drop", reason="unclear_speech")
            return state

    state = _revoke(state, actions, "caller_stop" if stop else "new_request")
    state = replace(
        state,
        draft=None,
        clarification=None,
        ending_at_ms=None,
        last_caller_ms=state.now_ms,
        nudged=False,
    )
    if stop:
        return state
    if draft and not name_intended:
        text = _merge(draft, text)
    return _route(
        state,
        text,
        actions,
        continuation=event.get("continuation", False),
        name_intended=name_intended,
    )


def _onset(state: State, event: dict, actions: list[dict]) -> State:
    if state.ending_at_ms is not None or event["type"] == "barge_in":
        return state
    raw_text = event.get("text", "")
    text = _clean(raw_text)
    if raw_text and _noise(text):
        return state
    draft = state.draft
    if draft and draft.onset_ms is None:
        cap = state.now_ms + FINAL_TRANSCRIPT_MS
        return replace(state, draft=replace(draft, onset_ms=state.now_ms, deadline_ms=cap))
    if text and not (draft or state.active):
        reason = "unfinished_views" if _VIEWS_ON.search(text.rstrip(".!? ")) else "partial"
        return _hold(state, text, reason, actions)
    return state


def _matches(turn: Turn, event: dict) -> bool:
    who = event.get("who")
    if who:
        canonical = _ALIAS.fullmatch(who)
        if not canonical or canonical.lastgroup != turn.request.who:
            return False
    return event.get("turn_id", turn.turn_id) == turn.turn_id


def _ai(state: State, event: dict, actions: list[dict]) -> State:
    turn = state.active
    kind = event["type"]
    text = event.get("text", "")
    if kind == "ai_timeout":
        return _timeout(state, actions)
    cleaned = _clean(text)
    placeholder = bool(_PLACEHOLDER.search(text)) and not cleaned
    audible = event.get("audible", any(character.isalnum() for character in cleaned)) and not placeholder
    if placeholder:
        return _timeout(state, actions, reason="placeholder_output")
    if kind == "ai_end":
        if turn.kind == "reply" and not (turn.audible or audible):
            return _timeout(state, actions)
        if turn.kind == "reply":
            state = replace(state, current_speaker=turn.request.who)
        return _next(state, actions)
    if audible and not turn.audible:
        deadline = state.now_ms + PLAYBACK_MS
        if turn.kind != "reply" or state.ending_at_ms is not None:
            deadline = turn.deadline_ms
        state = replace(state, active=replace(turn, audible=True, deadline_ms=deadline))
        if turn.kind == "reply":
            state = replace(state, current_speaker=turn.request.who)
    return state


def decide(state: State, event: dict) -> tuple[State, list[dict]]:
    """Return a fresh state and the ordered actions for one event mapping.

    Optional caller_final fields: continuation (another clause is in flight),
    unclear (unreliable STT), and name_intended (evidence of a vocative).
    ai_end with no audible output and explicit ai_timeout are provider failures.
    Callbacks should include turn_id; events without turn_id can match by who.
    """
    kind = event["type"]
    if kind not in {
        "caller_final",
        "caller_partial",
        "silence",
        "tick",
        "ai_start",
        "ai_end",
        "ai_timeout",
        "barge_in",
        "goodbye",
    }:
        raise ValueError(f"Unknown event type: {kind!r}")
    if state.closed or event["t_ms"] < state.now_ms:
        return state, []
    actions: list[dict] = []
    prior_turn = state.active
    state = replace(state, now_ms=event["t_ms"])
    if kind in {"caller_final", "goodbye"}:
        if state.ending_at_ms is not None and state.now_ms >= state.ending_at_ms:
            return _advance(state, actions), actions
        if state.draft and state.now_ms > state.draft.deadline_ms:
            state = _advance(state, actions)
        state = _caller(state, event, actions)
        # Noise and repeated goodbyes cannot postpone an existing deadline.
        if state.next_deadline_ms is not None and state.now_ms >= state.next_deadline_ms:
            state = _advance(state, actions)
        return state, actions
    state = _advance(state, actions)
    if state.closed:
        return state, actions
    if kind in {"caller_partial", "barge_in"}:
        state = _onset(state, event, actions)
    elif kind.startswith("ai_") and prior_turn and state.active:
        if prior_turn.turn_id == state.active.turn_id and _matches(prior_turn, event):
            state = _ai(state, event, actions)
    if state.next_deadline_ms is not None and state.now_ms >= state.next_deadline_ms:
        state = _advance(state, actions)
    return state, actions
