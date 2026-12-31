/* dp_table.js - MathTools plugin: Dynamic Programming table, dependency arrows & optimal backtrack */
(function (root) {
  'use strict';
  const MT = (root && root.MT) || (typeof require === 'function' ? require('../mt.js') : null);
  if (!MT || !MT.registerTool) return;
  const { clamp, isNum, fmt } = MT;
  const { N, E, B } = MT.schema;

  const PROBLEMS = ['edit_dist', 'knapsack_01', 'lcs', 'coin_change', 'matrix_chain'];

  function toCleanStr(v, fallback, maxLen = 8) {
    if (typeof v === 'string' && v.trim()) return v.trim().slice(0, maxLen).toUpperCase();
    if (Array.isArray(v) && v.length) return v.slice(0, maxLen).map(x => String(x)).join('').slice(0, maxLen).toUpperCase();
    return fallback;
  }

  function toCleanNums(v, fallback, minV, maxV, maxLen = 8) {
    let arr = null;
    if (Array.isArray(v)) {
      arr = v.filter(isNum).map(x => clamp(Math.round(x), minV, maxV));
    } else if (typeof v === 'string' && v.trim()) {
      arr = v.split(/[,\s]+/).map(Number).filter(isNum).map(x => clamp(Math.round(x), minV, maxV));
    } else if (isNum(v)) {
      arr = [clamp(Math.round(v), minV, maxV)];
    }
    return arr && arr.length ? arr.slice(0, maxLen) : fallback.slice();
  }

  function dpTableSolve(problemRaw, rawA, rawB, capRaw) {
    const problem = PROBLEMS.includes(problemRaw) ? problemRaw : 'edit_dist';

    if (problem === 'edit_dist') {
      const a = toCleanStr(rawA, 'CART', 7);
      const b = toCleanStr(rawB, 'MARCH', 7);
      const m = a.length, n = b.length;
      const dp = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0));
      const deps = {};
      const bestPred = {};
      const cellNote = {};
      for (let i = 0; i <= m; i++) { dp[i][0] = i; cellNote[`${i},0`] = `Base: delete ${i} char(s)`; }
      for (let j = 0; j <= n; j++) { dp[0][j] = j; cellNote[`0,${j}`] = `Base: insert ${j} char(s)`; }
      const order = [];
      for (let i = 1; i <= m; i++) {
        for (let j = 1; j <= n; j++) {
          order.push([i, j]);
          const key = `${i},${j}`;
          if (a[i - 1] === b[j - 1]) {
            dp[i][j] = dp[i - 1][j - 1];
            deps[key] = [[i - 1, j - 1]];
            bestPred[key] = [i - 1, j - 1];
            cellNote[key] = `Match '${a[i - 1]}' = '${b[j - 1]}': dp[${i}][${j}] = dp[${i - 1}][${j - 1}] = ${dp[i][j]}`;
          } else {
            const sub = dp[i - 1][j - 1], del = dp[i - 1][j], ins = dp[i][j - 1];
            const best = Math.min(sub, del, ins);
            dp[i][j] = 1 + best;
            deps[key] = [[i - 1, j - 1], [i - 1, j], [i, j - 1]];
            bestPred[key] = best === sub ? [i - 1, j - 1] : (best === del ? [i - 1, j] : [i, j - 1]);
            cellNote[key] = `'${a[i - 1]}'≠'${b[j - 1]}': 1 + min(sub:${sub}, del:${del}, ins:${ins}) = ${dp[i][j]}`;
          }
        }
      }
      // Backtrack
      const path = [];
      const ops = [];
      let ci = m, cj = n;
      while (ci > 0 || cj > 0) {
        path.push([ci, cj]);
        if (ci > 0 && cj > 0 && a[ci - 1] === b[cj - 1] && dp[ci][cj] === dp[ci - 1][cj - 1]) {
          ops.push(`=${a[ci - 1]}`); ci--; cj--;
        } else if (ci > 0 && cj > 0 && dp[ci][cj] === dp[ci - 1][cj - 1] + 1) {
          ops.push(`${a[ci - 1]}→${b[cj - 1]}`); ci--; cj--;
        } else if (ci > 0 && dp[ci][cj] === dp[ci - 1][cj] + 1) {
          ops.push(`-${a[ci - 1]}`); ci--;
        } else {
          ops.push(`+${b[cj - 1]}`); cj--;
        }
      }
      path.push([0, 0]);
      path.reverse();
      ops.reverse();
      return {
        problem, title: `Edit Distance: "${a}" → "${b}"`,
        rowLabels: ['∅', ...a.split('')], colLabels: ['∅', ...b.split('')],
        dp, order, deps, bestPred, cellNote, path,
        optimal: dp[m][n],
        solutionText: `Edit dist = ${dp[m][n]}  (${ops.join(', ')})`,
        totalSteps: order.length,
        isBase: (i, j) => i === 0 || j === 0,
        isUnused: () => false
      };
    }

    if (problem === 'lcs') {
      const a = toCleanStr(rawA, 'ABCBD', 7);
      const b = toCleanStr(rawB, 'BDCAB', 7);
      const m = a.length, n = b.length;
      const dp = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0));
      const deps = {}, bestPred = {}, cellNote = {};
      const order = [];
      for (let i = 1; i <= m; i++) {
        for (let j = 1; j <= n; j++) {
          order.push([i, j]);
          const key = `${i},${j}`;
          if (a[i - 1] === b[j - 1]) {
            dp[i][j] = dp[i - 1][j - 1] + 1;
            deps[key] = [[i - 1, j - 1]];
            bestPred[key] = [i - 1, j - 1];
            cellNote[key] = `Match '${a[i - 1]}': dp[${i}][${j}] = dp[${i - 1}][${j - 1}] + 1 = ${dp[i][j]}`;
          } else {
            const up = dp[i - 1][j], left = dp[i][j - 1];
            dp[i][j] = Math.max(up, left);
            deps[key] = [[i - 1, j], [i, j - 1]];
            bestPred[key] = up >= left ? [i - 1, j] : [i, j - 1];
            cellNote[key] = `'${a[i - 1]}'≠'${b[j - 1]}': max(up:${up}, left:${left}) = ${dp[i][j]}`;
          }
        }
      }
      const path = [], chars = [];
      let ci = m, cj = n;
      while (ci > 0 && cj > 0) {
        path.push([ci, cj]);
        if (a[ci - 1] === b[cj - 1]) {
          chars.push(a[ci - 1]); ci--; cj--;
        } else if (dp[ci - 1][cj] >= dp[ci][cj - 1]) {
          ci--;
        } else {
          cj--;
        }
      }
      path.push([ci, cj]);
      path.reverse();
      chars.reverse();
      return {
        problem, title: `Longest Common Subsequence: "${a}" & "${b}"`,
        rowLabels: ['∅', ...a.split('')], colLabels: ['∅', ...b.split('')],
        dp, order, deps, bestPred, cellNote, path,
        optimal: dp[m][n],
        solutionText: `LCS length = ${dp[m][n]}  ("${chars.join('')}")`,
        totalSteps: order.length,
        isBase: (i, j) => i === 0 || j === 0,
        isUnused: () => false
      };
    }

    if (problem === 'knapsack_01') {
      const weights = toCleanNums(rawA, [1, 3, 4, 5], 1, 8, 6);
      const valuesRaw = toCleanNums(rawB, [1, 4, 5, 7], 1, 99, 6);
      const k = Math.min(weights.length, valuesRaw.length);
      const wt = weights.slice(0, k), val = valuesRaw.slice(0, k);
      const cap = isNum(capRaw) ? clamp(Math.round(capRaw), 1, 8) : clamp(Math.max(4, Math.min(7, wt.reduce((s, x) => s + x, 0) - 2)), 1, 8);
      const dp = Array.from({ length: k + 1 }, () => Array(cap + 1).fill(0));
      const deps = {}, bestPred = {}, cellNote = {};
      const order = [];
      for (let i = 1; i <= k; i++) {
        for (let w = 1; w <= cap; w++) {
          order.push([i, w]);
          const key = `${i},${w}`;
          const skip = dp[i - 1][w];
          if (wt[i - 1] <= w) {
            const take = val[i - 1] + dp[i - 1][w - wt[i - 1]];
            dp[i][w] = Math.max(skip, take);
            deps[key] = [[i - 1, w], [i - 1, w - wt[i - 1]]];
            bestPred[key] = take > skip ? [i - 1, w - wt[i - 1]] : [i - 1, w];
            cellNote[key] = `Item ${i} (w=${wt[i - 1]},v=${val[i - 1]}), cap ${w}: max(skip:${skip}, take:${take}) = ${dp[i][w]}`;
          } else {
            dp[i][w] = skip;
            deps[key] = [[i - 1, w]];
            bestPred[key] = [i - 1, w];
            cellNote[key] = `Item ${i} (w=${wt[i - 1]} > cap ${w}): skip ⇒ dp[${i}][${w}] = ${skip}`;
          }
        }
      }
      const path = [], chosen = [];
      let ci = k, cw = cap;
      while (ci > 0) {
        path.push([ci, cw]);
        if (cw >= wt[ci - 1] && dp[ci][cw] === val[ci - 1] + dp[ci - 1][cw - wt[ci - 1]] && dp[ci][cw] !== dp[ci - 1][cw]) {
          chosen.push(`#${ci}(w=${wt[ci - 1]},v=${val[ci - 1]})`);
          cw -= wt[ci - 1];
        }
        ci--;
      }
      path.push([0, cw]);
      path.reverse();
      chosen.reverse();
      return {
        problem, title: `0/1 Knapsack  (capacity W = ${cap})`,
        rowLabels: ['∅', ...wt.map((w, idx) => `#${idx + 1}(${w},${val[idx]})`)],
        colLabels: Array.from({ length: cap + 1 }, (_, w) => `W=${w}`),
        dp, order, deps, bestPred, cellNote, path,
        optimal: dp[k][cap],
        solutionText: `Max value = ${dp[k][cap]}  |  Items: ${chosen.join(', ') || 'none'}`,
        totalSteps: order.length,
        isBase: (i, j) => i === 0 || j === 0,
        isUnused: () => false
      };
    }

    if (problem === 'coin_change') {
      const coins = toCleanNums(rawA, [1, 3, 4], 1, 9, 5);
      const amtArr = toCleanNums(rawB, [6], 1, 9, 1);
      const amount = clamp(amtArr[0], 1, 9);
      const k = coins.length;
      const dp = Array.from({ length: k + 1 }, () => Array(amount + 1).fill(Infinity));
      for (let i = 0; i <= k; i++) dp[i][0] = 0;
      const deps = {}, bestPred = {}, cellNote = {};
      const order = [];
      for (let i = 1; i <= k; i++) {
        const c = coins[i - 1];
        for (let a = 1; a <= amount; a++) {
          order.push([i, a]);
          const key = `${i},${a}`;
          const skip = dp[i - 1][a];
          const use = a >= c && Number.isFinite(dp[i][a - c]) ? dp[i][a - c] + 1 : Infinity;
          dp[i][a] = Math.min(skip, use);
          deps[key] = a >= c ? [[i - 1, a], [i, a - c]] : [[i - 1, a]];
          bestPred[key] = use < skip ? [i, a - c] : [i - 1, a];
          cellNote[key] = `Coin ${c}, amt ${a}: min(skip:${Number.isFinite(skip) ? skip : '∞'}, use:${Number.isFinite(use) ? use : '∞'}) = ${Number.isFinite(dp[i][a]) ? dp[i][a] : '∞'}`;
        }
      }
      const path = [], usedCoins = [];
      let ci = k, ca = amount;
      if (Number.isFinite(dp[k][amount])) {
        while (ci > 0 && ca > 0) {
          path.push([ci, ca]);
          const c = coins[ci - 1];
          if (ca >= c && Number.isFinite(dp[ci][ca - c]) && dp[ci][ca] === dp[ci][ca - c] + 1) {
            usedCoins.push(c);
            ca -= c;
          } else {
            ci--;
          }
        }
        path.push([ci, ca]);
        path.reverse();
      }
      const opt = dp[k][amount];
      return {
        problem, title: `Min Coin Change  (coins [${coins.join(',')}], target = ${amount})`,
        rowLabels: ['∅', ...coins.map(c => `c=${c}`)],
        colLabels: Array.from({ length: amount + 1 }, (_, a) => String(a)),
        dp, order, deps, bestPred, cellNote, path,
        optimal: Number.isFinite(opt) ? opt : -1,
        solutionText: Number.isFinite(opt) ? `Min coins = ${opt}  (${usedCoins.join(' + ')} = ${amount})` : `Impossible to make ${amount}`,
        totalSteps: order.length,
        isBase: (i, j) => i === 0 || j === 0,
        isUnused: () => false
      };
    }

    // matrix_chain
    const dims = toCleanNums(rawA, [10, 30, 5, 60, 10], 1, 99, 7);
    const p = dims.length >= 3 ? dims : [10, 30, 5, 60];
    const n = p.length - 1;
    const dp = Array.from({ length: n }, () => Array(n).fill(0));
    const split = Array.from({ length: n }, () => Array(n).fill(-1));
    const deps = {}, bestPred = {}, cellNote = {};
    const order = [];
    for (let len = 2; len <= n; len++) {
      for (let i = 0; i <= n - len; i++) {
        const j = i + len - 1;
        order.push([i, j]);
        const key = `${i},${j}`;
        let best = Infinity, bestK = i;
        const dList = [];
        for (let k = i; k < j; k++) {
          dList.push([i, k], [k + 1, j]);
          const cost = dp[i][k] + dp[k + 1][j] + p[i] * p[k + 1] * p[j + 1];
          if (cost < best) { best = cost; bestK = k; }
        }
        dp[i][j] = best;
        split[i][j] = bestK;
        deps[key] = [[i, bestK], [bestK + 1, j]];
        bestPred[key] = [i, bestK];
        cellNote[key] = `Chain A${i + 1}..A${j + 1} split k=${bestK + 1}: ${dp[i][bestK]}+${dp[bestK + 1][j]}+${p[i]}·${p[bestK + 1]}·${p[j + 1]} = ${best}`;
      }
    }
    const path = [];
    function parens(i, j) {
      path.push([i, j]);
      if (i === j) return `A${i + 1}`;
      const k = split[i][j];
      return `(${parens(i, k)}·${parens(k + 1, j)})`;
    }
    const expr = parens(0, n - 1);
    return {
      problem, title: `Matrix Chain Multiplication  (dims [${p.join(', ')}])`,
      rowLabels: Array.from({ length: n }, (_, i) => `A${i + 1}(${p[i]}×${p[i + 1]})`),
      colLabels: Array.from({ length: n }, (_, j) => `A${j + 1}`),
      dp, order, deps, bestPred, cellNote, path,
      optimal: dp[0][n - 1],
      solutionText: `Min scalar mults = ${dp[0][n - 1]}  |  ${expr}`,
      totalSteps: order.length,
      isBase: (i, j) => i === j,
      isUnused: (i, j) => i > j
    };
  }

  function validate(tool, raw) {
    if (raw.input_a !== undefined) tool.input_a = raw.input_a;
    if (raw.input_b !== undefined) tool.input_b = raw.input_b;
    if (isNum(raw.cap)) tool.cap = clamp(Math.round(raw.cap), 1, 8);
    return true;
  }

  function fmtIntOrNum(v) {
    if (!Number.isFinite(v)) return '∞';
    return Number.isInteger(v) ? String(v) : fmt(v);
  }

  function quantities(tool, p) {
    const res = dpTableSolve(p.problem, tool.input_a, tool.input_b, tool.cap);
    const st = clamp(Math.round(p.step), 0, res.totalSteps);
    const curCoord = st > 0 ? res.order[st - 1] : null;
    const curVal = curCoord ? res.dp[curCoord[0]][curCoord[1]] : 0;
    return {
      step: String(st),
      total_cells: String(res.totalSteps),
      optimal: fmtIntOrNum(res.optimal),
      filled: String(st),
      cur_val: fmtIntOrNum(curVal),
      backtrack_len: String(res.path.length)
    };
  }

  function build(host, tool, C, svg) {
    const W = tool.wide ? 1236 : 760, H = 600;
    const el = svg.h('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}` }, host);
    svg.arrowDefs(el, C);
    const g = svg.h('g', {}, el);

    return props => {
      const res = dpTableSolve(props.problem, tool.input_a, tool.input_b, tool.cap);
      const st = clamp(Math.round(props.step), 0, res.totalSteps);
      const showBT = Boolean(props.show_backtrack);
      g.textContent = '';

      const cAct = C.kappa || '#ffd166';
      const cBest = C.grad || '#7bd88f';
      const cDep = C.lmin || '#4dd2ff';
      const cPath = C.path || '#ffa94d';

      svg.text(g, 24, 34, res.title, C.ink, 18, 'start', { 'font-weight': 700 });
      svg.text(g, W - 24, 34, `Cell ${st} / ${res.totalSteps}${showBT ? '  |  Backtrack ON' : ''}`, showBT ? cBest : cAct, 14, 'end', { 'font-weight': 700 });

      const rows = res.dp.length, cols = res.dp[0].length;
      const rowHdrW = props.problem === 'knapsack_01' || props.problem === 'matrix_chain' ? 98 : 48;
      const colHdrH = 34;
      const topY = 66, botReserve = 108;
      const availW = W - 48 - rowHdrW, availH = H - topY - colHdrH - botReserve;
      const cellW = clamp(Math.floor(availW / cols), 40, 86);
      const cellH = clamp(Math.floor(availH / rows), 36, 68);
      const gridW = cellW * cols, gridH = cellH * rows;
      const x0 = Math.max(24 + rowHdrW, Math.floor((W - gridW + rowHdrW) / 2));
      const y0 = topY + colHdrH + Math.max(0, Math.floor((availH - gridH) / 2));

      const filledSet = new Set();
      for (let k = 0; k < st; k++) filledSet.add(`${res.order[k][0]},${res.order[k][1]}`);
      const activeCoord = st > 0 ? res.order[st - 1] : null;
      const activeKey = activeCoord ? `${activeCoord[0]},${activeCoord[1]}` : null;
      const activeDeps = activeKey && res.deps[activeKey] ? res.deps[activeKey] : [];
      const activeDepSet = new Set(activeDeps.map(([r, c]) => `${r},${c}`));
      const bestKey = activeKey && res.bestPred[activeKey] ? `${res.bestPred[activeKey][0]},${res.bestPred[activeKey][1]}` : null;
      const pathSet = showBT ? new Set(res.path.map(([r, c]) => `${r},${c}`)) : new Set();

      // Column headers
      for (let j = 0; j < cols; j++) {
        const cx = x0 + j * cellW + cellW / 2;
        const isActCol = activeCoord && activeCoord[1] === j;
        svg.text(g, cx, y0 - 12, res.colLabels[j], isActCol ? cAct : C.muted, 13, 'middle', { 'font-weight': isActCol ? 700 : 600 });
      }
      // Row headers + cells
      for (let i = 0; i < rows; i++) {
        const cy = y0 + i * cellH + cellH / 2;
        const isActRow = activeCoord && activeCoord[0] === i;
        svg.text(g, x0 - 10, cy + 5, res.rowLabels[i], isActRow ? cAct : C.muted, 13, 'end', { 'font-weight': isActRow ? 700 : 600 });
        for (let j = 0; j < cols; j++) {
          const x = x0 + j * cellW, y = y0 + i * cellH;
          if (res.isUnused(i, j)) {
            svg.h('rect', { x: x + 2, y: y + 2, width: cellW - 4, height: cellH - 4, rx: 6, fill: '#0c111c', stroke: '#1d2738' }, g);
            continue;
          }
          const key = `${i},${j}`;
          const base = res.isBase(i, j);
          const visible = base || filledSet.has(key);
          const isAct = key === activeKey;
          const isBestDep = !showBT && key === bestKey;
          const isDep = !showBT && activeDepSet.has(key);
          const isBT = pathSet.has(key);

          let fill = '#131b2b', stroke = '#2c3950', sw = 1.2, txtCol = C.ink;
          if (isBT) { fill = '#193628'; stroke = cBest; sw = 2.6; txtCol = cBest; }
          else if (isAct) { fill = '#332910'; stroke = cAct; sw = 3.0; txtCol = cAct; }
          else if (isBestDep) { fill = '#162f26'; stroke = cBest; sw = 2.4; txtCol = cBest; }
          else if (isDep) { fill = '#14263a'; stroke = cDep; sw = 2.0; txtCol = cDep; }
          else if (base) { fill = '#182235'; stroke = '#3c4e6b'; txtCol = C.muted; }
          else if (!visible) { fill = '#0e1421'; stroke = '#212d42'; }

          svg.h('rect', { x: x + 2, y: y + 2, width: cellW - 4, height: cellH - 4, rx: 6, fill, stroke, 'stroke-width': sw }, g);
          if (visible) {
            const v = res.dp[i][j];
            const label = fmtIntOrNum(v);
            svg.text(g, x + cellW / 2, y + cellH / 2 + 5, label, txtCol, label.length > 4 ? 12 : 15, 'middle', { 'font-weight': isAct || isBT ? 700 : 600 });
          } else {
            svg.text(g, x + cellW / 2, y + cellH / 2 + 4, '·', '#394861', 15, 'middle');
          }
        }
      }

      // Dependency arrows into active cell (when backtrack is off)
      if (!showBT && activeCoord && activeDeps.length) {
        const [ti, tj] = activeCoord;
        const tx = x0 + tj * cellW + cellW / 2, ty = y0 + ti * cellH + cellH / 2;
        for (const [si, sj] of activeDeps) {
          const sx = x0 + sj * cellW + cellW / 2, sy = y0 + si * cellH + cellH / 2;
          const dx = tx - sx, dy = ty - sy, d = Math.hypot(dx, dy) || 1;
          const isBest = `${si},${sj}` === bestKey;
          const padS = Math.min(cellW, cellH) * 0.32, padT = Math.min(cellW, cellH) * 0.36;
          svg.arrow(g, sx + (dx / d) * padS, sy + (dy / d) * padS, tx - (dx / d) * padT, ty - (dy / d) * padT,
            isBest ? cBest : cDep, isBest ? 'grad' : 'lmin', isBest ? 2.8 : 2.0, isBest ? 0.95 : 0.72);
        }
      }

      // Backtrack path arrows
      if (showBT && res.path.length > 1 && props.problem !== 'matrix_chain') {
        for (let k = res.path.length - 1; k > 0; k--) {
          const [fi, fj] = res.path[k], [ti, tj] = res.path[k - 1];
          const fx = x0 + fj * cellW + cellW / 2, fy = y0 + fi * cellH + cellH / 2;
          const tx = x0 + tj * cellW + cellW / 2, ty = y0 + ti * cellH + cellH / 2;
          const dx = tx - fx, dy = ty - fy, d = Math.hypot(dx, dy) || 1;
          const pad = Math.min(cellW, cellH) * 0.30;
          svg.arrow(g, fx + (dx / d) * pad, fy + (dy / d) * pad, tx - (dx / d) * pad, ty - (dy / d) * pad, cPath, 'path', 2.6, 0.92);
        }
      }

      // Bottom recurrence & backtrack spotlight
      const footY = H - 92;
      svg.h('rect', { x: 24, y: footY, width: W - 48, height: 74, rx: 10, fill: '#0f1523', stroke: showBT ? cBest : '#2c3950' }, g);
      const line1 = activeKey && res.cellNote[activeKey]
        ? res.cellNote[activeKey]
        : 'Base cases initialized along row 0 and column 0. Step forward to evaluate subproblems.';
      svg.text(g, W / 2, footY + 28, line1, cAct, 14.5, 'middle', { 'font-weight': 600 });
      const line2 = showBT || st >= res.totalSteps
        ? `Optimal solution: ${res.solutionText}`
        : `Arrows show subproblem dependencies into cell (${activeCoord ? activeCoord.join(',') : 'i,j'}); green arrow = optimal predecessor.`;
      svg.text(g, W / 2, footY + 55, line2, showBT || st >= res.totalSteps ? cBest : C.muted, 14, 'middle', { 'font-weight': showBT ? 700 : 500 });
    };
  }

  MT.registerTool('dp_table', {
    at: 'main',
    props: {
      problem: E('edit_dist', PROBLEMS),
      step: N(0, 0, 64),
      show_backtrack: B(false)
    },
    fields: ['input_a', 'input_b', 'cap'],
    math: { dpTableSolve },
    validate,
    quantities,
    build
  });
})(typeof window !== 'undefined' ? window : globalThis);
