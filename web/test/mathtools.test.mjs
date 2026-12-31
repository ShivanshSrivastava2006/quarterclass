import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';

const require = createRequire(import.meta.url);
const MT = require('../mathtools/mt.js');
for (const file of [
  'attn_heat', 'bars', 'compgraph', 'entropy_ce', 'plot1d', 'roofline', 'softmax', 'tensor_layout', 'tiling', 'vectors',
  'graph_algo', 'dp_table', 'tree_balance', 'array_sort_ptr',
  'bayes_update', 'clt_sampling', 'hypothesis_power', 'causal_dag',
  'riemann_ftc', 'taylor_partial', 'complex_euler', 'svd_stages',
  'ode_phase_mech', 'em_field_lines', 'wave_interfere', 'quantum_well_1d',
]) {
  const url = new URL(`../mathtools/tools/${file}.js`, import.meta.url);
  // Match the whiteboard's script tags, where plugins register against window.MT.
  runInNewContext(fs.readFileSync(url, 'utf8'), {MT}, {filename: url.pathname});
  assert.ok(Object.hasOwn(MT.TOOLS, file), `${file} did not register`);
}
const { M, validate } = MT;

const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) < e, `${a} vs ${b}`);

// Pure math invariants
near(M.det([2, 1, 0, 1.5]), 3);
near(M.det(M.lerpMat([2, 1, 0, 1.5], 0)), 1);
assert.deepEqual(M.matmul([[1, 2, 3], [4, 5, 6]], [[7, 8], [9, 10], [11, 12]]), [[58, 64], [139, 154]]);
const e = M.eig2([2, 1, 1, 2]);
near(e[0].l, 3);
near(e[1].l, 1);
near(Math.abs(e[0].v[0]), Math.SQRT1_2);
assert.equal(M.eig2([0, -1, 1, 0]), null);

const p = { lmax: 12, lmin: 1, std: 0, alpha: 0.15, x0: 0.9, y0: 2.2 };
const g = M.gd(p, 2);
near(g[1][0], 0.9 * (1 - 0.15 * 12));
near(g[1][1], 2.2 * 0.85);
near(g[2][0], 0.9 * 0.64);
const q = M.quantities({ ...p, alpha: 2 / 13 });
near(q.kappa, 12);
near(q.rate, 11 / 13);
near(q.alpha_opt, 2 / 13);
near(q.rate_approx, 1 - 2 / 12);
const st = M.quantities({ ...p, std: 1 });
near(st.kappa, 1);
const eg = M.eff({ ...p, std: 1 });
near(eg.l1, 1);
near(M.loss(eg, eg.x0, eg.y0), M.loss(M.eff(p), 0.9, 2.2));
assert.equal(M.quantities({ ...p, alpha: 0.2 }).diverges, 1);

// Validator safe-failure, clamps, caps, unknown fields, TeX deny-list
assert.equal(validate('{bad').spec, null);
assert.equal(validate(null).spec, null);
assert.equal(validate({ tools: [] }).spec, null);
assert.equal(validate('x'.repeat(40000)).spec, null);

let r = validate({
  extraTop: 123,
  tools: [
    { id: 'a', type: 'landscape', extraTool: true, props: { lmax: 1e9, alpha: 'x', bogus: 1, n: -4 } },
    { id: 'b', type: 'evil' },
    { id: 'a', type: 'grid' },
  ],
  steps: [
    {
      id: 's1',
      ops: [
        { op: 'set', target: 'a', props: { lmax: 5000, zzz: 1 } },
        { op: 'set', target: 'nope', props: { n: 1 } },
        { op: 'run', target: 'a' },
      ],
    },
    'junk',
    { id: 's2', say: 'x'.repeat(999) },
  ],
});
assert.equal(r.spec.tools.length, 1);
assert.equal(r.spec.tools[0].props.lmax, 100);
assert.equal(r.spec.tools[0].props.n, 0);
assert.equal(r.spec.tools[0].props.alpha, 0.1);
assert.equal(r.spec.steps.length, 2);
assert.equal(r.spec.steps[0].ops[0].props.lmax, 100);
assert.equal(r.spec.steps[0].ops.length, 1);
assert.equal(r.spec.steps[1].say.length, 200);

r = validate({
  colors: { x: 'red', lmax: '#00ff00' },
  tools: [
    { id: 'm', type: 'math', props: { tex: '\\href{http://x}{a}' } },
    { id: 'mm', type: 'matmul', A: [[1, 2]], B: [[1], [2], [3]] },
  ],
});
assert.equal(r.spec.colors.lmax, '#00ff00');
assert.equal(r.spec.colors.x, undefined);
assert.equal(r.spec.tools[0].props.tex, '');
assert.equal(r.spec.tools.length, 1);

