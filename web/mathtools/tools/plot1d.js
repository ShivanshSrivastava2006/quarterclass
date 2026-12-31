/* plot1d.js - MathTools plugin: whitelisted 1D function families, tangent line, derivative slope, area */
(function (root) {
  'use strict';
  const MT = typeof require === 'function' ? require('../mt.js') : root.MT;
  if (!MT || !MT.registerTool) return;
  const { clamp, isNum, fmt } = MT;
  const { N, V, E } = MT.schema;

  const FAMS = ['poly', 'exp', 'log', 'sigmoid', 'relu', 'gelu', 'softmax1d', 'power'];
  const ALIAS = { 'softmax-1d': 'softmax1d', 'power-law': 'power' };

  function eval1d(fn, c, x) {
    const c0 = isNum(c[0]) ? c[0] : 1, c1 = isNum(c[1]) ? c[1] : 0, c2 = isNum(c[2]) ? c[2] : 0, c3 = isNum(c[3]) ? c[3] : 0;
    switch (fn) {
      case 'poly': return c0 + c1 * x + c2 * x * x + c3 * x * x * x;
      case 'exp': { const a = isNum(c[0]) ? c[0] : 1, b = isNum(c[1]) ? c[1] : 1; return a * Math.exp(clamp(b * x, -20, 20)); }
      case 'log': { const a = isNum(c[0]) ? c[0] : 1, b = isNum(c[1]) ? c[1] : 1, s = b * x + c2; return s > 1e-4 ? a * Math.log(s) : NaN; }
      case 'sigmoid': { const a = isNum(c[0]) ? c[0] : 1, b = c1; return 1 / (1 + Math.exp(clamp(-a * (x - b), -30, 30))); }
      case 'relu': { const ap = isNum(c[0]) ? c[0] : 1, an = isNum(c[1]) ? c[1] : 0; return x >= 0 ? ap * x : an * x; }
      case 'gelu': {
        const k = Math.sqrt(2 / Math.PI), u = k * (x + 0.044715 * x * x * x);
        return (isNum(c[0]) ? c[0] : 1) * 0.5 * x * (1 + Math.tanh(u));
      }
      case 'softmax1d': {
        const T = clamp(Math.abs(isNum(c[0]) ? c[0] : 1) || 1, 0.1, 5), b = c1;
        return 1 / (1 + Math.exp(clamp(-(x - b) / T, -30, 30)));
      }
      case 'power': {
        if (x <= 1e-4) return NaN;
        const a = isNum(c[0]) ? c[0] : 1, b = isNum(c[1]) ? c[1] : -0.5;
        return a * Math.pow(x, b) + c2;
      }
      default: return NaN;
    }
  }

  function deriv1d(fn, c, x) {
    const c0 = isNum(c[0]) ? c[0] : 1, c1 = isNum(c[1]) ? c[1] : 0, c2 = isNum(c[2]) ? c[2] : 0, c3 = isNum(c[3]) ? c[3] : 0;
    switch (fn) {
      case 'poly': return c1 + 2 * c2 * x + 3 * c3 * x * x;
      case 'exp': { const a = isNum(c[0]) ? c[0] : 1, b = isNum(c[1]) ? c[1] : 1; return a * b * Math.exp(clamp(b * x, -20, 20)); }
      case 'log': { const a = isNum(c[0]) ? c[0] : 1, b = isNum(c[1]) ? c[1] : 1, s = b * x + c2; return s > 1e-4 ? (a * b) / s : NaN; }
      case 'sigmoid': { const a = isNum(c[0]) ? c[0] : 1, s = eval1d('sigmoid', c, x); return a * s * (1 - s); }
      case 'relu': { const ap = isNum(c[0]) ? c[0] : 1, an = isNum(c[1]) ? c[1] : 0; return x >= 0 ? ap : an; }
      case 'gelu': {
        const k = Math.sqrt(2 / Math.PI), u = k * (x + 0.044715 * x * x * x), th = Math.tanh(u);
        const du = k * (1 + 3 * 0.044715 * x * x), sech2 = 1 - th * th;
        return (isNum(c[0]) ? c[0] : 1) * (0.5 * (1 + th) + 0.5 * x * sech2 * du);
      }
      case 'softmax1d': {
        const T = clamp(Math.abs(isNum(c[0]) ? c[0] : 1) || 1, 0.1, 5), s = eval1d('softmax1d', c, x);
        return (s * (1 - s)) / T;
      }
      case 'power': {
        if (x <= 1e-4) return NaN;
        const a = isNum(c[0]) ? c[0] : 1, b = isNum(c[1]) ? c[1] : -0.5;
        return a * b * Math.pow(x, b - 1);
      }
      default: return NaN;
    }
  }

  function area1d(fn, c, a, b) {
    if (Math.abs(b - a) < 1e-9) return 0;
    const N_ = 120, h = (b - a) / N_;
    let sum = 0;
    for (let i = 0; i <= N_; i++) {
      const y = eval1d(fn, c, a + i * h);
      if (!Number.isFinite(y)) return NaN;
      sum += (i === 0 || i === N_ ? 1 : i % 2 ? 4 : 2) * y;
    }
    return (sum * h) / 3;
  }

  function validate(tool, raw) {
    if (raw.props && typeof raw.props.fn === 'string' && ALIAS[raw.props.fn]) {
      tool.props.fn = ALIAS[raw.props.fn];
    }
    if (tool.props.xmax <= tool.props.xmin + 0.2) tool.props.xmax = tool.props.xmin + 2;
    if (tool.props.ymax <= tool.props.ymin + 0.2) tool.props.ymax = tool.props.ymin + 2;
    return true;
  }

  function quantities(tool, p) {
    return {
      x0: p.x0,
      fx0: eval1d(p.fn, p.coeffs, p.x0),
      dfx0: deriv1d(p.fn, p.coeffs, p.x0),
      area: area1d(p.fn, p.coeffs, p.a, p.x0)
    };
  }

  function build(host, tool, C, svg) {
    const W = tool.wide ? 1236 : 760, H = 600;
    const el = svg.h('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}` }, host);
    const cid = 'clip_p1d_' + tool.id;
    svg.h('clipPath', { id: cid }, svg.h('defs', {}, el)).appendChild(svg.h('rect', { x: 64, y: 52, width: W - 96, height: H - 122 }));
    const g = svg.h('g', {}, el);

    return p => {
      g.textContent = '';
      const cFn = C.fn || C.lmin || '#4dd2ff', cTan = C.tan || C.kappa || '#ffd166', cArea = C.area || '#b197fc';
      const ax = 64, ay = 52, aw = W - 96, ah = H - 122, ab = ay + ah;
      const X = x => ax + ((x - p.xmin) / (p.xmax - p.xmin)) * aw;
      const Y = y => ab - ((y - p.ymin) / (p.ymax - p.ymin)) * ah;

      // Grid & axes
      for (let gx = Math.ceil(p.xmin); gx <= Math.floor(p.xmax); gx++) {
        svg.h('line', { x1: X(gx), y1: ay, x2: X(gx), y2: ab, stroke: '#ffffff', 'stroke-opacity': gx === 0 ? 0.32 : 0.08 }, g);
        svg.text(g, X(gx), ab + 18, String(gx), C.muted, 12, 'middle');
      }
      for (let gy = Math.ceil(p.ymin); gy <= Math.floor(p.ymax); gy++) {
        svg.h('line', { x1: ax, y1: Y(gy), x2: ax + aw, y2: Y(gy), stroke: '#ffffff', 'stroke-opacity': gy === 0 ? 0.32 : 0.08 }, g);
        svg.text(g, ax - 10, Y(gy) + 4, String(gy), C.muted, 12, 'end');
      }
      svg.h('rect', { x: ax, y: ay, width: aw, height: ah, fill: 'none', stroke: '#2c3950' }, g);

      const cg = svg.h('g', { 'clip-path': `url(#${cid})` }, g);

      // Area under curve from a to x0
      if (p.area > 0.01) {
        const lo = Math.min(p.a, p.x0), hi = Math.max(p.a, p.x0);
        const pts = [];
        for (let i = 0; i <= 80; i++) {
          const x = lo + ((hi - lo) * i) / 80, y = eval1d(p.fn, p.coeffs, x);
          if (Number.isFinite(y)) pts.push([X(x), Y(y)]);
        }
        if (pts.length >= 2) {
          const poly = `${pts[0][0]},${Y(0)} ` + pts.map(q => q.join(',')).join(' ') + ` ${pts[pts.length - 1][0]},${Y(0)}`;
          svg.h('polygon', { points: poly, fill: cArea, 'fill-opacity': 0.28 * p.area, stroke: cArea, 'stroke-opacity': 0.7 * p.area }, cg);
        }
      }

      // Curve path
      let d = '', pen = false;
      const N_ = 220;
      for (let i = 0; i <= N_; i++) {
        const x = p.xmin + ((p.xmax - p.xmin) * i) / N_, y = eval1d(p.fn, p.coeffs, x);
        if (!Number.isFinite(y) || Math.abs(y) > 500) { pen = false; continue; }
        d += (pen ? 'L' : 'M') + `${X(x).toFixed(1)} ${Y(y).toFixed(1)} `;
        pen = true;
      }
      if (d) svg.h('path', { d, fill: 'none', stroke: cFn, 'stroke-width': 3.2, 'stroke-linejoin': 'round' }, cg);

      const y0 = eval1d(p.fn, p.coeffs, p.x0), dy0 = deriv1d(p.fn, p.coeffs, p.x0);
      if (Number.isFinite(y0) && Number.isFinite(dy0)) {
        if (p.tangent > 0.01) {
          const dxSpan = (p.xmax - p.xmin) * 0.28;
          const x1 = p.x0 - dxSpan, y1 = y0 - dy0 * dxSpan;
          const x2 = p.x0 + dxSpan, y2 = y0 + dy0 * dxSpan;
          svg.h('line', { x1: X(x1), y1: Y(y1), x2: X(x2), y2: Y(y2), stroke: cTan, 'stroke-width': 2.6, opacity: p.tangent }, cg);
          // Slope triangle (dx = 1 or scaled)
          const stepX = Math.min(1, (p.xmax - p.xmin) * 0.16);
          const tx0 = X(p.x0), ty0 = Y(y0), tx1 = X(p.x0 + stepX), ty1 = Y(y0 + dy0 * stepX);
          svg.h('polyline', { points: `${tx0},${ty0} ${tx1},${ty0} ${tx1},${ty1}`, fill: 'none', stroke: cTan, 'stroke-width': 1.6, 'stroke-dasharray': '4 3', opacity: 0.85 * p.tangent }, cg);
          svg.text(g, Math.min(W - 40, tx1 + 8), clamp((ty0 + ty1) / 2, ay + 24, ab - 12), `slope = ${fmt(dy0)}`, cTan, 13, 'start', { opacity: p.tangent, 'font-weight': 700 });
        }
        // Drop dashed guide to x0
        svg.h('line', { x1: X(p.x0), y1: Y(0), x2: X(p.x0), y2: Y(y0), stroke: '#ffffff', 'stroke-opacity': 0.25, 'stroke-dasharray': '4 4' }, cg);
        svg.h('circle', { cx: X(p.x0), cy: Y(y0), r: 6.5, fill: cTan, stroke: '#0b0f19', 'stroke-width': 2 }, cg);
      }

      // Header & footer readouts
      svg.text(g, 28, 32, `f(x) = ${p.fn}   [${p.coeffs.map(fmt).join(', ')}]`, cFn, 18, 'start', { 'font-weight': 700 });
      const ar = p.area > 0.01 ? area1d(p.fn, p.coeffs, p.a, p.x0) : null;
      const summary = `x0 = ${fmt(p.x0)}   f(x0) = ${fmt(y0)}   f'(x0) = ${fmt(dy0)}` + (ar !== null ? `   ∫[${fmt(p.a)},${fmt(p.x0)}] = ${fmt(ar)}` : '');
      svg.text(g, W / 2, H - 18, summary, C.ink, 15, 'middle', { 'font-weight': 600 });
    };
  }

  MT.registerTool('plot1d', {
    at: 'main',
    props: {
      fn: E('sigmoid', FAMS),
      coeffs: V([1, 0, 0, 0], -10, 10, { minLen: 1, maxLen: 4 }),
      x0: N(0.5, -6, 6),
      tangent: N(1, 0, 1),
      area: N(0, 0, 1),
      a: N(-2, -6, 6),
      xmin: N(-4, -10, 0),
      xmax: N(4, 0.5, 10),
      ymin: N(-1.5, -20, 0),
      ymax: N(3, 0.5, 20)
    },
    math: { eval1d, deriv1d, area1d },
    validate,
    quantities,
    build
  });
})(typeof window !== 'undefined' ? window : globalThis);
