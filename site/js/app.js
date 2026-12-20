window.MT = { sel: null, network: 'all', status: 'all', showTest: false, tagQuery: '', tagSort: ['last_detected', -1], stSort: ['last_data', -1] };
const MT = window.MT;
MT.parseDay = d3.utcParse('%Y-%m-%d');
MT.parseTs = d3.utcParse('%Y-%m-%d %H:%M');
MT.fmtDay = d3.utcFormat('%b %-d, %Y');
MT.fmtInt = d3.format(',');
MT.fmtHrs = d3.format(',.1f');
MT.FRESH = { ok: 'var(--color-ok)', warn: 'var(--color-warn)', bad: 'var(--color-bad)', none: 'var(--color-fg-muted)' };

dash.calc('station_freshness', {
  title: 'Days since each station last sent data',
  description: 'Days from each station\'s last data on Motus to today, and the freshness class used for map colors.',
  inputs: ['stations'],
  fn: (stations) => {
    const today = new Date();
    return stations.map((s) => {
      const last = s.last_data ? new Date(s.last_data + 'T00:00:00Z') : null;
      const days = last ? Math.floor((today - last) / 86400000) : null;
      let fresh = 'none';
      if (s.status === 'Active' && days !== null) fresh = days <= 30 ? 'ok' : days <= 90 ? 'warn' : 'bad';
      return { station_id: s.station_id, days_since_data: days, freshness: fresh };
    });
  },
});

dash.calc('network_kpis', {
  title: 'Network summary',
  description: 'Station counts, animals and species detected for each network and all together, and the newest data date.',
  inputs: ['stations', 'tags', 'station_freshness'],
  fn: (stations, tags, freshness) => {
    const nets = ['All networks', ...new Set(stations.map((s) => s.network))];
    return nets.map((net) => {
    const sts = net === 'All networks' ? stations : stations.filter((s) => s.network === net);
    const ids = new Set(sts.map((s) => s.station_id));
    const real = tags.filter((t) => t.test_tag === 'No' && ids.has(t.station_id));
    const animals = new Set(real.map((t) => t.tag)).size;
    const species = new Set(real.map((t) => t.species).filter((s) => s !== 'Unknown species' && s !== 'Test tag')).size;
    let newest = null, newestSt = null;
    for (const s of sts) if (s.last_data && (!newest || s.last_data > newest)) { newest = s.last_data; newestSt = s.station; }
    const fr = new Map(freshness.map((f) => [f.station_id, f]));
    const active = sts.filter((s) => s.status === 'Active');
    const silent90 = active.filter((s) => { const f = fr.get(s.station_id); return !f || f.days_since_data === null || f.days_since_data > 90; }).length;
    return { network: net, total: sts.length, active: active.length, animals, species, silent90, newest, newest_station: newestSt };
    });
  },
});

dash.calc('station_species', {
  title: 'Animals per species at each station',
  description: 'Distinct tags of each species detected at each station, test tags excluded.',
  inputs: ['tags'],
  fn: (tags) => {
    const m = new Map();
    for (const t of tags) {
      if (t.test_tag !== 'No') continue;
      const k = t.station_id + '|' + t.species;
      let r = m.get(k);
      if (!r) { r = { station_id: t.station_id, species: t.species, animals: 0, hours_detected: 0 }; m.set(k, r); }
      r.animals += 1; r.hours_detected += t.hours_detected;
    }
    return [...m.values()].map((r) => ({ ...r, hours_detected: Math.round(r.hours_detected * 10) / 10 }));
  },
});

MT.station = () => {
  const s = dash.data('stations');
  if (s.status !== 'ok') return null;
  if (!MT.sel) {
    const act = s.data.filter((x) => x.status === 'Active');
    act.sort((a, b) => b.animals_detected - a.animals_detected);
    MT.sel = (act[0] || s.data[0]).station_id;
  }
  return s.data.find((x) => x.station_id === MT.sel) || null;
};
MT.select = (id) => {
  MT.sel = String(id);
  ['station-pick', 'fact', 'fresh-chip', 'map', 'antenna-chart', 'species-bars', 'hw-rows', 'tag-rows', 'visit-rows', 'gantt', 'station-rows'].forEach((n) => dash.draw(n));
};
MT.freshMap = () => {
  const f = dash.data('station_freshness');
  return new Map((f.status === 'ok' ? f.data : []).map((r) => [r.station_id, r]));
};
MT.filtered = (rows) => rows.filter((s) => (MT.status === 'all' || s.status === MT.status) && (MT.network === 'all' || s.network === MT.network));
MT.tip = (el) => {
  const t = document.createElement('div'); t.className = 'mt-tip'; t.hidden = true; el.appendChild(t);
  return {
    show(ev, lines) {
      t.replaceChildren(...lines.map((l, i) => { const d = document.createElement('div'); if (i === 0) { const b = document.createElement('b'); b.textContent = l; d.appendChild(b); } else d.textContent = l; return d; }));
      t.hidden = false;
      const r = el.getBoundingClientRect();
      let x = ev.clientX - r.left + 12, y = ev.clientY - r.top + 12;
      if (x + t.offsetWidth > el.clientWidth) x = ev.clientX - r.left - t.offsetWidth - 12;
      if (x < 0) x = 4;
      t.style.left = x + 'px'; t.style.top = y + 'px';
    },
    hide() { t.hidden = true; },
  };
};
MT.empty = (el, text) => { const d = document.createElement('div'); d.className = 'mt-empty'; d.textContent = text; el.replaceChildren(d); };
MT.td = (tr, v, cls) => { const td = document.createElement('td'); td.textContent = v === null || v === undefined || v === '' ? '—' : v; if (cls) td.className = cls; tr.appendChild(td); return td; };
MT.key = (...parts) => parts.map((p) => encodeURIComponent(String(p))).join(',');
MT.fit = (node, w) => { if (!node || !node.getComputedTextLength) return; const full = node.__full || (node.__full = node.textContent); node.textContent = full; if (node.getComputedTextLength() <= w) return; let t = full; while (t.length > 1 && node.getComputedTextLength() > w) { t = t.slice(0, -1); node.textContent = t + '…'; } if (!node.querySelector('title')) { const ti = document.createElementNS('http://www.w3.org/2000/svg', 'title'); ti.textContent = full; node.appendChild(ti); } };
MT.declutter = (nodes, keep) => { const boxes = []; if (keep) { try { boxes.push(keep.getBBox()); } catch (e) {} } nodes.forEach((n) => { if (n === keep) return; let b; try { b = n.getBBox(); } catch (e) { return; } if (!b.width) return; const hit = boxes.some((o) => b.x < o.x + o.width + 4 && o.x < b.x + b.width + 4 && b.y < o.y + o.height && o.y < b.y + b.height); if (hit) n.style.display = 'none'; else boxes.push(b); }); };

