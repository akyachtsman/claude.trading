/* Unit tests for tools/options-lean-measure.mjs, the options lean's record (rules v22, ruling M: shadow first, then count).
   The rows themselves are layers.test.mjs's; here the point is that the record reads THEM (layersOptionsReadAt,
   layersOptionsRows, layersOptionsLean out of scripts/layers.js) over saved bodies and counts honestly. Tickers invented. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadRules, measureOptionsLean, mergeOptions, ringOk, leanWord, report, parseArgs, readBody, RING } from '../options-lean-measure.mjs';
import { readFileSync } from 'node:fs';

const TOOL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../options-lean-measure.mjs');
const rules = loadRules();
const R = rules.LAYERS_RULES;

/* a 40-session calendar, SPY flat at 100, stock A up 1% a session, stock B down 1% a session */
const dates = Array.from({ length: 40 }, (_, i) => '2026-10-' + String(1 + Math.floor(i / 31)) + String(1 + (i % 31)).padStart(2, '0')).map((d, i) => {
  const t = new Date(Date.UTC(2026, 9, 1)); t.setUTCDate(t.getUTCDate() + i); return t.toISOString().slice(0, 10);
});
/* the scorer wants 120 priced sessions before it scores a stock: every bar series carries 120 flat warm-up sessions before `dates` */
const warm = (first, n) => Array.from({ length: n }, (_, i) => { const t = new Date(Date.parse(first + 'T00:00:00Z')); t.setUTCDate(t.getUTCDate() - n + i); return t.toISOString().slice(0, 10); });
const PRE = warm(dates[0], 120), SEC = rules.LAYERS_SECTORS[0][0];
const series = (f) => ({ t: [...PRE, ...dates], c: [...PRE.map(() => 100), ...dates.map((_, i) => f(i))], a: [...PRE.map(() => 100), ...dates.map((_, i) => f(i))] });
const input = { asOf: dates[dates.length - 1], market: { spy: series(() => 100) }, stocks: [
  { sym: 'A', sector: SEC, bars: series(i => 100 * 1.01 ** i) }, { sym: 'B', sector: SEC, bars: series(i => 100 * 0.99 ** i) }, { sym: 'C', sector: SEC, bars: series(() => 100) },
] };
/* rings: A's puts dry up (pc 0.3 against a 1.0 average, Flow BUY 4) with a flat skew; B's puts pile in (pc 2.5, SELL 4);
   C sits at its average with no unusual strike and the median skew: no lean */
const ring = (pc, skew, uc = 0, up = 0) => dates.map((d, i) => ({ d, pc: i < 12 ? 1.0 : pc, iv: 0.3, vol: 10000, skew, uc, up, uca: uc ? 1 : 0, upa: 0 }));
const opt = { asOf: dates[dates.length - 1], stocks: new Map([
  ['A', { sym: 'A', hist: ring(0.3, -1) }], ['B', { sym: 'B', hist: ring(2.5, 9) }], ['C', { sym: 'C', hist: ring(1.0, 2) }],
  ['SPY', { sym: 'SPY', hist: ring(0.2, 0) }],   // in the feed, not a scored stock: never measured
]) };

/* the same count done by hand in the test: every (stock, session) with a forward price, through the rules' own functions */
const reference = (h) => {
  const H = R.horizons, n = H.sessions[h], out = { up: [], down: [], flat: [], rows: {} };
  for (const k of Object.keys(H.options.max)) out.rows[k] = { buy: [], sell: [] };
  for (let i = 0; i + n < dates.length; i++) {
    const d = dates[i], reads = [...opt.stocks].filter(([sym]) => sym !== 'SPY').map(([sym, row]) => [sym, rules.layersOptionsReadAt(row.hist, d)]);
    const med = rules.lyMedian(reads.map(([, x]) => x.skew));
    for (const [sym, x] of reads) {
      const rows = rules.layersOptionsRows(x, med, R), lean = rules.layersOptionsLean(rows, h, R);
      const bars = input.stocks.find(s => s.sym === sym).bars, px = new Map(bars.t.map((t, k) => [t, bars.a[k]])), ex = (px.get(dates[i + n]) / px.get(dates[i]) - 1) * 100;   // SPY is flat
      (lean > 0 ? out.up : lean < 0 ? out.down : out.flat).push([sym, ex, lean]);
      for (const r of rows) if (r.b !== r.s) out.rows[r.k][r.b > r.s ? 'buy' : 'sell'].push([sym, ex]);
    }
  }
  return out;
};

