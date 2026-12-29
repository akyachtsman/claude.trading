/* Unit tests for the gauges (scripts/layers.js: LAYERS_GAUGES, LAYERS_GAUGES_RECORD, layersGaugeNeedle,
   layersGaugeZone, layersGaugeReadings, layersGauges; owner ruling U, rules v40).
   Run: `node --test tools/unit/`.

   The rules are specs/layers-heat-map/LAYERS_HEAT_MAP.md, section 4, "The gauges"; every expected number here is
   worked out from that section's tables by hand, never by calling another helper. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadData } from './lib.mjs';

const load = () => loadData({ now: Date.parse('2026-12-27T09:00:00Z'), also: ['scripts/layers.js'] });
const J_ = (x) => JSON.parse(JSON.stringify(x));
const flat = (v, n) => Array.from({ length: n }, () => v);
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-9, `${msg}: ${a} against ${b}`);
/* A made-up input giving chosen readings: SPY stood at `was` for 210 sessions and at `now` for the last 50, so its
   50-day average is `now`, its 200-day (150 × was + 50 × now) / 200 and its 12-month return now / was − 1.
   `cyc` is the Cyclicals reading in points (null = the two funds are not in the feed): XLP closes in the middle of
   every day's 99-to-101 range (money flow 0) and XLY at 100 + cyc / 100 (money flow `cyc`), on even volume. */
const fundOf = (flowPts) => ({ h: flat(101, 21), l: flat(99, 21), c: flat(100 + flowPts / 100, 21), v: flat(1e6, 21) });
const inputOf = ({ vix, fg, was = 100, now = 100, fgAt = '2026-12-24', cyc = 0 }) => {
  const spy = [...flat(was, 210), ...flat(now, 50)];
  return { asOf: '2026-12-24', market: { vix: vix == null ? undefined : { c: [20, vix] }, spy: { c: spy, a: spy, h: spy, l: spy } }, funds: cyc == null ? {} : { XLY: fundOf(cyc), XLP: fundOf(0) },
    fearGreed: fg == null ? [] : [{ d: '2026-12-01', v: 50 }, { d: fgAt, v: fg }] };
};

test('the gauge tables: nine gauges in three groups, every scale from one end to the other through 0, buy shares of 100, frozen', () => {
  const d = load(), G = d.LAYERS_GAUGES;
  assert.equal(d.LAYERS_RULES.version, 'v40');
  assert.equal(G.status, 'proposed', 'the weights are a proposal until the owner rules on them');
  assert.ok(Object.isFrozen(G) && Object.isFrozen(G.list) && Object.isFrozen(G.buy) && Object.isFrozen(G.zones));
  assert.deepEqual(J_(G.list.map(x => x.k)), ['vix', 'breadth', 'fearGreed', 'stoch', 'spx200', 'cross', 'year', 'junk', 'cyclicals']);
  /* the owner, 2026-12-27: "If it's not affecting me, it has to be somewhere else, like the economy panel": no Macro group */
  for (const k of ['yield', 'dollar', 'oil', 'world']) assert.equal(G.list.find(x => x.k === k), undefined, k);
  assert.deepEqual(J_(G.groups), [['Mood', 4], ['Momentum', 3], ['Sentiment', 2]]);
  assert.equal(G.groups.reduce((s, g) => s + g[1], 0), G.list.length);
  assert.deepEqual(J_(G.buy), { vix: 50, breadth: 25, fearGreed: 25 });
  assert.deepEqual(J_(G.short), { cross: 70, cyclicals: 30 });   /* v39: money leaving cyclicals earned a share of the short side */
  for (const W of [G.buy, G.short]) assert.equal(Object.values(W).reduce((a, b) => a + b, 0), 100);
  assert.ok(Object.isFrozen(G.short));
  assert.deepEqual(J_(G.zones), [-100, -73, -47, -20, 20, 47, 73, 100]);
  assert.deepEqual(J_(G.words), ['Short', 'Lean short', 'Caution', 'Neutral', 'Lean buy', 'Buy', 'Strong buy']);
  for (const g of G.list) {
    const raws = g.scale.map(r => r[0]), ns = g.scale.map(r => r[1]);
    assert.equal(g.scale.length, 9, g.k);
    for (let i = 1; i < raws.length; i++) assert.ok(raws[i] > raws[i - 1], g.k + ': raw values rise');
    const dir = Math.sign(ns[8] - ns[0]);
    for (let i = 1; i < ns.length; i++) assert.equal(Math.sign(ns[i] - ns[i - 1]), dir, g.k + ': the needle moves one way');
    assert.deepEqual([...ns].sort((a, b) => a - b), [-100, -73, -47, -20, 0, 20, 47, 73, 100], g.k + ': the zone edges are the scale');
  }
  /* the mirrored scales, as the rules file's table writes them */
  assert.deepEqual(J_(G.list.find(x => x.k === 'junk').scale), [[-6, 100], [-4, 73], [-2.5, 47], [-1, 20], [0, 0], [1, -20], [2.5, -47], [4, -73], [6, -100]]);
});

test('the record: seven shades that add up to every measured day, deep red first', () => {
  const d = load(), R = d.LAYERS_GAUGES_RECORD;
  assert.equal(R.zones.length, 7); assert.equal(R.notes.length, 7);
  assert.equal(R.zones.reduce((s, z) => s + z.days, 0), R.all.days);
  assert.equal(R.all.days, 8314);
  assert.equal(R.measured, '2026-12-28', 're-measured whole for the v39 needle');
  assert.deepEqual(J_(R.zones[5]), { days: 341, spells: 42, up: 74, avg: 3.3, trade: [74, 3, 11], since: [76, 3.4], sinceTrade: null });
  assert.deepEqual(J_(R.zones[1]), { days: 127, spells: 9, up: 35, avg: -2, trade: [60, 1.5, 12], since: [49, -1.1], sinceTrade: [44, 0.5] });
  /* the deepest red is all but out of reach now, and its note says so instead of quoting two days as a record */
  assert.deepEqual([R.zones[0].days, R.zones[0].spells], [2, 1]); assert.match(R.notes[0], /only 2 days/);
  /* what the share bought: Lean short is worse than any day on the whole record AND since 2010 (it was 77% up there) */
  assert.ok(R.zones[1].up < R.all.up - 20 && R.zones[1].since[0] < 60);
  /* the green shades did not pay for it */
  for (const i of [4, 5, 6]) assert.ok(R.zones[i].up > R.all.up && R.zones[i].avg > R.all.avg, 'shade ' + i);
  for (const [i, z] of R.zones.entries()) assert.equal(z.sinceTrade != null, i < 3, 'only the red shades carry a short since 2010');
});

test('a needle is a straight line between its two anchors and stops at the ends', () => {
  const d = load(), S = k => d.LAYERS_GAUGES.list.find(x => x.k === k).scale, N = d.layersGaugeNeedle;
  near(N(S('vix'), 14.82), -47 + 0.82 / 2 * 27, 'VIX 14.82, between 14 (−47) and 16 (−20)');
  near(N(S('vix'), 30), 73, 'VIX 30 is an anchor');
  near(N(S('vix'), 55), 100, 'past the top it stops');
  near(N(S('vix'), 8), -100, 'past the bottom it stops');
  near(N(S('breadth'), 46.3), 20 - 1.3 / 10 * 20, 'breadth 46.3%, between 45 (+20) and 55 (0)');
  near(N(S('fearGreed'), 12), 100 - 7 / 10 * 27, 'Fear & Greed 12, between 5 (+100) and 15 (+73)');
  near(N(S('cross'), -5.6), -73 - 1.6 / 4 * 27, 'the averages 5.6% apart, between −4 (−73) and −8 (−100)');
  near(N(S('junk'), 1.6), -20 - 0.6 / 1.5 * 27, 'junk bonds ahead by 1.6%, between +1 (−20) and +2.5 (−47): contrarian');
  near(N(S('junk'), 0), 0, 'no change is straight up');
  /* the owner, 2026-12-27: "Money moving into the cyclicals. That would be a buy, and money moving out would be a sell" */
  /* ...and the same day: "Money flows equals pricing and volume". The reading is money flow, XLY's minus XLP's, in points */
  near(N(S('cyclicals'), 26.3), 47 + 6.3 / 10 * 26, 'money flow +26.3, between +20 (+47) and +30 (+73)');
  assert.deepEqual([N(S('cyclicals'), 40), N(S('cyclicals'), -40), N(S('cyclicals'), 0), N(S('cyclicals'), -10)], [100, -100, 0, -20]);
  assert.equal(N(S('vix'), NaN), null);
  assert.equal(N(S('vix'), undefined), null);
});

test('the shades: a shade starts past its inner edge, so ±20 are neutral and +47 is still the light green', () => {
  const d = load();
  const cases = [[-100, 0], [-74, 0], [-73, 1], [-48, 1], [-47, 2], [-21, 2], [-20, 3], [0, 3], [20, 3], [21, 4], [47, 4], [48, 5], [73, 5], [74, 6], [100, 6]];
  for (const [v, z] of cases) assert.equal(d.layersGaugeZone(v), z, String(v));
});

