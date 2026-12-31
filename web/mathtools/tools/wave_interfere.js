/* wave_interfere.js - MathTools plugin: wave superposition, beats, standing waves, double-slit fringes and the Doppler effect.
   Non-dispersive waves (omega = c k, c = 1), exact analytic sums; the scrubbed `t` prop moves the pattern. */
(function (root) {
  'use strict';
  const MT = root.MT || (typeof require === 'function' ? require('../mt.js') : null);
  if (!MT || !MT.registerTool) return;
  const { clamp, isNum, fmt } = MT;
  const { N, E } = MT.schema;

  const MODES = ['superposition', 'standing', 'beats', 'double_slit', 'doppler'];
  const XL = 10; // 1D window [0, XL]

  const wave = (k, ph, x, t) => Math.sin(k * x - k * t + ph);
  function clean(p) {
    p = p || {};
    return {
      mode: MODES.includes(p.mode) ? p.mode : 'superposition',
      k1: clamp(isNum(p.k1) ? p.k1 : 2, 0.5, 6), k2: clamp(isNum(p.k2) ? p.k2 : 2.5, 0.5, 6),
      dphi: clamp(isNum(p.dphi) ? p.dphi : 0, 0, 6.283), slit_d: clamp(isNum(p.slit_d) ? p.slit_d : 4, 1, 10), t: clamp(isNum(p.t) ? p.t : 0, 0, 10)
    };
  }
  // y(x, t) of each mode's total wave
  function total(c, x) {
    if (c.mode === 'standing') return Math.sin(c.k1 * x - c.k1 * c.t) + Math.sin(c.k1 * x + c.k1 * c.t + c.dphi);
    return wave(c.k1, 0, x, c.t) + wave(c.k2, c.dphi, x, c.t);
  }
  // double slit (ideal point slits): relative intensity vs s = sin(theta), maxima at s = m lambda / d
  const slitIntensity = (c, s) => { const a = Math.PI * c.slit_d * s * c.k1 / (2 * Math.PI); return Math.pow(Math.cos(a), 2); };
  const dopplerShift = M => ({ front: 1 / (1 - M), back: 1 / (1 + M) });

  function quantities(tool, p) {
    const c = clean(p), lam = 2 * Math.PI / c.k1, dk = Math.abs(c.k1 - c.k2), mach = c.k2 / 8;
    let peak = 0; for (let i = 0; i <= 2000; i++) peak = Math.max(peak, Math.abs(total(c, XL * i / 2000)));
    const sMax = lam / c.slit_d, orders = 2 * Math.floor(c.slit_d / lam + 1e-9) + 1, dp = dopplerShift(mach);
    return {
      lambda1: lam, lambda2: 2 * Math.PI / c.k2, dk, beat_len: dk > 1e-9 ? 2 * Math.PI / dk : NaN, beat_freq: dk / (2 * Math.PI),
      peak_amp: peak, node_gap: Math.PI / c.k1, fringe_sin: sMax, theta1_deg: sMax <= 1 ? Math.asin(sMax) * 180 / Math.PI : NaN, n_orders: orders,
      mach, f_front: dp.front, f_back: dp.back, lambda_front: lam * (1 - mach), lambda_back: lam * (1 + mach), dphi: c.dphi
    };
  }

  function build(host, tool, C, svg) {
    const W = tool.wide ? 1236 : 760, H = 600;
    const el = svg.h('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}` }, host);
    const g = svg.h('g', {}, el);
    const HALO = { 'paint-order': 'stroke', stroke: '#0f1523', 'stroke-width': 4 };
    const c1 = C.lmin || '#4dd2ff', c2 = C.kappa || '#ffd166', cSum = C.grad || '#7bd88f', cEnv = C.lmax || '#ff6b6b', cAcc = C.area || '#b197fc';
    let uid = 0;
    const clip = (x, y, w, h) => {
      const id = `clip_wv_${tool.id}_${uid++}`;
      svg.h('clipPath', { id }, svg.h('defs', {}, g)).appendChild(svg.h('rect', { x, y, width: w, height: h }));
      return svg.h('g', { 'clip-path': `url(#${id})` }, g);
    };
    const poly = (parent, pts, col, wd, op, dash) => svg.h('polyline', { points: pts.map(p => p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' '), fill: 'none', stroke: col, 'stroke-width': wd, opacity: op, 'stroke-linejoin': 'round', ...(dash ? { 'stroke-dasharray': dash } : {}) }, parent);
    const box = (x, y, w, h, title) => { svg.h('rect', { x, y, width: w, height: h, rx: 8, fill: '#0f1523', stroke: '#2c3950' }, g); svg.text(g, x + 12, y + 18, title, C.muted, 13, 'start', { 'font-weight': 600, ...HALO }); };

    return p => {
      g.textContent = '';
      const c = clean(p), q = quantities(tool, p), lam = q.lambda1;
      const names = { superposition: 'Wave superposition', standing: 'Standing wave = two opposite travelling waves', beats: 'Beats', double_slit: 'Double-slit interference', doppler: 'Doppler effect' };
      svg.text(g, 28, 34, names[c.mode], C.ink, 19, 'start', { 'font-weight': 700 });
      svg.text(g, W - 28, 34, c.mode === 'double_slit' ? `λ = ${fmt(lam)}   d = ${fmt(c.slit_d)}` : `t = ${c.t.toFixed(2)}`, C.muted, 15, 'end', { 'font-weight': 600 });
      const X0 = 28, PW = W - 56;

      if (c.mode === 'superposition' || c.mode === 'beats' || c.mode === 'standing') {
        const labels = c.mode === 'standing' ? ['→ right-moving', '← left-moving', 'sum (standing)'] : [`wave 1  k = ${fmt(c.k1)}`, `wave 2  k = ${fmt(c.k2)}  φ = ${fmt(c.dphi)}`, 'sum'];
        const hs = [112, 112, 210], ys = [54, 54 + 112 + 10, 54 + 224 + 20], amps = [1.25, 1.25, 2.25];
        const fns = c.mode === 'standing'
          ? [x => wave(c.k1, 0, x, c.t), x => Math.sin(c.k1 * x + c.k1 * c.t + c.dphi), x => total(c, x)]
          : [x => wave(c.k1, 0, x, c.t), x => wave(c.k2, c.dphi, x, c.t), x => total(c, x)];
        const cols = [c1, c2, cSum];
        fns.forEach((f, s) => {
          box(X0, ys[s], PW, hs[s], labels[s]);
          const cy = ys[s] + hs[s] / 2 + 6, sy = (hs[s] / 2 - 22) / amps[s], R = clip(X0, ys[s], PW, hs[s]);
          svg.h('line', { x1: X0, y1: cy, x2: X0 + PW, y2: cy, stroke: '#fff', 'stroke-opacity': 0.15 }, R);
          const pts = []; for (let i = 0; i <= 480; i++) { const x = XL * i / 480; pts.push([X0 + 10 + x / XL * (PW - 20), cy - f(x) * sy]); }
          poly(R, pts, cols[s], s === 2 ? 3 : 2.4, 1);
          if (s === 2 && c.mode === 'beats' && q.dk > 1e-9) { // envelope 2|cos(dk (x - t)/2 - dphi/2)|
            const env = x => 2 * Math.abs(Math.cos((c.k1 - c.k2) * (x - c.t) / 2 - c.dphi / 2));
            poly(R, Array.from({ length: 481 }, (_, i) => { const x = XL * i / 480; return [X0 + 10 + x / XL * (PW - 20), cy - env(x) * sy]; }), cEnv, 1.8, 0.85, '6 4');
            poly(R, Array.from({ length: 481 }, (_, i) => { const x = XL * i / 480; return [X0 + 10 + x / XL * (PW - 20), cy + env(x) * sy]; }), cEnv, 1.8, 0.85, '6 4');
          }
          if (s === 2 && c.mode === 'standing') {
            for (let n = -20; n <= 40; n++) {
              const x = (n * Math.PI - c.dphi / 2) / c.k1;
              if (x >= 0 && x <= XL) svg.h('circle', { cx: X0 + 10 + x / XL * (PW - 20), cy, r: 5, fill: cEnv, stroke: '#fff' }, R);
            }
          }
        });
        const y3 = ys[2] + hs[2];
        let note = '';
        if (c.mode === 'superposition') {
          const same = Math.abs(c.k1 - c.k2) < 1e-6, ph = c.dphi;
          note = same ? `same k: amplitude 2|cos(φ/2)| = ${fmt(2 * Math.abs(Math.cos(ph / 2)))}  (${Math.abs(Math.cos(ph / 2)) > 0.9 ? 'constructive' : Math.abs(Math.cos(ph / 2)) < 0.1 ? 'destructive' : 'partial'})` : `peak of the sum = ${fmt(q.peak_amp)}`;
        } else if (c.mode === 'beats') note = q.dk > 1e-9 ? `Δk = ${fmt(q.dk)}   beat length 2π/Δk = ${fmt(q.beat_len)}   beat frequency = ${fmt(q.beat_freq)}` : 'k1 = k2: no beats, steady sum';
        else note = `nodes every λ/2 = π/k = ${fmt(q.node_gap)} (red dots), antinodes halfway between`;
        svg.text(g, W / 2, y3 + 24, note, C.ink, 14, 'middle', { 'font-weight': 600 });
        svg.text(g, W / 2, y3 + 44, 'non-dispersive waves: phase velocity = group velocity = 1', C.muted, 12, 'middle');
      } else if (c.mode === 'double_slit') {
        const sy0 = 54, sh = 220, ppu = 36 / lam; // schematic: one wavelength = 36 px
        box(X0, sy0, PW, sh, 'Two slits: each path difference d sinθ = mλ gives a bright fringe');
        const R = clip(X0, sy0, PW, sh), bx = X0 + 90, mid = sy0 + sh / 2 + 8, half = clamp(c.slit_d * ppu / 2, 8, 70), lpx = 36;
        svg.h('rect', { x: bx - 4, y: sy0, width: 8, height: mid - half - 5 - sy0, fill: '#4b5a75' }, R);
        svg.h('rect', { x: bx - 4, y: mid - half + 5, width: 8, height: 2 * half - 10, fill: '#4b5a75' }, R);
        svg.h('rect', { x: bx - 4, y: mid + half + 5, width: 8, height: sy0 + sh - (mid + half + 5), fill: '#4b5a75' }, R);
        const off = (c.t * ppu) % lpx;
        for (const sgn of [-1, 1]) for (let r = off || lpx; r < PW; r += lpx) svg.h('circle', { cx: bx, cy: mid + sgn * half, r, fill: 'none', stroke: sgn < 0 ? c1 : c2, 'stroke-width': 1.3, opacity: 0.4 }, R);
        const sMax = lam / c.slit_d;
        for (let m = -3; m <= 3; m++) {
          const s = m * sMax; if (Math.abs(s) >= 1) continue;
          const th = Math.asin(s), room = s > 0 ? (mid - sy0 - 26) / s : s < 0 ? (sy0 + sh - 22 - mid) / -s : 1e9, len = Math.min(PW - 140, room), ex = bx + len * Math.cos(th), ey = mid - len * Math.sin(th);
          svg.h('line', { x1: bx, y1: mid, x2: ex, y2: ey, stroke: cEnv, 'stroke-width': m === 0 ? 2 : 1.6, 'stroke-dasharray': '6 5', opacity: 0.85 }, R);
          svg.text(R, ex - 6, ey + (m < 0 ? -6 : m > 0 ? 14 : 16), `m=${m}`, cEnv, 12, 'end', { 'font-weight': 700, ...HALO });
        }
        // intensity curve + screen strip
        const iy = sy0 + sh + 10, ih = 262, ax = X0 + 50, aw = PW - 80, ay = iy + 52, ah = ih - 118, S = s => ax + (s + 1) / 2 * aw;
        box(X0, iy, PW, ih, `Screen intensity cos²(π d sinθ / λ);  fringe spacing Δ(sinθ) = λ/d = ${fmt(sMax)}`);
        const R2 = clip(X0, iy, PW, ih), pts = [];
        for (let i = 0; i <= 600; i++) { const s = -1 + 2 * i / 600; pts.push([S(s), ay + ah - slitIntensity(c, s) * ah]); }
        for (let i = 0; i < 300; i++) { const s = -1 + 2 * (i + 0.5) / 300; svg.h('rect', { x: S(s) - aw / 600, y: ay + ah + 8, width: aw / 300 + 0.5, height: 16, fill: '#fff', 'fill-opacity': slitIntensity(c, s) }, R2); }
        poly(R2, pts, cSum, 3, 1);
        svg.h('line', { x1: ax, y1: ay + ah, x2: ax + aw, y2: ay + ah, stroke: '#fff', 'stroke-opacity': 0.25 }, R2);
        for (let m = -6; m <= 6; m++) { const s = m * sMax; if (Math.abs(s) > 1) continue; svg.h('line', { x1: S(s), y1: ay - 4, x2: S(s), y2: ay + ah, stroke: cEnv, 'stroke-dasharray': '3 4', opacity: 0.7 }, R2); svg.text(R2, S(s), ay - 8, String(m), cEnv, 12, 'middle', { 'font-weight': 700 }); }
        svg.text(g, ax + aw, ay + ah + 20, 'sinθ', C.muted, 12, 'end', { 'font-style': 'italic' });
        svg.text(g, W / 2, iy + ih - 10, sMax <= 1 ? `first bright fringe at θ₁ = ${fmt(q.theta1_deg)}°   (${q.n_orders} bright orders on screen)` : 'd < λ: only the central fringe exists', C.ink, 13, 'middle', { 'font-weight': 600 });
      } else { // doppler
        const M = q.mach, ppx = 8, vs = M, ph = 410, cy = 54 + ph / 2 + 4, cx = X0 + PW * 0.5;
        box(X0, 54, PW, ph, `Moving source: speed = ${fmt(M)} c  (window follows the source)`);
        const R = clip(X0, 54, PW, ph), lpx = lam * ppx, off = (c.t * ppx) % lpx;
        for (let i = 0; i < 14; i++) {
          const a = off + i * lpx, rad = a; // age a (in px of travel), centre trails the source by vs*a
          svg.h('circle', { cx: cx - vs * a, cy, r: Math.max(1, rad), fill: 'none', stroke: i % 2 ? c1 : c2, 'stroke-width': 1.5, opacity: 0.8 }, R);
        }
        svg.h('circle', { cx, cy, r: 9, fill: cEnv, stroke: '#fff' }, R);
        svg.arrow(R, cx + 12, cy, cx + 12 + 60 * M + 20, cy, cEnv, 'lmax', 3, 1);
        svg.text(g, X0 + PW - 20, 54 + ph - 14, `in front: λ' = ${fmt(q.lambda_front)}  →  f × ${fmt(q.f_front)}`, c2, 14, 'end', { 'font-weight': 700, ...HALO });
        svg.text(g, X0 + 20, 54 + ph - 14, `behind: λ' = ${fmt(q.lambda_back)}  →  f × ${fmt(q.f_back)}`, c1, 14, 'start', { 'font-weight': 700, ...HALO });
        svg.text(g, W / 2, 54 + ph + 30, "f' = f / (1 ∓ v/c) : crowded wavefronts ahead (higher pitch), stretched behind (lower pitch)", C.ink, 13, 'middle', { 'font-weight': 600 });
        svg.text(g, W / 2, 54 + ph + 50, 'λ = 2π/k₁ sets the pitch, source speed = k₂/8 of c', C.muted, 12, 'middle');
      }
    };
  }

  MT.registerTool('wave_interfere', {
    at: 'main',
    props: {
      mode: E('superposition', MODES),
      k1: N(2, 0.5, 6), k2: N(2.5, 0.5, 6), dphi: N(0, 0, 6.283), slit_d: N(4, 1, 10), t: N(0, 0, 10)
    },
    math: { waveTotal: total, waveSlitIntensity: slitIntensity, waveDoppler: dopplerShift, waveClean: clean },
    quantities,
    build
  });
})(typeof window !== 'undefined' ? window : globalThis);
