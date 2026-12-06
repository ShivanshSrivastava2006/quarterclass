import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { GeminiRoom, MockRoom, flushForBargeIn, gateQuietAudio, isSpeechFrame, stopPlaybackQueue, validateBoardItem } from '../app.js';
import { Classroom, VOICES, parseRoomCommand } from '../classroom.js';
import { BoardSync, normalizeBoardEndpoint } from '../board-sync.js';
import { TEACHER_PROMPT } from '../teacher-prompt.js';
import { renderBoardItem } from '../board-schema.js';

class FakeSocket {
  static instance;
  constructor(url) { this.url = url; this.readyState = 0; this.sent = []; FakeSocket.instance = this; }
  send(raw) { this.sent.push(JSON.parse(raw)); }
  close() { this.readyState = 3; this.onclose?.(); }
  open() { this.readyState = 1; this.onopen?.(); }
  message(value) { this.onmessage?.({ data: JSON.stringify(value) }); }
}

test('Gemini connection keeps the long-lived key out of the WebSocket URL', async () => {
  let request;
  const room = new GeminiRoom({
    fetchImpl: async (url, options) => {
      request = { url, options };
      return { ok: true, json: async () => ({ name: 'auth_tokens/short-lived' }) };
    },
    WebSocketImpl: FakeSocket,
  });
  const connected = room.connect('restricted-test-key');
  await new Promise((resolve) => setImmediate(resolve));
  const socket = FakeSocket.instance;
  assert.equal(socket.url.includes('restricted-test-key'), false);
  assert.match(socket.url, /access_token=auth_tokens%2Fshort-lived/);
  assert.equal(request.options.headers['x-goog-api-key'], 'restricted-test-key');
  assert.equal(request.options.cache, 'no-store');
  socket.open();
  assert.equal(socket.sent[0].setup.model, 'models/gemini-4-live');
  assert.equal(socket.sent[0].setup.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName, 'Aoede');
  assert.equal(socket.sent[0].setup.systemInstruction.parts[0].text, TEACHER_PROMPT);
  assert.match(TEACHER_PROMPT, /6–10 sentences.*exactly one question/);
  for (const requirement of ['intuition', 'assumption', 'analogy', 'historical', 'small talk']) {
    assert.ok(TEACHER_PROMPT.includes(requirement));
  }
  socket.message({ setupComplete: {} });
  await connected;
  room.sendText('Why do seasons change?');
  assert.equal(socket.sent[1].realtimeInput.text, 'Why do seasons change?');
  room.close();
});

test('a classmate session keeps a brief role-specific prompt', async () => {
  const room = new GeminiRoom({
    fetchImpl: async () => ({ ok: true, json: async () => ({ name: 'auth_tokens/synthetic' }) }),
    WebSocketImpl: FakeSocket,
  });
  const connected = room.connect('synthetic', VOICES[1]);
  await new Promise((resolve) => setImmediate(resolve));
  const socket = FakeSocket.instance;
  socket.open();
  const [{ text }] = socket.sent[0].setup.systemInstruction.parts;
  assert.ok(text.includes(VOICES[1].role));
  assert.match(text, /briefly/);
  assert.doesNotMatch(text, /6–10 sentences/);
  socket.message({ setupComplete: {} });
  await connected;
  room.close();
});

test('visitor API keys have no browser storage controls or persistence code', async () => {
  const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  const app = await readFile(new URL('../app.js', import.meta.url), 'utf8');
  assert.doesNotMatch(html, /remember-key|sessionStorage|localStorage/i);
  assert.doesNotMatch(app, /sessionStorage|localStorage|console\.(?:log|info|warn|error)/i);
  assert.match(app, /headers: \{[^}]*'x-goog-api-key': apiKey/);
});