test('the big needle: the buy side by its shares minus the short side (the readings of 2025-04-03 and 2022-09-07)', () => {
  const d = load();
  /* VIX 30 → 73; breadth 32 → 47 − 7/20 × 27 = 37.55; Fear & Greed 12 → 81.1: (50 × 73 + 25 × 37.55 + 25 × 81.1) / 100 = 66.16.
     SPY flat: the averages are level, so the short side is 0. */
  const a = d.layersGauges(inputOf({ vix: 30, fg: 12 }), 32);
  assert.deepEqual([a.buy, a.short, a.big, a.zone, a.word], [66, 0, 66, 5, 'Buy']);
  assert.deepEqual(J_(a.missing), []);
  assert.equal(a.record.days, 341); assert.match(a.note, /buy in parts/);
  const by = Object.fromEntries(a.list.map(g => [g.k, g]));
  assert.deepEqual([by.vix.needle, by.breadth.needle, by.fearGreed.needle, by.cross.needle], [73, 38, 81, 0]);
  assert.deepEqual([by.vix.side, by.vix.weight, by.breadth.weight, by.cross.side, by.cross.weight, by.junk.side, by.junk.weight], ['buy', 50, 25, 'short', 70, null, 0]);
  assert.deepEqual([by.cyclicals.side, by.cyclicals.weight, by.cyclicals.text, by.cyclicals.needle], ['short', 30, '0.0', 0]);
  assert.deepEqual([by.vix.text, by.breadth.text, by.fearGreed.text, by.cross.text, by.junk.text, by.junk.needle], ['30.0', '32%', '12', '+0.00%', '—', null]);
  assert.equal(by.stoch.needle, 0, 'a flat range reads 50 on the stochastic: straight up');

  /* VIX 24.6 → 20 + 4.6/5 × 27 = 44.84; breadth 50 → 10; Fear & Greed 40 → 47 − 15/20 × 27 = 26.75: buy side 31.61.
     SPY 100 then 92: the 200-day is 98, the 50-day 92, so the averages stand 92/98 − 1 = −6.1224% apart:
     −73 − (6.1224 − 4)/4 × 27 = −87.33 on the trend gauge. Money flow is even (Cyclicals 0), so the short side is
     70% × 87.33 + 30% × 0 = 61.13, and 31.61 − 61.13 = −29.52: the trend alone no longer reaches Lean short. */
  const b = d.layersGauges(inputOf({ vix: 24.6, fg: 40, now: 92 }), 50);
  assert.deepEqual([b.buy, b.short, b.big, b.zone, b.word], [32, 61, -30, 2, 'Caution']);
  const bb = Object.fromEntries(b.list.map(g => [g.k, g]));
  assert.deepEqual([bb.cross.text, bb.cross.needle, bb.spx200.text, bb.year.text], ['−6.12%', -87, '−6.12%', '−8.00%']);
  assert.equal(b.record.sinceTrade[0], 30, 'the red shade carries its short since 2010');
  /* the same day with money leaving cyclicals: XLY's flow 30 points under XLP's reads −73, so the short side is
     61.13 + 30% × 73 = 83.03 and the needle 31.61 − 83.03 = −51.42, Lean short */
  const b2 = d.layersGauges(inputOf({ vix: 24.6, fg: 40, now: 92, cyc: -30 }), 50), b2c = b2.list.find(g => g.k === 'cyclicals');
  assert.deepEqual([b2.buy, b2.short, b2.big, b2.zone, b2.word], [32, 83, -51, 1, 'Lean short']);
  assert.deepEqual([b2c.text, b2c.needle, b2c.why], ['−30.0', -73, 'Money is leaving cyclicals for staples.']);
  assert.deepEqual([b2.record.days, b2.record.sinceTrade[0]], [127, 44]);
  near(b2.parts.short.find(p => p.k === 'cyclicals').adds, 0.3 * 73, 'Cyclicals adds 30% of its lean');
  near(b2.parts.short.find(p => p.k === 'cross').adds, 0.7 * (73 + (6 / 98 * 100 - 4) / 4 * 27), 'the trend adds 70% of its lean');
  /* money leaving in a calm uptrend: the whole of Cyclicals' lean (−40 points and beyond reads −100) is 30, a Caution
     at most; money coming IN (+40) adds nothing, to either side */
  const b3 = d.layersGauges(inputOf({ vix: 18, fg: 50, cyc: -55 }), 55), b4 = d.layersGauges(inputOf({ vix: 18, fg: 50, cyc: 40 }), 55);
  assert.deepEqual([b3.buy, b3.short, b3.big, b3.word], [0, 30, -30, 'Caution']);
  assert.deepEqual([b4.buy, b4.short, b4.big, b4.word, b4.list.find(g => g.k === 'cyclicals').needle], [0, 0, 0, 'Neutral', 100]);

  /* a reading leaning the other way counts as 0, never as a minus: calm VIX and greedy breadth add nothing to buy,
     and averages the right way up add nothing to short */
  const c = d.layersGauges(inputOf({ vix: 12, fg: 80, now: 110 }), 85);
  assert.deepEqual([c.buy, c.short, c.big, c.word], [0, 0, 0, 'Neutral']);
});

test('a missing reading: each side is read on the others, but without the trend gauge or any buy reading there is no big needle', () => {
  const d = load();
  /* no Fear & Greed: (50 × 73 + 25 × 37.55) / 75 = 61.18 */
  const a = d.layersGauges(inputOf({ vix: 30 }), 32);
  assert.deepEqual([a.buy, a.big, a.word], [61, 61, 'Buy']);
  assert.deepEqual(J_(a.missing), ['Fear & Greed']);
  /* the short side re-bases the same way (v39: it has two readings now). No funds: the trend carries all of it,
     so 31.61 − 87.33 = −55.72 as before Cyclicals counted */
  const noFunds = d.layersGauges(inputOf({ vix: 24.6, fg: 40, now: 92, cyc: null }), 50);
  assert.deepEqual([noFunds.buy, noFunds.short, noFunds.big, noFunds.word], [32, 87, -56, 'Lean short']);
  assert.deepEqual(J_(noFunds.missing), ['Cyclicals']);
  assert.deepEqual(J_(noFunds.parts.short.map(p => [p.k, Math.round(p.share)])), [['cross', 100]]);
  /* no SPY: money flow alone is never the short side (the record has no such day), so there is no big needle,
     though Cyclicals itself still reads (−30 points is −73) */
  assert.deepEqual(J_(d.LAYERS_GAUGES.need), ['cross']);
  const noSpy = inputOf({ vix: 30, fg: 12, cyc: -30 }); delete noSpy.market.spy;
  const b = d.layersGauges(noSpy, 32);
  assert.deepEqual([b.buy, b.short, b.big, b.zone, b.word, b.record], [66, 73, null, null, null, null]);
  assert.deepEqual(J_(b.missing), ['50-day vs 200-day']);
  assert.equal(b.list.find(g => g.k === 'cyclicals').needle, -73);
  /* neither short-side reading */
  const none = inputOf({ vix: 30, fg: 12, cyc: null }); delete none.market.spy;
  const n = d.layersGauges(none, 32);
  assert.deepEqual([n.buy, n.short, n.big, n.zone, n.word, n.record], [66, null, null, null, null, null]);
  assert.deepEqual(J_(n.missing), ['50-day vs 200-day', 'Cyclicals']);
  const c = d.layersGauges(inputOf({}), NaN);
  assert.deepEqual([c.buy, c.short, c.big], [null, 0, null]);
  assert.deepEqual(J_(c.missing), ['VIX', 'Breadth', 'Fear & Greed']);
  const e = d.layersGauges({}, NaN);
  assert.equal(e.big, null); assert.equal(e.list.length, 9);
  assert.ok(e.list.every(g => g.needle === null && g.text === '—'));
});

test('every gauge says why it leans: the short phrase below the neutral shade, the buy phrase above it, a third inside it', () => {
  const d = load(), G = d.LAYERS_GAUGES;
  for (const g of G.list) {
    assert.ok(Object.isFrozen(g.why), g.k);
    const all = [g.why.short, g.why.flat, g.why.buy];
    assert.equal(new Set(all).size, 3, g.k + ': three different phrases');
    for (const w of all) assert.ok(typeof w === 'string' && w.length >= 12 && w.length <= 50 && /\.$/.test(w), g.k + ': a brief sentence (' + w + ')');
    /* the edges are the big gauge's own neutral shade: ±20 is still neutral */
    assert.deepEqual([-100, -21, -20, 0, 20, 21, 100].map(n => d.layersGaugeWhy(g, n)), [g.why.short, g.why.short, g.why.flat, g.why.flat, g.why.flat, g.why.buy, g.why.buy], g.k);
    assert.ok(g.unit.length <= 24, g.k + ': the line under the dial stays one line (' + g.unit + ')');
  }
  /* each phrase stands on the side its scale leans: the buy phrase where the raw reading sends the needle right */
  const hi = { vix: 'high', breadth: 'Few', fearGreed: 'fearful', stoch: 'oversold', spx200: 'above', cross: 'above', year: 'Up', junk: 'lag', cyclicals: 'moving into' };
  for (const g of G.list) assert.ok(g.why.buy.includes(hi[g.k]), g.k + ': ' + g.why.buy);
  /* the symbols are named where a reading is a fund's */
  assert.deepEqual(J_(['stoch', 'spx200', 'cross', 'year', 'junk', 'cyclicals'].map(k => G.list.find(x => x.k === k).unit)),
    ['SPY, 13-week %K', 'SPY vs its 200-day', 'SPY, the two averages', 'SPY over 12 months', 'HYG vs IEF, 1 month', 'XLY vs XLP money flow']);
  /* on a tile: the phrase of the side the printed needle stands on, and none without a reading */
  const a = d.layersGauges(inputOf({ vix: 30, fg: 50, now: 100 }), 55), by = Object.fromEntries(a.list.map(x => [x.k, x]));
  assert.deepEqual([by.vix.why, by.breadth.why, by.fearGreed.why, by.junk.why], ['Fear is high: sellers may be nearly done.', 'About half of stocks hold their 50-day.', 'The crowd is neither fearful nor greedy.', null]);
  assert.equal(d.layersGauges(inputOf({ vix: 12, fg: 90 }), 90).list[0].why, 'Fear is low: the market is complacent.');
});

test('a Fear & Greed reading more than seven days older than the close is left out, named with its date, and never moves the needle', () => {
  const d = load();
  /* quiet VIX (18), breadth (55%) and averages: an old Fear & Greed of 5 would read +25, Lean buy, on its own */
  const fresh = d.layersGauges(inputOf({ vix: 18, fg: 5 }), 55);
  assert.deepEqual([fresh.buy, fresh.big, fresh.word, J_(fresh.missing), J_(fresh.stale)], [25, 25, 'Lean buy', [], []]);
  const old = d.layersGauges(inputOf({ vix: 18, fg: 5, fgAt: '2026-12-16' }), 55);
  assert.deepEqual([old.buy, old.big, old.word], [0, 0, 'Neutral']);
  assert.deepEqual(J_(old.missing), ['Fear & Greed']);
  assert.deepEqual(J_(old.stale), [{ k: 'fearGreed', name: 'Fear & Greed', d: '2026-12-16' }]);
  const tile = old.list.find(x => x.k === 'fearGreed');
  assert.deepEqual([tile.raw, tile.needle, tile.text], [null, null, '—']);
  /* seven days is still read; the eighth is not */
  const edge = d.layersGauges(inputOf({ vix: 18, fg: 5, fgAt: '2026-12-17' }), 55);
  assert.deepEqual([edge.big, J_(edge.stale)], [25, []]);
  assert.deepEqual(J_(d.layersGaugeStale(inputOf({ vix: 18, fg: 5, fgAt: '2026-12-16' }))), { fearGreed: '2026-12-16' });
  /* nothing is called stale on a guess: no reading, a reading with no date, a feed with no close date */
  assert.deepEqual(J_(d.layersGaugeStale(inputOf({ vix: 18 }))), {});
  assert.deepEqual(J_(d.layersGaugeStale({ asOf: '2026-12-24', fearGreed: [{ v: 5 }] })), {});
  assert.deepEqual(J_(d.layersGaugeStale({ fearGreed: [{ d: '2020-01-01', v: 5 }] })), {});
  assert.deepEqual(J_(d.layersGauges(inputOf({ vix: 30 }), 32).stale), []);
});

