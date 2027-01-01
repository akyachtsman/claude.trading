'use strict';
/* scripts/panels/strategies-card.js — Strategies Chart: the write-up dialog.
   One of the page's scripts: index.html loads them in order and they share one scope. */

/* ── the write-up (ruling E: a dialog through openModal, like the symbol window) ── */
function lyFlagList(st) {
  const ul = el('ul', 'ly-flags');
  const add = (k, on, text) => { const li = el('li', on ? 'is-on' : ''); li.append(el('span', 'ly-badge', k), el('span', null, text)); ul.appendChild(li); };
  add('L', false, 'Earnings: not in yet. The earnings calendar is not connected.');
  const dv = Number.isFinite(st.dv) ? (st.dv >= 1e9 ? '$' + (st.dv / 1e9).toFixed(2) + ' billion' : '$' + Math.round(st.dv / 1e6) + ' million') : 'not available';
  add('M', st.thin, 'Thin trading: ' + (st.thin ? 'yes' : 'no') + ', about ' + dv + ' traded a day over 20 sessions.');
  add('N', false, 'Economic release: not in yet. Release dates still need a confirmed source.');
  add('O', false, 'Sector leader: not in yet. A leader\'s report date still needs a source.');
  const vix = lyData.outer.vix;
  add('P', lyData.outer.panic, 'Panic: ' + (lyData.outer.panic ? 'yes' : 'no') + ', VIX ' + (Number.isFinite(vix) ? vix.toFixed(2) : '—') + ' (the flag starts at ' + LAYERS_RULES.flags.panicVix + ').');
  if (st.tm) add('·', true, lyTiming(st) + '.');
  return ul;
}
/* The horizon ladder (rulings J and K, 2026-12-09): one rung per horizon — its name, the tier in words on the heat colour
   of its score, the score, and under it the tier's MEASURED record (lyMeasureWords: the hit rate against the S&P 500
   over the feed's own past under the honesty floors, or what the measurement is doing). A rung is a button: it picks
   the horizon the Why block explains (the panel's horizon when the card opens). Nothing here is a number nothing measured. */
const lyCardH = () => (lyState.cardH && LAYERS_RULES.horizons.order.includes(lyState.cardH) ? lyState.cardH : lyState.h);
function lyLadder(st) {
  const hz = lyData.horizons, b = el('div', 'ly-block ly-horizons'), cur = lyCardH();
  const h = el('div', 'ly-layer-h');
  h.append(el('h3', null, 'Horizons'), el('span', 'ly-muted', 'Where this stock ranks for the weeks ahead · pick one for its Why'));
  b.appendChild(h);
  if (!hz || !st.hz) { b.appendChild(el('p', 'ly-muted', 'Not scored for the horizons.')); return b; }
  const lad = el('div', 'ly-ladder');
  for (const k of hz.order) {
    const x = st.hz[k], row = el('button', 'ly-lad');
    row.type = 'button'; row.dataset.h = k; row.setAttribute('aria-pressed', String(k === cur));
    const chip = el('span', 'ly-leanchip ly-hzchip', lyTierWord(x.tier));
    chip.style.background = lyHeat(x.score / 50);
    row.title = 'Tier at ' + hz.names[k] + ': ' + lyTierWord(x.tier) + ', score ' + lyHzNum(x.score) + '. Shows why.';
    const cell = lyMeasure && lyMeasure.per && lyMeasure.per[k] ? lyMeasure.per[k][x.tier] : null;
    row.append(el('span', 'ly-ladh', hz.names[k]), chip, el('span', 'ly-num', lyHzNum(x.score)), el('span', 'ly-hzrec', lyMeasureWords(cell, x.tier)));
    lad.appendChild(row);
  }
  b.appendChild(lad);
  const M = LAYERS_RULES.horizons, m = lyMeasure;
  const how = lyMeasureState === 'done' && m
    ? ' The record under each tier: the same scorer run on ' + lyNth(m.stride) + (m.cuts ? ' from ' + lyDay(m.from) + ' to ' + lyDay(m.to) + ' (' + m.cuts + ' cuts)' : '') + ' of this feed\'s own history, each stock against the S&P 500 over the horizon; a rate is printed only on '
      + M.measure.minCases + ' or more cases and reads "no measured edge" under ' + M.measure.minBeat + '%.'
    : ' The record under each tier is measured in this browser from the feed\'s own history; until it is in, a tier is a rank only.';
  b.appendChild(el('p', 'ly-muted', 'A tier is a rank across the ' + hz.n + ' scored stocks: Likely is the top or bottom ' + Math.round(M.tiers.likely * 100) + '%, Lean the next '
    + Math.round(M.tiers.lean * 100) + '%. The down side is named for what its record measures: trailing the S&P 500, not a fall in price. The score weighs the stock\'s own readings, its sector and the market differently at each horizon.' + how));
  const note = layersHzNote('w1');
  if (note) b.appendChild(el('p', 'ly-muted ly-hznote', note.long));
  return b;
}
/* WHY the stock scores what it scores at the horizon (owner 2026-12-08: readings in words with their points, no letters;
   a one-word label a row; the evidence card on hover): the score split into its four layers, each with its weight and
   its points, and each layer into its rows. The options layer's rows are in SHADOW (ruling M): drawn with the points they
   would add at the ruled weight, in muted ink and italics, counted in nothing; its header says so. */
