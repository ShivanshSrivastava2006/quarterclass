/* roofline.js - MathTools plugin: log-log roofline (bandwidth slope + compute ceiling) */
(function (root) {
  'use strict';
  const MT = typeof require === 'function' ? require('../mt.js') : root.MT;
  if (!MT || !MT.registerTool) return;
  const { clamp, isNum, fmt } = MT;
  const { N } = MT.schema;

  function kernelAI(k, batch) {
    const b = clamp(isNum(batch) ? batch : 1, 1, 512);
    if (!k.scalable) return k.ai;
    const d = isNum(k.d_model) && k.d_model > 0 ? k.d_model : 0;
    return d ? (k.ai * b) / (1 + (k.ai * b) / d) : k.ai * b;
  }

  function rooflineCalc(peakFlops, bw, kernels, batch) {
    const peak = clamp(isNum(peakFlops) ? peakFlops : 312, 1, 10000);
    const bandwidth = clamp(isNum(bw) ? bw : 2.0, 0.05, 500);
    const ridge = peak / bandwidth;
    const pts = (kernels || []).map(k => {
      const ai = clamp(kernelAI(k, batch), 0.1, 4096);
      const roof = Math.min(peak, bandwidth * ai);
      const perf = isNum(k.achieved) ? Math.min(roof, clamp(k.achieved, 0.01, peak)) : roof * (isNum(k.eff) ? clamp(k.eff, 0.05, 1) : 0.85);
      return { name: k.name, ai, roof, perf, bound: ai < ridge ? 'memory' : 'compute', tok: k.tok, util: perf / roof };
    });
    return { peak, bw: bandwidth, ridge, pts };
  }

  const DEFAULT_KERNELS = [
    { name: 'Decode Attn (B=1)', ai: 1.0, eff: 0.78, tok: 'bw', scalable: true, d_model: 128 },
    { name: 'LayerNorm / Softmax', ai: 2.5, eff: 0.7, tok: 'kappa', scalable: false },
    { name: 'FFN Matmul (Prefill)', ai: 450, eff: 0.88, tok: 'comp', scalable: false }
  ];

  function validate(tool, raw, colors) {
    const src = Array.isArray(raw.kernels) && raw.kernels.length ? raw.kernels : DEFAULT_KERNELS;
    const toks = ['bw', 'comp', 'kappa', 'grad', 'area', 'k0'];
    tool.title = typeof raw.title === 'string' ? raw.title.slice(0, 60) : 'Roofline Model (Log-Log)';
    tool.kernels = src.slice(0, 8).filter(k => k && typeof k.name === 'string' && isNum(k.ai)).map((k, idx) => ({
      name: k.name.slice(0, 26),
      ai: clamp(k.ai, 0.1, 4096),
      eff: isNum(k.eff) ? clamp(k.eff, 0.05, 1) : 0.85,
      achieved: isNum(k.achieved) ? clamp(k.achieved, 0.01, 10000) : undefined,
      scalable: !!k.scalable,
      d_model: isNum(k.d_model) ? clamp(k.d_model, 1, 8192) : 0,
      tok: typeof k.tok === 'string' && colors[k.tok] ? k.tok : toks[idx % toks.length]
    }));
    return tool.kernels.length > 0;
  }

  function quantities(tool, props) {
    const r = rooflineCalc(props.peak_flops, props.bw, tool.kernels, props.batch);
    const out = { peak_flops: r.peak, bw: r.bw, ridge_ai: r.ridge, batch: props.batch };
    if (r.pts[0]) { out.k0_ai = r.pts[0].ai; out.k0_perf = r.pts[0].perf; out.k0_roof = r.pts[0].roof; out.k0_util = r.pts[0].util; }
    return out;
  }

  function build(host, tool, C, svg) {
    const W = tool.wide ? 1236 : 760, H = 600;
    const el = svg.h('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}` }, host);
    const g = svg.h('g', {}, el);

    return props => {
      const r = rooflineCalc(props.peak_flops, props.bw, tool.kernels, props.batch);
      g.textContent = '';
      const cBW = C.bw || C.lmin || '#4dd2ff', cComp = C.comp || C.lmax || '#ff6b6b', cRidge = C.kappa || '#ffd166';

      svg.text(g, 28, 34, tool.title, C.ink, 19, 'start', { 'font-weight': 700 });
      svg.text(g, W - 28, 34, `Peak ${fmt(r.peak)} TF/s  |  BW ${fmt(r.bw)} TB/s  |  Ridge ${fmt(r.ridge)} FLOP/B`, C.muted, 14, 'end');

      const ax = 86, ay = 64, aw = W - 126, ah = 456, ab = ay + ah;
      const xMin = 0.25, xMax = 2048;
      const yMin = 0.5, yMax = Math.max(1024, r.peak * 2.4);
      const lx0 = Math.log10(xMin), lx1 = Math.log10(xMax);
      const ly0 = Math.log10(yMin), ly1 = Math.log10(yMax);
      const X = x => ax + ((Math.log10(clamp(x, xMin, xMax)) - lx0) / (lx1 - lx0)) * aw;
      const Y = y => ab - ((Math.log10(clamp(y, yMin, yMax)) - ly0) / (ly1 - ly0)) * ah;

      // Grid lines (powers of 2 for AI, powers of 10 or 4 for FLOP/s)
      [0.5, 1, 2, 4, 8, 16, 32, 64, 128, 256, 512, 1024].forEach(xv => {
        const px = X(xv);
        svg.h('line', { x1: px, y1: ay, x2: px, y2: ab, stroke: '#ffffff', 'stroke-opacity': 0.08 }, g);
        svg.text(g, px, ab + 20, String(xv), C.muted, 11, 'middle');
      });
      [1, 4, 16, 64, 256, 1024, 4096].filter(yv => yv <= yMax).forEach(yv => {
        const py = Y(yv);
        svg.h('line', { x1: ax, y1: py, x2: ax + aw, y2: py, stroke: '#ffffff', 'stroke-opacity': 0.08 }, g);
        svg.text(g, ax - 10, py + 4, String(yv), C.muted, 11, 'end');
      });

      svg.h('line', { x1: ax, y1: ab, x2: ax + aw, y2: ab, stroke: '#ffffff', 'stroke-opacity': 0.3 }, g);
      svg.h('line', { x1: ax, y1: ay, x2: ax, y2: ab, stroke: '#ffffff', 'stroke-opacity': 0.3 }, g);
      svg.text(g, ax + aw / 2, ab + 44, 'Arithmetic Intensity (FLOPs / byte)  [log scale]', C.muted, 14, 'middle');
      svg.text(g, 24, ay + ah / 2, 'Performance (TFLOP/s)', C.muted, 14, 'middle', { transform: `rotate(-90 24 ${ay + ah / 2})` });

      // Shaded bound regions under roofline
      const xr = clamp(r.ridge, xMin, xMax);
      const yAtMin = Math.min(r.peak, r.bw * xMin);
      const yAtRidge = Math.min(r.peak, r.bw * xr);
      if (xr > xMin) {
        const polyMem = `${X(xMin)},${ab} ${X(xMin)},${Y(yAtMin)} ${X(xr)},${Y(yAtRidge)} ${X(xr)},${ab}`;
        svg.h('polygon', { points: polyMem, fill: cBW, 'fill-opacity': 0.07 }, g);
      }
      if (xr < xMax) {
        const polyComp = `${X(xr)},${ab} ${X(xr)},${Y(r.peak)} ${X(xMax)},${Y(r.peak)} ${X(xMax)},${ab}`;
        svg.h('polygon', { points: polyComp, fill: cComp, 'fill-opacity': 0.07 }, g);
      }

      // Ridge vertical dashed marker
      if (props.show_ridge > 0.01) {
        const rx = X(xr);
        svg.h('line', { x1: rx, y1: ay + 16, x2: rx, y2: ab, stroke: cRidge, 'stroke-width': 1.8, 'stroke-dasharray': '6 5', opacity: props.show_ridge }, g);
        svg.text(g, rx, ay + 12, `Ridge AI* = ${fmt(r.ridge)}`, cRidge, 13, 'middle', { 'font-weight': 700, opacity: props.show_ridge });
      }

      // Roofline segments
      svg.h('line', { x1: X(xMin), y1: Y(yAtMin), x2: X(xr), y2: Y(yAtRidge), stroke: cBW, 'stroke-width': 4, 'stroke-linecap': 'round' }, g);
      svg.h('line', { x1: X(xr), y1: Y(r.peak), x2: X(xMax), y2: Y(r.peak), stroke: cComp, 'stroke-width': 4, 'stroke-linecap': 'round' }, g);

      svg.text(g, X(Math.sqrt(xMin * xr)) - 12, Y(Math.sqrt(Math.max(yMin, yAtMin) * yAtRidge)) - 16, `BW Slope (${fmt(r.bw)} TB/s)`, cBW, 13, 'end', { 'font-weight': 600 });
      svg.text(g, X(Math.sqrt(xr * xMax)), Y(r.peak) - 18, `Compute Ceiling (${fmt(r.peak)} TF/s)`, cComp, 13, 'middle', { 'font-weight': 600 });

      // Kernel dots
      r.pts.forEach((pt, idx) => {
        const px = X(pt.ai), py = Y(pt.perf), pyRoof = Y(pt.roof), col = C[pt.tok] || cBW;
        if (py > pyRoof + 3) {
          svg.h('line', { x1: px, y1: py, x2: px, y2: pyRoof, stroke: col, 'stroke-width': 1.5, 'stroke-dasharray': '3 3', opacity: 0.7 }, g);
        }
        svg.h('circle', { cx: px, cy: py, r: 7.5, fill: col, stroke: '#0b0f19', 'stroke-width': 2 }, g);
        const anchor = px > ax + aw * 0.56 ? 'end' : 'start';
        const dx = anchor === 'end' ? -12 : 12;
        const dy = py < ay + ah * 0.35 ? 20 : (idx % 2 === 0 ? -10 : 18);
        svg.text(g, px + dx, py + dy, `${pt.name} (${fmt(pt.ai)} F/B, ${fmt(pt.perf)} TF/s)`, col, 13, anchor, {
          'font-weight': 600, 'paint-order': 'stroke', stroke: '#0b0f19', 'stroke-width': 4
        });
      });
    };
  }

  MT.registerTool('roofline', {
    at: 'main',
    props: {
      peak_flops: N(312, 1, 10000),
      bw: N(2.0, 0.05, 500),
      batch: N(1, 1, 512),
      show_ridge: N(1, 0, 1)
    },
    fields: ['kernels', 'title'],
    math: { rooflineCalc, kernelAI },
    validate,
    quantities,
    build
  });
})(typeof window !== 'undefined' ? window : globalThis);