test('static placeholder uses DOM text APIs and never parses HTML', async () => {
  const board = await readFile(new URL('../../static/board.js', import.meta.url), 'utf8');
  assert.doesNotMatch(board, /innerHTML|insertAdjacentHTML/);
  assert.match(board, /placeholder\.append\(spark, message, hint\)/);
});

test('mock teacher connects and responds without fetch or a key', async () => {
  const events = [];
  const room = new MockRoom({ onEvent: (event) => events.push(event) });
  await room.connect();
  room.sendText('fractions');
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(events.some((event) => event.type === 'ready'), true);
  assert.equal(events.find((event) => event.type === 'teacher').text, "Let's explore fractions. What part feels most useful?");
  room.close();
});

test('provider interruption is surfaced and queued audio is stopped', async () => {
  const events = [];
  const room = new GeminiRoom({ onEvent: (event) => events.push(event), fetchImpl: async () => ({ ok: true, json: async () => ({ name: 'auth_tokens/short' }) }), WebSocketImpl: FakeSocket });
  const connected = room.connect('test-key');
  await new Promise((resolve) => setImmediate(resolve));
  FakeSocket.instance.open(); FakeSocket.instance.message({ setupComplete: {} }); await connected;
  FakeSocket.instance.message({ serverContent: { interrupted: true } });
  assert.equal(events.some((event) => event.type === 'interrupted'), true);
  let stopped = 0;
  assert.deepEqual(stopPlaybackQueue([{ stop() { stopped += 1; } }, { stop() { throw new Error('already ended'); } }]), []);
  assert.equal(stopped, 1);
  room.close();
});

test('board schema accepts only bounded plain text notes', () => {
  assert.deepEqual(validateBoardItem({ kind: 'note', text: '  A useful idea  ' }), { kind: 'note', text: 'A useful idea' });
  assert.equal(validateBoardItem({ kind: 'html', text: '<img src=x>' }), null);
  assert.equal(validateBoardItem({ kind: 'note', text: 'x'.repeat(501) }), null);
});

test('named room commands route only to a single floor owner and leave closes every voice', async () => {
  const events = [], sends = new Map(), rooms = new Map();
  const classroom = new Classroom({ onEvent: (event) => events.push(event), roomFactory: (voice, options) => {
    const room = {
      voice,
      async connect() {},
      sendAudio: (frame) => sends.set(`audio:${voice.id}`, frame),
      sendText(text) {
        sends.set(`text:${voice.id}`, text);
        queueMicrotask(() => {
          options.onEvent({ type: 'teacher', text: 'A synthetic reply.' });
          options.onEvent({ type: 'turn-complete' });
        });
      },
      close: () => rooms.set(`closed:${voice.id}`, true),
    };
    rooms.set(voice.id, room); return room;
  } });
  await classroom.join({ live: true, apiKey: 'temporary-test-key' });
  await classroom.call('Mira');
  classroom.sendAudio('mic');
  assert.deepEqual(parseRoomCommand('/to Leo: check the result'), { type: 'ask', name: 'Leo', text: 'check the result' });
  await classroom.ask('Leo', 'check the result');
  assert.equal(sends.get('audio:mira'), 'mic');
  assert.equal(sends.get('audio:leo'), undefined);
  assert.equal(sends.get('text:leo'), 'check the result');
  assert.equal(classroom.floor, 'leo');
  await classroom.discuss();
  assert.equal(events.filter((event) => event.type === 'voice-silent').length, 0);
  assert.equal(classroom.discussionTurn, null);
  await classroom.discuss();
  assert.equal(classroom.discussionTurn, null);
  classroom.leave();
  assert.equal(classroom.rooms.size, 0);
  assert.equal(classroom.key, '');
  assert.equal(rooms.get('closed:teacher'), true);
  assert.equal(rooms.get('closed:mira'), true);
  assert.equal(rooms.get('closed:leo'), true);
  assert.equal(VOICES.length, 3);
});

