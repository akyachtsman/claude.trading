/* Simulated trades (owner 2026-11-15: "a non-funded testing of our strategies, both options and stock purchases").
   The panel sits beside the Strategies Chart (the Layers Heat Map's name since 2026-11-15) and keeps, for every
   trade the owner opens, the moment it was opened, the price it was opened at and every Strategies Chart reading
   for that stock at that moment, and how it has done since: in dollars and in percent, today, this week, this
   month, this year and since it was opened. These are the PURE helpers (no DOM, no network), so
   tools/unit/sim.test.mjs can check every sum by hand; the panel itself is scripts/panels/sim-trades.js.

   Words: a trade is a BUY (long) or a SELL (short). An option is one contract of 100 shares, named by its OCC
   symbol (`AAPL261218C00200000`: root, YYMMDD, C or P, strike × 1000 in eight digits). Nothing here is money the
   owner holds: no account, balance or holding is read or stored. */

const SIM_STOCK_RE = /^[A-Z0-9.^=-]{1,10}$/;
const SIM_OCC_RE = /^([A-Z][A-Z.-]{0,5})(\d{2})(\d{2})(\d{2})([CP])(\d{8})$/;
const SIM_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const SIM_PERIODS = Object.freeze([['day', 'Today'], ['week', 'Week'], ['month', 'Month'], ['year', 'YTD'], ['all', 'Since start']]);

/* What the owner typed → a stock or an option, or null. Spaces are ignored and the case does not matter, so an
   OCC symbol pasted from a broker (`AMD   261218C00195000`) is read the same as the compact form. An option whose
   month or day cannot exist is not an option (and, being too long for a ticker, nothing). */
