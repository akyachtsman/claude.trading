'use strict';
/* scripts/panels/strategies-feed.js — Strategies Chart: the payload store, tier measurement, the options readings, the live feeds.
   One of the page's scripts: index.html loads them in order and they share one scope. */

/* ── Layers Heat Map (owner rulings A–H, 2026-11-13) ─────────────────────────────────────────────────────────────
   The rules and the layout are ONE file, specs/layers-heat-map/LAYERS_HEAT_MAP.md; the scoring is scripts/layers.js
   (LAYERS_RULES). This block only draws what layersScore() returns.
   STEP 1 IS DEMO ONLY: under ?demo=1 the panel draws made-up numbers; in live the section stays `hidden` (real data or
   nothing) until its daily feed exists — that feed is step 2 and needs the owner's approval before any deploy.
   Ruling A: green and red mean BUY and SELL here, this panel only. B: tight sizes on a computer, full sizes on a phone.
   C: names cut with "…" and no visible filter labels. D: no overscroll-behavior (the desk's own table and dialog).
   E: the write-up is a dialog through openModal(). Every text is set with textContent. */
const LY_STORE = 'layers_ui_v1';
let lyData = null;
/* the input lyData was scored from (demo: buildDemoLayersInput; live: the decoded desk-layers payload), kept for the
   hover cards' pictures and the Trading signals rows' bars (an ETF is in it, not in lyData); set only where lyData is */
let lyInput = null;
const lySgCache = new Map();   /* sym → { b, wk, name } for a signal row's card, built on first hover, dropped with the input */
function lySetInput(input) { lyInput = input || null; lySgCache.clear(); }

/* ── the tier measurement (ruling K, 2026-12-09): the same scorer over the payload's own past, in a BACKGROUND WORKER ──
   The server gathers and the browser scores (the rules live only in scripts/layers.js), so the hit rates behind the
   horizon tiers are measured where the rules are: scripts/layers-worker.js loads the same config.js / data.js /
   layers.js under the page's own ?v token and runs layersTierMeasure over the day's payload once, off the main thread
   (about 12 s in Node for the live feed at every 5th session; the demo's few dozen stocks take about a second). A LIVE
   result is kept in localStorage under its session and rules version, so a reload or a second tab measures nothing
   again; the demo keeps nothing. A browser without workers, or a worker that fails, leaves the tiers as ranks and the
   write-up says so — never an invented rate. A new payload ends a run still going (its reply is ignored by id).
   THE DEMO MEASURES LAZILY — on the first write-up opened (lyMeasureWanted), not at page load: its numbers are made up, so
   a measurement of them at every load bought nothing and cost every demo page a CPU thread for seconds (on WebKit the
   worker ran ~20 s a load, and with ~300 demo loads in the UI suite the slower iPhone scenarios tipped over their budgets:
   DISMISS and S69, PR #390). Live keeps measuring as soon as a payload is scored, once a day, cached. */
