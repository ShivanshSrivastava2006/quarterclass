# Quarterclass

Quarterclass is a small live voice classroom: a learner can ask a teacher and optional AI classmates a question, give one voice the floor, and keep class work on a structured board. The project explores a practical question: can a spoken class stay easy to follow when several voices, interruptions, and shared notes are involved? The current code is an early prototype, not a hosted classroom service.

Demo video: [watch on YouTube](https://youtu.be/vacRy3_PLU8) (a concept demo with staged scenes; the published code does less than the video shows).

Try the early browser room: <https://quarterclass.vercel.app>

## Features

- A keyless mock mode with a teacher and two named classmates.
- Optional direct browser sessions to Gemini Live, using the visitor's own API key.
- One voice owns the microphone floor at a time. Use `/call Mira`, `/to Leo: ...`, or `/discuss` for a sequential round.
- A validated board for notes, equations, diagrams, step cards, and evaluated determinants. Learners can highlight diagram boxes by node ID.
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

`web/` is static HTML, CSS, and JavaScript. Vercel can host it without Quarterclass server functions. The Python server is a separate optional process and is not required for mock or live voice mode. It provides the optional shared-board endpoint and serves a separate local mock demo at `/`. Microphone audio and provider credentials stay on the browser-to-Gemini path.

In live voice mode, the browser sends the long-lived key in an HTTPS request header to Gemini's token provisioning endpoint, then opens a WebSocket directly to Gemini with a short-lived token. The key is not sent to a Quarterclass server or placed in a URL. Gemini's raw WebSocket authentication flow uses the short-lived token in its WebSocket URL; the page does not log it.

The shared-board server accepts only configured browser origins (loopback origins are allowed for local development by default). For remote use, configure exact allowed origins and put the server behind TLS so browsers can connect using `wss://`. The page can generate a 48-character random room code. A room code grants access to that board and should be treated as a shared secret. The server keeps board items in memory only while at least one client is connected; it has no user accounts, durable storage, or audio path. Anyone who obtains the room code can read and edit that room.

## How a call works

1. Open the page and join the local mock, or open live setup and enter a restricted Gemini API key.
2. In live mode, the browser asks for microphone permission, captures mono audio, converts it to 16 kHz PCM16, and sends frames to the current floor owner's provider session. Other voice sessions open when called.
3. `/call Mira` changes the floor, `/to Leo: ...` directs a typed turn, and `/discuss` visits each voice in order. A failed or silent voice is skipped after a bounded wait. Changing floor stops audio already queued for the prior voice.
4. Gemini returns audio and optional transcriptions. Provider interruption events stop queued playback. The board splits long transcripts across bounded note cards.
5. To share board updates, participants connect to the same `wss://…/board` endpoint and room code. Only validated board schema data is sent to this separate service. Leaving closes all live voice sessions, microphone capture, and the shared-board connection.

The mock supports a no-key walkthrough with scripted replies. The live Teacher receives the [teaching prompt](web/teacher-prompt.js), which asks for 6–10 sentences and a single closing question when a learner asks to be taught. It asks for intuition, an assumption to examine, an analogy, and history when relevant. It keeps small talk brief. The prompt guides the live model, and the app does not enforce sentence counts. During a discussion round, incoming audio and captions refresh the inactivity timer. The room waits for queued audio to finish before handing the floor to the next voice.

The classmates have independent sessions. The live room has no Teacher voice fallback. Gemini Live supplies the live transcripts, and the separate local demo uses the browser's speech recognition when available. Neither demo has a separate cloud transcription adapter, or search, and the local hearing model below is not connected to them.

## Structured board

Open **Add or highlight board work** in the browser room and submit a JSON item. The form is also available in mock mode. Learners enter board items manually. The Teacher can suggest work to put on the board, and automatic board editing is not wired in.

- Diagram and step cards show up to seven wrapping boxes. A diagram shows the original IDs under its labels.
- To highlight boxes in the latest diagram, submit `{"kind":"highlight","nodeIds":["read-the-gauge"]}` with IDs shown on that card. A highlight adds marks to existing boxes. Shared highlights are broadcast as separate operations and included with their target diagram in snapshots.
- A determinant card accepts a square integer matrix from 1×1 to 5×5 with entries from −999 through 999. For example, `{"kind":"determinant","matrix":[[1,2],[3,4]]}` displays the matrix with its result, `det(A) = -2`.
- The form and shared-board service report rejected operations. Rejection logs record the reason without including submitted board text or room codes.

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

## Lesson pieces

These parts come from a private study room that turns notes into a spoken lesson. They run on their own and are not yet connected to the browser room above.

| Part | What it does |
| --- | --- |
| [`quarterclass/lesson_writer.py`](quarterclass/lesson_writer.py) | Turns notes into a spoken lesson: opening, overview, then topics written side by side, each with one running example, board hints and questions. You pass in `ask(prompt, form, tokens)`, so any language model works. |
| [`quarterclass/hearing.py`](quarterclass/hearing.py) | Speech to text on your own computer, with live partial words and a backup recogniser that gets the whole sound if the local one fails. |
| [`quarterclass/voice.py`](quarterclass/voice.py) | A local tutor voice. `voice_words()` turns "989 teraFLOP/s" or "x²" into words a person would say, and needs only Python. |
| [`web/mathtools/`](web/mathtools/) | Maths and computer science pictures drawn from small JSON files, with no other libraries. 31 example scenes. |

To see the pictures, run `python3 -m http.server 8000 --directory web` and open <http://localhost:8000/mathtools/>. Formulas show as plain TeX unless you add KaTeX to the page.

### Local speech models

The model files are not in this repository. The hearing model alone is about 630 MB, and GitHub refuses ordinary files over 100 MB. The setup below is the one the study room uses, on Linux:

```sh
# Hearing: NVIDIA Nemotron speech streaming, English, packaged for sherpa-onnx (464 MB download)
H=~/.local/share/quarterclass/hearing
mkdir -p $H/model && python3 -m venv $H/env && $H/env/bin/pip install sherpa-onnx==2.0.4 numpy
curl -L https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-nemotron-speech-streaming-en-0.6b-160ms-int8-2026-04-25.tar.bz2 | tar xj -C $H/model

# Voice: Phonon 31M English, voice "Harper" (about 100 MB, fetched from Hugging Face on first use)
V=~/.local/share/quarterclass/voice
python3 -m venv $V && $V/bin/pip install ptts==0.10.2 numpy
$V/bin/python -c "import ptts; list(ptts.TTS(lang='en', voice='Harper').stream('Ready.'))"
```

| Model | Licence |
| --- | --- |
| [Nemotron speech streaming 0.6B](https://huggingface.co/nvidia/nemotron-speech-streaming-en-0.6b) | [NVIDIA Open Model License](https://www.nvidia.com/en-us/agreements/enterprise-software/nvidia-open-model-license/) |
| [Phonon 31M English](https://huggingface.co/gradium/phonon-31m-en) and its [voices](https://huggingface.co/gradium/phonon-voices) | Apache-2.0. Other Phonon models are non-commercial (CC BY-NC 4.0). |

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
| Structured board | Notes, equations, diagrams, steps, determinants, and separate highlight operations. JavaScript and Python tests cover validation, and a browser fixture checks layout at 1280 px. |
| Shared board | Optional aiohttp WebSocket service with bounded in-memory rooms, schema validation, snapshots, broadcast, highlights, clear, and an origin allowlist. The WebSocket suite runs on the host. |
| Interruption and noisy-audio baseline | Implemented: provider interruption/floor changes flush queued audio; browser requests echo/noise suppression and gates quiet frames; Node tests pass; live acoustic validation remains |
| Python teacher/guest interfaces, PCM16 segmenter, duplex bridge, turn policy | Extracted and unit-tested (`turn_policy.py` is not yet wired into the web room, and the bridge/segmenter are not connected to the browser's Gemini bridge) |
| Accounts, participant roster, audio recording, document import | Not implemented |
| Public hosted board service and multi-user abuse controls | Not implemented; users must self-host the optional board server, and the sample has no authentication or rate limiting |

## Tests

```sh
(cd web && npm test)
python3 -m unittest tests.test_components tests.test_turn_policy
python3 -m pytest tests/test_lesson_writer.py tests/test_voice_and_hearing.py  # needs pytest
```

The WebSocket suite uses a local test listener. Run it on the host with `python3 -m unittest tests.test_room_socket`. For the browser layout check, open `/test/board-layout.html` on a local static server serving `web/`. The fixture uses a same-origin frame that the deployment's security headers disallow. It exercises the board form at 1280 px and displays the result.

## Roadmap

1. Run the host WebSocket suite and 1280 px layout fixture and inspect the mobile layout.
2. Validate a real-key multi-voice call, interruption, and quiet-frame handling with a documented method before making acoustic claims.
3. Add authentication, rate limits, and room lifecycle controls before operating any public shared-board service.
4. Consider local document import as a separate removable module after the spoken class is reliable.

## License

Quarterclass is licensed under Apache-2.0; see [`LICENSE`](LICENSE). Third-party runtime notices are in [`THIRD_PARTY_NOTICES`](THIRD_PARTY_NOTICES).
