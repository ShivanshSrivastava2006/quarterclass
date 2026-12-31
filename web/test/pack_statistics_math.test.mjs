import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';

const require = createRequire(import.meta.url);
const MT = require('../mathtools/mt.js');

const STATS_TOOLS = ['bayes_update', 'clt_sampling', 'hypothesis_power', 'causal_dag'];

for (const name of STATS_TOOLS) {
  const url = new URL(`../mathtools/tools/${name}.js`, import.meta.url);
  const src = fs.readFileSync(url, 'utf8');
  // Security / determinism: no eval, no new Function, no fetch/XMLHttpRequest
  assert.equal(/\beval\s*\(/.test(src), false, `${name}.js must not use eval()`);
  assert.equal(/\bnew\s+Function\b/.test(src), false, `${name}.js must not use new Function`);
  assert.equal(/\bfetch\s*\(/.test(src), false, `${name}.js must not make network calls`);
  runInNewContext(src, { MT }, { filename: url.pathname });
  assert.ok(Object.hasOwn(MT.TOOLS, name), `${name} did not register`);
}

const { M, validate } = MT;
const near = (a, b, eps = 1e-6, msg = '') =>
  assert.ok(Math.abs(a - b) <= eps, `${msg}: ${a} vs ${b} (diff ${Math.abs(a - b)})`);

// ==================== 1. bayes_update math oracles ====================
{
  // Exact Beta-Binomial conjugate posterior: Beta(2+7, 2+3) = Beta(9, 5)
  const r = M.bayesCalc({ mode: 'beta_binomial', prior_a: 2, prior_b: 2, obs_heads: 7, obs_tails: 3 });
  assert.equal(r.post_a, 9);
  assert.equal(r.post_b, 5);
  near(r.prior_mean, 0.5, 1e-12, 'beta prior mean');
  near(r.post_mean, 9 / 14, 1e-12, 'beta post mean');
  near(r.post_sd, Math.sqrt((9 * 5) / (14 * 14 * 15)), 1e-12, 'beta post sd');
  near(r.beta_map, 8 / 12, 1e-12, 'beta MAP');

  // Numerical integration check: betaPdf integrates to 1 over [0, 1]
  for (const [a, b] of [[1, 1], [2, 5], [9, 5], [0.5, 0.5]]) {
    const N = 400, h = 1 / N;
    let integral = 0;
    if (a >= 1 && b >= 1) {
      let sum = M.betaPdf(0, a, b) + M.betaPdf(1, a, b);
      for (let i = 1; i < N; i++) sum += (i % 2 ? 4 : 2) * M.betaPdf(i * h, a, b);
      integral = (sum * h) / 3;
    } else {
      for (let i = 0; i < N; i++) integral += M.betaPdf((i + 0.5) * h, a, b) * h;
    }
    near(integral, 1.0, a < 1 ? 0.03 : 1e-6, `Beta(${a},${b}) integral`);
  }

  // Exact Normal-Normal conjugate precision weighting
  const rn = M.bayesCalc({ mode: 'normal_normal', prior_a: 4, prior_b: 2, obs_heads: 8, obs_tails: 2 });
  // n=10, dataMean=8, sd0=2 (prec0=0.25), sdObs=2 (precD=10/4=2.5), prec1=2.75
  near(rn.post_mean, (0.25 * 4 + 2.5 * 8) / 2.75, 1e-12, 'normal-normal post mean');
  near(rn.post_sd, Math.sqrt(1 / 2.75), 1e-12, 'normal-normal post sd');

  // Exact Diagnostic PPV = sens*prev / (sens*prev + (1-spec)*(1-prev))
  for (const prev of [0.001, 0.02, 0.05, 0.25, 0.5]) {
    const rd = M.bayesCalc({ mode: 'diagnostic_area', prevalence: prev, sensitivity: 0.95, specificity: 0.9 });
    const expectedPpv = (0.95 * prev) / (0.95 * prev + 0.1 * (1 - prev));
    const expectedNpv = (0.9 * (1 - prev)) / (0.9 * (1 - prev) + 0.05 * prev);
    near(rd.ppv, expectedPpv, 1e-12, `PPV at prev=${prev}`);
    near(rd.npv, expectedNpv, 1e-12, `NPV at prev=${prev}`);
    near(rd.post_sd, Math.sqrt(expectedPpv * (1 - expectedPpv)), 1e-12, `diagnostic post_sd at prev=${prev}`);
    near(rd.tp + rd.fn + rd.fp + rd.tn, 1.0, 1e-12, `mass conservation at prev=${prev}`);
  }

  // Hostile inputs never throw
  const bad = M.bayesCalc({ mode: 'bogus', prior_a: NaN, prior_b: -999, obs_heads: Infinity, prevalence: 0 });
  assert.ok(Number.isFinite(bad.post_mean) && Number.isFinite(bad.ppv));
}

// ==================== 2. clt_sampling math oracles ====================
{
  // Determinism: Mulberry32 produces identical sequences for identical seeds
  const r1 = M.cltSimulate('exponential', 15, 100, 42);
  const r2 = M.cltSimulate('exponential', 15, 100, 42);
  const r3 = M.cltSimulate('exponential', 15, 100, 43);
  assert.deepEqual(r1.means, r2.means, 'CLT simulation must be deterministic');
  assert.notDeepEqual(r1.means, r3.means, 'Different seed should change samples');

  // Exact analytical moments & empirical CLT agreement across all 4 populations
  const expected = {
    uniform: [0.5, Math.sqrt(1 / 12)],
    exponential: [1.0, 1.0],
    bimodal: [0.5, Math.sqrt(0.08 * 0.08 + 0.3 * 0.3)],
    bernoulli: [0.3, Math.sqrt(0.3 * 0.7)]
  };
  for (const [dist, [mu, sigma]] of Object.entries(expected)) {
    const sim = M.cltSimulate(dist, 30, 200, 123);
    near(sim.pop_mean, mu, 1e-12, `${dist} pop_mean`);
    near(sim.pop_sd, sigma, 1e-12, `${dist} pop_sd`);
    near(sim.theo_se, sigma / Math.sqrt(30), 1e-12, `${dist} theo_se`);
    // Empirical mean within 4 * (theo_se / sqrt(200)) of true mu
    near(sim.emp_mean, mu, 4 * (sim.theo_se / Math.sqrt(200)), `${dist} emp_mean vs mu`);
    // Empirical SE within 30% of theoretical SE for T=200
    assert.ok(Math.abs(sim.emp_se - sim.theo_se) / sim.theo_se < 0.30,
      `${dist} emp_se=${sim.emp_se} far from theo_se=${sim.theo_se}`);
    // Histogram density integrates to 1.0
    const area = sim.densities.reduce((a, b) => a + b, 0) * sim.binW;
    near(area, 1.0, 1e-9, `${dist} histogram area`);
  }

  // Hostile inputs never throw
  const bad = M.cltSimulate('weird', NaN, -5, Infinity);
  assert.ok(Number.isFinite(bad.emp_mean) && Number.isFinite(bad.theo_se));
}

// ==================== 3. hypothesis_power math oracles ====================
{
  // Abramowitz-Stegun erf and Normal CDF/InvCDF accuracy
  near(M.erfAS(0), 0, 1e-7, 'erf(0)');
  near(M.erfAS(1), 0.8427007929, 1e-6, 'erf(1)');
  near(M.erfAS(-1), -0.8427007929, 1e-6, 'erf(-1)');
  near(M.erfAS(2), 0.9953222650, 1e-6, 'erf(2)');
  near(M.normalCdf(0), 0.5, 1e-7, 'Phi(0)');
  near(M.normalCdf(1.9599639845), 0.975, 1e-6, 'Phi(1.96)');
  near(M.normalInvCdf(0.975), 1.9599639845, 1e-5, 'Phi^-1(0.975)');
  near(M.normalInvCdf(0.95), 1.6448536269, 1e-5, 'Phi^-1(0.95)');

  // Zero-effect boundary: Power == alpha, Beta == 1 - alpha
  for (const twoTailed of [true, false]) {
    for (const alpha of [0.01, 0.05, 0.1]) {
      const z0 = M.hypothesisPowerCalc(0, 25, alpha, twoTailed);
      near(z0.power, alpha, 1e-5, `d=0 power==alpha (${twoTailed}, ${alpha})`);
      near(z0.beta, 1 - alpha, 1e-5, `d=0 beta==1-alpha (${twoTailed}, ${alpha})`);
    }
  }

  // Known textbook checks
  // d=0.5, n=16 => delta=2.0, two-tailed alpha=0.05 => z_crit=1.959964
  // power = (1 - Phi(-0.040036)) + Phi(-3.959964) = 0.515968 + 0.0000375 = 0.516006
  const t1 = M.hypothesisPowerCalc(0.5, 16, 0.05, true);
  near(t1.delta, 2.0, 1e-12, 'delta');
  near(t1.z_crit, 1.959964, 1e-5, 'z_crit two-tailed 0.05');
  near(t1.power, 0.516006, 1e-4, 'power d=0.5 n=16');
  near(t1.power + t1.beta, 1.0, 1e-12, 'power + beta == 1');

  // Monotonicity: larger n, larger d, larger alpha, or one-tailed => higher power
  const pSmallN = M.hypothesisPowerCalc(0.5, 16, 0.05, true).power;
  const pBigN = M.hypothesisPowerCalc(0.5, 45, 0.05, true).power;
  const pStrictAlpha = M.hypothesisPowerCalc(0.5, 45, 0.01, true).power;
  const pOneTail = M.hypothesisPowerCalc(0.5, 16, 0.05, false).power;
  assert.ok(pBigN > pSmallN, 'increasing n must increase power');
  assert.ok(pStrictAlpha < pBigN, 'stricter alpha must decrease power');
  assert.ok(pOneTail > pSmallN, 'one-tailed must have higher power for d>0');

  // Hostile inputs never throw
  const bad = M.hypothesisPowerCalc(NaN, -100, 99, 'nope');
  assert.ok(Number.isFinite(bad.power) && Number.isFinite(bad.beta));
}

// ==================== 4. causal_dag Pearl Bayes-Ball oracles ====================
{
  // Confounder: X <- Z -> Y, X -> Y
  const c0 = M.causalDagEval('confounder', [], '');
  assert.equal(c0.dSeparated, false);
  assert.equal(c0.open_causal, 1);
  assert.equal(c0.open_backdoor, 1);

  const cCondZ = M.causalDagEval('confounder', ['Z'], '');
  assert.equal(cCondZ.dSeparated, false);
  assert.equal(cCondZ.open_causal, 1);
  assert.equal(cCondZ.open_backdoor, 0);

  const cDoX = M.causalDagEval('confounder', '', 'X');
  assert.equal(cDoX.cut_edges, 1);
  assert.equal(cDoX.open_causal, 1);
  assert.equal(cDoX.open_backdoor, 0);

  // Mediator: X -> M -> Y
  const m0 = M.causalDagEval('mediator', '', '');
  assert.equal(m0.dSeparated, false);
  assert.equal(m0.open_causal, 1);
  const mCondM = M.causalDagEval('mediator', 'M', '');
  assert.equal(mCondM.dSeparated, true, 'conditioning on mediator blocks chain');
  assert.equal(mCondM.open_paths, 0);

  // Collider: X -> Z <- Y (Berkson bias)
  const k0 = M.causalDagEval('collider', '', '');
  assert.equal(k0.dSeparated, true, 'unconditioned collider blocks path');
  assert.equal(k0.open_paths, 0);
  const kCondZ = M.causalDagEval('collider', ['Z'], '');
  assert.equal(kCondZ.dSeparated, false, 'conditioning on collider opens Berkson bias');
  assert.equal(kCondZ.open_backdoor, 1);
  const kDoZ = M.causalDagEval('collider', ['Z'], 'Z');
  assert.equal(kDoZ.cut_edges, 2);
  assert.equal(kDoZ.dSeparated, true, 'do(Z) cuts incoming edges into collider');

  // Instrumental Variable: I -> X -> Y, U -> X, U -> Y
  const iv0 = M.causalDagEval('iv', '', '');
  assert.equal(iv0.open_causal, 1);
  assert.equal(iv0.open_backdoor, 1);
  const ivDoX = M.causalDagEval('iv', '', 'X');
  assert.equal(ivDoX.cut_edges, 2);
  assert.equal(ivDoX.open_backdoor, 0);
  assert.equal(ivDoX.open_causal, 1);

  // Front-door: U -> X, U -> Y, X -> M -> Y
  const fd0 = M.causalDagEval('frontdoor', '', '');
  assert.equal(fd0.open_causal, 1);
  assert.equal(fd0.open_backdoor, 1);
  const fdBlockAll = M.causalDagEval('frontdoor', ['M', 'U'], '');
  assert.equal(fdBlockAll.dSeparated, true);
  assert.equal(fdBlockAll.open_paths, 0);
  const fdDoX = M.causalDagEval('frontdoor', '', 'X');
  assert.equal(fdDoX.cut_edges, 1);
  assert.equal(fdDoX.open_backdoor, 0);
  assert.equal(fdDoX.open_causal, 1);

  // Fundamental Bayes-Ball equivalence across ALL 5 presets x ALL node subsets (incl. endpoints X/Y) x interventions
  for (const preset of Object.keys(M.CAUSAL_PRESETS)) {
    const ids = M.CAUSAL_PRESETS[preset].nodes.map(n => n.id);
    const subsets = [[]];
    for (const a of ids) {
      subsets.push([a]);
      for (const b of ids) if (a < b) subsets.push([a, b]);
    }
    for (const cond of subsets) {
      for (const iv of ['', ...ids]) {
        const res = M.causalDagEval(preset, cond, iv);
        assert.equal(res.dSeparated, res.open_paths === 0,
          `Bayes-Ball vs path mismatch on ${preset} cond=${cond} do=${iv}`);
        if (cond.includes('X') || cond.includes('Y')) {
          assert.equal(res.dSeparated, true,
            `Conditioning on endpoint ${cond} must d-separate X and Y on ${preset}`);
        }
      }
    }
  }

  // Hostile conditioned array sanitization in causal_dag.validate
  const vCond = validate({
    tools: [{ id: 'c1', type: 'causal_dag', conditioned: ['Z', '\\href{evil}{x}', 'M'] }],
    steps: [{ id: 's1', say: 'ok', ops: [] }]
  });
  assert.ok(vCond.spec);
  assert.equal(vCond.spec.tools[0].props.conditioned, 'Z,M');

  // Hostile inputs never throw
  const bad = M.causalDagEval('unknown', [null, 123, 'NOPE'], 'NOPE');
  assert.equal(bad.preset, 'confounder');

  // Regression check: causal_dag golden scene readout labels stay state-consistent across all 4 steps (d1..d4)
  const rawDag = JSON.parse(fs.readFileSync(new URL('../mathtools/examples/causal_dag.json', import.meta.url), 'utf8'));
  const dagValidated = validate(rawDag);
  assert.ok(dagValidated.spec && dagValidated.warnings.length === 0);
  const cdTool = dagValidated.spec.tools.find(t => t.type === 'causal_dag');
  const roTool = dagValidated.spec.tools.find(t => t.type === 'readout');
  assert.ok(cdTool && roTool);
  for (const line of roTool.lines) {
    assert.equal(/\|\s*[A-Z]\b/.test(line.label), false, `readout label must not hardcode conditioning set: ${line.label}`);
  }
  const expectedSteps = {
    d1: { conditioned: 'none', intervene: 'none', d_separated: 'No (connected)', open_causal: 1, open_backdoor: 1 },
    d2: { conditioned: 'Z', intervene: 'none', d_separated: 'No (connected)', open_causal: 1, open_backdoor: 0 },
    d3: { conditioned: 'none', intervene: 'do(X)', d_separated: 'No (connected)', open_causal: 1, open_backdoor: 0 },
    d4: { conditioned: 'Z', intervene: 'none', d_separated: 'No (connected)', open_causal: 0, open_backdoor: 1 },
  };
  const live = { ...cdTool.props };
  for (const step of dagValidated.spec.steps) {
    for (const op of step.ops) {
      if (op.op === 'set' && op.target === cdTool.id) Object.assign(live, op.props);
    }
    const q = MT.TOOLS.causal_dag.quantities(cdTool, live);
    const exp = expectedSteps[step.id];
    assert.ok(exp, `unexpected causal_dag step ${step.id}`);
    for (const [k, v] of Object.entries(exp)) {
      assert.equal(q[k], v, `causal_dag step ${step.id} quantity ${k}: got ${q[k]}, want ${v}`);
    }
    for (const line of roTool.lines) {
      assert.ok(Object.hasOwn(q, line.q), `causal_dag step ${step.id} readout missing quantity ${line.q}`);
      if (q.conditioned === 'none') {
        assert.equal(line.label.includes('| Z'), false, `step ${step.id} claims | Z when conditioned is none`);
      }
    }
  }
}

// ==================== 5. Golden examples & hostile validator fuzz ====================
for (const name of STATS_TOOLS) {
  const url = new URL(`../mathtools/examples/${name}.json`, import.meta.url);
  const raw = JSON.parse(fs.readFileSync(url, 'utf8'));
  const res = validate(raw);
  assert.ok(res.spec, `${name}.json failed validate`);
  assert.deepEqual(res.warnings, [], `${name}.json had warnings: ${res.warnings}`);
  assert.ok(res.spec.steps.length >= 3, `${name}.json must have >=3 steps`);
  for (const step of res.spec.steps) {
    assert.ok(step.id && step.say.length > 0, `${name}.json step missing anchor or say`);
  }

  // Hostile spec mutations never throw
  const hostile = validate({
    tools: [{
      id: 't1',
      type: name,
      props: {
        mode: 'evil', prior_a: -99, prior_b: 9999, obs_heads: NaN, obs_tails: 'bad',
        prevalence: 100, pop_dist: 'bad', sample_n: -5, trials: 99999, seed: 0,
        effect_d: -9, n: 99999, alpha: 99, two_tailed: 'yes',
        preset: 'bad', conditioned: '\\href{http://x}{a}', intervene: 'x'.repeat(100), show_paths: 123
      }
    }],
    steps: [{ id: 's1', ops: [{ op: 'set', target: 't1', props: { alpha: NaN, n: Infinity } }] }]
  });
  assert.ok(hostile.spec, `${name} hostile validate returned null unexpectedly`);
}

// ==================== 6. Integer prop rejection & normalization ====================
{
  const intFields = [
    ['bayes_update', 'obs_heads', 2.5, 7, 0, 50],
    ['bayes_update', 'obs_tails', 1.5, 3, 0, 50],
    ['clt_sampling', 'sample_n', 2.5, 10, 1, 50],
    ['clt_sampling', 'trials', 3.5, 50, 1, 200],
    ['clt_sampling', 'seed', 42.5, 42, 1, 999],
    ['hypothesis_power', 'n', 16.5, 25, 5, 200],
  ];

  // Verify parity across both board-mt.js (loaded above) and mt.js
  const MTPlain = require('../mathtools/mt.js');
  for (const name of STATS_TOOLS) {
    const url = new URL(`../mathtools/tools/${name}.js`, import.meta.url);
    runInNewContext(fs.readFileSync(url, 'utf8'), { MT: MTPlain }, { filename: url.pathname });
  }

  for (const [label, engine] of [['board-mt', MT], ['mt', MTPlain]]) {
    for (const [toolType, field, frac, defVal, lo, hi] of intFields) {
      assert.equal(engine.TOOLS[toolType].props[field].t, 'int', `${label} ${toolType}.${field} must be int`);

      // Reject fractional values in tool props and step set ops
      const res = engine.validate({
        tools: [{ id: 't1', type: toolType, props: { [field]: frac } }],
        steps: [{ id: 's1', say: 'ok', ops: [{ op: 'set', target: 't1', props: { [field]: frac } }] }]
      });
      assert.ok(res.spec, `${label} ${toolType}.${field} validate failed`);
      assert.equal(res.spec.tools[0].props[field], defVal, `${label} ${toolType}.${field} accepted fraction`);
      assert.equal(res.warnings.filter(w => w === `prop ${toolType}.${field} rejected`).length, 2,
        `${label} ${toolType}.${field} missing rejection warnings: ${res.warnings}`);
      assert.equal(res.spec.steps[0].ops.length, 0, `${label} ${toolType}.${field} kept invalid set op`);

      // Reject booleans and non-numeric strings
      for (const bad of [true, false, '5', NaN, Infinity]) {
        const rb = engine.validate({ tools: [{ id: 't1', type: toolType, props: { [field]: bad } }] });
        assert.equal(rb.spec.tools[0].props[field], defVal, `${label} ${toolType}.${field} accepted ${String(bad)}`);
      }

      // Accept integers and clamp out-of-range integers
      const rLo = engine.validate({ tools: [{ id: 't1', type: toolType, props: { [field]: lo - 20 } }] });
      const rHi = engine.validate({ tools: [{ id: 't1', type: toolType, props: { [field]: hi + 20 } }] });
      const rExact = engine.validate({ tools: [{ id: 't1', type: toolType, props: { [field]: lo + 1.0 } }] });
      assert.equal(rLo.spec.tools[0].props[field], lo);
      assert.equal(rHi.spec.tools[0].props[field], hi);
      assert.equal(rExact.spec.tools[0].props[field], lo + 1);
      assert.deepEqual(rExact.warnings, []);
    }
  }

  // Direct math function safety against fractional counts (e.g. direct API calls)
  const bFrac = M.bayesCalc({ mode: 'beta_binomial', prior_a: 2, prior_b: 2, obs_heads: 2.5, obs_tails: 1.4 });
  assert.ok(Number.isInteger(bFrac.obs_heads) && Number.isInteger(bFrac.obs_tails));
  assert.equal(bFrac.obs_heads, 3);
  assert.equal(bFrac.obs_tails, 1);
}

console.log('pack statistics math oracle & validator tests ok (4 tools)');