test('the demo input fills every gauge, and the readings are the feed\'s own series', () => {
  const d = load(), input = d.buildDemoLayersInput(new d.Date()), scored = d.layersScore(input);
  const g = d.layersGauges(input, scored.breadth), r = d.layersGaugeReadings(input, scored.breadth);
  assert.equal(g.asOf, input.asOf);
  assert.ok(g.list.every(x => Number.isInteger(x.needle) && x.needle >= -100 && x.needle <= 100), 'nine needles');
  assert.ok(Number.isInteger(g.big));
  const m = input.market, last = a => a[a.length - 1], back = (a, n) => a[a.length - 1 - n];
  near(r.vix, last(m.vix.c), 'the VIX close');
  near(r.year, (last(m.spy.a) / back(m.spy.a, 252) - 1) * 100, 'SPY adjusted, 252 sessions');
  near(r.junk, ((last(m.hyg.a) / last(m.ief.a)) / (back(m.hyg.a, 21) / back(m.ief.a, 21)) - 1) * 100, 'junk against Treasuries');
  /* money flow by hand: each close within its range, weighted by volume, over the last 21 sessions */
  const flow = s => { let f = 0, v = 0; for (let i = s.c.length - 21; i < s.c.length; i++) { f += s.h[i] > s.l[i] ? (2 * s.c[i] - s.h[i] - s.l[i]) / (s.h[i] - s.l[i]) * s.v[i] : 0; v += s.v[i]; } return f / v * 100; };
  near(r.cyclicals, flow(input.funds.XLY) - flow(input.funds.XLP), 'XLY money flow minus XLP money flow');
  assert.ok(Math.abs(flow(input.funds.XLY)) <= 100 && Math.abs(r.cyclicals) <= 200);
  const mean = (a, n) => a.slice(-n).reduce((s, v) => s + v, 0) / n;
  near(r.cross, (mean(m.spy.a, 50) / mean(m.spy.a, 200) - 1) * 100, 'the 50-day against the 200-day, adjusted');
  near(r.breadth, scored.breadth, 'the scored day\'s breadth');
});

/* The owner, 2026-12-27: "when I click on the gauge, I need details of where all the indicators and the sources you're
   getting to actually come up with your conclusion. Line by line list." */
test('a gauge\'s detail in plain words: what it is, the idea behind it, what the numbers mean, where each number comes from, and no history', () => {
  const d = load(), G = d.LAYERS_GAUGES, REC = d.LAYERS_GAUGES_RECORD, ABOUT = d.LAYERS_GAUGE_ABOUT, SRC = d.LAYERS_GAUGE_SRC;
  const input = d.buildDemoLayersInput(new d.Date()), breadth = d.layersScore(input).breadth, g = d.layersGauges(input, breadth);
  const num = t => Number(String(t).replace('−', '-').replace(/[^0-9.+-]/g, ''));
  const keys = G.list.map(x => x.k).sort();
  assert.deepEqual(J_(Object.keys(SRC).sort()), J_([...keys, 'events'].sort()), 'sources for every gauge and for the event alarm');
  assert.deepEqual(J_(Object.keys(ABOUT).sort()), J_([...keys, 'big', 'events'].sort()), 'an explanation for every gauge, the big needle and the event alarm');
  assert.deepEqual(J_(Object.keys(REC.each).sort()), J_(keys), 'the record of every gauge is still kept, though the list no longer shows it');
  for (const a of Object.values(ABOUT)) for (const f of ['what', 'idea', 'read']) assert.ok(typeof a[f] === 'string' && a[f].length > 30 && a[f].length <= 330 && /[.]$/.test(a[f]), f + ': ' + a[f]);
  /* the owner, 2026-12-27: "This is too technical" and, of the measured record, "I don't need any of that stuff" */
  const PLAIN = /\bspells?\b|\bsessions?\b|[Nn]eedle past|any day|ordinary day|\bhalves\b|rose \d+%|since 2010|\d{4} to \d{4}/;
  const check = (det, who) => { for (const s of det.sections) { assert.doesNotMatch(s.h, PLAIN, who + ': ' + s.h); for (const r of s.rows) {
    assert.ok(typeof r.k === 'string' && r.k, who + ': ' + JSON.stringify(r));
    if (r.note) assert.equal(r.v, undefined, who + ': a sentence on its own carries no figure'); else assert.ok(typeof r.v === 'string' && r.v, who + ': ' + JSON.stringify(r));
    assert.doesNotMatch(r.k + ' ' + (r.v || ''), PLAIN, who + ': ' + r.k); } } };
  for (const x of G.list) {
    const det = d.layersGaugeDetail(x.k, input, breadth), tile = g.list.find(t => t.k === x.k), S = det.sections;
    assert.equal(det.name, x.name); assert.equal(det.asOf, input.asOf);
    assert.deepEqual(J_(S.map(s => s.h)), ['What it is', 'The idea behind it', 'What the numbers mean', 'On the dial', 'Where each number comes from'], x.k);
    check(det, x.k);
    assert.deepEqual(J_([S[0].rows, S[1].rows, S[2].rows[0]]), [[{ k: ABOUT[x.k].what, note: true }], [{ k: ABOUT[x.k].idea, note: true }], { k: ABOUT[x.k].read, note: true }], x.k + ': the three explanations, each a sentence on its own');
    const rows = S[2].rows, reading = rows[rows.length - 2], plain = rows[rows.length - 1];
    assert.ok(reading.reading && reading.v === tile.text, x.k + ': the last figure is the tile\'s own');
    assert.deepEqual([plain.k, plain.v], ['In plain words', tile.why], x.k + ': then what it means today, the tile\'s own phrase');
    assert.ok(rows.every(r => r.d == null || /^\d{4}-\d\d-\d\d$/.test(r.d)), x.k + ': dates are dates');
    assert.match(S[3].rows[1].v, new RegExp('^needle at [+−]?' + Math.abs(tile.needle) + '$'), x.k + ': the needle line is the tile\'s needle');
    assert.equal(S[3].rows[2].v, tile.needle > 20 ? 'Leans buy' : tile.needle < -20 ? 'Leans short' : 'No lean', x.k);
    assert.match(S[3].rows[3].v, tile.side ? /^adds (nothing|\d+\.\d\d) today$/ : /^adds nothing$/, x.k + ': what it adds to the big needle');
    assert.deepEqual(J_(S[4].rows.map(r => [r.k, r.v])), J_([...SRC[x.k], ['The needle and its lean', 'This dashboard\'s own scale, shown above']]), x.k + ': each number with its source');
    assert.ok(SRC[x.k].length >= 1 && SRC[x.k].every(p => p.length === 2 && p.every(t => typeof t === 'string' && t)), x.k);
    const e = REC.each[x.k];
    assert.ok(e.buy[0][0] > 40 && e.short[0][0] > 40 && e.any[2], x.k + ': measured on both sides');
    assert.ok(e.buy[0][0] === (e.buy[1] ? e.buy[1][0] : 0) + e.buy[2][0] && e.short[0][0] === (e.short[1] ? e.short[1][0] : 0) + e.short[2][0], x.k + ': the halves add up to the whole');
  }
  /* the arithmetic a reader can redo from the lines: cyclicals is XLY's money flow minus XLP's, each with its close and its volume */
  const cyRows = d.layersGaugeDetail('cyclicals', input, breadth).sections[2].rows.slice(1, -1), cy = cyRows.map(r => num(r.v));
  assert.deepEqual(J_(cyRows.map(r => r.k)), ['XLY close', 'XLY shares traded over the last month (21 trading days)', 'XLY money flow over that month (−100 to +100)', 'XLP close', 'XLP shares traded over the last month (21 trading days)', 'XLP money flow over that month (−100 to +100)', 'XLY money flow minus XLP money flow']);
  assert.ok(Math.abs(cy[2] - cy[5] - cy[6]) <= 0.11, 'the two money flows give the reading');
  assert.match(cyRows[1].v, /^\d+\.\d million$/); assert.equal(cy[0], input.funds.XLY.c.at(-1));
  assert.equal(cyRows[6].v, g.list.find(x => x.k === 'cyclicals').text);
  const sp = d.layersGaugeDetail('spx200', input, breadth).sections[2].rows.slice(1, -1).map(r => num(r.v));
  assert.ok(Math.abs((sp[0] / sp[1] - 1) * 100 - sp[2]) < 0.05, 'the close and its average give the reading');
  /* the big needle: the same four parts, with its sum line by line */
  const big = d.layersGaugeDetail('big', input, breadth), B = big.sections, adds = rows => rows.filter(r => /^adds \d/.test(r.v)).reduce((s, r) => s + num(r.v), 0);
  assert.deepEqual(J_(B.map(s => s.h)), ['What it is', 'The idea behind it', 'What the numbers mean', 'The buy side: fear in the market', 'The short side: the trend and money flow', 'The big needle', 'Shown for you to read, not counted', 'Where each number comes from']);
  check(big, 'big');
  assert.deepEqual(J_([B[0].rows[0].k, B[1].rows[0].k, B[2].rows[0].k]), [ABOUT.big.what, ABOUT.big.idea, ABOUT.big.read]);
  assert.deepEqual([B[2].rows[1].k, B[2].rows[1].v], ['The big needle today', (g.big > 0 ? '+' : g.big < 0 ? '−' : '') + Math.abs(g.big) + ': ' + g.word]);
  assert.ok(Math.abs(adds(B[3].rows.slice(0, -1)) - g.parts.buyV) <= 0.02, 'the buy lines add up to the buy side');
  assert.ok(Math.abs(adds(B[4].rows.slice(0, -1)) - g.parts.shortV) <= 0.02, 'the short lines add up to the short side');
  const one = v => (Math.round(v * 100) / 100).toFixed(2);   /* the detail's own two decimals */
  assert.equal(B[3].rows.at(-1).v, one(g.parts.buyV)); assert.equal(B[4].rows.at(-1).v, one(g.parts.shortV));
  assert.equal(B[5].rows[0].k, 'Buy side ' + one(g.parts.buyV) + ' minus short side ' + one(g.parts.shortV) + ', rounded to a whole point');
  /* two sides that each round one way and subtract the other: the line shows them as summed, so it still adds up */
  /* buy 13.51; short 70% × 15.04 + 30% × 2 = 11.13: 14 − 11 = 3, but 13.51 − 11.13 = 2.38 reads +2 */
  const both = d.layersGauges(inputOf({ vix: 21.3, fg: 50, was: 100, now: 99, cyc: -1 }), 55), bd = d.layersGaugeDetail('big', inputOf({ vix: 21.3, fg: 50, was: 100, now: 99, cyc: -1 }), 55);
  assert.deepEqual([both.buy, both.short, both.big], [14, 11, 2]);
  assert.notEqual(both.buy - both.short, both.big, 'the whole numbers alone would not add up here');
  const ops = bd.sections[5].rows[0].k.match(/Buy side ([\d.]+) minus short side ([\d.]+)/).slice(1).map(Number);
  assert.equal(Math.round(ops[0] - ops[1]), both.big, 'the operands shown give the needle shown');
  assert.equal(num(bd.sections[5].rows[0].v), both.big);
  assert.equal(num(B[5].rows[0].v), g.big); assert.equal(B[5].rows[1].v, g.word);
  assert.equal(B[6].rows[0].k, 'Stochastic, S&P vs 200-day, 12-month return, Junk bonds', 'Cyclicals counts now (v39), so it is no longer listed as only shown');
  assert.deepEqual(J_(B[4].rows.slice(0, -1).map(r => r.k.replace(/ (leans|does not lean).*/, ''))), ['50-day vs 200-day', 'Cyclicals']);
  assert.deepEqual(J_(B[7].rows.map(r => r.k.replace(/:.*/, ''))), ['VIX', 'Breadth', 'Breadth', 'Fear & Greed', '50-day vs 200-day', '50-day vs 200-day', 'Cyclicals', 'Cyclicals', 'Event alarm', 'Event alarm', 'Each small needle, the two sides and the big needle']);
  assert.deepEqual(J_(g.parts.buy.map(p => Math.round(p.share))), [50, 25, 25]);
  assert.deepEqual(J_(g.parts.short.map(p => [p.k, Math.round(p.share)])), [['cross', 70], ['cyclicals', 30]]);
  /* a missing reading re-bases the others' shares, and its line says it is left out */
  const noVix = structuredClone(J_(input)); delete noVix.market.vix;
  const g2 = d.layersGauges(noVix, breadth), b2 = d.layersGaugeDetail('big', noVix, breadth);
  assert.deepEqual(J_(g2.parts.buy.map(p => [p.k, Math.round(p.share)])), [['breadth', 50], ['fearGreed', 50]]);
  assert.match(b2.sections[3].rows[0].k, /^VIX: no reading today, left out$/);
  /* ...and a gauge's own line says today's share, not only the share it has when every reading is there */
  const fgLine = inp => d.layersGaugeDetail('fearGreed', inp, breadth).sections[3].rows[3];
  assert.equal(fgLine(noVix).k, 'In the big needle it makes up 25% of the buy side (50% today: VIX missing), and counts only while it leans buy');
  assert.equal(fgLine(input).k, 'In the big needle it makes up 25% of the buy side, and counts only while it leans buy');
  const fgPart = g2.parts.buy.find(p => p.k === 'fearGreed');
  assert.equal(fgLine(noVix).v, (fgPart.adds >= 0.005 ? 'adds ' + one(fgPart.adds) : 'adds nothing') + ' today');
  const vx = d.layersGaugeDetail('vix', noVix, breadth).sections;
  assert.equal(vx[3].rows[1].k, 'No reading today, so no needle'); assert.deepEqual([vx[2].rows.at(-1).v, vx[3].rows[2].v, vx[3].rows[3].v], ['No reading today.', '—', 'left out today']);
  /* a stale Fear & Greed says so on its own line */
  const stale = J_(input); stale.fearGreed = [{ d: '2026-01-05', v: 20 }];
  assert.match(d.layersGaugeDetail('fearGreed', stale, breadth).sections[2].rows.at(-2).k, /More than 7 days before this close: left out/);
  /* no day's figures: the explanations stand, and the needle says it cannot be read */
  const none = d.layersGaugeDetail('big', {}, NaN).sections;
  assert.match(none[2].rows[1].k, /^The big needle cannot be read today/);
  assert.deepEqual(J_(none.map(s => s.h)), ['What it is', 'The idea behind it', 'What the numbers mean', 'The buy side: fear in the market', 'The short side: the trend and money flow', 'Shown for you to read, not counted', 'Where each number comes from']);
  assert.equal(d.layersGaugeDetail('nope', input, breadth), null);
  assert.equal(typeof d.layersGaugeEachWords, 'undefined', 'the record in words is gone with the history lines');
});