function simParseSym(raw) {
  const s = String(raw == null ? '' : deskClassShare(raw)).replace(/\s+/g, '').toUpperCase();
  if (!s) return null;
  const m = SIM_OCC_RE.exec(s);
  if (m) {
    const [, under, yy, mm, dd, right, k] = m;
    const y = 2000 + Number(yy), mo = Number(mm), d = Number(dd);
    const dt = new Date(Date.UTC(y, mo - 1, d));
    if (mo < 1 || mo > 12 || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
    const strike = Number(k) / 1000;
    if (!(strike > 0)) return null;
    return { kind: 'option', sym: s, under, exp: y + '-' + mm + '-' + dd, right, strike, mult: 100 };
  }
  if (SIM_STOCK_RE.test(s)) return { kind: 'stock', sym: s, under: s, exp: null, right: null, strike: null, mult: 1 };
  return null;
}

/* Underlying, expiry (YYYY-MM-DD), C/P and strike → the OCC symbol, or null when any part is not usable. */
function simOcc(under, expIso, right, strike) {
  const u = String(under || '').trim().toUpperCase();
  const m = /^20(\d{2})-(\d{2})-(\d{2})$/.exec(String(expIso || ''));
  const r = String(right || '').toUpperCase();
  const k = Math.round(Number(strike) * 1000);
  if (!/^[A-Z][A-Z.-]{0,5}$/.test(u) || !m || (r !== 'C' && r !== 'P') || !(k > 0) || k > 99999999) return null;
  const out = u + m[1] + m[2] + m[3] + r + String(k).padStart(8, '0');
  return simParseSym(out) ? out : null;
}

/* The contract line under an option, as IBKR prints it: `Dec 18 '26 195 Call`. */
function simContractLabel(p) {
  if (!p || p.kind !== 'option') return '';
  const [y, mo, d] = p.exp.split('-').map(Number);
  return SIM_MONTHS[mo - 1] + ' ' + d + " '" + String(y).slice(2) + ' ' + (+p.strike.toFixed(3)) + ' ' + (p.right === 'C' ? 'Call' : 'Put');
}

/* The close of the last daily bar ON or BEFORE `iso` (strictly before when `before`), NaN when there is none. */
function simCloseOn(series, iso, before) {
  if (!series || !series.t || !series.c) return NaN;
  for (let i = series.t.length - 1; i >= 0; i--) {
    const t = String(series.t[i]).slice(0, 10);
    if (before ? t < iso : t <= iso) { const v = Number(series.c[i]); return Number.isFinite(v) && v > 0 ? v : NaN; }
  }
  return NaN;
}

/* Where each period starts, as a New York calendar date: today, the Monday of this week, the 1st of this month,
   January 1st. "Today" is measured from the previous close, the others from the last close BEFORE their first day. */
function simPeriodStarts(nyDate) {
  const [y, m, d] = nyDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const mon = new Date(dt.getTime() - ((dt.getUTCDay() + 6) % 7) * 86400000);
  return { day: nyDate, week: mon.toISOString().slice(0, 10), month: nyDate.slice(0, 8) + '01', year: nyDate.slice(0, 5) + '01-01' };
}

/* The session a stock's price at `now` belongs to: today once its opening bell has rung, else the session before. */
function simPriceDay(now = new Date()) {
  const c = etClock(now), [y, m, d] = c.date.split('-').map(Number);
  return isTradingDay(new Date(y, m - 1, d)) && c.minutes >= 9 * 60 + 30 ? c.date : prevSessionDay(c.date);
}

/* One trade's numbers. `tr`: { side 'buy'|'sell', qty, mult, entry, openedDay (NY date it was opened), closedDay
   and exit when closed }. `q`: { price (now), prev (the previous close, for Today), series (daily bars) }. `nyDate`:
   today in New York.
   For a period that starts on S the trade's result is  sign × qty × mult × (end − base), where
     base = the entry price if the trade was opened on or after S, else the close before S (Today: the previous close),
     end  = the exit price once the trade is closed, else the price now,
   `priceDay`: the session the price now belongs to (simPriceDay). Today is THAT session: on a weekend, or before the
   bell, the price is still the last session's and `prev` is the close before it, so a trade opened in that session is
   measured from its entry, never from a close it was not open for.
   and a trade closed BEFORE S takes no part (null). The percent is that result over |base| × qty × mult, so a
   SELL that gains when the price falls reads positive. Unknown inputs give null, never 0. */
function simTradeNumbers(tr, q, nyDate, priceDay = nyDate) {
  const sign = tr.side === 'sell' ? -1 : 1, units = Number(tr.qty) * (Number(tr.mult) || 1);
  const entry = Number(tr.entry), closed = !!tr.closedDay;
  const now = closed ? (tr.exit == null ? NaN : Number(tr.exit)) : Number(q && q.price);
  const ok = v => Number.isFinite(v) && v > 0;
  const okNow = v => ok(v) || (closed && v === 0);   /* an option that expired worthless was closed at 0 */
  const out = { sign, units, cost: ok(entry) && units > 0 ? sign * units * entry : null, value: null, pnl: null, pct: null, periods: {} };
  if (okNow(now) && units > 0) out.value = sign * units * now;
  const starts = simPeriodStarts(nyDate);
  for (const [k] of SIM_PERIODS) {
    let base, inPeriod = true;
    if (k === 'all') base = entry;
    else {
      const S = k === 'day' ? priceDay : starts[k];
      if (closed && tr.closedDay < S) inPeriod = false;
      if (tr.openedDay >= S) base = entry;
      else if (k === 'day') base = Number(q && q.prev);
      else base = simCloseOn(q && q.series, S, true);
    }
    if (!inPeriod) { out.periods[k] = null; continue; }
    if (!(ok(base) && okNow(now) && units > 0)) { out.periods[k] = { pnl: null, pct: null, base: ok(base) ? units * base : null }; continue; }
    out.periods[k] = { pnl: sign * units * (now - base), pct: sign * (now - base) / base * 100, base: units * base };
  }
  if (out.periods.all) { out.pnl = out.periods.all.pnl; out.pct = out.periods.all.pct; }
  return out;
}

/* ── stock splits and expired options (owner 2026-12-29: close an expired option at what it is worth that day, and
   adjust the share count when a stock splits) ──
   The table keeps a trade as it was opened, its exit too: quantity and prices in the units of the day it was opened.
   The page reads it through simTradeNow, so neither rule writes anything. */

/* The product of the splits that took effect after `from` and up to `to` (New York dates; both prices belong to the
   session named, simPriceDay): 4 after a 4-for-1, 0.1 after a 1-for-10, 1 when there is none. `splits`: quote-proxy's
   [{ t, n, d }], n new shares for d old ones. */
const simSplitsIn = (splits, from, to) => (Array.isArray(splits) ? splits : []).filter(x => x && /^\d{4}-\d{2}-\d{2}$/.test(String(x.t)) && Number(x.n) > 0 && Number(x.d) > 0 && x.t > from && x.t <= to);
const simSplitFactor = (splits, from, to) => simSplitsIn(splits, from, to).reduce((f, x) => f * Number(x.n) / Number(x.d), 1);
const simRound6 = v => Math.round(v * 1e6) / 1e6;

/* The session an option's last price belongs to: its expiry day, or the session before when that day has none. */
function simExpirySession(exp) {
  const [y, m, d] = exp.split('-').map(Number);
  return isTradingDay(new Date(y, m - 1, d)) ? exp : prevSessionDay(exp);
}
/* 4:00 PM in New York on `day`, as an ISO moment. */
function simCloseMoment(day) {
  const t = new Date(day + 'T20:00:00.000Z');
  return (etClock(t).minutes === 16 * 60 ? t : new Date(day + 'T21:00:00.000Z')).toISOString();
}

/* A stored trade as it stands now. `und`: the quote of its stock ({ series, seriesDay, splits }). Pure; a trade that
   neither rule touches comes back as it is.
   Splits: a stock's shares are multiplied and its prices divided by the splits since it was opened (up to its close,
   once closed), so they match the feed, whose closes are all in today's shares. An option follows when each old share
   became a whole number of new ones (more contracts at a lower strike, a new symbol). Any other split leaves the
   contract as it was: it then stands for an odd lot and has no price the feed can name.
   `fac` turns the stored units into the ones shown; `after` turns the feed's into the ones shown (simQuoteIn).
   Expiry: from the day after it, an option still open is closed at its value at the close of its last session (what
   exercising would bring, 0 when nothing), read from the stock's FINAL bar of that day (`seriesDay` later than it).
   Without that bar, or with the stock's splits not read (the close is in today's shares, the strike is not), it stays
   open and unpriced: no value is ever guessed. */
function simTradeNow(raw, und, now = new Date()) {
  const p = simParseSym(raw && raw.sym), at = Date.parse(raw && raw.openedAt);
  if (!p || !Number.isFinite(at)) return raw;
  const today = etClock(now).date, priceDay = simPriceDay(now), opened = simPriceDay(new Date(at)), splits = und && und.splits;
  let end = raw.closedAt ? simPriceDay(new Date(raw.closedAt)) : null, close = NaN;
  if (!end && p.kind === 'option' && today > p.exp && Array.isArray(splits)) {
    const day = simExpirySession(p.exp), ser = und && und.series, i = ser && ser.t ? ser.t.findIndex(t => String(t).slice(0, 10) === day) : -1;
    if (i >= 0 && und.seriesDay > day && Number(ser.c[i]) > 0) { close = Number(ser.c[i]); end = day; }
  }
  const all = simSplitFactor(splits, opened, priceDay), upTo = end || priceDay;
  let fac = simSplitFactor(splits, opened, upTo), sym = raw.sym;
  if (p.kind === 'option' && fac !== 1) {
    const occ = Number.isInteger(fac) ? simOcc(p.under, p.exp, p.right, Math.round(p.strike / fac * 100) / 100) : null;
    if (occ) sym = occ; else fac = 1;
  }
  const after = all / fac, settled = Number.isFinite(close);
  if (fac === 1 && after === 1 && !settled) return raw;
  const per = v => (v == null ? v : Number(v) / fac), out = Object.assign({}, raw, { sym, qty: simRound6(Number(raw.qty) * fac), entry: per(raw.entry), exit: per(raw.exit), fac, after,
    splits: simSplitsIn(splits, opened, upTo) });
  if (raw.snap && fac !== 1) {
    out.snap = Object.assign({}, raw.snap, raw.snap.px == null ? {} : { px: per(raw.snap.px) });
    if (raw.snap.line) out.snap.line = Object.assign({}, raw.snap.line, ...['o', 'u', 's', 'to', 'ts', 'f'].map(k => (raw.snap.line[k] == null ? {} : { [k]: per(raw.snap.line[k]) })));
  }
  if (raw.exitSnap && fac !== 1) out.exitSnap = simExitUnits(raw.exitSnap, 1 / fac);
  if (settled) {
    const strike = p.strike / fac, spot = close * after;
    out.exit = Math.round(Math.max(0, p.right === 'C' ? spot - strike : strike - spot) * 1e4) / 1e4;
    out.closedAt = simCloseMoment(end);
    out.settled = { day: end, spot, strike };
  }
  return out;
}
/* The prices stored with an exit (simExitSnap's crossings), in other units. */
function simExitUnits(snap, by) {
  if (!snap || by === 1) return snap;
  const out = Object.assign({}, snap);
  for (const k of ['cross', 'tgt', 'floor']) if (out[k] && Number.isFinite(out[k].at)) out[k] = Object.assign({}, out[k], { at: out[k].at * by });
  return out;
}
/* A stock's quote in the units a trade is shown in. */
function simQuoteIn(q, after) {
  if (!q || !after || after === 1) return q;
  const by = v => (Number.isFinite(v) ? v * after : v), out = Object.assign({}, q, { price: by(q.price), prev: by(q.prev), bid: by(q.bid), ask: by(q.ask) });
  if (q.series) { out.series = Object.assign({}, q.series); for (const k of ['o', 'h', 'l', 'c']) if (q.series[k]) out.series[k] = q.series[k].map(by); }
  return out;
}
const simSplitWords = x => Number(x.n) + '-for-' + Number(x.d) + ' split ' + simDayShort(x.t);

/* The whole simulation over a period: the trades that take part and have a number, summed; the percent is the sum
   over the sum of their bases. `n` counts the trades summed and `missing` the ones that take part but could not be
   priced, so a total is never shown as complete when it is not. */
function simTotals(nums, k) {
  let pnl = 0, base = 0, n = 0, missing = 0;
  for (const x of nums) {
    const p = x && x.periods[k];
    if (p === null || p === undefined) continue;
    if (p.pnl == null || p.base == null) { missing++; continue; }
    pnl += p.pnl; base += p.base; n++;
  }
  return { pnl: n ? pnl : null, pct: n && base > 0 ? pnl / base * 100 : null, n, missing };
}

/* How big a new trade is (owner 2026-11-16: "when you buy the stock by $100,000 worth, but with rounded number of
   shares, and with regarding options, buy $10,000 worth, as close as you can get to 10,000 rounded number of
   contracts"). The budget is the trade's VALUE at its entry price, BUY or SELL alike; the size is the whole number of
   shares (mult 1) or contracts (mult 100) whose value is closest to it — never fewer than one, never more than SIM_QTY_MAX. null when there is no
   usable price to size against. */
const SIM_BUDGET = Object.freeze({ stock: 100000, option: 10000 });
/* The largest quantity a trade may hold: the form refuses more and so does desk_028's CHECK (qty <= 1000000), so a
   price under $0.10 sizes to this, not to a quantity that could not be saved (Codex P2, PR #379). */
const SIM_QTY_MAX = 1000000;
function simSizeQty(entry, mult) {
  const px = Number(entry), m = Number(mult) || 1;
  if (!(Number.isFinite(px) && px > 0)) return null;
  const budget = m > 1 ? SIM_BUDGET.option : SIM_BUDGET.stock;
  return Math.min(SIM_QTY_MAX, Math.max(1, Math.round(budget / (px * m))));
}

/* Demo prices for an option contract, drawn from its underlying's bars (made-up numbers for ?demo=1 only): what it
   is worth if exercised, plus time value that shrinks as expiry nears. Never used in live. */
function simDemoOptionSeries(p, under) {
  if (!under || !under.t) return null;
  const expMs = Date.parse(p.exp + 'T21:00:00Z');
  const c = under.c.map((s, i) => {
    const days = Math.max(0, (expMs - Date.parse(String(under.t[i]).slice(0, 10) + 'T21:00:00Z')) / 86400000);
    const intrinsic = Math.max(0, p.right === 'C' ? s - p.strike : p.strike - s);
    const time = s * 0.3 * Math.sqrt(days / 365) * 0.4;
    return Math.max(0.05, Math.round((intrinsic + time) * 100) / 100);
  });
  return { t: under.t.slice(), c };
}

/* ── the line and the clock of an option paper trade (owner ruling P, 2026-12-24; rules file section 4, "The options
   strategy", steps 6 and 7) ──
   A call that is BOUGHT carries both from the moment it is opened, in its snapshot (`snap.line`): the option price at
   which it is sold (`o`, the price paid less LAYERS_RULES.optionsPlan.optLine), the stock's price at purchase (`u`) and
   the stock price at which it is sold (`s`, `fall` under it; both null when the stock had no price then), and the last
   day to hold (`last`, the `clock`-th session after the day it was opened; `n` = the clock). null without a price paid.
   Since owner ruling R (2026-12-25; `v: 2`) it carries the target too: the option price (`to`, the price paid plus
   `target.opt`) and the stock price (`ts`, `target.stock` over its price at purchase; null with no stock price) at
   which a part of it (`part`) is sold. A trade opened before the ruling (`v: 1`) has no target and is read as before.
   Since rules v28 (`v: 3`) it carries the floor of the rest too (`f`, `target.rest` times the price paid): once a part
   has been sold at the target, the rest is sold if the option falls back to it. A `v: 2` trade has none. */
function simLineFor(entry, underPx, openedDay, R = LAYERS_RULES) {
  const P = R.optionsPlan, e = Number(entry), u = Number(underPx);
  if (!(Number.isFinite(e) && e > 0) || !/^\d{4}-\d{2}-\d{2}$/.test(String(openedDay))) return null;
  const r2 = x => Math.round(x * 100) / 100, hasU = Number.isFinite(u) && u > 0;
  return { v: 3, o: r2(e * (1 - P.optLine)), u: hasU ? r2(u) : null, s: hasU ? r2(u * (1 - P.fall)) : null, last: lyAddSessions(openedDay, P.clock), n: P.clock,
    to: r2(e * (1 + P.target.opt)), ts: hasU ? r2(u * (1 + P.target.stock)) : null, part: P.target.part, f: P.target.rest > 0 ? r2(e * P.target.rest) : null };
}
/* Where a trade stands against its line and its clock on `x.today` (New York dates; a closed trade passes the day it
   closed). `x.opt` and `x.und` are the option's and the stock's { price (now), series (daily bars) }.
   The stock's line is crossed on the first session after the opening day whose bar opens at or under it (`gap`: sold
   at that open, under the line — step 6) or trades or closes at or under it, on the opening day itself only by its
   close once that session is over and the bars were read after it (its low, and a close read during the session, may
   have come before the purchase), or now by the price; the option's the same way on its own bars.
   The clock runs out on `line.last`. `hit` is the earliest of them (same day: the stock, then the option, then the
   clock), `state` 'line', 'clock' or 'holds'; `days` the sessions held, `room` how far each price stands above its
   line in percent (null when unknown), `blind` what could not be checked. A CLOSED trade (`x.closed`, `x.today` the
   day it closed, `x.opt.price` its exit price) is judged on what came before its exit only: the closing day's bar is
   not read (its low and close may be from after the exit; Codex P2, PR #405) — that day counts by the exit price, and
   by a crossing seen while the trade was open — and closing ON the last day is inside the clock.
   The target (ruling R; a `v: 2` line) is read the same way, upward: the stock's on the first later session that opens
   at or over it (`tgap`) or trades or closes at or over it (`tstock`), the option's on its own bars (`toption`), now
   by the price, or as this device saw it (`x.seenT`). `target` is the earliest of them, and only when it came BEFORE
   the line: on an earlier day, on the clock's last day, or on the line's own day when the stock opened over its
   target (the open comes before the rest of the day; otherwise the line is taken first, as the study took it). A
   target reached does not end the trade: a part is sold there and the rest stays on the line and the clock, so
   `state` and `hit` go on saying where the rest stands. `toTarget` is how far each price stands under its target in
   percent (null when unknown or when the line carries none).
   The floor of the rest (rules v28; a `v: 3` line's `f`): once the target is reached AND a part has been sold
   (`x.partDay`, the New York day of the first part sale; the page reads it off the trade's parts), the rest is sold if
   the option falls back to `f`. It counts from the later of those two days (`floor.from`), read as the line is read
   from the opening day: that day by its final close alone, a later session by its open (`at` = that open), low or
   close, now by the price, or as this device saw it (`x.seenF`, { on, at }: kept apart from `x.seen`, so that a floor
   that stops applying takes no line crossing with it). A hit of kind `floor` joins `hits`
   (same day: after the stock's line, before the option's and the clock). `floor` is { at, from, room } while it
   applies (room = how far the option stands above it in percent, null when unknown), else null. Pure. */
function simLineStatus(line, x) {
  if (!line || !x || !x.openedDay || !x.today) return null;
  const days = lySessionsBetween(x.openedDay, x.today), num = v => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : NaN);
  const first = (q, level, from = x.openedDay) => {
    const ser = q && q.series;
    if (ser && ser.t && ser.c) for (let i = 0; i < ser.t.length; i++) {
      const d = String(ser.t[i]).slice(0, 10);
      if (d < from || d > x.today) continue;
      if (x.closed && !x.settled && d === x.today) continue;   /* the closing day's bar holds prices from after the exit; an expiry (`settled`) is the end of that day */
      const o = num(ser.o && ser.o[i]), l = num(ser.l && ser.l[i]), c = num(ser.c[i]);
      /* the opening day counts by its close alone, and only by a FINAL close: while that session is still today, or in
         bars read on that day (`seriesDay`: the page reads them once a day), the "close" is a price from before the
         purchase as likely as after it — the price now is read below instead (Codex P2, PR #405) */
      if (d === from) { if (x.today > d && !(q.seriesDay && q.seriesDay <= d) && c <= level) return { on: d, at: c, gap: false }; continue; }
      if (o <= level) return { on: d, at: o, gap: true };
      if (l <= level || c <= level) return { on: d, at: level, gap: false };
    }
    const p = x.closed && q && q.price === 0 ? 0 : num(q && q.price);   /* closed at 0: an option that expired worthless */
    return p <= level ? { on: x.today, at: p, gap: false } : null;
  };
  /* the same reading upward, for the target: a bar's high where the bars carry one, its close where they do not */
  const firstUp = (q, level) => {
    const ser = q && q.series;
    if (ser && ser.t && ser.c) for (let i = 0; i < ser.t.length; i++) {
      const d = String(ser.t[i]).slice(0, 10);
      if (d < x.openedDay || d > x.today) continue;
      if (x.closed && !x.settled && d === x.today) continue;
      const o = num(ser.o && ser.o[i]), h = num(ser.h && ser.h[i]), c = num(ser.c[i]);
      if (d === x.openedDay) { if (x.today > d && !(q.seriesDay && q.seriesDay <= d) && c >= level) return { on: d, at: c, gap: false }; continue; }
      if (o >= level) return { on: d, at: o, gap: true };
      if (h >= level || c >= level) return { on: d, at: level, gap: false };
    }
    const p = num(q && q.price);
    return p >= level ? { on: x.today, at: p, gap: false } : null;
  };
  const hits = [], blind = [];
  if (line.s == null) blind.push('the stock had no price when the trade was opened, so its line was not drawn');
  else {
    const h = first(x.und, line.s);
    if (h) hits.push({ which: h.gap ? 'gap' : 'stock', on: h.on, at: h.at });
    else if (!(x.und && (num(x.und.price) > 0 || (x.und.series && x.und.series.t && x.und.series.t.length)))) blind.push('no price for the stock');
  }
  const ho = first(x.opt, line.o);
  if (ho) hits.push({ which: 'option', on: ho.on, at: ho.at });
  else if (!(x.opt && num(x.opt.price) > 0)) blind.push('no price for the option');
  /* A crossing this device already SAW (`x.seen`, kept by the page): a price read at or under a line stays a crossing
     after the price recovers — the daily bars are read once a day and the opening day's low is not read at all, so
     neither would bring it back (Codex P2, PR #405). The earliest of the seen one and the bars' still wins below. */
  const sn = x.seen;
  if (sn && (sn.which === 'stock' || sn.which === 'gap' || sn.which === 'option') && sn.on >= x.openedDay && sn.on <= x.today
    && !(sn.which !== 'option' && line.s == null)) hits.push({ which: sn.which, on: sn.on, at: Number.isFinite(num(sn.at)) ? num(sn.at) : null });
  if (line.last && (x.closed ? x.today > line.last : x.today >= line.last)) hits.push({ which: 'clock', on: line.last, at: null });   /* closed ON the last day is inside the clock */
  const order = { gap: 0, stock: 0, floor: 1, option: 2, clock: 3 };
  hits.sort((a, b) => (a.on < b.on ? -1 : a.on > b.on ? 1 : order[a.which] - order[b.which]));
  const hit = hits[0] || null, room = (p, level) => (num(p) > 0 && level > 0 ? Math.round((num(p) / level - 1) * 1000) / 10 : null);
  const tHits = [], tOrder = { tgap: 0, tstock: 1, toption: 2 };
  if (line.ts > 0) { const h = firstUp(x.und, line.ts); if (h) tHits.push({ which: h.gap ? 'tgap' : 'tstock', on: h.on, at: h.at }); }
  if (line.to > 0) { const h = firstUp(x.opt, line.to); if (h) tHits.push({ which: 'toption', on: h.on, at: h.at }); }
  const st = x.seenT;
  if (st && st.which in tOrder && st.on >= x.openedDay && st.on <= x.today && (st.which === 'toption' ? line.to > 0 : line.ts > 0)) tHits.push({ which: st.which, on: st.on, at: Number.isFinite(num(st.at)) ? num(st.at) : null });
  tHits.sort((a, b) => (a.on < b.on ? -1 : a.on > b.on ? 1 : tOrder[a.which] - tOrder[b.which]));
  const t0 = tHits[0] || null;
  const target = t0 && (!hit || t0.on < hit.on || (t0.on === hit.on && (hit.which === 'clock' || (t0.which === 'tgap' && hit.which !== 'gap')))) ? t0 : null;
  const under = (p, level) => (num(p) > 0 && level > 0 ? Math.round((level / num(p) - 1) * 1000) / 10 : null);
  /* the floor of the rest (v28): only once the target is reached and a part has been sold, from the later day on */
  let floor = null, end = hit;
  const pd = /^\d{4}-\d{2}-\d{2}$/.test(String(x.partDay)) ? String(x.partDay) : null;
  if (line.f > 0 && target && pd && pd <= x.today) {
    const from = pd > target.on ? pd : target.on, fh = [], hf = first(x.opt, line.f, from);
    if (hf) fh.push({ which: 'floor', on: hf.on, at: hf.at });
    const sf = x.seenF;
    if (sf && /^\d{4}-\d{2}-\d{2}$/.test(String(sf.on)) && sf.on >= from && sf.on <= x.today) fh.push({ which: 'floor', on: sf.on, at: Number.isFinite(num(sf.at)) ? num(sf.at) : null });
    fh.sort((a, b) => (a.on < b.on ? -1 : a.on > b.on ? 1 : 0));
    if (fh[0]) { hits.push(fh[0]); hits.sort((a, b) => (a.on < b.on ? -1 : a.on > b.on ? 1 : order[a.which] - order[b.which])); end = hits[0]; }
    floor = { at: line.f, from, room: room(x.opt && x.opt.price, line.f) };
  }
  return { days, n: line.n, last: line.last, state: !end ? 'holds' : end.which === 'clock' ? 'clock' : 'line', hit: end, hits, blind, floor,
    room: { stock: line.s == null ? null : room(x.und && x.und.price, line.s), option: room(x.opt && x.opt.price, line.o) },
    target, tHits, toTarget: { stock: line.ts > 0 ? under(x.und && x.und.price, line.ts) : null, option: line.to > 0 ? under(x.opt && x.opt.price, line.to) : null } };
}
const simDayShort = iso => { const [, m, d] = String(iso).split('-').map(Number); return m ? SIM_MONTHS[m - 1] + ' ' + d : '—'; };
/* How many of `qty` a part of `part` is (ruling R's quarter), in whole shares or contracts: the nearest whole number,
   at least one and never all of them. null when the trade holds fewer than two, which cannot be sold in parts. */
