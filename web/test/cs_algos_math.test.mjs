/* Unit-oracle tests for the 4 cs_algos pilot tools (deterministic math & invariants). */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';

const require = createRequire(import.meta.url);
const MT = require('../mathtools/mt.js');

const CS_ALGOS_TOOLS = ['graph_algo', 'dp_table', 'tree_balance', 'array_sort_ptr'];
for (const name of CS_ALGOS_TOOLS) {
  // Verify browser-style global registration in a clean VM context (matching whiteboard script tags)
  const url = new URL(`../mathtools/tools/${name}.js`, import.meta.url);
  const vmMT = { ...MT, TOOLS: { ...MT.TOOLS }, M: { ...MT.M }, registerTool: (n, d) => { vmMT.TOOLS[n] = d; return true; } };
  runInNewContext(fs.readFileSync(url, 'utf8'), { MT: vmMT }, { filename: url.pathname });
  assert.ok(Object.hasOwn(vmMT.TOOLS, name), `${name} did not register in browser-like VM`);
  // Register into main realm MT for direct deepStrictEqual oracle assertions
  require(`../mathtools/tools/${name}.js`);
  assert.ok(Object.hasOwn(MT.TOOLS, name), `${name} did not register via require`);
}

const { M, validate } = MT;

// 1. Validate all 4 golden examples cleanly with 0 warnings and >= 3 steps
for (const name of CS_ALGOS_TOOLS) {
  const raw = JSON.parse(fs.readFileSync(new URL(`../mathtools/examples/${name}.json`, import.meta.url), 'utf8'));
  const checked = validate(raw);
  assert.ok(checked.spec, `${name}: validate returned null`);
  assert.deepEqual(checked.warnings, [], `${name}: unexpected warnings`);
  assert.ok(checked.spec.steps.length >= 3, `${name}: needs >= 3 steps`);
  assert.equal(MT.hash(checked.spec), MT.hash(validate(raw).spec), `${name}: hash not deterministic`);
}

// 2. Oracle tests: graph_algo
{
  const nodes = ['S', 'A', 'B', 'C', 'D', 'T'];
  const edges = [
    ['S', 'A', 4], ['S', 'B', 1], ['B', 'A', 2], ['A', 'D', 2],
    ['B', 'C', 5], ['A', 'C', 4], ['D', 'T', 3], ['C', 'T', 1], ['D', 'C', 1],
  ];

  // Dijkstra exact distances & relaxation
  const dij = M.graphAlgoTrace('dijkstra', nodes, edges, 'S', true);
  assert.deepEqual(dij.finalDist, { S: 0, A: 3, B: 1, C: 6, D: 5, T: 7 });
  assert.equal(dij.order[0], 'S');
  assert.equal(dij.order[1], 'B');
  assert.equal(dij.order[2], 'A');

  // BFS exact hop levels
  const bfs = M.graphAlgoTrace('bfs', nodes, edges, 'S', true);
  assert.deepEqual(bfs.finalDist, { S: 0, A: 1, B: 1, D: 2, C: 2, T: 3 });

  // DFS visits all 6 reachable nodes from S
  const dfs = M.graphAlgoTrace('dfs', nodes, edges, 'S', true);
  assert.equal(dfs.order.length, 6);
  assert.equal(dfs.order[0], 'S');
  assert.equal(new Set(dfs.order).size, 6);

  // Bellman-Ford matches Dijkstra on non-negative graph
  const bf1 = M.graphAlgoTrace('bellman_ford', nodes, edges, 'S', true);
  assert.deepEqual(bf1.finalDist, dij.finalDist);
  assert.equal(bf1.negCycle, false);

  // Bellman-Ford handles negative edge accurately
  const bfNeg = M.graphAlgoTrace('bellman_ford', ['S', 'A', 'B'], [['S', 'A', 4], ['S', 'B', 5], ['B', 'A', -3]], 'S', true);
  assert.deepEqual(bfNeg.finalDist, { S: 0, A: 2, B: 5 });
  assert.equal(bfNeg.negCycle, false);

  // Bellman-Ford detects negative cycle
  const bfCyc = M.graphAlgoTrace('bellman_ford', ['S', 'A', 'B'], [['S', 'A', 1], ['A', 'B', -2], ['B', 'A', -1]], 'S', true);
  assert.equal(bfCyc.negCycle, true);

  // Prim & Kruskal agree on exact MST weight
  // Undirected MST edges: S-B(1), B-A(2), A-D(2), D-C(1), C-T(1) => total 7
  const prim = M.graphAlgoTrace('prim', nodes, edges, 'S', false);
  const kruskal = M.graphAlgoTrace('kruskal', nodes, edges, 'S', false);
  assert.equal(prim.mstWeight, 7);
  assert.equal(kruskal.mstWeight, 7);

  // Topo sort obeys every directed edge (u before v) and detects cycles
  const topo = M.graphAlgoTrace('topo', nodes, edges, 'S', true);
  assert.equal(topo.hasCycle, false);
  assert.equal(topo.order.length, nodes.length);
  const pos = Object.fromEntries(topo.order.map((id, i) => [id, i]));
  for (const [u, v] of edges) assert.ok(pos[u] < pos[v], `topo violation ${u}->${v}`);

  const topoCyc = M.graphAlgoTrace('topo', ['A', 'B', 'C'], [['A', 'B', 1], ['B', 'C', 1], ['C', 'A', 1]], 'A', true);
  assert.equal(topoCyc.hasCycle, true);

  // Object-form nodes & edges (matching strict director schema) produce identical shortest paths
  const objDij = M.graphAlgoTrace(
    'dijkstra',
    [{ id: 'P', label: 'P', x: 0.1, y: 0.5 }, { id: 'Q', label: 'Q', x: 0.5, y: 0.2 }, { id: 'R', label: 'R', x: 0.9, y: 0.5 }],
    [{ u: 'P', v: 'Q', w: 2 }, { u: 'Q', v: 'R', w: 3 }, { u: 'P', v: 'R', w: 9 }],
    'P',
    true
  );
  assert.deepEqual(objDij.finalDist, { P: 0, Q: 2, R: 5 });

  // Hostile inputs never throw
  const hostile = M.graphAlgoTrace('bogus', [null, { id: '' }], [['bad', 'edge', NaN]], 'NOPE');
  assert.ok(hostile.frames.length >= 1);
}