const LY_MEASURE_KEY = 'ly_measure_v1';
let lyMeasure = null, lyMeasureState = 'idle', lyMeasureWhy = '', lyMeasureWorker = null, lyMeasureId = 0, lyDetailSt = null;
/* The page's shared cache-bust token, read off its own layers.js tag so the worker loads the same files. */
function lyAssetQuery() {
  const s = document.querySelector('script[src*="scripts/layers.js"]'), src = s ? s.getAttribute('src') || '' : '';
  const i = src.indexOf('?');
  return i >= 0 ? src.slice(i) : '';
}
function lyMeasureFits(m, input) {
  const H = LAYERS_RULES.horizons;
  return !!m && m.asOf === input.asOf && m.version === LAYERS_RULES.version && m.stride === H.measure.stride
    && !!m.per && H.order.every(h => m.per[h] && typeof m.per[h] === 'object');
}
function lyMeasureFor(input) {
  if (lyMeasureWorker) { lyMeasureWorker.terminate(); lyMeasureWorker = null; }
  const id = ++lyMeasureId, live = input.source === 'live';
  lyMeasure = null; lyMeasureWhy = '';
  if (live) {
    try { const c = JSON.parse(localStorage.getItem(LY_MEASURE_KEY) || 'null'); if (lyMeasureFits(c, input)) { lyMeasure = c; lyMeasureState = 'done'; lyMeasurePaint(); return; } }
    catch { /* storage blocked or junk: measured afresh */ }
  }
  const fail = why => { lyMeasureState = 'failed'; lyMeasureWhy = why; lyMeasurePaint(); };
  if (typeof Worker !== 'function') { fail('this browser has no background workers'); return; }
  let w;
  try { w = new Worker('scripts/layers-worker.js' + lyAssetQuery()); } catch (e) { fail('the worker could not start'); return; }
  lyMeasureWorker = w; lyMeasureState = 'running'; lyMeasurePaint();
  const settle = (state, why) => {
    if (id !== lyMeasureId) return;   /* a newer payload took over */
    if (lyMeasureWorker === w) { w.terminate(); lyMeasureWorker = null; }
    lyMeasureState = state; lyMeasureWhy = why || '';
    lyMeasurePaint();
  };
  w.onmessage = ev => {
    const d = ev.data || {};
    if (d.id !== id) return;
    if (!d.ok || !lyMeasureFits(d.measure, input)) { settle('failed', d.error || 'the measurement did not fit this payload'); return; }
    lyMeasure = d.measure;
    if (live) { try { localStorage.setItem(LY_MEASURE_KEY, JSON.stringify(d.measure)); } catch { /* storage full or blocked: measured again next load */ } }
    settle('done');
  };
  w.onerror = ev => { if (ev && ev.preventDefault) ev.preventDefault(); settle('failed', (ev && ev.message) || 'the worker failed'); };
  w.postMessage({ id, input, stride: LAYERS_RULES.horizons.measure.stride });
}
/* The demo's measurement starts here, when a write-up first asks for a record; live has measured at payload time. */
function lyMeasureWanted() { if (lyMeasureState === 'idle' && lyInput && lyInput.source !== 'live') lyMeasureFor(lyInput); }
/* A measurement landing repaints what shows it: the not-yet list and an open write-up's Horizons block, in place. */
function lyMeasurePaint() {
  renderLayersNotYet();
  if (!lyData) return;
  const cal = document.getElementById('layersCal');
  if (cal) cal.textContent = lyCalText();
  document.querySelectorAll('#layersGrid .ly-tierh .ly-hzrec').forEach(r => r.replaceWith(lyTierRec(lyState.h, Number(r.dataset.tier))));
  const body = document.getElementById('layersDetailBody'), old = body && lyDetailSt ? body.querySelector('.ly-horizons') : null;
  if (old) old.replaceWith(lyLadder(lyDetailSt));
}
/* A tier's measured record in words for the page's state: the floors' words once measured, else what is happening. */
function lyMeasureWords(cell, tier) {
  if (lyMeasureState === 'done') return layersTierWord(cell, tier);
  if (lyMeasureState === 'running') return 'measuring the hit rate…';
  if (lyMeasureState === 'failed') return 'hit rate not measured: ' + lyMeasureWhy;
  return 'hit rate not measured yet';
}
const lyNth = n => n === 1 ? 'every session' : 'every ' + n + (n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : n % 10 === 1 && n % 100 !== 11 ? 'st' : 'th') + ' session';

/* ── the options market (redesign step 2b, ruling L, 2026-12-09): desk-options' READINGS, printed in a stock's write-up ──
   The feed gathers each stock's chain once a session (the day's put/call, volume, ATM implied volatility, skew, the
   ATM straddle's expected move, premium traded, unusual strikes, and a ring of its last 60 sessions); the page reads
   today against the stock's own past (layersOptionsRead) and prints it. Nothing here scores: the options LEAN — how the
   readings become points — is a scoring rule, ruled on 2026-12-09 (ruling M, "Shadow first, then count"): the three rows
   Flow / Unusual / Skew are read (layersOptionsApply, once a body lands and again after a rescore) and SHOWN in the
   stock card's Why block with the points they would add, while lyHzWeights keeps spreading the options weight over the
   other layers until the 30-session record is in and the owner rules it on. Its own poll (deskOptions), its own switch (DESK_OPTIONS_LIVE,
   on since the owner's deploy of 2026-12-09), so a day the options feed is behind never holds the Strategies Chart back. */
