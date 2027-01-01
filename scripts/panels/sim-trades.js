'use strict';
/* scripts/panels/sim-trades.js — Trades: the simulated trades and, beside them, the real positions against the limits.
   One of the page's scripts: index.html loads them in order and they share one scope. */

/* ── Simulated trades (owner 2026-11-15) ───────────────────────────────────────────────────────────────────────────
   "Basically, it's a non-funded testing of our strategies, both options and stock purchases": the owner opens a
   made-up trade, the panel keeps the moment it was opened, its entry price and EVERY Strategies Chart reading for that
   stock at that moment (the snapshot), and shows how it has done since, in dollars and percent: today, this week, this
   month, this year and since it was opened, per trade and for the whole simulation. The sums are scripts/sim.js.
   Private: drawn only for the unlocked desk (demo draws made-up trades). In live it waits for its table (DESK_SIM_LIVE,
   step 2), and never fabricates a price: an unpriced trade says so, a total that misses one says so. */
let simTrades = [];                 /* [{ id, sym, side, qty, mult, entry, note, openedAt, snap, closedAt, exit, exitSnap }] */
let simStored = [];                 /* live: the rows as the table keeps them; simTrades is what simTradeNow makes of them (splits, expiry) */
const simQuotes = new Map();        /* sym → { price, prev, bid, ask, series, splits, seriesDay (NY day the bars were read), barsFor (the session they were read in), at, err } */
let simLoadAgain = false;
/* the period the summary and each trade's second figure show (owner 2026-11-16: "a selector of day, week, year, month",
   not all five at once); a per-viewer convenience, so it is kept in this browser and a bad stored value falls back */
const SIM_PERIOD_KEY = 'sim_period_v1';
let simPeriod = (() => { try { const v = localStorage.getItem(SIM_PERIOD_KEY); return SIM_PERIODS.some(([k]) => k === v) ? v : 'day'; } catch (_) { return 'day'; } })();
const simPeriodLabel = (k) => (SIM_PERIODS.find(([x]) => x === k) || [k, k])[1];
let simTab = 'open', simLoaded = false, simLoading = null, simErr = '', simDemoId = 0, simTimer = 0, simDueAt = 0, simWired = false;
let simFor = '';                    /* the mode simTrades was read for: demo trades never stay in memory once the page runs live */
/* which rows the list shows: ONE switch (owner 2026-12-28: "a toggle where if I switch it to the left, it'll be real
   trades, and if I switch to the right, it will be simulated"), left the real money, right the simulation. His pick is
   kept in this browser like the period; until he has made one the switch stands on the real side when IBKR's import
   carries a position and on the simulated side when it carries none (an older stored "all" counts as no pick). */
const SIM_KIND_KEY = 'sim_kind_v1', SIM_KINDS = Object.freeze(['real', 'sim']);
let simKindPick = (() => { try { const v = localStorage.getItem(SIM_KIND_KEY); return SIM_KINDS.includes(v) ? v : null; } catch (_) { return null; } })();
let simKind = 'sim';   /* the side shown, settled at each paint (renderSim) */
const SIM_POLL_OPEN_MS = 60_000, SIM_POLL_SHUT_MS = 15 * 60_000;

const simOn = () => DESK.mode === 'demo' || (DESK_SIM_LIVE && DESK.authed);
const simPin = () => { try { return DESK.authed ? sessionStorage.getItem('desk_pin') : null; } catch { return null; } };
const simNyDay = d => etClock(d).date;
const simMoney = v => (v == null || !Number.isFinite(v) ? '—' : (v < 0 ? '−' : '') + Math.abs(v).toLocaleString('en-US', { maximumFractionDigits: Math.abs(v) >= 1000 ? 0 : 2, minimumFractionDigits: Math.abs(v) >= 1000 ? 0 : 2 }));
const simSignedMoney = v => (v == null || !Number.isFinite(v) ? '—' : (v >= 0 ? '+' : '−') + simMoney(Math.abs(v)));
const simPx = v => (v == null || !Number.isFinite(v) ? '—' : v.toFixed(v < 1 ? 3 : 2));
const simTone = v => (v == null || !Number.isFinite(v) || v === 0 ? '' : v > 0 ? 'sim-up' : 'sim-down');
const simParsed = tr => simParseSym(tr.sym) || { kind: 'stock', sym: tr.sym, under: tr.sym, mult: 1 };
const simQty = v => (v == null || !Number.isFinite(Number(v)) ? '—' : Number(v).toLocaleString('en-US', { maximumFractionDigits: 4, useGrouping: false }));   /* a split can leave part of a share */
/* An option past its expiry that is still open: the close that says what it was worth has not been read. */
const simExpired = t => { const p = simParsed(t); return !t.closedAt && p.kind === 'option' && p.exp < simNyDay(new Date()); };
/* A trade's own quote and its stock's, in the units the trade is shown in. An option past its expiry has no price, nor
   has one whose contract a split changed (the feed may list another contract under the old symbol). */
function simQuoteOf(t) {
  if (simParsed(t).kind !== 'option') return simQuoteIn(simQuotes.get(t.sym), t.after) || {};
  if (simExpired(t)) return { err: 'expired' };
  return t.after && t.after !== 1 ? { err: 'contract changed by a split' } : simQuotes.get(t.sym) || {};
}
const simStockQuoteOf = t => simQuoteIn(simQuotes.get(simParsed(t).under), t.after) || {};
/* The stored rows as they stand now; run after every read of the table and of the prices. The demo keeps its own. */
function simViewBuild() {
  if (DESK.mode !== 'demo') simTrades = simStored.map(r => simTradeNow(r, simQuotes.get(simParsed(r).under)));
}
/* A price a third under or a half over the last close may be a split the feed has not listed yet. */
function simJumped(q) {
  const last = simCloseOn(q.series, simPriceDay(), true), by = q.price / last;
  return Number.isFinite(by) && (by < 0.67 || by > 1.5);
}
/* Whether a trade's splits were read in the session its price belongs to. Until they are, its shares may be out of date:
   nothing about it is kept or saved on the strength of a price. */
function simSplitsKnown(t) {
  const q = simQuotes.get(simParsed(t).under);
  return DESK.mode === 'demo' || !!(q && Array.isArray(q.splits) && q.barsFor === simPriceDay() && !simJumped(q));
}
/* A trade's snapshot holds two things: the Strategies Chart readings of its stock when it was opened (absent for a
   ticker the chart does not score, a fund among them) and, for a bought call, its line and clock (owner ruling P). */
const simSnapOf = t => (t && t.snap && t.snap.asOf ? t.snap : null);
const simLineOf = t => (t && t.snap && t.snap.line && [1, 2, 3].includes(t.snap.line.v) ? t.snap.line : null);   /* v 2 carries the target (ruling R), v 3 the floor of the rest too (rules v28) */
/* Where the trade stands against its line and its clock (simLineStatus): an open trade as of today on the prices the
   panel holds; a closed one as of the day it closed, on its exit price and the bars up to that day. */
function simLineState(t) {
  const line = simLineOf(t);
  if (!line || !t.openedAt) return null;
  const oq = simQuoteOf(t), uq = simStockQuoteOf(t), fac = t.fac || 1;
  const openedDay = simNyDay(new Date(t.openedAt)), key = simSeenKey(t);
  /* the device keeps a crossing's price in the units the trade was opened in, so a later split does not falsify it */
  const mem = k => { const v = simSeenMap().get(k); return v && v.at != null && fac !== 1 ? { ...v, at: v.at / fac } : v; };
  const keepAt = v => (v == null ? v : v * fac);
  /* a closed row also reads what was stored with its exit (simExitSnap); simLineStatus checks the kind and the day */
  const stored = k => (t.closedAt && t.exitSnap && t.exitSnap[k] && typeof t.exitSnap[k] === 'object' ? t.exitSnap[k] : null);
  const seen = mem(key) || stored('cross') || null, seenT = mem(key + SIM_SEEN_T) || stored('tgt') || null;
  const seenF = mem(key + SIM_SEEN_F) || stored('floor') || null;
  const partDay = simFirstPartDay(t);   /* the floor of the rest counts from the first part sale (rules v28) */
  if (t.closedAt) return simLineStatus(line, { openedDay, today: simNyDay(new Date(t.closedAt)), opt: { price: Number(t.exit), series: oq.series, seriesDay: oq.seriesDay }, und: { series: uq.series, seriesDay: uq.seriesDay }, seen, seenT, seenF, partDay, closed: true, settled: !!t.settled });
  const st = simLineStatus(line, { openedDay, today: simNyDay(new Date()), opt: oq, und: uq, seen, seenT, seenF, partDay });
  if (!simSplitsKnown(t)) return st;   /* a split not read yet looks like a fall through the line: said, never kept */
  /* the first crossing of a line is kept: a later poll that finds the price back above it must not unsay "sell" */
  const first = st && st.hits.find(h => h.which !== 'clock' && h.which !== 'floor');
  if (first && (!seen || first.on < seen.on)) { simSeenMap().set(key, { which: first.which, on: first.on, at: keepAt(first.at) }); simSeenSave(); }
  /* The rest falling back to its cost (rules v28) is kept the same way, but APART from the line (under the id + ':f'):
     a floor stops applying when its part sale is removed, and it must then take no line crossing with it, nor stand
     in the way of one (Codex P2s, PR #416). A kept fall back counts only while a floor applies and from the day it
     applies from (that day moves when the first of several part sales is removed): one that does not count is replaced
     by the next fall back, whatever its date, and dropped when there is none. */
  const firstF = st && st.hits.find(h => h.which === 'floor');
  const keptF = seenF && st && st.floor && seenF.on >= st.floor.from ? seenF : null;
  if (firstF && (!keptF || firstF.on < keptF.on)) { simSeenMap().set(key + SIM_SEEN_F, { which: 'floor', on: firstF.on, at: keepAt(firstF.at) }); simSeenSave(); }
  else if (st && seenF && !keptF && simSeenMap().delete(key + SIM_SEEN_F)) simSeenSave();
  /* and so is the first reach of the target (ruling R): a price that falls back must not unsay "sell a part" */
  const firstT = st && st.tHits[0];
  if (firstT && (!seenT || firstT.on < seenT.on)) { simSeenMap().set(key + SIM_SEEN_T, { which: firstT.which, on: firstT.on, at: keepAt(firstT.at) }); simSeenSave(); }
  return st;
}
/* The crossings this device has seen, by trade (`sim_line_seen_v1`; the demo's are kept for the page only). The table
   has no door that rewrites an open trade, so this is a device's memory, not the trade's: another device finds a
   crossing again from the daily bars, which hold every day's low but the opening day's. */
