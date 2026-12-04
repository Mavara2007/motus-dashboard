// Raw receiver data from the shared drive: antenna activity, tag detections, beacon noise and photos.
MT.photoKind = 'all';
MT.rawTagSort = ['hours', -1];
MT.lightbox = null;

dash.calc('raw_station_summary', {
  title: 'Raw-data coverage per station',
  description: 'First and last day with radio pulses in the raw receiver files, weeks with any data, and ports seen, per station.',
  inputs: ['raw_weekly', 'raw_runs'],
  fn: (weekly, runs) => {
    const m = new Map();
    for (const r of runs) {
      let s = m.get(r.station_id);
      if (!s) { s = { station_id: r.station_id, first_raw: r.start, last_raw: r.end, ports: new Set(), weeks: new Set() }; m.set(r.station_id, s); }
      if (r.start < s.first_raw) s.first_raw = r.start;
      if (r.end > s.last_raw) s.last_raw = r.end;
      s.ports.add(r.antenna);
    }
    for (const w of weekly) { const s = m.get(w.station_id); if (s) s.weeks.add(w.week); }
    return [...m.values()].map((s) => ({ station_id: s.station_id, first_raw: s.first_raw, last_raw: s.last_raw,
      weeks_with_data: s.weeks.size, ports: [...s.ports].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).join(', ') }));
  },
});

{
  const prev = MT.select;
  MT.select = (id) => { prev(id); ['raw-fact', 'raw-activity', 'raw-tag-rows', 'raw-src', 'noise-chart', 'noise-rows', 'photo-gallery', 'photo-kinds'].forEach((n) => dash.draw(n)); };
}
document.querySelectorAll('#raw-tags-table th[data-sort]').forEach((th) => th.addEventListener('click', () => {
  const k = th.dataset.sort; MT.rawTagSort = [k, MT.rawTagSort[0] === k ? -MT.rawTagSort[1] : (['species', 'tag', 'source'].includes(k) ? 1 : -1)]; dash.draw('raw-tag-rows');
}));

dash.draw('raw-fact', (el) => {
  const s = MT.station(), d = dash.data('raw_station_summary');
  if (!s || d.status !== 'ok') { el.textContent = '—'; return; }
  const row = d.data.find((r) => r.station_id === s.station_id);
  const k = el.dataset.key;
  el.dataset.source = 'raw_station_summary'; el.dataset.field = k; el.dataset.where = 'station_id=' + encodeURIComponent(s.station_id);
  if (!row) { el.removeAttribute('data-source'); el.removeAttribute('data-field'); el.removeAttribute('data-where'); el.textContent = k === 'weeks_with_data' ? '0' : 'none'; return; }
  const v = row[k];
  el.textContent = ['first_raw', 'last_raw'].includes(k) ? MT.fmtDay(MT.parseDay(v)) : typeof v === 'number' ? MT.fmtInt(v) : (v || '—');
});

