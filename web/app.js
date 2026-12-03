import './board.js';
import { validateBoardItem } from './board-schema.js';
import { Classroom, VOICES, parseRoomCommand } from './classroom.js';
import { BoardSync } from './board-sync.js';

export { validateBoardItem };

const API_BASE = 'https://generativelanguage.googleapis.com/v1beta';
const LIVE_MODEL = 'gemini-4-live';
const LIVE_SOCKET = 'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained';

export function makeBoardItem(text) {
  return validateBoardItem({ kind: 'note', text });
}

export function gateQuietAudio(samples, threshold = 0.008) {
  if (!(samples instanceof Float32Array) || !samples.length) return samples;
  if (isSpeechFrame(samples, threshold)) return samples;
  return new Float32Array(samples.length);
}

export function isSpeechFrame(samples, threshold = 0.008) {
  if (!(samples instanceof Float32Array) || !samples.length) return false;
  let energy = 0;
  for (const sample of samples) energy += sample * sample;
  return Math.sqrt(energy / samples.length) >= threshold;
}

export function flushForBargeIn(samples, hasQueuedAudio, flushPlayback) {
  const speech = isSpeechFrame(samples);
  if (speech && hasQueuedAudio) flushPlayback();
  return speech;
}

export function stopPlaybackQueue(nodes) {
  for (const node of nodes) { try { node.stop(); } catch (_) {} }
  return [];
}

export function encodePcm16(samples) {
  const bytes = new Uint8Array(samples.length * 2);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < samples.length; i += 1) {
    const sample = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(i * 2, sample < 0 ? sample * 32768 : sample * 32767, true);
  }
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

async function requestEphemeralToken(apiKey, fetchImpl) {
  const now = Date.now();
  const response = await fetchImpl(`${API_BASE}/auth_tokens`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
    body: JSON.stringify({
      uses: 1,
      expireTime: new Date(now + 5 * 60 * 1000).toISOString(),
      newSessionExpireTime: new Date(now + 60 * 1000).toISOString(),
      liveConnectConstraints: { model: `models/${LIVE_MODEL}` },
    }),
    cache: 'no-store',
  });
  if (!response.ok) throw new Error('Gemini could not create a short-lived session token. Check the key and its Live API access.');
  const result = await response.json();
  if (typeof result.name !== 'string' || !result.name.startsWith('auth_tokens/')) throw new Error('Gemini returned an invalid session token.');
  return result.name;
}

export class GeminiRoom {
  constructor({ fetchImpl = fetch, WebSocketImpl = WebSocket, onEvent = () => {} } = {}) {
    this.fetchImpl = fetchImpl;
    this.WebSocketImpl = WebSocketImpl;
    this.onEvent = onEvent;
    this.socket = null;
    this.opened = false;
  }

  async connect(apiKey, voice = { role: 'patient class teacher', voice: 'Aoede' }) {
    if (typeof apiKey !== 'string' || !apiKey.trim()) throw new Error('Enter your Gemini API key, or select mock mode.');
    const token = await requestEphemeralToken(apiKey.trim(), this.fetchImpl);
    return new Promise((resolve, reject) => {
      const url = `${LIVE_SOCKET}?access_token=${encodeURIComponent(token)}`;
      const socket = new this.WebSocketImpl(url);
      this.socket = socket;
      const timeout = setTimeout(() => {
        socket.close();
        reject(new Error('Gemini did not finish connecting. Check the key and try again.'));
      }, 15000);
      socket.onopen = () => {
        socket.send(JSON.stringify({ setup: {
          model: `models/${LIVE_MODEL}`,
          generationConfig: { responseModalities: ['AUDIO'] },
          speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice.voice || 'Aoede' } } },
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          systemInstruction: { parts: [{ text: `You are ${voice.role}. Speak naturally and briefly, in one or two sentences per turn. Stay in your role. Explain ideas conversationally. Do not claim to write to a board; the learner controls the board.` }] },
        } }));
      };
      socket.onmessage = (event) => {
        let message;
        try { message = JSON.parse(event.data); } catch (_) { return; }
        if (message.setupComplete) {
          this.opened = true;
          clearTimeout(timeout);
          resolve();
          this.onEvent({ type: 'ready' });
          return;
        }
        const content = message.serverContent;
        if (content?.interrupted) this.onEvent({ type: 'interrupted' });
        if (content?.inputTranscription?.text) this.onEvent({ type: 'learner', text: content.inputTranscription.text });
        if (content?.outputTranscription?.text) this.onEvent({ type: 'teacher', text: content.outputTranscription.text });
        for (const part of content?.modelTurn?.parts || []) {
          const inline = part.inlineData;
          if (inline?.mimeType?.startsWith('audio/pcm') && typeof inline.data === 'string') this.onEvent({ type: 'audio', data: inline.data, mimeType: inline.mimeType });
        }
        if (content?.turnComplete) this.onEvent({ type: 'turn-complete' });
        if (message.error) {
          clearTimeout(timeout);
          const error = new Error('Gemini ended the session. Check API access or try again.');
          this.onEvent({ type: 'error', error });
          if (!this.opened) reject(error);
        }
      };
      socket.onerror = () => {
        clearTimeout(timeout);
        const error = new Error('Could not connect to Gemini Live. Check network access and key permissions.');
        if (!this.opened) reject(error);
        this.onEvent({ type: 'error', error });
      };
      socket.onclose = () => {
        clearTimeout(timeout);
        this.opened = false;
        this.onEvent({ type: 'closed' });
      };
    });
  }

  sendAudio(base64Pcm) {
    if (this.socket?.readyState !== 1) return;
    this.socket.send(JSON.stringify({ realtimeInput: { audio: { data: base64Pcm, mimeType: 'audio/pcm;rate=16000' } } }));
  }

  sendText(text) {
    if (this.socket?.readyState !== 1) return;
    this.socket.send(JSON.stringify({ realtimeInput: { text } }));
  }

  close() {
    this.opened = false;
    this.socket?.close();
    this.socket = null;
  }
}

