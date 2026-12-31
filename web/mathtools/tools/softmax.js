/* softmax.js - MathTools plugin: logits -> exp(z/T) -> probabilities + Shannon entropy */
(function (root) {
  'use strict';
  const MT = typeof require === 'function' ? require('../mt.js') : root.MT;
  if (!MT || !MT.registerTool) return;
  const { clamp, isNum, fmt } = MT;
  const { N, V, E } = MT.schema;

  function softmaxCalc(logits, T) {
    const t = clamp(isNum(T) ? T : 1, 0.05, 5);
    const xs = Array.isArray(logits) && logits.length >= 2 ? logits : [2, 1, 0, -1];
    const scaled = xs.map(z => z / t);
    const m = Math.max(...scaled);
    const relExp = scaled.map(s => Math.exp(s - m));
    const sumRel = relExp.reduce((a, b) => a + b, 0) || 1;
    const probs = relExp.map(e => e / sumRel);
    const exps = scaled.map(s => (s > 50 ? Infinity : Math.exp(s)));
    const entropy = -probs.reduce((a, p) => (p > 1e-15 ? a + p * Math.log(p) : a), 0);
    const maxP = Math.max(...probs);
    const argmax = probs.indexOf(maxP);
    return { T: t, logits: xs.slice(), scaled, relExp, exps, probs, entropy, entropy_bits: entropy / Math.LN2,
      max_entropy: Math.log(xs.length), perplexity: Math.exp(entropy), max_p: maxP, argmax };
  }

  function validate(tool, raw, colors, warn) {
    const n = tool.props.logits.length;
    if (Array.isArray(raw.labels)) {
      tool.labels = raw.labels.slice(0, n).map((s, i) => typeof s === 'string' && MT.safeTex(s) ? s.slice(0, 10) : 'z' + (i + 1));
    } else {
      tool.labels = Array.from({ length: n }, (_, i) => 'z' + (i + 1));
    }
    while (tool.labels.length < n) tool.labels.push('z' + (tool.labels.length + 1));
    return true;
  }

  function quantities(tool, p) {
    const r = softmaxCalc(p.logits, p.T);
    return { T: r.T, entropy: r.entropy, entropy_bits: r.entropy_bits, perplexity: r.perplexity,
      max_p: r.max_p, max_entropy: r.max_entropy };
  }

  function build(host, tool, C, svg) {
    const W = tool.wide ? 1236 : 760, H = 600;
    const el = svg.h('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}` }, host);
    svg.arrowDefs(el, C);
    const g = svg.h('g', {}, el);

    return p => {
      const r = softmaxCalc(p.logits, p.T);
      const n = r.probs.length;
      const labels = (tool.labels || []).slice(0, n);
      while (labels.length < n) labels.push('z' + (labels.length + 1));

      g.textContent = '';
      const cZ = C.lmin || '#4dd2ff', cE = C.kappa || '#ffd166', cP = C.grad || '#7bd88f', cT = C.lmax || '#ff6b6b';

      // Top bar: Temperature & Entropy summary
      svg.text(g, 28, 36, 'Softmax pipeline', C.ink, 20, 'start', { 'font-weight': 700 });
      const badgeX = W - 28;
      svg.h('rect', { x: badgeX - 140, y: 14, width: 140, height: 32, rx: 8, fill: '#0b0f19', stroke: cT, 'stroke-width': 1.5 }, g);
      svg.text(g, badgeX - 70, 36, `T = ${fmt(r.T)}`, cT, 18, 'middle', { 'font-weight': 700 });

      const gap = 22, padX = 26, topY = 74, botY = 486;
      const panelW = (W - padX * 2 - gap * 2) / 3;
      const panelH = botY - topY;
      const panels = [
        { title: '1. Logits  z\u1d62', sub: 'unbounded scores', col: cZ },
        { title: '2. Exp  exp(z\u1d62 / T)', sub: 'positive weights', col: cE },
        { title: '3. Probabilities  p\u1d62', sub: 'sum to 1.00', col: cP }
      ];

      panels.forEach((pn, idx) => {
        const px = padX + idx * (panelW + gap);
        svg.h('rect', { x: px, y: topY, width: panelW, height: panelH, rx: 10, fill: '#0f1523', stroke: '#2c3950' }, g);
        svg.text(g, px + panelW / 2, topY + 26, pn.title, pn.col, 17, 'middle', { 'font-weight': 700 });
        svg.text(g, px + panelW / 2, topY + 46, pn.sub, C.muted, 13, 'middle');
      });

      // Arrows between panels
      svg.arrow(g, padX + panelW + 2, topY + panelH / 2, padX + panelW + gap - 4, topY + panelH / 2, C.muted, 'ink', 2.5, 0.8);
      svg.arrow(g, padX + panelW * 2 + gap + 2, topY + panelH / 2, padX + panelW * 2 + gap * 2 - 4, topY + panelH / 2, C.muted, 'ink', 2.5, 0.8);

      const innerTop = topY + 72, innerBot = botY - 42, innerH = innerBot - innerTop;

      // Panel 1: Logits (signed bars around zero line)
      {
        const px = padX, maxAbs = Math.max(1, ...r.logits.map(Math.abs));
        const zeroY = innerTop + innerH / 2;
        svg.h('line', { x1: px + 14, y1: zeroY, x2: px + panelW - 14, y2: zeroY, stroke: '#ffffff', 'stroke-opacity': 0.25 }, g);
        const slot = (panelW - 28) / n, bw = Math.min(44, slot * 0.68);
        for (let i = 0; i < n; i++) {
          const z = r.logits[i], hBar = (Math.abs(z) / maxAbs) * (innerH * 0.44);
          const bx = px + 14 + i * slot + (slot - bw) / 2;
          const by = z >= 0 ? zeroY - hBar : zeroY;
          const col = i === r.argmax ? cZ : C.contour || '#6c8ebf';
          svg.h('rect', { x: bx, y: by, width: bw, height: Math.max(2, hBar), rx: 4, fill: col, 'fill-opacity': i === r.argmax ? 0.85 : 0.6 }, g);
          svg.text(g, bx + bw / 2, z >= 0 ? by - 7 : by + hBar + 15, fmt(z), C.ink, 13, 'middle', { 'font-weight': 600 });
          svg.text(g, bx + bw / 2, botY - 14, labels[i], C.muted, 13, 'middle');
        }
      }

      // Panel 2: Exp(z/T) (non-negative bars)
      {
        const px = padX + panelW + gap;
        svg.h('line', { x1: px + 14, y1: innerBot, x2: px + panelW - 14, y2: innerBot, stroke: '#ffffff', 'stroke-opacity': 0.25 }, g);
        const slot = (panelW - 28) / n, bw = Math.min(44, slot * 0.68);
        for (let i = 0; i < n; i++) {
          const rel = r.relExp[i], hBar = rel * (innerH * 0.88);
          const bx = px + 14 + i * slot + (slot - bw) / 2, by = innerBot - hBar;
          svg.h('rect', { x: bx, y: by, width: bw, height: Math.max(2, hBar), rx: 4, fill: cE, 'fill-opacity': 0.3 + 0.55 * rel, stroke: cE, 'stroke-width': 1.2 }, g);
          const ev = r.exps[i];
          const lbl = !isFinite(ev) ? '>1e21' : ev >= 1000 || (ev > 0 && ev < 0.01) ? ev.toExponential(1) : fmt(ev);
          svg.text(g, bx + bw / 2, by - 7, lbl, C.ink, 12, 'middle', { 'font-weight': 600 });
          svg.text(g, bx + bw / 2, botY - 14, labels[i], C.muted, 13, 'middle');
        }
      }

      // Panel 3: Probabilities p_i
      {
        const px = padX + (panelW + gap) * 2;
        svg.h('line', { x1: px + 14, y1: innerBot, x2: px + panelW - 14, y2: innerBot, stroke: '#ffffff', 'stroke-opacity': 0.25 }, g);
        const slot = (panelW - 28) / n, bw = Math.min(44, slot * 0.68);
        for (let i = 0; i < n; i++) {
          const pr = r.probs[i], hBar = pr * (innerH * 0.88);
          const bx = px + 14 + i * slot + (slot - bw) / 2, by = innerBot - hBar;
          const isMax = i === r.argmax;
          svg.h('rect', { x: bx, y: by, width: bw, height: Math.max(2, hBar), rx: 4, fill: cP, 'fill-opacity': isMax ? 0.9 : 0.45, stroke: isMax ? cP : 'none', 'stroke-width': 2 }, g);
          svg.text(g, bx + bw / 2, by - 7, (pr * 100).toFixed(1) + '%', isMax ? cP : C.ink, 12, 'middle', { 'font-weight': 700 });
          svg.text(g, bx + bw / 2, botY - 14, labels[i], C.muted, 13, 'middle');
        }
      }

      // Bottom strip: Entropy gauge H(p)
      const entY = 516, entW = W - 56, entRatio = r.max_entropy > 0 ? clamp(r.entropy / r.max_entropy, 0, 1) : 0;
      const cEnt = C.area || '#b197fc';
      svg.text(g, 28, entY + 14, `Entropy  H(p) = -\u2211 p\u1d62 log p\u1d62 = ${fmt(r.entropy)} nats  (${fmt(r.entropy_bits)} bits)`, cEnt, 16, 'start', { 'font-weight': 700 });
      svg.text(g, W - 28, entY + 14, `Perplexity = ${fmt(r.perplexity)}   (max log ${n} = ${fmt(r.max_entropy)})`, C.muted, 14, 'end');
      svg.h('rect', { x: 28, y: entY + 28, width: entW, height: 14, rx: 7, fill: '#0b0f19', stroke: '#2c3950' }, g);
      svg.h('rect', { x: 28, y: entY + 28, width: Math.max(4, entW * entRatio), height: 14, rx: 7, fill: cEnt, 'fill-opacity': 0.85 }, g);
    };
  }

  MT.registerTool('softmax', {
    at: 'main',
    props: {
      logits: V([2.4, 1.2, 0.3, -0.7], -20, 20, { minLen: 2, maxLen: 8 }),
      T: N(1, 0.05, 5)
    },
    fields: ['labels'],
    math: { softmax: softmaxCalc },
    validate,
    quantities,
    build
  });
})(typeof window !== 'undefined' ? window : globalThis);