/* The event alarm (owner 2026-12-27: "even though the fear will lead you to buy a stock, the fear is actually real, and
   the potential for the stock to go down further is real ... Can you incorporate that as a major gauge?"). */
const withFar = (input, far, at = '2026-12-24') => { const i = J_(input); i.market.vix.t = ['2026-12-23', '2026-12-24']; if (far != null) i.market.vix3m = { t: ['2026-12-23', at], c: [far + 1, far] }; return i; };
test('the event alarm: the VIX over its 3-month version of the same day, Watch past 0.95 and Alarm past 1.00 on the figure as printed', () => {
  const d = load(), E = d.LAYERS_GAUGES.events;
  assert.deepEqual(J_([E.scale, E.watch, E.alarm, E.hold, E.words]), [[[0.9, 0], [0.95, -20], [1, -47], [1.1, -73], [1.2, -100]], 0.95, 1, 47, ['Calm', 'Watch', 'Alarm']]);
  assert.ok(Object.isFrozen(E) && Object.isFrozen(E.scale) && E.why.length === 3 && E.why.every(w => w.length <= 44));
  const at = (vix, far) => d.layersEventAlarm(withFar(inputOf({ vix, fg: 50 }), far));
  assert.deepEqual(J_(at(14.82, 18.71)), { at: '2026-12-24', vix: 14.82, vix3m: 18.71, ratio: 0.79, text: '0.79', needle: 0, level: 0, word: 'Calm', why: E.why[0] });
  /* the edges belong to the calmer side: 0.95 is still Calm, 1.00 still Watch */
  assert.deepEqual(J_([at(19, 20), at(19.2, 20), at(20, 20), at(20.2, 20)].map(x => [x.text, x.word, x.needle])), [['0.95', 'Calm', -20], ['0.96', 'Watch', -25], ['1.00', 'Watch', -47], ['1.01', 'Alarm', -50]]);
  /* ...and they are read on the figure as printed: 1.004 prints 1.00 and is not an alarm */
  assert.deepEqual(J_([at(20.08, 20), at(20.12, 20)].map(x => [x.text, x.level])), [['1.00', 1], ['1.01', 2]]);
  assert.deepEqual(J_([at(24, 20), at(30, 20), at(12, 20)].map(x => x.needle)), [-100, -100, 0], 'the dial stops at its ends and never leans buy');
  /* no 3-month close for the scored day is no reading, never another day's */
  const none = { at: '2026-12-24', vix: 20, vix3m: null, ratio: null, text: '—', needle: null, level: null, word: null, why: null };
  assert.deepEqual(J_(d.layersEventAlarm(withFar(inputOf({ vix: 20, fg: 50 }), null))), none);
  assert.deepEqual(J_(d.layersEventAlarm(withFar(inputOf({ vix: 20, fg: 50 }), 15, '2026-12-22'))), none, 'a 3-month series that ends on another day');
  assert.deepEqual(J_(d.layersEventAlarm({})), { ...none, at: null, vix: null });
  /* ...and the VIX too must be the scored close's own: a VIX series that ends a day early is no reading, whatever that day said
     (45 over 36 on the 23rd would be an Alarm), and so is an input with no dates on its VIX */
  const early = withFar(inputOf({ vix: 45, fg: 50 }), 36); early.market.vix.t = ['2026-12-22', '2026-12-23']; early.market.vix3m.t = ['2026-12-22', '2026-12-23'];
  assert.deepEqual(J_(d.layersEventAlarm(early)), { ...none, vix: null }, 'both series end the day before the scored close');
  const late = withFar(inputOf({ vix: 45, fg: 50 }), 36); late.market.vix.t = ['2026-12-23', '2026-12-26']; late.market.vix3m.t = ['2026-12-23', '2026-12-26'];
  assert.deepEqual(J_(d.layersEventAlarm(late)), { ...none, vix: null }, 'nor a day after it');
  assert.deepEqual(J_(d.layersEventAlarm({ ...inputOf({ vix: 45, fg: 50 }), market: { ...inputOf({ vix: 45, fg: 50 }).market, vix3m: { t: ['2026-12-24'], c: [36] } } })), { ...none, vix: null, vix3m: 36 }, 'a VIX with no dates cannot be placed on the scored close');
  const badDay = withFar(inputOf({ vix: 45, fg: 50 }), 36); badDay.asOf = 'today';
  assert.deepEqual(J_(d.layersEventAlarm(badDay)), { ...none, at: null, vix: null });
  /* the demo input carries its own, an ordinary day */
  const demo = d.layersEventAlarm(d.buildDemoLayersInput(new d.Date()));
  assert.deepEqual([demo.text, demo.word], ['0.89', 'Calm']);
});
test('while the event alarm is on, the big needle is held at the top of Lean buy; the sum, its shade\'s record and the lines say so', () => {
  const d = load(), G = d.LAYERS_GAUGES, REC = d.LAYERS_GAUGES_RECORD;
  /* panic: VIX 45 (needle +100), breadth 5 (+100), Fear & Greed 5 (+100): the sum is +100 */
  const panic = inputOf({ vix: 45, fg: 5 }), on = d.layersGauges(withFar(panic, 36), 5), off = d.layersGauges(withFar(panic, 50), 5), noFar = d.layersGauges(withFar(panic, null), 5);
  assert.deepEqual([on.events.word, on.sum, on.sumWord, on.big, on.word, on.zone, on.held], ['Alarm', 100, 'Strong buy', 47, 'Lean buy', 4, true]);
  /* yesterday's alarm holds nothing today: the same panic with both series ending the day before the scored close */
  const stale = withFar(panic, 36); stale.market.vix.t = ['2026-12-22', '2026-12-23']; stale.market.vix3m.t = ['2026-12-22', '2026-12-23'];
  const old = d.layersGauges(stale, 5);
  assert.deepEqual([old.events.level, old.big, old.held], [null, 100, false], 'an alarm read on another close holds nothing');
  assert.deepEqual(J_([on.record, on.note, on.recordZone]), J_([REC.zones[6], REC.notes[6], 6]), 'the record is the sum\'s own shade: those are the days measured');
  assert.deepEqual([off.events.word, off.sum, off.big, off.word, off.held], ['Calm', 100, 100, 'Strong buy', false]);
  assert.deepEqual([noFar.events.level, noFar.big, noFar.held], [null, 100, false], 'no reading holds nothing');
  const watch = d.layersGauges(withFar(panic, 46), 5);
  assert.deepEqual([watch.events.text, watch.events.word, watch.big, watch.held], ['0.98', 'Watch', 100, false], 'a Watch warns and holds nothing');
  assert.deepEqual(J_([on.buy, on.parts.buyV, on.list.map(x => x.needle)]), J_([off.buy, off.parts.buyV, off.list.map(x => x.needle)]), 'the hold changes the big needle only');
  /* the hold starts PAST its mark: a sum standing on it is not held (VIX 30 alone gives 36.5, shown +37) */
  const mild = withFar(inputOf({ vix: 30, fg: 50 }), 25), at = hold => d.layersGauges(mild, 55, { ...G, events: { ...G.events, hold } });
  assert.deepEqual([at(47).events.word, at(47).sum, at(47).big, at(47).held], ['Alarm', 37, 37, false]);
  assert.deepEqual([at(37).big, at(37).held, at(36).big, at(36).held], [37, false, 36, true]);
  /* the alarm never holds the short side */
  const down = d.layersGauges(withFar(inputOf({ vix: 20, fg: 50, was: 100, now: 92 }), 15), 55);
  assert.ok(down.events.level === 2 && down.big < 0 && down.big === down.sum && !down.held);
  /* the record behind the hold: on and off add up to every day measured, buy days to their own count */
  const R = REC.events;
  assert.deepEqual([R.from, R.on.days + R.off.days, R.buyOn.days + R.buyOff.days], ['2006-07-17', 5122, 279]);
  assert.ok(R.on.fell10 > R.off.fell10 && R.buyOn.fell10 > R.buyOff.fell10 && R.buyOn.worst < R.buyOff.worst);
  /* the big gauge's lines: the sum as summed, then the hold, then the shade the needle is shown in */
  const big = d.layersGaugeDetail('big', withFar(panic, 36), 5).sections, need = big.find(s => s.h === 'The big needle').rows;
  assert.deepEqual(J_(need.map(r => [r.k, r.v])), [['Buy side 100.00 minus short side 0.00, rounded to a whole point', '+100'],
    ['The event alarm is on (the VIX is 1.25 times its 3-month version), so the needle is held at the top of Lean buy', '+47'], ['That falls in the shade above +20, up to +47', 'Lean buy']]);
  assert.deepEqual(J_(big[2].rows.slice(1).map(r => [r.k, r.v])), [['The big needle today', '+47: Lean buy'], ['Held by the event alarm: fear alone would read +100, Strong buy', 'held']]);
  assert.equal(d.layersGaugeDetail('big', withFar(panic, 50), 5).sections.find(s => s.h === 'The big needle').rows.length, 2, 'no hold line on a calm day');
  assert.deepEqual(J_(big.at(-1).rows.slice(-3).map(r => r.k)), ['Event alarm: the 3-month VIX close', 'Event alarm: the VIX over its 3-month version', 'Each small needle, the two sides and the big needle']);
});
test('the event alarm\'s detail: the same four plain parts, its two closes with their date, and what it does to the big needle', () => {
  const d = load(), G = d.LAYERS_GAUGES, A = d.LAYERS_GAUGE_ABOUT.events, panic = inputOf({ vix: 45, fg: 5 });
  const of = (inp, br) => d.layersGaugeDetail('events', inp, br), S = of(withFar(panic, 36), 5).sections;
  assert.deepEqual(J_(S.map(s => s.h)), ['What it is', 'The idea behind it', 'What the numbers mean', 'On the dial', 'The news watch', 'Where each number comes from']);
  assert.deepEqual(J_([S[0].rows, S[1].rows, S[2].rows[0]]), [[{ k: A.what, note: true }], [{ k: A.idea, note: true }], { k: A.read, note: true }]);
  assert.deepEqual(J_(S[2].rows.slice(1)), [{ k: 'VIX close', d: '2026-12-24', v: '45.00' }, { k: '3-month VIX close', d: '2026-12-24', v: '36.00' },
    { k: 'The VIX divided by its 3-month version', d: '2026-12-24', v: '1.25', reading: true }, { k: 'In plain words', v: G.events.why[2], words: true }]);
  assert.deepEqual(J_(S[3].rows.map(r => [r.k, r.v])), [['Straight up is 0.90 or lower (calm), far left (!) is 1.20 or higher. Green in the middle means no trouble; it never leans buy', '0 to −100'],
    ['Today\'s 1.25 is at or past the end of the dial (1.20)', 'needle at −100'], ['Up to 0.95 is Calm, above it Watch, and above 1.00 the Alarm is on', 'Alarm'],
    ['While it says Alarm, the big needle is held at +47, the top of Lean buy, however much fear adds', 'holding: +100 shown as +47']]);
  assert.ok(S[4].rows.length === 1 && S[4].rows[0].note && /reads the market only/.test(S[4].rows[0].k) && /News watch beside it/.test(S[4].rows[0].k), 'it says what it cannot see and points at the news watch');
  assert.deepEqual(J_(S[5].rows.map(r => r.k)), ['The VIX close', 'The 3-month VIX close', 'The VIX over its 3-month version', 'The needle and its lean']);
  /* in between two marks, calm, and an alarm with nothing to hold */
  const calm = of(withFar(inputOf({ vix: 19.4, fg: 50 }), 20), 55).sections[3].rows;
  assert.deepEqual(J_(calm.slice(1).map(r => [r.k, r.v])), [['Today\'s 0.97 falls between 0.95 (marked −20 on the dial) and 1.00 (marked −47)', 'needle at −31'], ['Up to 0.95 is Calm, above it Watch, and above 1.00 the Alarm is on', 'Watch'],
    ['While it says Alarm, the big needle is held at +47, the top of Lean buy, however much fear adds', 'not holding today']]);
  assert.equal(of(withFar(inputOf({ vix: 30, fg: 50 }), 25), 55).sections[3].rows[3].v, 'on, nothing to hold');
  /* no 3-month close: the explanations stand and every figure says so */
  const none = of(withFar(panic, null), 5).sections;
  assert.deepEqual(J_(none[2].rows.slice(1).map(r => [r.k, r.d == null, r.v])), [['VIX close', false, '45.00'], ['3-month VIX close: none for this close', true, '—'], ['The VIX divided by its 3-month version', true, '—'], ['In plain words', true, 'No reading today.']]);
  assert.deepEqual(J_(none[3].rows.slice(1).map(r => r.v)), ['—', '—', '—']);
  /* no history in it either */
  for (const s of S) for (const r of s.rows) assert.doesNotMatch(r.k + ' ' + (r.v || ''), /\bspells?\b|\bsessions?\b|any day|rose \d+%|since \d{4}|\d{4} to \d{4}/, r.k);
});