// 3. Oracle tests: dp_table
{
  // Independent Levenshtein reference
  function refEdit(a, b) {
    const dp = Array.from({ length: a.length + 1 }, (_, i) => Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
    for (let i = 1; i <= a.length; i++) {
      for (let j = 1; j <= b.length; j++) {
        dp[i][j] = a[i - 1] === b[j - 1] ? dp[i - 1][j - 1] : 1 + Math.min(dp[i - 1][j - 1], dp[i - 1][j], dp[i][j - 1]);
      }
    }
    return dp[a.length][b.length];
  }
  for (const [a, b] of [['CART', 'MARCH'], ['KITTEN', 'SITTING'], ['ABCD', 'ABCD'], ['A', 'XYZ']]) {
    const r = M.dpTableSolve('edit_dist', a, b);
    assert.equal(r.optimal, refEdit(a, b), `edit_dist ${a}->${b}`);
    assert.deepEqual(r.path[0], [0, 0]);
    assert.deepEqual(r.path[r.path.length - 1], [a.length, b.length]);
  }

  // LCS
  assert.equal(M.dpTableSolve('lcs', 'ABCBD', 'BDCAB').optimal, 3);
  assert.equal(M.dpTableSolve('lcs', 'AGGTAB', 'GXTXAYB').optimal, 4);

  // 0/1 Knapsack vs brute-force 2^n subset oracle
  const wt = [1, 3, 4, 5], val = [1, 4, 5, 7], cap = 7;
  let bfBest = 0;
  for (let mask = 0; mask < (1 << wt.length); mask++) {
    let tw = 0, tv = 0;
    for (let i = 0; i < wt.length; i++) if (mask & (1 << i)) { tw += wt[i]; tv += val[i]; }
    if (tw <= cap && tv > bfBest) bfBest = tv;
  }
  const ks = M.dpTableSolve('knapsack_01', wt, val, cap);
  assert.equal(ks.optimal, bfBest);
  assert.equal(ks.optimal, 9);

  // Coin change: greedy fails on [1, 3, 4] for target 6 (greedy=3, DP=2)
  assert.equal(M.dpTableSolve('coin_change', [1, 3, 4], 6).optimal, 2);
  assert.equal(M.dpTableSolve('coin_change', [2, 4], 5).optimal, -1);

  // Matrix chain multiplication
  assert.equal(M.dpTableSolve('matrix_chain', [10, 30, 5, 60]).optimal, 4500);
  assert.equal(M.dpTableSolve('matrix_chain', [40, 20, 30, 10, 30]).optimal, 26000);

  // Hostile inputs never throw
  const hostileDp = M.dpTableSolve('unknown', null, { bad: true }, -999);
  assert.ok(Number.isFinite(hostileDp.optimal));
}

// 4. Oracle tests: tree_balance
{
  function checkBST(node, lo = -Infinity, hi = Infinity) {
    if (!node) return { ok: true, h: 0, maxBf: 0 };
    if (!(node.v > lo && node.v < hi)) return { ok: false, h: 0, maxBf: 99 };
    const L = checkBST(node.l, lo, node.v);
    const R = checkBST(node.r, node.v, hi);
    return {
      ok: L.ok && R.ok,
      h: 1 + Math.max(L.h, R.h),
      maxBf: Math.max(Math.abs(L.h - R.h), L.maxBf, R.maxBf),
    };
  }

  // AVL: LL, RR, LR, RL rotations + delete
  const avlOps = [
    ['insert', 30], ['insert', 20], ['insert', 10], // LL
    ['insert', 25], ['insert', 40], ['insert', 50], // RR
    ['insert', 45], // RL
    ['insert', 5], ['insert', 7], // LR
    ['delete', 20],
  ];
  const avl = M.treeBalanceTrace('avl', avlOps);
  assert.ok(avl.rotations >= 3, `expected >= 3 rotations, got ${avl.rotations}`);
  for (const f of avl.frames) {
    if (f.phase !== 'imbalance' && f.tree) {
      const st = checkBST(f.tree);
      assert.equal(st.ok, true, `AVL BST invariant failed at ${f.note}`);
      assert.ok(st.maxBf <= 1, `AVL balance invariant failed (maxBf=${st.maxBf}) at ${f.note}`);
    }
  }
  assert.deepEqual(avl.finalStats.inorder, [5, 7, 10, 25, 30, 40, 45, 50]);

  // BST delete 2-child node preserves sorted order
  const bst = M.treeBalanceTrace('bst', [['insert', 30], ['insert', 20], ['insert', 40], ['insert', 10], ['insert', 25], ['delete', 20]]);
  assert.deepEqual(bst.finalStats.inorder, [10, 25, 30, 40]);

  // Min-heap and Max-heap invariant checks
  for (const kind of ['min_heap', 'max_heap']) {
    const tr = M.treeBalanceTrace(kind, [['insert', 35], ['insert', 10], ['insert', 42], ['insert', 5], ['insert', 20], ['delete', 0]]);
    const a = tr.finalArray;
    assert.equal(a.length, 4);
    for (let i = 1; i < a.length; i++) {
      const p = Math.floor((i - 1) / 2);
      if (kind === 'min_heap') assert.ok(a[p] <= a[i], `min_heap broken at ${p}->${i}`);
      else assert.ok(a[p] >= a[i], `max_heap broken at ${p}->${i}`);
    }
  }

  // Segment tree exact range sums before and after point update
  const seg = M.treeBalanceTrace('segment_tree', [
    ['insert', 2], ['insert', 5], ['insert', 1], ['insert', 4], ['insert', 9], ['insert', 3],
    ['query', 1, 4], ['insert', 2, 7], ['query', 1, 4],
  ]);
  const qFrames = seg.frames.filter(f => f.phase === 'query');
  assert.equal(qFrames.length, 2);
  assert.equal(qFrames[0].querySum, 5 + 1 + 4 + 9); // 19
  assert.equal(qFrames[1].querySum, 5 + 7 + 4 + 9); // 25
  function checkSegSums(n) {
    if (!n || (!n.l && !n.r)) return true;
    return n.v === (n.l ? n.l.v : 0) + (n.r ? n.r.v : 0) && checkSegSums(n.l) && checkSegSums(n.r);
  }
  assert.equal(checkSegSums(seg.finalTree), true);

  // Object-form ops (matching strict director schema) including segment_tree query {l,r} and update {idx,val}
  const segObj = M.treeBalanceTrace('segment_tree', [
    { op: 'insert', val: 2 }, { op: 'insert', val: 5 }, { op: 'insert', val: 1 },
    { op: 'insert', val: 4 }, { op: 'insert', val: 9 }, { op: 'insert', val: 3 },
    { op: 'query', l: 1, r: 4 }, { op: 'update', idx: 2, val: 7 }, { op: 'query', l: 1, r: 4 },
  ]);
  const qObjFrames = segObj.frames.filter(f => f.phase === 'query');
  assert.equal(qObjFrames.length, 2);
  assert.equal(qObjFrames[0].querySum, 19);
  assert.equal(qObjFrames[1].querySum, 25);

  const avlObj = M.treeBalanceTrace('avl', [
    { op: 'insert', val: 30 }, { op: 'insert', val: 20 }, { op: 'insert', val: 10 },
    { op: 'delete', val: 30 },
  ]);
  assert.equal(avlObj.rotations, 1);
  assert.deepEqual(avlObj.finalStats.inorder, [10, 20]);

  // Hostile inputs never throw
  assert.ok(M.treeBalanceTrace('nope', ['junk', [null, NaN]]).frames.length >= 1);
}

// 5. Oracle tests: array_sort_ptr
{
  const testArrays = [
    [38, 19, 52, 11, 44, 27, 8, 33],
    [5, 4, 3, 2, 1],
    [1, 1, 1, 1],
    [-5, 12, -1, 0, 12, -5],
  ];
  for (const arr of testArrays) {
    const expected = arr.slice().sort((a, b) => a - b);
    for (const algo of ['quicksort', 'mergesort']) {
      const tr = M.arraySortTrace(algo, arr, 0);
      assert.deepEqual(tr.finalArr, expected, `${algo} failed on [${arr}]`);
      assert.deepEqual(tr.frames[tr.frames.length - 1].arr, expected, `${algo} final frame not sorted`);
    }
  }

  // Binary search: found & absent
  const bsFound = M.arraySortTrace('binary_search', [38, 19, 52, 11, 44, 27, 8, 33], 27);
  assert.equal(bsFound.finalArr[bsFound.foundIdx], 27);
  const bsMiss = M.arraySortTrace('binary_search', [38, 19, 52, 11, 44, 27, 8, 33], 28);
  assert.equal(bsMiss.foundIdx, -1);

  // Sliding window vs O(n^2) brute-force oracle
  const swArr = [2, 3, 1, 2, 4, 3], swTarget = 7;
  let bfMin = Infinity;
  for (let i = 0; i < swArr.length; i++) {
    let s = 0;
    for (let j = i; j < swArr.length; j++) {
      s += swArr[j];
      if (s >= swTarget) { bfMin = Math.min(bfMin, j - i + 1); break; }
    }
  }
  const sw = M.arraySortTrace('sliding_window', swArr, swTarget);
  assert.equal(sw.bestLen, bfMin);
  assert.equal(sw.bestLen, 2); // [4, 3]

  // KMP prefix table & match index oracle
  const kmp = M.arraySortTrace('kmp', [], 0, { text: 'ABABCABAB', pattern: 'ABAB' });
  assert.deepEqual(kmp.lps, [0, 0, 1, 2]);
  assert.equal(kmp.foundIdx, 'ABABCABAB'.indexOf('ABAB'));
  assert.deepEqual(kmp.matches, [0, 5]);

  const kmp2 = M.arraySortTrace('kmp', [], 0, { text: 'AAACAAAA', pattern: 'AAA' });
  assert.deepEqual(kmp2.lps, [0, 1, 2]);
  assert.equal(kmp2.foundIdx, 0);
  assert.deepEqual(kmp2.matches, [0, 4, 5]);

  // Hostile inputs never throw
  assert.ok(M.arraySortTrace('bad_algo', [NaN], NaN).frames.length >= 1);
}

console.log('cs_algos math unit-oracle tests ok (4 tools + all sub-modes verified)');