test('floor handoff pauses microphone routing and restores the prior owner on connection failure', async () => {
  const sent = new Map();
  let beginMiraConnect;
  const classroom = new Classroom({ roomFactory: (voice) => ({
    async connect() {
      if (voice.id === 'mira') await new Promise((resolve) => { beginMiraConnect = resolve; });
    },
    sendAudio: (frame) => sent.set(voice.id, frame),
    sendText() {},
    close() {},
  }) });
  await classroom.join({ live: true });
  const handoff = classroom.call('Mira');
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(classroom.floor, null);
  classroom.sendAudio('during-handoff');
  assert.equal(sent.size, 0);
  beginMiraConnect();
  await handoff;
  classroom.sendAudio('mira-audio');
  assert.equal(classroom.floor, 'mira');
  assert.equal(sent.get('mira'), 'mira-audio');

  const failing = new Classroom({ roomFactory: (voice) => ({
    async connect() { if (voice.id === 'leo') throw new Error('unavailable'); },
    sendAudio: (frame) => sent.set(`fallback:${voice.id}`, frame),
    sendText() {}, close() {},
  }) });
  await failing.join({ live: true });
  await assert.rejects(failing.call('Leo'), /unavailable/);
  assert.equal(failing.floor, 'teacher');
  failing.sendAudio('teacher-resumed');
  assert.equal(sent.get('fallback:teacher'), 'teacher-resumed');
});

test('keyless mock class runs teacher and both classmates through a full discussion', async () => {
  const replies = [], classroom = new Classroom({ onEvent: (event) => { if (event.type === 'teacher') replies.push(event); }, roomFactory: (voice, options) => new MockRoom({ ...options, voice }) });
  await classroom.join();
  await classroom.ask('Teacher', 'How do fractions work?');
  await classroom.discuss();
  assert.deepEqual(replies.map((reply) => reply.voice.id), ['teacher', 'teacher', 'mira', 'leo']);
  assert.match(replies[2].text, /small example/);
  assert.match(replies[3].text, /reasoning/);
  classroom.leave();
});

test('a silent or failed voice advances without holding the discussion open', async () => {
  const events = [];
  const classroom = new Classroom({ timeoutMs: 1, onEvent: (event) => events.push(event), roomFactory: (voice) => ({ async connect() { if (voice.id === 'mira') throw new Error('unavailable'); }, sendText() {}, close() {} }) });
  await classroom.join(); await classroom.ask('Teacher', 'What is a fraction?');
  await classroom.discuss();
  assert.equal(events.filter((event) => event.type === 'voice-silent').length, 3);
  assert.equal(classroom.floor, 'teacher');
  assert.equal(classroom.discussionTurn, null);
});

test('a teaching discussion keeps the floor through streamed audio, captions, and queued playback', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const events = [];
  let startTeacher, endPlayback;
  const teachingStarted = new Promise((resolve) => { startTeacher = resolve; });
  const playback = new Promise((resolve) => { endPlayback = resolve; });
  const classroom = new Classroom({
    timeoutMs: 100,
    onEvent: (event) => events.push(event),
    waitForPlayback: () => classroom.floor === 'teacher' ? playback : undefined,
    roomFactory: (voice, { onEvent }) => ({
      async connect() {},
      sendText(text) {
        if (voice.id === 'teacher') startTeacher({ text, onEvent });
        else onEvent({ type: 'turn-complete' });
      },
      close() {},
    }),
  });
  await classroom.join({ live: true });
  classroom.lastQuestion = 'Teach me how shadows change.';
  const discussion = classroom.discuss();
  const { text, onEvent } = await teachingStarted;
  assert.equal(text, classroom.lastQuestion);
  for (let chunk = 0; chunk < 6; chunk += 1) {
    t.mock.timers.tick(80);
    onEvent(chunk % 2 === 0 ? { type: 'audio', data: 'synthetic' } : { type: 'teacher', text: 'A shadow gets longer.' });
    await new Promise(setImmediate);
    assert.equal(classroom.floor, 'teacher');
  }
  onEvent({ type: 'turn-complete' });
  t.mock.timers.tick(1000);
  await new Promise(setImmediate);
  assert.equal(classroom.floor, 'teacher');
  assert.equal(events.some((event) => event.type === 'voice-silent'), false);
  endPlayback();
  await discussion;
  assert.deepEqual(events.filter((event) => event.type === 'floor').map((event) => event.voice.id),
    ['teacher', 'teacher', 'mira', 'leo', 'teacher']);
  classroom.leave();
});

