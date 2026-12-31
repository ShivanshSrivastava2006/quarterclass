/* em_field_lines.js - MathTools plugin: 2D electric field of point (line) charges, equipotentials and a Gauss flux loop.
   Field E = sum q (r - ri)/(|r - ri|^2 + eps^2) (2D Coulomb), V = -sum q/2 ln(|r - ri|^2 + eps^2), so E = -grad V exactly
   and the loop flux obeys oint E.n dl = 2 pi Q_enclosed. All numbers are computed here in code. */
(function (root) {
  'use strict';
  const MT = root.MT || (typeof require === 'function' ? require('../mt.js') : null);
  if (!MT || !MT.registerTool) return;
  const { clamp, isNum, fmt } = MT;
  const { N, B, V } = MT.schema;

  const XMAX = 4, YMAX = 2.5, EPS2 = 1e-6, MAXQ = 6;
  const DEFAULT = [-1.5, 0, 2, 1.5, 0, -2];

  // flat [x, y, q, ...] -> [{x, y, q}] (at most 6, clamped to the view box, zero charges dropped)
  function parseCharges(raw) {
    const a = Array.isArray(raw) && raw.length >= 3 && raw.every(isNum) ? raw : DEFAULT, out = [];
    for (let i = 0; i + 2 < a.length && out.length < MAXQ; i += 3) {
      const q = clamp(a[i + 2], -5, 5);
      if (Math.abs(q) > 1e-9) out.push({ x: clamp(a[i], -XMAX, XMAX), y: clamp(a[i + 1], -YMAX, YMAX), q });
    }
    return out;
  }
  function field(ch, x, y) {
    let ex = 0, ey = 0;
    for (const c of ch) { const dx = x - c.x, dy = y - c.y, d2 = dx * dx + dy * dy + EPS2; ex += c.q * dx / d2; ey += c.q * dy / d2; }
    return [ex, ey];
  }
  function potential(ch, x, y) {
    let v = 0;
    for (const c of ch) { const dx = x - c.x, dy = y - c.y; v -= 0.5 * c.q * Math.log(dx * dx + dy * dy + EPS2); }
    return v;
  }
  // outward flux through the circle |r| = R centred at the origin (midpoint rule, 720 samples)
  function flux(ch, R, n = 720) {
    let s = 0;
    for (let k = 0; k < n; k++) {
      const a = (k + 0.5) / n * 2 * Math.PI, nx = Math.cos(a), ny = Math.sin(a), e = field(ch, R * nx, R * ny);
      s += (e[0] * nx + e[1] * ny) * R * 2 * Math.PI / n;
    }
    return s;
  }
  const enclosed = (ch, R) => ch.reduce((s, c) => s + (Math.hypot(c.x, c.y) < R ? c.q : 0), 0);

  // marching squares on a value grid -> list of [x1,y1,x2,y2] in grid coordinates
  function contour(grid, nx, ny, level) {
    const segs = [], at = (i, j) => grid[j * (nx + 1) + i];
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const v = [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)];
      const pts = [], P = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]];
      for (let k = 0; k < 4; k++) {
        const a = v[k], b = v[(k + 1) % 4];
        if ((a < level) !== (b < level)) { const f = (level - a) / (b - a); pts.push([P[k][0] + f * (P[(k + 1) % 4][0] - P[k][0]), P[k][1] + f * (P[(k + 1) % 4][1] - P[k][1])]); }
      }
      if (pts.length === 2) segs.push([pts[0][0], pts[0][1], pts[1][0], pts[1][1]]);
      else if (pts.length === 4) { segs.push([pts[0][0], pts[0][1], pts[1][0], pts[1][1]]); segs.push([pts[2][0], pts[2][1], pts[3][0], pts[3][1]]); }
    }
    return segs;
  }

  function clean(p) {
    const ch = parseCharges(p.charges);
    const tp = Array.isArray(p.test_pos) && p.test_pos.length === 2 && p.test_pos.every(isNum) ? p.test_pos : [1, 1];
    return { ch, R: clamp(isNum(p.loop_r) ? p.loop_r : 2, 0.5, 4), tx: clamp(tp[0], -XMAX, XMAX), ty: clamp(tp[1], -YMAX, YMAX) };
  }

  function quantities(tool, p) {
    const c = clean(p || {}), e = field(c.ch, c.tx, c.ty), phi = flux(c.ch, c.R), qe = enclosed(c.ch, c.R);
    return {
      q_total: c.ch.reduce((s, x) => s + x.q, 0), e_mag: Math.hypot(e[0], e[1]), ex: e[0], ey: e[1], v_test: potential(c.ch, c.tx, c.ty),
      flux: phi, q_enc: qe, flux_per_2pi: phi / (2 * Math.PI), loop_r: c.R
    };
  }

  function build(host, tool, C, svg) {
    const W = tool.wide ? 1236 : 760, H = 600;
    const el = svg.h('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}` }, host);
    const g = svg.h('g', {}, el);
    const HALO = { 'paint-order': 'stroke', stroke: '#0f1523', 'stroke-width': 4 };
    const cPos = C.lmax || '#ff6b6b', cNeg = C.lmin || '#4dd2ff', cFlux = C.kappa || '#ffd166', cTest = C.grad || '#7bd88f';
    const sc = Math.min((W - 56) / (2 * XMAX), 440 / (2 * YMAX)), pw = 2 * XMAX * sc, ph = 2 * YMAX * sc;
    const ox = (W - pw) / 2, oy = 62, X = x => ox + (x + XMAX) * sc, Y = y => oy + (YMAX - y) * sc;
    const id = 'clip_em_' + tool.id;
    svg.h('clipPath', { id }, svg.h('defs', {}, el)).appendChild(svg.h('rect', { x: ox, y: oy, width: pw, height: ph }));
    const GX = 88, GY = 55;

    return p => {
      g.textContent = '';
      const c = clean(p), q = quantities(tool, p);
      svg.text(g, 28, 34, '2D electric field, potential and Gauss flux', C.ink, 19, 'start', { 'font-weight': 700 });
      svg.text(g, W - 28, 34, `Q_total = ${fmt(q.q_total)}`, C.muted, 15, 'end', { 'font-weight': 600 });
      svg.h('rect', { x: ox, y: oy, width: pw, height: ph, rx: 8, fill: '#0f1523', stroke: '#2c3950' }, g);
      const cg = svg.h('g', { 'clip-path': `url(#${id})` }, g);

      // equipotentials: levels at a nice spacing covering the 8th..92nd percentile of V on the grid
      if (p.show_pot !== false) {
        const grid = [];
        for (let j = 0; j <= GY; j++) for (let i = 0; i <= GX; i++) grid.push(potential(c.ch, -XMAX + i * 2 * XMAX / GX, YMAX - j * 2 * YMAX / GY));
        const s = grid.slice().sort((a, b) => a - b), lo = s[Math.floor(s.length * 0.08)], hi = s[Math.floor(s.length * 0.92)];
        const raw = Math.max(1e-6, (hi - lo) / 15), mag = Math.pow(10, Math.floor(Math.log10(raw))), step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(v => v >= raw) || raw;
        const draw = (level, col, wd, op) => {
          const d = contour(grid, GX, GY, level).map(sg => `M${(ox + sg[0] * pw / GX).toFixed(1)} ${(oy + sg[1] * ph / GY).toFixed(1)}L${(ox + sg[2] * pw / GX).toFixed(1)} ${(oy + sg[3] * ph / GY).toFixed(1)}`).join('');
          if (d) svg.h('path', { d, fill: 'none', stroke: col, 'stroke-width': wd, opacity: op, 'stroke-linecap': 'round' }, cg);
        };
        for (let k = Math.ceil(lo / step); k * step <= hi; k++) { const lv = k * step; draw(lv, Math.abs(lv) < 1e-9 ? '#ffffff' : lv > 0 ? cPos : cNeg, Math.abs(lv) < 1e-9 ? 2 : 1.4, 0.55); }
        draw(q.v_test, cTest, 2.6, 0.95);
      }

      // field arrows on a 16 x 10 grid (fixed length, opacity by log strength)
      for (let i = 0; i < 16; i++) for (let j = 0; j < 10; j++) {
        const x = -XMAX + (i + 0.5) * 0.5, y = -YMAX + (j + 0.5) * 0.5;
        if (c.ch.some(k => Math.hypot(x - k.x, y - k.y) < 0.32)) continue;
        const e = field(c.ch, x, y), m = Math.hypot(e[0], e[1]);
        if (m < 1e-9) continue;
        const ux = e[0] / m, uy = -e[1] / m, L = 11, px = X(x), py = Y(y), op = clamp(0.3 + 0.25 * Math.log10(m + 0.05) + 0.25, 0.25, 0.95);
        const tx = px + ux * L, ty = py + uy * L, bx = tx - ux * 7, by = ty - uy * 7;
        svg.h('line', { x1: px - ux * L, y1: py - uy * L, x2: tx, y2: ty, stroke: C.ink, 'stroke-width': 1.8, opacity: op, 'stroke-linecap': 'round' }, cg);
        svg.h('polygon', { points: `${tx},${ty} ${bx - uy * 3.5},${by + ux * 3.5} ${bx + uy * 3.5},${by - ux * 3.5}`, fill: C.ink, opacity: op }, cg);
      }

      // Gauss loop
      if (p.show_flux_loop !== false) {
        svg.h('circle', { cx: X(0), cy: Y(0), r: c.R * sc, fill: cFlux, 'fill-opacity': 0.06, stroke: cFlux, 'stroke-width': 2.4, 'stroke-dasharray': '7 5' }, cg);
        for (let k = 0; k < 16; k++) {
          const a = (k + 0.5) / 16 * 2 * Math.PI, nx = Math.cos(a), ny = Math.sin(a), e = field(c.ch, c.R * nx, c.R * ny), en = e[0] * nx + e[1] * ny;
          const px = X(c.R * nx), py = Y(c.R * ny), col = en >= 0 ? cPos : cNeg, dir = en >= 0 ? 1 : -1;
          svg.h('line', { x1: px, y1: py, x2: px + nx * 14 * dir, y2: py - ny * 14 * dir, stroke: col, 'stroke-width': 2.4, opacity: 0.9 }, cg);
        }
        svg.text(g, X(0), Y(c.R) - 12 < oy + 18 ? oy + 36 : Y(c.R) - 12, `Φ = ∮E·n dl = ${fmt(q.flux)} = 2π·${fmt(q.q_enc)}`, cFlux, 14, 'middle', { 'font-weight': 700, ...HALO });
      }

      // charges
      c.ch.forEach(k => {
        const col = k.q > 0 ? cPos : cNeg;
        svg.h('circle', { cx: X(k.x), cy: Y(k.y), r: 11 + Math.min(6, Math.abs(k.q) * 1.4), fill: col, 'fill-opacity': 0.9, stroke: '#fff', 'stroke-opacity': 0.7 }, g);
        svg.text(g, X(k.x), Y(k.y) + 5, k.q > 0 ? '+' : '−', '#0b0f19', 18, 'middle', { 'font-weight': 800 });
        svg.text(g, X(k.x), Y(k.y) + 34, `q = ${fmt(k.q)}`, col, 12, 'middle', { 'font-weight': 700, ...HALO });
      });

      // test point
      const tpx = X(c.tx), tpy = Y(c.ty), tm = q.e_mag;
      svg.h('circle', { cx: tpx, cy: tpy, r: 6, fill: cTest, stroke: '#fff' }, g);
      if (tm > 1e-9) svg.arrow(g, tpx, tpy, tpx + q.ex / tm * 46, tpy - q.ey / tm * 46, cTest, 'grad', 3, 1);
      const lx = clamp(tpx + 12, ox + 8, ox + pw - 150), ly = clamp(tpy - 14, oy + 18, oy + ph - 8);
      svg.text(g, lx, ly, `|E| = ${fmt(tm)}   V = ${fmt(q.v_test)}`, cTest, 13, 'start', { 'font-weight': 700, ...HALO });

      svg.text(g, W / 2, oy + ph + 30, 'E = −∇V : field arrows cross every equipotential at a right angle  |  2D line charges: E = q/r, flux = 2π·Q_enc', C.muted, 13, 'middle');
    };
  }

  MT.registerTool('em_field_lines', {
    at: 'main',
    props: {
      charges: { t: 'nums', def: DEFAULT, min: -5, max: 5, minLen: 3, maxLen: 18 },
      show_pot: B(true),
      show_flux_loop: B(true),
      loop_r: N(2, 0.5, 4),
      test_pos: V([1, 1], -4, 4, 2)
    },
    math: { emField: field, emPotential: potential, emFlux: flux, emEnclosed: enclosed, emParseCharges: parseCharges, emContour: contour },
    quantities,
    build
  });
})(typeof window !== 'undefined' ? window : globalThis);
