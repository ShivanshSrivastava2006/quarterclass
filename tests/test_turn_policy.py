"""Synthetic unit and state-machine invariant tests for quarterclass.turn_policy."""
from __future__ import annotations

import random
import unittest

from quarterclass.turn_policy import (
    ENDING,
    HOLDING,
    HOST,
    IDLE_END_MS,
    IDLE_NUDGE_MS,
    LISTENING,
    ROSTER,
    SPEAKING,
    State,
    decide,
)


OUTPUTS = {"answer", "ask_who", "ask_what", "say_no_answer"}


def make_event(t_ms: int, kind: str, text: str = "", **fields) -> dict:
    return {"t_ms": t_ms, "type": kind, "text": text, **fields}


def step(state: State, t_ms: int, kind: str, text: str = "", **fields) -> tuple[State, list[dict]]:
    return decide(state, make_event(t_ms, kind, text, **fields))


def first_action(actions: list[dict], decision: str = "answer") -> dict:
    return next(action for action in actions if action["decision"] == decision)


class TurnPolicyTests(unittest.TestCase):
    def test_vocative_routing_and_unnamed_sticky_speaker(self):
        for name, expected in (("Teacher", HOST), ("Mira", "mira"), ("Leo", "leo")):
            with self.subTest(name=name):
                state, actions = step(State.start(), 0, "caller_final", f"{name}, what do you think?")
                self.assertEqual(first_action(actions)["who"], expected)
                self.assertEqual(state.current_speaker, expected)

                # An unnamed follow-up stays with the current speaker.
                _, followup = step(state, 10, "caller_final", "Can you give an example?")
                self.assertEqual(first_action(followup)["who"], expected)

    def test_non_vocative_name_mentions_stay_with_current_speaker(self):
        state, actions = step(State.start(), 0, "caller_final", "What makes Mira different from Leo?")
        self.assertEqual(first_action(actions)["who"], HOST)

        state, actions = step(state, 1, "caller_final", "Teachers often use number lines. Can you explain why?")
        self.assertEqual(first_action(actions)["who"], HOST)

        state, actions = step(state, 2, "caller_final", "What do you think, Leo?")
        self.assertEqual(first_action(actions)["who"], "leo")
        self.assertEqual(state.current_speaker, "leo")

    def test_everyone_and_oxford_comma_preserve_queue_order(self):
        _, actions = step(
            State.start(),
            0,
            "caller_final",
            "Ask Teacher, Mira, and Leo for their views on fractions.",
        )
        self.assertEqual(first_action(actions, "queue")["guests"], ["teacher", "mira", "leo"])
        self.assertEqual(first_action(actions)["who"], "teacher")
        self.assertEqual(first_action(actions)["max_sentences"], 2)

        _, all_actions = step(State.start(), 0, "caller_final", "Everyone, explain photosynthesis.")
        self.assertEqual(first_action(all_actions, "queue")["guests"], list(ROSTER))

    def test_unclear_speech_drops_while_name_evidence_prompts_ask_who(self):
        state, actions = step(State.start(), 0, "caller_final", "[inaudible] the board.", unclear=True)
        self.assertEqual(state.phase, LISTENING)
        self.assertEqual([action["decision"] for action in actions], ["drop"])

        state, actions = step(state, 1, "caller_final", "How do I start?", name_intended=True)
        ask = first_action(actions, "ask_who")
        self.assertEqual(ask["who"], HOST)
        self.assertEqual(ask["prompt"], "Who would you like to hear from?")

        state, actions = step(state, 2, "caller_final", "Ask please")
        self.assertEqual(first_action(actions, "ask_who")["who"], HOST)

    def test_silent_hold_expires_and_followup_keeps_group(self):
        state, actions = step(State.start(), 0, "caller_final", "Ask Teacher and Mira for their views on")
        self.assertEqual(state.phase, HOLDING)
        self.assertEqual(first_action(actions, "hold")["deadline_ms"], 3000)

        state, _ = step(state, 2998, "caller_partial", "[cough]")
        state, actions = step(state, 2999, "barge_in")
        self.assertEqual(state.next_deadline_ms, 3000)
        self.assertEqual(actions, [])

        state, actions = step(state, 3000, "tick")
        self.assertEqual(first_action(actions, "ask_what")["line"], "Views on what?")
        self.assertEqual(state.phase, SPEAKING)

        state, actions = step(state, 3500, "caller_final", "equivalent fractions")
        queue = first_action(actions, "queue")
        self.assertEqual(queue["guests"], ["teacher", "mira"])
        self.assertEqual(queue["topic"], "equivalent fractions")
        self.assertEqual(state.active.request.who, "teacher")

    def test_partial_hold_has_bounded_onset_and_final_replaces_hypothesis(self):
        state, _ = step(State.start(), 0, "caller_partial", "Mira, what is")
        state, _ = step(state, 100, "caller_partial", "Mira, what is a")
        deadline = state.next_deadline_ms
        state, _ = step(state, deadline - 1, "caller_partial", "Mira, what is a frac")
        self.assertEqual(state.next_deadline_ms, deadline)

        state, actions = step(state, deadline, "tick")
        self.assertEqual(first_action(actions, "ask_what")["who"], HOST)

        _, actions = step(state, deadline + 1, "caller_final", "Mira, what is a fraction?")
        self.assertEqual(first_action(actions)["text"], "Mira, what is a fraction?")
        self.assertEqual(first_action(actions)["who"], "mira")

    def test_stale_callbacks_cannot_hijack_or_release_active_turn(self):
        state, _ = step(State.start(), 0, "caller_final", "Mira, describe geometry.")
        old_id = state.active.turn_id
        state, _ = step(state, 1, "caller_final", "Mira, describe triangles.")
        new_id = state.active.turn_id

        for now, callback in enumerate(("ai_start", "ai_end", "ai_timeout"), 2):
            state, actions = step(state, now, callback, "Old reply", who="mira", turn_id=old_id)
            self.assertEqual(state.active.turn_id, new_id)
            self.assertFalse(state.active.audible)
            self.assertEqual(actions, [])

        state, actions = step(state, 5, "ai_start", "Wrong speaker", who="leo", turn_id=new_id)
        self.assertEqual(state.active.turn_id, new_id)
        self.assertFalse(state.active.audible)
        self.assertEqual(actions, [])

        state, _ = step(state, 6, "ai_start", "Triangles have three sides.", who="mira", turn_id=new_id)
        self.assertTrue(state.active.audible)
        state, _ = step(state, 7, "ai_end", who="mira", turn_id=new_id)
        self.assertEqual(state.phase, LISTENING)
        self.assertEqual(state.current_speaker, "mira")

    def test_no_audio_timeout_advances_round_only_after_notice(self):
        state, _ = step(State.start(), 0, "caller_final", "Ask Mira and Leo for their views on gravity.")
        state, _ = step(state, 100, "ai_start", who="mira", turn_id=state.active.turn_id)
        state, actions = step(state, 5999, "tick")
        self.assertEqual(actions, [])

        state, actions = step(state, 6000, "tick")
        self.assertEqual([action["decision"] for action in actions], ["drop", "floor", "say_no_answer"])
        self.assertEqual(first_action(actions, "say_no_answer")["line"], "Mira didn't answer.")

        notice_id = state.active.turn_id
        state, actions = step(state, 7000, "ai_end", who=HOST, turn_id=notice_id)
        self.assertEqual(first_action(actions)["who"], "leo")
        self.assertEqual(first_action(actions)["max_sentences"], 2)
        self.assertEqual(state.next_deadline_ms, 13000)

    def test_audible_timeout_reports_unfinished_answer_and_keeps_sticky_speaker(self):
        state, _ = step(State.start(), 0, "caller_final", "Leo, explain prime numbers.")
        state, _ = step(state, 100, "ai_start", "A prime number has", who="leo", turn_id=state.active.turn_id)
        state, actions = step(state, state.next_deadline_ms, "tick")
        self.assertEqual(first_action(actions, "say_no_answer")["line"], "Leo couldn't finish the answer.")
        self.assertEqual(first_action(actions, "say_no_answer")["who"], HOST)

        state, _ = step(state, state.now_ms + 500, "ai_end", who=HOST, turn_id=state.active.turn_id)
        _, actions = step(state, state.now_ms + 500, "caller_final", "Can you try another example?")
        self.assertEqual(first_action(actions)["who"], "leo")

    def test_backchannel_keeps_queue_and_stop_drops_it(self):
        state, _ = step(State.start(), 0, "caller_final", "Ask Mira and Leo for their views on decimals.")
        active, queue = state.active, state.queue
        for idx, fragment in enumerate(("hmm", "[cough]", "uh-huh", "Right."), 1):
            state, _ = step(state, 2 * idx, "barge_in")
            state, _ = step(state, 2 * idx + 1, "caller_final", fragment)
            self.assertEqual((state.active, state.queue), (active, queue))

        state, actions = step(state, 10, "caller_final", "Please stop the round.")
        self.assertEqual(first_action(actions, "drop")["guests"], ["leo"])
        self.assertEqual(state.phase, LISTENING)
        self.assertEqual(state.queue, ())

    def test_idle_silence_nudges_then_closes(self):
        state = State.start(100)
        state, actions = step(state, 100 + IDLE_NUDGE_MS, "tick")
        self.assertEqual(first_action(actions, "ask_what")["line"], "Are you still there?")
        state, _ = step(state, state.now_ms + 500, "ai_end", who=HOST, turn_id=state.active.turn_id)

        state, actions = step(state, 100 + IDLE_END_MS, "tick")
        self.assertTrue(state.closed)
        self.assertEqual(first_action(actions, "end_call")["reason"], "caller_silence")

    def test_goodbye_has_hard_deadline_from_every_state(self):
        for stage in (LISTENING, HOLDING, SPEAKING, ENDING):
            with self.subTest(stage=stage):
                state = State.start()
                if stage == HOLDING:
                    state, _ = step(state, 0, "caller_final", "Mira, what are your views on")
                elif stage == SPEAKING:
                    state, _ = step(state, 0, "caller_final", "What are your views on fractions?")
                elif stage == ENDING:
                    state, _ = step(state, 0, "goodbye", "Goodbye.")
                self.assertEqual(state.phase, stage)

                state, _ = step(state, 100, "goodbye", "Thanks, bye.")
                deadline = 5000 if stage == ENDING else 5100
                self.assertEqual(state.phase, ENDING)
                self.assertEqual(state.ending_at_ms, deadline)
                self.assertFalse(state.draft or state.queue)

                actions = []
                while not state.closed:
                    state, actions = step(state, state.next_deadline_ms, "tick")
                self.assertEqual(state.now_ms, deadline)
                self.assertEqual(first_action(actions, "end_call")["reason"], "caller_goodbye")

    def test_combined_request_and_goodbye_answers_concisely_before_end(self):
        state, actions = step(
            State.start(),
            10,
            "caller_final",
            "Leo, summarize the lesson. Thanks for helping. Have a good day. Bye.",
        )
        answer = first_action(actions)
        self.assertEqual(answer["who"], "leo")
        self.assertEqual(answer["max_sentences"], 2)
        self.assertEqual(answer["text"], "Leo, summarize the lesson. Thanks for helping")

        state, actions = step(
            state,
            100,
            "ai_start",
            "We covered fractions and decimals.",
            who="leo",
            turn_id=answer["turn_id"],
        )
        self.assertEqual(actions, [])
        self.assertEqual(state.ending_at_ms, 5010)

        state, actions = step(state, 400, "ai_end", who="leo", turn_id=answer["turn_id"])
        self.assertEqual(actions, [])
        self.assertIsNone(state.active)

        state, actions = step(state, 5010, "tick")
        self.assertTrue(state.closed)
        self.assertEqual(first_action(actions, "end_call")["reason"], "caller_goodbye")

    def test_goodbye_preserves_one_short_reply_for_unanswered_round(self):
        state, _ = step(State.start(), 0, "caller_final", "Ask Mira and Leo to summarize the lesson.")
        state, actions = step(state, 500, "goodbye", "Thanks, goodbye.")
        self.assertEqual(state.phase, ENDING)
        self.assertEqual(state.queue, ())
        self.assertEqual(first_action(actions, "drop")["guests"], ["leo"])
        self.assertEqual(first_action(actions)["who"], "mira")
        self.assertEqual(first_action(actions)["max_sentences"], 2)
        self.assertEqual(state.ending_at_ms, 5500)

    def test_substantive_request_reopens_after_signoff_but_fragment_cannot(self):
        state, actions = step(State.start(), 10, "goodbye", "Thanks, goodbye.")
        state, _ = step(state, 100, "ai_end", who=HOST, turn_id=first_action(actions)["turn_id"])
        state, _ = step(state, 150, "barge_in")
        state, _ = step(state, 200, "caller_final", "okay then")
        self.assertEqual(state.phase, ENDING)
        self.assertEqual(state.ending_at_ms, 5010)

        state, actions = step(state, 300, "caller_final", "Actually, give me one more example.")
        self.assertEqual(state.phase, SPEAKING)
        self.assertIsNone(state.ending_at_ms)
        self.assertEqual(first_action(actions)["who"], HOST)

    def test_question_about_goodbye_is_not_treated_as_closing(self):
        for text in (
            "What is goodbye?",
            "Explain why people say goodbye.",
            "How do I end the class?",
        ):
            with self.subTest(text=text):
                state, actions = step(State.start(), 0, "caller_final", text)
                self.assertEqual(state.phase, SPEAKING)
                self.assertEqual(first_action(actions)["text"], text)

    def test_rejects_unknown_event_and_ignores_out_of_order_timestamps(self):
        with self.assertRaises(ValueError):
            step(State.start(), 0, "unknown_event")
        state = State.start(100)
        next_state, actions = step(state, 50, "tick")
        self.assertEqual(next_state, state)
        self.assertEqual(actions, [])

    def test_random_sequences_preserve_exclusive_floor_and_terminate(self):
        corpus = (
            "Teacher, explain fractions.",
            "Mira and Leo, thoughts on geometry?",
            "What about decimals?",
            "Mira.",
            "Ask Leo",
            "Views on",
            "Explain the proof, goodbye.",
            "Thanks, goodbye.",
            "Please stop.",
            "hmm",
            "uh-huh",
            "[inaudible]",
            "Ask",
        )
        for seed in range(24):
            with self.subTest(seed=seed):
                rng = random.Random(seed)
                state = State.start()

                def checked(entry: dict) -> None:
                    nonlocal state
                    previous = state
                    saved = repr(previous)
                    state, actions = decide(previous, entry)
                    self.assertEqual((state, actions), decide(previous, entry))
                    self.assertEqual(repr(previous), saved)
                    self.assertIn(state.current_speaker, ROSTER)
                    self.assertIn(state.phase, {LISTENING, HOLDING, SPEAKING, ENDING})
                    self.assertFalse(state.active and state.draft)
                    self.assertTrue(not state.queue or state.active)
                    self.assertTrue(all(req.who in ROSTER for req in state.queue))
                    if state.closed:
                        self.assertEqual(state.phase, ENDING)
                        self.assertIsNone(state.next_deadline_ms)
                        self.assertFalse(state.active or state.queue or state.draft)
                    else:
                        self.assertGreater(state.next_deadline_ms, state.now_ms)

                    old = previous.active
                    held = old.turn_id if old else None
                    if old and entry["type"] == "ai_end" and entry.get("turn_id") == held:
                        if entry.get("who") == old.request.who and entry["t_ms"] < old.deadline_ms:
                            held = None
                    for index, action in enumerate(actions):
                        kind = action["decision"]
                        if kind == "drop" and action.get("turn_id") == held:
                            held = None
                        if kind == "floor":
                            self.assertIsNone(held)
                            held = action["turn_id"]
                            self.assertIn(action["who"], ROSTER)
                            self.assertIn(actions[index + 1]["decision"], OUTPUTS)
                            self.assertEqual(actions[index + 1]["turn_id"], held)
                            self.assertEqual(actions[index + 1]["who"], action["who"])
                    self.assertEqual(held, state.active.turn_id if state.active else None)

                for _ in range(200):
                    if state.closed:
                        checked(make_event(state.now_ms + 1, "caller_final", "What happened?"))
                        state = State.start(state.now_ms)
                    now = state.now_ms + rng.randint(1, 3500)
                    kind = rng.choice((
                        "caller_final",
                        "caller_partial",
                        "barge_in",
                        "tick",
                        "silence",
                        "ai_start",
                        "ai_end",
                        "ai_timeout",
                    ))
                    if kind.startswith("ai_") and state.active:
                        active = state.active
                        token = active.turn_id if rng.randrange(4) else active.turn_id - 1
                        text = rng.choice(("", "A reply.", "____"))
                        checked(make_event(now, kind, text, who=active.request.who, turn_id=token))
                    else:
                        text = rng.choice(corpus) if kind.startswith("caller_") else ""
                        checked(make_event(now, kind, text))

                for _ in range(15):
                    if state.closed:
                        break
                    checked(make_event(state.next_deadline_ms, "tick"))
                self.assertTrue(state.closed)

    def test_random_rounds_complete_or_issue_honest_notice(self):
        for seed in range(24):
            with self.subTest(seed=seed):
                rng = random.Random(seed)
                speakers = rng.sample(("Teacher", "Mira", "Leo"), rng.randint(1, 3))
                state, actions = step(
                    State.start(),
                    0,
                    "caller_final",
                    f"Ask {' and '.join(speakers)} for their views on fractions.",
                )
                dispatched = []
                resolved = []
                for _ in range(2 * len(speakers) + 1):
                    if not state.active:
                        break
                    current = state.active
                    if current.kind == "say_no_answer":
                        notice = first_action(actions, "say_no_answer")
                        self.assertTrue(notice["line"])
                        self.assertEqual(notice["missing_who"], dispatched[-1])
                        resolved.append(notice["missing_who"])
                        state, actions = step(state, current.deadline_ms, "tick")
                        continue
                    dispatched.append(first_action(actions)["who"])
                    if rng.choice((False, True)):
                        state, _ = step(
                            state,
                            state.now_ms + 1,
                            "ai_start",
                            "A reply.",
                            who=current.request.who,
                            turn_id=current.turn_id,
                        )
                        state, actions = step(
                            state,
                            state.now_ms + 1,
                            "ai_end",
                            who=current.request.who,
                            turn_id=current.turn_id,
                        )
                        resolved.append(current.request.who)
                    else:
                        state, actions = step(state, current.deadline_ms, "tick")
                self.assertEqual(state.phase, LISTENING)
                self.assertEqual(resolved, dispatched)
                self.assertEqual(len(resolved), len(speakers))


if __name__ == "__main__":
    unittest.main()