// All copied examples under whiteboard/mathtools/examples validate cleanly with stable hashes
const examplesDir = new URL('../mathtools/examples/', import.meta.url);
const files = fs.readdirSync(examplesDir).filter(f => f.endsWith('.json')).sort();
assert.ok(files.length >= 5, `expected >= 5 examples, got ${files.length}`);
for (const f of files) {
  const raw = JSON.parse(fs.readFileSync(new URL(f, examplesDir), 'utf8'));
  const v = validate(raw);
  assert.ok(v.spec, f);
  assert.deepEqual(v.warnings, [], f);
  assert.equal(v.spec.steps.length, raw.steps.length, f);
  assert.equal(MT.hash(v.spec), MT.hash(validate(raw).spec), f);
}

console.log('mathtools node tests ok:', files.length, 'examples verified');

// Landscape extreme condition-number layout tests: kappa in {1, 3, 12, 50, 1000, 1e5 (capped)}
const { landscapeLayout, gridLayout, boxesOverlap } = MT;
assert.equal(typeof landscapeLayout, 'function');
assert.equal(typeof gridLayout, 'function');

// Verify validate caps extreme lmax/lmin cleanly
const capped1e5 = validate({
  tools: [{ id: 'l', type: 'landscape', props: { lmax: 1e5, lmin: 0.001 } }],
});
assert.equal(capped1e5.spec.tools[0].props.lmax, 100);
assert.equal(capped1e5.spec.tools[0].props.lmin, 0.1);
assert.equal(M.quantities(capped1e5.spec.tools[0].props).kappa, 1000);

// Significant-figure formatting for tiny positive half-axes (never rounded to 0)
assert.notEqual(MT.fmt(0.0003162), '0');
assert.equal(MT.fmt(0.0003162), '0.000316');
assert.equal(MT.fmt(0), '0');

const kappaCases = [
  { name: 'kappa=1', lmax: 1, lmin: 1, alpha: 0.5, expectStretch: false },
  { name: 'kappa=3', lmax: 3, lmin: 1, alpha: 0.3, expectStretch: false },
  { name: 'kappa=12', lmax: 12, lmin: 1, alpha: 0.15, expectStretch: false },
  { name: 'kappa=50', lmax: 50, lmin: 1, alpha: 0.039, expectStretch: false },
  { name: 'kappa=1000', lmax: 100, lmin: 0.1, alpha: 0.0199, expectStretch: true },
  { name: 'kappa=1e5(capped_via_validate)', lmax: capped1e5.spec.tools[0].props.lmax, lmin: capped1e5.spec.tools[0].props.lmin, alpha: 0.0199, expectStretch: true },
  { name: 'kappa=1e5(direct)', lmax: 1e5, lmin: 1, alpha: 1.9e-5, expectStretch: true },
];

