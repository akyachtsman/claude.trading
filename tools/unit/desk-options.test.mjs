/* Unit tests for desk-options (supabase/functions/desk-options), the Strategies Chart's options-market readings, and
   for layersOptionsDecode / layersOptionsRead in scripts/layers.js, which read what it serves.

     node --test tools/unit/desk-options.test.mjs     (needs `npm ci --prefix tools` once)

   The function is loaded into a fresh `vm` context (lib.mjs `loadEdge`); `fetch` is a stub that records every call, so
   nothing reaches Yahoo or the live Supabase project. The chains are SYNTHETIC, shaped like Yahoo's `v7/finance/options`
   body (measured 2026-12-08: optionChain.result[0] = { underlyingSymbol, expirationDates, strikes, quote, options[0] =
   { expirationDate, calls[], puts[] } }, a contract = { strike, lastPrice, bid, ask, volume, openInterest,
   impliedVolatility, inTheMoney, ... }). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gunzipSync, gzipSync } from 'node:zlib';
import { loadEdge, loadData } from './lib.mjs';

const NAMES = ['targetSession', 'settleMs', 'isTradingDay', 'daysBetween', 'expiryDate', 'parseChain', 'pickExpiries', 'readings', 'rowFor', 'keptRead', 'isNoChain',
  'parseIndex', 'upTo', 'atmPair', 'rosterFrom', 'buildPayload', 'isIn', 'GEN', 'EXPIRY', 'UNUSUAL', 'EXTRA_SYMS', 'INDEXES', 'yahooTicker', 'unusualSums',
  'PLAN', 'pickPlanExpiry', 'planFrom', 'earnFrom'];
/* The function answers only with the desk PIN: its question to the database is answered here for every test ('right' is
   the PIN), so each test's own `fetch` sees only what the feed itself asks for. */
