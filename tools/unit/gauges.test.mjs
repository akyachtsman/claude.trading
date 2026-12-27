/* Unit tests for the gauges (scripts/layers.js: LAYERS_GAUGES, LAYERS_GAUGES_RECORD, layersGaugeNeedle,
   layersGaugeZone, layersGaugeReadings, layersGauges; owner ruling U, rules v31).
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
   50-day average is `now`, its 200-day (150 × was + 50 × now) / 200 and its 12-month return now / was − 1. */
const inputOf = ({ vix, fg, was = 100, now = 100, fgAt = '2026-12-24' }) => {
  const spy = [...flat(was, 210), ...flat(now, 50)];
  return { asOf: '2026-12-24', market: { vix: vix == null ? undefined : { c: [20, vix] }, spy: { c: spy, a: spy, h: spy, l: spy } }, funds: {},
    fearGreed: fg == null ? [] : [{ d: '2026-12-01', v: 50 }, { d: fgAt, v: fg }] };
};

test('the gauge tables: thirteen gauges in four groups, every scale from one end to the other through 0, buy shares of 100, frozen', () => {
  const d = load(), G = d.LAYERS_GAUGES;
  assert.equal(d.LAYERS_RULES.version, 'v32');
  assert.equal(G.status, 'proposed', 'the weights are a proposal until the owner rules on them');
  assert.ok(Object.isFrozen(G) && Object.isFrozen(G.list) && Object.isFrozen(G.buy) && Object.isFrozen(G.zones));
  assert.deepEqual(J_(G.list.map(x => x.k)), ['vix', 'breadth', 'fearGreed', 'stoch', 'spx200', 'cross', 'year', 'junk', 'cyclicals', 'yield', 'dollar', 'oil', 'world']);
  assert.deepEqual(J_(G.groups), [['Mood', 4], ['Momentum', 3], ['Sentiment', 2], ['Macro', 4]]);
  assert.equal(G.groups.reduce((s, g) => s + g[1], 0), G.list.length);
  assert.deepEqual(J_(G.buy), { vix: 50, breadth: 25, fearGreed: 25 });
  assert.deepEqual(J_(G.short), { cross: 100 });
  assert.equal(Object.values(G.buy).reduce((a, b) => a + b, 0), 100);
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
  assert.deepEqual(J_(R.zones[5]), { days: 452, spells: 44, up: 71, avg: 2.7, trade: [71, 2.6, 10], since: [73, 2.9], sinceTrade: null });
  assert.deepEqual(J_(R.zones[0]), { days: 61, spells: 6, up: 34, avg: -2.5, trade: [57, 1.8, 18], since: [45, -1.7], sinceTrade: [45, 0.9] });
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
  near(N(S('yield'), 0.12), -20 - 0.02 / 0.15 * 27, 'the yield up 0.12, between +0.1 (−20) and +0.25 (−47)');
  near(N(S('dollar'), 0), 0, 'no change is straight up');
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
  assert.equal(a.record.days, 452); assert.match(a.note, /buy in parts/);
  const by = Object.fromEntries(a.list.map(g => [g.k, g]));
  assert.deepEqual([by.vix.needle, by.breadth.needle, by.fearGreed.needle, by.cross.needle], [73, 38, 81, 0]);
  assert.deepEqual([by.vix.side, by.vix.weight, by.breadth.weight, by.cross.side, by.cross.weight, by.oil.side, by.oil.weight], ['buy', 50, 25, 'short', 100, null, 0]);
  assert.deepEqual([by.vix.text, by.breadth.text, by.fearGreed.text, by.cross.text, by.oil.text, by.oil.needle], ['30.0', '32%', '12', '+0.00%', '—', null]);
  assert.equal(by.stoch.needle, 0, 'a flat range reads 50 on the stochastic: straight up');

  /* VIX 24.6 → 20 + 4.6/5 × 27 = 44.84; breadth 50 → 10; Fear & Greed 40 → 47 − 15/20 × 27 = 26.75: buy side 31.61.
     SPY 100 then 92: the 200-day is 98, the 50-day 92, so the averages stand 92/98 − 1 = −6.1224% apart:
     −73 − (6.1224 − 4)/4 × 27 = −87.33, the short side. 31.61 − 87.33 = −55.72. */
  const b = d.layersGauges(inputOf({ vix: 24.6, fg: 40, now: 92 }), 50);
  assert.deepEqual([b.buy, b.short, b.big, b.zone, b.word], [32, 87, -56, 1, 'Lean short']);
  const bb = Object.fromEntries(b.list.map(g => [g.k, g]));
  assert.deepEqual([bb.cross.text, bb.cross.needle, bb.spx200.text, bb.year.text], ['−6.12%', -87, '−6.12%', '−8.00%']);
  assert.equal(b.record.sinceTrade[0], 23, 'the red shade carries its short since 2010');

  /* a reading leaning the other way counts as 0, never as a minus: calm VIX and greedy breadth add nothing to buy,
     and averages the right way up add nothing to short */
  const c = d.layersGauges(inputOf({ vix: 12, fg: 80, now: 110 }), 85);
  assert.deepEqual([c.buy, c.short, c.big, c.word], [0, 0, 0, 'Neutral']);
});