document.querySelectorAll('#mt-network').forEach((sel) => sel.addEventListener('change', () => { MT.network = sel.value; ['kpi', 'map', 'gantt', 'station-rows', 'diag-rows'].forEach((n) => dash.draw(n)); }));
document.querySelectorAll('#mt-status').forEach((sel) => sel.addEventListener('change', () => { MT.status = sel.value; ['map', 'gantt', 'station-rows', 'diag-rows'].forEach((n) => dash.draw(n)); }));
document.querySelectorAll('#mt-showtest').forEach((cb) => cb.addEventListener('change', () => { MT.showTest = cb.checked; dash.draw('tag-rows'); }));
document.querySelectorAll('#mt-tagsearch').forEach((inp) => inp.addEventListener('input', () => { MT.tagQuery = inp.value.trim().toLowerCase(); dash.draw('tag-rows'); }));
document.querySelectorAll('#tags-table th[data-sort]').forEach((th) => th.addEventListener('click', () => { const k = th.dataset.sort; MT.tagSort = [k, MT.tagSort[0] === k ? -MT.tagSort[1] : (k === 'species' ? 1 : -1)]; dash.draw('tag-rows'); }));
document.querySelectorAll('#stations-table th[data-sort]').forEach((th) => th.addEventListener('click', () => { const k = th.dataset.sort; MT.stSort = [k, MT.stSort[0] === k ? -MT.stSort[1] : (['station', 'network', 'region', 'status', 'receiver_type'].includes(k) ? 1 : -1)]; dash.draw('station-rows'); }));


dash.draw('kpi', (el) => {
  const k = dash.data('network_kpis');
  el.classList.toggle('dash-skeleton', k.status === 'loading');
  const net = MT.network === 'all' ? 'All networks' : MT.network;
  const row = k.status === 'ok' && k.data ? k.data.find((r) => r.network === net) : null;
  if (!row) { el.textContent = '—'; return; }
  el.dataset.where = 'network=' + encodeURIComponent(net);
  const v = el.dataset.key === 'network' ? (net === 'All networks' ? 'all four networks' : net) : row[el.dataset.key];
  if (el.dataset.key === 'newest') el.textContent = v ? MT.fmtDay(MT.parseDay(v)) : '—';
  else if (typeof v === 'number') el.textContent = MT.fmtInt(v);
  else el.textContent = v ?? '—';
});

dash.draw('station-pick', (sel) => {
  const s = dash.data('stations');
  if (s.status !== 'ok') { sel.replaceChildren(); return; }
  const cur = MT.station();
  const groups = d3.groups(s.data, (x) => x.network);
  sel.replaceChildren(...groups.map(([net, list]) => {
    const og = document.createElement('optgroup'); og.label = net;
    list.sort((a, b) => (a.status === b.status ? a.station.localeCompare(b.station) : a.status === 'Active' ? -1 : 1));
    og.append(...list.map((x) => new Option(x.station + (x.status !== 'Active' ? ' (' + x.status.toLowerCase() + ')' : ''), x.station_id)));
    return og;
  }));
  if (cur) sel.value = cur.station_id;
  sel.onchange = () => MT.select(sel.value);
});