function simPartQty(qty, part) {
  const q = Number(qty), f = Number(part);
  if (!Number.isInteger(q) || q < 2 || !(f > 0)) return null;
  return Math.min(q - 1, Math.max(1, Math.round(q * f)));
}
/* What the part sold at the target is called: "a quarter", "half", or a percent. */
const simPartWords = part => (part === 0.25 ? 'a quarter' : part === 0.5 ? 'half' : part >= 1 ? 'all of it' : Math.round(part * 100) + '%');
/* The status in a sentence, for the trade's row and its detail window. `closed` = the trade was closed on `x.today`.
   A target reached (ruling R) leads the sentence while the rest still holds, and is named after it once the line or
   the clock has ended the trade: it asks for a part sale, never for the whole trade. `sold` = how many shares or
   contracts have already been sold out of the trade in parts (desk_030): the sentence then says so and stops asking
   for the first quarter. While the floor of the rest applies (v28; `st.floor`) the sentence names it in place of the
   option's line, which lies under it; a rest that fell back to it reads "Back to cost". */
function simLineWords(line, st, closed, sold = 0) {
  if (!line || !st) return '';
  const px = v => (Number.isFinite(v) ? '$' + v.toFixed(2) : '—'), day = 'day ' + Math.min(st.days, 999) + ' of ' + st.n;
  const g = st.target || null;
  if (g) {
    const how = g.which === 'tgap' ? 'the stock opened at ' + px(g.at) + ', over its ' + px(line.ts) + ' target' : g.which === 'tstock' ? 'the stock reached its ' + px(line.ts) + ' target' : 'the option reached its ' + px(line.to) + ' target';
    const base = simLineWords(line, Object.assign({}, st, { target: null }), closed);
    if (closed) return base + ' · its target was reached ' + simDayShort(g.on) + ' (' + how + ')';
    if (st.hit) return base + ' · the target was reached ' + simDayShort(g.on);
    const ask = sold > 0 ? sold + ' sold so far; sell more or hold by your own call' : 'Sell ' + simPartWords(line.part) + ', then more or hold by your own call';
    return 'Target reached ' + simDayShort(g.on) + ': ' + how + '. ' + ask + ' · the rest: ' + base.charAt(0).toLowerCase() + base.slice(1);
  }
  const h = st.hit;
  const what = !h ? '' : h.which === 'gap' ? 'the stock opened at ' + px(h.at) + ', under its ' + px(line.s) + ' line'
    : h.which === 'stock' ? 'the stock reached its ' + px(line.s) + ' line' : h.which === 'option' ? 'the option reached its ' + px(line.o) + ' line'
    : h.which === 'floor' ? 'the option fell back to the ' + px(line.f) + ' paid' : '';
  if (closed) return 'Closed on ' + day + (!h ? ', inside its line and its clock' : h.which === 'clock' ? ', after its clock ran out ' + simDayShort(h.on)
    : h.which === 'floor' ? ', after the rest fell back to its cost ' + simDayShort(h.on) + ' (' + what + ')' : ', after its line was crossed ' + simDayShort(h.on) + ' (' + what + ')');
  if (!h) {
    const parts = [];
    if (st.room.stock != null) parts.push('stock ' + st.room.stock.toFixed(1) + '% above its line');
    if (st.floor) parts.push('sold if the option falls back to the ' + px(line.f) + ' paid' + (st.floor.room != null ? ' (now ' + Math.round(st.floor.room) + '% above)' : ''));
    else if (st.room.option != null) parts.push('option ' + Math.round(st.room.option) + '% above its line');
    return 'Line holds · ' + day + (parts.length ? ' · ' + parts.join(', ') : '') + (st.blind.length ? ' · not checked: ' + st.blind.join('; ') : '');
  }
  if (h.which === 'clock') return (h.on === st.last && st.days === st.n ? 'Clock: ' + day + ', sell by today\'s close' : 'Clock ran out ' + simDayShort(h.on) + ' (' + day + '): sell');
  if (h.which === 'floor') return 'Back to cost ' + simDayShort(h.on) + ': ' + what + ': sell the rest';
  return 'Line crossed ' + simDayShort(h.on) + ': ' + what + (h.which === 'gap' ? ', sold at the open' : ': sell');
}