for (const tc of kappaCases) {
  for (const variant of [
    { name: 'axes_only', std: 0, n: 0, axes: 1, grad: 0, perp: 0, x0: 0.9, y0: 2.2 },
    { name: 'axes_path_grad_perp', std: 0, n: 12, axes: 1, grad: 1, perp: 1, x0: 0.9, y0: 2.2 },
    { name: 'standardised', std: 1, n: 5, axes: 1, grad: 0, perp: 0, x0: 2, y0: 2 },
    { name: 'origin_fallback', std: 0, n: 0, axes: 1, grad: 0, perp: 0, x0: 0, y0: 0 },
  ]) {
    const props = {
      lmax: tc.lmax, lmin: tc.lmin, std: variant.std, alpha: variant.alpha ?? tc.alpha,
      n: variant.n, x0: variant.x0, y0: variant.y0, grad: variant.grad,
      axes: variant.axes, perp: variant.perp, zoom: 1, cx: 0, cy: 0,
    };
    const lay = landscapeLayout(props, false);
    const tag = `${tc.name}/${variant.name}`;

    // 1. Axes and every contour must meet minimum visible pixel extents
    assert.ok(lay.axes.widthPx >= 12, `${tag}: axis width ${lay.axes.widthPx} < 12`);
    assert.ok(lay.axes.heightPx >= 12, `${tag}: axis height ${lay.axes.heightPx} < 12`);
    assert.ok(lay.contours.length >= 4, `${tag}: too few contours`);
    for (const ct of lay.contours) {
      assert.ok(ct.widthPx >= 12, `${tag}: contour lv=${ct.lv} width ${ct.widthPx} < 12`);
      assert.ok(ct.heightPx >= 12, `${tag}: contour lv=${ct.lv} height ${ct.heightPx} < 12`);
    }

    // 2. Start point and non-diverging descent path stay inside the pane
    const [sx0, sy0] = lay.path.startPx;
    assert.ok(sx0 >= 0 && sx0 <= lay.W && sy0 >= 0 && sy0 <= lay.H, `${tag}: start point (${sx0},${sy0}) out of view`);
    for (const [px, py] of lay.path.pts) {
      assert.ok(px >= 0 && px <= lay.W && py >= 0 && py <= lay.H, `${tag}: path point (${px},${py}) out of view`);
    }

    // 3. No label bounding boxes clip or overlap
    for (const lb of lay.labels) {
      assert.ok(lb.box.x1 >= 0 && lb.box.x2 <= lay.W && lb.box.y1 >= 0 && lb.box.y2 <= lay.H,
        `${tag}: label ${lb.kind}="${lb.text}" out of bounds: ${JSON.stringify(lb.box)}`);
    }
    for (let i = 0; i < lay.labels.length; i++) {
      for (let j = i + 1; j < lay.labels.length; j++) {
        const a = lay.labels[i], b = lay.labels[j];
        assert.equal(boxesOverlap(a.box, b.box, 0), false,
          `${tag}: labels overlap: ${a.kind}="${a.text}" ${JSON.stringify(a.box)} vs ${b.kind}="${b.text}" ${JSON.stringify(b.box)}`);
      }
    }

    // 4. Half-axis labels show non-zero significant figures and stretch note appears when stretched
    const hw = lay.labels.find(l => l.kind === 'half_width');
    const hh = lay.labels.find(l => l.kind === 'half_height');
    assert.ok(hw && !hw.text.endsWith('= 0'), `${tag}: half-width rounded to 0: ${hw?.text}`);
    assert.ok(hh && !hh.text.endsWith(' 0'), `${tag}: half-height rounded to 0: ${hh?.text}`);

    if (tc.expectStretch && variant.std === 0) {
      assert.match(lay.stretch.note || '', /^not to scale: [xy] axis stretched .+ times$/, `${tag}: missing stretch note`);
      assert.ok(lay.labels.some(l => l.kind === 'scale'), `${tag}: scale label not placed`);
    } else if (variant.std === 1) {
      assert.equal(lay.stretch.note, null, `${tag}: standardised circle should be to scale`);
    }
  }
}

// Grid extreme condition number layout test
const gLay = gridLayout({ m: [5, 0, 0, 0.001], t: 1, det: 1, basis: 1, eig: 1, vec: 1, v: [1, 1], zoom: 1 }, false);
assert.match(gLay.stretchNote || '', /^not to scale: y axis stretched/);
for (let i = 0; i < gLay.labels.length; i++) {
  const a = gLay.labels[i];
  assert.ok(a.box.x1 >= 0 && a.box.x2 <= gLay.W && a.box.y1 >= 0 && a.box.y2 <= gLay.H, `grid label ${a.kind} out of bounds`);
  for (let j = i + 1; j < gLay.labels.length; j++) {
    assert.equal(boxesOverlap(a.box, gLay.labels[j].box, 0), false, `grid labels overlap: ${a.kind} vs ${gLay.labels[j].kind}`);
  }
}

