# Quarterclass

Quarterclass is a small room for a spoken class: join, ask a question, and collect useful ideas on a shared board. It aims to make a live class feel direct and easy to follow while keeping the room boundary understandable: the page owns the microphone, the teacher gets only the current session, and board notes stay in the open page.

Demo video: [watch on YouTube](https://youtu.be/a6Nwhw_aJo0) (a concept demo with staged scenes; the published code does less than the video shows).

Try the early browser room: <https://quarterclass.vercel.app>

## Features

- A local mock room that opens without a key or provider connection.
- A static browser room in `web/` that can be hosted on Vercel without a Quarterclass server.
- Optional direct browser connection to Gemini Live using the visitor's own API key.
- Microphone permission, mute, leave, typed questions, live audio, and a session-only board.
- A provider-neutral `Teacher` and `Guest` interface, PCM16 turn segmentation, and bounded duplex audio bridge as extracted Python components.
- No login, account, analytics, third-party browser bundle, audio recording, or server-side key storage.

## Architecture

```mermaid
flowchart LR
  Visitor[Visitor browser] -->|microphone audio| Room[Web room]
  Room -->|mock mode: local reply| Mock[Local mock teacher]
  Room -->|live mode: short-lived session token + audio| Gemini[Gemini Live API]
  Gemini -->|voice + transcript| Room
  Room -->|validated plain-text notes| Board[Session-only board]
  subgraph Extracted Python components
    Segmenter[PCM16 turn segmenter] --> Bridge[Bounded duplex audio bridge]
    Bridge --> Contracts[Teacher / guest contracts]
  end
```

The Vercel app in `web/` is static HTML, CSS, and JavaScript. It has no server routes or server functions. Mock mode is local to the page. In live mode, the browser sends the key in a request header to Gemini's token provisioning endpoint, receives a short-lived, single-use token, and opens a WebSocket directly to Gemini. The long-lived API key is not sent to this site's server or placed in a URL. Gemini's documented WebSocket protocol carries the short-lived token as an `access_token` URL parameter. The page does not log either credential. Provider audio is sent directly from the browser to Gemini; it never passes through a Quarterclass server.

The separate root `server.py` is a local aiohttp mock room. It is not needed by `web/` or Vercel. The Python modules are extracted pieces and are not connected to the static room.

## How a call works

1. Open the page and choose the local mock, or open the live setup and enter a Gemini API key.
2. Joining requests microphone access. The browser captures mono audio, converts it to 16 kHz PCM16, and sends frames either to the in-page mock or directly to Gemini Live.
3. Gemini returns audio and optional input/output transcriptions. The browser plays the audio; the board adds bounded plain-text notes using DOM text nodes.
4. Mute disables the microphone track. Leave closes the socket, stops microphone tracks, and clears audio resources. The board is only in the current page session.

The live provider flow has a fake-WebSocket test, but a real-key call has not been run. The mock mode demonstrates the page and its room controls without a provider key. Browser support for microphone access and audio playback can vary; use HTTPS (Vercel provides it) or localhost.

## Run locally

### Static Vercel app

Open `web/index.html` through a local static server or deploy `public/web/` as the Vercel project root. No package installation or build step is needed. The `web/package.json` test command uses Node's built-in test runner.

```sh
cd public/web
python3 -m http.server 8000
```

Visit `http://localhost:8000`. Use the mock room for a no-key walkthrough. For live mode, open “Use a live teacher with my Gemini key”, enter a Gemini API key, then join. The API key is kept in memory by default. The optional checkbox stores it in `sessionStorage` until the tab closes.

### Local Python mock

Requires Python 3.11 or newer. The runtime dependencies are pinned in `requirements.txt`.

```sh
cd public
python3 -m venv .venv
. .venv/bin/activate
python -m pip install -r requirements.txt
cp .env.example .env
python server.py
```

Open the printed localhost URL. This server supports the local mock only; it does not accept provider credentials or proxy audio.

## Deploy the static room to Vercel

Create a Vercel project with `public/web/` as its root directory. Use the static/no-build preset, leave the build command empty, and use `.` as the output directory. `vercel.json` supplies the security headers and a Content Security Policy restricted to the site and Gemini's API hosts. No environment variables are required. Do not deploy the Python server as part of this project.

## Security and data handling

- There is no login, account system, key store on a Quarterclass server, or analytics.
- Use a restricted, low-limit key. The browser uses it only to request a short-lived token; it is not placed in the WebSocket URL or logged by this code. Browser credentials can still be inspected by someone with access to the device. Revoke the key after use.
- The WebSocket carries Gemini's short-lived token in its URL because that is the documented raw WebSocket authentication flow. The page does not print or log this token.
- Live microphone audio and any provider-side processing go directly to Gemini under its terms. Review the provider's current data handling before using live mode. The local mock sends no audio off-device.
- No audio, transcript, or board note is retained by Quarterclass after the page session. Browser memory and provider handling are outside that guarantee.
- CSP disallows third-party scripts, frames, form targets, and connections except the Gemini API needed for live mode. Model text is rendered with `textContent`, never interpreted as HTML.
- There are no bundled vendor images, fonts, icons, or scripts. Runtime Python dependencies and notices are listed separately.

## Engineering problems

- **Latency:** microphone framing, network travel, provider response, and audio playback all add delay. No benchmark or latency number is claimed.
- **Interruption:** the browser can mute or leave immediately, but the first live browser adapter does not yet implement polished barge-in cancellation or provider audio queue flushing.
- **Noisy audio:** the browser requests echo cancellation and noise suppression, but room acoustics, device selection, and browser processing can still affect recognition.
- **Turn segmentation:** the extracted PCM16 segmenter is an adaptive energy baseline, not speech recognition. Noise, music, clipped words, or silence can lead to poor boundaries. The static live page currently relies on provider turn handling rather than that Python segmenter.
- **Hallucinated rosters:** this first room has one teacher and no roster discovery. Future guest voices must be opt-in and receive only explicitly routed turns.
- **Provider availability:** the mock works offline; a real-key connection depends on Gemini Live access, browser microphone permission, network policy, and current provider availability.

## Status

| Area | Status |
| --- | --- |
| Static Vercel room shell, mock teacher, board, controls | Works in the browser code; fake-socket tests cover the mock flow, manual browser rendering is still needed |
| Gemini Live direct browser session, audio input/output, transcription | Implemented in `web/`; fake WebSocket and protocol tests pass; real-key call not run |
| API key and short-lived token handling | Implemented in `web/`; API key stays in browser memory by default and is sent to Gemini in a request header; ephemeral token is used for the WebSocket |
| Provider-neutral teacher and optional guest interfaces | Extracted; not connected to the static web room |
| PCM16 energy turn segmentation and bounded duplex audio bridge | Extracted and unit-tested; not connected to the static web room or a live server adapter |
| Python localhost mock room and session board | Works as a local demo; not a hosted multi-user server |
| Shared rooms, guest handoff, provider interruption recovery, document import | Planned |
| Recording and transcript persistence | Not included |

## Roadmap

1. Exercise the static room manually across browsers and mobile layouts, including permission denial and provider failure states.
2. Validate a real-key Gemini Live call, measure latency with a documented method, and improve interruption and reconnection behavior.
3. Add shared rooms and opt-in guest handoff only after session authorization and consent are designed.
4. Consider local document import and study tools as separate, removable modules.

## License

Quarterclass is licensed under Apache-2.0; see [`LICENSE`](LICENSE). Third-party runtime notices are in [`THIRD_PARTY_NOTICES`](THIRD_PARTY_NOTICES).
