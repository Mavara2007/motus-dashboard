// Station diagnostics: what reached Motus vs raw files only, receiver changes, data gaps, port outages, visits.
MT.COV = ['Raw files and Motus', 'Raw files only (not on Motus)', 'Motus only (no raw file here)'];
MT.covColor = (k) => [dash.colors[0], dash.colors[2 % dash.colors.length], dash.colors[1]][Math.max(0, MT.COV.indexOf(k))];
MT.diagSort = ['raw_days_after_motus', -1];
MT.gapMin = 2;

// Vertical lines where the station's receiver changes, with the serial at the top.
MT.receiverLines = (svg, deps, x, y0, y1) => {
  const ds = [...deps].sort((a, b) => String(a.start).localeCompare(String(b.start)));
  const marks = [];
  let prev = null;
  for (const d of ds) {
    if (d.receiver_serial !== prev) marks.push(d);
    prev = d.receiver_serial;
  }
  const [r0, r1] = x.range();
  const g = svg.append('g').attr('class', 'mt-rxlines');
  const nodes = [];
  marks.forEach((d, i) => {
    const px = x(MT.parseDay(d.start));
    if (px < r0 - 1 || px > r1 + 1) return;
    if (i > 0) g.append('line').attr('x1', px).attr('x2', px).attr('y1', y0).attr('y2', y1)
      .style('stroke', 'var(--color-fg)').style('stroke-dasharray', '4 3').style('stroke-width', 1.2).style('opacity', 0.7);
    const t = g.append('text').attr('x', px + 3).attr('y', y0 - 3).style('fill', 'var(--color-fg)').style('font-size', '10px')
      .text(d.receiver_serial + ' (' + d.receiver_type + ')');
    nodes.push(t.node());
  });
  return nodes;
};
MT.fitLabels = (nodes, x) => {
  const [, r1] = x.range();
  nodes.forEach((n, i) => {
    const nextX = i + 1 < nodes.length ? +nodes[i + 1].getAttribute('x') - 4 : r1;
    MT.fit(n, Math.max(12, nextX - +n.getAttribute('x')));
  });
  MT.declutter(nodes);
};

{
  const prev = MT.select;
  MT.select = (id) => { prev(id); ['diag-fact', 'diag-chart', 'diag-legend', 'gap-rows', 'outage-rows', 'diag-rows'].forEach((n) => dash.draw(n)); };
}
document.querySelectorAll('#diag-table th[data-sort]').forEach((th) => th.addEventListener('click', () => {
  const k = th.dataset.sort; MT.diagSort = [k, MT.diagSort[0] === k ? -MT.diagSort[1] : (k === 'station' ? 1 : -1)]; dash.draw('diag-rows');
}));
document.querySelectorAll('#mt-gapmin').forEach((sel) => sel.addEventListener('change', () => { MT.gapMin = +sel.value; ['diag-chart', 'gap-rows'].forEach((n) => dash.draw(n)); }));

dash.draw('diag-fact', (el) => {
  const s = MT.station(), d = dash.data('station_diag');
  if (!s || d.status !== 'ok') { el.textContent = '—'; return; }
  const row = d.data.find((r) => r.station_id === s.station_id);
  const k = el.dataset.key;
  el.dataset.source = 'station_diag'; el.dataset.field = k; el.dataset.where = 'station_id=' + encodeURIComponent(s.station_id);
  const v = row ? row[k] : null;
  if (['last_raw', 'last_motus', 'last_visit'].includes(k)) el.textContent = v ? MT.fmtDay(MT.parseDay(v)) : 'none';
  else el.textContent = v === null || v === undefined ? '0' : MT.fmtInt(v);
});

dash.draw('diag-legend', (el) => {
  const items = MT.COV.map((k) => [k, MT.covColor(k), '2px']).concat([['Gap in data', 'var(--color-bad)', '2px'], ['Port silent while others worked', 'var(--color-warn)', '2px'], ['Field visit', 'var(--color-fg)', '0']]);
  el.replaceChildren(...items.map(([t, c, r]) => { const s = document.createElement('span'); const i = document.createElement('i'); i.style.background = c; i.style.borderRadius = r; if (t === 'Field visit') { i.style.width = '2px'; i.style.height = '12px'; } s.append(i, t); return s; }));
});

