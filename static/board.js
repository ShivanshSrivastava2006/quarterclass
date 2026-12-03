(() => {
  const board = document.querySelector('#board');
  const clearButton = document.querySelector('#clear-board');
  const empty = () => {
    board.replaceChildren();
    const placeholder = document.createElement('div');
    placeholder.className = 'board-empty';
    const spark = document.createElement('span');
    spark.className = 'spark';
    spark.setAttribute('aria-hidden', 'true');
    spark.textContent = '✳';
    const message = document.createElement('p');
    message.textContent = 'Your class notes will appear here.';
    const hint = document.createElement('small');
    hint.textContent = 'Try asking a question to begin.';
    placeholder.append(spark, message, hint);
    board.append(placeholder);
  };
  const add = (kind, text) => {
    board.querySelector('.board-empty')?.remove();
    const note = document.createElement('article');
    note.className = `note ${kind}`;
    const label = document.createElement('span');
    label.className = 'kind';
    label.textContent = kind === 'teacher' ? 'Teacher' : 'Your question';
    const body = document.createElement('p');
    body.textContent = text;
    note.append(label, body);
    board.append(note);
    board.scrollTop = board.scrollHeight;
  };
  clearButton.addEventListener('click', empty);
  window.classBoard = { add, clear: empty };
})();
