function renderEmpty(board) {
  board.replaceChildren();
  const empty = document.createElement('div');
  empty.className = 'board-empty';
  const spark = document.createElement('span'); spark.className = 'spark'; spark.setAttribute('aria-hidden', 'true'); spark.textContent = '✳';
  const note = document.createElement('p'); note.textContent = 'Your class notes will appear here.';
  const help = document.createElement('small'); help.textContent = 'Try asking a question to begin.';
  empty.append(spark, note, help); board.append(empty);
}

function initBoard() {
  const board = document.querySelector('#board');
  const clearButton = document.querySelector('#clear-board');
  if (!board || !clearButton) return;
  const clear = () => renderEmpty(board);
  const add = (kind, text) => {
    if (!['teacher', 'question'].includes(kind) || typeof text !== 'string' || !text.trim()) return;
    board.querySelector('.board-empty')?.remove();
    const card = document.createElement('article'); card.className = `note ${kind}`;
    const label = document.createElement('span'); label.className = 'kind'; label.textContent = kind === 'teacher' ? 'Teacher' : 'Your question';
    const body = document.createElement('p'); body.textContent = text.slice(0, 500);
    card.append(label, body); board.append(card); board.scrollTop = board.scrollHeight;
  };
  clearButton.addEventListener('click', clear);
  window.classBoard = { add, clear };
}

if (typeof document !== 'undefined') initBoard();
