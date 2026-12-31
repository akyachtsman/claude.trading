'use strict';
/* scripts/panels/economy-big-chart.js — Economy: one chart opened big, with zoom and a reading under the pointer.
   One of the page's scripts: index.html loads them in order and they share one scope. */

/* ── one chart, big and interactive (owner request 2026-12-24: "expand on these charts and have it be more interactive … X out of it to
   get back to the original dashboard") ─────────────────────────────────────────────────────────────────────────────────────────────
   A click on a row's chart opens it in a window: the same plot (econPlot) at full size, with a crosshair that reads every point, its own
   span buttons and a zoom (drag across it, the buttons, or + and −). The span and the zoom are the WINDOW's: nothing here touches the
   panel's span, so closing it leaves the dashboard as it was. The data is the panel's own — the rows, CNBC's bars, the futures' bars —
   and only a desk-econ span the panel is not showing is asked for (econBigLoad). Real data or nothing, as everywhere. */
const ECON_BIG_MIN = 4;   /* the fewest points a zoom may leave */
/* got: span → { at, out, okAt, failed }: the last attempt, the last GOOD reply and when it landed, and whether the last attempt failed;
   busy: the spans being asked for, a new object at each opening (econBigLoad); win: the zoom's first and last point key; cur: the key of the point being read;
   drag: the index a mouse drag began at; sig: what is drawn, so a poll that changes nothing leaves the crosshair alone */
const econBig = { id: '', tf: '', got: {}, busy: {}, win: null, cur: null, drag: null, sig: '', pts: [], row: null, bars: false };
const econBigEl = id => document.getElementById('econBig' + id);
const econHasBars = id => Object.hasOwn(ECON_LIVE, id) || Object.hasOwn(ECON_CRUDE, id);

function openEconBig(id, opener) {
  Object.assign(econBig, { id, tf: econTf === '1d' && !econHasBars(id) ? econRange : econTf, got: {}, busy: {}, win: null, cur: null, drag: null, sig: '' });
  econBigChrome();
  openModal(econBigEl('Backdrop'), { view: true, initialFocus: econBigEl('CloseBtn'), restoreFocusTo: opener, onDismiss: closeEconBig });
  econBigSync();   /* after it opens: the chart is laid out from its real box */
}
function closeEconBig() {
  const id = econBig.id;
  econBig.id = '';
  econBigEl('Chart').textContent = '';
  closeModal(econBigEl('Backdrop'));
  econFocusOpen(id);   /* the row may have been rebuilt meanwhile, and the opener with it */
}
function econBigChrome() {
  const host = econBigEl('Tf');
  host.textContent = '';
  for (const [key, label, words] of ECON_TFS) {
    const b = el('button', '', label);
    b.type = 'button';
    b.dataset.tf = key;
    b.title = 'Show the last ' + words;
    if (key === '1d' && !econHasBars(econBig.id)) { b.disabled = true; b.title = 'No 1-day data: a monthly indicator has no intraday series'; }
    b.setAttribute('aria-pressed', String(key === econBig.tf));
    b.addEventListener('click', () => {
      if (key === econBig.tf) return;
      Object.assign(econBig, { tf: key, win: null, cur: null });
      for (const x of host.children) x.setAttribute('aria-pressed', String(x === b));
      econBigSync();
    });
    host.appendChild(b);
  }
}
/* The desk-econ reply for the window's span: the panel's own when it is showing that span, else the one asked for here. */
function econBigPayload() {
  if (DESK.mode === 'demo') return buildDemoEcon(econBig.tf);
  if (econState.shown && econState.shown.range === econBig.tf) return econState.shown;
  const g = econBig.got[econBig.tf];
  return g ? g.out : null;
}
/* Ask for what the window's span needs and does not have (or has aged out). A failure is asked again after ECON_RETRY_S: econBigSync runs on
   every repaint, the 30 s ticker's included. */
