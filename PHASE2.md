# Phase 2 porting notes

## Ported

1. **Named voices and turn control:** `web/classroom.js` defines a teacher and two classmate roles. Mock mode runs all three without a key. Live mode opens independent Gemini sessions on demand. The microphone goes only to the floor owner. `/call Name`, `/to Name: question`, and `/discuss` route turns. Failed connections and voices that miss the bounded completion wait are skipped. Leave closes opened sessions, microphone capture, queued audio, and the optional board connection.
2. **Shared structured board:** `web/board-sync.js` connects to a separately operated `/board` WebSocket endpoint. It sends validated notes, equations, diagrams, steps, and clear actions. `server.py` checks browser origins, room codes, payload schemas, connection/item limits, broadcasts updates, and holds room state only in memory. The Python integration test covers two clients, validation, broadcast, and clear. No model-generated HTML is accepted. This service is not hosted by Vercel.
3. **Interruption and noisy-audio baseline:** provider interruption events and floor changes stop queued playback. Microphone constraints request browser echo cancellation and noise suppression. The quiet-frame gate suppresses very low-energy frames while preserving frame timing. These are baseline mechanisms; acoustic quality and live provider barge-in have not been validated.

## Not included or still unverified

- A public multi-user board service: the sample server has no account authentication, durable storage, rate limiting, or moderation. Room codes are bearer secrets. Remote operators must configure exact allowed origins and TLS.
- Real Gemini multi-voice operation, billing/quota behavior, interruption timing, microphone quality, and browser rendering have not been exercised with a live key or manual browser session.
- The room has one learner microphone and configured AI roles, not a human participant roster or identity verification.
- Transcript notes are bounded text. Structured board entries are schema-validated; model output is not treated as markup.

## Checks

`cd web && npm test` covers the keyless mock class, fake provider and board sockets, named routing, one-floor ownership, discussion failure/timeout progression, Leave cleanup, board schemas, safe DOM rendering, quiet-frame gating, endpoint validation, and CSP. `cd .. && python3 -m unittest tests/test_components.py -v` covers offline Python components and board validation/fan-out. `python3 -m unittest tests/test_room_socket.py -v` is a host-only WebSocket integration test and must be recorded in the parent `HOST_RESULT.txt`. Browser rendering, provider calls, acoustics, and multi-browser use in a real deployment are not claimed.
