import { validateBoardItem } from './board-schema.js';

export function normalizeBoardEndpoint(raw) {
  let url;
  try { url = new URL(String(raw || '').trim()); } catch (_) { throw new Error('Enter a valid board server URL ending in /board.'); }
  if (!['wss:', 'ws:'].includes(url.protocol) || url.username || url.password || url.search || url.hash || url.pathname !== '/board') {
    throw new Error('Use a WebSocket URL ending in /board with no credentials or query string.');
  }
  if (location.protocol === 'https:' && url.protocol !== 'wss:') throw new Error('Secure pages need a secure wss:// board server.');
  return url.href;
}

export class BoardSync {
  constructor({ WebSocketImpl = WebSocket, onStatus = () => {}, onRemote = () => {} } = {}) {
    this.WebSocketImpl = WebSocketImpl;
    this.onStatus = onStatus;
    this.onRemote = onRemote;
    this.socket = null;
    this.room = '';
  }

  connect(endpoint, room) {
    if (!/^[A-Za-z0-9_-]{16,48}$/.test(room)) throw new Error('Use a shared room code with 16–48 letters, numbers, _ or -.');
    this.disconnect(false);
    this.room = room;
    const socket = new this.WebSocketImpl(normalizeBoardEndpoint(endpoint));
    this.socket = socket;
    socket.onopen = () => {
      socket.send(JSON.stringify({ type: 'join', room }));
      this.onStatus('Connecting to shared board…');
    };
    socket.onmessage = ({ data }) => {
      let message;
      try { message = JSON.parse(data); } catch (_) { return; }
      if (message.type === 'snapshot' && Array.isArray(message.items)) {
        this.onRemote({ type: 'snapshot', items: message.items.filter((card) => card && typeof card.speaker === 'string' && card.speaker.length <= 32 && validateBoardItem(card.item)) });
        this.onStatus('Shared board connected. Board content is visible to anyone with the room code.');
      } else if (message.type === 'add' && message.card && typeof message.card.speaker === 'string' && message.card.speaker.length <= 32 && validateBoardItem(message.card.item)) {
        this.onRemote({ type: 'add', card: message.card });
      } else if (message.type === 'clear') this.onRemote({ type: 'clear' });
      else if (message.type === 'presence') this.onStatus(`Shared board connected · ${message.count} participant${message.count === 1 ? '' : 's'}.`);
      else if (message.type === 'error') this.onStatus(message.message || 'Shared board reported an error.', true);
    };
    socket.onerror = () => this.onStatus('Shared board connection failed. Check the endpoint and room server.', true);
    socket.onclose = () => { if (this.socket === socket) { this.socket = null; this.onStatus('Shared board disconnected.'); } };
    return socket;
  }

  send(message) {
    if (this.socket?.readyState === 1) this.socket.send(JSON.stringify(message));
  }

  add(speaker, item) {
    const validated = validateBoardItem(item);
    if (validated) this.send({ type: 'add', speaker: String(speaker).slice(0, 32), item: validated });
  }

  clear() { this.send({ type: 'clear' }); }

  disconnect(showStatus = true) {
    const socket = this.socket;
    this.socket = null;
    this.room = '';
    if (socket) { socket.onclose = null; socket.close(); }
    if (showStatus) this.onStatus('Shared board disconnected.');
  }
}
