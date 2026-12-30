'use strict';
/* scripts/panels/strategies.js — Strategies Chart: the panel (head, Picks, Options, Weather), wiring, start.
   One of the page's scripts: index.html loads them in order and they share one scope. */

/* ── the panel: three decks (redesign step 3, owner "Yes to all" 2026-12-09; specs/layers-heat-map/LAYERS_HEAT_MAP.md
   section 6). Picks — the Likely and Lean stocks on each side at the horizon showing, each row its price and the
   readings that pull its score, in words (no letters: owner 2026-12-08, "I don't need the lettering back"); Weather —
   the market readings (A–D), the sectors ranked (E+F) and the options market, each block with its weight at the
   horizon; the Stock card — the horizon ladder and WHY, layer by layer, each row a one-word label, the reading and its
   points, with the evidence card on hover. A horizon switch (1W/1M/3M/6M), Stocks or Options mode, the watchlist
   picker and a search that opens any stock's card. The panel never changes size on a click (owner 2026-11-15): the
   picks scroll inside a box the Weather deck's height sets (lyMatchWeather); under 900px of panel the two decks share
   one box and a button swaps them. */
const lyState = { h: 'w1', kind: 'stocks', hover: true, wl: 'all', sec: -1, q: '', more: {}, wx: false, cardH: null };
let lyWired = false;
let lyWxObs = null;

function lyLoadPrefs() {
  try {
    const v = JSON.parse(localStorage.getItem(LY_STORE) || '{}') || {};
    if (LAYERS_RULES.horizons.order.includes(v.h)) lyState.h = v.h;
    if (['stocks', 'options'].includes(v.kind)) lyState.kind = v.kind;
    if (v.hover === false) lyState.hover = false;
  } catch { /* storage blocked: the defaults stand */ }
}
function lySavePrefs() {
  try { localStorage.setItem(LY_STORE, JSON.stringify({ h: lyState.h, kind: lyState.kind, hover: lyState.hover })); } catch { /* not kept */ }
}
/* The dashboard's own seven heat stops (HEAT.stops), t in −1…+1 spread over −3…+3. */
function lyHeat(t) {
  const s = HEAT.stops, p = Math.max(-3, Math.min(3, (Number.isFinite(t) ? t : 0) * 3));
  let i = 0;
  while (i < s.length - 2 && p > s[i + 1][0]) i++;
  const [p0, c0] = s[i], [p1, c1] = s[i + 1], f = (p - p0) / (p1 - p0);
  return 'rgb(' + c0.map((c, k) => Math.round(c + (c1[k] - c) * f)).join(',') + ')';
}
const lySgn = n => (n > 0 ? '+' + n : n < 0 ? '−' + Math.abs(n) : '0');
const lyDay = iso => { const [y, m, d] = String(iso).split('-').map(Number); return MONTHS[m - 1] + ' ' + d + ', ' + y; };
const lyShortDay = iso => { const [, m, d] = String(iso).split('-').map(Number); return m + '/' + d; };
const lyMax = k => LAYERS_RULES.max[k];
function lyGet(st, k) {
  if ('ABCD'.includes(k)) return lyData.outer[k];
  if ('EF'.includes(k)) return lyData.sectors[st.sec][k];
  return st.g[k];
}
function lyTiming(st) {
  const dk = Number.isFinite(st.dk) ? Math.round(st.dk) : null;
  return st.tm === 'peak' ? 'Short stochastic ' + dk + ', peaking' : st.tm === 'trough' ? 'Short stochastic ' + dk + ', bottoming'
    : 'Short stochastic ' + (dk == null ? 'not available' : dk) + ', mid-range';
}
/* A trade saved before 2026-11-17 recorded "Leans BUY/SELL"; it reads in today's words (owner: "Mild"). */
const lyVerdictWords = v => (typeof v === 'string' ? v.replace(/^Leans (BUY|SELL)$/, 'Mild $1') : v);
const lyTierWord = t => LAYERS_TIER_WORDS[t] || 'Toss-up';
const lyHzNum = v => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(1);   /* one decimal, always: +4.0, not +4 */
const lyHzPts = v => Number.isFinite(v) ? lyHzNum(v) : '—';
function lyHzLine(st) {
  const hz = lyData && lyData.horizons;
  if (!hz || !st.hz) return '—';
  return hz.order.map(h => hz.short[h] + ' ' + lyTierWord(st.hz[h].tier).replace('-', '‑')).join(' · ');   /* a pair never breaks inside itself */
}
const lySigBuy = g => g[0].includes('BUY');
const lyHzName = h => LAYERS_RULES.horizons.names[h] || h;
/* The evidence card for an options row of the Why block (ruling M): the row's reading, the numbers it was read from
   (the stock's own feed row and the day's median skew) and that it is in shadow. No picture: the ring is a month old at most. */
function lyTipOptions(st, k) {
  const tip = lyTipEl(); tip.textContent = '';
  const r = ((st.opt && st.opt.rows) || []).find(x => x.k === k), x = lyOpt && lyOpt.stocks ? layersOptionsRead(lyOpt.stocks.get(st.sym), lyOpt.asOf) : null;
  const sh = lyData && lyData.horizons ? lyData.horizons.optionsShadow : null;
  const h = el('div', 'ly-tip-h');
  h.append(el('span', null, st.sym + ' · Options: ' + (r ? r.word : k)), el('span', 'ly-tp', r ? 'B ' + r.b + ' · S ' + r.s + ' of ' + r.max : '—'));
  tip.appendChild(h);
  if (r) lyTipRow(tip, r.label, '', r.value);
  const n = v => Number.isFinite(v) ? v.toLocaleString('en-US') : '—';
  if (x && k === 'flow') {
    lyTipRow(tip, 'Put/call today', x.pc == null ? '—' : x.pc.toFixed(2), n(x.pv) + ' puts · ' + n(x.cv) + ' calls traded');
    lyTipRow(tip, '10-session average', x.pc10 == null ? 'none yet (' + x.pcN + ' of ' + LAYERS_RULES.horizons.options.flow.minDays + ' sessions)' : x.pc10.toFixed(2) + ' over ' + x.pcN + ' sessions');
    lyTipRow(tip, 'Volume against usual', x.volX == null ? '—' : x.volX.toFixed(2) + '×', n(x.vol) + ' contracts' + (x.vol10 ? ' · usual ' + n(x.vol10) : ''));
  } else if (x && k === 'unusual') {
    if (!(x.un || []).length) lyTipRow(tip, 'Unusual strikes', 'none today');
    (x.un || []).forEach(u => lyTipRow(tip, (u.t === 'C' ? 'CALL ' : 'PUT ') + u.k + ' · ' + lyDay(u.e), lyMoney(u.pm), n(u.v) + ' traded · ' + n(u.oi) + ' open' + (u.ask === true ? ' · at or above the mid' : u.ask === false ? ' · under the mid' : '')));
  } else if (x && k === 'skew') {
    lyTipRow(tip, 'This stock', x.skew == null ? '—' : lySignedPts(x.skew) + ' pts', '5%-out put IV minus 5%-out call IV');
    lyTipRow(tip, 'The day\'s median', sh && sh.medSkew != null ? lySignedPts(sh.medSkew) + ' pts' : '—', sh ? 'across ' + sh.n + ' stocks read' : '');
  }
  tip.appendChild(el('div', 'ly-tip-f', 'In shadow (ruling M, 2026-12-09): shown with the points it would add, counted in no score yet.'));
}
/* The layer weights in force at the horizon: the options share is spread over the others while the options lean is in shadow (ruling M). */
const lyWeights = h => lyHzWeights(h, LAYERS_RULES, !!(lyData && lyData.horizons && lyData.horizons.options));
const lyWPct = w => Math.round(w) + '%';

