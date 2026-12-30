/* Unit tests for the simulated trades' pure helpers (scripts/sim.js, owner 2026-11-15: "a non-funded testing of our
   strategies, both options and stock purchases"). Every expected number is worked out by hand here. Run:
   `node --test tools/unit/`. sim.js is loaded after data.js and layers.js, the page's own order. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadData } from './lib.mjs';

const load = () => loadData({ now: Date.parse('2026-11-13T22:00:00Z'), also: ['scripts/layers.js', 'scripts/sim.js'] });
const J_ = (x) => JSON.parse(JSON.stringify(x));

test('a stock and an OCC option are read; an impossible contract or junk is not', () => {
  const d = load();
  assert.deepEqual(J_(d.simParseSym(' msft ')), { kind: 'stock', sym: 'MSFT', under: 'MSFT', exp: null, right: null, strike: null, mult: 1 });
  assert.deepEqual(J_(d.simParseSym('AMD   261218C00195000')),
    { kind: 'option', sym: 'AMD261218C00195000', under: 'AMD', exp: '2026-12-18', right: 'C', strike: 195, mult: 100 });
  assert.equal(d.simParseSym('BRK.B270115P00412500').strike, 412.5);
  assert.equal(d.simParseSym('AMD261318C00195000'), null);   /* month 13 */
  assert.equal(d.simParseSym('AMD260231C00195000'), null);   /* Feb 31 */
  assert.equal(d.simParseSym('AMD261218C00000000'), null);   /* strike 0 */
  assert.equal(d.simParseSym(''), null);
  assert.equal(d.simParseSym('!!'), null);
});

test('the OCC symbol is built from its parts, and the contract line reads as IBKR prints it', () => {
  const d = load();
  assert.equal(d.simOcc('amd', '2026-12-18', 'c', 195), 'AMD261218C00195000');
  assert.equal(d.simOcc('SPY', '2027-01-15', 'P', 412.5), 'SPY270115P00412500');
  assert.equal(d.simOcc('SPY', '2027-02-30', 'P', 400), null);
  assert.equal(d.simOcc('SPY', '2027-01-15', 'X', 400), null);
  assert.equal(d.simOcc('SPY', '2027-01-15', 'P', 0), null);
  assert.equal(d.simContractLabel(d.simParseSym('AMD261218C00195000')), "Dec 18 '26 195 Call");
  assert.equal(d.simContractLabel(d.simParseSym('SPY270115P00412500')), "Jan 15 '27 412.5 Put");
  assert.equal(d.simContractLabel(d.simParseSym('MSFT')), '');
});

test('period starts are New York calendar dates: Monday, the 1st, January 1st', () => {
  const d = load();
  assert.deepEqual(J_(d.simPeriodStarts('2026-11-13')), { day: '2026-11-13', week: '2026-11-09', month: '2026-11-01', year: '2026-01-01' });
  assert.equal(d.simPeriodStarts('2026-11-09').week, '2026-11-09');   /* a Monday is its own week */
  assert.equal(d.simPeriodStarts('2026-11-15').week, '2026-11-09');   /* Sunday belongs to the week before */
});

const series = { t: ['2025-12-31', '2026-10-30', '2026-11-06', '2026-11-11', '2026-11-12'], c: [80, 90, 95, 98, 99] };

test('a BUY of 100 shares: every period by hand', () => {
  const d = load();
  /* opened 2026-10-15 at 85; price now 100, previous close 99 */
  const n = d.simTradeNumbers({ side: 'buy', qty: 100, mult: 1, entry: 85, openedDay: '2026-10-15' }, { price: 100, prev: 99, series }, '2026-11-13');
  assert.equal(n.cost, 8500); assert.equal(n.value, 10000);
  assert.equal(n.periods.day.pnl, 100);             /* 100 × (100 − 99) */
  assert.equal(n.periods.week.pnl, 500);            /* base = close before Mon Nov 9 = 95 */
  assert.equal(n.periods.month.pnl, 1000);          /* base = close before Nov 1 = 90 */
  assert.equal(n.periods.year.pnl, 1500);           /* opened after Jan 1: base = entry 85 */
  assert.equal(n.periods.all.pnl, 1500);
  assert.ok(Math.abs(n.pct - 1500 / 8500 * 100) < 1e-9);
  assert.ok(Math.abs(n.periods.week.pct - 5 / 95 * 100) < 1e-9);
});

test('a SELL gains when the price falls, and reads positive', () => {
  const d = load();
  const n = d.simTradeNumbers({ side: 'sell', qty: 10, mult: 1, entry: 110, openedDay: '2026-11-10' }, { price: 100, prev: 99, series }, '2026-11-13');
  assert.equal(n.pnl, 100);                         /* −1 × 10 × (100 − 110) */
  assert.ok(Math.abs(n.pct - 10 / 110 * 100) < 1e-9);
  assert.equal(n.periods.day.pnl, -10);             /* the price rose 1 today: a loss for a SELL */
  assert.equal(n.periods.week.pnl, 100);            /* opened inside the week: base = entry */
});

test('an option counts 100 shares a contract', () => {
  const d = load();
  const n = d.simTradeNumbers({ side: 'buy', qty: 2, mult: 100, entry: 4.5, openedDay: '2026-11-12' }, { price: 5.25, prev: 5, series: null }, '2026-11-13');
  assert.equal(n.cost, 900);
  assert.ok(Math.abs(n.pnl - 150) < 1e-9);          /* 2 × 100 × 0.75 */
  assert.ok(Math.abs(n.periods.day.pnl - 50) < 1e-9);
});

test('a closed trade ends at its exit, and takes no part in a period that began after it closed', () => {
  const d = load();
  const n = d.simTradeNumbers({ side: 'buy', qty: 10, mult: 1, entry: 90, openedDay: '2026-10-20', closedDay: '2026-11-03', exit: 96 },
    { price: 100, prev: 99, series }, '2026-11-13');
  assert.equal(n.pnl, 60);
  assert.equal(n.periods.day, null);
  assert.equal(n.periods.week, null);
  assert.equal(n.periods.month.pnl, 60);            /* base = close before Nov 1 = 90, end = exit 96 */
});

test('unknown inputs give null, never 0, and the totals say what they left out', () => {
  const d = load();
  const a = d.simTradeNumbers({ side: 'buy', qty: 10, mult: 1, entry: 50, openedDay: '2026-11-12' }, { price: NaN, prev: null, series: null }, '2026-11-13');
  assert.equal(a.pnl, null); assert.equal(a.value, null); assert.equal(a.periods.day.pnl, null);
  const b = d.simTradeNumbers({ side: 'buy', qty: 10, mult: 1, entry: 50, openedDay: '2026-11-12' }, { price: 55, prev: 54, series: null }, '2026-11-13');
  const c = d.simTradeNumbers({ side: 'sell', qty: 10, mult: 1, entry: 40, openedDay: '2026-11-12' }, { price: 38, prev: 39, series: null }, '2026-11-13');
  const t = d.simTotals([a, b, c], 'all');
  assert.equal(t.n, 2); assert.equal(t.missing, 1);
  assert.equal(t.pnl, 70);                          /* 50 + 20 */
  assert.ok(Math.abs(t.pct - 70 / 900 * 100) < 1e-9);
  assert.deepEqual(J_(d.simTotals([a], 'all')), { pnl: null, pct: null, n: 0, missing: 1 });
});

test('the close on or before a day, and strictly before it', () => {
  const d = load();
  assert.equal(d.simCloseOn(series, '2026-11-09'), 95);
  assert.equal(d.simCloseOn(series, '2026-11-11'), 98);
  assert.equal(d.simCloseOn(series, '2026-11-11', true), 95);
  assert.ok(Number.isNaN(d.simCloseOn(series, '2025-01-01')));
  assert.ok(Number.isNaN(d.simCloseOn(null, '2026-11-11')));
});

test('a new trade is sized to about $100,000 of stock or $10,000 of options, in whole shares or contracts', () => {
  const d = load();
  /* stock: the whole number of shares whose value is closest to $100,000 */
  assert.equal(d.simSizeQty(123.45, 1), 810);       /* 100000 / 123.45 = 810.04 → 810 ($99,994.50) */
  assert.equal(d.simSizeQty(400, 1), 250);          /* exact */
  assert.equal(d.simSizeQty(333.33, 1), 300);       /* 300.003 → 300 */
  assert.equal(d.simSizeQty(70.4, 1), 1420);        /* 1420.45 → 1420 ($99,968), not 1421 ($100,038.40) */
  assert.equal(d.simSizeQty(117, 1), 855);          /* 854.70 → 855 ($100,035), the nearer of 854 and 855: rounded, not cut */
  assert.equal(d.simSizeQty(250000, 1), 1);         /* a price over the budget is still one share */
  /* options: contracts of 100 shares, the count whose value is closest to $10,000 */
  assert.equal(d.simSizeQty(3.20, 100), 31);        /* 10000 / 320 = 31.25 → 31 ($9,920) */
  assert.equal(d.simSizeQty(3.30, 100), 30);        /* 30.30 → 30 ($9,900) */
  assert.equal(d.simSizeQty(2.70, 100), 37);        /* 37.04 → 37 ($9,990) */
  assert.equal(d.simSizeQty(6.30, 100), 16);        /* 15.87 → 16 ($10,080), not 15 ($9,450) */
  assert.equal(d.simSizeQty(0.05, 100), 2000);      /* $10,000 exactly */
  assert.equal(d.simSizeQty(150, 100), 1);          /* one contract is $15,000: never fewer than one */
  /* a string from an input reads the same; no usable price is null */
  assert.equal(d.simSizeQty('123.45', 1), 810);
  for (const bad of [0, -5, NaN, Infinity, null, undefined, '', 'abc']) assert.equal(d.simSizeQty(bad, 1), null, String(bad));
  assert.deepEqual({ ...d.SIM_BUDGET }, { stock: 100000, option: 10000 });
  /* never more than a trade may hold (the form and desk_028 both refuse over 1,000,000; Codex P2, PR #379) */
  assert.equal(d.SIM_QTY_MAX, 1000000);
  assert.equal(d.simSizeQty(0.10, 1), 1000000);     /* exactly the limit */
  assert.equal(d.simSizeQty(0.05, 1), 1000000);     /* 2,000,000 would not save */
  assert.equal(d.simSizeQty(0.0001, 100), 1000000);
});