dash.draw('raw-activity', (el) => {
  const s = MT.station(), wk = dash.data('raw_weekly'), runs = dash.data('raw_runs'), dp = dash.data('deployments');
  if (wk.status === 'error') { MT.empty(el, 'Raw antenna activity could not load.'); return; }
  if (!s || wk.status !== 'ok' || runs.status !== 'ok' || dp.status !== 'ok') { el.replaceChildren(); return; }
  const rows = wk.data.filter((r) => r.station_id === s.station_id);
  if (!rows.length) { MT.empty(el, 'No raw receiver files for this station have been processed yet.'); return; }
  const deps = dp.data.filter((d) => d.station_id === s.station_id);
  const myRuns = runs.data.filter((r) => r.station_id === s.station_id);
  const ports = [...new Set(rows.map((r) => 'Port ' + r.port))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const lanes = ['Motus deployment', ...ports];
  const today = new Date();
  const x0 = d3.min([...rows.map((r) => MT.parseDay(r.week)), ...deps.map((d) => MT.parseDay(d.start))]);
  const W = el.clientWidth || 600, mL = 120, mR = 12, mT = 18, mB = 24, rowH = 20;
  const H = mT + lanes.length * rowH + mB;
  const x = d3.scaleUtc().domain([x0, today]).range([mL, W - mR]);
  const y = d3.scaleBand().domain(lanes).range([mT, H - mB]).padding(0.18);
  const svg = d3.create('svg').attr('class', 'mt-svg').attr('width', W).attr('height', H).attr('role', 'img')
    .attr('aria-label', 'Weekly hours with radio pulses on each port of ' + s.station + ', from raw receiver files');
  svg.append('g').attr('class', 'mt-axis').attr('transform', `translate(0,${H - mB})`).call(d3.axisBottom(x).ticks(Math.max(2, Math.floor((W - mL) / 90))).tickSizeOuter(0));
  svg.append('g').selectAll('text').data(lanes).join('text').attr('x', mL - 8).attr('y', (d) => y(d) + y.bandwidth() / 2 + 4).attr('text-anchor', 'end').text((d) => d);
  svg.append('g').selectAll('line').data(lanes).join('line').attr('x1', mL).attr('x2', W - mR)
    .attr('y1', (d) => y(d) + y.bandwidth() / 2).attr('y2', (d) => y(d) + y.bandwidth() / 2).style('stroke', 'var(--cds-chart-grid)');
  const tip = MT.tip(el);
  const serials = [...new Set(deps.map((d) => d.receiver_serial))];
  svg.append('g').selectAll('rect').data(deps).join('rect')
    .attr('x', (d) => x(MT.parseDay(d.start))).attr('y', y('Motus deployment'))
    .attr('width', (d) => Math.max(2, x(d.end ? MT.parseDay(d.end) : today) - x(MT.parseDay(d.start)))).attr('height', y.bandwidth()).attr('rx', 2)
    .style('fill', (d) => dash.colors[(serials.indexOf(d.receiver_serial) + 1) % dash.colors.length]).style('fill-opacity', 0.75)
    .on('mousemove', (ev, d) => tip.show(ev, [d.receiver_serial, d.receiver_type, MT.fmtDay(MT.parseDay(d.start)) + ' → ' + (d.end ? MT.fmtDay(MT.parseDay(d.end)) : 'present')]))
    .on('mouseleave', () => tip.hide());
  svg.append('g').selectAll('rect').data(rows).join('rect')
    .attr('x', (d) => x(MT.parseDay(d.week)))
    .attr('width', (d) => Math.max(1.2, x(d3.utcDay.offset(MT.parseDay(d.week), 7)) - x(MT.parseDay(d.week)) - 0.3))
    .attr('y', (d) => y('Port ' + d.port)).attr('height', y.bandwidth())
    .style('fill', dash.colors[0]).style('fill-opacity', (d) => 0.15 + 0.85 * Math.min(1, d.hours / 168))
    .on('mousemove', (ev, d) => tip.show(ev, ['Port ' + d.port + ' · week of ' + MT.fmtDay(MT.parseDay(d.week)),
      MT.fmtInt(d.hours) + ' of 168 hours with pulses', MT.fmtInt(d.pulses) + ' pulses']))
    .on('mouseleave', () => tip.hide());
  const rxl = MT.receiverLines ? MT.receiverLines(svg, deps, x, mT, H - mB) : [];
  const gaps = myRuns.length;
  const note = document.createElement('div'); note.className = 'mt-note'; note.style.marginTop = 'var(--cds-gap-sm)';
  note.textContent = gaps + ' separate stretches of port activity (breaks of more than 4 days split a stretch).';
  el.replaceChildren(svg.node(), el.querySelector('.mt-tip'), note);
  if (MT.fitLabels) MT.fitLabels(rxl, x);
});

dash.draw('raw-src', (ul) => {
  const s = MT.station(), src = dash.data('raw_sources');
  if (!s || src.status !== 'ok') { ul.replaceChildren(); return; }
  const files = src.data.filter((r) => r.station_id === s.station_id);
  if (!files.length) { const li = document.createElement('li'); li.textContent = 'None yet'; ul.replaceChildren(li); return; }
  ul.replaceChildren(...files.map((f) => { const li = document.createElement('li'); li.textContent = f.file; return li; }));
});

dash.draw('raw-tag-rows', (tb) => {
  const s = MT.station(), tg = dash.data('raw_tags');
  if (tg.status === 'error') { const tr = document.createElement('tr'); MT.td(tr, 'Raw tag detections could not load.').colSpan = 9; tb.replaceChildren(tr); return; }
  if (!s || tg.status !== 'ok') { tb.replaceChildren(); return; }
  const [k, dir] = MT.rawTagSort;
  const rows = tg.data.filter((r) => r.station_id === s.station_id)
    .sort((a, b) => { const va = a[k], vb = b[k]; if (va === null) return 1; if (vb === null) return -1; return (typeof va === 'number' ? va - vb : String(va).localeCompare(String(vb), undefined, { numeric: true })) * dir; });
  if (!rows.length) { const tr = document.createElement('tr'); MT.td(tr, 'No tag summary from raw files for this station yet.').colSpan = 9; tb.replaceChildren(tr); return; }
  tb.replaceChildren(...rows.map((r) => { const tr = document.createElement('tr'); tr.dataset.key = MT.key(r.station_id, r.source, r.tag_id);
    MT.td(tr, r.species); MT.td(tr, r.tag); MT.td(tr, r.source); MT.td(tr, r.first); MT.td(tr, r.last);
    MT.td(tr, MT.fmtInt(r.hours), 'r'); MT.td(tr, MT.fmtInt(r.bursts), 'r'); MT.td(tr, r.antennas); MT.td(tr, r.median_snr === null ? null : r.median_snr.toFixed(1), 'r'); return tr; }));
});

dash.draw('noise-chart', (el) => {
  const s = MT.station(), np = dash.data('noise_profile');
  if (np.status === 'error') { MT.empty(el, 'The noise profile could not load.'); return; }
  if (!s || np.status !== 'ok') { el.replaceChildren(); return; }
  const rows = np.data.filter((r) => r.station_id === s.station_id);
  if (!rows.length) { MT.empty(el, 'No test-beacon noise profile has been made for this station yet. Profiles exist for Prairie du Long and Kennekuk 1, 2, 5 and 6.'); return; }
  const ports = [...new Set(rows.map((r) => r.port))].sort((a, b) => a - b);
  const W = el.clientWidth || 500, H = 260, mL = 46, mR = 12, mT = 10, mB = 34;
  const x = d3.scaleLinear().domain([0, 23]).range([mL, W - mR]);
  const y = d3.scaleLinear().domain(d3.extent(rows, (r) => r.noise)).nice().range([H - mB, mT]);
  const svg = d3.create('svg').attr('class', 'mt-svg').attr('width', W).attr('height', H).attr('role', 'img')
    .attr('aria-label', 'Median noise floor by local hour for each port at ' + s.station);
  svg.append('g').attr('class', 'mt-grid').selectAll('line').data(y.ticks(5)).join('line').attr('x1', mL).attr('x2', W - mR).attr('y1', y).attr('y2', y);
  svg.append('g').attr('class', 'mt-axis').attr('transform', `translate(0,${H - mB})`).call(d3.axisBottom(x).ticks(Math.min(12, Math.floor((W - mL) / 40))).tickFormat((h) => h + ':00').tickSizeOuter(0));
  svg.append('g').attr('class', 'mt-axis').attr('transform', `translate(${mL},0)`).call(d3.axisLeft(y).ticks(5).tickSizeOuter(0));
  svg.append('text').attr('x', mL).attr('y', H - 4).text('Local hour (Central time)');
  const line = d3.line().x((d) => x(d.hour)).y((d) => y(d.noise));
  ports.forEach((p, i) => {
    const pts = rows.filter((r) => r.port === p).sort((a, b) => a.hour - b.hour);
    svg.append('path').datum(pts).attr('d', line).style('fill', 'none').style('stroke', dash.colors[i % dash.colors.length]).style('stroke-width', 2);
  });
  const tip = MT.tip(el);
  const guide = svg.append('line').attr('y1', mT).attr('y2', H - mB).style('stroke', 'var(--cds-chart-axis)').style('opacity', 0);
  svg.append('rect').attr('x', mL).attr('y', mT).attr('width', W - mL - mR).attr('height', H - mT - mB).style('fill', 'transparent')
    .on('mousemove', (ev) => {
      const h = Math.max(0, Math.min(23, Math.round(x.invert(d3.pointer(ev)[0]))));
      guide.attr('x1', x(h)).attr('x2', x(h)).style('opacity', 1);
      tip.show(ev, [h + ':00 local', ...ports.map((p) => { const r = rows.find((q) => q.port === p && q.hour === h); return 'Port ' + p + ': ' + (r ? r.noise.toFixed(1) + ' dB' : '—'); })]);
    })
    .on('mouseleave', () => { guide.style('opacity', 0); tip.hide(); });
  const leg = document.createElement('div'); leg.className = 'mt-legend';
  ports.forEach((p, i) => { const sp = document.createElement('span'); const sw = document.createElement('i'); sw.style.background = dash.colors[i % dash.colors.length]; sw.style.borderRadius = '2px'; sp.append(sw, 'Port ' + p); leg.appendChild(sp); });
  el.replaceChildren(svg.node(), el.querySelector('.mt-tip'), leg);
});

dash.draw('noise-rows', (tb) => {
  const s = MT.station(), ns = dash.data('noise_summary');
  if (!s || ns.status !== 'ok') { tb.replaceChildren(); return; }
  const rows = ns.data.filter((r) => r.station_id === s.station_id).sort((a, b) => a.port - b.port);
  if (!rows.length) { const tr = document.createElement('tr'); MT.td(tr, 'No noise profile for this station.').colSpan = 8; tb.replaceChildren(tr); return; }
  tb.replaceChildren(...rows.map((r) => { const tr = document.createElement('tr'); tr.dataset.key = MT.key(r.station_id, r.source, r.port);
    MT.td(tr, r.port); MT.td(tr, r.noise_median.toFixed(1), 'r'); MT.td(tr, r.noise_p05.toFixed(1) + ' to ' + r.noise_p95.toFixed(1), 'r');
    MT.td(tr, r.snr_median.toFixed(1), 'r'); MT.td(tr, r.loudest_hour + ':00', 'r'); MT.td(tr, r.rise_db.toFixed(1), 'r');
    MT.td(tr, MT.fmtInt(r.bursts), 'r'); MT.td(tr, r.first + ' → ' + r.last); return tr; }));
});

MT.photoKinds = ['Site photo', 'Field checklist', 'Receiver status screen', 'Motus diagnostic plot', 'Flyby plot', 'Voltage plot'];
dash.draw('photo-kinds', (el) => {
  const s = MT.station(), ph = dash.data('photos');
  if (!s || ph.status !== 'ok') { el.replaceChildren(); return; }
  const mine = ph.data.filter((p) => p.station_id === s.station_id);
  const kinds = MT.photoKinds.filter((k) => mine.some((p) => p.kind === k));
  if (MT.photoKind !== 'all' && !kinds.includes(MT.photoKind)) MT.photoKind = 'all';
  const mk = (val, label) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'mt-chip mt-kind' + (MT.photoKind === val ? ' mt-on' : '');
    b.textContent = label; b.addEventListener('click', () => { MT.photoKind = val; dash.draw('photo-kinds'); dash.draw('photo-gallery'); }); return b; };
  el.replaceChildren(...(mine.length ? [mk('all', 'All (' + mine.length + ')'), ...kinds.map((k) => mk(k, k + ' (' + mine.filter((p) => p.kind === k).length + ')'))] : []));
});

