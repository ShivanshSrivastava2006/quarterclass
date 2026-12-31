/* graph_algo.js - MathTools plugin: deterministic Graph Traversal, Shortest Paths, MST & Topo Sort */
(function (root) {
  'use strict';
  const MT = (root && root.MT) || (typeof require === 'function' ? require('../mt.js') : null);
  if (!MT || !MT.registerTool) return;
  const { clamp, isNum, fmt } = MT;
  const { N, E, S } = MT.schema;

  const ALGOS = ['bfs', 'dfs', 'dijkstra', 'bellman_ford', 'prim', 'kruskal', 'topo'];

  const DEFAULT_GRAPH = {
    nodes: [
      { id: 'S', label: 'S', x: 0.08, y: 0.50 },
      { id: 'A', label: 'A', x: 0.38, y: 0.20 },
      { id: 'B', label: 'B', x: 0.38, y: 0.80 },
      { id: 'C', label: 'C', x: 0.68, y: 0.80 },
      { id: 'D', label: 'D', x: 0.68, y: 0.20 },
      { id: 'T', label: 'T', x: 0.92, y: 0.50 }
    ],
    edges: [
      ['S', 'A', 4],
      ['S', 'B', 1],
      ['B', 'A', 2],
      ['A', 'D', 2],
      ['B', 'C', 5],
      ['A', 'C', 4],
      ['D', 'T', 3],
      ['C', 'T', 1],
      ['D', 'C', 1]
    ]
  };

  function cleanNodes(rawNodes) {
    const src = Array.isArray(rawNodes) && rawNodes.length ? rawNodes : DEFAULT_GRAPH.nodes;
    const seen = new Set();
    const out = [];
    for (const item of src.slice(0, 12)) {
      let id = '', label = '', x = null, y = null;
      if (typeof item === 'string') {
        id = item.trim().slice(0, 10);
        label = id;
      } else if (item && typeof item === 'object') {
        id = typeof item.id === 'string' ? item.id.trim().slice(0, 10) : '';
        label = typeof item.label === 'string' && item.label.trim() ? item.label.trim().slice(0, 10) : id;
        if (isNum(item.x)) x = clamp(item.x, 0.04, 0.96);
        if (isNum(item.y)) y = clamp(item.y, 0.08, 0.92);
      }
      if (!id || seen.has(id) || !MT.safeTex(id)) continue;
      seen.add(id);
      out.push({ id, label: MT.safeTex(label) ? label : id, x, y });
    }
    return out.length >= 2 ? out : DEFAULT_GRAPH.nodes.map(n => ({ ...n }));
  }

  function cleanEdges(rawEdges, nodeSet, isFallback) {
    const src = Array.isArray(rawEdges) ? rawEdges : (isFallback ? DEFAULT_GRAPH.edges : []);
    const out = [];
    for (const e of src.slice(0, 24)) {
      let u = '', v = '', w = 1;
      if (Array.isArray(e) && e.length >= 2) {
        u = typeof e[0] === 'string' ? e[0].trim() : '';
        v = typeof e[1] === 'string' ? e[1].trim() : '';
        w = e.length >= 3 && isNum(e[2]) ? clamp(Math.round(e[2] * 100) / 100, -99, 999) : 1;
      } else if (e && typeof e === 'object') {
        u = typeof e.u === 'string' ? e.u.trim() : '';
        v = typeof e.v === 'string' ? e.v.trim() : '';
        w = isNum(e.w) ? clamp(Math.round(e.w * 100) / 100, -99, 999) : 1;
      }
      if (!u || !v || u === v || !nodeSet.has(u) || !nodeSet.has(v)) continue;
      out.push([u, v, w]);
    }
    return out;
  }

  function cloneMap(obj) {
    const out = {};
    for (const k of Object.keys(obj)) out[k] = obj[k];
    return out;
  }

  function treeEdgesFromParent(parent) {
    const out = [];
    for (const [v, u] of Object.entries(parent)) {
      if (u != null) out.push([u, v]);
    }
    return out;
  }

  function buildAdj(nodes, edges, undirected) {
    const adj = new Map(nodes.map(n => [n.id, []]));
    for (const [u, v, w] of edges) {
      adj.get(u).push({ to: v, w, u, v });
      if (undirected) adj.get(v).push({ to: u, w, u: v, v: u });
    }
    return adj;
  }

  function graphAlgoTrace(algoRaw, rawNodes, rawEdges, sourceRaw, directedOpt) {
    const algo = ALGOS.includes(algoRaw) ? algoRaw : 'dijkstra';
    const nodes = cleanNodes(rawNodes);
    const nodeIds = nodes.map(n => n.id);
    const nodeIdx = new Map(nodeIds.map((id, i) => [id, i]));
    const nodeSet = new Set(nodeIds);
    const usedFallbackNodes = !(Array.isArray(rawNodes) && rawNodes.length >= 2);
    const edges = cleanEdges(rawEdges, nodeSet, usedFallbackNodes && !Array.isArray(rawEdges));
    const source = typeof sourceRaw === 'string' && nodeSet.has(sourceRaw) ? sourceRaw : nodeIds[0];
    const undirected = algo === 'prim' || algo === 'kruskal' ? true : (directedOpt === false);
    const adj = buildAdj(nodes, edges, undirected);

    const frames = [];
    const pushFrame = (f) => {
      if (frames.length <= 40) frames.push(f);
    };

    const initDist = () => {
      const d = {};
      for (const id of nodeIds) d[id] = Infinity;
      return d;
    };

    let negCycle = false;
    let hasCycle = false;
    let hasNegEdge = edges.some(e => e[2] < 0);
    let mstWeight = 0;
    let order = [];

    if (algo === 'dijkstra') {
      const dist = initDist();
      const parent = {};
      dist[source] = 0;
      const settled = new Set();
      const inFrontier = new Set([source]);
      let relaxedCount = 0;

      const pqSnap = () => Array.from(inFrontier)
        .filter(id => !settled.has(id) && Number.isFinite(dist[id]))
        .sort((a, b) => dist[a] - dist[b] || nodeIdx.get(a) - nodeIdx.get(b))
        .map(id => ({ id, key: dist[id] }));

      pushFrame({
        activeNode: source, activeEdge: null, visited: [], frontier: pqSnap(),
        dist: cloneMap(dist), parent: cloneMap(parent), treeEdges: [], order: [],
        mstWeight: 0, relaxedCount: 0, negCycle: false, hasCycle: false,
        note: `Init Dijkstra at ${source}: d[${source}] = 0, all others = ∞.${hasNegEdge ? ' (Warning: negative edge present!)' : ''}`
      });

      while (settled.size < nodeIds.length) {
        const pq = pqSnap();
        if (!pq.length) break;
        const u = pq[0].id;
        settled.add(u);
        inFrontier.delete(u);
        order.push(u);

        pushFrame({
          activeNode: u, activeEdge: null, visited: Array.from(settled), frontier: pqSnap(),
          dist: cloneMap(dist), parent: cloneMap(parent), treeEdges: treeEdgesFromParent(parent),
          order: order.slice(), mstWeight: 0, relaxedCount, negCycle: false, hasCycle: false,
          note: `Pop min frontier node ${u} with settled d[${u}] = ${fmt(dist[u])}.`
        });

        for (const e of adj.get(u)) {
          const v = e.to, w = e.w;
          if (settled.has(v)) continue;
          const cand = dist[u] + w;
          const old = dist[v];
          if (cand < old) {
            dist[v] = cand;
            parent[v] = u;
            inFrontier.add(v);
            relaxedCount++;
            pushFrame({
              activeNode: u, activeEdge: { u, v, w, relaxed: true }, visited: Array.from(settled),
              frontier: pqSnap(), dist: cloneMap(dist), parent: cloneMap(parent),
              treeEdges: treeEdgesFromParent(parent), order: order.slice(),
              mstWeight: 0, relaxedCount, negCycle: false, hasCycle: false,
              note: `Relax ${u}→${v} (w=${fmt(w)}): ${fmt(dist[u])}+${fmt(w)}=${fmt(cand)} < ${Number.isFinite(old) ? fmt(old) : '∞'} ⇒ d[${v}]=${fmt(cand)}`
            });
          } else {
            pushFrame({
              activeNode: u, activeEdge: { u, v, w, relaxed: false }, visited: Array.from(settled),
              frontier: pqSnap(), dist: cloneMap(dist), parent: cloneMap(parent),
              treeEdges: treeEdgesFromParent(parent), order: order.slice(),
              mstWeight: 0, relaxedCount, negCycle: false, hasCycle: false,
              note: `Check ${u}→${v} (w=${fmt(w)}): ${fmt(dist[u])}+${fmt(w)}=${fmt(cand)} ≥ d[${v}]=${fmt(old)} (no update)`
            });
          }
        }
      }
      return { algo, source, nodes, edges, undirected, frames, finalDist: dist, order, mstWeight: 0, negCycle: false, hasCycle: false, hasNegEdge, totalSteps: Math.max(0, frames.length - 1) };
    }

    if (algo === 'bfs') {
      const dist = initDist();
      const parent = {};
      dist[source] = 0;
      const visited = new Set([source]);
      const queue = [source];
      let relaxedCount = 0;

      pushFrame({
        activeNode: source, activeEdge: null, visited: [], frontier: queue.map(id => ({ id, key: dist[id] })),
        dist: cloneMap(dist), parent: cloneMap(parent), treeEdges: [], order: [],
        mstWeight: 0, relaxedCount: 0, negCycle: false, hasCycle: false,
        note: `Init BFS queue with source ${source} at level 0.`
      });

      const expanded = [];
      while (queue.length) {
        const u = queue.shift();
        expanded.push(u);
        order.push(u);
        const discovered = [];
        for (const e of adj.get(u)) {
          if (!visited.has(e.to)) {
            visited.add(e.to);
            dist[e.to] = dist[u] + 1;
            parent[e.to] = u;
            queue.push(e.to);
            discovered.push(e.to);
            relaxedCount++;
            pushFrame({
              activeNode: u, activeEdge: { u, v: e.to, w: e.w, relaxed: true },
              visited: expanded.slice(), frontier: queue.map(id => ({ id, key: dist[id] })),
              dist: cloneMap(dist), parent: cloneMap(parent), treeEdges: treeEdgesFromParent(parent),
              order: order.slice(), mstWeight: 0, relaxedCount, negCycle: false, hasCycle: false,
              note: `Expand ${u} (lvl ${dist[u]}): discover ${e.to} at level ${dist[e.to]} and enqueue.`
            });
          }
        }
        if (!discovered.length) {
          pushFrame({
            activeNode: u, activeEdge: null, visited: expanded.slice(),
            frontier: queue.map(id => ({ id, key: dist[id] })), dist: cloneMap(dist),
            parent: cloneMap(parent), treeEdges: treeEdgesFromParent(parent),
            order: order.slice(), mstWeight: 0, relaxedCount, negCycle: false, hasCycle: false,
            note: `Expand ${u} (lvl ${dist[u]}): all neighbors already visited.`
          });
        }
      }
      return { algo, source, nodes, edges, undirected, frames, finalDist: dist, order, mstWeight: 0, negCycle: false, hasCycle: false, hasNegEdge, totalSteps: Math.max(0, frames.length - 1) };
    }

    if (algo === 'dfs') {
      const dist = initDist();
      const parent = {};
      const visited = new Set();
      const stack = [{ id: source, from: null, w: 0 }];
      let relaxedCount = 0;

      pushFrame({
        activeNode: source, activeEdge: null, visited: [], frontier: [{ id: source, key: 0 }],
        dist: cloneMap(dist), parent: cloneMap(parent), treeEdges: [], order: [],
        mstWeight: 0, relaxedCount: 0, negCycle: false, hasCycle: false,
        note: `Init DFS stack with source ${source}.`
      });

      while (stack.length) {
        const top = stack.pop();
        const u = top.id;
        if (visited.has(u)) continue;
        visited.add(u);
        order.push(u);
        dist[u] = order.length; // discovery timestamp
        if (top.from != null) {
          parent[u] = top.from;
          relaxedCount++;
        }
        const nbrs = adj.get(u);
        for (let i = nbrs.length - 1; i >= 0; i--) {
          if (!visited.has(nbrs[i].to)) stack.push({ id: nbrs[i].to, from: u, w: nbrs[i].w });
        }
        const seenStack = new Set();
        const frontier = [];
        for (let i = stack.length - 1; i >= 0; i--) {
          const sid = stack[i].id;
          if (!visited.has(sid) && !seenStack.has(sid)) {
            seenStack.add(sid);
            frontier.push({ id: sid, key: null });
          }
        }
        pushFrame({
          activeNode: u, activeEdge: top.from ? { u: top.from, v: u, w: top.w, relaxed: true } : null,
          visited: order.slice(), frontier, dist: cloneMap(dist), parent: cloneMap(parent),
          treeEdges: treeEdgesFromParent(parent), order: order.slice(),
          mstWeight: 0, relaxedCount, negCycle: false, hasCycle: false,
          note: `Visit ${u} (disc #${dist[u]})${top.from ? ` via ${top.from}→${u}` : ''}; push unvisited neighbors onto stack.`
        });
      }
      return { algo, source, nodes, edges, undirected, frames, finalDist: dist, order, mstWeight: 0, negCycle: false, hasCycle: false, hasNegEdge, totalSteps: Math.max(0, frames.length - 1) };
    }

    if (algo === 'bellman_ford') {
      const dist = initDist();
      const parent = {};
      dist[source] = 0;
      let relaxedCount = 0;

      pushFrame({
        activeNode: source, activeEdge: null, visited: [source], frontier: [{ id: source, key: 0 }],
        dist: cloneMap(dist), parent: cloneMap(parent), treeEdges: [], order: [source],
        mstWeight: 0, relaxedCount: 0, negCycle: false, hasCycle: false,
        note: `Init Bellman-Ford at ${source}: |V|-1 = ${nodes.length - 1} relaxation rounds over all ${edges.length} edges.`
      });

      for (let round = 1; round <= nodes.length - 1; round++) {
        let changed = false;
        for (const [u, v, w] of edges) {
          if (!Number.isFinite(dist[u])) continue;
          const cand = dist[u] + w;
          if (cand < dist[v]) {
            const old = dist[v];
            dist[v] = cand;
            parent[v] = u;
            changed = true;
            relaxedCount++;
            const reached = nodeIds.filter(id => Number.isFinite(dist[id]));
            pushFrame({
              activeNode: v, activeEdge: { u, v, w, relaxed: true }, visited: reached,
              frontier: reached.map(id => ({ id, key: dist[id] })),
              dist: cloneMap(dist), parent: cloneMap(parent), treeEdges: treeEdgesFromParent(parent),
              order: reached, mstWeight: 0, relaxedCount, negCycle: false, hasCycle: false,
              note: `Round ${round}: relax ${u}→${v} (w=${fmt(w)}): ${fmt(dist[u])}+${fmt(w)}=${fmt(cand)} < ${Number.isFinite(old) ? fmt(old) : '∞'}`
            });
          }
        }
        if (!changed) {
          const reached = nodeIds.filter(id => Number.isFinite(dist[id]));
          pushFrame({
            activeNode: null, activeEdge: null, visited: reached, frontier: [],
            dist: cloneMap(dist), parent: cloneMap(parent), treeEdges: treeEdgesFromParent(parent),
            order: reached, mstWeight: 0, relaxedCount, negCycle: false, hasCycle: false,
            note: `Round ${round}: no edges relaxed — shortest paths converged early!`
          });
          break;
        }
      }

      // Check for negative-weight cycle on pass |V|
      let negEdge = null;
      for (const [u, v, w] of edges) {
        if (Number.isFinite(dist[u]) && dist[u] + w < dist[v]) {
          negCycle = true;
          negEdge = { u, v, w, rejected: true };
          break;
        }
      }
      const reached = nodeIds.filter(id => Number.isFinite(dist[id]));
      order = reached;
      if (negCycle) {
        pushFrame({
          activeNode: negEdge.v, activeEdge: negEdge, visited: reached, frontier: [],
          dist: cloneMap(dist), parent: cloneMap(parent), treeEdges: treeEdgesFromParent(parent),
          order: reached, mstWeight: 0, relaxedCount, negCycle: true, hasCycle: true,
          note: `Negative-weight cycle detected on pass |V| via edge ${negEdge.u}→${negEdge.v} (w=${fmt(negEdge.w)})!`
        });
      }
      return { algo, source, nodes, edges, undirected, frames, finalDist: dist, order, mstWeight: 0, negCycle, hasCycle: negCycle, hasNegEdge, totalSteps: Math.max(0, frames.length - 1) };
    }

    if (algo === 'prim') {
      const dist = initDist();
      const parent = {};
      dist[source] = 0;
      const inMst = new Set();
      let relaxedCount = 0;
      const mstEdges = [];

      const cutFrontier = () => nodeIds
        .filter(id => !inMst.has(id) && Number.isFinite(dist[id]))
        .sort((a, b) => dist[a] - dist[b] || nodeIdx.get(a) - nodeIdx.get(b))
        .map(id => ({ id, key: dist[id] }));

      pushFrame({
        activeNode: source, activeEdge: null, visited: [], frontier: [{ id: source, key: 0 }],
        dist: cloneMap(dist), parent: cloneMap(parent), treeEdges: [], order: [],
        mstWeight: 0, relaxedCount: 0, negCycle: false, hasCycle: false,
        note: `Init Prim MST at ${source}: grow tree by always taking the minimum-weight cut edge.`
      });

      while (inMst.size < nodeIds.length) {
        const f = cutFrontier();
        if (!f.length) break;
        const u = f[0].id;
        inMst.add(u);
        order.push(u);
        let addedEdge = null;
        if (parent[u] != null) {
          mstWeight += dist[u];
          mstEdges.push([parent[u], u]);
          addedEdge = { u: parent[u], v: u, w: dist[u], relaxed: true };
        }
        for (const e of adj.get(u)) {
          if (!inMst.has(e.to) && e.w < dist[e.to]) {
            dist[e.to] = e.w;
            parent[e.to] = u;
            relaxedCount++;
          }
        }
        pushFrame({
          activeNode: u, activeEdge: addedEdge, visited: Array.from(inMst), frontier: cutFrontier(),
          dist: cloneMap(dist), parent: cloneMap(parent), treeEdges: mstEdges.slice(),
          order: order.slice(), mstWeight, relaxedCount, negCycle: false, hasCycle: false,
          note: addedEdge
            ? `Add cut edge ${addedEdge.u}—${addedEdge.v} (w=${fmt(addedEdge.w)}) to MST. Total weight = ${fmt(mstWeight)}.`
            : `Seed MST with root ${u} and update adjacent cut keys.`
        });
      }
      return { algo, source, nodes, edges, undirected: true, frames, finalDist: dist, order, mstWeight, negCycle: false, hasCycle: false, hasNegEdge, totalSteps: Math.max(0, frames.length - 1) };
    }

    if (algo === 'kruskal') {
      const sorted = edges.slice().sort((a, b) => a[2] - b[2] || nodeIdx.get(a[0]) - nodeIdx.get(b[0]) || nodeIdx.get(a[1]) - nodeIdx.get(b[1]));
      const dsu = {};
      for (const id of nodeIds) dsu[id] = id;
      const find = x => (dsu[x] === x ? x : (dsu[x] = find(dsu[x])));
      const mstEdges = [];
      const touched = new Set();
      const dist = {};
      for (const id of nodeIds) dist[id] = 0;

      pushFrame({
        activeNode: null, activeEdge: null, visited: [], frontier: sorted.slice(0, 6).map(([u, v, w]) => ({ id: `${u}-${v}`, key: w })),
        dist: cloneMap(dist), parent: {}, treeEdges: [], order: [],
        mstWeight: 0, relaxedCount: 0, negCycle: false, hasCycle: false,
        note: `Init Kruskal: sort ${sorted.length} edges by ascending weight; accept if endpoints are in different sets.`
      });

      for (let i = 0; i < sorted.length; i++) {
        const [u, v, w] = sorted[i];
        const ru = find(u), rv = find(v);
        const rem = sorted.slice(i + 1, i + 7).map(([a, b, wt]) => ({ id: `${a}-${b}`, key: wt }));
        if (ru !== rv) {
          dsu[ru] = rv;
          mstEdges.push([u, v]);
          mstWeight += w;
          touched.add(u); touched.add(v);
          order = Array.from(touched);
          pushFrame({
            activeNode: v, activeEdge: { u, v, w, relaxed: true }, visited: order.slice(),
            frontier: rem, dist: cloneMap(dist), parent: {}, treeEdges: mstEdges.slice(),
            order: order.slice(), mstWeight, relaxedCount: mstEdges.length, negCycle: false, hasCycle: false,
            note: `Accept ${u}—${v} (w=${fmt(w)}): connects disjoint sets. MST edges=${mstEdges.length}, weight=${fmt(mstWeight)}.`
          });
          if (mstEdges.length === nodeIds.length - 1) break;
        } else {
          pushFrame({
            activeNode: null, activeEdge: { u, v, w, rejected: true }, visited: order.slice(),
            frontier: rem, dist: cloneMap(dist), parent: {}, treeEdges: mstEdges.slice(),
            order: order.slice(), mstWeight, relaxedCount: mstEdges.length, negCycle: false, hasCycle: false,
            note: `Reject ${u}—${v} (w=${fmt(w)}): would form a cycle (same DSU component).`
          });
        }
      }
      return { algo, source, nodes, edges, undirected: true, frames, finalDist: dist, order, mstWeight, negCycle: false, hasCycle: false, hasNegEdge, totalSteps: Math.max(0, frames.length - 1) };
    }

    // Kahn's topological sort
    const indeg = {};
    for (const id of nodeIds) indeg[id] = 0;
    for (const [, v] of edges) indeg[v]++;
    const queue = nodeIds.filter(id => indeg[id] === 0);
    const done = [];
    const treeEdges = [];
    let relaxedCount = 0;

    pushFrame({
      activeNode: queue[0] || null, activeEdge: null, visited: [],
      frontier: queue.map(id => ({ id, key: 0 })), dist: cloneMap(indeg), parent: {},
      treeEdges: [], order: [], mstWeight: 0, relaxedCount: 0, negCycle: false, hasCycle: false,
      note: `Init Kahn Topo Sort: ready queue has in-degree 0 nodes [${queue.join(', ') || 'none'}].`
    });

    while (queue.length) {
      const u = queue.shift();
      done.push(u);
      order.push(u);
      const newlyZero = [];
      for (const e of adj.get(u)) {
        indeg[e.to]--;
        relaxedCount++;
        treeEdges.push([u, e.to]);
        if (indeg[e.to] === 0) {
          queue.push(e.to);
          newlyZero.push(e.to);
        }
      }
      pushFrame({
        activeNode: u, activeEdge: null, visited: done.slice(),
        frontier: queue.map(id => ({ id, key: indeg[id] })), dist: cloneMap(indeg), parent: {},
        treeEdges: treeEdges.slice(), order: order.slice(), mstWeight: 0, relaxedCount,
        negCycle: false, hasCycle: false,
        note: `Emit ${u} (#${done.length}); decrement neighbor in-degrees${newlyZero.length ? ` ⇒ ready: ${newlyZero.join(', ')}` : ''}.`
      });
    }
    hasCycle = done.length < nodeIds.length;
    if (hasCycle) {
      pushFrame({
        activeNode: null, activeEdge: null, visited: done.slice(), frontier: [],
        dist: cloneMap(indeg), parent: {}, treeEdges: treeEdges.slice(), order: order.slice(),
        mstWeight: 0, relaxedCount, negCycle: false, hasCycle: true,
        note: `Cycle detected! Only ${done.length}/${nodeIds.length} nodes have in-degree 0.`
      });
    }
    return { algo, source, nodes, edges, undirected: false, frames, finalDist: indeg, order, mstWeight: 0, negCycle: false, hasCycle, hasNegEdge, totalSteps: Math.max(0, frames.length - 1) };
  }

  function computeLayout(nodes, edges, source, W, H) {
    const padL = 62, padR = 62, padT = 92, padB = 136;
    const uw = W - padL - padR, uh = H - padT - padB;
    const allHaveXY = nodes.every(n => isNum(n.x) && isNum(n.y));
    const pos = {};
    if (allHaveXY) {
      for (const n of nodes) pos[n.id] = [padL + n.x * uw, padT + n.y * uh];
      return pos;
    }
    // BFS-layered layout from source, with fallback circle for unreachable nodes
    const adj = new Map(nodes.map(n => [n.id, []]));
    for (const [u, v] of edges) {
      if (adj.has(u) && adj.has(v)) { adj.get(u).push(v); adj.get(v).push(u); }
    }
    const lvl = new Map([[source, 0]]);
    const q = [source];
    while (q.length) {
      const u = q.shift();
      for (const v of adj.get(u) || []) {
        if (!lvl.has(v)) { lvl.set(v, lvl.get(u) + 1); q.push(v); }
      }
    }
    let maxL = 0;
    for (const v of lvl.values()) maxL = Math.max(maxL, v);
    for (const n of nodes) if (!lvl.has(n.id)) lvl.set(n.id, maxL + 1);
    for (const v of lvl.values()) maxL = Math.max(maxL, v);

    const layers = Array.from({ length: maxL + 1 }, () => []);
    for (const n of nodes) layers[lvl.get(n.id)].push(n.id);
    layers.forEach((ids, li) => {
      const x = maxL === 0 ? padL + uw / 2 : padL + (li / maxL) * uw;
      ids.forEach((id, ri) => {
        const y = padT + ((ri + 0.5) / ids.length) * uh;
        pos[id] = [x, y];
      });
    });
    return pos;
  }

  function validate(tool, raw) {
    const nodes = cleanNodes(raw.nodes);
    const nodeSet = new Set(nodes.map(n => n.id));
    const usedFallback = !(Array.isArray(raw.nodes) && raw.nodes.length >= 2);
    const edges = cleanEdges(raw.edges, nodeSet, usedFallback && !Array.isArray(raw.edges));
    tool.nodes = nodes;
    tool.edges = edges;
    if (typeof raw.directed === 'boolean') tool.directed = raw.directed;
    if (!nodeSet.has(tool.props.source)) tool.props.source = nodes[0].id;
    return true;
  }

  function fmtIntOrNum(v) {
    if (!Number.isFinite(v)) return '∞';
    return Number.isInteger(v) ? String(v) : fmt(v);
  }

  function quantities(tool, p) {
    const tr = graphAlgoTrace(p.algo, tool.nodes, tool.edges, p.source, tool.directed);
    const idx = clamp(Math.round(p.step), 0, tr.frames.length - 1);
    const f = tr.frames[idx];
    const lastId = tr.nodes[tr.nodes.length - 1].id;
    const lastDist = f.dist[lastId];
    const out = {
      step: String(idx),
      total_steps: String(tr.totalSteps),
      visited_count: String(f.visited.length),
      frontier_size: String(f.frontier.length),
      relaxed_count: String(f.relaxedCount),
      mst_weight: fmtIntOrNum(f.mstWeight),
      neg_cycle: f.negCycle ? 'Yes' : 'No',
      has_cycle: f.hasCycle ? 'Yes' : 'No',
      target_dist: fmtIntOrNum(lastDist)
    };
    for (const n of tr.nodes) {
      const dv = f.dist[n.id];
      out['d_' + n.id] = fmtIntOrNum(dv);
    }
    return out;
  }

  function build(host, tool, C, svg) {
    const W = tool.wide ? 1236 : 760, H = 600;
    const el = svg.h('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}` }, host);
    svg.arrowDefs(el, C);
    const g = svg.h('g', {}, el);

    const ALGO_LABEL = {
      bfs: 'Breadth-First Search (BFS)',
      dfs: 'Depth-First Search (DFS)',
      dijkstra: "Dijkstra's Shortest Path",
      bellman_ford: 'Bellman-Ford Shortest Path',
      prim: "Prim's MST",
      kruskal: "Kruskal's MST",
      topo: "Topological Sort (Kahn's)"
    };

    return props => {
      const tr = graphAlgoTrace(props.algo, tool.nodes, tool.edges, props.source, tool.directed);
      const idx = clamp(Math.round(props.step), 0, tr.frames.length - 1);
      const f = tr.frames[idx];
      const pos = computeLayout(tr.nodes, tr.edges, tr.source, W, H);
      g.textContent = '';

      const cDone = C.grad || '#7bd88f';
      const cFront = C.kappa || '#ffd166';
      const cAct = C.lmin || '#4dd2ff';
      const cBad = C.lmax || '#ff6b6b';
      const cEdgeTree = C.path || '#ffa94d';

      // Header
      svg.text(g, 24, 34, `${ALGO_LABEL[tr.algo] || tr.algo}  (source: ${tr.source})`, C.ink, 18, 'start', { 'font-weight': 700 });
      svg.text(g, W - 24, 34, `Step ${idx} / ${tr.totalSteps}`, cFront, 15, 'end', { 'font-weight': 700 });

      // Legend strip
      const legY = 56;
      const legItems = [
        [cAct, 'Active'],
        [cFront, tr.algo === 'dfs' ? 'Stack' : tr.algo === 'bfs' || tr.algo === 'topo' ? 'Queue' : 'Frontier'],
        [cDone, tr.algo === 'prim' || tr.algo === 'kruskal' ? 'In MST' : 'Settled'],
        [cEdgeTree, 'Tree / Relaxed']
      ];
      let lx = 24;
      for (const [col, txt] of legItems) {
        svg.h('circle', { cx: lx + 6, cy: legY - 4, r: 5, fill: col }, g);
        svg.text(g, lx + 16, legY, txt, C.muted, 13, 'start');
        lx += 16 + txt.length * 7.5 + 18;
      }

      const R = tr.nodes.length > 8 ? 22 : 26;
      const treeSet = new Set(f.treeEdges.map(([u, v]) => tr.undirected ? [u, v].sort().join('|') : `${u}|${v}`));
      const edgeKey = (u, v) => tr.undirected ? [u, v].sort().join('|') : `${u}|${v}`;
      const pairSet = new Set(tr.edges.map(([u, v]) => `${u}|${v}`));
      const showWeights = tr.algo !== 'bfs' && tr.algo !== 'dfs' && tr.algo !== 'topo';

      // Draw edges
      for (const [u, v, w] of tr.edges) {
        const p1 = pos[u], p2 = pos[v];
        if (!p1 || !p2) continue;
        const dx = p2[0] - p1[0], dy = p2[1] - p1[1];
        const dist = Math.hypot(dx, dy) || 1;
        const ux = dx / dist, uy = dy / dist;
        const isBidirectional = !tr.undirected && pairSet.has(`${v}|${u}`);
        const curveOff = isBidirectional ? 22 : 0;

        const isActive = f.activeEdge && (
          (f.activeEdge.u === u && f.activeEdge.v === v) ||
          (tr.undirected && f.activeEdge.u === v && f.activeEdge.v === u)
        );
        const isTree = treeSet.has(edgeKey(u, v));
        const col = isActive
          ? (f.activeEdge.rejected ? cBad : f.activeEdge.relaxed ? cDone : cFront)
          : isTree ? cEdgeTree : '#4c5b75';
        const sw = isActive ? 3.8 : isTree ? 3.0 : 1.7;
        const op = isActive ? 1 : isTree ? 0.92 : 0.55;

        const sx = p1[0] + ux * (R + 2), sy = p1[1] + uy * (R + 2);
        const ex = p2[0] - ux * (R + (tr.undirected ? 2 : 6)), ey = p2[1] - uy * (R + (tr.undirected ? 2 : 6));
        const mx = (sx + ex) / 2 - uy * curveOff;
        const my = (sy + ey) / 2 + ux * curveOff;
        const markerKey = isActive ? (f.activeEdge.rejected ? 'lmax' : f.activeEdge.relaxed ? 'grad' : 'kappa') : isTree ? 'path' : 'muted';

        if (curveOff) {
          svg.h('path', {
            d: `M ${sx} ${sy} Q ${mx} ${my} ${ex} ${ey}`,
            fill: 'none', stroke: col, 'stroke-width': sw, opacity: op,
            'marker-end': tr.undirected ? undefined : `url(#ah_${markerKey})`
          }, g);
        } else {
          const attrs = { x1: sx, y1: sy, x2: ex, y2: ey, stroke: col, 'stroke-width': sw, opacity: op };
          if (!tr.undirected) attrs['marker-end'] = `url(#ah_${markerKey})`;
          svg.h('line', attrs, g);
        }

        if (showWeights) {
          const lxPos = curveOff ? (sx + 2 * mx + ex) / 4 : (sx + ex) / 2;
          const lyPos = curveOff ? (sy + 2 * my + ey) / 4 : (sy + ey) / 2;
          const wStr = fmt(w);
          const pw = Math.max(22, wStr.length * 8 + 10);
          svg.h('rect', { x: lxPos - pw / 2, y: lyPos - 10, width: pw, height: 20, rx: 6, fill: '#0b0f19', stroke: col, 'stroke-width': 1.1 }, g);
          svg.text(g, lxPos, lyPos + 4, wStr, w < 0 ? cBad : (isActive || isTree ? col : C.ink), 12, 'middle', { 'font-weight': 700 });
        }
      }

      // Draw nodes
      const visitedSet = new Set(f.visited);
      const frontierSet = new Set(f.frontier.map(x => x.id));
      for (const n of tr.nodes) {
        const [cx, cy] = pos[n.id];
        const isAct = f.activeNode === n.id;
        const isVis = visitedSet.has(n.id);
        const isFront = frontierSet.has(n.id);
        const stroke = isAct ? cAct : isVis ? cDone : isFront ? cFront : '#394861';
        const fill = isAct ? '#162b40' : isVis ? '#122823' : isFront ? '#2b2412' : '#131b2b';

        if (isAct) {
          svg.h('circle', { cx, cy, r: R + 5, fill: 'none', stroke: cAct, 'stroke-width': 2, opacity: 0.6 }, g);
        }
        svg.h('circle', { cx, cy, r: R, fill, stroke, 'stroke-width': isAct ? 3 : 2 }, g);
        svg.text(g, cx, cy - 2, n.label, C.ink, 15, 'middle', { 'font-weight': 700 });

        let subTxt = '';
        let subCol = C.muted;
        if (tr.algo === 'dijkstra' || tr.algo === 'bellman_ford' || tr.algo === 'bfs' || tr.algo === 'prim') {
          const dv = f.dist[n.id];
          subTxt = tr.algo === 'bfs' ? (Number.isFinite(dv) ? `L=${dv}` : 'L=∞') : (Number.isFinite(dv) ? `d=${fmt(dv)}` : 'd=∞');
          subCol = Number.isFinite(dv) ? (isVis ? cDone : cFront) : C.muted;
        } else if (tr.algo === 'dfs') {
          const dv = f.dist[n.id];
          subTxt = Number.isFinite(dv) ? `#${dv}` : '-';
          subCol = Number.isFinite(dv) ? cDone : C.muted;
        } else if (tr.algo === 'topo') {
          subTxt = `in=${f.dist[n.id]}`;
          subCol = f.dist[n.id] === 0 ? cFront : C.muted;
        } else if (tr.algo === 'kruskal') {
          subTxt = isVis ? 'MST' : 'set';
          subCol = isVis ? cDone : C.muted;
        }
        svg.text(g, cx, cy + 14, subTxt, subCol, 11.5, 'middle', { 'font-weight': 600 });
      }

      // Frontier / Order strip above footer
      const stripY = H - 104;
      svg.h('rect', { x: 24, y: stripY, width: W - 48, height: 38, rx: 8, fill: '#101827', stroke: '#2c3950' }, g);
      const fLabel = tr.algo === 'dijkstra' || tr.algo === 'prim' ? 'PQ Frontier: ' :
        tr.algo === 'bfs' || tr.algo === 'topo' ? 'Queue: ' :
          tr.algo === 'dfs' ? 'Stack: ' :
            tr.algo === 'kruskal' ? 'Next Edges: ' : 'Reached: ';
      const fBody = f.frontier.length
        ? f.frontier.slice(0, 7).map(x => x.key != null ? `${x.id}:${fmt(x.key)}` : x.id).join('  ')
        : '(empty)';
      svg.text(g, 38, stripY + 24, fLabel + fBody, cFront, 13.5, 'start', { 'font-weight': 600 });
      const rightSummary = (tr.algo === 'prim' || tr.algo === 'kruskal')
        ? `MST weight = ${fmt(f.mstWeight)}`
        : `Order: [${f.order.join(' → ') || '-'}]`;
      svg.text(g, W - 38, stripY + 24, rightSummary, cDone, 13.5, 'end', { 'font-weight': 600 });

      // Step narration banner at bottom
      const footY = H - 56;
      svg.h('rect', { x: 24, y: footY, width: W - 48, height: 40, rx: 8, fill: '#0f1523', stroke: f.negCycle || f.hasCycle ? cBad : '#2c3950' }, g);
      svg.text(g, W / 2, footY + 25, f.note, f.negCycle || f.hasCycle ? cBad : C.ink, 14, 'middle', { 'font-weight': 600 });
    };
  }

  MT.registerTool('graph_algo', {
    at: 'main',
    props: {
      algo: E('dijkstra', ALGOS),
      source: S('S', 16),
      step: N(0, 0, 40)
    },
    fields: ['nodes', 'edges', 'directed'],
    math: { graphAlgoTrace },
    validate,
    quantities,
    build
  });
})(typeof window !== 'undefined' ? window : globalThis);