/* The day the latest bought call on each underlying was sold AT ITS LINE (owner ruling S, 2026-12-25: after such a
   sale no new call is bought on that fund for LAYERS_RULES.optionsPlan.wait sessions; layersOptionsCheck reads this).
   `rows`: one per closed trade, { kind, right, side, under, closedDay (New York date), state, which } with `state` the
   simLineStatus state the trade was closed in and `which` its hit's kind. A rest sold on its fall back to the price
   paid (which 'floor', v28) also ends in state 'line', but it is no sale at the line and starts no wait. A part sale
   is a closed trade like any other. Pure. */
function simLineSales(rows) {
  const out = {};
  for (const r of rows || []) {
    if (!r || r.kind !== 'option' || r.right !== 'C' || r.side !== 'buy' || r.state !== 'line' || r.which === 'floor' || !/^\d{4}-\d{2}-\d{2}$/.test(String(r.closedDay))) continue;
    if (!out[r.under] || r.closedDay > out[r.under]) out[r.under] = r.closedDay;
  }
  return out;
}

/* ── held positions against the account limits (owner 2026-12-25: "alerts and red boxes around the position"; the
   limits are LAYERS_RULES.limits, ruling S; how a position is read against them is `limits.watch`, rules v30) ──
   Everything here is pure: the panel hands in the snapshot's positions, the prices it read and the weather. */