const LY_OPT_POLL_BEHIND_MS = 60_000, LY_OPT_POLL_CURRENT_MS = 30 * 60_000;
let lyOpt = null, lyOptLive = { ok: false, answered: false, target: null, done: null, total: null }, lyOptTimer = 0, lyOptPolling = false;
function lyOptStart(input) {
  if (DESK.mode === 'demo') { lyOpt = buildDemoOptions(input); if (lyData) layersOptionsApply(lyData, lyOpt); return; }
  lyOpt = null;
  if (DESK_OPTIONS_LIVE) lyOptPoll();
}
function lyOptSchedule(ms) {
  clearTimeout(lyOptTimer);
  lyOptTimer = setTimeout(() => {
    if (document.hidden) document.addEventListener('visibilitychange', function back() {
      if (document.hidden) return;
      document.removeEventListener('visibilitychange', back);
      lyOptPoll();
    });
    else lyOptPoll();
  }, ms);
}
async function lyOptPoll() {
  if (lyOptPolling) return;
  lyOptPolling = true;
  let r = null, fresh = false;
  try { r = await deskOptions(); } catch (e) { r = null; }
  lyOptPolling = false;
  /* a body of the same session built again is another body: the feed replaces a session's body once its stocks have
     been gathered again with what an older version left out (the plan chain), and `built` is what tells the two apart */
  if (r && r.payload && (!lyOpt || lyOpt.asOf !== r.payload.asOf || lyOpt.built !== (r.payload.built || null))) {
    try { lyOpt = layersOptionsDecode(r.payload); fresh = true; if (lyData) layersOptionsApply(lyData, lyOpt); } catch (e) { console.warn('Options: the feed did not decode', e && e.message); }
  }
  const was = lyOptLive.ok;
  lyOptLive = { ok: !!r && !r.failed, answered: !!r, target: r ? r.target : lyOptLive.target, done: r ? r.done : null, total: r ? r.total : null };
  if (fresh || was !== lyOptLive.ok) lyOptPaint();
  /* behind: also while the feed says its sweep of the session is unfinished though the body served is already of that
     session — the feed gathering a session again (an older version's rows). Each request moves that sweep one step, so
     the slow pace would leave the replacement hours away with one page driving it (Codex P2, PR #406). */
  const gathering = !!r && r.total > 0 && r.done !== null && r.done < r.total;
  const behind = !lyOptLive.ok || !lyOpt || (r.target && lyOpt.asOf < r.target) || gathering;
  lyOptLive.behind = behind;
  lyOptSchedule(behind ? LY_OPT_POLL_BEHIND_MS : LY_OPT_POLL_CURRENT_MS);
}
/* A payload landing repaints what shows it: the not-yet list and an open write-up's Options market block, in place.
   The card's blocks are rebuilt only while its stock is in the CURRENT scored result, whose objects the readings were
   applied to (lyCardRefresh keeps it there when a session lands; a stock the new session left out keeps the card it had,
   every block from the same day, until it is reopened — Codex P2, PR #395). */
