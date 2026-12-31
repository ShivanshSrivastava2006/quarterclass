/* entropy_ce.js - MathTools plugin: p & q bars, cross-entropy as area of -log q weighted by p, KL gap */
(function (root) {
  'use strict';
  const MT = typeof require === 'function' ? require('../mt.js') : root.MT;
  if (!MT || !MT.registerTool) return;
  const { clamp, isNum, fmt } = MT;
  const { N, V, E } = MT.schema;

  function normDist(arr, k) {
    const a = (Array.isArray(arr) ? arr : [0.5, 0.5]).slice(0, k).map(x => Math.max(1e-4, isNum(x) ? x : 1e-4));
    while (a.length < k) a.push(1e-4);
    const s = a.reduce((u, v) => u + v, 0) || 1;
    return a.map(x => x / s);
  }

  function entropyCeCalc(pRaw, qRaw, unit) {
    const k = clamp(Math.min(Array.isArray(pRaw) ? pRaw.length : 4, Array.isArray(qRaw) ? qRaw.length : 4), 2, 8);
    const p = normDist(pRaw, k), q = normDist(qRaw, k);
    const logFn = unit === 'nats' ? Math.log : Math.log2;
    const infoP = p.map(x => -logFn(x));
    const infoQ = q.map(x => -logFn(x));
    const klTerms = p.map((pi, i) => pi * (infoQ[i] - infoP[i]));
    const H_p = p.reduce((s, pi, i) => s + pi * infoP[i], 0);
    const H_pq = p.reduce((s, pi, i) => s + pi * infoQ[i], 0);
    const kl = Math.max(0, H_pq - H_p);
    return { p, q, infoP, infoQ, klTerms, H_p, H_pq, kl, unit: unit === 'nats' ? 'nats' : 'bits' };
  }

  function validate(tool, raw) {
    const k = Math.min(tool.props.p.length, tool.props.q.length);
    if (k < 2) return false;
    tool.props.p = tool.props.p.slice(0, k);
    tool.props.q = tool.props.q.slice(0, k);
    if (Array.isArray(raw.labels)) {
      tool.labels = raw.labels.slice(0, k).map((s, i) => typeof s === 'string' && MT.safeTex(s) ? s.slice(0, 8) : 'x' + (i + 1));
    } else {
      tool.labels = Array.from({ length: k }, (_, i) => 'x' + (i + 1));
    }
    while (tool.labels.length < k) tool.labels.push('x' + (tool.labels.length + 1));
    return true;
  }

  function quantities(tool, props) {
    const r = entropyCeCalc(props.p, props.q, props.unit);
    return { H_p: r.H_p, H_pq: r.H_pq, kl: r.kl };
  }

  function build(host, tool, C, svg) {
    const W = tool.wide ? 1236 : 760, H = 600;
    const el = svg.h('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}` }, host);
    const g = svg.h('g', {}, el);

    return props => {
      const r = entropyCeCalc(props.p, props.q, props.unit);
      const k = r.p.length;
      const labels = (tool.labels || []).slice(0, k);
      while (labels.length < k) labels.push('x' + (labels.length + 1));

      g.textContent = '';
      const cP = C.p || C.lmin || '#4dd2ff', cQ = C.q || C.path || '#ffa94d', cKL = C.kl || C.lmax || '#ff6b6b', cCE = C.ce || C.area || '#b197fc';
      const uName = r.unit;

      svg.text(g, 28, 34, 'Entropy, Cross-Entropy, and KL Divergence', C.ink, 19, 'start', { 'font-weight': 700 });
      // Legend top-right
      const leg = [{ t: 'p (true)', c: cP }, { t: 'q (model)', c: cQ }, { t: 'KL gap', c: cKL }];
      leg.forEach((it, idx) => {
        const lx = W - 300 + idx * 96;
        svg.h('rect', { x: lx, y: 20, width: 12, height: 12, rx: 3, fill: it.c }, g);
        svg.text(g, lx + 17, 31, it.t, C.muted, 13, 'start');
      });

      // Top section: p vs q probability bars
      const topX = 56, topY = 56, topW = W - 84, topH = 178, barBase = topY + topH - 26;
      svg.h('rect', { x: 24, y: topY - 8, width: W - 48, height: topH + 14, rx: 10, fill: '#0f1523', stroke: '#2c3950' }, g);
      svg.text(g, 38, topY + 14, 'Distributions  p\u1d62  vs  q\u1d62', C.ink, 15, 'start', { 'font-weight': 600 });
      const maxPQ = Math.max(0.4, ...r.p, ...r.q);
      svg.h('line', { x1: topX, y1: barBase, x2: topX + topW, y2: barBase, stroke: '#ffffff', 'stroke-opacity': 0.25 }, g);
      const slot = topW / k, bw = Math.min(34, slot * 0.34), usableH = topH - 58;
      for (let i = 0; i < k; i++) {
        const cx = topX + i * slot + slot / 2;
        const hp = (r.p[i] / maxPQ) * usableH, hq = (r.q[i] / maxPQ) * usableH;
        svg.h('rect', { x: cx - bw - 2, y: barBase - hp, width: bw, height: Math.max(2, hp), rx: 3, fill: cP, 'fill-opacity': 0.85 }, g);
        svg.h('rect', { x: cx + 2, y: barBase - hq, width: bw, height: Math.max(2, hq), rx: 3, fill: cQ, 'fill-opacity': 0.85 }, g);
        svg.text(g, cx - bw / 2 - 2, barBase - hp - 5, r.p[i].toFixed(2), cP, 11, 'middle');
        svg.text(g, cx + bw / 2 + 2, barBase - hq - 5, r.q[i].toFixed(2), cQ, 11, 'middle');
        svg.text(g, cx, barBase + 16, labels[i], C.muted, 13, 'middle');
      }

      // Bottom section: Area plot (width = p_i, height = -log p_i and -log q_i)
      const areaBoxY = 256, areaBoxH = 266;
      svg.h('rect', { x: 24, y: areaBoxY, width: W - 48, height: areaBoxH, rx: 10, fill: '#0f1523', stroke: '#2c3950' }, g);
      svg.text(g, 38, areaBoxY + 24, `Area = \u2211 p\u1d62 \u00B7 (\u2212log q\u1d62) = H(p, q)   [width = p\u1d62, height = \u2212log q\u1d62 in ${uName}]`, C.ink, 14, 'start', { 'font-weight': 600 });

      const ax = 72, ay = areaBoxY + 46, aw = W - 110, ah = areaBoxH - 86, ab = ay + ah;
      const maxInfo = Math.max(2.5, ...r.infoP, ...r.infoQ);
      svg.h('line', { x1: ax, y1: ab, x2: ax + aw, y2: ab, stroke: '#ffffff', 'stroke-opacity': 0.3 }, g);
      svg.h('line', { x1: ax, y1: ay, x2: ax, y2: ab, stroke: '#ffffff', 'stroke-opacity': 0.3 }, g);
      svg.text(g, ax - 8, ay + 6, fmt(maxInfo), C.muted, 11, 'end');
      svg.text(g, ax - 8, ab + 4, '0', C.muted, 11, 'end');

      let xCur = ax;
      for (let i = 0; i < k; i++) {
        const wSlice = r.p[i] * aw;
        const hP = (r.infoP[i] / maxInfo) * ah;
        const hQ = (r.infoQ[i] / maxInfo) * ah;

        // Cross-entropy rectangle height -log q_i (outlined in cCE / cQ)
        // Base entropy H(p) = p_i * (-log p_i)
        svg.h('rect', { x: xCur + 1, y: ab - hP, width: Math.max(1, wSlice - 2), height: Math.max(1, hP), fill: cP, 'fill-opacity': 0.32, stroke: cP, 'stroke-width': 1.2 }, g);

        if (hQ > hP + 0.5) {
          // Excess surprise when q_i < p_i: KL gap above -log p_i
          svg.h('rect', { x: xCur + 1, y: ab - hQ, width: Math.max(1, wSlice - 2), height: hQ - hP, fill: cKL, 'fill-opacity': 0.45 * props.show_kl, stroke: cKL, 'stroke-width': 1.2, opacity: props.show_kl }, g);
        } else if (hP - hQ > 0.5) {
          // q_i > p_i: q under-prices this slice (offset by larger excess elsewhere)
          svg.h('rect', { x: xCur + 1, y: ab - hQ, width: Math.max(1, wSlice - 2), height: Math.max(1, hQ), fill: 'none', stroke: cQ, 'stroke-width': 2, 'stroke-dasharray': '4 3' }, g);
        }
        // Top cap for -log q_i
        svg.h('line', { x1: xCur + 1, y1: ab - hQ, x2: xCur + Math.max(2, wSlice - 1), y2: ab - hQ, stroke: cQ, 'stroke-width': 2.5 }, g);
        if (wSlice > 34) {
          svg.text(g, xCur + wSlice / 2, ab + 16, `${labels[i]} (${(r.p[i] * 100).toFixed(0)}%)`, C.muted, 11, 'middle');
        }
        xCur += wSlice;
      }

      // Bottom equation / summary bar
      const sy = 542;
      svg.text(g, 28, sy + 18, `H(p) = ${fmt(r.H_p)} ${uName}`, cP, 17, 'start', { 'font-weight': 700 });
      svg.text(g, W / 2, sy + 18, `+   D_KL(p || q) = ${fmt(r.kl)} ${uName}`, cKL, 17, 'middle', { 'font-weight': 700 });
      svg.text(g, W - 28, sy + 18, `=   H(p, q) = ${fmt(r.H_pq)} ${uName}`, cCE, 17, 'end', { 'font-weight': 700 });

      // Proportional summary bar
      const sumY = sy + 30, sumW = W - 56, tot = Math.max(1e-6, r.H_pq);
      const wHp = (r.H_p / tot) * sumW, wKl = (r.kl / tot) * sumW;
      svg.h('rect', { x: 28, y: sumY, width: Math.max(2, wHp), height: 12, rx: 4, fill: cP, 'fill-opacity': 0.85 }, g);
      if (wKl > 1) svg.h('rect', { x: 28 + wHp, y: sumY, width: wKl, height: 12, rx: 4, fill: cKL, 'fill-opacity': 0.85 }, g);
    };
  }

  MT.registerTool('entropy_ce', {
    at: 'main',
    props: {
      p: V([0.55, 0.25, 0.12, 0.08], 0.001, 1, { minLen: 2, maxLen: 8 }),
      q: V([0.25, 0.25, 0.25, 0.25], 0.001, 1, { minLen: 2, maxLen: 8 }),
      unit: E('bits', ['bits', 'nats']),
      show_kl: N(1, 0, 1)
    },
    fields: ['labels'],
    math: { entropyCe: entropyCeCalc },
    validate,
    quantities,
    build
  });
})(typeof window !== 'undefined' ? window : globalThis);