const SIM_SEEN_KEY = 'sim_line_seen_v1', SIM_SEEN_T = ':t', SIM_SEEN_F = ':f';   /* a trade's target is kept beside its line under its id + ':t', the rest's fall back to its cost (rules v28) under its id + ':f' */
const SIM_SEEN_KINDS = { '': ['stock', 'gap', 'option'], [SIM_SEEN_T]: ['tstock', 'tgap', 'toption'], [SIM_SEEN_F]: ['floor'] };
const simSeenTail = k => (String(k).endsWith(SIM_SEEN_T) ? SIM_SEEN_T : String(k).endsWith(SIM_SEEN_F) ? SIM_SEEN_F : '');
let simSeen = null;
const simSeenKey = t => (DESK.mode === 'demo' ? 'demo:' : '') + t.id;
function simSeenMap() {
  if (simSeen) return simSeen;
  simSeen = new Map();
  try {
    const raw = JSON.parse(localStorage.getItem(SIM_SEEN_KEY) || '{}');
    for (const [k, v] of Object.entries(raw && typeof raw === 'object' ? raw : {})) {
      if (v && typeof v === 'object' && SIM_SEEN_KINDS[simSeenTail(k)].includes(v.which) && /^\d{4}-\d{2}-\d{2}$/.test(String(v.on))) simSeen.set(String(k), { which: v.which, on: v.on, at: Number.isFinite(Number(v.at)) ? Number(v.at) : null });
    }
  } catch (e) { /* no storage, or not ours: start empty */ }
  return simSeen;
}
function simSeenSave() {
  if (DESK.mode === 'demo') return;
  const ids = new Set(simTrades.map(t => String(t.id))), out = {};
  for (const [k, v] of simSeenMap()) if (!k.startsWith('demo:') && ids.has(k.slice(0, k.length - simSeenTail(k).length))) out[k] = v;
  try { localStorage.setItem(SIM_SEEN_KEY, JSON.stringify(out)); } catch (e) { /* kept for the page only */ }
}

/* The Strategies Chart readings of a stock at this moment, as a plain object stored with the trade (an option takes
   its UNDERLYING's readings). null when the stock is not on the chart (not scored today, or the chart has no data). */
function simSnapshot(sym) {
  const p = simParseSym(sym);
  const st = p && lyData ? lyStock(p.under) : null;
  if (!st) return null;
  const letters = {};
  for (const k of LAYERS_LETTERS) { const x = lyGet(st, k); if (x) letters[k] = [x.L, x.S]; }
  return {
    asOf: lyData.asOf, source: lyData.source || '', version: lyData.version || LAYERS_RULES.version,
    sym: st.sym, sector: (lyData.sectors[st.sec] || {}).name || '', px: st.px,
    buy: st.L, sell: st.S, lean: st.lean, eff: st.eff, verdict: layersVerdict(st.eff), held: !!st.held, tm: st.tm || '',
    k: Number.isFinite(st.k) ? Math.round(st.k * 10) / 10 : null, letters, sig: (st.sig || []).map(([n, d]) => [n, d]),
    hz: st.hz ? Object.fromEntries(Object.entries(st.hz).map(([h, x]) => [h, [x.score, x.tier]])) : null,
  };
}

/* Live is real data or nothing: trades (and their prices) read for one mode are dropped the moment the page runs in
   another, so made-up demo trades are never drawn, or priced through the real quote feed, on a live page. */
function simModeCheck() {
  if (simFor === DESK.mode) return;
  simTrades = []; simStored = []; simLoaded = false; simQuotes.clear(); simErr = ''; simFor = DESK.mode;
  if (simSeen) for (const k of [...simSeen.keys()]) if (k.startsWith('demo:')) simSeen.delete(k);   /* a made-up trade's crossing goes with it */
}

/* ── storage: demo in memory, live through the PIN RPCs (step 2) ── */
async function simLoad() {
  if (!simOn()) return;
  simModeCheck();
  if (DESK.mode === 'demo') {
    if (!simLoaded && lyData) { simTrades = simDemoTrades(); simLoaded = true; }
    return;
  }
  /* One read at a time; a read asked for while one is out runs once it lands, so a save always sees its own row. */
  if (simLoading) { simLoadAgain = true; return simLoading; }
  simLoading = (async () => {
    try {
      do {
        simLoadAgain = false;
        const out = await deskSimList(simPin());
        if (out.ok) { simStored = out.trades; simViewBuild(); simLoaded = true; simErr = ''; }
        else simErr = out.error || 'Could not read the trades.';
      } while (simLoadAgain && simOn());
    } finally { simLoading = null; }
  })();
  return simLoading;
}
/* A press that writes carries an id of its own (desk_031): sent again for the same act, because its answer was lost, the server
   knows it and says it is done. Something typed differently, an answer, or a window or form opened anew makes the next press a new one. */
const simPress = { id: '', what: '' };
function simPressId(what) {
  const key = JSON.stringify(what);
  if (simPress.what !== key) Object.assign(simPress, { id: crypto.randomUUID(), what: key });
  return simPress.id;
}
function simPressDone(id) { if (simPress.id === id) simPress.what = ''; }   /* not a newer press's */
async function simSave(trade) {
  if (DESK.mode === 'demo') { simTrades.push({ ...trade, id: 'd' + (++simDemoId) }); return { ok: true }; }
  const { sym, side, qty, entry, note } = trade;
  const press = simPressId(['open', sym, side, qty, entry, note]), out = await deskSimOpen(simPin(), press, trade);
  if (!out.lost) simPressDone(press);
  if (out.ok) await simLoad();
  return out;
}
/* A trade is stored in the units it was opened in: after a split, what the panel shows is turned back before it is saved. */
const simFacOf = id => { const t = simTrades.find(x => x.id === id); return (t && t.fac) || 1; };
/* Each Close and Remove whose answer was lost ('close 7'). Pressed again, the list is read first: done already, it is said to be done;
   null = it was not, so it is done now. */
const simUnsure = new Set();
async function simWrote(act, id, out) {
  const key = act + ' ' + id, again = simUnsure.has(key);
  if (out.lost || (again && !out.ok)) simUnsure.add(key); else simUnsure.delete(key);
  return again && !out.ok && !out.lost ? await simRepeat(act, id) || out : out;   /* refused, because the first press landed meanwhile? */
}
async function simRepeat(act, id) {
  if (!simUnsure.has(act + ' ' + id)) return null;
  await simLoad();
  if (simErr) return { ok: false, error: 'Could not check whether it went through the first time. Try again in a moment.' };
  const t = simTrades.find(x => x.id === id);
  if (act === 'close' ? !(t && t.closedAt) : !!t) return null;
  simUnsure.delete(act + ' ' + id);
  return { ok: true, done: true };
}
async function simCloseTrade(id, exit, exitSnap) {
  if (DESK.mode === 'demo') {
    const t = simTrades.find(x => x.id === id);
    if (t) Object.assign(t, { closedAt: new Date().toISOString(), exit, exitSnap });
    return { ok: !!t };
  }
  const out = await deskSimClose(simPin(), id, exit * simFacOf(id), simExitUnits(exitSnap, simFacOf(id)));
  if (out.ok) await simLoad();
  return simWrote('close', id, out);
}
/* Sell `qty` of an open trade and keep the rest open (desk_030, owner 2026-12-25): the part is a closed row of its own,
   `partOf` its trade. `seen` = what the window showed the trade to hold, as the table keeps it: when it holds something else
   by now the sale is refused (`changed`). The demo does the same in the page. */
async function simClosePart(id, qty, exit, exitSnap, seen) {
  if (DESK.mode === 'demo') {
    const t = simTrades.find(x => x.id === id);
    if (!t || t.closedAt || !(qty > 0 && qty < t.qty)) return { ok: false };
    simTrades.push({ ...t, id: 'd' + (++simDemoId), qty, closedAt: new Date().toISOString(), exit, exitSnap, partOf: t.id });
    t.qty -= qty;
    return { ok: true };
  }
  const press = simPressId(['part', id, qty, exit]), out = await deskSimClosePart(simPin(), press, id, seen, qty / simFacOf(id), exit * simFacOf(id), simExitUnits(exitSnap, simFacOf(id)));
  if (!out.lost) simPressDone(press);
  if (out.ok || out.changed) await simLoad();
  return out;
}
/* The New York day of the first part sold out of a trade (null when none was): from then on the rest of a trade at
   its target is sold if the option falls back to the price paid (rules v28; simLineStatus's `partDay`). A PART is
   read by the trade it was sold out of: every part is a row beside the others (`partOf` = that trade), so a later
   part, sold after the rest fell back to its cost, says so too (Codex P2, PR #416); the first part's day is its own. */
function simFirstPartDay(t) {
  let first = null;
  const of = String(t.partOf != null ? t.partOf : t.id);
  for (const x of simTrades) if (x.partOf != null && String(x.partOf) === of) { const at = Date.parse(x.closedAt); if (Number.isFinite(at) && (first == null || at < first)) first = at; }
  return first == null ? null : simNyDay(new Date(first));
}
/* How many shares or contracts have been sold out of a trade in parts, and in how many sales. */
function simPartsOf(t) {
  let sold = 0, n = 0;
  for (const x of simTrades) if (x.partOf != null && String(x.partOf) === String(t.id)) { sold += (Number(x.qty) || 0) / (x.fac || 1) * (t.fac || 1); n++; }   /* in the shares the trade is shown in now */
  return { sold: simRound6(sold), n };
}
/* What is stored with an exit: the chart's readings then and, for a trade with a line, what this device knows of it at
   that moment — the first crossing of the line (`cross`), the target's reach (`tgt`) and the rest's fall back to its
   cost (`floor`, rules v28). The device's memory of them
   is kept under the trade's id, and a part sold out of it is a row with an id of its own, read from bars that leave its
   closing day out: without these the part of a trade whose line was crossed would read "inside its line" (Codex P2,
   PR #412). A closed row reads them back wherever it is opened (simLineState). */
function simExitSnap(t) {
  const snap = simSnapshot(t.sym), ls = simLineOf(t) ? simLineState(t) : null;
  const g = ls && ls.target, c = ls && ls.hits.find(h => h.which !== 'clock' && h.which !== 'floor'), f = ls && ls.hits.find(h => h.which === 'floor');
  if (!g && !c && !f) return snap;
  const keep = h => ({ which: h.which, on: h.on, at: h.at });
  return Object.assign({}, snap || {}, c ? { cross: keep(c) } : {}, g ? { tgt: keep(g) } : {}, f ? { floor: keep(f) } : {});
}
async function simRemoveTrade(id) {
  if (DESK.mode === 'demo') { simTrades = simTrades.filter(x => x.id !== id); return { ok: true }; }
  const out = await deskSimRemove(simPin(), id);
  if (out.ok) await simLoad();
  return simWrote('remove', id, out);
}

