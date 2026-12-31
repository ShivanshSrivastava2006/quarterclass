/* taylor_partial.js - MathTools plugin: Taylor (Maclaurin) partial sums and radius of convergence */
(function (root) {
  'use strict';
  const MT = root.MT || (typeof require === 'function' ? require('../mt.js') : null);
  if (!MT || !MT.registerTool) return;
  const { clamp, isNum, fmt } = MT;
  const { N, I, E } = MT.schema;
  const FNS = ['sin', 'cos', 'exp', 'ln1px', 'inv1mx'];
  const FACT = [1]; for (let k = 1; k <= 12; k++) FACT.push(FACT[k - 1] * k);
  const DEF = {
    sin: { f: Math.sin, c: k => (k % 2 ? ((k - 1) / 2 % 2 ? -1 : 1) / FACT[k] : 0), R: Infinity, name: 'sin x', xr: 4.5, y: [-3, 3] },
    cos: { f: Math.cos, c: k => (k % 2 ? 0 : (k / 2 % 2 ? -1 : 1) / FACT[k]), R: Infinity, name: 'cos x', xr: 4.5, y: [-3, 3] },
    exp: { f: Math.exp, c: k => 1 / FACT[k], R: Infinity, name: 'eˣ', xr: 3, y: [-2, 8] },
    ln1px: { f: x => (x > -1 ? Math.log(1 + x) : NaN), c: k => (k === 0 ? 0 : (k % 2 ? 1 : -1) / k), R: 1, name: 'ln(1+x)', xr: 2.5, y: [-4, 3] },
    inv1mx: { f: x => (x === 1 ? NaN : 1 / (1 - x)), c: () => 1, R: 1, name: '1/(1−x)', xr: 2.5, y: [-3, 6] }
  };

  function partial(fn, order, x) {
    const d = DEF[FNS.includes(fn) ? fn : 'sin'], o = clamp(Math.round(isNum(order) ? order : 3), 0, 11);
    let s = 0, pw = 1;
    for (let k = 0; k <= o; k++) { s += d.c(k) * pw; pw *= x; }
    return s;
  }

  function taylorCalc(p) {
    const fn = FNS.includes(p && p.fn) ? p.fn : 'sin';
    const order = clamp(Math.round(isNum(p && p.order) ? p.order : 3), 0, 11);
    const x0 = clamp(isNum(p && p.x0) ? p.x0 : 0, -2, 2);
    const fx = DEF[fn].f(x0), px = partial(fn, order, x0);
    return { fn, order, x0, fx, px, err: Math.abs(fx - px), radius: DEF[fn].R, inside: Math.abs(x0) < DEF[fn].R ? 1 : 0 };
  }

  function quantities(tool, p) {
    const r = taylorCalc(p);
    return { order: r.order, x0: r.x0, f_x0: r.fx, p_x0: r.px, err: r.err, inside: r.inside, radius: isFinite(r.radius) ? r.radius : NaN };
  }

  function build(host, tool, C, svg) {
    const W = tool.wide ? 1236 : 760, H = 600;
    const el = svg.h('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}` }, host);
    const cid = 'clip_tp_' + tool.id;
    svg.h('clipPath', { id: cid }, svg.h('defs', {}, el)).appendChild(svg.h('rect', { x: 56, y: 70, width: W - 84, height: 380 }));
    const g = svg.h('g', {}, el);
    const halo = { 'paint-order': 'stroke', stroke: '#0f1523', 'stroke-width': 4, 'font-weight': 700 };
    return p => {
      g.textContent = '';
      const r = taylorCalc(p), d = DEF[r.fn];
      const ax = 56, ay = 70, aw = W - 84, ah = 380, ab = ay + ah;
      const xmin = -d.xr, xmax = d.xr, ymin = d.y[0], ymax = d.y[1];
      const X = x => ax + (x - xmin) / (xmax - xmin) * aw, Y = y => ab - (y - ymin) / (ymax - ymin) * ah;
      svg.text(g, 28, 34, `Taylor partial sum of ${d.name} at x = 0`, C.ink, 19, 'start', { 'font-weight': 700 });
      svg.text(g, W - 28, 34, `order n = ${r.order}`, C.kappa, 15, 'end', { 'font-weight': 700 });
      svg.h('rect', { x: ax, y: ay, width: aw, height: ah, rx: 8, fill: '#0f1523', stroke: '#2c3950' }, g);
      const cg = svg.h('g', { 'clip-path': `url(#${cid})` }, g);
      svg.h('line', { x1: ax, y1: Y(0), x2: ax + aw, y2: Y(0), stroke: '#fff', 'stroke-opacity': 0.3 }, cg);
      svg.h('line', { x1: X(0), y1: ay, x2: X(0), y2: ab, stroke: '#fff', 'stroke-opacity': 0.3 }, cg);
      if (isFinite(d.R)) {
        [-d.R, d.R].forEach(v => svg.h('line', { x1: X(v), y1: ay, x2: X(v), y2: ab, stroke: C.lmax, 'stroke-width': 2, 'stroke-dasharray': '7 5' }, cg));
        svg.h('rect', { x: X(-d.R), y: ay, width: X(d.R) - X(-d.R), height: ah, fill: C.grad, 'fill-opacity': 0.06 }, cg);
      }
      const curve = (fun, col, w, dash) => {
        let path = '', pen = false;
        for (let i = 0; i <= 240; i++) {
          const x = xmin + (xmax - xmin) * i / 240, y = fun(x);
          if (!isFinite(y) || Math.abs(y) > 50 || Math.abs(x - 1) < 1e-9 && r.fn === 'inv1mx') { pen = false; continue; }
          path += (pen ? 'L' : 'M') + `${X(x).toFixed(1)} ${Y(y).toFixed(1)} `; pen = true;
        }
        if (path) svg.h('path', { d: path, fill: 'none', stroke: col, 'stroke-width': w, 'stroke-dasharray': dash || '' }, cg);
      };
      curve(d.f, C.kappa, 3.2);
      curve(x => partial(r.fn, r.order, x), C.lmin, 3.2);
      if (isFinite(r.fx)) svg.h('circle', { cx: X(r.x0), cy: clamp(Y(r.fx), ay, ab), r: 6, fill: C.kappa, stroke: '#0f1523' }, cg);
      if (isFinite(r.px)) svg.h('circle', { cx: X(r.x0), cy: clamp(Y(r.px), ay, ab), r: 6, fill: C.lmin, stroke: '#0f1523' }, cg);
      if (isFinite(d.R)) {
        svg.text(g, X(d.R) + 8, ay + 18, `R = ${d.R}`, C.lmax, 14, 'start', halo);
        svg.text(g, X(-d.R) - 8, ay + 18, `R = ${d.R}`, C.lmax, 14, 'end', halo);
      }
      const fy = 478;
      svg.h('rect', { x: 28, y: fy, width: W - 56, height: 106, rx: 10, fill: '#0f1523', stroke: '#2c3950' }, g);
      svg.text(g, 48, fy + 28, `true f = ${fmt(r.fx)}`, C.kappa, 16, 'start', { 'font-weight': 700 });
      svg.text(g, W / 2, fy + 28, `P${r.order}(${fmt(r.x0)}) = ${fmt(r.px)}`, C.lmin, 16, 'middle', { 'font-weight': 700 });
      svg.text(g, W - 48, fy + 28, `|error| = ${fmt(r.err)}`, C.lmax, 16, 'end', { 'font-weight': 700 });
      const msg = !isFinite(d.R) ? 'radius of convergence is infinite: every x is eventually hugged'
        : r.inside ? `x = ${fmt(r.x0)} is inside |x| < ${d.R}: more terms shrink the error`
          : `x = ${fmt(r.x0)} is outside |x| < ${d.R}: more terms make the error blow up`;
      svg.text(g, W / 2, fy + 62, msg, r.inside ? C.grad : C.lmax, 14, 'middle', { 'font-weight': 600 });
      svg.text(g, W / 2, fy + 90, 'gold = true function, blue = degree-n polynomial, dashed red = radius of convergence', C.muted, 12, 'middle');
    };
  }

  MT.registerTool('taylor_partial', {
    at: 'main',
    props: { fn: E('sin', FNS), order: I(3, 0, 11), x0: N(0, -2, 2) },
    math: { taylorPartial: partial, taylorCalc, taylorTrue: (fn, x) => DEF[fn].f(x) },
    quantities,
    build
  });
})(typeof window !== 'undefined' ? window : globalThis);