/* Watchlist membership comes from the watchlists panel's own roster (wlState), read when drawn. */
function lyLists() {
  const lists = (wlState.payload && wlState.payload.lists) || [];
  const by = new Map();
  for (const l of lists) for (const raw of l.symbols || []) {
    const sym = String(raw).toUpperCase().replace('-', '.');
    if (!by.has(sym)) by.set(sym, []);
    if (!by.get(sym).includes(l.title)) by.get(sym).push(l.title);
  }
  return { titles: lists.map(l => l.title), by };
}
const lyOnLists = (st, L) => L.by.get(st.sym) || [];
/* The filters on the Picks deck: the watchlist picker, a sector chosen in the Weather deck, the search box. */
function lyPasses(st, L) {
  const w = lyState.wl, on = lyOnLists(st, L), q = lyState.q.trim().toLowerCase();
  if (w === 'sp' && !st.sp) return false;
  if (w === 'any' && !on.length) return false;
  if (w.startsWith('wl:') && !on.includes(w.slice(3))) return false;
  if (lyState.sec >= 0 && st.sec !== lyState.sec) return false;
  return !q || st.sym.toLowerCase().startsWith(q) || st.name.toLowerCase().includes(q);
}
const lyFiltered = () => !!(lyState.q.trim() || lyState.sec >= 0 || lyState.wl !== 'all');
function lyClearFilters() { lyState.q = ''; lyState.sec = -1; lyState.wl = 'all'; renderLayers(); }
const LY_SEC_ABBR = { 'Information Technology': 'Tech', 'Communication Services': 'Comm', 'Consumer Discretionary': 'Disc',
  'Consumer Staples': 'Staples', 'Health Care': 'Health', 'Financials': 'Fin', 'Industrials': 'Ind', 'Energy': 'Energy',
  'Utilities': 'Util', 'Real Estate': 'RE', 'Materials': 'Mat' };
const lySecAbbr = i => { const n = lyData.sectors[i].name; return LY_SEC_ABBR[n] || n.slice(0, 7); };
/* The options readings of a stock at the close showing, or null (no feed, missed, not gathered). */
const lyKind = () => (lyState.kind === 'options' && lyOpt ? 'options' : 'stocks');

/* ── the head: the horizon switch, Stocks / Options, the watchlist picker, the weights line ── */
function renderLayersControls() {
  const hz = lyData.horizons, H = LAYERS_RULES.horizons;
  const seg = document.getElementById('layersHz');
  if (seg && !seg.children.length) {
    for (const h of H.order) { const b = el('button', null, H.names[h]); b.type = 'button'; b.dataset.h = h; b.title = 'Score and tiers for the next ' + H.sessions[h] + ' sessions'; seg.appendChild(b); }
  }
  if (seg) seg.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.h === lyState.h)));
  const kind = lyKind();
  document.querySelectorAll('#layersKind button').forEach(b => {
    b.setAttribute('aria-pressed', String(b.dataset.kind === kind));
    if (b.dataset.kind === 'options') {
      const why = lyOptState();
      b.disabled = !!why;
      b.title = why ? 'No options readings: ' + why : 'The options rules: the two index funds and the stocks that pass, each with its call and its line';
    }
  });
  const wl = document.getElementById('layersWl');
  if (wl) {
    const L = lyLists();
    const opts = [['all', 'All stocks'], ['sp', 'S&P 500 only'], ['any', 'Any watchlist (' + lyData.stocks.filter(s => lyOnLists(s, L).length).length + ')']];
    L.titles.forEach(tl => { const n = lyData.stocks.filter(s => lyOnLists(s, L).includes(tl)).length; if (n) opts.push(['wl:' + tl, tl + ' (' + n + ')']); });
    const sig = opts.map(o => o.join('\u0001')).join('\u0002');
    if (wl.dataset.k !== sig) {
      wl.textContent = '';
      opts.forEach(([v, t]) => wl.appendChild(new Option(t, v)));
      wl.dataset.k = sig;
    }
    if (![...wl.options].some(o => o.value === lyState.wl)) lyState.wl = 'all';
    wl.value = lyState.wl;
  }
  const q = document.getElementById('layersQ');
  if (q && q.value !== lyState.q) q.value = lyState.q;
  const cal = document.getElementById('layersCal');
  if (cal) cal.textContent = lyCalText();
  const sub = document.getElementById('layersSub');
  if (sub) {
    const sp = lyData.stocks.filter(s => s.sp).length, ex = lyData.stocks.length - sp;
    sub.textContent = sp + ' S&P 500 + ' + ex + ' watchlist stocks · close of ' + lyDay(lyData.asOf) + ' · rules ' + lyData.version + (hz ? ' · ' + hz.n + ' ranked' : '');
  }
}
/* What the horizon weighs and what its Likely tiers have done (ruling K's measured record), in one line. */
function lyCalText() {
  if (lyKind() === 'options') {   /* ruling P: the Options side reads its own rules, whatever horizon is showing */
    const P = LAYERS_RULES.optionsPlan;
    return 'Options rules, for paper trading: a call ' + P.expiry.min + ' to ' + P.expiry.max + ' days out, struck about ' + Math.round(P.below * 100) + '% under the price. Sell when the option is down '
      + Math.round(P.optLine * 100) + '% or the stock ' + Math.round(P.fall * 100) + '%, whichever comes first, and by the ' + P.clock + 'st session. When the option is up ' + Math.round(P.target.opt * 100) + '% or the stock ' + Math.round(P.target.stock * 100)
      + '%, sell ' + simPartWords(P.target.part) + ', then more or hold by your own call.' + (P.target.rest > 0 ? ' Once a part is sold, the rest is sold if the option falls back to the price paid.' : '') + ' No new call in greed weather; never a put. A stock\'s call needs a bid/ask gap under ' + P.spreadMaxStock + '%; after a fund\'s call is sold at its line, no new call on it for ' + P.wait + ' sessions. The list reads the 1-month tier whatever horizon is showing.';
  }
  const h = lyState.h, w = lyWeights(h), M = LAYERS_RULES.horizons;
  let t = 'At ' + lyHzName(h) + ' the score weighs the stock ' + lyWPct(w.stock) + ', its sector ' + lyWPct(w.sector) + ' and the market ' + lyWPct(w.macro);
  t += w.options ? ' and the options market ' + lyWPct(w.options) + '.' : '; the options market\'s ' + M.layers[h].options + '% is in shadow, spread over them until its record is in.';
  const rec = tier => { const cell = lyMeasure && lyMeasure.per && lyMeasure.per[h] ? lyMeasure.per[h][tier] : null; return lyMeasureWords(cell, tier); };
  t += ' ' + lyTierWord(2) + ': ' + rec(2) + '. ' + lyTierWord(-2) + ': ' + rec(-2) + '.';
  const note = layersHzNote(h);   /* ruling O: a horizon that has shown no edge says so beside its scores */
  if (note) t += ' ' + note.short;
  return t;
}