/* Made-up trades for ?demo=1, opened on demo stocks at their demo prices of a few sessions ago. */
function simDemoTrades() {
  const pick = (i, back) => {
    const st = lyData.stocks[i % lyData.stocks.length], b = st.bars, j = Math.max(0, b.c.length - 1 - back);
    return { st, day: b.t[j], px: Number(b.c[j]) };
  };
  const at = day => day + 'T14:45:00.000Z';
  const out = [];
  const a = pick(3, 4), b = pick(11, 18), c = pick(20, 9), d = pick(7, 30);
  out.push({ id: 'd1', sym: a.st.sym, side: 'buy', qty: 100, mult: 1, entry: a.px, note: 'Strong BUY on the chart', openedAt: at(a.day), snap: simSnapshot(a.st.sym), closedAt: null, exit: null, exitSnap: null });
  out.push({ id: 'd2', sym: b.st.sym, side: 'sell', qty: 50, mult: 1, entry: b.px, note: 'Mild SELL, weekly %K over 80', openedAt: at(b.day), snap: simSnapshot(b.st.sym), closedAt: null, exit: null, exitSnap: null });
  const exp = new Date(Date.UTC(new Date().getUTCFullYear() + 1, 0, 15)).toISOString().slice(0, 10);
  const occ = simOcc(c.st.sym, exp, 'C', Math.round(c.px / 5) * 5);
  if (occ) {
    const ser = simDemoOptionSeries(simParseSym(occ), c.st.bars);
    const entry = simCloseOn(ser, c.day), line = simLineFor(entry, c.px, c.day);   /* a bought call carries its line (ruling P) */
    out.push({ id: 'd3', sym: occ, side: 'buy', qty: 2, mult: 100, entry, note: 'Call on a rule 3 BUY signal', openedAt: at(c.day), snap: Object.assign({}, simSnapshot(c.st.sym) || {}, line ? { line } : {}), closedAt: null, exit: null, exitSnap: null });
  }
  const dEnd = d.st.bars.t[d.st.bars.t.length - 12];
  out.push({ id: 'd4', sym: d.st.sym, side: 'buy', qty: 30, mult: 1, entry: d.px, note: 'Closed early', openedAt: at(d.day), snap: simSnapshot(d.st.sym),
    closedAt: dEnd + 'T19:30:00.000Z', exit: Number(d.st.bars.c[d.st.bars.c.length - 12]), exitSnap: null });
  simDemoId = 4;
  return out;
}

/* ── prices: demo from the demo bars, live from the quote feed (stocks today; options once step 3 is deployed) ── */
function simDemoQuote(sym) {
  const p = simParseSym(sym);
  const st = p && lyData ? lyStock(p.under) : null;
  /* the demo's options body carries the funds and a plan chain a stock (ruling P): a contract of that chain is priced
     off it, so the form shows the price the Options plan named, and a fund has a price at all */
  const row = p && lyOpt && lyOpt.source === 'demo' ? lyOpt.stocks.get(p.under) : null;
  const leg = row && row.plan && p.kind === 'option' && p.right === 'C' && p.exp === row.plan.e ? row.plan.c.find(c => c.k === p.strike) : null;
  if (leg) {
    const series = st ? simDemoOptionSeries(p, st.bars) : null, mid = Math.round((leg.b + leg.a) / 2 * 100) / 100;
    return { price: mid, prev: mid, bid: leg.b, ask: leg.a, series, at: Date.now(), err: '' };
  }
  if (!st && row && p.kind === 'stock' && Number.isFinite(row.spot)) return { price: row.spot, prev: row.spot, bid: NaN, ask: NaN, series: null, at: Date.now(), err: '' };
  if (!st) return { err: 'not in the demo' };
  const series = p.kind === 'option' ? simDemoOptionSeries(p, st.bars) : { t: st.bars.t, c: st.bars.c };
  const n = series.c.length, price = Number(series.c[n - 1]), prev = Number(series.c[n - 2]);
  return { price, prev, bid: Math.round(price * 0.985 * 100) / 100, ask: Math.round(price * 1.015 * 100) / 100, series, at: Date.now(), err: '' };
}
async function simQuote(sym, force, noBars) {
  if (DESK.mode === 'demo') { const q = simDemoQuote(sym); simQuotes.set(sym, q); return q; }
  const old = simQuotes.get(sym);
  /* The daily bars are asked for ONCE per New York day (dashboard review E5, owner 2026-12-09): they only give the
     closes BEFORE a period starts (week, month, year — simTradeNumbers), and none of those moves during the day, while
     the price comes from `info` on every poll. A forced refresh asks again; a failed one is asked again next poll. */
  const day = simNyDay(new Date());
  /* a real position is read on its price alone (`noBars`): its cost comes from IBKR, no period needs its closes */
  const ps = simParseSym(sym), option = !!ps && ps.kind === 'option';   /* a contract has no splits of its own */
  /* A stock's are read again once the bell has rung, and until an answer names its splits: a split takes effect with it, and the bars bring the splits. */
  const barsFor = simPriceDay(), haveDaily = noBars || (!force && old && old.series && old.seriesDay === day && (option || (old.barsFor === barsFor && !simJumped(old))));
  const mins = etClock(new Date()).minutes, justRung = mins >= 570 && mins < 580;   /* the feed keeps an answer 5 minutes: not one from before the bell */
  try {
    const [info, daily] = await Promise.all([deskQuote(sym, 'info', false, { force }), haveDaily ? null : deskQuote(sym, 'daily', false, { force: force || justRung || !!(old && old.barsFor && old.barsFor !== barsFor) }).catch(() => null)]);
    const i = info && info.ok ? info.info : null;
    const price = i && Number.isFinite(i.price) ? i.price : NaN;
    const prev = i && Number.isFinite(i.price) && Number.isFinite(i.change) ? i.price - i.change : NaN;
    /* the fallback source names no splits, and its closes are in today's shares: beside splits read earlier it is no
       answer (old bars go with old splits), and the next poll asks again */
    const got = !!(daily && daily.ok) && (Array.isArray(daily.splits) || !(old && old.splits));
    const series = got ? daily.series : (old && old.series) || null;
    const seriesDay = got ? day : (old && old.seriesDay) || null;
    const splits = got && Array.isArray(daily.splits) ? daily.splits : (old && old.splits) || null, readIn = got && Array.isArray(daily.splits) ? barsFor : (old && old.barsFor) || null;
    if (!Number.isFinite(price)) throw new Error((info && info.error) || 'no price');
    const q = { price, prev, bid: i.bid, ask: i.ask, series, splits, seriesDay, barsFor: readIn, at: Date.now(), err: '' };
    simQuotes.set(sym, q);
    return q;
  } catch (e) {
    /* a failed refresh keeps the last good price, marked; with none the trade is unpriced (real data or nothing) */
    const q = old && old.price ? { ...old, err: String(e && e.message || e) } : { err: String(e && e.message || e) };
    simQuotes.set(sym, q);
    return q;
  }
}
async function simRefreshQuotes(force) {
  const priced = t => !(simParsed(t).kind === 'option' && (simExpired(t) || (t.after && t.after !== 1)));
  const unread = s => { const q = simQuotes.get(s), ps = simParseSym(s); return !q || (!!ps && ps.kind === 'stock' && !Array.isArray(q.splits)); };
  const syms = new Set(simTrades.filter(t => !t.closedAt && priced(t)).map(t => t.sym));
  /* a closed trade still needs its daily bars for the week, month and year that began before it closed */
  for (const t of simTrades) if (t.closedAt && priced(t) && !t.settled && unread(t.sym)) syms.add(t.sym);
  /* an option is watched on its STOCK too: a call's line (ruling P), its splits, and its close on the expiry day */
  for (const t of simTrades) if (simParsed(t).kind === 'option') { const u = simParsed(t).under; if (!t.closedAt || unread(u)) syms.add(u); }
  /* the real positions (owner 2026-12-25) are priced on the same poll, in live only: the demo's stay as its snapshot */
  const real = DESK.mode === 'demo' ? [] : simRealRows(simAccounts()).map(r => r.sym).filter(s => !syms.has(s));
  await Promise.all([...[...syms].map(s => simQuote(s, force)), ...[...new Set(real)].map(s => simQuote(s, force, true))]);
  /* the stocks' bars just read may name a split (a new contract to price) or the close an expired option is settled at */
  simViewBuild();
  const late = [...new Set(simTrades.filter(t => !t.closedAt && priced(t) && !simQuotes.has(t.sym)).map(t => t.sym))];
  if (late.length) await Promise.all(late.map(s => simQuote(s, force)));
}

/* ── real money: IBKR's positions beside the simulated trades, read against the account limits (owner 2026-12-25:
   "include real trades and simulated trades", "alerts and red boxes around the position"; ruling S's limits) ──
   The positions the panel may list: the demo's in demo; in live only what the PIN door answered (DESK.privateAsOf is
   set by that read alone), so a demo page a test forces live lists and prices none of the demo's. */
