/* tensor_layout.js - MathTools plugin: shape/strides/addresses, view/transpose, read order */
(function (root) {
  'use strict';
  const MT = typeof require === 'function' ? require('../mt.js') : root.MT;
  if (!MT || !MT.registerTool) return;
  const { clamp, isNum, fmt } = MT;
  const { N, V } = MT.schema;

  function layoutCalc(shapeRaw, stridesRaw, offsetRaw) {
    const shape = (Array.isArray(shapeRaw) && shapeRaw.length >= 2 ? shapeRaw.slice(0, 3) : [3, 4]).map(v => clamp(Math.round(v), 1, 6));
    while (shape.reduce((a, b) => a * b, 1) > 24) {
      const mx = shape.indexOf(Math.max(...shape));
      shape[mx] = Math.max(1, shape[mx] - 1);
    }
    const ndim = shape.length;
    const defStrides = Array(ndim).fill(1);
    for (let i = ndim - 2; i >= 0; i--) defStrides[i] = defStrides[i + 1] * shape[i + 1];
    const strides = (Array.isArray(stridesRaw) && stridesRaw.length === ndim ? stridesRaw : defStrides)
      .map(v => clamp(Math.round(v), 0, 24));
    const offset = clamp(Math.round(isNum(offsetRaw) ? offsetRaw : 0), 0, 16);

    const elements = [];
    if (ndim === 2) {
      for (let i = 0; i < shape[0]; i++) {
        for (let j = 0; j < shape[1]; j++) {
          elements.push({ idx: [i, j], order: elements.length, addr: offset + i * strides[0] + j * strides[1] });
        }
      }
    } else {
      for (let d = 0; d < shape[0]; d++) {
        for (let i = 0; i < shape[1]; i++) {
          for (let j = 0; j < shape[2]; j++) {
            elements.push({ idx: [d, i, j], order: elements.length, addr: offset + d * strides[0] + i * strides[1] + j * strides[2] });
          }
        }
      }
    }

    let contiguous = true;
    for (let k = 0; k < ndim; k++) {
      if (shape[k] > 1 && strides[k] !== defStrides[k]) contiguous = false;
    }
    const maxAddr = Math.max(elements.length - 1, ...elements.map(e => e.addr));
    let jumps = 0;
    for (let i = 1; i < elements.length; i++) if (elements[i].addr !== elements[i - 1].addr + 1) jumps++;
    return { shape, strides, offset, elements, contiguous, maxAddr, jumps };
  }

  function validate(tool) {
    if (tool.props.strides.length !== tool.props.shape.length) {
      const s = tool.props.shape.map(v => clamp(Math.round(v), 1, 6));
      const d = Array(s.length).fill(1);
      for (let i = s.length - 2; i >= 0; i--) d[i] = d[i + 1] * s[i + 1];
      tool.props.strides = d;
    }
    return true;
  }

  function quantities(tool, props) {
    const r = layoutCalc(props.shape, props.strides, props.offset);
    const done = clamp(Math.round(props.step), 0, r.elements.length);
    const cur = done > 0 ? done - 1 : 0;
    return { numel: r.elements.length, contiguous: r.contiguous ? 1 : 0, jumps: r.jumps, cur_addr: r.elements[cur] ? r.elements[cur].addr : 0 };
  }

  function build(host, tool, C, svg) {
    const W = tool.wide ? 1236 : 760, H = 600;
    const el = svg.h('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}` }, host);
    svg.arrowDefs(el, C);
    const g = svg.h('g', {}, el);

    return props => {
      const r = layoutCalc(props.shape, props.strides, props.offset);
      const n = r.elements.length;
      const doneCount = clamp(Math.round(props.step), 0, n);
      const activeIdx = doneCount > 0 ? Math.min(doneCount - 1, n - 1) : -1;
      g.textContent = '';

      const cContig = C.grad || '#7bd88f', cStride = C.lmax || '#ff6b6b', cCur = C.kappa || '#ffd166', cCell = C.lmin || '#4dd2ff';
      const badgeCol = r.contiguous ? cContig : cStride;

      svg.text(g, 28, 34, `Tensor Layout   shape = (${r.shape.join(', ')})   strides = (${r.strides.join(', ')})`, C.ink, 18, 'start', { 'font-weight': 700 });
      svg.h('rect', { x: W - 210, y: 14, width: 182, height: 28, rx: 7, fill: '#0b0f19', stroke: badgeCol, 'stroke-width': 1.5 }, g);
      svg.text(g, W - 119, 33, r.contiguous ? 'CONTIGUOUS' : `STRIDED (${r.jumps} jumps)`, badgeCol, 13, 'middle', { 'font-weight': 700 });

      svg.text(g, 28, 62, 'Logical View (row-major read order)', C.muted, 14, 'start');

      // Logical grid rendering (2D or 3D slices)
      const is3D = r.shape.length === 3;
      const slices = is3D ? r.shape[0] : 1;
      const rows = is3D ? r.shape[1] : r.shape[0];
      const cols = is3D ? r.shape[2] : r.shape[1];
      const availW = W - 56 - (slices - 1) * 24;
      const cs = Math.min(64, Math.floor(availW / (slices * cols)), Math.floor(250 / rows));
      const totalGridW = slices * cols * cs + (slices - 1) * 24;
      const startX = (W - totalGridW) / 2, startY = 86;

      const cellCenter = {};
      for (let s = 0; s < slices; s++) {
        const sx0 = startX + s * (cols * cs + 24);
        if (is3D) svg.text(g, sx0 + (cols * cs) / 2, startY - 8, `slice d=${s}`, C.muted, 12, 'middle');
        for (let i = 0; i < rows; i++) {
          for (let j = 0; j < cols; j++) {
            const ord = is3D ? (s * rows * cols + i * cols + j) : (i * cols + j);
            const elem = r.elements[ord];
            const cx = sx0 + j * cs, cy = startY + i * cs;
            const isCur = ord === activeIdx, isRead = ord < doneCount;
            const col = isCur ? cCur : isRead ? cContig : cCell;
            svg.h('rect', { x: cx + 3, y: cy + 3, width: cs - 6, height: cs - 6, rx: 7,
              fill: col, 'fill-opacity': isCur ? 0.38 : isRead ? 0.2 : 0.08,
              stroke: col, 'stroke-width': isCur ? 3 : 1.5 }, g);
            svg.text(g, cx + cs / 2, cy + cs / 2 - 2, `(${elem.idx.join(',')})`, C.muted, Math.max(10, Math.min(12, cs * 0.2)), 'middle');
            svg.text(g, cx + cs / 2, cy + cs / 2 + 15, `@${elem.addr}`, isCur ? cCur : C.ink, Math.max(11, Math.min(15, cs * 0.24)), 'middle', { 'font-weight': 700 });
            cellCenter[ord] = [cx + cs / 2, cy + cs - 4];
          }
        }
      }

      // Physical linear memory strip
      const memSlots = Math.max(n, r.maxAddr + 1);
      const memY = 442, memPad = 28;
      const slotW = Math.min(48, Math.floor((W - memPad * 2) / memSlots));
      const memTotalW = memSlots * slotW;
      const memX = (W - memTotalW) / 2;

      svg.text(g, 28, memY - 24, `Physical Linear Memory (offset + \u2211 idx\u2096 \u00B7 stride\u2096)`, C.muted, 14, 'start');
      const byAddr = new Map();
      r.elements.forEach(e => { if (!byAddr.has(e.addr)) byAddr.set(e.addr, []); byAddr.get(e.addr).push(e); });

      for (let a = 0; a < memSlots; a++) {
        const mx = memX + a * slotW;
        const hits = byAddr.get(a) || [];
        const hasCur = hits.some(e => e.order === activeIdx);
        const hasRead = hits.some(e => e.order < doneCount);
        const col = hasCur ? cCur : hasRead ? cContig : hits.length ? cCell : '#394861';
        svg.h('rect', { x: mx + 1.5, y: memY, width: slotW - 3, height: 52, rx: 5,
          fill: hits.length ? col : '#0f1523', 'fill-opacity': hasCur ? 0.38 : hasRead ? 0.22 : hits.length ? 0.1 : 1,
          stroke: col, 'stroke-width': hasCur ? 2.8 : 1.2 }, g);
        svg.text(g, mx + slotW / 2, memY + 17, String(a), C.muted, 11, 'middle');
        if (hits.length) {
          svg.text(g, mx + slotW / 2, memY + 38, hits[0].idx.join(','), hasCur ? cCur : C.ink, slotW > 32 ? 12 : 10, 'middle', { 'font-weight': 700 });
        }
      }

      // Connect active element to its physical memory slot
      if (activeIdx >= 0 && cellCenter[activeIdx]) {
        const elem = r.elements[activeIdx];
        const [x1, y1] = cellCenter[activeIdx];
        const x2 = memX + elem.addr * slotW + slotW / 2, y2 = memY - 4;
        svg.arrow(g, x1, y1, x2, y2, cCur, 'kappa', 2.5, 0.95);
        svg.text(g, W / 2, memY + 86,
          `Read #${activeIdx + 1}: logical (${elem.idx.join(',')}) → addr = ${r.offset} + ${elem.idx.map((v, k) => `${v}·${r.strides[k]}`).join(' + ')} = @${elem.addr}`,
          cCur, 15, 'middle', { 'font-weight': 700 });
      } else {
        svg.text(g, W / 2, memY + 86,
          'Transpose changes shape & strides only — physical memory bytes stay untouched.',
          C.muted, 15, 'middle');
      }
    };
  }

  MT.registerTool('tensor_layout', {
    at: 'main',
    props: {
      shape: V([3, 4], 1, 6, { minLen: 2, maxLen: 3 }),
      strides: V([4, 1], 0, 24, { minLen: 2, maxLen: 3 }),
      offset: N(0, 0, 16),
      step: N(0, 0, 24)
    },
    math: { layoutCalc },
    validate,
    quantities,
    build
  });
})(typeof window !== 'undefined' ? window : globalThis);