/* IBKR's snapshot, one row per position of every account: { sym, qty, mkt, unrl } as the accounts payload carries
   them (the market value and the unrealized result at the snapshot's close). `basis` is what the position cost,
   mkt − unrl, in dollars and signed as the position is (a short's is negative). A row whose symbol cannot be read,
   or with no quantity, is left out. */
function simRealRows(accounts) {
  const out = [];
  for (const a of accounts || []) {
    for (const p of (a && a.positions) || []) {
      const ps = simParseSym(p && p.sym), qty = Number(p && p.qty);
      if (!ps || !Number.isFinite(qty) || qty === 0) continue;
      const mkt = Number.isFinite(p.mkt) ? p.mkt : null, unrl = Number.isFinite(p.unrl) ? p.unrl : null;
      out.push({ id: 'real:' + a.key + ':' + ps.sym, acct: a.key, acctLabel: a.label || '', sym: ps.sym, kind: ps.kind, under: ps.under, right: ps.right,
        exp: ps.exp, strike: ps.strike, mult: ps.mult, qty, mkt, unrl, dayPct: Number.isFinite(p.dayPct) ? p.dayPct : null, basis: mkt != null && unrl != null ? mkt - unrl : null });
    }
  }
  return out;
}
/* The position now: at the price read for it (`live` true), or as the snapshot left it when no price could be read. */
function simRealNow(row, q) {
  /* an option can be worth nothing, and a 0 the feed answers for one is its price (the position has lost all it
     cost); a stock at 0 is no price */
  const price = q && Number.isFinite(q.price) && (q.price > 0 || (q.price === 0 && row.kind === 'option')) ? q.price : null;
  const value = price != null ? price * row.qty * row.mult : row.mkt;
  const pnl = value != null && row.basis != null ? value - row.basis : null;
  /* to a millionth of a point: a position exactly at its stop must read as at it, whatever the floats did */
  const pct = pnl != null && row.basis ? Math.round(pnl / Math.abs(row.basis) * 1e8) / 1e6 : null;
  const prev = q && Number.isFinite(q.prev) && q.prev > 0 ? q.prev : null;
  return { live: price != null, price, value, pnl, pct, day: price != null && prev != null ? (price - prev) * row.qty * row.mult : null,
    dayPct: price != null && prev != null ? (price / prev - 1) * 100 * (row.qty < 0 ? -1 : 1) : null };
}
/* The account's value now, every account together: each snapshot's value, moved by what every position priced since
   has moved. `nows`: [{ row, now }]. null when no account carries a value. */