const simAccounts = () => (!simOn() || !DESK.data ? [] : DESK.mode === 'demo' || DESK.privateAsOf ? DESK.data.accounts || [] : []);
/* Every real position now, checked: { checked: [{ row, now, check }], nav, light, account } (sim.js does the sums). */
function simRealState() {
  const accounts = simAccounts();
  const nows = simRealRows(accounts).map(row => ({ row, now: simRealNow(row, DESK.mode === 'demo' ? null : simQuotes.get(row.sym)) }));
  const nav = simRealNav(accounts, nows), light = lyData ? layersWeatherLight(lyData) : null, agg = simRealAgg(nows);
  const checked = nows.map(x => ({ row: x.row, now: x.now, check: simLimitCheck(x.row, x.now, nav, LAYERS_RULES, agg.get(x.row)) }));
  checked.sort((a, b) => SIM_ALERT_RANK[a.check.state] - SIM_ALERT_RANK[b.check.state] || Math.abs(b.now.value || 0) - Math.abs(a.now.value || 0));
  return { accounts, checked, nav, light, account: simLimitAccount(checked, nav, light) };
}
/* A simulated BUY of a stock is read against the same stop (its size is the simulation's, never the account's). */
/* A price the last refresh could not read again is the last one read, and no longer "now" (Codex P2, PR #432). */
const simPosStale = c => { const q = c.now.live && DESK.mode !== 'demo' ? simQuotes.get(c.row.sym) : null; return q && q.err ? q : null; };
const simMinsOld = q => Math.max(1, Math.round((Date.now() - q.at) / 60000));
function simTradeAlert(t, p, q) {
  if (t.closedAt || t.side !== 'buy' || p.kind !== 'stock' || !(Number(t.entry) > 0)) return null;
  const row = { sym: p.sym, kind: 'stock', under: p.under, qty: Number(t.qty), mult: 1, mkt: null, basis: Number(t.entry) * Number(t.qty) };
  const ck = simLimitCheck(row, simRealNow(row, q), null), line = ck.lines.find(l => l.k === 'exit');
  return line && (line.state === 'stop' || line.state === 'near') ? line : null;
}
/* An alert says what it is in a WORD on a flag, never by colour alone; a line that holds carries none. */
const SIM_FLAG = Object.freeze({ stop: 'EXIT', over: 'OVER', near: 'NEAR', target: 'TARGET', outside: 'OUTSIDE' });
function simAlertLine(tag, cls, l) {
  const ln = el(tag, cls);
  ln.dataset.state = l.state; ln.dataset.k = l.k;
  if (SIM_FLAG[l.state]) { const f = el('b', 'sim-flag', SIM_FLAG[l.state]); f.dataset.state = l.state; ln.append(f, ' '); }
  ln.append(l.text);
  return ln;
}
const SIM_ALERT_COUNT = Object.freeze([['stop', 'at an exit'], ['over', 'over size'], ['near', 'near an exit'], ['target', 'at target'], ['outside', 'outside the rules']]);
/* The worst the real money stands at: a limit passed or a position at its exit, something near one, or all inside. */
const simRealWorst = real => (!real.checked.length ? 'holds'
  : real.account.lines.some(l => l.state === 'over') || real.account.counts.stop > 0 ? 'stop' : real.account.counts.over + real.account.counts.near > 0 ? 'near' : 'holds');
/* The switch: which side is on, how many rows each side holds on this tab, and, on the real side's count, whether a
   real position needs him, so the simulated side never hides that (a worded title says it too, never colour alone). */
