import './board.js';

const API_BASE = 'https://generativelanguage.googleapis.com/v1beta';
const LIVE_MODEL = 'gemini-4-live';
const LIVE_SOCKET = 'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained';

export function validateBoardItem(value) {
  if (!value || typeof value !== 'object' || value.kind !== 'note' || typeof value.text !== 'string') return null;
  const text = value.text.trim();
  if (!text || text.length > 500) return null;
  return { kind: 'note', text };
}

export function makeBoardItem(text) {
  return validateBoardItem({ kind: 'note', text });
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

  async connect(apiKey) {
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
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          systemInstruction: { parts: [{ text: 'You are a clear, patient class teacher. Explain ideas conversationally. Do not claim to write to a board; the learner controls the board.' }] },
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
  constructor() {
    this.readyState = 0;
    this.sent = [];
    queueMicrotask(() => { this.readyState = 1; this.onopen?.(); });
  }
  send(raw) {
    this.sent.push(raw);
    const message = JSON.parse(raw);
    if (message.setup) queueMicrotask(() => this.onmessage?.({ data: JSON.stringify({ setupComplete: {} }) }));
    if (message.realtimeInput?.text) {
      const text = message.realtimeInput.text;
      queueMicrotask(() => this.onmessage?.({ data: JSON.stringify({ serverContent: { outputTranscription: { text: `Let's explore ${text}. What part feels most useful?` }, turnComplete: true } }) }));
    }
  }
  close() { this.readyState = 3; this.onclose?.(); }
}

export class MockRoom {
  constructor({ onEvent = () => {} } = {}) { this.onEvent = onEvent; this.socket = new MockSocket(); }
  async connect() {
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
  const keyField = $('#api-key'), remember = $('#remember-key'), modeLabel = $('#mode-label');
  const providerSetup = $('#provider-setup');
  let active = false, muted = false, stream = null, context = null, processor = null, source = null;
  let room = null, live = false, playbackAt = 0;

  const setStatus = (message, state = 'connected') => { status.textContent = message; status.dataset.state = state; };
  const addBoard = (speaker, text) => {
    if (speaker === 'teacher') {
      const item = makeBoardItem(text);
      if (item) window.classBoard.add('teacher', item.text);
    } else window.classBoard.add('question', text.slice(0, 500));
  };

  function onRoomEvent(event) {
    if (event.type === 'ready') setStatus('Connected. Speak or type a question.');
    if (event.type === 'learner') addBoard('learner', event.text);
    if (event.type === 'teacher') { addBoard('teacher', event.text); setStatus('Teacher is responding.', 'speaking'); }
    if (event.type === 'audio') playAudio(event.data);
    if (event.type === 'turn-complete') setStatus('Listening. Ask another question when you are ready.');
    if (event.type === 'closed' && active) setStatus('Room connection ended. Leave and join again.', 'error');
    if (event.type === 'error') setStatus(event.error.message, 'error');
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
      node.start(playbackAt); playbackAt += buffer.duration;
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
      if (active && !muted && live) room?.sendAudio(encodePcm16(downsample(event.inputBuffer.getChannelData(0), context.sampleRate, 16000)));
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
        if (remember.checked) sessionStorage.setItem('quarterclass-api-key', key);
        else sessionStorage.removeItem('quarterclass-api-key');
        room = new GeminiRoom({ onEvent: onRoomEvent });
        setStatus('Connecting directly to Gemini Live…', 'connecting');
        await room.connect(key);
        keyField.value = '';
        $('#teacher-name').textContent = 'Gemini Live teacher';
        $('#teacher-detail').textContent = 'Live audio · sent directly from this browser';
        modeLabel.textContent = 'Live mode · browser to Gemini';
      } else {
        room = new MockRoom({ onEvent: onRoomEvent });
        await room.connect();
        $('#teacher-name').textContent = 'Mock teacher';
        $('#teacher-detail').textContent = 'Local replies · no key or network';
        modeLabel.textContent = 'Mock room · no key';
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

  function ask(text) {
    const clean = text.trim().slice(0, 1000);
    if (!clean || !room) return;
    window.classBoard.add('question', clean);
    room.sendText(clean);
    question.value = '';
    setStatus('Question sent.');
  }

  function stopRoom() {
    active = false; room?.close(); room = null; live = false;
    processor?.disconnect(); source?.disconnect(); processor = source = null;
    stream?.getTracks().forEach((track) => track.stop()); stream = null;
    context?.close(); context = null; playbackAt = 0;
    dot.dataset.on = 'false';
  }

  function leaveRoom() {
    stopRoom(); muted = false;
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
  remember.addEventListener('change', () => {
    if (remember.checked && keyField.value) sessionStorage.setItem('quarterclass-api-key', keyField.value);
    else sessionStorage.removeItem('quarterclass-api-key');
  });
  keyField.addEventListener('input', () => {
    if (remember.checked) sessionStorage.setItem('quarterclass-api-key', keyField.value);
  });
  const savedKey = sessionStorage.getItem('quarterclass-api-key');
  if (savedKey) { keyField.value = savedKey; remember.checked = true; }
}

if (typeof document !== 'undefined') initPage();