function simRealNav(accounts, nows) {
  let nav = 0, any = false;
  for (const a of accounts || []) if (a && Number.isFinite(a.nav)) { nav += a.nav; any = true; }
  if (!any) return null;
  for (const x of nows || []) if (x.now.live && x.row.mkt != null) nav += x.now.value - x.row.mkt;
  return nav;
}
/* What the size limits are read on, for each row (keyed by the row itself): { value, basis, n }. The same holding in several
   accounts is ONE position against its limit (two accounts with 4% each are 8% of the account), and every index
   fund in every account is the index: `value` is their value together, `basis` their cost together (a call's
   stake), `n` how many rows it sums. `nows`: [{ row, now }]. Pure. */
function simRealAgg(nows, R = LAYERS_RULES) {
  const key = row => (row.kind !== 'option' && row.qty > 0 && R.limits.watch.indexFunds.includes(row.sym) ? 'index' : row.sym + (row.qty < 0 ? ':short' : ''));
  const sums = new Map(), out = new Map();
  for (const x of nows || []) {
    const k = key(x.row), s = sums.get(k) || { value: 0, basis: 0, n: 0, noValue: false, noBasis: false };
    if (x.now.value == null) s.noValue = true; else s.value += Math.abs(x.now.value);
    if (x.row.basis == null) s.noBasis = true; else s.basis += Math.abs(x.row.basis);
    s.n += 1; sums.set(k, s);
  }
  for (const x of nows || []) { const s = sums.get(key(x.row)); out.set(x.row, { value: s.noValue ? null : s.value, basis: s.noBasis ? null : s.basis, n: s.n }); }
  return out;
}
const simPctWords = v => (Math.abs(v) < 10 ? (Math.round(Math.abs(v) * 10) / 10).toFixed(1) : String(Math.round(Math.abs(v)))) + '%';
const simShare = v => (v < 10 ? Math.round(v * 10) / 10 : Math.round(v)) + '%';
const SIM_ALERT_RANK = Object.freeze({ stop: 0, over: 1, near: 2, target: 3, outside: 4, holds: 5, unread: 6 });
/* One position against its limits. `now` is simRealNow's answer, `nav` the account's value (every account together).
   Returns { group, weight, lines: [{ k, state, text }], state }: `group` is 'index' (a fund of watch.indexFunds),
   'option', or 'stock' (every other holding: the single-position limits are read on it); `weight` its share of the
   account in percent; `state` the worst of its lines — 'stop' (an exit reached: sell), 'over' (over its size
   limit), 'near' (close to its exit), 'target' (a call at its target), 'outside' (held outside the rules: a put, a
   short, a call on a single stock), 'holds', or 'unread' when the snapshot gives no cost to read it against.
   `agg` (simRealAgg's entry for the row; none for a row read alone) is what its SIZE is read on: the same holding
   across the accounts. The exit is always the row's own, against its own cost. */
