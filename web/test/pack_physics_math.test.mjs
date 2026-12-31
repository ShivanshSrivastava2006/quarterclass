import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';

const require = createRequire(import.meta.url);
const MT = require('../mathtools/mt.js');
const TOOLS = ['ode_phase_mech', 'em_field_lines', 'wave_interfere', 'quantum_well_1d'];
let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks++; };
const near = (a, b, eps, m = '') => { assert.ok(Math.abs(a - b) <= eps, `${m}: ${a} vs ${b} (diff ${Math.abs(a - b)})`); checks++; };

for (const name of TOOLS) {
  const url = new URL(`../mathtools/tools/${name}.js`, import.meta.url);
  const src = fs.readFileSync(url, 'utf8');
  assert.equal(/\beval\s*\(/.test(src), false, `${name}.js must not use eval()`);
  assert.equal(/\bnew\s+Function\b/.test(src), false, `${name}.js must not use new Function`);
  assert.equal(/\b(?:fetch|XMLHttpRequest|Math\.random|Date\.now)\b/.test(src), false, `${name}.js must be offline and deterministic`);
  runInNewContext(src, { MT }, { filename: url.pathname });
  ok(Object.hasOwn(MT.TOOLS, name), `${name} registered`);
}
const { M, validate } = MT;
const TOL = MT.TOOLS;

// small deterministic PRNG for the property tests
let seed = 12345;
const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

// ==================== 1. ode_phase_mech ====================
{
  // conservative systems: |dE/E0| < 1e-3 over the full 20 time units, across the corners of the parameter box
  for (const sys of ['sho', 'pendulum', 'kepler', 'projectile'])
    for (const w of [0.5, 1.5, 3, 5]) for (const a of [0.1, 1, 2, 3]) {
      const T = M.odeTrajectory({ system: sys, omega0: w, amp: a });
      ok(M.odeEnergyDrift(T, 20) < 1e-3, `${sys} w=${w} amp=${a} drift ${M.odeEnergyDrift(T, 20)}`);
    }
  // damped: total energy never increases, and decays
  for (const g of [0.1, 0.6, 2]) {
    const T = M.odeTrajectory({ system: 'damped_sho', omega0: 2, gamma: g, amp: 1.2 });
    for (let i = 1; i <= T.n; i++) ok(T.E[i] <= T.E[i - 1] + 1e-9, `damped energy monotone gamma=${g} i=${i}`);
    ok(T.E[T.n] < 0.2 * T.E[0], `damped energy decays gamma=${g}`);
  }
  // SHO closed form x = A cos(w t)
  const T = M.odeTrajectory({ system: 'sho', omega0: 2, amp: 1.5 });
  for (const t of [0, 0.5, 1.7, 5, 12.3, 20]) { const s = M.odeSample(T, t); near(s.q[0], 1.5 * Math.cos(2 * t), 2e-4, `sho x(t=${t})`); }
  near(M.odePeriod(T.c), Math.PI, 1e-12, 'sho period');
  // pendulum: exact period agrees with the small-angle series 2pi/w (1 + th^2/16 + 11 th^4/3072)
  const pc = { system: 'pendulum', omega0: 1, amp: 0.5 };
  near(M.odePeriod(M.odeTrajectory(pc).c), 2 * Math.PI * (1 + 0.25 / 16 + 11 * 0.0625 / 3072), 2e-4, 'pendulum period');
  // the sampled pendulum returns to its start after one exact period
  const Tp = M.odeTrajectory({ system: 'pendulum', omega0: 1, amp: 1 }), per = M.odePeriod(Tp.c);
  near(M.odeSample(Tp, per).q[0], 1, 2e-3, 'pendulum returns after one period');
  // kepler: angular momentum conserved, orbit closes after one Kepler period (a^3/GM law)
  const Tk = M.odeTrajectory({ system: 'kepler', omega0: 1.5, amp: 1 }), perK = M.odePeriod(Tk.c);
  const L = i => Tk.Q[i][0] * Tk.Vv[i][1] - Tk.Q[i][1] * Tk.Vv[i][0];
  for (let i = 0; i <= Tk.n; i += 50) near(L(i), L(0), 1e-6 * Math.abs(L(0)) + 1e-9, 'kepler angular momentum');
  const back = M.odeSample(Tk, perK);
  near(back.q[0], 1, 5e-3, 'kepler x after one period'); near(back.q[1], 0, 5e-3, 'kepler y after one period');
  // projectile: analytic range v^2 sin(2 theta)/g and flight time, lands on y = 0
  const Tj = M.odeTrajectory({ system: 'projectile', omega0: 1.5, amp: 1 }), v0 = 4, g = 2.25;
  near(Tj.Q[Tj.n][0], v0 * v0 * Math.sin(Math.PI / 1.5) / g, 2e-3, 'projectile range');
  near(Tj.Q[Tj.n][1], 0, 1e-12, 'projectile ends on the ground');
  near(M.odePeriod(Tj.c), 2 * v0 * Math.sin(Math.PI / 3) / g, 1e-9, 'projectile flight time');
  ok(Tj.landed > 0, 'projectile landing detected');
  // determinism and exact rewind: same inputs -> identical bytes, any order of t
  const q1 = TOL.ode_phase_mech.quantities(null, { system: 'pendulum', omega0: 2, amp: 1, t: 7.3 });
  TOL.ode_phase_mech.quantities(null, { system: 'pendulum', omega0: 2, amp: 1, t: 1 });
  const q2 = TOL.ode_phase_mech.quantities(null, { system: 'pendulum', omega0: 2, amp: 1, t: 7.3 });
  assert.deepEqual(q1, q2); checks++;
  // quantities KE + PE = energy
  near(q1.ke + q1.pe, q1.energy, 1e-9, 'KE + PE = E');
  // hostile props never throw and fall back to a sane system
  for (const bad of [null, {}, { system: 'x', omega0: NaN, amp: 'a', t: Infinity, gamma: -3 }, { omega0: 1e9, amp: -5 }])
    ok(Number.isFinite(TOL.ode_phase_mech.quantities(null, bad).energy), 'ode hostile props');
}

// ==================== 2. em_field_lines ====================
{
  // Gauss: loop flux = 2 pi * enclosed charge for random charge sets whose charges stay >= 0.3 from the loop
  let tested = 0;
  while (tested < 30) {
    const raw = []; const n = 1 + Math.floor(rnd() * 5);
    for (let i = 0; i < n; i++) raw.push(rnd() * 8 - 4, rnd() * 5 - 2.5, Math.round((rnd() * 10 - 5) * 4) / 4 || 1);
    const ch = M.emParseCharges(raw), R = 0.8 + rnd() * 2.6;
    if (ch.some(c => Math.abs(Math.hypot(c.x, c.y) - R) < 0.3)) continue;
    near(M.emFlux(ch, R) / (2 * Math.PI), M.emEnclosed(ch, R), 2e-3, `Gauss R=${R.toFixed(2)}`);
    tested++;
  }
  const ch = M.emParseCharges([-1.5, 0, 2, 1.5, 0, -2]);
  // dipole enclosed entirely has zero net flux; enclosing only the + charge gives 2 pi q
  near(M.emFlux(ch, 3), 0, 1e-3, 'dipole total flux'); near(M.emFlux(ch, 1), 0, 1e-3, 'empty loop flux');
  near(M.emFlux(M.emParseCharges([0.4, 0, 2]), 2) / (2 * Math.PI), 2, 1e-3, 'single charge flux = 2 pi q');
  // E = -grad V (central differences) at random points away from the charges
  for (let k = 0; k < 40; k++) {
    const x = rnd() * 8 - 4, y = rnd() * 5 - 2.5; if (ch.some(c => Math.hypot(x - c.x, y - c.y) < 0.3)) continue;
    const h = 1e-5, e = M.emField(ch, x, y);
    near(-(M.emPotential(ch, x + h, y) - M.emPotential(ch, x - h, y)) / (2 * h), e[0], 1e-5, 'Ex = -dV/dx');
    near(-(M.emPotential(ch, x, y + h) - M.emPotential(ch, x, y - h)) / (2 * h), e[1], 1e-5, 'Ey = -dV/dy');
  }
  // superposition and sign: E from two charges = sum of singles; field points away from +q
  const a = M.emParseCharges([-1, 0, 1]), b = M.emParseCharges([1.5, 0.5, -2]), ab = M.emParseCharges([-1, 0, 1, 1.5, 0.5, -2]);
  const ea = M.emField(a, 0.3, 0.9), eb = M.emField(b, 0.3, 0.9), eab = M.emField(ab, 0.3, 0.9);
  near(eab[0], ea[0] + eb[0], 1e-12, 'superposition x'); near(eab[1], ea[1] + eb[1], 1e-12, 'superposition y');
  ok(M.emField(M.emParseCharges([0, 0, 3]), 1, 0)[0] > 0, 'field points away from a positive charge');
  ok(M.emField(M.emParseCharges([0, 0, -3]), 1, 0)[0] < 0, 'field points toward a negative charge');
  // equipotential contours are perpendicular to E: sample marching-square segments of a dipole
  const GX = 88, GY = 55, grid = [];
  for (let j = 0; j <= GY; j++) for (let i = 0; i <= GX; i++) grid.push(M.emPotential(ch, -4 + i * 8 / GX, 2.5 - j * 5 / GY));
  let checked = 0;
  for (const level of [-0.6, -0.3, 0.3, 0.6]) for (const s of M.emContour(grid, GX, GY, level)) {
    const mx = -4 + (s[0] + s[2]) / 2 * 8 / GX, my = 2.5 - (s[1] + s[3]) / 2 * 5 / GY;
    if (ch.some(c => Math.hypot(mx - c.x, my - c.y) < 0.4)) continue;
    const tx = (s[2] - s[0]) * 8 / GX, ty = -(s[3] - s[1]) * 5 / GY, tl = Math.hypot(tx, ty); if (tl < 1e-9) continue;
    const e = M.emField(ch, mx, my), cos = (e[0] * tx + e[1] * ty) / (Math.hypot(e[0], e[1]) * tl);
    ok(Math.abs(cos) < 0.12, `E not perpendicular to equipotential: cos=${cos}`); checked++;
  }
  ok(checked > 40, 'enough contour segments checked');
  // charge parsing: cap at 6, clamp to the view box, drop zero charges, junk -> default dipole
  ok(M.emParseCharges(Array.from({ length: 18 }, (_, i) => (i % 3 === 2 ? 1 : 0))).length === 6, 'at most 6 charges');
  near(M.emParseCharges([99, -99, 99]).map(c => c.x + c.y + c.q)[0], 4 - 2.5 + 5, 1e-12, 'charge clamped to view box');
  ok(M.emParseCharges([0, 0, 0]).length === 0, 'zero charge dropped');
  ok(M.emParseCharges('bad').length === 2, 'junk falls back to the default dipole');
  const q = TOL.em_field_lines.quantities(null, { charges: [-1, 0, 2, 2.5, 0, -2], loop_r: 1.8, test_pos: [0.8, 1.2] });
  near(q.flux_per_2pi, 2, 2e-3, 'quantities flux'); near(q.q_enc, 2, 0, 'quantities q_enc'); near(q.q_total, 0, 1e-12, 'net charge');
  for (const bad of [null, {}, { charges: [NaN, 1, 2], loop_r: 'x', test_pos: [1] }]) ok(Number.isFinite(TOL.em_field_lines.quantities(null, bad).e_mag), 'em hostile props');
}

// ==================== 3. wave_interfere ====================
{
  const C = o => M.waveClean(o);
  // exact analytic sums
  for (let k = 0; k < 40; k++) {
    const k1 = 0.5 + rnd() * 5.5, k2 = 0.5 + rnd() * 5.5, ph = rnd() * 6.283, x = rnd() * 10, t = rnd() * 10;
    const c = C({ mode: 'superposition', k1, k2, dphi: ph, t });
    near(M.waveTotal(c, x), Math.sin(k1 * (x - t)) + Math.sin(k2 * (x - t) + ph), 1e-12, 'sum');
    // beats identity sin A + sin B = 2 sin((A+B)/2) cos((A-B)/2)
    const A = k1 * (x - t), B = k2 * (x - t) + ph;
    near(M.waveTotal(c, x), 2 * Math.sin((A + B) / 2) * Math.cos((A - B) / 2), 1e-12, 'sum-to-product');
  }
  const qs = (o) => TOL.wave_interfere.quantities(null, o);
  near(qs({ mode: 'superposition', k1: 2, k2: 2, dphi: 0 }).peak_amp, 2, 1e-6, 'constructive doubles amplitude');
  ok(qs({ mode: 'superposition', k1: 2, k2: 2, dphi: 3.1416 }).peak_amp < 1e-3, 'destructive cancels');
  near(qs({ mode: 'superposition', k1: 2, k2: 2, dphi: 2.0944 }).peak_amp, 2 * Math.abs(Math.cos(2.0944 / 2)), 1e-6, 'amplitude 2|cos(phi/2)|');
  // beats: beat length 2 pi / dk and envelope 2|cos(dk x / 2)|
  const bq = qs({ mode: 'beats', k1: 3, k2: 3.4 });
  near(bq.beat_len, 2 * Math.PI / 0.4, 1e-9, 'beat length'); near(bq.beat_freq, 0.4 / (2 * Math.PI), 1e-12, 'beat frequency');
  ok(Number.isNaN(qs({ mode: 'beats', k1: 2, k2: 2 }).beat_len), 'equal k has no beat length');
  // standing wave: nodes at x = n pi / k stay at zero for every t, amplitude of the sum is 2 sin(kx)
  for (const [k, ph] of [[1.7, 0], [3, 1.2], [5.2, 4]]) for (const t of [0, 0.7, 3.1, 9]) for (let n = 0; n < 6; n++) {
    const x = (n * Math.PI - ph / 2) / k; if (x < 0 || x > 10) continue;
    near(M.waveTotal(C({ mode: 'standing', k1: k, dphi: ph, t }), x), 0, 1e-12, `node k=${k}`);
  }
  near(qs({ mode: 'standing', k1: 2 }).node_gap, Math.PI / 2, 1e-12, 'node gap = lambda/2');
  // double slit: maxima exactly at sin(theta) = m lambda / d and zeros halfway; spacing lambda/d
  for (const [k, d] of [[3, 4], [5, 7], [2, 2]]) {
    const c = C({ mode: 'double_slit', k1: k, slit_d: d }), lam = 2 * Math.PI / k;
    for (let m = -3; m <= 3; m++) { const s = m * lam / d; if (Math.abs(s) <= 1) near(M.waveSlitIntensity(c, s), 1, 1e-12, `max m=${m}`); }
    for (let m = 0; m <= 2; m++) { const s = (m + 0.5) * lam / d; if (Math.abs(s) <= 1) near(M.waveSlitIntensity(c, s), 0, 1e-12, `min m=${m}`); }
    const q = qs({ mode: 'double_slit', k1: k, slit_d: d });
    near(q.fringe_sin, lam / d, 1e-12, 'fringe spacing'); near(d * q.fringe_sin, lam, 1e-12, 'd sin(theta1) = lambda');
    if (q.fringe_sin <= 1) near(Math.sin(q.theta1_deg * Math.PI / 180), q.fringe_sin, 1e-9, 'theta1');
  }
  // doppler: f' = f/(1 -+ M)
  near(M.waveDoppler(0.5).front, 2, 1e-12, 'doppler front'); near(M.waveDoppler(0.5).back, 2 / 3, 1e-12, 'doppler back');
  const dq = qs({ mode: 'doppler', k1: 2, k2: 4 });
  near(dq.mach, 0.5, 1e-12, 'mach'); near(dq.lambda_front, dq.lambda1 * 0.5, 1e-12, 'front wavelength'); near(dq.lambda_back, dq.lambda1 * 1.5, 1e-12, 'back wavelength');
  for (const bad of [null, {}, { mode: 'x', k1: NaN, k2: 'a', slit_d: -4, t: Infinity }]) ok(Number.isFinite(TOL.wave_interfere.quantities(null, bad).peak_amp), 'wave hostile props');
}

// ==================== 4. quantum_well_1d ====================
{
  const QC = o => M.qwClean(o);
  // exact eigen-energies
  for (let n = 1; n <= 6; n++) near(M.qwEnergy('inf_well', n), n * n * Math.PI * Math.PI / 2, 1e-12, 'box E_n');
  for (let n = 1; n <= 6; n++) near(M.qwEnergy('harmonic', n), n - 0.5, 1e-12, 'oscillator E_n');
  // normalisation integral(|psi|^2) = 1 within 1e-3, at several times, for every bound potential and level mix
  for (const pot of ['inf_well', 'harmonic']) for (const ns of [[1], [3], [6], [1, 2], [2, 4, 6], [1, 2, 3]]) for (const t of [0, 1.3, 9.7]) {
    const c = QC({ potential: pot, n_states: ns, weights: ns.map((_, i) => 1 - 0.2 * i), t });
    near(M.qwNorm(c, t), 1, 1e-3, `norm ${pot} ${ns} t=${t}`);
  }
  // orthonormal eigenstates
  for (const pot of ['inf_well', 'harmonic']) {
    const [a, b] = pot === 'inf_well' ? [0, 1] : [-6, 6], N = 6000, h = (b - a) / N;
    for (let m = 1; m <= 4; m++) for (let n = m; n <= 4; n++) {
      let s = 0; for (let i = 0; i <= N; i++) { const x = a + i * h; s += M.qwPhi(pot, m, x) * M.qwPhi(pot, n, x) * h; }
      near(s, m === n ? 1 : 0, 2e-3, `orthonormal ${pot} ${m},${n}`);
    }
  }
  // Schroedinger equation residual by central differences: -1/2 phi'' + V phi = E phi
  const hh = 1e-3;
  for (let n = 1; n <= 4; n++) for (const x of [0.21, 0.5, 0.77]) {
    const d2 = (M.qwPhi('inf_well', n, x + hh) - 2 * M.qwPhi('inf_well', n, x) + M.qwPhi('inf_well', n, x - hh)) / (hh * hh);
    near(-0.5 * d2, M.qwEnergy('inf_well', n) * M.qwPhi('inf_well', n, x), 1e-4 * n * n, `box SE n=${n}`);
  }
  for (let n = 1; n <= 5; n++) for (const x of [-1.3, 0.4, 2.1]) {
    const d2 = (M.qwPhi('harmonic', n, x + hh) - 2 * M.qwPhi('harmonic', n, x) + M.qwPhi('harmonic', n, x - hh)) / (hh * hh);
    near(-0.5 * d2 + 0.5 * x * x * M.qwPhi('harmonic', n, x), M.qwEnergy('harmonic', n) * M.qwPhi('harmonic', n, x), 1e-4, `oscillator SE n=${n}`);
  }
  // box: wavefunction vanishes at the walls; superposition of n=1,2 has time-dependent density with the beat period 2 pi/(E2-E1)
  near(M.qwPhi('inf_well', 3, 0), 0, 1e-12, 'wall x=0'); near(M.qwPhi('inf_well', 3, 1), 0, 1e-12, 'wall x=1');
  const sup = QC({ potential: 'inf_well', n_states: [1, 2], weights: [1, 1] }), Tb = 2 * Math.PI / (M.qwEnergy('inf_well', 2) - M.qwEnergy('inf_well', 1));
  const dens = (x, t) => { const v = M.qwPsi(sup, x, t); return v[0] * v[0] + v[1] * v[1]; };
  near(dens(0.3, 0), dens(0.3, Tb), 1e-9, 'density repeats after the beat period'); ok(Math.abs(dens(0.3, 0) - dens(0.3, Tb / 2)) > 0.1, 'density sloshes within a period');
  // barrier: T + R = 1, T equals the closed-form formula, psi and psi' continuous at both edges, exponential decay inside
  for (const V0 of [0.5, 1, 2.5, 5]) for (const ratio of [0.2, 0.35, 0.65, 0.95]) {
    const S = M.qwScatter(V0, ratio);
    near(S.T + S.R, 1, 1e-9, `T+R V0=${V0} r=${ratio}`); near(S.T, S.T_formula, 1e-9, `T formula V0=${V0} r=${ratio}`);
    const c = QC({ potential: 'barrier', barrier_v: V0, n_states: [1 + Math.round((ratio - 0.2) / 0.15)] });
    for (const xe of [-0.5, 0.5]) {
      const f = x => M.qwPsi(c, x, 0), e = 1e-6;
      const left = f(xe - e), right = f(xe + e);
      near(left[0], right[0], 1e-5, `psi continuity re at ${xe}`); near(left[1], right[1], 1e-5, `psi continuity im at ${xe}`);
      const dl = [(f(xe - e)[0] - f(xe - 2 * e)[0]) / e, (f(xe - e)[1] - f(xe - 2 * e)[1]) / e], dr = [(f(xe + 2 * e)[0] - f(xe + e)[0]) / e, (f(xe + 2 * e)[1] - f(xe + e)[1]) / e];
      near(dl[0], dr[0], 2e-3, `psi' continuity re at ${xe}`); near(dl[1], dr[1], 2e-3, `psi' continuity im at ${xe}`);
    }
  }
  const hi = M.qwScatter(5, 0.2).T, lo = M.qwScatter(2, 0.2).T;
  ok(hi < lo, 'higher barrier transmits less');
  ok(M.qwScatter(2, 0.95).T > M.qwScatter(2, 0.2).T, 'higher energy transmits more');
  // clean(): weights normalised, duplicates merged, junk falls back
  const cl = QC({ potential: 'inf_well', n_states: [2, 2, 5, 3], weights: [1, 1, 0] });
  ok(cl.levels.length === 2 && cl.levels.reduce((s, l) => s + l.c * l.c, 0) > 0.999999, 'levels merged and normalised');
  ok(QC({ n_states: [1], weights: [0] }).levels[0].c === 1, 'zero weights fall back to one level');
  ok(QC({ potential: 'bad', n_states: 'x' }).pot === 'inf_well', 'junk potential');
  for (const bad of [null, {}, { potential: 'barrier', barrier_v: NaN, n_states: [NaN], weights: ['a'], t: Infinity }])
    ok(Number.isFinite(TOL.quantum_well_1d.quantities(null, bad).mean_e), 'quantum hostile props');
}

// ==================== 5. golden examples, validator parity & hostile fuzz ====================
for (const name of TOOLS) {
  const raw = JSON.parse(fs.readFileSync(new URL(`../mathtools/examples/${name}.json`, import.meta.url), 'utf8'));
  const res = validate(raw);
  ok(res.spec, `${name}.json failed validate`);
  assert.deepEqual(res.warnings, [], `${name}.json warnings: ${res.warnings}`); checks++;
  ok(res.spec.steps.length >= 3, `${name}.json needs >= 3 steps`);
  for (const st of res.spec.steps) ok(st.id && st.say.length > 0, `${name}.json step anchor/say`);
  // every step prop set stays inside the schema (no silent clamping of the golden numbers)
  for (const st of raw.steps) for (const op of st.ops) if (op.op === 'set' && op.target === raw.tools[0].id) {
    const clean = MT.cleanProps(name, op.props, raw.colors || {});
    assert.deepEqual(Object.keys(clean).sort(), Object.keys(op.props).sort(), `${name} ${st.id} rejects props`); checks++;
    for (const [k, v] of Object.entries(op.props)) if (typeof v === 'number') near(clean[k], v, 1e-12, `${name} ${st.id}.${k} clamped`);
  }
  const hostile = validate({
    tools: [{ id: 't1', type: name, props: {
      system: 'evil', omega0: -9, gamma: 99, amp: 'x', t: NaN, show_phase: 'yes', charges: [1, 2], loop_r: 1e9, test_pos: [1, 2, 3],
      mode: 'evil', k1: 99, k2: -1, dphi: 99, slit_d: 0, potential: 'evil', n_states: [9, 9, 9, 9], weights: [-1], barrier_v: 1e9
    } }],
    steps: [{ id: 's1', ops: [{ op: 'set', target: 't1', props: { t: NaN, amp: Infinity } }] }]
  });
  ok(hostile.spec, `${name} hostile validate returned null`);
}
console.log(`pack physics math oracles ok: ${checks} checks`);