// Responsive room pane layout tests: min font >= 13px, zero overlaps, perp visible on kappa=1000, matmul fits 4x4
const { matmulLayout } = MT;
assert.equal(typeof matmulLayout, 'function');
const roomPanes = [
  { name: '1280x720_side', W: 714, H: 338 },
  { name: '1366x768_side', W: 768, H: 386 },
  { name: '1280x720_wide', W: 1168, H: 365 },
  { name: '1366x768_wide', W: 1254, H: 414 },
];
for (const pane of roomPanes) {
  const lLay = landscapeLayout({ lmax: 100, lmin: 0.1, std: 0, alpha: 0.0198, n: 8, x0: 0.9, y0: 2.2, grad: 1, axes: 1, perp: 1, zoom: 1, cx: 0, cy: 0 }, pane);
  assert.equal(lLay.W, pane.W);
  assert.equal(lLay.H, pane.H);
  assert.ok(lLay.perp && lLay.perp.q >= 14 && lLay.perp.perpLen >= 50 && lLay.perp.shifted === true, `${pane.name}: perp mark missing/tiny`);
  for (let i = 0; i < lLay.labels.length; i++) {
    const lb = lLay.labels[i];
    assert.ok(lb.size >= 13, `${pane.name} landscape label ${lb.kind} font ${lb.size} < 13`);
    assert.ok(lb.box.x1 >= 0 && lb.box.x2 <= pane.W && lb.box.y1 >= 0 && lb.box.y2 <= pane.H, `${pane.name} landscape label ${lb.kind} out of bounds`);
    for (let j = i + 1; j < lLay.labels.length; j++) {
      assert.equal(boxesOverlap(lb.box, lLay.labels[j].box, 0), false, `${pane.name} landscape overlap: ${lb.kind} vs ${lLay.labels[j].kind}`);
    }
  }

  const gridPane = gridLayout({ m: [2, 1, 1, 2], t: 1, det: 1, basis: 1, eig: 1, vec: 1, v: [1, 1], zoom: 1 }, pane);
  assert.equal(gridPane.W, pane.W);
  assert.equal(gridPane.H, pane.H);
  for (let i = 0; i < gridPane.labels.length; i++) {
    const lb = gridPane.labels[i];
    assert.ok(lb.size >= 13, `${pane.name} grid label ${lb.kind} font ${lb.size} < 13`);
    assert.ok(lb.box.x1 >= 0 && lb.box.x2 <= pane.W && lb.box.y1 >= 0 && lb.box.y2 <= pane.H, `${pane.name} grid label ${lb.kind} out of bounds`);
    for (let j = i + 1; j < gridPane.labels.length; j++) {
      assert.equal(boxesOverlap(lb.box, gridPane.labels[j].box, 0), false, `${pane.name} grid overlap: ${lb.kind} vs ${gridPane.labels[j].kind}`);
    }
  }

  for (const mmCase of [
    { name: '2x3', A: [[1, 2, 3], [4, 5, 6]], B: [[7, 8], [9, 10], [11, 12]], mode: 'dot', step: 1 },
    { name: 'outer', A: [[1, 2, 3], [4, 5, 6]], B: [[7, 8], [9, 10], [11, 12]], mode: 'outer', step: 2 },
    { name: '4x4', A: [[1, 2, 3, 4], [5, 6, 7, 8], [9, 10, 11, 12], [1, 0, -1, 2]], B: [[2, 1, 0, 3], [1, 2, 3, 4], [0, 1, 2, 1], [3, 0, 1, 2]], mode: 'dot', step: 5 },
  ]) {
    const ml = matmulLayout({ A: mmCase.A, B: mmCase.B }, { mode: mmCase.mode, step: mmCase.step }, pane);
    assert.ok(ml.cs >= 28, `${pane.name} matmul ${mmCase.name}: cell size ${ml.cs} < 28`);
    assert.ok(ml.ox[0] >= 0 && ml.ox[2] + ml.n * ml.cs <= pane.W, `${pane.name} matmul ${mmCase.name}: horizontal overflow`);
    assert.ok(ml.oyTop - 16 - ml.fHead >= 0, `${pane.name} matmul ${mmCase.name}: header overflow`);
    assert.ok(ml.ty + Math.max(24, Math.round(ml.fExpr * 1.15)) + ml.fSub * 0.4 <= pane.H, `${pane.name} matmul ${mmCase.name}: footer overflow`);
    assert.ok(ml.fNum >= 13 && ml.fHead >= 13 && ml.fSub >= 13 && ml.fExpr >= 13, `${pane.name} matmul ${mmCase.name}: min font < 13`);
  }
}
console.log('landscape + grid + matmul responsive pane node tests ok');

// The spanned region is evidence even while the numerical answer is hidden.
for (const m of [[1,0,0,1], [0,1,1,0], [2,4,1,2]]) {
  const opts = {m, t:1, v:[1,1], basis:1, det:0};
  const hidden = gridLayout(opts);
  assert.equal(hidden.tileOpacity, 1);
  assert.ok(!hidden.labels.some(l => l.kind === 'det'));
  assert.equal(gridLayout({...opts, basis:0}).tileOpacity, 0);
  const shown = gridLayout({...opts, det:1});
  const tag = shown.labels.find(l => l.kind === 'det');
  assert.equal(tag.text, 'det = ' + M.det(m));
  assert.ok(tag.box.x2 < Math.min(...[shown.o,shown.pi,shown.pj,shown.pij].map(p => p[0])));
}
