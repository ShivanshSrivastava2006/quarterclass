/* systems.js - computed animations: computer systems, language models, geometry and physics.
   SPEC is plain JSON: other programs can read the same block, so the names and limits live once. */
(function (root) {
'use strict';
const MT = root.MT || (typeof require === 'function' ? require('../mt.js') : null);
if (!MT || !MT.registerTool) return;
const SPEC = /*SPEC*/{
"schedule": ["Tasks of different cost shared among workers: who finishes when, idle time, long tail. policy blocked/interleaved are fixed up front, queue takes the next task when free", {
  "costs": {"t": "nums", "def": [1, 1, 1, 1, 1, 1, 1, 6], "min": 0.1, "max": 1000, "min_len": 1, "max_len": 24},
  "workers": {"t": "int", "def": 4, "min": 1, "max": 8},
  "policy": {"t": "enum", "def": "queue", "list": ["blocked", "interleaved", "queue", "biggest_first"]},
  "t": {"t": "num", "def": 1, "min": 0, "max": 1}}],
"pipeline": ["Items flowing through stages (laundry, instructions, pipeline parallelism with micro-batches): latency, throughput, idle bubble. stages = time of each stage", {
  "stages": {"t": "nums", "def": [1, 1, 1, 1], "min": 0.1, "max": 1000, "min_len": 2, "max_len": 8},
  "items": {"t": "int", "def": 4, "min": 1, "max": 200},
  "t": {"t": "num", "def": 1, "min": 0, "max": 1}}],
"threads": ["Hardware multithreading: threads compute, then wait for memory; other threads fill the wait. Shows core utilisation", {
  "threads": {"t": "int", "def": 1, "min": 1, "max": 8},
  "compute": {"t": "num", "def": 3, "min": 1, "max": 100},
  "stall": {"t": "num", "def": 12, "min": 0, "max": 500},
  "t": {"t": "num", "def": 1, "min": 0, "max": 1}}],
"batching": ["How a server keeps its GPU busy: static against continuous batching of language-model requests, a waiting request takes the place of a finished one. lengths = tokens each request generates, slots = batch size", {
  "lengths": {"t": "nums", "def": [3, 8, 2, 5, 4, 6], "min": 1, "max": 40, "min_len": 1, "max_len": 12},
  "slots": {"t": "int", "def": 3, "min": 1, "max": 6},
  "mode": {"t": "enum", "def": "static", "list": ["static", "continuous"]},
  "t": {"t": "num", "def": 1, "min": 0, "max": 1}}],
"dram": ["DRAM row buffer: a request to the open row is fast, another row must be precharged and activated first; banks overlap that work. rows = row number of each request", {
  "rows": {"t": "nums", "def": [0, 0, 0, 1, 0, 1], "min": 0, "max": 99, "min_len": 1, "max_len": 10},
  "banks": {"t": "int", "def": 1, "min": 1, "max": 4},
  "t": {"t": "num", "def": 1, "min": 0, "max": 1}}],
"roof": ["Roofline: is a program limited by memory bandwidth or by compute? The point is the program. peak in billions of operations per second, bandwidth in GB per second, intensity in operations per byte", {
  "peak": {"t": "num", "def": 10000, "min": 0.1, "max": 10000000},
  "bandwidth": {"t": "num", "def": 500, "min": 0.1, "max": 1000000},
  "intensity": {"t": "num", "def": 10, "min": 0.001, "max": 10000}}],
"tiles": ["Tiled (blocked) matrix multiplication: small tiles of A and B are loaded once into fast memory and used many times. n = matrix size, step = tile products done", {
  "n": {"t": "int", "def": 8, "min": 2, "max": 12},
  "tile": {"t": "int", "def": 2, "min": 1, "max": 12},
  "step": {"t": "int", "def": 1, "min": 0, "max": 1728}}],
"law": ["Curve of a known law with the point x marked. Shares are in percent, 1 means 1%. amdahl: a=serial percent, x=processors. scaling: loss falls as data to the power -a, b=floor, x=data. lsh: a=rows per band, b=bands, x=Jaccard similarity. speculative: a=percent of draft tokens accepted, b=cost of a draft token in percent of a big-model step, x=draft tokens. wsd: learning rate, a=percent of training spent on the final decay, b=percent spent on warm-up, x=percent of training done. batch: a=critical batch, x=batch size. chinchilla: a=log10 of training FLOPs, x=billions of parameters", {
  "kind": {"t": "enum", "def": "amdahl", "list": ["amdahl", "scaling", "lsh", "speculative", "wsd", "batch", "chinchilla"]},
  "a": {"t": "num", "def": 10, "min": 0, "max": 100000},
  "b": {"t": "num", "def": 10, "min": 0, "max": 1000},
  "x": {"t": "num", "def": 64, "min": 0, "max": 100000}}],
"cache": ["Cache with least-recently-used eviction: every address is a hit or a cold, capacity or conflict miss. line = bytes in a line, lines = lines that fit, ways 0 = fully associative, step = accesses done", {
  "addresses": {"t": "nums", "def": [0, 1, 2, 3, 2, 1, 4, 1], "min": 0, "max": 255, "min_len": 1, "max_len": 16},
  "line": {"t": "int", "def": 4, "min": 1, "max": 64},
  "lines": {"t": "int", "def": 2, "min": 1, "max": 8},
  "ways": {"t": "int", "def": 0, "min": 0, "max": 8},
  "step": {"t": "int", "def": 16, "min": 0, "max": 16}}],
"coherence": ["Cache coherence of one address: state of each processor's copy after every read and write. ops like 1R 3R 3W7 2R (processor, Read or Write, the value written if one is said), start = the value in memory before, step = operations done", {
  "ops": {"t": "str", "def": "1R 3R 3W 1R 1R 2W", "max": 60},
  "start": {"t": "int", "def": 0, "min": -9999, "max": 9999},
  "protocol": {"t": "enum", "def": "msi", "list": ["msi", "mesi"]},
  "step": {"t": "int", "def": 10, "min": 0, "max": 10}}],
"simd": ["SIMD lanes at an if/else: lanes that disagree are masked off and idle. mask = 1 for lanes that take the if, costs in cycles, step 0 before, 1 if-part, 2 else-part", {
  "mask": {"t": "nums", "def": [1, 0, 1, 0, 0, 1, 0, 0], "min": 0, "max": 1, "min_len": 2, "max_len": 32},
  "cost_if": {"t": "num", "def": 1, "min": 0.1, "max": 10000},
  "cost_else": {"t": "num", "def": 1, "min": 0.1, "max": 10000},
  "step": {"t": "int", "def": 2, "min": 0, "max": 2}}],
"scan": ["Prefix sum round by round with its number of additions. hillis_steele and segmented are inclusive, blelloch is the work-efficient exclusive one, flags = 1 where a segment starts, step = rounds done", {
  "values": {"t": "nums", "def": [3, 1, 7, 0, 4, 1, 6, 3], "min": -999, "max": 999, "min_len": 2, "max_len": 16},
  "algo": {"t": "enum", "def": "hillis_steele", "list": ["sequential", "hillis_steele", "blelloch", "segmented"]},
  "flags": {"t": "nums", "def": [1], "min": 0, "max": 1, "min_len": 1, "max_len": 16},
  "step": {"t": "int", "def": 15, "min": 0, "max": 15}}],
"collective": ["Collective communication between GPUs: the data on every rank before (step 0) and after (step 1)", {
  "op": {"t": "enum", "def": "all_reduce", "list": ["broadcast", "scatter", "gather", "reduce", "all_gather", "reduce_scatter", "all_reduce", "all_to_all"]},
  "ranks": {"t": "int", "def": 4, "min": 2, "max": 4},
  "step": {"t": "int", "def": 1, "min": 0, "max": 1}}],
"bpe": ["Byte-pair encoding on a short text, written with its spaces, like text=the cat in the hat: the most frequent neighbouring pair is merged again and again. step = merges done", {
  "text": {"t": "str", "def": "the cat in the hat", "max": 32},
  "step": {"t": "int", "def": 3, "min": 0, "max": 8}}],
"rope": ["Rotary position embedding: query at position m and key at position n are turned by theta degrees per position; moving both by shift leaves their dot product unchanged", {
  "m": {"t": "num", "def": 3, "min": 0, "max": 100},
  "n": {"t": "num", "def": 1, "min": 0, "max": 100},
  "theta": {"t": "num", "def": 20, "min": 0.1, "max": 90},
  "shift": {"t": "num", "def": 5, "min": 0, "max": 100}}],
"float_format": ["How a number is stored: sign, exponent and mantissa bits, the stored value and its error", {
  "format": {"t": "enum", "def": "bf16", "list": ["fp32", "bf16", "fp16", "fp8_e4m3", "fp8_e5m2"]},
  "x": {"t": "num", "def": 0.1, "min": -1e30, "max": 1e30}}],
"quantize": ["Quantisation: weights rounded to a few whole-number levels with one shared scale, and the error it costs", {
  "values": {"t": "nums", "def": [0.9, -0.4, 0.15, 0.62, -0.77, 0.05], "min": -1000, "max": 1000, "min_len": 1, "max_len": 12},
  "bits": {"t": "int", "def": 4, "min": 2, "max": 8}}],
"kv_cache": ["KV cache of a transformer: keys and values of old tokens are kept, one new column per generated token, memory in GB. kv_heads smaller than heads = grouped-query attention, 1 = multi-query", {
  "prompt": {"t": "int", "def": 1024, "min": 1, "max": 1000000},
  "generated": {"t": "int", "def": 0, "min": 0, "max": 1000000},
  "layers": {"t": "int", "def": 40, "min": 1, "max": 200},
  "heads": {"t": "int", "def": 40, "min": 1, "max": 256},
  "kv_heads": {"t": "int", "def": 40, "min": 1, "max": 256},
  "head_dim": {"t": "int", "def": 128, "min": 1, "max": 1024},
  "batch": {"t": "int", "def": 1, "min": 1, "max": 4096}}],
"moe": ["Mixture of experts: a router sends each token to its top k experts; skew above 0 makes one expert popular (collapse)", {
  "tokens": {"t": "int", "def": 8, "min": 1, "max": 12},
  "experts": {"t": "int", "def": 4, "min": 2, "max": 8},
  "k": {"t": "int", "def": 1, "min": 1, "max": 4},
  "skew": {"t": "num", "def": 0, "min": 0, "max": 5}}],
"speculative": ["Speculative decoding of one round: each draft token is kept with probability min(1, target/draft) when the random draw falls below it; the first rejection ends the round. reject = which token is rejected first, 0 none, the draws follow from it. step = tokens checked", {
  "draft": {"t": "nums", "def": [0.6, 0.5, 0.8, 0.4], "min": 0.001, "max": 1, "min_len": 1, "max_len": 8},
  "target": {"t": "nums", "def": [0.7, 0.4, 0.2, 0.5], "min": 0, "max": 1, "min_len": 1, "max_len": 8},
  "reject": {"t": "int", "def": 3, "min": 0, "max": 8},
  "step": {"t": "int", "def": 8, "min": 0, "max": 8}}],
"race": ["Two threads interleaved on shared memory. increment: both do x++ as load, add, store; locked, cas and transaction repair it (transaction: a conflict rolls back and starts again). litmus: each writes one flag and reads the other, litmus_relaxed lets the reads go first. order = which thread moves next, like 1 2 1 2, repeated until both are done", {
  "program": {"t": "enum", "def": "increment", "list": ["increment", "locked", "cas", "transaction", "litmus", "litmus_relaxed"]},
  "order": {"t": "str", "def": "1 2 1 2 1 2", "max": 40},
  "step": {"t": "int", "def": 16, "min": 0, "max": 16}}],
"stencil": ["Grid where each cell needs its neighbours. red_black and wavefront show which cells can be updated together (step), rows, interleaved and tiles show which worker owns what and how many values must be communicated", {
  "mode": {"t": "enum", "def": "red_black", "list": ["red_black", "wavefront", "rows", "interleaved", "tiles"]},
  "n": {"t": "int", "def": 8, "min": 3, "max": 12},
  "workers": {"t": "int", "def": 4, "min": 1, "max": 9},
  "step": {"t": "int", "def": 1, "min": 0, "max": 23}}],
"zero_memory": ["Training memory per GPU with Adam: plain data parallelism against ZeRO stage 1, 2, 3 (FSDP). params_b = billions of parameters, gpu_gb = memory of one GPU, stage 0 = plain", {
  "params_b": {"t": "num", "def": 7.5, "min": 0.01, "max": 10000},
  "gpus": {"t": "int", "def": 64, "min": 1, "max": 100000},
  "stage": {"t": "int", "def": 0, "min": 0, "max": 3},
  "gpu_gb": {"t": "num", "def": 80, "min": 1, "max": 2000}}],
"mapreduce": ["Word count with MapReduce: documents separated by ; are mapped to pairs, shuffled by word, reduced to counts. step 1 map, 2 shuffle, 3 reduce", {
  "text": {"t": "str", "def": "the cat; the hat; a cat", "max": 80},
  "step": {"t": "int", "def": 3, "min": 0, "max": 3}}],
"contrastive": ["CLIP training: similarity matrix of images and captions (n x n numbers, row by row), softmax over each row, loss on the diagonal", {
  "sim": {"t": "nums", "def": [5, 1, 0, 2, 4, 1, 0, 1, 6], "min": -100, "max": 100, "min_len": 4, "max_len": 16},
  "temperature": {"t": "num", "def": 1, "min": 0.01, "max": 10}}],
"grpo": ["GRPO: rewards of several answers to one prompt become advantages by subtracting the group mean and dividing by the spread", {
  "rewards": {"t": "nums", "def": [1, 1, 0, 0, 0, 0, 0, 0], "min": -100, "max": 100, "min_len": 2, "max_len": 12}}],
"minhash": ["MinHash: two sets of item numbers in random orders; the first items agree as often as the sets overlap (Jaccard). hashes = random orders tried", {
  "a": {"t": "nums", "def": [1, 2, 3, 4], "min": 0, "max": 99, "min_len": 1, "max_len": 8},
  "b": {"t": "nums", "def": [1, 2, 3, 5], "min": 0, "max": 99, "min_len": 1, "max_len": 8},
  "hashes": {"t": "int", "def": 100, "min": 1, "max": 1000}}],
"throw": ["Projectile: a ball thrown into the air, computed from speed in m/s and angle in degrees above the ground: path, range, highest point, time. Up to three angles are compared. height = start above the ground in m, gravity in m/s2 (moon 1.6)", {
  "speed": {"t": "num", "def": 20, "min": 0.1, "max": 10000},
  "angles": {"t": "nums", "def": [45], "min": 0, "max": 90, "min_len": 1, "max_len": 3},
  "height": {"t": "num", "def": 0, "min": 0, "max": 10000},
  "gravity": {"t": "num", "def": 9.8, "min": 0.1, "max": 300},
  "t": {"t": "num", "def": 1, "min": 0, "max": 1}}],
"refraction": ["Light ray meeting a surface: reflection, refraction (Snell) and total internal reflection. angle in degrees from the normal, n1 above and n2 below: air 1, water 1.33, glass 1.5, diamond 2.42. For a mirror n2=0", {
  "angle": {"t": "num", "def": 45, "min": 0, "max": 89},
  "n1": {"t": "num", "def": 1, "min": 1, "max": 5},
  "n2": {"t": "num", "def": 1.33, "min": 0, "max": 5}}],
"lens": ["Ray diagram of a lens or curved mirror (magnifying glass, camera, eye, make-up mirror): where the image is, real or virtual, how large. focal and distance of the object in the same unit, both positive", {
  "kind": {"t": "enum", "def": "converging_lens", "list": ["converging_lens", "diverging_lens", "concave_mirror", "convex_mirror"]},
  "focal": {"t": "num", "def": 10, "min": 0.1, "max": 10000},
  "distance": {"t": "num", "def": 30, "min": 0.1, "max": 100000}}],
"rainbow": ["White light split into colours by a raindrop (why a rainbow stands at 42 degrees) or by a glass prism, rays computed", {
  "by": {"t": "enum", "def": "raindrop", "list": ["raindrop", "prism"]}}],
"slope": ["Block on a slope (inclined plane): weight, normal force, friction, and whether it slides. mass in kg, angle in degrees, friction = coefficient", {
  "mass": {"t": "num", "def": 2, "min": 0.01, "max": 100000},
  "angle": {"t": "num", "def": 30, "min": 0, "max": 80},
  "friction": {"t": "num", "def": 0.2, "min": 0, "max": 2},
  "gravity": {"t": "num", "def": 9.8, "min": 0.1, "max": 300}}],
"forces": ["Forces on one body and their sum, drawn tip to tail (tug of war, hanging lamp, equilibrium). sizes in newtons, angles in degrees counterclockwise from right (up 90, left 180, down 270), names separated by ;", {
  "sizes": {"t": "nums", "def": [3, 4], "min": 0, "max": 1000000, "min_len": 1, "max_len": 5},
  "angles": {"t": "nums", "def": [0, 90], "min": -360, "max": 360, "min_len": 1, "max_len": 5},
  "names": {"t": "str", "def": "", "max": 80}}],
"triangle": ["Triangle from its side lengths, with its angles and area. c=0 makes the right angle between a and b (Pythagoras). squares=true draws the squares on the three sides", {
  "a": {"t": "num", "def": 3, "min": 0.01, "max": 100000},
  "b": {"t": "num", "def": 4, "min": 0.01, "max": 100000},
  "c": {"t": "num", "def": 0, "min": 0, "max": 100000},
  "squares": {"t": "bool", "def": false}}],
"graph": ["Graph of any formula of x, like formula=x^2-3x+2 or formula=2*sin(x): sin cos tan exp ln log sqrt abs relu sigmoid tanh, pi, e. second = another formula to compare. show the point at x, its tangent with the slope (h moves a second point to x+h for a secant), or the area under the curve between from and x", {
  "formula": {"t": "str", "def": "x^2", "max": 60},
  "second": {"t": "str", "def": "", "max": 60},
  "from": {"t": "num", "def": -5, "min": -1000000, "max": 1000000},
  "to": {"t": "num", "def": 5, "min": -1000000, "max": 1000000},
  "x": {"t": "num", "def": 1, "min": -1000000, "max": 1000000},
  "h": {"t": "num", "def": 0, "min": -1000000, "max": 1000000},
  "show": {"t": "enum", "def": "point", "list": ["point", "tangent", "area"]}}]
}/*END*/;

const sum = a => a.reduce((x, y) => x + y, 0), range = n => Array.from({ length: n }, (_, i) => i);
const num = v => Math.abs(v) >= 1e6 || v && Math.abs(v) < 1e-3 ? v.toExponential(2) : String(+(Math.abs(v) >= 100 ? v.toFixed(0) : v.toPrecision(3)));
const pct = v => `${+(100 * v).toFixed(1)}%`;
const calc = {}, draw = {};

/* ---- things in time: rows of bars ---- */
function shared(costs, workers, order) { // each task goes to the worker that is free first
  const free = Array(workers).fill(0);
  return order.map(i => {
    const row = free.indexOf(Math.min(...free)), start = free[row];
    free[row] += costs[i];
    return { row, start, len: costs[i], name: i + 1 };
  });
}
calc.schedule = ({ costs, workers, policy }) => {
  const all = range(costs.length), free = Array(workers).fill(0), chunk = Math.ceil(costs.length / workers);
  const bars = policy === 'queue' ? shared(costs, workers, all)
    : policy === 'biggest_first' ? shared(costs, workers, all.sort((i, j) => costs[j] - costs[i] || i - j))
    : all.map(i => { const row = policy === 'blocked' ? Math.floor(i / chunk) : i % workers, start = free[row]; free[row] += costs[i]; return { row, start, len: costs[i], name: i + 1 }; });
  const span = Math.max(...bars.map(b => b.start + b.len));
  return { bars, span, use: sum(costs) / workers / span, best: Math.max(...costs, sum(costs) / workers) };
};
draw.schedule = (d, r, p) => {
  d.head(`${p.costs.length} tasks, ${p.workers} worker${p.workers > 1 ? 's' : ''}: ${{ blocked: 'fixed blocks', interleaved: 'dealt out in turn', queue: 'next free worker takes the next task', biggest_first: 'biggest task first' }[p.policy]}`);
  d.gantt(range(p.workers).map(i => `Worker ${i + 1}`), r, p.t);
  d.foot([`done at ${num(r.span)}`, 'lmin'], [`busy ${pct(r.use)} of the time`, 'grad'], [`cannot beat ${num(r.best)}`, 'muted']);
};
calc.pipeline = ({ stages, items }) => {
  const end = stages.map(() => 0), bars = [];
  for (let i = 0; i < items; i++) stages.forEach((len, row) => {
    const start = Math.max(end[row], row ? end[row - 1] : 0);
    bars.push({ row, start, len, name: i + 1 }); end[row] = start + len;
  });
  const span = end[end.length - 1];
  return { bars, span, latency: sum(stages), slowest: Math.max(...stages), use: sum(stages) * items / stages.length / span };
};
draw.pipeline = (d, r, p) => {
  d.head(`${p.items} item${p.items > 1 ? 's' : ''} through ${p.stages.length} stages`);
  d.gantt(p.stages.map((s, i) => `Stage ${i + 1}`), r, p.t);
  d.foot([`one item takes ${num(r.latency)}`, 'lmin'], [`then one every ${num(r.slowest)}`, 'grad'], [`idle bubble ${pct(1 - r.use)}`, 'lmax']);
};
calc.threads = ({ threads, compute, stall }) => {
  const period = Math.max(compute + stall, threads * compute), span = 2 * period, ready = Array(threads).fill(0), bars = [];
  for (let t = 0; t < span;) {
    const row = ready.indexOf(Math.min(...ready)), start = Math.max(t, ready[row]);
    if (start >= span) break;
    const len = Math.min(compute, span - start), wait = Math.min(stall, span - start - len);
    bars.push({ row, start, len, name: '' });
    if (wait > 0) bars.push({ row, start: start + len, len: wait, idle: true });
    t = start + compute; ready[row] = t + stall;
  }
  return { bars, span, use: Math.min(1, threads * compute / (compute + stall)), need: Math.ceil(1 + stall / compute) };
};
draw.threads = (d, r, p) => {
  d.head(`${p.threads} thread${p.threads > 1 ? 's' : ''} on one core: ${num(p.compute)} cycles of work, then ${num(p.stall)} waiting`);
  const core = r.bars.filter(b => !b.idle).map(b => ({ ...b, row: p.threads, hue: b.row }));
  d.gantt([...range(p.threads).map(i => `Thread ${i + 1}`), 'Core'], { bars: [...r.bars.map(b => ({ ...b, hue: b.row })), ...core], span: r.span }, p.t);
  d.foot([`core busy ${pct(r.use)}`, 'grad'], ['dashed = waiting for memory', 'muted'], [`${r.need} threads fill the core`, 'lmin']);
};
calc.batching = ({ lengths, slots, mode }) => {
  let bars = [];
  if (mode === 'continuous') bars = shared(lengths, slots, range(lengths.length));
  else for (let i = 0, start = 0; i < lengths.length; i += slots) {
    const group = lengths.slice(i, i + slots), longest = Math.max(...group);
    group.forEach((len, row) => { bars.push({ row, start, len, name: i + row + 1 }); if (len < longest) bars.push({ row, start: start + len, len: longest - len, idle: true }); });
    start += longest;
  }
  const span = Math.max(...bars.map(b => b.start + b.len));
  return { bars, span, use: sum(lengths) / slots / span };
};
draw.batching = (d, r, p) => {
  d.head(p.mode === 'static' ? 'Static batching: everyone waits for the longest request' : 'Continuous batching: a finished request makes room at once');
  d.gantt(range(p.slots).map(i => `Slot ${i + 1}`), r, p.t);
  d.foot([`${p.lengths.length} requests in ${num(r.span)} steps`, 'lmin'], [`slots busy ${pct(r.use)}`, 'grad'], p.mode === 'static' ? ['dashed = finished, but waiting', 'muted'] : ['', 'muted']);
};
calc.dram = ({ rows, banks }) => { // 10 ns column access, 20 ns more to precharge and activate another row
  const open = Array(banks).fill(null), free = Array(banks).fill(0), bars = []; let bus = 0, hits = 0;
  rows.map(Math.round).forEach(r => {
    const b = r % banks, hit = open[b] === r, ready = free[b] + (hit ? 0 : 20), start = Math.max(ready, bus);
    if (hit) hits++; else bars.push({ row: b, start: free[b], len: 20, name: 'open', idle: true });
    bars.push({ row: b, start, len: 10, name: r, hue: hit ? 3 : 1 }, { row: banks, start, len: 10, name: r, hue: hit ? 3 : 1 });
    open[b] = r; bus = free[b] = start + 10;
  });
  return { bars, span: bus, hits, use: 10 * rows.length / bus };
};
draw.dram = (d, r, p) => {
  d.head(`${p.rows.length} requests, ${p.banks} bank${p.banks > 1 ? 's' : ''}`);
  d.gantt([...range(p.banks).map(i => `Bank ${i + 1}`), 'Data bus'], r, p.t, ' ns');
  d.foot([`${r.hits} hit the open row`, 'grad'], ['dashed = opening a row, 20 ns', 'muted'], [`bus busy ${pct(r.use)}`, 'lmin']);
};

/* ---- known laws ---- */
const LAWS = {
  amdahl: p => ({ title: `Amdahl: ${pct(Math.min(1, p.a))} of the work stays serial`, log: true, from: 1, to: 1024, f: [x => 1 / (p.a + (1 - p.a) / x)], names: ['speed-up'], xs: 'processors',
    limit: p.a ? 1 / p.a : null, note: p.a ? `never above ${num(1 / p.a)}×` : 'no limit' }),
  scaling: p => ({ title: `Scaling law: loss ~ data^-${num(p.a)}`, log: true, from: 1, to: 10000, f: [x => p.b + x ** -p.a], names: ['loss'], xs: 'times more data', limit: p.b || null,
    note: `10× data: reducible loss −${pct(1 - 10 ** -p.a)}` }),
  lsh: p => ({ title: `LSH: ${num(p.b)} bands of ${num(p.a)} rows`, from: 0, to: 1, f: [x => 1 - (1 - x ** p.a) ** p.b], names: ['chance of becoming a pair'], xs: 'Jaccard similarity', mark: (1 / p.b) ** (1 / p.a),
    note: `switches at similarity ${num((1 / p.b) ** (1 / p.a))}` }),
  speculative: p => { const n = x => p.a >= 1 ? x + 1 : (1 - p.a ** (x + 1)) / (1 - p.a);
    return { title: `Speculative decoding: ${pct(Math.min(1, p.a))} of draft tokens accepted`, from: 0, to: 12, f: [n, x => n(x) / (1 + p.b * x)], names: ['tokens per target pass', 'speed-up'], xs: 'draft tokens',
      note: `a draft token costs ${num(p.b)} of a target step` }; },
  wsd: p => { const up = x => Math.min(1, p.b ? x / p.b : 1);
    return { title: 'Learning rate: cosine against warmup-stable-decay', from: 0, to: 1, f: [x => x < p.b ? up(x) : (1 + Math.cos(Math.PI * (x - p.b) / (1 - p.b))) / 2, x => x < 1 - p.a ? up(x) : 1 - .9 * (x - 1 + p.a) / p.a],
      names: ['cosine', 'warmup-stable-decay'], xs: 'training progress', note: `decay only in the last ${pct(p.a)}` }; },
  batch: p => ({ title: `Critical batch size ${num(p.a)}`, log: true, from: p.a / 32, to: p.a * 32, top: 10, f: [x => 1 + p.a / x, x => 1 + x / p.a], names: ['steps (× minimum)', 'examples (× minimum)'], xs: 'batch size', mark: p.a,
    note: 'at the crossing: twice the minimum of both' }),
  chinchilla: p => { const C = 10 ** p.a, best = Math.sqrt(C / 120) / 1e9, g = x => ((x / best) ** -.3 + (best / x) ** -.3) / 2; // equal exponents: optimum at 20 tokens per parameter
    return { title: `10^${num(p.a)} FLOPs: bigger model or more data?`, log: true, from: best / 100, to: best * 100, f: [g], names: ['loss above its floor (relative)'], xs: 'billions of parameters', mark: best,
      note: `best: ${num(best)}B parameters, ${num(20 * best / 1000)}T tokens (20 each)` }; }
};
calc.law = q => {
  const p = { ...q, a: ['lsh'].includes(q.kind) ? Math.max(1, q.a) : ['wsd', 'batch'].includes(q.kind) ? Math.max(1, q.a) : q.kind === 'chinchilla' ? MT.clamp(q.a, 15, 30) : q.a, b: q.kind === 'lsh' ? Math.max(1, q.b) : q.b };
  if (['amdahl', 'wsd', 'speculative'].includes(p.kind)) { p.a = Math.min(1, p.a / 100); p.b = Math.min(p.kind === 'wsd' ? .5 : 10, p.b / 100); }
  if (p.kind === 'wsd') p.a = Math.min(1 - p.b, p.a);
  const l = LAWS[p.kind](p), x = MT.clamp(q.kind === 'wsd' ? q.x / 100 : q.x, l.from, l.to);
  return { ...l, x, y: l.f.map(f => f(x)) };
};
draw.law = (d, l) => {
  const x0 = 90, y0 = 440, w = 1100, h = 350, pts = range(241).map(i => l.log ? l.from * (l.to / l.from) ** (i / 240) : l.from + (l.to - l.from) * i / 240);
  const top = l.top || 1.08 * Math.max(...l.f.flatMap(f => pts.map(f)), l.limit || 0);
  const X = x => x0 + w * (l.log ? Math.log(x / l.from) / Math.log(l.to / l.from) : (x - l.from) / (l.to - l.from)), Y = y => y0 - h * Math.min(1.02, y / top);
  d.head(l.title);
  d.line(x0, y0, x0 + w, y0, 'muted'); d.line(x0, y0, x0, y0 - h, 'muted');
  range(5).forEach(i => { const v = l.log ? l.from * (l.to / l.from) ** (i / 4) : l.from + (l.to - l.from) * i / 4; d.text(X(v), y0 + 26, num(v), 'muted', 18); if (i) d.text(x0 - 10, Y(top * i / 4) + 6, num(top * i / 4), 'muted', 18, 'end'); });
  d.text(x0 + w, y0 + 54, l.xs, 'muted', 20, 'end');
  if (l.limit != null) d.line(x0, Y(l.limit), x0 + w, Y(l.limit), 'lmax', 2, '8 6');
  if (l.mark != null && l.mark >= l.from && l.mark <= l.to) d.line(X(l.mark), y0, X(l.mark), y0 - h, 'kappa', 2, '8 6');
  l.f.forEach((f, i) => {
    const c = ['lmin', 'grad'][i];
    d.path(pts.map((x, k) => `${k ? 'L' : 'M'}${X(x).toFixed(1)} ${Y(f(x)).toFixed(1)}`).join(''), c, 4);
    d.dot(X(l.x), Y(l.y[i]), c);
    d.text(x0 + 24 + i * 420, 74, l.names[i], c, 22, 'start');
  });
  d.foot([`at ${num(l.x)}: ${l.y.map(num).join(' and ')}`, 'lmin'], [l.note, 'kappa']);
};

calc.roof = ({ peak, bandwidth, intensity }) => ({ balance: peak / bandwidth, speed: Math.min(peak, bandwidth * intensity), use: Math.min(1, bandwidth * intensity / peak) });
draw.roof = (d, r, p) => {
  const x0 = 110, y0 = 440, w = 1070, h = 330, from = Math.min(r.balance / 64, p.intensity / 2), to = Math.max(r.balance * 64, p.intensity * 2), rate = v => v >= 1000 ? `${num(v / 1000)} T` : `${num(v)} G`;
  const X = x => x0 + w * Math.log(x / from) / Math.log(to / from), low = p.bandwidth * from, Y = v => y0 - h * Math.log(v / low) / Math.log(1.6 * p.peak / low), xr = X(r.balance), slow = p.intensity < r.balance;
  d.head('Roofline: what holds this program back?');
  d.line(x0, y0, x0 + w, y0, 'muted'); d.line(x0, y0, x0, y0 - h, 'muted');
  const tens = (a, b) => range(Math.floor(Math.log10(b)) - Math.ceil(Math.log10(a) - 1e-9) + 1).map(i => 10 ** (Math.ceil(Math.log10(a) - 1e-9) + i));  // both scales go by tens
  tens(from, to).forEach(v => { d.line(X(v), y0, X(v), y0 + 7, 'muted'); d.text(X(v), y0 + 26, num(v), 'muted', 18); });
  tens(low, 1.6 * p.peak).forEach(v => { d.line(x0 - 7, Y(v), x0, Y(v), 'muted'); d.text(x0 - 12, Y(v) + 6, rate(v), 'muted', 18, 'end'); });
  d.path(`M${x0} ${y0}L${xr} ${Y(p.peak)}`, 'lmin', 5); d.path(`M${xr} ${Y(p.peak)}L${x0 + w} ${Y(p.peak)}`, 'lmax', 5); d.line(xr, y0, xr, Y(p.peak), 'muted', 2, '8 6');
  d.text(x0 + w, Y(p.peak) - 14, `compute limit ${rate(p.peak)}op/s`, 'lmax', 22, 'end'); d.text(x0 + 14, 84, `memory limit ${rate(p.bandwidth)}B/s`, 'lmin', 22, 'start');
  d.text(xr, y0 + 54, `corner at ${num(r.balance)}`, 'muted', 20); d.text(x0 + w, y0 + 54, 'operations per byte', 'muted', 20, 'end');
  const x = X(p.intensity), y = Y(r.speed); d.line(x, y0, x, y, 'kappa', 2, '4 6'); d.dot(x, y, 'kappa'); d.text(x + (x > 1000 ? -14 : 14), y + 32, `${num(p.intensity)} per byte`, 'kappa', 22, x > 1000 ? 'end' : 'start');
  d.foot([`reaches ${rate(r.speed)}op/s`, 'kappa'], [`${pct(r.use)} of the peak`, 'grad'], [slow ? 'limited by memory' : 'limited by compute', slow ? 'lmin' : 'lmax']);
};
calc.tiles = ({ n, tile, step }) => {
  const T = Math.min(n, tile), k = Math.ceil(n / T), total = k ** 3, done = Math.min(step, total), at = Math.max(0, done - 1);
  return { T, k, total, done, i: Math.floor(at / k / k), j: Math.floor(at / k) % k, m: at % k };
};
draw.tiles = (d, r, p) => {
  const c = Math.min(40, 320 / p.n), W = c * p.n, y0 = 100, gap = (1160 - 3 * W) / 2;
  d.head(`${p.n} × ${p.n} matrices in tiles of ${r.T} × ${r.T}`);
  [['A', r.i, r.m, 'lmin'], ['B', r.m, r.j, 'kappa'], ['C', r.i, r.j, 'grad']].forEach(([name, ti, tj, hue], q) => {
    const x0 = 38 + q * (W + gap); d.text(x0 + W / 2, 86, name, hue, 26);
    range(p.n).forEach(i => range(p.n).forEach(j => { const a = Math.floor(i / r.T), b = Math.floor(j / r.T), now = r.done && a === ti && b === tj, full = q === 2 && a * r.k * r.k + b * r.k + r.k <= r.done; d.cell(x0 + j * c + 1.5, y0 + i * c + 1.5, c - 3, c - 3, '', now || full ? hue : 'muted', { bold: now, dim: !now && !full }); }));
    if (q < 2) d.text(x0 + W + gap / 2, y0 + W / 2 + 12, q ? '=' : '×', 'ink', 40);
  });
  d.text(618, y0 + W + 44, r.done ? 'coloured tiles are in fast memory now' : 'nothing loaded yet', 'muted', 22);
  d.foot([`tile product ${r.done} of ${r.total}`, 'ink'], [`each number read ${p.n}× without tiles`, 'lmax'], [`${r.k}× with tiles`, 'grad']);
};

/* ---- caches ---- */
calc.cache = ({ addresses, line, lines, ways, step }) => {
  const w = ways && ways < lines && lines % ways === 0 ? ways : lines, count = lines / w, sets = range(count).map(() => []), full = [], seen = new Set();
  const log = addresses.map(Math.round).slice(0, step).map(a => {
    const id = Math.floor(a / line), set = sets[id % count], hit = set.includes(id), known = full.includes(id);
    const kind = hit ? 'hit' : !seen.has(id) ? 'cold' : known ? 'conflict' : 'capacity';
    let out = null;
    for (const [list, room] of [[set, w], [full, lines]]) {
      if (list.includes(id)) list.splice(list.indexOf(id), 1);
      list.push(id);
      if (list.length > room) { const gone = list.shift(); if (list === set) out = gone; }
    }
    seen.add(id);
    return { a, id, kind, out };
  });
  return { log, sets, ways: w, hits: log.filter(x => x.kind === 'hit').length };
};
draw.cache = (d, r, p) => {
  const hue = { hit: 'grad', cold: 'lmin', capacity: 'lmax', conflict: 'area' }, name = id => p.line > 1 ? `${id * p.line}–${(id + 1) * p.line - 1}` : id, n = p.addresses.length, w = Math.min(100, 1180 / n), x0 = 618 - n * w / 2;
  d.head(`Cache: ${p.lines} lines of ${p.line} byte${p.line > 1 ? 's' : ''}, ${r.sets.length === 1 ? 'any line anywhere' : r.sets.length + ' sets of ' + r.ways}`);
  d.text(618, 84, 'addresses read, in order', 'muted', 20);
  p.addresses.forEach((a, i) => { const x = r.log[i]; d.cell(x0 + i * w + 3, 100, w - 6, 64, Math.round(a), x ? hue[x.kind] : 'muted', { bold: i === r.log.length - 1, dim: !x }); if (x) d.text(x0 + i * w + w / 2, 192, x.kind, hue[x.kind], 20); });
  const cw = Math.min(260, 1100 / p.lines - 12), all = p.lines * (cw + 12), last = r.log[r.log.length - 1];
  d.text(618, 262, 'in the cache now (oldest first)', 'muted', 20);
  r.sets.forEach((set, s) => range(r.ways).forEach(k => {
    const x = 618 - all / 2 + (s * r.ways + k) * (cw + 12), id = set[k];
    d.cell(x, 282, cw, 90, id == null ? 'empty' : name(id), id == null ? 'muted' : last && last.id === id ? hue[last.kind] : 'lmin', { bold: last && last.id === id, dim: id == null });
    if (r.sets.length > 1 && !k) d.text(x + (cw + 12) * r.ways / 2 - 6, 402, `set ${s}`, 'muted', 18);
  }));
  if (last) d.text(618, 446, last.kind === 'hit' ? `${last.a} is already here` : `${last.a} is fetched from memory${last.out != null ? `, throwing out ${name(last.out)}` : ''}`, hue[last.kind], 24);
  d.foot([`${r.hits} hits`, 'grad'], [`${r.log.length - r.hits} misses`, 'lmax'], [r.log.length ? `hit rate ${pct(r.hits / r.log.length)}` : '', 'lmin']);
};
calc.coherence = ({ ops, start = 0, protocol, step }) => {
  // 1W7 writes 7; in 1W2R the 2 belongs to the next operation
  const list = [...ops.toUpperCase().matchAll(/([1-4])\s*([RW])(?:=?(-?\d{1,4})(?!\d*\s*[RW]))?/g)].map(m => [+m[1] - 1, m[2], m[3]]).slice(0, 10), n = Math.max(2, ...list.map(o => o[0] + 1));
  const st = Array(n).fill('I'), val = Array(n).fill(start); let memory = start, latest = start, bus = 0;
  const log = list.slice(0, step).map(([i, op, value]) => {
    const owner = st.indexOf('M'), others = st.some((s, j) => j !== i && s !== 'I'); let act = 'hit', from = 'own copy';
    if (op === 'R' && st[i] === 'I') {
      act = 'BusRd'; from = owner >= 0 ? `P${owner + 1}, which writes back` : 'memory';
      if (owner >= 0) memory = val[owner];
      st.forEach((s, j) => { if (s === 'M' || s === 'E') st[j] = 'S'; });
      st[i] = protocol === 'mesi' && !others ? 'E' : 'S'; val[i] = memory;
    } else if (op === 'W') {
      if (st[i] === 'I' || st[i] === 'S') {
        act = 'BusRdX'; from = st[i] === 'S' ? 'own copy' : owner >= 0 ? `P${owner + 1}, which writes back` : 'memory';
        if (owner >= 0) memory = val[owner];
        st.fill('I');
      }
      st[i] = 'M'; val[i] = latest = value === undefined ? latest + 1 : +value;
    }
    if (act !== 'hit') bus++;
    return { op: `P${i + 1} ${op === 'R' ? 'reads' : 'writes ' + latest}`, i, act, from, states: st.slice(), values: st.map((s, j) => s === 'I' ? null : val[j]), memory };
  });
  return { log, n, total: list.length, bus };
};
draw.coherence = (d, r, p) => {
  const hue = { M: 'lmax', E: 'kappa', S: 'grad', I: 'muted' }, rowH = Math.min(54, 400 / Math.max(1, r.total)), cw = 100, x1 = 440, x2 = x1 + r.n * cw + 20;
  d.head(`${p.protocol.toUpperCase()}: who has a copy of X?`);
  d.text(60, 84, 'operation', 'muted', 20, 'start'); d.text(270, 84, 'bus', 'muted', 20, 'start');
  range(r.n).forEach(j => d.text(x1 + j * cw + cw / 2, 84, `P${j + 1}`, 'muted', 20)); d.text(x2 + 45, 84, 'memory', 'muted', 20); d.text(x2 + 120, 84, 'data comes from', 'muted', 20, 'start');
  r.log.forEach((o, k) => {
    const y = 98 + k * rowH, now = k === r.log.length - 1;
    d.text(60, y + rowH / 2 + 7, o.op, 'ink', 22, 'start'); d.text(270, y + rowH / 2 + 7, o.act, o.act === 'hit' ? 'grad' : 'lmax', 22, 'start');
    o.states.forEach((s, j) => d.cell(x1 + j * cw + 5, y + 3, cw - 10, rowH - 6, o.values[j] == null ? s : `${s} ${o.values[j]}`, hue[s], { bold: now, dim: s === 'I' }));
    d.text(x2 + 45, y + rowH / 2 + 7, o.memory, 'ink', 22); d.text(x2 + 120, y + rowH / 2 + 7, o.from, 'muted', 20, 'start');
  });
  d.foot([`${r.bus} bus messages`, 'lmax'], [p.protocol === 'mesi' ? 'Modified, Exclusive, Shared, Invalid' : 'Modified, Shared, Invalid', 'muted']);
};

/* ---- parallel data ---- */
calc.simd = ({ mask, cost_if, cost_else }) => {
  const m = mask.map(v => v >= .5), yes = m.filter(Boolean).length, no = m.length - yes, time = (yes ? cost_if : 0) + (no ? cost_else : 0);
  return { m, yes, no, time, use: (yes * cost_if + no * cost_else) / (m.length * time) };
};
draw.simd = (d, r, p) => {
  const n = r.m.length, w = Math.min(120, 960 / n), x0 = 210;
  d.head(`${n} lanes, one instruction at a time: ${r.yes} take the if, ${r.no} the else`);
  r.m.forEach((v, i) => { d.cell(x0 + i * w + 3, 72, w - 6, 46, n > 16 ? (v ? '1' : '0') : v ? 'if' : 'else', v ? 'lmin' : 'kappa'); });
  d.text(190, 102, 'lane wants', 'muted', 20, 'end');
  const parts = [['if part', p.cost_if, true, r.yes], ['else part', p.cost_else, false, r.no]].filter(q => q[3]), total = sum(parts.map(q => q[1])); let y = 146;
  parts.forEach(([name, cost, want], k) => {
    const h = 40 + 240 * cost / total, on = p.step > (want ? 0 : 1);
    if (on) { d.text(190, y + h / 2, name, want ? 'lmin' : 'kappa', 22, 'end'); d.text(190, y + h / 2 + 24, `${num(cost)} cycle${cost === 1 ? '' : 's'}`, 'muted', 18, 'end');
      r.m.forEach((v, i) => d.cell(x0 + i * w + 3, y, w - 6, h - 6, v === want ? (n > 16 ? '' : 'works') : n > 10 ? '' : 'idle', v === want ? (want ? 'lmin' : 'kappa') : 'muted', { dim: v !== want, dash: v !== want })); }
    y += h;
  });
  d.foot([`${num(r.time)} cycles in all`, 'lmin'], [p.step > 1 || r.yes === n && p.step ? `lanes busy ${pct(r.use)}` : '', 'grad']);
};
calc.scan = ({ values, algo, flags }) => {
  let v = values.slice(), adds = 0; const rounds = [];
  const push = (row, from, name) => { v = row; rounds.push({ row, from, name }); };
  if (algo === 'sequential') for (let i = 1; i < values.length; i++) { const row = v.slice(); row[i] += row[i - 1]; adds++; push(row, [[i - 1, i]], `add ${i}`); }
  else if (algo === 'blelloch') {
    while (v.length & (v.length - 1)) v.push(0);
    const n = v.length;
    rounds.start = v.slice();
    for (let s = 1; s < n; s *= 2) { const row = v.slice(), from = []; for (let i = 2 * s - 1; i < n; i += 2 * s) { row[i] += row[i - s]; from.push([i - s, i]); adds++; } push(row, from, 'up'); }
    push([...v.slice(0, -1), 0], [], 'last = 0');
    for (let s = n / 2; s >= 1; s /= 2) { const row = v.slice(), from = []; for (let i = 2 * s - 1; i < n; i += 2 * s) { row[i - s] = v[i]; row[i] = v[i] + v[i - s]; from.push([i, i - s], [i - s, i]); adds++; } push(row, from, 'down'); }
  } else {
    let f = values.map((_, i) => algo === 'segmented' ? (flags[i] || 0) >= .5 || !i : false);
    for (let s = 1; s < values.length; s *= 2) {
      const row = v.slice(), next = f.slice(), from = [];
      for (let i = s; i < v.length; i++) if (!f[i]) { row[i] += v[i - s]; next[i] = f[i - s]; from.push([i - s, i]); adds++; }
      f = next; push(row, from, `distance ${s}`);
    }
  }
  return { start: rounds.start || values, rounds, adds, best: values.length - 1 };
};
draw.scan = (d, r, p) => {
  const long = p.algo === 'sequential', shown = r.rounds.slice(0, p.step), n = r.start.length, w = Math.min(120, 980 / n), x0 = 200, most = long ? 6 : r.rounds.length;
  const rows = [{ row: r.start, from: [], name: 'input' }, ...(long ? shown.slice(-most) : shown)], gap = Math.min(100, 440 / (most + 1)), h = Math.min(46, gap * .58);
  d.head({ sequential: 'Prefix sum, one after the other', hillis_steele: 'Parallel prefix sum: reach twice as far each round', blelloch: 'Work-efficient scan: up the tree, down the tree (exclusive)', segmented: 'Segmented scan: sums stop at segment borders' }[p.algo]);
  rows.forEach((q, k) => {
    const y = 66 + k * gap;
    if (k && !(long && k === 1 && shown.length > most)) q.from.forEach(([a, b]) => d.arrow(x0 + a * w + w / 2, y - gap + h + 2, x0 + b * w + w / 2, y - 3, 'kappa', 2));
    d.text(186, y + h / 2 + 7, q.name, 'muted', 18, 'end');
    q.row.forEach((v, i) => { const seg = p.algo === 'segmented' ? range(i + 1).filter(j => j && p.flags[j]).length : 0, hot = q.from.some(f => f[1] === i);
      d.cell(x0 + i * w + 4, y, w - 8, h, num(v), hot ? 'kappa' : ['lmin', 'grad', 'area'][seg % 3], { size: Math.min(24, h * .62) }); });
  });
  const done = shown.length === r.rounds.length;
  d.foot([`${shown.length} of ${r.rounds.length} rounds`, 'lmin'], [done ? `${r.adds} additions (one worker needs ${r.best})` : '', 'kappa']);
};
calc.collective = ({ op, ranks: W }) => {
  const all = range(W), full = all.map(r => all.map(j => ({ v: r + j, by: r }))), sums = all.map(j => ({ v: sum(all.map(r => r + j)), by: -1 })), one = all.map(j => ({ v: j, by: j })), none = all.map(() => null);
  const only = f => all.map(r => r ? none : f), piece = all.map(r => all.map(j => j === r ? one[j] : null));
  const [before, after] = { broadcast: [only(one), all.map(() => one)], scatter: [only(one), piece], gather: [piece, only(one)], reduce: [full, only(sums)], all_gather: [piece, all.map(() => one)],
    reduce_scatter: [full, all.map(r => sums.map((s, j) => j === r ? s : null))], all_reduce: [full, all.map(() => sums)],
    all_to_all: [all.map(r => all.map(j => ({ v: `${r}→${j}`, by: r }))), all.map(r => all.map(j => ({ v: `${j}→${r}`, by: j })))] }[op];
  return { before, after };
};
draw.collective = (d, r, p) => {
  const hues = ['lmin', 'kappa', 'grad', 'area'], W = p.ranks, cw = 88;
  d.head({ broadcast: 'Broadcast: one GPU gives everyone a copy', scatter: 'Scatter: one GPU deals out the pieces', gather: 'Gather: one GPU collects the pieces', reduce: 'Reduce: the sum ends on one GPU', all_gather: 'All-gather: everyone gets every piece', reduce_scatter: 'Reduce-scatter: every GPU keeps one piece of the sum', all_reduce: 'All-reduce: everyone gets the sum', all_to_all: 'All-to-all: piece j of every GPU goes to GPU j' }[p.op]);
  [['before', r.before, 110], ['after', p.step ? r.after : null, 750]].forEach(([name, data, x0]) => {
    d.text(x0 + W * cw / 2, 84, name, 'muted', 22);
    range(W).forEach(k => { const y = 104 + k * 100; d.text(x0 - 12, y + 48, `GPU ${k}`, 'ink', 22, 'end');
      range(W).forEach(j => { const c = data && data[k][j]; d.cell(x0 + j * cw + 4, y + 8, cw - 8, 66, c ? c.v : '', c ? (c.by < 0 ? 'lmax' : hues[c.by]) : 'muted', { dim: !c, dash: !c }); }); });
  });
  if (p.step) d.arrow(530, 104 + W * 50 - 10, 650, 104 + W * 50 - 10, 'ink', 4);
  d.foot([p.step && /reduce/.test(p.op) ? 'red = added up over all GPUs' : 'colour = where the piece comes from', 'muted'], [p.op === 'all_reduce' ? '= reduce-scatter, then all-gather' : '', 'grad']);
};
calc.stencil = ({ mode, n, workers, step }) => {
  const side = Math.max(1, Math.floor(Math.sqrt(workers))), P = mode === 'tiles' ? side * side : Math.min(workers, n);
  const owner = (i, j) => mode === 'rows' ? Math.floor(i * P / n) : mode === 'interleaved' ? i % P : Math.floor(i * side / n) * side + Math.floor(j * side / n);
  if (mode === 'red_black' || mode === 'wavefront') {
    const phase = (i, j) => mode === 'red_black' ? (i + j) % 2 + 1 : i + j + 1;
    return { phase, rounds: mode === 'red_black' ? 2 : 2 * n - 1, together: range(n).flatMap(i => range(n).map(j => phase(i, j))).filter(q => q === step).length };
  }
  const need = new Set();
  range(n).forEach(i => range(n).forEach(j => [[i - 1, j], [i + 1, j], [i, j - 1], [i, j + 1]].forEach(([a, b]) => { if (a >= 0 && b >= 0 && a < n && b < n && owner(a, b) !== owner(i, j)) need.add(`${owner(i, j)}:${a},${b}`); })));
  return { owner, P, moved: need.size };
};
draw.stencil = (d, r, p) => {
  const c = Math.min(60, 440 / p.n), x0 = 330 - c * p.n / 2, y0 = 66, hues = ['lmin', 'kappa', 'grad', 'area', 'lmax'];
  d.head({ red_black: 'Red-black: neighbours never share a colour', wavefront: 'Left-to-right dependencies: only a diagonal is free', rows: 'Each worker owns a band of rows', interleaved: 'Rows dealt out in turn', tiles: 'Each worker owns a tile' }[p.mode]);
  range(p.n).forEach(i => range(p.n).forEach(j => {
    const q = r.phase && r.phase(i, j), color = r.owner ? hues[r.owner(i, j) % 5] : p.mode === 'red_black' ? (q === 1 ? 'lmax' : 'lmin') : q === p.step ? 'kappa' : q < p.step ? 'grad' : 'muted';
    d.cell(x0 + j * c + 2, y0 + i * c + 2, c - 4, c - 4, '', color, { bold: q === p.step, dim: q > p.step });
  }));
  const lines = r.owner ? [[`${p.n * p.n} cells to compute`, 'ink'], [`${r.moved} values to fetch from others`, 'lmax'], [r.moved ? `${num(p.n * p.n / r.moved)} cells per fetched value` : 'nothing to fetch', 'grad']]
    : [[`round ${Math.min(p.step, r.rounds)} of ${r.rounds}`, 'ink'], [p.step && p.step <= r.rounds ? `${r.together} cells at the same time` : '', 'kappa'], [p.mode === 'red_black' ? 'red needs only black, black only red' : 'each cell waits for the one above and left', 'muted']];
  lines.forEach(([s, col], i) => d.text(660, 190 + i * 60, s, col, 28, 'start'));
};
calc.mapreduce = ({ text }) => {
  const docs = text.split(';').map(s => s.trim().split(/\s+/).filter(Boolean)).filter(w => w.length).slice(0, 4).map(w => w.slice(0, 5)), keys = [...new Set(docs.flat())];
  return { docs, groups: keys.map(k => ({ k, from: docs.flatMap((w, i) => w.filter(q => q === k).map(() => i)) })) };
};
draw.mapreduce = (d, r, p) => {
  const hues = ['lmin', 'kappa', 'grad', 'area'], dh = 440 / Math.max(1, r.docs.length), gh = Math.min(64, 440 / Math.max(1, r.groups.length)), at = {};
  d.head('MapReduce: count the words');
  r.docs.forEach((w, i) => { const y = 62 + i * dh; d.cell(20, y + 6, 250, dh - 12, w.join(' '), hues[i], { size: 20 });
    if (p.step) w.forEach((q, k) => { const h = Math.min(44, (dh - 12) / w.length), yy = y + 6 + k * h; d.cell(340, yy, 170, h - 4, `${q}, 1`, hues[i], { size: Math.min(20, h * .6) }); (at[q] = at[q] || []).push(yy + h / 2); }); });
  r.groups.forEach((g, i) => { const y = 62 + i * gh;
    if (p.step > 1) { (at[g.k] || []).forEach(yy => d.arrow(514, yy, 646, y + gh / 2, 'muted', 1.5)); d.cell(654, y + 3, 280, gh - 6, `${g.k}: ${g.from.map(() => 1).join(' ')}`, 'lmin', { size: Math.min(22, gh * .5) }); }
    if (p.step > 2) { d.arrow(938, y + gh / 2, 1000, y + gh / 2, 'muted', 2); d.cell(1008, y + 3, 200, gh - 6, `${g.k}: ${g.from.length}`, 'grad', { bold: true, size: Math.min(24, gh * .55) }); } });
  d.foot(['documents', 'muted'], [p.step ? 'map' : '', 'ink'], [p.step > 1 ? 'shuffle by word' : '', 'lmin'], [p.step > 2 ? 'reduce' : '', 'grad']);
};
calc.race = ({ program, order, step }) => {
  const given = order.match(/[12]/g) || ['1', '2'], turns = range(80).map(i => i < 40 ? +given[i % given.length] : 1 + i % 2), pc = [0, 0], reg = [null, null], log = [], memory = program.startsWith('litmus') ? { x: 0, y: 0 } : { x: 0 }; let lock = null;
  const flag = [['x', 'y'], ['y', 'x']], relaxed = program === 'litmus_relaxed', names = { increment: ['load', 'add', 'store'], locked: ['lock', 'load', 'add', 'store', 'unlock'], cas: ['load', 'add', 'cas'], transaction: ['begin', 'load', 'add', 'commit'], litmus: ['write', 'read'], litmus_relaxed: ['read', 'write'] }[program];
  for (const who of turns) {
    const t = who - 1, op = names[pc[t]]; let say;
    if (log.length >= step) break;
    if (!op) continue;
    pc[t]++;
    if (op === 'begin') say = 'begin transaction';
    else if (op === 'commit') { if (memory.x === reg[t] - 1) { memory.x = reg[t]; say = `commit x = ${reg[t]}`; } else { say = 'conflict: roll back'; pc[t] = 0; } }
    else if (op === 'load') { reg[t] = memory.x; say = `load x = ${reg[t]}`; }
    else if (op === 'add') { reg[t]++; say = `add 1 → ${reg[t]}`; }
    else if (op === 'store') { memory.x = reg[t]; say = `store x = ${reg[t]}`; }
    else if (op === 'cas') { if (memory.x === reg[t] - 1) { memory.x = reg[t]; say = `x still ${reg[t] - 1}: x = ${reg[t]}`; } else { say = `x changed: try again`; pc[t] = 0; } }
    else if (op === 'lock') { if (lock === null || lock === t) { lock = t; say = 'take the lock'; } else { say = 'wait for the lock'; pc[t]--; } }
    else if (op === 'unlock') { lock = null; say = 'free the lock'; }
    else if (op === 'write') { memory[flag[t][0]] = 1; say = `write ${flag[t][0]} = 1`; }
    else { reg[t] = memory[flag[t][1]]; say = `read ${flag[t][1]} = ${reg[t]}`; }
    log.push({ t, say, memory: Object.entries(memory).map(q => q.join(' = ')).join(', ') });
  }
  return { log, memory, reg, done: pc.every(k => k >= names.length), relaxed };
};
draw.race = (d, r, p) => {
  const h = Math.min(50, 390 / Math.max(6, r.log.length)), lit = p.program.startsWith('litmus');
  d.head({ increment: 'Two threads run x++ on the same x', locked: 'x++ inside a lock', cas: 'x++ with compare-and-swap', transaction: 'x++ as a transaction: all or nothing', litmus: 'Write one flag, read the other: in order', litmus_relaxed: 'The same, but reads may overtake writes' }[p.program]);
  [['Thread 1', 230, 'lmin'], ['Thread 2', 620, 'kappa'], ['memory', 1010, 'ink']].forEach(([s, x, c]) => d.text(x, 82, s, c, 22));
  r.log.forEach((o, k) => { const y = 98 + k * h, bad = /again|wait|roll/.test(o.say); d.cell(o.t ? 450 : 60, y, 340, h - 6, o.say, bad ? 'lmax' : o.t ? 'kappa' : 'lmin', { bold: k === r.log.length - 1, size: Math.min(22, h * .55) }); d.text(1010, y + h / 2 + 5, o.memory, 'ink', 22); });
  d.foot(!r.done ? ['', 'ink'] : lit ? (r.reg[0] || r.reg[1] ? [`read ${r.reg[0]} and ${r.reg[1]}`, 'grad'] : ['both read 0: impossible in program order', 'lmax']) : r.memory.x === 2 ? ['x = 2: correct', 'grad'] : [`x = ${r.memory.x}, not 2: one update is lost`, 'lmax']);
};

/* ---- language models ---- */
calc.bpe = ({ text, step }) => {
  let row = [...text].map(c => /[ _]/.test(c) ? '␣' : c); const bytes = row.length, rows = [{ row, pair: null }];
  const count = r => { const m = new Map(); for (let i = 1; i < r.length; i++) { const k = r[i - 1] + '\u0000' + r[i]; m.set(k, (m.get(k) || 0) + 1); } return [...m].sort((a, b) => b[1] - a[1]); };
  for (let s = 0; s < step; s++) {
    const [best] = count(row);
    if (!best || best[1] < 2) break;
    const [a, b] = best[0].split('\u0000'), out = [];
    for (let i = 0; i < row.length; i++) if (row[i] === a && row[i + 1] === b) { out.push(a + b); i++; } else out.push(row[i]);
    row = out; rows.push({ row, pair: [a, b], times: best[1] });
  }
  return { rows, bytes, tokens: row.length, next: count(row).filter(q => q[1] > 1).slice(0, 4).map(([k, n]) => [k.replace('\u0000', ' '), n]) };
};
draw.bpe = (d, r) => {
  const shown = r.rows.slice(-5), gap = 84, hues = ['lmin', 'kappa', 'grad', 'area', 'lmax'], unit = Math.min(44, 900 / Math.max(1, r.bytes)), merged = [...new Set(r.rows.slice(1).map(q => q.pair.join('')))];
  d.head('Byte-pair encoding: merge the most frequent pair');
  shown.forEach((q, k) => {
    const y = 66 + k * gap; let x = 250;
    d.text(236, y + 32, q.pair ? `${q.pair.join(' + ')}  (${q.times}×)` : 'bytes', q.pair ? hues[merged.indexOf(q.pair.join('')) % 5] : 'muted', 20, 'end');
    q.row.forEach(tok => { const w = unit * [...tok].length, m = merged.indexOf(tok); d.cell(x + 1.5, y, w - 3, 50, tok, m < 0 ? 'muted' : hues[m % 5], { size: Math.min(24, unit * .6), bold: q.pair && tok === q.pair.join('') }); x += w; });
    d.text(x + 14, y + 32, q.row.length, 'ink', 24, 'start');
  });
  d.foot([`${r.bytes} bytes → ${r.tokens} tokens`, 'lmin'], [`${num(r.bytes / r.tokens)} bytes per token`, 'grad'], [r.next.length ? 'next: ' + r.next.map(([k, n]) => `${k} (${n})`).slice(0, 2).join(', ') : 'no pair left twice', 'muted']);
};
calc.rope = ({ m, n, theta }) => ({ q: 20 + m * theta, k: 55 + n * theta, dot: Math.cos((20 + m * theta - 55 - n * theta) * Math.PI / 180) }); // q and k point at 20 and 55 degrees before turning
draw.rope = (d, r, p) => {
  d.head(`RoPE: turn every vector by ${num(p.theta)}° per position`);
  [[330, p.m, p.n, 'here'], [906, p.m + p.shift, p.n + p.shift, `both ${num(p.shift)} positions later`]].forEach(([cx, m, n, name]) => {
    const g = calc.rope({ m, n, theta: p.theta }), cy = 268, R = 150;
    d.circle(cx, cy, R, 'muted'); d.text(cx, 84, name, 'muted', 22);
    [[g.q, 'lmin', `query at ${num(m)}`], [g.k, 'kappa', `key at ${num(n)}`]].forEach(([deg, c, s]) => { const a = deg * Math.PI / 180, x = cx + R * Math.cos(a), y = cy - R * Math.sin(a); d.arrow(cx, cy, x, y, c, 5); });
    d.text(cx - 14, cy + R + 32, `query at ${num(m)}`, 'lmin', 22, 'end'); d.text(cx + 14, cy + R + 32, `key at ${num(n)}`, 'kappa', 22, 'start');
    d.text(cx, cy + R + 64, `dot product ${num(+g.dot.toFixed(6))}`, 'grad', 24);
  });
  d.foot([`only the distance ${num(p.m - p.n)} matters`, 'grad']);
};
const FORMATS = { fp32: [8, 23], bf16: [8, 7], fp16: [5, 10], fp8_e4m3: [4, 3], fp8_e5m2: [5, 2] };
calc.float_format = ({ format, x }) => {
  const [E, M] = FORMATS[format], bias = 2 ** (E - 1) - 1, ieee = format !== 'fp8_e4m3', emax = ieee ? bias : bias + 1, tiny = 2 ** (1 - bias), max = (2 - (ieee ? 2 ** -M : 2 * 2 ** -M)) * 2 ** emax, a = Math.abs(x), sign = x < 0 ? 1 : 0;
  const even = v => { const f = Math.floor(v), r = v - f; return r > .5 || r === .5 && f % 2 ? f + 1 : f; };
  let e = 0, man = 0, stored;
  if (a) { const g = Math.max(1 - bias, Math.floor(Math.log2(a))); let q = even(a / 2 ** (g - M)), ex = g; if (q >= 2 ** (M + 1)) { q /= 2; ex++; } stored = q * 2 ** (ex - M); if (q >= 2 ** M) { e = ex + bias; man = q - 2 ** M; } else man = q; } else stored = 0;
  if (stored > max) { stored = Infinity; e = 2 ** E - 1; man = ieee ? 0 : 2 ** M - 1; }
  return { E, M, bits: [String(sign), e.toString(2).padStart(E, '0'), man.toString(2).padStart(M, '0')], stored: sign ? -stored : stored, error: a ? Math.abs(stored - a) / a : 0, max, tiny };
};
draw.float_format = (d, r, p) => {
  const n = 1 + r.E + r.M, w = Math.min(64, 1150 / n), x0 = 618 - n * w / 2, groups = [['sign', 'lmax'], [`exponent, ${r.E} bits: how big`, 'kappa'], [`mantissa, ${r.M} bits: how exact`, 'lmin']]; let x = x0;
  d.head(`${num(p.x)} stored as ${p.format.split('_')[0]} (${n} bits)`);
  r.bits.forEach((b, g) => { [...b].forEach((c, i) => d.cell(x + i * w + 2, 130, w - 4, 80, c, groups[g][1], { size: Math.min(30, w * .6) })); d.text(g ? x + b.length * w / 2 : x + w / 2, g === 0 ? 118 : 246, groups[g][0], groups[g][1], n > 20 || g !== 2 || r.M > 4 ? 20 : 18, g === 2 && r.M < 5 ? 'start' : 'middle'); x += b.length * w; });
  d.text(618, 330, `stored value: ${isFinite(r.stored) ? String(+r.stored.toPrecision(8)) : 'infinity (overflow)'}`, isFinite(r.stored) && (r.stored || !p.x) ? 'grad' : 'lmax', 34);
  d.text(618, 380, !p.x ? 'exact' : r.stored === 0 ? 'too small: it became zero' : isFinite(r.stored) ? `off by ${num(100 * r.error)}%` : 'too big for this format', 'muted', 24);
  d.foot([`largest ${num(r.max)}`, 'kappa'], [`smallest normal ${num(r.tiny)}`, 'kappa'], [`${n / 8} byte${n > 8 ? 's' : ''} per number`, 'lmin']);
};
calc.quantize = ({ values, bits }) => {
  const top = 2 ** (bits - 1) - 1, scale = Math.max(...values.map(Math.abs)) / top || 1, q = values.map(v => Math.round(v / scale)), back = q.map(v => v * scale);
  return { scale, q, back, error: Math.max(...values.map((v, i) => Math.abs(v - back[i]))), levels: 2 * top + 1 };
};
draw.quantize = (d, r, p) => {
  const n = p.values.length, w = Math.min(150, 1060 / n), x0 = 640 - n * w / 2, mid = 250, big = Math.max(...p.values.map(Math.abs)) || 1, Y = v => mid - 150 * v / big;
  d.head(`${p.bits}-bit weights: only ${r.levels} levels`);
  if (p.bits < 6) range(r.levels).forEach(i => { const v = (i - (r.levels - 1) / 2) * r.scale; d.line(x0 - 8, Y(v), x0 + n * w + 8, Y(v), 'muted', 1); });
  p.values.forEach((v, i) => { const x = x0 + i * w; d.bar(x + w * .16, mid, w * .3, Y(v), 'lmin'); d.bar(x + w * .52, mid, w * .3, Y(r.back[i]), 'kappa'); d.text(x + w / 2, 440, num(v), 'lmin', 20); d.text(x + w / 2, 468, r.q[i], 'kappa', 24); });
  d.text(x0 - 14, 440, 'exact', 'lmin', 20, 'end'); d.text(x0 - 14, 468, 'stored', 'kappa', 20, 'end');
  d.foot([`scale ${num(r.scale)}`, 'kappa'], [`largest error ${num(r.error)}`, 'lmax'], [`${num(16 / p.bits)}× smaller than 16-bit`, 'grad']);
};
calc.kv_cache = p => {
  const kv = Math.min(p.kv_heads, p.heads), tokens = p.prompt + p.generated, each = 2 * tokens * p.layers * kv * p.head_dim * 2;
  return { kv, tokens, each, bytes: each * p.batch, share: p.heads / kv, full: each * p.batch * p.heads / kv };
};
const size = b => b >= 1e12 ? `${num(b / 1e12)} TB` : b >= 1e9 ? `${num(b / 1e9)} GB` : `${num(b / 1e6)} MB`;
draw.kv_cache = (d, r, p) => {
  const total = 20, fresh = p.generated ? Math.max(1, Math.min(10, Math.round(total * p.generated / r.tokens))) : 0;
  d.head('KV cache: old keys and values are kept, not computed again');
  ['keys', 'values'].forEach((s, k) => { d.text(150, 116 + k * 70, s, 'ink', 22, 'end'); range(total + 1).forEach(i => d.cell(166 + i * 50, 88 + k * 70, 44, 50, i === total ? 'new' : '', i === total ? 'grad' : i >= total - fresh ? 'kappa' : 'lmin', { size: 18, dash: i === total })); });
  d.text(166, 250, `prompt: ${p.prompt} tokens`, 'lmin', 22, 'start'); d.text(1166, 250, `generated: ${p.generated}`, 'kappa', 22, 'end');
  const q = Math.min(p.heads, 64), g = Math.max(1, Math.round(r.kv * q / p.heads)), at = (i, n) => 168 + (i + .5) * 1000 / n;
  range(q).forEach(i => { const k = Math.floor(i * g / q); d.line(at(i, q), 324, at(k, g), 392, 'muted', 2); d.dot(at(i, q), 316, 'lmin', Math.min(8, 380 / q)); });
  range(g).forEach(i => d.cell(at(i, g) - Math.min(40, 440 / g), 392, Math.min(80, 880 / g), 34, 'K V', 'kappa', { size: Math.min(18, 360 / g) }));
  d.text(150, 322, `${p.heads} query heads`, 'lmin', 18, 'end'); d.text(150, 416, `${r.kv} KV heads`, 'kappa', 18, 'end');
  d.foot([`${size(r.each)} per sequence`, 'lmin'], [`× ${p.batch} = ${size(r.bytes)}`, 'lmax'], [r.share > 1 ? `${num(r.share)}× smaller than full heads` : '', 'grad']);
};
calc.moe = ({ tokens, experts, k, skew }) => {
  const route = range(tokens).map(t => { const s = range(experts).map(e => { const h = Math.sin((t + 1) * 12.9898 + (e + 1) * 78.233) * 43758.5453; return (h - Math.floor(h)) * 2 + (e === 1 ? skew : 0); }), z = sum(s.map(Math.exp));
    return s.map((v, e) => ({ e, p: Math.exp(v) / z })).sort((a, b) => b.p - a.p).slice(0, Math.min(k, experts)); });
  const load = range(experts).map(e => route.flat().filter(q => q.e === e).length);
  return { route, load, worst: Math.max(...load) / (tokens * Math.min(k, experts) / experts) };
};
draw.moe = (d, r, p) => {
  const X = (i, n) => 60 + (i + .5) * 1116 / n, even = sum(r.load) / p.experts, ew = Math.min(180, 1040 / p.experts), hues = ['lmin', 'kappa', 'grad', 'area', 'lmax'];
  d.head(`Mixture of experts: each token visits ${Math.min(p.k, p.experts)} of ${p.experts}`);
  r.route.forEach((list, t) => { list.forEach(q => d.line(X(t, p.tokens), 112, X(q.e, p.experts), 262, hues[q.e % 5], 1.5 + 5 * q.p)); d.cell(X(t, p.tokens) - 36, 66, 72, 46, `t${t + 1}`, 'ink'); });
  r.load.forEach((n, e) => { const x = X(e, p.experts); d.cell(x - ew / 2, 262, ew, 56, `Expert ${e + 1}`, hues[e % 5], { dim: !n, size: Math.min(22, ew / 6) }); d.bar(x - ew / 4, 440, ew / 2, 440 - 96 * n / Math.max(1, ...r.load), hues[e % 5]); d.text(x, 470, `${n} token${n === 1 ? '' : 's'}`, 'muted', 20); });
  d.foot([`fair share: ${num(even)} each`, 'muted'], [`busiest expert: ${num(r.worst)}× the fair share`, r.worst > 2 ? 'lmax' : 'grad']);
};
// A token the big model likes more is never rejected, so the rejected one gets a lower target.
calc.speculative = ({ draft, target: q, reject, step }) => {
  const target = draft.map((p, i) => i + 1 === reject && !(q[i] < p) ? p / 4 : q[i] || p), log = []; let kept = 0, stopped = false;
  for (let i = 0; i < Math.min(draft.length, step) && !stopped; i++) { const ratio = Math.min(1, target[i] / draft[i]), u = i + 1 === reject ? (1 + ratio) / 2 : ratio * [.3, .75, .5, .15][i % 4], ok = u < ratio; log.push({ ratio, u, ok }); if (ok) kept++; else stopped = true; }
  const over = stopped || kept === draft.length;
  return { log, target, kept, over, tokens: over ? kept + 1 : kept };
};
draw.speculative = (d, r, p) => {
  const n = p.draft.length, w = Math.min(230, 1040 / n), x0 = 690 - n * w / 2;
  d.head('Speculative decoding: a small model guesses, the big one checks');
  ['draft p', 'target q', 'keep if below', 'random draw'].forEach((s, k) => d.text(x0 - 16, [108, 178, 262, 322][k], s, ['kappa', 'lmin', 'ink', 'muted'][k], 20, 'end'));
  p.draft.forEach((q, i) => { const x = x0 + i * w, o = r.log[i], mid = x + w / 2; d.cell(x + 6, 78, w - 12, 48, num(q), 'kappa'); d.cell(x + 6, 148, w - 12, 48, num(r.target[i]), 'lmin');
    if (o) { d.text(mid, 262, num(o.ratio), 'ink', 26); d.text(mid, 322, num(o.u), 'muted', 24); d.cell(x + 6, 350, w - 12, 60, o.ok ? 'keep' : 'reject', o.ok ? 'grad' : 'lmax', { bold: true }); } else if (r.over) d.cell(x + 6, 350, w - 12, 60, 'thrown away', 'muted', { dim: true, dash: true, size: 18 }); });
  d.foot([r.over ? `${r.kept} kept + 1 from the big model = ${r.tokens} token${r.tokens > 1 ? 's' : ''} from one pass` : `${r.kept} kept so far`, 'grad']);
};
calc.zero_memory = ({ params_b: b, gpus: n }) => [[2, 2, 12], [2, 2, 12 / n], [2, 2 / n, 12 / n], [2 / n, 2 / n, 12 / n]].map(v => ({ parts: v.map(x => x * b), gb: sum(v) * b }));
draw.zero_memory = (d, r, p) => {
  const top = Math.max(r[0].gb, 1e-9), y0 = 410, h = 300, names = ['Plain copies', 'ZeRO-1', 'ZeRO-2', 'ZeRO-3 / FSDP'], hues = ['lmin', 'grad', 'kappa'];
  d.head(`${num(p.params_b)}B parameters on ${p.gpus} GPUs: memory on each GPU`);
  ['parameters', 'gradients', 'optimiser (Adam)'].forEach((s, i) => d.text(1180, 84 + i * 28, s, hues[i], 20, 'end'));
  r.forEach((q, i) => { let y = y0; const x = 170 + i * 260, on = i === p.stage; q.parts.forEach((v, k) => { const hh = h * v / top; d.bar(x, y, 150, y - hh, hues[k], on ? 1 : .45); y -= hh; }); d.text(x + 75, y - 12, `${num(q.gb)} GB`, on ? 'ink' : 'muted', on ? 28 : 22); d.text(x + 75, y0 + 32, names[i], on ? 'ink' : 'muted', 22); });
  if (p.gpu_gb < top * 1.05) { const y = y0 - h * p.gpu_gb / top; d.line(130, y, 1130, y, 'lmax', 2, '8 6'); d.text(1136, y + 6, `${num(p.gpu_gb)} GB`, 'lmax', 20, 'start'); }
  d.foot(['16 bytes per parameter in all', 'muted'], [r[p.stage].gb > p.gpu_gb ? 'does not fit on one GPU' : 'fits, before activations', r[p.stage].gb > p.gpu_gb ? 'lmax' : 'grad']);
};
calc.contrastive = ({ sim, temperature }) => {
  const n = Math.floor(Math.sqrt(sim.length)), S = range(n).map(i => range(n).map(j => sim[i * n + j] / temperature)), soft = v => { const m = Math.max(...v), e = v.map(x => Math.exp(x - m)), z = sum(e); return e.map(x => x / z); };
  const rows = S.map(soft), cols = range(n).map(j => soft(S.map(r => r[j]))), loss = q => -sum(range(n).map(i => Math.log(q[i][i]))) / n;
  return { n, rows, image: loss(rows), text: loss(cols), loss: (loss(rows) + loss(cols)) / 2 };
};
draw.contrastive = (d, r, p) => {
  const c = Math.min(110, 400 / r.n);
  d.head('CLIP: every image must find its own caption');
  [[180, (i, j) => num(p.sim[i * r.n + j]), 'similarity'], [760, (i, j) => pct(r.rows[i][j]), 'chance per image (softmax of the row)']].forEach(([x0, f, name], k) => {
    d.text(x0 + r.n * c / 2, 78, name, 'muted', 20);
    range(r.n).forEach(i => { d.text(x0 - 12, 92 + i * c + c / 2 + 7, `image ${i + 1}`, 'ink', 20, 'end'); range(r.n).forEach(j => d.cell(x0 + j * c + 3, 92 + i * c + 3, c - 6, c - 6, f(i, j), i === j ? 'grad' : 'lmin', { fill: k ? .1 + .7 * r.rows[i][j] : .2, bold: i === j, size: Math.min(24, c * .24) })); });
  });
  d.foot([`images: ${num(r.image)}`, 'lmin'], [`captions: ${num(r.text)}`, 'lmin'], [`loss = average = ${num(r.loss)}`, 'grad']);
};
calc.grpo = ({ rewards }) => {
  const mean = sum(rewards) / rewards.length, sd = Math.sqrt(sum(rewards.map(r => (r - mean) ** 2)) / rewards.length);
  return { mean, sd, adv: rewards.map(r => sd ? (r - mean) / sd : 0) };
};
draw.grpo = (d, r, p) => {
  const n = p.rewards.length, w = Math.min(130, 1040 / n), x0 = 670 - n * w / 2, big = Math.max(1, ...r.adv.map(Math.abs));
  d.head(`GRPO: ${n} answers to one question, compared with each other`);
  d.text(x0 - 16, 106, 'reward', 'lmin', 22, 'end'); d.text(x0 - 16, 296, 'advantage', 'ink', 22, 'end'); d.line(x0, 290, x0 + n * w, 290, 'muted');
  p.rewards.forEach((v, i) => { const x = x0 + i * w, a = r.adv[i], y = 290 - 120 * a / big; d.cell(x + 6, 76, w - 12, 46, num(v), 'lmin'); if (a) d.bar(x + w * .25, 290, w * .5, y, a > 0 ? 'grad' : 'lmax'); d.text(x + w / 2, a >= 0 ? y - 10 : y + 26, a.toFixed(2), a > 0 ? 'grad' : a ? 'lmax' : 'muted', 22); });
  d.foot([`mean ${num(r.mean)}`, 'muted'], [`spread ${num(r.sd)}`, 'muted'], [r.sd ? 'up = more likely, down = less likely' : 'all the same: nothing to learn', r.sd ? 'grad' : 'lmax']);
};
calc.minhash = ({ a, b, hashes }) => {
  const A = new Set(a.map(Math.round)), B = new Set(b.map(Math.round)), all = [...new Set([...A, ...B])], both = all.filter(v => A.has(v) && B.has(v));
  let seed = 7; const rand = () => (seed = (seed * 48271) % 2147483647) / 2147483647, orders = range(hashes).map(() => all.map(v => [rand(), v]).sort((x, y) => x[0] - y[0]).map(q => q[1]));
  return { A, B, all, jaccard: both.length / all.length, orders, match: orders.filter(o => A.has(o[0]) && B.has(o[0])).length / hashes };
};
draw.minhash = (d, r, p) => {
  const w = Math.min(100, 900 / r.all.length), x0 = 190, hue = v => r.A.has(v) && r.B.has(v) ? 'grad' : r.A.has(v) ? 'lmin' : 'kappa';
  d.head('MinHash: shuffle all items, look at the first one');
  d.text(190, 82, 'in both sets', 'grad', 20, 'start'); d.text(360, 82, 'only in A', 'lmin', 20, 'start'); d.text(490, 82, 'only in B', 'kappa', 20, 'start');
  r.orders.slice(0, 5).forEach((o, k) => { const y = 98 + k * 72; d.text(176, y + 36, `hash ${k + 1}`, 'muted', 20, 'end'); o.forEach((v, i) => d.cell(x0 + i * w + 3, y, w - 6, 54, v, hue(v), { bold: !i, dim: !!i })); d.text(x0 + o.length * w + 16, y + 36, hue(o[0]) === 'grad' ? 'match' : 'no match', hue(o[0]) === 'grad' ? 'grad' : 'lmax', 22, 'start'); });
  d.foot([`overlap (Jaccard) ${num(r.jaccard)}`, 'grad'], [`${p.hashes} shuffle${p.hashes > 1 ? 's' : ''}: ${pct(r.match)} match`, 'lmin']);
};

/* ---- geometry and physics: the model names the situation, the angles and lengths are worked out here ---- */
const RAD = Math.PI / 180, deg = v => `${+v.toFixed(1)}°`, three = ['lmin', 'kappa', 'grad'];
// An angle between two directions (degrees, counterclockwise from right) with its size written beside the arc.
function corner(d, x, y, r, from, to, s, c, far = 26) {
  const at = a => [x + r * Math.cos(a * RAD), y - r * Math.sin(a * RAD)], mid = (from + to) / 2, [x1, y1] = at(from), [x2, y2] = at(to);
  d.path(`M${x1} ${y1}A${r} ${r} 0 0 ${to > from ? 0 : 1} ${x2} ${y2}`, c, 3);
  if (s) d.text(x + (r + far) * Math.cos(mid * RAD), y - (r + far) * Math.sin(mid * RAD) + 7, s, c, 22);
}
calc.throw = ({ speed, angles, height, gravity }) => angles.map(angle => {
  const vx = speed * Math.cos(angle * RAD), vy = speed * Math.sin(angle * RAD), time = (vy + Math.sqrt(vy * vy + 2 * gravity * height)) / gravity;
  return { angle, vx, vy, time, range: angle === 90 ? 0 : vx * time, top: height + vy * vy / 2 / gravity, peak: vy / gravity };
});
draw.throw = (d, r, p) => {
  const far = Math.max(...r.map(q => q.range)), top = Math.max(...r.map(q => q.top)), k = Math.min(1030 / (far || 1e-9), 370 / (top || 1e-9)), y0 = 470, x0 = Math.max(90, 618 - far * k / 2), now = p.t * Math.max(...r.map(q => q.time)), one = r.length === 1;
  d.head(`Thrown at ${num(p.speed)} m/s${one ? `, ${deg(r[0].angle)} above the ground` : ''}`);
  d.line(40, y0, 1196, y0, 'muted', 3);
  if (p.height) d.line(x0, y0, x0, y0 - p.height * k, 'muted', 4);
  r.forEach((q, i) => {
    const X = t => x0 + q.vx * t * k, Y = t => y0 - (p.height + q.vy * t - p.gravity * t * t / 2) * k, end = Math.min(now, q.time), c = three[i];
    d.path(range(61).map(j => `${j ? 'L' : 'M'}${X(end * j / 60).toFixed(1)} ${Y(end * j / 60).toFixed(1)}`).join(''), c, 4);
    d.dot(X(end), Y(end), c, 11);
    if (!one) { d.text(1190, 84 + i * 30, `${deg(q.angle)}: ${num(q.range)} m`, c, 22, 'end'); return; }
    if (q.angle > 8 && q.angle < 90) corner(d, x0, y0 - p.height * k, 46, 0, q.angle, '', 'kappa');
    if (end < q.time) { d.arrow(X(end), Y(end), X(end) + 80 * q.vx / p.speed, Y(end), 'grad'); d.arrow(X(end), Y(end), X(end), Y(end) - 80 * (q.vy - p.gravity * end) / p.speed, 'lmax'); }
    else if (q.angle) { d.line(X(q.peak), Y(q.peak), X(q.peak), y0, 'muted', 2, '8 6'); d.text(X(q.peak) + 12, (Y(q.peak) + y0) / 2 + 8, `${num(q.top)} m`, 'lmax', 22, 'start'); }
    if (end === q.time && q.range) d.text(x0 + q.range * k / 2, y0 + 32, `${num(q.range)} m`, 'grad', 24);
  });
  if (one) d.foot([`in the air ${num(r[0].time)} s`, 'lmin'], [`sideways always ${num(r[0].vx)} m/s`, 'grad'], [`up at first ${num(r[0].vy)} m/s`, 'lmax']);
  else { const best = r.reduce((x, y) => y.range > x.range ? y : x); d.foot([`${deg(best.angle)} flies furthest`, three[r.indexOf(best)]]); }
};
calc.refraction = ({ angle, n1, n2 }) => { const s = n2 === n1 ? Math.sin(angle * RAD) : n2 >= 1 ? n1 * Math.sin(angle * RAD) / n2 : 2; return { out: n2 === n1 ? angle : s <= 1 ? Math.asin(s) / RAD : null, limit: n2 >= 1 && n1 > n2 ? Math.asin(n2 / n1) / RAD : null, mirror: n2 < 1 }; };
draw.refraction = (d, r, p) => {
  const x0 = 618, y0 = 285, name = n => `${{ 1: 'air', 1.33: 'water', 1.5: 'glass', 2.42: 'diamond' }[n] || 'material'}, n = ${num(n)}`, ray = (a, up, c, w, into) => {
    const L = Math.min(205 / Math.cos(a * RAD), 520 / Math.max(.01, Math.sin(a * RAD))), x = x0 + (into ? -1 : 1) * L * Math.sin(a * RAD), y = y0 - up * L * Math.cos(a * RAD);
    if (into) { d.line(x, y, x0, y0, c, w); d.arrow(x, y, (x + x0) / 2, (y + y0) / 2, c, w); } else d.arrow(x0, y0, x, y, c, w);
  };
  d.head(r.mirror ? 'Reflection: the ray leaves at the same angle' : r.out == null ? 'Total internal reflection: no light gets out' : r.out < p.angle ? 'The ray bends towards the normal' : r.out > p.angle ? 'The ray bends away from the normal' : 'The ray goes straight on');
  const glass = n => ({ fill: Math.min(.5, .25 * (n - 1) + .1) });
  if (r.mirror || p.n2 > 1) d.cell(60, y0, 1116, 215, '', 'lmin', r.mirror ? { fill: .5 } : glass(p.n2)); if (p.n1 > 1) d.cell(60, 70, 1116, 215, '', 'lmin', glass(p.n1));
  d.line(x0, 70, x0, r.mirror ? y0 : 500, 'muted', 2, '8 6');
  d.text(84, 104, name(p.n1), 'ink', 22, 'start'); d.text(84, 480, r.mirror ? 'mirror' : name(p.n2), 'ink', 22, 'start');
  const total = r.out == null; ray(p.angle, 1, 'kappa', 5, true); if (p.n1 !== p.n2) ray(p.angle, 1, total ? 'lmax' : 'muted', total ? 5 : 2);
  if (p.angle > 4) { corner(d, x0, y0, 80, 90, 90 + p.angle, deg(p.angle), 'kappa', 34); if (total) corner(d, x0, y0, 80, 90, 90 - p.angle, deg(p.angle), 'lmax', 34); }
  if (!total) { ray(r.out, -1, 'grad', 5); if (r.out > 4) corner(d, x0, y0, 80, 270, 270 + r.out, deg(r.out), 'grad', 34); }
  d.foot([`in at ${deg(p.angle)}`, 'kappa'], [total ? `back at ${deg(p.angle)}` : `on at ${deg(r.out)}`, total ? 'lmax' : 'grad'], [r.limit == null ? '' : `nothing gets out above ${deg(r.limit)}`, 'lmin']);
};
calc.lens = ({ kind, focal, distance }) => { const f = ['converging_lens', 'concave_mirror'].includes(kind) ? focal : -focal, flat = Math.abs(1 / f - 1 / distance) < 1e-6 / focal, image = flat ? Infinity : 1 / (1 / f - 1 / distance); return { f, image, size: flat ? Infinity : Math.abs(image / distance) }; };
// u is the way behind the lens (or back from the mirror); both rays meet at u = image, before the lens when it is negative.
draw.lens = (d, r, p) => {
  const mirror = /mirror/.test(p.kind), side = mirror ? -1 : 1, F = Math.abs(r.f), shown = Math.abs(r.image) <= 4 * Math.max(F, p.distance), im = shown ? r.image : 0, real = r.image > 0;
  const ends = [-p.distance, side * im, -1.15 * F, mirror ? .2 * p.distance : 1.15 * F, mirror ? side * r.f : 0], left = -Math.min(...ends), right = Math.max(...ends), k = 1060 / (left + right), x0 = 88 + left * k, y0 = 290, H = Math.max(14, 150 / Math.max(1, shown ? r.size : 1));
  d.head({ converging_lens: 'Converging lens', diverging_lens: 'Diverging lens', concave_mirror: 'Concave mirror', convex_mirror: 'Convex mirror' }[p.kind] + (F < 1e4 ? `, focal length ${num(F)}` : ''));
  d.line(40, y0, 1196, y0, 'muted');
  const bend = p.kind === 'converging_lens' ? [22, -22] : p.kind === 'diverging_lens' ? [-14, 14] : [0]; // lens: two bulging or hollow sides; mirror: one curved line
  if (mirror) d.path(`M${x0 - Math.sign(r.f) * 26} ${y0 - 200}Q${x0 + Math.sign(r.f) * 26} ${y0} ${x0 - Math.sign(r.f) * 26} ${y0 + 200}`, 'lmin', 6);
  else { const o = bend[0] < 0 ? 18 : 0; bend.forEach((b, i) => d.path(`M${x0 + (i ? -o : o)} ${y0 - 200}Q${x0 + (i ? -o : o) + 2 * b} ${y0} ${x0 + (i ? -o : o)} ${y0 + 200}`, 'lmin', 4)); if (o) for (const q of [-200, 200]) d.line(x0 - o, y0 + q, x0 + o, y0 + q, 'lmin', 4); }
  for (const x of mirror ? [side * r.f] : [-F, F]) { d.dot(x0 + x * k, y0, 'muted', 6); d.text(x0 + x * k, y0 + 28, 'F', 'muted', 22); }
  const ox = x0 - p.distance * k, rays = [[H, u => H * (1 - u / r.f), 'kappa'], [0, u => -H * u / p.distance, 'grad']];
  for (const [hit, y, c] of rays) {
    d.line(ox, y0 - H, x0, y0 - hit, c, 3);
    let u = Math.max(real && shown ? 1.25 * r.image : 0, F); const edge = side > 0 ? (1200 - x0) / k : (x0 - 36) / k; u = Math.min(u, edge); while (Math.abs(y(u)) > 215) u *= .97;
    d.arrow(x0, y0 - hit, x0 + side * u * k, y0 - y(u), c, 3);
    if (!real && shown) d.line(x0, y0 - hit, x0 + side * r.image * k, y0 - y(r.image), c, 2, '7 6');
  }
  d.arrow(ox, y0, ox, y0 - H, 'ink', 6); d.text(ox, y0 - H - 14, 'object', 'ink', 22);
  if (shown) { const ix = x0 + side * r.image * k, h = H * r.size; d.arrow(ix, y0, ix, y0 + (real ? h : -h), 'lmax', 6); d.text(ix, real ? y0 + Math.max(h, 30) + 40 : y0 + 58, 'image', 'lmax', 22); }
  d.foot(...(r.image === Infinity ? [['rays leave parallel: no image', 'lmax']] : [[`image at ${num(Math.abs(r.image))}`, 'lmax'], [`${num(r.size)}× as large, ${real ? 'upside down' : 'upright'}`, 'lmax'], [real ? 'real: rays meet there' : 'virtual: only seems to be there', 'muted']]));
};
// One ray through round or flat glass: [point, direction, normal, from n, to n] -> new direction, null when it cannot get out.
function bent([dx, dy], [nx, ny], n) { const c = -(dx * nx + dy * ny), q = 1 - n * n * (1 - c * c); return q < 0 ? null : [n * dx + (n * c - Math.sqrt(q)) * nx, n * dy + (n * c - Math.sqrt(q)) * ny]; }
const COLOURS = [['lmax', 1.331], ['kappa', 1.333], ['grad', 1.3355], ['lmin', 1.339], ['area', 1.343]];
function drop(n, b) { // unit circle, light from the left, b = height at which it enters
  const p1 = [-Math.sqrt(1 - b * b), b], on = (p, v) => { const t = -2 * (p[0] * v[0] + p[1] * v[1]); return [p[0] + t * v[0], p[1] + t * v[1]]; };
  const v1 = bent([1, 0], p1, 1 / n), p2 = on(p1, v1), q = v1[0] * p2[0] + v1[1] * p2[1], v2 = [v1[0] - 2 * q * p2[0], v1[1] - 2 * q * p2[1]], p3 = on(p2, v2), v3 = bent(v2, [-p3[0], -p3[1]], n);
  return { points: [p1, p2, p3], out: v3, angle: Math.atan2(Math.abs(v3[1]), -v3[0]) / RAD };
}
function prism(n) { // equal sides of length 2, light meets the left side so that yellow passes level
  const s3 = Math.sqrt(3), N1 = [-s3 / 2, .5], N2 = [s3 / 2, .5], p1 = [-.5, s3 / 2], a = Math.asin(1.52 / 2) / RAD - 30, v = [Math.cos(a * RAD), Math.sin(a * RAD)], v1 = bent(v, N1, 1 / n);
  const t = (s3 * (1 - p1[0]) - p1[1]) / (v1[1] + s3 * v1[0]), p2 = [p1[0] + t * v1[0], p1[1] + t * v1[1]], v2 = bent(v1, [-N2[0], -N2[1]], n);
  return { from: v, points: [p1, p2], out: v2, angle: a - Math.atan2(v2[1], v2[0]) / RAD };
}
calc.rainbow = ({ by }) => by === 'prism' ? COLOURS.map(([c], i) => ({ c, ...prism(1.512 + i * .005), seen: prism(1.47 + i * .025) }))
  : COLOURS.map(([c, n]) => { const b = Math.sqrt((4 - n * n) / 3), wide = 1.336 + (n - 1.336) * 4; return { c, ...drop(n, b), seen: drop(wide, .86) }; }); // b: where most light of this colour gathers
draw.rainbow = (d, r, p) => {
  const glass = p.by === 'prism', k = glass ? 190 : 140, x0 = glass ? 600 : 860, y0 = glass ? 450 : 210, at = q => [x0 + q[0] * k, y0 - q[1] * k], ps = r[0].seen.points[0], [sx, sy] = at(ps);
  d.head(glass ? 'A prism bends violet more than red' : 'Inside one raindrop: bend, reflect, bend again');
  if (glass) d.path(`M${x0 - k} ${y0}L${x0 + k} ${y0}L${x0} ${y0 - k * Math.sqrt(3)}Z`, 'muted', 4); else d.circle(x0, y0, k, 'lmin');
  const v = glass ? r[0].seen.from : [1, 0], L = glass ? 420 : 640; d.line(sx - v[0] * L, sy + v[1] * L, sx, sy, 'ink', 5); d.text(glass ? 200 : 120, glass ? 290 : sy - 14, 'white light', 'ink', 22, 'start');
  r.forEach(q => { const pts = q.seen.points.map(at), [x, y] = pts[pts.length - 1], t = Math.min(480, (y - 505) / (q.seen.out[1] || -1e-9) > 0 ? (505 - y) / -q.seen.out[1] : 480);
    pts.slice(1).forEach((a, i) => d.line(...pts[i], ...a, q.c, 2.5)); d.line(x, y, x + q.seen.out[0] * t, y - q.seen.out[1] * t, q.c, 4); });
  const red = r[0], violet = r[4];
  d.foot([`red turns off at ${deg(red.angle)}`, 'lmax'], [`violet at ${deg(violet.angle)}`, 'area'], ['colours drawn wider apart', 'muted']);
};
calc.slope = ({ mass, angle, friction, gravity }) => { const weight = mass * gravity, along = weight * Math.sin(angle * RAD), normal = weight * Math.cos(angle * RAD), most = friction * normal, slides = along > most + 1e-9; return { weight, along, normal, rub: slides ? most : along, slides, acc: slides ? (along - most) / mass : 0 }; };
draw.slope = (d, r, p) => {
  const a = p.angle * RAD, c = Math.cos(a), s = Math.sin(a), run = Math.min(760, 290 / Math.max(.01, Math.tan(a))), x0 = 618 - run / 2, y0 = 430, h = run * Math.tan(a), mx = x0 + run / 2, my = y0 - h / 2, bx = mx - s * 34, by = my - c * 34, k = 125 / r.weight;
  const force = (fx, fy, name, v, hue, dash) => { const L = v * k; if (L < 4) return; const x = bx + fx * L, y = by + fy * L; if (dash) d.line(bx, by, x, y, hue, 3, '8 6'); else d.arrow(bx, by, x, y, hue, 5); const side = Math.abs(fx) < .02 ? 1 : Math.sign(fx); d.text(x + side * 12, y + (fy > .3 ? 22 : -10), `${name} ${num(v)} N`, hue, 22, side > 0 ? 'start' : 'end'); };
  d.head(`${num(p.mass)} kg on a slope of ${deg(p.angle)}`);
  d.path(`M${x0} ${y0}L${x0 + run} ${y0}L${x0 + run} ${y0 - h}Z`, 'muted', 4); if (p.angle > 4) corner(d, x0, y0, 90, 0, p.angle, deg(p.angle), 'kappa', 40);
  const q = (u, v) => `${mx + u * c - v * s} ${my - u * s - v * c}`; d.path(`M${q(-48, 2)}L${q(48, 2)}L${q(48, 66)}L${q(-48, 66)}Z`, 'ink', 4);
  force(0, 1, 'weight', r.weight, 'lmax'); force(-s, -c, 'normal', r.normal, 'lmin'); force(c, -s, 'friction', r.rub, 'kappa'); force(-c, s, 'pull', r.along, 'grad', true);
  d.foot([`pull down the slope ${num(r.along)} N`, 'grad'], [`friction ${num(r.rub)} N`, 'kappa'], [r.slides ? `slides, faster by ${num(r.acc)} m/s²` : 'stays where it is', r.slides ? 'lmax' : 'lmin']);
};
calc.forces = ({ sizes, angles, names }) => { const list = sizes.slice(0, angles.length).map((v, i) => ({ v, a: angles[i], x: v * Math.cos(angles[i] * RAD), y: v * Math.sin(angles[i] * RAD), name: (names.split(/[;,]/)[i] || '').trim() })), x = sum(list.map(q => q.x)), y = sum(list.map(q => q.y)), size = Math.hypot(x, y), rest = size < 1e-2 * Math.max(...sizes, 1e-9); return { list, x, y, size: rest ? 0 : size, angle: rest ? 0 : (Math.atan2(y, x) / RAD + 360) % 360 }; };
draw.forces = (d, r) => {
  const hues = ['lmin', 'kappa', 'grad', 'area', 'muted'], big = Math.max(...r.list.map(q => q.v), 1e-9), k = 150 / big, x0 = 300, y0 = 285;
  d.head('Forces on one body, and what is left of them');
  r.list.forEach((q, i) => { if (!q.v) return; const L = q.v * k, ux = q.x / q.v, uy = q.y / q.v, same = r.list.slice(0, i).filter(o => o.v && o.x / o.v * ux + o.y / o.v * uy > .99).length, x = x0 - uy * same * 44, y = y0 + Math.abs(ux) * same * 44, name = `${q.name ? q.name + ' ' : ''}${num(q.v)} N`;
    d.arrow(x, y, x + ux * L, y - uy * L, hues[i], 5);
    if (Math.abs(ux) > .9) d.text(x + ux * Math.max(L / 2 + 20, 90), y - uy * L / 2 - 16, name, hues[i], Math.min(22, 330 / name.length)); else d.text(x + ux * (L + 18), y - uy * (L + 26) + 7, name, hues[i], 22, ux > .3 ? 'start' : ux < -.3 ? 'end' : 'middle'); });
  d.dot(x0, y0, 'ink', 12); d.text(300, 512, 'all pull at once', 'muted', 20); d.text(920, 512, 'one after the other', 'muted', 20);
  const pts = [[0, 0]]; r.list.forEach(q => { const e = pts[pts.length - 1]; pts.push([e[0] + q.x, e[1] + q.y]); });
  const xs = pts.map(q => q[0]), ys = pts.map(q => q[1]), w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys), m = Math.min(460 / (w || 1e-9), 370 / (h || 1e-9), 1.6 * k), X = v => 920 + (v - (Math.max(...xs) + Math.min(...xs)) / 2) * m, Y = v => 285 - (v - (Math.max(...ys) + Math.min(...ys)) / 2) * m;
  r.list.forEach((q, i) => { if (q.v) d.arrow(X(pts[i][0]), Y(pts[i][1]), X(pts[i + 1][0]), Y(pts[i + 1][1]), hues[i], 4); });
  if (r.size) d.arrow(X(0), Y(0), X(r.x), Y(r.y), 'lmax', 7);
  d.foot(r.size ? [`together ${num(r.size)} N at ${deg(r.angle)}`, 'lmax'] : ['together 0 N: the body keeps its motion', 'grad']);
};
calc.triangle = ({ a, b, c }) => {
  const right = !c || Math.abs(c * c - a * a - b * b) < 1e-3 * c * c; c = c || Math.hypot(a, b);
  const angle = (x, y, z) => Math.acos(MT.clamp((y * y + z * z - x * x) / 2 / y / z, -1, 1)) / RAD, C = right ? 90 : angle(c, a, b);
  return { a, b, c, right, ok: a + b > c * (1 + 1e-9) && a + c > b && b + c > a, A: angle(a, b, c), B: angle(b, a, c), C, area: a * b * Math.sin(C * RAD) / 2 };
};
draw.triangle = (d, r, p) => { // corner C lies at the origin, b runs to the right, a up
  if (!r.ok) { d.head(`Sides ${num(r.a)}, ${num(r.b)} and ${num(r.c)}`); d.text(618, 285, 'These sides cannot meet: one is longer than the other two together', 'lmax', 26); return; }
  const P = [[0, 0], [r.b, 0], [r.a * Math.cos(r.C * RAD), r.a * Math.sin(r.C * RAD)]], sides = [[0, 1, r.b, 'b', 'kappa'], [1, 2, r.c, 'c', 'lmax'], [2, 0, r.a, 'a', 'lmin']], all = [...P];
  const quads = sides.map(([i, j]) => { const [u, v] = [P[i], P[j]], o = [v[1] - u[1], u[0] - v[0]]; return [u, v, [v[0] + o[0], v[1] + o[1]], [u[0] + o[0], u[1] + o[1]]]; });
  if (p.squares) all.push(...quads.flat());
  const xs = all.map(q => q[0]), ys = all.map(q => q[1]), w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys), k = Math.min(900 / w, (p.squares ? 440 : 360) / h), X = q => 618 + (q[0] - (Math.max(...xs) + Math.min(...xs)) / 2) * k, Y = q => 285 - (q[1] - (Math.max(...ys) + Math.min(...ys)) / 2) * k, line = pts => pts.map((q, i) => `${i ? 'L' : 'M'}${X(q)} ${Y(q)}`).join('') + 'Z';
  d.head(r.right ? 'Right triangle' : 'Triangle'); d.path(line(P), 'ink', 5);
  sides.forEach(([i, j, v, name, hue], s) => {
    const mid = [(P[i][0] + P[j][0]) / 2, (P[i][1] + P[j][1]) / 2], o = [P[j][1] - P[i][1], P[i][0] - P[j][0]], L = Math.hypot(...o);
    d.line(X(P[i]), Y(P[i]), X(P[j]), Y(P[j]), hue, 6);
    if (p.squares) { d.path(line(quads[s]), hue, 3); const m = [(quads[s][0][0] + quads[s][2][0]) / 2, (quads[s][0][1] + quads[s][2][1]) / 2]; d.text(X(m), Y(m) + 8, `${name}² = ${num(v * v)}`, hue, Math.min(26, v * k / 5)); }
    else d.text(X(mid) + 24 * o[0] / L, Y(mid) - 26 * o[1] / L + 8, `${name} = ${num(v)}`, hue, 24, o[0] / L > .3 ? 'start' : o[0] / L < -.3 ? 'end' : 'middle');
  });
  const [C, A, B] = P, small = Math.min(r.a, r.b, r.c) * k, turn = r.C;
  if (r.right) { const q = Math.min(26, small / 4); d.path(`M${X(C) + q} ${Y(C)}L${X(C) + q} ${Y(C) - q}L${X(C)} ${Y(C) - q}`, 'ink', 3); }
  if (!p.squares && small > 130) { if (!r.right) corner(d, X(C), Y(C), 34, 0, turn, r.C > 25 ? deg(r.C) : '', 'ink'); corner(d, X(A), Y(A), 44, 180 - r.A, 180, r.A > 25 ? deg(r.A) : '', 'ink', 40); corner(d, X(B), Y(B), 40, 180 + turn, 180 + turn + r.B, r.B > 25 ? deg(r.B) : '', 'ink', 44); }
  d.foot(...(p.squares ? [[`${num(r.a ** 2)} + ${num(r.b ** 2)} ${r.right ? '=' : '≠'} ${num(r.c ** 2)}`, r.right ? 'grad' : 'lmax']] : [[`angles ${deg(r.A)}, ${deg(r.B)}, ${deg(r.C)}`, 'ink'], [`area ${num(r.area)}`, 'grad']]));
};
const FN = { sin: Math.sin, cos: Math.cos, tan: Math.tan, exp: Math.exp, ln: Math.log, log: Math.log10, sqrt: Math.sqrt, abs: Math.abs, relu: x => Math.max(0, x), sigmoid: x => 1 / (1 + Math.exp(-x)), tanh: Math.tanh };
// Reads 2x^2-3sin(x)+1 as people write it: a missing sign means times, ^ binds before minus. Gives a function of x, or null.
function formula(text) {
  const t = text.toLowerCase().replace(/^\s*(y|f\(x\))\s*=/, '').replace(/\*\*/g, '^').match(/\d+\.?\d*|\.\d+|sigmoid|relu|sqrt|tanh|sin|cos|tan|exp|abs|log|ln|pi|π|[xe+\-*/^()]|\S/g) || []; let i = 0;
  const need = c => { if (t[i++] !== c) throw 0; };
  const add = () => { let a = times(); while (t[i] === '+' || t[i] === '-') { const op = t[i++], l = a, r = times(); a = op === '+' ? x => l(x) + r(x) : x => l(x) - r(x); } return a; };
  const times = () => { let a = minus(); while (i < t.length && !['+', '-', ')'].includes(t[i])) { const op = t[i]; if (op === '*' || op === '/') i++; const l = a, r = op === '*' || op === '/' ? minus() : power(); a = op === '/' ? x => l(x) / r(x) : x => l(x) * r(x); } return a; };
  const minus = () => { if (t[i] === '-') { i++; const f = minus(); return x => -f(x); } if (t[i] === '+') i++; return power(); };
  const power = () => { const a = atom(); if (t[i] !== '^') return a; i++; const b = minus(); return x => a(x) ** b(x); };
  const atom = () => { const q = t[i++]; if (q === '(') { const f = add(); need(')'); return f; } if (q === 'x') return x => x; if (q === 'e') return () => Math.E; if (q === 'pi' || q === 'π') return () => Math.PI;
    if (Object.hasOwn(FN, q)) { const f = FN[q]; need('('); const a = add(); need(')'); return x => f(a(x)); } if (/^\.?\d/.test(q || '')) return () => +q; throw 0; };
  try { const f = add(); return i === t.length ? f : null; } catch { return null; }
}
// A moving marker needs a continuous, drawable interval. Reject suspect gaps
// and corners rather than joining a pole or reporting a slope at a cusp.
MT.M.graphMotion = ({formula:s, from=-5, to=5, x, show, second, h=0}, frames) => {
  const f = formula(s), xs = [x], width = to - from;
  if (h && show !== 'tangent' || x+h < from || x+h > to) return false;
  for (const [,,change] of frames) {
    x = change.x ?? x;
    h = change.h ?? h;
    if (h && show !== 'tangent' || x+h < from || x+h > to) return false;
    xs.push(x);
  }
  if (!f || second || width < 1e-5 || xs.some(v => !(v >= from && v <= to)) ||
      /\d\.\d*\.|\.\d+\.|\d[eE][+-]?\d/.test(s)) return false;
  const samples = range(401).map(i => from + width * i / 400);
  const ys = samples.map(f);
  if (ys.some(y => !Number.isFinite(y) || Math.abs(y) > 1e9)) return false;
  const span = Math.max(1e-8, Math.max(...ys) - Math.min(...ys));
  if (ys.some((y,i) => i && Math.abs(y - ys[i-1]) > span / 4)) return false;
  const e = width * 1e-5, lo = Math.min(...xs), hi = Math.max(...xs);
  return xs.concat(samples.filter(v => v >= lo && v <= hi)).every(v => {
    const y = f(v);
    if (!Number.isFinite(y)) return false;
    if (show !== 'tangent') return true;
    const left = (y - f(v-e))/e, right = (f(v+e) - y)/e;
    return Math.abs(left-right) < .001 * (1 + Math.abs(left) + Math.abs(right));
  });
};
calc.graph = ({ formula: s, second, from, to, x, show, h:delta=0 }) => {
  if (to <= from) [from, to] = [to, to === from ? to + 1 : from];
  const f = [s, second].filter(q => q.trim()).map(formula), at = MT.clamp(x, from, to), e = (to - from) * 1e-5, g = f[0], steps = 2000, h = (at - from) / steps;
  return { from, to, x: at, f, names: [s, second].filter(q => q.trim()).map(q => q.trim().replace(/^(y|f\(x\))\s*=\s*/i, '').replace(/\*\*/g, '^').replace(/\^(\d)(?!\d|\.)/g, (_, v) => '⁰¹²³⁴⁵⁶⁷⁸⁹'[v]).replace(/\*/g, '·')), y: f.map(q => q ? q(at) : NaN), slope: !g ? NaN : delta ? (g(at+delta)-g(at))/delta : (g(at+e)-g(at-e))/(2*e), area: g && show === 'area' ? sum(range(steps).map(i => g(from + (i + .5) * h))) * h : null };
};
const neat = v => { const p = 10 ** Math.floor(Math.log10(v)), q = v / p; return (q <= 1 ? 1 : q <= 2 ? 2 : q <= 5 ? 5 : 10) * p; };
draw.graph = (d, r, p, moving) => {
  d.head(r.f.map((q, i) => `y = ${r.names[i]}`).join('   and   '));
  if (r.f.some(q => !q)) { d.text(618, 285, 'This formula cannot be read', 'lmax', 26); return; }
  const w = 1100, h = 420, x0 = 90, y0 = 490, n = 400, xs = range(n + 1).map(i => r.from + (r.to - r.from) * i / n), vals = r.f.map(f => xs.map(f)), ok = vals.flat().filter(Number.isFinite).sort((a, b) => a - b);
  if (!ok.length) { d.text(618, 285, 'No value anywhere in this range', 'lmax', 26); return; }
  let lo = ok[Math.floor(ok.length * .03)], hi = ok[Math.ceil(ok.length * .97) - 1]; if (ok[0] >= lo - (hi - lo)) lo = ok[0]; if (ok[ok.length - 1] <= hi + (hi - lo)) hi = ok[ok.length - 1]; // poles are cut off, ordinary curves are not
  if (p.show === 'area' || lo > 0 && lo < hi * .6) lo = Math.min(0, lo); if (hi < 0 && hi > lo * .6 || p.show === 'area') hi = Math.max(0, hi); if (hi - lo < 1e-9) { lo -= 1; hi += 1; }
  const pad = (hi - lo) * .06, X = v => x0 + w * (v - r.from) / (r.to - r.from), Y = v => y0 - h * (v - lo + pad) / (hi - lo + 2 * pad), inside = v => v >= lo - pad && v <= hi + pad;
  const sx = neat((r.to - r.from) / 8), sy = neat((hi - lo) / 5), ax = r.from <= 0 && r.to >= 0 ? X(0) : x0, ay = inside(0) ? Y(0) : y0;
  d.line(x0, ay, x0 + w, ay, 'muted'); d.line(ax, y0, ax, y0 - h, 'muted');
  for (let v = Math.ceil(r.from / sx) * sx; v <= r.to + sx * 1e-6; v += sx) if (Math.abs(v) > sx / 2 || ax === x0) d.text(X(v), Math.min(ay, y0 - 6) + 24, num(+v.toPrecision(6)), 'muted', 24);
  for (let v = Math.ceil((lo - pad) / sy) * sy; v <= hi + pad; v += sy) if (Math.abs(v) > sy / 2) d.text(ax - 10, Y(v) + 6, num(+v.toPrecision(6)), 'muted', 24, 'end');
  if (p.show === 'area') { const part = xs.filter(v => v < r.x && Number.isFinite(r.f[0](v))).concat(Number.isFinite(r.y[0]) ? [r.x] : []); if (part.length) d.path(`M${X(part[0])} ${Y(0)}${part.map(v => `L${X(v).toFixed(1)} ${Y(MT.clamp(r.f[0](v), lo - pad, hi + pad)).toFixed(1)}`).join('')}L${X(part[part.length - 1])} ${Y(0)}Z`, 'area', 1, .35); }
  vals.forEach((ys, i) => { let path = '', pen = false; ys.forEach((v, j) => { if (!Number.isFinite(v) || !inside(v)) { pen = false; return; } path += `${pen ? 'L' : 'M'}${X(xs[j]).toFixed(1)} ${Y(v).toFixed(1)}`; pen = true; }); d.path(path, three[i], 4); });
  if (p.show === 'tangent' && inside(r.y[0]) && Number.isFinite(r.slope)) {
    const run = Math.min((r.to-r.from)*.22, (hi-lo)*.35/Math.max(1e-9,Math.abs(r.slope)));
    const end = r.x + (p.h || 0), y = v => r.y[0]+r.slope*(v-r.x);
    const a = Math.max(r.from,Math.min(r.x-run,end)), b = Math.min(r.to,Math.max(r.x+run,end));
    d.line(X(a),Y(y(a)),X(b),Y(y(b)),'lmax',4);
    if (p.h && inside(y(end))) d.dot(X(end),Y(y(end)),'lmax',9);
  }
  r.y.forEach((v, i) => { if (Number.isFinite(v) && inside(v)) d.dot(X(r.x), Y(v), three[i], 9); });
  if (moving) return;
  d.foot([`at x = ${num(r.x)}: y = ${r.y.map(v => Number.isFinite(v) ? num(v) : 'none').join(' and ')}`, 'lmin'], p.show === 'tangent' ? [`${p.h ? 'secant' : 'tangent'} slope ${num(r.slope)}`, 'lmax'] : p.show === 'area' ? [Number.isFinite(r.area) ? `area from ${num(r.from)}: ${num(r.area)}` : 'not defined everywhere here', 'area'] : ['', '']);
};