// ── the line and the clock of an option paper trade (owner ruling P, 2026-12-24) ──
test('simLineFor: half the price paid, 5% under the stock at purchase, the 21st session after the opening day', () => {
  const d = load();
  /* since ruling R it carries the target too: double the price paid, 10% over the stock at purchase, a quarter sold there */
  assert.deepEqual(J_(d.simLineFor(18.16, 192.08, '2026-12-28')), { v: 3, o: 9.08, u: 192.08, s: 182.48, last: '2027-01-28', n: 21, to: 36.32, ts: 211.29, part: 0.25, f: 18.16 });
  assert.deepEqual(J_(d.simLineFor(4, null, '2026-12-28')), { v: 3, o: 2, u: null, s: null, last: '2027-01-28', n: 21, to: 8, ts: null, part: 0.25, f: 4 });   // no stock price then: no stock line, no stock target
  assert.equal(d.simLineFor(0, 100, '2026-12-28'), null);
  assert.equal(d.simLineFor(4, 100, 'today'), null);
});

test('simLineStatus keeps a crossing the device already saw: a recovered price does not unsay it, and the earliest crossing still wins', () => {
  const d = load();
  const O = '2026-12-28', line = d.simLineFor(10, 100, O);   // option line 5.00, stock line 95.00
  const bars = rows => ({ t: rows.map(r => r[0]), o: rows.map(r => r[1]), l: rows.map(r => r[2]), c: rows.map(r => r[3]) });
  const st = (today, und, opt, seen) => d.simLineStatus(line, { openedDay: O, today, und, opt, seen });
  // the opening day: the stock was read at 94.50 after the purchase and is back at 99 — the day's low is not read, so only the seen crossing says it
  const back = { price: 99, series: bars([[O, 101, 94, 99]]) };
  assert.equal(st(O, back, { price: 9 }).state, 'holds');
  const kept = st(O, back, { price: 9 }, { which: 'stock', on: O, at: 94.5 });
  assert.equal(kept.state, 'line'); assert.deepEqual(J_(kept.hit), { which: 'stock', on: O, at: 94.5 });
  assert.equal(d.simLineWords(line, kept, false), 'Line crossed Dec 28: the stock reached its $95.00 line: sell');
  // days later, with bars that never show it: still crossed, on the day it was seen
  const calm = { price: 101, series: bars([[O, 101, 94, 99], ['2026-12-29', 99, 98, 100], ['2026-12-30', 100, 99, 101]]) };
  assert.equal(st('2026-12-30', calm, { price: 11 }, { which: 'option', on: '2026-12-29', at: 4.9 }).hit.on, '2026-12-29');
  // an EARLIER crossing in the bars beats a later seen one; a later one in the bars does not replace the seen one
  const dipped = { price: 101, series: bars([[O, 101, 99, 100], ['2026-12-29', 99, 94, 100], ['2026-12-30', 100, 99, 101]]) };
  assert.deepEqual(J_(st('2026-12-30', dipped, { price: 11 }, { which: 'option', on: '2026-12-30', at: 5 }).hit), { which: 'stock', on: '2026-12-29', at: 95 });
  assert.deepEqual(J_(st('2026-12-30', dipped, { price: 11 }, { which: 'option', on: O, at: 5 }).hit), { which: 'option', on: O, at: 5 });
  // a seen crossing outside the trade's days, of an unknown kind, or of a stock line that was never drawn, is not read
  assert.equal(st('2026-12-30', calm, { price: 11 }, { which: 'stock', on: '2026-12-24', at: 90 }).state, 'holds');
  assert.equal(st('2026-12-30', calm, { price: 11 }, { which: 'stock', on: '2026-12-31', at: 90 }).state, 'holds');
  assert.equal(st('2026-12-30', calm, { price: 11 }, { which: 'clock', on: '2026-12-29', at: null }).state, 'holds');
  const noU = d.simLineFor(10, null, O);
  assert.equal(d.simLineStatus(noU, { openedDay: O, today: '2026-12-30', und: { price: 50 }, opt: { price: 9 }, seen: { which: 'stock', on: '2026-12-29', at: 40 } }).state, 'holds');
  // a closed trade says it was closed after the crossing
  assert.equal(d.simLineWords(line, st('2026-12-30', { series: calm.series }, { price: 11 }, { which: 'stock', on: '2026-12-29', at: 94.5 }), true), 'Closed on day 2 of 21, after its line was crossed Dec 29 (the stock reached its $95.00 line)');
});

test('simLineStatus reads the opening day\'s close only once it is final: a close read during that session is not a crossing', () => {
  const d = load();
  const O = '2026-12-28', N = '2026-12-29', line = d.simLineFor(10, 100, O);   // stock line 95.00
  const bars = rows => ({ t: rows.map(r => r[0]), o: rows.map(r => r[1]), l: rows.map(r => r[2]), c: rows.map(r => r[3]) });
  const st = (today, und) => d.simLineStatus(line, { openedDay: O, today, und, opt: { price: 9 } });
  // the bars were read in the morning at 94; the stock then rose to 100 and the call was bought: nothing has crossed
  const morning = bars([[O, 96, 93, 94]]);
  assert.equal(st(O, { price: 100, series: morning, seriesDay: O }).state, 'holds');
  assert.equal(st(O, { price: 100, series: morning }).state, 'holds', 'the same without a read day: the session is still today');
  // while that session runs, the price NOW is what is read
  assert.deepEqual(J_(st(O, { price: 94.9, series: morning, seriesDay: O }).hit), { which: 'stock', on: O, at: 94.9 });
  // the next day, before the bars are read again: yesterday's "close" is still the morning's
  assert.equal(st(N, { price: 100, series: morning, seriesDay: O }).state, 'holds');
  // read again the next day: a final close at or under the line is the crossing, on the opening day
  const final = bars([[O, 96, 93, 94.5], [N, 99, 98, 100]]);
  assert.deepEqual(J_(st(N, { price: 100, series: final, seriesDay: N }).hit), { which: 'stock', on: O, at: 94.5 });
  assert.deepEqual(J_(st(N, { price: 100, series: final }).hit), { which: 'stock', on: O, at: 94.5 });
  // a later day's bar is read whenever it was read: its open and low are after the purchase
  assert.deepEqual(J_(st(N, { price: 100, series: bars([[O, 101, 99, 100], [N, 99, 94, 96]]), seriesDay: N }).hit), { which: 'stock', on: N, at: 95 });
});

test('simLineStatus on a CLOSED trade reads nothing from after the exit: the closing day counts by the exit price and by what was seen, and the last day is inside the clock', () => {
  const d = load();
  const O = '2026-12-28', line = d.simLineFor(10, 100, O);   // option line 5.00, stock line 95.00, last day 2027-01-28
  const bars = rows => ({ t: rows.map(r => r[0]), o: rows.map(r => r[1]), l: rows.map(r => r[2]), c: rows.map(r => r[3]) });
  const cl = (today, undBars, exit, optBars, seen) => d.simLineStatus(line, { openedDay: O, today, und: { series: bars(undBars) }, opt: { price: exit, series: optBars ? bars(optBars) : undefined }, seen, closed: true });
  // closed on 12-30 with both lines holding; that afternoon the stock fell through its line and the option through its own
  const und = [[O, 101, 99, 100], ['2026-12-29', 100, 98, 99], ['2026-12-30', 99, 93, 94]], opt = [[O, 10, 9, 10], ['2026-12-29', 10, 8, 9], ['2026-12-30', 9, 4, 4.5]];
  const inside = cl('2026-12-30', und, 8.5, opt);
  assert.equal(inside.state, 'holds'); assert.equal(inside.days, 2);
  assert.equal(d.simLineWords(line, inside, true), 'Closed on day 2 of 21, inside its line and its clock');
  // the same bars on an OPEN trade the next day do show the crossing: the rule is about the exit, not the bars
  assert.equal(d.simLineStatus(line, { openedDay: O, today: '2026-12-31', und: { price: 94, series: bars(und) }, opt: { price: 4.5, series: bars(opt) } }).hit.on, '2026-12-30');
  // a crossing on a day BEFORE the closing day is still read, and so is an exit at or under the option's line
  assert.deepEqual(J_(cl('2026-12-30', [[O, 101, 99, 100], ['2026-12-29', 100, 94, 99], ['2026-12-30', 99, 98, 99]], 8.5).hit), { which: 'stock', on: '2026-12-29', at: 95 });
  assert.deepEqual(J_(cl('2026-12-30', und, 4.8, opt).hit), { which: 'option', on: '2026-12-30', at: 4.8 });
  // a crossing seen on the closing day while the trade was open counts: it was seen before the exit
  assert.equal(d.simLineWords(line, cl('2026-12-30', und, 8.5, opt, { which: 'stock', on: '2026-12-30', at: 94.9 }), true), 'Closed on day 2 of 21, after its line was crossed Dec 30 (the stock reached its $95.00 line)');
  // opened and closed the same day: that day's close is after the exit too
  assert.equal(cl(O, [[O, 101, 93, 94]], 9).state, 'holds');
  // the clock: closed ON the last day is inside it, the day after is not; an OPEN trade on the last day is told to sell
  assert.equal(cl(line.last, [[O, 101, 99, 100]], 9).state, 'holds');
  assert.equal(cl(d.lyAddSessions(line.last, 1), [[O, 101, 99, 100]], 9).state, 'clock');
  assert.equal(d.simLineStatus(line, { openedDay: O, today: line.last, und: { price: 100 }, opt: { price: 9 } }).state, 'clock');
});

