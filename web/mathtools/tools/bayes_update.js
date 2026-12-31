/* bayes_update.js - MathTools plugin: Bayesian Prior -> Likelihood -> Posterior & Base-Rate Area Visualizer */
(function (root) {
  'use strict';
  const MT = root.MT || (typeof require === 'function' ? require('../mt.js') : null);
  if (!MT || !MT.registerTool) return;
  const { clamp, isNum, fmt } = MT;
  const { N, I, E } = MT.schema;

  const MODES = ['beta_binomial', 'normal_normal', 'diagnostic_area'];

  // Lanczos approximation for ln(Gamma(z)), z > 0 (accurate to ~1e-12)
  const LANCZOS_P = [
    0.99999999999980993,
    676.5203681218851,
    -1259.1392167224028,
    771.32342877765313,
    -176.61502916214059,
    12.507343278686905,
    -0.13857109526572012,
    9.9843695780195716e-6,
    1.5056327351493116e-7
  ];

  function logGamma(z) {
    if (!isNum(z) || z <= 0) return NaN;
    if (z < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * z)) - logGamma(1 - z);
    const zm = z - 1;
    let x = LANCZOS_P[0];
    for (let i = 1; i < LANCZOS_P.length; i++) x += LANCZOS_P[i] / (zm + i);
    const t = zm + 7.5;
    return 0.5 * Math.log(2 * Math.PI) + (zm + 0.5) * Math.log(t) - t + Math.log(x);
  }

  function logBeta(a, b) {
    return logGamma(a) + logGamma(b) - logGamma(a + b);
  }

  function betaPdf(x, a, b) {
    if (!isNum(x) || !isNum(a) || !isNum(b) || a <= 0 || b <= 0) return 0;
    if (x <= 0) return a < 1 ? 8 : a === 1 ? b : 0;
    if (x >= 1) return b < 1 ? 8 : b === 1 ? a : 0;
    const lp = (a - 1) * Math.log(x) + (b - 1) * Math.log(1 - x) - logBeta(a, b);
    const val = Math.exp(clamp(lp, -80, 20));
    return Number.isFinite(val) ? val : 0;
  }

  function normalPdf(x, mu, sd) {
    const s = Math.max(1e-6, sd);
    const z = (x - mu) / s;
    return Math.exp(-0.5 * z * z) / (s * Math.sqrt(2 * Math.PI));
  }

  function bayesCalc(params) {
    const p = params || {};
    const mode = MODES.includes(p.mode) ? p.mode : 'beta_binomial';
    const priorA = clamp(isNum(p.prior_a) ? p.prior_a : 2, 0.5, 20);
    const priorB = clamp(isNum(p.prior_b) ? p.prior_b : 2, 0.5, 20);
    const obsH = clamp(Math.round(isNum(p.obs_heads) ? p.obs_heads : 7), 0, 50);
    const obsT = clamp(Math.round(isNum(p.obs_tails) ? p.obs_tails : 3), 0, 50);
    const prev = clamp(isNum(p.prevalence) ? p.prevalence : 0.05, 0.001, 0.5);
    const sens = clamp(isNum(p.sensitivity) ? p.sensitivity : 0.95, 0.05, 0.999);
    const spec = clamp(isNum(p.specificity) ? p.specificity : 0.90, 0.05, 0.999);

    // Beta-Binomial exact conjugate posterior
    const postA = priorA + obsH;
    const postB = priorB + obsT;
    const betaPriorMean = priorA / (priorA + priorB);
    const betaPostMean = postA / (postA + postB);
    const betaPostVar = (postA * postB) / ((postA + postB) * (postA + postB) * (postA + postB + 1));
    const betaPostSd = Math.sqrt(betaPostVar);
    const betaMap = postA > 1 && postB > 1 ? (postA - 1) / (postA + postB - 2) : betaPostMean;

    // Normal-Normal exact conjugate posterior (obs noise sigma_obs = 2)
    const mu0 = priorA;
    const sd0 = priorB;
    const nObs = obsH + obsT;
    const sdObs = 2.0;
    const dataMean = nObs > 0 ? (10 * obsH) / nObs : mu0;
    const prec0 = 1 / (sd0 * sd0);
    const precD = nObs / (sdObs * sdObs);
    const prec1 = prec0 + precD;
    const normPostMean = (prec0 * mu0 + precD * dataMean) / prec1;
    const normPostSd = Math.sqrt(1 / prec1);

    // Diagnostic base-rate exact Bayes rule
    const tp = prev * sens;
    const fn = prev * (1 - sens);
    const fp = (1 - prev) * (1 - spec);
    const tn = (1 - prev) * spec;
    const pPos = tp + fp;
    const pNeg = tn + fn;
    const ppv = pPos > 0 ? tp / pPos : 0;
    const npv = pNeg > 0 ? tn / pNeg : 0;
    const diagPostSd = Math.sqrt(Math.max(0, ppv * (1 - ppv)));

    return {
      mode,
      prior_a: priorA,
      prior_b: priorB,
      obs_heads: obsH,
      obs_tails: obsT,
      n_obs: nObs,
      post_a: postA,
      post_b: postB,
      prior_mean: mode === 'normal_normal' ? mu0 : mode === 'diagnostic_area' ? prev : betaPriorMean,
      post_mean: mode === 'normal_normal' ? normPostMean : mode === 'diagnostic_area' ? ppv : betaPostMean,
      post_sd: mode === 'normal_normal' ? normPostSd : mode === 'diagnostic_area' ? diagPostSd : betaPostSd,
      beta_map: betaMap,
      norm_data_mean: dataMean,
      norm_sd0: sd0,
      norm_sd_obs: sdObs,
      prevalence: prev,
      sensitivity: sens,
      specificity: spec,
      tp, fn, fp, tn,
      p_pos: pPos,
      p_neg: pNeg,
      ppv,
      npv
    };
  }

  function quantities(tool, p) {
    const r = bayesCalc(p);
    return {
      prior_mean: r.prior_mean,
      post_mean: r.post_mean,
      post_sd: r.post_sd,
      post_a: r.post_a,
      post_b: r.post_b,
      n_obs: r.n_obs,
      prevalence: r.prevalence,
      ppv: r.ppv,
      npv: r.npv,
      p_pos: r.p_pos,
      tp: r.tp,
      fp: r.fp
    };
  }

  function build(host, tool, C, svg) {
    const W = tool.wide ? 1236 : 760, H = 600;
    const el = svg.h('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}` }, host);
    const cid = 'clip_bayes_' + tool.id;
    svg.h('clipPath', { id: cid }, svg.h('defs', {}, el))
      .appendChild(svg.h('rect', { x: 64, y: 74, width: W - 96, height: 386 }));
    const g = svg.h('g', {}, el);

    function drawDensity(r, isNormal) {
      const cPrior = C.lmin || '#4dd2ff';
      const cLik = C.kappa || '#ffd166';
      const cPost = C.grad || '#7bd88f';
      const ax = 64, ay = 74, aw = W - 96, ah = 386, ab = ay + ah;

      let xmin = 0, xmax = 1;
      if (isNormal) {
        const span = Math.max(4, 3.2 * r.norm_sd0, 3.2 * r.post_sd);
        const lo = Math.min(r.prior_mean - span, r.norm_data_mean - 3.5, r.post_mean - 3.5);
        const hi = Math.max(r.prior_mean + span, r.norm_data_mean + 3.5, r.post_mean + 3.5);
        xmin = Math.floor(lo);
        xmax = Math.ceil(hi);
        if (xmax <= xmin + 2) xmax = xmin + 4;
      }

      const N_ = 160;
      const xs = [], yPrior = [], yLik = [], yPost = [];
      let maxY = 0.5;
      const likSd = r.n_obs > 0 ? r.norm_sd_obs / Math.sqrt(r.n_obs) : r.norm_sd0;
      for (let i = 0; i <= N_; i++) {
        const x = xmin + ((xmax - xmin) * i) / N_;
        xs.push(x);
        let yp, yl, ypo;
        if (isNormal) {
          yp = normalPdf(x, r.prior_mean, r.norm_sd0);
          yl = r.n_obs > 0 ? normalPdf(x, r.norm_data_mean, Math.max(0.25, likSd)) : 0;
          ypo = normalPdf(x, r.post_mean, r.post_sd);
        } else {
          const xc = clamp(x, 0.002, 0.998);
          yp = betaPdf(xc, r.prior_a, r.prior_b);
          yl = r.n_obs > 0 ? betaPdf(xc, r.obs_heads + 1, r.obs_tails + 1) : 0;
          ypo = betaPdf(xc, r.post_a, r.post_b);
        }
        yPrior.push(yp);
        yLik.push(yl);
        yPost.push(ypo);
        if (yp > maxY) maxY = yp;
        if (ypo > maxY) maxY = ypo;
        if (yl > maxY) maxY = yl;
      }
      const ymax = maxY * 1.16;
      const X = x => ax + ((x - xmin) / (xmax - xmin)) * aw;
      const Y = y => ab - (clamp(y, 0, ymax) / ymax) * ah;

      // Plot frame & grid
      svg.h('rect', { x: ax, y: ay, width: aw, height: ah, rx: 8, fill: '#0f1523', stroke: '#2c3950' }, g);
      const ticks = 5;
      for (let k = 0; k <= ticks; k++) {
        const xv = xmin + ((xmax - xmin) * k) / ticks;
        const px = X(xv);
        svg.h('line', { x1: px, y1: ay, x2: px, y2: ab, stroke: '#ffffff', 'stroke-opacity': 0.07 }, g);
        svg.text(g, px, ab + 20, fmt(xv), C.muted, 13, 'middle');
      }
      for (let k = 1; k <= 4; k++) {
        const yv = (ymax * k) / 4;
        const py = Y(yv);
        svg.h('line', { x1: ax, y1: py, x2: ax + aw, y2: py, stroke: '#ffffff', 'stroke-opacity': 0.07 }, g);
        svg.text(g, ax - 10, py + 4, fmt(yv), C.muted, 12, 'end');
      }
      svg.text(g, ax + aw / 2, ab + 40, isNormal ? 'Parameter μ' : 'Probability θ', C.muted, 14, 'middle');

      const cg = svg.h('g', { 'clip-path': `url(#${cid})` }, g);

      function curvePath(ys) {
        let d = '';
        for (let i = 0; i <= N_; i++) {
          d += (i ? 'L' : 'M') + `${X(xs[i]).toFixed(1)} ${Y(ys[i]).toFixed(1)} `;
        }
        return d;
      }

      // Posterior shaded area
      const postD = curvePath(yPost);
      svg.h('path', {
        d: postD + `L${X(xmax).toFixed(1)} ${ab} L${X(xmin).toFixed(1)} ${ab} Z`,
        fill: cPost, 'fill-opacity': 0.22
      }, cg);

      // Prior shaded lightly + dashed curve
      const priorD = curvePath(yPrior);
      svg.h('path', {
        d: priorD + `L${X(xmax).toFixed(1)} ${ab} L${X(xmin).toFixed(1)} ${ab} Z`,
        fill: cPrior, 'fill-opacity': 0.09
      }, cg);
      svg.h('path', { d: priorD, fill: 'none', stroke: cPrior, 'stroke-width': 2.6, 'stroke-dasharray': '8 5' }, cg);

      // Likelihood curve (when observations exist)
      if (r.n_obs > 0) {
        svg.h('path', { d: curvePath(yLik), fill: 'none', stroke: cLik, 'stroke-width': 2.2, 'stroke-dasharray': '3 4', opacity: 0.9 }, cg);
      }

      // Posterior solid curve
      svg.h('path', { d: postD, fill: 'none', stroke: cPost, 'stroke-width': 3.4, 'stroke-linejoin': 'round' }, cg);

      // Vertical mean guides (start cleanly below label rows)
      const pmX = X(r.prior_mean), postX = X(r.post_mean);
      const close = Math.abs(postX - pmX) < 118;
      const lineTopY = ay + (close ? 44 : 28);
      svg.h('line', { x1: pmX, y1: lineTopY, x2: pmX, y2: ab, stroke: cPrior, 'stroke-width': 1.6, 'stroke-dasharray': '4 4', opacity: 0.7 }, cg);
      svg.h('line', { x1: postX, y1: lineTopY, x2: postX, y2: ab, stroke: cPost, 'stroke-width': 2.2, 'stroke-dasharray': '5 3', opacity: 0.9 }, cg);

      // Mean tags (avoid overlap by staggering y if close, with dark halo)
      const pmLabelX = clamp(pmX, ax + 54, ax + aw - 54);
      const poLabelX = clamp(postX, ax + 58, ax + aw - 58);
      svg.text(g, pmLabelX, ay + 18, `prior μ=${fmt(r.prior_mean)}`, cPrior, 13, 'middle', { 'font-weight': 600, 'paint-order': 'stroke', stroke: '#0f1523', 'stroke-width': 4 });
      svg.text(g, poLabelX, ay + (close ? 36 : 18), `post μ=${fmt(r.post_mean)}`, cPost, 13, 'middle', { 'font-weight': 700, 'paint-order': 'stroke', stroke: '#0f1523', 'stroke-width': 4 });

      // Legend bar at top-right inside header area (no plot overlap)
      const legY = 58;
      svg.h('line', { x1: ax, y1: legY, x2: ax + 22, y2: legY, stroke: cPrior, 'stroke-width': 2.6, 'stroke-dasharray': '6 4' }, g);
      svg.text(g, ax + 28, legY + 4, 'Prior', cPrior, 13, 'start', { 'font-weight': 600 });
      svg.h('line', { x1: ax + 90, y1: legY, x2: ax + 112, y2: legY, stroke: cLik, 'stroke-width': 2.2, 'stroke-dasharray': '3 3' }, g);
      svg.text(g, ax + 118, legY + 4, 'Likelihood', cLik, 13, 'start', { 'font-weight': 600 });
      svg.h('line', { x1: ax + 206, y1: legY, x2: ax + 228, y2: legY, stroke: cPost, 'stroke-width': 3.4 }, g);
      svg.text(g, ax + 234, legY + 4, 'Posterior', cPost, 13, 'start', { 'font-weight': 700 });

      // Bottom summary card
      const footY = 516;
      const fmtInt = v => (Math.abs(v - Math.round(v)) < 1e-6 ? String(Math.round(v)) : fmt(v));
      svg.h('rect', { x: 28, y: footY, width: W - 56, height: 64, rx: 10, fill: '#0f1523', stroke: '#2c3950' }, g);
      if (isNormal) {
        svg.text(g, 48, footY + 26, `Prior: N(${fmt(r.prior_mean)}, ${fmt(r.norm_sd0)}²)`, cPrior, 15, 'start', { 'font-weight': 600 });
        svg.text(g, W / 2, footY + 26, `Data: n=${fmtInt(r.n_obs)}, x̄=${fmt(r.norm_data_mean)}`, cLik, 15, 'middle', { 'font-weight': 600 });
        svg.text(g, W - 48, footY + 26, `Post: N(${fmt(r.post_mean)}, ${fmt(r.post_sd)}²)`, cPost, 15, 'end', { 'font-weight': 700 });
        svg.text(g, W / 2, footY + 50, `Precision adds: 1/σ₁² = 1/σ₀² + n/σ²   →   Posterior SD shrinks to ${fmt(r.post_sd)}`, C.muted, 13, 'middle');
      } else {
        svg.text(g, 48, footY + 26, `Prior: Beta(${fmtInt(r.prior_a)}, ${fmtInt(r.prior_b)})`, cPrior, 15, 'start', { 'font-weight': 600 });
        svg.text(g, W / 2, footY + 26, `Observed: ${fmtInt(r.obs_heads)} H, ${fmtInt(r.obs_tails)} T`, cLik, 15, 'middle', { 'font-weight': 600 });
        svg.text(g, W - 48, footY + 26, `Post: Beta(${fmtInt(r.post_a)}, ${fmtInt(r.post_b)})`, cPost, 15, 'end', { 'font-weight': 700 });
        svg.text(g, W / 2, footY + 50, `Mean shifts ${fmt(r.prior_mean)} → ${fmt(r.post_mean)}   |   Posterior SD = ${fmt(r.post_sd)}`, C.muted, 13, 'middle');
      }
    }

    function drawDiagnostic(r) {
      const cTP = C.grad || '#7bd88f';
      const cFP = C.lmax || '#ff6b6b';
      const cPrior = C.lmin || '#4dd2ff';
      const cMuted = '#27344d';

      const padX = 28, topY = 72, boxH = 388, gap = 22;
      const leftW = Math.round((W - padX * 2 - gap) * 0.56);
      const rightW = W - padX * 2 - gap - leftW;
      const lx = padX, rx = padX + leftW + gap;

      // Left Panel: Bayes Base-Rate Area Square
      svg.h('rect', { x: lx, y: topY, width: leftW, height: boxH, rx: 10, fill: '#0f1523', stroke: '#2c3950' }, g);
      svg.text(g, lx + leftW / 2, topY + 26, 'Base-Rate Area Diagram (Unit Population)', C.ink, 15, 'middle', { 'font-weight': 700 });

      const sqX = lx + 44, sqY = topY + 58, sqW = leftW - 72, sqH = boxH - 104;
      // Ensure tiny prevalences remain visually legible (min 14px column, annotated)
      const trueFrac = r.prevalence;
      const drawW = Math.max(18, Math.round(sqW * trueFrac));
      const negW = sqW - drawW;
      const tpH = Math.round(sqH * r.sensitivity);
      const fnH = sqH - tpH;
      const fpH = Math.round(sqH * (1 - r.specificity));
      const tnH = sqH - fpH;

      // True positive (top-left)
      svg.h('rect', { x: sqX, y: sqY, width: drawW, height: tpH, fill: cTP, 'fill-opacity': 0.82, stroke: '#0b0f19', 'stroke-width': 1.5 }, g);
      // False negative (bottom-left)
      svg.h('rect', { x: sqX, y: sqY + tpH, width: drawW, height: fnH, fill: cPrior, 'fill-opacity': 0.25, stroke: '#0b0f19', 'stroke-width': 1.5 }, g);
      // False positive (top-right)
      svg.h('rect', { x: sqX + drawW, y: sqY, width: negW, height: fpH, fill: cFP, 'fill-opacity': 0.72, stroke: '#0b0f19', 'stroke-width': 1.5 }, g);
      // True negative (bottom-right)
      svg.h('rect', { x: sqX + drawW, y: sqY + fpH, width: negW, height: tnH, fill: cMuted, 'fill-opacity': 0.75, stroke: '#0b0f19', 'stroke-width': 1.5 }, g);
      svg.h('rect', { x: sqX, y: sqY, width: sqW, height: sqH, fill: 'none', stroke: '#4c5b75', 'stroke-width': 1.5 }, g);

      // Column headers above square
      svg.text(g, sqX + Math.max(drawW / 2, 26), sqY - 10, `D (${(r.prevalence * 100).toFixed(1)}%)`, cTP, 13, 'middle', { 'font-weight': 700 });
      svg.text(g, sqX + drawW + negW / 2, sqY - 10, `No D (${((1 - r.prevalence) * 100).toFixed(1)}%)`, C.muted, 13, 'middle');

      // Labels inside large regions
      if (drawW >= 46 && tpH >= 28) svg.text(g, sqX + drawW / 2, sqY + tpH / 2 + 5, 'TP', '#0b0f19', 14, 'middle', { 'font-weight': 700 });
      if (negW >= 70 && fpH >= 20) svg.text(g, sqX + drawW + negW / 2, sqY + fpH / 2 + 5, `FP (${(r.fp * 100).toFixed(1)}%)`, '#ffffff', 13, 'middle', { 'font-weight': 700 });
      if (negW >= 70 && tnH >= 40) svg.text(g, sqX + drawW + negW / 2, sqY + fpH + tnH / 2 + 5, `TN (${(r.tn * 100).toFixed(1)}%)`, C.muted, 14, 'middle');

      svg.text(g, lx + leftW / 2, topY + boxH - 16,
        `Sens = ${(r.sensitivity * 100).toFixed(0)}%   |   Spec = ${(r.specificity * 100).toFixed(0)}%   |   TP = ${(r.tp * 100).toFixed(2)}%`,
        C.muted, 13, 'middle');

      // Right Panel: Conditioning on Positive Test (+) -> PPV split
      svg.h('rect', { x: rx, y: topY, width: rightW, height: boxH, rx: 10, fill: '#0f1523', stroke: '#2c3950' }, g);
      svg.text(g, rx + rightW / 2, topY + 26, 'Given Test = +  (Zoom into TP + FP)', C.ink, 15, 'middle', { 'font-weight': 700 });

      // 10x10 Icon Array representing 100 people who tested POSITIVE
      const nTP = Math.round(r.ppv * 100);
      const gridPad = 24;
      const cell = Math.floor(Math.min((rightW - gridPad * 2) / 10, 22));
      const gridW = cell * 10;
      const gx0 = rx + (rightW - gridW) / 2;
      const gy0 = topY + 50;
      for (let idx = 0; idx < 100; idx++) {
        const row = Math.floor(idx / 10), col = idx % 10;
        const isTP = idx < nTP;
        svg.h('circle', {
          cx: gx0 + col * cell + cell / 2,
          cy: gy0 + row * cell + cell / 2,
          r: Math.max(4, cell * 0.36),
          fill: isTP ? cTP : cFP,
          'fill-opacity': isTP ? 0.92 : 0.72
        }, g);
      }

      const statY = gy0 + cell * 10 + 26;
      svg.text(g, rx + rightW / 2, statY, `P(D | +) = ${(r.ppv * 100).toFixed(1)}%`, cTP, 22, 'middle', { 'font-weight': 700 });
      svg.text(g, rx + rightW / 2, statY + 24, `${nTP} true pos  vs  ${100 - nTP} false alarms / 100 "+"`, C.muted, 13, 'middle');

      // Bottom summary card
      const footY = 486;
      svg.h('rect', { x: 28, y: footY, width: W - 56, height: 84, rx: 10, fill: '#0f1523', stroke: '#2c3950' }, g);
      svg.text(g, W / 2, footY + 30,
        `PPV = TP / (TP + FP) = ${(r.tp * 100).toFixed(2)}% / (${(r.tp * 100).toFixed(2)}% + ${(r.fp * 100).toFixed(2)}%) = ${(r.ppv * 100).toFixed(1)}%`,
        C.ink, 15, 'middle', { 'font-weight': 700 });
      svg.text(g, W / 2, footY + 58,
        `Base rate P(D) = ${(r.prevalence * 100).toFixed(1)}%   |   Total positives P(+) = ${(r.p_pos * 100).toFixed(2)}%   |   NPV = ${(r.npv * 100).toFixed(1)}%`,
        C.muted, 14, 'middle');
    }

    return p => {
      const r = bayesCalc(p);
      g.textContent = '';
      const modeTitle = r.mode === 'beta_binomial' ? 'Beta-Binomial Conjugate'
        : r.mode === 'normal_normal' ? 'Normal-Normal Conjugate' : 'Diagnostic Base-Rate';
      svg.text(g, 28, 34, 'Bayesian Updating: Prior → Posterior', C.ink, 20, 'start', { 'font-weight': 700 });
      svg.h('rect', { x: W - 246, y: 12, width: 218, height: 30, rx: 8, fill: '#0f1523', stroke: C.lmin || '#4dd2ff', 'stroke-width': 1.4 }, g);
      svg.text(g, W - 137, 32, modeTitle, C.lmin || '#4dd2ff', 14, 'middle', { 'font-weight': 700 });

      if (r.mode === 'diagnostic_area') drawDiagnostic(r);
      else drawDensity(r, r.mode === 'normal_normal');
    };
  }

  MT.registerTool('bayes_update', {
    at: 'main',
    props: {
      mode: E('beta_binomial', MODES),
      prior_a: N(2, 0.5, 20),
      prior_b: N(2, 0.5, 20),
      obs_heads: I(7, 0, 50),
      obs_tails: I(3, 0, 50),
      prevalence: N(0.05, 0.001, 0.5),
      sensitivity: N(0.95, 0.05, 0.999),
      specificity: N(0.90, 0.05, 0.999)
    },
    math: { bayesCalc, betaPdf, logGamma },
    quantities,
    build
  });
})(typeof window !== 'undefined' ? window : globalThis);