dash.draw('diag-chart', (el) => {
  const s = MT.station();
  const cv = dash.data('coverage'), gp = dash.data('gaps'), po = dash.data('port_outages'), dp = dash.data('deployments'), vi = dash.data('visits');
  if ([cv, gp, po].some((x) => x.status === 'error')) { MT.empty(el, 'Diagnostics could not load.'); return; }
  if (!s || [cv, gp, po, dp, vi].some((x) => x.status !== 'ok')) { el.replaceChildren(); return; }
  const cov = cv.data.filter((r) => r.station_id === s.station_id);
  const gaps = gp.data.filter((r) => r.station_id === s.station_id && r.days >= MT.gapMin);
  const outs = po.data.filter((r) => r.station_id === s.station_id);
  const deps = dp.data.filter((r) => r.station_id === s.station_id);
  const vis = vi.data.filter((r) => r.station_id === s.station_id && r.date);
  if (!cov.length && !deps.length) { MT.empty(el, 'No data from Motus or raw files for this station yet.'); return; }
  const ports = [...new Set(outs.map((r) => r.port))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const lanes = ['Receiver', 'Data received', 'Gaps', 'Field visits', ...ports.map((p) => 'Port ' + p + ' silent')];
  const today = new Date();
  const x0 = d3.min([...cov.map((r) => MT.parseDay(r.start)), ...deps.map((r) => MT.parseDay(r.start)), ...vis.map((r) => MT.parseDay(r.date))]);
  const W = el.clientWidth || 600, mL = 116, mR = 12, mT = 18, mB = 24, rowH = 20;
  const H = mT + lanes.length * rowH + mB;
  const x = d3.scaleUtc().domain([x0, today]).range([mL, W - mR]);
  const y = d3.scaleBand().domain(lanes).range([mT, H - mB]).padding(0.2);
  const end = (d) => d3.utcDay.offset(MT.parseDay(d), 1);
  const wd = (a, b) => Math.max(1.5, x(end(b)) - x(MT.parseDay(a)));
  const svg = d3.create('svg').attr('class', 'mt-svg').attr('width', W).attr('height', H).attr('role', 'img')
    .attr('aria-label', 'Data received, gaps, port outages, receivers and field visits at ' + s.station);
  svg.append('g').attr('class', 'mt-axis').attr('transform', `translate(0,${H - mB})`).call(d3.axisBottom(x).ticks(Math.max(2, Math.floor((W - mL) / 90))).tickSizeOuter(0));
  svg.append('g').selectAll('text').data(lanes).join('text').attr('class', 'mt-lanelabel').attr('x', mL - 8).attr('y', (d) => y(d) + y.bandwidth() / 2 + 4).attr('text-anchor', 'end').text((d) => d);
  svg.append('g').selectAll('line').data(lanes).join('line').attr('x1', mL).attr('x2', W - mR)
    .attr('y1', (d) => y(d) + y.bandwidth() / 2).attr('y2', (d) => y(d) + y.bandwidth() / 2).style('stroke', 'var(--cds-chart-grid)');
  const tip = MT.tip(el);
  const serials = [...new Set(deps.map((d) => d.receiver_serial))];
  svg.append('g').selectAll('rect').data(deps).join('rect')
    .attr('x', (d) => x(MT.parseDay(d.start))).attr('y', y('Receiver'))
    .attr('width', (d) => Math.max(2, x(d.end ? MT.parseDay(d.end) : today) - x(MT.parseDay(d.start)))).attr('height', y.bandwidth()).attr('rx', 2)
    .style('fill', (d) => dash.colors[(serials.indexOf(d.receiver_serial) + 3) % dash.colors.length]).style('fill-opacity', 0.75)
    .on('mousemove', (ev, d) => tip.show(ev, [d.receiver_serial, d.receiver_type, MT.fmtDay(MT.parseDay(d.start)) + ' → ' + (d.end ? MT.fmtDay(MT.parseDay(d.end)) : 'present')]))
    .on('mouseleave', () => tip.hide());
  svg.append('g').selectAll('rect').data(cov).join('rect')
    .attr('x', (d) => x(MT.parseDay(d.start))).attr('width', (d) => wd(d.start, d.end))
    .attr('y', y('Data received')).attr('height', y.bandwidth()).style('fill', (d) => MT.covColor(d.kind))
    .on('mousemove', (ev, d) => tip.show(ev, [d.kind, MT.fmtDay(MT.parseDay(d.start)) + ' → ' + MT.fmtDay(MT.parseDay(d.end)), MT.fmtInt(d.days) + ' days']))
    .on('mouseleave', () => tip.hide());
  const gg = svg.append('g').selectAll('g').data(gaps).join('g');
  gg.append('rect').attr('x', (d) => x(MT.parseDay(d.start))).attr('width', (d) => wd(d.start, d.end))
    .attr('y', y('Gaps')).attr('height', y.bandwidth())
    .style('fill', 'var(--color-bad)').style('fill-opacity', (d) => (d.resumed ? 0.85 : 0.35))
    .on('mousemove', (ev, d) => tip.show(ev, [d.kind + ': ' + MT.fmtInt(d.days) + ' days', MT.fmtDay(MT.parseDay(d.start)) + ' → ' + MT.fmtDay(MT.parseDay(d.end)),
      d.visit_after ? 'Field visit ' + MT.fmtDay(MT.parseDay(d.visit_after)) : (d.resumed ? 'No logged visit around the restart' : '')].filter(Boolean)))
    .on('mouseleave', () => tip.hide());
  gg.filter((d) => wd(d.start, d.end) > 26).append('text').attr('x', (d) => x(MT.parseDay(d.start)) + wd(d.start, d.end) / 2).attr('y', y('Gaps') + y.bandwidth() / 2 + 4)
    .attr('text-anchor', 'middle').style('fill', 'var(--color-panel)').style('font-size', '10px').style('pointer-events', 'none').text((d) => d.days + ' d');
  svg.append('g').selectAll('line').data(vis).join('line')
    .attr('x1', (d) => x(MT.parseDay(d.date))).attr('x2', (d) => x(MT.parseDay(d.date)))
    .attr('y1', y('Field visits')).attr('y2', y('Field visits') + y.bandwidth()).style('stroke', 'var(--color-fg)').style('stroke-width', 2)
    .on('mousemove', (ev, d) => tip.show(ev, ['Field visit ' + MT.fmtDay(MT.parseDay(d.date)), d.checker ? 'By ' + d.checker : '', d.notes ? d.notes.slice(0, 160) : ''].filter(Boolean)))
    .on('mouseleave', () => tip.hide());
  svg.append('g').selectAll('rect').data(outs).join('rect')
    .attr('x', (d) => x(MT.parseDay(d.start))).attr('width', (d) => wd(d.start, d.end))
    .attr('y', (d) => y('Port ' + d.port + ' silent')).attr('height', y.bandwidth()).style('fill', 'var(--color-warn)')
    .on('mousemove', (ev, d) => tip.show(ev, ['Port ' + d.port + ' silent ' + MT.fmtInt(d.days) + ' days while other ports worked', MT.fmtDay(MT.parseDay(d.start)) + ' → ' + MT.fmtDay(MT.parseDay(d.end)), 'From ' + d.source]))
    .on('mouseleave', () => tip.hide());
  const lab = MT.receiverLines(svg, deps, x, mT, H - mB);
  el.replaceChildren(svg.node(), el.querySelector('.mt-tip'));
  svg.node().querySelectorAll('.mt-lanelabel').forEach((n) => MT.fit(n, mL - 12));
  MT.fitLabels(lab, x);
});

dash.draw('gap-rows', (tb) => {
  const s = MT.station(), gp = dash.data('gaps');
  if (!s || gp.status !== 'ok') { tb.replaceChildren(); return; }
  const rows = gp.data.filter((r) => r.station_id === s.station_id && r.days >= MT.gapMin).sort((a, b) => b.start.localeCompare(a.start));
  if (!rows.length) { const tr = document.createElement('tr'); MT.td(tr, 'No gaps of this length.').colSpan = 6; tb.replaceChildren(tr); return; }
  tb.replaceChildren(...rows.map((r) => { const tr = document.createElement('tr'); tr.dataset.key = MT.key(r.station_id, r.start);
    MT.td(tr, MT.fmtDay(MT.parseDay(r.start))); MT.td(tr, r.resumed ? MT.fmtDay(MT.parseDay(r.end)) : 'ongoing'); MT.td(tr, MT.fmtInt(r.days), 'r');
    MT.td(tr, r.kind); MT.td(tr, r.resumed ? MT.fmtDay(MT.parseDay(r.resumed)) : null); MT.td(tr, r.visit_after ? MT.fmtDay(MT.parseDay(r.visit_after)) : null); return tr; }));
});

dash.draw('outage-rows', (tb) => {
  const s = MT.station(), po = dash.data('port_outages');
  if (!s || po.status !== 'ok') { tb.replaceChildren(); return; }
  const rows = po.data.filter((r) => r.station_id === s.station_id).sort((a, b) => b.days - a.days).slice(0, 40);
  if (!rows.length) { const tr = document.createElement('tr'); MT.td(tr, 'No port outages of 3 days or more.').colSpan = 5; tb.replaceChildren(tr); return; }
  tb.replaceChildren(...rows.map((r) => { const tr = document.createElement('tr'); tr.dataset.key = MT.key(r.station_id, r.port, r.start);
    MT.td(tr, r.port); MT.td(tr, MT.fmtDay(MT.parseDay(r.start))); MT.td(tr, MT.fmtDay(MT.parseDay(r.end))); MT.td(tr, MT.fmtInt(r.days), 'r'); MT.td(tr, r.source); return tr; }));
});

dash.draw('diag-rows', (tb) => {
  const st = dash.data('stations'), dg = dash.data('station_diag');
  if (st.status !== 'ok' || dg.status !== 'ok') { tb.replaceChildren(); return; }
  const name = new Map(st.data.map((s) => [s.station_id, s]));
  const [k, dir] = MT.diagSort;
  const rows = dg.data.map((r) => ({ ...r, station: name.get(r.station_id)?.station || r.station_id, status: name.get(r.station_id)?.status }))
    .filter((r) => MT.filtered([name.get(r.station_id) || {}]).length)
    .sort((a, b) => { const va = a[k], vb = b[k]; if (va === null || va === undefined) return 1; if (vb === null || vb === undefined) return -1; return (typeof va === 'number' ? va - vb : String(va).localeCompare(String(vb))) * dir; });
  tb.replaceChildren(...rows.map((r) => { const tr = document.createElement('tr'); tr.dataset.key = MT.key(r.station_id);
    tr.className = 'mt-click' + (r.station_id === MT.sel ? ' mt-sel' : ''); tr.addEventListener('click', () => MT.select(r.station_id));
    MT.td(tr, r.station); MT.td(tr, r.status);
    MT.td(tr, r.last_raw ? MT.fmtDay(MT.parseDay(r.last_raw)) : null); MT.td(tr, r.last_motus ? MT.fmtDay(MT.parseDay(r.last_motus)) : null);
    MT.td(tr, MT.fmtInt(r.raw_only_days), 'r'); MT.td(tr, MT.fmtInt(r.raw_days_after_motus), 'r');
    MT.td(tr, MT.fmtInt(r.longest_gap), 'r'); MT.td(tr, MT.fmtInt(r.gap_days_365), 'r');
    const og = MT.td(tr, r.ongoing_gap ? MT.fmtInt(r.ongoing_gap) : null, 'r'); if (r.ongoing_gap > 30) og.style.color = 'var(--color-bad)';
    MT.td(tr, MT.fmtInt(r.port_outages), 'r'); MT.td(tr, r.last_visit ? MT.fmtDay(MT.parseDay(r.last_visit)) : null); return tr; }));
});