test('simLineStatus: the line holds, is crossed by the stock, by a gap, by the option, on the opening day only by its close; then the clock', () => {
  const d = load();
  const line = d.simLineFor(10, 100, '2026-12-28');   // option line 5.00, stock line 95.00, last day 2027-01-28
  const O = '2026-12-28';
  const bars = rows => ({ t: rows.map(r => r[0]), o: rows.map(r => r[1]), l: rows.map(r => r[2]), c: rows.map(r => r[3]) });
  const st = (today, und, opt) => d.simLineStatus(line, { openedDay: O, today, und, opt });
  const holds = st('2026-12-31', { price: 98, series: bars([[O, 101, 94, 100], ['2026-12-29', 99, 96, 97], ['2026-12-30', 97, 95.01, 98]]) }, { price: 8 });
  assert.equal(holds.state, 'holds'); assert.equal(holds.days, 3); assert.equal(holds.hit, null);
  assert.deepEqual(J_(holds.room), { stock: 3.2, option: 60 });
  assert.equal(d.simLineWords(line, holds, false), 'Line holds · day 3 of 21 · stock 3.2% above its line, option 60% above its line');
  // the opening day's LOW of 94 is not a cross (it may have come before the purchase); its close would be
  assert.equal(st(O, { price: 100, series: bars([[O, 101, 94, 100]]) }, { price: 10 }).state, 'holds');
  assert.deepEqual(J_(st('2026-12-29', { price: 96, series: bars([[O, 101, 94, 94.5]]) }, { price: 9 }).hit), { which: 'stock', on: O, at: 94.5 });
  // a later session trading at or under the line, even if it closed back above it
  const touch = st('2026-12-31', { price: 99, series: bars([[O, 101, 99, 100], ['2026-12-29', 99, 95, 98], ['2026-12-30', 98, 97, 99]]) }, { price: 9 });
  assert.equal(touch.state, 'line'); assert.deepEqual(J_(touch.hit), { which: 'stock', on: '2026-12-29', at: 95 });
  assert.equal(d.simLineWords(line, touch, false), 'Line crossed Dec 29: the stock reached its $95.00 line: sell');
  // a session that OPENS under the line: sold at that open, under the line
  const gap = st('2026-12-30', { price: 93, series: bars([[O, 101, 99, 100], ['2026-12-29', 92.4, 91, 93]]) }, { price: 6 });
  assert.deepEqual(J_(gap.hit), { which: 'gap', on: '2026-12-29', at: 92.4 });
  assert.equal(d.simLineWords(line, gap, false), 'Line crossed Dec 29: the stock opened at $92.40, under its $95.00 line, sold at the open');
  // the option's own line, by its price now; the stock's cross the same day comes first, an earlier one wins
  const optNow = st('2026-12-30', { price: 97 }, { price: 5 });
  assert.deepEqual(J_(optNow.hit), { which: 'option', on: '2026-12-30', at: 5 });
  assert.equal(d.simLineWords(line, optNow, false), 'Line crossed Dec 30: the option reached its $5.00 line: sell');
  const both = st('2026-12-30', { price: 94 }, { price: 4, series: { t: ['2026-12-29'], c: [4.9] } });
  assert.deepEqual(J_(both.hits.map(h => h.which + ' ' + h.on)), ['option 2026-12-29', 'stock 2026-12-30']);
  assert.deepEqual(J_(st('2026-12-30', { price: 94 }, { price: 4 }).hits.map(h => h.which)), ['stock', 'option']);
  // the clock: the 21st session is the last day, and a day later it has run out; a line crossed before it still comes first
  const lastDay = st('2027-01-28', { price: 104 }, { price: 12 });
  assert.equal(lastDay.state, 'clock'); assert.equal(lastDay.days, 21);
  assert.equal(d.simLineWords(line, lastDay, false), 'Clock: day 21 of 21, sell by today\'s close');
  assert.equal(st('2027-01-27', { price: 104 }, { price: 12 }).state, 'holds');
  assert.equal(d.simLineWords(line, st('2027-02-01', { price: 104 }, { price: 12 }), false), 'Clock ran out Jan 28 (day 23 of 21): sell');
  assert.equal(st('2027-02-01', { price: 104, series: bars([['2027-01-05', 99, 94, 96]]) }, { price: 12 }).state, 'line');
  // what could not be checked is said; a trade with no stock line is checked on the option and the clock alone
  const blind = st('2026-12-30', null, {});
  assert.deepEqual(J_(blind.blind), ['no price for the stock', 'no price for the option']);
  assert.equal(d.simLineWords(line, blind, false), 'Line holds · day 2 of 21 · not checked: no price for the stock; no price for the option');
  const noU = d.simLineFor(10, null, O), s2 = d.simLineStatus(noU, { openedDay: O, today: '2026-12-30', und: { price: 50 }, opt: { price: 9 } });
  assert.equal(s2.state, 'holds'); assert.equal(s2.room.stock, null); assert.match(s2.blind[0], /its line was not drawn/);
  // a closed trade: inside the rules, or after a line
  assert.equal(d.simLineWords(line, st('2027-01-08', { price: 103 }, { price: 12 }), true), 'Closed on day 8 of 21, inside its line and its clock');
  assert.equal(d.simLineWords(line, touch, true), 'Closed on day 3 of 21, after its line was crossed Dec 29 (the stock reached its $95.00 line)');
  assert.equal(d.simLineWords(line, st('2027-02-01', { price: 104 }, { price: 12 }), true), 'Closed on day 23 of 21, after its clock ran out Jan 28');
  assert.equal(d.simLineStatus(null, {}), null); assert.equal(d.simLineWords(null, null, false), '');
});

// ── the target of an option paper trade (owner ruling R, 2026-12-25): a part is sold there, the rest stays on the line ──
test('simLineStatus: the target is reached by the stock, by a gap up, by the option; a part is sold and the rest still stands on its line', () => {
  const d = load();
  const O = '2026-12-28', line = d.simLineFor(10, 100, O);   // lines 5.00 and 95.00; targets 20.00 and 110.00; last day 2027-01-28
  const bars = rows => ({ t: rows.map(r => r[0]), o: rows.map(r => r[1]), h: rows.map(r => r[2]), l: rows.map(r => r[3]), c: rows.map(r => r[4]) });
  const st = (today, und, opt, more) => d.simLineStatus(line, Object.assign({ openedDay: O, today, und, opt }, more));
  // short of both: no target, and how far each price stands under its own
  const short = st('2026-12-31', { price: 104 }, { price: 12 });
  assert.equal(short.target, null); assert.deepEqual(J_(short.toTarget), { stock: 5.8, option: 66.7 });
  assert.equal(d.simLineWords(line, short, false), 'Line holds · day 3 of 21 · stock 9.5% above its line, option 140% above its line');
  // a later session trading at the stock's target, even if it closed back under it: reached, and the rest holds
  const und = bars([[O, 100, 111, 99, 100], ['2026-12-29', 101, 105, 100, 104], ['2026-12-30', 105, 110.5, 104, 108]]);
  const hit = st('2026-12-31', { price: 108, series: und }, { price: 18 });
  assert.deepEqual(J_(hit.target), { which: 'tstock', on: '2026-12-30', at: 110 }); assert.equal(hit.state, 'holds'); assert.equal(hit.hit, null);
  assert.equal(d.simLineWords(line, hit, false),
    'Target reached Dec 30: the stock reached its $110.00 target. Sell a quarter, then more or hold by your own call · the rest: line holds · day 3 of 21 · stock 13.7% above its line, option 260% above its line');
  // the opening day's high came before the purchase as likely as after: it is not read (111 above, on the opening day)
  assert.equal(st('2026-12-29', { price: 104, series: bars([[O, 100, 111, 99, 100]]) }, { price: 12 }).target, null);
  // a session that OPENS over the target: reached at that open
  const gap = st('2026-12-30', { price: 111, series: bars([[O, 100, 101, 99, 100], ['2026-12-29', 112, 113, 110.5, 111]]) }, { price: 19 });
  assert.deepEqual(J_(gap.target), { which: 'tgap', on: '2026-12-29', at: 112 });
  assert.match(d.simLineWords(line, gap, false), /^Target reached Dec 29: the stock opened at \$112\.00, over its \$110\.00 target\. Sell a quarter/);
  // the option's own target, by its price now; the stock's the same day comes first, an earlier one wins
  const optNow = st('2026-12-30', { price: 108 }, { price: 20.5 });
  assert.deepEqual(J_(optNow.target), { which: 'toption', on: '2026-12-30', at: 20.5 });
  assert.match(d.simLineWords(line, optNow, false), /^Target reached Dec 30: the option reached its \$20\.00 target\. Sell a quarter/);
  assert.equal(st('2026-12-30', { price: 110 }, { price: 20.5 }).target.which, 'tstock');
  // bars with no high: a close at or over the target is the reach
  const noHigh = { t: [O, '2026-12-29'], o: [100, 101], l: [99, 100], c: [100, 110.2] };
  assert.deepEqual(J_(st('2026-12-30', { price: 105, series: noHigh }, { price: 15 }).target), { which: 'tstock', on: '2026-12-29', at: 110 });
});

