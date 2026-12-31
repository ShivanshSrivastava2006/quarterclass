/* riemann_ftc.js - MathTools plugin: Riemann sums, exact area F(b)-F(a), and dA/db = f(b) (FTC) */
(function (root) {
  'use strict';
  const MT = root.MT || (typeof require === 'function' ? require('../mt.js') : null);
  if (!MT || !MT.registerTool) return;
  const { clamp, isNum, fmt } = MT;
  const { N, I, E } = MT.schema;
  const FNS = ['x2', 'sin', 'exp', 'cubic'];
  const RULES = ['left', 'mid', 'right', 'trap'];
  const F = {
    x2: { f: x => x * x, F: x => x * x * x / 3, name: 'x²' },
    sin: { f: Math.sin, F: x => -Math.cos(x), name: 'sin x' },
    exp: { f: Math.exp, F: Math.exp, name: 'eˣ' },
    cubic: { f: x => 0.25 * x * x * x - x + 1, F: x => x ** 4 / 16 - x * x / 2 + x, name: 'x³/4 − x + 1' }
  };

  function riemannCalc(p) {
    const fn = FNS.includes(p && p.fn) ? p.fn : 'x2';
    const rule = RULES.includes(p && p.rule) ? p.rule : 'left';
    const n = clamp(Math.round(isNum(p && p.n_rects) ? p.n_rects : 8), 2, 60);
    let a = clamp(isNum(p && p.a) ? p.a : 0, -3, 3), b = clamp(isNum(p && p.b) ? p.b : 2, -3, 3);
    if (a > b) { const t = a; a = b; b = t; }
    if (b - a < 0.2) b = a + 0.2;
    const f = F[fn].f, dx = (b - a) / n;
    let sum = 0;
    for (let i = 0; i < n; i++) {
      const x0 = a + i * dx, x1 = x0 + dx;
      sum += (rule === 'left' ? f(x0) : rule === 'right' ? f(x1) : rule === 'mid' ? f((x0 + x1) / 2) : (f(x0) + f(x1)) / 2) * dx;
    }
    const exact = F[fn].F(b) - F[fn].F(a);
    return { fn, rule, n, a, b, dx, sum, exact, err: sum - exact, fb: f(b), dA_db: f(b) };
  }

  function quantities(tool, p) {
    const r = riemannCalc(p);
    return { n: r.n, dx: r.dx, sum: r.sum, exact: r.exact, err: r.err, abs_err: Math.abs(r.err), fb: r.fb, dA_db: r.dA_db };
  }

  function build(host, tool, C, svg) {
    const W = tool.wide ? 1236 : 760, H = 600;
    const el = svg.h('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}` }, host);
    const cid = 'clip_rf_' + tool.id;
    svg.h('clipPath', { id: cid }, svg.h('defs', {}, el)).appendChild(svg.h('rect', { x: 56, y: 70, width: W - 84, height: 360 }));
    const g = svg.h('g', {}, el);
    const halo = { 'paint-order': 'stroke', stroke: '#0f1523', 'stroke-width': 4, 'font-weight': 700 };
    return p => {
      g.textContent = '';
      const r = riemannCalc(p), f = F[r.fn].f;
      const ax = 56, ay = 70, aw = W - 84, ah = 360, ab = ay + ah;
      const xmin = r.a - 0.6, xmax = r.b + 0.6;
      let ymin = 0, ymax = 0;
      for (let i = 0; i <= 80; i++) { const y = f(xmin + (xmax - xmin) * i / 80); if (isFinite(y)) { ymin = Math.min(ymin, y); ymax = Math.max(ymax, y); } }
      const padY = Math.max(0.3, (ymax - ymin) * 0.12);
      ymin -= padY; ymax += padY;
      const X = x => ax + (x - xmin) / (xmax - xmin) * aw, Y = y => ab - (y - ymin) / (ymax - ymin) * ah;
      svg.text(g, 28, 34, `Riemann sum of ${F[r.fn].name}  on [${fmt(r.a)}, ${fmt(r.b)}]`, C.ink, 19, 'start', { 'font-weight': 700 });
      svg.text(g, W - 28, 34, `${r.rule} rule, n = ${r.n}`, C.kappa || '#ffd166', 15, 'end', { 'font-weight': 700 });
      svg.h('rect', { x: ax, y: ay, width: aw, height: ah, rx: 8, fill: '#0f1523', stroke: '#2c3950' }, g);
      const cg = svg.h('g', { 'clip-path': `url(#${cid})` }, g);
      svg.h('line', { x1: ax, y1: Y(0), x2: ax + aw, y2: Y(0), stroke: '#fff', 'stroke-opacity': 0.3 }, cg);
      // exact area under the curve
      let d = `M${X(r.a).toFixed(1)} ${Y(0).toFixed(1)} `;
      for (let i = 0; i <= 80; i++) { const x = r.a + (r.b - r.a) * i / 80; d += `L${X(x).toFixed(1)} ${Y(f(x)).toFixed(1)} `; }
      svg.h('path', { d: d + `L${X(r.b).toFixed(1)} ${Y(0).toFixed(1)} Z`, fill: C.area, 'fill-opacity': 0.16 }, cg);
      // rectangles / trapezoids
      for (let i = 0; i < r.n; i++) {
        const x0 = r.a + i * r.dx, x1 = x0 + r.dx;
        const y0 = f(x0), y1 = f(x1);
        const h0 = r.rule === 'left' ? y0 : r.rule === 'right' ? y1 : f((x0 + x1) / 2);
        const col = (r.rule === 'trap' ? (y0 + y1) / 2 : h0) >= 0 ? C.lmin : C.lmax;
        const pts = r.rule === 'trap'
          ? [[x0, 0], [x0, y0], [x1, y1], [x1, 0]] : [[x0, 0], [x0, h0], [x1, h0], [x1, 0]];
        svg.h('polygon', { points: pts.map(q => `${X(q[0]).toFixed(1)},${Y(q[1]).toFixed(1)}`).join(' '), fill: col, 'fill-opacity': 0.4, stroke: col, 'stroke-width': r.n > 30 ? 0.6 : 1.4 }, cg);
      }
      let cd = '';
      for (let i = 0; i <= 160; i++) { const x = xmin + (xmax - xmin) * i / 160; cd += (i ? 'L' : 'M') + `${X(x).toFixed(1)} ${Y(f(x)).toFixed(1)} `; }
      svg.h('path', { d: cd, fill: 'none', stroke: C.kappa, 'stroke-width': 3 }, cg);
      // FTC marker at x = b: dA/db = f(b)
      svg.h('line', { x1: X(r.b), y1: Y(0), x2: X(r.b), y2: Y(r.fb), stroke: C.grad, 'stroke-width': 3.5 }, cg);
      svg.text(g, clamp(X(r.b), ax + 70, ax + aw - 70), clamp(Y(r.fb) - 10, ay + 18, ab - 6), `dA/db = f(b) = ${fmt(r.fb)}`, C.grad, 14, 'middle', halo);
      const fy = 470;
      svg.h('rect', { x: 28, y: fy, width: W - 56, height: 114, rx: 10, fill: '#0f1523', stroke: '#2c3950' }, g);
      svg.text(g, 48, fy + 30, `Riemann sum = ${fmt(r.sum)}`, C.lmin, 17, 'start', { 'font-weight': 700 });
      svg.text(g, W / 2, fy + 30, `F(b) − F(a) = ${fmt(r.exact)}`, C.area, 17, 'middle', { 'font-weight': 700 });
      svg.text(g, W - 48, fy + 30, `error = ${fmt(r.err)}`, C.lmax, 17, 'end', { 'font-weight': 700 });
      const gaugeW = W - 96, rel = r.exact !== 0 ? clamp(Math.abs(r.err) / Math.abs(r.exact), 0, 1) : 0;
      svg.h('rect', { x: 48, y: fy + 48, width: gaugeW, height: 16, rx: 6, fill: C.grad, 'fill-opacity': 0.3 }, g);
      svg.h('rect', { x: 48, y: fy + 48, width: Math.max(2, gaugeW * rel), height: 16, rx: 6, fill: C.lmax, 'fill-opacity': 0.85 }, g);
      svg.text(g, W / 2, fy + 90, `Δx = ${fmt(r.dx)}   n = ${r.n}   relative error ${(rel * 100).toFixed(2)}%   more rectangles shrink the gap`, C.muted, 13, 'middle');
    };
  }

  MT.registerTool('riemann_ftc', {
    at: 'main',
    props: { fn: E('x2', FNS), n_rects: I(8, 2, 60), rule: E('left', RULES), a: N(0, -3, 3), b: N(2, -3, 3) },
    math: { riemannCalc, riemannAntiderivative: (fn, x) => F[fn].F(x), riemannF: (fn, x) => F[fn].f(x) },
    quantities,
    build
  });
})(typeof window !== 'undefined' ? window : globalThis);
