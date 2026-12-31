/* clt_sampling.js - MathTools plugin: Central Limit Theorem & LLN seeded drop-ball simulator */
(function (root) {
  'use strict';
  const MT = root.MT || (typeof require === 'function' ? require('../mt.js') : null);
  if (!MT || !MT.registerTool) return;
  const { clamp, isNum, fmt } = MT;
  const { I, E } = MT.schema;

  const DISTS = ['uniform', 'exponential', 'bimodal', 'bernoulli'];

  function mulberry32(seed) {
    let a = (Math.floor(seed) >>> 0) || 1;
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function normalPdf(x, mu, sd) {
    const s = Math.max(1e-6, sd);
    const z = (x - mu) / s;
    return Math.exp(-0.5 * z * z) / (s * Math.sqrt(2 * Math.PI));
  }

  function distSpec(kind) {
    switch (kind) {
      case 'uniform':
        return {
          kind: 'uniform',
          label: 'Uniform(0, 1)',
          mu: 0.5,
          sigma: Math.sqrt(1 / 12),
          xmin: 0,
          xmax: 1,
          discrete: false,
          pdf: x => (x >= 0 && x <= 1 ? 1 : 0),
          sample: rng => rng()
        };
      case 'exponential':
        return {
          kind: 'exponential',
          label: 'Exponential(λ=1)',
          mu: 1.0,
          sigma: 1.0,
          xmin: 0,
          xmax: 4.0,
          discrete: false,
          pdf: x => (x >= 0 ? Math.exp(-x) : 0),
          sample: rng => -Math.log(Math.max(1e-12, 1 - rng()))
        };
      case 'bimodal':
        return {
          kind: 'bimodal',
          label: 'Bimodal Mixture',
          mu: 0.5,
          sigma: Math.sqrt(0.08 * 0.08 + 0.3 * 0.3),
          xmin: 0,
          xmax: 1,
          discrete: false,
          pdf: x => 0.5 * normalPdf(x, 0.2, 0.08) + 0.5 * normalPdf(x, 0.8, 0.08),
          sample: rng => {
            const pick = rng() < 0.5 ? 0.2 : 0.8;
            const u1 = Math.max(1e-12, rng());
            const u2 = rng();
            const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
            return pick + 0.08 * z;
          }
        };
      case 'bernoulli':
        return {
          kind: 'bernoulli',
          label: 'Bernoulli(p=0.3)',
          mu: 0.3,
          sigma: Math.sqrt(0.3 * 0.7),
          xmin: -0.1,
          xmax: 1.1,
          discrete: true,
          pdf: x => (Math.abs(x) < 0.05 ? 0.7 : Math.abs(x - 1) < 0.05 ? 0.3 : 0),
          sample: rng => (rng() < 0.3 ? 1 : 0)
        };
      default:
        return distSpec('exponential');
    }
  }

  function cltSimulate(popDist, sampleN, trials, seed) {
    const kind = DISTS.includes(popDist) ? popDist : 'exponential';
    const spec = distSpec(kind);
    const n = Math.max(1, Math.min(50, Math.round(isNum(sampleN) ? sampleN : 10)));
    const T = Math.max(1, Math.min(200, Math.round(isNum(trials) ? trials : 50)));
    const sd = Math.max(1, Math.min(999, Math.round(isNum(seed) ? seed : 42)));
    const rng = mulberry32(sd * 2654435761 ^ (n * 97));

    const means = [];
    let lastSample = [];
    for (let t = 0; t < T; t++) {
      let sum = 0;
      const cur = t === T - 1 ? [] : null;
      for (let i = 0; i < n; i++) {
        const v = spec.sample(rng);
        sum += v;
        if (cur) cur.push(v);
      }
      means.push(sum / n);
      if (cur) lastSample = cur;
    }

    const empMean = means.reduce((a, b) => a + b, 0) / T;
    const empVar = T > 1
      ? means.reduce((a, b) => a + (b - empMean) * (b - empMean), 0) / (T - 1)
      : 0;
    const empSe = Math.sqrt(empVar);
    const theoSe = spec.sigma / Math.sqrt(n);

    // Histogram binning over display range
    const binsCount = 24;
    const hMin = spec.xmin, hMax = spec.xmax;
    const binW = (hMax - hMin) / binsCount;
    const counts = new Array(binsCount).fill(0);
    for (const m of means) {
      const idx = clamp(Math.floor((m - hMin) / binW), 0, binsCount - 1);
      counts[idx]++;
    }
    const densities = counts.map(c => c / (T * binW));

    return {
      pop_dist: kind,
      label: spec.label,
      sample_n: n,
      trials: T,
      seed: sd,
      pop_mean: spec.mu,
      pop_sd: spec.sigma,
      theo_se: theoSe,
      emp_mean: empMean,
      emp_se: empSe,
      means,
      lastSample,
      binsCount,
      binW,
      counts,
      densities,
      xmin: hMin,
      xmax: hMax,
      discrete: spec.discrete,
      spec
    };
  }

  function quantities(tool, p) {
    const r = cltSimulate(p.pop_dist, p.sample_n, p.trials, p.seed);
    return {
      pop_mean: r.pop_mean,
      pop_sd: r.pop_sd,
      theo_se: r.theo_se,
      emp_mean: r.emp_mean,
      emp_se: r.emp_se,
      sample_n: r.sample_n,
      trials: r.trials,
      seed: r.seed
    };
  }

  function build(host, tool, C, svg) {
    const W = tool.wide ? 1236 : 760, H = 600;
    const el = svg.h('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}` }, host);
    const g = svg.h('g', {}, el);

    return p => {
      const r = cltSimulate(p.pop_dist, p.sample_n, p.trials, p.seed);
      g.textContent = '';

      const cPop = C.lmin || '#4dd2ff';
      const cBall = C.kappa || '#ffd166';
      const cHist = C.grad || '#7bd88f';
      const cNorm = C.lmax || '#ff6b6b';

      // Header
      svg.text(g, 28, 34, `Central Limit Theorem  (${r.label})`, C.ink, 19, 'start', { 'font-weight': 700 });
      svg.h('rect', { x: W - 236, y: 12, width: 208, height: 30, rx: 8, fill: '#0f1523', stroke: cBall, 'stroke-width': 1.4 }, g);
      svg.text(g, W - 132, 32, `n = ${r.sample_n}   |   trials = ${r.trials}`, cBall, 14, 'middle', { 'font-weight': 700 });

      const ax = 58, aw = W - 88;
      const X = x => ax + ((clamp(x, r.xmin, r.xmax) - r.xmin) / (r.xmax - r.xmin)) * aw;

      // ---------- Tier 1: Population distribution + dropped sample balls ----------
      const t1Top = 58, t1Bot = 216, t1H = t1Bot - t1Top;
      svg.h('rect', { x: ax, y: t1Top, width: aw, height: t1H, rx: 8, fill: '#0f1523', stroke: '#2c3950' }, g);
      svg.text(g, ax + 14, t1Top + 20, `1. Population X  (μ = ${fmt(r.pop_mean)}, σ = ${fmt(r.pop_sd)})`, cPop, 14, 'start', { 'font-weight': 700 });
      svg.text(g, ax + aw - 14, t1Top + 20, `Latest sample of n=${r.sample_n} balls (yellow)`, cBall, 12, 'end');

      const pBase = t1Bot - 22, pPlotH = t1H - 54;
      if (r.discrete) {
        // Bernoulli bars at 0 and 1
        const bw = 46;
        [[0, 0.7], [1, 0.3]].forEach(([vx, pr]) => {
          const bh = pr * pPlotH;
          svg.h('rect', { x: X(vx) - bw / 2, y: pBase - bh, width: bw, height: bh, rx: 5, fill: cPop, 'fill-opacity': 0.35, stroke: cPop, 'stroke-width': 2 }, g);
          svg.text(g, X(vx), pBase - bh - 6, `${(pr * 100).toFixed(0)}%`, cPop, 12, 'middle', { 'font-weight': 700 });
        });
      } else {
        const N_ = 140;
        let maxP = 0.5;
        const pts = [];
        for (let i = 0; i <= N_; i++) {
          const xv = r.xmin + ((r.xmax - r.xmin) * i) / N_;
          const yv = r.spec.pdf(xv);
          if (yv > maxP) maxP = yv;
          pts.push([xv, yv]);
        }
        let d = '';
        pts.forEach(([xv, yv], i) => {
          const py = pBase - (yv / (maxP * 1.1)) * pPlotH;
          d += (i ? 'L' : 'M') + `${X(xv).toFixed(1)} ${py.toFixed(1)} `;
        });
        svg.h('path', { d: d + `L${X(r.xmax).toFixed(1)} ${pBase} L${X(r.xmin).toFixed(1)} ${pBase} Z`, fill: cPop, 'fill-opacity': 0.18 }, g);
        svg.h('path', { d, fill: 'none', stroke: cPop, 'stroke-width': 2.6 }, g);
      }
      svg.h('line', { x1: ax + 6, y1: pBase, x2: ax + aw - 6, y2: pBase, stroke: '#ffffff', 'stroke-opacity': 0.25 }, g);

      // Population mean dashed guide
      svg.h('line', { x1: X(r.pop_mean), y1: t1Top + 28, x2: X(r.pop_mean), y2: pBase, stroke: cPop, 'stroke-width': 1.6, 'stroke-dasharray': '4 4', opacity: 0.7 }, g);

      // Latest sample drop-balls along population baseline
      const showBalls = r.lastSample.slice(0, 25);
      showBalls.forEach((v, idx) => {
        const jitterY = (idx % 3) * 7;
        svg.h('circle', { cx: X(v), cy: pBase - 7 - jitterY, r: 4.2, fill: cBall, stroke: '#0b0f19', 'stroke-width': 1 }, g);
      });
      // Latest sample mean triangle pointer dropping down
      const lastMean = r.means[r.means.length - 1];
      const lmx = X(lastMean);
      svg.h('polygon', { points: `${lmx},${t1Bot + 16} ${lmx - 7},${t1Bot + 4} ${lmx + 7},${t1Bot + 4}`, fill: cBall }, g);
      svg.text(g, clamp(lmx + 12, ax + 60, ax + aw - 80), t1Bot + 15, `latest x̄ = ${fmt(lastMean)}`, cBall, 12, 'start', { 'font-weight': 700 });

      // ---------- Tier 2: Sampling distribution of x-bar + N(mu, sigma/sqrt(n)) overlay ----------
      const t2Top = 244, t2Bot = 504, t2H = t2Bot - t2Top;
      svg.h('rect', { x: ax, y: t2Top, width: aw, height: t2H, rx: 8, fill: '#0f1523', stroke: '#2c3950' }, g);
      svg.text(g, ax + 14, t2Top + 22, `2. Distribution of Sample Means  x̄  (${r.trials} trials)`, cHist, 14, 'start', { 'font-weight': 700 });
      svg.text(g, ax + aw - 14, t2Top + 22, `Overlay: N(μ, σ/√n)  SE = ${fmt(r.theo_se)}`, cNorm, 13, 'end', { 'font-weight': 700 });

      const hBase = t2Bot - 28, hPlotH = t2H - 64;
      const peakNorm = normalPdf(r.pop_mean, r.pop_mean, r.theo_se);
      const maxDens = Math.max(peakNorm, ...r.densities, 0.5) * 1.15;

      // Bars for empirical sample-mean histogram
      const bwPx = aw / r.binsCount;
      for (let i = 0; i < r.binsCount; i++) {
        const dens = r.densities[i];
        if (dens <= 0) continue;
        const bh = (dens / maxDens) * hPlotH;
        const bx = ax + i * bwPx + 1.5;
        svg.h('rect', {
          x: bx, y: hBase - bh, width: Math.max(2, bwPx - 3), height: bh, rx: 3,
          fill: cHist, 'fill-opacity': 0.58, stroke: cHist, 'stroke-width': 1
        }, g);
      }

      // Smooth analytical Gaussian N(mu, sigma/sqrt(n)) overlay
      const N2 = 160;
      let nd = '';
      for (let i = 0; i <= N2; i++) {
        const xv = r.xmin + ((r.xmax - r.xmin) * i) / N2;
        const yv = normalPdf(xv, r.pop_mean, r.theo_se);
        const py = hBase - (clamp(yv, 0, maxDens) / maxDens) * hPlotH;
        nd += (i ? 'L' : 'M') + `${X(xv).toFixed(1)} ${py.toFixed(1)} `;
      }
      svg.h('path', { d: nd, fill: 'none', stroke: cNorm, 'stroke-width': 3.0 }, g);

      // Axis ticks + mean marker
      svg.h('line', { x1: ax + 6, y1: hBase, x2: ax + aw - 6, y2: hBase, stroke: '#ffffff', 'stroke-opacity': 0.25 }, g);
      svg.h('line', { x1: X(r.pop_mean), y1: t2Top + 34, x2: X(r.pop_mean), y2: hBase, stroke: cNorm, 'stroke-width': 1.8, 'stroke-dasharray': '5 4', opacity: 0.85 }, g);
      for (let k = 0; k <= 4; k++) {
        const xv = r.xmin + ((r.xmax - r.xmin) * k) / 4;
        svg.text(g, X(xv), hBase + 18, fmt(xv), C.muted, 12, 'middle');
      }

      // Bottom summary card
      const footY = 522;
      svg.h('rect', { x: 28, y: footY, width: W - 56, height: 60, rx: 10, fill: '#0f1523', stroke: '#2c3950' }, g);
      svg.text(g, 48, footY + 24, `Theory: μ = ${fmt(r.pop_mean)},  SE = σ/√n = ${fmt(r.theo_se)}`, cNorm, 15, 'start', { 'font-weight': 700 });
      svg.text(g, W - 48, footY + 24, `Empirical: mean = ${fmt(r.emp_mean)},  SE = ${fmt(r.emp_se)}`, cHist, 15, 'end', { 'font-weight': 700 });
      svg.text(g, W / 2, footY + 48, `As n grows, the sampling spread shrinks by 1/√n and approaches a Gaussian regardless of population shape.`, C.muted, 13, 'middle');
    };
  }

  MT.registerTool('clt_sampling', {
    at: 'main',
    props: {
      pop_dist: E('exponential', DISTS),
      sample_n: I(10, 1, 50),
      trials: I(50, 1, 200),
      seed: I(42, 1, 999)
    },
    math: { cltSimulate, mulberry32 },
    quantities,
    build
  });
})(typeof window !== 'undefined' ? window : globalThis);