function lyOptPaint() {
  renderLayersNotYet();
  if (lyData) renderLayers();
  const body = document.getElementById('layersDetailBody'), cur = lyDetailSt && lyData && lyData.stocks.includes(lyDetailSt);
  const old = body && cur ? body.querySelector('.ly-options') : null;
  if (old) old.replaceWith(lyOptionsBlock(lyDetailSt));
  const plan = body && cur ? body.querySelector('.ly-plan') : null;   /* the Options plan reads the same body (ruling P) */
  if (plan) plan.replaceWith(lyPlanBlock(lyDetailSt.sym, layersOptionsOne(lyData, lyOpt, lyDetailSt)));
  const back = document.getElementById('layersDetailBackdrop');
  if (lyDetailFund && lyData && lyOpt && back && !back.hidden && !lyDetailSt) { const top = body.scrollTop; lyFundFill(lyDetailFund); body.scrollTop = top; }
  const why = body && cur ? body.querySelector('.ly-why') : null;   /* the Why block's options rows read the same body */
  if (why) why.replaceWith(lyWhyBlock(lyDetailSt));
}
/* The feed's state in one sentence, for the not-yet list and a write-up with nothing to show. */
function lyOptState() {
  if (lyOpt) return null;
  if (DESK.mode === 'demo') return 'the demo carries no options readings';
  if (!DESK_OPTIONS_LIVE) return 'its feed (desk-options) is not connected yet';
  if (!lyOptLive.answered) return 'its feed has not answered yet';
  if (!lyOptLive.ok) return 'its feed is failing';
  return 'its feed has not served a session yet' + (lyOptLive.target && lyOptLive.total ? ' (gathering ' + lyDay(lyOptLive.target) + ': ' + lyOptLive.done + ' of ' + lyOptLive.total + ')' : '');
}
const lyOptK = n => Number.isFinite(n) ? Math.round(n).toLocaleString('en-US') : '—';
const lyOptMoney = v => !Number.isFinite(v) ? '—' : v >= 1e6 ? '$' + (v / 1e6).toFixed(1) + 'M' : v >= 1e3 ? '$' + Math.round(v / 1e3) + 'k' : fmtUsd(v);
const lyOptPct = v => Number.isFinite(v) ? Math.round(v * 100) + '%' : '—';
const lyOptX = v => Number.isFinite(v) ? (v >= 10 ? Math.round(v) : v.toFixed(1)) + '×' : null;
function lyOptRow(b, label, value, note) {
  const row = el('div', 'ly-optrow');
  row.append(el('span', null, label), el('span', 'ly-num', value));
  if (note) row.appendChild(el('span', 'ly-optnote', note));
  b.appendChild(row);
}
/* The card's Options plan (owner ruling P): whether a new call passes the rules today and, when the chain names one,
   the contract, what one costs, the line as two prices, what a 5% fall costs it, the target as two prices and what a
   10% rise pays it (ruling R), and the last day to hold. `sym` is the
   stock's or the fund's ticker, `x` its { row, plan, check } (layersOptionsOne). The numbers are the feed's closing
   quotes; the trade's own line is set from the price paid when it is opened (simLineFor). */
