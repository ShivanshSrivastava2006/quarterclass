/* tree_balance.js - MathTools plugin: BST, AVL Rotations, Min/Max Heap & Segment Tree */
(function (root) {
  'use strict';
  const MT = (root && root.MT) || (typeof require === 'function' ? require('../mt.js') : null);
  if (!MT || !MT.registerTool) return;
  const { clamp, isNum, fmt } = MT;
  const { N, E } = MT.schema;

  const KINDS = ['bst', 'avl', 'min_heap', 'max_heap', 'segment_tree'];

  const DEFAULT_OPS = {
    avl: [['insert', 30], ['insert', 20], ['insert', 10], ['insert', 25], ['insert', 40], ['insert', 50], ['insert', 45]],
    bst: [['insert', 30], ['insert', 20], ['insert', 40], ['insert', 10], ['insert', 25], ['insert', 50], ['delete', 20]],
    min_heap: [['insert', 35], ['insert', 20], ['insert', 42], ['insert', 10], ['insert', 25], ['insert', 8], ['delete', 0]],
    max_heap: [['insert', 12], ['insert', 28], ['insert', 19], ['insert', 45], ['insert', 33], ['insert', 50], ['delete', 0]],
    segment_tree: [['insert', 2], ['insert', 5], ['insert', 1], ['insert', 4], ['insert', 9], ['insert', 3], ['query', 1, 4], ['insert', 2, 7], ['query', 1, 4]]
  };

  function cleanOps(rawOps, kind) {
    const fallback = DEFAULT_OPS[kind] || DEFAULT_OPS.avl;
    if (!Array.isArray(rawOps) || !rawOps.length) return fallback.map(x => x.slice());
    const out = [];
    for (const item of rawOps.slice(0, 12)) {
      if (isNum(item)) {
        out.push(['insert', clamp(Math.round(item), -999, 999)]);
      } else if (Array.isArray(item) && item.length >= 1) {
        const op = typeof item[0] === 'string' ? item[0].trim().toLowerCase() : 'insert';
        if (!['insert', 'delete', 'query', 'update'].includes(op)) continue;
        const v1 = isNum(item[1]) ? clamp(Math.round(item[1]), -999, 999) : 0;
        if (item.length >= 3 && isNum(item[2])) {
          out.push([op, v1, clamp(Math.round(item[2]), -999, 999)]);
        } else {
          out.push([op, v1]);
        }
      } else if (item && typeof item === 'object') {
        const op = typeof item.op === 'string' ? item.op.trim().toLowerCase() : 'insert';
        if (!['insert', 'delete', 'query', 'update'].includes(op)) continue;
        if (op === 'query' && isNum(item.l) && isNum(item.r)) {
          out.push(['query', clamp(Math.round(item.l), 0, 11), clamp(Math.round(item.r), 0, 11)]);
        } else if ((op === 'update' || op === 'insert') && isNum(item.idx) && isNum(item.val)) {
          out.push([op, clamp(Math.round(item.idx), 0, 11), clamp(Math.round(item.val), -999, 999)]);
        } else {
          const v = isNum(item.val) ? clamp(Math.round(item.val), -999, 999) : 0;
          out.push([op, v]);
        }
      }
    }
    return out.length ? out : fallback.map(x => x.slice());
  }

  // ---------- BST / AVL helpers ----------
  function hOf(n) { return n ? n.h : 0; }
  function bfOf(n) { return n ? hOf(n.l) - hOf(n.r) : 0; }
  function updH(n) { if (n) n.h = 1 + Math.max(hOf(n.l), hOf(n.r)); return n; }

  function cloneTree(n) {
    if (!n) return null;
    return { v: n.v, h: n.h, bf: bfOf(n), l: cloneTree(n.l), r: cloneTree(n.r) };
  }

  function treeStats(n) {
    if (!n) return { count: 0, height: 0, maxAbsBf: 0, inorder: [] };
    const L = treeStats(n.l), R = treeStats(n.r);
    const bf = Math.abs(bfOf(n));
    return {
      count: 1 + L.count + R.count,
      height: 1 + Math.max(L.height, R.height),
      maxAbsBf: Math.max(bf, L.maxAbsBf, R.maxAbsBf),
      inorder: [...L.inorder, n.v, ...R.inorder]
    };
  }

  function rotRight(y) {
    const x = y.l;
    y.l = x.r;
    x.r = y;
    updH(y);
    updH(x);
    return x;
  }

  function rotLeft(x) {
    const y = x.r;
    x.r = y.l;
    y.l = x;
    updH(x);
    updH(y);
    return y;
  }

  function bstInsert(node, val) {
    if (!node) return { v: val, h: 1, l: null, r: null };
    if (val < node.v) node.l = bstInsert(node.l, val);
    else if (val > node.v) node.r = bstInsert(node.r, val);
    return updH(node);
  }

  function bstDelete(node, val) {
    if (!node) return null;
    if (val < node.v) node.l = bstDelete(node.l, val);
    else if (val > node.v) node.r = bstDelete(node.r, val);
    else {
      if (!node.l) return node.r;
      if (!node.r) return node.l;
      let succ = node.r;
      while (succ.l) succ = succ.l;
      node.v = succ.v;
      node.r = bstDelete(node.r, succ.v);
    }
    return updH(node);
  }

  function findFirstImbalance(node) {
    if (!node) return null;
    const left = findFirstImbalance(node.l);
    if (left) return left;
    const right = findFirstImbalance(node.r);
    if (right) return right;
    const bf = bfOf(node);
    if (Math.abs(bf) > 1) {
      let rot = '';
      if (bf > 1) rot = bfOf(node.l) >= 0 ? 'LL (Right Rotate)' : 'LR (Left-Right Rotate)';
      else rot = bfOf(node.r) <= 0 ? 'RR (Left Rotate)' : 'RL (Right-Left Rotate)';
      return { val: node.v, bf, rot };
    }
    return null;
  }

  function avlRebalance(node, log) {
    if (!node) return null;
    node.l = avlRebalance(node.l, log);
    node.r = avlRebalance(node.r, log);
    updH(node);
    const bf = bfOf(node);
    if (bf > 1) {
      if (bfOf(node.l) < 0) {
        node.l = rotLeft(node.l);
        const res = rotRight(node);
        log.push({ type: 'LR', pivot: node.v, promoted: res.v });
        return res;
      }
      const res = rotRight(node);
      log.push({ type: 'LL', pivot: node.v, promoted: res.v });
      return res;
    }
    if (bf < -1) {
      if (bfOf(node.r) > 0) {
        node.r = rotRight(node.r);
        const res = rotLeft(node);
        log.push({ type: 'RL', pivot: node.v, promoted: res.v });
        return res;
      }
      const res = rotLeft(node);
      log.push({ type: 'RR', pivot: node.v, promoted: res.v });
      return res;
    }
    return node;
  }

  function heapToTree(arr, idx) {
    if (idx >= arr.length) return null;
    const l = heapToTree(arr, 2 * idx + 1);
    const r = heapToTree(arr, 2 * idx + 2);
    const h = 1 + Math.max(l ? l.h : 0, r ? r.h : 0);
    return { v: arr[idx], idx, h, bf: (l ? l.h : 0) - (r ? r.h : 0), l, r };
  }

  function treeBalanceTrace(kindRaw, rawOps) {
    const kind = KINDS.includes(kindRaw) ? kindRaw : 'avl';
    const ops = cleanOps(rawOps, kind);
    const frames = [];
    const push = f => { if (frames.length <= 24) frames.push(f); };

    if (kind === 'bst' || kind === 'avl') {
      let rootNode = null;
      let rotations = 0;

      push({
        kind, tree: null, array: null, highlightVals: [], badVals: [], goodVals: [],
        rotations: 0, querySum: null, phase: 'init',
        stats: { count: 0, height: 0, maxAbsBf: 0, inorder: [] },
        note: `Empty ${kind.toUpperCase()} initialized. Step through ${ops.length} operations.`
      });

      for (const op of ops) {
        const [action, val] = op;
        if (action === 'query') {
          const st = treeStats(rootNode);
          const found = st.inorder.includes(val);
          push({
            kind, tree: cloneTree(rootNode), array: null, highlightVals: [val], badVals: [],
            goodVals: found ? [val] : [], rotations, querySum: found ? val : 0, phase: 'query',
            stats: st,
            note: `Search ${val}: ${found ? 'found in tree' : 'not present'}.`
          });
          continue;
        }
        if (action === 'insert') rootNode = bstInsert(rootNode, val);
        else if (action === 'delete') rootNode = bstDelete(rootNode, val);

        const preStats = treeStats(rootNode);
        if (kind === 'avl') {
          const imb = findFirstImbalance(rootNode);
          if (imb) {
            push({
              kind, tree: cloneTree(rootNode), array: null, highlightVals: [val],
              badVals: [imb.val], goodVals: [], rotations, querySum: null, phase: 'imbalance',
              stats: preStats,
              note: `${action}(${val}) breaks AVL at node ${imb.val} (bf=${imb.bf > 0 ? '+' : ''}${imb.bf}) ⇒ needs ${imb.rot}!`
            });
            const rlog = [];
            rootNode = avlRebalance(rootNode, rlog);
            rotations += rlog.length;
            const postStats = treeStats(rootNode);
            const lastRot = rlog[rlog.length - 1];
            push({
              kind, tree: cloneTree(rootNode), array: null, highlightVals: [],
              badVals: [], goodVals: lastRot ? [lastRot.promoted] : [], rotations, querySum: null, phase: 'rotated',
              stats: postStats,
              note: `Applied ${lastRot ? lastRot.type : 'AVL'} rotation at ${lastRot ? lastRot.pivot : ''}: promoted ${lastRot ? lastRot.promoted : ''}; all |bf| ≤ 1.`
            });
          } else {
            push({
              kind, tree: cloneTree(rootNode), array: null, highlightVals: [val],
              badVals: [], goodVals: [], rotations, querySum: null, phase: action,
              stats: preStats,
              note: `${action}(${val}): tree stays balanced (height=${preStats.height}, max|bf|=${preStats.maxAbsBf}).`
            });
          }
        } else {
          push({
            kind, tree: cloneTree(rootNode), array: null, highlightVals: [val],
            badVals: preStats.maxAbsBf > 1 ? [rootNode ? rootNode.v : val] : [], goodVals: [],
            rotations: 0, querySum: null, phase: action,
            stats: preStats,
            note: `BST ${action}(${val}): height=${preStats.height}, max|bf|=${preStats.maxAbsBf}${preStats.maxAbsBf > 1 ? ' (skewed without rotations)' : ''}.`
          });
        }
      }
      const last = frames[frames.length - 1];
      return { kind, ops, frames, totalSteps: Math.max(0, frames.length - 1), finalStats: last.stats, finalTree: last.tree, finalArray: null, rotations };
    }

    if (kind === 'min_heap' || kind === 'max_heap') {
      const isMin = kind === 'min_heap';
      const better = (a, b) => (isMin ? a < b : a > b);
      const heap = [];
      let swaps = 0;

      const heapStats = () => ({
        count: heap.length,
        height: heap.length ? Math.floor(Math.log2(heap.length)) + 1 : 0,
        maxAbsBf: 0,
        inorder: heap.slice()
      });

      push({
        kind, tree: null, array: [], highlightIdxs: [], badIdxs: [], goodIdxs: [],
        rotations: 0, querySum: null, phase: 'init', stats: heapStats(),
        note: `Empty ${isMin ? 'Min-Heap' : 'Max-Heap'} initialized. Parent i has children 2i+1 and 2i+2.`
      });

      for (const op of ops) {
        const [action, val] = op;
        if (action === 'insert') {
          heap.push(val);
          let cur = heap.length - 1;
          push({
            kind, tree: heapToTree(heap, 0), array: heap.slice(), highlightIdxs: [cur],
            badIdxs: [], goodIdxs: [], rotations: swaps, querySum: null, phase: 'insert', stats: heapStats(),
            note: `Append ${val} at index ${cur}; check heap order with parent.`
          });
          while (cur > 0) {
            const par = Math.floor((cur - 1) / 2);
            if (better(heap[cur], heap[par])) {
              const tmp = heap[cur]; heap[cur] = heap[par]; heap[par] = tmp;
              swaps++;
              push({
                kind, tree: heapToTree(heap, 0), array: heap.slice(), highlightIdxs: [par],
                badIdxs: [], goodIdxs: [par, cur], rotations: swaps, querySum: null, phase: 'sift_up', stats: heapStats(),
                note: `Sift-up swap idx ${cur} ↔ parent ${par} (${heap[par]} rises above ${heap[cur]}).`
              });
              cur = par;
            } else break;
          }
        } else if (action === 'delete' && heap.length > 0) {
          const popped = heap[0];
          const last = heap.pop();
          if (heap.length > 0) {
            heap[0] = last;
            let cur = 0;
            push({
              kind, tree: heapToTree(heap, 0), array: heap.slice(), highlightIdxs: [0],
              badIdxs: [0], goodIdxs: [], rotations: swaps, querySum: popped, phase: 'delete', stats: heapStats(),
              note: `Pop root ${popped}; move last element ${last} to index 0 and sift down.`
            });
            while (true) {
              const l = 2 * cur + 1, r = 2 * cur + 2;
              let best = cur;
              if (l < heap.length && better(heap[l], heap[best])) best = l;
              if (r < heap.length && better(heap[r], heap[best])) best = r;
              if (best !== cur) {
                const tmp = heap[cur]; heap[cur] = heap[best]; heap[best] = tmp;
                swaps++;
                push({
                  kind, tree: heapToTree(heap, 0), array: heap.slice(), highlightIdxs: [best],
                  badIdxs: [], goodIdxs: [cur, best], rotations: swaps, querySum: popped, phase: 'sift_down', stats: heapStats(),
                  note: `Sift-down swap idx ${cur} ↔ child ${best} (${heap[cur]} promoted).`
                });
                cur = best;
              } else break;
            }
          } else {
            push({
              kind, tree: null, array: [], highlightIdxs: [], badIdxs: [], goodIdxs: [],
              rotations: swaps, querySum: popped, phase: 'delete', stats: heapStats(),
              note: `Popped last root ${popped}; heap is now empty.`
            });
          }
        }
      }
      const last = frames[frames.length - 1];
      return { kind, ops, frames, totalSteps: Math.max(0, frames.length - 1), finalStats: last.stats, finalTree: last.tree, finalArray: heap.slice(), rotations: swaps };
    }

    // segment_tree
    const initVals = [];
    const postOps = [];
    let building = true;
    for (const op of ops) {
      if (building && op[0] === 'insert' && op.length === 2 && initVals.length < 8) {
        initVals.push(op[1]);
      } else {
        building = false;
        postOps.push(op);
      }
    }
    const baseArr = initVals.length >= 2 ? initVals : [2, 5, 1, 4, 9, 3];
    const arr = baseArr.slice();
    const n = arr.length;

    function buildSeg(l, r, id) {
      if (l === r) return { id, lBound: l, rBound: r, v: arr[l], h: 1, bf: 0, l: null, r: null };
      const mid = Math.floor((l + r) / 2);
      const left = buildSeg(l, mid, id * 2);
      const right = buildSeg(mid + 1, r, id * 2 + 1);
      return { id, lBound: l, rBound: r, v: left.v + right.v, h: 1 + Math.max(left.h, right.h), bf: left.h - right.h, l: left, r: right };
    }

    function querySeg(node, ql, qr, coverIds, partialIds) {
      if (!node || qr < node.lBound || ql > node.rBound) return 0;
      if (ql <= node.lBound && node.rBound <= qr) {
        coverIds.push(node.id);
        return node.v;
      }
      partialIds.push(node.id);
      return querySeg(node.l, ql, qr, coverIds, partialIds) + querySeg(node.r, ql, qr, coverIds, partialIds);
    }

    let segRoot = buildSeg(0, n - 1, 1);
    let updates = 0;
    const makeStats = () => ({ count: 2 * n - 1, height: segRoot.h, maxAbsBf: 0, inorder: arr.slice() });

    push({
      kind, tree: segRoot, array: arr.slice(), highlightIds: [], badIds: [], goodIds: [],
      rotations: 0, querySum: segRoot.v, phase: 'build', stats: makeStats(),
      note: `Built Sum Segment Tree over [${arr.join(', ')}]: total sum [0..${n - 1}] = ${segRoot.v}.`
    });

    for (const op of postOps) {
      if (op[0] === 'query') {
        const ql = clamp(Math.min(op[1], op[2] != null ? op[2] : op[1]), 0, n - 1);
        const qr = clamp(Math.max(op[1], op[2] != null ? op[2] : op[1]), 0, n - 1);
        const coverIds = [], partialIds = [];
        const sum = querySeg(segRoot, ql, qr, coverIds, partialIds);
        push({
          kind, tree: segRoot, array: arr.slice(), highlightIds: partialIds, badIds: [], goodIds: coverIds,
          rotations: updates, querySum: sum, phase: 'query', stats: makeStats(),
          note: `Range query sum[${ql}..${qr}] = ${sum} using ${coverIds.length} covering node(s) in O(log n).`
        });
      } else if ((op[0] === 'update' || op[0] === 'insert') && op.length >= 3) {
        const idx = clamp(op[1], 0, n - 1);
        const newVal = op[2];
        const oldVal = arr[idx];
        arr[idx] = newVal;
        updates++;
        segRoot = buildSeg(0, n - 1, 1);
        const pathIds = [];
        let cur = segRoot;
        while (cur) {
          pathIds.push(cur.id);
          if (cur.lBound === cur.rBound) break;
          const mid = Math.floor((cur.lBound + cur.rBound) / 2);
          cur = idx <= mid ? cur.l : cur.r;
        }
        push({
          kind, tree: segRoot, array: arr.slice(), highlightIds: pathIds, badIds: [], goodIds: [pathIds[pathIds.length - 1]],
          rotations: updates, querySum: segRoot.v, phase: 'update', stats: makeStats(),
          note: `Update arr[${idx}]: ${oldVal} → ${newVal}; recompute ${pathIds.length} ancestor sums along root path.`
        });
      }
    }

    const last = frames[frames.length - 1];
    return { kind, ops, frames, totalSteps: Math.max(0, frames.length - 1), finalStats: last.stats, finalTree: last.tree, finalArray: arr.slice(), rotations: updates };
  }

  function layoutTree(rootNode, W, topY, botY, kind) {
    if (!rootNode) return { nodes: [], edges: [] };
    // Assign in-order x slot and depth y so no two nodes can overlap
    const flat = [];
    let xCounter = 0;
    let maxDepth = 0;
    function walk(node, depth, parentRef) {
      if (!node) return null;
      maxDepth = Math.max(maxDepth, depth);
      const leftRef = walk(node.l, depth + 1, null);
      const entry = { node, depth, xSlot: xCounter++, parent: null, left: leftRef, right: null };
      if (leftRef) leftRef.parent = entry;
      flat.push(entry);
      const rightRef = walk(node.r, depth + 1, entry);
      entry.right = rightRef;
      if (rightRef) rightRef.parent = entry;
      return entry;
    }
    walk(rootNode, 0, null);

    const padX = 56;
    const count = Math.max(1, flat.length);
    const uw = W - padX * 2;
    const uh = Math.max(60, botY - topY);
    const isHeap = kind === 'min_heap' || kind === 'max_heap';
    const nodes = flat.map(e => {
      let x;
      if (isHeap && e.node.idx != null) {
        const d = e.depth;
        const posInLevel = e.node.idx - ((1 << d) - 1);
        x = padX + ((posInLevel + 0.5) / (1 << d)) * uw;
      } else if (count === 1) {
        x = W / 2;
      } else if (count <= 4) {
        x = padX + ((e.xSlot + 0.5) / count) * uw;
      } else {
        x = padX + (e.xSlot / (count - 1)) * uw;
      }
      const y = maxDepth === 0 ? topY + uh * 0.35 : topY + (e.depth / maxDepth) * uh;
      return { ...e, x, y };
    });
    const byEntry = new Map(flat.map((e, i) => [e, nodes[i]]));
    const edges = [];
    for (const nd of nodes) {
      if (nd.left) edges.push([nd, byEntry.get(nd.left)]);
      if (nd.right) edges.push([nd, byEntry.get(nd.right)]);
    }
    return { nodes, edges, maxDepth };
  }

  function validate(tool, raw) {
    tool.ops = cleanOps(raw.ops, tool.props.kind);
    return true;
  }

  function quantities(tool, p) {
    const tr = treeBalanceTrace(p.kind, tool.ops);
    const idx = clamp(Math.round(p.step), 0, tr.frames.length - 1);
    const f = tr.frames[idx];
    return {
      step: String(idx),
      total_steps: String(tr.totalSteps),
      node_count: String(f.stats.count),
      height: String(f.stats.height),
      max_abs_bf: String(f.stats.maxAbsBf),
      rotations: String(f.rotations),
      is_balanced: f.stats.maxAbsBf <= 1 ? 'Yes' : 'No',
      root_val: f.tree ? String(f.tree.v) : '-',
      query_sum: f.querySum != null ? String(f.querySum) : '-'
    };
  }

  function build(host, tool, C, svg) {
    const W = tool.wide ? 1236 : 760, H = 600;
    const el = svg.h('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}` }, host);
    const g = svg.h('g', {}, el);

    const KIND_TITLE = {
      bst: 'Binary Search Tree (Unbalanced)',
      avl: 'AVL Self-Balancing Tree',
      min_heap: 'Binary Min-Heap',
      max_heap: 'Binary Max-Heap',
      segment_tree: 'Sum Segment Tree'
    };

    return props => {
      const tr = treeBalanceTrace(props.kind, tool.ops);
      const idx = clamp(Math.round(props.step), 0, tr.frames.length - 1);
      const f = tr.frames[idx];
      g.textContent = '';

      const cGood = C.grad || '#7bd88f';
      const cAct = C.kappa || '#ffd166';
      const cInfo = C.lmin || '#4dd2ff';
      const cBad = C.lmax || '#ff6b6b';

      svg.text(g, 24, 34, KIND_TITLE[tr.kind] || tr.kind, C.ink, 18, 'start', { 'font-weight': 700 });
      svg.text(g, W - 24, 34, `Step ${idx} / ${tr.totalSteps}`, cAct, 15, 'end', { 'font-weight': 700 });

      // Invariant badge strip
      const invOk = tr.kind === 'avl' ? f.stats.maxAbsBf <= 1 : true;
      const badgeTxt = tr.kind === 'avl'
        ? (invOk ? `AVL OK: max|bf| = ${f.stats.maxAbsBf} ≤ 1  |  Rotations: ${f.rotations}` : `IMBALANCE: |bf| = ${f.stats.maxAbsBf} > 1`)
        : tr.kind === 'bst'
          ? `Height = ${f.stats.height}  |  Nodes = ${f.stats.count}  |  max|bf| = ${f.stats.maxAbsBf}`
          : tr.kind === 'segment_tree'
            ? `Leaves = ${f.array ? f.array.length : 0}  |  Root Sum = ${f.tree ? f.tree.v : 0}${f.querySum != null ? `  |  Query = ${f.querySum}` : ''}`
            : `Heap Size = ${f.stats.count}  |  Root = ${f.tree ? f.tree.v : '-'}  |  Swaps = ${f.rotations}`;
      svg.text(g, 24, 58, badgeTxt, invOk ? cGood : cBad, 13.5, 'start', { 'font-weight': 600 });

      const hasArray = Array.isArray(f.array);
      const treeTop = 98;
      const treeBot = hasArray ? H - 170 : H - 96;
      const lay = layoutTree(f.tree, W, treeTop, treeBot, tr.kind);
      const R = lay.nodes.length > 10 ? 19 : (tr.kind === 'segment_tree' ? 23 : 24);

      if (!f.tree) {
        svg.text(g, W / 2, (treeTop + treeBot) / 2, '(empty tree — advance step to insert)', C.muted, 16, 'middle');
      } else {
        // Edges
        for (const [pNd, cNd] of lay.edges) {
          const dx = cNd.x - pNd.x, dy = cNd.y - pNd.y, d = Math.hypot(dx, dy) || 1;
          svg.h('line', {
            x1: pNd.x + (dx / d) * R, y1: pNd.y + (dy / d) * R,
            x2: cNd.x - (dx / d) * R, y2: cNd.y - (dy / d) * R,
            stroke: '#4c5b75', 'stroke-width': 2.2
          }, g);
        }

        const hlVals = new Set(f.highlightVals || []);
        const badVals = new Set(f.badVals || []);
        const goodVals = new Set(f.goodVals || []);
        const hlIdxs = new Set(f.highlightIdxs || []);
        const badIdxs = new Set(f.badIdxs || []);
        const goodIdxs = new Set(f.goodIdxs || []);
        const hlIds = new Set(f.highlightIds || []);
        const goodIds = new Set(f.goodIds || []);

        for (const nd of lay.nodes) {
          const node = nd.node;
          const isBad = badVals.has(node.v) || badIdxs.has(node.idx);
          const isGood = goodVals.has(node.v) || goodIdxs.has(node.idx) || goodIds.has(node.id);
          const isHl = hlVals.has(node.v) || hlIdxs.has(node.idx) || hlIds.has(node.id);

          const stroke = isBad ? cBad : isGood ? cGood : isHl ? cAct : cInfo;
          const fill = isBad ? '#3a161d' : isGood ? '#153124' : isHl ? '#332910' : '#131b2b';
          const sw = isBad || isGood || isHl ? 3 : 2;

          if (tr.kind === 'segment_tree') {
            const bw = 54, bh = 38;
            svg.h('rect', { x: nd.x - bw / 2, y: nd.y - bh / 2, width: bw, height: bh, rx: 8, fill, stroke, 'stroke-width': sw }, g);
            svg.text(g, nd.x, nd.y - 1, String(node.v), C.ink, 14, 'middle', { 'font-weight': 700 });
            svg.text(g, nd.x, nd.y + 13, `[${node.lBound}..${node.rBound}]`, isGood ? cGood : C.muted, 10.5, 'middle');
          } else {
            svg.h('circle', { cx: nd.x, cy: nd.y, r: R, fill, stroke, 'stroke-width': sw }, g);
            svg.text(g, nd.x, nd.y + 5, String(node.v), C.ink, 15, 'middle', { 'font-weight': 700 });

            if (tr.kind === 'avl' || tr.kind === 'bst') {
              const bf = node.bf;
              const bfStr = bf > 0 ? `+${bf}` : String(bf);
              const bfCol = Math.abs(bf) > 1 ? cBad : bf === 0 ? cGood : cInfo;
              const bx = nd.x + R + 2, by = nd.y - R + 2;
              svg.h('rect', { x: bx - 4, y: by - 11, width: 26, height: 16, rx: 5, fill: '#0b0f19', stroke: bfCol, 'stroke-width': 1 }, g);
              svg.text(g, bx + 9, by + 1, bfStr, bfCol, 10.5, 'middle', { 'font-weight': 700 });
            } else if (node.idx != null) {
              svg.text(g, nd.x, nd.y + R + 13, `[${node.idx}]`, C.muted, 11, 'middle');
            }
          }
        }
      }

      // Contiguous array strip for heaps & segment tree
      if (hasArray) {
        const arrY = H - 122;
        const arr = f.array;
        const n = Math.max(1, arr.length);
        const cw = Math.min(62, Math.floor((W - 140) / n));
        const totalW = cw * arr.length;
        const ax0 = Math.floor((W - totalW) / 2);
        svg.text(g, 24, arrY + 22, tr.kind === 'segment_tree' ? 'Base array:' : 'Heap array:', C.muted, 13, 'start', { 'font-weight': 600 });
        arr.forEach((v, i) => {
          const x = ax0 + i * cw;
          const isGood = (f.goodIdxs || []).includes(i);
          const isHl = (f.highlightIdxs || []).includes(i);
          const stroke = isGood ? cGood : isHl ? cAct : '#394861';
          svg.h('rect', { x: x + 2, y: arrY, width: cw - 4, height: 34, rx: 6, fill: '#131b2b', stroke, 'stroke-width': isGood || isHl ? 2.4 : 1.3 }, g);
          svg.text(g, x + cw / 2, arrY + 22, String(v), C.ink, 14, 'middle', { 'font-weight': 700 });
          svg.text(g, x + cw / 2, arrY + 48, String(i), C.muted, 11, 'middle');
        });
      }

      // Bottom narration banner
      const footY = H - 56;
      svg.h('rect', { x: 24, y: footY, width: W - 48, height: 40, rx: 8, fill: '#0f1523', stroke: f.phase === 'imbalance' ? cBad : f.phase === 'rotated' ? cGood : '#2c3950' }, g);
      svg.text(g, W / 2, footY + 25, f.note, f.phase === 'imbalance' ? cBad : f.phase === 'rotated' ? cGood : C.ink, 13.8, 'middle', { 'font-weight': 600 });
    };
  }

  MT.registerTool('tree_balance', {
    at: 'main',
    props: {
      kind: E('avl', KINDS),
      step: N(0, 0, 24)
    },
    fields: ['ops'],
    math: { treeBalanceTrace },
    validate,
    quantities,
    build
  });
})(typeof window !== 'undefined' ? window : globalThis);