test('simLineStatus: a target counts only when it came before the line, is kept once seen, and is named after the line or the clock ends the trade', () => {
  const d = load();
  const O = '2026-12-28', line = d.simLineFor(10, 100, O);
  const bars = rows => ({ t: rows.map(r => r[0]), o: rows.map(r => r[1]), h: rows.map(r => r[2]), l: rows.map(r => r[3]), c: rows.map(r => r[4]) });
  const st = (today, und, opt, more) => d.simLineStatus(line, Object.assign({ openedDay: O, today, und, opt }, more));
  const first = [O, 100, 101, 99, 100];
  // the line first, the target a day later: the trade was sold at the line, no target
  const lineFirst = st('2026-12-31', { price: 111, series: bars([first, ['2026-12-29', 99, 99, 94, 96], ['2026-12-30', 100, 111, 100, 111]]) }, { price: 19 });
  assert.equal(lineFirst.state, 'line'); assert.equal(lineFirst.target, null);
  assert.equal(d.simLineWords(line, lineFirst, false), 'Line crossed Dec 29: the stock reached its $95.00 line: sell');
  // both inside one session: the line is taken first, unless the stock OPENED over its target
  assert.equal(st('2026-12-30', { price: 100, series: bars([first, ['2026-12-29', 100, 111, 94, 100]]) }, { price: 9 }).target, null);
  const openOver = st('2026-12-30', { price: 100, series: bars([first, ['2026-12-29', 112, 113, 94, 100]]) }, { price: 9 });
  assert.equal(openOver.state, 'line'); assert.deepEqual(J_(openOver.target), { which: 'tgap', on: '2026-12-29', at: 112 });
  // the target, then the line days later: the rest is sold at the line, and the target is still named
  const then = st('2027-01-06', { price: 96, series: bars([first, ['2026-12-30', 105, 110.5, 104, 108], ['2027-01-05', 99, 100, 94.5, 96]]) }, { price: 8 });
  assert.equal(then.state, 'line'); assert.equal(then.target.on, '2026-12-30');
  assert.equal(d.simLineWords(line, then, false), 'Line crossed Jan 5: the stock reached its $95.00 line: sell · the target was reached Dec 30');
  // a target this device already saw stays reached after the price falls back; an earlier one in the bars still wins
  const seenT = { which: 'toption', on: '2026-12-30', at: 20.4 };
  const kept = st('2026-12-31', { price: 103 }, { price: 14 }, { seenT });
  assert.deepEqual(J_(kept.target), seenT); assert.equal(kept.state, 'holds');
  assert.equal(st('2026-12-31', { price: 103, series: bars([first, ['2026-12-29', 105, 110, 104, 106]]) }, { price: 14 }, { seenT }).target.on, '2026-12-29');
  // a seen target outside the trade's days, of an unknown kind, or of a target the line does not carry, is not read
  assert.equal(st('2026-12-31', { price: 103 }, { price: 14 }, { seenT: { which: 'toption', on: '2026-12-24', at: 21 } }).target, null);
  assert.equal(st('2026-12-31', { price: 103 }, { price: 14 }, { seenT: { which: 'stock', on: '2026-12-30', at: 111 } }).target, null);
  const noU = d.simLineFor(10, null, O);
  assert.equal(d.simLineStatus(noU, { openedDay: O, today: '2026-12-31', und: { price: 150 }, opt: { price: 14 }, seenT: { which: 'tstock', on: '2026-12-30', at: 111 } }).target, null);
  // the clock's last day: a target reached that day, or before it, is named with it
  const lastDay = st(line.last, { price: 108, series: bars([first, ['2026-12-30', 105, 110.5, 104, 108]]) }, { price: 18 });
  assert.equal(lastDay.state, 'clock'); assert.equal(d.simLineWords(line, lastDay, false), 'Clock: day 21 of 21, sell by today\'s close · the target was reached Dec 30');
  // a closed trade says both
  const closed = d.simLineStatus(line, { openedDay: O, today: '2027-01-08', und: { series: bars([first, ['2026-12-30', 105, 110.5, 104, 108]]) }, opt: { price: 17 }, closed: true });
  assert.equal(d.simLineWords(line, closed, true), 'Closed on day 8 of 21, inside its line and its clock · its target was reached Dec 30 (the stock reached its $110.00 target)');
  // closing AT the option's target is a reach on the closing day, by the exit price; that day's bar is not read
  const exitAt = d.simLineStatus(line, { openedDay: O, today: '2026-12-30', und: { series: bars([first, ['2026-12-30', 100, 115, 100, 114]]) }, opt: { price: 20 }, closed: true });
  assert.deepEqual(J_(exitAt.target), { which: 'toption', on: '2026-12-30', at: 20 });
  // a trade opened before the ruling carries no target: nothing is read, and its words are what they were
  const v1 = { v: 1, o: 5, u: 100, s: 95, last: line.last, n: 21 };
  const old = d.simLineStatus(v1, { openedDay: O, today: '2026-12-31', und: { price: 120 }, opt: { price: 30 } });
  assert.equal(old.target, null); assert.deepEqual(J_(old.toTarget), { stock: null, option: null });
  assert.equal(d.simLineWords(v1, old, false), 'Line holds · day 3 of 21 · stock 26.3% above its line, option 500% above its line');
  assert.equal(d.simPartWords(0.25), 'a quarter'); assert.equal(d.simPartWords(0.5), 'half'); assert.equal(d.simPartWords(0.4), '40%');
});

// ── part sales (desk_030, owner 2026-12-25) ──
test('simPartQty: a quarter in whole shares or contracts, at least one and never all; fewer than two cannot be split', () => {
  const d = load();
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8, 100].map(q => d.simPartQty(q, 0.25)), [null, 1, 1, 1, 1, 2, 2, 2, 25]);
  assert.deepEqual([2, 3, 5].map(q => d.simPartQty(q, 0.5)), [1, 2, 3]);   // half, rounded to a whole one
  assert.equal(d.simPartQty(2, 1), 1);            // "all of it" is not a part: one is left
  assert.equal(d.simPartQty(2.5, 0.25), null);    // only whole quantities are split
  assert.equal(d.simPartQty(8, 0), null);
});

test('simLineWords: once a part is sold the target stops asking for the first quarter and says how many are sold', () => {
  const d = load();
  const O = '2026-12-28', line = d.simLineFor(10, 100, O);
  const st = d.simLineStatus(line, { openedDay: O, today: '2026-12-31', und: { price: 108 }, opt: { price: 18 }, seenT: { which: 'tstock', on: '2026-12-30', at: 110 } });
  assert.match(d.simLineWords(line, st, false), /^Target reached Dec 30: the stock reached its \$110\.00 target\. Sell a quarter, then more or hold by your own call · the rest: line holds · day 3 of 21 · /);
  assert.match(d.simLineWords(line, st, false, 2), /^Target reached Dec 30: the stock reached its \$110\.00 target\. 2 sold so far; sell more or hold by your own call · the rest: line holds · day 3 of 21 · /);
  // with no target reached, parts sold change nothing in the sentence
  const calm = d.simLineStatus(line, { openedDay: O, today: '2026-12-31', und: { price: 104 }, opt: { price: 12 } });
  assert.equal(d.simLineWords(line, calm, false, 2), d.simLineWords(line, calm, false));
});

