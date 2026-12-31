import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';

const require = createRequire(import.meta.url);
const MT = require('../mathtools/mt.js');
const TOOLS = ['riemann_ftc', 'taylor_partial', 'complex_euler', 'svd_stages'];

for (const name of TOOLS) {
  const url = new URL(`../mathtools/tools/${name}.js`, import.meta.url);
  const src = fs.readFileSync(url, 'utf8');
  assert.equal(/\beval\s*\(/.test(src), false, `${name}.js must not use eval()`);
  assert.equal(/\bnew\s+Function\b/.test(src), false, `${name}.js must not use new Function`);
  assert.equal(/\bfetch\s*\(|XMLHttpRequest/.test(src), false, `${name}.js must not use the network`);
  runInNewContext(src, { MT }, { filename: url.pathname });
  assert.ok(Object.hasOwn(MT.TOOLS, name), `${name} did not register`);
}
const { M } = MT;
const near = (a, b, eps, msg) => assert.ok(Math.abs(a - b) <= eps, `${msg}: ${a} vs ${b}`);
let seed = 12345;
const rnd = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };

// ---- svd_stages: exact closed-form SVD, ||U S V^T - M||_F < 1e-9
for (let i = 0; i < 300; i++) {
  const m = [0, 0, 0, 0].map(() => rnd() * 8 - 4);
  const s = M.svd2(m), R = M.svdReconstruct(s);
  const frob = Math.sqrt(m.reduce((t, v, k) => t + (v - R[k]) ** 2, 0));
  assert.ok(frob < 1e-9, `svd reconstruction error ${frob} for ${m}`);
  assert.ok(Math.abs(s.s1) + 1e-12 >= Math.abs(s.s2), 'sigma1 >= sigma2');
  near(s.s1 * s.s2, m[0] * m[3] - m[1] * m[2], 1e-9, 'sigma1*sigma2 = det');
  const T0 = M.svdStageMatrix(s, 0), T3 = M.svdStageMatrix(s, 3), T1 = M.svdStageMatrix(s, 1);
  [1, 0, 0, 1].forEach((v, k) => near(T0[k], v, 1e-12, 'stage 0 is identity'));
  m.forEach((v, k) => near(T3[k], v, 1e-9, 'stage 3 equals M'));
  near(T1[0] * T1[3] - T1[1] * T1[2], 1, 1e-9, 'V^T is a pure rotation (det 1)');
  near(T1[0] * T1[0] + T1[2] * T1[2], 1, 1e-9, 'V^T keeps lengths');
}
{
  const s = M.svd2([3, 0, 0, 2]);
  near(Math.abs(s.s1), 3, 1e-12, 'diag sigma1'); near(Math.abs(s.s2), 2, 1e-12, 'diag sigma2');
  const r1 = M.svd2([1, 2, 2, 4]);   // rank 1: sigma2 = 0
  near(Math.abs(r1.s2), 0, 1e-12, 'rank-1 sigma2'); near(r1.s1, 5, 1e-12, 'rank-1 sigma1 = ||A||_F');
  const rf = M.svd2([1, 0, 0, -1]);  // reflection: det < 0
  assert.ok(rf.s1 * rf.s2 < 0, 'reflection has negative signed sigma2');
  const q = MT.TOOLS.svd_stages.quantities(null, { m: [1, 0, 0, -1], stage: 3 });
  near(q.sigma1, 1, 1e-12, 'reflection sigma1'); near(q.sigma2, 1, 1e-12, 'reflection sigma2'); assert.equal(q.reflect, 1);
  // hostile input falls back to a sane matrix
  for (const bad of [null, undefined, 'x', [1, 2], [NaN, 1, 1, 1], {}]) {
    const z = M.svd2(bad);
    assert.ok(Number.isFinite(z.s1) && Number.isFinite(z.theta), 'hostile m sanitized');
  }
}

// ---- complex_euler
for (let i = 0; i < 200; i++) {
  const r = 0.2 + rnd() * 2.8, th = rnd() * 12.566 - 6.283;
  const c = M.complexCalc({ mode: 'mul', r, theta: th, n_roots: 5 });
  near(Math.hypot(c.prod[0], c.prod[1]), r * Math.hypot(1, 0.5), 1e-9, '|wz| = |w||z|');
  let da = Math.atan2(c.prod[1], c.prod[0]) - (th + Math.atan2(0.5, 1));
  da = Math.atan2(Math.sin(da), Math.cos(da));
  near(da, 0, 1e-9, 'arg(wz) = arg w + arg z');
}
for (const n of [2, 3, 4, 5, 6, 7, 8]) {
  const c = M.complexCalc({ mode: 'roots_unity', n_roots: n });
  assert.equal(c.roots.length, n);
  near(Math.hypot(c.root_sum[0], c.root_sum[1]), 0, 1e-12, `roots of unity sum n=${n}`);
  c.roots.forEach((z, k) => {
    near(Math.hypot(z[0], z[1]), 1, 1e-12, 'root modulus 1');
    let re = 1, im = 0; for (let j = 0; j < n; j++) [re, im] = [re * z[0] - im * z[1], re * z[1] + im * z[0]];
    near(re, k >= 0 ? 1 : 0, 1e-9, `root^${n} real`); near(im, 0, 1e-9, `root^${n} imag`);
  });
}
{
  const e = M.complexCalc({ mode: 'euler', r: 1, theta: Math.PI });
  near(e.w[0], -1, 1e-12, "Euler identity e^{i pi} = -1"); near(e.w[1], 0, 1e-12, 'Euler identity imag');
  const q = MT.TOOLS.complex_euler.quantities(null, { mode: 'euler', r: 1, theta: 0.7 });
  near(q.cos_t ** 2 + q.sin_t ** 2, 1, 1e-12, 'cos^2 + sin^2 = 1');
  const bad = M.complexCalc({ mode: 'zzz', r: NaN, theta: 'x', n_roots: 99 });
  assert.equal(bad.mode, 'mul'); assert.equal(bad.n_roots, 8); near(bad.r, 1, 0, 'bad r default');
}

// ---- riemann_ftc
for (const fn of ['x2', 'sin', 'exp', 'cubic']) {
  const big = M.riemannCalc({ fn, n_rects: 60, rule: 'mid', a: -1, b: 2 });
  near(big.exact, M.riemannAntiderivative(fn, 2) - M.riemannAntiderivative(fn, -1), 1e-12, `${fn} exact`);
  // independent fine numerical integration (Simpson, 20000 intervals)
  let sum = 0; const n = 20000, h = 3 / n;
  for (let i = 0; i <= n; i++) sum += (i === 0 || i === n ? 1 : i % 2 ? 4 : 2) * M.riemannF(fn, -1 + i * h);
  near(sum * h / 3, big.exact, 1e-8, `${fn} antiderivative matches numeric area`);
  for (const rule of ['left', 'right', 'mid', 'trap']) {
    const e8 = Math.abs(M.riemannCalc({ fn, n_rects: 8, rule, a: 0, b: 2 }).err);
    const e60 = Math.abs(M.riemannCalc({ fn, n_rects: 60, rule, a: 0, b: 2 }).err);
    assert.ok(e60 < e8, `${fn}/${rule}: more rectangles must shrink the error (${e60} vs ${e8})`);
  }
  near(M.riemannCalc({ fn, n_rects: 4, rule: 'left', a: 0, b: 2 }).dA_db, M.riemannF(fn, 2), 1e-12, 'dA/db = f(b)');
}
{
  // left sum of x^2 on [0,2], n=4: dx=.5 -> 0.5*(0+.25+1+2.25) = 1.75 ; exact 8/3
  const r = M.riemannCalc({ fn: 'x2', n_rects: 4, rule: 'left', a: 0, b: 2 });
  near(r.sum, 1.75, 1e-12, 'left sum'); near(r.exact, 8 / 3, 1e-12, 'exact');
  near(M.riemannCalc({ fn: 'x2', n_rects: 4, rule: 'trap', a: 0, b: 2 }).sum, 2.75, 1e-12, 'trapezoid sum');
  const sw = M.riemannCalc({ fn: 'x2', n_rects: 4, a: 2, b: 0 });
  assert.ok(sw.a < sw.b, 'a and b are ordered');
  const tiny = M.riemannCalc({ fn: 'x2', a: 1, b: 1 });
  assert.ok(tiny.b - tiny.a >= 0.2 - 1e-12, 'degenerate interval widened');
  assert.equal(M.riemannCalc({ fn: 'nope', n_rects: 1e9, rule: 7, a: 'q' }).n, 60);
}

// ---- taylor_partial
{
  near(M.taylorPartial('sin', 11, 0.5), Math.sin(0.5), 1e-9, 'sin P11');
  near(M.taylorPartial('cos', 10, 0.5), Math.cos(0.5), 1e-9, 'cos P10');
  near(M.taylorPartial('exp', 11, 1), Math.E, 1e-7, 'exp P11');
  near(M.taylorPartial('sin', 3, 1), 1 - 1 / 6, 1e-12, 'sin P3(1) = x - x^3/6');
  near(M.taylorPartial('cos', 2, 1), 0.5, 1e-12, 'cos P2(1) = 1 - x^2/2');
  near(M.taylorPartial('ln1px', 3, 0.5), 0.5 - 0.125 + 0.125 / 3, 1e-12, 'ln(1+x) P3');
  for (const x of [-0.7, 0.3, 0.9, 1.5, -1.8]) for (const o of [0, 3, 7, 11])
    near(M.taylorPartial('inv1mx', o, x), (1 - x ** (o + 1)) / (1 - x), 1e-9, `geometric partial sum x=${x} o=${o}`);
  // inside the radius the error shrinks with order, outside it explodes
  const e = (fn, o, x) => Math.abs(M.taylorTrue(fn, x) - M.taylorPartial(fn, o, x));
  assert.ok(e('inv1mx', 11, 0.5) < e('inv1mx', 3, 0.5), 'inside radius: converges');
  assert.ok(e('inv1mx', 11, 1.6) > e('inv1mx', 3, 1.6), 'outside radius: diverges');
  assert.ok(e('ln1px', 11, 1.8) > e('ln1px', 3, 1.8), 'ln(1+x) diverges outside |x|<1');
  assert.ok(e('sin', 11, 2) < e('sin', 3, 2), 'sin converges everywhere');
  const q = MT.TOOLS.taylor_partial.quantities(null, { fn: 'ln1px', order: 3, x0: -1.5 });
  assert.ok(Number.isNaN(q.f_x0), 'ln(1+x) undefined at x<=-1 reports NaN'); assert.equal(q.inside, 0);
  assert.equal(M.taylorCalc({ fn: 'zz', order: 99, x0: 'q' }).order, 11);
}

// ---- hostile inputs: quantities never throw
const hostile = [null, undefined, 'x', 7, [], { fn: 7, m: 'a', stage: Infinity, order: -3, n_rects: NaN, theta: 1e99 }];
for (const name of TOOLS) for (const bad of hostile) {
  assert.doesNotThrow(() => MT.TOOLS[name].quantities(null, bad), `${name} quantities must never throw`);
}
console.log('core_math_ext math unit-oracle tests ok (4 tools verified)');