test('a missing reading: the buy side is read on the others; without the short side or any buy reading there is no big needle', () => {
  const d = load();
  /* no Fear & Greed: (50 × 73 + 25 × 37.55) / 75 = 61.18 */
  const a = d.layersGauges(inputOf({ vix: 30 }), 32);
  assert.deepEqual([a.buy, a.big, a.word], [61, 61, 'Buy']);
  assert.deepEqual(J_(a.missing), ['Fear & Greed']);
  const noSpy = inputOf({ vix: 30, fg: 12 }); delete noSpy.market.spy;
  const b = d.layersGauges(noSpy, 32);
  assert.deepEqual([b.buy, b.short, b.big, b.zone, b.word, b.record], [66, null, null, null, null, null]);
  assert.deepEqual(J_(b.missing), ['50-day vs 200-day']);
  const c = d.layersGauges(inputOf({}), NaN);
  assert.deepEqual([c.buy, c.short, c.big], [null, 0, null]);
  assert.deepEqual(J_(c.missing), ['VIX', 'Breadth', 'Fear & Greed']);
  const e = d.layersGauges({}, NaN);
  assert.equal(e.big, null); assert.equal(e.list.length, 13);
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
  /* the owner's own example: a weak dollar helps stocks, a strong one leans short; and his remark on the first wording
     ("cuts profits earned abroad ... you have to relate that to our investing in U.S. stocks"): a Macro phrase names the US */
  for (const k of ['dollar', 'oil', 'world']) for (const side of ['short', 'buy']) assert.match(G.list.find(x => x.k === k).why[side], /\bUS\b/, k + ' ' + side + ' says what it means for US stocks');
  const dollar = G.list.find(x => x.k === 'dollar');
  assert.match(dollar.why.buy, /weaker dollar/); assert.match(dollar.why.short, /stronger dollar/);
  assert.ok(d.layersGaugeNeedle(dollar.scale, -3) > 20 && d.layersGaugeNeedle(dollar.scale, 3) < -20, 'a falling dollar leans buy, a rising one short');
  /* each phrase stands on the side its scale leans: the buy phrase where the raw reading sends the needle right */
  const hi = { vix: 'high', breadth: 'Few', fearGreed: 'fearful', stoch: 'oversold', spx200: 'above', cross: 'above', year: 'Up', junk: 'lag', cyclicals: 'lag', yield: 'Falling', dollar: 'weaker', oil: 'Cheaper', world: 'uptrend' };
  for (const g of G.list) assert.ok(g.why.buy.includes(hi[g.k]), g.k + ': ' + g.why.buy);
  /* the symbols are named where a reading is a fund's */
  assert.deepEqual(J_(['stoch', 'spx200', 'cross', 'year', 'junk', 'cyclicals', 'world'].map(k => G.list.find(x => x.k === k).unit)),
    ['SPY, 13-week %K', 'SPY vs its 200-day', 'SPY, the two averages', 'SPY over 12 months', 'HYG vs IEF, 1 month', 'XLY vs XLP, 1 month', 'ACWX vs its 200-day']);
  /* on a tile: the phrase of the side the printed needle stands on, and none without a reading */
  const a = d.layersGauges(inputOf({ vix: 30, fg: 50, now: 100 }), 55), by = Object.fromEntries(a.list.map(x => [x.k, x]));
  assert.deepEqual([by.vix.why, by.breadth.why, by.fearGreed.why, by.oil.why], ['Fear is high: sellers may be nearly done.', 'About half of stocks hold their 50-day.', 'The crowd is neither fearful nor greedy.', null]);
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
  assert.ok(g.list.every(x => Number.isInteger(x.needle) && x.needle >= -100 && x.needle <= 100), 'thirteen needles');
  assert.ok(Number.isInteger(g.big));
  const m = input.market, last = a => a[a.length - 1], back = (a, n) => a[a.length - 1 - n];
  near(r.vix, last(m.vix.c), 'the VIX close');
  near(r.yield, last(m.tnx.c) - back(m.tnx.c, 21), 'the 10-year, 21 sessions');
  near(r.oil, (last(m.brent.c) / back(m.brent.c, 21) - 1) * 100, 'Brent, 21 sessions');
  near(r.year, (last(m.spy.a) / back(m.spy.a, 252) - 1) * 100, 'SPY adjusted, 252 sessions');
  near(r.junk, ((last(m.hyg.a) / last(m.ief.a)) / (back(m.hyg.a, 21) / back(m.ief.a, 21)) - 1) * 100, 'junk against Treasuries');
  near(r.cyclicals, ((last(input.funds.XLY.a) / last(input.funds.XLP.a)) / (back(input.funds.XLY.a, 21) / back(input.funds.XLP.a, 21)) - 1) * 100, 'XLY against XLP');
  const mean = (a, n) => a.slice(-n).reduce((s, v) => s + v, 0) / n;
  near(r.cross, (mean(m.spy.a, 50) / mean(m.spy.a, 200) - 1) * 100, 'the 50-day against the 200-day, adjusted');
  near(r.world, (last(m.acwx.a) / mean(m.acwx.a, 200) - 1) * 100, 'ACWX against its 200-day');
  near(r.breadth, scored.breadth, 'the scored day\'s breadth');
});