function lyPlanBlock(sym, x) {
  const b = el('div', 'ly-block ly-plan'), P = LAYERS_RULES.optionsPlan, plan = x.plan, ck = x.check;
  b.dataset.pass = String(!!ck.pass);
  const h = el('div', 'ly-layer-h');
  h.append(el('h3', null, 'Options plan'), el('span', 'ly-muted', 'The options rules, for paper trading'));
  b.appendChild(h);
  const state = lyOptState();
  if (state) { b.appendChild(el('p', 'ly-muted ly-optstate', 'No options readings: ' + state + '.')); return b; }
  const gate = ck.checks.gate;
  b.appendChild(el('p', 'ly-planv', ck.pass ? 'Passes the options rules today' + (gate ? ': ' + gate.text + '.' : '.')
    : (ck.fund || (gate && gate.ok) ? 'Held back today: ' : 'Not on the options list: ') + ck.fails.map(f => f.text).join('; ').replace(/\d{4}-\d{2}-\d{2}/g, d => lyDay(d)) + '.'));
  if (plan.ok) {
    lyOptRow(b, 'Contract', lyOplStrike(plan.strike) + ' call, ' + lyDay(plan.exp), plan.days + ' days out'
      + (plan.steps ? ' · ' + plan.steps + ' strike' + (plan.steps === 1 ? '' : 's') + ' under the one nearest ' + Math.round(P.below * 100) + '% below the price, so that a ' + Math.round(P.fall * 100) + '% fall costs it no more than ' + P.cost[1] + '%'
        : ' · the strike nearest ' + Math.round(P.below * 100) + '% below the price'));
    lyOptRow(b, 'One contract', lyOplMoney(plan.cost), 'the mid of ' + fmtUsd(plan.bid) + ' bid and ' + fmtUsd(plan.ask) + ' ask, × 100 shares · open interest ' + lyOptK(plan.oi)
      + ' · put in ' + P.stake + '× the loss you accept: the line stops this one near ' + lyOplMoney(plan.cost * P.optLine));
    lyOptRow(b, 'The line', 'stock ' + fmtUsd(plan.stockLine) + ' or option ' + fmtUsd(plan.optLine), 'sell at whichever comes first: ' + sym + ' ' + Math.round(P.fall * 100) + '% under ' + fmtUsd(plan.spot)
      + ', or the option at half its price. If the stock opens under its line, sell at the open.');
    lyOptRow(b, 'A ' + Math.round(P.fall * 100) + '% fall costs', plan.fallCost == null ? '—' : Math.round(plan.fallCost) + '%',
      plan.fallCost == null ? 'the chain has no strike high enough to read it' : 'of this call, read off its own chain'
        + (plan.fallCost > P.cost[1] ? ' · over ' + P.cost[1] + '%: the option\'s line comes before the stock\'s' : plan.fallCost < P.cost[0] ? ' · under ' + P.cost[0] + '%: the stock\'s line comes first' : ' · the two lines sit close together'));
    lyOptRow(b, 'The target', 'stock ' + fmtUsd(plan.stockTarget) + ' or option ' + fmtUsd(plan.optTarget), 'at whichever comes first, sell ' + simPartWords(P.target.part) + ': ' + sym + ' ' + Math.round(P.target.stock * 100) + '% over ' + fmtUsd(plan.spot)
      + ', or the option at ' + (P.target.opt === 1 ? 'double' : (1 + P.target.opt) + '×') + ' its price. Then sell more or hold by your own call; the rest stays on the line and the clock'
      + (P.target.rest > 0 ? ', and once a part is sold it is sold if the option falls back to ' + (P.target.rest === 1 ? 'the price paid' : Math.round(P.target.rest * 100) + '% of the price paid') : '') + '.');
    lyOptRow(b, 'A ' + Math.round(P.target.stock * 100) + '% rise pays', plan.riseGain == null ? '—' : (plan.riseEst ? 'about ' : '') + Math.round(plan.riseGain) + '%',
      plan.riseGain == null ? 'the chain could not be read for it' : (plan.riseEst ? 'on this call, estimated: the chain gathered has no strike low enough to read it exactly' : 'on this call, read off its own chain')
        + (plan.riseGain < P.target.opt * 100 ? ' · under ' + Math.round(P.target.opt * 100) + '%: the stock\'s target comes before the option\'s' : ' · the option\'s target comes first'));
    lyOptRow(b, 'Last day to hold', lyDay(ck.lastDay), 'the ' + P.clock + 'st session after a purchase on ' + lyDay(ck.buyDay));
  }
  if (ck.checks.earn) lyOptRow(b, 'Earnings', ck.checks.earn.ok ? 'clear' : 'held', ck.checks.earn.text.replace(/\d{4}-\d{2}-\d{2}/g, d => lyDay(d)));
  if (ck.checks.spread) lyOptRow(b, 'Bid/ask gap', plan.spread.toFixed(1) + '%', ck.checks.spread.ok ? 'under ' + ck.checks.spread.max + '% of the option\'s price' : ck.checks.spread.max + '% or more of the option\'s price: too wide to trade well');
  if (!plan.ok) lyOptRow(b, 'Contract', 'none', ck.checks.contract.text);
  lyOptRow(b, 'Weather', lyData && ck.checks.weather ? (layersWeatherLight(lyData).word || 'not read') : '—', ck.checks.weather.text);
  if (plan.ok && ck.checks.contract.ok && simOn()) {
    const occ = simOcc(sym, plan.exp, 'C', plan.strike);
    if (occ) { const sb = el('button', 'ly-btn ly-plansim', 'Simulate this call'); sb.type = 'button'; sb.dataset.occ = occ; b.appendChild(sb); }
  }
  b.appendChild(el('p', 'ly-muted', 'Closing quotes of ' + lyDay(lyOpt.asOf) + (lyOpt.source === 'demo' ? ' (demo: made-up numbers)' : '')
    + '. The line and the clock of a trade are set from the price actually paid. Paper trade first: the past option prices behind these rules were modelled, not measured.'));
  return b;
}
/* A fund's card (SPY, QQQ): the same dialog as a stock's, with the two blocks a fund has — its Options plan and the
   options market's readings — and no ladder, since a fund is not scored. */