/* ---- one small drawing kit for all of them ---- */
MT.M.inspectSystems = ({type, props}, warn) => {
  if (!Object.hasOwn(SPEC, type)) return;
  const p = Object.fromEntries(Object.entries(SPEC[type][1]).map(([key,s]) => [key, props[key] ?? s.def]));
  const noop = () => {}, shown = [];
  draw[type](kit(null, {h:noop, arrow:noop, text:(g, x, y, s) => shown.push(s)}, {}, warn), calc[type](p), p);
  return shown;  // every word and number it draws
};
function kit(g, svg, C, warn) {
  const hues = ['lmin', 'kappa', 'grad', 'area', 'lmax'];
  // Stage can load after this plugin. Standalone embeds keep their own metrics.
  const {type, advance} = MT.M.stage || {}, labels = [];
  const floor = type && Math.ceil(type.note * 620 / 536); // stage inset with chapters
  const d = {
    text(x, y, s, c, px = 22, anchor = 'middle', bold, cell) {
      let size = px;
      if (type) try {
        const em = advance(s), align = anchor === 'start' ? 0 : anchor === 'end' ? 1 : .5;
        size = px < type.label ? floor : px < type.number ? type.label : type.number;
        const area = cell || {x:0, y:0, w:1236, h:600};
        size = Math.max(floor, Math.min(size, Math.floor(area.w / em), Math.floor(area.h)));
        const w = size * em;
        const left = MT.clamp(x - align * w, area.x, Math.max(area.x, area.x + area.w - w));
        const top = cell ? cell.y + (cell.h - size) / 2 : MT.clamp(y - size * .8, 0, 600 - size);
        const clear = t => t >= 0 && t + size <= 600 && !labels.some(b =>
          left < b.right && left + w > b.left && t < b.bottom && t + size > b.top);
        const pos = (cell ? [top] : [top, top + size, top - size]).find(clear);
        if (w > area.w || size > area.h) warn?.('Text does not fit the animation.');
        else if (pos === undefined) warn?.('Two animation labels overlap.');
        x = left + align * w;
        y = (pos ?? top) + size * .8;
        labels.push({left, right:left+w, top:pos ?? top, bottom:(pos ?? top)+size});
      } catch { size = px; }
      return svg.text(g, x, y, String(s), C[c], size, anchor,
        { 'font-weight': bold ? type?.strong ?? 800 : type?.regular ?? 600 });
    },
    line: (x1, y1, x2, y2, c, w = 2, dash) => svg.h('line', { x1, y1, x2, y2, stroke: C[c], 'stroke-width': w, ...(dash ? { 'stroke-dasharray': dash } : {}) }, g),
    arrow: (x1, y1, x2, y2, c, w = 3) => svg.arrow(g, x1, y1, x2, y2, C[c], c, w),
    path: (p, c, w, fill) => svg.h('path', { d: p, fill: fill ? C[c] : 'none', ...(fill ? { 'fill-opacity': fill } : {}), stroke: C[c], 'stroke-width': w, 'stroke-linejoin': 'round' }, g),
    dot: (cx, cy, c, r = 8) => svg.h('circle', { cx, cy, r, fill: C[c] }, g),
    circle: (cx, cy, r, c) => svg.h('circle', { cx, cy, r, fill: 'none', stroke: C[c], 'stroke-width': 2 }, g),
    bar: (x, y1, w, y2, c, o = .8) => svg.h('rect', { x, y: Math.min(y1, y2), width: w, height: Math.max(1, Math.abs(y2 - y1)), rx: 3, fill: C[c], opacity: o }, g),
    cell(x, y, w, h, s, c, { bold, dim, dash, size, fill = .24 } = {}) {
      svg.h('rect', { x, y, width: Math.max(1, w), height: Math.max(1, h), rx: Math.min(8, w / 5), fill: C[c], 'fill-opacity': dim ? .05 : bold ? .45 : fill, stroke: C[c], 'stroke-width': Math.min(bold ? 4 : 2, w / 5), 'stroke-opacity': dim ? .5 : 1, ...(dash ? { 'stroke-dasharray': '6 5' } : {}) }, g);
      s = String(s); const px = Math.min(size || 24, h * .7, 1.65 * (w - 6) / Math.max(1, [...s].length)); // never wider than its cell
      if (s && px >= 9) d.text(x + w / 2, y + h / 2 + px * .35, s, dim ? 'muted' : 'ink', px, 'middle', bold, {x,y,w,h});
    },
    head: s => d.text(20, 34, s, 'ink', Math.min(28, 2000 / s.length), 'start', true),
    foot(...items) { items = items.filter(q => q[0]); items.forEach(([s, c], i) => d.text(items.length === 1 ? 618 : 40 + i * 1156 / (items.length - 1), 548, s, c, 24, items.length === 1 ? 'middle' : i === 0 ? 'start' : i === items.length - 1 ? 'end' : 'middle', true)); },
    gantt(rows, { bars, span }, t, unit = '') {
      const x0 = 150, w = 1060, h = Math.min(90, 400 / rows.length), top = 66, now = t * span, X = v => x0 + w * v / span;
      rows.forEach((s, i) => { d.text(x0 - 14, top + i * h + h / 2 + 7, s, 'ink', 20, 'end'); d.line(x0, top + (i + 1) * h, x0 + w, top + (i + 1) * h, 'muted', .6); });
      for (const b of bars) if (b.start < now - 1e-9) { const len = Math.min(b.len, now - b.start), c = hues[(b.hue ?? (Number(b.name) || 1) - 1) % 5]; d.cell(X(b.start) + 1, top + b.row * h + 5, w * len / span - 2, h - 10, len === b.len ? b.name ?? '' : '', b.idle ? 'muted' : c, b.idle ? { dim: true, dash: true, size: 18 } : {}); }
      range(5).forEach(i => d.text(X(span * i / 4), top + rows.length * h + 28, num(span * i / 4) + (i === 4 ? unit : ''), 'muted', 18, i === 4 ? 'end' : 'middle'));
      if (t < 1) d.line(X(now), top - 6, X(now), top + rows.length * h + 6, 'ink', 3);
    }
  };
  return d;
}
for (const [name, [, props]] of Object.entries(SPEC)) {
  for (const s of Object.values(props)) if (s.t === 'nums') { s.minLen = s.min_len; s.maxLen = s.max_len; }
  MT.registerTool(name, { at: 'main', props, math: { [name]: calc[name] },
    build(host, tool, C, svg) {
      const el = svg.h('svg', { width: tool.wide ? 1236 : 760, height: 600, viewBox: '0 0 1236 600' }, host), colors = Object.fromEntries(['ink', 'muted', 'lmax', 'lmin', 'kappa', 'grad', 'area'].map(k => [k, C[k]]));
      svg.arrowDefs(el, colors);
      const g = svg.h('g', {}, el);
      return p => { g.textContent = ''; draw[name](kit(g, svg, C), calc[name](p), p, tool.moving); };
    } });
}
})(typeof window !== 'undefined' ? window : globalThis);
