import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { GeminiRoom, MockRoom, validateBoardItem } from '../app.js';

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
  socket.message({ setupComplete: {} });
  await connected;
  room.sendText('Why do seasons change?');
  assert.equal(socket.sent[1].realtimeInput.text, 'Why do seasons change?');
  room.close();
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

test('board schema accepts only bounded plain text notes', () => {
  assert.deepEqual(validateBoardItem({ kind: 'note', text: '  A useful idea  ' }), { kind: 'note', text: 'A useful idea' });
  assert.equal(validateBoardItem({ kind: 'html', text: '<img src=x>' }), null);
  assert.equal(validateBoardItem({ kind: 'note', text: 'x'.repeat(501) }), null);
});

test('static deployment CSP allows only same-origin assets and Gemini connections', async () => {
  const config = JSON.parse(await readFile(new URL('../vercel.json', import.meta.url), 'utf8'));
  const headers = config.headers[0].headers;
  const policy = headers.find((header) => header.key === 'Content-Security-Policy').value;
  assert.match(policy, /script-src 'self'/);
  assert.match(policy, /connect-src 'self' https:\/\/generativelanguage\.googleapis\.com wss:\/\/generativelanguage\.googleapis\.com/);
  assert.doesNotMatch(policy, /unsafe-inline|unsafe-eval|\*/);
  const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  assert.doesNotMatch(html, /<script[^>]+src="https?:\/\//i);
});