function simSwitchPaint(tabs, real, simCount) {
  const sw = tabs.querySelector('.sim-switch');
  if (!sw) return;
  sw.dataset.on = simKind;
  sw.querySelectorAll('[data-kind]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.kind === simKind)));
  const read = simAccounts().length > 0, worst = simRealWorst(real);
  const n = { real: simTab === 'open' && read ? real.checked.length : null, sim: simCount };
  for (const k of SIM_KINDS) {
    const b = sw.querySelector('[data-kind="' + k + '"]'), c = b && b.querySelector('.sim-swn');
    if (!c) continue;
    c.textContent = n[k] == null ? '' : String(n[k]);
    c.hidden = n[k] == null;
    if (k !== 'real') continue;
    const loud = n.real > 0 && worst !== 'holds';
    if (loud) c.dataset.state = worst; else delete c.dataset.state;
    b.title = 'Real money: the positions read from IBKR' + (loud ? (worst === 'stop' ? ': one is at an exit or a limit is passed' : ': one is near an exit or over size') : '');
  }
}
/* The account against its limits, above the list: one line a limit, loud where one is passed. */
function simAlertsPaint(box, real) {
  box.textContent = '';
  const show = simKind === 'real' && real.checked.length > 0;
  box.hidden = !show;
  if (!show) return;
  box.dataset.alert = simRealWorst(real);
  const asOf = DESK.mode === 'demo' ? '' : real.accounts.map(a => a.asOf).filter(Boolean).sort().pop() || '';
  const head = el('p', 'sim-alh', 'Real money against your limits');
  const old = real.checked.filter(c => simPosStale(c)).length, fresh = real.checked.some(c => c.now.live && !simPosStale(c));
  head.appendChild(el('span', 'sim-muted', DESK.mode === 'demo' ? ' · demo accounts' : (asOf ? ' · IBKR import of ' + fmtShortDate(asOf) : '')
    + (old ? ', ' + old + ' price' + (old === 1 ? '' : 's') + ' not refreshed' : fresh ? ', prices now' : '')));
  box.appendChild(head);
  for (const l of real.account.lines) box.appendChild(simAlertLine('p', 'sim-al', l));
  const n = SIM_ALERT_COUNT.filter(([k]) => real.account.counts[k] > 0).map(([k, w]) => real.account.counts[k] + ' ' + w);
  box.appendChild(simAlertLine('p', 'sim-al', { k: 'tally', state: real.account.counts.stop ? 'stop' : real.account.counts.over ? 'over' : real.account.counts.near ? 'near' : 'holds',
    text: n.length ? 'Positions: ' + n.join(' · ') : 'Positions: every one inside its limits' }));
}
/* Why the real side lists nothing: a closed trade is not in the import; the accounts were read and hold no position
   (said with the import's date, so "nothing here" is a reading and not a blank); or the accounts were not read. */
function simRealEmpty(real) {
  if (simTab !== 'open') return 'IBKR\'s import carries open positions only: a closed real trade is not listed.';
  if (!real.accounts.length) return 'No IBKR positions read. They come with the accounts once the desk is unlocked.';
  const asOf = DESK.mode === 'demo' ? '' : real.accounts.map(a => a.asOf).filter(Boolean).sort().pop() || '';
  return 'No open positions at IBKR' + (asOf ? ' in the import of ' + fmtShortDate(asOf) : '') + ': the accounts hold no stock, fund or option.';
}
/* One real position: what it is worth now, what it has made, and where it stands against its limits. Not a button:
   it opens nothing, the whole reading is on the row. */
function simPosRow(c) {
  const { row, now, check } = c, d = el('div', 'sim-pos');
  d.dataset.sym = row.sym; d.dataset.alert = check.state; d.setAttribute('role', 'group');
  const unit = row.kind === 'option' ? 'contract' : 'share', n = Math.abs(row.qty);
  const name = el('span', 'sim-sym', row.under);
  const tag = el('span', 'sim-kind sim-kind--real', 'REAL');
  tag.title = 'Real money: a position read from IBKR';
  name.append(tag, el('span', 'sim-side', (row.qty < 0 ? 'SHORT ' : '') + n.toLocaleString('en-US')));
  d.append(name, el('span', 'sim-r sim-mv', simMoney(now.value)));
  const what = row.kind === 'option' ? simContractLabel(row) : ((lyData && lyStock(row.under)) || {}).name || '';
  const stale = simPosStale(c);
  d.append(el('span', 'sim-muted', what || ' '), el('span', 'sim-r' + (now.live && !stale ? '' : ' sim-muted'), !now.live ? 'as imported' : simPx(now.price) + (stale ? ' · ' + simMinsOld(stale) + ' min old' : '')));
  const dayPct = now.live ? now.dayPct : row.dayPct;
  d.append(el('span', simTone(now.pnl), simSignedMoney(now.pnl) + ' ' + (now.pct == null ? '' : fmtPct(now.pct))),
    el('span', 'sim-r ' + simTone(dayPct), 'today ' + (dayPct == null ? '—' : fmtPct(dayPct))));
  d.appendChild(el('span', 'sim-muted sim-snapl', [check.weight == null ? '' : simShare(check.weight) + ' of the account', row.acctLabel].filter(Boolean).join(' · ') || ' '));
  for (const l of check.lines) d.appendChild(simAlertLine('span', 'sim-alertl', l));
  d.setAttribute('aria-label', row.under + (row.kind === 'option' ? ' ' + simContractLabel(row) : '') + ', real money, ' + (row.qty < 0 ? 'short ' : '') + n + ' ' + unit + (n === 1 ? '' : 's')
    + ', result ' + simSignedMoney(now.pnl) + (now.pct == null ? '' : ' ' + fmtPct(now.pct)) + '. ' + check.lines.map(l => l.text).join('. '));
  const q = simQuotes.get(row.sym);
  if (stale) { d.dataset.stale = '1'; d.title = 'The last refresh failed (' + stale.err + '): this is the price read ' + simMinsOld(stale) + ' min ago, and the reading against the limits is as of then.'; }
  else if (!now.live && DESK.mode !== 'demo') d.title = 'No price could be read' + (q && q.err ? ' (' + q.err + ')' : '') + ': this is the value in IBKR\'s last import.';
  return d;
}
function simSchedule() {
  clearTimeout(simTimer);
  if (!simOn() || DESK.mode === 'demo' || document.hidden) return;
  const ms = marketSessionOpen(new Date()) ? SIM_POLL_OPEN_MS : SIM_POLL_SHUT_MS;
  simDueAt = Date.now() + ms;
  simTimer = setTimeout(async () => { await simRefreshQuotes(false); renderSim(); simSchedule(); }, ms);
}

/* ── numbers ── */
function simNumbersOf(tr, today) {
  const q = simQuoteOf(tr);
  const p = simParsed(tr);
  return simTradeNumbers({
    side: tr.side, qty: tr.qty, mult: tr.mult || p.mult, entry: tr.entry,
    openedDay: simNyDay(new Date(tr.openedAt)), closedDay: tr.closedAt ? simNyDay(new Date(tr.closedAt)) : null, exit: tr.exit,
  }, q, today, simPriceDay());
}

/* ── the panel ── */
function renderSim() {
  const sec = document.getElementById('simPanel');
  if (!sec) return;
  simViewBuild();       /* a repaint between two polls: the prices held now, in the shares they are quoted in */
  lyLineSalesCheck();   /* ruling S: the Options side's wait reads these trades */
  const show = DESK.mode === 'demo' || DESK_SIM_LIVE;
  sec.hidden = !show;
  if (!show) return;
  const lamp = document.getElementById('simLamp'), stamp = document.getElementById('simStamp');
  const list = document.getElementById('simList'), sum = document.getElementById('simSum'), add = document.getElementById('simAddBtn');
  const tabs = document.getElementById('simTabs'), alerts = document.getElementById('simAlerts');
  if (!simOn()) {
    lamp.className = 'lamp lamp--locked'; lamp.textContent = 'Locked';
    stamp.textContent = 'Private — unlock the desk to see and open simulated trades.';
    sum.textContent = ''; list.textContent = ''; add.hidden = true; tabs.hidden = true; if (document.getElementById('simPeriod')) document.getElementById('simPeriod').hidden = true;
    if (alerts) { alerts.textContent = ''; alerts.hidden = true; }
    return;
  }
  add.hidden = false; tabs.hidden = false; if (document.getElementById('simPeriod')) document.getElementById('simPeriod').hidden = false;
  if (DESK.mode === 'demo') { lamp.className = 'lamp lamp--demo'; lamp.textContent = 'Demo'; }
  else if (simErr) { lamp.className = 'lamp lamp--stale'; lamp.textContent = 'Stale'; }
  else { lamp.className = 'lamp ' + (marketSessionOpen(new Date()) ? 'lamp--live' : 'lamp--eod'); lamp.textContent = marketSessionOpen(new Date()) ? 'Delayed' : 'EOD'; }
  const today = simNyDay(new Date());
  const nums = new Map(simTrades.map(t => [t.id, simNumbersOf(t, today)]));
  const first = simTrades.reduce((m, t) => (!m || t.openedAt < m ? t.openedAt : m), null);
  stamp.textContent = (DESK.mode === 'demo' ? 'Demo data · ' : simErr ? simErr + ' · ' : 'Prices ~15 min delayed · ')
    + (first ? 'started ' + fmtShortDate(simNyDay(new Date(first))) + ', ' + first.slice(0, 4) : 'no trades yet');
  /* the whole simulation, for the ONE period picked above it: the gain or loss in dollars and in percent */
  const per = document.getElementById('simPeriod');
  if (per) per.querySelectorAll('[data-period]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.period === simPeriod)));
  sum.textContent = '';
  const tot = simTotals([...nums.values()], simPeriod);
  const totName = el('span', 'sim-rl', 'Sim · ' + simPeriodLabel(simPeriod));   /* the simulation's result: real money is summed on the Accounts panel */
  const totD = el('span', 'sim-big ' + simTone(tot.pnl), simSignedMoney(tot.pnl));
  const totP = el('span', 'sim-big ' + simTone(tot.pct), tot.pct == null ? '—' : fmtPct(tot.pct));
  if (tot.missing) sum.title = tot.missing + ' trade(s) could not be priced and are left out';
  else sum.removeAttribute('title');
  sum.append(totName, totD, totP);
  /* the list */
  tabs.querySelectorAll('[data-tab]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.tab === simTab)));
  const real = simRealState();
  simKind = simKindPick || (real.checked.length ? 'real' : 'sim');
  const all = simTrades.filter(t => (simTab === 'open' ? !t.closedAt : !!t.closedAt))
    .sort((a, b) => (simTab === 'open' ? (a.openedAt < b.openedAt ? 1 : -1) : (a.closedAt < b.closedAt ? 1 : -1)));
  simSwitchPaint(tabs, real, simLoaded || DESK.mode === 'demo' ? all.length : null);
  if (alerts) simAlertsPaint(alerts, real);
  /* scrolled down, the row at the top of the list stays where it is, whatever comes in above it */
  const keep = list.scrollTop, top = keep > 0 ? [...list.children].find(r => r.offsetTop + r.offsetHeight > list.offsetTop + keep) : null;
  const topAt = top && top.dataset.id ? { id: top.dataset.id, by: top.offsetTop } : null;
  liveKeepFocus(list, n => n.dataset.id, () => {
    list.textContent = '';
    const rows = simKind === 'real' ? [] : all;
    /* the real positions: open ones only (IBKR's import carries no closed trade) */
    const pos = simKind === 'real' && simTab === 'open' ? real.checked : [];
    if (pos.length) for (const c of pos) list.appendChild(simPosRow(c));
    else if (simKind === 'real') list.appendChild(el('p', 'sim-empty', simRealEmpty(real)));
    if (simKind !== 'real') {
      if (!simLoaded && DESK.mode !== 'demo') list.appendChild(el('p', 'sim-empty', simErr || 'Loading the trades…'));
      else if (!rows.length) list.appendChild(el('p', 'sim-empty', simTab === 'open' ? 'No open trades. Press + Trade, or "Simulate trade" in a stock\'s write-up on the Strategies Chart.' : 'No closed trades yet.'));
      for (const t of rows) list.appendChild(simRow(t, nums.get(t.id)));
    }
  });
  const now = topAt && [...list.children].find(r => r.dataset.id === topAt.id);
  list.scrollTop = keep + (now ? now.offsetTop - topAt.by : 0);
  simDetailFresh();
}
/* Why an expired option is still open, and what will close it. */
const simExpiredWords = p => 'Expired ' + simDayShort(p.exp) + ': closed at its value once ' + p.under + '\'s close of that day is read';
function simRow(t, n) {
  const p = simParsed(t), q = simQuoteOf(t);
  const b = el('button', 'sim-row');
  b.type = 'button'; b.dataset.id = t.id;
  const name = el('span', 'sim-sym', p.under);
  /* a part sold out of a trade says so, and the trade it came out of says how many it has sold (desk_030) */
  const parts = t.closedAt ? { sold: 0, n: 0 } : simPartsOf(t);
  const tag = el('span', 'sim-kind', 'SIM');
  tag.title = 'Simulated: no money behind it';
  name.append(tag, el('span', 'sim-side', (t.side === 'sell' ? 'SELL ' : 'BUY ') + simQty(t.qty) + (t.partOf != null ? ' · part' : parts.sold > 0 ? ' · ' + simQty(parts.sold) + ' sold' : '')));
  b.append(name, el('span', 'sim-r sim-mv', simMoney(n.value)));
  const line = p.kind === 'option' ? simContractLabel(p) : ((lyData && lyStock(p.under)) || {}).name || '';
  const now = t.closedAt ? (t.settled ? 'expired ' : 'closed ') + simPx(Number(t.exit)) : simPx(q.price) + (Number.isFinite(q.bid) && Number.isFinite(q.ask) ? ' (' + simPx(q.bid) + '–' + simPx(q.ask) + ')' : '');
  b.append(el('span', 'sim-muted', line || ' '), el('span', 'sim-r', !t.closedAt && q.err && !q.price ? (simExpired(t) ? 'expired' : 'no price') : now));
  const pl = el('span', simTone(n.pnl), simSignedMoney(n.pnl) + ' ' + (n.pct == null ? '' : fmtPct(n.pct)));
  const pd = n.periods[simPeriod];
  const pdTxt = simPeriodLabel(simPeriod).toLowerCase() + ' ' + (pd && pd.pct != null ? fmtPct(pd.pct) : '—');
  b.append(pl, el('span', 'sim-r ' + simTone(pd && pd.pnl), t.closedAt ? 'avg ' + simPx(Number(t.entry)) : pdTxt));
  const when = askWhen(t.openedAt);
  const s = simSnapOf(t);
  const snapTxt = (when ? 'Opened ' + when.t : 'Opened —') + (t.splits || []).map(x => ' · ' + simSplitWords(x)).join('') + (s ? ' · BUY ' + s.buy + ' / SELL ' + s.sell + ' then' : ' · not on the chart then');
  const st = lyData ? lyStock(p.under) : null;
  b.appendChild(el('span', 'sim-muted sim-snapl', snapTxt + (s && st ? ', ' + st.L + ' / ' + st.S + ' now' : '')));
  if (simExpired(t)) b.appendChild(el('span', 'sim-linel', simExpiredWords(p)));
  /* the line and the clock of a bought call (owner ruling P): where it stands, and loudly once either is crossed */
  const tl = simLineOf(t), ls = tl ? simLineState(t) : null;
  if (ls) { const ll = el('span', 'sim-linel', simLineWords(tl, ls, !!t.closedAt, parts.sold)); ll.dataset.state = t.closedAt ? 'closed' : ls.target && !ls.hit ? 'target' : ls.state; b.appendChild(ll); }
  /* the box round a trade to act on (owner 2026-12-25): a call at its line or past its clock, a stock past its stop */
  const al = simTradeAlert(t, p, q), lst = ls && !t.closedAt ? (ls.target && !ls.hit ? 'target' : ls.state) : '';
  if (al) b.appendChild(simAlertLine('span', 'sim-alertl', al));
  const box = lst === 'line' || lst === 'clock' ? 'stop' : lst === 'target' ? 'target' : al ? al.state : '';
  if (box) b.dataset.alert = box;
  b.setAttribute('aria-label', p.under + (p.kind === 'option' ? ' ' + simContractLabel(p) : '') + ', ' + (t.side === 'sell' ? 'sell ' : 'buy ') + simQty(t.qty)
    + ', simulated, result ' + simSignedMoney(n.pnl) + (n.pct == null ? '' : ' ' + fmtPct(n.pct)) + (al ? '. ' + al.text : '') + '. Open the details.');
  if (q.err && q.price) b.title = 'The last refresh failed (' + q.err + '); this is the price read ' + Math.round((Date.now() - q.at) / 60000) + ' min ago.';
  return b;
}

/* ── the detail window: numbers per period, the readings then and now, close or remove ──
   Open, it is drawn again with the list (simDetailFresh), so it shows what the trade holds and has made now. */
let simWin = null;   /* the open window: { id, opener, html: what was drawn, closed, gone: it has been said so, lost: a sale no answer came to } */
function openSimDetail(id, opener) {
  const t = simTrades.find(x => String(x.id) === String(id)), back = document.getElementById('simDetailBackdrop');
  if (!t || !back) return;
  simPress.what = '';
  simWin = { id: t.id, opener, html: '', closed: !!t.closedAt, lost: false };
  document.getElementById('simDetailBody').textContent = '';
  simDetailFill(t);
  openModal(back, { view: true, restoreFocusTo: opener });
}
/* A sale typed in, waiting, unanswered or asked about (sell unread, remove for good) keeps the window as it stands. */
const simWinHeld = () => simWin && !document.getElementById('simDetailBackdrop').hidden
  && (simWin.lost || !!document.querySelector('#simDetailBody [data-armed="1"], #simDetailBody [data-unsplit="1"]'));
function simDetailFresh() {
  const back = document.getElementById('simDetailBackdrop');
  if (!simWin || !back || back.hidden) return;
  if (simWinHeld() || liveHands('#simDetailBackdrop')) { liveDue(['trades']); return; }   /* drawn once the hands are off it */
  /* closing gives the focus back to the row it was opened from, which the list has drawn again */
  const m = modalStack.find(x => x.back === back);
  if (m && m.opener && !m.opener.isConnected) m.opener = document.querySelector('#simList [data-id="' + CSS.escape(simWin.id) + '"]') || document.getElementById('simAddBtn');
  const t = simTrades.find(x => String(x.id) === String(simWin.id)), panel = document.getElementById('simDetailPanel'), body = document.getElementById('simDetailBody');
  if (!t) {
    if (!simLoaded || simWin.gone) return;
    simWin.gone = true;   /* said once: saying it scrolls to it */
    if (body.contains(document.activeElement)) document.getElementById('simDetailClose').focus({ preventScroll: true });
    for (const n of body.querySelectorAll('input, button')) n.disabled = true;
    simDetailErr('This trade is no longer in the list: it has been removed.');
    return;
  }
  const at = [panel.scrollTop, body.scrollTop], wide = [...body.querySelectorAll('.sim-wrap')].map(n => n.scrollLeft);
  liveKeepFocus(back, n => n.id, () => simDetailFill(t));
  [panel.scrollTop, body.scrollTop] = at;
  body.querySelectorAll('.sim-wrap').forEach((n, i) => { n.scrollLeft = wide[i] || 0; });
  if (t.closedAt && !simWin.closed) { simWin.closed = true; simDetailErr('This trade has been closed since the window was opened.'); }
}
function simDetailFill(t) {
  const back = document.getElementById('simDetailBackdrop'), shown = document.getElementById('simDetailBody'), body = el('div'), opener = simWin.opener;
  const seen = (simStored.find(r => r.id === t.id) || t).qty;
  const p = simParsed(t), q = simQuoteOf(t), n = simNumbersOf(t, simNyDay(new Date()));
  document.getElementById('simDetailTitle').textContent = p.under + (t.side === 'sell' ? ' · SELL ' : ' · BUY ') + simQty(t.qty) + (p.kind === 'option' ? ' contract' + (t.qty === 1 ? '' : 's') : ' share' + (t.qty === 1 ? '' : 's'));
  document.getElementById('simDetailSub').textContent = p.kind === 'option' ? simContractLabel(p) + ' (' + t.sym + ')' : (((lyData && lyStock(p.under)) || {}).name || '');
  const facts = el('table', 'sim-tbl');
  const fb = el('tbody');
  const fact = (a, b, cls) => { const r = el('tr'); r.append(el('td', null, a), el('td', cls || null, b)); fb.appendChild(r); };
  const op = askWhen(t.openedAt);
  fact('Opened', op ? op.full || op.t : '—');
  if (t.note) fact('Strategy', t.note);
  const unit = p.kind === 'option' ? 'contract' : 'share', parts = t.closedAt ? { sold: 0, n: 0 } : simPartsOf(t);
  if (t.partOf != null) fact('Part sale', 'Sold out of a larger trade; the rest of it is its own row.');
  if (t.splits && t.splits.length) fact('Stock split', t.splits.map(simSplitWords).join(', ') + (t.fac === 1 ? '. The contract changed with it, so it has no price until it expires.'
    : ': ' + simQty(t.qty / t.fac) + ' at ' + simPx(t.entry * t.fac) + ' became ' + simQty(t.qty) + ' at ' + simPx(t.entry)));
  if (simExpired(t)) fact('Expired', simExpiredWords(p) + '.');
  if (parts.sold > 0) fact('Sold in parts', simQty(parts.sold) + ' ' + unit + (parts.sold === 1 ? '' : 's') + ' in ' + parts.n + ' sale' + (parts.n === 1 ? '' : 's') + ', each on the Closed tab');
  fact('Entry price', simPx(Number(t.entry)));
  fact('Cost basis', simMoney(n.cost));
  if (t.closedAt) { const cl = askWhen(t.closedAt); fact(t.settled ? 'Expired' : 'Closed', t.settled ? lyDay(t.settled.day) : cl ? cl.full || cl.t : '—');
    fact(t.settled ? 'Value at expiry' : 'Exit price', simPx(Number(t.exit)) + (t.settled ? ' (' + p.under + ' closed at ' + simPx(t.settled.spot) + ', strike ' + simPx(t.settled.strike) + ')' : '')); }
  else fact('Last price', simPx(q.price) + (Number.isFinite(q.bid) && Number.isFinite(q.ask) ? '  (bid ' + simPx(q.bid) + ', ask ' + simPx(q.ask) + ')' : ''));
  fact('Market value', simMoney(n.value));
  fact(t.closedAt ? 'Realized P&L' : 'Unrealized P&L', simSignedMoney(n.pnl) + '  ' + (n.pct == null ? '' : fmtPct(n.pct)), simTone(n.pnl));
  facts.appendChild(fb);
  body.appendChild(facts);
  /* per period */
  /* one row a period, like the panel's summary: it fits a phone where five columns did not */
  const pt = el('table', 'sim-tbl'), ph = el('thead'), hr = el('tr');
  hr.append(el('th', null, 'Period'), el('th', null, '$'), el('th', null, '%'));
  ph.appendChild(hr); pt.appendChild(ph);
  const pb = el('tbody');
  for (const [k, lab] of SIM_PERIODS) {
    const x = n.periods[k], r = el('tr');
    r.appendChild(el('td', null, lab));
    if (!x) r.append(el('td', 'sim-muted', 'closed before'), el('td', 'sim-muted', '—'));
    else r.append(el('td', simTone(x.pnl), simSignedMoney(x.pnl)), el('td', simTone(x.pct), x.pct == null ? '—' : fmtPct(x.pct)));
    pb.appendChild(r);
  }
  pt.appendChild(pb);
  const pw = el('div', 'sim-wrap'); pw.append(el('h3', null, 'How it has done'), pt);
  body.appendChild(pw);
  /* the line and the clock (owner ruling P): what a bought call was opened with, and where it stands */
  const line = simLineOf(t), ls = line ? simLineState(t) : null;
  if (ls) {
    const lw = el('div', 'sim-wrap sim-linebox'), lt = el('table', 'sim-tbl'), lb = el('tbody');
    lw.dataset.state = t.closedAt ? 'closed' : ls.target && !ls.hit ? 'target' : ls.state;
    lw.appendChild(el('h3', null, 'The line and the clock'));
    lw.appendChild(el('p', 'sim-linenow', simLineWords(line, ls, !!t.closedAt, parts.sold) + '.'));
    const lr = (a, v) => { const r = el('tr'); r.append(el('td', null, a), el('td', null, v)); lb.appendChild(r); };
    lr('Option line', simPx(line.o) + ' (half the ' + simPx(Number(t.entry)) + ' paid)');
    lr('Stock line', line.s == null ? 'not drawn: ' + p.under + ' had no price when the trade was opened' : simPx(line.s) + ' (5% under ' + p.under + ' at ' + simPx(line.u) + ' when opened)');
    lr('Last day to hold', lyDay(line.last) + ' (session ' + line.n + ')');
    lr('Rule', 'Sell at whichever line comes first, and by the last day. A stock that opens under its line is sold at the open.');
    if (line.to > 0) {   /* the target (owner ruling R): a trade opened before it carries none */
      lr('Option target', simPx(line.to) + ' (double the ' + simPx(Number(t.entry)) + ' paid)');
      lr('Stock target', line.ts == null ? 'not set: ' + p.under + ' had no price when the trade was opened' : simPx(line.ts) + ' (10% over ' + p.under + ' at ' + simPx(line.u) + ' when opened)');
      lr('At the target', 'Sell ' + simPartWords(line.part) + ' at whichever target comes first, then more or hold by your own call. The rest stays on its line and its clock' + (line.f > 0 ? ', and once a part is sold it is sold if the option falls back to the ' + simPx(line.f) + ' paid' : '') + '.' + (t.closedAt ? '' : t.qty >= 2 ? ' Sell part of it below: the rest stays open.' : ' One ' + unit + ' cannot be sold in parts.'));
    }
    lt.appendChild(lb); lw.appendChild(lt);
    body.appendChild(lw);
  }
  /* the Strategies Chart readings: at the moment it was opened, and now */
  const rw = el('div', 'sim-wrap');
  rw.appendChild(el('h3', null, 'Strategies Chart readings: when opened and now'));
  const s = simSnapOf(t), st = lyData ? lyStock(p.under) : null, now = st ? simSnapshot(p.under) : null;
  if (!s && !now) rw.appendChild(el('p', 'sim-muted', p.under + ' is not on the Strategies Chart, so no readings were recorded.'));
  else {
    const rt = el('table', 'sim-tbl'), rh = el('thead'), rr = el('tr');
    rw.appendChild(el('p', 'sim-muted', 'Opened = the chart as of the close of ' + (s ? lyDay(s.asOf) : '—') + '; now = as of the close of ' + (now ? lyDay(now.asOf) : '—') + '.'));
    rr.append(el('th', null, 'Reading'), el('th', null, 'Opened'), el('th', null, 'Now'));
    rh.appendChild(rr); rt.appendChild(rh);
    const rb = el('tbody');
    const row = (lab, a, b) => { const r = el('tr'); r.append(el('td', null, lab), el('td', null, a), el('td', null, b)); rb.appendChild(r); };
    const g = (x, f) => (x ? f(x) : '—');
    row('Verdict', g(s, x => lyVerdictWords(x.verdict) + (x.held ? ' (held back)' : '')), g(now, x => lyVerdictWords(x.verdict) + (x.held ? ' (held back)' : '')));
    row('BUY score', g(s, x => x.buy + ' / 100'), g(now, x => x.buy + ' / 100'));
    row('SELL score', g(s, x => x.sell + ' / 100'), g(now, x => x.sell + ' / 100'));
    row('Bias (BUY − SELL)', g(s, x => lySgn(x.lean)), g(now, x => lySgn(x.lean)));
    row('Price on the chart', g(s, x => simPx(x.px)), g(now, x => simPx(x.px)));
    row('13-week %K', g(s, x => (x.k == null ? '—' : String(x.k))), g(now, x => (x.k == null ? '—' : String(x.k))));
    for (const k of LAYERS_LETTERS) row('Letter ' + k + ' B / S', g(s, x => (x.letters[k] ? x.letters[k].join(' / ') : '—')), g(now, x => (x.letters[k] ? x.letters[k].join(' / ') : '—')));
    const sg = x => (x.sig.length ? x.sig.map(([nm, d]) => nm + ' ' + lyShortDay(d)).join('; ') : 'none');
    row('Signals that week', g(s, sg), g(now, sg));
    rt.appendChild(rb);
    rw.appendChild(rt);
  }
  body.appendChild(rw);
  /* close / remove */
  const act = el('div', 'sim-close');
  const rm = el('button', 'legacy-btn legacy-btn-secondary', 'Remove');
  if (!t.closedAt) {
    const lab = el('label', 'sim-field'), inp = el('input');
    inp.type = 'number'; inp.step = '0.01'; inp.min = '0'; inp.id = 'simExitPx';
    if (Number.isFinite(q.price)) inp.value = String(q.price);
    lab.append(el('span', null, 'Exit price'), inp);
    /* how many to sell (desk_030, owner 2026-12-25): all of it closes the trade, fewer sells a part and keeps the rest
       open. A trade at its target with nothing sold yet starts at the rule's part (ruling R: a quarter). */
    const whole = Number.isInteger(t.qty) && t.qty >= 2, cb = el('button', 'legacy-btn', 'Close trade');
    cb.type = 'button'; cb.id = 'simCloseBtn';
    let qin = null;
    if (whole) {
      const ql = el('label', 'sim-field'), atTarget = !!(ls && ls.target && !ls.hit && parts.sold === 0), sug = atTarget ? simPartQty(t.qty, line.part) : null;
      qin = el('input'); qin.type = 'number'; qin.step = '1'; qin.min = '1'; qin.max = String(t.qty); qin.id = 'simExitQty'; qin.inputMode = 'numeric';
      qin.value = String(sug || t.qty);
      ql.append(el('span', null, 'Sell how many'), qin);
      const paint = () => { const k = Number(qin.value); cb.textContent = Number.isInteger(k) && k >= 1 && k < t.qty ? 'Sell ' + k + ' of ' + t.qty : 'Close trade'; };
      qin.addEventListener('input', paint); paint();
      act.append(lab, ql);
    } else act.appendChild(lab);
    cb.addEventListener('click', async () => {
      const v = Number(inp.value), k = qin ? Number(qin.value) : t.qty;
      if (!(v > 0)) { simDetailErr('Enter the exit price.'); inp.focus(); return; }
      if (qin && !(Number.isInteger(k) && k >= 1 && k <= t.qty)) { simDetailErr('Sell a whole number from 1 to ' + t.qty + '.'); qin.focus(); return; }
      const free = deskBusy(cb, k < t.qty ? 'Selling…' : 'Closing…', [inp, qin, rm]);
      simDetailErr('');
      const first = simUnsure.size ? await simRepeat('close', t.id) : null;
      if (first) {
        free();
        if (!first.ok) { simDetailErr(first.error); return; }
        renderSim();
        if (back.hidden || !cb.isConnected) return;
        openSimDetail(t.id, opener);   /* the trade as it stands: closed */
        deskErr(document.getElementById('simDetailErr'), 'Done: it had been closed the first time.', null, true);
        return;
      }
      /* the sale is stored in the units the trade was opened in, so its splits must be known first */
      const asked = cb.dataset.unsplit === '1';
      if (!simSplitsKnown(t) && !asked) {
        await simQuote(p.under, true);
        simViewBuild();
        if (back.hidden || !cb.isConnected) return;   /* the window was closed during the read: the sale is called off */
      }
      /* the window shows the trade as it was when it opened: a poll since, or the read above, may have changed it */
      const nt = simTrades.find(x => x.id === t.id);
      if (nt && ((nt.fac || 1) !== (t.fac || 1) || nt.closedAt)) {
        closeModal(back); renderSim(); openSimDetail(t.id, opener);
        simDetailErr(nt.closedAt ? 'This trade has been closed since the window was opened.' : p.under + ' has split: the shares and the prices are now the new ones. Check them and sell again.');
        return;
      }
      if (!simSplitsKnown(t) && !asked) {
        free(); cb.dataset.unsplit = '1';
        simDetailErr('Could not check whether ' + p.under + ' has split since this trade was opened. If it has not, press again to sell.');
        return;
      }
      const part = k < t.qty, out = part ? await simClosePart(t.id, k, v, simExitSnap(t), seen) : await simCloseTrade(t.id, v, simExitSnap(t));
      free();
      if (out.changed) {
        openSimDetail(t.id, opener); renderSim();
        simDetailErr(out.changed.qty > 0 ? 'Nothing was sold: this trade has changed since the window was opened. The window shows it as it is now: check it and sell again.'
          : 'Nothing was sold: this trade has been closed or removed since the window was opened.');
        return;
      }
      simWin.lost = !!out.lost;
      if (!out.ok) { simFail(out, 'simDetailErr', part ? 'The part was not sold.' : 'The trade was not closed.', part); return; }
      closeModal(back); renderSim();
    });
    act.appendChild(cb);
    if (whole) {
      const hint = el('p', 'sim-muted sim-parthint', 'Fewer than all ' + t.qty + ' sells a part: it becomes a closed trade of its own and the rest stays open'
        + (line ? ' on its line and its clock' : '') + '.' + (line && line.part > 0 && simPartQty(t.qty, line.part) ? ' ' + simPartWords(line.part).replace(/^a /, 'A ') + ' of ' + t.qty + ' is ' + simPartQty(t.qty, line.part) + '.' : ''));
      hint.id = 'simPartHint';
      act.appendChild(hint);
    }
  }
  rm.type = 'button'; rm.id = 'simRemoveBtn';
  rm.title = 'Delete this trade from the record (for a mistake — closing keeps it)';
  rm.addEventListener('click', async () => {
    if (rm.dataset.armed !== '1') { rm.dataset.armed = '1'; rm.textContent = 'Remove for good?'; return; }
    const free = deskBusy(rm, 'Removing…', [document.getElementById('simCloseBtn')]);
    simDetailErr('');
    const out = await simRepeat('remove', t.id) || await simRemoveTrade(t.id);
    free();
    if (out.done) {
      renderSim();
      if (back.hidden || !rm.isConnected) return;
      const line = document.getElementById('simDetailErr');
      shown.replaceChildren(line);
      simWin = null;   /* nothing left in it to keep up to date */
      deskErr(line, 'Done: it had been removed the first time.', null, true);
      return;
    }
    if (!out.ok) { simFail(out, 'simDetailErr', 'The trade was not removed.'); return; }
    closeModal(back); renderSim();
  });
  act.appendChild(rm);
  body.appendChild(act);
  if (simWin.html === body.innerHTML) return;   /* nothing new: what is on the screen stays as it is */
  simWin.html = body.innerHTML;
  let err = document.getElementById('simDetailErr');   /* the message stays through a redraw */
  if (!err) { err = el('p', 'lock-error sim-err'); err.id = 'simDetailErr'; err.setAttribute('role', 'alert'); err.hidden = true; shown.appendChild(err); }
  while (shown.firstChild !== err) shown.firstChild.remove();
  err.before(...body.childNodes);
}
function simDetailErr(msg) { modalErr('simDetailErr', msg); }
/* A write that failed. With no answer the list is read at once, for him to check, and again when the answer comes late. */
function simFail(out, id, msg, part) {
  const p = document.getElementById(id), win = simWin, press = simPress.id;
  deskErr(p, out.error || msg);
  if (!out.lost) return;
  const again = async () => { await simLoad(); renderSim(); };
  again();   /* the window keeps what was sent (simWin.lost), so pressing again sends the same sale */
  deskLate(out, p, 'The answer came late: it went through, and the list shows it.', () => { if (win) Object.assign(win, { lost: false, closed: win.closed || !part }); simPressDone(press); return again(); });
}

/* ── the open-a-trade dialog ── */
const simForm = { kind: 'stock', side: 'buy', seq: 0, under: '', underPx: NaN };   /* under/underPx: the option's stock and its price, for the line */
/* The line a bought call would carry (owner ruling P), said under the price before the trade is opened; a put or a
   sold option carries none, and the form says so. */
function simFormLine() {
  const out = document.getElementById('simLineNote');
  if (!out) return null;
  const sym = simFormSym(), p = sym ? simParseSym(sym) : null, entry = Number(document.getElementById('simEntry').value);
  if (!p || p.kind !== 'option') { out.hidden = true; out.textContent = ''; return null; }
  out.hidden = false;
  if (p.right !== 'C' || simForm.side !== 'buy') { out.textContent = 'The options rules cover bought calls only: no line or clock is kept for this trade.'; return null; }
  const line = simLineFor(entry, simForm.under === p.under ? simForm.underPx : NaN, simNyDay(new Date()));
  if (!line) { out.textContent = 'The line and the clock are set once the entry price is in.'; return null; }
  out.textContent = 'Line: sell at option ' + simPx(line.o) + (line.s == null ? ' (no price for ' + p.under + ', so no stock line)' : ' or ' + p.under + ' ' + simPx(line.s)) + ', whichever comes first. Last day to hold: ' + lyDay(line.last)
    + '. Target: sell ' + simPartWords(line.part) + ' at option ' + simPx(line.to) + (line.ts == null ? '' : ' or ' + p.under + ' ' + simPx(line.ts)) + '.'
    + (line.f > 0 ? ' Once a part is sold, the rest is sold if the option falls back to ' + simPx(line.f) + '.' : '');
  return line;
}
function simFormSym() {
  if (simForm.kind === 'stock') { const p = simParseSym(document.getElementById('simSym').value); return p && p.kind === 'stock' ? p.sym : null; }
  return simOcc(document.getElementById('simUnder').value, document.getElementById('simExp').value, document.getElementById('simRight').value, document.getElementById('simStrike').value);
}
function simFormPaint() {
  document.querySelectorAll('#simTradeForm [data-kind]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.kind === simForm.kind)));
  document.querySelectorAll('#simTradeForm [data-side]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.side === simForm.side)));
  document.getElementById('simSymRow').hidden = simForm.kind !== 'stock';
  document.getElementById('simOptRow').hidden = simForm.kind !== 'option';
  document.getElementById('simQtyLab').textContent = simForm.kind === 'option' ? 'Contracts (100 shares each)' : 'Shares';
  const sym = simFormSym(), snapEl = document.getElementById('simSnapNote');
  const p = sym ? simParseSym(sym) : null, snap = sym ? simSnapshot(sym) : null;
  snapEl.textContent = !p ? 'The Strategies Chart readings for the stock are recorded with the trade.'
    : snap ? 'Recorded with the trade: ' + p.under + ' on the Strategies Chart (close of ' + lyDay(snap.asOf) + ') — ' + snap.verdict + ', BUY ' + snap.buy + ' / SELL ' + snap.sell + ', every letter and signal.'
      : p.under + ' is not on the Strategies Chart today, so no readings will be recorded.';
}
/* The size follows the entry price (owner 2026-11-16: about $100,000 of stock, about $10,000 of options, in whole
   shares or contracts — simSizeQty) until the owner types a quantity of their own; the line under the price says
   what the trade is worth either way. */
function simFormSize() {
  const qtyEl = document.getElementById('simQty'), out = document.getElementById('simSize');
  const entry = Number(document.getElementById('simEntry').value), mult = simForm.kind === 'option' ? 100 : 1;
  if (!qtyEl.dataset.typed) { const q = simSizeQty(entry, mult); qtyEl.value = q == null ? '' : String(q); }
  const qty = Number(qtyEl.value);
  if (!(entry > 0 && Number.isInteger(qty) && qty > 0)) {
    out.textContent = 'Sized to about ' + fmtUsd0(mult > 1 ? SIM_BUDGET.option : SIM_BUDGET.stock) + ' once the entry price is in.';
    simFormLine();
    return;
  }
  out.textContent = 'Worth ' + fmtUsd0(qty * entry * mult) + ' (' + qty + (mult > 1 ? ' contract' : ' share') + (qty === 1 ? '' : 's')
    + ' × ' + simPx(entry) + (mult > 1 ? ' × 100' : '') + ')' + (qtyEl.dataset.typed ? ', your size.'
      : qty === SIM_QTY_MAX && qty * entry * mult < (mult > 1 ? SIM_BUDGET.option : SIM_BUDGET.stock) ? ', the most a simulated trade can hold.'
      : ', sized to about ' + fmtUsd0(mult > 1 ? SIM_BUDGET.option : SIM_BUDGET.stock) + '.');
  simFormLine();
}
async function simFormLookup() {
  const sym = simFormSym(), out = document.getElementById('simQuote'), entry = document.getElementById('simEntry');
  simFormPaint();
  if (!sym) { out.textContent = ''; return; }
  const seq = ++simForm.seq;
  out.textContent = 'Looking up ' + sym + '…';
  /* an option's line is drawn on its stock too (ruling P): the stock's price is read with the contract's */
  const p0 = simParseSym(sym);
  const [q, uq] = await Promise.all([simQuote(sym, false), p0 && p0.kind === 'option' ? simQuote(p0.under, false) : null]);
  if (seq !== simForm.seq) return;
  simForm.under = p0 && p0.kind === 'option' ? p0.under : ''; simForm.underPx = uq && Number.isFinite(uq.price) ? uq.price : NaN;
  simFormLine();
  if (!Number.isFinite(q.price)) {
    const p = simParseSym(sym);
    out.textContent = 'No price for ' + sym + (p && p.kind === 'option' && DESK.mode !== 'demo' ? ' — check the contract: expiry, strike and call or put.' : '.') + ' Type the entry price yourself.';
    return;
  }
  out.textContent = 'Last ' + simPx(q.price) + (Number.isFinite(q.bid) && Number.isFinite(q.ask) ? ' · bid ' + simPx(q.bid) + ' · ask ' + simPx(q.ask) : '') + (DESK.mode === 'demo' ? ' (demo)' : ' (~15 min delayed)');
  if (!entry.dataset.typed) { entry.value = String(q.price); simFormSize(); }
}
function openSimTrade(sym, opener, note) {
  const back = document.getElementById('simTradeBackdrop');
  if (!back || !simOn()) return;
  simForm.under = ''; simForm.underPx = NaN; simPress.what = '';
  const p = sym ? simParseSym(sym) : null;
  simForm.kind = p && p.kind === 'option' ? 'option' : 'stock'; simForm.side = 'buy';
  document.getElementById('simTradeForm').reset();
  document.getElementById('simEntry').dataset.typed = '';
  const qtyEl = document.getElementById('simQty'); qtyEl.value = ''; qtyEl.dataset.typed = '';
  if (p && p.kind === 'stock') document.getElementById('simSym').value = p.sym;
  if (p && p.kind === 'option') {
    document.getElementById('simUnder').value = p.under; document.getElementById('simExp').value = p.exp;
    document.getElementById('simStrike').value = String(p.strike); document.getElementById('simRight').value = p.right;
  }
  document.getElementById('simQuote').textContent = '';
  if (note) document.getElementById('simNote').value = note;
  const err = document.getElementById('simTradeErr'); err.hidden = true; err.textContent = '';
  simFormPaint();
  simFormSize();
  openModal(back, { restoreFocusTo: opener, initialFocus: p ? document.getElementById('simQty') : document.getElementById('simSym') });
  if (p) simFormLookup();
}
async function submitSimTrade(ev) {
  ev.preventDefault();
  const err = document.getElementById('simTradeErr'), btn = document.getElementById('simTradeSubmit');
  const say = (m, f) => { deskErr(err, m); if (f) document.getElementById(f).focus(); };
  const sym = simFormSym();
  if (!sym) return say(simForm.kind === 'stock' ? 'Type a ticker.' : 'Fill in the underlying, expiry, strike and call or put.', simForm.kind === 'stock' ? 'simSym' : 'simUnder');
  const p = simParseSym(sym);
  const clock = etClock(new Date());
  if (p.kind === 'option' && (p.exp < clock.date || (p.exp === clock.date && clock.minutes >= 16 * 60))) return say('That contract has already expired.', 'simExp');
  const qty = Number(document.getElementById('simQty').value);
  if (!(Number.isInteger(qty) && qty > 0 && qty <= SIM_QTY_MAX)) return say('The quantity is a whole number from 1 to 1,000,000.', 'simQty');
  const entry = Number(document.getElementById('simEntry').value);
  if (!(entry > 0)) return say('Enter the entry price.', 'simEntry');
  const note = document.getElementById('simNote').value.trim().slice(0, 200);
  const free = deskBusy(btn, 'Opening…');
  err.hidden = true;
  /* a bought call is opened with its line and its clock (owner ruling P), kept in the snapshot beside the readings; the
     stock's price is the one the form read with the contract (none read: the option's line and the clock alone) */
  const line = p.kind === 'option' && p.right === 'C' && simForm.side === 'buy' ? simLineFor(entry, simForm.under === p.under ? simForm.underPx : NaN, simNyDay(new Date())) : null;
  const readings = simSnapshot(sym), snap = line ? Object.assign({}, readings || {}, { line }) : readings;
  const out = await simSave({ sym, side: simForm.side, qty, mult: p.mult, entry, note, openedAt: new Date().toISOString(), snap, closedAt: null, exit: null, exitSnap: null });
  free();
  if (!out.ok) return simFail(out, 'simTradeErr', 'The trade was not saved.');
  closeModal(document.getElementById('simTradeBackdrop'));
  simTab = 'open';
  renderSim();   /* the trade is on the list at once; its price now follows */
  await simRefreshQuotes(false);
  renderSim();
}

function wireSim() {
  if (simWired) return;
  simWired = true;
  const add = document.getElementById('simAddBtn');
  if (add) add.addEventListener('click', () => openSimTrade(null, add));
  const tabs = document.getElementById('simTabs');
  if (tabs) tabs.addEventListener('click', ev => {
    const b = ev.target.closest('[data-tab]'), k = ev.target.closest('[data-kind]'), flip = ev.target.closest('[data-flip]');
    if (b) { simTab = b.dataset.tab; renderSim(); }
    /* a side's own name picks that side; the track between them throws the switch over. A press on the name of the side
       the switch already stands on by itself is his pick too, and is kept (Codex P2, PR #446): the list must not move
       off it when the positions come or go. */
    const to = k && SIM_KINDS.includes(k.dataset.kind) ? k.dataset.kind : flip ? (simKind === 'real' ? 'sim' : 'real') : null;
    if (to && to !== simKindPick) {
      simKindPick = to;
      try { localStorage.setItem(SIM_KIND_KEY, to); } catch (_) { /* kept for this page only */ }
      renderSim();
    }
  });
  const per = document.getElementById('simPeriod');
  if (per) per.addEventListener('click', ev => {
    const b = ev.target.closest('[data-period]');
    if (!b || b.dataset.period === simPeriod) return;
    simPeriod = b.dataset.period;
    try { localStorage.setItem(SIM_PERIOD_KEY, simPeriod); } catch (_) { /* kept for this page only */ }
    renderSim();
  });
  const list = document.getElementById('simList');
  if (list) list.addEventListener('click', ev => { const r = ev.target.closest('.sim-row'); if (r) openSimDetail(r.dataset.id, r); });
  /* the hover card (owner 2026-12-08): the readings when the trade opened against today's, the price and %K since */
  lyHoverOn(document.getElementById('simPanel'), node => {
    const r = node.closest && node.closest('.sim-row');
    const t = r && simTrades.find(x => String(x.id) === String(r.dataset.id));
    if (!t) return false;
    lyTipSim(t);
    return true;
  }, '.sim-row');
  const form = document.getElementById('simTradeForm');
  if (form) {
    form.addEventListener('submit', submitSimTrade);
    form.addEventListener('click', ev => {
      const k = ev.target.closest('[data-kind]'), s = ev.target.closest('[data-side]');
      /* only a real switch resets the owner's typed quantity: pressing the kind already chosen changes nothing (Codex P2, PR #379) */
      if (k && k.dataset.kind !== simForm.kind) { simForm.kind = k.dataset.kind; document.getElementById('simQty').dataset.typed = ''; simFormPaint(); simFormSize(); simFormLookup(); }
      if (s) { simForm.side = s.dataset.side; simFormPaint(); simFormLine(); }
    });
    for (const id of ['simSym', 'simUnder', 'simExp', 'simStrike', 'simRight']) {
      const f = document.getElementById(id);
      if (f) f.addEventListener('change', simFormLookup);
    }
    document.getElementById('simEntry').addEventListener('input', ev => { ev.target.dataset.typed = ev.target.value ? '1' : ''; simFormSize(); });
    /* any edit of the quantity makes it the owner's own (emptying it too: refilling it under the caret would turn a
       typed 5 into 8115); switching stock/option or reopening the form sizes it again */
    document.getElementById('simQty').addEventListener('input', ev => { ev.target.dataset.typed = '1'; simFormSize(); });
  }
  const close = () => closeModal(document.getElementById('simTradeBackdrop'));
  document.getElementById('simTradeClose').addEventListener('click', close);
  document.getElementById('simTradeCancel').addEventListener('click', close);
  document.getElementById('simDetailClose').addEventListener('click', () => closeModal(document.getElementById('simDetailBackdrop')));
  const fromChart = document.getElementById('layersSimBtn');
  if (fromChart) fromChart.addEventListener('click', () => {
    const sym = fromChart.dataset.sym;
    closeModal(document.getElementById('layersDetailBackdrop'));
    openSimTrade(sym, document.getElementById('simAddBtn'));
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { clearTimeout(simTimer); return; }
    if (simOn() && DESK.mode !== 'demo') simRefreshQuotes(false).then(() => { renderSim(); simSchedule(); });
  });
}
/* Every road that changes what the panel may show (boot, the Strategies Chart's first scoring, unlock, Lock) comes here. */
async function simRepaint() {
  wireSim();
  if (!simOn()) {
    clearTimeout(simTimer);
    if (DESK.mode !== 'demo') { simTrades = []; simStored = []; simLoaded = false; simQuotes.clear(); simErr = ''; }
    renderSim();
    return;
  }
  simModeCheck();
  renderSim();
  await simLoad();
  await simRefreshQuotes(false);
  renderSim();
  simSchedule();
}
/* The list, the window of one trade and what the trades are read against: one read, for every device (core/live.js). */
liveJoin({
  data: ['trades'], area: '#simPanel, #simDetailBackdrop', held: () => simWinHeld() || !!simLoading, now: () => simStored,
  read: async () => { const out = await deskSimList(simPin()); return out.ok ? out : null; },
  show: out => {
    if (simLoaded && !simErr && JSON.stringify(out.trades) === JSON.stringify(simStored)) { simDetailFresh(); return; }
    simStored = out.trades; simLoaded = true; simErr = '';
    simViewBuild(); renderSim();
    simRefreshQuotes(false).then(renderSim);   /* a trade opened elsewhere has no price here yet */
  },
});