test('money flow is price WITH volume: the close within the day\'s range, weighted by that day\'s volume', () => {
  const d = load(), F = d.lyMoneyFlow;
  const bars = rows => ({ h: rows.map(r => r[0]), l: rows.map(r => r[1]), c: rows.map(r => r[2]), v: rows.map(r => r[3]) });
  /* every close at the high is +100, at the low −100, in the middle 0, whatever the volume */
  near(F(bars([[11, 10, 11, 5], [12, 11, 12, 9]]), 2), 100); near(F(bars([[11, 10, 10, 5], [12, 11, 11, 9]]), 2), -100); near(F(bars([[11, 10, 10.5, 5], [12, 10, 11, 9]]), 2), 0);
  /* the same two closes, one at the high and one at the low: the heavier day decides (price alone would say 0) */
  near(F(bars([[11, 10, 11, 900], [11, 10, 10, 100]]), 2), 80, 'strong close on the heavy day');
  near(F(bars([[11, 10, 11, 100], [11, 10, 10, 900]]), 2), -80, 'weak close on the heavy day');
  /* only the last n sessions count, and a day with no range adds its volume and no flow */
  near(F(bars([[11, 10, 10, 1e9], [11, 10, 11, 50], [10, 10, 10, 50]]), 2), 50);
  /* no reading without n whole bars, without volume, or with a hole */
  for (const s of [null, {}, bars([[11, 10, 11, 5]]), { h: [11, 11], l: [10, 10], c: [11, 11] }, bars([[11, 10, 11, 5], [11, 10, null, 5]]), bars([[11, 10, 11, 0], [11, 10, 11, 0]])]) assert.ok(Number.isNaN(F(s, 2)));
  /* the gauge: cyclicals' flow minus staples', and its text is points, signed, never a percent */
  const input = d.buildDemoLayersInput(new d.Date()), set = (s, to) => { for (let i = s.c.length - 21; i < s.c.length; i++) s.c[i] = to === 'h' ? s.h[i] : to === 'l' ? s.l[i] : (s.h[i] + s.l[i]) / 2; };
  set(input.funds.XLY, 'h'); set(input.funds.XLP, 'l');
  let t = d.layersGauges(input, 50).list.find(x => x.k === 'cyclicals'); near(t.raw, 200); assert.deepEqual([t.needle, t.text, t.why], [100, '+200.0', 'Money is moving into cyclicals over staples.']);
  set(input.funds.XLY, 'l'); set(input.funds.XLP, 'h');
  t = d.layersGauges(input, 50).list.find(x => x.k === 'cyclicals'); assert.deepEqual([t.needle, t.text, t.why], [-100, '−200.0', 'Money is leaving cyclicals for staples.']);
  set(input.funds.XLY, 'm'); set(input.funds.XLP, 'm');
  t = d.layersGauges(input, 50).list.find(x => x.k === 'cyclicals'); assert.deepEqual([t.needle, t.text, t.why], [0, '0.0', 'Money flow is even between the two.']);
  delete input.funds.XLP.v;
  t = d.layersGauges(input, 50).list.find(x => x.k === 'cyclicals'); assert.deepEqual([t.needle, t.raw, t.text], [null, null, '—']);
  assert.equal(d.layersGaugeDetail('cyclicals', input, 50).sections[2].rows[5].v, '—', 'no volume, no figure');
});

