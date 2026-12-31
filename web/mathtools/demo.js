const TOOL_FILES = 'array_sort_ptr attn_heat bars bayes_update causal_dag clt_sampling compgraph complex_euler dp_table em_field_lines entropy_ce graph_algo hypothesis_power ode_phase_mech plot1d quantum_well_1d riemann_ftc roofline softmax svd_stages systems taylor_partial tensor_layout tiling tree_balance vectors wave_interfere'.split(' ');
const SCENES = 'array_sort_ptr attn_heat bars bayes_update causal_dag clt_sampling compgraph complex_euler dp_table em_field_lines entropy_ce gd_scene graph_algo grid hypothesis_power landscape matmul ode_phase_mech outer plot1d quantum_well_1d riemann_ftc roofline softmax svd_stages taylor_partial tensor_layout tiling tree_balance vectors wave_interfere'.split(' ');
const pick = document.getElementById('scene'), board = document.getElementById('board');
const load = name => new Promise((done, fail) => {
  const s = document.createElement('script');
  s.src = `tools/${name}.js`; s.onload = done; s.onerror = fail;
  document.head.append(s);
});
let shown;
async function show() {
  const spec = await (await fetch(`examples/${pick.value}.json`)).json();
  if (shown && shown.destroy) shown.destroy();
  board.replaceChildren();
  shown = MT.mount(board, spec, {});
}
for (const name of SCENES) pick.add(new Option(name.replaceAll('_', ' '), name));
pick.addEventListener('change', show);
Promise.all(TOOL_FILES.map(load)).then(show);
