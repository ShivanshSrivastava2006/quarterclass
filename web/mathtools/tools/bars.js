/* bars.js - MathTools plugin: stacked bytes/FLOPs bars per precision or op */
(function (root) {
  'use strict';
  const MT = typeof require === 'function' ? require('../mt.js') : root.MT;
  if (!MT || !MT.registerTool) return;
  const { clamp, isNum, fmt } = MT;
  const { N, E } = MT.schema;

  const DTYPE_BYTES = { fp32: 4, bf16: 2, fp16: 2, fp8: 1, int8: 1, int4: 0.5 };

  function segValue(seg) {
    if (isNum(seg.count) && seg.dtype in DTYPE_BYTES) {
      const div = isNum(seg.scale) && seg.scale > 0 ? seg.scale : 1;
      return clamp((seg.count * DTYPE_BYTES[seg.dtype]) / div, 0, 1e15);
    }
    return isNum(seg.val) ? clamp(seg.val, 0, 1e15) : 0;
  }

  function barsCalc(items, props) {
    const rev = clamp(isNum(props && props.reveal) ? props.reveal : 1, 0, 1);
    const mix = clamp(isNum(props && props.mix) ? props.mix : 0, 0, 1);
    const cols = (items || []).map(it => {
      const segs = (it.segments || []).map((s, idx) => {
        const v0 = segValue(s);
        const alt = it.alt_segments && it.alt_segments[idx];
        const v1 = alt ? segValue(alt) : v0;
        const val = (v0 + (v1 - v0) * mix) * rev;
        return { name: s.name, tok: s.tok, val, full: v0 + (v1 - v0) * mix };
      });
      const total = segs.reduce((a, b) => a + b.val, 0);
      const fullTotal = segs.reduce((a, b) => a + b.full, 0);
      return { label: it.label, segments: segs, total, fullTotal };
    });
    const maxTotal = Math.max(1e-6, ...cols.map(c => c.fullTotal), ...cols.map(c => c.total));
    return { cols, maxTotal, reveal: rev, mix };
  }

  const DEFAULT_ITEMS = [
    { label: 'FP32 Adam', segments: [
      { name: 'Weights', val: 4, tok: 'k0' }, { name: 'Grads', val: 4, tok: 'k1' },
      { name: 'Optimizer (m,v)', val: 8, tok: 'k2' }, { name: 'Activations', val: 6, tok: 'k3' }
    ]},
    { label: 'BF16 Mixed', segments: [
      { name: 'Weights', val: 2, tok: 'k0' }, { name: 'Grads', val: 2, tok: 'k1' },
      { name: 'Optimizer (m,v)', val: 12, tok: 'k2' }, { name: 'Activations', val: 3, tok: 'k3' }
    ]},
    { label: 'ZeRO-3 (8 GPU)', segments: [
      { name: 'Weights', val: 0.25, tok: 'k0' }, { name: 'Grads', val: 0.25, tok: 'k1' },
      { name: 'Optimizer (m,v)', val: 1.5, tok: 'k2' }, { name: 'Activations', val: 3, tok: 'k3' }
    ]}
  ];

  function cleanSegs(arr, colors) {
    if (!Array.isArray(arr)) return [];
    const toks = ['k0', 'k1', 'k2', 'k3', 'area', 'path'];
    return arr.slice(0, 6).filter(s => s && typeof s.name === 'string').map((s, idx) => {
      const out = {
        name: s.name.slice(0, 24),
        tok: typeof s.tok === 'string' && colors[s.tok] ? s.tok : toks[idx % toks.length]
      };
      if (isNum(s.count) && typeof s.dtype === 'string' && s.dtype in DTYPE_BYTES) {
        out.count = clamp(s.count, 0, 1e15);
        out.dtype = s.dtype;
        if (isNum(s.scale) && s.scale > 0) out.scale = s.scale;
      } else {
        out.val = isNum(s.val) ? clamp(s.val, 0, 1e15) : 0;
      }
      return out;
    });
  }

  function validate(tool, raw, colors) {
    const src = Array.isArray(raw.items) && raw.items.length ? raw.items : DEFAULT_ITEMS;
    tool.title = typeof raw.title === 'string' ? raw.title.slice(0, 60) : 'Memory / Compute Breakdown';
    tool.items = src.slice(0, 6).filter(it => it && typeof it.label === 'string').map(it => {
      const segs = cleanSegs(it.segments, colors);
      const out = { label: it.label.slice(0, 22), segments: segs };
      if (Array.isArray(it.alt_segments) && it.alt_segments.length) {
        out.alt_segments = cleanSegs(it.alt_segments, colors);
      }
      return out;
    }).filter(it => it.segments.length > 0);
    return tool.items.length > 0;
  }

  function quantities(tool, props) {
    const r = barsCalc(tool.items, props);
    const out = {};
    r.cols.forEach((c, i) => { out['bar' + i] = c.total; });
    out.total = r.cols.reduce((a, c) => a + c.total, 0);
    if (r.cols[0]) out.first = r.cols[0].total;
    if (r.cols[1]) out.second = r.cols[1].total;
    if (r.cols.length >= 2 && r.cols[1].total > 0) out.ratio = r.cols[0].total / r.cols[1].total;
    return out;
  }

  function build(host, tool, C, svg) {
    const W = tool.wide ? 1236 : 760, H = 600;
    const el = svg.h('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}` }, host);
    const g = svg.h('g', {}, el);

    return props => {
      const r = barsCalc(tool.items, props);
      g.textContent = '';

      svg.text(g, 28, 36, tool.title || 'Stacked Breakdown', C.ink, 20, 'start', { 'font-weight': 700 });
      svg.text(g, W - 28, 36, 'Unit: ' + props.unit, C.muted, 15, 'end');

      // Collect unique legend entries
      const seen = new Map();
      for (const col of r.cols) for (const s of col.segments) if (!seen.has(s.name)) seen.set(s.name, C[s.tok] || C.k0);
      const leg = Array.from(seen.entries());
      let lx = 28;
      leg.forEach(([name, col]) => {
        svg.h('rect', { x: lx, y: 54, width: 13, height: 13, rx: 3, fill: col }, g);
        svg.text(g, lx + 18, 65, name, C.ink, 13, 'start');
        lx += Math.min(220, name.length * 8 + 42);
      });

      const ax = 82, ay = 104, aw = W - 120, ah = 414, ab = ay + ah;
      // Horizontal gridlines
      for (let t = 0; t <= 4; t++) {
        const y = ab - (t / 4) * ah;
        const v = (t / 4) * r.maxTotal;
        svg.h('line', { x1: ax, y1: y, x2: ax + aw, y2: y, stroke: '#ffffff', 'stroke-opacity': t === 0 ? 0.3 : 0.09 }, g);
        svg.text(g, ax - 10, y + 4, fmt(v), C.muted, 12, 'end');
      }

      const m = r.cols.length, slot = aw / m, bw = Math.min(110, slot * 0.56);
      r.cols.forEach((col, i) => {
        const bx = ax + i * slot + (slot - bw) / 2;
        let yTop = ab;
        col.segments.forEach(s => {
          const sh = (s.val / r.maxTotal) * ah;
          if (sh > 0.5) {
            const fill = C[s.tok] || C.k0;
            svg.h('rect', { x: bx, y: yTop - sh, width: bw, height: sh, rx: 2, fill, 'fill-opacity': 0.85, stroke: '#0b0f19', 'stroke-width': 1.2 }, g);
            if (sh >= 22) {
              svg.text(g, bx + bw / 2, yTop - sh / 2 + 5, fmt(s.val), '#0b0f19', 13, 'middle', { 'font-weight': 700 });
            }
          }
          yTop -= sh;
        });
        svg.text(g, bx + bw / 2, yTop - 10, `${fmt(col.total)} ${props.unit}`, C.ink, 15, 'middle', { 'font-weight': 700 });
        svg.text(g, bx + bw / 2, ab + 24, col.label, C.ink, 14, 'middle', { 'font-weight': 600 });
      });
    };
  }

  MT.registerTool('bars', {
    at: 'main',
    props: {
      unit: E('GB', ['GB', 'MB', 'bytes', 'TFLOPs', 'GFLOPs', 'FLOPs']),
      reveal: N(1, 0, 1),
      mix: N(0, 0, 1)
    },
    fields: ['items', 'title'],
    math: { barsCalc, DTYPE_BYTES },
    validate,
    quantities,
    build
  });
})(typeof window !== 'undefined' ? window : globalThis);
