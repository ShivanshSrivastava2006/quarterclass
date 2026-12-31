/* complex_euler.js - MathTools plugin: complex plane, multiply = rotate+scale, Euler's formula, roots of unity */
(function (root) {
  'use strict';
  const MT = root.MT || (typeof require === 'function' ? require('../mt.js') : null);
  if (!MT || !MT.registerTool) return;
  const { clamp, isNum, fmt } = MT;
  const { N, I, E } = MT.schema;
  const MODES = ['mul', 'euler', 'roots_unity'];
  const Z0 = [1, 0.5]; // fixed multiplicand in `mul` mode

  function calc(p) {
    const mode = MODES.includes(p && p.mode) ? p.mode : 'mul';
    const r = clamp(isNum(p && p.r) ? p.r : 1, 0.2, 3);
    const theta = clamp(isNum(p && p.theta) ? p.theta : 1.57, -6.283, 6.283);
    const nRoots = clamp(Math.round(isNum(p && p.n_roots) ? p.n_roots : 5), 2, 8);
    const w = [r * Math.cos(theta), r * Math.sin(theta)];
    const prod = [w[0] * Z0[0] - w[1] * Z0[1], w[0] * Z0[1] + w[1] * Z0[0]];
    const roots = [];
    for (let k = 0; k < nRoots; k++) roots.push([Math.cos(2 * Math.PI * k / nRoots), Math.sin(2 * Math.PI * k / nRoots)]);
    const rootSum = roots.reduce((s, z) => [s[0] + z[0], s[1] + z[1]], [0, 0]);
    return { mode, r, theta, n_roots: nRoots, w, prod, roots, root_sum: rootSum, z0: Z0 };
  }

  function quantities(tool, p) {
    const c = calc(p);
    return {
      r: c.r, theta: c.theta, theta_deg: c.theta * 180 / Math.PI,
      re: c.w[0], im: c.w[1], cos_t: Math.cos(c.theta), sin_t: Math.sin(c.theta),
      prod_re: c.prod[0], prod_im: c.prod[1], prod_mod: Math.hypot(c.prod[0], c.prod[1]),
      prod_deg: Math.atan2(c.prod[1], c.prod[0]) * 180 / Math.PI,
      n_roots: c.n_roots, root_angle_deg: 360 / c.n_roots, root_sum: Math.hypot(c.root_sum[0], c.root_sum[1])
    };
  }

  function build(host, tool, C, svg) {
    const W = tool.wide ? 1236 : 760, H = 600;
    const el = svg.h('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}` }, host);
    svg.arrowDefs(el, C);
    const g = svg.h('g', {}, el);
    const halo = { 'paint-order': 'stroke', stroke: '#0f1523', 'stroke-width': 4, 'font-weight': 700 };
    return p => {
      g.textContent = '';
      const c = calc(p);
      const ax = 40, ay = 60, aw = W - 80, ah = 470, cx = ax + aw / 2, cy = ay + ah / 2;
      const prodMod = Math.hypot(c.prod[0], c.prod[1]);
      const span = c.mode === 'mul' ? Math.max(1.6, prodMod * 1.25, Math.hypot(Z0[0], Z0[1]) * 1.25)
        : c.mode === 'euler' ? Math.max(1.6, c.r * 1.25) : 1.5;
      const sc = Math.min(aw, ah) / 2 / span;
      const X = x => cx + x * sc, Y = y => cy - y * sc;
      const title = { mul: 'Multiplication = rotate + scale', euler: 'Euler: e^(iθ) = cos θ + i sin θ', roots_unity: 'Roots of unity' }[c.mode];
      svg.text(g, 28, 34, title, C.ink, 19, 'start', { 'font-weight': 700 });
      svg.h('rect', { x: ax, y: ay, width: aw, height: ah, rx: 8, fill: '#0f1523', stroke: '#2c3950' }, g);
      const gstep = span > 6 ? 2 : span > 3 ? 1 : 0.5;
      for (let v = -Math.floor(span / gstep) * gstep; v <= span + 1e-9; v += gstep) {
        svg.h('line', { x1: X(v), y1: ay, x2: X(v), y2: ay + ah, stroke: '#fff', 'stroke-opacity': Math.abs(v) < 1e-9 ? 0.3 : 0.06 }, g);
        svg.h('line', { x1: ax, y1: Y(v), x2: ax + aw, y2: Y(v), stroke: '#fff', 'stroke-opacity': Math.abs(v) < 1e-9 ? 0.3 : 0.06 }, g);
      }
      svg.text(g, ax + aw - 6, Y(0) - 8, 'Re', C.muted, 13, 'end');
      svg.text(g, X(0) + 8, ay + 16, 'Im', C.muted, 13, 'start');
      const circle = (rad, col, dash) => svg.h('circle', { cx: X(0), cy: Y(0), r: rad * sc, fill: 'none', stroke: col, 'stroke-width': 1.6, 'stroke-dasharray': dash }, g);
      const arc = (rad, a0, a1, col) => {
        const n = 40; let d = '';
        for (let i = 0; i <= n; i++) { const a = a0 + (a1 - a0) * i / n; d += (i ? 'L' : 'M') + `${X(rad * Math.cos(a)).toFixed(1)} ${Y(rad * Math.sin(a)).toFixed(1)} `; }
        svg.h('path', { d, fill: 'none', stroke: col, 'stroke-width': 2.5 }, g);
      };
      const dot = (x, y, col, rr = 6) => svg.h('circle', { cx: X(x), cy: Y(y), r: rr, fill: col, stroke: '#0f1523', 'stroke-width': 1.5 }, g);
      const label = (x, y, s, col, anchor = 'start') => svg.text(g, X(x) + (anchor === 'start' ? 10 : -10), Y(y) - 10, s, col, 14, anchor, halo);

      if (c.mode === 'mul') {
        const z0a = Math.atan2(Z0[1], Z0[0]), z0m = Math.hypot(Z0[0], Z0[1]);
        circle(z0m, C.muted, '4 4');
        svg.arrow(g, X(0), Y(0), X(Z0[0]), Y(Z0[1]), C.lmin, 'lmin', 3.5);
        label(Z0[0], Z0[1], 'z = 1 + 0.5i', C.lmin, Z0[0] >= 0 ? 'start' : 'end');
        svg.arrow(g, X(0), Y(0), X(c.w[0]), Y(c.w[1]), C.kappa, 'kappa', 3.5);
        label(c.w[0], c.w[1], `w = ${fmt(c.r)}·e^(i·${fmt(c.theta)})`, C.kappa, c.w[0] >= 0 ? 'start' : 'end');
        svg.arrow(g, X(0), Y(0), X(c.prod[0]), Y(c.prod[1]), C.grad, 'grad', 4.5);
        label(c.prod[0], c.prod[1], 'w·z', C.grad, c.prod[0] >= 0 ? 'start' : 'end');
        if (Math.abs(c.theta) > 1e-3) arc(z0m * 0.55, z0a, z0a + c.theta, C.grad);
        svg.text(g, W / 2, H - 38, `|w·z| = |w|·|z| = ${fmt(prodMod)}   arg(w·z) = arg w + arg z = ${fmt(Math.atan2(c.prod[1], c.prod[0]) * 180 / Math.PI)}°`, C.ink, 14, 'middle', { 'font-weight': 600 });
        svg.text(g, W / 2, H - 14, 'multiplying by w rotates z by arg w and scales its length by |w|', C.muted, 12, 'middle');
      } else if (c.mode === 'euler') {
        circle(1, C.muted, '4 4');
        circle(c.r, C.contour, '');
        const px = c.w[0], py = c.w[1];
        svg.h('line', { x1: X(px), y1: Y(py), x2: X(px), y2: Y(0), stroke: C.lmin, 'stroke-width': 2.5, 'stroke-dasharray': '5 3' }, g);
        svg.h('line', { x1: X(px), y1: Y(py), x2: X(0), y2: Y(py), stroke: C.lmax, 'stroke-width': 2.5, 'stroke-dasharray': '5 3' }, g);
        svg.arrow(g, X(0), Y(0), X(px), Y(py), C.kappa, 'kappa', 4);
        arc(Math.min(0.45, c.r * 0.4), 0, c.theta, C.kappa);
        dot(px, py, C.kappa);
        dot(px, 0, C.lmin, 5);
        dot(0, py, C.lmax, 5);
        label(px, py, `${c.r === 1 ? '' : fmt(c.r) + '·'}e^(iθ)`, C.kappa, px >= 0 ? 'start' : 'end');
        svg.text(g, X(px), Y(0) + 22, `cos θ = ${fmt(Math.cos(c.theta))}`, C.lmin, 14, 'middle', halo);
        svg.text(g, X(0) + 10, Y(py) + 5, `sin θ = ${fmt(Math.sin(c.theta))}`, C.lmax, 14, 'start', halo);
        svg.text(g, W / 2, H - 38, `θ = ${fmt(c.theta)} rad = ${fmt(c.theta * 180 / Math.PI)}°    cos²θ + sin²θ = ${fmt(Math.cos(c.theta) ** 2 + Math.sin(c.theta) ** 2)}`, C.ink, 14, 'middle', { 'font-weight': 600 });
        svg.text(g, W / 2, H - 14, 'e^(iθ) always sits on the unit circle: its real part is cos θ and its imaginary part is sin θ', C.muted, 12, 'middle');
      } else {
        circle(1, C.muted, '');
        let poly = '';
        c.roots.forEach((z, k) => { poly += (k ? 'L' : 'M') + `${X(z[0]).toFixed(1)} ${Y(z[1]).toFixed(1)} `; });
        svg.h('path', { d: poly + 'Z', fill: C.lmin, 'fill-opacity': 0.1, stroke: C.lmin, 'stroke-width': 2 }, g);
        c.roots.forEach((z, k) => {
          svg.h('line', { x1: X(0), y1: Y(0), x2: X(z[0]), y2: Y(z[1]), stroke: k === 1 ? C.kappa : C.lmin, 'stroke-width': k === 1 ? 3 : 1.4, 'stroke-opacity': k === 1 ? 1 : 0.45 }, g);
          dot(z[0], z[1], k === 0 ? C.grad : k === 1 ? C.kappa : C.lmin, k < 2 ? 7 : 5.5);
          svg.text(g, X(z[0] * 1.14), Y(z[1] * 1.14) + 5, `ω${k === 0 ? '⁰' : k === 1 ? '' : '^' + k}`, C.ink, 13, 'middle', halo);
        });
        arc(0.28, 0, 2 * Math.PI / c.n_roots, C.kappa);
        svg.text(g, W / 2, H - 38, `ω = e^(2πi/${c.n_roots})  (${fmt(360 / c.n_roots)}° apart)    ωⁿ = 1    sum of all ${c.n_roots} roots = ${fmt(Math.hypot(c.root_sum[0], c.root_sum[1]))}`, C.ink, 14, 'middle', { 'font-weight': 600 });
        svg.text(g, W / 2, H - 14, 'the n roots of z^n = 1 are equally spaced on the unit circle and cancel to zero', C.muted, 12, 'middle');
      }
    };
  }

  MT.registerTool('complex_euler', {
    at: 'main',
    props: { mode: E('mul', MODES), r: N(1, 0.2, 3), theta: N(1.57, -6.283, 6.283), n_roots: I(5, 2, 8) },
    math: { complexCalc: calc },
    quantities,
    build
  });
})(typeof window !== 'undefined' ? window : globalThis);