test('discussion silence reflects whether any audio or caption arrived', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const classroom = new Classroom({ timeoutMs: 100 });
  const emptyTurn = await classroom.runDiscussionTurn('teacher', {
    sendText() { classroom.discussionTurn.onEvent({ type: 'turn-complete' }); },
  }, 'Teach me how shadows change.');
  assert.equal(emptyTurn, false);

  const partialTurn = classroom.runDiscussionTurn('teacher', {
    sendText() { classroom.discussionTurn.onEvent({ type: 'teacher', text: 'Picture a lamp above a desk.' }); },
  }, 'Teach me how shadows change.');
  t.mock.timers.tick(100);
  assert.equal(await partialTurn, true);
});

test('validated board supports equations, diagrams, and bounded step cards', () => {
  assert.deepEqual(validateBoardItem({ kind: 'equation', expression: 'x + 2 = 5', explanation: 'Subtract two.' }), { kind: 'equation', expression: 'x + 2 = 5', explanation: 'Subtract two.' });
  assert.deepEqual(validateBoardItem({ kind: 'diagram', title: 'Flow', nodes: [{ id: 'a', label: 'Input' }, { id: 'b', label: 'Output' }], edges: [{ from: 'a', to: 'b', label: 'process' }] }).kind, 'diagram');
  assert.deepEqual(validateBoardItem({ kind: 'steps', title: 'Solve', steps: [{ title: 'Isolate', detail: 'Move constants.' }] }).kind, 'steps');
  assert.equal(validateBoardItem({ kind: 'diagram', title: 'Bad', nodes: [{ id: 'a', label: '<script>' }], edges: [{ from: 'a', to: 'missing' }] }), null);
  const calls = [];
  const board = { querySelector() { return null; }, append(node) { calls.push(node); }, set scrollTop(_) {} };
  globalThis.document = { createElement(tag) { return { tag, children: [], append(...nodes) { this.children.push(...nodes); }, setAttribute() {}, className: '', textContent: '' }; } };
  assert.equal(renderBoardItem(board, { kind: 'equation', expression: '<img src=x>' }, 'Mira'), true);
  assert.equal(calls[0].children[0].textContent, 'Mira · equation');
  assert.equal(calls[0].children[1].textContent, '<img src=x>');
  delete globalThis.document;
});

test('quiet frames are gated to digital silence while speech is preserved', () => {
  const quiet = new Float32Array(4).fill(0.002);
  const speech = new Float32Array(4).fill(0.1);
  assert.deepEqual([...gateQuietAudio(quiet)], [0, 0, 0, 0]);
  assert.deepEqual([...gateQuietAudio(speech)], [...speech]);
  assert.equal(isSpeechFrame(quiet), false);
  assert.equal(isSpeechFrame(speech), true);
  let flushed = 0;
  assert.equal(flushForBargeIn(quiet, true, () => { flushed += 1; }), false);
  assert.equal(flushForBargeIn(speech, true, () => { flushed += 1; }), true);
  assert.equal(flushed, 1);
});