/* ── the Picks deck ── */
const LY_PICK_ROWS = 6;   /* rows shown a tier before "N more" */
function lyPickRow(st, h, L) {
  const b = el('button', 'ly-tile');
  b.type = 'button'; b.dataset.sym = st.sym;
  const x = st.hz && st.hz[h];
  b.setAttribute('aria-label', st.sym + ', ' + st.name + ', ' + (x ? lyTierWord(x.tier) + ' at ' + lyHzName(h) + ', score ' + lyHzNum(x.score) : '') + '. Opens the stock card.');
  const who = el('span', 'ly-who');
  who.append(el('span', 'ly-tk', st.sym), el('span', 'ly-nm', st.name));
  const px = el('span', 'ly-px');
  const c = el('span', 'ly-num ly-chg' + (st.chg > 0 ? ' ly-p--buy' : st.chg < 0 ? ' ly-p--sell' : ''), fmtPct(st.chg));
  px.append(el('span', 'ly-num', fmtUsd(st.px)), c);
  const chips = el('span', 'ly-chips');
  const add = (cls, text, title) => { const c = el('span', 'ly-chip' + (cls ? ' ly-chip--' + cls : ''), text); if (title) c.title = title; chips.appendChild(c); };
  if (st.sig.length) { const g = st.sig[st.sig.length - 1]; add('rule', g[0] + ' · ' + lyShortDay(g[1]), st.sig.map(s => s[0] + ' fired ' + lyDay(s[1])).join('; ')); }
  for (const c of layersPickChips(st, lyData, h, 4).filter(c => c.k !== 'rule').slice(0, 3)) add(c.pts > 0 ? 'buy' : 'sell', c.word + ' · ' + c.short, c.word + ': ' + lyHzPts(c.pts) + ' pts toward the ' + lyHzName(h) + ' score');
  const on = lyOnLists(st, L);
  if (on.length) b.title = 'On your ' + on.join(', ') + ' list' + (on.length > 1 ? 's' : '');
  b.append(who, px, chips);
  return b;
}
/* The record of a tier at the horizon, for a tier heading; repainted in place when the measurement lands (lyMeasurePaint). */
function lyTierRec(h, tier) {
  const cell = lyMeasure && lyMeasure.per && lyMeasure.per[h] ? lyMeasure.per[h][tier] : null;
  const s = el('span', 'ly-hzrec', lyMeasureWords(cell, tier));
  s.dataset.tier = tier;
  return s;
}
function lyTierHead(h, tier, n) {
  const M = LAYERS_RULES.horizons, d = el('div', 'ly-tierh ly-tierh--' + (tier > 0 ? 'up' : 'down'));
  const t = el('span', 'ly-tiern', lyTierWord(tier));
  t.append(el('span', 'ly-muted', ' · ' + (Math.abs(tier) === 2 ? 'top ' + Math.round(M.tiers.likely * 100) + '%' : 'next ' + Math.round(M.tiers.lean * 100) + '%') + ' · ' + n + (n === 1 ? ' stock' : ' stocks')));
  d.append(t, lyTierRec(h, tier));
  return d;
}
function lyPickColumn(side, picks, h, L, full) {
  const col = el('div', 'ly-col ly-col--' + side), up = side === 'up';
  col.appendChild(el('h3', 'ly-colh', lyTierWord(up ? 2 : -2)));
  let shown = 0, hidden = 0;
  const key = side + ':' + h, more = !!lyState.more[key];
  for (const [tier, list] of [[up ? 2 : -2, picks.likely], [up ? 1 : -1, picks.lean]]) {
    if (!list.length) continue;
    col.appendChild(lyTierHead(h, tier, list.length));
    for (const st of list) {
      if (!more && shown >= LY_PICK_ROWS) { hidden++; continue; }
      col.appendChild(lyPickRow(st, h, L)); shown++;
    }
  }
  if (!shown && !hidden) col.appendChild(el('p', 'ly-muted ly-none', (full ? 'No stock is Likely or Lean ' + (up ? 'up' : 'down') : 'None of the filtered stocks is Likely or Lean ' + (up ? 'up' : 'down')) + ' at ' + lyHzName(h) + '.'));
  if (hidden) {
    const b = el('button', 'ly-link ly-more', hidden + ' more ▸'); b.type = 'button'; b.dataset.side = side;
    col.appendChild(b);
  }
  return col;
}
/* ── the Options side (owner ruling P, 2026-12-24, "Build it, funds and stocks"; rules file section 4): the two index
   funds on top, then only the stocks that pass the options rules, each with the call the rules name, what one costs and
   the line as two prices; the stocks another step holds back are counted by that step and listed on request. In greed
   weather the list says no new call. A row opens the stock's card (its Options plan block) or the fund's. ── */
const lyOplMoney = v => (Number.isFinite(v) ? '$' + Math.round(v).toLocaleString('en-US') : '—');
const lyOplStrike = k => '$' + (+Number(k).toFixed(2));
const lyOplHeldWords = { weather: 'greed weather', earn: 'earnings inside the hold or no date', contract: 'no contract to name', spread: 'a bid/ask gap of ' + LAYERS_RULES.optionsPlan.spreadMaxStock + '% or more', gate: 'not Likely up or oversold', wait: 'a wait after a call sold at its line' };
/* Ruling S: the day each fund's latest call was sold at its line, read off the simulated trades this page holds
   (null until they are loaded, or where the panel is off: nothing is then held back on a guess). */
function lyLineSales() {
  if (!simOn() || !simLoaded) return null;
  return simLineSales(simTrades.filter(t => t.closedAt && !t.settled).map(t => {
    const p = simParsed(t), ls = simLineOf(t) ? simLineState(t) : null;
    return { kind: p.kind, right: p.right, side: t.side, under: p.under, closedDay: simNyDay(new Date(t.closedAt)), state: ls ? ls.state : null, which: ls && ls.hit ? ls.hit.which : null };
  }));
}
/* The trades load, close and lock on their own clock, after the Strategies Chart has drawn. `lySalesDrawn` is what the
   Options side last drew from; when the trades come to say something else (a call sold at its line, the trades
   arriving after an unlock, a lock) renderSim() has the Options side drawn again, so the wait never waits on a click. */