function simLimitCheck(row, now, nav, R = LAYERS_RULES, agg = null) {
  const M = R.limits, W = M.watch, P = R.optionsPlan, lines = [];
  const many = agg && agg.n > 1 ? agg.n : 0;
  const long = row.qty > 0, call = row.kind === 'option' && row.right === 'C';
  const group = row.kind === 'option' ? 'option' : long && W.indexFunds.includes(row.sym) ? 'index' : 'stock';
  const weight = now.value != null && nav > 0 ? Math.abs(now.value) / nav * 100 : null;
  const add = (k, state, text) => lines.push({ k, state, text });
  /* the exit */
  if (now.pct == null) add('exit', 'unread', 'Its exit is not read: the snapshot gives no cost for it');
  else if (row.kind === 'option' && long) {
    const line = P.optLine * 100, tgt = P.target.opt * 100, room = now.pct + line;
    if (now.pct <= -line) add('exit', 'stop', 'At its line: the option is down ' + simPctWords(now.pct) + ' from cost, the line is ' + line + '%: sell');
    else if (call && now.pct >= tgt) add('exit', 'target', 'Target reached: the option is up ' + Math.round(now.pct) + '% from cost: sell ' + simPartWords(P.target.part) + ', then more or hold by your own call');
    else if (room <= W.nearLine) add('exit', 'near', 'Near its line: down ' + simPctWords(now.pct) + ' from cost, ' + Math.round(room) + ' points above the ' + line + '% line');
    else add('exit', 'holds', 'Holds: ' + Math.round(room) + ' points above its line (the option down ' + line + '%)');
  } else if (row.kind !== 'option') {
    /* a short is left by buying it back, and it stands INSIDE its stop: the price is under it, not above */
    const stop = group === 'index' ? M.indexStop : M.stocks.stop, room = now.pct + stop, side = long ? 'above' : 'inside';
    if (now.pct <= -stop) add('exit', 'stop', 'Past its ' + stop + '% stop: down ' + simPctWords(now.pct) + ' from cost' + (group === 'stock' && now.pct <= -W.most && W.most > stop ? ', past the ' + W.most + '% you accept at most' : '') + (long ? ': sell' : ': buy it back'));
    else if (room <= W.near) add('exit', 'near', 'Near its stop: ' + (Math.round(room * 10) / 10).toFixed(1) + ' points ' + side + ' the ' + stop + '% stop');
    else add('exit', 'holds', 'Holds: ' + (Math.round(room * 10) / 10).toFixed(1) + ' points ' + side + ' its ' + stop + '% stop');
  }
  /* held outside the rules */
  if (row.kind === 'option' && !call) add('outside', 'outside', 'A put: your options rules buy calls only');
  else if (row.kind === 'option' && !long) add('outside', 'outside', 'A call sold short: your options rules buy calls only');
  else if (row.kind === 'option' && !P.funds.some(f => f[0] === row.under)) add('outside', 'outside', 'A call on a single stock: your rules keep these as paper trades');
  else if (row.kind !== 'option' && !long) add('outside', 'outside', 'A short position: none of the three strategies holds one');
  /* the size */
  if (row.kind === 'option' && long) {
    const cost = agg ? agg.basis : row.basis == null ? null : Math.abs(row.basis), stake = cost != null && nav > 0 ? cost / nav * 100 : null;
    if (stake != null && stake > M.call) add('size', 'over', 'Stake ' + simShare(stake) + ' of the account' + (many ? ' across ' + many + ' accounts' : '') + ': over the ' + M.call + '% a call');
  } else {
    const all = agg ? agg.value : now.value == null ? null : Math.abs(now.value), share = all != null && nav > 0 ? all / nav * 100 : null;
    const cap = group === 'index' ? M.index : M.stocks.each;
    if (share != null && share > cap) add('size', 'over', group === 'index' ? (many ? 'The index funds together are ' : '') + simShare(share) + ' of the account: over the ' + cap + '% index limit'
      : simShare(share) + ' of the account' + (many ? ' across ' + many + ' accounts' : '') + ': over the ' + cap + '% a position');
  }
  const state = lines.reduce((w, l) => (SIM_ALERT_RANK[l.state] < SIM_ALERT_RANK[w] ? l.state : w), 'unread');
  return { group, weight, lines, state };
}
/* The whole account against its limits. `checked`: [{ row, now, check }] for every held position; `nav` the account's
   value; `light` the weather light ({ state } or null). Returns { invested, nStocks, index, counts, lines } with
   `invested` the share of the account held in positions (percent; a short counts by its size), `index` the index
   funds' share, `counts` how many positions stand in each state, and `lines` [{ k, state, text }]: the ceiling, the
   number of single stocks (each counted once, however many accounts hold it), the index against its limit and today's
   size by the weather, and the calls in greed. */
