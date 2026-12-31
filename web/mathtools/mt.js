/* mt.js - MathTools: strict-JSON-spec driven SVG math visuals, styled by mt.css. No deps (KaTeX optional, window.katex).
   The LLM supplies parameters only; this file is the only code. Works in browser and node (validate + maths). */
(function (root) {
'use strict';
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const isNum = v => typeof v === 'number' && Number.isFinite(v);
const ID = /^[a-z][a-z0-9_]{0,15}$/;
const HEX = /^#[0-9a-fA-F]{6}$/;
const LIM = { json: 32000, tools: 8, steps: 40, ops: 12, say: 200, tex: 300, tokens: 8 };
const DEFAULT_COLORS = { ink: '#f3f4f6', muted: '#8d99ae', lmax: '#ff6b6b', lmin: '#4dd2ff', kappa: '#ffd166',
  contour: '#6c8ebf', grad: '#7bd88f', path: '#ffa94d', area: '#b197fc', i: '#7bd88f', j: '#ff6b6b',
  k0: '#4dd2ff', k1: '#ffd166', k2: '#ff6b6b', k3: '#7bd88f', row: '#4dd2ff', col: '#ffa94d',
  p: '#4dd2ff', q: '#ffa94d', kl: '#ff6b6b', ce: '#b197fc', bw: '#4dd2ff', comp: '#ff6b6b',
  tan: '#ffd166', fn: '#4dd2ff', proj: '#ffd166', res: '#ff6b6b', fwd: '#4dd2ff', bwd: '#ff6b6b' };

/* ---------- pure maths (unit-tested in node) ---------- */
const M = {
  mix(a, b, k, integer=false) {
    if (k >= 1) return b;
    if (typeof b === 'number') return integer ? Math.round(a + (b - a) * k) : a + (b - a) * k;
    if (Array.isArray(b) && b.every(isNum) && Array.isArray(a) && a.length === b.length)
      return b.map((v,i) => a[i] + (v - a[i]) * k);
    return a;
  },
  det: m => m[0] * m[3] - m[1] * m[2],
  lerpMat: (m, t) => [1 + (m[0] - 1) * t, m[1] * t, m[2] * t, 1 + (m[3] - 1) * t],
  eig2: m => { // real eigenpairs of [[a,b],[c,d]] or null
    const [a, b, c, d] = m, tr = a + d, dt = a * d - b * c, disc = tr * tr / 4 - dt;
    if (disc < 1e-9) return null;
    const r = Math.sqrt(disc), out = [];
    for (const l of [tr / 2 + r, tr / 2 - r]) {
      let v = Math.abs(b) > 1e-9 ? [b, l - a] : Math.abs(c) > 1e-9 ? [l - d, c] : (Math.abs(l - a) < 1e-9 ? [1, 0] : [0, 1]);
      const n = Math.hypot(v[0], v[1]); out.push({ l, v: [v[0] / n, v[1] / n] });
    }
    return out;
  },
  // quadratic bowl f=1/2(l1 x^2 + l2 y^2); standardisation s in [0,1] rescales feature x by sigma^s
  eff(p) {
    const lmax = Math.max(p.lmax, p.lmin), lmin = p.lmin, sig = Math.pow(lmax / lmin, p.std / 2);
    return { l1: lmax / (sig * sig), l2: lmin, x0: p.x0 * sig, y0: p.y0, sig };
  },
  gd(p, n) { // n steps of one shared learning rate; returns n+1 points
    const e = M.eff(p), pts = [[e.x0, e.y0]]; let [x, y] = pts[0];
    for (let i = 0; i < n; i++) { x -= p.alpha * e.l1 * x; y -= p.alpha * e.l2 * y; pts.push([x, y]); }
    return pts;
  },
  loss: (e, x, y) => 0.5 * (e.l1 * x * x + e.l2 * y * y),
  quantities(p) {
    const e = M.eff(p), lmax = Math.max(e.l1, e.l2), lmin = Math.min(e.l1, e.l2), kappa = lmax / lmin;
    return { lmax, lmin, kappa, rate: (kappa - 1) / (kappa + 1), rate_approx: 1 - 2 / kappa, alpha: p.alpha,
      alpha_crit: 2 / lmax, alpha_opt: 2 / (lmax + lmin), alpha_lmax: p.alpha * lmax, diverges: p.alpha > 2 / lmax ? 1 : 0 };
  },
  matmul: (A, B) => A.map(r => B[0].map((_, j) => r.reduce((s, v, k) => s + v * B[k][j], 0)))
};

/* ---------- tool registry: prop schemas (validation + tweening) ---------- */
const N = (def, min, max) => ({ t: 'num', def, min, max });
const I = (def, min, max) => ({ t: 'int', def: Math.round(def), min: Math.round(min), max: Math.round(max) });
const V = (def, min, max, len) => typeof len === 'object' && len ? { t: 'nums', def, min, max, minLen: len.minLen || 1, maxLen: len.maxLen || 16 } : { t: 'nums', def, min, max, len };
const E = (def, list) => ({ t: 'enum', def, list });
const S = (def, max) => ({ t: 'str', def, max });
const B = def => ({ t: 'bool', def: !!def });
const TK = { t: 'tokens', def: [] };
const BUILTIN_TOOLS = new Set(['grid', 'matmul', 'landscape', 'math', 'readout', 'table']);
const TOOLS = {
  grid: { at: 'main', props: { cut:N(-1,-1,4), outline:V([], -10, 10, {minLen:6,maxLen:16}), m: V([1, 0, 0, 1], -5, 5, 4), t: N(1, 0, 1), det: N(0, 0, 1), basis: N(1, 0, 1), eig: N(0, 0, 1),
    vec: N(0, 0, 1), v: V([1, 1], -5, 5, 2), zoom: N(1, 0.4, 3) } },
  matmul: { at: 'main', props: { step: N(0, 0, 16), mode: E('dot', ['dot', 'outer']) }, fields: ['A', 'B'] },
  landscape: { at: 'main', props: { lmax: N(1, 1, 100), lmin: N(1, 0.1, 10), std: N(0, 0, 1), alpha: N(0.1, 0.001, 1.2), n: N(0, 0, 60),
    x0: N(0.9, -4, 4), y0: N(2.2, -4, 4), grad: N(0, 0, 1), axes: N(0, 0, 1), perp: N(0, 0, 1), zoom: N(1, 0.4, 3), cx: N(0, -4, 4), cy: N(0, -4, 4) } },
  math: { at: 'side', props: { tex: S('', LIM.tex), emph: TK } },
  readout: { at: 'side', props: {}, fields: ['from', 'lines', 'title'] },
  table: { at: 'side', props: {}, fields: ['from', 'with', 'rows', 'title'] }
};
function cleanProp(sch, v, colors) {
  if (sch.clean) return sch.clean(v);
  switch (sch.t) {
    case 'num': return isNum(v) ? clamp(v, sch.min, sch.max) : undefined;
    case 'int': return isNum(v) && Number.isInteger(v) ? clamp(v, sch.min, sch.max) : undefined;
    case 'nums': {
      if (!Array.isArray(v) || !v.every(isNum)) return undefined;
      if (sch.len != null && v.length !== sch.len) return undefined;
      if (sch.minLen != null && v.length < sch.minLen) return undefined;
      if (sch.maxLen != null && v.length > sch.maxLen) return undefined;
      return v.map(x => clamp(x, sch.min, sch.max));
    }
    case 'enum': return sch.list.includes(v) ? v : undefined;
    case 'bool': return typeof v === 'boolean' ? v : undefined;
    case 'str': return typeof v === 'string' && v.length <= sch.max && safeTex(v) ? v : undefined;
    case 'tokens': return Array.isArray(v) && v.length <= LIM.tokens && v.every(x => typeof x === 'string' && colors[x]) ? v : undefined;
  }
}
function cleanProps(type, props, colors, warn) {
  const sch = TOOLS[type].props, out = {};
  if (!props || typeof props !== 'object' || Array.isArray(props)) return out;
  for (const k of Object.keys(props)) {
    if (!(k in sch)) continue; // unknown fields ignored silently
    const c = cleanProp(sch[k], props[k], colors);
    if (c === undefined) warn && warn(`prop ${type}.${k} rejected`); else out[k] = c;
  }
  return out;
}
const BAD_TEX = /\\(href|url|includegraphics|input|include|write|read|def|edef|gdef|newcommand|renewcommand|html\w*|csname|catcode|expandafter|immediate)\b/;
const safeTex = s => typeof s === 'string' && s.length <= LIM.tex && !BAD_TEX.test(s);

/* ---------- validation: never throws; returns {spec, warnings}; bad parts are dropped ---------- */
function validate(raw) {
  const warnings = [], warn = m => warnings.push(m);
  const out = { v: 1, id: 'scene', title: '', colors: { ...DEFAULT_COLORS }, tools: [], steps: [] };
  try {
    if (typeof raw === 'string') { if (raw.length > LIM.json) return { spec: null, warnings: ['too large'] }; raw = JSON.parse(raw); }
    if (!raw || typeof raw !== 'object' || JSON.stringify(raw).length > LIM.json) return { spec: null, warnings: ['not an object or too large'] };
    if (typeof raw.id === 'string' && ID.test(raw.id)) out.id = raw.id;
    if (typeof raw.title === 'string') out.title = raw.title.slice(0, 120);
    for (const [k, v] of Object.entries(raw.colors || {})) if (ID.test(k) && typeof v === 'string' && HEX.test(v)) out.colors[k] = v; else warn('color ' + k + ' dropped');
    const ids = {};
    for (const t of (Array.isArray(raw.tools) ? raw.tools : []).slice(0, LIM.tools)) {
      if (!t || !TOOLS[t.type] || typeof t.id !== 'string' || !ID.test(t.id) || ids[t.id]) { warn('tool dropped'); continue; }
      const def = TOOLS[t.type], tool = { id: t.id, type: t.type, at: t.at === 'main' || t.at === 'side' ? t.at : def.at,
        visible: t.visible !== false, props: {} };
      for (const [k, s] of Object.entries(def.props)) tool.props[k] = Array.isArray(s.def) ? s.def.slice() : s.def;
      Object.assign(tool.props, cleanProps(t.type, t.props, out.colors, warn));
      if (t.type === 'matmul') {
        const mat = A => Array.isArray(A) && A.length >= 1 && A.length <= 4 && A.every(r => Array.isArray(r) && r.length === A[0].length && r.length >= 1 && r.length <= 4 && r.every(isNum))
          ? A.map(r => r.map(v => clamp(Math.round(v), -99, 99))) : null;
        tool.A = mat(t.A); tool.B = mat(t.B);
        if (!tool.A || !tool.B || tool.A[0].length !== tool.B.length) { warn('matmul dims bad, tool dropped'); continue; }
        tool.props.step = clamp(tool.props.step, 0, tool.props.mode === 'outer' ? tool.A[0].length : tool.A.length * tool.B[0].length);
      }
      if (t.type === 'readout') {
        tool.from = typeof t.from === 'string' ? t.from : ''; tool.title = typeof t.title === 'string' ? t.title.slice(0, 60) : '';
        tool.lines = (Array.isArray(t.lines) ? t.lines : []).slice(0, 8).filter(l => l && typeof l.q === 'string' && typeof l.label === 'string')
          .map(l => ({ label: l.label.slice(0, 40), q: l.q, tok: out.colors[l.tok] ? l.tok : 'ink' }));
      }
      if (t.type === 'table') {
        tool.from = typeof t.from === 'string' ? t.from : ''; tool.title = typeof t.title === 'string' ? t.title.slice(0, 60) : '';
        tool.rows = isNum(t.rows) ? clamp(Math.round(t.rows), 1, 8) : 2;
        tool.with = cleanProps('landscape', t.with, out.colors, warn);
      }
      if (typeof def.validate === 'function') {
        let ok = false;
        try { ok = def.validate(tool, t, out.colors, warn) !== false; } catch (e) { warn(`tool ${t.type} validate error: ${e.message}`); ok = false; }
        if (!ok) { warn(`tool ${t.type} dropped`); continue; }
      }
      ids[t.id] = tool; out.tools.push(tool);
    }
    for (const s of (Array.isArray(raw.steps) ? raw.steps : []).slice(0, LIM.steps)) {
      if (!s || typeof s !== 'object') { warn('step dropped'); continue; }
      const step = { id: typeof s.id === 'string' && ID.test(s.id) ? s.id : 's' + out.steps.length,
        say: typeof s.say === 'string' ? s.say.slice(0, LIM.say) : '', ops: [] };
      for (const op of (Array.isArray(s.ops) ? s.ops : []).slice(0, LIM.ops)) {
        const tool = op && ids[op.target]; if (!tool) { warn(`op skipped in ${step.id}: unknown target`); continue; }
        const dur = isNum(op.dur) ? clamp(op.dur, 0, 8) : 0.8, ease = op.ease === 'linear' ? 'linear' : 'inout';
        if (op.op === 'show' || op.op === 'hide') step.ops.push({ op: op.op, target: op.target, dur: Math.min(dur, 2) });
        else if (op.op === 'set') {
          const props = cleanProps(tool.type, op.props, out.colors, warn);
          if (Object.keys(props).length) step.ops.push({ op: 'set', target: op.target, props, dur, ease }); else warn(`empty set in ${step.id}`);
        } else warn(`op ${op && op.op} unknown`);
      }
      out.steps.push(step);
    }
    if (!out.tools.length) return { spec: null, warnings: warnings.concat('no valid tools') };
    return { spec: out, warnings };
  } catch (e) { return { spec: null, warnings: ['invalid: ' + e.message] }; }
}
function hash(spec) { // FNV-1a over canonical-ish JSON, for cache keys
  const s = JSON.stringify(spec); let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(16);
}
const fmt = v => {
  if (!isFinite(v)) return '-';
  const a = Math.abs(v);
  if (a === 0 || a < 1e-12) return '0';
  if (a >= 100) return v.toFixed(0);
  if (a >= 10) return v.toFixed(1);
  if (a >= 1) return (Math.round(v * 1000) / 1000).toString();
  return Number(v.toPrecision(3)).toString();
};
const fmtStretch = r => r >= 10 ? String(Math.round(r)) : Number(r.toPrecision(2)).toString();

/* ---------- pure layout + label collision avoidance (shared by node tests and browser SVG) ---------- */
function resolveDims(wideOrDims) {
  if (wideOrDims && typeof wideOrDims === 'object' && isNum(wideOrDims.W) && isNum(wideOrDims.H) && wideOrDims.W > 0 && wideOrDims.H > 0) {
    return { W: Math.round(wideOrDims.W), H: Math.round(wideOrDims.H) };
  }
  return { W: wideOrDims ? 1236 : 760, H: 600 };
}
function estimateTextBox(x, y, textStr, size, anchor = 'middle', bold = false, sub = '') {
  const s = String(textStr || '');
  const subW = sub ? String(sub).length * size * 0.65 * 0.60 : 0;
  const w = Math.max(size * 0.75, s.length * size * (bold ? 0.64 : 0.60) + subW);
  const x1 = anchor === 'start' ? x : anchor === 'end' ? x - w : x - w / 2;
  const extraBot = sub ? size * 0.48 : size * 0.36;
  return { x1, y1: y - size * 0.90, x2: x1 + w, y2: y + extraBot, w, h: size * 0.90 + extraBot };
}
function boxesOverlap(a, b, pad = 4) {
  return !(a.x2 + pad <= b.x1 || b.x2 + pad <= a.x1 || a.y2 + pad <= b.y1 || b.y2 + pad <= a.y1);
}
function clampBoxToPane(x, y, textStr, size, anchor, bold, sub, W, H, margin = 8) {
  const b = estimateTextBox(x, y, textStr, size, anchor, bold, sub);
  let dx = 0, dy = 0;
  if (b.x1 < margin) dx = margin - b.x1;
  else if (b.x2 > W - margin) dx = (W - margin) - b.x2;
  if (b.y1 < margin) dy = margin - b.y1;
  else if (b.y2 > H - margin) dy = (H - margin) - b.y2;
  return { x: x + dx, y: y + dy, anchor, box: { ...b, x1: b.x1 + dx, x2: b.x2 + dx, y1: b.y1 + dy, y2: b.y2 + dy } };
}
function placeLabel(placed, candidates, textStr, size, bold, sub, W, H, opts = {}) {
  const margin = opts.margin ?? 8;
  const pad = opts.pad ?? 5;
  const tries = candidates.slice();
  const base = candidates[0];
  if (!opts.noAutoNudge) {
    for (const dy of [24, -24, 48, -48, 72, -72, 96, -96]) tries.push({ x: base.x, y: base.y + dy, anchor: base.anchor });
    for (const dx of [40, -40, 80, -80]) tries.push({ x: base.x + dx, y: base.y, anchor: base.anchor });
  }
  let best = null;
  for (const c of tries) {
    const fitted = clampBoxToPane(c.x, c.y, textStr, size, c.anchor, bold, sub, W, H, margin);
    if (!placed.some(b => boxesOverlap(fitted.box, b, pad))) {
      placed.push(fitted.box);
      return fitted;
    }
    if (!best) best = fitted;
  }
  if (opts.optional) return null;
  placed.push(best.box);
  return best;
}

function makeLabelPlacer(W, H) {
  const placed = [], labels = [];
  const addLabel = (kind, candidates, textStr, color, size, opts = {}) => {
    const r = placeLabel(placed, candidates, textStr, size, !!opts.bold, opts.sub || '', W, H, opts);
    if (!r) return null;
    const item = { kind, text: textStr, sub: opts.sub || '', x: r.x, y: r.y, anchor: r.anchor, size, color,
      bold: !!opts.bold, opacity: opts.opacity ?? 1, strokeHalo: !!opts.strokeHalo, box: r.box };
    labels.push(item);
    return item;
  };
  return { labels, addLabel };
}

const BASE_LEVELS = [0.03, 0.1, 0.25, 0.55, 1, 2.2, 4.5];
function landscapeLayout(p, wideOrDims = false, colors = DEFAULT_COLORS) {
  const { W, H } = resolveDims(wideOrDims), C = colors || DEFAULT_COLORS;
  const e = M.eff(p), f0 = M.loss(e, e.x0, e.y0), cRef = f0 > 1e-12 ? f0 : 0.5;
  const rx = Math.sqrt(2 * cRef / e.l1), ry = Math.sqrt(2 * cRef / e.l2);
  const N_ = Math.min(60, Math.ceil(p.n || 0)), pts = M.gd(p, Math.max(N_, 1));
  const full = Math.floor(p.n || 0), fr = (p.n || 0) - full;
  const activeCount = (p.n || 0) > 0.001 ? Math.min(pts.length, full + (fr > 0 ? 2 : 1)) : 1;

  // Auto-fit world bounds to include reference contour, start point, and bounded descent steps
  let minX = -rx, maxX = rx, minY = -ry, maxY = ry;
  const capX = 4 * Math.max(rx, 1), capY = 4 * Math.max(ry, 1);
  for (let i = 0; i < activeCount; i++) {
    const [px, py] = pts[i];
    if (Math.abs(px) <= capX && Math.abs(py) <= capY) {
      if (px < minX) minX = px; if (px > maxX) maxX = px;
      if (py < minY) minY = py; if (py > maxY) maxY = py;
    }
  }
  const diverges = p.alpha > 2 / Math.max(e.l1, e.l2);
  const padTop = diverges ? Math.max(36, Math.round(H * 0.11)) : Math.max(20, Math.round(H * 0.065));
  const padBot = Math.max(32, Math.round(H * 0.095));
  const padX = Math.max(36, Math.round(W * 0.065));
  const availW = Math.max(120, W - 2 * padX), availH = Math.max(120, H - padTop - padBot);
  const spanX = Math.max(maxX - minX, 2 * rx, 1e-9), spanY = Math.max(maxY - minY, 2 * ry, 1e-9);
  const padFactor = 1.14, zoom = p.zoom || 1;
  const sIso = Math.min(availW / (spanX * padFactor), availH / (spanY * padFactor)) * zoom;
  const worldCx = (minX + maxX) / 2 + (p.cx || 0), worldCy = (minY + maxY) / 2 + (p.cy || 0);

  let sx = sIso, sy = sIso;
  const MIN_TRIGGER_HALF = 28;
  const maxSx = availW / (spanX * padFactor), maxSy = availH / (spanY * padFactor);
  if (rx * sIso < MIN_TRIGGER_HALF && rx > 1e-12) {
    const targetHalfX = Math.max(72, Math.min(availW * 0.22, Math.max(72, ry * sIso * 0.56)));
    sx = Math.min(maxSx, Math.max(sIso, targetHalfX / rx));
  } else if (ry * sIso < MIN_TRIGGER_HALF && ry > 1e-12) {
    const targetHalfY = Math.max(72, Math.min(availH * 0.28, Math.max(72, rx * sIso * 0.56)));
    sy = Math.min(maxSy, Math.max(sIso, targetHalfY / ry));
  }

  let stretchAxis = null, stretchFactor = 1, stretchNote = null;
  if (sx / sy > 1.05) { stretchAxis = 'x'; stretchFactor = sx / sy; }
  else if (sy / sx > 1.05) { stretchAxis = 'y'; stretchFactor = sy / sx; }
  if (stretchAxis) stretchNote = `not to scale: ${stretchAxis} axis stretched ${fmtStretch(stretchFactor)} times`;

  const cxPx = W / 2, cyPx = padTop + availH / 2;
  const X = x => cxPx + (x - worldCx) * sx, Y = y => cyPx - (y - worldCy) * sy;

  // Ensure every drawn contour stays visible (>= 22 SVG units)
  const MIN_CONTOUR_PX = 22, minHalfPx = Math.min(rx * sx, ry * sy);
  const lvMin = minHalfPx > 0 ? Math.pow((MIN_CONTOUR_PX / 2) / minHalfPx, 2) : 0.03;
  let levels = BASE_LEVELS;
  if (lvMin > 0.03) {
    const inner = [];
    const lo = Math.min(0.75, lvMin * 1.02), hi = 0.75;
    if (lo < 0.68) {
      const cnt = lo < 0.2 ? 4 : lo < 0.4 ? 3 : 2;
      for (let i = 0; i < cnt; i++) inner.push(lo * Math.pow(hi / lo, cnt === 1 ? 0 : i / (cnt - 1)));
    } else inner.push(lo);
    levels = [...inner, 1, 2.2, 4.5];
  }
  const contours = levels.map(lv => {
    const c = cRef * lv, crx = Math.sqrt(2 * c / e.l1) * sx, cry = Math.sqrt(2 * c / e.l2) * sy;
    return { lv, c, rxPx: crx, ryPx: cry, widthPx: crx * 2, heightPx: cry * 2, major: lv === 1 };
  });

  const ox = X(0), oy = Y(0), xTipL = X(-rx), xTipR = X(rx), yTipT = Y(ry), yTipB = Y(-ry);
  const { labels, addLabel } = makeLabelPlacer(W, H);

  const fWarn = Math.round(clamp(H * 0.048, 16, 22));
  const fScale = Math.round(clamp(H * 0.040, 14, 17));
  const fLam = Math.round(clamp(H * 0.056, 18, 24));
  const fAxisSub = Math.round(clamp(H * 0.040, 14, 17));
  const fPerp = Math.round(clamp(H * 0.044, 15, 18));
  const fStep = Math.round(clamp(H * 0.039, 14, 16));

  if (diverges) {
    addLabel('warn', [{ x: W / 2, y: Math.max(20, Math.round(padTop * 0.65)), anchor: 'middle' }],
      'alpha > 2/λmax : the steep direction diverges', C.lmax, fWarn, { bold: true });
  }
  if (stretchNote) {
    addLabel('scale', [{ x: W / 2, y: H - Math.max(10, Math.round(padBot * 0.34)), anchor: 'middle' }],
      stretchNote, C.kappa, fScale, { bold: true });
  }

  const showAxes = (p.axes || 0) > 0.01;
  if (showAxes) {
    const op = p.axes;
    const hwStr = 'half-width ∝ 1/√λ = ' + fmt(rx);
    const hhStr = 'half-height ' + fmt(ry);
    addLabel('lmax', [
      { x: xTipR + 10, y: oy - 12, anchor: 'start' },
      { x: xTipR - 8, y: oy - 14, anchor: 'end' },
      { x: xTipL - 10, y: oy - 12, anchor: 'end' }
    ], 'λ', C.lmax, fLam, { bold: true, sub: 'max', opacity: op });
    const hwBox = estimateTextBox(xTipR + 12, oy + 22, hwStr, fAxisSub, 'start', false);
    const hwCands = hwBox.x2 <= W - 10
      ? [{ x: Math.max(xTipR + 12, ox + 18), y: oy + 22, anchor: 'start' }, { x: xTipL - 12, y: oy + 22, anchor: 'end' }]
      : [{ x: Math.min(xTipR - 8, W - 12), y: oy + 24, anchor: 'end' }, { x: ox + 16, y: oy + 24, anchor: 'start' }];
    addLabel('half_width', hwCands, hwStr, C.lmax, fAxisSub, { opacity: op });

    addLabel('lmin', [
      { x: ox + 12, y: Math.max(padTop + 18, yTipT - 6), anchor: 'start' },
      { x: ox - 12, y: Math.max(padTop + 18, yTipT - 6), anchor: 'end' },
      { x: ox + 12, y: yTipT + 24, anchor: 'start' }
    ], 'λ', C.lmin, fLam, { bold: true, sub: 'min', opacity: op });
    const hhX = rx * sx <= 120 ? Math.min(ox - 14, xTipL - 12) : ox - 14;
    const hhY = Math.min(oy - 28, (oy + yTipT) / 2);
    addLabel('half_height', [
      { x: hhX, y: hhY, anchor: 'end' },
      { x: ox - 14, y: hhY, anchor: 'end' },
      { x: hhX, y: Math.max(oy + 32, (oy + yTipB) / 2), anchor: 'end' }
    ], hhStr, C.lmin, fAxisSub, { opacity: op });
  }

  const minDim = Math.min(W, H);
  const perpLen = Math.round(clamp(minDim * 0.19, 50, 74));
  const tanLen = Math.round(clamp(minDim * 0.19, 50, 74));
  const perpQ = Math.round(clamp(minDim * 0.048, 14, 18));
  const gradLen = Math.round(clamp(minDim * 0.115, 30, 44));

  let perpData = null;
  if ((p.perp || 0) > 0.01) {
    // When start point sits near an axis or at origin (e.g. kappa=1000), anchor perp on a clear upper-quadrant point on the same cRef contour
    const nearAxis = Math.abs(e.x0) < 0.22 * rx || Math.abs(e.y0) < 0.22 * ry;
    const sxSign = e.x0 < 0 ? -1 : 1, sySign = e.y0 < 0 ? -1 : 1;
    const perpX = nearAxis ? sxSign * rx * Math.cos(0.78) : e.x0;
    const perpY = nearAxis ? sySign * ry * Math.sin(0.78) : e.y0;
    const nx = (e.l1 * perpX) / sx, ny = -(e.l2 * perpY) / sy, L = Math.hypot(nx, ny) || 1;
    const ux = nx / L, uy = ny / L, tx = -uy, ty = ux;
    const px = X(perpX), py = Y(perpY);
    perpData = { px, py, ux, uy, tx, ty, o: p.perp, perpLen, tanLen, q: perpQ, shifted: nearAxis };
    addLabel('perp', [
      { x: px + ux * (perpLen + 8) + (ux >= 0 ? 8 : -8), y: py + uy * (perpLen + 8) - 4, anchor: ux >= 0 ? 'start' : 'end' },
      { x: px + ux * (perpLen + 8) + (ux >= 0 ? -8 : 8), y: py + uy * (perpLen + 8) + 20, anchor: ux >= 0 ? 'end' : 'start' },
      { x: px + tx * (tanLen * 0.7), y: py + ty * (tanLen * 0.7), anchor: 'middle' }
    ], '∇f ⟂ contour', C.grad, fPerp, { bold: true, opacity: p.perp });
  }

  const gradArrows = [];
  if ((p.grad || 0) > 0.01) {
    for (let k = 0; k < 8; k++) {
      const th = Math.PI / 4 * k + 0.55, x = rx * Math.cos(th), y = ry * Math.sin(th);
      const xPx = X(x), yPx = Y(y);
      if (perpData && Math.hypot(xPx - perpData.px, yPx - perpData.py) < Math.max(28, perpLen * 0.5)) continue;
      let gx = (e.l1 * x) / sx, gy = (e.l2 * y) / sy;
      const L = Math.hypot(gx, gy) || 1; gx /= L; gy /= L;
      const endX = xPx + gx * gradLen, endY = yPx - gy * gradLen;
      const aBox = { x1: Math.min(xPx, endX), y1: Math.min(yPx, endY), x2: Math.max(xPx, endX), y2: Math.max(yPx, endY) };
      if (labels.some(lb => (lb.kind === 'lmin' || lb.kind === 'lmax') && boxesOverlap(aBox, lb.box, 2))) continue;
      gradArrows.push({ xPx, yPx, gx, gy });
    }
  }

  const pathPts = [];
  if ((p.n || 0) > 0.001) {
    for (let i = 0; i <= full && i < pts.length; i++) pathPts.push([X(pts[i][0]), Y(pts[i][1])]);
    if (fr > 0 && full + 1 < pts.length) {
      const a = [X(pts[full][0]), Y(pts[full][1])], b = [X(pts[full + 1][0]), Y(pts[full + 1][1])];
      pathPts.push([a[0] + (b[0] - a[0]) * fr, a[1] + (b[1] - a[1]) * fr]);
    }
    let lastL = [-99, -99];
    for (let i = 0; i <= full && i < pts.length; i++) {
      const q = pathPts[i];
      if (i <= 10 && (i === 0 || Math.hypot(q[0] - lastL[0], q[1] - lastL[1]) > 24)) {
        const lbl = addLabel('step_' + i, [
          { x: q[0] + 10, y: q[1] - 10, anchor: 'start' },
          { x: q[0] - 10, y: q[1] - 10, anchor: 'end' },
          { x: q[0] + 10, y: q[1] + 22, anchor: 'start' },
          { x: q[0] - 10, y: q[1] + 22, anchor: 'end' }
        ], String(i), C.ink, fStep, { strokeHalo: true, optional: i > 0, noAutoNudge: i > 0 });
        if (lbl) lastL = q;
      }
    }
  }

  return {
    W, H, e, f0, cRef, rx, ry, sx, sy, cxPx, cyPx, ox, oy, X, Y,
    stretch: { axis: stretchAxis, factor: stretchFactor, note: stretchNote },
    contours,
    axes: { show: showAxes, xPx: [xTipL, xTipR], yPx: [yTipT, yTipB], widthPx: xTipR - xTipL, heightPx: yTipB - yTipT },
    gradArrows, gradLen, perp: perpData,
    path: { active: (p.n || 0) > 0.001, full, fr, pts: pathPts, startPx: [X(e.x0), Y(e.y0)] },
    diverges, labels
  };
}

// Complete each sloping edge of a convex polygon to a right triangle on
// its outside. The remainder of the bounding box is axis-aligned cells.
M.dissection = ({m:[a,b,c,d],outline=[]}) => {
  if (outline.length%2) return null;
  const flat=outline.length?outline:[0,0,1,0,1,1,0,1];
  const shape=[];
  for (let i=0;i<flat.length;i+=2) {
    const x=flat[i], y=flat[i+1];
    shape.push([a*x+b*y,c*x+d*y]);
  }
  const cross=([x,y],[u,v],[r,s])=>(u-x)*(s-y)-(r-x)*(v-y);
  const edges=q=>q.map((p,i)=>[p,q[(i+1)%q.length]]);
  const area=edges(shape).reduce((n,[p,q])=>n+cross([0,0],p,q),0)/2;
  if (Math.abs(area)<1e-8) return null;
  if (area<0) shape.reverse();
  const coords=(q,i)=>[...new Set(q.map(p=>p[i]))].sort((x,y)=>x-y);
  const xs=coords(shape,0), ys=coords(shape,1), groups=[];
  const add=q=>{
    const X=coords(q,0), Y=coords(q,1), x=X[0], y=Y[0], w=X[1]-x, h=Y[1]-y;
    const triangle=q.length===3, points=q.map(([u,v])=>[u-x,v-y]);
    const partner=groups.find(([p,...rest])=>!rest.length && p.w===w && p.h===h && p.points.length===q.length &&
      points.every(([u,v])=>p.points.some(([r,s])=>r+u===w && s+v===h)));
    const piece={x,y,w,h,points,area:w*h/(triangle?2:1)};
    if (partner) partner.push(piece);
    else groups.push([piece]);
  };
  for (const [p,q] of edges(shape)) {
    if (shape.some(r=>r!==p && r!==q && cross(p,q,r)<=0)) return null;
    if (p[0]!==q[0] && p[1]!==q[1]) {
      const corner=[q[0],p[1]];
      add([p,cross(p,q,corner)<0?corner:[p[0],q[1]],q]);
    }
  }
  const filled=[shape,...groups.flat().map(p=>p.points.map(([u,v])=>[p.x+u,p.y+v]))].map(edges);
  for (const [i,x] of xs.slice(1).entries()) for (const [j,y] of ys.slice(1).entries()) {
    const l=xs[i], f=ys[j], center=[(l+x)/2,(f+y)/2];
    if (!filled.some(poly=>poly.every(([p,q])=>cross(p,q,center)>=-1e-9)))
      add([[l,f],[x,f],[x,y],[l,y]]);
  }
  const w=xs.at(-1)-xs[0], h=ys.at(-1)-ys[0];
  const total=Math.abs(area)+groups.flat().reduce((n,p)=>n+p.area,0);
  if (groups.length>4 || Math.abs(total-w*h)>1e-7) return null;
  return {shape,x:xs[0],y:ys[0],w,h,area:Math.abs(area),groups};
};

function gridLayout(p, wideOrDims = false, colors = DEFAULT_COLORS, lesson = false, track) {
  const { W, H } = resolveDims(wideOrDims), C = colors || DEFAULT_COLORS;
  const Mt = M.lerpMat(p.m, p.t);
  const wVec = [Mt[0] * p.v[0] + Mt[1] * p.v[1], Mt[2] * p.v[0] + Mt[3] * p.v[1]];
  const tXs = [Mt[0], Mt[1], Mt[0] + Mt[1]];
  const tYs = [Mt[2], Mt[3], Mt[2] + Mt[3]];
  if ((p.vec || 0) > 0.01) { tXs.push(wVec[0]); tYs.push(wVec[1]); }
  // Keep the camera still throughout a move, including a collapse to a line.
  if (track) for (const {m:[a,b,c,d]} of track) {
    tXs.push(a,b,a+b); tYs.push(c,d,c+d);
  }
  const maxTransX = Math.max(1e-6, ...tXs.map(Math.abs));
  const maxTransY = Math.max(1e-6, ...tYs.map(Math.abs));
  const maxAbsX = Math.max(2.8, 1, maxTransX);
  const maxAbsY = Math.max(2.8, 1, maxTransY);
  const zoom = p.zoom || 1;
  const padX = Math.max(48, Math.round(W * 0.07)), padY = Math.max(38, Math.round(H * 0.11));
  const baseS = Math.min(W, H) / (2 * 3.0 / zoom);
  const fitS = Math.min((W - 2 * padX) / (2 * maxAbsX * 1.18), (H - 2 * padY) / (2 * maxAbsY * 1.18)) * zoom;
  let sx = Math.min(baseS, fitS), sy = sx;
  const axisAligned = Math.abs(Mt[1]) < 1e-6 && Math.abs(Mt[2]) < 1e-6 && Math.abs(Mt[0]) > 1e-9 && Math.abs(Mt[3]) > 1e-9;
  let stretchNote = null;
  if (axisAligned && !track) {
    if (Math.abs(Mt[0]) * sx < 14) {
      sx = Math.min((W - 2 * padX) / (2 * maxTransX * 1.18), 24 / Math.abs(Mt[0]));
      if (sx / sy > 1.05) stretchNote = `not to scale: x axis stretched ${fmtStretch(sx / sy)} times`;
    } else if (Math.abs(Mt[3]) * sy < 14) {
      sy = Math.min((H - 2 * padY) / (2 * maxTransY * 1.18), 24 / Math.abs(Mt[3]));
      if (sy / sx > 1.05) stretchNote = `not to scale: y axis stretched ${fmtStretch(sy / sx)} times`;
    }
  }
  let ox=W/2, oy=H/2;
  if (track) {
    const l=Math.min(0,...tXs), r=Math.max(0,...tXs), b=Math.min(0,...tYs), t=Math.max(0,...tYs);
    sx=sy=Math.min(W*.56/(r-l+1.2),H/Math.max(4.8,t-b+1.6));
    ox=W*.645-(l+r)*sx/2;
    oy=H*.5+(b+t)*sy/2;
  }
  const X = x => ox + x*sx, Y = y => oy - y*sy;
  const T = (x, y) => [X(Mt[0] * x + Mt[1] * y), Y(Mt[2] * x + Mt[3] * y)];
  const d = Mt[0] * Mt[3] - Mt[1] * Mt[2], o = T(0, 0), pi = T(1, 0), pj = T(0, 1), pij = T(1, 1);
  const { labels, addLabel } = makeLabelPlacer(W, H);
  const fScale = Math.round(clamp(H * 0.040, 14, 17));
  const fDet = Math.round(clamp(H * 0.052, 17, 22));
  const fEig = Math.round(clamp(H * 0.044, 15, 19));
  const fBasis = Math.round(clamp(H * 0.044, 15, 19));
  if (stretchNote) addLabel('scale', [{ x: W / 2, y: H - Math.max(10, Math.round(padY * 0.34)), anchor: 'middle' }], stretchNote, C.kappa, fScale, { bold: true });
  // The two basis arrows span a tile even when its numerical readout is off.
  const tileOpacity = Math.max(p.basis || 0, p.det || 0);
  if (!track && (p.det || 0) > 0.01) {
    addLabel('det', [{ x: 22, y: 38, anchor: 'start' }],
      'det = ' + fmt(d), C.ink, fDet, { bold: true, opacity: p.det, strokeHalo: true });
  }
  const eigs = (p.eig || 0) > 0.01 ? M.eig2(p.m) : null;
  if (eigs) {
    const rayPt = (vx, vy, frac = 0.68) => {
      const limX = Math.abs(vx) > 1e-6 ? ((W / 2 - padX) / (Math.abs(vx) * sx)) : 99;
      const limY = Math.abs(vy) > 1e-6 ? ((H / 2 - padY) / (Math.abs(vy) * sy)) : 99;
      const r = Math.min(limX, limY) * frac;
      return [X(vx * r), Y(vy * r)];
    };
    eigs.forEach((q, ix) => {
      const col = ix ? C.lmin : C.lmax;
      const p1 = rayPt(q.v[0], q.v[1], 0.68), p2 = rayPt(-q.v[0], -q.v[1], 0.68);
      const p3 = rayPt(q.v[0], q.v[1], 0.42), p4 = rayPt(-q.v[0], -q.v[1], 0.42);
      const nx = -q.v[1], ny = q.v[0];
      addLabel('eig_' + ix, [
        { x: p1[0] + nx * 18, y: p1[1] - ny * 18, anchor: 'middle' },
        { x: p2[0] + nx * 18, y: p2[1] - ny * 18, anchor: 'middle' },
        { x: p3[0] - nx * 22, y: p3[1] + ny * 22, anchor: 'middle' },
        { x: p4[0] - nx * 22, y: p4[1] + ny * 22, anchor: 'middle' }
      ], 'λ = ' + fmt(q.l), col, fEig, { bold: true, opacity: p.eig, strokeHalo: true });
    });
  }
  const basisPractice = lesson && p.vec > 0.01;
  if (!track && (p.basis || 0) > 0.01) {
    addLabel('i', [
      { x: pi[0] + 16, y: pi[1] + 22, anchor: 'start' },
      { x: pi[0] - 12, y: pi[1] + 22, anchor: 'end' },
      { x: pi[0] + 16, y: pi[1] - 12, anchor: 'start' }
    ], (basisPractice ? 'b₁' : 'î') + ' = (' + fmt(Mt[0]) + ', ' + fmt(Mt[2]) + ')', C.i, fBasis, { bold: true, opacity: p.basis, strokeHalo: true });
    addLabel('j', [
      { x: pj[0] + 14, y: pj[1] - 10, anchor: 'start' },
      { x: pj[0] - 14, y: pj[1] - 10, anchor: 'end' },
      { x: pj[0] + 14, y: pj[1] + 22, anchor: 'start' }
    ], (basisPractice ? 'b₂' : 'ĵ') + ' = (' + fmt(Mt[1]) + ', ' + fmt(Mt[3]) + ')', C.j, fBasis, { bold: true, opacity: p.basis, strokeHalo: true });
  }
  if (basisPractice) {
    const x = X(wVec[0]), y = Y(wVec[1]);
    addLabel('image', [
      { x: x + 14, y: y + 22, anchor: 'start' },
      { x: x - 14, y: y + 22, anchor: 'end' }
    ], 'A b₂', C.kappa, fBasis, { bold: true, opacity: p.vec, strokeHalo: true });
  }
  return { W, H, Mt, wVec, sx, sy, X, Y, T, d, o, pi, pj, pij, eigs, stretchNote, labels, tileOpacity };
}

function matmulLayout(tool, p, wideOrDims = false) {
  const { W, H } = resolveDims(wideOrDims);
  const A = tool.A, B = tool.B, m = A.length, k = A[0].length, n = B[0].length;
  const totalCols = k + n + n, maxRows = Math.max(m, k);
  const fHead = Math.round(clamp(H * 0.06, 18, 28));
  const fSub = Math.round(clamp(H * 0.042, 14, 19));
  const fExpr = Math.round(clamp(H * 0.062, 18, 28));
  const headPad = fHead + 18, footH = fExpr + fSub + 34;
  const padX = Math.max(20, Math.round(W * 0.04));
  const padTop = Math.max(14, Math.round(H * 0.045)), padBot = Math.max(12, Math.round(H * 0.035));
  const minGap = clamp(Math.round(W * 0.055), 36, 72);
  const availW = Math.max(120, W - 2 * padX - 2 * minGap);
  const availH = Math.max(80, H - padTop - padBot - headPad - footH);
  const cs = clamp(Math.floor(Math.min(availW / Math.max(totalCols, 1), availH / Math.max(maxRows, 1))), 28, 96);
  const extraW = Math.max(0, W - 2 * padX - totalCols * cs - 2 * minGap);
  const opGap = Math.round(clamp(minGap + extraW * 0.22, minGap, 110));
  const totalW = totalCols * cs + 2 * opGap;
  const xStart = Math.round((W - totalW) / 2);
  const ox = [xStart, xStart + k * cs + opGap, xStart + k * cs + opGap + n * cs + opGap];
  const blockH = headPad + maxRows * cs + footH;
  const oyTop = Math.round(padTop + Math.max(0, (H - padTop - padBot - blockH) / 2) + headPad);
  const midY = oyTop + (maxRows * cs) / 2;
  const oyA = Math.round(midY - (m * cs) / 2);
  const oyB = Math.round(midY - (k * cs) / 2);
  const oyC = oyA;
  const fNum = Math.round(clamp(cs * 0.36, 15, 28));
  const fOp = Math.round(clamp(cs * 0.45, 20, 36));
  const ty = oyTop + maxRows * cs + Math.round(clamp(H * 0.08, 34, 58));
  return { W, H, m, k, n, cs, opGap, ox, oyTop, oyA, oyB, oyC, midY, fHead, fNum, fOp, fExpr, fSub, ty };
}
const cloneProps = p => { const o = {}; for (const k in p) o[k] = Array.isArray(p[k]) ? p[k].slice() : p[k]; return o; };
const PLUGINS = {};
function registerTool(name, def) {
  try {
    if (typeof name !== 'string' || !ID.test(name) || BUILTIN_TOOLS.has(name) || !def || typeof def !== 'object') return false;
    const props = {};
    if (def.props && typeof def.props === 'object') {
      for (const [k, s] of Object.entries(def.props)) {
        if (s && typeof s === 'object' && ['num', 'int', 'nums', 'enum', 'bool', 'str', 'tokens', 'beat'].includes(s.t)) props[k] = s;
      }
    }
    TOOLS[name] = {
      at: def.at === 'side' ? 'side' : 'main',
      props,
      fields: Array.isArray(def.fields) ? def.fields.slice() : [],
      validate: typeof def.validate === 'function' ? def.validate : null,
      quantities: typeof def.quantities === 'function' ? def.quantities : null
    };
    if (def.math && typeof def.math === 'object') Object.assign(M, def.math);
    PLUGINS[name] = def;
    return true;
  } catch (_) { return false; }
}
const api = { validate, hash, M, TOOLS, LIM, DEFAULT_COLORS, cleanProps, registerTool, schema: { N, I, V, E, S, B, TK },
  isNum, clamp, ID, HEX, safeTex, fmt, resolveDims, landscapeLayout, gridLayout, matmulLayout, boxesOverlap, estimateTextBox, timeScale: 1 };
if (typeof module !== 'undefined' && module.exports) { module.exports = api; }
if (typeof document === 'undefined') { root.MT = api; return; }

/* ================= browser rendering ================= */
const NS = 'http://www.w3.org/2000/svg';
function hostDims(host, tool) {
  const cs = typeof getComputedStyle === 'function' ? getComputedStyle(host) : null;
  const px = cs ? (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0) : 12;
  const py = cs ? (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0) : 12;
  const w = Math.floor((host.clientWidth || 0) - px);
  const h = Math.floor((host.clientHeight || 0) - py);
  if (w >= 120 && h >= 120) return { W: w, H: h };
  return { W: tool.wide ? 1236 : 760, H: 600 };
}
function h(tag, attrs, parent, text) {
  const e = document.createElementNS(NS, tag);
  for (const k in attrs || {}) e.setAttribute(k, attrs[k]);
  if (text != null) e.textContent = text;
  if (parent) parent.appendChild(e);
  return e;
}
const arrowDefs = (svg, colors) => { const d = h('defs', {}, svg); for (const k of Object.keys(colors)) {
  const m = h('marker', { id: 'ah_' + k, viewBox: '0 0 10 10', refX: 8, refY: 5, markerWidth: 6, markerHeight: 6, orient: 'auto-start-reverse' }, d);
  h('path', { d: 'M0 0L10 5L0 10z', fill: colors[k] || '#fff' }, m); } return d; };
function arrow(p, x1, y1, x2, y2, col, key, w = 3, op = 1) {
  return h('line', { x1, y1, x2, y2, stroke: col, 'stroke-width': w, 'stroke-linecap': 'round', opacity: op, 'marker-end': `url(#ah_${key})` }, p);
}
function text(p, x, y, s, col, size = 18, anchor = 'middle', extra = {}) {
  return h('text', { x, y, fill: col, 'font-size': Math.max(size, root.MT?.minText || 0), 'text-anchor': anchor, 'font-family': 'Inter, system-ui, sans-serif', ...extra }, p, s);
}
function lam(p, x, y, sub, col, size = 22, anchor = 'middle') { // lambda with subscript
  const t = text(p, x, y, 'λ', col, size, anchor, { 'font-weight': 600 });
  h('tspan', { 'font-size': size * 0.65, dy: size * 0.25 }, t, sub); return t;
}
function drawLabels(parent, labels) {
  for (const lb of labels) {
    const extra = { opacity: lb.opacity };
    if (lb.bold) extra['font-weight'] = 700;
    if (lb.strokeHalo) { extra['paint-order'] = 'stroke'; extra.stroke = '#0b0f19'; extra['stroke-width'] = 3.5; }
    extra['data-label'] = lb.kind;
    if (lb.sub) {
      const t = lam(parent, lb.x, lb.y, lb.sub, lb.color, lb.size, lb.anchor);
      for (const k in extra) t.setAttribute(k, extra[k]);
    } else {
      text(parent, lb.x, lb.y, lb.text, lb.color, lb.size, lb.anchor, extra);
    }
  }
}
api.svg = { NS, h, arrowDefs, arrow, text, lam, fmt };

// Lesson overlays share the exact SVG coordinates used by the renderer.
function lessonPoints(svg, tool, points) {
  if (!tool.lesson) return;
  svg.mtLessonPoints = points;
  svg.dispatchEvent(new Event('mt-lesson-render'));
}

const BUILD = {};
function drawCuts(g,p,C,W,H) {
  const box=M.dissection(p);
  if (!box) return;
  const {shape,x,y,w,h:height,groups}=box, row=(H-140)/groups.length;
  const scale=Math.min(W*.45/w,(H-158)/height);
  const X=u=>W*.27+(u-x-w/2)*scale, Y=v=>H*.49-(v-y-height/2)*scale;
  const polygon=(points,color,opacity)=>h('polygon',{points:points.map(pt=>pt.join(',')).join(' '),
    stroke:color,'stroke-width':2,fill:color,'fill-opacity':opacity},g);
  const label=(u,v,s,col=C.ink)=>text(g,u,v,s,col,30,'middle',{'font-weight':600});
  polygon(shape.map(([u,v])=>[X(u),Y(v)]),C.lmin,.45);
  h('rect',{x:X(x),y:Y(y+height),width:w*scale,height:height*scale,fill:'none',stroke:C.ink,'stroke-dasharray':'6 6'},g);
  label(W*.27,43,fmt(w)+' × '+fmt(height)+' = '+fmt(w*height));
  let sum=fmt(w*height);
  groups.forEach((parts,i)=>{
    const t=clamp(p.cut-i,0,1), col=[C.kappa,C.j,C.grad,C.area][i], cy=65+row*(i+.5);
    const {w,h:height,points}=parts[0], pair=points.length===3, count=pair?1:parts.length;
    const size=Math.min(scale,(row-18)/height,(W*.19-10)/(w*count));
    parts.forEach(({x,y,points},j)=>{
      const cx=W*.646+(pair?0:j-(count-1)/2)*(size*w+10);
      polygon(points.map(([u,v])=>[M.mix(X(x+u),cx+(u-w/2)*size,t),M.mix(Y(y+v),cy-(v-height/2)*size,t)]),col,.17+.5*t);
    });
    const amount=parts.reduce((n,q)=>n+q.area,0);
    if (t>.01) label(W*.86,cy+10,parts.map(q=>fmt(q.area)).join(' + ')+' = '+fmt(amount),col);
    if (t>=1) sum+=' − '+fmt(amount);
  });
  if (p.cut>=groups.length) sum+=' = '+fmt(box.area);
  label(W*.5,H-20,sum);
}

BUILD.grid = (host, tool, C) => {
  if (tool.track) C={...C,i:C.lmin,area:'#4cd6c6'};
  const svg = h('svg', { preserveAspectRatio: 'xMidYMid meet', viewBox: `0 0 ${tool.wide ? 1236 : 760} 600` }, host); arrowDefs(svg, C);
  const cid = 'clip_grid_' + tool.id, clipRect = h('rect', { x: 0, y: 0, width: tool.wide ? 1236 : 760, height: 600 });
  h('clipPath', { id: cid }, h('defs', {}, svg)).appendChild(clipRect);
  const g = h('g', { 'clip-path': `url(#${cid})` }, svg);
  return p => {
    g.textContent = '';
    const dims = hostDims(host, tool);
    svg.setAttribute('viewBox', `0 0 ${dims.W} ${dims.H}`);
    clipRect.setAttribute('width', dims.W); clipRect.setAttribute('height', dims.H);
    if (tool.track && p.cut>=0) return drawCuts(g,p,C,dims.W,dims.H);
    const lay = gridLayout(p, dims, C, tool.lesson, tool.track), { W, H, Mt, sx, sy, X, Y, T, d, o, pi, pj, pij, eigs, labels } = lay;
    if (tool.track) {
      clipRect.setAttribute('x',W*.31);
      clipRect.setAttribute('width',W*.69);
    }
    const wx = W / (2 * Math.max(sx, 1e-6)) + 2, wy = H / (2 * Math.max(sy, 1e-6)) + 2;
    let rTrans = Math.max(wx, wy);
    if (!tool.track && Math.abs(d) > 1e-4) {
      const inv0 = Mt[3] / d, inv1 = -Mt[1] / d, inv2 = -Mt[2] / d, inv3 = Mt[0] / d;
      for (const cx of [-wx, wx]) for (const cy of [-wy, wy]) {
        rTrans = Math.max(rTrans, Math.abs(inv0 * cx + inv1 * cy), Math.abs(inv2 * cx + inv3 * cy));
      }
    }
    const R = tool.track ? 20 : clamp(Math.ceil(rTrans) + 2, 14, 80), step = tool.track ? 1 : Math.max(1, Math.ceil(R / 16));
    for (let k = -R; k <= R; k += step) { // faint original grid, then transformed grid
      h('line', { x1: X(k), y1: Y(-R), x2: X(k), y2: Y(R), stroke: '#ffffff', 'stroke-opacity': k ? 0.07 : 0.2 }, g);
      h('line', { x1: X(-R), y1: Y(k), x2: X(R), y2: Y(k), stroke: '#ffffff', 'stroke-opacity': k ? 0.07 : 0.2 }, g);
    }
    for (let k = -R; k <= R; k += step) {
      const a = T(k, -R), b = T(k, R), c = T(-R, k), dd = T(R, k), col = k || tool.track ? C.contour : C.ink;
      const opacity=tool.track ? .34*Math.min(1,Math.abs(d)*2) : k ? .55 : 1;
      h('line', { x1: a[0], y1: a[1], x2: b[0], y2: b[1], stroke: col, 'stroke-opacity': opacity, 'stroke-width': k ? 1.2 : 2 }, g);
      h('line', { x1: c[0], y1: c[1], x2: dd[0], y2: dd[1], stroke: col, 'stroke-opacity': opacity, 'stroke-width': k ? 1.2 : 2 }, g);
    }
    if (tool.track) {
      // The paper deforms against fixed axes. The matrix uses the same
      // column colours as the arrows and the same unrounded coordinates.
      svg.querySelector('.values')?.remove();
      const panel=h('g',{class:'values'},svg);
      for (const [x1,y1,x2,y2] of [[0,Y(0),W,Y(0)],[X(0),0,X(0),H]])
        h('line',{x1,y1,x2,y2,stroke:C.muted,'stroke-width':2},g);
      for (let k=-R;k<=R;k++) if (k && (sx>48 || !(k%2))) {
        if (X(k)>W*.31+22 && X(k)<W-22) text(g,X(k),Y(0)+28,k,C.muted,20,'middle');
        if (Y(k)>14 && Y(k)<H-14) text(g,X(0)-14,Y(k)+7,k,C.muted,20,'end');
      }
      const cx=W*.15, cy=H*.38, col=Math.abs(d)<1e-10?C.kappa:d<0?C.j:C.area;
      for (const side of [-1,1])
        h('path',{d:'M'+(cx+side*125)+' '+(cy-78)+'h'+side*16+'v156h'+(-side*16),stroke:C.ink,fill:'none','stroke-width':3},panel);
      Mt.forEach((v,i)=>text(panel,cx+(i%2?64:-64),cy+(i<2?-23:48),tool.moving?"abcd"[i]:fmt(v),i%2?C.j:C.i,34,'middle',{'font-weight':600}));
      if (p.det>.01 && tool.moving) {
        text(panel,cx,cy+145,'det = ad − bc',C.ink,32,'middle');
      } else if (p.det>.01) {
        const product=[Mt[0]*Mt[3],Mt[1]*Mt[2]];
        const term=v=>v<0?'('+fmt(v)+')':fmt(v);
        text(panel,cx,cy+145,product.map(term).join(' − '),C.ink,28,'middle');
        text(panel,cx,cy+206,'det = '+fmt(d),col,39,'middle',{'font-weight':700});
      }
    }
    if (lay.tileOpacity > 0.01) {
      const color = tool.track && Math.abs(d)<1e-10 ? C.kappa : d >= 0 ? C.area : C.lmax;
      h('polygon', { points: [o, pi, pij, pj].map(q => q.join(',')).join(' '), fill: color, 'fill-opacity': 0.35 * lay.tileOpacity,
        stroke: color, 'stroke-width': 2, 'stroke-opacity': lay.tileOpacity }, g);
    }
    if (eigs) eigs.forEach((q, ix) => {
      const L = Math.max(8, R), a = T(q.v[0] * -L, q.v[1] * -L), b = T(q.v[0] * L, q.v[1] * L), col = ix ? C.lmin : C.lmax;
      h('line', { x1: a[0], y1: a[1], x2: b[0], y2: b[1], stroke: col, 'stroke-width': 2.5, 'stroke-dasharray': '8 6', opacity: p.eig }, g);
    });
    if (p.vec > 0.01) arrow(g, o[0], o[1], X(lay.wVec[0]), Y(lay.wVec[1]), C.kappa, tool.lesson ? 'kappa' : 'ink', 3.5, p.vec);
    if (p.basis > 0.01) {
      arrow(g, o[0], o[1], pi[0], pi[1], C.i, 'i', 4, p.basis); arrow(g, o[0], o[1], pj[0], pj[1], C.j, 'j', 4, p.basis);
    }
    if (tool.track && Math.abs(d)<1e-10)
      h('line',{x1:o[0],y1:o[1],x2:pij[0],y2:pij[1],stroke:C.kappa,'stroke-width':5},g);
    drawLabels(g, labels);
    lessonPoints(svg, tool, { 'basis-x': pi, 'basis-y': pj, 'vector-tip': [X(lay.wVec[0]), Y(lay.wVec[1])],
      origin: o, unit: [sx, sy] });
  };
};

BUILD.landscape = (host, tool, C) => {
  const svg = h('svg', { preserveAspectRatio: 'xMidYMid meet', viewBox: `0 0 ${tool.wide ? 1236 : 760} 600` }, host); arrowDefs(svg, C);
  const cid = 'clip_' + tool.id, clipRect = h('rect', { x: 0, y: 0, width: tool.wide ? 1236 : 760, height: 600 });
  h('clipPath', { id: cid }, h('defs', {}, svg)).appendChild(clipRect);
  const g = h('g', { 'clip-path': `url(#${cid})` }, svg);
  return p => {
    g.textContent = '';
    const dims = hostDims(host, tool);
    svg.setAttribute('viewBox', `0 0 ${dims.W} ${dims.H}`);
    clipRect.setAttribute('width', dims.W); clipRect.setAttribute('height', dims.H);
    const lay = landscapeLayout(p, dims, C);
    const { W, H, ox, oy, contours, axes, gradArrows, gradLen, perp, path, labels } = lay;
    h('line', { x1: 0, y1: oy, x2: W, y2: oy, stroke: '#fff', 'stroke-opacity': 0.15 }, g);
    h('line', { x1: ox, y1: 0, x2: ox, y2: H, stroke: '#fff', 'stroke-opacity': 0.15 }, g);
    contours.forEach(ct => {
      h('ellipse', { cx: ox, cy: oy, rx: ct.rxPx, ry: ct.ryPx, fill: 'none', stroke: C.contour,
        'stroke-width': ct.major ? 2.6 : 1.6, 'stroke-opacity': ct.major ? 1 : 0.55 }, g);
    });
    if (axes.show) {
      h('line', { x1: axes.xPx[0], y1: oy, x2: axes.xPx[1], y2: oy, stroke: C.lmax, 'stroke-width': 4, opacity: p.axes }, g);
      h('line', { x1: ox, y1: axes.yPx[0], x2: ox, y2: axes.yPx[1], stroke: C.lmin, 'stroke-width': 4, opacity: p.axes }, g);
    }
    for (const a of gradArrows) {
      h('circle', { cx: a.xPx, cy: a.yPx, r: 3.5, fill: C.grad, opacity: p.grad }, g);
      arrow(g, a.xPx, a.yPx, a.xPx + a.gx * gradLen, a.yPx - a.gy * gradLen, C.grad, 'grad', 2.8, p.grad);
    }
    if (path.active && path.pts.length) {
      let d = '';
      for (let i = 0; i < path.pts.length; i++) d += (i ? 'L' : 'M') + path.pts[i].join(' ');
      h('path', { d, fill: 'none', stroke: C.path, 'stroke-width': 3.2, 'stroke-linejoin': 'round' }, g);
      const dotCount = Math.min(path.full + 1, path.pts.length);
      for (let i = 0; i < dotCount; i++) {
        const q = path.pts[i];
        h('circle', { cx: q[0], cy: q[1], r: i === 0 ? 7 : 5, fill: C.path, stroke: '#0b0f19', 'stroke-width': 1.5 }, g);
      }
    } else {
      h('circle', { cx: path.startPx[0], cy: path.startPx[1], r: 7, fill: C.path, stroke: '#0b0f19', 'stroke-width': 1.5 }, g);
    }
    if (perp) {
      const { px, py, ux, uy, tx, ty, o, perpLen, tanLen, q, shifted } = perp;
      h('line', { x1: px - tx * tanLen, y1: py - ty * tanLen, x2: px + tx * tanLen, y2: py + ty * tanLen, stroke: C.contour, 'stroke-width': 2.8, 'stroke-dasharray': '6 5', opacity: o }, g);
      h('polyline', { points: `${px + tx * q},${py + ty * q} ${px + tx * q + ux * q},${py + ty * q + uy * q} ${px + ux * q},${py + uy * q}`, fill: 'none', stroke: C.ink, 'stroke-width': 2.5, opacity: o }, g);
      arrow(g, px, py, px + ux * perpLen, py + uy * perpLen, C.grad, 'grad', 4, o);
      if (shifted) h('circle', { cx: px, cy: py, r: 4.5, fill: C.grad, stroke: '#0b0f19', 'stroke-width': 1.5, opacity: o }, g);
    }
    h('circle', { cx: ox, cy: oy, r: 4, fill: C.ink }, g);
    drawLabels(g, labels);
    lessonPoints(svg, tool, { origin: [ox, oy], start: path.startPx, 'next-point': path.pts[1] });
  };
};

BUILD.matmul = (host, tool, C) => {
  const A = tool.A, B = tool.B, m = A.length, k = A[0].length, n = B[0].length, Cm = M.matmul(A, B);
  const svg = h('svg', { preserveAspectRatio: 'xMidYMid meet', viewBox: `0 0 ${tool.wide ? 1236 : 760} 600` }, host);
  const cid = 'clip_mm_' + tool.id, clipRect = h('rect', { x: 0, y: 0, width: tool.wide ? 1236 : 760, height: 600 });
  h('clipPath', { id: cid }, h('defs', {}, svg)).appendChild(clipRect);
  const g = h('g', { 'clip-path': `url(#${cid})` }, svg), kcol = i => C['k' + (i % 4)];
  return p => {
    g.textContent = '';
    const dims = hostDims(host, tool);
    svg.setAttribute('viewBox', `0 0 ${dims.W} ${dims.H}`);
    clipRect.setAttribute('width', dims.W); clipRect.setAttribute('height', dims.H);
    const lay = matmulLayout(tool, p, dims);
    const { W, cs, opGap, ox, oyTop, oyA, oyB, oyC, midY, fHead, fNum, fOp, fExpr, fSub, ty } = lay;
    const outer = p.mode === 'outer', total = outer ? k : m * n, st = clamp(p.step, 0, total), done = Math.floor(st + 1e-9);
    const lessonDot = tool.lesson && !outer, pairColumn = !lessonDot || st > 0;
    const cur = lessonDot ? Math.max(0, done - 1) : (done < total ? done : -1);
    const ci = outer ? -1 : Math.floor(cur / n), cj = outer ? -1 : cur % n;
    const mat = (M_, x0, y0, R, Cn, cellFn) => { for (let i = 0; i < R; i++) for (let j = 0; j < Cn; j++) cellFn(i, j, x0 + j * cs, y0 + i * cs, M_ && M_[i][j]); };
    const rxCell = Math.max(4, Math.round(cs * 0.1));
    const box = (x, y, col, fill, op = 1, w = 3) => h('rect', { x: x + 3, y: y + 3, width: cs - 6, height: cs - 6, rx: rxCell, fill: fill || 'none', 'fill-opacity': fill ? 0.28 : 0, stroke: col, 'stroke-width': w, opacity: op }, g);
    const num = (x, y, v, col, sz = fNum) => text(g, x + cs / 2, y + cs / 2 + sz * 0.35, String(v), col, sz, 'middle', { 'font-weight': 600 });
    mat(A, ox[0], oyA, m, k, (i, j, x, y, v) => { const act = outer ? j === cur : i === ci;
      if (act) box(x, y, outer ? kcol(j) : C.row, outer ? kcol(j) : C.row, 1, 2.5);
      if (!outer && i === ci) box(x, y, kcol(j), null, 1, 3.5); num(x, y, v, C.ink); });
    mat(B, ox[1], oyB, k, n, (i, j, x, y, v) => { const act = outer ? i === cur : pairColumn && j === cj;
      if (act) box(x, y, outer ? kcol(i) : C.col, outer ? kcol(i) : C.col, 1, 2.5);
      if (!outer && pairColumn && j === cj) box(x, y, kcol(i), null, 1, 3.5); num(x, y, v, C.ink); });
    const headY = oyTop - 16;
    text(g, ox[0] + k * cs / 2, headY, 'A', C.row, fHead, 'middle', { 'font-weight': 700 });
    text(g, ox[1] + n * cs / 2, headY, 'B', C.col, fHead, 'middle', { 'font-weight': 700 });
    text(g, ox[2] + n * cs / 2, headY, 'C = A·B', C.ink, fHead, 'middle', { 'font-weight': 700 });
    text(g, ox[0] + k * cs + opGap / 2, midY + fOp * 0.32, '×', C.muted, fOp);
    text(g, ox[1] + n * cs + opGap / 2, midY + fOp * 0.32, '=', C.muted, fOp);
    mat(null, ox[2], oyC, m, n, (i, j, x, y) => {
      let val = null; const idx = i * n + j;
      if (outer) { if (done > 0 || cur >= 0) { val = 0; for (let q = 0; q < Math.min(done, k); q++) val += A[i][q] * B[q][j]; if (done === 0) val = null; } }
      else if (idx < done) val = Cm[i][j];
      const isCur = !outer && pairColumn && idx === cur;
      if (isCur) box(x, y, C.kappa, C.kappa, 1, 3.5); else box(x, y, '#ffffff', null, 0.25, 1.5);
      if (val !== null) num(x, y, val, isCur ? C.kappa : C.ink); else if (isCur) num(x, y, '?', C.kappa);
    });
    const fitTextLine = (el, startSz, minSz = 14) => {
      let sz = startSz;
      if (typeof el.getComputedTextLength === 'function') {
        for (let i = 0; i < 6 && sz > minSz && el.getComputedTextLength() > W - 24; i++) {
          sz = Math.max(minSz, Math.floor(sz * 0.9));
          el.setAttribute('font-size', sz);
        }
      }
    };
    const subY = ty + Math.max(24, Math.round(fExpr * 1.15));
    if (!outer && pairColumn && cur >= 0) { // colour-matched term-by-term dot product
      const t = h('text', { x: W / 2, y: ty, 'text-anchor': 'middle', 'font-size': fExpr, 'font-family': 'Inter, system-ui, sans-serif', 'font-weight': 600, fill: C.ink }, g);
      let tot = 0;
      for (let q = 0; q < k; q++) { tot += A[ci][q] * B[q][cj]; if (q) h('tspan', { fill: C.muted }, t, ' + ');
        h('tspan', { fill: kcol(q) }, t, `${A[ci][q]}·${B[q][cj]}`); }
      if (!lessonDot || done > 0) h('tspan', { fill: C.kappa }, t, ` = ${tot}`);
      fitTextLine(t, fExpr, 14);
      const subEl = text(g, W / 2, subY, `C[${ci + 1},${cj + 1}] = row ${ci + 1} of A · column ${cj + 1} of B`, C.muted, fSub);
      fitTextLine(subEl, fSub, 13);
    } else if (outer) {
      const t = h('text', { x: W / 2, y: ty, 'text-anchor': 'middle', 'font-size': fExpr, 'font-family': 'Inter, system-ui, sans-serif', 'font-weight': 600, fill: C.ink }, g);
      for (let q = 0; q < Math.min(done + (cur >= 0 ? 1 : 0), k); q++) { if (q) h('tspan', { fill: C.muted }, t, ' + ');
        h('tspan', { fill: kcol(q) }, t, `col${q + 1}\u00B7row${q + 1}`); }
      fitTextLine(t, fExpr, 14);
      const subEl = text(g, W / 2, subY, 'C = sum of k outer products; each one is a full m×n matrix', C.muted, fSub);
      fitTextLine(subEl, fSub, 13);
    } else {
      const t = text(g, W / 2, ty, 'C = A·B', C.ink, fExpr, 'middle', { 'font-weight': 600 });
      fitTextLine(t, fExpr, 14);
    }
    const top = [oyA, oyB, oyC];
    const corner = i => [ox[i] + cs / 2, top[i] + cs / 2];
    lessonPoints(svg, tool, { a11: corner(0), b11: corner(1), c11: corner(2) });
  };
};

function splitTexTwoLines(tex) {
  let depth = 0;
  const cands = [];
  for (let i = 0; i < tex.length; i++) {
    const ch = tex[i];
    if (ch === '{') depth++;
    else if (ch === '}') depth = Math.max(0, depth - 1);
    else if (depth === 0) {
      if (tex.startsWith('\\qquad', i)) cands.push({ idx: i, len: 6, keep: '' });
      else if (tex.startsWith('\\quad', i)) cands.push({ idx: i, len: 5, keep: '' });
      else if (ch === ',' && tex[i + 1] === ' ') cands.push({ idx: i, len: 2, keep: ',' });
    }
  }
  if (!cands.length) return null;
  const mid = tex.length / 2;
  cands.sort((a, b) => Math.abs(a.idx - mid) - Math.abs(b.idx - mid));
  const c = cands[0], left = (tex.slice(0, c.idx) + c.keep).trim(), right = tex.slice(c.idx + c.len).trim();
  return left && right ? [left, right] : null;
}

function buildMath(host, tool, C, colors) {
  const box = document.createElement('div'); box.className = 'mt-math'; host.appendChild(box);
  const katexOpts = { throwOnError: false, displayMode: true, trust: false, strict: 'ignore', maxExpand: 200, maxSize: 20 };
  return p => {
    let tex = p.tex.replace(/\\col\{([a-z0-9_]+)\}\{((?:[^{}]|\{[^{}]*\})*)\}/g, (_, id, body) => {
      const lit = !p.emph.length || p.emph.includes(id), hex = (colors[id] || '#ffffff').slice(1);
      return `\\textcolor{#${lit ? hex : '5a6478'}}{${body}}`; });
    if (root.katex) {
      try {
        box.textContent = '';
        box.style.fontSize = '';
        root.katex.render(tex, box, katexOpts);
        const fitWidth = minPx => {
          let cur = parseFloat(getComputedStyle(box).fontSize) || 22;
          for (let i = 0; i < 8 && box.clientWidth > 0 && box.scrollWidth > box.clientWidth + 1 && cur > minPx; i++) {
            cur = Math.max(minPx, cur * 0.9);
            box.style.fontSize = cur + 'px';
          }
        };
        fitWidth(17);
        if (box.clientWidth > 0 && box.scrollWidth > box.clientWidth + 1) {
          const parts = splitTexTwoLines(tex);
          if (parts) {
            box.textContent = '';
            box.style.fontSize = '';
            for (const part of parts) {
              const line = document.createElement('div');
              line.className = 'mt-math-line';
              box.appendChild(line);
              root.katex.render(part, line, katexOpts);
            }
            fitWidth(14);
          } else {
            fitWidth(13);
          }
        }
        return;
      } catch (_) { /* fall through */ }
    }
    box.textContent = p.tex.replace(/\\col\{[a-z0-9_]+\}/g, '');
  };
}
function landProps(spec, id, over) { const t = spec.tools.find(x => x.id === id && x.type === 'landscape'); return t ? { ...t.live, ...(over || {}) } : null; }
const QNAMES = { lmax: 'lmax', lmin: 'lmin', kappa: 'kappa', rate: 'rate', rate_approx: 'rate_approx', alpha: 'alpha', alpha_crit: 'alpha_crit', alpha_opt: 'alpha_opt', alpha_lmax: 'alpha_lmax' };

function mount(el, rawSpec, opts) {
  opts = opts || {};
  const { spec, warnings } = typeof rawSpec === 'object' && rawSpec && rawSpec.__validated ? { spec: rawSpec, warnings: [] } : validate(rawSpec);
  const inst = { warnings: warnings.slice(), spec, index: -1, listeners: [] };
  el.textContent = ''; el.classList.add('mt-root');
  if (!spec) { el.textContent = 'Visual unavailable'; return inst; }
  const C = spec.colors, main = document.createElement('div'), side = document.createElement('div'), cap = document.createElement('div');
  main.className = 'mt-main'; side.className = 'mt-side'; cap.className = 'mt-caption'; el.append(main, side, cap);
  const sideTools = spec.tools.filter(t => t.at === 'side').length; if (!sideTools) { main.style.gridColumn = '1 / span 2'; spec.tools.forEach(t => { t.wide = true; }); }
  const R = {}; // id -> {tool, host, render, cur}
  const tweens = new Set(); const timers = new Set(); let destroyed = false; let resizeObs = null; let resizeRaf = 0;
  for (const t of spec.tools) {
    const host = document.createElement('div'); host.className = 'mt-card mt-' + t.type; host.dataset.tool = t.id; (t.at === 'main' ? main : side).appendChild(host);
    t.lesson = opts.lesson === true;
    if (opts.track) t.track = opts.track;
    t.live = cloneProps(t.props); let render;
    try {
      if (t.type === 'math') render = buildMath(host, t, C, C);
      else if (t.type === 'readout') render = p => { host.textContent = ''; if (t.title) { const hd = document.createElement('div'); hd.className = 'mt-title'; hd.textContent = t.title; host.appendChild(hd); }
        const lp = landProps(spec, t.from);
        if (lp) {
          const q = M.quantities(lp);
          for (const l of t.lines) { const r = document.createElement('div'); r.className = 'mt-row'; const a = document.createElement('span'); a.textContent = l.label; a.style.color = C[l.tok];
            const b = document.createElement('b'); b.textContent = l.q in QNAMES ? fmt(q[QNAMES[l.q]]) : '?'; b.style.color = C[l.tok]; r.append(a, b); host.appendChild(r); }
          if (q.diverges) { const r = document.createElement('div'); r.className = 'mt-row warn'; r.textContent = 'alpha > 2/λmax: diverges'; host.appendChild(r); }
          return;
        }
        const src = spec.tools.find(x => x.id === t.from), td = src && TOOLS[src.type];
        if (!src || !td || !td.quantities) return;
        const q = td.quantities(src, src.live, spec) || {};
        for (const l of t.lines) { const r = document.createElement('div'); r.className = 'mt-row'; const a = document.createElement('span'); a.textContent = l.label; a.style.color = C[l.tok];
          const b = document.createElement('b'); const val = l.q in q ? q[l.q] : undefined;
          b.textContent = typeof val === 'number' ? fmt(val) : (val != null ? String(val) : '?');
          b.style.color = C[l.tok]; r.append(a, b); host.appendChild(r); } };
      else if (t.type === 'table') render = () => { host.textContent = '';
        const lp = landProps(spec, t.from, t.with); if (!lp) return; const pts = M.gd(lp, t.rows), e = M.eff(lp);
        if (t.title) { const hd = document.createElement('div'); hd.className = 'mt-title'; hd.textContent = t.title; host.appendChild(hd); }
        const tb = document.createElement('table'); tb.innerHTML = '<tr><th>k</th><th>x</th><th>y</th><th>f</th></tr>';
        pts.forEach((q, i) => { const r = tb.insertRow(); [i, q[0], q[1], M.loss(e, q[0], q[1])].forEach((v, j) => { const c = r.insertCell(); c.textContent = j ? fmt(v) : v; }); });
        const q = M.quantities(lp); const cp = document.createElement('div'); cp.className = 'mt-note';
        cp.textContent = `κ = ${fmt(q.kappa)}, α = ${fmt(lp.alpha)}, each step: x \u00D7 ${fmt(1 - lp.alpha * e.l1)}, y \u00D7 ${fmt(1 - lp.alpha * e.l2)}`; host.append(tb, cp); };
      else if (BUILD[t.type]) { render = BUILD[t.type](host, t, C); }
      else if (PLUGINS[t.type]) {
        const pg = PLUGINS[t.type];
        if (typeof pg.build === 'function') render = pg.build(host, t, C, api.svg);
        else if (typeof pg.render === 'function') { const st = {}; render = p => pg.render(host, p, t, C, api.svg, st); }
        else render = () => {};
      }
      else render = () => {};
    } catch (err) { inst.warnings.push('build ' + t.id + ': ' + err.message); render = () => {}; }
    const r = { tool: t, host, render, cur: t.live };
    R[t.id] = r; host.style.display = t.visible ? '' : 'none'; host.style.opacity = t.visible ? 1 : 0;
    safeRender(r);
  }
  function safeRender(r) { try { r.render(r.tool.live); } catch (e) { inst.warnings.push('render ' + r.tool.id + ': ' + e.message); } }
  function refreshDependents() { for (const id in R) if (R[id].tool.type === 'readout' || R[id].tool.type === 'table') safeRender(R[id]); }
  inst.resize = () => {
    if (destroyed) return;
    for (const id in R) {
      const r = R[id];
      if (r.host.style.display === 'none') continue;
      if (r.tool.type === 'math' || r.tool.type === 'landscape' || r.tool.type === 'grid' || r.tool.type === 'matmul') safeRender(r);
    }
  };
  let lastSize = '';
  const scheduleResize = () => {
    if (destroyed) return;
    const key = `${el.clientWidth}x${el.clientHeight}`;
    if (key === lastSize) return;
    lastSize = key;
    if (resizeRaf) cancelAnimationFrame(resizeRaf);
    resizeRaf = requestAnimationFrame(() => { resizeRaf = 0; inst.resize(); });
  };
  if (typeof ResizeObserver === 'function') {
    resizeObs = new ResizeObserver(() => scheduleResize());
    resizeObs.observe(el);
  }
  requestAnimationFrame(() => { if (!destroyed) inst.resize(); });
  const ease = (k, e) => e === 'linear' ? k : k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
  let pausedAt, delay=0;
  inst.pause = on => {
    if (on) pausedAt ??= performance.now();
    else if (pausedAt != null) { delay += performance.now()-pausedAt; pausedAt=undefined; }
  };
  function setProps(id, props, dur, e, progress) {
    const r = R[id]; if (!r) return Promise.resolve();
    if (r.render.transition && !Object.keys(props).length) return Promise.resolve();
    // Retained plugins commit once and sample the host's eased tween.
    const frame = r.render.transition?.(r.tool.live, props);
    const ms = frame && dur > 0 && api.timeScale
      ? (root.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 0 : 480)
      : dur * 1000 * api.timeScale;
    const from = frame ? null : {...r.tool.live};
    if (!frame && opts.track) r.latest = from;
    const sch = (TOOLS[r.tool.type] && TOOLS[r.tool.type].props) || {};
    const apply = k => {
      if (frame) return frame(k);
      const L = r.tool.live;
      for (const key in props) L[key] = M.mix(from[key], props[key], k, sch[key]?.t === 'int');
      if (opts.track) r.tool.moving = k < 1;
      progress?.(k);
      safeRender(r); refreshDependents(); };
    if (ms <= 0) { apply(1); return Promise.resolve(); }
    return new Promise(res => {
      const t0 = (pausedAt ?? performance.now()) - delay;
      const tick = now => {
        if (destroyed || (frame ? !frame.active() : opts.track && r.latest !== from)) { tweens.delete(tick); res(); return; }
        if (pausedAt != null) { requestAnimationFrame(tick); return; }
        const k = clamp((now - delay - t0) / ms, 0, 1);
        apply(ease(k, frame ? 'inout' : e));
        if (k < 1) requestAnimationFrame(tick);
        else { tweens.delete(tick); res(); }
      };
      tweens.add(tick); requestAnimationFrame(tick);
    });
  }
  function vis(id, on, dur) { const r = R[id]; if (!r) return Promise.resolve(); const ms = dur * 1000 * api.timeScale;
    r.host.style.transition = `opacity ${ms}ms`; if (on) { r.host.style.display = ''; safeRender(r); requestAnimationFrame(() => { if (!destroyed) r.host.style.opacity = 1; }); if (ms <= 0) r.host.style.opacity = 1; }
    else { r.host.style.opacity = 0; if (ms <= 0) r.host.style.display = 'none'; else { const tm = setTimeout(() => { timers.delete(tm); if (!destroyed && r.host.style.opacity === '0') r.host.style.display = 'none'; }, ms); timers.add(tm); } }
    if (ms <= 0) return Promise.resolve();
    return new Promise(res => { const tm = setTimeout(() => { timers.delete(tm); res(); }, ms); timers.add(tm); }); }
  async function runStep(i, instant) {
    if (destroyed) return;
    const s = spec.steps[i]; if (!s) return;
    cap.textContent = s.say; const jobs = [];
    for (const op of s.ops) { try {
      const dur = instant ? 0 : op.dur;
      if (op.op === 'set') jobs.push(setProps(op.target, op.props, dur, op.ease));
      else jobs.push(vis(op.target, op.op === 'show', dur));
    } catch (e) { inst.warnings.push(`step ${s.id}: ${e.message}`); } }
    await Promise.all(jobs); if (!destroyed && R[Object.keys(R)[0]]) safeRender(R[Object.keys(R)[0]]);
  }
  function reset() { for (const id in R) { const t = R[id].tool; t.live = cloneProps(t.props); R[id].host.style.display = t.visible ? '' : 'none'; R[id].host.style.opacity = t.visible ? 1 : 0; safeRender(R[id]); } refreshDependents(); }
  inst.goto = async function (where, o) { // where: step index or step id (narration anchor); o.instant skips tweens
    let i = typeof where === 'number' ? where : spec.steps.findIndex(s => s.id === where); if (i < 0 || i >= spec.steps.length) return false;
    if (i <= inst.index || i > inst.index + 1) { reset(); for (let k = 0; k < i; k++) await runStep(k, true); } // deterministic seek
    if (destroyed) return false;
    inst.index = i; await runStep(i, o?.instant);
    if (destroyed) return false;
    inst.listeners.forEach(f => f(i, spec.steps[i])); return true; };
  inst.next = o => inst.goto(inst.index + 1, o); inst.prev = o => inst.goto(Math.max(0, inst.index - 1), o);
  inst.set = (id, props, dur, progress) => { const r = R[id]; if (!r) return Promise.resolve(); return setProps(id, cleanProps(r.tool.type, props, C), dur == null ? (r.render.transition ? .48 : 0) : dur, 'inout', progress); };
  inst.on = f => inst.listeners.push(f); inst.state = () => Object.fromEntries(spec.tools.map(t => [t.id, cloneProps(t.live)]));
  inst.destroy = () => { destroyed = true; if (resizeObs) try { resizeObs.disconnect(); } catch {} if (resizeRaf) cancelAnimationFrame(resizeRaf); tweens.clear(); for (const tm of timers) clearTimeout(tm); timers.clear(); };
  inst.R = R; return inst;
}
api.mount = mount; root.MT = api;
})(typeof window !== 'undefined' ? window : globalThis);