let lySalesDrawn = 'null';
const lySalesKey = () => JSON.stringify(lyLineSales());
function lyLineSalesCheck() {
  if (lyData && lyKind() === 'options' && lySalesKey() !== lySalesDrawn) renderLayers();
}
function lyOplRow(x) {
  const b = el('button', 'ly-tile ly-opl'), st = x.st || null, sym = st ? st.sym : x.sym, plan = x.plan, ck = x.check;
  b.type = 'button';
  if (st) b.dataset.sym = sym; else b.dataset.fund = sym;
  b.dataset.pass = String(!!ck.pass);
  const who = el('span', 'ly-who');
  who.append(el('span', 'ly-tk', sym), el('span', 'ly-nm', st ? st.name : x.name));
  const px = el('span', 'ly-px'), spot = st ? st.px : x.row && x.row.spot;
  px.append(el('span', 'ly-num', Number.isFinite(spot) ? fmtUsd(spot) : '—'), el('span', 'ly-mv', plan.ok ? lyOplStrike(plan.strike) + ' call · ' + lyShortDay(plan.exp) : 'no contract'));
  const chips = el('span', 'ly-chips');
  const add = (cls, text, title) => { const c = el('span', 'ly-chip' + (cls ? ' ly-chip--' + cls : ''), text); if (title) c.title = title; chips.appendChild(c); };
  if (st && ck.checks.gate.ok) add('buy', ck.checks.gate.likely ? 'Likely up 1M' + (ck.checks.gate.low ? ' · %K ' + Math.round(st.k) : '') : '%K ' + (Math.round(st.k * 10) / 10), ck.checks.gate.text);
  if (plan.ok) {
    add('opt', 'One contract ' + lyOplMoney(plan.cost), 'The mid of ' + fmtUsd(plan.bid) + ' bid and ' + fmtUsd(plan.ask) + ' ask, × 100 shares');
    add('opt', 'Line ' + fmtUsd(plan.stockLine) + ' or option ' + fmtUsd(plan.optLine), 'Sell when the stock is 5% under its price or the option is at half its price, whichever comes first');
    if (plan.fallCost != null) add('opt', '5% fall costs ' + Math.round(plan.fallCost) + '%', 'What a 5% fall in the stock takes off this call, read off its own chain');
    add('opt', 'Target ' + fmtUsd(plan.stockTarget) + ' or option ' + fmtUsd(plan.optTarget), 'Sell ' + simPartWords(LAYERS_RULES.optionsPlan.target.part) + ' when the stock is 10% over its price or the option at double its price, whichever comes first; then more or hold by your own call' + (LAYERS_RULES.optionsPlan.target.rest > 0 ? '. Once a part is sold, the rest is sold if the option falls back to the price paid' : ''));
  }
  for (const f of ck.fails) add('rule', 'Held: ' + f.text.replace(/\d{4}-\d{2}-\d{2}/g, d => lyDay(d)), 'This step of the options rules holds it back');
  b.setAttribute('aria-label', sym + ', ' + (st ? st.name : x.name) + ', ' + (plan.ok ? lyOplStrike(plan.strike) + ' call expiring ' + lyDay(plan.exp) + ', one contract ' + lyOplMoney(plan.cost) : 'no contract')
    + (ck.pass ? ', passes the options rules' : ', held back: ' + ck.fails.map(f => f.text).join('; ')) + '. Opens the card.');
  b.append(who, px, chips);
  return b;
}
function renderLayersOptionsList(grid) {
  const L = lyLists(), O = layersOptionsList(lyData, lyOpt, LAYERS_RULES, lyLineSales()), P = LAYERS_RULES.optionsPlan, state = O.light.state;
  const keep = l => l.filter(x => lyPasses(x.st, L));
  const pass = keep(O.pass), held = keep(O.held), full = !lyFiltered();
  grid.textContent = '';
  const box = el('div', 'ly-oplist');
  box.dataset.weather = state || 'unread';
  const ban = el('p', 'ly-oplban' + (state === 'greed' ? ' is-greed' : ''),
    state === 'greed' ? 'Greed weather: no new call today. The contracts below are what the rules would name, for reference.'
      : state === 'fear' ? 'Fear weather: the rules go on. Buy in two or three parts over several days; each part is its own trade with its own line.'
      : state === 'ordinary' ? 'Ordinary weather: the rules go on.' : 'The weather could not be read today (' + (O.light.why || 'no reading') + '), so the greed rule is not checked.');
  box.appendChild(ban);
  if (O.gathered && O.stale) box.appendChild(el('p', 'ly-oplban is-wait', 'The options quotes are of ' + lyDay(O.optAsOf) + ' and the scores of ' + lyDay(O.asOf) + ': no contract passes until both are of the same close. The contracts below are for reference.'));
  if (!O.gathered) box.appendChild(el('p', 'ly-oplban is-wait', 'The options feed has not gathered the 2 to 3 month chain or the earnings dates for this close, so no contract can be named.'));
  const fh = el('h3', 'ly-colh', 'Index funds');
  fh.appendChild(el('span', 'ly-muted', ' · the default'));
  box.appendChild(fh);
  O.funds.forEach(f => box.appendChild(lyOplRow(f)));
  const sh = el('h3', 'ly-colh', 'Stocks that pass');
  sh.appendChild(el('span', 'ly-muted', ' · ' + pass.length + (full ? '' : ' of ' + O.pass.length) + ' · Likely up at 1 month or 13-week %K ' + P.gate.kMax + ' or less, no earnings before ' + lyShortDay(O.lastDay) + ', bid/ask gap under ' + P.spreadMaxStock + '%'));
  box.appendChild(sh);
  const moreP = !!lyState.more['opl:pass'];
  pass.forEach((x, i) => { if (moreP || i < LY_PICK_ROWS) box.appendChild(lyOplRow(x)); });
  if (!pass.length) box.appendChild(el('p', 'ly-muted ly-none', state === 'greed' ? 'No new call in greed weather.' : full ? 'No stock passes the options rules today.' : 'None of the filtered stocks passes the options rules.'));
  if (!moreP && pass.length > LY_PICK_ROWS) { const m = el('button', 'ly-link ly-oplmore', (pass.length - LY_PICK_ROWS) + ' more ▸'); m.type = 'button'; m.dataset.more = 'opl:pass'; box.appendChild(m); }
  if (held.length) {
    const by = {};
    held.forEach(x => { const k = x.check.fails[0].k; by[k] = (by[k] || 0) + 1; });
    const hh = el('h3', 'ly-colh ly-oplheldh', 'Held back');
    hh.appendChild(el('span', 'ly-muted', ' · ' + held.length + ' · ' + Object.entries(by).map(([k, n]) => n + ' ' + lyOplHeldWords[k]).join(', ')));
    box.appendChild(hh);
    if (lyState.more['opl:held']) held.forEach(x => box.appendChild(lyOplRow(x)));
    else { const m = el('button', 'ly-link ly-oplmore', 'Show them ▸'); m.type = 'button'; m.dataset.more = 'opl:held'; box.appendChild(m); }
  }
  /* a search reaches any stock: one that is not on the list shows why (the gate), and opens its card like the rest */
  const q = lyState.q.trim();
  if (q) {
    const on = new Set([...pass, ...held].map(x => x.st.sym));
    const others = lyData.stocks.filter(s => !on.has(s.sym) && lyPasses(s, L)).sort((a, b) => (a.sym.toLowerCase().startsWith(q.toLowerCase()) ? 0 : 1) - (b.sym.toLowerCase().startsWith(q.toLowerCase()) ? 0 : 1) || (a.sym < b.sym ? -1 : 1));
    if (others.length) {
      box.appendChild(el('h3', 'ly-colh', 'Other matches · not on the options list'));
      others.slice(0, 12).forEach(st => box.appendChild(lyOplRow(Object.assign({ st }, layersOptionsOne(lyData, lyOpt, st)))));
      if (others.length > 12) box.appendChild(el('p', 'ly-muted ly-none', (others.length - 12) + ' more match: type more of the name.'));
    }
  }
  grid.appendChild(box);
  const cnt = document.getElementById('layersCount');
  if (cnt) {
    cnt.textContent = O.funds.length + ' funds · ' + (full ? O.pass.length : pass.length + ' of ' + O.pass.length) + ' stocks pass · ' + O.held.length + ' held back';
    cnt.title = 'The options rules on the close of ' + lyDay(O.asOf) + ': bought ' + lyDay(O.buyDay) + ', the last day to hold would be ' + lyDay(O.lastDay);
  }
  const clr = document.getElementById('layersClear');
  if (clr) clr.classList.toggle('is-off', !lyFiltered());
}
function renderLayersPicks(grid) {
  if (lyKind() === 'options') { renderLayersOptionsList(grid); return; }
  const h = lyState.h, L = lyLists(), all = layersPicks(lyData, h);
  const keep = l => l.filter(s => lyPasses(s, L));
  const picks = { up: { likely: keep(all.up.likely), lean: keep(all.up.lean) }, down: { likely: keep(all.down.likely), lean: keep(all.down.lean) } };
  const nAll = [all.up.likely, all.up.lean, all.down.likely, all.down.lean].reduce((s, l) => s + l.length, 0);
  const nShown = [picks.up.likely, picks.up.lean, picks.down.likely, picks.down.lean].reduce((s, l) => s + l.length, 0);
  const q = lyState.q.trim();
  const inPicks = new Set([...picks.up.likely, ...picks.up.lean, ...picks.down.likely, ...picks.down.lean].map(s => s.sym));
  const others = q ? lyData.stocks.filter(s => !inPicks.has(s.sym) && lyPasses(s, L)).sort((a, b) => (a.sym.toLowerCase().startsWith(q.toLowerCase()) ? 0 : 1) - (b.sym.toLowerCase().startsWith(q.toLowerCase()) ? 0 : 1) || (a.sym < b.sym ? -1 : 1)) : [];
  grid.textContent = '';
  if (q && !nShown && !others.length) { lyEmpty(grid); }
  else {
    const cols = el('div', 'ly-cols');
    cols.append(lyPickColumn('up', picks.up, h, L, !lyFiltered()), lyPickColumn('down', picks.down, h, L, !lyFiltered()));
    grid.appendChild(cols);
    if (others.length) {
      const o = el('div', 'ly-others');
      o.appendChild(el('h3', 'ly-colh', 'Other matches · toss-up at ' + lyHzName(h)));
      others.slice(0, 12).forEach(st => o.appendChild(lyPickRow(st, h, L)));
      if (others.length > 12) o.appendChild(el('p', 'ly-muted ly-none', (others.length - 12) + ' more match: type more of the name.'));
      grid.appendChild(o);
    }
  }
  const cnt = document.getElementById('layersCount');
  if (cnt) {
    cnt.textContent = (lyFiltered() ? nShown + ' of ' + nAll + ' picks' : nAll + ' picks') + ' · ' + lyData.stocks.length + ' stocks';
    cnt.title = nAll + ' Likely and Lean stocks of ' + lyData.stocks.length + ' at ' + lyHzName(h) + (lyFiltered() ? ' · ' + nShown + ' pass the filters' : '');
  }
  const clr = document.getElementById('layersClear');
  // Kept in its place while off (visibility, not [hidden]): a filter never re-wraps the row (owner 2026-11-15: no resize on a click).
  if (clr) clr.classList.toggle('is-off', !lyFiltered());
}
function lyEmpty(grid) {
  const p = el('div', 'ly-empty');
  p.appendChild(el('p', null, 'No stocks match your search.'));
  const b = el('button', 'legacy-btn legacy-btn-secondary ly-clear-search', 'Clear search');
  b.type = 'button';
  b.addEventListener('click', () => { lyClearFilters(); const q = document.getElementById('layersQ'); if (q) q.focus(); });
  p.appendChild(b);
  grid.appendChild(p);
}