dash.draw('fact', (el) => {
  const s = MT.station();
  const key = el.dataset.key;
  if (!s) { el.textContent = '—'; return; }
  const where = 'station_id=' + encodeURIComponent(s.station_id);
  el.dataset.source = 'stations'; el.dataset.where = where;
  let v = s[key];
  el.dataset.field = key;
  if (key === 'latlon') { el.dataset.field = 'lat'; v = s.lat.toFixed(4) + ', ' + s.lon.toFixed(4); }
  else if (['deployed', 'last_data', 'last_tag_detection', 'last_visit'].includes(key) && v) v = MT.fmtDay(MT.parseDay(v));
  else if (typeof v === 'number') v = MT.fmtInt(v);
  if (key === 'station_id' && String(s.station_id).startsWith('pending')) v = 'Pending registration';
  el.textContent = v === null || v === undefined || v === '' ? '—' : v;
});

dash.draw('fresh-chip', (el) => {
  const s = MT.station();
  const f = MT.freshMap().get(s ? s.station_id : '');
  if (!s || !f) { el.replaceChildren(); return; }
  const chip = document.createElement('span');
  chip.className = 'mt-chip ' + (f.freshness === 'none' ? '' : f.freshness);
  chip.dataset.source = 'station_freshness'; chip.dataset.field = 'days_since_data'; chip.dataset.where = 'station_id=' + encodeURIComponent(s.station_id);
  chip.textContent = f.days_since_data === null ? 'No data yet' : (s.status !== 'Active' ? s.status + ' · ' : '') + MT.fmtInt(f.days_since_data) + ' days since last data';
  el.replaceChildren(chip);
});

