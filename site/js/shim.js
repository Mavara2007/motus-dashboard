/* Standalone runtime for the Motus dashboard: a small stand-in for the Claude dashboard API (dash.data, dash.calc, dash.draw, dash.colors). Data comes from data.js (window.__DATA). */
(function () {
  const calcs = {}, cache = {}, draws = {}, mounts = new Map();
  let started = false;
  const colors = ['#2f6fb0', '#d9822b', '#3f9c6a', '#b0486a', '#7a5cb8', '#8c7a3a', '#2b9aa8', '#c65a3a', '#5a6b7a', '#9b9b2f'];
  function data(name) {
    const DATA = window.__DATA || {};
    if (name in DATA) return { status: 'ok', data: DATA[name] };
    const c = calcs[name];
    if (!c) return { status: 'loading', data: null };
    if (!(name in cache)) {
      const ins = c.inputs.map((n) => data(n));
      if (ins.some((r) => r.status === 'error')) return { status: 'error', data: null };
      if (ins.some((r) => r.status !== 'ok')) return { status: 'loading', data: null };
      try { cache[name] = c.fn(...ins.map((r) => r.data)); } catch (e) { console.error('calc', name, e); return { status: 'error', data: null }; }
    }
    return { status: 'ok', data: cache[name] };
  }
  function run(name) {
    const d = draws[name]; if (!d) return;
    document.querySelectorAll('[data-draw="' + name + '"]').forEach((el) => {
      try {
        if (typeof d === 'function') d(el);
        else {
          if (!mounts.has(el)) mounts.set(el, d.mount ? d.mount(el) : undefined);
          if (d.update) d.update(el, mounts.get(el));
        }
      } catch (e) { console.error('draw', name, e); }
    });
  }
  function draw(name, fn) {
    if (fn === undefined) { if (started) run(name); return; }
    draws[name] = fn;
    if (started) run(name);
  }
  function calc(name, spec) { calcs[name] = spec; delete cache[name]; }
  window.dash = { data, calc, draw, colors, onData: () => {} };
  function all() { Object.keys(draws).forEach(run); }
  window.addEventListener('load', () => { started = true; all(); });
  let t = null, lastW = window.innerWidth;
  window.addEventListener('resize', () => { if (window.innerWidth === lastW) return; lastW = window.innerWidth; clearTimeout(t); t = setTimeout(all, 200); });
})();