test('measureOptionsLean: a stock whose puts dried up and ran leans up and hits, one whose puts piled in and fell leans down and hits', () => {
  const rec = measureOptionsLean(input, opt, rules);
  assert.equal(rec.version, R.version); assert.equal(rec.asOf, opt.asOf);
  assert.equal(rec.sessions, 40); assert.equal(rec.stocksRead, 3); assert.equal(rec.ringOld, 0);
  const w = rec.per.w1, ref = reference('w1');
  // A is the only stock that ever leans up (its puts dry up against its own average from session 12, while the average
  // still remembers the 1.0s), B the only one that leans down (puts piling in, and a skew 7 points steeper than the median
  // every session); C sits at its average with the median skew and no unusual strike, so it never leans
  assert.ok(ref.up.length > 0 && ref.up.every(([sym]) => sym === 'A')); assert.ok(ref.down.length > 0 && ref.down.every(([sym]) => sym === 'B'));
  assert.equal(ref.flat.filter(([sym]) => sym === 'C').length, 35);   // every session with a week ahead
  assert.equal(w.up.n, ref.up.length); assert.equal(w.down.n, ref.down.length); assert.equal(w.flat.n, ref.flat.length);
  assert.equal(w.up.hits, w.up.n, 'A always beat the flat SPY'); assert.equal(w.down.hits, w.down.n, 'B always lagged it');
  assert.ok(Math.abs(w.up.sum - ref.up.reduce((s, [, ex]) => s + ex, 0)) < 1e-9);
  assert.ok(w.up.sum / w.up.n > 5.0 && w.up.sum / w.up.n < 5.2, 'about 5% a week');   // 1.01^5 − 1
  assert.equal(w.strongUp.n, ref.up.filter(([, , l]) => l >= 0.5).length); assert.equal(w.strongDown.n, ref.down.filter(([, , l]) => l <= -0.5).length);
  assert.ok(w.strongDown.n < w.down.n, 'B\'s skew alone (SELL 1 of 3 at 25%) is not a strong lean; with Flow it is');
  for (const k of Object.keys(w.rows)) for (const side of ['buy', 'sell']) assert.equal(w.rows[k][side].n, ref.rows[k][side].length, `${k} ${side}`);
  assert.equal(w.rows.skew.sell.n, 35); assert.equal(w.rows.skew.buy.n, 0); assert.equal(w.rows.unusual.buy.n + w.rows.unusual.sell.n, 0);
  assert.equal(w.rows.flow.buy.hits, w.rows.flow.buy.n); assert.equal(w.rows.flow.sell.hits, w.rows.flow.sell.n);
  // 1 month: only sessions with 21 ahead; 3 and 6 months: nothing fits in 40 sessions
  const m = rec.per.m1, refM = reference('m1');
  assert.equal(m.up.n + m.down.n + m.flat.n, 19 * 3); assert.equal(m.up.n, refM.up.length); assert.equal(m.down.n, refM.down.length);
  assert.equal(rec.per.m3.up.n + rec.per.m3.down.n + rec.per.m3.flat.n, 0); assert.equal(rec.per.m6.flat.n, 0);
  assert.equal(rec.cases, w.up.n + w.down.n + m.up.n + m.down.n);
  // the floors are the tiers' own
  assert.deepEqual(rec.floors, { minCases: R.horizons.measure.minCases, minBeat: R.horizons.measure.minBeat });
  assert.match(leanWord(w.up, rules), /^\d+ cases, 100\.0% hit, \+\d\.\d\d pts avg excess \(under the 500-case floor\)$/);
  assert.equal(leanWord({ n: 600, hits: 320, sum: 60 }, rules), '600 cases, 53.3% hit, +0.10 pts avg excess — an edge');
  assert.equal(leanWord({ n: 600, hits: 300, sum: -6 }, rules), '600 cases, 50.0% hit, -0.01 pts avg excess — no measured edge');
  assert.equal(leanWord(null, rules), 'no cases');
  const txt = report(rec, rules);
  assert.match(txt, /^Options lean record \(rules v22\): sessions 2026-10-01 to 2026-11-04 \(40 with ring entries, up to 3 stocks read\)/);
  assert.match(txt, /1 week \(5 sessions; split flow 40 \/ unusual 35 \/ skew 25\):/);
  assert.match(txt, new RegExp('flow {5}BUY: ' + w.rows.flow.buy.n + ' cases, 100\\.0% hit'));
});

