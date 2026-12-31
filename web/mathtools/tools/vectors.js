/* vectors.js - MathTools plugin: basis, span, dot-product projection + residual right angle */
(function (root) {
  'use strict';
  const MT = root.MT || (typeof require === 'function' ? require('../mt.js') : null);
  if (!MT || !MT.registerTool) return;
  const { clamp, isNum, fmt } = MT;
  const { N, V, E } = MT.schema;

  function vectorProj(u, v) {
    const ux = u[0], uy = u[1], vx = v[0], vy = v[1];
    const dot = ux * vx + uy * vy;
    const uu = ux * ux + uy * uy;
    const vv = vx * vx + vy * vy;
    const normU = Math.sqrt(uu), normV = Math.sqrt(vv);
    const alpha = uu > 1e-12 ? dot / uu : 0;
    const proj = [alpha * ux, alpha * uy];
    const res = [vx - proj[0], vy - proj[1]];
    const normProj = Math.hypot(proj[0], proj[1]);
    const normRes = Math.hypot(res[0], res[1]);
    const cos = (normU > 1e-12 && normV > 1e-12) ? clamp(dot / (normU * normV), -1, 1) : 0;
    const angleDeg = Math.acos(cos) * 180 / Math.PI;
    return { dot, alpha, proj, res, normU, normV, normProj, normRes, cos, angleDeg };
  }

  function validate(tool, raw) {
    tool.labels = ['u', 'v'];
    if (Array.isArray(raw.vecs) && raw.vecs.length >= 2) {
      const a = raw.vecs[0], b = raw.vecs[1];
      if (a && isNum(a.x) && isNum(a.y)) {
        tool.props.u = [clamp(a.x, -6, 6), clamp(a.y, -6, 6)];
        if (typeof a.label === 'string' && MT.safeTex(a.label)) tool.labels[0] = a.label.slice(0, 8);
      }
      if (b && isNum(b.x) && isNum(b.y)) {
        tool.props.v = [clamp(b.x, -6, 6), clamp(b.y, -6, 6)];
        if (typeof b.label === 'string' && MT.safeTex(b.label)) tool.labels[1] = b.label.slice(0, 8);
      }
    }
    return true;
  }

  function quantities(tool, props) {
    const base = props.proj_onto === 'v' ? props.v : props.u;
    const vec = props.proj_onto === 'v' ? props.u : props.v;
    const r = vectorProj(base, vec);
    return { dot: r.dot, alpha: r.alpha, norm_proj: r.normProj, norm_res: r.normRes, cos: r.cos, angle_deg: r.angleDeg };
  }

  function build(host, tool, C, svg) {
    const W = tool.wide ? 1236 : 760, H = 600;
    const el = svg.h('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}` }, host);
    svg.arrowDefs(el, C);
    const cid = 'clip_vec_' + tool.id;
    svg.h('clipPath', { id: cid }, svg.h('defs', {}, el)).appendChild(svg.h('rect', { x: 0, y: 0, width: W, height: H }));
    const g = svg.h('g', { 'clip-path': `url(#${cid})` }, el);

    return p => {
      g.textContent = '';
      const s = (Math.min(W, H) / (2 * 4.8)) * p.zoom;
      const X = x => W / 2 + x * s, Y = y => H / 2 - y * s;
      const t = clamp(p.t, 0, 1);
      const u = [p.u[0] * t, p.u[1] * t];
      const v = [p.v[0] * t, p.v[1] * t];
      const ontoV = p.proj_onto === 'v';
      const base = ontoV ? v : u, vec = ontoV ? u : v;
      const lblBase = tool.labels ? tool.labels[ontoV ? 1 : 0] : (ontoV ? 'v' : 'u');
      const lblVec = tool.labels ? tool.labels[ontoV ? 0 : 1] : (ontoV ? 'u' : 'v');

      const cU = C.i || '#7bd88f', cV = C.lmin || '#4dd2ff', cProj = C.proj || C.kappa || '#ffd166', cRes = C.res || C.lmax || '#ff6b6b';
      const cBase = ontoV ? cV : cU, cOther = ontoV ? cU : cV;
      const keyBase = ontoV ? 'lmin' : 'i', keyOther = ontoV ? 'i' : 'lmin';

      // Coordinate grid
      for (let k = -8; k <= 8; k++) {
        svg.h('line', { x1: X(k), y1: 0, x2: X(k), y2: H, stroke: '#ffffff', 'stroke-opacity': k ? 0.06 : 0.24 }, g);
        svg.h('line', { x1: 0, y1: Y(k), x2: W, y2: Y(k), stroke: '#ffffff', 'stroke-opacity': k ? 0.06 : 0.24 }, g);
        if (k !== 0 && Math.abs(k) <= 5) {
          svg.text(g, X(k), Y(0) + 16, String(k), C.muted, 11, 'middle');
          svg.text(g, X(0) - 8, Y(k) + 4, String(k), C.muted, 11, 'end');
        }
      }

      const r = vectorProj(base, vec);
      // Span line along base vector
      if (p.span > 0.01 && r.normU > 1e-4) {
        const ux = base[0] / r.normU, uy = base[1] / r.normU, L = 12;
        svg.h('line', { x1: X(-ux * L), y1: Y(-uy * L), x2: X(ux * L), y2: Y(uy * L),
          stroke: cBase, 'stroke-width': 2, 'stroke-dasharray': '7 6', opacity: 0.45 * p.span }, g);
        svg.text(g, X(-ux * 2.6), Y(-uy * 2.6) - 12, `span(${lblBase})`, cBase, 14, 'middle', { opacity: p.span, 'font-weight': 600 });
      }

      const crossSign = (base[0] * vec[1] - base[1] * vec[0]) >= 0 ? 1 : -1;

      // Projection foot + residual + right-angle mark
      if (p.proj > 0.01 && r.normU > 1e-4) {
        const px = r.proj[0] * p.proj, py = r.proj[1] * p.proj;
        svg.arrow(g, X(0), Y(0), X(px), Y(py), cProj, 'proj', 4, Math.min(1, p.proj * 1.4));
        if (p.proj > 0.2) {
          const op = clamp((p.proj - 0.2) / 0.8, 0, 1);
          svg.h('line', { x1: X(vec[0]), y1: Y(vec[1]), x2: X(px), y2: Y(py),
            stroke: cRes, 'stroke-width': 2.5, 'stroke-dasharray': '6 4', opacity: op }, g);
          // Right-angle square mark at projection foot when residual & projection are non-trivial
          if (r.normRes > 0.08 && r.normProj > 0.08 && p.proj > 0.6) {
            const bux = base[0] / r.normU, buy = base[1] / r.normU;
            const rux = r.res[0] / r.normRes, ruy = r.res[1] / r.normRes;
            const q = 0.24 / Math.max(0.5, p.zoom);
            const fx = px, fy = py;
            const p1 = [X(fx - bux * q * Math.sign(r.alpha || 1)), Y(fy - buy * q * Math.sign(r.alpha || 1))];
            const p2 = [X(fx - bux * q * Math.sign(r.alpha || 1) + rux * q), Y(fy - buy * q * Math.sign(r.alpha || 1) + ruy * q)];
            const p3 = [X(fx + rux * q), Y(fy + ruy * q)];
            svg.h('polyline', { points: `${p1.join(',')} ${p2.join(',')} ${p3.join(',')}`, fill: 'none', stroke: C.ink, 'stroke-width': 2, opacity: op }, g);
          }
          svg.text(g, X((vec[0] + px) / 2) - 10, Y((vec[1] + py) / 2), 'r ⊥ ' + lblBase, cRes, 14, 'end', {
            opacity: op, 'font-weight': 600, 'paint-order': 'stroke', stroke: '#0b0f19', 'stroke-width': 4
          });
        }
        svg.text(g, X(px), Y(py) + (crossSign > 0 ? 34 : -22), tool.moving ? "proj" : `proj = ${fmt(r.alpha)}·${lblBase}`, cProj, 14, 'middle', {
          'font-weight': 700, 'paint-order': 'stroke', stroke: '#0b0f19', 'stroke-width': 4
        });
      }

      // Draw basis/target vectors
      if (Math.hypot(base[0], base[1]) > 0.02) {
        svg.arrow(g, X(0), Y(0), X(base[0]), Y(base[1]), cBase, keyBase, 4, 1);
        svg.text(g, X(base[0]) + 12, Y(base[1]) + (crossSign > 0 ? 14 : -14), tool.moving ? lblBase : `${lblBase} = (${fmt(base[0])}, ${fmt(base[1])})`, cBase, 15, 'start', { 'font-weight': 700, 'paint-order': 'stroke', stroke: '#0b0f19', 'stroke-width': 4 });
      }
      if (Math.hypot(vec[0], vec[1]) > 0.02) {
        svg.arrow(g, X(0), Y(0), X(vec[0]), Y(vec[1]), cOther, keyOther, 4, 1);
        svg.text(g, X(vec[0]) + 10, Y(vec[1]) + (crossSign > 0 ? -12 : 18), tool.moving ? lblVec : `${lblVec} = (${fmt(vec[0])}, ${fmt(vec[1])})`, cOther, 15, 'start', { 'font-weight': 700, 'paint-order': 'stroke', stroke: '#0b0f19', 'stroke-width': 4 });
      }

      if (tool.moving) return;
      // Info banner top-left
      svg.h('rect', { x: 16, y: 14, width: 320, height: 54, rx: 8, fill: '#0b0f19', 'fill-opacity': 0.85, stroke: '#2c3950' }, g);
      svg.text(g, 28, 36, `${lblBase} · ${lblVec} = ${fmt(r.dot)}    θ = ${fmt(r.angleDeg)}°`, C.ink, 15, 'start', { 'font-weight': 700 });
      svg.text(g, 28, 56, `||proj|| = ${fmt(r.normProj)}    ||res|| = ${fmt(r.normRes)}`, cProj, 14, 'start');
    };
  }

  MT.registerTool('vectors', {
    at: 'main',
    props: {
      u: V([3.2, 1.2], -6, 6, 2),
      v: V([1.6, 3.0], -6, 6, 2),
      t: N(1, 0, 1),
      proj: N(1, 0, 1),
      span: N(1, 0, 1),
      proj_onto: E('u', ['u', 'v']),
      zoom: N(1, 0.4, 3)
    },
    fields: ['vecs'],
    math: { vectorProj },
    validate,
    quantities,
    build
  });
})(typeof window !== 'undefined' ? window : globalThis);
