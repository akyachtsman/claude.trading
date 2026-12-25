/* Simulated trades (owner 2026-11-15: "a non-funded testing of our strategies, both options and stock purchases").
   The panel sits beside the Strategies Chart (the Layers Heat Map's name since 2026-11-15) and keeps, for every
   trade the owner opens, the moment it was opened, the price it was opened at and every Strategies Chart reading
   for that stock at that moment, and how it has done since: in dollars and in percent, today, this week, this
   month, this year and since it was opened. These are the PURE helpers (no DOM, no network), so
   tools/unit/sim.test.mjs can check every sum by hand; the panel itself is the `.sim-*` block in scripts/app.js.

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
  const s = String(raw == null ? '' : raw).replace(/\s+/g, '').toUpperCase();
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

/* One trade's numbers. `tr`: { side 'buy'|'sell', qty, mult, entry, openedDay (NY date it was opened), closedDay
   and exit when closed }. `q`: { price (now), prev (the previous close, for Today), series (daily bars) }. `nyDate`:
   today in New York.
   For a period that starts on S the trade's result is  sign × qty × mult × (end − base), where
     base = the entry price if the trade was opened on or after S, else the close before S (Today: the previous close),
     end  = the exit price once the trade is closed, else the price now,
   and a trade closed BEFORE S takes no part (null). The percent is that result over |base| × qty × mult, so a
   SELL that gains when the price falls reads positive. Unknown inputs give null, never 0. */
function simTradeNumbers(tr, q, nyDate) {
  const sign = tr.side === 'sell' ? -1 : 1, units = Number(tr.qty) * (Number(tr.mult) || 1);
  const entry = Number(tr.entry), closed = !!tr.closedDay;
  const now = closed ? Number(tr.exit) : Number(q && q.price);
  const ok = v => Number.isFinite(v) && v > 0;
  const out = { sign, units, cost: ok(entry) && units > 0 ? sign * units * entry : null, value: null, pnl: null, pct: null, periods: {} };
  if (ok(now) && units > 0) out.value = sign * units * now;
  const starts = simPeriodStarts(nyDate);
  for (const [k] of SIM_PERIODS) {
    let base, inPeriod = true;
    if (k === 'all') base = entry;
    else {
      const S = starts[k];
      if (closed && tr.closedDay < S) inPeriod = false;
      if (tr.openedDay >= S) base = entry;
      else if (k === 'day') base = Number(q && q.prev);
      else base = simCloseOn(q && q.series, S, true);
    }
    if (!inPeriod) { out.periods[k] = null; continue; }
    if (!(ok(base) && ok(now) && units > 0)) { out.periods[k] = { pnl: null, pct: null, base: ok(base) ? units * base : null }; continue; }
    out.periods[k] = { pnl: sign * units * (now - base), pct: sign * (now - base) / base * 100, base: units * base };
  }
  if (out.periods.all) { out.pnl = out.periods.all.pnl; out.pct = out.periods.all.pct; }
  return out;
}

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
      if (x.closed && d === x.today) continue;   /* the closing day's bar holds prices from after the exit */
      const o = num(ser.o && ser.o[i]), l = num(ser.l && ser.l[i]), c = num(ser.c[i]);
      /* the opening day counts by its close alone, and only by a FINAL close: while that session is still today, or in
         bars read on that day (`seriesDay`: the page reads them once a day), the "close" is a price from before the
         purchase as likely as after it — the price now is read below instead (Codex P2, PR #405) */
      if (d === from) { if (x.today > d && !(q.seriesDay && q.seriesDay <= d) && c <= level) return { on: d, at: c, gap: false }; continue; }
      if (o <= level) return { on: d, at: o, gap: true };
      if (l <= level || c <= level) return { on: d, at: level, gap: false };
    }
    const p = num(q && q.price);
    return p <= level ? { on: x.today, at: p, gap: false } : null;
  };
  /* the same reading upward, for the target: a bar's high where the bars carry one, its close where they do not */
  const firstUp = (q, level) => {
    const ser = q && q.series;
    if (ser && ser.t && ser.c) for (let i = 0; i < ser.t.length; i++) {
      const d = String(ser.t[i]).slice(0, 10);
      if (d < x.openedDay || d > x.today) continue;
      if (x.closed && d === x.today) continue;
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