dash.draw('map', (el) => {
  const st = dash.data('stations'), bm = dash.data('basemap');
  if (st.status === 'error' || bm.status === 'error') { MT.empty(el, 'The station map could not load.'); return; }
  if (st.status !== 'ok' || bm.status !== 'ok') { el.replaceChildren(); return; }
  const fr = MT.freshMap();
  const rows = MT.filtered(st.data).filter((s) => s.status === 'Active');   // inactive stations are left off the map
  const W = el.clientWidth || 360;
  const H = Math.max(380, Math.min(640, Math.round(W * 1.25)));
  if (!rows.length) { MT.empty(el, 'No stations match these filters.'); return; }
  const fitTo = rows.map((s) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [s.lon, s.lat] } }));
  if (MT.network === 'Illinois (354)') fitTo.push(bm.data.features.find((f) => f.properties.name === 'Illinois'));
  const ext = d3.geoBounds({ type: 'FeatureCollection', features: fitTo });
  const padLon = Math.max(0.6, (ext[1][0] - ext[0][0]) * 0.12), padLat = Math.max(0.4, (ext[1][1] - ext[0][1]) * 0.12);
  const box = { type: 'Feature', geometry: { type: 'MultiPoint', coordinates: [[ext[0][0] - padLon, ext[0][1] - padLat], [ext[1][0] + padLon, ext[1][1] + padLat]] } };
  const proj = d3.geoMercator().fitExtent([[12, 12], [W - 12, H - 12]], box);
  const path = d3.geoPath(proj);
  const svg = d3.create('svg').attr('class', 'mt-svg').attr('width', W).attr('height', H).attr('role', 'img')
    .attr('aria-label', 'Map of Motus stations colored by time since last data');
  svg.append('defs').append('clipPath').attr('id', 'mt-mapclip').append('rect').attr('width', W).attr('height', H);
  const clipG = svg.append('g').attr('clip-path', 'url(#mt-mapclip)');
  const zg = clipG.append('g').attr('class', 'mt-zoomg');
  zg.append('g').selectAll('path').data(bm.data.features).join('path').attr('d', path)
    .attr('vector-effect', 'non-scaling-stroke')
    .style('fill', 'var(--color-bg)')
    .style('stroke', 'var(--cds-chart-axis)').style('stroke-width', (d) => d.properties.kind === 'country' ? 0.9 : 0.5);
  zg.append('g').selectAll('text').data(bm.data.features.filter((f) => f.properties.kind !== 'state' || ['Minnesota', 'Ohio', 'Texas', 'Florida', 'Arkansas', 'Tennessee'].includes(f.properties.name))).join('text').attr('class', 'mt-bml')
    .attr('x', (d) => path.centroid(d)[0]).attr('y', (d) => path.centroid(d)[1]).attr('text-anchor', 'middle')
    .style('opacity', (d) => { const c = path.centroid(d); return c[0] > 20 && c[0] < W - 20 && c[1] > 12 && c[1] < H - 8 ? 0.7 : 0; })
    .text((d) => d.properties.name);
  const r = () => 6;   // every station dot is the same size
  const tip = MT.tip(el);
  const sorted = [...rows].sort((a, b) => b.animals_detected - a.animals_detected);
  const g = zg.append('g');
  g.selectAll('circle').data(sorted).join('circle')
    .attr('cx', (d) => proj([d.lon, d.lat])[0]).attr('cy', (d) => proj([d.lon, d.lat])[1])
    .attr('r', (d) => r(d.animals_detected))
    .style('fill', (d) => { const f = fr.get(d.station_id); return f && f.freshness !== 'none' ? MT.FRESH[f.freshness] : 'transparent'; })
    .style('fill-opacity', 0.8)
    .style('stroke', (d) => d.station_id === MT.sel ? 'var(--color-fg)' : (fr.get(d.station_id)?.freshness === 'none' ? 'var(--color-fg-muted)' : 'var(--color-panel)'))
    .style('stroke-width', (d) => d.station_id === MT.sel ? 2.5 : 1.2)
    .style('cursor', 'pointer')
    .on('mousemove', (ev, d) => {
      const f = fr.get(d.station_id);
      tip.show(ev, [d.station, d.status + (d.region ? ' · ' + d.region : ''),
        'Last data: ' + (d.last_data ? MT.fmtDay(MT.parseDay(d.last_data)) + (f && f.days_since_data !== null ? ' (' + f.days_since_data + ' days ago)' : '') : 'none yet'),
        MT.fmtInt(d.animals_detected) + ' animals · ' + d.species_detected + ' species detected']);
    })
    .on('mouseleave', () => tip.hide())
    .on('click', (ev, d) => MT.select(d.station_id));
  // station names, shown once zoomed in far enough to read them
  const lab = zg.append('g').attr('class', 'mt-stlabels').style('pointer-events', 'none').style('display', 'none');
  lab.selectAll('text').data(sorted.filter((d) => d.station_id !== MT.sel)).join('text')
    .attr('class', 'mt-stlabel').style('fill', 'var(--color-fg)').style('paint-order', 'stroke').style('stroke', 'var(--color-panel)')
    .text((d) => d.station);
  const sel = rows.find((d) => d.station_id === MT.sel);
  if (sel) {
    const p = proj([sel.lon, sel.lat]);
    const right = p[0] < W * 0.6;
    zg.append('text').attr('class', 'mt-sellabel').attr('x', right ? p[0] + r(sel.animals_detected) + 4 : p[0] - r(sel.animals_detected) - 4).attr('y', p[1] + 4)
      .attr('text-anchor', right ? 'start' : 'end')
      .style('fill', 'var(--color-fg)').style('font-weight', 600).style('paint-order', 'stroke').style('stroke', 'var(--color-panel)').style('stroke-width', 3).text(sel.station);
  }
  // ---- zoom and pan (scroll wheel / pinch / drag, or the + − buttons) ----
  const zkey = [MT.network, MT.status, MT.showTest, W].join('|');
  if (MT.mapZoomKey !== zkey) { MT.mapZoom = d3.zoomIdentity; MT.mapZoomKey = zkey; }
  const applyZoom = (t) => {
    zg.attr('transform', t);
    const k = t.k;
    g.selectAll('circle').attr('r', (d) => r(d.animals_detected) / Math.sqrt(k))
      .style('stroke-width', (d) => (d.station_id === MT.sel ? 2.5 : 1.2) / k);
    zg.selectAll('text').style('font-size', (11 / k) + 'px');
    zg.selectAll('.mt-sellabel').style('stroke-width', 3 / k)
      .attr('x', function () { const d = sel; if (!d) return null; const p = proj([d.lon, d.lat]); const rr = r(d.animals_detected) / Math.sqrt(k) + 4 / k; return this.getAttribute('text-anchor') === 'end' ? p[0] - rr : p[0] + rr; })
      .attr('y', () => sel ? proj([sel.lon, sel.lat])[1] + 4 / k : null);
    zg.selectAll('.mt-bml').style('display', k > 3 ? 'none' : null);
    lab.style('display', k >= 4 ? null : 'none');
    if (k >= 4) {
      lab.selectAll('text').style('display', null).style('stroke-width', 3 / k)
        .attr('x', (d) => proj([d.lon, d.lat])[0] + r(d.animals_detected) / Math.sqrt(k) + 3 / k)
        .attr('y', (d) => proj([d.lon, d.lat])[1] + 4 / k);
      MT.declutter([...lab.node().querySelectorAll('text')], svg.node().querySelector('.mt-sellabel'));
    }
  };
  const zoom = d3.zoom().scaleExtent([1, 60]).translateExtent([[0, 0], [W, H]]).extent([[0, 0], [W, H]])
    .on('zoom', (ev) => { MT.mapZoom = ev.transform; applyZoom(ev.transform); });
  svg.call(zoom).on('dblclick.zoom', null);
  svg.call(zoom.transform, MT.mapZoom);
  const ctl = document.createElement('div');
  ctl.className = 'mt-zoomctl';
  ctl.style.cssText = 'position:absolute;top:8px;right:8px;display:flex;flex-direction:column;gap:4px;z-index:2';
  const btn = (label, title, fn) => {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = label; b.title = title; b.setAttribute('aria-label', title);
    b.style.cssText = 'width:28px;height:28px;border-radius:6px;border:1px solid var(--color-border-line);background:var(--color-panel);color:var(--color-fg);font:600 15px/1 var(--font-anthropic-sans);cursor:pointer;padding:0';
    b.addEventListener('click', fn); ctl.appendChild(b);
  };
  btn('+', 'Zoom in', () => svg.transition().duration(250).call(zoom.scaleBy, 2));
  btn('−', 'Zoom out', () => svg.transition().duration(250).call(zoom.scaleBy, 0.5));
  btn('⟲', 'Reset zoom', () => svg.transition().duration(250).call(zoom.transform, d3.zoomIdentity));
  el.style.position = 'relative';
  el.replaceChildren(svg.node(), ctl, el.querySelector('.mt-tip') || document.createElement('span'));
  const sl = svg.node().querySelector('.mt-sellabel');
  if (MT.mapZoom.k === 1) MT.declutter([...svg.node().querySelectorAll('.mt-bml')], sl);
});

