import { validateBoardItem, validateNodeIds } from './board-schema.js';

export function normalizeBoardEndpoint(raw) {
  let url;
  try { url = new URL(String(raw || '').trim()); } catch (_) { throw new Error('Enter a valid board server URL ending in /board.'); }
  if (!['wss:', 'ws:'].includes(url.protocol) || url.username || url.password || url.search || url.hash || url.pathname !== '/board') {
    throw new Error('Use a WebSocket URL ending in /board with no credentials or query string.');
  }
  if (location.protocol === 'https:' && url.protocol !== 'wss:') throw new Error('Secure pages need a secure wss:// board server.');
  return url.href;
}

const validCardId = (id) => Number.isSafeInteger(id) && id > 0;

function validateCard(card) {
  const item = validateBoardItem(card?.item);
  if (!item || !validCardId(card.id) || typeof card.speaker !== 'string' || [...card.speaker].length > 32) return null;
  const clean = { id: card.id, speaker: card.speaker, item };
  if (card.highlighted !== undefined) {
    const ids = validateNodeIds(card.highlighted);
    if (item.kind !== 'diagram' || !ids || !ids.every((id) => item.nodes.some((node) => node.id === id))) return null;
    clean.highlighted = ids;
  }
  return clean;
}

export class BoardSync {
  constructor({ WebSocketImpl = WebSocket, onStatus = () => {}, onRemote = () => {} } = {}) {
    this.WebSocketImpl = WebSocketImpl;
    this.onStatus = onStatus;
    this.onRemote = onRemote;
    this.socket = null;
    this.joined = false;
  }

  get connected() {
    return this.joined && this.socket?.readyState === 1;
  }

  connect(endpoint, room) {
    if (!/^[A-Za-z0-9_-]{16,48}$/.test(room)) throw new Error('Use a shared room code with 16–48 letters, numbers, _ or -.');
    const url = normalizeBoardEndpoint(endpoint);
    this.disconnect(false);
    const socket = new this.WebSocketImpl(url);
    this.socket = socket;
    socket.onopen = () => {
      if (this.socket !== socket) return;
      socket.send(JSON.stringify({ type: 'join', room }));
      this.onStatus('Connecting to shared board…');
    };
    socket.onmessage = ({ data }) => {
      if (this.socket !== socket) return;
      let message;
      try { message = JSON.parse(data); } catch (_) { return; }
      if (message?.type === 'snapshot' && Array.isArray(message.items)) {
        this.joined = true;
        this.onRemote({ type: 'snapshot', items: message.items.map(validateCard).filter(Boolean) });
        this.onStatus('Shared board connected. Board content is visible to anyone with the room code.');
      } else if (message?.type === 'error') {
        this.onStatus(message.message || 'Shared board reported an error.', true);
      } else if (this.joined && message?.type === 'add') {
        const card = validateCard(message.card);
        if (card) this.onRemote({ type: 'add', card });
      } else if (this.joined && message?.type === 'highlight' && validCardId(message.cardId)) {
        const nodeIds = validateNodeIds(message.nodeIds);
        if (nodeIds) this.onRemote({ type: 'highlight', cardId: message.cardId, nodeIds });
      } else if (this.joined && message?.type === 'clear') this.onRemote({ type: 'clear' });
      else if (this.joined && message?.type === 'presence') this.onStatus(`Shared board connected · ${message.count} participant${message.count === 1 ? '' : 's'}.`);
    };
    socket.onerror = () => {
      if (this.socket === socket) this.onStatus('Shared board connection failed. Check the endpoint and room server.', true);
    };
    socket.onclose = () => {
      if (this.socket !== socket) return;
      this.socket = null;
      this.joined = false;
      this.onStatus('Shared board disconnected.');
    };
    return socket;
  }

  send(message) {
    if (!this.connected) return false;
    this.socket.send(JSON.stringify(message));
    return true;
  }

  add(speaker, item) {
    const validated = validateBoardItem(item);
    return !!validated && this.send({ type: 'add', speaker: [...String(speaker)].slice(0, 32).join(''), item: validated });
  }

  highlight(cardId, rawIds) {
    const nodeIds = validateNodeIds(rawIds);
    return !!nodeIds && validCardId(cardId) && this.send({ type: 'highlight', cardId, nodeIds });
  }

  clear() { return this.send({ type: 'clear' }); }

  disconnect(showStatus = true) {
    const socket = this.socket;
    this.socket = null;
    this.joined = false;
    if (socket) socket.close();
    if (showStatus) this.onStatus('Shared board disconnected.');
  }
}