export class MockSocket {
  constructor(voice = { name: 'Teacher' }) {
    this.readyState = 0;
    this.sent = [];
    this.voice = voice;
    queueMicrotask(() => { this.readyState = 1; this.onopen?.(); });
  }
  send(raw) {
    this.sent.push(raw);
    const message = JSON.parse(raw);
    if (message.setup) queueMicrotask(() => this.onmessage?.({ data: JSON.stringify({ setupComplete: {} }) }));
    if (message.realtimeInput?.text) {
      const text = message.realtimeInput.text;
      const reply = this.voice.id === 'mira'
        ? `I’m wondering about ${text}. Could we test it with a small example?`
        : this.voice.id === 'leo'
          ? `Let’s check the reasoning in ${text}, one step at a time.`
          : `Let's explore ${text}. What part feels most useful?`;
      queueMicrotask(() => this.onmessage?.({ data: JSON.stringify({ serverContent: { outputTranscription: { text: reply }, turnComplete: true } }) }));
    }
  }
  close() { this.readyState = 3; this.onclose?.(); }
}

export class MockRoom {
  constructor({ onEvent = () => {}, voice = { id: 'teacher', name: 'Teacher' } } = {}) { this.onEvent = onEvent; this.voice = voice; this.socket = new MockSocket(voice); }
  async connect(_key, voice = this.voice) {
    this.voice = voice;
    this.socket.voice = voice;
    this.socket.onmessage = (event) => {
      const message = JSON.parse(event.data);
      if (message.setupComplete) this.onEvent({ type: 'ready' });
      const text = message.serverContent?.outputTranscription?.text;
      if (text) this.onEvent({ type: 'teacher', text });
      if (message.serverContent?.turnComplete) this.onEvent({ type: 'turn-complete' });
    };
    await new Promise((resolve) => { this.socket.onopen = () => { this.socket.send(JSON.stringify({ setup: { model: 'mock' } })); resolve(); }; });
  }
  sendText(text) { this.socket.send(JSON.stringify({ realtimeInput: { text } })); }
  sendAudio() {}
  close() { this.socket.close(); }
}