let lyDetailFund = null;
function lyFundFill(sym) {
  const body = document.getElementById('layersDetailBody'), x = layersOptionsOne(lyData, lyOpt, null, sym, LAYERS_RULES, lyLineSales());
  const name = (LAYERS_RULES.optionsPlan.funds.find(f => f[0] === sym) || [sym, ''])[1];
  document.getElementById('layersDetailTitle').textContent = sym;
  document.getElementById('layersDetailName').textContent = name;
  const simBtn = document.getElementById('layersSimBtn');
  if (simBtn) { simBtn.dataset.sym = sym; simBtn.hidden = !simOn(); }
  body.textContent = '';
  const meta = el('div', 'ly-meta');
  meta.append(el('p', null, 'Index fund · not scored: it has no tier, no earnings report and no sector'),
    el('p', 'ly-num', x.row && Number.isFinite(x.row.spot) ? fmtUsd(x.row.spot) + ' at the close of ' + lyDay(lyOpt.asOf) : 'No price read'));
  body.append(meta, lyPlanBlock(sym, x), lyOptionsBlock({ sym }, true));
}
function openLayersFund(sym, opener) {
  const back = document.getElementById('layersDetailBackdrop'), body = document.getElementById('layersDetailBody');
  if (!back || !body || !lyData || !lyOpt) return;
  lyDetailSt = null; lyDetailFund = sym;
  lyFundFill(sym);
  openModal(back, { view: true, initialFocus: document.getElementById('layersDetailClose'), restoreFocusTo: opener && opener.isConnected ? opener : null });
  body.scrollTop = 0;
}
function lyOptionsBlock(st, fund) {
  const b = el('div', 'ly-block ly-options');
  const h = el('div', 'ly-layer-h');
  h.append(el('h3', null, 'Options market'), el('span', 'ly-muted', fund ? 'Readings of the fund\'s own chain; a fund is not scored' : 'Readings; the points they would add are in Why above, in shadow'));
  b.appendChild(h);
  const note = t => { b.appendChild(el('p', 'ly-muted ly-optstate', t)); return b; };
  const state = lyOptState();
  if (state) return note('No options readings: ' + state + '.');
  const row = lyOpt.stocks.get(st.sym);
  if (!row) return note('No options chain was gathered for ' + st.sym + ' on ' + lyDay(lyOpt.asOf) + '.');
  if (row.missed) return note('Missed: ' + st.sym + '\'s chain had already rolled to the next session when the feed read it on ' + lyDay(lyOpt.asOf) + ', so there is no reading for that close.');
  const o = layersOptionsRead(row, lyOpt.asOf);
  /* the average is of the sessions in the ten-session window that HAVE the reading, and says how many (Codex P2, PR #391) */
  const past = n => n + ' of its last ' + Math.min(10, o.days) + ' sessions';
  lyOptRow(b, 'Put/call', o.pc == null ? '—' : o.pc.toFixed(2),
    o.pc10 == null ? 'by volume; no average yet (' + o.pcN + ' past session' + (o.pcN === 1 ? '' : 's') + ' with a ratio, of ' + o.days + ')'
      : o.pc10 === 0 ? 'by volume; not one put traded in ' + past(o.pcN) + (o.pc > 0 ? ', so more puts than usual' : '')   /* a zero average is a fact (Codex P2, PR #395) */
      : 'by volume · ' + lyOptX(o.pcX) + ' the ' + o.pc10.toFixed(2) + ' average of ' + past(o.pcN));
  lyOptRow(b, 'Volume', lyOptK(o.vol) + ' contracts', 'calls ' + lyOptK(row.read.cv) + ' · puts ' + lyOptK(row.read.pv) + (o.vol10 == null ? '' : ' · ' + lyOptX(o.volX) + ' the ' + lyOptK(o.vol10) + ' average of ' + past(o.volN)));
  lyOptRow(b, 'Expected move', o.move == null ? '—' : '±' + o.move.toFixed(1) + '%',
    o.move == null ? 'no at-the-money straddle to read' : 'by ' + lyDay(o.moveExp) + (o.moveDays != null ? ' (' + o.moveDays + ' days)' : '') + ', the at-the-money straddle\'s price');
  lyOptRow(b, 'Implied volatility', lyOptPct(o.iv), (o.iv == null ? 'no near expiry to read' : 'at the money, about two weeks out')
    + (o.ivPct == null ? '' : ' · ' + o.ivPct + 'th percentile of its last ' + o.days + ' sessions') + (o.ivM == null ? '' : ' · about a month out ' + lyOptPct(o.ivM)));
  lyOptRow(b, 'Skew', o.skew == null ? '—' : (o.skew > 0 ? '+' : o.skew < 0 ? '−' : '') + Math.abs(o.skew).toFixed(1) + ' pts',
    o.skew == null ? 'no 5%-out-of-the-money pair to read' : o.skew > 0 ? '5%-out-of-the-money puts priced over calls (downside protection bid)' : o.skew < 0 ? '5%-out-of-the-money calls priced over puts (upside bid)' : 'puts and calls priced alike');
  lyOptRow(b, 'Premium traded', lyOptMoney(o.cp + o.pp), 'calls ' + lyOptMoney(o.cp) + ' · puts ' + lyOptMoney(o.pp));
  const un = el('div', 'ly-optrow');
  un.append(el('span', null, 'Unusual strikes'), el('span', 'ly-num', o.un.length ? String(o.un.length) : 'none'));
  if (o.un.length) {
    const ul = el('ul', 'ly-unusual');
    o.un.forEach(u => ul.appendChild(el('li', null, (u.t === 'C' ? 'CALL ' : 'PUT ') + u.k + ' ' + lyDay(u.e) + ' · ' + lyOptK(u.v) + ' traded vs ' + lyOptK(u.oi) + ' open · ' + lyOptMoney(u.pm) + ' · ' + (u.ask === true ? 'at the ask' : u.ask === false ? 'at or under the mid' : 'side unknown'))));
    un.appendChild(ul);
  } else un.appendChild(el('span', 'ly-optnote', 'no strike traded 500+ contracts at 3× its open interest for $250k+ today'));
  b.appendChild(un);
  const idx = Object.entries(lyOpt.idx || {}).map(([k, a]) => a.length ? k.replace('^', '') + ' ' + a[a.length - 1].v : null).filter(Boolean);
  b.appendChild(el('p', 'ly-muted', 'Read from ' + lyOptK(o.n) + ' contracts across ' + o.exps.length + ' expir' + (o.exps.length === 1 ? 'y' : 'ies') + ' at the close of ' + lyDay(lyOpt.asOf)
    + (lyData && lyOpt.asOf !== lyData.asOf ? ' (the Strategies Chart is scored on ' + lyDay(lyData.asOf) + ')' : '') + (idx.length ? ' · market: ' + idx.join(' · ') : '')
    + (lyOpt.source === 'demo' ? ' · demo: made-up numbers' : '') + '.'));
  return b;
}
/* ── the live feed (step 2): desk-layers, polled while today's sweep is behind ──
   One request a minute while the feed is still gathering today's session (each request also moves that sweep on), and
   every 30 minutes once it is current; nothing while the tab is hidden. A payload is decoded and scored only when its
   session is new, so a poll that changes nothing repaints nothing but the lamp line. A failed poll keeps the last good
   render under a STALE lamp; with no render yet the panel stays hidden. */
