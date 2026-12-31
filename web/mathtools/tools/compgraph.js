/* compgraph.js - MathTools plugin: small DAG forward values + backward chain-rule gradients */
(function (root) {
  'use strict';
  const MT = typeof require === 'function' ? require('../mt.js') : root.MT;
  if (!MT || !MT.registerTool) return;
  const { clamp, isNum, fmt } = MT;
  const { N, E } = MT.schema;

  const OPS = new Set(['input', 'add', 'sub', 'mul', 'square', 'exp', 'relu', 'sigmoid', 'neg']);

  const DEFAULT_GRAPH = {
    nodes: [
      { id: 'x', op: 'input', label: 'x', val: 2 },
      { id: 'w', op: 'input', label: 'w', val: -3 },
      { id: 'b', op: 'input', label: 'b', val: 8 },
      { id: 'xw', op: 'mul', label: 'x·w' },
      { id: 'z', op: 'add', label: 'x·w+b' },
      { id: 'a', op: 'sigmoid', label: 'σ(z)' }
    ],
    edges: [['x', 'xw'], ['w', 'xw'], ['xw', 'z'], ['b', 'z'], ['z', 'a']]
  };

  function topoOrder(nodes, edges) {
    const byId = new Map(nodes.map(n => [n.id, n]));
    const parents = new Map(nodes.map(n => [n.id, []]));
    const children = new Map(nodes.map(n => [n.id, []]));
    const indeg = new Map(nodes.map(n => [n.id, 0]));
    const validEdges = [];
    for (const [u, v] of edges) {
      if (!byId.has(u) || !byId.has(v) || u === v) continue;
      parents.get(v).push(u);
      children.get(u).push(v);
      indeg.set(v, indeg.get(v) + 1);
      validEdges.push([u, v]);
    }
    const q = [];
    for (const n of nodes) if (indeg.get(n.id) === 0) q.push(n.id);
    const order = [];
    while (q.length) {
      const id = q.shift();
      order.push(id);
      for (const c of children.get(id)) {
        indeg.set(c, indeg.get(c) - 1);
        if (indeg.get(c) === 0) q.push(c);
      }
    }
    if (order.length !== nodes.length) return null; // cycle detected
    return { order, parents, children, validEdges, byId };
  }

  function evalOp(op, args, fallbackVal) {
    const a = args[0] !== undefined ? args[0] : 0;
    const b = args[1] !== undefined ? args[1] : 0;
    switch (op) {
      case 'input': return isNum(fallbackVal) ? fallbackVal : 0;
      case 'add': return args.reduce((s, v) => s + v, 0);
      case 'sub': return a - b;
      case 'mul': return args.reduce((p, v) => p * v, 1);
      case 'square': return a * a;
      case 'exp': return Math.exp(clamp(a, -15, 15));
      case 'relu': return a > 0 ? a : 0;
      case 'sigmoid': return 1 / (1 + Math.exp(clamp(-a, -30, 30)));
      case 'neg': return -a;
      default: return 0;
    }
  }

  function localDerivs(op, args, outVal) {
    const a = args[0] !== undefined ? args[0] : 0;
    const b = args[1] !== undefined ? args[1] : 0;
    switch (op) {
      case 'add': return args.map(() => 1);
      case 'sub': return [1, -1];
      case 'mul': return args.map((_, idx) => args.reduce((p, v, j) => (j === idx ? p : p * v), 1));
      case 'square': return [2 * a];
      case 'exp': return [outVal];
      case 'relu': return [a > 0 ? 1 : 0];
      case 'sigmoid': return [outVal * (1 - outVal)];
      case 'neg': return [-1];
      default: return args.map(() => 0);
    }
  }

  function compgraphEval(nodes, edges, overrides) {
    const topo = topoOrder(nodes, edges);
    if (!topo) return null;
    const { order, parents, validEdges, byId } = topo;
    const vals = {}, grads = {}, layers = {};
    let inputIdx = 0;
    const ov = overrides || [];

    for (const id of order) {
      const nd = byId.get(id), ps = parents.get(id);
      layers[id] = ps.length ? Math.max(...ps.map(p => layers[p])) + 1 : 0;
      const args = ps.map(p => vals[p]);
      let v;
      if (nd.op === 'input') {
        v = isNum(ov[inputIdx]) ? ov[inputIdx] : nd.val;
        inputIdx++;
      } else {
        v = evalOp(nd.op, args, nd.val);
      }
      vals[id] = v;
      grads[id] = 0;
    }

    const outId = order[order.length - 1];
    if (outId) grads[outId] = 1;
    const edgeInfo = [];
    for (let k = order.length - 1; k >= 0; k--) {
      const id = order[k], nd = byId.get(id), ps = parents.get(id);
      if (!ps.length) continue;
      const args = ps.map(p => vals[p]);
      const ld = localDerivs(nd.op, args, vals[id]);
      ps.forEach((p, idx) => {
        const contrib = grads[id] * ld[idx];
        grads[p] += contrib;
        edgeInfo.push({ from: p, to: id, local: ld[idx], upstream: grads[id], contrib });
      });
    }
    return { order, layers, vals, grads, edgeInfo, validEdges, byId };
  }

  function validate(tool, raw) {
    const srcNodes = Array.isArray(raw.nodes) && raw.nodes.length ? raw.nodes : DEFAULT_GRAPH.nodes;
    const srcEdges = Array.isArray(raw.edges) ? raw.edges : (raw.nodes ? [] : DEFAULT_GRAPH.edges);
    const seen = new Set();
    const nodes = [];
    for (const nd of srcNodes.slice(0, 10)) {
      if (!nd || typeof nd.id !== 'string' || !MT.ID.test(nd.id) || seen.has(nd.id)) continue;
      if (!OPS.has(nd.op)) continue;
      seen.add(nd.id);
      nodes.push({
        id: nd.id,
        op: nd.op,
        label: typeof nd.label === 'string' && MT.safeTex(nd.label) ? nd.label.slice(0, 14) : nd.id,
        val: isNum(nd.val) ? clamp(nd.val, -20, 20) : 1
      });
    }
    if (!nodes.length) return false;
    const edges = srcEdges.slice(0, 20).filter(e => Array.isArray(e) && e.length === 2 && seen.has(e[0]) && seen.has(e[1]));
    const ev = compgraphEval(nodes, edges);
    if (!ev) return false;
    tool.nodes = nodes;
    tool.edges = ev.validEdges;
    tool.inputsCount = nodes.filter(n => n.op === 'input').length;
    // Set default x0/x1/x2 from node values unless explicitly overridden in props
    const inputs = nodes.filter(n => n.op === 'input');
    if (inputs[0] && !(raw.props && isNum(raw.props.x0))) tool.props.x0 = inputs[0].val;
    if (inputs[1] && !(raw.props && isNum(raw.props.x1))) tool.props.x1 = inputs[1].val;
    if (inputs[2] && !(raw.props && isNum(raw.props.x2))) tool.props.x2 = inputs[2].val;
    return true;
  }

  function quantities(tool, p) {
    const ev = compgraphEval(tool.nodes, tool.edges, [p.x0, p.x1, p.x2]);
    if (!ev) return {};
    const out = {};
    const outId = ev.order[ev.order.length - 1];
    out.out = ev.vals[outId];
    ev.order.forEach(id => {
      out['v_' + id] = ev.vals[id];
      out['g_' + id] = ev.grads[id];
    });
    return out;
  }

  function build(host, tool, C, svg) {
    const W = tool.wide ? 1236 : 760, H = 600;
    const el = svg.h('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}` }, host);
    svg.arrowDefs(el, C);
    const g = svg.h('g', {}, el);

    return props => {
      const ev = compgraphEval(tool.nodes, tool.edges, [props.x0, props.x1, props.x2]);
      if (!ev) return;
      g.textContent = '';

      const n = ev.order.length;
      const maxLayer = Math.max(1, ...Object.values(ev.layers));
      const byLayer = Array.from({ length: maxLayer + 1 }, () => []);
      ev.order.forEach(id => byLayer[ev.layers[id]].push(id));

      const pos = {};
      const padX = 86, padY = 96, usableW = W - padX * 2, usableH = H - padY - 110;
      byLayer.forEach((ids, li) => {
        const x = padX + (maxLayer === 0 ? usableW / 2 : (li / maxLayer) * usableW);
        ids.forEach((id, ri) => {
          const y = padY + ((ri + 0.5) / ids.length) * usableH;
          pos[id] = [x, y];
        });
      });

      const step = clamp(Math.round(props.step), 0, n * 2);
      const fwdDone = props.phase === 'backward' ? n : Math.min(n, step);
      const bwdDone = props.phase === 'forward' ? 0 : (props.phase === 'backward' ? Math.min(n, step) : Math.max(0, step - n));

      const cFwd = C.fwd || C.lmin || '#4dd2ff', cBwd = C.bwd || C.lmax || '#ff6b6b', cAct = C.kappa || '#ffd166';
      svg.text(g, 28, 34, `Computation Graph  (${props.phase}, step ${step}/${props.phase === 'both' ? n * 2 : n})`, C.ink, 18, 'start', { 'font-weight': 700 });
      svg.text(g, W - 28, 34, 'Forward →  |  ← Backward (chain rule)', C.muted, 14, 'end');

      const boxW = Math.min(118, Math.max(84, (usableW / (maxLayer + 1)) * 0.66)), boxH = 66;
      const fwdSet = new Set(ev.order.slice(0, fwdDone));
      const bwdOrder = ev.order.slice().reverse();
      const bwdSet = new Set(bwdOrder.slice(0, bwdDone));
      const activeBwdId = bwdDone > 0 && bwdDone <= n ? bwdOrder[bwdDone - 1] : null;

      // Edges: forward arrows, plus backward gradient arrows (curved for multi-layer skip edges)
      ev.validEdges.forEach(([u, v]) => {
        const [x1, y1] = pos[u], [x2, y2] = pos[v];
        const sx = x1 + boxW / 2 + 2, ex = x2 - boxW / 2 - 4;
        const litFwd = fwdSet.has(u) && fwdSet.has(v);
        const skip = ev.layers[v] - ev.layers[u] > 1;
        const bend = skip ? 72 : 0;
        if (skip) {
          const cx = (sx + ex) / 2, cy = Math.max(y1, y2) + bend;
          svg.h('path', { d: `M ${sx} ${y1 - 6} Q ${cx} ${cy - 8} ${ex} ${y2 - 6}`, fill: 'none',
            stroke: litFwd ? cFwd : '#4c5b75', 'stroke-width': litFwd ? 2.6 : 1.6, opacity: litFwd ? 0.9 : 0.45,
            'marker-end': `url(#ah_${litFwd ? 'fwd' : 'muted'})` }, g);
        } else {
          svg.arrow(g, sx, y1 - 8, ex, y2 - 8, litFwd ? cFwd : '#4c5b75', litFwd ? 'fwd' : 'muted', litFwd ? 2.6 : 1.6, litFwd ? 0.9 : 0.45);
        }

        if (bwdSet.has(v)) {
          const info = ev.edgeInfo.find(e => e.from === u && e.to === v);
          const isCur = activeBwdId === v;
          const col = isCur ? cAct : cBwd;
          if (skip) {
            const cx = (sx + ex) / 2, cy = Math.max(y1, y2) + bend + 16;
            svg.h('path', { d: `M ${ex} ${y2 + 10} Q ${cx} ${cy} ${sx} ${y1 + 10}`, fill: 'none',
              stroke: col, 'stroke-width': isCur ? 3 : 2, opacity: 0.95,
              'marker-end': `url(#ah_${isCur ? 'kappa' : 'bwd'})` }, g);
            if (info) {
              svg.text(g, cx, (y1 + y2) / 2 + bend * 0.56, `×${fmt(info.local)}`, col, 12, 'middle', { 'font-weight': 700, 'paint-order': 'stroke', stroke: '#0b0f19', 'stroke-width': 4 });
            }
          } else {
            svg.arrow(g, ex, y2 + 10, sx, y1 + 10, col, isCur ? 'kappa' : 'bwd', isCur ? 3 : 2, 0.95);
            if (info) {
              const mx = (sx + ex) / 2, my = (y1 + y2) / 2 + 28;
              svg.text(g, mx, my, `×${fmt(info.local)}`, col, 12, 'middle', { 'font-weight': 700, 'paint-order': 'stroke', stroke: '#0b0f19', 'stroke-width': 4 });
            }
          }
        }
      });

      // Nodes
      ev.order.forEach(id => {
        const nd = ev.byId.get(id), [cx, cy] = pos[id];
        const hasFwd = fwdSet.has(id), hasBwd = bwdSet.has(id), isCur = activeBwdId === id;
        const stroke = isCur ? cAct : hasBwd ? cBwd : hasFwd ? cFwd : '#394861';
        svg.h('rect', { x: cx - boxW / 2, y: cy - boxH / 2, width: boxW, height: boxH, rx: 10,
          fill: '#131b2b', stroke, 'stroke-width': isCur ? 3 : 1.8 }, g);
        svg.text(g, cx, cy - 13, nd.label, C.ink, 14, 'middle', { 'font-weight': 700 });
        if (hasFwd) svg.text(g, cx, cy + 6, `v=${fmt(ev.vals[id])}`, cFwd, 13, 'middle', { 'font-weight': 600 });
        if (hasBwd) svg.text(g, cx, cy + 23, `∂=${fmt(ev.grads[id])}`, isCur ? cAct : cBwd, 13, 'middle', { 'font-weight': 700 });
      });

      // Chain-rule spotlight banner at bottom
      const footY = H - 54;
      svg.h('rect', { x: 28, y: footY, width: W - 56, height: 38, rx: 8, fill: '#0f1523', stroke: '#2c3950' }, g);
      if (activeBwdId) {
        const incoming = ev.edgeInfo.filter(e => e.to === activeBwdId);
        const outgoing = ev.edgeInfo.filter(e => e.from === activeBwdId);
        const outId = ev.order[n - 1];
        const msg = incoming.length
          ? `Chain rule at ${activeBwdId} (∂L/∂${activeBwdId}=${fmt(ev.grads[activeBwdId])}): ` +
            incoming.map(e => `to ${e.from} += ${fmt(e.upstream)}×${fmt(e.local)} = ${fmt(e.contrib)}`).join('  |  ')
          : activeBwdId === outId
            ? `Seed output gradient: ∂L/∂${activeBwdId} = 1`
            : `Input ${activeBwdId} gradient: ` + outgoing.map(e => `${fmt(e.upstream)}×${fmt(e.local)}`).join(' + ') + ` = ${fmt(ev.grads[activeBwdId])}`;
        svg.text(g, W / 2, footY + 24, msg, cAct, 14, 'middle', { 'font-weight': 600 });
      } else {
        const outId = ev.order[n - 1];
        svg.text(g, W / 2, footY + 24,
          fwdDone >= n ? `Forward complete: output ${outId} = ${fmt(ev.vals[outId])}. Step further for backprop.` : 'Step through topological order: forward values (blue), then backward gradients (red).',
          C.muted, 14, 'middle');
      }
    };
  }

  MT.registerTool('compgraph', {
    at: 'main',
    props: {
      phase: E('both', ['forward', 'backward', 'both']),
      step: N(12, 0, 20),
      x0: N(2, -10, 10),
      x1: N(-3, -10, 10),
      x2: N(8, -10, 10)
    },
    fields: ['nodes', 'edges'],
    math: { compgraphEval },
    validate,
    quantities,
    build
  });
})(typeof window !== 'undefined' ? window : globalThis);