const pinAnswer = async (u, init) => (JSON.parse(init.body).pin === 'right' ? Response.json({ ok: true, id: 'u1' }) : Response.json({ ok: false }));
const edge = (opts = {}) => loadEdge('desk-options', NAMES, { ...opts, ...(opts.fetch ? { fetch: (u, init) => (String(u).endsWith('/rpc/desk_pin_who') ? pinAnswer(u, init) : opts.fetch(u, init)) } : {}) });
test('the feed is behind the desk PIN: none, a wrong one or a GET is refused, and nothing is read or swept', async () => {
  let n = 0;
  const e = edge({ env: { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k' }, fetch: async () => { n++; return Response.json([]); } });
  const ask = async (init) => (await e.handler(new Request('https://f/', init))).status;
  assert.equal(await ask({ method: 'POST', body: '{}' }), 401);
  assert.equal(await ask({ method: 'POST', body: 'junk' }), 401);
  assert.equal(await ask({ method: 'POST', body: '{"pin":"wrong"}' }), 401);
  assert.equal(await ask({ method: 'GET' }), 405);
  assert.equal(n, 0);
});
const page = () => loadData({ now: Date.parse('2026-12-09T02:00:00Z'), also: ['scripts/layers.js'] });
const J_ = (x) => JSON.parse(JSON.stringify(x));
const epoch = (iso) => Date.parse(iso + 'T00:00:00Z') / 1000;

/* A synthetic chain around `spot` for one expiry: strikes every 5, round numbers. `tweak(c, side, i)` edits a contract. */
function chain(expIso, spot, tweak = () => {}) {
  const calls = [], puts = [];
  for (let i = -6; i <= 6; i++) {
    const k = spot + i * 5;
    const r2 = (x) => Math.round(x * 100) / 100, r3 = (x) => Math.round(x * 1000) / 1000;
    const c = { contractSymbol: 'X', strike: k, lastPrice: r2(Math.max(0.05, 8 - i * 1.2)), bid: r2(Math.max(0.01, 7.9 - i * 1.2)), ask: r2(Math.max(0.03, 8.1 - i * 1.2)),
      volume: 100, openInterest: 1000, impliedVolatility: r3(0.30 + i * 0.005), inTheMoney: k < spot };
    const p = { contractSymbol: 'Y', strike: k, lastPrice: r2(Math.max(0.05, 8 + i * 1.2)), bid: r2(Math.max(0.01, 7.9 + i * 1.2)), ask: r2(Math.max(0.03, 8.1 + i * 1.2)),
      volume: 120, openInterest: 900, impliedVolatility: r3(0.34 - i * 0.004), inTheMoney: k > spot };
    tweak(c, 'C', i); tweak(p, 'P', i);
    calls.push(c); puts.push(p);
  }
  return { expirationDate: epoch(expIso), calls, puts };
}
function body(sym, spot, atIso, expiries, ch) {
  return { optionChain: { result: [{ underlyingSymbol: sym, expirationDates: expiries.map(epoch), strikes: [], hasMiniOptions: false,
    quote: { symbol: sym, regularMarketPrice: spot, regularMarketTime: Date.parse(atIso) / 1000 }, options: ch ? [ch] : [] }], error: null } };
}
const T = '2026-12-08';   // the session; its close is 21:00Z (EST)
const CLOSE = '2026-12-08T21:00:00Z';

test('"today" is the last session whose close has settled, and calendar days to an expiry are whole', () => {
  const e = edge();
  assert.equal(e.targetSession(new Date('2026-12-09T02:00:00Z')), '2026-12-08');    // Tue 21:00 EST
  assert.equal(e.targetSession(new Date('2026-12-08T21:14:00Z')), '2026-12-07');    // 16:14 EST
  assert.equal(e.targetSession(new Date('2026-12-26T15:00:00Z')), '2026-12-24');    // the day after Christmas, morning
  assert.equal(e.daysBetween('2026-12-08', '2026-12-19'), 11);
  assert.equal(e.expiryDate(epoch('2026-12-19')), '2026-12-19');
  assert.equal(e.yahooTicker('BRK.B'), 'BRK-B');
});

test('parseChain reads the spot, the quote\'s New York date, every expiry and the one chain; junk is null or empty', () => {
  const e = edge();
  const p = e.parseChain(body('AAA', 100, CLOSE, ['2026-12-11', '2026-12-19', '2027-01-15'], chain('2026-12-11', 100)), T);
  assert.equal(p.spot, 100);
  assert.equal(p.at, '2026-12-08');
  assert.equal(p.expiries.length, 3);
  assert.equal(p.chain.exp, '2026-12-11');
  assert.equal(p.chain.days, 3);
  assert.equal(p.chain.calls.length, 13);
  assert.deepEqual(J_(p.chain.puts[0]), { k: 70, last: 0.8, bid: 0.7, ask: 0.9, v: 120, oi: 900, iv: 0.364, itm: false });
  // a contract with no volume / OI fields, a junk IV and a string strike
  const odd = chain('2026-12-11', 100, (c) => { delete c.volume; delete c.openInterest; c.impliedVolatility = 1e-7; c.strike = String(c.strike); });
  const q = e.parseChain(body('AAA', 100, CLOSE, ['2026-12-11'], odd), T);
  assert.equal(q.chain.calls[0].v, 0);
  assert.equal(q.chain.calls[0].oi, 0);
  assert.ok(Number.isNaN(q.chain.calls[0].iv));
  assert.equal(q.chain.calls[0].k, 70);
  // no options at all: an empty list, a chain of nothing
  const none = e.parseChain(body('BBB', 50, CLOSE, [], null), T);
  assert.deepEqual(none.expiries, []);
  assert.equal(none.chain, null);
  // a quote stamped the NEXT morning (the chain rolled over): its date is not the session's
  assert.equal(e.parseChain(body('AAA', 100, '2026-12-09T14:35:00Z', ['2026-12-11'], chain('2026-12-11', 100)), T).at, '2026-12-09');
  assert.equal(e.parseChain({ optionChain: { result: [] } }, T), null);
  assert.equal(e.parseChain(null, T), null);
  assert.equal(e.parseChain('x', T), null);
});

test('pickExpiries adds the ~14-day and the ~30-day expiry, within 45 days, never the first again', () => {
  const e = edge();
  const ex = ['2026-12-09', '2026-12-11', '2026-12-14', '2026-12-16', '2026-12-18', '2026-12-24', '2026-12-31', '2027-01-08', '2027-01-15', '2027-02-19', '2027-06-18'].map(epoch);
  // from 2026-12-08: 12-24 is 16 days (nearest 14: 12-18 is 10, 12-24 is 16 → 12-24 wins on |d-14|? 10→4, 16→2: 12-24), 30 → 01-08 (31 days)
  assert.deepEqual(J_(e.pickExpiries(ex, epoch('2026-12-09'), T).map(e.expiryDate)), ['2026-12-24', '2027-01-08']);
  // a stock with only a monthly cycle: 12-18 (10 d) serves as near; the 01-15 (38 d) as month; 02-19 (73 d) is past the cap
  const m = ['2026-12-18', '2027-01-15', '2027-02-19'].map(epoch);
  assert.deepEqual(J_(e.pickExpiries(m, epoch('2026-12-18'), T).map(e.expiryDate)), ['2027-01-15']);
  // the first expiry is also the nearest to 14: not fetched twice
  assert.deepEqual(J_(e.pickExpiries(['2026-12-24', '2027-03-19'].map(epoch), epoch('2026-12-24'), T)), []);
  // an expiry on the session itself (0 days) or in the past is never chosen
  assert.deepEqual(J_(e.pickExpiries(['2026-12-08', '2026-12-04'].map(epoch), epoch('2026-12-08'), T)), []);
});

test('readings: volumes, premium, ATM IV on the ~14-day expiry, the month IV, skew, expected move and the unusual strikes', () => {
  const e = edge();
  const near = chain('2026-12-19', 100, (c, side, i) => {
    if (side === 'C' && i === 2) { c.volume = 4000; c.openInterest = 800; c.lastPrice = 2.5; c.bid = 2.3; c.ask = 2.6; }        // 110 call: $1.0M, at the ask side of mid
    if (side === 'P' && i === -1) { c.volume = 3000; c.openInterest = 100; c.lastPrice = 6.0; c.bid = 6.0; c.ask = 6.4; }         // 95 put: $1.8M, below the mid
    if (side === 'C' && i === -6) { c.volume = 9000; c.openInterest = 10; c.lastPrice = 31; }                                  // 70 call, deep ITM: stock replacement, left out
    if (side === 'P' && i === 6) { c.volume = 9000; c.openInterest = 10; c.lastPrice = 31; }                                   // 130 put, deep ITM: left out
    if (side === 'C' && i === 3) { c.volume = 600; c.openInterest = 100; c.lastPrice = 0.5; }                                  // 115 call: $30k, too small
    if (side === 'P' && i === -3) { c.volume = 2000; c.openInterest = 1500; c.lastPrice = 3; }                                  // 85 put: only 1.3× OI
  });
  const month = chain('2027-01-15', 100, (c) => { c.impliedVolatility = 0.40; });
  const first = chain('2026-12-11', 100);
  const r = e.readings([e.parseChain(body('AAA', 100, CLOSE, [], first), T).chain, e.parseChain(body('AAA', 100, CLOSE, [], near), T).chain,
    e.parseChain(body('AAA', 100, CLOSE, [], month), T).chain], 100);
  assert.equal(r.n, 13 * 2 * 3);
  assert.deepEqual(J_(r.exps), ['2026-12-11', '2026-12-19', '2027-01-15']);
  // volumes: 13 calls × 100 × 3 chains + the tweaks; puts likewise
  assert.equal(r.cv, 3900 - 100 * 4 + 4000 + 9000 + 600 + 100);
  assert.equal(r.pv, 3 * 13 * 120 - 120 * 3 + 3000 + 9000 + 2000);
  assert.equal(r.co, 3 * 13 * 1000 - 1000 * 4 + 800 + 10 + 100 + 1000);
  // ATM on the ~14-day chain (12-19, 11 days; 12-11 is 3 days, 01-15 is 38): the 100 call IV 0.30 and 100 put IV 0.34 → 0.32
  assert.equal(r.iv, 0.32);
  assert.equal(r.ivM, 0.4);
  // skew: the 95 put (IV 0.344) minus the 105 call (0.305) = 3.9 points
  assert.equal(r.skew, 3.9);
  // expected move: the 100 straddle's mids (8 + 8) over 100 = 16% to 12-19
  assert.equal(r.move, 16);
  assert.equal(r.moveExp, '2026-12-19');
  assert.equal(r.moveDays, 11);
  // unusual: the 95 put ($1.8M, below the mid) then the 110 call ($1.0M, at the ask); the deep ITM, the small and the 1.3× rows are out
  assert.deepEqual(J_(r.un), [
    { t: 'P', k: 95, e: '2026-12-19', d: 11, v: 3000, oi: 100, pm: 1_800_000, ask: false },
    { t: 'C', k: 110, e: '2026-12-19', d: 11, v: 4000, oi: 800, pm: 1_000_000, ask: true },
  ]);
  // premium traded sums every contract's volume × last × 100
  assert.ok(r.cp > 1_000_000 && r.pp > 1_800_000);
  // no spot: totals only
  const z = e.readings([e.parseChain(body('AAA', 100, CLOSE, [], first), T).chain], NaN);
  assert.equal(z.iv, null); assert.equal(z.move, null); assert.deepEqual(J_(z.un), []); assert.equal(z.cv, 1300);
  // the straddle is ONE strike (Codex P2, PR #391): calls at 95/105 and puts at 100/105 pair at 105, never a 95 call with a 100 put
  const legs = (ks, side) => ks.map((k) => ({ contractSymbol: side, strike: k, lastPrice: 4, bid: 3.9, ask: 4.1, volume: 10, openInterest: 10, impliedVolatility: side === 'C' ? 0.3 : 0.5, inTheMoney: false }));
  const odd = e.parseChain(body('AAA', 100, CLOSE, [], { expirationDate: epoch('2026-12-19'), calls: legs([95, 105], 'C'), puts: legs([100, 105], 'P') }), T).chain;
  assert.deepEqual(e.atmPair(odd, 100).c.k, 105);
  const o = e.readings([odd], 100);
  assert.equal(o.move, 8);          // (4 + 4) / 100 at the matched 105 strike, not 95 call + 100 put
  assert.equal(o.iv, 0.4);          // the ATM IV reads the same pair
  const none = e.parseChain(body('AAA', 100, CLOSE, [], { expirationDate: epoch('2026-12-19'), calls: legs([95, 105], 'C'), puts: legs([100, 110], 'P') }), T).chain;
  assert.equal(e.atmPair(none, 100), null);
  const q = e.readings([none], 100);
  assert.equal(q.move, null);       // no matching pair: no straddle to read
  assert.equal(q.moveExp, null);
  assert.equal(q.iv, 0.4);          // the IV still reads the nearest legs on their own
});

test('rowFor keeps a 60-session ring, replaces the session\'s own entry, and marks a rolled-over chain MISSED', () => {
  const e = edge();
  const parsed = e.parseChain(body('AAA', 100, CLOSE, ['2026-12-11'], chain('2026-12-11', 100)), T);
  const prevHist = Array.from({ length: 70 }, (_, i) => [`2026-0${1 + Math.floor(i / 28)}-${String(1 + (i % 28)).padStart(2, '0')}`, 0.9, 0.3, 1000]);
  prevHist.push([T, 9, 9, 9]);   // a stale entry for today, replaced
  const row = e.rowFor(T, parsed, [parsed.chain], { hist: prevHist });
  assert.equal(row.last, T);
  assert.equal(row.spot, 100);
  assert.equal(row.hist.length, 60);
  const lastH = row.hist[row.hist.length - 1];
  assert.equal(lastH[0], T);
  assert.equal(lastH[1], 1.2);        // 1560 puts / 1300 calls
  assert.equal(lastH[2], 0.32);
  assert.equal(lastH[3], 2860);
  // v2 (2026-12-09): the ring row also keeps the skew and the day's unusual strikes summed a side, for the options lean's record
  assert.equal(lastH.length, 9);
  assert.equal(lastH[4], row.read.skew);
  const sums = e.unusualSums(row.read.un);
  assert.deepEqual(J_(lastH.slice(5)), [sums.uc, sums.up, sums.uca, sums.upa]);
  assert.deepEqual(J_(e.unusualSums([{ t: 'C', pm: 300, ask: true }, { t: 'C', pm: 200, ask: false }, { t: 'P', pm: 50, ask: null }, { t: 'P', pm: 25, ask: true }])), { uc: 500, up: 75, uca: 1, upa: 1 });
  assert.ok(row.hist.slice(0, 59).every((h) => h.length === 4), 'an older ring\'s four-field rows are kept as they are');
  assert.ok(!row.hist.some((h, i) => i < 59 && h[0] === T));
  // missed: the quote's date is the next morning
  const late = e.parseChain(body('AAA', 100, '2026-12-09T14:35:00Z', ['2026-12-11'], chain('2026-12-11', 100)), T);
  const m = e.rowFor(T, late, [late.chain], { hist: [['2026-12-07', 1, 0.3, 500]] });
  assert.deepEqual(J_(m), { last: T, missed: true, at: '2026-12-09', hist: [['2026-12-07', 1, 0.3, 500]], g: e.GEN });
  // a MISSED session keeps a full ring WHOLE: only a new entry makes room, so a ring short of HIST_KEEP has never lost one (Codex P2, PR #395)
  const full = e.rowFor(T, late, [late.chain], { hist: prevHist });
  assert.equal(full.missed, true); assert.equal(full.hist.length, 60); assert.equal(full.hist[0][0], prevHist[10][0], 'the newest 60 of the 70');
  assert.equal(e.rowFor(T, late, [late.chain], { hist: [...prevHist, ['2026-12-01', 1, 0.3, 500]] }).hist.length, 60, 'never over HIST_KEEP');
  // no previous row
  assert.equal(e.rowFor(T, parsed, [parsed.chain], undefined).hist.length, 1);
});

test('isIn: a row counts for the session once fetched after its settle, or two hours later whatever it got', () => {
  const e = edge();
  const s = e.settleMs(T);
  const g = e.GEN;
  assert.equal(e.isIn(undefined, T), false);
  assert.equal(e.isIn({ at: s - 1, last: T, g }, T), false);
  assert.equal(e.isIn({ at: s + 1, last: T, g }, T), true);
  assert.equal(e.isIn({ at: s + 1, last: '2026-12-07', g }, T), false);
  assert.equal(e.isIn({ at: s + 1, last: '', g }, T), true);
  assert.equal(e.isIn({ at: s + 2 * 3600_000, last: '2026-12-07', g }, T), true);
  // a row an older generation wrote is never in, whatever it holds: it is gathered again, once
  for (const old of [undefined, 0, g - 1]) for (const last of [T, '', '2026-12-07']) assert.equal(e.isIn({ at: s + 3 * 3600_000, last, g: old }, T), false);
});

test('the roster is desk-layers\' own EQUITY-in-dollars rows plus SPY and QQQ; parseIndex keeps dated closes', () => {
  const e = edge();
  const syms = e.rosterFrom([
    { key: 'layers:y:AAPL', type: 'EQUITY', cur: 'USD' }, { key: 'layers:y:XLK', type: 'ETF', cur: 'USD' }, { key: 'layers:y:^GSPC', type: 'INDEX', cur: 'USD' },
    { key: 'layers:y:SHOP.TO', type: 'EQUITY', cur: 'CAD' }, { key: 'layers:y:BRK.B', type: 'EQUITY', cur: 'USD' }, { key: 'layers:y:bad sym!', type: 'EQUITY', cur: 'USD' },
    { key: 'layers:y:AAPL', type: 'EQUITY', cur: 'USD' }, { key: 'other:AAA', type: 'EQUITY', cur: 'USD' }, null,
  ]);
  assert.deepEqual(J_(syms), ['AAPL', 'BRK.B', 'QQQ', 'SPY']);
  assert.deepEqual(J_(e.rosterFrom('junk')), ['QQQ', 'SPY']);
  const idx = e.parseIndex({ chart: { result: [{ timestamp: [Date.parse('2026-12-07T14:30:00Z') / 1000, Date.parse('2026-12-08T14:30:00Z') / 1000, 'x', Date.parse('2026-12-09T14:30:00Z') / 1000],
    indicators: { quote: [{ close: [15.123, null, 3, 16.5] }] } }] } });
  assert.deepEqual(J_(idx), [['2026-12-07', 15.12], ['2026-12-09', 16.5]]);
  assert.deepEqual(J_(e.parseIndex(null)), []);
  // the body says "the close of target": a bar from the next session (today's partial one) is left out (Codex P2, PR #391)
  assert.deepEqual(J_(e.upTo([['2026-12-05', 14], ['2026-12-08', 15], ['2026-12-09', 16.5]], '2026-12-08')), [['2026-12-05', 14], ['2026-12-08', 15]]);
  assert.deepEqual(J_(e.upTo([['2026-12-08', 'x'], ['junk', 1], null], '2026-12-08')), []);
  assert.deepEqual(J_(e.upTo(undefined, '2026-12-08')), []);
});

test('buildPayload carries only rows for the session: readings, MISSED stocks and their rings, and the indexes', () => {
  const e = edge();
  const rows = new Map([
    ['AAA', { last: T, spot: 100, at: T, read: { cv: 1, pv: 2 }, hist: [[T, 2, 0.3, 3]] }],
    ['BBB', { last: T, missed: true, at: '2026-12-09', hist: [['2026-12-07', 1, 0.3, 5]] }],
    ['CCC', { last: '2026-12-07', spot: 5, at: '2026-12-07', read: { cv: 1, pv: 1 }, hist: [] }],   // stale: left out
    ['DDD', { last: '', err: 'no options', hist: [] }],
  ]);
  const p = e.buildPayload(T, ['AAA', 'BBB', 'CCC', 'DDD', 'EEE'], rows, { '^VIX9D': [['2026-12-08', 14.2]] }, '2026-12-09T02:00:00.000Z');
  assert.equal(p.ok, true); assert.equal(p.asOf, T); assert.equal(p.n, 1); assert.equal(p.missed, 1);
  assert.deepEqual(J_(p.stocks), [{ s: 'AAA', spot: 100, read: { cv: 1, pv: 2 }, hist: [[T, 2, 0.3, 3]] }, { s: 'BBB', missed: true, hist: [['2026-12-07', 1, 0.3, 5]] }]);
  assert.deepEqual(J_(p.idx), { '^VIX9D': [['2026-12-08', 14.2]] });
  assert.equal(p.v, 1, 'a row an older generation read: the body does not claim the plan chain was gathered');
});

test('a new generation gathers an older one\'s rows again, once: a read session is never turned into a miss, and the body claims plans only when every stock has them', async () => {
  const e = edge();
  const near = e.parseChain(body('AAA', 100, CLOSE, ['2026-12-11'], chain('2026-12-11', 100)), T);
  // the row v2 stored for T (no generation), gathered again by v3 while the chain is still of T: a fresh row, its ring entry replaced, not doubled
  const v2row = { last: T, spot: 100, at: T, read: { cv: 9, pv: 9 }, hist: [['2026-12-07', 1, 0.3, 500], [T, 1, 0.3, 18]] };
  const again = e.rowFor(T, near, [near.chain], v2row);
  assert.equal(again.g, e.GEN); assert.equal('kept' in again, false);
  assert.deepEqual(J_(again.hist.map((h) => h[0])), ['2026-12-07', T]);
  assert.notDeepEqual(J_(again.read), v2row.read);
  // …and after the chain has rolled on: the readings and the ring it had are KEPT, stamped, and marked as kept
  const rolled = e.rowFor(T, { ...near, at: '2026-12-09' }, [near.chain], v2row);
  assert.deepEqual(J_(rolled), { ...v2row, g: e.GEN, kept: true });
  // a session it was NOT read for is a miss as before, and so is one that was already a miss
  assert.equal(e.rowFor(T, { ...near, at: '2026-12-09' }, [near.chain], { last: '2026-12-07', read: {}, hist: [] }).missed, true);
  assert.equal(e.rowFor(T, { ...near, at: '2026-12-09' }, [near.chain], { last: T, missed: true, hist: [] }).missed, true);
  // the body: v 2 only when every stock read was gathered by this generation for the session
  assert.equal(e.buildPayload(T, ['AAA'], new Map([['AAA', again]]), {}, 'x').v, 2);
  assert.equal(e.buildPayload(T, ['AAA', 'BBB'], new Map([['AAA', again], ['BBB', rolled]]), {}, 'x').v, 1);
  assert.equal(e.buildPayload(T, ['AAA', 'BBB'], new Map([['AAA', again], ['BBB', { last: T, missed: true, hist: [], g: e.GEN }]]), {}, 'x').v, 2, 'a missed stock claims nothing');

  // a whole sweep over a session v2 had FINISHED: its body (no generation) is served while every stock is gathered again, then replaced
  const st = bigStore(3);
  for (const s of [...st.syms, 'SPY', 'QQQ']) st.store.set('options:y:' + s, { at: '2026-12-09T01:00:00Z', payload: { last: T, spot: 10, at: T, read: { cv: 1, pv: 1 }, hist: [['2026-12-05', 1.1, 0.3, 500], [T, 1, 0.3, 2]] } });
  const oldBody = gzipSync(Buffer.from(JSON.stringify({ ok: true, v: 1, asOf: T, built: 'old', n: 5, missed: 0, stocks: [], idx: {} })));
  st.store.set('options:body', { at: '2026-12-09T01:10:00Z', payload: { asOf: T, n: 5, built: 'old', gz: oldBody.toString('base64') } });
  const e2 = edge({ now: Date.parse('2026-12-09T02:00:00Z'), env: { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k' }, fetch: st.fetch });
  const r1 = await e2.handler(new Request('https://f/', { method: 'POST', body: '{"pin":"right"}' }));
  assert.equal(r1.status, 200); assert.equal(r1.headers.get('x-options-done'), '5'); assert.equal(r1.headers.get('x-options-asof'), T);
  const fresh = JSON.parse(gunzipSync(Buffer.from(await r1.arrayBuffer())).toString('utf8'));
  assert.equal(fresh.v, 2); assert.notEqual(fresh.built, 'old'); assert.equal(fresh.n, 5);
  assert.equal(st.store.get('options:body').payload.g, e2.GEN);
  for (const s of st.syms) { const row = st.store.get('options:y:' + s).payload; assert.equal(row.g, e2.GEN); assert.deepEqual(row.hist.map((h) => h[0]), ['2026-12-05', T], s + ': the session\'s ring entry replaced, not doubled'); }
  // the next request serves that body as it is: nothing is gathered a third time
  const before = st.posts.length;
  const r2 = await e2.handler(new Request('https://f/', { method: 'POST', body: '{"pin":"right"}' }));
  assert.equal(r2.headers.get('x-options-asof'), T); assert.equal(st.posts.length, before);

  // …and a stock Yahoo no longer lists a chain for when it is gathered again keeps the session it was read for: it stays
  // in the body, which then says v 1; a stock with no reading for the session is "no options" as before
  const st3 = bigStore(3, () => null, (sym) => (sym === 'S001' || sym === 'S002' ? 404 : null));
  for (const s of [...st3.syms, 'SPY', 'QQQ']) st3.store.set('options:y:' + s, { at: '2026-12-09T01:00:00Z', payload: { last: T, spot: 10, at: T, read: { cv: 1, pv: 1 }, hist: [['2026-12-05', 1.1, 0.3, 500], [T, 1, 0.3, 2]] } });
  st3.store.set('options:y:S002', { at: '2026-12-09T01:00:00Z', payload: { last: '2026-12-05', spot: 10, at: '2026-12-05', read: { cv: 1, pv: 1 }, hist: [['2026-12-05', 1.1, 0.3, 500]] } });
  const e3 = edge({ now: Date.parse('2026-12-09T02:00:00Z'), env: { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k' }, fetch: st3.fetch });
  const r3 = await e3.handler(new Request('https://f/', { method: 'POST', body: '{"pin":"right"}' }));
  const b3 = JSON.parse(gunzipSync(Buffer.from(await r3.arrayBuffer())).toString('utf8'));
  const k1 = st3.store.get('options:y:S001').payload;
  assert.equal(k1.last, T); assert.equal(k1.kept, true); assert.equal(k1.g, e3.GEN); assert.deepEqual(k1.read, { cv: 1, pv: 1 });
  assert.deepEqual(k1.hist.map((h) => h[0]), ['2026-12-05', T]);
  assert.equal(b3.stocks.some((x) => x.s === 'S001'), true, 'the stock read for the session stays in its body');
  assert.equal(b3.n, 4); assert.equal(b3.v, 1);
  const k2 = st3.store.get('options:y:S002').payload;
  assert.equal(k2.last, ''); assert.equal(k2.err, 'no options'); assert.equal(b3.stocks.some((x) => x.s === 'S002'), false);
  assert.deepEqual(J_(e3.keptRead({ last: T, missed: true, hist: [] }, T)), null);
});

test('a stock Yahoo lists no chain for (a 200 with an empty result) is "no options": the sweep finishes and the body is built', async () => {
  const e = edge();
  assert.equal(e.isNoChain({ optionChain: { result: [], error: null } }), true);
  assert.equal(e.isNoChain({ optionChain: { result: [] } }), true);
  assert.equal(e.isNoChain({ optionChain: { result: [], error: { code: 'Internal' } } }), false, 'an error is a failure to ask');
  assert.equal(e.isNoChain({ optionChain: { result: [{}], error: null } }), false);
  assert.equal(e.isNoChain({ optionChain: {} }), false); assert.equal(e.isNoChain({}), false); assert.equal(e.isNoChain(null), false);
  // S001 answers empty on every request; its last row is a MISSED one of an earlier session, with a ring
  const st = bigStore(3, () => null, (sym) => (sym === 'S001' ? 'empty' : null));
  st.store.set('options:y:S001', { at: '2026-12-06T00:00:00Z', payload: { last: '2026-12-05', missed: true, at: '2026-12-04', hist: [['2026-12-04', 1.1, 0.3, 500]] } });
  const ed = edge({ now: Date.parse('2026-12-09T02:00:00Z'), env: { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k' }, fetch: st.fetch });
  const r = await ed.handler(new Request('https://f/', { method: 'POST', body: '{"pin":"right"}' }));
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('x-options-done'), r.headers.get('x-options-total'), 'the stock counts as in: the sweep is not held open for it');
  assert.equal(r.headers.get('x-options-asof'), T, 'the session\'s body is built');
  const b = JSON.parse(gunzipSync(Buffer.from(await r.arrayBuffer())).toString('utf8'));
  assert.equal(b.n, 4); assert.equal(b.v, 2, 'a stock with no options claims nothing about the plan chain');
  assert.equal(b.stocks.some((x) => x.s === 'S001'), false);
  const row = st.store.get('options:y:S001').payload;
  assert.equal(row.last, ''); assert.equal(row.err, 'no options'); assert.equal(row.g, ed.GEN);
  assert.deepEqual(row.hist, [['2026-12-04', 1.1, 0.3, 500]], 'its ring is kept');
  // an empty result WITH an error is a failure: asked again next request, the body is not built from it
  const st2 = bigStore(3, () => null, (sym) => (sym === 'S001' ? 'broken' : null));
  const ed2 = edge({ now: Date.parse('2026-12-09T02:00:00Z'), env: { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k' }, fetch: st2.fetch });
  const r2 = await ed2.handler(new Request('https://f/', { method: 'POST', body: '{"pin":"right"}' }));
  assert.equal(r2.headers.get('x-options-done'), '4'); assert.equal(r2.headers.get('x-options-total'), '5');
  assert.equal(st2.store.get('options:y:S001').payload.last, '2026-12-05', 'nothing written for it');
});

/* ── one whole sweep against stubbed Yahoo and store, read back by the page ── */
test('a request sweeps the roster, stores rows, assembles a gzip body the page decodes and reads', async () => {
  const store = new Map();   // key → payload
  const calls = [];
  const layersRows = [{ key: 'layers:y:AAA', type: 'EQUITY', cur: 'USD' }, { key: 'layers:y:BBB', type: 'EQUITY', cur: 'USD' }, { key: 'layers:y:NOPE', type: 'EQUITY', cur: 'USD' }];
  const json = (b, status = 200, headers = {}) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json', ...headers } });
  const fetch = async (url, init = {}) => {
    const u = String(url);
    calls.push(u.replace(/crumb=[^&]+/, 'crumb=*'));
    assert.ok(!/user-agent/i.test(JSON.stringify(Object.keys(init.headers || {}))) || !/supabase/.test(u), 'no user-agent on a store call');
    if (u.startsWith('https://fc.yahoo.com/')) return new Response('', { status: 302, headers: { 'set-cookie': 'A3=abc; Path=/' } });
    if (u.includes('/v1/test/getcrumb')) { assert.equal(init.headers.cookie, 'A3=abc'); return new Response('crumb123'); }
    if (u.includes('/v7/finance/options/')) {
      assert.ok(u.includes('crumb=crumb123'));
      const sym = decodeURIComponent(u.split('/v7/finance/options/')[1].split('?')[0]);
      const date = (u.match(/date=(\d+)/) || [])[1];
      if (sym === 'NOPE') return json({ optionChain: { result: [], error: { code: 'Not Found' } } }, 404);
      const exps = ['2026-12-11', '2026-12-19', '2027-01-15'];
      const exp = date ? exps.find((x) => epoch(x) === Number(date)) : exps[0];
      const spot = sym === 'AAA' ? 100 : sym === 'BBB' ? 50 : 500;
      return json(body(sym, spot, CLOSE, exps, chain(exp, spot, (c, side, i) => { if (sym === 'AAA' && side === 'C' && i === 1 && exp === '2026-12-19') { c.volume = 5000; c.openInterest = 100; c.lastPrice = 3; } })));
    }
    if (u.includes('/v8/finance/chart/')) {
      return json({ chart: { result: [{ timestamp: [Date.parse('2026-12-08T14:30:00Z') / 1000], indicators: { quote: [{ close: [u.includes('VIX9D') ? 14.5 : u.includes('VVIX') ? 90.1 : 140.3] }] } }] } });
    }
    if (u.includes('/rest/v1/desk_feed_cache')) {
      assert.equal(init.headers.apikey, 'service-key');
      if (init.method === 'POST') {
        for (const r of JSON.parse(init.body)) store.set(r.key, { at: r.at, payload: r.payload });
        return new Response(null, { status: 201 });
      }
      const q = new URL(u).searchParams;
      const like = q.get('key') || '';
      if (like.startsWith('like.')) {
        const prefix = like.slice(5).replace(/\*$/, '');
        if (prefix === 'layers:y:') return json(layersRows);
        return json([...store.entries()].filter(([k]) => k.startsWith(prefix)).map(([k, v]) => ({ key: k, at: v.at, last: v.payload.last ?? null, g: v.payload.g ?? null })));
      }
      if (like.startsWith('in.(')) {
        const keys = like.slice(4, -1).split(',').map((s) => s.replace(/"/g, ''));
        return json(keys.filter((k) => store.has(k)).map((k) => ({ key: k, payload: store.get(k).payload })));
      }
    }
    throw new Error('unexpected fetch ' + u);
  };
  const e = edge({ now: Date.parse('2026-12-09T02:00:00Z'), env: { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'service-key' }, fetch });
  const pre = await e.handler(new Request('https://f/', { method: 'OPTIONS' }));
  assert.equal(pre.status, 200);
  const res = await e.handler(new Request('https://f/', { method: 'POST', body: '{"pin":"right"}' }));
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('x-options-target'), T);
  assert.equal(res.headers.get('x-options-total'), '5');   // AAA, BBB, NOPE, QQQ, SPY
  assert.equal(res.headers.get('x-options-done'), '5');
  assert.equal(res.headers.get('content-type'), 'application/octet-stream');
  const payload = JSON.parse(gunzipSync(Buffer.from(await res.arrayBuffer())).toString('utf8'));
  assert.equal(payload.asOf, T); assert.equal(payload.n, 4); assert.equal(payload.missed, 0);
  assert.deepEqual(J_(payload.stocks.map((s) => s.s)), ['AAA', 'BBB', 'QQQ', 'SPY']);
  assert.ok(store.has('options:y:NOPE') && store.get('options:y:NOPE').payload.last === '' && store.get('options:y:NOPE').payload.err === 'no options');
  assert.deepEqual(payload.idx['^VIX9D'], [['2026-12-08', 14.5]]);
  // three chain calls per stock (first, 12-19, 01-15), one crumb pair, three index charts
  assert.equal(calls.filter((c) => c.includes('/v7/finance/options/AAA')).length, 3);
  assert.equal(calls.filter((c) => c.includes('getcrumb')).length, 1);
  assert.equal(calls.filter((c) => c.includes('/v8/finance/chart/')).length, 3);
  assert.ok(calls.every((c) => !c.includes('service-key')));
  // the page reads it: layersOptionsDecode + layersOptionsRead
  const d = page();
  const opt = d.layersOptionsDecode(payload);
  assert.equal(opt.asOf, T);
  assert.equal(opt.stocks.size, 4);
  const a = opt.stocks.get('AAA');
  assert.equal(a.spot, 100);
  assert.equal(a.read.un.length, 1);
  assert.equal(a.read.un[0].k, 105);
  const r = d.layersOptionsRead(a, T);
  assert.equal(r.pc, Math.round(a.read.pv / a.read.cv * 100) / 100);
  assert.equal(r.pc10, null);       // one session of history: nothing to compare with yet
  assert.equal(r.ivPct, null);
  assert.equal(r.move, 16);
  assert.deepEqual(J_(opt.idx['^VIX9D']), [{ d: '2026-12-08', v: 14.5 }]);
  // a second request serves the stored body without a single Yahoo call
  const n0 = calls.length;
  const again = await e.handler(new Request('https://f/', { method: 'POST', body: '{"pin":"right"}' }));
  assert.equal(again.headers.get('x-options-asof'), T);
  assert.ok(!calls.slice(n0).some((c) => c.includes('yahoo')));
});

/* A stubbed Yahoo + store for `n` single stocks whose previous rows hold one past session each; `onRows` sees every store
   GET of previous rows (the `in.(` reads) and may answer for it. */
function bigStore(n, onRows = () => null, chainFor = null) {
  const store = new Map();
  const syms = Array.from({ length: n }, (_, i) => 'S' + String(i).padStart(3, '0'));
  const layersRows = syms.map((s) => ({ key: 'layers:y:' + s, type: 'EQUITY', cur: 'USD' }));
  for (const s of syms) store.set('options:y:' + s, { at: '2026-12-06T00:00:00Z', payload: { last: '2026-12-05', spot: 10, at: '2026-12-05', read: {}, hist: [['2026-12-05', 1.1, 0.3, 500]] } });
  const json = (b, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });
  const posts = [];
  const fetch = async (url, init = {}) => {
    const u = String(url);
    if (u.startsWith('https://fc.yahoo.com/')) return new Response('', { status: 302, headers: { 'set-cookie': 'A3=abc; Path=/' } });
    if (u.includes('/v1/test/getcrumb')) return new Response('crumb123');
    if (u.includes('/v7/finance/options/')) {
      const sym = decodeURIComponent(u.split('/v7/finance/options/')[1].split('?')[0]);
      const own = chainFor ? chainFor(sym, u) : null;
      if (own === 404) return json({ optionChain: { result: [], error: { code: 'Not Found' } } }, 404);
      if (own === 'empty') return json({ optionChain: { result: [], error: null } });                       // Yahoo's "no chain listed" (AES, TECH; 2026-12-24)
      if (own === 'broken') return json({ optionChain: { result: [], error: { code: 'Internal' } } });        // an empty result WITH an error: not an answer
      if (own) return json(own);
      // one expiry only: a single chain call a stock, the fast case Codex named
      return json(body(sym, 10, CLOSE, ['2026-12-11'], chain('2026-12-11', 10)));
    }
    if (u.includes('/v8/finance/chart/')) return json({ chart: { result: [{ timestamp: [Date.parse('2026-12-08T14:30:00Z') / 1000, Date.parse('2026-12-09T14:30:00Z') / 1000], indicators: { quote: [{ close: [14.5, 99] }] } }] } });
    if (u.includes('/rest/v1/desk_feed_cache')) {
      if (init.method === 'POST') {
        for (const r of JSON.parse(init.body)) { posts.push(r.key); store.set(r.key, { at: r.at, payload: r.payload }); }
        return new Response(null, { status: 201 });
      }
      const like = new URL(u).searchParams.get('key') || '';
      if (like.startsWith('like.')) {
        const prefix = like.slice(5).replace(/\*$/, '');
        if (prefix === 'layers:y:') return json(layersRows);
        return json([...store.entries()].filter(([k]) => k.startsWith(prefix)).map(([k, v]) => ({ key: k, at: v.at, last: v.payload.last ?? null, g: v.payload.g ?? null })));
      }
      if (like.startsWith('in.(')) {
        const keys = like.slice(4, -1).split(',').map((x) => x.replace(/"/g, ''));
        const forced = onRows(keys);
        if (forced) return forced;
        return json(keys.filter((k) => store.has(k)).map((k) => ({ key: k, payload: store.get(k).payload })));
      }
    }
    throw new Error('unexpected fetch ' + u);
  };
  return { store, syms, posts, fetch };
}

test('a step writes only the stocks whose rings it read: 80 stocks keep every past session over two requests (Codex P2, PR #391)', async () => {
  const st = bigStore(80);
  const e = edge({ now: Date.parse('2026-12-09T02:00:00Z'), env: { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k' }, fetch: st.fetch });
  const r1 = await e.handler(new Request('https://f/', { method: 'POST', body: '{"pin":"right"}' }));
  assert.equal(r1.status, 200);
  assert.equal(r1.headers.get('x-options-total'), '82');          // 80 + SPY + QQQ
  assert.equal(r1.headers.get('x-options-done'), '72');           // LANES × 12: the batch whose rings were read, no more
  assert.equal((await r1.json()).ready, false);
  const r2 = await e.handler(new Request('https://f/', { method: 'POST', body: '{"pin":"right"}' }));
  assert.equal(r2.headers.get('x-options-done'), '82');
  assert.equal(r2.headers.get('x-options-asof'), T);
  for (const s of st.syms) {
    const row = st.store.get('options:y:' + s).payload;
    assert.equal(row.last, T, s);
    assert.deepEqual(row.hist.map((h) => h[0]), ['2026-12-05', T], s + ' keeps its past session');
  }
  // the indexes carry nothing past the session (the 12-09 bar is dropped)
  const payload = JSON.parse(gunzipSync(Buffer.from(await r2.arrayBuffer())).toString('utf8'));
  assert.deepEqual(payload.idx['^VIX9D'], [['2026-12-08', 14.5]]);
});

test('a failed read of the previous rows fails the step and writes nothing (Codex P2, PR #391)', async () => {
  let fails = 1;
  const st = bigStore(3, (keys) => (keys.some((k) => k.startsWith('options:y:')) && fails-- > 0 ? new Response('down', { status: 500 }) : null));
  const e = edge({ now: Date.parse('2026-12-09T02:00:00Z'), env: { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k' }, fetch: st.fetch });
  const r1 = await e.handler(new Request('https://f/', { method: 'POST', body: '{"pin":"right"}' }));
  assert.equal(r1.status, 503);
  assert.equal(r1.headers.get('x-options-failed'), '1');
  assert.deepEqual(st.posts, []);                                   // no row was rewritten from an empty ring
  for (const s of st.syms) assert.deepEqual(st.store.get('options:y:' + s).payload.hist, [['2026-12-05', 1.1, 0.3, 500]]);
  // the next request, the store answering, sweeps and keeps the rings
  const r2 = await e.handler(new Request('https://f/', { method: 'POST', body: '{"pin":"right"}' }));
  assert.equal(r2.status, 200);
  for (const s of st.syms) assert.deepEqual(st.store.get('options:y:' + s).payload.hist.map((h) => h[0]), ['2026-12-05', T]);
});

test('a store that cannot be read answers 503 with the failed flag and no invented body', async () => {
  const e = edge({ now: Date.parse('2026-12-09T02:00:00Z'), env: { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k' },
    fetch: async () => new Response('down', { status: 500 }) });
  const res = await e.handler(new Request('https://f/', { method: 'POST', body: '{"pin":"right"}' }));
  assert.equal(res.status, 503);
  assert.equal(res.headers.get('x-options-failed'), '1');
  assert.equal((await res.json()).ok, false);
});

/* ── v3 (owner ruling P, 2026-12-24): the options plan's chain and the next earnings date ── */
test('the plan expiry is the latest one 60 to 90 days out, else the first one after up to 135; none is null', () => {
  const e = edge();
  assert.deepEqual(J_(e.PLAN), { min: 60, max: 90, late: 135, lo: 0.84, hi: 1.03, keep: 30 });
  const pick = (...days) => { const x = e.pickPlanExpiry(days.map((d) => epoch(new Date(Date.parse(T + 'T00:00:00Z') + d * 86400000).toISOString().slice(0, 10))), T); return x === null ? null : e.daysBetween(T, e.expiryDate(x)); };
  assert.equal(pick(3, 10, 38, 66, 87, 101), 87);          // two in the window: the later
  assert.equal(pick(3, 10, 38, 60), 60);                    // the edges count
  assert.equal(pick(3, 10, 38, 90, 91), 90);
  assert.equal(pick(3, 38, 59, 101, 129), 101);             // none in the window: the first after it
  assert.equal(pick(3, 38, 59, 135), 135);
  assert.equal(pick(3, 38, 59, 136, 200), null);            // too far: no plan chain
  assert.equal(pick(), null);
});

test('planFrom keeps the calls from 16% under the spot to 3% over, lowest first, a dense chain thinned; nothing priced is null', () => {
  const e = edge();
  const call = (k, bid, ask, last = 0, oi = 10) => ({ k, last, bid, ask, v: 0, oi, iv: 0.3, itm: k < 100 });
  const ch = { exp: '2027-03-05', days: 87, calls: [call(110, 1, 1.2), call(103, 3, 3.2), call(95, 8, 8.4, 8.1, 500), call(84, 17, 17.6), call(83, 18, 18.6), call(90, 0, 0, 0), call(88, 0, 0, 13.1)], puts: [] };
  assert.deepEqual(J_(e.planFrom(ch, 100)), { e: '2027-03-05', d: 87, c: [[84, 17, 17.6, 0, 10], [88, 0, 0, 13.1, 10], [95, 8, 8.4, 8.1, 500], [103, 3, 3.2, 0, 10]] });
  assert.equal(e.planFrom(ch, NaN), null);
  assert.equal(e.planFrom(null, 100), null);
  assert.equal(e.planFrom({ exp: '2027-03-05', days: 87, calls: [call(110, 1, 1.2), call(90, 0, 0, 0)], puts: [] }, 100), null);
  // 95 strikes a dollar apart on a $500 fund: every 4th is kept (95 / 30 rounded up), the lowest among them
  const dense = { exp: '2027-03-05', days: 87, calls: Array.from({ length: 200 }, (_, i) => call(400 + i, 1, 1.1)), puts: [] };
  const p = e.planFrom(dense, 500);
  assert.equal(p.c.length, 24);                             // strikes 420..515 are 96 → every 4th
  assert.equal(p.c[0][0], 420); assert.equal(p.c[1][0], 424); assert.equal(p.c[23][0], 512);
});

test('earnFrom reads the next report as New York dates: a window, one set date, and nothing for a past report or a fund', () => {
  const e = edge();
  const at = (iso) => Date.parse(iso) / 1000;
  assert.deepEqual(J_(e.earnFrom({ earningsTimestamp: at('2026-11-02T21:00:00Z'), earningsTimestampStart: at('2027-01-28T21:00:00Z'), earningsTimestampEnd: at('2027-02-01T21:00:00Z'), isEarningsDateEstimate: true }, T)),
    ['2027-01-28', '2027-02-01', true]);
  assert.deepEqual(J_(e.earnFrom({ earningsTimestamp: at('2027-01-14T13:30:00Z'), earningsTimestampStart: at('2027-01-14T13:30:00Z'), earningsTimestampEnd: at('2027-01-14T13:30:00Z'), isEarningsDateEstimate: false }, T)),
    ['2027-01-14', '2027-01-14', false]);
  assert.deepEqual(J_(e.earnFrom({ earningsTimestamp: at('2027-01-14T13:30:00Z') }, T)), ['2027-01-14', '2027-01-14', false]);
  assert.deepEqual(J_(e.earnFrom({ earningsTimestampStart: at('2026-12-08T21:30:00Z'), earningsTimestampEnd: at('2026-12-08T21:30:00Z') }, T)), ['2026-12-08', '2026-12-08', false]);   // after today's close: still ahead
  assert.equal(e.earnFrom({ earningsTimestamp: at('2026-11-02T21:00:00Z') }, T), null);            // already reported, the next not named
  assert.equal(e.earnFrom({ earningsTimestampStart: at('2026-11-02T21:00:00Z'), earningsTimestampEnd: at('2026-12-07T21:00:00Z') }, T), null);
  assert.equal(e.earnFrom({ symbol: 'SPY' }, T), null);
  assert.equal(e.earnFrom(null, T), null);
  // parseChain carries it
  const b = body('AAA', 100, CLOSE, ['2026-12-11'], chain('2026-12-11', 100));
  b.optionChain.result[0].quote.earningsTimestampStart = at('2027-01-28T21:00:00Z');
  b.optionChain.result[0].quote.earningsTimestampEnd = at('2027-01-28T21:00:00Z');
  assert.deepEqual(J_(e.parseChain(b, T).er), ['2027-01-28', '2027-01-28', false]);
  assert.equal(e.parseChain(body('SPY', 100, CLOSE, ['2026-12-11'], chain('2026-12-11', 100)), T).er, null);
});

test('the plan chain rides beside the readings and changes none of them; a MISSED row and a row with no plan carry none', () => {
  const e = edge();
  const near = e.parseChain(body('AAA', 100, CLOSE, ['2026-12-11', '2027-03-05'], chain('2026-12-11', 100)), T);
  const far = e.parseChain(body('AAA', 100, CLOSE, ['2026-12-11', '2027-03-05'], chain('2027-03-05', 100)), T).chain;
  near.er = ['2027-01-28', '2027-01-28', true];
  const without = e.rowFor(T, near, [near.chain], null);
  const withPlan = e.rowFor(T, near, [near.chain], null, far);
  assert.deepEqual(J_(withPlan.read), J_(without.read));                       // not one reading moved
  assert.deepEqual(J_(withPlan.hist), J_(without.hist));
  assert.equal('plan' in without, false);
  assert.equal(withPlan.plan.e, '2027-03-05'); assert.equal(withPlan.plan.d, 87);
  assert.deepEqual(J_(withPlan.plan.c.map((r) => r[0])), [85, 90, 95, 100]);    // 84..103 of a 100 spot, strikes every 5
  assert.deepEqual(J_(withPlan.plan.c[2]), [95, 9.1, 9.3, 9.2, 1000]);          // strike, bid, ask, last, open interest
  assert.deepEqual(J_(withPlan.er), ['2027-01-28', '2027-01-28', true]);
  const rolled = e.rowFor(T, { ...near, at: '2026-12-09' }, [near.chain], null, far);
  assert.equal(rolled.missed, true); assert.equal('plan' in rolled, false); assert.equal('er' in rolled, false);
  // buildPayload passes both on, and a row with no plan chain stays as it was
  const p = e.buildPayload(T, ['AAA', 'BBB'], new Map([['AAA', withPlan], ['BBB', without]]), {}, 'x');
  assert.equal(p.v, 2);
  assert.deepEqual(Object.keys(J_(p.stocks[0])).sort(), ['er', 'hist', 'plan', 'read', 's', 'spot']);
  assert.deepEqual(Object.keys(J_(p.stocks[1])).sort(), ['er', 'hist', 'read', 's', 'spot']);
});

test('a sweep asks Yahoo once more a stock for the plan expiry, and not at all when the nearest expiry is already it', async () => {
  const asked = [];
  const day = (d) => new Date(Date.parse(T + 'T00:00:00Z') + d * 86400000).toISOString().slice(0, 10);
  const st = bigStore(2, () => null, (sym, u) => {
    asked.push(sym + (u.includes('date=') ? ' ' + e0.expiryDate(Number(new URL(u).searchParams.get('date'))) : ' first'));
    const date = u.includes('date=') ? e0.expiryDate(Number(new URL(u).searchParams.get('date'))) : null;
    if (sym === 'S000') return body(sym, 100, CLOSE, [day(3), day(14), day(31), day(66), day(87)], chain(date || day(3), 100));
    if (sym === 'S001') return body(sym, 100, CLOSE, [day(70), day(160)], chain(date || day(70), 100));   // quarterly only: its nearest expiry is the plan's
    return null;
  });
  const e0 = edge();
  const e = edge({ now: Date.parse('2026-12-09T02:00:00Z'), env: { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k' }, fetch: st.fetch });
  const r = await e.handler(new Request('https://f/', { method: 'POST', body: '{"pin":"right"}' }));
  assert.equal(r.status, 200);
  assert.deepEqual(asked.filter((a) => a.startsWith('S000')), ['S000 first', 'S000 ' + day(14), 'S000 ' + day(31), 'S000 ' + day(87)]);
  assert.deepEqual(asked.filter((a) => a.startsWith('S001')), ['S001 first']);
  const a = st.store.get('options:y:S000').payload, b = st.store.get('options:y:S001').payload;
  assert.equal(a.plan.e, day(87)); assert.equal(a.plan.d, 87);
  assert.deepEqual(J_(a.read.exps), [day(3), day(14), day(31)]);                // the readings' three expiries, the plan's not among them
  assert.equal(b.plan.e, day(70));
  assert.deepEqual(J_(b.read.exps), [day(70)]);
});