test('simLineSales (ruling S): the latest day a bought call on each underlying was sold at its line, and nothing else', () => {
  const d = load();
  const row = (under, closedDay, state, o = {}) => ({ kind: 'option', right: 'C', side: 'buy', under, closedDay, state, ...o });
  assert.deepEqual(J_(d.simLineSales([
    row('SPY', '2026-12-01', 'line'), row('SPY', '2026-12-10', 'line'), row('SPY', '2026-12-18', 'holds'),   /* the later line sale; a sale above the line is not one */
    row('QQQ', '2026-12-04', 'clock'), row('QQQ', '2026-12-11', 'line', { which: 'floor' }), row('SPY', '2026-12-09', 'line', { which: 'option' }),   /* out on the clock, or the rest back at its cost (v28, state 'line' with a floor hit): not a sale at the line */
    row('AMD', '2026-12-08', 'line'),
    row('IWM', '2026-12-09', 'line', { right: 'P' }), row('DIA', '2026-12-09', 'line', { side: 'sell' }), row('XLK', '2026-12-09', 'line', { kind: 'stock' }),
    row('GLD', 'Dec 9', 'line'), row('TLT', '2026-12-09', null), null,
  ])), { SPY: '2026-12-10', AMD: '2026-12-08' });
  assert.deepEqual(J_(d.simLineSales([])), {}); assert.deepEqual(J_(d.simLineSales(null)), {});
});
test('simLineStatus: once a part is sold at the target, the rest is sold if the option falls back to the price paid (rules v28)', () => {
  const d = load();
  const O = '2026-12-28', line = d.simLineFor(10, 100, O);   // lines 5.00 and 95.00; targets 20.00 and 110.00; floor of the rest 10.00
  assert.equal(line.f, 10);
  const bars = rows => ({ t: rows.map(r => r[0]), o: rows.map(r => r[1]), h: rows.map(r => r[2]), l: rows.map(r => r[3]), c: rows.map(r => r[4]) });
  const und = bars([[O, 100, 101, 99, 100], ['2026-12-29', 101, 105, 100, 104], ['2026-12-30', 105, 110.5, 104, 108]]);   // target reached Dec 30
  const st = (today, opt, more, u = { price: 108, series: und }) => d.simLineStatus(line, Object.assign({ openedDay: O, today, und: u, opt }, more));
  const P = { partDay: '2026-12-30' };
  // a part sold, the option still well above its cost: the floor applies and holds, and the sentence names it in place of the option's line
  const holds = st('2026-12-31', { price: 18 }, P);
  assert.deepEqual(J_(holds.floor), { at: 10, from: '2026-12-30', room: 80 }); assert.equal(holds.hit, null); assert.equal(holds.state, 'holds');
  assert.equal(d.simLineWords(line, holds, false, 1),
    'Target reached Dec 30: the stock reached its $110.00 target. 1 sold so far; sell more or hold by your own call · the rest: line holds · day 3 of 21 · stock 13.7% above its line, sold if the option falls back to the $10.00 paid (now 80% above)');
  // no part sold yet: no floor, whatever the option does above its line
  const none = st('2026-12-31', { price: 9 });
  assert.equal(none.floor, null); assert.equal(none.hit, null);
  assert.match(d.simLineWords(line, none, false), /option 80% above its line$/);
  // target not reached: a part sold early draws no floor
  const early = d.simLineStatus(line, { openedDay: O, today: '2026-12-31', und: { price: 104 }, opt: { price: 9 }, partDay: '2026-12-29' });
  assert.equal(early.target, null); assert.equal(early.floor, null); assert.equal(early.hit, null);
  // a part sold BEFORE the target was reached: the floor counts from the target's day
  assert.equal(st('2026-12-31', { price: 18 }, { partDay: '2026-12-29' }).floor.from, '2026-12-30');
  // the option trades back at its cost on a later session, then recovers: crossed, and it stays crossed
  const opt = bars([[O, 10, 11, 9, 10], ['2026-12-29', 11, 14, 8, 13], ['2026-12-30', 14, 21, 9, 19], ['2026-12-31', 15, 16, 12, 13], ['2027-01-04', 12, 12.5, 9.5, 11]]);
  const back = st('2027-01-05', { price: 11, series: opt }, P);
  assert.deepEqual(J_(back.hit), { which: 'floor', on: '2027-01-04', at: 10 }); assert.equal(back.state, 'line');
  assert.deepEqual(J_(back.target), { which: 'tstock', on: '2026-12-30', at: 110 });
  assert.match(d.simLineWords(line, back, false, 1), /^Back to cost Jan 4: the option fell back to the \$10\.00 paid: sell the rest · the target was reached Dec 30$/);
  // the lows of Dec 29 and of the part's own day (8 and 9, before the sale as likely as after) were not read; without a part nothing is crossed
  assert.equal(st('2027-01-05', { price: 11, series: opt }).hit, null);
  // a session that OPENS under the cost: sold at that open
  const gap = st('2027-01-05', { price: 9.2, series: bars([[O, 10, 11, 9, 10], ['2026-12-30', 14, 21, 13, 19], ['2026-12-31', 9.4, 9.6, 9, 9.2]]) }, P);
  assert.deepEqual(J_(gap.hit), { which: 'floor', on: '2026-12-31', at: 9.4 });
  // now by the price, and kept once this device saw it
  assert.deepEqual(J_(st('2026-12-31', { price: 9.9 }, P).hit), { which: 'floor', on: '2026-12-31', at: 9.9 });
  const seen = st('2027-01-05', { price: 15 }, Object.assign({ seenF: { on: '2026-12-31', at: 9.9 } }, P));
  assert.deepEqual(J_(seen.hit), { which: 'floor', on: '2026-12-31', at: 9.9 });
  assert.equal(st('2027-01-05', { price: 15 }, { seenF: { on: '2026-12-31', at: 9.9 } }).hit, null);   // a seen fall back with no part sold is not a crossing
  assert.equal(st('2027-01-05', { price: 15 }, Object.assign({ seenF: { on: '2026-12-29', at: 9.9 } }, P)).hit, null);   // nor one from before the floor applied
  assert.equal(st('2027-01-05', { price: 15 }, Object.assign({ seen: { which: 'floor', on: '2026-12-31', at: 9.9 } }, P)).hit, null);   // and `seen` holds line crossings only
  // it is kept APART from the line: a seen option crossing stands beside it, and still stands when the floor does not apply
  const two = st('2027-01-05', { price: 15 }, Object.assign({ seen: { which: 'option', on: '2026-12-31', at: 4 }, seenF: { on: '2026-12-31', at: 4 } }, P));
  assert.deepEqual(J_(two.hits.map(h => h.which)), ['floor', 'option']);
  assert.deepEqual(J_(st('2027-01-05', { price: 15 }, { seen: { which: 'option', on: '2026-12-31', at: 4 }, seenF: { on: '2026-12-31', at: 4 } }).hit), { which: 'option', on: '2026-12-31', at: 4 });
  // the stock's line on the same day comes first; the option's own line lies under the floor and comes after it
  const both = st('2027-01-05', { price: 4 }, P, { price: 94, series: und });
  assert.deepEqual(J_(both.hits.map(h => h.which)), ['stock', 'floor', 'option']); assert.equal(both.hit.which, 'stock');
  // a CLOSED rest: its exit price at or under the cost reads as the floor
  const closed = st('2027-01-04', { price: 9.9 }, Object.assign({ closed: true }, P));
  assert.equal(closed.hit.which, 'floor');
  assert.match(d.simLineWords(line, closed, true), /^Closed on day \d+ of 21, after the rest fell back to its cost Jan 4 \(the option fell back to the \$10\.00 paid\) · its target was reached Dec 30 \(the stock reached its \$110\.00 target\)$/);
  // a trade opened before v28 (a v 2 line) carries no floor
  const v2 = Object.assign({}, line, { v: 2 }); delete v2.f;
  const old = d.simLineStatus(v2, { openedDay: O, today: '2026-12-31', und: { price: 108, series: und }, opt: { price: 9 }, partDay: '2026-12-30' });
  assert.equal(old.floor, null); assert.equal(old.hit, null);
});

// ── held positions against the account limits (owner 2026-12-25: "alerts and red boxes around the position"; rules v30) ──
// Every position here is invented: no real holding enters a fixture.
const ACCT = (positions, nav = 100000, key = '1') => ({ key, label: 'Acct ' + key, nav, positions });
const POS = (sym, qty, mkt, unrl, dayPct = null) => ({ sym, qty, mkt, dayPct, unrl });

test('simRealRows: every account\'s positions with their cost (value less the unrealized result); unreadable rows are left out', () => {
  const d = load();
  const rows = J_(d.simRealRows([ACCT([POS('ZZQA', 100, 9300, -700, -1.2), POS('SPY   270115C00700000', 2, 1900, 1000), POS('!!', 5, 10, 1), POS('ZZQB', 0, 0, 0)]),
    ACCT([POS('ZZQA', -10, -500, 50)], 50000, '2'), null, { key: '3' }]));
  assert.deepEqual(rows.map(r => [r.id, r.kind, r.under, r.qty, r.mult, r.mkt, r.basis, r.dayPct]), [
    ['real:1:ZZQA', 'stock', 'ZZQA', 100, 1, 9300, 10000, -1.2],
    ['real:1:SPY270115C00700000', 'option', 'SPY', 2, 100, 1900, 900, null],
    ['real:2:ZZQA', 'stock', 'ZZQA', -10, 1, -500, -550, null]]);
  assert.equal(d.simRealRows([ACCT([{ sym: 'ZZQA', qty: 1, mkt: null, unrl: null }])])[0].basis, null, 'no value, no cost: never a made-up 0');
  assert.deepEqual(J_(d.simRealRows(null)), []);
});

test('simRealNow: the price read moves the value and the result; with none the snapshot stands and says so', () => {
  const d = load();
  const [st, op, sh] = d.simRealRows([ACCT([POS('ZZQA', 100, 9300, -700), POS('SPY270115C00700000', 2, 1900, 1000), POS('ZZQS', -10, -500, 50)])]);
  assert.deepEqual(J_(d.simRealNow(st, { price: 94, prev: 95 })), { live: true, price: 94, value: 9400, pnl: -600, pct: -6, day: -100, dayPct: (94 / 95 - 1) * 100 });
  assert.deepEqual(J_(d.simRealNow(st, null)), { live: false, price: null, value: 9300, pnl: -700, pct: -7, day: null, dayPct: null });
  assert.deepEqual(J_(d.simRealNow(st, { err: 'no price' })), J_(d.simRealNow(st, null)), 'a failed read is the snapshot, never a 0');
  const o = d.simRealNow(op, { price: 4.5, prev: 9 });
  assert.equal(o.value, 900); assert.equal(o.pnl, 0); assert.equal(o.pct, 0);   /* 2 contracts × 100 × 4.50 against 900 paid */
  const s = d.simRealNow(sh, { price: 60, prev: 50 });
  assert.equal(s.value, -600); assert.equal(s.pnl, -50); assert.ok(Math.abs(s.pct - (-50 / 550 * 100)) < 1e-6);   /* a short loses as the price rises */
  assert.ok(s.dayPct < 0, 'and its day is a loss on an up day');
});

