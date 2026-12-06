const MAX_BOXES = 7;
const MAX_NODE_ID = 64;
const MAX_MATRIX_SIZE = 5;
const MAX_MATRIX_ENTRY = 999;

function cleanText(value, max) {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  return trimmed && [...trimmed].length <= max ? trimmed : null;
}

function optionalText(value, max) {
  return value === undefined || value === '' ? '' : cleanText(value, max);
}

export function validateNodeIds(value) {
  if (!Array.isArray(value) || value.length < 1 || value.length > MAX_BOXES) return null;
  const ids = Array.from(value, (id) => cleanText(id, MAX_NODE_ID));
  return ids.includes(null) ? null : [...new Set(ids)];
}

function validateMatrix(matrix) {
  if (!Array.isArray(matrix) || matrix.length < 1 || matrix.length > MAX_MATRIX_SIZE) return null;
  const size = matrix.length;
  const rows = Array.from(matrix, (row) => Array.isArray(row) ? Array.from(row) : null);
  if (rows.some((row) => row?.length !== size || row.some((entry) => !Number.isInteger(entry) || Math.abs(entry) > MAX_MATRIX_ENTRY))) return null;
  return rows;
}

function determinant(rows) {
  if (rows.length === 1) return rows[0][0];
  return rows[0].reduce((total, entry, column) => {
    if (entry === 0n) return total;
    const minor = rows.slice(1).map((row) => row.filter((_, index) => index !== column));
    return total + (column % 2 ? -entry : entry) * determinant(minor);
  }, 0n);
}

export function validateBoardItem(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  if (value.kind === 'note') {
    const text = cleanText(value.text, 500);
    return text ? { kind: 'note', text } : null;
  }
  if (value.kind === 'equation') {
    const expression = cleanText(value.expression, 240);
    const explanation = optionalText(value.explanation, 300);
    return expression && explanation !== null ? { kind: 'equation', expression, explanation } : null;
  }
  if (value.kind === 'determinant') {
    const matrix = validateMatrix(value.matrix);
    return matrix ? { kind: 'determinant', matrix } : null;
  }
  if (value.kind === 'diagram') {
    const title = cleanText(value.title, 100);
    if (!title || !Array.isArray(value.nodes) || !Array.isArray(value.edges) || value.nodes.length < 1 || value.nodes.length > MAX_BOXES || value.edges.length > 12) return null;
    const nodes = Array.from(value.nodes, (node) => ({ id: cleanText(node?.id, MAX_NODE_ID), label: cleanText(node?.label, 80) }));
    if (nodes.some((node) => !node.id || !node.label) || new Set(nodes.map((node) => node.id)).size !== nodes.length) return null;
    const ids = new Set(nodes.map((node) => node.id));
    const edges = Array.from(value.edges, (edge) => ({ from: cleanText(edge?.from, MAX_NODE_ID), to: cleanText(edge?.to, MAX_NODE_ID), label: optionalText(edge?.label, 60) }));
    if (edges.some((edge) => !ids.has(edge.from) || !ids.has(edge.to) || edge.label === null)) return null;
    return { kind: 'diagram', title, nodes, edges };
  }
  if (value.kind === 'steps') {
    const title = cleanText(value.title, 100);
    if (!title || !Array.isArray(value.steps) || value.steps.length < 1 || value.steps.length > MAX_BOXES) return null;
    const steps = Array.from(value.steps, (step) => ({ title: cleanText(step?.title, 80), detail: cleanText(step?.detail, 240) }));
    return steps.some((step) => !step.title || !step.detail) ? null : { kind: 'steps', title, steps };
  }
  return null;
}

function element(tag, text = '', className = '') {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
}

function renderDiagram(card, item) {
  const list = element('ol', '', 'diagram-nodes');
  const labels = new Map(item.nodes.map((node) => [node.id, node.label]));
  for (const { id, label } of item.nodes) {
    const box = element('li');
    box.dataset.nodeId = id;
    const mark = element('span', 'Highlighted', 'diagram-mark');
    mark.hidden = true;
    box.append(element('strong', label), mark, element('code', id, 'diagram-node-id'));
    for (const { from, to, label: edgeLabel } of item.edges) {
      if (from === id) box.append(element('span', `→ ${edgeLabel ? `${edgeLabel} → ` : ''}${labels.get(to)}`, 'diagram-edge'));
    }
    list.append(box);
  }
  card.append(element('h3', item.title), list);
}

function renderDeterminant(card, matrix) {
  const table = element('table', '', 'determinant-matrix');
  table.append(element('caption', 'Matrix'));
  const body = element('tbody');
  for (const row of matrix) {
    const tr = element('tr');
    for (const entry of row) tr.append(element('td', String(entry)));
    body.append(tr);
  }
  table.append(body);
  const value = determinant(matrix.map((row) => row.map(BigInt)));
  card.append(table, element('p', `det(A) = ${value}`, 'equation-expression'));
}

export function applyDiagramHighlight(card, rawIds) {
  const ids = validateNodeIds(rawIds);
  if (!card || !ids) return false;
  const boxes = new Map(Array.from(card.querySelectorAll('[data-node-id]'), (box) => [box.dataset.nodeId, box]));
  if (!ids.every((id) => boxes.has(id))) return false;
  for (const id of ids) {
    const box = boxes.get(id);
    box.classList.add('is-highlighted');
    box.querySelector('.diagram-mark').hidden = false;
  }
  return true;
}

export function renderBoardItem(board, rawItem, speaker = 'Class', cardId) {
  const item = validateBoardItem(rawItem);
  if (!board || !item) return false;
  board.querySelector('.board-empty')?.remove();
  const card = element('article', '', `note ${item.kind}`);
  if (item.kind === 'diagram' && cardId !== undefined) card.dataset.cardId = String(cardId);
  card.append(element('span', `${speaker} · ${item.kind}`, 'kind'));
  if (item.kind === 'note') card.append(element('p', item.text));
  if (item.kind === 'equation') {
    card.append(element('p', item.expression, 'equation-expression'));
    if (item.explanation) card.append(element('p', item.explanation));
  }
  if (item.kind === 'diagram') renderDiagram(card, item);
  if (item.kind === 'determinant') renderDeterminant(card, item.matrix);
  if (item.kind === 'steps') {
    const list = element('ol', '', 'step-list');
    for (const step of item.steps) {
      const box = element('li');
      box.append(element('strong', step.title), element('p', step.detail));
      list.append(box);
    }
    card.append(element('h3', item.title), list);
  }
  board.append(card);
  board.scrollTop = board.scrollHeight;
  return true;
}