test('measureOptionsLean: a pre-v2 ring entry (no skew, no unusual sums) is counted as Flow alone and said', () => {
  const old = { asOf: opt.asOf, stocks: new Map([['A', { sym: 'A', hist: ring(0.3, null).map(h => ({ ...h, skew: null, uc: null, up: null, uca: null, upa: null })) }]]) };
  const rec = measureOptionsLean(input, old, rules);
  assert.ok(rec.cases > 0); assert.equal(rec.ringOld, rec.cases);
  assert.equal(rec.per.w1.rows.skew.buy.n + rec.per.w1.rows.skew.sell.n + rec.per.w1.rows.unusual.buy.n, 0);
  assert.match(report(rec, rules), new RegExp(rec.cases + ' of them on a pre-v2 ring entry \\(Flow alone\\)'));
});

/* a 70-session calendar for the ring-cap cases: SPY flat, stock D up 1% a session */
const dates70 = Array.from({ length: 70 }, (_, i) => { const t = new Date(Date.UTC(2026, 8, 1)); t.setUTCDate(t.getUTCDate() + i); return t.toISOString().slice(0, 10); });
const PRE70 = warm(dates70[0], 120);
const series70 = (f) => ({ t: [...PRE70, ...dates70], c: [...PRE70.map(() => 100), ...dates70.map((_, i) => f(i))], a: [...PRE70.map(() => 100), ...dates70.map((_, i) => f(i))] });
const input70 = { asOf: dates70[69], market: { spy: series70(() => 100) }, stocks: [{ sym: 'D', sector: SEC, bars: series70(i => 100 * 1.01 ** i) }] };
const flatRing = (from, n) => dates70.slice(from, from + n).map(d => ({ d, pc: 0.3, iv: 0.3, vol: 10000, skew: 0, uc: 0, up: 0, uca: 0, upa: 0 }));