function simLimitAccount(checked, nav, light, R = LAYERS_RULES) {
  const M = R.limits, lines = [], counts = { stop: 0, over: 0, near: 0, target: 0, outside: 0, holds: 0, unread: 0 };
  let held = 0, index = 0, nCalls = 0, priced = true;
  const stocks = new Set();   /* a stock held in two accounts is one stock (Codex P2, PR #432) */
  for (const c of checked || []) {
    counts[c.check.state] += 1;
    if (c.now.value == null) { priced = false; continue; }
    held += Math.abs(c.now.value);
    if (c.check.group === 'index') index += Math.abs(c.now.value);
    if (c.check.group === 'stock' && c.row.qty > 0) stocks.add(c.row.sym);
    if (c.check.group === 'option' && c.row.qty > 0 && c.row.right === 'C') nCalls += 1;
  }
  const ok = nav > 0, invested = ok ? held / nav * 100 : null, idx = ok ? index / nav * 100 : null, nStocks = stocks.size;
  const add = (k, state, text) => lines.push({ k, state, text });
  if (invested == null) add('cap', 'unread', 'Invested: not read, the account\'s value is missing');
  else add('cap', invested > M.cap ? 'over' : 'holds', 'Invested ' + simShare(invested) + (invested > M.cap ? ': over your ' + M.cap + '% ceiling' : ', ceiling ' + M.cap + '%')
    + (priced ? '' : ' (a position without a value is left out)'));
  add('stocks', nStocks > M.stocks.n ? 'over' : 'holds', nStocks + ' single stock' + (nStocks === 1 ? '' : 's') + (nStocks > M.stocks.n ? ': your limit is ' + M.stocks.n : ', limit ' + M.stocks.n));
  if (idx != null) {
    const st = light && light.state, today = st === 'fear' ? M.index : st === 'ordinary' ? M.index * M.indexHalf : null;
    const wx = st === 'fear' ? 'fear weather: up to the full ' + M.index + '%, in parts' : st === 'ordinary' ? 'ordinary weather: today\'s size ' + simShare(today)
      : st === 'greed' ? 'greed weather: add nothing new' : 'no weather read';
    add('index', idx > M.index ? 'over' : 'holds', 'Index ' + simShare(idx) + (idx > M.index ? ': over the ' + M.index + '% limit' : ', limit ' + M.index + '%') + ' · ' + wx);
  }
  if (light && light.state === 'greed' && nCalls > 0) add('calls', 'holds', 'Greed weather: no new call');
  return { invested, nStocks, index: idx, counts, lines };
}
