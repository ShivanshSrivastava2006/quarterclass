/* ode_phase_mech.js - MathTools plugin: classical mechanics (SHO, damped SHO, pendulum, Kepler, projectile)
   with a linked phase portrait and KE/PE/total energy bars. Trajectories are pre-integrated with a fixed step
   (velocity Verlet for conservative systems, RK4 for the damped one) and scrubbed by the `t` prop, so rewind is exact. */
(function (root) {
  'use strict';
  const MT = root.MT || (typeof require === 'function' ? require('../mt.js') : null);
  if (!MT || !MT.registerTool) return;
  const { clamp, isNum, fmt } = MT;
  const { N, E, B } = MT.schema;

  const SYSTEMS = ['sho', 'damped_sho', 'pendulum', 'kepler', 'projectile'];
  const TMAX = 20, DT_OUT = 0.01;

  // ---- physics: state q (positions) and v (velocities), unit mass ----
  function setup(sys, w, gam, amp) {
    const w2 = w * w;
    switch (sys) {
      case 'sho': return { q: [amp], v: [0], acc: q => [-w2 * q[0]], ke: v => 0.5 * v[0] * v[0], pe: q => 0.5 * w2 * q[0] * q[0], dt: 0.002 };
      case 'damped_sho': return { q: [amp], v: [0], acc: (q, v) => [-w2 * q[0] - gam * v[0]], ke: v => 0.5 * v[0] * v[0], pe: q => 0.5 * w2 * q[0] * q[0], dt: 0.002, rk4: true };
      case 'pendulum': return { q: [Math.min(amp, 3)], v: [0], acc: q => [-w2 * Math.sin(q[0])], ke: v => 0.5 * v[0] * v[0], pe: q => w2 * (1 - Math.cos(q[0])), dt: 0.002 };
      case 'kepler': {
        const gm = w2, f = clamp(0.7 + 0.15 * amp, 0.7, 1.15);
        return {
          q: [1, 0], v: [0, f * Math.sqrt(gm)], gm,
          acc: q => { const r3 = Math.pow(q[0] * q[0] + q[1] * q[1], 1.5); return [-gm * q[0] / r3, -gm * q[1] / r3]; },
          ke: v => 0.5 * (v[0] * v[0] + v[1] * v[1]), pe: q => -gm / Math.hypot(q[0], q[1]), dt: 0.0005
        };
      }
      default: { // projectile, launched at 60 degrees, g = omega0^2
        const g = w2, s = 4 * amp;
        return { q: [0, 0], v: [s * 0.5, s * Math.sqrt(3) / 2], g, acc: () => [0, -g], ke: v => 0.5 * (v[0] * v[0] + v[1] * v[1]), pe: q => g * q[1], dt: 0.002, ground: true };
      }
    }
  }

  function rk4Step(S, q, v, dt) {
    const a1 = S.acc(q, v);
    const q2 = q.map((x, i) => x + 0.5 * dt * v[i]), v2 = v.map((x, i) => x + 0.5 * dt * a1[i]);
    const a2 = S.acc(q2, v2);
    const q3 = q.map((x, i) => x + 0.5 * dt * v2[i]), v3 = v.map((x, i) => x + 0.5 * dt * a2[i]);
    const a3 = S.acc(q3, v3);
    const q4 = q.map((x, i) => x + dt * v3[i]), v4 = v.map((x, i) => x + dt * a3[i]);
    const a4 = S.acc(q4, v4);
    return [
      q.map((x, i) => x + dt / 6 * (v[i] + 2 * v2[i] + 2 * v3[i] + v4[i])),
      v.map((x, i) => x + dt / 6 * (a1[i] + 2 * a2[i] + 2 * a3[i] + a4[i]))
    ];
  }

  const cache = new Map();
  function clean(pr) {
    const p = pr || {};
    return {
      system: SYSTEMS.includes(p.system) ? p.system : 'sho',
      omega0: clamp(isNum(p.omega0) ? p.omega0 : 1.5, 0.5, 5),
      gamma: clamp(isNum(p.gamma) ? p.gamma : 0.3, 0, 2),
      amp: clamp(isNum(p.amp) ? p.amp : 1, 0.1, 3),
      t: clamp(isNum(p.t) ? p.t : 0, 0, TMAX)
    };
  }

  // Full trajectory sampled every DT_OUT up to TMAX. Cached per physical parameters (not t).
  function trajectory(pr) {
    const c = clean(pr);
    const key = [c.system, c.omega0, c.gamma, c.amp].join('|');
    if (cache.has(key)) return cache.get(key);
    const S = setup(c.system, c.omega0, c.gamma, c.amp);
    let q = S.q.slice(), v = S.v.slice();
    const stride = Math.max(1, Math.round(DT_OUT / S.dt)), n = Math.round(TMAX / DT_OUT);
    const out = { sys: c.system, c, S, n, Q: [], Vv: [], KE: [], PE: [], E: [], landed: -1 };
    let a = S.rk4 ? null : S.acc(q, v), frozen = false;
    for (let i = 0; i <= n; i++) {
      out.Q.push(q.slice()); out.Vv.push(v.slice());
      const ke = S.ke(v), pe = S.pe(q);
      out.KE.push(ke); out.PE.push(pe); out.E.push(ke + pe);
      if (i === n) break;
      for (let k = 0; k < stride && !frozen; k++) {
        if (S.rk4) { [q, v] = rk4Step(S, q, v, S.dt); continue; }
        const qPrev = q, vh = v.map((x, j) => x + 0.5 * S.dt * a[j]);
        q = q.map((x, j) => x + S.dt * vh[j]);
        a = S.acc(q, vh);
        v = vh.map((x, j) => x + 0.5 * S.dt * a[j]);
        if (S.ground && q[1] <= 0 && v[1] < 0) { // land exactly on y = 0 (energy-consistent) and hold
          const sp2 = S.v[0] * S.v[0] + S.v[1] * S.v[1], f = qPrev[1] / (qPrev[1] - q[1]);
          q = [qPrev[0] + (isFinite(f) ? f : 1) * (q[0] - qPrev[0]), 0];
          v = [v[0], -Math.sqrt(Math.max(0, sp2 - v[0] * v[0]))];
          frozen = true; out.landed = i + 1;
        }
      }
    }
    if (cache.size > 24) cache.clear();
    cache.set(key, out);
    return out;
  }

  // phase coordinates (u, w) for sample i
  function phaseAt(T, i) {
    const q = T.Q[i], v = T.Vv[i];
    if (T.sys === 'kepler') {
      const r = Math.hypot(q[0], q[1]);
      return [r, (q[0] * v[0] + q[1] * v[1]) / r];
    }
    return T.sys === 'projectile' ? [q[1], v[1]] : [q[0], v[0]];
  }

  function periodOf(c) {
    const w = c.omega0;
    if (c.system === 'sho') return 2 * Math.PI / w;
    if (c.system === 'damped_sho') { const d = w * w - c.gamma * c.gamma / 4; return d > 0 ? 2 * Math.PI / Math.sqrt(d) : NaN; }
    if (c.system === 'pendulum') { // exact via the arithmetic-geometric mean
      let a = 1, b = Math.cos(Math.min(c.amp, 3) / 2);
      for (let k = 0; k < 30; k++) { const an = (a + b) / 2; b = Math.sqrt(a * b); a = an; }
      return 2 * Math.PI / (w * a);
    }
    if (c.system === 'kepler') {
      const S = setup('kepler', w, 0, c.amp), e = S.ke(S.v) + S.pe(S.q);
      return e < 0 ? 2 * Math.PI * Math.sqrt(Math.pow(-S.gm / (2 * e), 3) / S.gm) : NaN;
    }
    return 2 * 4 * c.amp * (Math.sqrt(3) / 2) / (w * w); // flight time 2 v sin(60 deg) / g
  }

  function sampleAt(T, t) {
    const x = clamp(t, 0, TMAX) / DT_OUT, i0 = Math.min(T.n - 1, Math.floor(x)), f = x - i0;
    const lerp = (A, B2) => A + (B2 - A) * f;
    return { i0, f, q: T.Q[i0].map((v, j) => lerp(v, T.Q[i0 + 1][j])), v: T.Vv[i0].map((v, j) => lerp(v, T.Vv[i0 + 1][j])),
      ke: lerp(T.KE[i0], T.KE[i0 + 1]), pe: lerp(T.PE[i0], T.PE[i0 + 1]), e: lerp(T.E[i0], T.E[i0 + 1]) };
  }

  // max relative total-energy deviation over samples in [0, t]
  function energyDrift(T, t) {
    const e0 = T.E[0], last = Math.min(T.n, Math.floor(clamp(t, 0, TMAX) / DT_OUT) + 1);
    const end = T.landed >= 0 ? Math.min(last, T.landed) : last;
    let m = 0;
    for (let i = 0; i <= end && i <= T.n; i++) m = Math.max(m, Math.abs(T.E[i] - e0));
    return Math.abs(e0) > 1e-12 ? m / Math.abs(e0) : m;
  }

  function quantities(tool, pr) {
    const c = clean(pr), T = trajectory(c), s = sampleAt(T, c.t), ph = phaseAt(T, Math.min(T.n, Math.round(c.t / DT_OUT)));
    return {
      t: c.t, x: ph[0], v: ph[1], ke: s.ke, pe: s.pe, energy: s.e, e0: T.E[0], e_drift: energyDrift(T, c.t),
      period: periodOf(c), omega0: c.omega0, gamma: c.gamma, amp: c.amp
    };
  }

  const LABELS = { sho: ['x', 'v'], damped_sho: ['x', 'v'], pendulum: ['θ', 'ω'], kepler: ['r', 'v_r'], projectile: ['y', 'v_y'] };
  const TITLES = { sho: 'Simple harmonic oscillator', damped_sho: 'Damped oscillator', pendulum: 'Pendulum (nonlinear)', kepler: 'Orbit under inverse-square gravity', projectile: 'Projectile in uniform gravity' };

  function build(host, tool, C, svg) {
    const W = tool.wide ? 1236 : 760, H = 600;
    const el = svg.h('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}` }, host);
    const g = svg.h('g', {}, el);
    const HALO = { 'paint-order': 'stroke', stroke: '#0f1523', 'stroke-width': 4 };
    const cKE = C.lmin || '#4dd2ff', cPE = C.kappa || '#ffd166', cTot = C.grad || '#7bd88f', cPh = C.area || '#b197fc', cObj = C.path || '#ffa94d';
    let uid = 0;

    return pr => {
      g.textContent = '';
      const c = clean(pr), T = trajectory(c), s = sampleAt(T, c.t), nowI = Math.min(T.n, Math.round(c.t / DT_OUT));
      const showPhase = pr.show_phase !== false, showEnergy = pr.show_energy !== false;
      svg.text(g, 28, 34, TITLES[c.system], C.ink, 19, 'start', { 'font-weight': 700 });
      svg.text(g, W - 28, 34, `t = ${c.t.toFixed(2)}`, C.muted, 16, 'end', { 'font-weight': 600 });

      const top = 52, topH = showEnergy ? 300 : 530;
      const gap = 16, pw = showPhase ? (W - 56 - gap) / 2 : W - 56;
      const panels = [{ x: 28, w: pw }, { x: 28 + pw + gap, w: pw }];
      function frame(P, title) {
        svg.h('rect', { x: P.x, y: top, width: P.w, height: topH, rx: 8, fill: '#0f1523', stroke: '#2c3950' }, g);
        svg.text(g, P.x + 12, top + 20, title, C.muted, 13, 'start', { 'font-weight': 600 });
        const id = `clip_ode_${tool.id}_${uid++}`;
        svg.h('clipPath', { id }, svg.h('defs', {}, g)).appendChild(svg.h('rect', { x: P.x, y: top, width: P.w, height: topH }));
        return svg.h('g', { 'clip-path': `url(#${id})` }, g);
      }
      const poly = (parent, pts, col, wd, op, dash) => svg.h('polyline', { points: pts.map(p => p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' '), fill: 'none', stroke: col, 'stroke-width': wd, opacity: op, 'stroke-linejoin': 'round', ...(dash ? { 'stroke-dasharray': dash } : {}) }, parent);
      const every = Math.max(1, Math.floor(T.n / 400));
      const idxs = []; for (let i = 0; i <= T.n; i += every) idxs.push(i);

      // ---- real space ----
      const P0 = panels[0], R = frame(P0, 'Real space'), cx = P0.x + P0.w / 2, cy = top + topH / 2 + 8, hw = P0.w / 2 - 34, hh = topH / 2 - 40;
      if (c.system === 'sho' || c.system === 'damped_sho') {
        const A = c.amp, X = x => cx + (x / A) * hw * 0.8, wallX = P0.x + 22, bw = 44;
        svg.h('rect', { x: wallX - 10, y: cy - 46, width: 10, height: 92, fill: '#2c3950' }, R);
        svg.h('line', { x1: wallX, y1: cy + 30, x2: P0.x + P0.w - 16, y2: cy + 30, stroke: '#2c3950', 'stroke-width': 2 }, R);
        const bx = X(s.q[0]), pts = [[wallX, cy]]; const coils = 10, x0s = wallX, x1s = bx - bw / 2;
        for (let k = 0; k < coils; k++) pts.push([x0s + (x1s - x0s) * (k + 0.5) / coils, cy + (k % 2 ? 11 : -11)]);
        pts.push([x1s, cy]);
        poly(R, pts, C.muted, 2.5, 0.9);
        svg.h('rect', { x: bx - bw / 2, y: cy - 24, width: bw, height: 48, rx: 6, fill: cObj, 'fill-opacity': 0.9, stroke: '#fff', 'stroke-opacity': 0.5 }, R);
        svg.h('line', { x1: X(0), y1: cy - 54, x2: X(0), y2: cy + 52, stroke: '#fff', 'stroke-opacity': 0.35, 'stroke-dasharray': '4 4' }, R);
        svg.text(R, X(0), cy + 66, 'equilibrium', C.muted, 12, 'middle');
        svg.text(R, bx, cy - 34, `x = ${fmt(s.q[0])}`, cObj, 14, 'middle', { 'font-weight': 700, ...HALO });
      } else if (c.system === 'pendulum') {
        const L = Math.min(topH - 90, P0.w * 0.46), px = cx, py = top + 46, th = s.q[0];
        svg.h('circle', { cx: px, cy: py, r: L, fill: 'none', stroke: '#fff', 'stroke-opacity': 0.08, 'stroke-dasharray': '4 5' }, R);
        svg.h('line', { x1: px, y1: py, x2: px, y2: py + L, stroke: '#fff', 'stroke-opacity': 0.3, 'stroke-dasharray': '4 4' }, R);
        const bx = px + L * Math.sin(th), by = py + L * Math.cos(th);
        const arc = []; for (let k = 0; k <= 24; k++) { const a = th * k / 24; arc.push([px + 44 * Math.sin(a), py + 44 * Math.cos(a)]); }
        if (Math.abs(th) > 0.03) { poly(R, arc, cPE, 2, 0.9); svg.text(R, px + (th > 0 ? 58 : -58), py + 62, `θ = ${(th * 180 / Math.PI).toFixed(0)}°`, cPE, 13, 'middle', { 'font-weight': 700, ...HALO }); }
        svg.h('line', { x1: px, y1: py, x2: bx, y2: by, stroke: C.muted, 'stroke-width': 3 }, R);
        svg.h('circle', { cx: px, cy: py, r: 5, fill: '#fff' }, R);
        svg.h('circle', { cx: bx, cy: by, r: 17, fill: cObj, stroke: '#fff', 'stroke-opacity': 0.6 }, R);
      } else if (c.system === 'kepler') {
        let rmax = 0; for (const i of idxs) rmax = Math.max(rmax, Math.hypot(T.Q[i][0], T.Q[i][1]));
        const sc = Math.min(hw, hh) / rmax * 0.95, X = x => cx + x * sc, Y = y => cy - y * sc;
        poly(R, idxs.map(i => [X(T.Q[i][0]), Y(T.Q[i][1])]), '#fff', 1.2, 0.18);
        poly(R, idxs.filter(i => i <= nowI).map(i => [X(T.Q[i][0]), Y(T.Q[i][1])]).concat([[X(s.q[0]), Y(s.q[1])]]), cObj, 2.2, 0.85);
        svg.h('circle', { cx: X(0), cy: Y(0), r: 11, fill: '#ffd166' }, R);
        svg.h('line', { x1: X(0), y1: Y(0), x2: X(s.q[0]), y2: Y(s.q[1]), stroke: cPE, 'stroke-width': 1.5, 'stroke-dasharray': '4 3', opacity: 0.8 }, R);
        svg.h('circle', { cx: X(s.q[0]), cy: Y(s.q[1]), r: 8, fill: cObj, stroke: '#fff', 'stroke-opacity': 0.6 }, R);
        const sp = Math.hypot(s.v[0], s.v[1]), vs = 40 / Math.max(1e-9, Math.sqrt(2 * Math.max(s.ke, 1e-9)) * 1.4);
        svg.h('line', { x1: X(s.q[0]), y1: Y(s.q[1]), x2: X(s.q[0]) + s.v[0] * vs * 0.6, y2: Y(s.q[1]) - s.v[1] * vs * 0.6, stroke: cKE, 'stroke-width': 2.5, 'marker-end': '' }, R);
        svg.text(R, P0.x + 12, top + topH - 12, `r = ${fmt(Math.hypot(s.q[0], s.q[1]))}   speed = ${fmt(sp)}`, C.muted, 12, 'start');
      } else {
        let xmax = 1e-6, ymax = 1e-6; for (const i of idxs) { xmax = Math.max(xmax, T.Q[i][0]); ymax = Math.max(ymax, T.Q[i][1]); }
        const sc = Math.min((P0.w - 56) / xmax, (topH - 90) / ymax), X = x => P0.x + 28 + x * sc, Y = y => top + topH - 34 - y * sc;
        svg.h('line', { x1: P0.x + 12, y1: Y(0), x2: P0.x + P0.w - 12, y2: Y(0), stroke: '#2c3950', 'stroke-width': 2 }, R);
        poly(R, idxs.map(i => [X(T.Q[i][0]), Y(T.Q[i][1])]), '#fff', 1.4, 0.2, '5 4');
        poly(R, idxs.filter(i => i <= nowI).map(i => [X(T.Q[i][0]), Y(T.Q[i][1])]).concat([[X(s.q[0]), Y(s.q[1])]]), cObj, 2.4, 0.9);
        svg.h('circle', { cx: X(s.q[0]), cy: Y(s.q[1]), r: 9, fill: cObj, stroke: '#fff', 'stroke-opacity': 0.6 }, R);
        svg.arrow(R, X(s.q[0]), Y(s.q[1]), X(s.q[0]) + s.v[0] * 3, Y(s.q[1]) - s.v[1] * 3, cKE, 'lmin', 2.5, 0.9);
        svg.text(R, P0.x + 12, top + topH - 12, `launch 60°   range = ${fmt(T.Q[T.n][0])}   flight = ${fmt(periodOf(c))}`, C.muted, 12, 'start');
      }

      // ---- phase portrait ----
      if (showPhase) {
        const P1 = panels[1], F = frame(P1, `Phase space (${LABELS[c.system][0]}, ${LABELS[c.system][1]})`);
        let u0 = Infinity, u1 = -Infinity, w0 = Infinity, w1 = -Infinity;
        for (const i of idxs) { const ph = phaseAt(T, i); u0 = Math.min(u0, ph[0]); u1 = Math.max(u1, ph[0]); w0 = Math.min(w0, ph[1]); w1 = Math.max(w1, ph[1]); }
        const pad = (a, b) => Math.max(1e-6, (b - a) * 0.12);
        u0 -= pad(u0, u1); u1 += pad(u0, u1); w0 -= pad(w0, w1); w1 += pad(w0, w1);
        const ax = P1.x + 40, ay = top + 34, aw = P1.w - 60, ah = topH - 70;
        const X = u => ax + (u - u0) / (u1 - u0) * aw, Y = w => ay + ah - (w - w0) / (w1 - w0) * ah;
        if (u0 < 0 && u1 > 0) svg.h('line', { x1: X(0), y1: ay, x2: X(0), y2: ay + ah, stroke: '#fff', 'stroke-opacity': 0.2 }, F);
        if (w0 < 0 && w1 > 0) svg.h('line', { x1: ax, y1: Y(0), x2: ax + aw, y2: Y(0), stroke: '#fff', 'stroke-opacity': 0.2 }, F);
        poly(F, idxs.map(i => phaseAt(T, i)).map(ph => [X(ph[0]), Y(ph[1])]), '#fff', 1.2, 0.2);
        const done = idxs.filter(i => i <= nowI).map(i => phaseAt(T, i)).map(ph => [X(ph[0]), Y(ph[1])]);
        const now = phaseAt(T, nowI);
        poly(F, done.concat([[X(now[0]), Y(now[1])]]), cPh, 2.6, 0.95);
        svg.h('circle', { cx: X(now[0]), cy: Y(now[1]), r: 7, fill: cPh, stroke: '#fff' }, F);
        svg.text(g, ax + aw, ay + ah + 20, LABELS[c.system][0], C.muted, 13, 'end', { 'font-style': 'italic' });
        svg.text(g, ax + 8, ay + 8, LABELS[c.system][1], C.muted, 13, 'start', { 'font-style': 'italic' });
      }

      // ---- energy bars ----
      if (showEnergy) {
        const ey = top + topH + 16, eh = H - ey - 14;
        svg.h('rect', { x: 28, y: ey, width: W - 56, height: eh, rx: 8, fill: '#0f1523', stroke: '#2c3950' }, g);
        svg.text(g, 40, ey + 20, 'Energy', C.muted, 13, 'start', { 'font-weight': 600 });
        let lo = 0, hi = 0; for (let i = 0; i <= T.n; i += every) for (const v of [T.KE[i], T.PE[i], T.E[i]]) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
        if (hi - lo < 1e-9) hi = lo + 1;
        const bx0 = 120, bx1 = W - 190, X = v => bx0 + (v - lo) / (hi - lo) * (bx1 - bx0);
        const rows = [['KE', s.ke, cKE], ['PE', s.pe, cPE], ['Total', s.e, cTot]], rowH = Math.min(40, (eh - 52) / 3);
        rows.forEach(([lbl, val, col], k) => {
          const y = ey + 34 + k * (rowH + 8);
          svg.text(g, 40, y + rowH * 0.7, lbl, col, 14, 'start', { 'font-weight': 700 });
          svg.h('rect', { x: Math.min(X(0), X(val)), y, width: Math.abs(X(val) - X(0)), height: rowH, rx: 4, fill: col, 'fill-opacity': 0.85 }, g);
          svg.text(g, bx1 + 14, y + rowH * 0.7, fmt(val), col, 14, 'start', { 'font-weight': 700 });
        });
        if (lo < 0) svg.h('line', { x1: X(0), y1: ey + 28, x2: X(0), y2: ey + eh - 8, stroke: '#fff', 'stroke-opacity': 0.4 }, g);
        svg.h('line', { x1: X(T.E[0]), y1: ey + 28, x2: X(T.E[0]), y2: ey + eh - 8, stroke: cTot, 'stroke-dasharray': '5 4', opacity: 0.8 }, g);
        const dr = energyDrift(T, c.t);
        const note = c.system === 'damped_sho' ? `energy lost = ${(dr * 100).toFixed(1)}% (friction)` : `|ΔE/E₀| = ${dr.toExponential(1)} (conserved)`;
        svg.text(g, W - 40, ey + 20, note, cTot, 13, 'end', { 'font-weight': 600 });
      }
    };
  }

  MT.registerTool('ode_phase_mech', {
    at: 'main',
    props: {
      system: E('sho', SYSTEMS),
      omega0: N(1.5, 0.5, 5),
      gamma: N(0.3, 0, 2),
      amp: N(1, 0.1, 3),
      t: N(0, 0, TMAX),
      show_phase: B(true),
      show_energy: B(true)
    },
    math: { odeTrajectory: trajectory, odeSample: sampleAt, odeEnergyDrift: energyDrift, odePeriod: periodOf, odePhase: phaseAt },
    quantities,
    build
  });
})(typeof window !== 'undefined' ? window : globalThis);