test('the head of a TRUNCATED ring is not counted: a full ring lost the sessions its first entries were read against', () => {
  assert.equal(RING, 60);
  assert.match(readFileSync(path.resolve(path.dirname(TOOL), '../supabase/functions/desk-options/index.ts'), 'utf8'), new RegExp('const HIST_KEEP = ' + RING + ';'), 'RING is desk-options\' HIST_KEEP');
  // D's put/call sat at 0.30 for ever: live, every session read 1.0× its average, no Flow lean. A saved body holds its last
  // 60 sessions (sessions 10–69): rebuilt alone, sessions 10–14 would have no average and read the LEVEL (0.30 < 0.50, BUY 2)
  const full = { asOf: dates70[69], stocks: new Map([['D', { sym: 'D', hist: flatRing(10, 60) }]]) };
  const rec = measureOptionsLean(input70, full, rules);
  assert.equal(rec.truncated, 10, 'the first LY_OPT_WINDOW sessions of the ring are skipped');
  assert.equal(rec.cases, 0); assert.equal(rec.per.w1.up.n, 0);
  assert.equal(rec.per.w1.flat.n, 70 - 10 - 10 - 5, 'the 50 sessions with a full window before them count, less the 5 with no forward price');
  assert.match(report(rec, rules), /10 stock-sessions at the head of a truncated ring not counted/);
  // one entry short of the cap is NOT proof of the feed's start: desk-options v1 trims a MISSED stock's full ring to 59 and
  // appends nothing, so this ring may have lost its head too — rebuilt whole it would read five Flow BUY cases (the level,
  // 0.30 < 0.50, on sessions 11–14) the live card never showed (Codex P2, PR #395)
  const missed = { asOf: dates70[69], stocks: new Map([['D', { sym: 'D', hist: flatRing(10, 59) }]]) };
  const rec3 = measureOptionsLean(input70, missed, rules);
  assert.equal(rec3.truncated, 10); assert.equal(rec3.per.w1.up.n, 0, 'no fabricated BUY case'); assert.equal(rec3.per.w1.flat.n, 70 - 10 - 10 - 5, 'sessions 20–64: 20–68 less the four with no 5-session forward price');
  // two short of the cap IS the FEED's own start (nothing trims a ring to 58): its first sessions had no average live either, and count
  const fresh = { asOf: dates70[67], stocks: new Map([['D', { sym: 'D', hist: flatRing(10, 58) }]]) };
  const rec2 = measureOptionsLean(input70, fresh, rules);
  assert.equal(rec2.truncated, 0); assert.ok(rec2.per.w1.up.n >= 5, 'the level-alone sessions lean up, as the card showed then');
  assert.match(report(rec2, rules), /0 stock-sessions at the head/);
  // merged with an OLDER body whose short ring starts on the same session, the full ring's start is verified and all count
  const older = { asOf: dates70[20], stocks: new Map([['D', { sym: 'D', hist: flatRing(10, 11) }]]) };
  const m = mergeOptions([full, older]);
  assert.equal(m.stocks.get('D').ok.size, 60, 'every session of the merged ring has its window in one saved ring or the other');
  assert.equal(measureOptionsLean(input70, m, rules).truncated, 0);
  assert.equal(mergeOptions([full]).stocks.get('D').ok.size, 50, 'a full ring alone cannot vouch for its first ten sessions');
  const later = mergeOptions([full, { asOf: dates70[30], stocks: new Map([['D', { sym: 'D', hist: flatRing(12, 19) }]]) }]);
  assert.deepEqual([...later.stocks.get('D').ok].sort().slice(0, 3), [dates70[12], dates70[13], dates70[14]], 'a short ring starting later vouches for its own sessions, not for the two before it');
  assert.equal(measureOptionsLean(input70, later, rules).truncated, 2);
  // ringOk itself: a ring under 59 whole, one of 59 or 60 from its eleventh entry
  assert.equal(ringOk(flatRing(0, 58), 10).size, 58); assert.deepEqual([...ringOk(flatRing(0, 59), 10)][0], dates70[10]);
  assert.deepEqual([...ringOk(flatRing(0, 60), 10)][0], dates70[10]); assert.equal(ringOk([], 10).size, 0);
});

test('a GAP between saved rings: the first sessions after it have no window either, and are not counted (Codex P2, PR #395)', () => {
  // the feed ran all along; the saved bodies are sessions 0–20 (put/call 1.0) and 60–119 (0.30, a full ring). Merged, the
  // reader would take sessions 11–20 as the window before session 60 and read 0.30 against 1.0: Flow BUY 4, never shown
  const dates130 = Array.from({ length: 130 }, (_, i) => { const t = new Date(Date.UTC(2026, 5, 1)); t.setUTCDate(t.getUTCDate() + i); return t.toISOString().slice(0, 10); });
  const PRE130 = warm(dates130[0], 120), mk = f => ({ t: [...PRE130, ...dates130], c: [...PRE130.map(() => 100), ...dates130.map((_, i) => f(i))], a: [...PRE130.map(() => 100), ...dates130.map((_, i) => f(i))] });
  const inp = { asOf: dates130[129], market: { spy: mk(() => 100) }, stocks: [{ sym: 'K', sector: SEC, bars: mk(i => 100 * 1.01 ** i) }] };
  const ring = (from, n, pc) => dates130.slice(from, from + n).map(d => ({ d, pc, iv: 0.3, vol: 10000, skew: 0, uc: 0, up: 0, uca: 0, upa: 0 }));
  const a = { asOf: dates130[20], stocks: new Map([['K', { sym: 'K', hist: ring(0, 21, 1.0) }]]) };
  const b = { asOf: dates130[119], stocks: new Map([['K', { sym: 'K', hist: ring(60, 60, 0.3) }]]) };
  const rec = measureOptionsLean(inp, mergeOptions([a, b]), rules);
  assert.equal(rec.truncated, 10, 'sessions 60–69');
  assert.equal(rec.per.w1.rows.flow.buy.n, 0, 'no session reads 0.30 against the older ring\'s 1.0');
  assert.equal(rec.per.w1.flat.n, 21 + 50, 'sessions 0–20 and 70–119, every one with a 5-session forward price');
  // the same two rings in ONE merged ring handed to the reader directly would have read it: the guard is the saved rings' windows
  const naive = { asOf: dates130[119], stocks: new Map([['K', { sym: 'K', hist: [...ring(0, 21, 1.0), ...ring(60, 60, 0.3)], ok: new Set(dates130) }]]) };
  assert.ok(measureOptionsLean(inp, naive, rules).per.w1.rows.flow.buy.n > 0);
});

