/* svd_stages.js - MathTools plugin: SVD as 3 stages, V^T rotate -> Sigma stretch -> U rotate (2x2) */
(function (root) {
  'use strict';
  const MT = root.MT || (typeof require === 'function' ? require('../mt.js') : null);
  if (!MT || !MT.registerTool) return;
  const { clamp, isNum, fmt } = MT;
  const { N, V, B } = MT.schema;

  // Exact closed-form 2x2 SVD: M = R(phi) * diag(s1, s2) * R(theta); s2 may be negative (reflection), |s2| is the singular value.
  function svd2(mRaw) {
    const m = Array.isArray(mRaw) && mRaw.length === 4 && mRaw.every(isNum) ? mRaw.map(v => clamp(v, -4, 4)) : [2, 1, 0.5, 1.5];
    const [a, b, c, d] = m;
    const E = (a + d) / 2, F = (a - d) / 2, G = (c + b) / 2, H = (c - b) / 2;
    const Q = Math.hypot(E, H), R = Math.hypot(F, G);
    const a1 = Math.atan2(G, F), a2 = Math.atan2(H, E);
    return { m, s1: Q + R, s2: Q - R, theta: (a2 - a1) / 2, phi: (a2 + a1) / 2 };
  }
  const rot = t => [Math.cos(t), -Math.sin(t), Math.sin(t), Math.cos(t)];
  const mul = (A, B_) => [A[0] * B_[0] + A[1] * B_[2], A[0] * B_[1] + A[1] * B_[3], A[2] * B_[0] + A[3] * B_[2], A[2] * B_[1] + A[3] * B_[3]];
  const apply = (A, x, y) => [A[0] * x + A[1] * y, A[2] * x + A[3] * y];
  // Reconstruct U*Sigma*V^T from the factors (oracle: equals m to 1e-9)
  function reconstruct(s) { return mul(mul(rot(s.phi), [s.s1, 0, 0, s.s2]), rot(s.theta)); }
  // Transform after `stage` (0..3, continuous): partial application of V^T, Sigma, U in order.
  function stageMatrix(s, stageRaw) {
    const t = clamp(isNum(stageRaw) ? stageRaw : 0, 0, 3);
    const k = Math.min(2, Math.floor(t)), f = t - k;
    const Vt = rot(s.theta);
    if (k === 0) return rot(s.theta * f);
    const Sig = f2 => [1 + (s.s1 - 1) * f2, 0, 0, 1 + (s.s2 - 1) * f2];
    if (k === 1) return mul(Sig(f), Vt);
    return mul(rot(s.phi * f), mul([s.s1, 0, 0, s.s2], Vt));
  }

  function quantities(tool, p) {
    const s = svd2(p && p.m), sg1 = Math.abs(s.s1), sg2 = Math.abs(s.s2);
    return {
      sigma1: sg1, sigma2: sg2, det: s.m[0] * s.m[3] - s.m[1] * s.m[2],
      cond: sg2 > 1e-9 ? sg1 / sg2 : NaN, stage: clamp(isNum(p && p.stage) ? p.stage : 0, 0, 3),
      vt_deg: s.theta * 180 / Math.PI, u_deg: s.phi * 180 / Math.PI, reflect: s.s2 < 0 ? 1 : 0
    };
  }

  function build(host, tool, C, svg) {
    const W = tool.wide ? 1236 : 760, H = 600;
    const el = svg.h('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}` }, host);
    svg.arrowDefs(el, C);
    const g = svg.h('g', {}, el);
    const NAMES = ['Unit circle', 'Stage 1: Vᵀ rotates', 'Stage 2: Σ stretches', 'Stage 3: U rotates'];
    return p => {
      g.textContent = '';
      const s = svd2(p.m), t = clamp(isNum(p.stage) ? p.stage : 0, 0, 3);
      const T = stageMatrix(s, t);
      const ax = 40, ay = 60, aw = W - 80, ah = 470, cx = ax + aw / 2, cy = ay + ah / 2;
      const span = Math.max(1.6, Math.abs(s.s1) * 1.15), sc = Math.min(aw, ah) / 2 / span;
      const X = x => cx + x * sc, Y = y => cy - y * sc;
      svg.text(g, 28, 34, 'SVD: A = U Σ Vᵀ', C.ink, 19, 'start', { 'font-weight': 700 });
      svg.text(g, W - 28, 34, NAMES[Math.min(3, Math.round(t))], C.kappa || '#ffd166', 15, 'end', { 'font-weight': 700 });
      svg.h('rect', { x: ax, y: ay, width: aw, height: ah, rx: 8, fill: '#0f1523', stroke: '#2c3950' }, g);
      const step = span > 6 ? 2 : 1;
      for (let v = -Math.floor(span / step) * step; v <= span; v += step) {
        svg.h('line', { x1: X(v), y1: ay, x2: X(v), y2: ay + ah, stroke: '#fff', 'stroke-opacity': v === 0 ? 0.25 : 0.07 }, g);
        svg.h('line', { x1: ax, y1: Y(v), x2: ax + aw, y2: Y(v), stroke: '#fff', 'stroke-opacity': v === 0 ? 0.25 : 0.07 }, g);
      }
      // unit circle (faint) for reference
      let d0 = '', d1 = '';
      for (let i = 0; i <= 96; i++) {
        const a = (i / 96) * 2 * Math.PI, x = Math.cos(a), y = Math.sin(a), q = apply(T, x, y);
        d0 += (i ? 'L' : 'M') + `${X(x).toFixed(1)} ${Y(y).toFixed(1)} `;
        d1 += (i ? 'L' : 'M') + `${X(q[0]).toFixed(1)} ${Y(q[1]).toFixed(1)} `;
      }
      svg.h('path', { d: d0 + 'Z', fill: 'none', stroke: C.muted, 'stroke-dasharray': '4 4', 'stroke-width': 1.5 }, g);
      svg.h('path', { d: d1 + 'Z', fill: C.lmin, 'fill-opacity': 0.14, stroke: C.lmin, 'stroke-width': 3 }, g);
      // tracer dot at angle 0 and 90 deg so rotation is visible
      [[1, 0, C.i], [0, 1, C.j]].forEach(([x, y, col], k) => {
        const q = apply(T, x, y);
        svg.arrow(g, X(0), Y(0), X(q[0]), Y(q[1]), col, k ? 'j' : 'i', 3.5);
      });
      if (p.show_axes) {
        // principal axes of the current ellipse: left singular directions scaled by current sigma (visible from stage 2 on)
        const U = rot(s.phi * clamp(t - 2, 0, 1)), f = clamp(t - 1, 0, 1);
        const lens = [1 + (s.s1 - 1) * f, 1 + (s.s2 - 1) * f];
        [[1, 0, C.lmax, 0], [0, 1, C.grad, 1]].forEach(([x, y, col, k]) => {
          const q = apply(U, x * lens[k], y * lens[k]), qa = apply(U, -x * lens[k], -y * lens[k]);
          svg.h('line', { x1: X(qa[0]), y1: Y(qa[1]), x2: X(q[0]), y2: Y(q[1]), stroke: col, 'stroke-width': 2, 'stroke-dasharray': '6 4' }, g);
        });
        const q1 = apply(U, lens[0], 0), q2 = apply(U, 0, lens[1]);
        svg.text(g, X(q1[0]) + (q1[0] >= 0 ? 8 : -8), Y(q1[1]) - 8, `σ₁=${fmt(Math.abs(s.s1))}`, C.lmax, 14, q1[0] >= 0 ? 'start' : 'end', { 'font-weight': 700, 'paint-order': 'stroke', stroke: '#0f1523', 'stroke-width': 4 });
        svg.text(g, X(q2[0]) + (q2[0] >= 0 ? 8 : -8), Y(q2[1]) - 8, `σ₂=${fmt(Math.abs(s.s2))}`, C.grad, 14, q2[0] >= 0 ? 'start' : 'end', { 'font-weight': 700, 'paint-order': 'stroke', stroke: '#0f1523', 'stroke-width': 4 });
      }
      const m = s.m;
      svg.text(g, W / 2, H - 38, `A = [${fmt(m[0])} ${fmt(m[1])}; ${fmt(m[2])} ${fmt(m[3])}]   σ₁ = ${fmt(Math.abs(s.s1))}   σ₂ = ${fmt(Math.abs(s.s2))}${s.s2 < 0 ? '  (det < 0: includes a reflection)' : ''}`, C.ink, 14, 'middle', { 'font-weight': 600 });
      svg.text(g, W / 2, H - 14, 'blue ellipse = A applied to the unit circle after the chosen stage; green/red arrows follow e₁ and e₂', C.muted, 12, 'middle');
    };
  }

  MT.registerTool('svd_stages', {
    at: 'main',
    props: { m: V([2, 1, 0.5, 1.5], -4, 4, 4), stage: N(0, 0, 3), show_axes: B(true) },
    math: { svd2, svdStageMatrix: stageMatrix, svdReconstruct: reconstruct },
    quantities,
    build
  });
})(typeof window !== 'undefined' ? window : globalThis);