dash.draw('antenna-chart', (el) => {
  const s = MT.station();
  const an = dash.data('antenna'), dp = dash.data('deployments'), vi = dash.data('visits');
  if (an.status === 'error') { MT.empty(el, 'Antenna activity could not load.'); return; }
  if (!s || an.status !== 'ok' || dp.status !== 'ok' || vi.status !== 'ok') { el.replaceChildren(); return; }
  const runs = an.data.filter((r) => r.station_id === s.station_id);
  const deps = dp.data.filter((d) => d.station_id === s.station_id);
  const visits = vi.data.filter((v) => v.station_id === s.station_id && v.date);
  if (!runs.length && !deps.length) { MT.empty(el, 'Motus has no antenna activity for this station yet.'); return; }
  const today = new Date();
  const starts = [...runs.map((r) => MT.parseDay(r.start)), ...deps.map((d) => MT.parseDay(d.start)), ...visits.map((v) => MT.parseDay(v.date))].filter(Boolean);
  const x0 = d3.min(starts), x1 = today;
  const ants = [...new Set(runs.map((r) => r.antenna))].sort((a, b) => (a === 'Receiver' ? -1 : b === 'Receiver' ? 1 : a.localeCompare(b, undefined, { numeric: true })));
  const rowsAll = ['Deployment', 'Field visits', ...ants];
  const W = el.clientWidth || 600;
  const mL = 96, mR = 12, mT = 18, mB = 24, rowH = 20;
  const H = mT + rowsAll.length * rowH + mB;
  const x = d3.scaleUtc().domain([x0, x1]).range([mL, W - mR]);
  const y = d3.scaleBand().domain(rowsAll).range([mT, H - mB]).padding(0.22);
  const density = (r) => r.pulses / Math.max(1, r.active_days);
  const maxD = d3.max(runs, density) || 1;
  const op = d3.scaleLog().domain([1, Math.max(2, maxD)]).range([0.25, 1]).clamp(true);
  const svg = d3.create('svg').attr('class', 'mt-svg').attr('width', W).attr('height', H).attr('role', 'img')
    .attr('aria-label', 'Timeline of antenna activity, receiver deployments and field visits at ' + s.station);
  svg.append('g').attr('class', 'mt-axis').attr('transform', `translate(0,${H - mB})`).call(d3.axisBottom(x).ticks(Math.max(2, Math.floor((W - mL) / 90))).tickSizeOuter(0));
  svg.append('g').selectAll('line').data(rowsAll).join('line').attr('x1', mL).attr('x2', W - mR)
    .attr('y1', (d) => y(d) + y.bandwidth() / 2).attr('y2', (d) => y(d) + y.bandwidth() / 2).style('stroke', 'var(--cds-chart-grid)');
  svg.append('g').selectAll('text').data(rowsAll).join('text').attr('x', mL - 8).attr('y', (d) => y(d) + y.bandwidth() / 2 + 4).attr('text-anchor', 'end').text((d) => d);
  const tip = MT.tip(el);
  const serials = [...new Set(deps.map((d) => d.receiver_serial))];
  svg.append('g').selectAll('rect').data(deps).join('rect')
    .attr('x', (d) => x(MT.parseDay(d.start))).attr('y', y('Deployment'))
    .attr('width', (d) => Math.max(2, x(d.end ? MT.parseDay(d.end) : today) - x(MT.parseDay(d.start))))
    .attr('height', y.bandwidth()).attr('rx', 2)
    .style('fill', (d) => dash.colors[(serials.indexOf(d.receiver_serial) + 1) % dash.colors.length]).style('fill-opacity', 0.75)
    .on('mousemove', (ev, d) => tip.show(ev, [d.receiver_serial, d.receiver_type + ' · ' + (d.antennas ?? '?') + ' antennas',
      MT.fmtDay(MT.parseDay(d.start)) + ' → ' + (d.end ? MT.fmtDay(MT.parseDay(d.end)) : 'present')]))
    .on('mouseleave', () => tip.hide());
  svg.append('g').selectAll('line').data(visits).join('line')
    .attr('x1', (d) => x(MT.parseDay(d.date))).attr('x2', (d) => x(MT.parseDay(d.date)))
    .attr('y1', y('Field visits')).attr('y2', y('Field visits') + y.bandwidth())
    .style('stroke', 'var(--color-fg)').style('stroke-width', 2)
    .on('mousemove', (ev, d) => tip.show(ev, ['Field visit ' + MT.fmtDay(MT.parseDay(d.date)), d.checker ? 'By ' + d.checker : '', d.notes ? d.notes.slice(0, 160) : ''].filter(Boolean)))
    .on('mouseleave', () => tip.hide());
  svg.append('g').selectAll('rect').data(runs).join('rect')
    .attr('x', (d) => x(MT.parseDay(d.start)))
    .attr('width', (d) => Math.max(1.5, x(d3.utcDay.offset(MT.parseDay(d.end), 1)) - x(MT.parseDay(d.start))))
    .attr('y', (d) => y(d.antenna)).attr('height', y.bandwidth())
    .style('fill', dash.colors[0]).style('fill-opacity', (d) => (d.pulses > 0 ? op(Math.max(1, density(d))) : 0.15))
    .on('mousemove', (ev, d) => tip.show(ev, [d.antenna, MT.fmtDay(MT.parseDay(d.start)) + ' → ' + MT.fmtDay(MT.parseDay(d.end)),
      MT.fmtInt(d.active_days) + ' active days', MT.fmtInt(d.pulses) + ' pulses (' + MT.fmtInt(Math.round(density(d))) + '/day)']))
    .on('mouseleave', () => tip.hide());
  const rxl = MT.receiverLines ? MT.receiverLines(svg, deps, x, mT, H - mB) : [];
  el.replaceChildren(svg.node(), el.querySelector('.mt-tip'));
  if (MT.fitLabels) MT.fitLabels(rxl, x);
});