test('a truncated stock still gives the day its skew: the median is over every stock read, as it was live (Codex P2, PR #395)', () => {
  // E (verified, skew 0) beside F and G (full rings from session 10, skew 10): live, the median on sessions 10–19 was 10 and
  // E's skew read BUY 3 (10 under the median); the record must not drop F and G from the median while it drops their Flow
  const skewRing = (from, n, skew) => flatRing(from, n).map(h => ({ ...h, skew }));
  const inp = { ...input70, stocks: ['E', 'F', 'G'].map(sym => ({ sym, sector: SEC, bars: series70(i => 100 * 1.01 ** i) })) };
  const o = { asOf: dates70[69], stocks: new Map([['E', { sym: 'E', hist: skewRing(0, 58, 0) }], ['F', { sym: 'F', hist: skewRing(10, 60, 10) }], ['G', { sym: 'G', hist: skewRing(10, 60, 10) }]]) };
  const rec = measureOptionsLean(inp, o, rules);
  assert.equal(rec.truncated, 20, 'F and G: ten sessions each');
  assert.equal(rec.per.m1.rows.skew.buy.n, 39, 'E on sessions 10–48 (a 21-session forward price; its 58-entry ring is the feed\'s start), the ten F/G-truncated sessions included');
  assert.equal(rec.per.m1.rows.skew.sell.n, 0);
  assert.ok(rec.per.m1.up.n >= 39);
});

test('a stock the scorer did not score that day is not measured and not in the median (Codex P2, PR #395)', () => {
  // H has only the 70 sessions of bars (under the 120 the scorer wants), so the card never scored it: its skew of 50 must
  // not enter the median and its rows must count nowhere; J has the history but no bar on one session
  const skewRing = (from, n, skew) => flatRing(from, n).map(h => ({ ...h, skew }));
  const short = { t: dates70, c: dates70.map(() => 100), a: dates70.map(() => 100) };
  const gapT = [...PRE70, ...dates70].filter(t => t !== dates70[30]), gap = { t: gapT, c: gapT.map(() => 100), a: gapT.map(() => 100) };
  const inp = { ...input70, stocks: [{ sym: 'E', sector: SEC, bars: series70(i => 100 * 1.01 ** i) }, { sym: 'H', sector: SEC, bars: short }, { sym: 'J', sector: SEC, bars: gap }] };
  const o = { asOf: dates70[69], stocks: new Map([['E', { sym: 'E', hist: skewRing(0, 58, 0) }], ['H', { sym: 'H', hist: skewRing(0, 59, 50) }], ['J', { sym: 'J', hist: skewRing(0, 59, 0) }]]) };
  const rec = measureOptionsLean(inp, o, rules);
  assert.equal(rec.per.m1.rows.skew.sell.n, 0, 'H\'s skew against the median never counted');
  assert.equal(rec.per.m1.rows.skew.buy.n, 0, 'E and J read against a median of 0, not of 50');
  assert.equal(rec.unscored, 59 + 1, 'H on every ring session, J on the session it had no bar');
  assert.equal(rec.stocksRead, 2);
  assert.match(report(rec, rules), /60 where the stock was not scored that day/);
  // the predicate is the scorer's own: on the demo every stock layersScore scores is eligible on its as-of day and no other is
  const when = new Date(Date.parse('2026-12-09T02:00:00Z')), demo = rules.buildDemoLayersInput(when), scored = rules.layersScore(demo);
  const ok = new Set(scored.stocks.map(s => s.sym));
  for (const s of demo.stocks) assert.equal(rules.layersEligibleAt(s, demo.asOf, R) == null, ok.has(s.sym), s.sym);
  assert.ok(scored.excluded.length >= 1 && demo.stocks.length === scored.stocks.length + scored.excluded.filter(x => demo.stocks.some(s => s.sym === x.sym)).length);
});