test('static deployment CSP allows only same-origin assets and Gemini connections', async () => {
  const config = JSON.parse(await readFile(new URL('../vercel.json', import.meta.url), 'utf8'));
  const headers = config.headers[0].headers;
  const policy = headers.find((header) => header.key === 'Content-Security-Policy').value;
  assert.match(policy, /script-src 'self'/);
  assert.match(policy, /connect-src 'self' https:\/\/generativelanguage\.googleapis\.com wss:\/\/generativelanguage\.googleapis\.com wss:/);
  assert.doesNotMatch(policy, /unsafe-inline|unsafe-eval/);
  const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  assert.doesNotMatch(html, /<script[^>]+src="https?:\/\//i);
});

test('shared board endpoint rejects insecure pages, credentials, and non-board paths', () => {
  globalThis.location = { protocol: 'https:' };
  assert.equal(normalizeBoardEndpoint('wss://class.example/board'), 'wss://class.example/board');
  assert.throws(() => normalizeBoardEndpoint('ws://class.example/board'), /Secure pages/);
  assert.throws(() => normalizeBoardEndpoint('wss://name:pass@class.example/board'), /no credentials/);
  assert.throws(() => normalizeBoardEndpoint('wss://class.example/other'), /ending in \/board/);
  delete globalThis.location;
});

test('shared board sends only validated items and applies bounded remote snapshots', () => {
  globalThis.location = { protocol: 'https:' };
  class Socket {
    constructor(url) { this.url = url; this.readyState = 0; this.sent = []; Socket.last = this; }
    send(raw) { this.sent.push(JSON.parse(raw)); }
    close() { this.readyState = 3; this.onclose?.(); }
    open() { this.readyState = 1; this.onopen?.(); }
    message(message) { this.onmessage?.({ data: JSON.stringify(message) }); }
  }
  const updates = [], statuses = [];
  const sync = new BoardSync({ WebSocketImpl: Socket, onRemote: (message) => updates.push(message), onStatus: (message) => statuses.push(message) });
  sync.connect('wss://class.example/board', 'quarterclassroomcodeabcdefgh');
  const socket = Socket.last; socket.open();
  assert.deepEqual(socket.sent[0], { type: 'join', room: 'quarterclassroomcodeabcdefgh' });
  assert.equal(sync.add('Teacher', { kind: 'note', text: 'Waiting to join' }), false);
  const id = 'flow-diagram-finish-node-27';
  const diagram = { kind: 'diagram', title: 'Flow', nodes: [{ id, label: 'Finish' }], edges: [] };
  socket.message({ type: 'snapshot', items: [
    { id: 1, speaker: 'Teacher', item: diagram, highlighted: [id] },
    { id: 2, speaker: 'Class', item: { kind: 'html', text: '<b>x</b>' } },
    { id: 3, speaker: 'Class', item: diagram, highlighted: ['missing'] },
  ] });
  assert.deepEqual(updates[0].items, [{ id: 1, speaker: 'Teacher', item: diagram, highlighted: [id] }]);
  assert.equal(sync.add('Teacher', { kind: 'note', text: '  Shared idea  ' }), true);
  assert.equal(sync.add('Teacher', { kind: 'note', text: '<script>'.repeat(100) }), false);
  assert.equal(sync.highlight(1, [id]), true);
  assert.equal(sync.highlight(1, []), false);
  assert.deepEqual(socket.sent.slice(1), [
    { type: 'add', speaker: 'Teacher', item: { kind: 'note', text: 'Shared idea' } },
    { type: 'highlight', cardId: 1, nodeIds: [id] },
  ]);
  socket.message({ type: 'highlight', cardId: 1, nodeIds: [id] });
  socket.message({ type: 'highlight', cardId: '1', nodeIds: [id] });
  assert.equal(updates.length, 2);
  assert.deepEqual(updates[1], { type: 'highlight', cardId: 1, nodeIds: [id] });
  assert.match(statuses.at(-1), /Shared board connected/);
  sync.disconnect();
  assert.equal(sync.socket, null);
  socket.message({ type: 'snapshot', items: [] });
  assert.equal(updates.length, 2);
  assert.equal(sync.connected, false);
  delete globalThis.location;
});