/* ── The news watch (owner 2026-12-27: "look to the news ... Not like something that you think is likely to happen, but
   that's imminent"; "I have a global, national, sector ... before I pull the trigger on any trade") ───────────────── */
const NOW = Date.parse('2026-12-28T04:00:00Z');   /* 8:00 PM Pacific, Sunday Dec 27 */
const listOf = (alerts, over = {}) => ({ state: 'ok', at: '2026-12-28T03:50:00Z', today: '2026-12-27', days: 7, read: 40, feeds: [{ group: 'world', src: 'Wire A', n: 25 }, { group: 'us', src: 'Wire B', n: 15 }, { group: 'market', src: 'Wire C', n: null }], alerts, ...over });
const ev = (level, when, threat, what = 'An event', over = {}) => ({ level, sector: null, when, threat, what, h: 'Headline about ' + what, src: 'Wire A', url: 'https://example.com/a', ts: '2026-12-28T03:00:00Z', ...over });

test('the news watch: no list means no needle and no count, and it says why', () => {
  const d = load(), W = d.layersNewsWatch;
  const off = J_(W(null, null, NOW));
  assert.deepEqual([off.on, off.state, off.level, off.needle, off.text, off.why, off.alerts.length], [false, 'off', null, null, 'off', 'World, US and sector news: not connected.', 0]);
  /* a reading that failed with nothing kept: a dash, and the reason in plain words */
  for (const [state, words] of [['limit', 'Today\'s news reading limit is used up.'], ['feeds', 'No headline could be read just now.'], ['old', 'The news watch is not on the server yet.'],
    ['off', 'The news watch is off on the server.'], ['unconfigured', 'The news watch is off on the server.'], ['origin', 'Answers only the dashboard\'s own address.'], ['slow', 'The last reading of the news failed.'], ['anything else', 'The last reading of the news failed.']]) {
    const w = J_(W(null, state, NOW));
    assert.deepEqual([w.on, w.level, w.needle, w.text, w.why], [false, null, null, '—', words], state);
  }
  /* every phrase the tile can print is brief (S90 measures them in the tile; this keeps a new one from slipping in long) */
  const N_ = d.LAYERS_NEWS;
  for (const p of [...N_.why, N_.off, ...Object.values(N_.fail), N_.failAny, W(listOf([]), null, NOW + 23 * 3600000).why]) assert.ok(p.length <= 44, p);
  /* something that is not a list is not one: no state, no array, no time */
  for (const bad of [{}, { state: 'feeds', at: '2026-12-28T03:50:00Z', alerts: [] }, { state: 'ok', at: '2026-12-28T03:50:00Z' }, { state: 'ok', at: 'yesterday', alerts: [] }]) assert.equal(W(bad, null, NOW).on, false);
});

test('the news watch: three positions, threats first, counted at his three levels', () => {
  const d = load(), W = d.layersNewsWatch;
  const quiet = J_(W(listOf([]), null, NOW));
  assert.deepEqual([quiet.on, quiet.level, quiet.word, quiet.needle, quiet.text, quiet.why], [true, 0, 'Quiet', 0, '0', 'No imminent event in the headlines read.']);
  const ahead = J_(W(listOf([ev('us', '2026-12-29', false), ev('sector', '2026-12-30', false, 'A ruling', { sector: 'Energy' })]), null, NOW));
  assert.deepEqual([ahead.level, ahead.word, ahead.needle, ahead.text, ahead.threats, ahead.counts], [1, 'Events ahead', -50, '2', 0, { world: 0, us: 1, sector: 1 }]);
  const hot = J_(W(listOf([ev('world', 'now', true, 'Strikes'), ev('us', '2026-12-29', false), ev('us', '2026-12-31', false)]), null, NOW));
  assert.deepEqual([hot.level, hot.word, hot.needle, hot.text, hot.threats, hot.counts], [2, 'Threat', -100, '3', 1, { world: 1, us: 2, sector: 0 }]);
  assert.deepEqual([hot.at, hot.read, hot.days, hot.stale, hot.note], ['19:50 PT', 40, 7, false, null]);
  assert.deepEqual(hot.alerts.map(a => [a.what, a.whenWord, a.threat, a.ago]), [['Strikes', 'Under way now', true, '1 h ago'], ['An event', 'Tue, Dec 29', false, '1 h ago'], ['An event', 'Thu, Dec 31', false, '1 h ago']]);
  assert.deepEqual(hot.feeds, [{ group: 'world', src: 'Wire A', n: 25 }, { group: 'us', src: 'Wire B', n: 15 }, { group: 'market', src: 'Wire C', n: null }]);
  /* the days read against the list's own Pacific day, across a month's end */
  const N = d.layersNewsWhen;
  assert.deepEqual([N('now', '2026-12-27'), N('2026-12-27', '2026-12-27'), N('2026-12-28', '2026-12-27'), N('2026-12-29', '2026-12-27'), N('2027-01-01', '2026-12-31'), N('2027-01-03', '2026-12-31'), N('soon', '2026-12-27')],
    ['Under way now', 'Today', 'Tomorrow', 'Tue, Dec 29', 'Tomorrow', 'Sun, Jan 3', '']);
});

test('the news watch: the page asks again a minute after the server\'s kept reading runs out, never on a fixed timer', () => {
  const d = load(), next = d.layersNewsNext, M = 60000, T = Date.parse('2026-12-28T15:00:00Z'), at = ms => new Date(ms).toISOString();
  const ok = ms => ({ state: 'ok', at: at(ms), alerts: [] });
  assert.equal(next(ok(T - 10000), null, T), 31 * M - 10000, 'a reading made 10 s ago: the kept answer runs out in 29 min 50 s, so ask a minute after that');
  assert.equal(next(ok(T - 20 * M), null, T), 11 * M, 'a reading another tab caused 20 minutes ago: ask when ITS 30 minutes are over, not in 30 more');
  assert.equal(next(ok(T - 45 * M), null, T), M, 'never sooner than a minute');
  assert.equal(next(ok(T + 10 * M), null, T), 31 * M, 'a reading stamped ahead of this clock: never longer than the full span');
  assert.equal(next(ok(T - 20 * M), at(T - 20 * M), T), 31 * M, 'the same reading as last time (the clocks disagree): the full span, not a request every minute');
  for (const w of [null, undefined, {}, { state: 'limit', at: at(T - 20 * M) }, { state: 'ok' }, { state: 'ok', at: 'soon' }, { state: 'ok', at: 5 }])
    assert.equal(next(w, null, T), 31 * M, 'a failure or an answer with no usable time waits the full span: ' + JSON.stringify(w));
  assert.equal(next(ok(T), null, NaN), 31 * M);
  assert.deepEqual([d.LAYERS_NEWS.pollMin, d.LAYERS_NEWS.pollSlackSec], [30, 60]);
});
test('the news watch: an old list never reads as today\'s, and a failed reading keeps the last list with its time', () => {
  const d = load(), W = d.layersNewsWatch, list = listOf([ev('world', 'now', true, 'Strikes')]);
  /* 120 minutes old still counts; a minute more does not: no needle, no word, the list kept for the click-through */
  const edge = J_(W(list, null, Date.parse('2026-12-28T05:50:00Z'))), old = J_(W(list, null, Date.parse('2026-12-28T05:51:00Z')));
  assert.deepEqual([edge.level, edge.stale, edge.state], [2, false, 'ok']);
  assert.deepEqual([old.on, old.level, old.word, old.needle, old.stale, old.state, old.text, old.alerts.length, old.why], [true, null, null, null, true, 'stale', '1', 1, 'Last read 2 h ago: too old to count.']);
  const quietOld = J_(W(listOf([]), null, Date.parse('2026-12-28T09:00:00Z')));
  assert.deepEqual([quietOld.level, quietOld.word, quietOld.stale], [null, null, true], 'an old Quiet is not Quiet');
  /* the latest reading failed: the list stands, and the note says so */
  const kept = J_(W(list, 'limit', NOW));
  assert.deepEqual([kept.on, kept.level, kept.text, kept.note], [true, 2, '1', 'Today\'s news reading limit is used up.']);
});

test('the news watch: the page trusts nothing in a list', () => {
  const d = load(), W = d.layersNewsWatch;
  const w = J_(W(listOf([
    ev('world', 'now', true, 'Kept'),
    ev('galaxy', 'now', true, 'Unknown level'), ev('us', 'next week', false, 'No real day'), ev('us', '2026-12-29', false, ''), ev('us', '2026-12-29', false, 'No headline', { h: '' }), null, 'text',
    ev('us', '2026-12-29', 'yes', 'Threat that is not a boolean'),
    ev('us', '2026-12-29', false, 'Plain http', { url: 'http://example.com/a' }), ev('us', '2026-12-29', false, 'A script', { url: 'javascript:alert(1)' }), ev('us', '2026-12-29', false, 'A space', { url: 'https://example.com/a b' }),
    ev('sector', '2026-12-30', false, '  spaced \n out  ', { sector: ' Energy ', src: '', ts: 'no time' }),
  ]), null, NOW));
  assert.deepEqual(w.alerts.map(a => a.what), ['Kept', 'Threat that is not a boolean', 'Plain http', 'A script', 'A space', 'spaced out']);
  assert.deepEqual(w.alerts.map(a => a.url), ['https://example.com/a', 'https://example.com/a', null, null, null, 'https://example.com/a']);
  assert.deepEqual([w.threats, w.alerts[1].threat, w.counts], [1, false, { world: 1, us: 4, sector: 1 }]);
  assert.deepEqual([w.alerts[5].sector, w.alerts[5].src, w.alerts[5].ago], ['Energy', 'source not named', null]);
  /* never more than twelve, and an over-long line is cut */
  const many = J_(W(listOf(Array.from({ length: 20 }, (_, i) => ev('us', '2026-12-29', false, 'Event ' + i + ' ' + 'x'.repeat(200)))), null, NOW));
  assert.deepEqual([many.alerts.length, many.text, many.counts.us, many.alerts[0].what.length], [12, '12', 12, 120]);
});

