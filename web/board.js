import { applyDiagramHighlight, renderBoardItem, validateBoardItem, validateNodeIds } from './board-schema.js';

function renderEmpty(board) {
  board.replaceChildren();
  const empty = document.createElement('div'); empty.className = 'board-empty';
  const spark = document.createElement('span'); spark.className = 'spark'; spark.setAttribute('aria-hidden', 'true'); spark.textContent = '✳';
  const note = document.createElement('p'); note.textContent = 'Your class notes will appear here.';
  const help = document.createElement('small'); help.textContent = 'Ask a question or add a structured board item.';
  empty.append(spark, note, help); board.append(empty);
}

function rejectBoardRequest(reason) {
  console.warn('Board request rejected', reason);
  return false;
}

export function createBoard(board, sync) {
  const diagrams = () => Array.from(board.querySelectorAll('.diagram'));
  function applyHighlight(cardId, nodeIds) {
    const card = diagrams().find((diagram) => diagram.dataset.cardId === String(cardId));
    if (!applyDiagramHighlight(card, nodeIds)) rejectBoardRequest('invalid shared highlight');
  }
  function applyCard({ id, speaker, item, highlighted }) {
    renderBoardItem(board, item, speaker, id);
    if (highlighted) applyHighlight(id, highlighted);
  }
  return {
    add(speaker, text) {
      return this.addItem(speaker, { kind: 'note', text: Array.from(String(text)).slice(0, 500).join('') });
    },
    addTranscript(speaker, text) {
      const characters = Array.from(text.trim());
      let offset = 0;
      while (offset < characters.length) {
        const remaining = characters.length - offset;
        const chunk = characters.slice(offset, offset + 500);
        const lastBreak = remaining > 500 ? chunk.findLastIndex((character) => /\s/.test(character)) : -1;
        const length = lastBreak > 0 ? lastBreak + 1 : chunk.length;
        const line = chunk.slice(0, length).join('').trim();
        if (line) this.addItem(speaker, { kind: 'note', text: line });
        offset += length;
      }
    },
    addItem(speaker, rawItem) {
      const item = validateBoardItem(rawItem);
      if (!item) return rejectBoardRequest('invalid item');
      return sync.add(speaker, item) || renderBoardItem(board, item, speaker);
    },
    highlight(rawIds) {
      const ids = validateNodeIds(rawIds);
      const card = diagrams().at(-1);
      const available = new Set(Array.from(card?.querySelectorAll('[data-node-id]') ?? [], (box) => box.dataset.nodeId));
      if (!ids || !ids.every((id) => available.has(id))) return rejectBoardRequest('invalid highlight');
      if (sync.connected) return sync.highlight(Number(card.dataset.cardId), ids) || rejectBoardRequest('invalid shared target');
      return applyDiagramHighlight(card, ids);
    },
    clear() {
      if (!sync.clear()) renderEmpty(board);
    },
    applyRemote(message) {
      if (message.type === 'snapshot') {
        renderEmpty(board);
        for (const card of message.items) applyCard(card);
      } else if (message.type === 'add') applyCard(message.card);
      else if (message.type === 'highlight') applyHighlight(message.cardId, message.nodeIds);
      else if (message.type === 'clear') renderEmpty(board);
    },
  };
}

export function initBoard(sync) {
  const board = createBoard(document.querySelector('#board'), sync);
  const clearButton = document.querySelector('#clear-board');
  const form = document.querySelector('#board-item-form');
  const field = document.querySelector('#board-payload');
  const error = document.querySelector('#board-error');
  clearButton.addEventListener('click', () => board.clear());
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    let payload;
    try {
      payload = JSON.parse(field.value);
    } catch (_) {
      rejectBoardRequest('invalid JSON');
      error.textContent = 'Enter valid JSON for a board item or highlight.';
      return;
    }
    const highlight = payload?.kind === 'highlight';
    const applied = highlight ? board.highlight(payload.nodeIds) : board.addItem('You', payload);
    error.textContent = applied ? '' : highlight
      ? 'Use node IDs from the most recent diagram.'
      : 'That board item does not match a supported schema.';
    if (applied) field.value = '';
  });
  return board;
}