dash.draw('species-bars', (el) => {
  const s = MT.station(), sp = dash.data('station_species');
  if (sp.status === 'error') { MT.empty(el, 'Species could not load.'); return; }
  if (!s || sp.status !== 'ok') { el.replaceChildren(); return; }
  const rows = sp.data.filter((r) => r.station_id === s.station_id).sort((a, b) => b.animals - a.animals || a.species.localeCompare(b.species));
  if (!rows.length) { MT.empty(el, 'No tagged animals detected at this station yet.'); return; }
  const top = rows.slice(0, 15);
  const W = el.clientWidth || 340, rowH = 22;
  const meas = d3.create('svg').attr('class', 'mt-svg');
  el.appendChild(meas.node());
  const tw = d3.max(top, (d) => { const t = meas.append('text').text(d.species); return t.node().getComputedTextLength(); }) || 100;
  meas.remove();
  const mL = Math.min(W * 0.5, tw + 10), mR = 40;
  const H = top.length * rowH + 4;
  const x = d3.scaleLinear().domain([0, d3.max(top, (d) => d.animals)]).range([mL, W - mR]);
  const svg = d3.create('svg').attr('class', 'mt-svg').attr('width', W).attr('height', H).attr('role', 'img')
    .attr('aria-label', 'Tagged animals per species detected at ' + s.station);
  const tip = MT.tip(el);
  const g = svg.selectAll('g').data(top).join('g').attr('transform', (d, i) => `translate(0,${i * rowH})`);
  g.append('text').attr('class', 'mt-splabel').attr('x', mL - 8).attr('y', rowH / 2 + 4).attr('text-anchor', 'end').text((d) => d.species);
  g.append('rect').attr('x', mL).attr('y', 4).attr('height', rowH - 8).attr('width', (d) => Math.max(1, x(d.animals) - mL)).attr('rx', 2)
    .style('fill', dash.colors[0])
    .on('mousemove', (ev, d) => tip.show(ev, [d.species, MT.fmtInt(d.animals) + ' animals', MT.fmtHrs(d.hours_detected) + ' hours detected in total']))
    .on('mouseleave', () => tip.hide());
  g.append('text').attr('x', (d) => x(d.animals) + 4).attr('y', rowH / 2 + 4).style('fill', 'var(--color-fg)').text((d) => d.animals);
  const nodes = [svg.node(), el.querySelector('.mt-tip')];
  if (rows.length > top.length) { const p = document.createElement('div'); p.className = 'mt-note'; p.textContent = 'Plus ' + (rows.length - top.length) + ' more species — see the tag table below.'; nodes.push(p); }
  el.replaceChildren(...nodes);
  el.querySelectorAll('.mt-splabel').forEach((n) => MT.fit(n, mL - 12));
});

dash.draw('hw-rows', (tb) => {
  const s = MT.station(), hw = dash.data('antenna_hw');
  if (!s || hw.status !== 'ok') { tb.replaceChildren(); return; }
  const rows = hw.data.filter((r) => r.station_id === s.station_id).sort((a, b) => String(a.port).localeCompare(String(b.port), undefined, { numeric: true }));
  if (!rows.length) { const tr = document.createElement('tr'); const td = MT.td(tr, 'No antennas registered for the current deployment.'); td.colSpan = 5; tb.replaceChildren(tr); return; }
  tb.replaceChildren(...rows.map((r) => { const tr = document.createElement('tr'); tr.dataset.key = MT.key(r.station_id, r.port);
    MT.td(tr, r.port); MT.td(tr, r.antenna_type); MT.td(tr, r.bearing, 'r'); MT.td(tr, r.height_m, 'r'); MT.td(tr, r.freq, 'r'); return tr; }));
});

