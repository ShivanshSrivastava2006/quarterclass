/* tiling.js - MathTools plugin: SRAM-tiled matmul + HBM vs naive traffic counter */
(function (root) {
  'use strict';
  const MT = typeof require === 'function' ? require('../mt.js') : root.MT;
  if (!MT || !MT.registerTool) return;
  const { clamp, isNum, fmt } = MT;
  const { N } = MT.schema;

  function tilingCalc(M_, N_, K_, tile_, step_, bpe_) {
    const M = clamp(Math.round(isNum(M_) ? M_ : 8), 2, 16);
    const Nn = clamp(Math.round(isNum(N_) ? N_ : 8), 2, 16);
    const K = clamp(Math.round(isNum(K_) ? K_ : 8), 2, 16);
    const T = clamp(Math.round(isNum(tile_) ? tile_ : 2), 1, Math.max(M, Nn, K));
    const bpe = clamp(Math.round(isNum(bpe_) ? bpe_ : 2), 1, 4);
    const tm = Math.ceil(M / T), tn = Math.ceil(Nn / T), tk = Math.ceil(K / T);
    const totalSteps = tm * tn * tk;
    const done = clamp(Math.floor(isNum(step_) ? step_ : 0), 0, totalSteps);

    let hbmBytes = 0, flops = 0;
    let cur = null;
    for (let s = 0; s < done; s++) {
      const ci = Math.floor(s / (tn * tk));
      const cj = Math.floor((s % (tn * tk)) / tk);
      const ck = s % tk;
      const rm = Math.min(T, M - ci * T);
      const rn = Math.min(T, Nn - cj * T);
      const rk = Math.min(T, K - ck * T);
      hbmBytes += (rm * rk + rk * rn) * bpe;
      if (ck === tk - 1) hbmBytes += rm * rn * bpe;
      flops += 2 * rm * rn * rk;
      if (s === done - 1) cur = { ci, cj, ck, rm, rn, rk };
    }
    const fullTiledHbm = (M * K * tn + K * Nn * tm + M * Nn) * bpe;
    const naiveHbm = (2 * M * Nn * K + M * Nn) * bpe;
    const reuse = hbmBytes > 0 ? (flops / hbmBytes) : 0;
    return { M, N: Nn, K, T, bpe, tm, tn, tk, totalSteps, done, cur, hbmBytes, flops, fullTiledHbm, naiveHbm, reuse };
  }

  function quantities(tool, p) {
    const r = tilingCalc(p.M, p.N, p.K, p.tile, p.step, p.bpe);
    return { step: r.done, total_steps: r.totalSteps, hbm_bytes: r.hbmBytes, naive_hbm: r.naiveHbm, flops: r.flops, reuse: r.reuse };
  }

  function build(host, tool, C, svg) {
    const W = tool.wide ? 1236 : 760, H = 600;
    const el = svg.h('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}` }, host);
    const g = svg.h('g', {}, el);

    return props => {
      const r = tilingCalc(props.M, props.N, props.K, props.tile, props.step, props.bpe);
      g.textContent = '';

      const cA = C.row || C.lmin || '#4dd2ff', cB = C.col || C.path || '#ffa94d', cC = C.kappa || '#ffd166', cDone = C.grad || '#7bd88f';
      svg.text(g, 28, 34, `Tiled Matmul  (${r.M}×${r.K}) × (${r.K}×${r.N})   tile T = ${r.T}   step ${r.done}/${r.totalSteps}`, C.ink, 18, 'start', { 'font-weight': 700 });

      const maxDim = Math.max(r.M, r.N, r.K);
      const cs = Math.min(20, Math.floor(175 / maxDim));
      const wA = r.K * cs, hA = r.M * cs;
      const wB = r.N * cs, hB = r.K * cs;
      const wC = r.N * cs, hC = r.M * cs;
      const gap = 46;
      const totW = wA + wB + wC + gap * 2;
      const xA = (W - totW) / 2, xB = xA + wA + gap, xC = xB + wB + gap;
      const y0 = 96;

      svg.text(g, xA + wA / 2, y0 - 14, `A (${r.M}×${r.K})`, cA, 15, 'middle', { 'font-weight': 700 });
      svg.text(g, xB + wB / 2, y0 - 14, `B (${r.K}×${r.N})`, cB, 15, 'middle', { 'font-weight': 700 });
      svg.text(g, xC + wC / 2, y0 - 14, `C (${r.M}×${r.N})`, cC, 15, 'middle', { 'font-weight': 700 });
      svg.text(g, xA + wA + gap / 2, y0 + Math.max(hA, hB) / 2 + 6, '×', C.muted, 24);
      svg.text(g, xB + wB + gap / 2, y0 + Math.max(hA, hB) / 2 + 6, '=', C.muted, 24);

      const drawTiled = (ox, oy, R, Cn, hiFn) => {
        for (let ti = 0; ti < Math.ceil(R / r.T); ti++) {
          for (let tj = 0; tj < Math.ceil(Cn / r.T); tj++) {
            const rh = Math.min(r.T, R - ti * r.T) * cs, rw = Math.min(r.T, Cn - tj * r.T) * cs;
            const st = hiFn(ti, tj);
            svg.h('rect', { x: ox + tj * r.T * cs, y: oy + ti * r.T * cs, width: rw, height: rh,
              fill: st.fill || '#0f1523', 'fill-opacity': st.op || 0.8, stroke: st.stroke || '#394861', 'stroke-width': st.w || 1.2 }, g);
          }
        }
      };

      const cur = r.cur;
      drawTiled(xA, y0, r.M, r.K, (ti, tk) => cur && cur.ci === ti && cur.ck === tk
        ? { fill: cA, op: 0.45, stroke: cA, w: 2.5 } : { fill: '#121a2a', op: 0.9, stroke: '#394861', w: 1 });
      drawTiled(xB, y0, r.K, r.N, (tk, tj) => cur && cur.ck === tk && cur.cj === tj
        ? { fill: cB, op: 0.45, stroke: cB, w: 2.5 } : { fill: '#121a2a', op: 0.9, stroke: '#394861', w: 1 });

      const curTileIdx = cur ? cur.ci * r.tn + cur.cj : -1;
      drawTiled(xC, y0, r.M, r.N, (ti, tj) => {
        const tIdx = ti * r.tn + tj;
        if (cur && ti === cur.ci && tj === cur.cj) return { fill: cC, op: 0.48, stroke: cC, w: 2.8 };
        if (cur && (tIdx < curTileIdx || (r.done === r.totalSteps))) return { fill: cDone, op: 0.3, stroke: cDone, w: 1.5 };
        return { fill: '#121a2a', op: 0.9, stroke: '#394861', w: 1 };
      });

      // SRAM & HBM Traffic panel at bottom
      const py = Math.max(y0 + hA, y0 + hB, y0 + hC) + 38;
      svg.h('rect', { x: 28, y: py, width: W - 56, height: H - py - 24, rx: 10, fill: '#0f1523', stroke: '#2c3950' }, g);

      const curDesc = cur
        ? `SRAM loads A[${cur.ci},${cur.ck}] (${cur.rm}×${cur.rk}) + B[${cur.ck},${cur.cj}] (${cur.rk}×${cur.rn}) → accumulates C[${cur.ci},${cur.cj}]`
        : 'Ready: step through (ci, cj, ck) tiles to load A & B blocks into fast SRAM.';
      svg.text(g, 46, py + 28, curDesc, cur ? cC : C.muted, 15, 'start', { 'font-weight': 600 });

      // Traffic comparison bars
      const bx = 46, bwMax = W - 260, by1 = py + 58, by2 = py + 102;
      const maxHbm = Math.max(1, r.naiveHbm);
      svg.text(g, bx, by1 - 8, `Tiled HBM traffic (so far): ${fmt(r.hbmBytes)} B   (full tiled: ${fmt(r.fullTiledHbm)} B)`, cDone, 14, 'start', { 'font-weight': 600 });
      svg.h('rect', { x: bx, y: by1, width: bwMax, height: 18, rx: 4, fill: '#0b0f19', stroke: '#2c3950' }, g);
      svg.h('rect', { x: bx, y: by1, width: Math.max(4, (r.hbmBytes / maxHbm) * bwMax), height: 18, rx: 4, fill: cDone, 'fill-opacity': 0.85 }, g);

      svg.text(g, bx, by2 - 8, `Untiled naive HBM traffic (total): ${fmt(r.naiveHbm)} B   (save ~${fmt(r.naiveHbm / Math.max(1, r.fullTiledHbm))}× bandwidth)`, C.lmax || '#ff6b6b', 14, 'start', { 'font-weight': 600 });
      svg.h('rect', { x: bx, y: by2, width: bwMax, height: 18, rx: 4, fill: C.lmax || '#ff6b6b', 'fill-opacity': 0.7 }, g);

      svg.text(g, W - 46, py + 82, `AI = ${fmt(r.reuse)} F/B`, cC, 20, 'end', { 'font-weight': 700 });
      svg.text(g, W - 46, py + 106, `${fmt(r.flops)} FLOPs`, C.muted, 13, 'end');
    };
  }

  MT.registerTool('tiling', {
    at: 'main',
    props: {
      M: N(8, 2, 16),
      N: N(8, 2, 16),
      K: N(8, 2, 16),
      tile: N(2, 1, 8),
      step: N(0, 0, 512),
      bpe: N(2, 1, 4)
    },
    math: { tilingCalc },
    quantities,
    build
  });
})(typeof window !== 'undefined' ? window : globalThis);