/* ── the Weather deck: the market (A–D), the sectors ranked (E+F), the options market ── */
function lyWxHead(name, note) {
  const h = el('h3', 'ly-wh', name);
  h.appendChild(el('span', 'ly-muted', note));
  return h;
}
function lyWxTile(k, word, value, pts, title) {
  const t = el(k ? 'button' : 'div', 'ly-wtile');
  if (k) { t.type = 'button'; t.dataset.out = k; }
  t.append(el('span', 'ly-wk', word), el('span', 'ly-wv ly-num', value));
  if (pts !== undefined) t.appendChild(el('span', 'ly-wp ly-num' + (pts > 0 ? ' ly-p--buy' : pts < 0 ? ' ly-p--sell' : ''), lyHzPts(pts) + ' pts'));
  if (title) t.title = title;
  return t;
}
function renderLayersWeather(box) {
  const h = lyState.h, w = lyWeights(h), M = LAYERS_RULES.horizons, hz = lyData.horizons;
  box.textContent = '';
  /* Market: one tile a reading of letters A to D (the rows of the macro layer, the same for every stock), its points toward the horizon score */
  const bd = layersHzBreakdown(lyData.stocks[0], lyData, h), mac = bd.layers.macro;
  const mb = el('div', 'ly-wb ly-wb--market');
  mb.appendChild(lyWxHead('Market', 'counts ' + lyWPct(w.macro) + ' at ' + lyHzName(h)));
  const tiles = el('div', 'ly-wtiles');
  for (const r of mac.rows) tiles.appendChild(lyWxTile(r.k, r.word, layersShortReading(r), r.pts, r.label + ': ' + r.value));
  mb.appendChild(tiles);
  const macroMax = Math.round(w.macro * 10) / 10, net = el('div', 'ly-net');
  net.append(el('span', null, 'Market, net'), lyNetBar(mac.pts, macroMax), el('span', 'ly-num' + (mac.pts > 0 ? ' ly-p--buy' : mac.pts < 0 ? ' ly-p--sell' : ''), lyHzPts(mac.pts) + ' of ±' + macroMax));
  mb.appendChild(net);
  box.appendChild(mb);
  /* Sectors: ranked by E + F, best first; a bar on the heat scale; a click filters the picks to that sector */
  const sb = el('div', 'ly-wb ly-wb--sectors');
  sb.appendChild(lyWxHead('Sectors', 'count ' + lyWPct(w.sector) + ' at ' + lyHzName(h) + ' · click one to filter the picks'));
  const list = el('div', 'ly-secs'), secMax = lyMax('E') + lyMax('F');
  layersSectorRank(lyData, h).forEach((s, i) => {
    const b = el('button', 'ly-sec'); b.type = 'button'; b.dataset.sec = s.i;
    b.setAttribute('aria-pressed', String(lyState.sec === s.i));
    b.title = s.name + ' (' + s.fund + '): sector letters E + F ' + lySgn(s.lean) + ' of ±' + secMax + ' · ' + lyHzPts(s.pts) + ' pts toward every ' + s.name + ' stock\'s ' + lyHzName(h) + ' score · ' + s.n + ' stocks';
    const bar = el('span', 'ly-secbar'), fill = el('i');
    fill.style.width = Math.round(Math.abs(s.lean) / secMax * 100) + '%';
    fill.style.background = lyHeat(s.lean / secMax);
    bar.appendChild(fill);
    b.append(el('span', 'ly-rank ly-num', String(i + 1)), el('span', 'ly-secn', lySecAbbr(s.i)), bar, el('span', 'ly-num ly-secv' + (s.lean > 0 ? ' ly-p--buy' : s.lean < 0 ? ' ly-p--sell' : ''), lySgn(s.lean)));
    list.appendChild(b);
  });
  sb.appendChild(list);
  box.appendChild(sb);
  /* Options market: the feed's readings across every stock it read (the lean is in shadow, ruling M: the rows and their would-be points are in each stock's Why block) */
  const ob = el('div', 'ly-wb ly-wb--options');
  /* one short line at every horizon (a second line would move the panel's height on a horizon click, owner 2026-11-15) */
  const oh = lyWxHead('Options market', w.options ? 'counts ' + lyWPct(w.options) + ' at ' + lyHzName(h) : M.layers[h].options + '% at ' + lyHzName(h) + ', in shadow');
  if (!w.options) oh.title = 'The options market\'s ' + M.layers[h].options + '% of the ' + lyHzName(h) + ' score is spread over the other layers while its rule (the options lean, ruling M) runs in shadow: each stock\'s Why block shows the points it would add.';
  ob.appendChild(oh);
  const om = layersOptionsMarket(lyOpt), state = lyOptState();
  if (state || !om || !om.n) ob.appendChild(el('p', 'ly-muted ly-optstate', 'No options readings: ' + (state || 'nothing was read') + '.'));
  else {
    const ot = el('div', 'ly-wtiles ly-wtiles--opt');
    const cmp = om.pc10 != null && om.pcM != null;
    ot.appendChild(lyWxTile(null, 'Put/call', om.pc == null ? '—' : om.pc.toFixed(2), undefined, 'Puts traded over calls traded across ' + om.n + ' stocks today' + (cmp ? '; the ' + om.nM + ' of them read on every one of the last ' + om.pcDays + ' sessions stand at ' + om.pcM.toFixed(2) + ' today against ' + om.pc10.toFixed(2) + ' averaged over those sessions (a stock new to the feed is never compared with a past it had no part in)' : '')));
    ot.lastChild.appendChild(el('span', 'ly-ws', om.pc == null ? 'no volume read' : !cmp ? 'by volume · no average yet' : (om.pcM > om.pc10 * 1.1 ? 'puts heavier than usual' : om.pcM < om.pc10 * 0.9 ? 'calls heavier than usual' : 'about usual') + ' · ' + om.pcDays + '-day ' + om.pc10.toFixed(2)));
    const vix = lyData.outer.vix, ratio = om.vix9d != null && Number.isFinite(vix) && vix > 0 ? om.vix9d / vix : null;
    ot.appendChild(lyWxTile(null, 'VIX9D / VIX', ratio == null ? '—' : ratio.toFixed(2), undefined, '9-day implied volatility over the 30-day: over 1 the next days are priced rougher than the month'));
    ot.lastChild.appendChild(el('span', 'ly-ws', ratio == null ? 'not read' : ratio > 1.05 ? 'near-term stress' : ratio < 0.9 ? 'calm week priced' : 'in line'));
    ot.appendChild(lyWxTile(null, 'SKEW', om.skew == null ? '—' : String(Math.round(om.skew)), undefined, 'CBOE SKEW: how dearly far out-of-the-money S&P puts are priced; about 100 is flat, 150 very steep'));
    ot.lastChild.appendChild(el('span', 'ly-ws', om.skew == null ? 'not read' : om.skew >= 140 ? 'tail puts bid' : om.skew <= 115 ? 'tail risk cheap' : 'ordinary'));
    ot.appendChild(lyWxTile(null, 'VVIX', om.vvix == null ? '—' : String(Math.round(om.vvix)), undefined, 'The volatility of the VIX itself'));
    ot.lastChild.appendChild(el('span', 'ly-ws', om.vvix == null ? 'not read' : om.vvix >= 110 ? 'hedging demand high' : om.vvix <= 85 ? 'quiet' : 'ordinary'));
    ob.appendChild(ot);
    const un = el('div', 'ly-net ly-unus');
    un.append(el('span', null, 'Unusual strikes today'), el('span', 'ly-num', ''));
    un.lastChild.append(el('b', null, String(om.callHeavy)), document.createTextNode(' call-heavy · '), el('b', null, String(om.putHeavy)), document.createTextNode(' put-heavy · ' + om.n + ' stocks read'));
    ob.appendChild(un);
    const sh = lyData.horizons && lyData.horizons.optionsShadow, c = sh && sh.counts ? sh.counts[h] : null;
    ob.appendChild(el('p', 'ly-muted ly-wnote', 'Readings at the close of ' + lyDay(lyOpt.asOf) + (lyOpt.source === 'demo' ? ' · demo: made-up numbers' : '') + '. In shadow' + (c ? ': ' + c.up + ' stocks lean up, ' + c.down + ' down on their options rows at ' + lyHzName(h) : '') + '; nothing counts yet.'));
  }
  box.appendChild(ob);
}
/* The weather light (owner ruling N, 2026-12-24): Fear, Ordinary or Greed in the panel's head, read by
   layersWeatherLight off the day's VIX close and breadth, with what the S&P 500 did after such days (the record is
   LAYERS_LIGHT_RECORD, measured once on ten years; nothing here scores). The line names the state in words, never by
   colour alone; green marks fear because the record favours a BUY there (ruling A), and no state wears the SELL ink:
   none gave a short better than even odds. Its text follows the DAY, never a button, so no click changes its length
   (owner 2026-11-15: the panel's size never moves on a click). */