test('mergeOptions: rings from several saved bodies are one record, the newest body winning a session', () => {
  const a = { asOf: dates[20], stocks: new Map([['A', { sym: 'A', hist: dates.slice(0, 21).map(d => ({ d, pc: 1, vol: 1 })) }], ['Z', { sym: 'Z', missed: true, hist: [{ d: dates[3], pc: 7, vol: 1 }] }]]) };
  const b = { asOf: dates[30], stocks: new Map([['A', { sym: 'A', hist: dates.slice(10, 31).map(d => ({ d, pc: 2, vol: 1 })) }]]) };
  const m = mergeOptions([b, a]);
  assert.equal(m.asOf, dates[30]); assert.deepEqual(m.bodies, [dates[20], dates[30]]);
  const A = m.stocks.get('A').hist;
  assert.equal(A.length, 31); assert.equal(A[0].d, dates[0]); assert.equal(A[30].d, dates[30]);
  assert.equal(A[15].pc, 2, 'the newer body\'s entry wins a shared session'); assert.equal(A[5].pc, 1);
  assert.equal(m.stocks.get('Z').hist.length, 1, 'a MISSED stock keeps its ring');
  assert.equal(m.stocks.get('A').ok.size, 31); assert.equal(m.stocks.get('Z').ok.size, 1);
  assert.equal(mergeOptions([]), null);
});

test('the demo bodies measure: every scored stock read, every horizon the ring can reach, nothing thrown', () => {
  const when = new Date(Date.parse('2026-12-09T02:00:00Z'));
  const inp = rules.buildDemoLayersInput(when), o = rules.buildDemoOptions(inp);
  const rec = measureOptionsLean(inp, o, rules);
  assert.equal(rec.stocksRead, rules.layersScore(inp).stocks.length, 'the scored universe: the demo\'s MISSED stock has no reading today but its ring reads on past sessions; the stock the scorer leaves out is never measured');
  assert.ok(rec.unscored > 0);
  assert.ok(rec.sessions >= 60 && rec.sessions <= 61);
  assert.ok(rec.per.w1.up.n + rec.per.w1.down.n + rec.per.w1.flat.n > 0);
  assert.equal(rec.per.m6.up.n + rec.per.m6.down.n + rec.per.m6.flat.n, 0, 'a 61-session ring reaches no 126-session horizon');
  for (const h of R.horizons.order) for (const c of [rec.per[h].up, rec.per[h].down, rec.per[h].flat]) assert.ok(c.hits <= c.n);
});

test('the command line: gzip or JSON bodies, several --options, --json; a bad argument exits 1', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'olm-'));
  try {
    const when = new Date(Date.parse('2026-12-09T02:00:00Z'));
    const inp = rules.buildDemoLayersInput(when), o = rules.buildDemoOptions(inp);
    // the demo input is already decoded; the tool decodes a served body, so round-trip the demo through the encoders is not
    // available here — instead check readBody on gzip and JSON, and the CLI's refusal paths
    writeFileSync(path.join(dir, 'a.json'), JSON.stringify({ ok: true, asOf: o.asOf, stocks: [], idx: {} }));
    writeFileSync(path.join(dir, 'a.gz'), gzipSync(JSON.stringify({ ok: true, asOf: o.asOf, stocks: [], idx: {} })));
    assert.deepEqual(readBody(path.join(dir, 'a.gz')), readBody(path.join(dir, 'a.json')));
    assert.deepEqual(parseArgs(['--layers=l', '--options=a', '--options=b', '--json']), { layers: 'l', options: ['a', 'b'], json: true });
    assert.throws(() => parseArgs(['--layers=l']), /need --layers=FILE and at least one --options=FILE/);
    assert.throws(() => parseArgs(['--options=a', '--layers=l', '--nope']), /unknown argument --nope/);
    let code = 0; try { execFileSync(process.execPath, [TOOL, '--layers=' + path.join(dir, 'a.json')], { stdio: 'pipe' }); } catch (e) { code = e.status; }
    assert.equal(code, 1);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