function initPage() {
  const $ = (selector) => document.querySelector(selector);
  const join = $('#join'), mute = $('#mute'), leave = $('#leave'), status = $('#status');
  const form = $('#ask-form'), question = $('#question'), dot = $('#connection-dot');
  const keyField = $('#api-key'), modeLabel = $('#mode-label');
  const providerSetup = $('#provider-setup');
  const sharedBoard = new BoardSync({
    onStatus: (message, isError = false) => {
      $('#shared-board-status').textContent = message;
      $('#shared-board-status').dataset.state = isError ? 'error' : 'connected';
    },
    onRemote: (message) => {
      if (message.type === 'snapshot') {
        window.classBoard.applyRemoteClear();
        for (const card of message.items) window.classBoard.applyRemote(card.speaker, card.item);
      } else if (message.type === 'add') window.classBoard.applyRemote(message.card.speaker, message.card.item);
      else if (message.type === 'clear') window.classBoard.applyRemoteClear();
    },
  });
  let active = false, muted = false, stream = null, context = null, processor = null, source = null;
  let room = null, live = false, playbackAt = 0, playbackNodes = [];

  const setStatus = (message, state = 'connected') => { status.textContent = message; status.dataset.state = state; };
  const addBoard = (speaker, text) => {
    if (speaker === 'teacher') {
      const item = makeBoardItem(text);
      if (item) window.classBoard.add('teacher', item.text);
    } else window.classBoard.add('question', text.slice(0, 500));
  };

  function onRoomEvent(event) {
    if (event.voiceId && ['teacher', 'audio', 'turn-complete', 'interrupted'].includes(event.type) && event.voiceId !== room?.floor) return;
    if (event.type === 'ready') setStatus('Connected. Speak or type a question.');
    if (event.type === 'learner') addBoard('You', event.text);
    if (event.type === 'teacher') { addBoard(event.voice?.name || 'Class voice', event.text); setStatus(`${event.voice?.name || 'Class voice'} is responding.`, 'speaking'); }
    if (event.type === 'audio' && event.voiceId === room?.floor) playAudio(event.data);
    if (event.type === 'turn-complete') setStatus('Listening. Ask another question when you are ready.');
    if (event.type === 'interrupted') { flushPlayback(); setStatus('Your voice interrupted the reply. Listening to you.'); }
    if (event.type === 'floor') { flushPlayback(); $('#floor-owner').textContent = event.voice.name; setStatus(`${event.voice.name} has the floor.`); }
    if (event.type === 'voice-silent') setStatus(`${event.voice.name} was quiet; continuing the discussion.`, 'connecting');
    if (event.type === 'discussion-complete') setStatus('Discussion round complete. The teacher has the floor.');
    if (event.type === 'error') setStatus(event.error.message, 'error');
    if (event.type === 'closed' && active) setStatus('Room connection ended. Leave and join again.', 'error');
  }

  function flushPlayback() {
    playbackNodes = stopPlaybackQueue(playbackNodes); playbackAt = context?.currentTime || 0;
  }

  async function playAudio(data) {
    if (!context) return;
    try {
      const raw = atob(data), samples = new Int16Array(raw.length / 2);
      for (let i = 0; i < samples.length; i += 1) samples[i] = (raw.charCodeAt(i * 2) | (raw.charCodeAt(i * 2 + 1) << 8));
      const buffer = context.createBuffer(1, samples.length, 24000);
      const channel = buffer.getChannelData(0);
      for (let i = 0; i < samples.length; i += 1) channel[i] = (samples[i] < 32768 ? samples[i] : samples[i] - 65536) / 32768;
      const node = context.createBufferSource(); node.buffer = buffer; node.connect(context.destination);
      playbackAt = Math.max(playbackAt, context.currentTime);
      node.onended = () => { playbackNodes = playbackNodes.filter((activeNode) => activeNode !== node); };
      node.start(playbackAt); playbackAt += buffer.duration; playbackNodes.push(node);
    } catch (_) { setStatus('Received audio could not be played. Check browser audio support.', 'error'); }
  }

  function downsample(samples, inputRate, outputRate) {
    if (outputRate >= inputRate) return samples;
    const ratio = inputRate / outputRate, length = Math.floor(samples.length / ratio), result = new Float32Array(length);
    for (let i = 0; i < length; i += 1) {
      const start = Math.floor(i * ratio), end = Math.floor((i + 1) * ratio);
      let total = 0;
      for (let j = start; j < end; j += 1) total += samples[j];
      result[i] = total / Math.max(1, end - start);
    }
    return result;
  }

  async function startMicrophone() {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true }, video: false });
    context = new AudioContext();
    await context.resume();
    source = context.createMediaStreamSource(stream);
    processor = context.createScriptProcessor(2048, 1, 1);
    processor.onaudioprocess = (event) => {
      if (active && !muted && live) {
        const samples = downsample(event.inputBuffer.getChannelData(0), context.sampleRate, 16000);
        flushForBargeIn(samples, playbackNodes.length > 0, flushPlayback);
        room?.sendAudio(encodePcm16(gateQuietAudio(samples)));
      }
    };
    source.connect(processor);
    processor.connect(context.destination);
  }

  async function joinRoom() {
    join.disabled = true;
    setStatus('Requesting microphone…', 'connecting');
    try {
      live = providerSetup.open && keyField.value.trim().length > 0;
      if (live) {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('Microphone access requires a secure browser connection.');
        await startMicrophone();
        const key = keyField.value.trim();
        keyField.value = '';
        room = new Classroom({ onEvent: onRoomEvent, roomFactory: (_voice, options) => {
          const liveRoom = options.live ? new GeminiRoom({ onEvent: options.onEvent }) : new MockRoom({ onEvent: options.onEvent, voice: _voice });
          liveRoom.onTurnComplete = () => {};
          return liveRoom;
        } });
        setStatus('Connecting directly to Gemini Live…', 'connecting');
        await room.join({ live: true, apiKey: key });
        $('#teacher-name').textContent = 'Gemini Live teacher';
        $('#teacher-detail').textContent = 'Teacher plus optional classmates · live audio sent directly from this browser';
        modeLabel.textContent = 'Live mode · browser to Gemini';
      } else {
        room = new Classroom({ onEvent: onRoomEvent, roomFactory: (voice, options) => new MockRoom({ onEvent: options.onEvent, voice }) });
        await room.join();
        $('#teacher-name').textContent = 'Mock teacher';
        $('#teacher-detail').textContent = 'Teacher and two classmates · local replies, no key or network';
        modeLabel.textContent = 'Mock room · 3 voices · no key';
      }
      active = true;
      providerSetup.open = false;
      join.hidden = true; mute.disabled = leave.disabled = false; form.hidden = false; dot.dataset.on = 'true';
      mute.hidden = !live;
      setStatus(live ? 'Connected. Speak or type a question.' : 'Connected to the local mock. Type a question to try it.');
    } catch (error) {
      stopRoom();
      join.disabled = false;
      setStatus(error.message || 'Could not join. Check microphone permission and try again.', 'error');
    }
  }

  async function ask(rawText) {
    if (!room) return;
    const command = parseRoomCommand(rawText);
    if (!command) return;
    try {
      if (command.type === 'call') await room.call(command.name);
      if (command.type === 'discuss') await room.discuss();
      if (command.type === 'ask') {
        window.classBoard.add('You', command.text);
        await room.ask(command.name, command.text);
        setStatus(`Question sent to ${room.voice(command.name).name}.`);
      }
      question.value = '';
    } catch (error) { setStatus(error.message, 'error'); }
  }

  function stopRoom() {
    active = false; room?.leave(); room = null; live = false; flushPlayback();
    processor?.disconnect(); source?.disconnect(); processor = source = null;
    stream?.getTracks().forEach((track) => track.stop()); stream = null;
    context?.close(); context = null; playbackAt = 0; playbackNodes = [];
    dot.dataset.on = 'false';
  }

  function leaveRoom() {
    stopRoom(); sharedBoard.disconnect(); $('#disconnect-board').hidden = true; muted = false;
    join.hidden = false; join.disabled = false; mute.disabled = leave.disabled = true;
    mute.hidden = false;
    mute.textContent = 'Mute microphone'; form.hidden = true;
    setStatus('You left the class. Join again whenever you like.', 'ended');
  }

  join.addEventListener('click', joinRoom);
  leave.addEventListener('click', leaveRoom);
  mute.addEventListener('click', () => {
    muted = !muted;
    stream?.getAudioTracks().forEach((track) => { track.enabled = !muted; });
    mute.textContent = muted ? 'Unmute microphone' : 'Mute microphone';
    setStatus(muted ? 'Microphone muted.' : 'Listening.');
  });
  form.addEventListener('submit', (event) => { event.preventDefault(); ask(question.value); });
  $('#shared-board-form').addEventListener('submit', (event) => {
    event.preventDefault();
    try {
      sharedBoard.connect($('#board-endpoint').value, $('#board-room-code').value.trim());
      $('#disconnect-board').hidden = false;
    } catch (error) { $('#shared-board-status').textContent = error.message; $('#shared-board-status').dataset.state = 'error'; }
  });
  $('#disconnect-board').addEventListener('click', () => { sharedBoard.disconnect(); $('#disconnect-board').hidden = true; });
  $('#generate-board-code').addEventListener('click', () => {
    if (!globalThis.crypto?.getRandomValues) {
      $('#shared-board-status').textContent = 'Secure random codes require HTTPS or localhost.';
      $('#shared-board-status').dataset.state = 'error';
      return;
    }
    const bytes = crypto.getRandomValues(new Uint8Array(24));
    $('#board-room-code').value = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  });
  document.addEventListener('quarterclass:board-add', (event) => sharedBoard.add(event.detail.speaker, event.detail.item));
  document.addEventListener('quarterclass:board-clear', () => sharedBoard.clear());
}

if (typeof document !== 'undefined') initPage();