function lyLightN(n) { return Number(n).toLocaleString('en-US'); }
function lyLightAvg(v) { return (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(1) + '%'; }
function lyLightWhen(k) { return k === 'ordinary' ? 'On ordinary days' : 'After ' + k + ' days'; }
function lyLightDays(r) { return lyLightN(r.days) + ' days' + (r.episodes ? ' in ' + r.episodes + ' episodes' : ''); }
function renderLayersLight() {
  const box = document.getElementById('layersLight');
  if (!box || !lyData) return;
  const w = layersWeatherLight(lyData), L = LAYERS_RULES.light, REC = LAYERS_LIGHT_RECORD;
  box.hidden = false;
  box.dataset.state = w.state || 'none';
  const st = document.getElementById('layersLightState'), rd = document.getElementById('layersLightRead'), rc = document.getElementById('layersLightRec');
  if (st) { st.textContent = 'Weather: ' + (w.word || 'not read'); st.className = 'ly-lstate' + (w.state ? ' ly-lstate--' + w.state : ''); }
  if (rd) rd.textContent = 'VIX ' + (w.vix == null ? '—' : w.vix.toFixed(1)) + ' · ' + (w.breadth == null ? '—' : Math.round(w.breadth) + '%') + ' of S&P 500 stocks above their 50-day';
  if (rc) {
    const r = w.record;
    rc.textContent = !r ? 'No weather today: ' + w.why + '.'
      : lyLightWhen(w.state) + ' the S&P 500 rose over the next month ' + r.m1.up + '% of the time, ' + lyLightAvg(r.m1.avg) + ' on average (' + lyLightDays(r) + '); over the next week ' + r.w1.up + '%. Recipe: ' + w.size + '.';
  }
  const pop = document.getElementById('layersNoteLight');
  if (pop && pop.dataset.k !== REC.measured) {
    pop.textContent = '';
    pop.dataset.k = REC.measured;
    const line = (k) => { const r = REC[k]; return 'higher a month later on ' + r.m1.up + '% of them (' + lyLightAvg(r.m1.avg) + ' on average) and a week later on ' + r.w1.up + '% (' + lyLightAvg(r.w1.avg) + ')'; };
    pop.appendChild(el('span', 'ly-pp', 'What the S&P 500 did after each kind of day, measured once on ten years of daily closes (sessions ' + lyDay(REC.from) + ' to ' + lyDay(REC.to) + '), the breadth read on the index\'s members as they stood on each day.'));
    pop.appendChild(el('span', 'ly-li', 'Fear — the VIX at ' + L.fearVix + ' or more, or under ' + L.fearBreadth + '% of S&P 500 stocks above their 50-day: ' + lyLightDays(REC.fear) + ', ' + line('fear') + '. A month after an episode\'s first day the index was higher in ' + REC.fear.first + ' of ' + REC.fear.episodes + '; averaged over the episode\'s days, in ' + REC.fear.spread + ' of ' + REC.fear.episodes + ': fear paid over several days, not on its first.'));
    pop.appendChild(el('span', 'ly-li', 'Ordinary — neither fear nor greed: ' + lyLightDays(REC.ordinary) + ', ' + line('ordinary') + '.'));
    pop.appendChild(el('span', 'ly-li', 'Greed — ' + L.greedBreadth + '% or more above their 50-day, and no fear: ' + lyLightDays(REC.greed) + ', ' + line('greed') + '.'));
    pop.appendChild(el('span', 'ly-li', 'Every day: ' + lyLightN(REC.all.days) + ' days, ' + line('all') + '.'));
    pop.appendChild(el('span', 'ly-li', 'The days overlap, so the episodes are the honest count, and ' + REC.fear.episodes + ' fear episodes is a thin record. No state gave a short on the index better than even odds. The recipe beside the light is the deep dive\'s reading of this record (measured ' + lyDay(REC.measured) + '), never an order.'));
  }
}
/* The account limits (owner ruling S, 2026-12-25; rules v29): a row under the weather light with one entry a strategy
   — Index, Options, Single stocks — and one for the whole account, each its limit and its exit in short; the note
   beside them says every rule and exit in full and the replay behind them. The words are layersLimits': they follow
   the day's weather (the index's size today), never a button, so no click changes the row's length. */
function renderLayersLimits() {
  const box = document.getElementById('layersLimits'), list = document.getElementById('layersLimitsList'), pop = document.getElementById('layersNoteLimits');
  if (!box || !list || !lyData) return;
  const M = layersLimits(layersWeatherLight(lyData)), REC = M.record, key = M.all.map(x => x.short).join('|');
  box.hidden = false;
  box.dataset.state = M.state || 'none';
  if (list.dataset.k === key) return;
  list.dataset.k = key;
  list.textContent = '';
  for (const x of M.all) {
    const it = el('span', 'ly-lm');
    it.dataset.k = x.k;
    it.append(el('b', 'ly-lmk', x.head), el('span', 'ly-lmv', x.short));
    list.appendChild(it);
  }
  if (!pop) return;
  pop.textContent = '';
  pop.appendChild(el('span', 'ly-pp', 'Your limits for a worst account drop of about ' + M.drop + '%, chosen ' + lyDay(REC.measured) + '. Every figure is a share of the account\'s value. The dashboard does not know the account\'s size and places no trade.'));
  for (const x of M.all) {
    pop.appendChild(el('span', 'ly-ph', x.head));
    pop.appendChild(el('span', 'ly-li', x.rule));
    if (x.exit) pop.appendChild(el('span', 'ly-li', 'Exit: ' + x.exit));
  }
  pop.appendChild(el('span', 'ly-pp ly-prec', 'Replayed together as one account from ' + lyDay(REC.from) + ' to ' + lyDay(REC.to) + ', these limits grew ' + REC.growth + '% a year (cash ' + REC.cash + '%) and fell ' + REC.drop + '% at worst, '
    + REC.dropWorst + '% on the worst of ' + REC.runs + ' runs; a fall like 2008 would cost about ' + REC.crisis + '%. The S&P 500 held in full grew ' + REC.spx.growth + '% a year and fell ' + REC.spx.drop + '%, and ' + REC.spx.crisis
    + '% in 2008. Past option prices in the replay are modelled, so the calls\' part is the least certain.'));
}
/* A centred bar: zero in the middle, the fill to the right for BUY points and to the left for SELL. */
function lyNetBar(v, max) {
  const bar = el('span', 'ly-netbar'), fill = el('i');
  const f = max > 0 ? Math.max(-1, Math.min(1, v / max)) : 0;
  fill.style.left = (f >= 0 ? 50 : 50 + f * 50) + '%';
  fill.style.width = Math.abs(f) * 50 + '%';
  fill.className = f > 0 ? 'ly-fill--buy' : f < 0 ? 'ly-fill--sell' : '';
  bar.appendChild(fill);
  return bar;
}

function renderLayers() {
  const sec = document.getElementById('layersPanel'), grid = document.getElementById('layersGrid'), wx = document.getElementById('layersWeather');
  if (!sec || !grid || !lyData) return;
  if (lyState.kind === 'options' && !lyOpt) lyState.kind = 'stocks';
  lySalesDrawn = lySalesKey();
  renderLayersControls();
  renderLayersLight();
  renderLayersLimits();
  renderLayersPicks(grid);
  if (wx) renderLayersWeather(wx);
  sec.classList.toggle('ly-wx-open', lyState.wx);
  const wb = document.getElementById('layersWxBtn');
  if (wb) { wb.setAttribute('aria-expanded', String(lyState.wx)); wb.textContent = lyState.wx ? '◂ Back to the picks' : 'Market weather ▸'; }
  lySyncHover();
  lyAlignAsk();
  lyMatchWeather();
}
/* Side by side (a panel of 900px or more) the Weather deck sets the height and the picks scroll inside a box of the
   same height (--ly-wx-h), so no horizon, filter or mode changes the panel's size (owner 2026-11-15). The weather's
   own box is what is observed: its height follows its content and the panel's width only, never the property this
   writes, so the write cannot re-size an observed box (a "ResizeObserver loop", which WebKit raises on the page). */
function lyMatchWeather() {
  const sec = document.getElementById('layersPanel'), wx = document.getElementById('layersWeather');
  if (!sec || !wx) return;
  if (!lyWxObs && typeof ResizeObserver === 'function') {
    lyWxObs = new ResizeObserver(() => lyMatchWeather());
    lyWxObs.observe(wx);
  }
  const h = Math.round(wx.getBoundingClientRect().height);
  lySetVar(sec, '--ly-wx-h', h > 0 ? h + 'px' : '');
}
/* Writes a layout property on the panel ONLY when its value changes: a custom property is inherited, so every write
   restyles the whole panel, and WebKit pays for it even when the value is the same. */
function lySetVar(sec, name, v) {
  if (sec.style.getPropertyValue(name) === v) return;
  if (v) sec.style.setProperty(name, v);
  else sec.style.removeProperty(name);
}
/* From the desk row's 1120px gate up, the panel ends where Ask the desk ends (owner 2026-11-13: "shrink its width so
   that it lines up with the ask desk"). The width is MEASURED (Ask's right edge depends on the Economy column's clamp
   and the shell's cap) and published as --ly-w, which only the stylesheet's >=1120px rule reads, never an inline
   width; below the gate the desk row stacks and the panel keeps its full width. */
let lyAskObs = null;
function lyAlignAsk() {
  const sec = document.getElementById('layersPanel'), ask = document.querySelector('section[aria-labelledby="askTitle"]');
  if (!sec || !ask) return;
  if (!lyAskObs && typeof ResizeObserver === 'function') {
    // Ask's right edge moves with Ask's own box and with the window's width, never with the page's height: the page
    // grows and shrinks on every panel repaint, so it is the window's resize that is listened to, not <html>.
    lyAskObs = new ResizeObserver(() => lyAlignAsk());
    lyAskObs.observe(ask);
    window.addEventListener('resize', lyAlignAsk);
  }
  const w = Math.round(ask.getBoundingClientRect().right - sec.getBoundingClientRect().left);
  lySetVar(sec, '--ly-w', w > 0 ? w + 'px' : '');
}
function lySyncHover() {
  const b = document.getElementById('layersHover'), sec = document.getElementById('layersPanel');
  if (b) { b.setAttribute('aria-pressed', String(lyState.hover)); b.textContent = lyState.hover ? 'Hover on' : 'Hover off'; }
  if (sec) sec.classList.toggle('ly-nohover', !lyState.hover);
  if (!lyState.hover) lyHideTip();
}
function renderLayersNotYet() {
  const ul = document.getElementById('layersNotYet');
  if (!ul || !lyData) return;
  ul.textContent = '';
  const add = t => ul.appendChild(el('span', 'ly-li', t));
  add('Earnings dates (flag L): the earnings calendar is not connected yet.');
  add('Economic release dates (flag N) and a sector leader\'s report date (flag O): no confirmed source yet.');
  add('The Fed and AAII labels: each needs a real source first.');
  if (lyMeasureState !== 'done') add('The measured hit rate of each horizon tier: ' + (lyMeasureState === 'running' ? 'being measured in this browser now (a background worker over the feed\'s own past sessions).' : lyMeasureState === 'failed' ? 'not measured (' + lyMeasureWhy + '), so a tier is a rank only.' : DESK.mode === 'demo' ? 'the demo measures its made-up numbers when the panel is first used.' : 'not measured yet.'));
  else {
    const M = LAYERS_RULES.horizons, m = lyMeasure;
    const thin = M.order.reduce((k, h) => k + [-2, -1, 1, 2].filter(t => !m.per[h][t] || m.per[h][t].n < M.measure.minCases).length, 0);
    if (thin) add('Hit rates under ' + M.measure.minCases + ' cases (' + thin + ' of the 16 Likely and Lean cells) read "not enough history": the feed keeps about a year of sessions and the measurement cuts it ' + lyNth(m.stride) + ' (' + m.cuts + ' cuts), so the long horizons have few cases until a deeper history is pulled (the redesign\'s later step).');
  }
  { const st = lyOptState();
    add('The options market layer counts nothing yet: its rule (the options lean, ruling M of 2026-12-09) runs in SHADOW — each stock\'s Why block shows the points its Flow, Unusual and Skew rows would add — and its weight is spread over the other layers until the 30-session record is in and the owner rules it on. '
      + (st ? 'No readings: ' + st + '.' : 'Readings for ' + lyOpt.n + ' stocks at the close of ' + lyDay(lyOpt.asOf) + (lyOpt.missed ? ' (' + lyOpt.missed + ' missed)' : '') + ' are in each stock\'s write-up.')); }
  const ex = lyData.excluded;
  if (ex.length) add('Left out: ' + ex.map(e => e.sym + ' (' + e.why + ')').join(', ') + '. The letters are built for single stocks priced in dollars with at least ' + LAYERS_RULES.minSessions + ' sessions of history.');
  add('Every Nasdaq and Dow stock outside the S&P 500 (the owner\'s "not now, but later").');
  if (lyData.source === 'demo') add('Real data: this is the demo, made-up numbers. The live panel waits for its daily feed.');
  if (lyData.source === 'live') {
    const fg = lyLive.fgLast;
    if (!fg) add('CNN Fear & Greed: no reading came with the feed, so its line in the Mood tile is not available.');
    else if ((Date.parse(lyData.asOf) - Date.parse(fg)) / 86400000 > 7) add('CNN Fear & Greed is STALE: its history file stopped on ' + lyDay(fg) + ', and the Mood reading still uses that last reading.');
  }
}

/* wireLayers runs once and attaches everything the panel listens for, in this order: the hover cards, the
   first-use measurement, clicks inside the panel (lyPanelClick), the notes (lyWireNotes), the filters
   (lyWireFilters) and the stock card (lyWireCard). */
function wireLayers() {
  if (lyWired) return;
  lyWired = true;
  const sec = document.getElementById('layersPanel');
  if (!sec) return;
  lyHoverOn(sec, lyPanelTipFor, '.ly-tile, .ly-wtile[data-out], .ly-sec[data-sec]');
  /* the demo's tier measurement starts on the panel's first use (a worker at every demo load cost the WebKit suite its budgets) */
  const wanted = () => { lyMeasureWanted(); sec.removeEventListener('pointerdown', wanted); sec.removeEventListener('keydown', wanted); };
  sec.addEventListener('pointerdown', wanted);
  sec.addEventListener('keydown', wanted);
  sec.addEventListener('click', ev => lyPanelClick(ev, sec));
  lyWireNotes(sec);
  lyWireFilters();
  lyWireCard();
}

/* what a hover (or a keyboard focus) on the panel resolves to: a pick's card, a market tile's reading, a sector's */
function lyPanelTipFor(t) {
  if (!lyData) return false;
  const tile = t.closest('.ly-tile');
  if (tile) { const st = lyStock(tile.dataset.sym); if (!st) return false; lyTipStock(st, 'tile'); return true; }
  const wt = t.closest('.ly-wtile[data-out]');
  if (wt) { lyTipOuter(wt.dataset.out); return true; }
  const sb = t.closest('.ly-sec[data-sec]');
  if (sb) { lyTipSector(Number(sb.dataset.sec)); return true; }
  return false;
}

/* A click anywhere in the panel: the first thing it landed on, from a pick down to a note, decides what happens. */
function lyPanelClick(ev, sec) {
  const t = ev.target;
  const open = t.closest('.ly-tile');
  if (open) { lyHideTip(); if (open.dataset.fund) openLayersFund(open.dataset.fund, open); else openLayersDetail(lyStock(open.dataset.sym), open); return; }
  const oplMore = t.closest('.ly-oplmore');
  if (oplMore) {
    lyState.more[oplMore.dataset.more] = true;
    const at = oplMore.previousElementSibling;
    renderLayers();
    const rows = [...document.querySelectorAll('#layersGrid .ly-opl')], nb = oplMore.dataset.more === 'opl:pass' ? rows.filter(r => r.dataset.sym && r.dataset.pass === 'true')[LY_PICK_ROWS] : rows.find(r => r.dataset.sym && r.dataset.pass === 'false');
    if (nb) nb.focus({ preventScroll: true }); else if (at && at.isConnected) at.focus({ preventScroll: true });
    return;
  }
  const more = t.closest('.ly-more');
  if (more) {
    lyState.more[more.dataset.side + ':' + lyState.h] = true;
    renderLayers();
    const first = document.querySelector('#layersGrid .ly-col--' + more.dataset.side + ' .ly-tile:nth-of-type(' + (LY_PICK_ROWS + 1) + ')') || document.querySelector('#layersGrid .ly-col--' + more.dataset.side + ' .ly-tile');
    if (first) first.focus({ preventScroll: true });
    return;
  }
  const hz = t.closest('#layersHz button');
  if (hz) {
    if (lyState.h !== hz.dataset.h) { lyState.h = hz.dataset.h; lyState.more = {}; lySavePrefs(); renderLayers(); }
    return;
  }
  const kind = t.closest('#layersKind button');
  if (kind && !kind.disabled) { lyState.kind = kind.dataset.kind; lySavePrefs(); renderLayers(); return; }
  const sb = t.closest('.ly-sec[data-sec]');
  if (sb) {
    lyHideTip();
    const i = Number(sb.dataset.sec);
    lyState.sec = lyState.sec === i ? -1 : i;
    renderLayers();
    const nb = document.querySelector('#layersWeather .ly-sec[data-sec="' + i + '"]');
    if (nb) nb.focus({ preventScroll: true });
    return;
  }
  if (t.closest('#layersWxBtn')) { lyState.wx = !lyState.wx; renderLayers(); return; }
  const note = t.closest('.ly-note > button');
  if (note) {
    const was = note.getAttribute('aria-expanded') === 'true';
    sec.querySelectorAll('.ly-note > button').forEach(b => b.setAttribute('aria-expanded', 'false'));
    note.setAttribute('aria-expanded', String(!was));
    return;
  }
}

function lyWireNotes(sec) {
  document.addEventListener('click', ev => {
    if (!ev.target.closest || ev.target.closest('.ly-note')) return;
    sec.querySelectorAll('.ly-note > button[aria-expanded="true"]').forEach(b => b.setAttribute('aria-expanded', 'false'));
  });
  sec.addEventListener('keydown', ev => {
    if (ev.key !== 'Escape') return;
    const open = sec.querySelector('.ly-note > button[aria-expanded="true"]');
    if (open) { open.setAttribute('aria-expanded', 'false'); open.focus(); return; }
    lyHideTip();
  });
}

function lyWireFilters() {
  const hov = document.getElementById('layersHover');
  if (hov) hov.addEventListener('click', () => { lyState.hover = !lyState.hover; lySavePrefs(); lySyncHover(); });
  const q = document.getElementById('layersQ');
  if (q) {
    q.addEventListener('input', () => { lyState.q = q.value; renderLayers(); });
    /* Enter opens the first match's card (owner: "search/click opens any stock's card") */
    q.addEventListener('keydown', ev => {
      if (ev.key !== 'Enter' || !lyState.q.trim()) return;
      ev.preventDefault();
      const first = document.querySelector('#layersGrid .ly-tile[data-sym]');
      if (first) openLayersDetail(lyStock(first.dataset.sym), q);
    });
  }
  const w = document.getElementById('layersWl');
  if (w) w.addEventListener('change', () => { lyState.wl = w.value; renderLayers(); });
  const c = document.getElementById('layersClear');
  if (c) c.addEventListener('click', () => { lyClearFilters(); const qq = document.getElementById('layersQ'); if (qq) qq.focus(); });
}

function lyWireCard() {
  const close = document.getElementById('layersDetailClose');
  if (close) close.addEventListener('click', () => closeModal(document.getElementById('layersDetailBackdrop')));
  /* the stock card: a Why row's evidence on hover or keyboard focus (the row names the letter it came from), the ladder switches the horizon */
  const dlg = document.getElementById('layersDetailPanel');
  if (dlg) {
    lyHoverOn(dlg, t => {
      const ln = t.closest('.ly-ln[data-k]');
      if (!ln || !lyDetailSt || !lyData) return false;
      const k = ln.dataset.k;
      if (k === 'rule') lyTipStock(lyDetailSt, 'J');
      else if (k === 'flow' || k === 'unusual' || k === 'skew') lyTipOptions(lyDetailSt, k);
      else if ('ABCD'.includes(k)) lyTipOuter(k);
      else lyTipStock(lyDetailSt, k);
      return true;
    }, '.ly-ln[data-k]');
    dlg.addEventListener('click', ev => {
      const sim = ev.target.closest('.ly-plansim');
      if (sim) { closeModal(document.getElementById('layersDetailBackdrop')); openSimTrade(sim.dataset.occ, document.getElementById('simAddBtn'), 'Options plan (ruling P)'); return; }
      const lad = ev.target.closest('.ly-lad[data-h]');
      if (!lad || !lyDetailSt) return;
      lyState.cardH = lad.dataset.h;
      lyCardPaintH();
      const nb = dlg.querySelector('.ly-lad[data-h="' + lad.dataset.h + '"]');
      if (nb) nb.focus({ preventScroll: true });
    });
  }
}

/* Demo draws made-up data at once; live shows the section only once the daily feed (desk-layers) has served a real payload. */
function startLayers() {
  const sec = document.getElementById('layersPanel');
  if (!sec) return;
  if (DESK.mode !== 'demo') {
    /* Live is REAL DATA OR NOTHING: hidden until a real payload has been scored, and never asked at all until the
       feed is switched on (DESK_LAYERS_LIVE, on since the owner's deploy of 2026-11-14). */
    sec.hidden = true;
    if (DESK_LAYERS_LIVE) lyLivePoll();
    lyOptStart(null);   /* the options readings: their own feed and switch (step 2b) */
    return;
  }
  sec.hidden = false;
  lyWireOnce();
  /* scored off the first paint: the rest of the page draws first, then ~50 demo stocks are scored in the browser */
  setTimeout(() => {
    const input = buildDemoLayersInput(new Date());
    lyData = layersScore(input);
    lySetInput(input);   /* the tier hit rates are measured when a write-up first opens (lyMeasureWanted) */
    lyOptStart(input);   /* the demo's made-up options readings (step 2b) */
    const lamp = document.getElementById('layersLamp'), stamp = document.getElementById('layersStamp');
    if (lamp) { lamp.className = 'lamp lamp--demo'; lamp.textContent = 'Demo'; }
    if (stamp) stamp.textContent = 'Demo data · close of ' + lyDay(lyData.asOf);
    renderLayersNotYet();
    renderLayers();
    simRepaint();   /* the simulated trades' demo trades are opened on these demo stocks */
    sgSetInput(input);   /* the Trading signals panel: the same input, every session of the last year */
    ggSetInput(input, lyData.breadth);   /* the Gauges panel: the same input and the scored day's breadth */
  }, 0);
}

let lyStarted = false;
function lyWireOnce() {
  if (lyStarted) return;
  lyStarted = true;
  lyLoadPrefs();
  wireLayers();
  lySyncHover();
}
