/* attn_heat.js - MathTools plugin: QK^T/sqrt(d) heatmap, causal mask, softmax row, weighted sum of V */
(function (root) {
  'use strict';
  const MT = typeof require === 'function' ? require('../mt.js') : root.MT;
  if (!MT || !MT.registerTool) return;
  const { clamp, isNum, fmt } = MT;
  const { N } = MT.schema;

  function defMat(n, d, seed) {
    const out = [];
    for (let i = 0; i < n; i++) {
      const r = [];
      for (let j = 0; j < d; j++) r.push(Math.round(Math.sin((i + 1) * 1.7 + (j + 1) * 2.3 + seed) * 20) / 10);
      out.push(r);
    }
    return out;
  }

  function attnCalc(Q, K, V, nRaw, dRaw, maskRaw) {
    const n = clamp(Math.round(isNum(nRaw) ? nRaw : 4), 2, 6);
    const d = clamp(isNum(dRaw) ? dRaw : 4, 1, 64);
    const mask = clamp(isNum(maskRaw) ? maskRaw : 1, 0, 1);
    const dVis = Q[0].length;
    const scores = [], masked = [], probs = [];
    const scale = Math.sqrt(d);
    for (let i = 0; i < n; i++) {
      const sr = [], mr = [];
      for (let j = 0; j < n; j++) {
        let dot = 0;
        for (let k = 0; k < dVis; k++) dot += Q[i][k] * K[j][k];
        const s = dot / scale;
        sr.push(s);
        mr.push(j > i ? s - mask * 30 : s);
      }
      scores.push(sr);
      masked.push(mr);
      const mx = Math.max(...mr);
      const ex = mr.map(v => Math.exp(v - mx));
      const sm = ex.reduce((a, b) => a + b, 0) || 1;
      probs.push(ex.map(v => v / sm));
    }
    const dv = V[0].length;
    const out = [];
    for (let i = 0; i < n; i++) {
      const o = Array(dv).fill(0);
      for (let j = 0; j < n; j++) for (let k = 0; k < dv; k++) o[k] += probs[i][j] * V[j][k];
      out.push(o);
    }
    return { n, d, mask, scores, masked, probs, V: V.slice(0, n), out };
  }

  function cleanSmallMat(M, n, fallbackSeed) {
    if (!Array.isArray(M) || M.length < n) return defMat(n, 3, fallbackSeed);
    const cols = Array.isArray(M[0]) ? clamp(M[0].length, 1, 4) : 0;
    if (!cols) return defMat(n, 3, fallbackSeed);
    const valid = M.slice(0, n).every(r => Array.isArray(r) && r.length === cols && r.every(isNum));
    if (!valid) return defMat(n, 3, fallbackSeed);
    return M.slice(0, n).map(r => r.map(v => clamp(v, -10, 10)));
  }

  function validate(tool, raw) {
    const n = clamp(Math.round(tool.props.n), 2, 6);
    tool.props.n = n;
    tool.Q = cleanSmallMat(raw.Q, n, 0.3);
    tool.K = cleanSmallMat(raw.K, n, 1.1);
    if (tool.Q[0].length !== tool.K[0].length) {
      tool.Q = defMat(n, 3, 0.3); tool.K = defMat(n, 3, 1.1);
    }
    tool.V = cleanSmallMat(raw.V, n, 2.2);
    const defTok = ['The', 'cat', 'sat', 'on', 'the', 'mat'];
    tool.tokens = Array.isArray(raw.tokens)
      ? Array.from({ length: n }, (_, i) => typeof raw.tokens[i] === 'string' && MT.safeTex(raw.tokens[i]) ? raw.tokens[i].slice(0, 8) : defTok[i])
      : defTok.slice(0, n);
    return true;
  }

  function quantities(tool, props) {
    const r = attnCalc(tool.Q, tool.K, tool.V, props.n, props.d, props.mask);
    const row = clamp(Math.round(props.row < 0 ? r.n - 1 : props.row), 0, r.n - 1);
    const pr = r.probs[row];
    const ent = -pr.reduce((a, p) => (p > 1e-12 ? a + p * Math.log(p) : a), 0);
    return { n: r.n, d: r.d, mask: r.mask, row, max_weight: Math.max(...pr), row_entropy: ent };
  }

  function build(host, tool, C, svg) {
    const W = tool.wide ? 1236 : 760, H = 600;
    const el = svg.h('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}` }, host);
    svg.arrowDefs(el, C);
    const g = svg.h('g', {}, el);

    return props => {
      const r = attnCalc(tool.Q, tool.K, tool.V, props.n, props.d, props.mask);
      const n = r.n, dv = r.V[0].length;
      const activeRow = props.row >= -0.01 ? clamp(Math.round(props.row), 0, n - 1) : -1;
      g.textContent = '';

      const cScore = C.lmin || '#4dd2ff', cMask = C.lmax || '#ff6b6b', cProb = C.grad || '#7bd88f', cRow = C.kappa || '#ffd166';
      svg.text(g, 28, 34, `Scaled Dot-Product Attention  (n=${n}, d=${fmt(r.d)}, mask=${r.mask.toFixed(2)})`, C.ink, 18, 'start', { 'font-weight': 700 });

      const cs = Math.min(48, Math.floor((W - 280) / (2 * n + dv)));
      const matW = n * cs, vW = dv * cs;
      const xS = 54, xA = xS + matW + 52, xV = xA + matW + 52;
      const y0 = 112;

      svg.text(g, xS + matW / 2, y0 - 36, '1. S = QKᵀ / √d', cScore, 15, 'middle', { 'font-weight': 700 });
      svg.text(g, xA + matW / 2, y0 - 36, '2. A = softmax(mask(S))', cProb, 15, 'middle', { 'font-weight': 700 });
      svg.text(g, xV + vW / 2, y0 - 36, '3. V  →  O = AV', C.path || '#ffa94d', 15, 'middle', { 'font-weight': 700 });

      const maxAbsS = Math.max(0.5, ...r.scores.flat().map(Math.abs));
      for (let i = 0; i < n; i++) {
        const isSel = activeRow === i;
        const dimRow = activeRow >= 0 && !isSel ? 0.35 : 1;
        svg.text(g, xS - 8, y0 + i * cs + cs / 2 + 4, tool.tokens[i], isSel ? cRow : C.muted, 12, 'end', { 'font-weight': isSel ? 700 : 400 });
        for (let j = 0; j < n; j++) {
          if (i === 0) svg.text(g, xS + j * cs + cs / 2, y0 - 10, tool.tokens[j], C.muted, 11, 'middle');
          if (i === 0) svg.text(g, xA + j * cs + cs / 2, y0 - 10, tool.tokens[j], C.muted, 11, 'middle');

          const isMasked = j > i && r.mask > 0.02;
          const sx = xS + j * cs, sy = y0 + i * cs;
          const normS = clamp(r.scores[i][j] / maxAbsS, -1, 1);
          const sCol = normS >= 0 ? cScore : cMask;
          svg.h('rect', { x: sx + 2, y: sy + 2, width: cs - 4, height: cs - 4, rx: 5,
            fill: isMasked && r.mask > 0.5 ? '#1b2234' : sCol,
            'fill-opacity': isMasked && r.mask > 0.5 ? 0.6 : (0.12 + 0.45 * Math.abs(normS)) * dimRow,
            stroke: isSel ? cRow : '#2c3950', 'stroke-width': isSel ? 2 : 1 }, g);
          svg.text(g, sx + cs / 2, sy + cs / 2 + 4, isMasked && r.mask > 0.5 ? '-∞' : fmt(r.scores[i][j]),
            isMasked && r.mask > 0.5 ? cMask : C.ink, 12, 'middle', { opacity: dimRow });

          // Softmax weight cell
          const ax = xA + j * cs, pr = r.probs[i][j];
          svg.h('rect', { x: ax + 2, y: sy + 2, width: cs - 4, height: cs - 4, rx: 5,
            fill: cProb, 'fill-opacity': (0.06 + 0.78 * pr) * dimRow,
            stroke: isSel ? cRow : '#2c3950', 'stroke-width': isSel ? 2 : 1 }, g);
          svg.text(g, ax + cs / 2, sy + cs / 2 + 4, pr.toFixed(2), pr > 0.45 && dimRow > 0.5 ? '#0b0f19' : C.ink, 12, 'middle',
            { 'font-weight': pr > 0.3 ? 700 : 400, opacity: dimRow });
        }
      }

      // V matrix (highlighted by activeRow weights if selected)
      const rowFocus = activeRow >= 0 ? activeRow : n - 1;
      for (let j = 0; j < n; j++) {
        const w = r.probs[rowFocus][j];
        for (let k = 0; k < dv; k++) {
          const vx = xV + k * cs, vy = y0 + j * cs;
          svg.h('rect', { x: vx + 2, y: vy + 2, width: cs - 4, height: cs - 4, rx: 5,
            fill: C.path || '#ffa94d', 'fill-opacity': 0.08 + 0.45 * w, stroke: '#2c3950' }, g);
          svg.text(g, vx + cs / 2, vy + cs / 2 + 4, fmt(r.V[j][k]), C.ink, 12, 'middle');
        }
        svg.text(g, xV + vW + 8, y0 + j * cs + cs / 2 + 4, `× ${w.toFixed(2)}`, cProb, 12, 'start', { 'font-weight': 600 });
      }

      // Weighted sum output box at bottom
      const oy = y0 + n * cs + 44;
      svg.h('rect', { x: 28, y: oy, width: W - 56, height: Math.max(100, H - oy - 24), rx: 10, fill: '#0f1523', stroke: '#2c3950' }, g);
      const qTok = tool.tokens[rowFocus];
      svg.text(g, 46, oy + 28, `Weighted sum for query "${qTok}" (row ${rowFocus + 1}):`, cRow, 16, 'start', { 'font-weight': 700 });
      const terms = r.probs[rowFocus].map((w, j) => `${w.toFixed(2)}·V[${tool.tokens[j]}]`).join('  +  ');
      svg.text(g, 46, oy + 56, `O[${rowFocus + 1}] = ${terms}`, C.ink, 14, 'start');
      const oVec = '[' + r.out[rowFocus].map(v => v.toFixed(2)).join(', ') + ']';
      svg.text(g, 46, oy + 84, `Output vector O[${rowFocus + 1}] = ${oVec}`, cProb, 16, 'start', { 'font-weight': 700 });
    };
  }

  MT.registerTool('attn_heat', {
    at: 'main',
    props: {
      n: N(4, 2, 6),
      d: N(4, 1, 64),
      mask: N(1, 0, 1),
      row: N(2, -1, 5)
    },
    fields: ['Q', 'K', 'V', 'tokens'],
    math: { attnCalc },
    validate,
    quantities,
    build
  });
})(typeof window !== 'undefined' ? window : globalThis);