dash.draw('tag-rows', (tb) => {
  const s = MT.station(), tg = dash.data('tags');
  if (tg.status === 'error') { const tr = document.createElement('tr'); const td = MT.td(tr, 'Tag detections could not load.'); td.colSpan = 7; tb.replaceChildren(tr); return; }
  if (!s || tg.status !== 'ok') { tb.replaceChildren(); return; }
  const q = MT.tagQuery;
  let rows = tg.data.filter((r) => r.station_id === s.station_id && (MT.showTest || r.test_tag === 'No') && (!q || r.species.toLowerCase().includes(q) || String(r.tag).includes(q)));
  const [k, dir] = MT.tagSort;
  rows = rows.sort((a, b) => { const va = a[k], vb = b[k]; return (typeof va === 'number' ? va - vb : String(va).localeCompare(String(vb), undefined, { numeric: true })) * dir; });
  if (!rows.length) { const tr = document.createElement('tr'); const td = MT.td(tr, 'No tags detected at this station' + (q ? ' match that filter.' : ' yet.')); td.colSpan = 7; tb.replaceChildren(tr); return; }
  tb.replaceChildren(...rows.map((r) => { const tr = document.createElement('tr'); tr.dataset.key = MT.key(r.station_id, r.tag);
    MT.td(tr, r.species + (r.test_tag === 'Yes' ? ' (test)' : '')); MT.td(tr, r.tag); MT.td(tr, r.tag_project); MT.td(tr, r.first_detected); MT.td(tr, r.last_detected);
    MT.td(tr, MT.fmtInt(r.visits), 'r'); MT.td(tr, MT.fmtHrs(r.hours_detected), 'r'); return tr; }));
});

dash.draw('visit-rows', (tb) => {
  const s = MT.station(), vi = dash.data('visits');
  if (!s || vi.status !== 'ok') { tb.replaceChildren(); return; }
  const rows = vi.data.filter((v) => v.station_id === s.station_id).sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  if (!rows.length) { const tr = document.createElement('tr'); const td = MT.td(tr, 'No field visits logged for this station.'); td.colSpan = 7; tb.replaceChildren(tr); return; }
  tb.replaceChildren(...rows.map((v) => { const tr = document.createElement('tr'); tr.dataset.key = MT.key(v.visit_id);
    MT.td(tr, v.date ? MT.fmtDay(MT.parseDay(v.date)) : 'Undated'); MT.td(tr, v.checker); MT.td(tr, v.receiver_id); MT.td(tr, v.swr); MT.td(tr, v.impedance);
    MT.td(tr, v.notes, 'mt-wrap'); MT.td(tr, v.optimization, 'mt-wrap'); return tr; }));
});

dash.draw('gantt-legend', (el) => {
  const types = ['SensorGnome', 'Sigma Eight', 'CTT SensorStation'];
  el.replaceChildren(...types.map((t, i) => { const s = document.createElement('span'); const sw = document.createElement('i'); sw.style.background = dash.colors[i]; sw.style.borderRadius = '2px'; s.append(sw, t); return s; }),
    (() => { const s = document.createElement('span'); const sw = document.createElement('i'); sw.style.background = 'var(--color-fg)'; s.append(sw, 'Last data received'); return s; })());
});