test('the news watch: its click-through lists the events by level, each with its real headline, and names its sources', () => {
  const d = load(), W = d.layersNewsWatch, D = d.layersNewsDetail;
  const w = W(listOf([ev('world', 'now', true, 'Strikes'), ev('us', '2026-12-29', false, 'Rate decision', { url: null }), ev('sector', '2026-12-30', false, 'A ruling', { sector: 'Health Care' })]), null, NOW);
  const S = J_(D(w).sections);
  assert.deepEqual(S.map(s => s.h), ['What it is', 'The idea behind it', 'What the numbers mean', 'World', 'United States', 'Sectors', 'Where each thing comes from']);
  assert.deepEqual(S[2].rows.slice(1).map(r => [r.k, r.v]), [['Events listed', '3'], ['World', '1'], ['United States', '1'], ['Sectors', '1'], ['Of them, threats to stocks', '1'], ['Read at', '19:50 PT, 40 headlines'], ['In plain words', 'A threat to stocks is under way or due.']]);
  assert.deepEqual(S[3].rows, [{ k: 'Strikes', v: 'Under way now', tag: 'Threat', threat: true, sector: null, link: { h: 'Headline about Strikes', url: 'https://example.com/a', by: 'Wire A, 1 h ago' } }]);
  assert.deepEqual([S[4].rows[0].tag, S[4].rows[0].link.url, S[4].rows[0].v], ['Scheduled', null, 'Tue, Dec 29']);
  assert.deepEqual([S[5].rows[0].sector, S[5].rows[0].v], ['Health Care', 'Wed, Dec 30']);
  assert.deepEqual(S[6].rows.slice(0, 3).map(r => [r.k, r.v]), [['Wire A (world news)', '25 headlines'], ['Wire B (US news)', '15 headlines'], ['Wire C (market news)', 'could not be read']]);
  assert.match(S[6].rows[4].v, /An AI model \(Claude\).*can miss an event or misjudge one/);
  assert.match(S[2].rows[0].k, /warns only: it never moves the big needle/);
  /* a level with nothing says so; a quiet list shows all three empty */
  const quiet = J_(D(W(listOf([]), null, NOW)).sections);
  assert.deepEqual(quiet.slice(3, 6).map(s => s.rows.map(r => r.k)), [['Nothing listed.'], ['Nothing listed.'], ['Nothing listed for a single sector.']]);
  /* no list: the explanation and the reason, no levels, nothing invented */
  const off = J_(D(W(null, null, NOW)).sections);
  assert.deepEqual(off.map(s => s.h), ['What it is', 'The idea behind it', 'What the numbers mean', 'Where each thing comes from']);
  assert.deepEqual(off[2].rows.slice(1).map(r => r.v), ['World, US and sector news: not connected.']);
  /* a kept list after a failed reading says which list it is */
  const kept = J_(D(W(listOf([]), 'feeds', NOW)).sections);
  assert.equal(kept[2].rows[kept[2].rows.length - 1].k, 'No headline could be read just now. The list below is the last one read, at 19:50 PT.');
});

test('the demo\'s news list is made up and says so: no links, every line marked Demo', () => {
  const d = load(), demo = J_(d.layersDemoWatch(NOW)), w = J_(d.layersNewsWatch(demo, null, NOW));
  assert.deepEqual([w.level, w.text, w.counts, w.threats], [2, '4', { world: 1, us: 2, sector: 1 }, 1]);
  for (const a of w.alerts) { assert.equal(a.url, null); assert.match(a.what, /^Demo: /); assert.match(a.h, /^Demo headline: /); assert.match(a.src, /^Demo /); }
  /* in the server's own order: dangers first, then the soonest */
  assert.deepEqual(w.alerts.map(a => [a.level, a.whenWord]), [['world', 'Under way now'], ['us', 'Tue, Dec 29'], ['sector', 'Wed, Dec 30'], ['us', 'Thu, Dec 31']]);
});

test('the news watch says so when it has no list to show: reading now, failed, or too old, never a blank', () => {
  const d = load(), N = d.LAYERS_NEWS, list = listOf([ev('world', 'now', true, 'Strikes')]);
  /* the page has asked and holds nothing yet */
  const wait = d.layersNewsWatch(null, 'loading', NOW);
  assert.deepEqual([wait.on, wait.state, wait.why, wait.text, J_(wait.line)], [false, 'loading', 'Reading the news now.', '—', { kind: 'wait', text: 'Reading the news now.' }]);
  /* a failed reading with no list in hand is named, and is not an all-clear */
  for (const code of ['error', 'limit', 'feeds', 'old']) {
    const w = d.layersNewsWatch(null, code, NOW), words = N.fail[code] || N.failAny;
    assert.deepEqual(J_(w.line), { kind: 'none', text: words + ' This is not an all-clear.' }, code);
  }
  /* a list too old to count */
  const old = d.layersNewsWatch(list, null, NOW + 3 * 3600000);
  assert.equal(old.stale, true);
  assert.deepEqual(J_(old.line), { kind: 'none', text: 'The news was last read 3 h ago: too old to count. This is not an all-clear.' });
  /* nothing to say: the watch is off, or the list is fresh (with events, with none, or kept across a failed reading) */
  assert.equal(d.layersNewsWatch(null, null, NOW).line, null);
  assert.equal(d.layersNewsWatch(list, null, NOW).line, null);
  assert.equal(d.layersNewsWatch(listOf([]), null, NOW).line, null);
  assert.equal(d.layersNewsWatch(list, 'error', NOW).line, null);
});

/* ── v38: one label, and the gauge drawn large in its list ── */
test('ONE label says what a gauge counts for in the big needle right now, never names a side, and follows the needle', () => {
  const d = load(), G = d.LAYERS_GAUGES, f = d.layersGaugeCounts, tt = c => [c.text, c.tone];
  /* fear with a broken trend: the three fear gauges lean buy and count, the trend gauge leans short and counts */
  const g = d.layersGauges(inputOf({ vix: 30, fg: 20, was: 100, now: 90 }), 30);
  const labels = Object.fromEntries(g.list.map(t => [t.k, tt(t.counts)]));
  assert.deepEqual(labels, { vix: ['counts 50%', 'buy'], breadth: ['counts 25%', 'buy'], fearGreed: ['counts 25%', 'buy'], stoch: ['counts 0%', 'zero'], spx200: ['counts 0%', 'zero'],
    cross: ['counts 70%', 'short'], year: ['counts 0%', 'zero'], junk: ['counts 0%', 'zero'], cyclicals: ['counts 0% now', 'zero'] });
  assert.equal(Object.keys(G.buy).reduce((s, k) => s + G.buy[k], 0), 100);
  assert.deepEqual([G.short.cross, G.short.cyclicals], [70, 30]);
  /* v39: Cyclicals feeds the short side. Money leaving (−30 points reads −73) counts, in red; money coming in or even
     does not, in grey; and with the funds missing the trend gauge carries the whole short side */
  const out = d.layersGauges(inputOf({ vix: 30, fg: 20, was: 100, now: 90, cyc: -30 }), 30), cyOut = out.list.find(t => t.k === 'cyclicals');
  assert.deepEqual(tt(cyOut.counts), ['counts 30%', 'short']);
  assert.equal(cyOut.counts.why, '30% of its lean comes off the big needle: −21.90 points today.');
  assert.deepEqual(tt(d.layersGauges(inputOf({ vix: 30, fg: 20, cyc: 30 }), 30).list.find(t => t.k === 'cyclicals').counts), ['counts 0% now', 'zero']);
  const bare = d.layersGauges(inputOf({ vix: 30, fg: 20, was: 100, now: 90, cyc: null }), 30);
  assert.deepEqual([tt(bare.list.find(t => t.k === 'cross').counts), tt(bare.list.find(t => t.k === 'cyclicals').counts)], [['counts 100%', 'short'], ['counts 0% now', 'zero']]);
  assert.match(bare.list.find(t => t.k === 'cyclicals').counts.why, /^No reading today, so it is left out\. It counts 30% of its lean while it leans short\.$/);
  /* the owner's case (2026-12-28): the VIX leans red on a calm day, so its label must not say buy, nor count */
  const calm = d.layersGauges(inputOf({ vix: 14.8, fg: 80, was: 100, now: 110 }), 80);
  for (const k of ['vix', 'breadth', 'fearGreed', 'cross', 'cyclicals']) {
    const t = calm.list.find(x => x.k === k), shortSide = k === 'cross' || k === 'cyclicals';
    assert.ok(shortSide ? t.needle >= 0 : t.needle < 0, k + ' leans away from the way it feeds: ' + t.needle);
    assert.deepEqual(tt(t.counts), ['counts 0% now', 'zero'], k);
    assert.match(t.counts.why, shortSide ? new RegExp('^It counts only while it leans short \\(' + G.short[k] + '% of its lean\\)\\. It does not lean short today, so it adds nothing\\.$') : /^It counts only while it leans buy \(\d+% of its lean\)\. It does not lean buy today, so it adds nothing\.$/);
  }
  assert.equal(calm.buy, 0);
  /* no label of any gauge, on any day, names a side; and a label that counts wears the colour its needle leans */
  for (const day of [g, calm]) for (const t of day.list) {
    assert.doesNotMatch(t.counts.text, /buy|short/i, t.k);
    assert.match(t.counts.text, /^counts (\d+%|0% now)$/, t.k);
    if (t.counts.tone !== 'zero') assert.equal(t.counts.tone, t.needle > 0 ? 'buy' : 'short', t.k);
    if (t.counts.tone === 'zero' && t.side) assert.ok(t.needle == null || (t.side === 'buy' ? t.needle <= 0 : t.needle >= 0), t.k);
  }
  /* the sentence for the list names what it adds today, to two decimals, the same figure the big needle is summed from */
  const vix = g.list.find(t => t.k === 'vix'), part = g.parts.buy.find(p => p.k === 'vix');
  assert.equal(vix.counts.why, '50% of its lean goes into the big needle: +' + part.adds.toFixed(2) + ' points today.');
  assert.equal(g.list.find(t => t.k === 'cross').counts.why, '70% of its lean comes off the big needle: −' + g.parts.short[0].adds.toFixed(2) + ' points today.');
  assert.equal(g.list.find(t => t.k === 'year').counts.why, 'Shown for you to read. It never moves the big needle.');
  /* a missing reading re-bases the rest: the label shows today's share; the missing gauge counts nothing now */
  const noVix = d.layersGauges(inputOf({ fg: 20 }), 30);
  assert.deepEqual(tt(noVix.list.find(t => t.k === 'breadth').counts), ['counts 50%', 'buy']);
  assert.deepEqual(tt(noVix.list.find(t => t.k === 'vix').counts), ['counts 0% now', 'zero']);
  assert.match(noVix.list.find(t => t.k === 'vix').counts.why, /^No reading today, so it is left out\./);
  /* a needle standing at 0 feeds nothing */
  assert.deepEqual(tt(f({ side: 'buy', weight: 50, needle: 0 }, { share: 50, adds: 0 })), ['counts 0% now', 'zero']);
  assert.deepEqual(tt(f(null)), ['counts 0%', 'zero']);
  /* the event alarm adds nothing: a cap only while it holds the big needle */
  assert.deepEqual([tt(f({ cap: true })), tt(f({ cap: false }))], [['counts as a cap', 'cap'], ['counts 0% now', 'zero']]);
  assert.deepEqual(tt(g.cap), ['counts 0% now', 'zero']);
  const held = d.layersGauges(withFar(inputOf({ vix: 40, fg: 5, was: 100, now: 110 }), 30), 5);
  assert.equal(held.held, true);
  assert.deepEqual(tt(held.cap), ['counts as a cap', 'cap']);
  assert.equal(held.cap.why, 'It adds nothing itself. Its alarm is on, so it holds the big needle at +47.');
});

