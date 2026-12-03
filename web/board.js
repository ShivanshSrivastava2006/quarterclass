import { renderBoardItem } from './board-schema.js';

function renderEmpty(board) {
  board.replaceChildren();
  const empty = document.createElement('div'); empty.className = 'board-empty';
  const spark = document.createElement('span'); spark.className = 'spark'; spark.setAttribute('aria-hidden', 'true'); spark.textContent = '✳';
  const note = document.createElement('p'); note.textContent = 'Your class notes will appear here.';
  const help = document.createElement('small'); help.textContent = 'Ask a question or add a structured board item.';
  empty.append(spark, note, help); board.append(empty);
}

function initBoard() {
  const board = document.querySelector('#board'), clearButton = document.querySelector('#clear-board');
  const form = document.querySelector('#board-item-form'), payloadField = document.querySelector('#board-payload'), error = document.querySelector('#board-error');
  if (!board || !clearButton) return;
  clearButton.addEventListener('click', () => window.classBoard.clear());
  form?.addEventListener('submit', (event) => {
    event.preventDefault();
    try {
      const payload = JSON.parse(payloadField.value);
      if (!window.classBoard.addItem('You', payload)) throw new Error('That board item does not match a supported schema.');
      error.textContent = ''; payloadField.value = '';
    } catch (cause) { error.textContent = cause instanceof SyntaxError ? 'Enter valid JSON for a board item.' : cause.message; }
  });
  window.classBoard = {
    add(speaker, text) { return this.addItem(speaker, { kind: 'note', text: String(text).slice(0, 500) }); },
    addItem(speaker, item) {
      const added = renderBoardItem(board, item, speaker);
      if (added) document.dispatchEvent(new CustomEvent('quarterclass:board-add', { detail: { speaker, item } }));
      return added;
    },
    applyRemote(speaker, item) { return renderBoardItem(board, item, speaker); },
    clear() {
      renderEmpty(board);
      document.dispatchEvent(new CustomEvent('quarterclass:board-clear'));
    },
    applyRemoteClear() { renderEmpty(board); },
  };
}

if (typeof document !== 'undefined') initBoard();
