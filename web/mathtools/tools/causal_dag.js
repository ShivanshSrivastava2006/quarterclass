/* causal_dag.js - MathTools plugin: Causal DAGs, Pearl Bayes-Ball d-separation, confounders, colliders & do(X) */
(function (root) {
  'use strict';
  const MT = root.MT || (typeof require === 'function' ? require('../mt.js') : null);
  if (!MT || !MT.registerTool) return;
  const { isNum } = MT;
  const { E, S, B } = MT.schema;

  const PRESETS = {
    confounder: {
      title: 'Confounder (Fork / Backdoor)',
      src: 'X',
      dst: 'Y',
      nodes: [
        { id: 'Z', label: 'Z', sub: 'Confounder', fx: 0.50, fy: 0.19, unobserved: false },
        { id: 'X', label: 'X', sub: 'Treatment', fx: 0.20, fy: 0.74, unobserved: false },
        { id: 'Y', label: 'Y', sub: 'Outcome', fx: 0.80, fy: 0.74, unobserved: false }
      ],
      edges: [['Z', 'X'], ['Z', 'Y'], ['X', 'Y']]
    },
    mediator: {
      title: 'Mediator (Causal Chain)',
      src: 'X',
      dst: 'Y',
      nodes: [
        { id: 'X', label: 'X', sub: 'Treatment', fx: 0.16, fy: 0.52, unobserved: false },
        { id: 'M', label: 'M', sub: 'Mediator', fx: 0.50, fy: 0.52, unobserved: false },
        { id: 'Y', label: 'Y', sub: 'Outcome', fx: 0.84, fy: 0.52, unobserved: false }
      ],
      edges: [['X', 'M'], ['M', 'Y']]
    },
    collider: {
      title: 'Collider (Berkson Bias)',
      src: 'X',
      dst: 'Y',
      nodes: [
        { id: 'X', label: 'X', sub: 'Cause 1', fx: 0.20, fy: 0.24, unobserved: false },
        { id: 'Y', label: 'Y', sub: 'Cause 2', fx: 0.80, fy: 0.24, unobserved: false },
        { id: 'Z', label: 'Z', sub: 'Collider', fx: 0.50, fy: 0.76, unobserved: false }
      ],
      edges: [['X', 'Z'], ['Y', 'Z']]
    },
    iv: {
      title: 'Instrumental Variable (IV)',
      src: 'X',
      dst: 'Y',
      nodes: [
        { id: 'I', label: 'I', sub: 'Instrument', fx: 0.14, fy: 0.68, unobserved: false },
        { id: 'X', label: 'X', sub: 'Treatment', fx: 0.44, fy: 0.68, unobserved: false },
        { id: 'Y', label: 'Y', sub: 'Outcome', fx: 0.84, fy: 0.68, unobserved: false },
        { id: 'U', label: 'U', sub: 'Unobserved', fx: 0.64, fy: 0.20, unobserved: true }
      ],
      edges: [['I', 'X'], ['X', 'Y'], ['U', 'X'], ['U', 'Y']]
    },
    frontdoor: {
      title: 'Front-Door Adjustment',
      src: 'X',
      dst: 'Y',
      nodes: [
        { id: 'U', label: 'U', sub: 'Unobserved', fx: 0.50, fy: 0.19, unobserved: true },
        { id: 'X', label: 'X', sub: 'Treatment', fx: 0.16, fy: 0.72, unobserved: false },
        { id: 'M', label: 'M', sub: 'Mediator', fx: 0.50, fy: 0.72, unobserved: false },
        { id: 'Y', label: 'Y', sub: 'Outcome', fx: 0.84, fy: 0.72, unobserved: false }
      ],
      edges: [['U', 'X'], ['U', 'Y'], ['X', 'M'], ['M', 'Y']]
    }
  };
  const PRESET_NAMES = Object.keys(PRESETS);

  function parseConditioned(raw, validIds) {
    let arr = [];
    if (Array.isArray(raw)) {
      arr = raw.map(s => String(s || '').trim());
    } else if (typeof raw === 'string' && raw.trim()) {
      arr = raw.split(/[,\s]+/).map(s => s.trim()).filter(Boolean);
    }
    const out = [];
    for (const id of arr) {
      const match = validIds.find(v => v.toLowerCase() === id.toLowerCase());
      if (match && !out.includes(match)) out.push(match);
      if (out.length >= 3) break;
    }
    return out;
  }

  function parseIntervene(raw, validIds) {
    if (typeof raw !== 'string' || !raw.trim()) return '';
    const clean = raw.trim().replace(/^do\(([^)]+)\)$/i, '$1').trim();
    return validIds.find(v => v.toLowerCase() === clean.toLowerCase()) || '';
  }

  // Exact Shachter/Pearl Bayes-Ball d-separation algorithm
  function bayesBallReachable(nodeIds, activeEdges, src, condSet) {
    const parents = new Map(nodeIds.map(id => [id, []]));
    const children = new Map(nodeIds.map(id => [id, []]));
    for (const [u, v] of activeEdges) {
      if (parents.has(v) && children.has(u)) {
        parents.get(v).push(u);
        children.get(u).push(v);
      }
    }

    // Ancestors of Z (including Z itself)
    const ancZ = new Set(condSet);
    const aq = [...condSet];
    while (aq.length) {
      const cur = aq.shift();
      for (const p of (parents.get(cur) || [])) {
        if (!ancZ.has(p)) {
          ancZ.add(p);
          aq.push(p);
        }
      }
    }

    // BFS over (node, dir) where dir is 'up' (from child) or 'down' (from parent).
    // Starting from [src, 'up'] matches Shachter (1998): if src is unconditioned,
    // it expands both parents ('up') and children ('down'); if src is conditioned,
    // no ball leaves src (src is trivially d-separated from dst given src).
    const visited = new Set();
    const reachable = new Set();
    const q = [[src, 'up']];
    while (q.length) {
      const [node, dir] = q.shift();
      const key = node + ':' + dir;
      if (visited.has(key)) continue;
      visited.add(key);
      if (node !== src && !condSet.has(node)) reachable.add(node);

      if (dir === 'up' && !condSet.has(node)) {
        for (const p of (parents.get(node) || [])) q.push([p, 'up']);
        for (const c of (children.get(node) || [])) q.push([c, 'down']);
      } else if (dir === 'down') {
        if (!condSet.has(node)) {
          for (const c of (children.get(node) || [])) q.push([c, 'down']);
        }
        if (ancZ.has(node)) {
          for (const p of (parents.get(node) || [])) q.push([p, 'up']);
        }
      }
    }
    return { reachable, ancZ, parents, children };
  }

  function causalDagEval(presetName, conditionedRaw, interveneRaw) {
    const key = PRESETS[presetName] ? presetName : 'confounder';
    const preset = PRESETS[key];
    const nodeIds = preset.nodes.map(n => n.id);
    const condList = parseConditioned(conditionedRaw, nodeIds);
    const condSet = new Set(condList);
    const intervene = parseIntervene(interveneRaw, nodeIds);

    const edges = preset.edges.map(([u, v]) => ({
      u, v,
      cut: Boolean(intervene && v === intervene)
    }));
    const activeEdges = edges.filter(e => !e.cut).map(e => [e.u, e.v]);

    const { reachable, ancZ } = bayesBallReachable(nodeIds, activeEdges, preset.src, condSet);
    const dSeparated = !reachable.has(preset.dst);

    // Enumerate all simple undirected paths between src and dst in the mutated graph
    const adj = new Map(nodeIds.map(id => [id, []]));
    for (const [u, v] of activeEdges) {
      adj.get(u).push({ next: v, dir: '->' });
      adj.get(v).push({ next: u, dir: '<-' });
    }
    const paths = [];
    function dfs(cur, trail, dirs, seen) {
      if (cur === preset.dst) {
        paths.push({ nodes: trail.slice(), dirs: dirs.slice() });
        return;
      }
      for (const step of (adj.get(cur) || [])) {
        if (seen.has(step.next)) continue;
        seen.add(step.next);
        trail.push(step.next);
        dirs.push(step.dir);
        dfs(step.next, trail, dirs, seen);
        dirs.pop();
        trail.pop();
        seen.delete(step.next);
      }
    }
    dfs(preset.src, [preset.src], [], new Set([preset.src]));

    const analyzedPaths = paths.map(pt => {
      let blocked = false;
      let reason = '';
      let hasCollider = false;
      if (condSet.has(preset.src)) {
        blocked = true;
        reason = `conditioned ${preset.src}`;
      } else if (condSet.has(preset.dst)) {
        blocked = true;
        reason = `conditioned ${preset.dst}`;
      }
      for (let i = 1; !blocked && i < pt.nodes.length - 1; i++) {
        const mid = pt.nodes[i];
        const leftDir = pt.dirs[i - 1];   // '->' means prev -> mid
        const rightDir = pt.dirs[i];      // '<-' means mid <- next
        const isCollider = leftDir === '->' && rightDir === '<-';
        if (isCollider) {
          hasCollider = true;
          if (!ancZ.has(mid)) {
            blocked = true;
            reason = `collider ${mid}`;
            break;
          }
        } else if (condSet.has(mid)) {
          blocked = true;
          reason = `conditioned ${mid}`;
          break;
        }
      }
      const isCausal = pt.dirs.every(d => d === '->');
      const isBackdoor = pt.dirs[0] === '<-';
      const kind = isCausal ? 'causal' : (isBackdoor ? 'backdoor' : (hasCollider ? 'collider' : 'noncausal'));
      let text = pt.nodes[0];
      for (let i = 0; i < pt.dirs.length; i++) {
        text += (pt.dirs[i] === '->' ? ' → ' : ' ← ') + pt.nodes[i + 1];
      }
      return { nodes: pt.nodes, dirs: pt.dirs, kind, open: !blocked, reason, text };
    });

    // Mark edges belonging to open causal / open noncausal paths
    const edgeStatus = new Map();
    for (const e of edges) {
      edgeStatus.set(e.u + '->' + e.v, e.cut ? 'cut' : 'blocked');
    }
    for (const ap of analyzedPaths) {
      if (!ap.open) continue;
      for (let i = 0; i < ap.dirs.length; i++) {
        const u = ap.dirs[i] === '->' ? ap.nodes[i] : ap.nodes[i + 1];
        const v = ap.dirs[i] === '->' ? ap.nodes[i + 1] : ap.nodes[i];
        const ek = u + '->' + v;
        const prevSt = edgeStatus.get(ek);
        if (ap.kind === 'causal') {
          if (prevSt !== 'open_bias') edgeStatus.set(ek, 'open_causal');
        } else {
          edgeStatus.set(ek, 'open_bias');
        }
      }
    }

    const openPaths = analyzedPaths.filter(p => p.open);
    const openCausal = openPaths.filter(p => p.kind === 'causal').length;
    const openBackdoor = openPaths.filter(p => p.kind !== 'causal').length;
    const blockedPaths = analyzedPaths.filter(p => !p.open).length;
    const cutEdges = edges.filter(e => e.cut).length;

    return {
      preset: key,
      title: preset.title,
      src: preset.src,
      dst: preset.dst,
      nodes: preset.nodes,
      edges,
      edgeStatus,
      conditioned: condList,
      intervene,
      dSeparated,
      paths: analyzedPaths,
      open_paths: openPaths.length,
      open_causal: openCausal,
      open_backdoor: openBackdoor,
      blocked_paths: blockedPaths,
      cut_edges: cutEdges
    };
  }

  function validate(tool, raw) {
    const rawCond = Array.isArray(raw.conditioned) ? raw.conditioned
      : (raw.props && Array.isArray(raw.props.conditioned) ? raw.props.conditioned : null);
    if (rawCond) {
      tool.props.conditioned = rawCond
        .filter(x => typeof x === 'string' && /^[A-Za-z0-9_]{1,8}$/.test(x.trim()))
        .map(x => x.trim())
        .slice(0, 3)
        .join(',')
        .slice(0, 32);
    }
    return true;
  }

  function quantities(tool, p) {
    const r = causalDagEval(p.preset, p.conditioned, p.intervene);
    return {
      d_separated: r.dSeparated ? 'Yes (⊥)' : 'No (connected)',
      open_paths: r.open_paths,
      open_causal: r.open_causal,
      open_backdoor: r.open_backdoor,
      blocked_paths: r.blocked_paths,
      cut_edges: r.cut_edges,
      conditioned: r.conditioned.length ? r.conditioned.join(', ') : 'none',
      intervene: r.intervene ? `do(${r.intervene})` : 'none'
    };
  }

  function build(host, tool, C, svg) {
    const W = tool.wide ? 1236 : 760, H = 600;
    const el = svg.h('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}` }, host);
    svg.arrowDefs(el, C);
    const g = svg.h('g', {}, el);

    return p => {
      const r = causalDagEval(p.preset, p.conditioned, p.intervene);
      const showPaths = p.show_paths !== false;
      g.textContent = '';

      const cCausal = C.grad || '#7bd88f';
      const cBias = C.lmax || '#ff6b6b';
      const cCond = C.kappa || '#ffd166';
      const cDo = C.area || '#b197fc';
      const cNode = C.lmin || '#4dd2ff';

      // Header
      svg.text(g, 28, 34, `Causal DAG: ${r.title}`, C.ink, 19, 'start', { 'font-weight': 700 });
      const badgeTxt = r.intervene ? `do(${r.intervene})` : (r.conditioned.length ? `Cond: ${r.conditioned.join(',')}` : 'Observational');
      const badgeCol = r.intervene ? cDo : (r.conditioned.length ? cCond : cNode);
      svg.h('rect', { x: W - 196, y: 12, width: 168, height: 30, rx: 8, fill: '#0f1523', stroke: badgeCol, 'stroke-width': 1.5 }, g);
      svg.text(g, W - 112, 32, badgeTxt, badgeCol, 14, 'middle', { 'font-weight': 700 });

      // Graph box
      const gx = 28, gy = 56, gw = W - 56, gh = 342;
      svg.h('rect', { x: gx, y: gy, width: gw, height: gh, rx: 10, fill: '#0f1523', stroke: '#2c3950' }, g);

      // Node screen positions
      const pos = {};
      const nodeR = 32;
      for (const nd of r.nodes) {
        pos[nd.id] = [gx + nd.fx * gw, gy + nd.fy * gh];
      }

      // Draw edges
      for (const e of r.edges) {
        const [x1, y1] = pos[e.u], [x2, y2] = pos[e.v];
        const dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy) || 1;
        const ux = dx / len, uy = dy / len;
        const sx = x1 + ux * (nodeR + 6), sy = y1 + uy * (nodeR + 6);
        const ex = x2 - ux * (nodeR + 10), ey = y2 - uy * (nodeR + 10);
        const st = r.edgeStatus.get(e.u + '->' + e.v);

        if (e.cut) {
          svg.h('line', { x1: sx, y1: sy, x2: ex, y2: ey, stroke: cBias, 'stroke-width': 2.2, 'stroke-dasharray': '6 6', opacity: 0.45 }, g);
          const mx = (sx + ex) / 2, my = (sy + ey) / 2;
          svg.h('circle', { cx: mx, cy: my, r: 12, fill: '#0f1523', stroke: cBias, 'stroke-width': 2 }, g);
          svg.text(g, mx, my + 5, '✕', cBias, 14, 'middle', { 'font-weight': 700 });
        } else {
          let col = '#64748b', mkey = 'muted', sw = 2.2, op = 0.65, dash = '';
          if (showPaths && st === 'open_causal') { col = cCausal; mkey = 'grad'; sw = 3.6; op = 0.96; }
          else if (showPaths && st === 'open_bias') { col = cBias; mkey = 'lmax'; sw = 3.4; op = 0.96; }
          else if (showPaths && st === 'blocked') { col = '#5a677d'; mkey = 'muted'; sw = 2.0; op = 0.55; dash = '6 5'; }
          else { col = cNode; mkey = 'lmin'; sw = 2.8; op = 0.85; }
          const attrs = { x1: sx, y1: sy, x2: ex, y2: ey, stroke: col, 'stroke-width': sw, 'stroke-linecap': 'round', opacity: op, 'marker-end': `url(#ah_${mkey})` };
          if (dash) attrs['stroke-dasharray'] = dash;
          svg.h('line', attrs, g);
        }
      }

      // Draw nodes
      const condSet = new Set(r.conditioned);
      for (const nd of r.nodes) {
        const [cx, cy] = pos[nd.id];
        const isCond = condSet.has(nd.id);
        const isDo = r.intervene === nd.id;
        const isEnd = nd.id === r.src || nd.id === r.dst;

        if (isCond) {
          svg.h('rect', {
            x: cx - nodeR - 7, y: cy - nodeR - 7, width: (nodeR + 7) * 2, height: (nodeR + 7) * 2, rx: 10,
            fill: cCond, 'fill-opacity': 0.14, stroke: cCond, 'stroke-width': 2.6
          }, g);
        }
        if (isDo) {
          svg.h('circle', {
            cx, cy, r: nodeR + 8, fill: cDo, 'fill-opacity': 0.16, stroke: cDo, 'stroke-width': 2.8
          }, g);
        }

        const circleAttrs = {
          cx, cy, r: nodeR,
          fill: nd.unobserved ? '#121826' : '#162033',
          stroke: isDo ? cDo : isCond ? cCond : isEnd ? cNode : '#8d99ae',
          'stroke-width': isEnd || isDo || isCond ? 2.6 : 1.8
        };
        if (nd.unobserved) circleAttrs['stroke-dasharray'] = '5 4';
        svg.h('circle', circleAttrs, g);

        svg.text(g, cx, cy + 7, nd.label, C.ink, 22, 'middle', { 'font-weight': 700 });
        const subY = nd.fy < 0.35 ? cy - nodeR - 14 : cy + nodeR + 24;
        svg.text(g, cx, subY, nd.sub, C.muted, 13, 'middle', { 'font-weight': 600 });
        if (isDo) {
          const doY = nd.fy < 0.35 ? cy + nodeR + 24 : cy - nodeR - 14;
          svg.text(g, cx, doY, `do(${nd.id})`, cDo, 13, 'middle', { 'font-weight': 700, 'paint-order': 'stroke', stroke: '#0f1523', 'stroke-width': 4 });
        }
        if (isCond) {
          const badgeY = nd.fy < 0.35
            ? cy + nodeR + (isDo ? 40 : 24)
            : cy + nodeR + 40;
          svg.text(g, cx, badgeY, '[conditioned]', cCond, 12, 'middle', { 'font-weight': 700, 'paint-order': 'stroke', stroke: '#0f1523', 'stroke-width': 4 });
        }
      }

      // Bottom d-Separation & Paths Panel
      const py = 414, ph = 166;
      svg.h('rect', { x: 28, y: py, width: W - 56, height: ph, rx: 10, fill: '#0f1523', stroke: '#2c3950' }, g);

      const condStr = r.conditioned.length ? ` | {${r.conditioned.join(', ')}}` : '';
      const statusTxt = r.dSeparated
        ? `d-separated: ${r.src} ⊥ ${r.dst}${condStr}  (all paths blocked)`
        : r.open_backdoor > 0
          ? `d-connected: ${r.src} ↔ ${r.dst}${condStr}  (${r.open_backdoor} open non-causal / bias path${r.open_backdoor > 1 ? 's' : ''})`
          : `d-connected: ${r.src} → ${r.dst}${condStr}  (clean causal effect — 0 open backdoors)`;
      const statusCol = r.dSeparated ? cCausal : (r.open_backdoor > 0 ? cBias : cCausal);
      svg.text(g, 48, py + 28, statusTxt, statusCol, 16, 'start', { 'font-weight': 700 });

      if (showPaths) {
        if (!r.paths.length) {
          svg.text(g, 48, py + 64, `No active paths remain between ${r.src} and ${r.dst} (${r.cut_edges} edge${r.cut_edges === 1 ? '' : 's'} cut).`, C.muted, 14, 'start');
        } else {
          r.paths.slice(0, 3).forEach((pt, idx) => {
            const ry = py + 62 + idx * 32;
            const col = pt.open ? (pt.kind === 'causal' ? cCausal : cBias) : C.muted;
            const badge = pt.open
              ? (pt.kind === 'causal' ? 'OPEN CAUSAL' : 'OPEN BIAS')
              : `BLOCKED (${pt.reason})`;
            svg.text(g, 48, ry, pt.text, C.ink, 14, 'start', { 'font-weight': 600 });
            svg.text(g, W - 48, ry, badge, col, 13, 'end', { 'font-weight': 700 });
          });
        }
        if (r.cut_edges > 0) {
          svg.text(g, 48, py + ph - 14, `Intervention do(${r.intervene}) severed ${r.cut_edges} incoming edge${r.cut_edges === 1 ? '' : 's'} into ${r.intervene}.`, cDo, 13, 'start', { 'font-weight': 600 });
        }
      } else {
        svg.text(g, 48, py + 68, 'Enable show_paths to inspect open vs blocked paths.', C.muted, 14, 'start');
      }
    };
  }

  MT.registerTool('causal_dag', {
    at: 'main',
    props: {
      preset: E('confounder', PRESET_NAMES),
      conditioned: S('', 32),
      intervene: S('', 16),
      show_paths: B(true)
    },
    fields: ['conditioned'],
    math: { causalDagEval, bayesBallReachable, CAUSAL_PRESETS: PRESETS },
    validate,
    quantities,
    build
  });
})(typeof window !== 'undefined' ? window : globalThis);