function econBigLoad() {
  if (DESK.mode === 'demo' || !DESK_DB.url) return;
  const { id, tf } = econBig, view = econBarsView(tf);
  if (view && Object.hasOwn(ECON_LIVE, id) && tf !== econTf && Date.now() - view.store.at > ECON_LIVE_FAST_S * 1000) econBarsFetch(false, tf).catch(() => {});
  if (tf === '1d' || Object.hasOwn(ECON_CRUDE, id) || (econState.shown && econState.shown.range === tf)) return;
  const g = econBig.got[tf], busy = econBig.busy;
  /* one request per span at a time, however the spans are switched meanwhile */
  if (busy[tf] || (g && Date.now() - g.at < (g.failed ? ECON_RETRY_S : econState.refreshSec) * 1000)) return;
  busy[tf] = true;
  deskEcon(tf).catch(() => null).then(out => {
    if (econBig.id !== id || econBig.busy !== busy) return;   /* closed, or closed and opened again: this answers an earlier window */
    delete busy[tf];
    const now = Date.now(), ok = out && Array.isArray(out.rows) && (!out.range || out.range === tf);
    econBig.got[tf] = ok ? { at: now, out, okAt: now, failed: false } : { out: null, okAt: 0, ...g, at: now, failed: true };   /* a failed refresh keeps the last good reply, and says so */
    renderAfterFetch(econBigSync);
  });
}
/* Why the readings on screen are not a fresh reply, or ''. */
function econBigAged(row) {
  const own = econState.shown && econState.shown.range === econBig.tf, g = own ? { failed: econState.failed, okAt: econState.landedAt } : econBig.got[econBig.tf];
  if (g && g.failed) return 'The last refresh failed; these readings were fetched ' + fmtShortDate(ptDateKey(new Date(g.okAt))) + ', ' + fmtClockBare(new Date(g.okAt).toISOString()) + ' PT.';
  return row.status === 'stale' ? 'The source could not be refreshed; these are its last good readings.' : '';
}
/* { row, pts, bars, note, why }: what the window's span has to draw. `why` is the sentence shown when that is nothing. */
function econBigData() {
  const { id, tf } = econBig, now = Date.now(), demo = DESK.mode === 'demo', fut = Object.hasOwn(ECON_CRUDE, id);
  const clean = pts => (Array.isArray(pts) ? pts : []).filter(p => Array.isArray(p) && Number.isFinite(fmtToNum(p[1])));
  let note = '', aged = '', none = '';   /* none: why this span has no chart at all, when the daily readings cannot stand in */
  /* a futures row that has aged out (econCrudeRows) takes its chart with it, on every span */
  const held = fut && !demo ? econCrudeRows(now, tf).find(r => r.id === id) : null;
  if (fut && !demo && (!held || held.status === 'missing')) return { pts: [], why: held ? 'No chart: ' + held.why + '.' : 'Loading…' };
  if (tf === '1d' || (tf === '1w' && econHasBars(id))) {
    const wk = tf === '1w', m = econCrude.m[id] || {};
    const e = !fut ? econBarsFor(id, tf) : demo ? { pts: buildDemoCrudeBars(id, now, wk) }
      : { pts: (wk ? m.week : m.pts) || [], why: m.why, detail: m.why ? m.detail : 'the quote feed sent no intraday prices' };
    if (e && e.pts.length >= 2) return { pts: e.pts, bars: true, note: e.why ? 'The last refresh failed (' + e.detail + '); these are the last good prices.' : '' };
    if (!wk) return { pts: [], why: e ? 'No 1-day chart: ' + e.detail + '.' : 'Loading…' };
    note = e ? 'Daily closes: the 5-day prices are unavailable (' + e.detail + ').' : 'Daily closes while the 5-day prices load.';
    if (e) none = 'No 1-week chart: the 5-day prices are unavailable (' + e.detail + '), and there are no daily readings to show instead.';
  }
  let row = null;
  if (held) {
    row = held;
    if (row.crude.histWhy) aged = row.crude.histWhy[0].toUpperCase() + row.crude.histWhy.slice(1) + '.';
  } else {
    const p = econBigPayload(), r = p && p.rows.find(x => x.id === id);
    if (!p) return { pts: [], why: econBig.got[tf] ? 'This span is unavailable right now. Trying again shortly.' : 'Loading…' };
    if (r) { row = econLiveRow(r, now); if (!demo) aged = econBigAged(r); }
  }
  const pts = clean(row && row.points);
  if (pts.length < 2) return { pts: [], why: [none, held && aged].filter(Boolean).join(' ') || 'There are no readings to draw for this span.' };
  const few = row.pointsNote ? 'Shows ' + String(row.pointsNote).replace(' - ', ', ') + '.' : '';   /* added to why there are no bars, never in its place */
  return { pts, bars: false, note: [note, few, aged].filter(Boolean).join(' ') };
}
/* One reading's date, in full: a bar carries its Pacific clock, a monthly reading names its month. */
function econBigWhen(key) {
  if (econBig.bars) { const d = new Date(key); return fmtShortDate(ptDateKey(d)) + ', ' + fmtClockBare(d.toISOString()) + ' PT'; }
  const s = String(key);
  return econBig.row.cadence === 'monthly' ? MONTHS[+s.slice(5, 7) - 1] + ' ' + s.slice(0, 4) : fmtShortDate(s) + ', ' + s.slice(0, 4);
}
const econBigVal = v => econValueText({ ...econBig.row, value: v });
/* the move between two readings: dollars, or points (a yield going from 5.35% to 5.22% did not move "0.13%"); neutral ink — it is a span's change, not the panel's change figure */
function econBigMove(a, b) {
  const { pre } = econBig.row, t = econDeltaText({ ...econBig.row, delta: Number((b - a).toFixed(econDec(econBig.row))) });
  return pre ? t.replace(' ', ' ' + pre) : t + ' pts';
}
/* Bring the open window up to date: its header from the panel's own row, its chart when the data under it changed. */
function econBigSync() {
  if (!econBig.id || econBig.drag != null) return;   /* never redrawn under a drag: its end syncs */
  const li = document.querySelector('#econList .econ-row[data-id="' + econBig.id + '"]');
  const shown = econWithCrude((econState.shown && econState.shown.rows) || [], econCrudeRows(Date.now())).find(r => r.id === econBig.id);
  if (li && shown) {
    econBigEl('Title').textContent = String(shown.label || shown.id);
    const copy = ['.econ-figs', '.econ-date', '.econ-tag', '.econ-src'].flatMap(q => [...li.querySelectorAll(q)].map(n => n.cloneNode(true)));
    econBigEl('Now').replaceChildren(...copy);
    econBig.row = shown;
  }
  if (!econBig.row) return;
  econBigLoad();
  const d = econBigData();
  if (d.bars !== undefined) econBig.bars = d.bars;
  /* CNBC's bars carry a third decimal the daily rate does not */
  if (d.bars && Object.hasOwn(ECON_LIVE, econBig.id)) econBig.row = { ...econBig.row, decimals: 3 };
  const sig = JSON.stringify([econBig.tf, d.why || '', d.note || '', econBig.row.decimals, d.pts]);
  if (sig === econBig.sig) return;
  econBig.sig = sig;
  econBig.pts = d.pts;
  econBig.why = d.why || '';
  econBig.note = d.note || '';
  econBigDraw();
}
/* the points inside the zoom; a zoom the data has moved out from under is dropped */
function econBigShown() {
  const { pts, win } = econBig;
  if (!win) return pts;
  const cut = pts.filter(p => p[0] >= win[0] && p[0] <= win[1]);
  if (cut.length >= ECON_BIG_MIN) return cut;
  econBig.win = null;
  return pts;
}
function econBigDraw() {
  const chart = econBigEl('Chart'), pts = econBigShown(), n = pts.length, held = document.activeElement;
  let hadFocus = chart.contains(held);
  chart.textContent = '';
  chart.classList.toggle('is-px', !!econBig.row.pre);
  econBigEl('In').disabled = n <= ECON_BIG_MIN;
  econBigEl('Out').disabled = econBigEl('All').disabled = !econBig.win;
  if (held && held.disabled) hadFocus = true;   /* Reset turns itself off: focus goes to the chart, never to nothing */
  const stats = econBigEl('Stats');
  stats.textContent = '';
  stats.hidden = n < 2;
  econBigEl('Note').textContent = econBig.note;
  if (n < 2) { chart.appendChild(el('p', 'econ-big-empty', econBig.why)); if (hadFocus) econBigEl('CloseBtn').focus(); return; }

  const max = Math.max(3, Math.floor((chart.clientWidth - 52) / 64)), r = econBig.row, a = pts[0], b = pts[n - 1];
  const ticks = !econBig.bars ? econXTicksDates(pts, r.cadence, max) : b[0] - a[0] <= 36 * 3600000 ? econXTicksIntraday(pts, max) : econXTicksWeek(pts, max);
  const span = econBigWhen(a[0]) + ' – ' + econBigWhen(b[0]);
  econPlot(chart, pts, (r.label || r.id) + ', ' + n + (econBig.bars ? ' prices' : ' readings'), r, ticks, span, { yMax: 7 });

  /* the reading layer is a slider to a keyboard or a screen reader: the arrows walk the readings and each is announced */
  const hit = el('div', 'econ-hit');
  hit.tabIndex = 0;
  for (const [k, v] of Object.entries({ role: 'slider', 'aria-label': (r.label || r.id) + ' reading', 'aria-valuemin': 0, 'aria-valuemax': n - 1 })) hit.setAttribute(k, v);
  for (const c of ['econ-pick', 'econ-cross', 'econ-dot', 'econ-tip']) { const m = el('div', c); m.hidden = true; hit.appendChild(m); }
  chart.querySelector('.econ-plot').appendChild(hit);
  econBigWireHit(hit, pts);
  econBigRead(hit, pts);
  if (hadFocus) hit.focus({ preventScroll: true });

  /* thinning keeps every bucket's extremes, so the high and the low are the span's true ones */
  let hi = a, lo = a;
  for (const p of pts) { if (p[1] > hi[1]) hi = p; if (p[1] < lo[1]) lo = p; }
  for (const [k, v, when] of [['Change', econBigMove(a[1], b[1]), span], ['High', econBigVal(hi[1]), econBigWhen(hi[0])], ['Low', econBigVal(lo[1]), econBigWhen(lo[0])]]) {
    const s = el('span');
    s.append(el('b', '', k), v + ' ', el('span', 'wl-detail-muted', when));
    stats.appendChild(s);
  }
}
/* Put the crosshair, its dot and its label on the reading held (`cur`) — or, during a drag, the picked stretch and the move across it. */
function econBigRead(hit, pts) {
  const n = pts.length, at = pts.findIndex(p => p[0] === econBig.cur), i = at < 0 ? n - 1 : at;
  const [pick, cross, dot, tip] = hit.children, vals = pts.map(p => fmtToNum(p[1])), lo = Math.min(...vals), span = Math.max(...vals) - lo;
  const x = k => 1 + 98 * k / (n - 1);   /* the svg's own x for a point, in % (econSpark) */
  const from = econBig.drag, dragged = from != null && from !== i;
  hit.setAttribute('aria-valuenow', i);
  hit.setAttribute('aria-valuetext', econBigWhen(pts[i][0]) + ', ' + econBigVal(pts[i][1]));
  cross.hidden = dot.hidden = tip.hidden = at < 0;
  pick.hidden = !dragged;
  if (at < 0) return;
  cross.style.left = dot.style.left = x(i) + '%';
  dot.style.top = econSparkY(vals[i], lo, span) / ECON_SPARK_H * 100 + '%';
  if (dragged) {
    const [p, q] = from < i ? [from, i] : [i, from];
    pick.style.left = x(p) + '%'; pick.style.width = x(q) - x(p) + '%';
    tip.replaceChildren(el('b', '', econBigMove(vals[p], vals[q])), econBigWhen(pts[p][0]) + ' – ' + econBigWhen(pts[q][0]));
  } else tip.replaceChildren(el('b', '', econBigVal(vals[i])), econBigWhen(pts[i][0]));
  /* beside the crosshair, on the side with room, always inside the plot, and in the half the line is not in */
  const W = hit.clientWidth, w = tip.offsetWidth, px = x(i) / 100 * W;
  tip.style.left = Math.max(0, Math.min(W - w, px + 12 + w > W ? px - 12 - w : px + 12)) + 'px';
  tip.classList.toggle('is-low', parseFloat(dot.style.top) < 50);
}
function econBigWireHit(hit, pts) {
  const n = pts.length;
  const near = ev => { const b = hit.getBoundingClientRect(); return Math.max(0, Math.min(n - 1, Math.round(((ev.clientX - b.left) / b.width * 100 - 1) / 98 * (n - 1)))); };
  const read = i => { econBig.cur = pts[i][0]; econBigRead(hit, pts); };
  const end = (ev, zoom) => {
    const from = econBig.drag, to = near(ev);
    if (from == null) return;
    econBig.drag = null;
    if (zoom && Math.abs(to - from) + 1 >= ECON_BIG_MIN) econBigZoom(pts[Math.min(from, to)][0], pts[Math.max(from, to)][0]);
    else econBigRead(hit, pts);
    econBigSync();   /* whatever landed during the drag */
  };
  hit.addEventListener('pointerdown', ev => {
    if (ev.button !== 0) return;
    if (ev.pointerType === 'mouse') { econBig.drag = near(ev); hit.setPointerCapture(ev.pointerId); }   /* a finger reads; the buttons zoom */
    read(near(ev));
  });
  hit.addEventListener('pointermove', ev => read(near(ev)));
  hit.addEventListener('pointerup', ev => end(ev, true));
  hit.addEventListener('pointercancel', ev => end(ev, false));
  hit.addEventListener('pointerleave', ev => { if (ev.pointerType === 'mouse' && econBig.drag == null) { econBig.cur = null; econBigRead(hit, pts); } });
  hit.addEventListener('dblclick', () => econBigZoom());
  hit.addEventListener('keydown', ev => {
    const at = pts.findIndex(p => p[0] === econBig.cur), i = at < 0 ? n - 1 : at;
    const to = { ArrowLeft: at < 0 ? i : i - 1, ArrowDown: at < 0 ? i : i - 1, ArrowRight: i + 1, ArrowUp: i + 1, PageDown: i - 10, PageUp: i + 10, Home: 0, End: n - 1 }[ev.key];
    if (to !== undefined) read(Math.max(0, Math.min(n - 1, to)));
    else if (ev.key === '+' || ev.key === '=') econBigStep(0.5);
    else if (ev.key === '-') econBigStep(2);
    else return;
    ev.preventDefault();
  });
}
/* Zoom to the stretch between two point keys; with none, back to the whole span. */
function econBigZoom(a, b) {
  econBig.win = a === undefined || (a === econBig.pts[0][0] && b === econBig.pts[econBig.pts.length - 1][0]) ? null : [a, b];
  econBigDraw();
}
/* The buttons and keys: `k` times as many points, around the reading held, else against the newest end. */
function econBigStep(k) {
  const all = econBig.pts, pts = econBigShown(), size = Math.min(all.length, Math.max(ECON_BIG_MIN, Math.round(pts.length * k)));
  if (!all.length) return;
  const key = pts.some(p => p[0] === econBig.cur) ? econBig.cur : null, c = all.findIndex(p => p[0] === key);
  const from = c < 0 ? all.indexOf(pts[pts.length - 1]) - size + 1 : c - Math.floor(size / 2);
  const i = Math.max(0, Math.min(all.length - size, from));
  econBigZoom(all[i][0], all[i + size - 1][0]);
}
function wireEconBig() {
  econBigEl('CloseBtn').addEventListener('click', closeEconBig);
  econBigEl('In').addEventListener('click', () => econBigStep(0.5));
  econBigEl('Out').addEventListener('click', () => econBigStep(2));
  econBigEl('All').addEventListener('click', () => econBigZoom());
  econWatchAxes(econBigEl('Chart'));
  window.addEventListener('resize', () => { if (econBig.id && econBig.drag == null && econBig.row) econBigDraw(); });
}