test('simRealNav: the snapshots\' value moved by what the priced positions moved; null with no value at all', () => {
  const d = load();
  const accts = [ACCT([POS('ZZQA', 100, 9300, -700)]), ACCT([POS('ZZQB', 10, 1000, 0)], 50000, '2')];
  const rows = d.simRealRows(accts);
  const nows = [{ row: rows[0], now: d.simRealNow(rows[0], { price: 90 }) }, { row: rows[1], now: d.simRealNow(rows[1], null) }];
  assert.equal(d.simRealNav(accts, nows), 150000 - 300);
  assert.equal(d.simRealNav([{ key: '1', positions: [] }], []), null);
});

test('simLimitCheck: a stock against its 5% stop and its 5% size; the index fund against 7% and 30%', () => {
  const d = load();
  const ck = (pos, q, nav = 100000) => { const [r] = d.simRealRows([ACCT([pos], nav)]); return J_(d.simLimitCheck(r, d.simRealNow(r, q), nav)); };
  const states = c => c.lines.map(l => l.k + ':' + l.state);
  /* 100 shares bought at 100 */
  let c = ck(POS('ZZQA', 100, 9600, -400));                       /* down 4.0%: 1.0 point above the stop */
  assert.equal(c.group, 'stock'); assert.equal(c.state, 'over'); assert.deepEqual(states(c), ['exit:near', 'size:over']);   /* 9.6% of the account */
  assert.equal(c.lines[0].text, 'Near its stop: 1.0 points above the 5% stop');
  assert.equal(c.lines[1].text, '9.6% of the account: over the 5% a position');
  c = ck(POS('ZZQA', 100, 9600, -400), null, 1000000);
  assert.equal(c.state, 'near'); assert.deepEqual(states(c), ['exit:near']);
  c = ck(POS('ZZQA', 100, 9600, -400), { price: 95 }, 1000000);    /* the price read: exactly 5.0% under cost is the stop */
  assert.equal(c.state, 'stop'); assert.equal(c.lines[0].text, 'Past its 5% stop: down 5.0% from cost: sell');
  c = ck(POS('ZZQA', 100, 9600, -400), { price: 92.9 }, 1000000);
  assert.equal(c.lines[0].text, 'Past its 5% stop: down 7.1% from cost, past the 7% you accept at most: sell');
  c = ck(POS('ZZQA', 100, 9600, -400), { price: 97.1 }, 1000000);  /* 2.1 points above: holds */
  assert.equal(c.state, 'holds'); assert.equal(c.lines[0].text, 'Holds: 2.1 points above its 5% stop');
  /* the index fund: 7% under cost, 30% of the account */
  c = ck(POS('SPY', 100, 9400, -600), null, 1000000);
  assert.equal(c.group, 'index'); assert.equal(c.state, 'near'); assert.equal(c.lines[0].text, 'Near its stop: 1.0 points above the 7% stop');
  c = ck(POS('VOO', 100, 9300, -700), null, 20000);
  assert.deepEqual(states(c), ['exit:stop', 'size:over']); assert.equal(c.lines[1].text, '47% of the account: over the 30% index limit');
  assert.equal(c.lines[0].text, 'Past its 7% stop: down 7.0% from cost: sell');
  c = ck(POS('IVV', 100, 9600, -400), null, 40000);
  assert.equal(c.state, 'holds'); assert.deepEqual(states(c), ['exit:holds']);   /* 3.0 points above the stop; 24% is inside 30% */
  /* a short, and a row with no cost */
  c = ck(POS('ZZQS', -10, -500, 50), null, 1000000);
  assert.equal(c.state, 'outside'); assert.deepEqual(states(c), ['exit:holds', 'outside:outside']);
  c = ck({ sym: 'ZZQN', qty: 5, mkt: 500, unrl: null }, null, 1000000);
  assert.equal(c.state, 'unread'); assert.equal(c.lines[0].text, 'Its exit is not read: the snapshot gives no cost for it');
});

test('simLimitCheck: a call against its line, its target and its stake; a put, a short call and a call on a single stock are outside the rules', () => {
  const d = load();
  const ck = (pos, q, nav = 1000000) => { const [r] = d.simRealRows([ACCT([pos], nav)]); return J_(d.simLimitCheck(r, d.simRealNow(r, q), nav)); };
  const states = c => c.lines.map(l => l.k + ':' + l.state);
  const SPYC = 'SPY   270115C00700000';   /* IBKR's padded form; 1 contract bought at 10.00 = 1,000 */
  let c = ck(POS(SPYC, 1, 1000, 0), { price: 5 });
  assert.equal(c.group, 'option'); assert.equal(c.state, 'stop'); assert.equal(c.lines[0].text, 'At its line: the option is down 50% from cost, the line is 50%: sell');
  c = ck(POS(SPYC, 1, 1000, 0), { price: 5.9 });
  assert.equal(c.state, 'near'); assert.equal(c.lines[0].text, 'Near its line: down 41% from cost, 9 points above the 50% line');
  c = ck(POS(SPYC, 1, 1000, 0), { price: 6.1 });
  assert.equal(c.state, 'holds');
  c = ck(POS(SPYC, 1, 1000, 0), { price: 20 });
  assert.equal(c.state, 'target'); assert.equal(c.lines[0].text, 'Target reached: the option is up 100% from cost: sell a quarter, then more or hold by your own call');
  c = ck(POS(SPYC, 1, 1000, 0), { price: 19.9 });
  assert.equal(c.state, 'holds');
  c = ck(POS(SPYC, 1, 1000, 0), { price: 9 }, 100000);     /* paid 1,000 of 100,000 = 1%: over the 0.5% a call, whatever it is worth now */
  assert.deepEqual(states(c), ['exit:holds', 'size:over']); assert.equal(c.lines[1].text, 'Stake 1% of the account: over the 0.5% a call');
  c = ck(POS(SPYC, 1, 1000, 0), { price: 9 }, 200000);
  assert.deepEqual(states(c), ['exit:holds'], 'exactly 0.5% is inside');
  c = ck(POS('QQQ270115P00500000', 1, 1000, 0), { price: 20 });
  assert.deepEqual(states(c), ['exit:holds', 'outside:outside'], 'a put has a line but no target');
  assert.equal(c.lines[1].text, 'A put: your options rules buy calls only');
  c = ck(POS(SPYC, -1, -1000, 0), { price: 12 });
  assert.equal(c.state, 'outside'); assert.deepEqual(states(c), ['outside:outside']); assert.equal(c.lines[0].text, 'A call sold short: your options rules buy calls only');
  c = ck(POS('ZZQA270115C00050000', 1, 1000, 0), { price: 9 });
  assert.equal(c.lines[1].text, 'A call on a single stock: your rules keep these as paper trades');
});

test('simLimitAccount: the ceiling, the number of single stocks, the index against its limit and the weather', () => {
  const d = load();
  const run = (positions, nav, light) => {
    const accts = [ACCT(positions, nav)], rows = d.simRealRows(accts);
    const checked = rows.map(row => { const now = d.simRealNow(row, null); return { row, now, check: d.simLimitCheck(row, now, nav) }; });
    return J_(d.simLimitAccount(checked, nav, light));
  };
  const four = [POS('ZZQA', 100, 10000, 0), POS('ZZQB', 100, 10000, 0), POS('ZZQC', 100, 10000, 0), POS('ZZQD', 100, 10000, -600), POS('SPY', 10, 11000, 0), POS('SPY270115C00700000', 1, 500, 0)];
  let a = run(four, 100000, { state: 'ordinary' });
  assert.equal(a.invested, 51.5); assert.equal(a.nStocks, 4); assert.equal(a.index, 11);
  assert.deepEqual(a.lines.map(l => [l.k, l.state, l.text]), [
    ['cap', 'over', 'Invested 52%: over your 50% ceiling'],
    ['stocks', 'over', '4 single stocks: your limit is 3'],
    ['index', 'holds', 'Index 11%, limit 30% · ordinary weather: today\'s size 15%']]);
  assert.deepEqual(a.counts, { stop: 1, over: 3, near: 0, target: 0, outside: 0, holds: 2, unread: 0 });
  a = run(four.slice(0, 3).concat([POS('SPY', 10, 11000, 0), POS('SPY270115C00700000', 1, 500, 0)]), 100000, { state: 'greed' });
  assert.deepEqual(a.lines.map(l => [l.k, l.state, l.text]), [
    ['cap', 'holds', 'Invested 42%, ceiling 50%'],
    ['stocks', 'holds', '3 single stocks, limit 3'],
    ['index', 'holds', 'Index 11%, limit 30% · greed weather: add nothing new'],
    ['calls', 'holds', 'Greed weather: no new call']]);
  a = run([POS('VOO', 10, 31000, 0)], 100000, { state: 'fear' });
  assert.deepEqual(a.lines.map(l => [l.k, l.state, l.text]), [
    ['cap', 'holds', 'Invested 31%, ceiling 50%'], ['stocks', 'holds', '0 single stocks, limit 3'],
    ['index', 'over', 'Index 31%: over the 30% limit · fear weather: up to the full 30%, in parts']]);
  a = run([POS('ZZQA', 100, 10000, 0)], 100000, null);
  assert.equal(a.lines[2].text, 'Index 0%, limit 30% · no weather read');
  assert.equal(a.lines[1].text, '1 single stock, limit 3');
  a = run([POS('ZZQA', 100, 10000, 0)], null, null);
  assert.deepEqual(a.lines.map(l => [l.k, l.state]), [['cap', 'unread'], ['stocks', 'holds']], 'no account value: the shares are not read, never made up');
  /* a short counts by its size toward the ceiling, and is no single-stock position */
  a = run([POS('ZZQS', -100, -30000, 0), POS('ZZQA', 100, 30000, 0)], 100000, null);
  assert.equal(a.invested, 60); assert.equal(a.nStocks, 1);
});