function lyWhyBlock(st) {
  const h = lyCardH(), bd = layersHzBreakdown(st, lyData, h), b = el('div', 'ly-block ly-why');
  const hd = el('div', 'ly-layer-h');
  hd.append(el('h3', null, 'Why, at ' + lyHzName(h)), el('span', 'ly-muted', bd.score == null ? 'not scored' : 'score ' + lyHzNum(bd.score) + ' · ' + lyNthRank(bd.rank) + ' of ' + bd.n + ' · ' + lyTierWord(bd.tier)));
  b.appendChild(hd);
  const grid = el('div', 'ly-lays');
  for (const name of ['stock', 'options', 'sector', 'macro']) {
    const L = bd.layers[name], lay = el('div', 'ly-lay ly-lay--' + name), lh = el('div', 'ly-lh');
    const title = LAYERS_LAYER_NAMES[name] + (name === 'sector' ? ': ' + lyData.sectors[st.sec].name : '');
    lh.append(el('b', null, title), el('span', 'ly-muted', L.w ? lyWPct(L.w) + ' of the score' : lyWPct(L.wRuled) + ' in shadow'));
    if (L.rows.length && L.shadow) lh.appendChild(el('span', 'ly-num ly-lpts ly-muted', 'would add ' + lyHzPts(L.would)));
    else if (L.rows.length) lh.appendChild(el('span', 'ly-num ly-lpts' + (L.pts > 0 ? ' ly-p--buy' : L.pts < 0 ? ' ly-p--sell' : ''), lyHzPts(L.pts)));
    lay.appendChild(lh);
    const bar = el('div', 'ly-wbar'), fill = el('i'); fill.style.width = Math.round(L.w) + '%'; bar.appendChild(fill); lay.appendChild(bar);
    if (name === 'options') {
      const os = lyOptState();
      lay.appendChild(el('p', 'ly-muted ly-lnote', (os ? 'No options readings: ' + os + '. ' : L.state === 'missed' ? 'Missed: the feed read this stock\'s chain for another date, so no row today. ' : '')
        + (L.shadow ? 'In shadow (ruling M, 2026-12-09): the rows show the points they would add at the ruled ' + lyWPct(L.wRuled) + '; the weight stays spread over the other layers until the 30-session record is in and the owner rules it on.' : 'Its weight is in the score.')));
    }
    for (const r of L.rows) {
      const ln = el('button', 'ly-ln' + (r.shadow ? ' is-shadow' : '')); ln.type = 'button'; ln.dataset.k = r.k; ln.dataset.i = r.i;
      ln.title = r.label + (r.shadow ? ' — would add ' + lyHzPts(r.pts) + ' once the options lean counts; the evidence behind it on hover' : ' — the evidence behind it on hover');
      ln.append(el('em', 'ly-lb', r.word), el('span', 'ly-lv', r.value), el('b', 'ly-lp ly-num' + (r.shadow ? ' ly-muted' : r.pts > 0 ? ' ly-p--buy' : r.pts < 0 ? ' ly-p--sell' : ''), lyHzPts(r.pts)));
      lay.appendChild(ln);
    }
    grid.appendChild(lay);
  }
  b.appendChild(grid);
  b.appendChild(el('p', 'ly-muted', 'Points are on the horizon score\'s scale (−100 to +100): each row\'s BUY points less its SELL points, scaled by its layer\'s weight. The rows of a layer add up to the layer, the layers to the score. Hover a row for the series it was read on.'));
  return b;
}
const lyNthRank = n => n == null ? '—' : n + (n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th');
/* The ladder's pick changed: the ladder's pressed rung and the Why block, in place (the card keeps its scroll). */
function lyCardPaintH() {
  const body = document.getElementById('layersDetailBody');
  if (!body || !lyDetailSt) return;
  const cur = lyCardH();
  body.querySelectorAll('.ly-lad[data-h]').forEach(r => r.setAttribute('aria-pressed', String(r.dataset.h === cur)));
  const old = body.querySelector('.ly-why');
  if (old) old.replaceWith(lyWhyBlock(lyDetailSt));
}
function openLayersDetail(st, opener) {
  const back = document.getElementById('layersDetailBackdrop'), body = document.getElementById('layersDetailBody');
  if (!st || !back || !body) return;
  lyDetailSt = st; lyDetailFund = null;   /* a measurement landing while the card is open repaints its ladder */
  lyState.cardH = lyState.h;
  lyMeasureWanted();
  const charts = lyCardFill(st);
  openModal(back, { view: true, initialFocus: document.getElementById('layersDetailClose'), restoreFocusTo: opener && opener.isConnected ? opener : null });
  body.scrollTop = 0;
  lyDrawCharts(charts, st);
}
/* A new session landed while the card is open: the card moves to that session's object for the same stock, every block
   rebuilt from it in place (its scroll kept), so the Why and Options blocks a later options body repaints read the objects
   the readings were applied to — lyData's — and not the day's the card opened on (Codex P2, PR #395). A stock the new
   session did not score keeps the card it had, whole, until it is reopened. */
function lyCardRefresh() {
  const back = document.getElementById('layersDetailBackdrop'), body = document.getElementById('layersDetailBody');
  if (!lyDetailSt || !lyData || !back || back.hidden || !body || lyData.stocks.includes(lyDetailSt)) return;
  const cur = lyData.stocks.find(s => s.sym === lyDetailSt.sym);
  if (!cur) return;
  lyDetailSt = cur;
  const top = body.scrollTop;
  lyDrawCharts(lyCardFill(cur), cur);
  body.scrollTop = top;
}
/* The card's body for `st`: meta, ladder, Why, Options market, Today, flags and the charts box (returned, drawn by the caller). */
function lyCardFill(st) {
  const body = document.getElementById('layersDetailBody');
  const sec = lyData.sectors[st.sec], on = lyOnLists(st, lyLists());
  document.getElementById('layersDetailTitle').textContent = st.sym;
  document.getElementById('layersDetailName').textContent = st.name;
  const simBtn = document.getElementById('layersSimBtn');
  if (simBtn) { simBtn.dataset.sym = st.sym; simBtn.hidden = !simOn(); }
  body.textContent = '';
  const meta = el('div', 'ly-meta');
  meta.append(el('p', null, sec.name + (st.sub ? ' · ' + st.sub : '')),
    el('p', null, (st.sp ? 'S&P 500' : 'Not in the S&P 500') + (on.length ? ' · on your ' + on.join(', ') + ' list' + (on.length > 1 ? 's' : '') : '')),
    el('p', 'ly-num', fmtUsd(st.px) + ' · ' + fmtPct(st.chg) + ' on ' + lyDay(lyData.asOf)));
  body.appendChild(meta);
  body.appendChild(lyLadder(st));
  body.appendChild(lyWhyBlock(st));
  body.appendChild(lyPlanBlock(st.sym, layersOptionsOne(lyData, lyOpt, st)));   /* ruling P: the options rules for this stock */
  body.appendChild(lyOptionsBlock(st));
  /* today's BUY and SELL scores (rules v21, the verdict a simulated trade records in its snapshot) */
  const vb = el('div', 'ly-block ly-verdict');
  const vh = el('div', 'ly-layer-h'); vh.append(el('h3', null, 'Today'), el('span', 'ly-muted', 'the BUY and SELL scores every letter adds up to')); vb.appendChild(vh);
  const vt = el('p', 'ly-vline', layersVerdict(st.eff) + ' ');
  const chip = el('span', 'ly-leanchip', lySgn(st.lean));
  chip.style.background = lyHeat(st.eff / LAYERS_RULES.colour.lean);
  chip.title = 'Bias: BUY minus SELL';
  vt.appendChild(chip);
  vb.appendChild(vt);
  for (const [lab, v, cls] of [['BUY', st.L, 'buy'], ['SELL', st.S, 'sell']]) {
    const row = el('div', 'ly-sbar'), track = el('span', 'ly-track'), fill = el('span', 'ly-fill ly-fill--' + cls);
    fill.style.width = Math.max(0, Math.min(100, v)) + '%';
    track.appendChild(fill);
    row.append(el('span', null, lab), track, el('span', 'ly-num', v + ' / 100'));
    vb.appendChild(row);
  }
  body.appendChild(vb);
  const fb = el('div', 'ly-block');
  const fh = el('div', 'ly-layer-h'); fh.append(el('h3', null, 'Flags'), el('span', 'ly-muted', 'No points; named in every write-up'));
  fb.append(fh, lyFlagList(st));
  body.appendChild(fb);
  const cb = el('div', 'ly-block');
  const ch = el('div', 'ly-layer-h'); ch.append(el('h3', null, 'Price, 13-week and Short (14-3-3) stochastics'), el('span', 'ly-muted', 'last 180 sessions'));
  const charts = el('div', 'ly-charts');
  cb.append(ch, charts);
  body.appendChild(cb);
  return charts;
}
/* Price with the 25, 50 and 200-day averages, and the two stochastics, from the same bars that were scored (no fetch). */
function lyDrawCharts(box, st) {
  const b = st.bars, n0 = b.c.length, n = Math.min(180, n0), off = n0 - n;
  const ma = w => { const out = []; for (let j = off; j < n0; j++) { if (j < w - 1) { out.push(null); continue; } let s = 0; for (let i = j - w + 1; i <= j; i++) s += b.c[i]; out.push(s / w); } return out; };
  const px = b.c.slice(off), m25 = ma(25), m50 = ma(50), m200 = ma(200);
  const wk = st.wk.k.slice(off), dk = st.dl.k.slice(off), dates = b.t.slice(off);
  const W = 640, H = 220, l = 6, r = 50, t = 8, bt = 20, X = i => l + i / Math.max(1, n - 1) * (W - l - r), xs = px.map((_, i) => X(i));
  const all = px.concat(m25, m50, m200).filter(v => v != null);
  let lo = Math.min(...all), hi = Math.max(...all);
  const pad = (hi - lo) * 0.05 || 1; lo -= pad; hi += pad;
  const Y = v => (v == null ? null : t + (hi - v) / (hi - lo) * (H - t - bt));
  const path = (ys) => { let d = '', pen = false; ys.forEach((y, i) => { if (y == null || !Number.isFinite(y)) { pen = false; return; } d += (pen ? 'L' : 'M') + xs[i].toFixed(1) + ' ' + y.toFixed(1); pen = true; }); return d; };
  const ro = el('div', 'ly-readout');
  const s1 = svgEl('svg', { class: 'ly-ch', viewBox: '0 0 ' + W + ' ' + H, role: 'img', 'aria-label': st.sym + ' daily close with the 25, 50 and 200-day averages, last ' + n + ' sessions' });
  const raw = (hi - lo) / 4, mag = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / mag, step = (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * mag;
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) {
    s1.appendChild(svgEl('line', { class: 'ly-grid', x1: l, x2: W - r, y1: Y(v), y2: Y(v) }));
    const tx = svgEl('text', { x: W - r + 6, y: Y(v) + 3.5 }); tx.textContent = v >= 100 ? v.toFixed(0) : v.toFixed(2); s1.appendChild(tx);
  }
  let lastM = null;
  dates.forEach((d, i) => { const m = d.slice(0, 7); if (m !== lastM) { if (lastM !== null && X(i) < W - r - 20) { const tx = svgEl('text', { x: X(i), y: H - 5 }); tx.textContent = MONTHS[Number(d.slice(5, 7)) - 1]; s1.appendChild(tx); } lastM = m; } });
  s1.append(svgEl('path', { class: 'ly-ma200', d: path(m200.map(Y)) }), svgEl('path', { class: 'ly-ma50', d: path(m50.map(Y)) }),
    svgEl('path', { class: 'ly-ma25', d: path(m25.map(Y)) }), svgEl('path', { class: 'ly-px', d: path(px.map(Y)) }));
  const c1 = svgEl('line', { class: 'ly-cross', y1: t, y2: H - bt, x1: -9, x2: -9 });
  s1.appendChild(c1);
  const H2 = 120, t2 = 8, b2 = 8, Y2 = v => (v == null ? null : t2 + (100 - v) / 100 * (H2 - t2 - b2));
  const s2 = svgEl('svg', { class: 'ly-ch', viewBox: '0 0 ' + W + ' ' + H2, role: 'img', 'aria-label': st.sym + ' 13-week and Short (14-3-3) stochastics with the 20, 30 and 80 lines' });
  [20, 30, 80].forEach(v => {
    s2.appendChild(svgEl('line', { class: 'ly-lvl', x1: l, x2: W - r, y1: Y2(v), y2: Y2(v) }));
    const tx = svgEl('text', { x: W - r + 6, y: Y2(v) + 3.5 }); tx.textContent = String(v); s2.appendChild(tx);
  });
  s2.append(svgEl('path', { class: 'ly-dk', d: path(dk.map(Y2)) }), svgEl('path', { class: 'ly-wk', d: path(wk.map(Y2)) }));
  const c2 = svgEl('line', { class: 'ly-cross', y1: t2, y2: H2 - b2, x1: -9, x2: -9 });
  s2.appendChild(c2);
  const fx = v => (v == null || !Number.isFinite(v) ? '—' : v.toFixed(2));
  const fk = v => (v == null || !Number.isFinite(v) ? '—' : String(Math.round(v)));
  const setRO = i => {
    ro.textContent = '';
    ro.appendChild(el('span', null, lyDay(dates[i])));
    [['ly-k-px', 'Close', fx(px[i])], ['ly-k-25', '25-day', fx(m25[i])], ['ly-k-50', '50-day', fx(m50[i])], ['ly-k-200', '200-day', fx(m200[i])],
      ['ly-k-wk', '13-week stochastic', fk(wk[i])], ['ly-k-dk', 'Short stochastic', fk(dk[i])]].forEach(([cls, a, v]) => {
      const s = el('span', 'ly-key ' + cls); s.appendChild(el('b', null, a + ' ' + v)); ro.appendChild(s);
    });
  };
  setRO(n - 1);
  const move = (ev, svg) => {
    const bb = svg.getBoundingClientRect(), x = (ev.clientX - bb.left) / bb.width * W;
    const i = Math.max(0, Math.min(n - 1, Math.round((x - l) / (W - l - r) * (n - 1))));
    [c1, c2].forEach(c => { c.setAttribute('x1', X(i)); c.setAttribute('x2', X(i)); });
    setRO(i);
  };
  [s1, s2].forEach(s => {
    s.addEventListener('pointermove', ev => move(ev, s));
    s.addEventListener('pointerdown', ev => move(ev, s));
    s.addEventListener('pointerleave', () => { [c1, c2].forEach(c => { c.setAttribute('x1', -9); c.setAttribute('x2', -9); }); setRO(n - 1); });
  });
  box.append(ro, s1, s2);
}