dash.draw('gantt', (el) => {
  const st = dash.data('stations'), dp = dash.data('deployments'), vi = dash.data('visits');
  if (st.status === 'error' || dp.status === 'error') { MT.empty(el, 'The deployment timeline could not load.'); return; }
  if (st.status !== 'ok' || dp.status !== 'ok' || vi.status !== 'ok') { el.replaceChildren(); return; }
  const types = ['SensorGnome', 'Sigma Eight', 'CTT SensorStation'];
  const rows = MT.filtered(st.data).filter((s) => s.deployed || dp.data.some((d) => d.station_id === s.station_id))
    .sort((a, b) => String(a.deployed || '9').localeCompare(String(b.deployed || '9')) || a.station.localeCompare(b.station));
  if (!rows.length) { MT.empty(el, 'No stations match this filter.'); return; }
  const today = new Date();
  const W = el.clientWidth || 700, rowH = 17;
  const meas = d3.create('svg').attr('class', 'mt-svg'); el.appendChild(meas.node());
  const tw = d3.max(rows, (d) => meas.append('text').text(d.station).node().getComputedTextLength()) || 120; meas.remove();
  const mL = Math.min(Math.round(W * 0.38), tw + 12), mR = 12, mT = 4, mB = 24;
  const H = mT + rows.length * rowH + mB;
  const x = d3.scaleUtc().domain([d3.min(dp.data, (d) => MT.parseDay(d.start)), today]).range([mL, W - mR]);
  const y = d3.scaleBand().domain(rows.map((r) => r.station_id)).range([mT, H - mB]).padding(0.25);
  const svg = d3.create('svg').attr('class', 'mt-svg').attr('width', W).attr('height', H).attr('role', 'img')
    .attr('aria-label', 'Gantt chart of receiver deployments at every station');
  svg.append('g').attr('class', 'mt-axis').attr('transform', `translate(0,${H - mB})`).call(d3.axisBottom(x).ticks(Math.max(2, Math.floor((W - mL) / 80))).tickSizeOuter(0));
  svg.append('g').attr('class', 'mt-grid').call((g) => g.selectAll('line').data(x.ticks(Math.max(2, Math.floor((W - mL) / 80)))).join('line')
    .attr('x1', (d) => x(d)).attr('x2', (d) => x(d)).attr('y1', mT).attr('y2', H - mB));
  const tip = MT.tip(el);
  svg.append('g').selectAll('rect.mt-selrow').data(rows.filter((r) => r.station_id === MT.sel)).join('rect')
    .attr('x', 0).attr('width', W).attr('y', (d) => y(d.station_id) - 2).attr('height', y.bandwidth() + 4).style('fill', 'var(--color-bg)');
  svg.append('g').selectAll('text').data(rows).join('text').attr('class', 'mt-rowlabel')
    .attr('x', mL - 8).attr('y', (d) => y(d.station_id) + y.bandwidth() / 2 + 4).attr('text-anchor', 'end')
    .style('fill', (d) => d.station_id === MT.sel ? 'var(--color-fg)' : null).style('font-weight', (d) => d.station_id === MT.sel ? 600 : null)
    .text((d) => d.station).on('click', (ev, d) => MT.select(d.station_id));
  const ids = new Set(rows.map((r) => r.station_id));
  svg.append('g').selectAll('rect').data(dp.data.filter((d) => ids.has(d.station_id))).join('rect')
    .attr('x', (d) => x(MT.parseDay(d.start))).attr('y', (d) => y(d.station_id))
    .attr('width', (d) => Math.max(2, x(d.end ? MT.parseDay(d.end) : today) - x(MT.parseDay(d.start)))).attr('height', y.bandwidth()).attr('rx', 2)
    .style('fill', (d) => dash.colors[Math.max(0, types.indexOf(d.receiver_type))]).style('fill-opacity', 0.8).style('cursor', 'pointer')
    .on('mousemove', (ev, d) => { const s = rows.find((r) => r.station_id === d.station_id); tip.show(ev, [s ? s.station : d.station_id, d.receiver_serial + ' (' + d.receiver_type + ')', MT.fmtDay(MT.parseDay(d.start)) + ' → ' + (d.end ? MT.fmtDay(MT.parseDay(d.end)) : 'present')]); })
    .on('mouseleave', () => tip.hide()).on('click', (ev, d) => MT.select(d.station_id));
  svg.append('g').selectAll('line').data(vi.data.filter((v) => v.date && ids.has(v.station_id))).join('line')
    .attr('x1', (d) => x(MT.parseDay(d.date))).attr('x2', (d) => x(MT.parseDay(d.date)))
    .attr('y1', (d) => y(d.station_id) - 2).attr('y2', (d) => y(d.station_id) + y.bandwidth() + 2)
    .style('stroke', 'var(--color-fg-muted)').style('stroke-width', 1.5)
    .on('mousemove', (ev, d) => tip.show(ev, ['Field visit ' + MT.fmtDay(MT.parseDay(d.date)), d.checker ? 'By ' + d.checker : ''].filter(Boolean)))
    .on('mouseleave', () => tip.hide());
  svg.append('g').selectAll('circle').data(rows.filter((r) => r.last_data)).join('circle')
    .attr('cx', (d) => x(MT.parseDay(d.last_data))).attr('cy', (d) => y(d.station_id) + y.bandwidth() / 2).attr('r', 3.2)
    .style('fill', 'var(--color-fg)')
    .on('mousemove', (ev, d) => tip.show(ev, [d.station, 'Last data ' + MT.fmtDay(MT.parseDay(d.last_data))]))
    .on('mouseleave', () => tip.hide());
  el.replaceChildren(svg.node(), el.querySelector('.mt-tip'));
  svg.node().querySelectorAll('.mt-rowlabel').forEach((n) => MT.fit(n, mL - 12));
});

dash.draw('station-rows', (tb) => {
  const st = dash.data('stations');
  if (st.status === 'error') { const tr = document.createElement('tr'); const td = MT.td(tr, 'Stations could not load.'); td.colSpan = 12; tb.replaceChildren(tr); return; }
  if (st.status !== 'ok') { tb.replaceChildren(); return; }
  const fr = MT.freshMap();
  const [k, dir] = MT.stSort;
  const val = (r) => (k === 'days_since_data' ? fr.get(r.station_id)?.days_since_data ?? null : r[k]);
  const rows = MT.filtered(st.data).sort((a, b) => { const va = val(a), vb = val(b); if (va === null || va === undefined) return 1; if (vb === null || vb === undefined) return -1; return (typeof va === 'number' ? va - vb : String(va).localeCompare(String(vb), undefined, { numeric: true })) * dir; });
  tb.replaceChildren(...rows.map((r) => { const tr = document.createElement('tr'); tr.dataset.key = MT.key(r.station_id); tr.className = 'mt-click' + (r.station_id === MT.sel ? ' mt-sel' : '');
    tr.addEventListener('click', () => MT.select(r.station_id));
    const f = fr.get(r.station_id);
    MT.td(tr, r.station); MT.td(tr, r.network); MT.td(tr, r.region); MT.td(tr, r.status); MT.td(tr, r.receiver_type); MT.td(tr, r.antennas, 'r');
    MT.td(tr, r.deployed ? MT.fmtDay(MT.parseDay(r.deployed)) : null); MT.td(tr, r.last_data ? MT.fmtDay(MT.parseDay(r.last_data)) : null);
    const td = MT.td(tr, f && f.days_since_data !== null ? MT.fmtInt(f.days_since_data) : null, 'r');
    if (f && f.freshness !== 'none') td.style.color = MT.FRESH[f.freshness];
    MT.td(tr, MT.fmtInt(r.animals_detected), 'r'); MT.td(tr, r.species_detected, 'r'); MT.td(tr, r.last_visit ? MT.fmtDay(MT.parseDay(r.last_visit)) : null);
    return tr; }));
});
