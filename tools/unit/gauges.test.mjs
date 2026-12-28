/* Unit tests for the gauges (scripts/layers.js: LAYERS_GAUGES, LAYERS_GAUGES_RECORD, layersGaugeNeedle,
   layersGaugeZone, layersGaugeReadings, layersGauges; owner ruling U, rules v35).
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

test('the gauge tables: nine gauges in three groups, every scale from one end to the other through 0, buy shares of 100, frozen', () => {
  const d = load(), G = d.LAYERS_GAUGES;
  assert.equal(d.LAYERS_RULES.version, 'v35');
  assert.equal(G.status, 'proposed', 'the weights are a proposal until the owner rules on them');
  assert.ok(Object.isFrozen(G) && Object.isFrozen(G.list) && Object.isFrozen(G.buy) && Object.isFrozen(G.zones));
  assert.deepEqual(J_(G.list.map(x => x.k)), ['vix', 'breadth', 'fearGreed', 'stoch', 'spx200', 'cross', 'year', 'junk', 'cyclicals']);
  /* the owner, 2026-12-27: "If it's not affecting me, it has to be somewhere else, like the economy panel": no Macro group */
  for (const k of ['yield', 'dollar', 'oil', 'world']) assert.equal(G.list.find(x => x.k === k), undefined, k);
  assert.deepEqual(J_(G.groups), [['Mood', 4], ['Momentum', 3], ['Sentiment', 2]]);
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
  assert.equal(a.record.days, 452); assert.match(a.note, /buy in parts/);
  const by = Object.fromEntries(a.list.map(g => [g.k, g]));
  assert.deepEqual([by.vix.needle, by.breadth.needle, by.fearGreed.needle, by.cross.needle], [73, 38, 81, 0]);
  assert.deepEqual([by.vix.side, by.vix.weight, by.breadth.weight, by.cross.side, by.cross.weight, by.junk.side, by.junk.weight], ['buy', 50, 25, 'short', 100, null, 0]);
  assert.deepEqual([by.vix.text, by.breadth.text, by.fearGreed.text, by.cross.text, by.junk.text, by.junk.needle], ['30.0', '32%', '12', '+0.00%', '—', null]);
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
  assert.deepEqual(J_(Object.keys(SRC).sort()), J_(keys), 'sources for every gauge');
  assert.deepEqual(J_(Object.keys(ABOUT).sort()), J_([...keys, 'big'].sort()), 'an explanation for every gauge and for the big needle');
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
  assert.deepEqual(J_(B.map(s => s.h)), ['What it is', 'The idea behind it', 'What the numbers mean', 'The buy side: fear in the market', 'The short side: the trend', 'The big needle', 'Shown for you to read, not counted', 'Where each number comes from']);
  check(big, 'big');
  assert.deepEqual(J_([B[0].rows[0].k, B[1].rows[0].k, B[2].rows[0].k]), [ABOUT.big.what, ABOUT.big.idea, ABOUT.big.read]);
  assert.deepEqual([B[2].rows[1].k, B[2].rows[1].v], ['The big needle today', (g.big > 0 ? '+' : g.big < 0 ? '−' : '') + Math.abs(g.big) + ': ' + g.word]);
  assert.ok(Math.abs(adds(B[3].rows.slice(0, -1)) - g.parts.buyV) <= 0.02, 'the buy lines add up to the buy side');
  assert.ok(Math.abs(adds(B[4].rows.slice(0, -1)) - g.parts.shortV) <= 0.02, 'the short lines add up to the short side');
  const one = v => (Math.round(v * 100) / 100).toFixed(2);   /* the detail's own two decimals */
  assert.equal(B[3].rows.at(-1).v, one(g.parts.buyV)); assert.equal(B[4].rows.at(-1).v, one(g.parts.shortV));
  assert.equal(B[5].rows[0].k, 'Buy side ' + one(g.parts.buyV) + ' minus short side ' + one(g.parts.shortV) + ', rounded to a whole point');
  /* two sides that each round one way and subtract the other: the line shows them as summed, so it still adds up */
  const both = d.layersGauges(inputOf({ vix: 21.3, fg: 50, was: 100, now: 99 }), 55), bd = d.layersGaugeDetail('big', inputOf({ vix: 21.3, fg: 50, was: 100, now: 99 }), 55);
  assert.notEqual(both.buy - both.short, both.big, 'the whole numbers alone would not add up here');
  const ops = bd.sections[5].rows[0].k.match(/Buy side ([\d.]+) minus short side ([\d.]+)/).slice(1).map(Number);
  assert.equal(Math.round(ops[0] - ops[1]), both.big, 'the operands shown give the needle shown');
  assert.equal(num(bd.sections[5].rows[0].v), both.big);
  assert.equal(num(B[5].rows[0].v), g.big); assert.equal(B[5].rows[1].v, g.word);
  assert.match(B[6].rows[0].k, /Stochastic.*Cyclicals/);
  assert.deepEqual(J_(B[7].rows.map(r => r.k.replace(/:.*/, ''))), ['VIX', 'Breadth', 'Breadth', 'Fear & Greed', '50-day vs 200-day', '50-day vs 200-day', 'Each small needle, the two sides and the big needle']);
  assert.deepEqual(J_(g.parts.buy.map(p => Math.round(p.share))), [50, 25, 25]);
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
  assert.deepEqual(J_(none.map(s => s.h)), ['What it is', 'The idea behind it', 'What the numbers mean', 'The buy side: fear in the market', 'The short side: the trend', 'Shown for you to read, not counted', 'Where each number comes from']);
  assert.equal(d.layersGaugeDetail('nope', input, breadth), null);
  assert.equal(typeof d.layersGaugeEachWords, 'undefined', 'the record in words is gone with the history lines');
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
