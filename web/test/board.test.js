import test from 'node:test';
import assert from 'node:assert/strict';
import { createBoard } from '../board.js';
import { validateBoardItem } from '../board-schema.js';

class Element {
  children = [];
  dataset = {};
  className = '';
  classList = { add: (name) => { this.className += ` ${name}`; } };

  constructor(tag) { this.tag = tag; }
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren() { this.children = []; }
  setAttribute() {}
  querySelectorAll(selector) {
    const matches = (node) => selector === '[data-node-id]'
      ? node.dataset.nodeId !== undefined
      : node.className.split(' ').includes(selector.slice(1));
    return this.children.flatMap((node) => [
      ...(matches(node) ? [node] : []), ...node.querySelectorAll(selector),
    ]);
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0]; }
  remove() {}
}

function setup(t, sync = {}) {
  const original = globalThis.document;
  globalThis.document = { createElement: (tag) => new Element(tag) };
  t.after(() => { globalThis.document = original; });
  const root = new Element('div');
  return { root, board: createBoard(root, { add: () => false, clear: () => false, ...sync }) };
}

const firstId = 'flow-diagram-branch-left-12';
const secondId = 'flow-diagram-branch-right-13';
const diagram = {
  kind: 'diagram',
  title: 'Branch',
  nodes: [{ id: firstId, label: 'Open the valve' }, { id: secondId, label: 'Read the gauge' }],
  edges: [{ from: firstId, to: secondId }],
};

test('highlighting matches exact stored IDs and rejects unknown IDs atomically', (t) => {
  const { board, root } = setup(t);
  const warn = t.mock.method(console, 'warn', () => {});
  assert.equal(board.highlight([firstId]), false);
  assert.equal(board.addItem('Teacher', diagram), true);
  const [first, second] = root.querySelectorAll('[data-node-id]');
  assert.equal(first.dataset.nodeId, firstId);
  assert.equal(first.querySelector('.diagram-node-id').textContent, firstId);
  assert.equal(first.querySelector('.diagram-edge').textContent, '→ Read the gauge');
  assert.equal(board.highlight([firstId, 'unknown']), false);
  assert.equal(first.querySelector('.diagram-mark').hidden, true);
  assert.equal(board.highlight([firstId, firstId]), true);
  assert.equal(first.querySelector('.diagram-mark').hidden, false);
  assert.match(first.className, /is-highlighted/);
  assert.equal(second.querySelector('.diagram-mark').hidden, true);
  assert.equal(board.highlight([secondId]), true);
  assert.equal(second.querySelector('.diagram-mark').hidden, false);
  assert.equal(board.addItem('Teacher', null), false);
  assert.deepEqual(warn.mock.calls.map((call) => call.arguments), [
    ['Board request rejected', 'invalid highlight'],
    ['Board request rejected', 'invalid highlight'],
    ['Board request rejected', 'invalid item'],
  ]);
});