dash.draw('photo-gallery', {
  mount(el) {
    const grid = document.createElement('div'); grid.className = 'mt-gallery';
    const box = document.createElement('div'); box.className = 'mt-lightbox'; box.hidden = true;
    const img = document.createElement('img'); const cap = document.createElement('div'); cap.className = 'mt-lbcap';
    const close = document.createElement('button'); close.type = 'button'; close.className = 'mt-lbclose'; close.textContent = 'Close';
    box.append(close, img, cap);
    const hide = () => { box.hidden = true; img.removeAttribute('src'); };
    close.addEventListener('click', hide); box.addEventListener('click', (ev) => { if (ev.target === box) hide(); });
    const onKey = (ev) => { if (ev.key === 'Escape' && !box.hidden) hide(); };
    document.addEventListener('keydown', onKey);
    el.append(grid, box);
    return { grid, box, img, cap, onKey };
  },
  update(el, m) {
    const s = MT.station(), ph = dash.data('photos');
    if (ph.status === 'error') { m.grid.replaceChildren(); const d = document.createElement('div'); d.className = 'mt-empty'; d.textContent = 'Photos could not load.'; m.grid.appendChild(d); return; }
    if (!s || ph.status !== 'ok') { m.grid.replaceChildren(); return; }
    const rows = ph.data.filter((p) => p.station_id === s.station_id && (MT.photoKind === 'all' || p.kind === MT.photoKind))
      .sort((a, b) => MT.photoKinds.indexOf(a.kind) - MT.photoKinds.indexOf(b.kind) || String(b.taken || '').localeCompare(String(a.taken || '')));
    if (!rows.length) { const d = document.createElement('div'); d.className = 'mt-empty'; d.textContent = 'No photos or screenshots on the shared drive for this station yet.'; m.grid.replaceChildren(d); return; }
    m.grid.replaceChildren(...rows.map((p) => {
      const fig = document.createElement('figure'); fig.className = 'mt-photo'; fig.tabIndex = 0;
      const im = document.createElement('img'); im.loading = 'lazy'; im.alt = p.kind + ': ' + p.caption;
      if (String(p.url).startsWith('photos/')) im.src = p.url;
      const fc = document.createElement('figcaption');
      const k = document.createElement('b'); k.textContent = p.kind; const t = document.createElement('span'); t.textContent = ' · ' + (p.taken ? MT.fmtDay(MT.parseDay(p.taken)) : p.caption);
      fc.append(k, t); fig.append(im, fc);
      const open = () => { if (!String(p.url).startsWith('photos/')) return; m.img.src = p.url; m.img.alt = im.alt; m.cap.textContent = p.kind + ' · ' + p.caption + (p.taken ? ' · ' + p.taken : '') + ' — ' + p.original; m.box.hidden = false; };
      fig.addEventListener('click', open); fig.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') open(); });
      return fig;
    }));
  },
  unmount(el, m) { if (m) document.removeEventListener('keydown', m.onKey); },
});
