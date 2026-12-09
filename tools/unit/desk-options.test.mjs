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
import { gunzipSync } from 'node:zlib';
import { loadEdge, loadData } from './lib.mjs';

const NAMES = ['targetSession', 'settleMs', 'isTradingDay', 'daysBetween', 'expiryDate', 'parseChain', 'pickExpiries', 'readings', 'rowFor',
  'parseIndex', 'rosterFrom', 'buildPayload', 'isIn', 'EXPIRY', 'UNUSUAL', 'EXTRA_SYMS', 'INDEXES', 'yahooTicker'];
const edge = (opts = {}) => loadEdge('desk-options', NAMES, opts);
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
  assert.ok(!row.hist.some((h, i) => i < 59 && h[0] === T));
  // missed: the quote's date is the next morning
  const late = e.parseChain(body('AAA', 100, '2026-12-09T14:35:00Z', ['2026-12-11'], chain('2026-12-11', 100)), T);
  const m = e.rowFor(T, late, [late.chain], { hist: [['2026-12-07', 1, 0.3, 500]] });
  assert.deepEqual(J_(m), { last: T, missed: true, at: '2026-12-09', hist: [['2026-12-07', 1, 0.3, 500]] });
  // no previous row
  assert.equal(e.rowFor(T, parsed, [parsed.chain], undefined).hist.length, 1);
});

test('isIn: a row counts for the session once fetched after its settle, or two hours later whatever it got', () => {
  const e = edge();
  const s = e.settleMs(T);
  assert.equal(e.isIn(undefined, T), false);
  assert.equal(e.isIn({ at: s - 1, last: T }, T), false);
  assert.equal(e.isIn({ at: s + 1, last: T }, T), true);
  assert.equal(e.isIn({ at: s + 1, last: '2026-12-07' }, T), false);
  assert.equal(e.isIn({ at: s + 1, last: '' }, T), true);
  assert.equal(e.isIn({ at: s + 2 * 3600_000, last: '2026-12-07' }, T), true);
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
        return json([...store.entries()].filter(([k]) => k.startsWith(prefix)).map(([k, v]) => ({ key: k, at: v.at, last: v.payload.last ?? null })));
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
  const res = await e.handler(new Request('https://f/', { method: 'POST', body: '{}' }));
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
  const again = await e.handler(new Request('https://f/', { method: 'POST', body: '{}' }));
  assert.equal(again.headers.get('x-options-asof'), T);
  assert.ok(!calls.slice(n0).some((c) => c.includes('yahoo')));
});

test('a store that cannot be read answers 503 with the failed flag and no invented body', async () => {
  const e = edge({ now: Date.parse('2026-12-09T02:00:00Z'), env: { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k' },
    fetch: async () => new Response('down', { status: 500 }) });
  const res = await e.handler(new Request('https://f/', { method: 'POST', body: '{}' }));
  assert.equal(res.status, 503);
  assert.equal(res.headers.get('x-options-failed'), '1');
  assert.equal((await res.json()).ok, false);
});
