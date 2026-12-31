/* hypothesis_power.js - MathTools plugin: Hypothesis Testing, p-Value, Type I/II Error & Power */
(function (root) {
  'use strict';
  const MT = root.MT || (typeof require === 'function' ? require('../mt.js') : null);
  if (!MT || !MT.registerTool) return;
  const { clamp, isNum, fmt } = MT;
  const { N, I, B } = MT.schema;

  // Abramowitz-Stegun 7.1.26 erf(x), max error < 1.5e-7
  function erfAS(x) {
    const sign = x < 0 ? -1 : 1;
    const ax = Math.abs(x);
    const t = 1 / (1 + 0.3275911 * ax);
    const poly = (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t);
    return sign * (1 - poly * Math.exp(-ax * ax));
  }

  function normalCdf(z) {
    return 0.5 * (1 + erfAS(z / Math.SQRT2));
  }

  function normalPdf(z) {
    return Math.exp(-0.5 * z * z) / Math.sqrt(2 * Math.PI);
  }

  function normalInvCdf(p) {
    const q = clamp(p, 1e-12, 1 - 1e-12);
    let lo = -8, hi = 8;
    for (let i = 0; i < 60; i++) {
      const mid = 0.5 * (lo + hi);
      if (normalCdf(mid) < q) lo = mid;
      else hi = mid;
    }
    return 0.5 * (lo + hi);
  }

  function hypothesisPowerCalc(effectD, nRaw, alphaRaw, twoTailedRaw) {
    const d = clamp(isNum(effectD) ? effectD : 0.8, 0, 3);
    const n = clamp(Math.round(isNum(nRaw) ? nRaw : 25), 5, 200);
    const alpha = clamp(isNum(alphaRaw) ? alphaRaw : 0.05, 0.005, 0.2);
    const twoTailed = typeof twoTailedRaw === 'boolean' ? twoTailedRaw : true;

    const se = 1 / Math.sqrt(n);
    const delta = d * Math.sqrt(n); // non-centrality shift under H1 in Z units
    const zCrit = twoTailed ? normalInvCdf(1 - alpha / 2) : normalInvCdf(1 - alpha);

    let beta, power;
    if (twoTailed) {
      beta = clamp(normalCdf(zCrit - delta) - normalCdf(-zCrit - delta), 0, 1);
      power = clamp(1 - beta, 0, 1);
    } else {
      beta = clamp(normalCdf(zCrit - delta), 0, 1);
      power = clamp(1 - beta, 0, 1);
    }
    // Two-tailed/one-tailed p-value observed at the H1 center z = delta
    const pAtCenter = twoTailed ? 2 * (1 - normalCdf(Math.abs(delta))) : (1 - normalCdf(delta));

    return {
      effect_d: d,
      n,
      alpha,
      two_tailed: twoTailed,
      se,
      delta,
      z_crit: zCrit,
      beta,
      power,
      p_at_delta: clamp(pAtCenter, 0, 1)
    };
  }

  function quantities(tool, p) {
    const r = hypothesisPowerCalc(p.effect_d, p.n, p.alpha, p.two_tailed);
    return {
      effect_d: r.effect_d,
      n: r.n,
      alpha: r.alpha,
      beta: r.beta,
      power: r.power,
      z_crit: r.z_crit,
      delta: r.delta,
      se: r.se
    };
  }

  function build(host, tool, C, svg) {
    const W = tool.wide ? 1236 : 760, H = 600;
    const el = svg.h('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}` }, host);
    const cid = 'clip_hp_' + tool.id;
    svg.h('clipPath', { id: cid }, svg.h('defs', {}, el))
      .appendChild(svg.h('rect', { x: 56, y: 74, width: W - 84, height: 356 }));
    const g = svg.h('g', {}, el);

    return p => {
      const r = hypothesisPowerCalc(p.effect_d, p.n, p.alpha, p.two_tailed);
      g.textContent = '';

      const cH0 = C.lmin || '#4dd2ff';
      const cH1 = C.area || '#b197fc';
      const cAlpha = C.lmax || '#ff6b6b';
      const cBeta = C.kappa || '#ffd166';
      const cPower = C.grad || '#7bd88f';

      // Header
      svg.text(g, 28, 34, 'Hypothesis Testing & Statistical Power', C.ink, 19, 'start', { 'font-weight': 700 });
      const tailLabel = r.two_tailed ? 'Two-tailed' : 'One-tailed';
      svg.h('rect', { x: W - 216, y: 12, width: 188, height: 30, rx: 8, fill: '#0f1523', stroke: cAlpha, 'stroke-width': 1.4 }, g);
      svg.text(g, W - 122, 32, `${tailLabel}  |  α = ${fmt(r.alpha)}`, cAlpha, 14, 'middle', { 'font-weight': 700 });

      // Legend row above plot
      const legY = 58;
      const legends = [
        [56, cAlpha, 'α (Type I)'],
        [168, cBeta, 'β (Type II)'],
        [284, cPower, '1−β (Power)'],
        [414, cH0, 'H₀ curve'],
        [516, cH1, 'H₁ curve']
      ];
      legends.forEach(([lx, col, lbl]) => {
        svg.h('rect', { x: lx, y: legY - 9, width: 14, height: 10, rx: 3, fill: col, 'fill-opacity': 0.8 }, g);
        svg.text(g, lx + 20, legY, lbl, col, 13, 'start', { 'font-weight': 600 });
      });

      // Plot geometry (headroom above peak for z_crit tag and H0/H1 labels with zero overlap)
      const ax = 56, ay = 74, aw = W - 84, ah = 356, ab = ay + ah;
      const xmin = -3.8;
      const xmax = Math.max(4.8, r.delta + 3.5);
      const ymax = 0.54;
      const X = z => ax + ((z - xmin) / (xmax - xmin)) * aw;
      const Y = y => ab - (y / ymax) * ah;

      svg.h('rect', { x: ax, y: ay, width: aw, height: ah, rx: 8, fill: '#0f1523', stroke: '#2c3950' }, g);

      // Subtle x grid
      const stepTick = xmax - xmin > 16 ? 4 : xmax - xmin > 10 ? 2 : 1;
      for (let z = Math.ceil(xmin / stepTick) * stepTick; z <= Math.floor(xmax); z += stepTick) {
        svg.h('line', { x1: X(z), y1: ay, x2: X(z), y2: ab, stroke: '#ffffff', 'stroke-opacity': z === 0 ? 0.22 : 0.07 }, g);
        svg.text(g, X(z), ab + 18, String(z), C.muted, 12, 'middle');
      }
      svg.text(g, ax + aw / 2, ab + 36, 'Test statistic Z  (shift δ = d√n)', C.muted, 13, 'middle');

      const cg = svg.h('g', { 'clip-path': `url(#${cid})` }, g);

      function shadeRegion(zStart, zEnd, mu, col, op) {
        if (zEnd <= zStart) return;
        const steps = 64;
        let d = `M${X(zStart).toFixed(1)} ${ab} `;
        for (let i = 0; i <= steps; i++) {
          const z = zStart + ((zEnd - zStart) * i) / steps;
          d += `L${X(z).toFixed(1)} ${Y(normalPdf(z - mu)).toFixed(1)} `;
        }
        d += `L${X(zEnd).toFixed(1)} ${ab} Z`;
        svg.h('path', { d, fill: col, 'fill-opacity': op }, cg);
      }

      // 1. Shade Power (1 - beta) under H1 in rejection region
      shadeRegion(r.z_crit, xmax, r.delta, cPower, 0.34);
      if (r.two_tailed) shadeRegion(xmin, -r.z_crit, r.delta, cPower, 0.34);

      // 2. Shade Type II error (beta) under H1 in non-rejection region
      const accLo = r.two_tailed ? -r.z_crit : xmin;
      shadeRegion(accLo, r.z_crit, r.delta, cBeta, 0.32);

      // 3. Shade Type I error (alpha) under H0 in rejection region
      shadeRegion(r.z_crit, xmax, 0, cAlpha, 0.55);
      if (r.two_tailed) shadeRegion(xmin, -r.z_crit, 0, cAlpha, 0.55);

      // Draw H0 and H1 curves
      const N_ = 180;
      let d0 = '', d1 = '';
      for (let i = 0; i <= N_; i++) {
        const z = xmin + ((xmax - xmin) * i) / N_;
        d0 += (i ? 'L' : 'M') + `${X(z).toFixed(1)} ${Y(normalPdf(z)).toFixed(1)} `;
        d1 += (i ? 'L' : 'M') + `${X(z).toFixed(1)} ${Y(normalPdf(z - r.delta)).toFixed(1)} `;
      }
      svg.h('path', { d: d0, fill: 'none', stroke: cH0, 'stroke-width': 3.0 }, cg);
      svg.h('path', { d: d1, fill: 'none', stroke: cH1, 'stroke-width': 3.0 }, cg);

      // Critical threshold line(s)
      const cxPos = X(r.z_crit);
      svg.h('line', { x1: cxPos, y1: ay + 32, x2: cxPos, y2: ab, stroke: cAlpha, 'stroke-width': 2.2, 'stroke-dasharray': '6 4' }, cg);
      if (r.two_tailed) {
        const cxNeg = X(-r.z_crit);
        svg.h('line', { x1: cxNeg, y1: ay + 32, x2: cxNeg, y2: ab, stroke: cAlpha, 'stroke-width': 2.0, 'stroke-dasharray': '6 4', opacity: 0.8 }, cg);
      }

      // Peak labels H0 and H1 (sit cleanly above peaks, well below the z_crit banner at ay+22)
      const h0x = clamp(X(0), ax + 24, ax + aw - 24);
      const h1x = clamp(X(r.delta), ax + 56, ax + aw - 56);
      const overlap = Math.abs(h1x - h0x) < 92;
      const peakY = Y(normalPdf(0));
      svg.text(g, h0x, peakY - 12, 'H₀', cH0, 16, 'middle', { 'font-weight': 700, 'paint-order': 'stroke', stroke: '#0f1523', 'stroke-width': 4 });
      svg.text(g, h1x, peakY - (overlap ? 30 : 12), `H₁ (δ=${fmt(r.delta)})`, cH1, 15, 'middle', { 'font-weight': 700, 'paint-order': 'stroke', stroke: '#0f1523', 'stroke-width': 4 });

      // Critical value tag at top of dashed threshold line (never collides with H0 or H1)
      const critTagX = clamp(cxPos, ax + 58, ax + aw - 58);
      svg.text(g, critTagX, ay + 22, `z_crit = ${fmt(r.z_crit)}`, cAlpha, 13, 'middle', { 'font-weight': 700, 'paint-order': 'stroke', stroke: '#0f1523', 'stroke-width': 4 });

      // Bottom Power vs Type II Gauge + numeric readout strip
      const footY = 482;
      svg.h('rect', { x: 28, y: footY, width: W - 56, height: 102, rx: 10, fill: '#0f1523', stroke: '#2c3950' }, g);

      const barX = 48, barY = footY + 34, barW = W - 96, barH = 22;
      const powW = barW * r.power;
      svg.text(g, barX, footY + 22, `Power (1 − β) = ${(r.power * 100).toFixed(1)}%`, cPower, 15, 'start', { 'font-weight': 700 });
      svg.text(g, barX + barW, footY + 22, `Type II Miss β = ${(r.beta * 100).toFixed(1)}%`, cBeta, 15, 'end', { 'font-weight': 700 });
      svg.h('rect', { x: barX, y: barY, width: barW, height: barH, rx: 6, fill: cBeta, 'fill-opacity': 0.55 }, g);
      svg.h('rect', { x: barX, y: barY, width: Math.max(0, powW), height: barH, rx: 6, fill: cPower, 'fill-opacity': 0.88 }, g);

      // 80% benchmark notch
      const x80 = barX + barW * 0.8;
      svg.h('line', { x1: x80, y1: barY - 4, x2: x80, y2: barY + barH + 4, stroke: '#ffffff', 'stroke-width': 2, 'stroke-dasharray': '3 2' }, g);
      svg.text(g, x80, barY + barH + 16, '80% target', C.muted, 11, 'middle');

      svg.text(g, W / 2, footY + 88,
        `d = ${fmt(r.effect_d)}   |   n = ${r.n}   |   δ = d√n = ${fmt(r.delta)}   |   α = ${fmt(r.alpha)}   |   β = ${fmt(r.beta)}`,
        C.ink, 14, 'middle', { 'font-weight': 600 });
    };
  }

  MT.registerTool('hypothesis_power', {
    at: 'main',
    props: {
      effect_d: N(0.8, 0, 3),
      n: I(25, 5, 200),
      alpha: N(0.05, 0.005, 0.2),
      two_tailed: B(true)
    },
    math: { erfAS, normalCdf, normalInvCdf, hypothesisPowerCalc },
    quantities,
    build
  });
})(typeof window !== 'undefined' ? window : globalThis);