test('shared cards use server IDs and apply highlights to the original target', (t) => {
  const warn = t.mock.method(console, 'warn', () => {});
  const highlights = [];
  const sync = {
    connected: true,
    add: () => true,
    clear: () => true,
    highlight: (...args) => { highlights.push(args); return true; },
  };
  const { board, root } = setup(t, sync);
  board.addItem('Teacher', diagram);
  assert.equal(root.querySelectorAll('.diagram').length, 0);
  board.applyRemote({ type: 'snapshot', items: [{ id: 2, speaker: 'Teacher', item: diagram, highlighted: [firstId] }] });
  board.applyRemote({ type: 'add', card: { id: 3, speaker: 'Class', item: diagram } });
  const [first, second] = root.querySelectorAll('.diagram');
  assert.equal(first.querySelectorAll('.is-highlighted').length, 1);
  assert.equal(second.querySelectorAll('.is-highlighted').length, 0);
  assert.equal(board.highlight([secondId]), true);
  assert.deepEqual(highlights, [[3, [secondId]]]);
  assert.equal(second.querySelectorAll('.is-highlighted').length, 0);
  board.applyRemote({ type: 'highlight', cardId: 2, nodeIds: [secondId] });
  assert.equal(first.querySelectorAll('.is-highlighted').length, 2);
  assert.equal(second.querySelectorAll('.is-highlighted').length, 0);
  board.applyRemote({ type: 'highlight', cardId: 3, nodeIds: [firstId, 'unknown'] });
  assert.equal(second.querySelectorAll('.is-highlighted').length, 0);
  board.clear();
  assert.equal(root.querySelectorAll('.diagram').length, 2);
  board.applyRemote({ type: 'clear' });
  board.applyRemote({ type: 'highlight', cardId: 3, nodeIds: [secondId] });
  assert.equal(root.querySelectorAll('.diagram').length, 0);
  assert.deepEqual(warn.mock.calls.map((call) => call.arguments), [
    ['Board request rejected', 'invalid shared highlight'],
    ['Board request rejected', 'invalid shared highlight'],
  ]);
});

test('diagram and step cards accept seven boxes and reject eight', () => {
  const nodes = Array.from({ length: 8 }, (_, i) => ({ id: String(i), label: 'Stage' }));
  const steps = nodes.map(() => ({ title: 'Stage', detail: 'Details' }));
  for (const item of [
    { ...diagram, nodes, edges: [] },
    { kind: 'steps', title: 'Sequence', steps },
  ]) {
    const list = item.kind === 'steps' ? 'steps' : 'nodes';
    assert.ok(validateBoardItem({ ...item, [list]: item[list].slice(0, 7) }));
    assert.equal(validateBoardItem(item), null);
  }
  const clean = validateBoardItem(diagram);
  assert.deepEqual(validateBoardItem(clean), clean);
  const equation = validateBoardItem({ kind: 'equation', expression: 'x = 2' });
  assert.deepEqual(validateBoardItem(equation), equation);
});

test('determinant cards show the evaluated matrix and compute the result exactly', (t) => {
  const { board, root } = setup(t);
  const matrix = [[1, 2, 3], [0, 4, 5], [1, 0, 6]];
  assert.equal(board.addItem('Teacher', { kind: 'determinant', matrix, result: 'forged' }), true);
  const [, table, result] = root.children[0].children;
  assert.equal(table.tag, 'table');
  assert.deepEqual(table.children[1].children.map((row) => row.children.map((cell) => Number(cell.textContent))), matrix);
  assert.equal(result.textContent, 'det(A) = 22');
  for (const [entries, answer] of [
    [[[0, 1], [1, 0]], '-1'],
    [[[1, 2], [2, 4]], '0'],
    [[[-7]], '-7'],
    [Array.from({ length: 5 }, (_, row) => Array.from({ length: 5 }, (_, column) => row === column ? 999 : 0)), '995009990004999'],
  ]) {
    assert.equal(board.addItem('Teacher', { kind: 'determinant', matrix: entries }), true);
    assert.equal(root.children.at(-1).children.at(-1).textContent, `det(A) = ${answer}`);
  }
  for (const invalid of [[], [[1, 2]], [[true]], [[1.5]], [[1000]], [['1']], [null]]) {
    assert.equal(validateBoardItem({ kind: 'determinant', matrix: invalid }), null);
  }
});

test('teaching transcripts use bounded note cards while preserving every sentence', (t) => {
  const { board, root } = setup(t);
  const sentence = 'A fraction counts equal parts of one whole, and the denominator tells you how many equal parts fit in the whole.';
  const transcript = `${Array(6).fill(sentence).join(' ')} Can you name the denominator?`;
  board.addTranscript('Teacher', transcript);
  const notes = root.children.map((card) => card.children[1].textContent);
  assert.ok(notes.length > 1);
  assert.ok(notes.every((note) => note.length <= 500));
  assert.equal(notes.join(' '), transcript);
});