test('a mark on the large dial drops its idle zeros and nothing else', () => {
  const m = load().layersGaugeMark;
  assert.deepEqual(['10.0', '18.0', '−10.00%', '+2.50%', '+0.00%', '0.00%', '−40.0', '0.0', '95%', '100', '+7.25%', '1.20', '−0.50%'].map(m),
    ['10', '18', '−10%', '+2.5%', '0%', '0%', '−40', '0', '95%', '100', '+7.25%', '1.2', '−0.5%']);
});

/* v40 (the owner, 2026-12-28, on the large Fear & Greed dial: "Put some more info on the gauge itself. Tell me what
   these numbers mean." and "You could just use one word, say greed on one side, and then say fear on the other side.
   And then the highest number, just say max next to that number."): every large dial carries one word for each side,
   says max at its highest number and min at its lowest, and has one sentence on what its numbers are. */
test('every large dial says what its numbers mean: one word a side, max at its highest number, min at its lowest, and one sentence', () => {
  const d = load(), G = d.LAYERS_GAUGES, input = inputOf({ vix: 30, fg: 20, was: 100, now: 90 });
  const keys = ['big', ...G.list.map(g => g.k), 'events', 'news'];
  assert.deepEqual(Object.keys(d.LAYERS_GAUGE_SAY).sort(), keys.slice().sort(), 'one entry per dial, none left over');
  const PLAIN = /\bspells?\b|\bsessions?\b|[Nn]eedle past|any day|\bhalves\b|rose \d+%|since 2010|\d{4} to \d{4}/;
  for (const k of keys) {
    const dl = (k === 'news' ? d.layersNewsDetail(d.layersNewsWatch(null, null, NOW)) : d.layersGaugeDetail(k, input, 30)).dial, say = dl.say;
    assert.deepEqual(J_(say), J_(d.layersGaugeSay(k)), k);
    assert.ok(typeof say.note === 'string' && say.note.length >= 40 && say.note.length <= 200 && /\.$/.test(say.note), k + ': ' + say.note);
    assert.doesNotMatch(say.note + ' ' + say.words.map(w => w[1]).join(' '), PLAIN, k);
    /* ONE word a side: a single word each, short enough for the top of the dial, left before right */
    assert.ok(say.words.length <= 2 && say.words.every(w => /^[A-Z][a-z]+$/.test(w[1]) && w[1].length <= 10), k + ': ' + say.words.map(w => w[1]));
    assert.deepEqual(J_(say.words.map(w => w[0])), [-50, 50].slice(0, say.words.length), k);
    /* max stands beside the HIGHEST number, one end of the scale, so only a dial that prints numbers says it (the
       needle position of that number), and its note says what max is */
    const nums = k === 'big' || k === 'news' ? null : (k === 'events' ? G.events.scale : G.list.find(x => x.k === k).scale);
    assert.equal(say.max, nums ? nums.find(p => p[0] === Math.max(...nums.map(q => q[0])))[1] : null, k);
    assert.ok(say.max === null || Math.abs(say.max) === 100, k + ': the highest number is an end of the scale');
    /* min stands beside the LOWEST number where that is the other end of the scale (the event alarm's lowest stands
       in the middle: no min there) */
    const low = nums ? nums.find(p => p[0] === Math.min(...nums.map(q => q[0])))[1] : null;
    assert.equal(say.min, low != null && Math.abs(low) === 100 ? low : null, k);
    assert.ok(say.min === null || say.min === -say.max, k + ': min stands at the end opposite max');
    assert.equal(/Max marks the highest number on the dial and min the lowest: the needle stops at each\.$/.test(say.note), say.min !== null, k);
    assert.equal(/Max marks the highest number on the dial: the needle stops there\.$/.test(say.note), say.max !== null && say.min === null, k);
  }
  const words = k => d.layersGaugeSay(k).words.map(w => w[1]);
  assert.deepEqual(J_(words('fearGreed')), ['Greed', 'Fear'], 'the owner\'s own two words, greed on the short side');
  assert.deepEqual(J_([words('vix'), words('breadth'), words('stoch'), words('spx200'), words('cross'), words('year'), words('junk'), words('cyclicals')]),
    [['Calm', 'Fear'], ['Strong', 'Weak'], ['Overbought', 'Oversold'], ['Below', 'Above'], ['Below', 'Above'], ['Loss', 'Gain'], ['Leading', 'Lagging'], ['Outflow', 'Inflow']]);
  /* every small gauge names both sides; the event alarm never leans buy and names only its left; the news dial's
     positions are words already; the big gauge names its two ends */
  for (const g of G.list) assert.equal(words(g.k).length, 2, g.k);
  assert.deepEqual(J_([words('events'), words('news'), words('big')]), [['Alarm'], [], ['Short', 'Buy']]);
  /* where the highest number stands: Fear & Greed's 95 and the Stochastic's 100 at the left end, the VIX's 40 at the right */
  assert.deepEqual(['fearGreed', 'stoch', 'breadth', 'junk', 'events', 'vix', 'spx200', 'cross', 'year', 'cyclicals'].map(k => d.layersGaugeSay(k).max), [-100, -100, -100, -100, -100, 100, 100, 100, 100, 100]);
  assert.deepEqual(['fearGreed', 'stoch', 'breadth', 'junk', 'events', 'vix', 'spx200', 'cross', 'year', 'cyclicals', 'big', 'news'].map(k => d.layersGaugeSay(k).min), [100, 100, 100, 100, null, -100, -100, -100, -100, -100, null, null]);
  assert.deepEqual(J_(d.layersGaugeSay('nothing')), { words: [], max: null, min: null, note: null });
});

test('every list carries its gauge for a large drawing: the needle, the scale\'s own values, the reading, the label', () => {
  const d = load(), G = d.LAYERS_GAUGES, input = inputOf({ vix: 30, fg: 20, was: 100, now: 90 });
  const g = d.layersGauges(input, 30);
  for (const t of g.list) {
    const dl = d.layersGaugeDetail(t.k, input, 30).dial, def = G.list.find(x => x.k === t.k);
    assert.deepEqual([dl.v, dl.kind, dl.text, dl.why, dl.counts, dl.face].map(J_), [t.needle, 'both', t.text, t.why, t.counts, def.unit].map(J_), t.k);
    /* one mark for each step of the scale, at that step's own needle */
    assert.deepEqual(J_(dl.marks.map(m => m[0])), J_(def.scale.map(p => p[1])), t.k);
    assert.equal(dl.marks.length, 9, t.k);
    assert.ok(dl.marks.every(m => typeof m[1] === 'string' && m[1].length && m[1].length <= 6), t.k + ': ' + dl.marks.map(m => m[1]));
    assert.equal(dl.word, t.needle == null ? 'No reading' : t.needle > 20 ? 'Leans buy' : t.needle < -20 ? 'Leans short' : 'No lean', t.k);
  }
  assert.deepEqual(J_(d.layersGaugeDetail('vix', input, 30).dial.marks), [[-100, '10'], [-73, '12'], [-47, '14'], [-20, '16'], [0, '18'], [20, '20'], [47, '25'], [73, '30'], [100, '40']]);
  /* the big gauge keeps its points and has no label of its own; a gauge with no reading has no needle */
  const big = d.layersGaugeDetail('big', input, 30).dial;
  assert.deepEqual([big.v, big.kind, big.marks, big.counts, big.word, big.face], [g.big, 'both', null, null, g.word, 'S&P 500']);
  assert.match(big.text, /^[+−]?\d+$/);
  const none = d.layersGaugeDetail('vix', inputOf({ fg: 20 }), 30).dial;
  assert.deepEqual([none.v, none.text, none.word, none.why], [null, '—', 'No reading', null]);
  /* the event alarm: one-sided, marks at the rules' own ratios; with no alarm it counts nothing now */
  const alarm = d.layersGaugeDetail('events', input, 30).dial;
  assert.deepEqual([alarm.kind, alarm.counts.text, J_(alarm.marks)], ['warn', 'counts 0% now', J_(G.events.scale.map(p => [p[1], p[0].toFixed(2)]))]);
  /* the news watch: three positions named in a word each, counted at nothing */
  const w = d.layersNewsDetail(d.layersNewsWatch(listOf([ev('world', 'now', true, 'Strikes'), ev('us', '2026-12-29', false, 'Rate decision')]), null, NOW)).dial;
  assert.deepEqual([w.v, w.kind, w.counts.text, w.text, w.word, J_(w.marks)], [-100, 'warn', 'counts 0%', '2', 'Threat', [[0, 'Quiet'], [-50, 'Events'], [-100, 'Threat']]]);
  const off = d.layersNewsDetail(d.layersNewsWatch(null, null, Date.now())).dial;
  assert.deepEqual([off.v, off.kind, off.word, off.counts.text, off.counts.why], [null, 'none', 'No reading', 'counts 0%', 'It warns only. It never moves the big needle.']);
});
