/* array_sort_ptr.js - MathTools plugin: Quicksort, Mergesort, Binary Search, Sliding Window & KMP */
(function (root) {
  'use strict';
  const MT = (root && root.MT) || (typeof require === 'function' ? require('../mt.js') : null);
  if (!MT || !MT.registerTool) return;
  const { clamp, isNum, fmt } = MT;
  const { N, V, E } = MT.schema;

  const ALGOS = ['quicksort', 'mergesort', 'binary_search', 'sliding_window', 'kmp'];

  function cleanArr(raw) {
    if (!Array.isArray(raw) || raw.length < 2) return [38, 19, 52, 11, 44, 27, 8, 33];
    return raw.slice(0, 12).map(x => (isNum(x) ? clamp(Math.round(x), -999, 999) : 0));
  }

  function computeLPS(pat) {
    const lps = Array(pat.length).fill(0);
    let len = 0;
    for (let i = 1; i < pat.length; ) {
      if (pat[i] === pat[len]) {
        len++;
        lps[i] = len;
        i++;
      } else if (len > 0) {
        len = lps[len - 1];
      } else {
        lps[i] = 0;
        i++;
      }
    }
    return lps;
  }

  function arraySortTrace(algoRaw, rawArr, targetRaw, extra) {
    const algo = ALGOS.includes(algoRaw) ? algoRaw : 'quicksort';
    const base = cleanArr(rawArr);
    const target = isNum(targetRaw) ? clamp(Math.round(targetRaw), -999, 999) : 27;
    const frames = [];
    const push = f => { if (frames.length <= 40) frames.push(f); };

    if (algo === 'quicksort') {
      const a = base.slice();
      const settled = new Set();
      let comparisons = 0, swaps = 0;

      push({
        arr: a.slice(), range: [0, a.length - 1], pivotIdx: -1, compareIdxs: [], swapIdxs: [],
        settled: [], pointers: {}, comparisons: 0, swaps: 0, foundIdx: -1, windowSum: 0, bestLen: 0,
        note: `Quicksort (Lomuto partition) on ${a.length} elements. Invariant: [lo..i] ≤ pivot, [i+1..j-1] > pivot.`
      });

      function qsort(lo, hi) {
        if (lo > hi) return;
        if (lo === hi) {
          settled.add(lo);
          return;
        }
        const pivVal = a[hi];
        let i = lo - 1;
        push({
          arr: a.slice(), range: [lo, hi], pivotIdx: hi, compareIdxs: [], swapIdxs: [],
          settled: Array.from(settled), pointers: { lo, piv: hi }, comparisons, swaps,
          foundIdx: -1, windowSum: 0, bestLen: 0,
          note: `Partition [${lo}..${hi}] with pivot a[${hi}] = ${pivVal}.`
        });
        for (let j = lo; j < hi; j++) {
          comparisons++;
          if (a[j] <= pivVal) {
            i++;
            if (i !== j) {
              const tmp = a[i]; a[i] = a[j]; a[j] = tmp;
              swaps++;
              push({
                arr: a.slice(), range: [lo, hi], pivotIdx: hi, compareIdxs: [j], swapIdxs: [i, j],
                settled: Array.from(settled), pointers: { i, j, piv: hi }, comparisons, swaps,
                foundIdx: -1, windowSum: 0, bestLen: 0,
                note: `a[${j}]=${a[i]} ≤ ${pivVal}: advance i=${i} and swap(a[${i}], a[${j}]).`
              });
            } else {
              push({
                arr: a.slice(), range: [lo, hi], pivotIdx: hi, compareIdxs: [j], swapIdxs: [],
                settled: Array.from(settled), pointers: { i, j, piv: hi }, comparisons, swaps,
                foundIdx: -1, windowSum: 0, bestLen: 0,
                note: `a[${j}]=${a[j]} ≤ ${pivVal}: stays in left zone (i=${i}).`
              });
            }
          } else {
            push({
              arr: a.slice(), range: [lo, hi], pivotIdx: hi, compareIdxs: [j], swapIdxs: [],
              settled: Array.from(settled), pointers: i >= lo ? { i, j, piv: hi } : { j, piv: hi }, comparisons, swaps,
              foundIdx: -1, windowSum: 0, bestLen: 0,
              note: `a[${j}]=${a[j]} > ${pivVal}: stays in right zone.`
            });
          }
        }
        const pIdx = i + 1;
        if (pIdx !== hi) {
          const tmp = a[pIdx]; a[pIdx] = a[hi]; a[hi] = tmp;
          swaps++;
        }
        settled.add(pIdx);
        push({
          arr: a.slice(), range: [lo, hi], pivotIdx: pIdx, compareIdxs: [], swapIdxs: pIdx !== hi ? [pIdx, hi] : [],
          settled: Array.from(settled), pointers: { piv: pIdx }, comparisons, swaps,
          foundIdx: -1, windowSum: 0, bestLen: 0,
          note: `Place pivot ${pivVal} at final index ${pIdx}. Left ≤ ${pivVal} < Right.`
        });
        qsort(lo, pIdx - 1);
        qsort(pIdx + 1, hi);
      }

      qsort(0, a.length - 1);
      for (let k = 0; k < a.length; k++) settled.add(k);
      // Ensure the final frame is always the sorted state even if >40 intermediate steps occurred
      const finalFrame = {
        arr: a.slice(), range: [0, a.length - 1], pivotIdx: -1, compareIdxs: [], swapIdxs: [],
        settled: Array.from(settled), pointers: {}, comparisons, swaps, foundIdx: -1, windowSum: 0, bestLen: 0,
        note: `Sorted! ${comparisons} comparisons, ${swaps} swaps. Every element is in non-decreasing order.`
      };
      if (frames.length <= 40) frames.push(finalFrame);
      else frames[frames.length - 1] = finalFrame;

      return { algo, frames, totalSteps: Math.max(0, frames.length - 1), finalArr: a.slice(), foundIdx: -1, comparisons, swaps };
    }

    if (algo === 'mergesort') {
      const a = base.slice();
      let comparisons = 0, swaps = 0;

      push({
        arr: a.slice(), range: [0, a.length - 1], pivotIdx: -1, compareIdxs: [], swapIdxs: [],
        settled: [], pointers: {}, comparisons: 0, swaps: 0, foundIdx: -1, windowSum: 0, bestLen: 0,
        note: `Mergesort (divide & conquer): split into halves, recursively sort, then merge in O(n log n).`
      });

      function msort(lo, hi) {
        if (lo >= hi) return;
        const mid = Math.floor((lo + hi) / 2);
        msort(lo, mid);
        msort(mid + 1, hi);
        const left = a.slice(lo, mid + 1);
        const right = a.slice(mid + 1, hi + 1);
        let i = 0, j = 0, k = lo;
        push({
          arr: a.slice(), range: [lo, hi], pivotIdx: mid, compareIdxs: [lo, mid + 1], swapIdxs: [],
          settled: [], pointers: { L: lo, mid, R: hi }, comparisons, swaps, foundIdx: -1, windowSum: 0, bestLen: 0,
          note: `Merge sorted halves [${lo}..${mid}] and [${mid + 1}..${hi}].`
        });
        while (i < left.length && j < right.length) {
          comparisons++;
          if (left[i] <= right[j]) { a[k++] = left[i++]; }
          else { a[k++] = right[j++]; }
          swaps++;
        }
        while (i < left.length) { a[k++] = left[i++]; swaps++; }
        while (j < right.length) { a[k++] = right[j++]; swaps++; }
        const merged = [];
        for (let idx = lo; idx <= hi; idx++) merged.push(idx);
        push({
          arr: a.slice(), range: [lo, hi], pivotIdx: -1, compareIdxs: [], swapIdxs: merged,
          settled: lo === 0 && hi === a.length - 1 ? merged : [], pointers: { L: lo, R: hi },
          comparisons, swaps, foundIdx: -1, windowSum: 0, bestLen: 0,
          note: `Merged [${lo}..${hi}] → [${a.slice(lo, hi + 1).join(', ')}].`
        });
      }

      msort(0, a.length - 1);
      const allIdxs = a.map((_, idx) => idx);
      const finalFrame = {
        arr: a.slice(), range: [0, a.length - 1], pivotIdx: -1, compareIdxs: [], swapIdxs: [],
        settled: allIdxs, pointers: {}, comparisons, swaps, foundIdx: -1, windowSum: 0, bestLen: 0,
        note: `Mergesort complete! ${comparisons} comparisons, ${swaps} writes.`
      };
      if (frames.length <= 40) frames.push(finalFrame);
      else frames[frames.length - 1] = finalFrame;

      return { algo, frames, totalSteps: Math.max(0, frames.length - 1), finalArr: a.slice(), foundIdx: -1, comparisons, swaps };
    }

    if (algo === 'binary_search') {
      const a = base.slice().sort((x, y) => x - y);
      let L = 0, R = a.length - 1, comparisons = 0, foundIdx = -1;

      push({
        arr: a.slice(), range: [L, R], pivotIdx: -1, compareIdxs: [], swapIdxs: [],
        settled: [], pointers: { L, R }, comparisons: 0, swaps: 0, foundIdx: -1, windowSum: 0, bestLen: 0,
        note: `Binary Search for target = ${target} on sorted array [${L}..${R}].`
      });

      while (L <= R) {
        const mid = Math.floor((L + R) / 2);
        comparisons++;
        if (a[mid] === target) {
          foundIdx = mid;
          push({
            arr: a.slice(), range: [L, R], pivotIdx: mid, compareIdxs: [mid], swapIdxs: [],
            settled: [mid], pointers: { L, mid, R }, comparisons, swaps: 0, foundIdx, windowSum: 0, bestLen: 0,
            note: `mid = ${mid}: a[${mid}] = ${a[mid]} == ${target} ⇒ FOUND in ${comparisons} probe(s)!`
          });
          break;
        } else if (a[mid] < target) {
          push({
            arr: a.slice(), range: [L, R], pivotIdx: mid, compareIdxs: [mid], swapIdxs: [],
            settled: [], pointers: { L, mid, R }, comparisons, swaps: 0, foundIdx: -1, windowSum: 0, bestLen: 0,
            note: `mid = ${mid}: a[${mid}] = ${a[mid]} < ${target} ⇒ discard left half, set L = ${mid + 1}.`
          });
          L = mid + 1;
        } else {
          push({
            arr: a.slice(), range: [L, R], pivotIdx: mid, compareIdxs: [mid], swapIdxs: [],
            settled: [], pointers: { L, mid, R }, comparisons, swaps: 0, foundIdx: -1, windowSum: 0, bestLen: 0,
            note: `mid = ${mid}: a[${mid}] = ${a[mid]} > ${target} ⇒ discard right half, set R = ${mid - 1}.`
          });
          R = mid - 1;
        }
      }
      if (foundIdx === -1) {
        push({
          arr: a.slice(), range: [-1, -1], pivotIdx: -1, compareIdxs: [], swapIdxs: [],
          settled: [], pointers: {}, comparisons, swaps: 0, foundIdx: -1, windowSum: 0, bestLen: 0,
          note: `Search space empty (L=${L} > R=${R}): target ${target} not found after ${comparisons} probes.`
        });
      }
      return { algo, frames, totalSteps: Math.max(0, frames.length - 1), finalArr: a.slice(), foundIdx, comparisons, swaps: 0 };
    }

    if (algo === 'sliding_window') {
      // Shortest contiguous subarray with sum >= target (positive values clamped >= 1)
      const a = base.map(v => Math.max(1, Math.abs(v)));
      const tgt = Math.max(1, target);
      let L = 0, sum = 0, comparisons = 0;
      let bestLen = Infinity, bestRange = null;

      push({
        arr: a.slice(), range: [0, -1], pivotIdx: -1, compareIdxs: [], swapIdxs: [],
        settled: [], pointers: { L: 0 }, comparisons: 0, swaps: 0, foundIdx: -1, windowSum: 0, bestLen: 0,
        note: `Sliding Window: find shortest subarray with sum ≥ ${tgt}. Expand R; shrink L while valid.`
      });

      for (let R = 0; R < a.length; R++) {
        sum += a[R];
        comparisons++;
        push({
          arr: a.slice(), range: [L, R], pivotIdx: -1, compareIdxs: [R], swapIdxs: [],
          settled: bestRange ? Array.from({ length: bestRange[1] - bestRange[0] + 1 }, (_, k) => bestRange[0] + k) : [],
          pointers: { L, R }, comparisons, swaps: 0, foundIdx: bestRange ? bestRange[0] : -1,
          windowSum: sum, bestLen: Number.isFinite(bestLen) ? bestLen : 0,
          note: `Expand R=${R} (+${a[R]}): window [${L}..${R}] sum = ${sum}${sum >= tgt ? ` ≥ ${tgt} (valid!)` : ` < ${tgt}`}.`
        });
        while (sum >= tgt && L <= R) {
          const curLen = R - L + 1;
          if (curLen < bestLen) {
            bestLen = curLen;
            bestRange = [L, R];
          }
          const removed = a[L];
          sum -= removed;
          L++;
          comparisons++;
          push({
            arr: a.slice(), range: L <= R ? [L, R] : [R, -1], pivotIdx: -1, compareIdxs: [], swapIdxs: [],
            settled: bestRange ? Array.from({ length: bestRange[1] - bestRange[0] + 1 }, (_, k) => bestRange[0] + k) : [],
            pointers: L <= R ? { L, R } : { R }, comparisons, swaps: 0,
            foundIdx: bestRange ? bestRange[0] : -1, windowSum: sum, bestLen,
            note: `Valid len ${curLen} (best=${bestLen} at [${bestRange[0]}..${bestRange[1]}]); shrink L (-${removed}) ⇒ sum = ${sum}.`
          });
        }
      }
      const bestFinal = Number.isFinite(bestLen) ? bestLen : 0;
      return {
        algo, frames, totalSteps: Math.max(0, frames.length - 1), finalArr: a.slice(),
        foundIdx: bestRange ? bestRange[0] : -1, bestLen: bestFinal, bestRange, comparisons, swaps: 0
      };
    }

    // KMP string matching
    const text = (extra && typeof extra.text === 'string' && extra.text.trim())
      ? extra.text.trim().slice(0, 12).toUpperCase()
      : 'ABABCABAB';
    const pattern = (extra && typeof extra.pattern === 'string' && extra.pattern.trim())
      ? extra.pattern.trim().slice(0, Math.min(6, text.length)).toUpperCase()
      : 'ABAB';
    const lps = computeLPS(pattern);
    let i = 0, j = 0, comparisons = 0, foundIdx = -1;
    const matches = [];

    push({
      kmp: { text, pattern, lps, i: 0, j: 0, matched: null, mismatch: false, matches: [] },
      arr: lps.slice(), range: [0, text.length - 1], pivotIdx: -1, compareIdxs: [], swapIdxs: [],
      settled: [], pointers: { i: 0, j: 0 }, comparisons: 0, swaps: 0, foundIdx: -1, windowSum: 0, bestLen: 0,
      note: `KMP prefix table LPS("${pattern}") = [${lps.join(', ')}]. Text pointer i never backtracks.`
    });

    while (i < text.length) {
      comparisons++;
      if (text[i] === pattern[j]) {
        const curI = i, curJ = j;
        i++; j++;
        if (j === pattern.length) {
          const start = i - j;
          if (foundIdx === -1) foundIdx = start;
          matches.push(start);
          const fallbackJ = lps[j - 1];
          push({
            kmp: { text, pattern, lps, i: curI, j: curJ, matched: true, mismatch: false, matches: matches.slice() },
            arr: lps.slice(), range: [start, start + pattern.length - 1], pivotIdx: -1, compareIdxs: [curI], swapIdxs: [],
            settled: Array.from({ length: pattern.length }, (_, k) => start + k),
            pointers: { i: curI, j: curJ }, comparisons, swaps: 0, foundIdx, windowSum: 0, bestLen: matches.length,
            note: `FULL MATCH at index ${start}! Shift j → LPS[${j - 1}] = ${fallbackJ} to keep scanning.`
          });
          j = fallbackJ;
        } else {
          push({
            kmp: { text, pattern, lps, i: curI, j: curJ, matched: true, mismatch: false, matches: matches.slice() },
            arr: lps.slice(), range: [curI - curJ, curI], pivotIdx: -1, compareIdxs: [curI], swapIdxs: [],
            settled: [], pointers: { i: curI, j: curJ }, comparisons, swaps: 0, foundIdx, windowSum: 0, bestLen: matches.length,
            note: `Match text[${curI}]='${text[curI]}' == pat[${curJ}] ⇒ advance i=${i}, j=${j}.`
          });
        }
      } else {
        const curI = i, curJ = j;
        if (j > 0) {
          const nextJ = lps[j - 1];
          push({
            kmp: { text, pattern, lps, i: curI, j: curJ, matched: false, mismatch: true, matches: matches.slice() },
            arr: lps.slice(), range: [curI - curJ, curI], pivotIdx: -1, compareIdxs: [curI], swapIdxs: [],
            settled: [], pointers: { i: curI, j: curJ }, comparisons, swaps: 0, foundIdx, windowSum: 0, bestLen: matches.length,
            note: `Mismatch text[${curI}]='${text[curI]}' ≠ pat[${curJ}]='${pattern[curJ]}' ⇒ reuse prefix: j = LPS[${curJ - 1}] = ${nextJ} (i stays ${curI}!).`
          });
          j = nextJ;
        } else {
          push({
            kmp: { text, pattern, lps, i: curI, j: 0, matched: false, mismatch: true, matches: matches.slice() },
            arr: lps.slice(), range: [curI, curI], pivotIdx: -1, compareIdxs: [curI], swapIdxs: [],
            settled: [], pointers: { i: curI, j: 0 }, comparisons, swaps: 0, foundIdx, windowSum: 0, bestLen: matches.length,
            note: `Mismatch at j=0 ('${text[curI]}' ≠ '${pattern[0]}') ⇒ advance i to ${curI + 1}.`
          });
          i++;
        }
      }
    }

    return { algo, frames, totalSteps: Math.max(0, frames.length - 1), finalArr: lps.slice(), lps, matches, foundIdx, comparisons, swaps: 0 };
  }

  function validate(tool, raw) {
    if (typeof raw.text === 'string' && MT.safeTex(raw.text)) tool.text = raw.text.slice(0, 12);
    if (typeof raw.pattern === 'string' && MT.safeTex(raw.pattern)) tool.pattern = raw.pattern.slice(0, 6);
    return true;
  }

  function quantities(tool, p) {
    const tr = arraySortTrace(p.algo, p.arr, p.target, { text: tool.text, pattern: tool.pattern });
    const idx = clamp(Math.round(p.step), 0, tr.frames.length - 1);
    const f = tr.frames[idx];
    return {
      step: String(idx),
      total_steps: String(tr.totalSteps),
      comparisons: String(f.comparisons),
      swaps: String(f.swaps),
      left: f.range && f.range[0] >= 0 ? String(f.range[0]) : '-',
      right: f.range && f.range[1] >= 0 ? String(f.range[1]) : '-',
      found_idx: f.foundIdx >= 0 ? String(f.foundIdx) : '-',
      window_sum: String(f.windowSum),
      best_len: f.bestLen > 0 ? String(f.bestLen) : '-'
    };
  }

  function build(host, tool, C, svg) {
    const W = tool.wide ? 1236 : 760, H = 600;
    const el = svg.h('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}` }, host);
    const g = svg.h('g', {}, el);

    const ALGO_NAME = {
      quicksort: 'Quicksort (Lomuto Partition)',
      mergesort: 'Mergesort (Divide & Merge)',
      binary_search: 'Binary Search',
      sliding_window: 'Sliding Window (Min Subarray Sum)',
      kmp: 'KMP String Matching'
    };

    return props => {
      const tr = arraySortTrace(props.algo, props.arr, props.target, { text: tool.text, pattern: tool.pattern });
      const idx = clamp(Math.round(props.step), 0, tr.frames.length - 1);
      const f = tr.frames[idx];
      g.textContent = '';

      const cGood = C.grad || '#7bd88f';
      const cAct = C.kappa || '#ffd166';
      const cZone = C.lmin || '#4dd2ff';
      const cBad = C.lmax || '#ff6b6b';
      const cPiv = C.area || '#b197fc';

      svg.text(g, 24, 34, ALGO_NAME[tr.algo] || tr.algo, C.ink, 18, 'start', { 'font-weight': 700 });
      svg.text(g, W - 24, 34, `Step ${idx} / ${tr.totalSteps}`, cAct, 15, 'end', { 'font-weight': 700 });

      const subBadge = tr.algo === 'binary_search'
        ? `Target = ${props.target}  |  Probes = ${f.comparisons}  |  Found idx = ${f.foundIdx >= 0 ? f.foundIdx : '-'}`
        : tr.algo === 'sliding_window'
          ? `Target sum ≥ ${Math.max(1, props.target)}  |  Window sum = ${f.windowSum}  |  Best len = ${f.bestLen || '-'}`
          : tr.algo === 'kmp'
            ? `Comparisons = ${f.comparisons}  |  Matches = ${(f.kmp && f.kmp.matches.length) || 0}`
            : `Comparisons = ${f.comparisons}  |  ${tr.algo === 'mergesort' ? 'Writes' : 'Swaps'} = ${f.swaps}`;
      svg.text(g, 24, 58, subBadge, cZone, 13.5, 'start', { 'font-weight': 600 });

      if (tr.algo === 'kmp' && f.kmp) {
        const { text, pattern, lps, i, j, matched, mismatch } = f.kmp;
        const cs = Math.min(54, Math.floor((W - 140) / Math.max(text.length, 6)));
        const x0 = Math.floor((W - text.length * cs) / 2);
        const yT = 132, yP = 228, yL = 368;

        svg.text(g, x0 - 14, yT + cs / 2 + 5, 'Text', C.muted, 13, 'end', { 'font-weight': 600 });
        for (let k = 0; k < text.length; k++) {
          const x = x0 + k * cs;
          const isCur = k === i;
          const isInMatch = (f.settled || []).includes(k);
          const stroke = isCur ? (mismatch ? cBad : matched ? cGood : cAct) : isInMatch ? cGood : '#394861';
          const fill = isCur ? (mismatch ? '#3a161d' : '#163125') : isInMatch ? '#142d22' : '#131b2b';
          svg.h('rect', { x: x + 2, y: yT, width: cs - 4, height: cs - 4, rx: 7, fill, stroke, 'stroke-width': isCur || isInMatch ? 2.6 : 1.3 }, g);
          svg.text(g, x + cs / 2, yT + cs / 2 + 4, text[k], C.ink, 18, 'middle', { 'font-weight': 700 });
          svg.text(g, x + cs / 2, yT - 10, String(k), isCur ? cAct : C.muted, 11.5, 'middle');
        }

        const shift = clamp(i - j, 0, Math.max(0, text.length - pattern.length));
        svg.text(g, x0 - 14, yP + cs / 2 + 5, 'Pattern', C.muted, 13, 'end', { 'font-weight': 600 });
        for (let k = 0; k < pattern.length; k++) {
          const x = x0 + (shift + k) * cs;
          const isCur = k === j;
          const isPref = k < j;
          const stroke = isCur ? (mismatch ? cBad : matched ? cGood : cAct) : isPref ? cZone : '#394861';
          const fill = isCur ? (mismatch ? '#3a161d' : '#163125') : isPref ? '#14263a' : '#131b2b';
          svg.h('rect', { x: x + 2, y: yP, width: cs - 4, height: cs - 4, rx: 7, fill, stroke, 'stroke-width': isCur || isPref ? 2.6 : 1.3 }, g);
          svg.text(g, x + cs / 2, yP + cs / 2 + 4, pattern[k], C.ink, 18, 'middle', { 'font-weight': 700 });
          svg.text(g, x + cs / 2, yP + cs + 14, `j=${k}`, isCur ? cAct : C.muted, 11.5, 'middle');
        }

        // LPS table
        const lpsX0 = Math.floor((W - pattern.length * cs) / 2);
        svg.text(g, W / 2, yL - 18, 'Prefix Function (LPS: longest proper prefix also a suffix)', cPiv, 14, 'middle', { 'font-weight': 700 });
        for (let k = 0; k < pattern.length; k++) {
          const x = lpsX0 + k * cs;
          const isUsed = mismatch && j > 0 && k === j - 1;
          svg.h('rect', { x: x + 2, y: yL, width: cs - 4, height: 46, rx: 7, fill: isUsed ? '#2c1f3d' : '#131b2b', stroke: isUsed ? cPiv : '#394861', 'stroke-width': isUsed ? 2.6 : 1.3 }, g);
          svg.text(g, x + cs / 2, yL + 18, pattern[k], C.muted, 12, 'middle');
          svg.text(g, x + cs / 2, yL + 38, String(lps[k]), isUsed ? cPiv : C.ink, 16, 'middle', { 'font-weight': 700 });
        }
      } else {
        const arr = f.arr;
        const n = arr.length;
        const padL = 44, padR = 44;
        const plotW = W - padL - padR;
        const baseY = 434;
        const topY = 122;
        const maxBarH = baseY - topY;
        const minV = Math.min(...arr);
        const maxV = Math.max(...arr);
        const span = Math.max(1, maxV - Math.min(0, minV));
        const slot = plotW / n;
        const bw = Math.min(64, slot * 0.68);

        // Active range highlight backdrop
        if (f.range && f.range[0] >= 0 && f.range[1] >= f.range[0]) {
          const rx1 = padL + f.range[0] * slot + 2;
          const rx2 = padL + (f.range[1] + 1) * slot - 2;
          svg.h('rect', { x: rx1, y: topY - 26, width: Math.max(8, rx2 - rx1), height: maxBarH + 34, rx: 10, fill: '#122033', 'fill-opacity': 0.55, stroke: '#2c415e', 'stroke-dasharray': '6 4' }, g);
        }

        // Baseline
        svg.h('line', { x1: padL, y1: baseY, x2: W - padR, y2: baseY, stroke: '#ffffff', 'stroke-opacity': 0.25 }, g);

        const settledSet = new Set(f.settled || []);
        const swapSet = new Set(f.swapIdxs || []);
        const cmpSet = new Set(f.compareIdxs || []);

        for (let k = 0; k < n; k++) {
          const v = arr[k];
          const normH = ((v - Math.min(0, minV)) / span);
          const bh = Math.max(18, Math.round(normH * (maxBarH - 22)) + 16);
          const bx = padL + k * slot + (slot - bw) / 2;
          const by = baseY - bh;

          const inRange = f.range && k >= f.range[0] && k <= f.range[1];
          const isPiv = k === f.pivotIdx;
          const isSwap = swapSet.has(k);
          const isCmp = cmpSet.has(k);
          const isSet = settledSet.has(k);

          let fill = '#3b4e6d', op = 0.72, stroke = '#2c3950';
          if (isPiv) { fill = cPiv; op = 0.92; stroke = cPiv; }
          else if (isSwap) { fill = cBad; op = 0.9; stroke = cBad; }
          else if (isCmp) { fill = cAct; op = 0.92; stroke = cAct; }
          else if (isSet) { fill = cGood; op = 0.85; stroke = cGood; }
          else if (inRange) { fill = cZone; op = 0.78; stroke = cZone; }
          else if (tr.algo === 'binary_search' || tr.algo === 'sliding_window') { fill = '#222d40'; op = 0.45; }

          svg.h('rect', { x: bx, y: by, width: bw, height: bh, rx: 6, fill, 'fill-opacity': op, stroke, 'stroke-width': isPiv || isCmp || isSwap ? 2.4 : 1.2 }, g);
          svg.text(g, bx + bw / 2, by - 8, String(v), isCmp || isPiv ? C.ink : C.ink, 14, 'middle', { 'font-weight': 700, opacity: (tr.algo === 'binary_search' && !inRange && !isSet) ? 0.45 : 1 });
          svg.text(g, bx + bw / 2, baseY + 20, String(k), C.muted, 12, 'middle');
        }

        // Pointer pills stacked cleanly by index so they never overlap
        const byIdx = new Map();
        for (const [label, pIdx] of Object.entries(f.pointers || {})) {
          if (pIdx < 0 || pIdx >= n) continue;
          if (!byIdx.has(pIdx)) byIdx.set(pIdx, []);
          byIdx.get(pIdx).push(label);
        }
        const ptrColor = lbl => (lbl === 'piv' ? cPiv : lbl === 'mid' || lbl === 'j' ? cAct : lbl === 'L' || lbl === 'i' || lbl === 'lo' ? cZone : cBad);
        for (const [pIdx, labels] of byIdx.entries()) {
          const cx = padL + pIdx * slot + slot / 2;
          labels.forEach((lbl, stackIdx) => {
            const py = baseY + 34 + stackIdx * 24;
            const col = ptrColor(lbl);
            const pw = Math.max(26, lbl.length * 9 + 12);
            svg.h('rect', { x: cx - pw / 2, y: py, width: pw, height: 20, rx: 5, fill: '#0b0f19', stroke: col, 'stroke-width': 1.4 }, g);
            svg.text(g, cx, py + 14, lbl, col, 12, 'middle', { 'font-weight': 700 });
          });
        }
      }

      // Bottom narration banner
      const footY = H - 56;
      const isKmpMismatch = Boolean(f.kmp && f.kmp.mismatch);
      const isSuccess = !isKmpMismatch && (f.kmp ? Boolean(f.kmp.matched && f.settled && f.settled.length) : f.foundIdx >= 0);
      svg.h('rect', { x: 24, y: footY, width: W - 48, height: 40, rx: 8, fill: '#0f1523', stroke: isKmpMismatch ? cBad : isSuccess ? cGood : '#2c3950' }, g);
      svg.text(g, W / 2, footY + 25, f.note, isKmpMismatch ? cBad : isSuccess ? cGood : C.ink, 13.8, 'middle', { 'font-weight': 600 });
    };
  }

  MT.registerTool('array_sort_ptr', {
    at: 'main',
    props: {
      algo: E('quicksort', ALGOS),
      arr: V([38, 19, 52, 11, 44, 27, 8, 33], -999, 999, { minLen: 2, maxLen: 12 }),
      target: N(27, -999, 999),
      step: N(0, 0, 40)
    },
    fields: ['text', 'pattern'],
    math: { arraySortTrace, computeLPS },
    validate,
    quantities,
    build
  });
})(typeof window !== 'undefined' ? window : globalThis);