test('simRealNow: an option quoted at 0 has lost all it cost; a stock at 0 is no price (Codex P2, PR #432)', () => {
  const d = load();
  const [op, st] = d.simRealRows([ACCT([POS('SPY270115C00700000', 1, 1000, 0), POS('ZZQA', 100, 9300, -700)])]);
  const o = d.simRealNow(op, { price: 0, prev: 2 });
  assert.equal(o.live, true); assert.equal(o.value, 0); assert.equal(o.pnl, -1000); assert.equal(o.pct, -100);
  assert.equal(d.simLimitCheck(op, o, 1000000).lines[0].text, 'At its line: the option is down 100% from cost, the line is 50%: sell');
  assert.deepEqual(J_(d.simRealNow(st, { price: 0 })), J_(d.simRealNow(st, null)));
  assert.equal(d.simRealNow(op, { price: -1 }).live, false);
});

test('simLimitCheck: a short is left by buying it back, and stands inside its stop (Codex P2, PR #432)', () => {
  const d = load();
  const ck = (q) => { const [r] = d.simRealRows([ACCT([POS('ZZQS', -100, -10000, 0)], 1000000)]); return J_(d.simLimitCheck(r, d.simRealNow(r, q), 1000000)); };
  assert.equal(ck({ price: 106 }).lines[0].text, 'Past its 5% stop: down 6.0% from cost: buy it back');
  assert.equal(ck({ price: 107.5 }).lines[0].text, 'Past its 5% stop: down 7.5% from cost, past the 7% you accept at most: buy it back');
  assert.equal(ck({ price: 104 }).lines[0].text, 'Near its stop: 1.0 points inside the 5% stop');
  assert.equal(ck({ price: 100 }).lines[0].text, 'Holds: 5.0 points inside its 5% stop');
  assert.equal(ck({ price: 106 }).state, 'stop');
});

test('simRealAgg: the same holding in two accounts is one position against its size; every index fund is the index (Codex P2, PR #432)', () => {
  const d = load();
  const accts = [ACCT([POS('ZZQA', 80, 8000, 0), POS('SPY', 10, 20000, 0), POS('SPY270115C00700000', 1, 700, 0), POS('ZZQB', 10, 4000, 0)], 100000, '1'),
    ACCT([POS('ZZQA', 80, 8000, -400), POS('VOO', 10, 44000, 0), POS('SPY   270115C00700000', 1, 600, 0), POS('ZZQA', -5, -500, 0)], 100000, '2')];
  const nows = d.simRealRows(accts).map(row => ({ row, now: d.simRealNow(row, null) })), nav = d.simRealNav(accts, nows), agg = d.simRealAgg(nows);
  assert.equal(nav, 200000);
  const by = i => J_(agg.get(nows[i].row));
  assert.deepEqual(by(0), { value: 16000, basis: 16400, n: 2 });   /* the long rows of both accounts; the short is its own */
  assert.deepEqual(by(4), by(0));
  assert.deepEqual(by(7), { value: 500, basis: 500, n: 1 }, 'the short of the same stock is not summed with the long');
  assert.deepEqual(by(1), { value: 64000, basis: 64000, n: 2 });
  assert.deepEqual(by(2), { value: 1300, basis: 1300, n: 2 });
  assert.deepEqual(by(3), { value: 4000, basis: 4000, n: 1 });
  const line = (i) => { const x = nows[i]; return J_(d.simLimitCheck(x.row, x.now, nav, d.LAYERS_RULES, agg.get(x.row))).lines.filter(l => l.k === 'size').map(l => l.text); };
  /* each ZZQA row alone is 4% and inside 5%; together they are 8% */
  assert.deepEqual(J_(d.simLimitCheck(nows[0].row, nows[0].now, nav)).lines.filter(l => l.k === 'size'), []);
  assert.deepEqual(line(0), ['8% of the account across 2 accounts: over the 5% a position']);
  assert.deepEqual(line(1), ['The index funds together are 32% of the account: over the 30% index limit']);   /* 10% + 22% */
  assert.deepEqual(line(5), ['The index funds together are 32% of the account: over the 30% index limit']);
  assert.deepEqual(line(2), ['Stake 0.7% of the account across 2 accounts: over the 0.5% a call']);   /* 700 + 600 of 200,000 */
  assert.deepEqual(line(4), line(0), 'both rows of the holding say it');
  assert.deepEqual(line(3), [], 'a holding in one account reads as before');
});

test('simLimitAccount: a stock held in two accounts is counted once (Codex P2, PR #432)', () => {
  const d = load();
  const accts = [ACCT([POS('ZZQA', 10, 1000, 0), POS('ZZQB', 10, 1000, 0)], 100000, '1'), ACCT([POS('ZZQA', 10, 1000, 0), POS('ZZQB', 10, 1000, 0), POS('ZZQB', -5, -500, 0)], 100000, '2')];
  const rows = d.simRealRows(accts), checked = rows.map(row => { const now = d.simRealNow(row, null); return { row, now, check: d.simLimitCheck(row, now, 200000) }; });
  const a = J_(d.simLimitAccount(checked, 200000, null));
  assert.equal(a.nStocks, 2);
  assert.deepEqual(a.lines[1], { k: 'stocks', state: 'holds', text: '2 single stocks, limit 3' });
  assert.equal(a.invested, 2.25, 'the ceiling still counts every row');
});

// ── findings of the 2026-12-29 review ──
test('Today is the session the price belongs to: a trade opened in it counts from its entry over a weekend and before the bell', () => {
  const d = load();
  const day = (iso) => d.simPriceDay(new Date(iso));
  assert.equal(day('2026-12-11T18:00:00Z'), '2026-12-11', 'Friday, open');
  assert.equal(day('2026-12-12T18:00:00Z'), '2026-12-11', 'Saturday');
  assert.equal(day('2026-12-14T14:29:00Z'), '2026-12-11', 'Monday 9:29 ET');
  assert.equal(day('2026-12-14T14:30:00Z'), '2026-12-14', 'Monday 9:30 ET');
  assert.equal(day('2026-12-15T02:00:00Z'), '2026-12-14', 'Monday evening');
  assert.equal(day('2026-12-28T10:00:00Z'), '2026-12-24', 'over a holiday');
  const q = { price: 106, prev: 100, series: null }, tr = { side: 'buy', qty: 100, mult: 1, entry: 105, openedDay: '2026-12-11' };
  assert.equal(d.simTradeNumbers(tr, q, '2026-12-12', '2026-12-11').periods.day.pnl, 100, 'bought Friday at 105, last 106: not the move from Thursday');
  assert.equal(d.simTradeNumbers({ ...tr, openedDay: '2026-12-10' }, q, '2026-12-12', '2026-12-11').periods.day.pnl, 600, 'an older trade shows the last session');
  assert.equal(d.simTradeNumbers(tr, { ...q, price: 107, prev: 106 }, '2026-12-14', '2026-12-14').periods.day.pnl, 100, 'the next session counts from its previous close');
  const shut = { ...tr, closedDay: '2026-12-10', exit: 106, openedDay: '2026-12-09' };
  assert.equal(d.simTradeNumbers(shut, q, '2026-12-12', '2026-12-11').periods.day, null, 'closed before that session: no part in it');
});
test('a share class is one symbol however it is written, and an option keeps its own', () => {
  const d = load();
  assert.deepEqual(['BRK B', 'brk b', ' BF  B ', 'BRK.B', 'BRK-B'].map((x) => d.simParseSym(x).sym), ['BRK.B', 'BRK.B', 'BF.B', 'BRK.B', 'BRK-B']);
  assert.equal(d.simParseSym('SPY   261218C00600000').sym, 'SPY261218C00600000');
  assert.equal(d.simParseSym('AAPL').sym, 'AAPL');
  assert.equal(d.deskClassShare(null), null);
  const acct = { accounts: [{ account_key: 1, nav: 1, day_pnl: 0, total_unrl: 0, cash: 0, as_of: '2026-12-11', positions: [{ sym: 'ZZZ B', qty: 1, mkt: 1 }, { sym: 'SPY   261218C00600000', qty: 1, mkt: 1 }] }], equity: [] };
  assert.deepEqual(Array.from(d.mapDashboardPayload(acct).accounts[0].positions, (p) => p.sym), ['ZZZ.B', 'SPY   261218C00600000']);
});

/* ── stock splits and expired options (owner 2026-12-29) ── */
const TR = (o) => ({ id: '1', side: 'buy', qty: 100, mult: 1, entry: 200, note: '', openedAt: '2026-11-02T15:00:00Z', snap: null, closedAt: null, exit: null, exitSnap: null, partOf: null, ...o });
const S41 = [{ t: '2026-11-10', n: 4, d: 1 }];
const NOW = new Date('2026-11-16T15:00:00Z');   /* a Monday, the session open */

