const cleanText = (value, max = 160) => typeof value === 'string' && value.trim() && value.length <= max ? value.trim() : null;

export function validateBoardItem(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  if (value.kind === 'note') {
    const text = cleanText(value.text, 500);
    return text ? { kind: 'note', text } : null;
  }
  if (value.kind === 'equation') {
    const expression = cleanText(value.expression, 240);
    const explanation = value.explanation === undefined ? '' : cleanText(value.explanation, 300);
    return expression && explanation !== null ? { kind: 'equation', expression, explanation } : null;
  }
  if (value.kind === 'diagram') {
    const title = cleanText(value.title, 100);
    if (!title || !Array.isArray(value.nodes) || !Array.isArray(value.edges) || value.nodes.length < 1 || value.nodes.length > 8 || value.edges.length > 12) return null;
    const nodes = value.nodes.map((node) => ({ id: cleanText(node?.id, 24), label: cleanText(node?.label, 80) }));
    if (nodes.some((node) => !node.id || !node.label) || new Set(nodes.map((node) => node.id)).size !== nodes.length) return null;
    const ids = new Set(nodes.map((node) => node.id));
    const edges = value.edges.map((edge) => ({ from: cleanText(edge?.from, 24), to: cleanText(edge?.to, 24), label: edge?.label === undefined ? '' : cleanText(edge.label, 60) }));
    if (edges.some((edge) => !ids.has(edge.from) || !ids.has(edge.to) || edge.label === null)) return null;
    return { kind: 'diagram', title, nodes, edges };
  }
  if (value.kind === 'steps') {
    const title = cleanText(value.title, 100);
    if (!title || !Array.isArray(value.steps) || value.steps.length < 1 || value.steps.length > 8) return null;
    const steps = value.steps.map((step) => ({ title: cleanText(step?.title, 80), detail: cleanText(step?.detail, 240) }));
    return steps.some((step) => !step.title || !step.detail) ? null : { kind: 'steps', title, steps };
  }
  return null;
}

export function renderBoardItem(board, rawItem, speaker = 'Class') {
  const item = validateBoardItem(rawItem);
  if (!board || !item) return false;
  board.querySelector('.board-empty')?.remove();
  const card = document.createElement('article');
  card.className = `note ${item.kind}`;
  const label = document.createElement('span'); label.className = 'kind'; label.textContent = `${speaker} · ${item.kind}`;
  card.append(label);
  const addText = (tag, text, className = '') => { const node = document.createElement(tag); if (className) node.className = className; node.textContent = text; card.append(node); return node; };
  if (item.kind === 'note') addText('p', item.text);
  if (item.kind === 'equation') { addText('p', item.expression, 'equation-expression'); if (item.explanation) addText('p', item.explanation); }
  if (item.kind === 'diagram') {
    addText('h3', item.title);
    const list = document.createElement('ol'); list.className = 'diagram-nodes';
    for (const node of item.nodes) {
      const li = document.createElement('li'); li.textContent = node.label;
      const outgoing = item.edges.filter((edge) => edge.from === node.id);
      for (const edge of outgoing) {
        const target = item.nodes.find((candidate) => candidate.id === edge.to);
        const arrow = document.createElement('span'); arrow.className = 'diagram-edge'; arrow.textContent = ` → ${edge.label ? `${edge.label} → ` : ''}${target.label}`; li.append(arrow);
      }
      list.append(li);
    }
    card.append(list);
  }
  if (item.kind === 'steps') {
    addText('h3', item.title);
    const list = document.createElement('ol'); list.className = 'step-list';
    for (const step of item.steps) { const li = document.createElement('li'); const title = document.createElement('strong'); title.textContent = step.title; const detail = document.createElement('p'); detail.textContent = step.detail; li.append(title, detail); list.append(li); }
    card.append(list);
  }
  board.append(card); board.scrollTop = board.scrollHeight;
  return true;
}
