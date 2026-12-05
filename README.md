# Quarterclass

Quarterclass is a small live voice classroom: a learner can ask a teacher and optional AI classmates a question, give one voice the floor, and keep class work on a structured board. The project explores a practical question: can a spoken class stay easy to follow when several voices, interruptions, and shared notes are involved? The current code is an early prototype, not a hosted classroom service.

Demo video: [watch on YouTube](https://youtu.be/vacRy3_PLU8) (a concept demo with staged scenes; the published code does less than the video shows).

Try the early browser room: <https://quarterclass.vercel.app>

## Features

- A keyless mock mode with a teacher and two named classmates.
- Optional direct browser sessions to Gemini Live, using the visitor's own API key.
- One voice owns the microphone floor at a time. Use `/call Mira`, `/to Leo: ...`, or `/discuss` for a sequential round.
- A validated board schema for notes, equations, diagrams, and step cards. Values are rendered as text and DOM elements; model HTML is never executed.
- An optional shared board over a separate WebSocket service. The service accepts bounded schema items, keeps them in memory, and broadcasts updates to clients with the same room code.
- Browser echo cancellation and noise suppression requests, quiet-frame gating, and playback flushing on provider interruption or floor change.
- Extracted Python interfaces for a teacher, guest, PCM16 turn segmentation, and a bounded duplex audio bridge.
- No login, account system, analytics, audio recording, or third-party browser bundle.

## Architecture

```mermaid
flowchart LR
  Learner[Browser learner] -->|mic frames| Room[Static web room]
  Room --> Floor[One-owner voice router]
  Floor --> Mock[Local mock teacher / classmates]
  Floor -->|separate sessions| Gemini[Gemini Live]
  Gemini -->|audio and transcript| Room
  Room -->|validated board items| LocalBoard[Local board]
  LocalBoard <-->|optional WSS JSON schema| BoardServer[Separate aiohttp board server]
  BoardServer <-->|same room code| Other[Other participant browsers]
  subgraph Extracted Python components
    Segmenter[PCM16 segmenter] --> Bridge[Duplex audio bridge]
    Bridge --> Interfaces[Teacher and guest interfaces]
  end
```

`web/` is static HTML, CSS, and JavaScript. Vercel can host it without Quarterclass server functions. The Python server is a separate optional process and is not required for mock or live voice mode. It provides the optional shared-board endpoint only; microphone audio and provider credentials do not pass through it.

In live voice mode, the browser sends the long-lived key in an HTTPS request header to Gemini's token provisioning endpoint, then opens a WebSocket directly to Gemini with a short-lived token. The key is not sent to a Quarterclass server or placed in a URL. Gemini's raw WebSocket authentication flow uses the short-lived token in its WebSocket URL; the page does not log it.

The shared-board server accepts only configured browser origins (loopback origins are allowed for local development by default). For remote use, configure exact allowed origins and put the server behind TLS so browsers can connect using `wss://`. The page can generate a 48-character random room code. A room code grants access to that board and should be treated as a shared secret. The server keeps board items in memory only while at least one client is connected; it has no user accounts, durable storage, or audio path. Anyone who obtains the room code can read and edit that room.

## How a call works

1. Open the page and join the local mock, or open live setup and enter a restricted Gemini API key.
2. The browser asks for microphone permission. In live mode, it captures mono audio, converts it to 16 kHz PCM16, and sends frames only to the current floor owner's independent provider session. Other voice sessions are opened when called.
3. `/call Mira` changes the floor, `/to Leo: ...` directs a typed turn, and `/discuss` visits each voice in order. A failed or silent voice is skipped after a bounded wait. Changing floor stops audio already queued for the prior voice.
4. Gemini returns audio and optional transcriptions. Provider interruption events stop queued playback. Bounded transcript notes appear on the local board. A user can add a validated equation, diagram, or step card.
5. To share board updates, participants connect to the same `wss://…/board` endpoint and room code. Only validated board schema data is sent to this separate service. Leaving closes all live voice sessions, microphone capture, and the shared-board connection.

The mock supports a no-key walkthrough. Fake-socket tests cover the direct provider flow and shared-board client. A real Gemini call, acoustic behavior, and browser rendering have not been tested in this checkout.

## Turn-taking policy

[`quarterclass/turn_policy.py`](quarterclass/turn_policy.py) implements a pure, standard-library state machine (`decide(state, event) -> (state, actions)`) for single-floor routing across `Teacher`, `Mira`, and `Leo`. It enforces one active speaker at a time, routes unnamed follow-up questions to `current_speaker`, handles `goodbye` from every state, and bounds every state with an explicit deadline so no state waits forever. **It is a tested library and is NOT yet wired into the web room.**

```mermaid
stateDiagram-v2
  [*] --> LISTENING
  LISTENING --> HOLDING: partial or incomplete request
  LISTENING --> SPEAKING: addressed or implicit request / idle nudge
  LISTENING --> ENDING: goodbye or idle end deadline
  HOLDING --> SPEAKING: completed request or hold timeout
  HOLDING --> ENDING: goodbye
  SPEAKING --> LISTENING: ai_end with empty queue / stop
  SPEAKING --> HOLDING: continuation barge-in
  SPEAKING --> ENDING: goodbye
  SPEAKING --> SPEAKING: next queued voice or timeout notice
  ENDING --> SPEAKING: substantive request before close
  ENDING --> [*]: end_call deadline
```

## Setup

### Static web app

Serve `web/` locally with any static HTTP server. No package install or build step is needed; Node's built-in test runner runs the web tests.

```sh
python3 -m http.server 8000 --directory web
```

Visit `http://localhost:8000` and choose **Join class** for keyless mock mode. For live mode, open the Gemini setup, enter a restricted low-limit API key, and join. The key is sent directly to Google for token provisioning and is not written to browser storage; the page clears the input when joining starts.

### Optional local shared-board service

Python 3.11 or newer is required. Runtime dependencies are pinned in `requirements.txt`.

```sh
python3 -m venv .venv
. .venv/bin/activate
python -m pip install -r requirements.txt
cp .env.example .env
python server.py
```

Keep the default host on loopback for a local demo. The web page can connect to `ws://127.0.0.1:8780/board` only when served from localhost. For a remote installation, use a TLS reverse proxy, set `BOARD_ALLOWED_ORIGINS` to the exact HTTPS page origin(s), and enter the resulting `wss://your-host/board` URL in the board panel. Do not expose the sample development server directly to the internet. Vercel hosts only the static app; it does not run this Python board server.

Each board is limited to 24 simultaneous connections and 100 items. Room codes must be 16–48 characters; generated codes are 48-character random values. Items have bounded fields and are discarded when the last connection leaves. The board service has no authentication beyond possession of the room code, no persistence, and no built-in rate limiter or abuse reporting; a public multi-user service needs those controls before general use.

## Deploy the static room to Vercel

Create a Vercel project with `web/` as its root directory, use a static/no-build setup, leave the build command empty, and use `.` as the output directory. `web/vercel.json` supplies security headers. No environment variables are required for the static mock or Gemini voice mode. No deployment has been performed from this checkout.

For shared boards, separately operate a board server behind TLS and allowlist the exact Vercel deployment origin in `BOARD_ALLOWED_ORIGINS`. The Vercel page accepts only `wss://` endpoints. Vercel does not host or proxy the Python service.

## Security and data handling

- There is no login, account system, server-side API key storage, or analytics.
- Use a restricted, low-limit Gemini key and revoke it after use. Browser credentials can still be inspected by someone with access to the device.
- Live microphone audio and provider-side processing go directly to Gemini under its terms. The local mock sends no audio off-device.
- Board notes stay in the page unless the user explicitly connects a shared board. Connected board items go to the selected endpoint and are visible to anyone with that room code. The board server stores them in memory while a client is connected and deletes the room after the last client leaves.
- `web/` uses a Content Security Policy with same-origin scripts/styles and allows Gemini HTTPS/WebSocket access plus secure WebSocket connections for a user-selected shared-board server. It has no third-party scripts or analytics. Board content is created through validated DOM APIs and text nodes.
- There are no bundled vendor images, fonts, icons, or scripts. Python runtime dependency versions and license notices are listed in `requirements.txt` and `THIRD_PARTY_NOTICES`.

## Engineering problems

- **Latency:** microphone framing, network travel, provider response, and playback all add delay. No benchmark or latency figure is claimed.
- **Interruption:** the browser flushes queued playback when Gemini reports an interruption and when the floor changes. Provider detection and cancellation remain unverified in a real call.
- **Noisy audio:** the browser requests echo cancellation and noise suppression and replaces very quiet frames with silence. This simple gate can clip soft speech; device acoustics and browser processing have not been evaluated.
- **Turn segmentation:** the extracted PCM16 segmenter is an adaptive energy baseline, not speech recognition. Noise, music, clipping, and silence can create poor boundaries. The static live page relies on provider turn handling instead.
- **Hallucinated rosters:** the current room has one learner and three configured AI voices; it does not discover or verify human participants. Future participant rosters need explicit identity and consent design.
- **Shared-board abuse:** a room code is a bearer secret, and the sample service has no durable auth, rate limiting, or moderation. Do not present it as a public classroom service.
- **Provider availability:** mock mode works offline. Live mode depends on Gemini access, browser microphone permissions, network policy, and current provider availability.

## Status

| Area | Status |
| --- | --- |
| Static room, mock teacher and classmates, named calls, one floor owner, discussion round | Implemented; Node tests cover mock routing, failure progression, and Leave cleanup; manual browser checks remain |
| Gemini Live browser sessions | Implemented with separate on-demand sessions and short-lived tokens; fake-socket tests pass; no real-key call run |
| Validated notes, equations, diagrams, and step cards | Implemented and tested in browser and Python validators; safe text/DOM rendering |
| Shared board | Implemented over optional aiohttp WebSocket service with schema validation, snapshots, broadcast, clear, origin allowlist, and bounded in-memory rooms; Python WebSocket integration test awaits host run |
| Interruption and noisy-audio baseline | Implemented: provider interruption/floor changes flush queued audio; browser requests echo/noise suppression and gates quiet frames; Node tests pass; live acoustic validation remains |
| Python teacher/guest interfaces, PCM16 segmenter, duplex bridge, turn policy | Extracted and unit-tested (`turn_policy.py` is not yet wired into the web room, and the bridge/segmenter are not connected to the browser's Gemini bridge) |
| Accounts, participant roster, audio recording, document import | Not implemented |
| Public hosted board service and multi-user abuse controls | Not implemented; users must self-host the optional board server, and the sample has no authentication or rate limiting |

## Roadmap

1. Run the host-only Python WebSocket integration test and manually inspect the UI on desktop/mobile.
2. Validate a real-key multi-voice call, interruption, and quiet-frame handling with a documented method before making acoustic claims.
3. Add authentication, rate limits, and room lifecycle controls before operating any public shared-board service.
4. Consider local document import as a separate removable module after the spoken class is reliable.

## License

Quarterclass is licensed under Apache-2.0; see [`LICENSE`](LICENSE). Third-party runtime notices are in [`THIRD_PARTY_NOTICES`](THIRD_PARTY_NOTICES).