test('a 4-for-1 split: four times the shares at a quarter of the price, the same cost and an unchanged result', () => {
  const d = load(), raw = TR({ sym: 'ZZQA', snap: { asOf: '2026-10-30', px: 196, buy: 61 } });
  const t = d.simTradeNow(raw, { splits: S41 }, NOW);
  assert.equal(t.qty, 400); assert.equal(t.entry, 50); assert.equal(t.fac, 4); assert.equal(t.after, 1);
  assert.equal(t.snap.px, 49); assert.equal(t.snap.buy, 61);
  assert.equal(raw.qty, 100, 'the stored row is not touched');
  const n = d.simTradeNumbers({ ...t, openedDay: '2026-11-02' }, { price: 55, prev: 54 }, '2026-11-16');
  assert.equal(n.cost, 20000); assert.equal(n.pnl, 2000); assert.ok(Math.abs(n.pct - 10) < 1e-9);
});

test('a split counts from its opening bell, never before the trade was opened, and a reverse one the other way', () => {
  const d = load(), at = (iso, o) => d.simTradeNow(TR({ sym: 'ZZQA', ...o }), { splits: S41 }, new Date(iso));
  assert.equal(at('2026-11-10T14:00:00Z').qty, 100, '9:00 in New York on the day: the price is still the old share');
  assert.equal(at('2026-11-10T14:31:00Z').qty, 400);
  assert.equal(at('2026-11-16T15:00:00Z', { openedAt: '2026-11-10T15:00:00Z' }).qty, 100, 'bought after it took effect');
  const r = d.simTradeNow(TR({ sym: 'ZZQA' }), { splits: [{ t: '2026-11-10', n: 1, d: 8 }] }, NOW);
  assert.equal(r.qty, 12.5); assert.equal(r.entry, 1600);
  const raw = TR({ sym: 'ZZQA' });
  for (const u of [undefined, {}, { splits: null }, { splits: [] }, { splits: [{ t: 'x', n: 4, d: 1 }, { t: '2026-11-10', n: 0, d: 1 }] }]) assert.equal(d.simTradeNow(raw, u, NOW), raw, 'no split read: the row as it is');
});

test('a closed trade keeps the shares it was closed with; the feed is brought back into them', () => {
  const d = load();
  const before = d.simTradeNow(TR({ sym: 'ZZQA', closedAt: '2026-11-06T15:00:00Z', exit: 220 }), { splits: S41 }, NOW);
  assert.equal(before.qty, 100); assert.equal(before.exit, 220); assert.equal(before.after, 4);
  const q = d.simQuoteIn({ price: 55, prev: 54, series: { t: ['2026-10-30'], c: [49] } }, before.after);
  assert.equal(q.price, 220); assert.equal(q.series.c[0], 196);
  const later = d.simTradeNow(TR({ sym: 'ZZQA', closedAt: '2026-11-12T15:00:00Z', exit: 240 }), { splits: S41 }, NOW);   /* stored in the units it was opened in */
  assert.equal(later.qty, 400); assert.equal(later.exit, 60); assert.equal(later.after, 1);
});

test('an option follows a whole split into its new contract, its line too; any other split leaves it unpriced', () => {
  const d = load(), raw = TR({ sym: 'ZZQA270115C00200000', qty: 2, mult: 100, entry: 12, snap: { line: { v: 3, o: 6, u: 200, s: 190, last: '2026-12-02', n: 21, to: 24, ts: 220, part: 0.25, f: 12 } } });
  const t = d.simTradeNow(raw, { splits: S41 }, NOW);
  assert.equal(t.sym, 'ZZQA270115C00050000'); assert.equal(t.qty, 8); assert.equal(t.entry, 3);
  assert.deepEqual(J_(t.snap.line), { v: 3, o: 1.5, u: 50, s: 47.5, last: '2026-12-02', n: 21, to: 6, ts: 55, part: 0.25, f: 3 });
  const odd = d.simTradeNow(raw, { splits: [{ t: '2026-11-10', n: 3, d: 2 }] }, NOW);
  assert.equal(odd.sym, raw.sym); assert.equal(odd.qty, 2); assert.equal(odd.entry, 12); assert.equal(odd.fac, 1); assert.equal(odd.after, 1.5);
});

const UND = (c, o) => ({ series: { t: ['2026-11-12', '2026-11-13'], c: [1, c] }, seriesDay: '2026-11-16', splits: [], ...o });
test('an expired option is closed at what it was worth at the close of its last session', () => {
  const d = load(), opt = (sym, und, now = NOW) => d.simTradeNow(TR({ sym, qty: 2, mult: 100, entry: 10 }), und, now);
  const c = opt('SPY261113C00600000', UND(612.5));
  assert.equal(c.exit, 12.5); assert.equal(c.closedAt, '2026-11-13T21:00:00.000Z'); assert.deepEqual(J_(c.settled), { day: '2026-11-13', spot: 612.5, strike: 600 });
  assert.equal(opt('SPY261113P00600000', UND(590)).exit, 10);
  const w = opt('SPY261113C00650000', UND(612.5));
  assert.equal(w.exit, 0, 'worthless is 0, a value and not a missing one');
  const n = d.simTradeNumbers({ ...w, openedDay: '2026-11-02', closedDay: '2026-11-13' }, {}, '2026-11-16');
  assert.equal(n.pnl, -2000); assert.equal(n.pct, -100);
  const unread = d.simTradeNumbers({ ...w, exit: null, openedDay: '2026-11-02', closedDay: '2026-11-13' }, {}, '2026-11-16');
  assert.equal(unread.pnl, null, 'a missing exit is never read as 0');
  assert.equal(d.simCloseMoment('2026-07-17'), '2026-07-17T20:00:00.000Z', 'summer time');
});

test('an option is not settled before the day after its expiry, nor without the final close of that very day', () => {
  const d = load(), raw = TR({ sym: 'SPY261113C00600000', qty: 2, mult: 100, entry: 10 });
  assert.equal(d.simTradeNow(raw, UND(612.5, { seriesDay: '2026-11-13' }), new Date('2026-11-13T22:00:00Z')), raw, 'the expiry evening');
  assert.equal(d.simTradeNow(raw, UND(612.5, { seriesDay: '2026-11-13' }), NOW), raw, 'bars read during that session');
  assert.equal(d.simTradeNow(raw, { series: { t: ['2026-11-12'], c: [612] }, seriesDay: '2026-11-16', splits: [] }, NOW), raw, 'no bar of that day');
  assert.equal(d.simTradeNow(raw, undefined, NOW), raw);
  for (const splits of [undefined, null]) assert.equal(d.simTradeNow(raw, UND(153.125, { splits }), NOW), raw, 'splits not read: the close may be in other shares');
  const own = { ...raw, closedAt: '2026-11-12T15:00:00Z', exit: 11 };
  assert.equal(d.simTradeNow(own, UND(612.5), NOW), own, 'closed by hand stays as closed');
});

test('expiry and splits together: the strike and the close are read in the same shares, whichever side of the expiry the split fell', () => {
  const d = load(), raw = TR({ sym: 'ZZQA261113C00200000', qty: 1, mult: 100, entry: 10 });
  /* 4-for-1 before the expiry: the feed closes at 55, the strike is 50 */
  const a = d.simTradeNow(raw, UND(55, { splits: S41 }), NOW);
  assert.equal(a.qty, 4); assert.equal(a.exit, 5); assert.equal((a.exit - a.entry) * a.qty * 100, 1000);
  /* after it: the feed now says 55 for a day that closed at 220 */
  const b = d.simTradeNow(raw, UND(55, { splits: [{ t: '2026-11-16', n: 4, d: 1 }] }), NOW);
  assert.equal(b.qty, 1); assert.equal(b.exit, 20);
  /* 3-for-2 before it: the contract is unchanged and stands for 150 new shares */
  const c = d.simTradeNow(raw, UND(144, { splits: [{ t: '2026-11-10', n: 3, d: 2 }] }), NOW);
  assert.equal(c.qty, 1); assert.equal(c.exit, 16);
});

test('a call that expired worthless reads as past its line, not as unchecked', () => {
  const d = load(), line = d.simLineFor(10, null, '2026-11-02');
  const st = d.simLineStatus(line, { openedDay: '2026-11-02', today: '2026-11-13', opt: { price: 0 }, und: {}, closed: true });
  assert.equal(st.state, 'line'); assert.equal(st.hit.which, 'option'); assert.equal(st.hit.at, 0);
});

test('an expiry is the end of its day: the lines are read on that day\'s own bar, which a sale by hand leaves out', () => {
  const d = load(), line = d.simLineFor(5, 600, '2026-11-02');   /* the stock line is 570 */
  const und = { series: { t: ['2026-11-12', '2026-11-13'], o: [601, 600], h: [602, 601], l: [599, 560], c: [600, 590] }, seriesDay: '2026-11-16' };
  const at = (o) => d.simLineStatus(line, { openedDay: '2026-11-02', today: '2026-11-13', opt: { price: 90 }, und, closed: true, ...o });
  const st = at({ settled: true });
  assert.equal(st.state, 'line'); assert.deepEqual([st.hit.which, st.hit.on, st.hit.at], ['stock', '2026-11-13', 570]);
  assert.equal(at({}).state, 'holds');
});
