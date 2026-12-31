/* quantum_well_1d.js - MathTools plugin: 1D time-dependent Schroedinger wavefunctions (hbar = m = 1).
   inf_well: exact eigenstates of a box on [0,1]; harmonic: exact oscillator eigenstates (omega = 1);
   barrier: exact stationary scattering state through a rectangular barrier (width 1, energy < V0) with tunnelling.
   Superpositions evolve as sum c_n phi_n(x) e^{-i E_n t}, all closed form. */
(function (root) {
  'use strict';
  const MT = root.MT || (typeof require === 'function' ? require('../mt.js') : null);
  if (!MT || !MT.registerTool) return;
  const { clamp, isNum, fmt } = MT;
  const { N, E } = MT.schema;

  const POTS = ['inf_well', 'harmonic', 'barrier'];
  const DOM = { inf_well: [-0.15, 1.15], harmonic: [-5, 5], barrier: [-6, 6] };

  function clean(p) {
    p = p || {};
    const pot = POTS.includes(p.potential) ? p.potential : 'inf_well';
    let ns = Array.isArray(p.n_states) && p.n_states.length && p.n_states.every(isNum) ? p.n_states : [1, 2];
    let ws = Array.isArray(p.weights) && p.weights.length && p.weights.every(isNum) ? p.weights : [1, 1];
    const acc = new Map(); // merge duplicate levels, at most 3
    ns.slice(0, 3).forEach((n, i) => { const k = clamp(Math.round(n), 1, 6), w = Math.abs(clamp(i < ws.length ? ws[i] : 1, 0, 1)); acc.set(k, (acc.get(k) || 0) + w); });
    let levels = [...acc.entries()].map(([n, w]) => ({ n, w }));
    let norm = Math.sqrt(levels.reduce((s, l) => s + l.w * l.w, 0));
    if (norm < 1e-9) { levels = [{ n: levels[0].n, w: 1 }]; norm = 1; }
    levels.forEach(l => { l.c = l.w / norm; });
    return { pot, levels, V0: clamp(isNum(p.barrier_v) ? p.barrier_v : 2, 0.5, 5), t: clamp(isNum(p.t) ? p.t : 0, 0, 10) };
  }

  // eigen data -------------------------------------------------------------
  const energy = (pot, n) => pot === 'inf_well' ? n * n * Math.PI * Math.PI / 2 : n - 0.5; // harmonic: nu = n-1, E = nu + 1/2
  function phi(pot, n, x) {
    if (pot === 'inf_well') return x < 0 || x > 1 ? 0 : Math.SQRT2 * Math.sin(n * Math.PI * x);
    let a = Math.pow(Math.PI, -0.25) * Math.exp(-x * x / 2), b = Math.SQRT2 * x * a; // nu = 0, 1
    if (n === 1) return a;
    for (let k = 1; k < n - 1; k++) { const c = Math.sqrt(2 / (k + 1)) * x * b - Math.sqrt(k / (k + 1)) * a; a = b; b = c; }
    return b;
  }

  // complex helpers [re, im]
  const cm = (a, b) => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]];
  const cd = (a, b) => { const d = b[0] * b[0] + b[1] * b[1]; return [(a[0] * b[0] + a[1] * b[1]) / d, (a[1] * b[0] - a[0] * b[1]) / d]; };
  const cs = (a, b) => [a[0] - b[0], a[1] - b[1]];
  const ce = (re, im) => [Math.exp(re) * Math.cos(im), Math.exp(re) * Math.sin(im)]; // e^(re + i im)
  const cabs2 = a => a[0] * a[0] + a[1] * a[1];

  // Scattering state for a barrier on [-1/2, 1/2]: psi = e^{ikx} + r e^{-ikx} | A e^{kap x} + B e^{-kap x} | t e^{ikx}
  const scatCache = new Map();
  function scatter(V0, ratio) {
    const key = V0 + '|' + ratio;
    if (scatCache.has(key)) return scatCache.get(key);
    const Ee = V0 * ratio, k = Math.sqrt(2 * Ee), kap = Math.sqrt(2 * (V0 - Ee)), xl = -0.5, xr = 0.5;
    // unknowns u = [r, A, B, t]; rows are the four continuity conditions
    const M = [
      [ce(0, -k * xl), cs([0, 0], ce(kap * xl, 0)), cs([0, 0], ce(-kap * xl, 0)), [0, 0]],
      [cm([0, -k], ce(0, -k * xl)), cs([0, 0], [kap * Math.exp(kap * xl), 0]), [kap * Math.exp(-kap * xl), 0], [0, 0]],
      [[0, 0], ce(kap * xr, 0), ce(-kap * xr, 0), cs([0, 0], ce(0, k * xr))],
      [[0, 0], [kap * Math.exp(kap * xr), 0], [-kap * Math.exp(-kap * xr), 0], cs([0, 0], cm([0, k], ce(0, k * xr)))]
    ];
    const rhs = [cs([0, 0], ce(0, k * xl)), cs([0, 0], cm([0, k], ce(0, k * xl))), [0, 0], [0, 0]];
    // gaussian elimination with partial pivoting
    const n = 4, A = M.map((r, i) => r.concat([rhs[i]]));
    for (let i = 0; i < n; i++) {
      let piv = i; for (let r = i + 1; r < n; r++) if (cabs2(A[r][i]) > cabs2(A[piv][i])) piv = r;
      [A[i], A[piv]] = [A[piv], A[i]];
      for (let r = i + 1; r < n; r++) { const f = cd(A[r][i], A[i][i]); for (let c2 = i; c2 <= n; c2++) A[r][c2] = cs(A[r][c2], cm(f, A[i][c2])); }
    }
    const u = [[0, 0], [0, 0], [0, 0], [0, 0]];
    for (let i = n - 1; i >= 0; i--) { let s = A[i][n]; for (let c2 = i + 1; c2 < n; c2++) s = cs(s, cm(A[i][c2], u[c2])); u[i] = cd(s, A[i][i]); }
    const out = { E: Ee, k, kap, r: u[0], A: u[1], B: u[2], t: u[3], T: cabs2(u[3]), R: cabs2(u[0]) };
    out.T_formula = 1 / (1 + V0 * V0 * Math.pow(Math.sinh(kap), 2) / (4 * Ee * (V0 - Ee)));
    if (scatCache.size > 30) scatCache.clear();
    scatCache.set(key, out);
    return out;
  }
  const barrierRatio = c => clamp(0.2 + 0.15 * (c.levels[0].n - 1), 0.2, 0.95);
  // complex wavefunction of the scattering state at x
  function psiB(S, x) {
    if (x < -0.5) return [cm([1, 0], ce(0, S.k * x)), cm(S.r, ce(0, -S.k * x))].reduce((a, b) => [a[0] + b[0], a[1] + b[1]]);
    if (x <= 0.5) return [cm(S.A, ce(S.kap * x, 0)), cm(S.B, ce(-S.kap * x, 0))].reduce((a, b) => [a[0] + b[0], a[1] + b[1]]);
    return cm(S.t, ce(0, S.k * x));
  }

  // psi(x, t) as [re, im]
  function psi(c, x, t) {
    if (c.pot === 'barrier') {
      const S = scatter(c.V0, barrierRatio(c)), v = psiB(S, x), ph = ce(0, -S.E * t);
      return cm(v, ph);
    }
    let re = 0, im = 0;
    for (const l of c.levels) { const f = l.c * phi(c.pot, l.n, x), th = -energy(c.pot, l.n) * t; re += f * Math.cos(th); im += f * Math.sin(th); }
    return [re, im];
  }
  function normIntegral(c, t) {
    const [a, b] = DOM[c.pot], n = 4000, h = (b - a) / n;
    let s = 0; for (let i = 0; i <= n; i++) { const v = psi(c, a + i * h, t), w = i === 0 || i === n ? 0.5 : 1; s += w * cabs2(v) * h; }
    return s;
  }

  function quantities(tool, p) {
    const c = clean(p), out = { t: c.t, n_levels: c.levels.length };
    c.levels.forEach((l, i) => { out['e' + (i + 1)] = energy(c.pot, l.n); });
    out.mean_e = c.levels.reduce((s, l) => s + l.c * l.c * energy(c.pot, l.n), 0);
    if (c.pot === 'barrier') {
      const S = scatter(c.V0, barrierRatio(c));
      out.e1 = S.E; out.mean_e = S.E; // the incident energy plays the role of the level energy
      Object.assign(out, { e_incident: S.E, v0: c.V0, trans: S.T, refl: S.R, kappa: S.kap, decay_len: 1 / S.kap, norm: NaN });
    } else out.norm = normIntegral(c, c.t);
    return out;
  }

  function build(host, tool, C, svg) {
    const W = tool.wide ? 1236 : 760, H = 600;
    const el = svg.h('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}` }, host);
    const g = svg.h('g', {}, el);
    const HALO = { 'paint-order': 'stroke', stroke: '#0f1523', 'stroke-width': 4 };
    const cRe = C.lmin || '#4dd2ff', cIm = C.kappa || '#ffd166', cP = C.grad || '#7bd88f', cV = C.lmax || '#ff6b6b';
    let uid = 0;
    const clip = (x, y, w, h) => {
      const id = `clip_qw_${tool.id}_${uid++}`;
      svg.h('clipPath', { id }, svg.h('defs', {}, g)).appendChild(svg.h('rect', { x, y, width: w, height: h }));
      return svg.h('g', { 'clip-path': `url(#${id})` }, g);
    };
    const poly = (parent, pts, col, wd, op) => svg.h('polyline', { points: pts.map(p => p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' '), fill: 'none', stroke: col, 'stroke-width': wd, opacity: op, 'stroke-linejoin': 'round' }, parent);

    return p => {
      g.textContent = '';
      const c = clean(p), q = quantities(tool, p), [x0, x1] = DOM[c.pot], NS = 360;
      const names = { inf_well: 'Particle in a box', harmonic: 'Quantum harmonic oscillator', barrier: 'Tunnelling through a barrier' };
      svg.text(g, 28, 34, names[c.pot], C.ink, 19, 'start', { 'font-weight': 700 });
      svg.text(g, W - 28, 34, `t = ${c.t.toFixed(2)}`, C.muted, 15, 'end', { 'font-weight': 600 });
      const PX = 28, PW = W - 56, ax = PX + 12, aw = PW - 24, X = x => ax + (x - x0) / (x1 - x0) * aw;
      const xs = Array.from({ length: NS + 1 }, (_, i) => x0 + (x1 - x0) * i / NS), vals = xs.map(x => psi(c, x, c.t));

      // static amplitude bounds (independent of t, so the scale never jumps while scrubbing)
      let amp;
      if (c.pot === 'barrier') amp = 2 * 1.05 + 0.2;
      else { amp = 0; xs.forEach(x => { let s = 0; for (const l of c.levels) s += l.c * Math.abs(phi(c.pot, l.n, x)); amp = Math.max(amp, s); }); amp = Math.max(0.5, amp * 1.08); }

      // panel 1: Re psi and Im psi
      const y1 = 54, h1 = 236, cy1 = y1 + h1 / 2 + 8, s1 = (h1 / 2 - 28) / amp;
      svg.h('rect', { x: PX, y: y1, width: PW, height: h1, rx: 8, fill: '#0f1523', stroke: '#2c3950' }, g);
      svg.text(g, PX + 12, y1 + 18, 'wavefunction ψ(x,t)', C.muted, 13, 'start', { 'font-weight': 600 });
      svg.text(g, PX + PW - 12, y1 + 18, 'Re ψ', cRe, 13, 'end', { 'font-weight': 700 });
      svg.text(g, PX + PW - 60, y1 + 18, 'Im ψ', cIm, 13, 'end', { 'font-weight': 700 });
      const R1 = clip(PX, y1, PW, h1);
      svg.h('line', { x1: PX, y1: cy1, x2: PX + PW, y2: cy1, stroke: '#fff', 'stroke-opacity': 0.15 }, R1);
      poly(R1, xs.map((x, i) => [X(x), cy1 - vals[i][1] * s1]), cIm, 2.2, 0.9);
      poly(R1, xs.map((x, i) => [X(x), cy1 - vals[i][0] * s1]), cRe, 2.8, 1);

      // panel 2: |psi|^2 and the potential
      const y2 = y1 + h1 + 12, h2 = 232, base = y2 + h2 - 40, top2 = y2 + 44, s2 = (base - top2) / (amp * amp);
      svg.h('rect', { x: PX, y: y2, width: PW, height: h2, rx: 8, fill: '#0f1523', stroke: '#2c3950' }, g);
      svg.text(g, PX + 12, y2 + 18, 'probability density |ψ|²', C.muted, 13, 'start', { 'font-weight': 600 });
      const R2 = clip(PX, y2, PW, h2);
      let d = `M${X(x0).toFixed(1)} ${base}`; xs.forEach((x, i) => { d += `L${X(x).toFixed(1)} ${(base - cabs2(vals[i]) * s2).toFixed(1)}`; }); d += `L${X(x1).toFixed(1)} ${base}Z`;
      svg.h('path', { d, fill: cP, 'fill-opacity': 0.35, stroke: cP, 'stroke-width': 2.6 }, R2);
      svg.h('line', { x1: PX, y1: base, x2: PX + PW, y2: base, stroke: '#fff', 'stroke-opacity': 0.25 }, R2);
      if (c.pot === 'inf_well') {
        for (const w of [0, 1]) for (const [ya, yb] of [[y1 + 26, y1 + h1 - 6], [top2 - 8, base]]) svg.h('line', { x1: X(w), y1: ya, x2: X(w), y2: yb, stroke: cV, 'stroke-width': 4 }, g);
        svg.text(g, X(0.5), base + 22, 'V = ∞ outside [0, 1]', cV, 13, 'middle', { 'font-weight': 700 });
      } else if (c.pot === 'harmonic') {
        const pts = xs.map(x => [X(x), base - Math.min(1, x * x / 25) * (base - top2) * 0.9]);
        poly(R2, pts, cV, 2, 0.6);
        svg.text(g, X(0), base + 22, 'V(x) = ½ x²   (ω = 1, schematic scale)', cV, 13, 'middle', { 'font-weight': 700 });
      } else {
        const S = scatter(c.V0, barrierRatio(c));
        svg.h('rect', { x: X(-0.5), y: top2 - 8, width: X(0.5) - X(-0.5), height: base - top2 + 8, fill: cV, 'fill-opacity': 0.22, stroke: cV }, R2);
        svg.text(g, X(0), top2 + 8, `V₀ = ${fmt(c.V0)}`, cV, 13, 'middle', { 'font-weight': 700, ...HALO });
        svg.text(g, X(-3), base + 22, `incident  E = ${fmt(S.E)} < V₀  (R = ${fmt(S.R)})`, cRe, 13, 'middle', { 'font-weight': 700 });
        svg.text(g, X(3), base + 22, `transmitted  T = |t|² = ${fmt(S.T)}`, cP, 13, 'middle', { 'font-weight': 700 });
        svg.text(g, X(0), base + 22, `decay 1/κ = ${fmt(1 / S.kap)}`, cV, 12, 'middle');
      }
      const foot = c.pot === 'barrier'
        ? `T + R = ${fmt(q.trans + q.refl)}  (probability is conserved)   exponential decay inside, e^(−κx)`
        : `levels n = ${c.levels.map(l => l.n).join(', ')}   E = ${c.levels.map(l => fmt(energy(c.pot, l.n))).join(', ')}   ∫|ψ|²dx = ${fmt(q.norm)}   ⟨E⟩ = ${fmt(q.mean_e)}`;
      svg.text(g, W / 2, H - 14, foot, C.ink, 13, 'middle', { 'font-weight': 600 });
    };
  }

  MT.registerTool('quantum_well_1d', {
    at: 'main',
    props: {
      potential: E('inf_well', POTS),
      n_states: { t: 'nums', def: [1, 2], min: 1, max: 6, minLen: 1, maxLen: 3 },
      weights: { t: 'nums', def: [1, 1], min: 0, max: 1, minLen: 1, maxLen: 3 },
      barrier_v: N(2, 0.5, 5),
      t: N(0, 0, 10)
    },
    math: { qwEnergy: energy, qwPhi: phi, qwScatter: scatter, qwPsi: psi, qwNorm: normIntegral, qwClean: clean },
    quantities,
    build
  });
})(typeof window !== 'undefined' ? window : globalThis);