const LY_POLL_BEHIND_MS = 60_000, LY_POLL_CURRENT_MS = 30 * 60_000;
let lyPollTimer = 0, lyPollDueAt = 0, lyPolling = false, lyLive = { fgLast: null, target: null, done: null, total: null, ok: false };
function lyLiveSchedule(ms) {
  clearTimeout(lyPollTimer);
  lyPollDueAt = Date.now() + ms;
  lyPollTimer = setTimeout(() => {
    if (document.hidden) document.addEventListener('visibilitychange', function back() {
      if (document.hidden) return;
      document.removeEventListener('visibilitychange', back);
      lyLivePoll();
    });
    else lyLivePoll();
  }, ms);
}
async function lyLivePoll() {
  if (lyPolling) return;
  lyPolling = true;
  let r = null, fresh = false, input = null;
  try { r = await deskLayers(); } catch (e) { r = null; }
  lyPolling = false;
  if (r && r.payload && (!lyData || lyData.asOf !== r.payload.asOf)) {
    try {
      input = layersDecode(r.payload);
      const scored = layersScore(input);
      if (scored.stocks.length) { lyData = scored; lySetInput(input); lyLive.fgLast = input.fgLast; fresh = true; lyMeasureFor(input); if (lyOpt) layersOptionsApply(lyData, lyOpt); }
    } catch (e) { console.warn('Layers: the feed did not decode', e && e.message); }
  }
  lyLive = { ...lyLive, ok: !!r && !r.failed, answered: !!r, target: r ? r.target : lyLive.target, done: r ? r.done : null, total: r ? r.total : null };
  const sec = document.getElementById('layersPanel');
  const behind = !lyLive.ok || !lyData || (r.target && lyData.asOf < r.target);
  if (lyData && sec) {
    const first = sec.hidden;
    sec.hidden = false;
    lyWireOnce();
    lyPaintLiveLamp();
    /* Rebuild only for a NEW scored day (or the first reveal): the same day comes
       back on every poll while the next one gathers, and a rebuild would throw
       the reader back to the top and drop keyboard focus each minute. */
    if (first || fresh) { renderLayersNotYet(); renderLayers(); lyCardRefresh(); }
    /* the Trading signals panel reads the same payload, once per new session (off the paint: ~600 tickers × a year) */
    if (fresh && input) { const inp = input; setTimeout(() => { sgSetInput(inp); sgPaintLamp(); }, 0); }
    /* the Gauges panel reads it too: thirteen readings and one sum, so it is drawn with the chart */
    if (fresh && input) ggSetInput(input, lyData.breadth, true);
  }
  lyLiveSchedule(behind ? LY_POLL_BEHIND_MS : LY_POLL_CURRENT_MS);
}
function lyPaintLiveLamp() {
  const lamp = document.getElementById('layersLamp'), stamp = document.getElementById('layersStamp');
  if (!lyData || !lamp || !stamp) return;
  lamp.className = 'lamp ' + (lyLive.ok ? 'lamp--eod' : 'lamp--stale');
  lamp.textContent = lyLive.ok ? 'EOD' : 'STALE';
  const gathering = lyLive.ok && lyLive.target && lyData.asOf < lyLive.target && lyLive.total
    ? ' · gathering ' + lyDay(lyLive.target) + ': ' + lyLive.done + ' of ' + lyLive.total : '';
  stamp.textContent = 'Close of ' + lyDay(lyData.asOf) + gathering + (lyLive.ok ? '' : lyLive.answered ? ' · feed failing' : ' · feed unreachable');
  sgPaintLamp();
  ggPaintLamp();
}
