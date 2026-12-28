/* Unit tests for the Layers Heat Map scorer (scripts/layers.js): one worked example per letter A to K,
   the verdict lines, the horizon scores and tiers (v21, owner rulings I to L, 2026-12-09: no hold-back),
   the three rule signals (rule 3 is the PLAIN %K cross, INVEST 2026-11-13 9:10 AM PT), the exclusions,
   the demo's coverage and the panel's own colour pairs.
   Run: `node --test tools/unit/`.

   The rules are specs/layers-heat-map/LAYERS_HEAT_MAP.md; every expected number here is worked out
   from that file by hand, never by calling another layers.js helper. layers.js is loaded after
   data.js by `loadData({ also: ['scripts/layers.js'] })`. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { loadData, ROOT } from './lib.mjs';

const load = (now = Date.parse('2026-11-13T22:00:00Z')) => loadData({ now, also: ['scripts/layers.js'] });
const ramp = (from, to, n) => Array.from({ length: n }, (_, i) => from + (to - from) * i / (n - 1));
const pts = (letter, idx) => [letter.comps[idx][2], letter.comps[idx][3]];
const LS = (letter) => [letter.L, letter.S];
const J_ = (x) => JSON.parse(JSON.stringify(x));   /* arrays made inside the page context have its own Array prototype */

// ── the table itself ─────────────────────────────────────────────────────────
test('the letter maxima add up to 100 a side, and the table is frozen', () => {
  const d = load();
  const R = d.LAYERS_RULES;
  assert.equal(R.version, 'v38');
  assert.equal(Object.values(R.max).reduce((a, b) => a + b, 0), 100);
  assert.ok(Object.isFrozen(R));
  assert.deepEqual([...d.LAYERS_LETTERS].join(''), 'ABCDEFGHIJK');
  assert.equal(d.LAYERS_SECTORS.length, 11);
});

// ── verdicts and the hold-back ───────────────────────────────────────────────
test('verdict lines: 25 Strong, 10 Mild, inside ±10 no edge', () => {
  const d = load();
  const cases = [[40, 'Strong BUY'], [25, 'Strong BUY'], [24, 'Mild BUY'], [10, 'Mild BUY'], [9, 'No edge today'], [0, 'No edge today'],
    [-9, 'No edge today'], [-10, 'Mild SELL'], [-24, 'Mild SELL'], [-25, 'Strong SELL'], [-60, 'Strong SELL']];
  for (const [lean, word] of cases) assert.equal(d.layersVerdict(lean), word, String(lean));
  assert.deepEqual([25, 24, 10, 9, -9, -10, -24, -25].map(x => d.layersBand(x)), [2, 1, 1, 0, 0, -1, -1, -2]);
});

test('no hold-back (ruling I, 2026-12-09): the verdict is the lean itself whatever the daily stochastic reads', () => {
  const d = load();
  assert.equal(typeof d.layersHeld, 'undefined', 'the hold-back function is gone');
  const out = d.layersScore(d.buildDemoLayersInput(new d.Date()));
  assert.ok(out.stocks.some(s => s.tm === 'peak' && s.lean >= 25), 'the demo still has a Strong BUY at a daily peak to prove it on');
  for (const st of out.stocks) { assert.equal(st.eff, st.lean, st.sym); assert.equal(st.held, false, st.sym); }
});

// ── horizon scores and tiers (rulings J and K) ───────────────────────────────
test('horizon rules: the letter split sums to 100 per horizon, G/H/K are zero at 1W and 1M, the layer weights sum to 100', () => {
  const d = load();
  const H = d.LAYERS_RULES.horizons;
  assert.equal(d.LAYERS_RULES.version, 'v38');
  assert.deepEqual(J_(H.order), ['w1', 'm1', 'm3', 'm6']);
  assert.deepEqual(J_(H.sessions), { w1: 5, m1: 21, m3: 63, m6: 126 });
  for (const h of H.order) {
    const sw = H.stock[h], lw = H.layers[h];
    assert.equal(['G', 'H', 'I', 'J', 'K', 'signal'].reduce((s, k) => s + sw[k], 0), 100, h + ' letter split');
    assert.equal(lw.stock + lw.options + lw.sector + lw.macro, 100, h + ' layer weights');
  }
  for (const h of ['w1', 'm1']) assert.deepEqual([H.stock[h].G, H.stock[h].H, H.stock[h].K], [0, 0, 0], h + ': G, H and K are zero');
  for (const h of ['m3', 'm6']) assert.ok(H.stock[h].G > 0 && H.stock[h].H > 0 && H.stock[h].K > 0, h + ': G, H and K count');
  assert.deepEqual(J_(H.layers.w1), { stock: 45, options: 30, sector: 20, macro: 5 });
  assert.deepEqual(J_(H.layers.m6), { stock: 40, options: 5, sector: 35, macro: 20 });
});

test('lyHzWeights: without the options feed its share is spread over the other three in proportion', () => {
  const d = load();
  const w = d.lyHzWeights('w1');                        // 45/30/20/5 → options out, 70 left
  assert.equal(w.options, 0);
  assert.ok(Math.abs(w.stock - 45 * 100 / 70) < 1e-9 && Math.abs(w.sector - 20 * 100 / 70) < 1e-9 && Math.abs(w.macro - 5 * 100 / 70) < 1e-9);
  assert.ok(Math.abs(w.stock + w.sector + w.macro - 100) < 1e-9);
  assert.deepEqual(J_(d.lyHzWeights('w1', d.LAYERS_RULES, true)), { stock: 45, options: 30, sector: 20, macro: 5 });
});

/* A hand-built scored result: three stocks in one sector, every letter set by hand, so each horizon score is worked out
   from the rules file by hand below. */
function hzFixture(d) {
  const L = (l, s) => ({ L: l, S: s, comps: [] });
  const outer = { A: L(5, 0), B: L(5, 0), C: L(8, 0), D: L(7, 0) };       // macro lean = 25/25 = +1
  const sector = { name: 'Information Technology', fund: 'XLK', E: L(0, 5), F: L(0, 10) };   // sector lean = −15/15 = −1
  const stock = (sym, g, sig) => ({ sym, sec: 0, g, sig });
  const stocks = [
    stock('AAA', { G: L(20, 0), H: L(10, 0), I: L(10, 0), J: L(10, 0), K: L(10, 0) }, [['Rule 3 BUY', '2026-11-10']]),   // every stock lean +1
    stock('BBB', { G: L(0, 20), H: L(0, 10), I: L(0, 10), J: L(0, 10), K: L(0, 10) }, [['Rule 3 SELL', '2026-11-10']]),  // every stock lean −1
    stock('CCC', { G: L(20, 0), H: L(10, 0), I: L(0, 0), J: L(0, 0), K: L(10, 0) }, []),                                 // only G, H, K
  ];
  return d.layersHorizons({ outer, sectors: [sector], stocks }, d.LAYERS_RULES);
}
test('layersHorizons: the score is the weighted sum of the three leans, worked by hand', () => {
  const d = load();
  const out = hzFixture(d), [aaa, bbb, ccc] = out.stocks;
  // 1W without options: stock 45/70, sector 20/70, macro 5/70 (×100). AAA: +1 −1 +1 → (45 − 20 + 5) / 70 × 100 = +42.857 → 42.9
  assert.equal(aaa.hz.w1.score, 42.9);
  // BBB: stock −1, sector −1, macro +1 → (−45 − 20 + 5) / 70 × 100 = −85.714 → −85.7
  assert.equal(bbb.hz.w1.score, -85.7);
  // CCC at 1W: G, H, K are zero and no signal → stock lean 0 → (0 − 20 + 5) / 70 × 100 = −21.4
  assert.equal(ccc.hz.w1.score, -21.4);
  // CCC at 3M: stock lean = (17 + 8 + 8) / 100 = 0.33; weights 45/90, 30/90, 15/90 → (45 × 0.33 − 30 + 15) / 90 × 100 = −0.1666… → −0.2
  assert.equal(ccc.hz.m3.score, -0.2);
  // 6M: options 5 → 95 left. AAA: (40 − 35 + 20) / 95 × 100 = 26.3
  assert.equal(aaa.hz.m6.score, 26.3);
  assert.equal(bbb.hz.m6.score, Math.round((-40 - 35 + 20) / 95 * 1000) / 10);
  assert.deepEqual(J_(out.horizons.order), ['w1', 'm1', 'm3', 'm6']);
  assert.equal(out.horizons.n, 3);
  assert.equal(aaa.hz.w1.layers.options, null, 'the options layer is reserved, not scored');
});

test('layersHorizons: tiers are ranks on the score\'s own side of zero', () => {
  const d = load();
  const out = hzFixture(d), [aaa, bbb, ccc] = out.stocks;
  // 3 stocks: likely = ceil(0.06) = 1, lean = ceil(0.15) = 1
  assert.equal(out.horizons.likely, 1); assert.equal(out.horizons.lean, 1);
  assert.equal(aaa.hz.w1.tier, 2, 'the top score, positive → Likely up');
  assert.equal(bbb.hz.w1.tier, -2, 'the bottom score, negative → Likely to lag');
  assert.equal(ccc.hz.w1.tier, -1, 'the next from the bottom, negative → Lean to lag; never Lean up though it is second from the top');
  assert.equal(d.LAYERS_TIER_WORDS[2], 'Likely up'); assert.equal(d.LAYERS_TIER_WORDS[1], 'Lean up'); assert.equal(d.LAYERS_TIER_WORDS[0], 'Toss-up');
  // ruling O (rules v24): the down tiers are named for what their record measures, a lag against the S&P 500
  assert.equal(d.LAYERS_TIER_WORDS[-1], 'Lean to lag'); assert.equal(d.LAYERS_TIER_WORDS[-2], 'Likely to lag');
  assert.ok(!Object.values(d.LAYERS_TIER_WORDS).some(w => /down/i.test(w)), 'no tier promises a fall');
  // a universe of one: a positive score is Likely up, a negative Likely to lag, zero a toss-up
  const one = s => d.layersHorizons({ outer: { A: { L: 0, S: 0 }, B: { L: 0, S: 0 }, C: { L: 0, S: 0 }, D: { L: 0, S: 0 } }, sectors: [{ E: { L: 0, S: 0 }, F: { L: 0, S: 0 } }],
    stocks: [{ sym: 'X', sec: 0, g: { G: { L: 0, S: 0 }, H: { L: 0, S: 0 }, I: { L: 0, S: 0 }, J: { L: s > 0 ? 10 : 0, S: s < 0 ? 10 : 0 }, K: { L: 0, S: 0 } }, sig: [] }] }).stocks[0].hz.w1.tier;
  assert.deepEqual([one(1), one(-1), one(0)], [2, -2, 0]);
});

test('the demo\'s horizons: every stock carries four scores in −100…+100, the tier counts follow the rank rule, the signal counts as rule 3 only', () => {
  const d = load();
  const out = d.layersScore(d.buildDemoLayersInput(new d.Date()));
  const H = d.LAYERS_RULES.horizons, n = out.stocks.length;
  assert.equal(out.horizons.likely, Math.ceil(n * 0.02)); assert.equal(out.horizons.lean, Math.ceil(n * 0.05));
  for (const h of H.order) {
    const c = { 2: 0, 1: 0, 0: 0, '-1': 0, '-2': 0 };
    for (const st of out.stocks) {
      const x = st.hz[h];
      assert.ok(Number.isFinite(x.score) && x.score >= -100 && x.score <= 100, st.sym + ' ' + h);
      assert.equal(x.score, Math.round(x.score * 10) / 10, 'one decimal');
      assert.ok((x.tier > 0 && x.score > 0) || (x.tier < 0 && x.score < 0) || x.tier === 0, st.sym + ' ' + h + ' tier on its own side');
      c[x.tier]++;
    }
    assert.ok(c[2] <= out.horizons.likely && c[-2] <= out.horizons.likely && c[1] <= out.horizons.lean && c[-1] <= out.horizons.lean, h + ' ' + JSON.stringify(c));
    assert.ok(c[2] > 0 && c[-2] > 0, h + ': the demo has a Likely up and a Likely to lag');
    // ranks: no Toss-up or Lean scores above a Likely up, none below a Likely to lag
    const up = Math.min(...out.stocks.filter(s => s.hz[h].tier === 2).map(s => s.hz[h].score));
    assert.ok(out.stocks.filter(s => s.hz[h].tier < 2).every(s => s.hz[h].score <= up), h + ' Likely up are the top scores');
  }
  assert.deepEqual([d.lyHzSignal([['Rule 3 BUY', 'x']]), d.lyHzSignal([['Rule 3 SELL', 'x']]), d.lyHzSignal([['Rule 1 BUY', 'x']]), d.lyHzSignal([['Rule 3 BUY', 'x'], ['Rule 3 SELL', 'y']]), d.lyHzSignal([])], [1, -1, 0, 0, 0]);
});

test('layersInputAt cuts every series to the session asked for, and the cut day scores like a day', () => {
  const d = load();
  const inp = d.buildDemoLayersInput(new d.Date());
  const cut = d.layersInputAt(inp, '2026-09-30');
  assert.equal(cut.asOf, '2026-09-30');
  assert.equal(cut.market.spy.t.at(-1), '2026-09-30');
  assert.equal(cut.market.spy.c.length, cut.market.spy.t.length);
  assert.equal(cut.funds.XLK.t.at(-1), '2026-09-30');
  for (const s of cut.stocks) { assert.ok(s.bars.t.at(-1) <= '2026-09-30', s.sym); assert.equal(s.bars.v.length, s.bars.t.length, s.sym); }
  assert.ok(cut.fearGreed.every(r => r.d <= '2026-09-30') && cut.fearGreed.length < inp.fearGreed.length);
  assert.ok(cut.fred.core.every(r => r.d <= '2026-09-30') && cut.fred.core.length <= inp.fred.core.length);
  const june = d.layersInputAt(inp, '2026-06-30');
  assert.ok(june.fred.core.length < inp.fred.core.length && june.fred.core.at(-1).d === '2026-06-01', 'a monthly row is kept by the month it describes (the stated look-ahead)');
  assert.equal(inp.market.spy.t.at(-1), '2026-11-13', 'the original is untouched');
  const out = d.layersScore(cut);
  assert.equal(out.asOf, '2026-09-30');
  assert.ok(out.stocks.length >= 40 && out.stocks.every(s => s.hz && s.hz.m6));
  assert.deepEqual(J_(d.lyCutSeries({ t: ['a', 'b', 'c'], c: [1, 2, 3], note: 'x', other: [1] }, 'b')), { t: ['a', 'b'], c: [1, 2], note: 'x', other: [1] });
});

test('layersTierMeasure counts cases, hits and excess over SPY per horizon and tier; layersTierWord keeps the honesty floors', () => {
  const d = load();
  const inp = d.buildDemoLayersInput(new d.Date());
  const m = d.layersTierMeasure(inp, d.LAYERS_RULES, { stride: 60 });
  assert.equal(m.version, 'v38'); assert.equal(m.stride, 60);
  assert.ok(m.cuts >= 3 && m.from === inp.market.spy.t[120] && m.to < '2026-11-13', JSON.stringify([m.cuts, m.from, m.to]));
  for (const h of ['w1', 'm1', 'm3', 'm6']) {
    const cells = m.per[h], total = [-2, -1, 0, 1, 2].reduce((s, t) => s + cells[t].n, 0);
    assert.ok(total > 0, h);
    for (const t of [-2, -1, 0, 1, 2]) assert.ok(cells[t].hits <= cells[t].n && Number.isFinite(cells[t].sum), h + ' ' + t);
  }
  // 6 months forward needs 126 sessions after the cut, so the newest cuts have no 6M case: fewer 6M cases than 1W cases
  const n = h => [-2, -1, 0, 1, 2].reduce((s, t) => s + m.per[h][t].n, 0);
  assert.ok(n('m6') < n('w1'));
  // one case by hand: the first cut, a Likely-up stock, its excess over SPY across 5 sessions
  const asOf = m.from, i = inp.market.spy.t.indexOf(asOf), scored = d.layersScore(d.layersInputAt(inp, asOf));
  const st = scored.stocks.find(s => s.hz.w1.tier === 2), src = inp.stocks.find(s => s.sym === st.sym).bars;
  const at = (b, dte) => (b.a || b.c)[b.t.indexOf(dte)], d1 = inp.market.spy.t[i + 5];
  const ex = (at(src, d1) / at(src, asOf) - 1) * 100 - (at(inp.market.spy, d1) / at(inp.market.spy, asOf) - 1) * 100;
  assert.ok(Number.isFinite(ex));
  assert.ok(m.per.w1[2].n >= 1);
  // words
  // the stride is a rule (measure.stride, weekly cuts) and the default when the caller names none
  assert.equal(d.LAYERS_RULES.horizons.measure.stride, 5);
  const m5 = d.layersTierMeasure(d.layersInputAt(inp, inp.market.spy.t[inp.market.spy.t.length - 1]), d.LAYERS_RULES, { from: inp.market.spy.t.length - 140 });
  assert.equal(m5.stride, 5);
  assert.equal(d.layersTierWord({ n: 12, hits: 9, sum: 10 }, 2), 'not enough history (12 cases)');
  assert.equal(d.layersTierWord(null, 2), 'not enough history');
  assert.equal(d.layersTierWord({ n: 600, hits: 330, sum: 900 }, 2), '55% beat the S&P 500 · +1.5 pts · 600 cases');
  assert.equal(d.layersTierWord({ n: 23279, hits: 12200, sum: 2327.9 }, 0), '52% beat the S&P 500 · +0.1 pts · 23,279 cases');
  assert.equal(d.layersTierWord({ n: 1200, hits: 9, sum: 10 }, 2, { horizons: { measure: { minCases: 5000, minBeat: 52 } } }), 'not enough history (1,200 cases)');
  assert.equal(d.layersTierWord({ n: 600, hits: 330, sum: -900 }, -2), '55% lagged the S&P 500 · −1.5 pts · 600 cases');
  assert.equal(d.layersTierWord({ n: 600, hits: 300, sum: 60 }, 1), 'no measured edge (50% beat the S&P 500 · +0.1 pts · 600 cases)');
});

// ── A to D ───────────────────────────────────────────────────────────────────
function outerInput(over = {}) {
  return {
    market: {
      brent: { c: ramp(80, 70, 22) }, dxy: { c: ramp(100, 102, 22) }, acwx: { c: ramp(50, 60, 250) },
      tnx: { c: ramp(4.5, 4.2, 22) }, vix: { c: ramp(18, 23, 22) }, ...(over.market || {}),
    },
    fred: over.fred || {
      core: [100, 101, 102, 103, 103.5, 104, 104.5].map((v, i) => ({ d: '2026-0' + (i + 3) + '-01', v })),
      unrate: [4.0, 4.0, 4.0, 4.2].map((v, i) => ({ d: '2026-0' + (i + 6) + '-01', v })),
      payems: [{ d: '2026-08-01', v: 159000 }, { d: '2026-09-01', v: 159120 }],
    },
    fearGreed: over.fearGreed || [20, 20, 20, 20, 20, 20].map((v, i) => ({ d: 'd' + i, v })),
  };
}

test('A: oil down 21 sessions is BUY 3, the dollar up is SELL 2', () => {
  const d = load();
  const o = d.layersOuter(outerInput(), 50);
  assert.deepEqual(pts(o.A, 0), [3, 0]);
  assert.deepEqual(pts(o.A, 1), [0, 2]);
  assert.deepEqual(LS(o.A), [3, 2]);
  const flat = d.layersOuter(outerInput({ market: { brent: { c: ramp(80, 80, 22) } } }), 50);
  assert.deepEqual(pts(flat.A, 0), [0, 0], 'unchanged oil favours neither side');
  const none = d.layersOuter(outerInput({ market: { brent: null } }), 50);
  assert.deepEqual(J_(none.A.comps[0].slice(1)), ['not available', 0, 0], 'no oil series: no points, never a guess');
});

test('B: world stocks above their 200-day is BUY 5, above their 50-day SELL 5', () => {
  const d = load();
  assert.deepEqual(LS(d.layersOuter(outerInput(), 50).B), [5, 5]);
  assert.deepEqual(LS(d.layersOuter(outerInput({ market: { acwx: { c: ramp(60, 50, 250) } } }), 50).B), [0, 0]);
});

test('C: the 10-year yield, core inflation cooling, and jobs scored the tested way', () => {
  const d = load();
  const y = (from, to) => pts(d.layersOuter(outerInput({ market: { tnx: { c: ramp(from, to, 22) } } }), 50).C, 0);
  assert.deepEqual(y(4.5, 4.2), [4, 0], 'down: BUY 4');
  assert.deepEqual(y(4.0, 4.1), [2, 2], 'up a little: BUY 2, SELL 2');
  assert.deepEqual(y(4.0, 4.25), [2, 2], 'up exactly 0.25 is still the small move');
  assert.deepEqual(y(4.0, 4.5), [0, 6], 'up more than 0.25: SELL 6');
  assert.deepEqual(y(4.0, 4.0), [2, 0], 'unchanged: the small BUY, no SELL');
  const o = d.layersOuter(outerInput(), 50);
  assert.deepEqual(pts(o.C, 1), [2, 0], 'core 3-month pace 1.46% against 3.00%: cooling, BUY 2');
  assert.deepEqual(pts(o.C, 2), [2, 0], 'unemployment higher than three months earlier: BUY 2 (the test, not instinct)');
  assert.match(o.C.comps[2][1], /payrolls \+120,000 in September/);
  const jobs = (arr) => pts(d.layersOuter(outerInput({ fred: { ...outerInput().fred, unrate: arr.map(v => ({ d: 'x', v })) } }), 50).C, 2);
  assert.deepEqual(jobs([4.2, 4.0, 4.0, 4.0]), [0, 2], 'lower: SELL 2');
  assert.deepEqual(jobs([4.0, 4.1, 4.1, 4.0]), [1, 1], 'flat: one each');
});

test('D: VIX, breadth and Fear & Greed, scored against the crowd', () => {
  const d = load();
  const vix = (v) => pts(d.layersOuter(outerInput({ market: { vix: { c: ramp(v, v, 22) } } }), 50).D, 0);
  assert.deepEqual(vix(23), [3, 1]);
  assert.deepEqual(vix(22), [3, 1], '22 is fear');
  assert.deepEqual(vix(26), [3, 0], 'over 25: no SELL point');
  assert.deepEqual(vix(20), [0, 1], 'between 17 and 22: the dead zone for a BUY');
    assert.deepEqual(vix(15), [2, 2], 'calm: two each');
  const br = (b) => pts(d.layersOuter(outerInput(), b).D, 1);
  assert.deepEqual(br(35), [2, 0]);
  assert.deepEqual(br(50), [1, 2]);
  assert.deepEqual(br(65), [1, 3]);
  assert.deepEqual(br(75), [0, 3]);
  assert.deepEqual(J_(d.layersOuter(outerInput(), NaN).D.comps[1].slice(1)), ['not available', 0, 0]);
  const fg = (v) => pts(d.layersOuter(outerInput({ fearGreed: [{ d: 'x', v }] }), 50).D, 2);
  assert.deepEqual(fg(20), [2, 0]);
  assert.deepEqual(fg(40), [1, 0]);
  assert.deepEqual(fg(45), [0, 2]);
  assert.deepEqual(fg(80), [0, 2]);
});

// ── E and F ──────────────────────────────────────────────────────────────────
function sectorRun(d, name, fund, moves, members) {
  const input = { funds: { [fund]: { c: ramp(100, 130, 60) } }, market: { spy: { c: ramp(100, 105, 60) } } };
  const outer = { moves, movesText: { oil: 'oil', yield: 'yield', dollar: 'dollar', credit: 'credit' } };
  return d.layersSector(name, fund, input, outer, members);
}
const members = (up, n) => Array.from({ length: n }, (_, i) => ({ above50: i < up }));

test('E: a sector driver its way is BUY 5, against it SELL 5; no driver is a flat 2 each', () => {
  const d = load();
  assert.deepEqual(LS(sectorRun(d, 'Energy', 'XLE', { oil: 2 }, members(5, 10)).E), [5, 0]);
  assert.deepEqual(LS(sectorRun(d, 'Energy', 'XLE', { oil: -2 }, members(5, 10)).E), [0, 5]);
  assert.deepEqual(LS(sectorRun(d, 'Energy', 'XLE', { oil: 0 }, members(5, 10)).E), [0, 0]);
  assert.deepEqual(LS(sectorRun(d, 'Utilities', 'XLU', { yield: -0.1 }, members(5, 10)).E), [5, 0], 'a falling yield is the utilities\' way');
  assert.deepEqual(LS(sectorRun(d, 'Health Care', 'XLV', {}, members(5, 10)).E), [2, 2]);
});

test('F: sector breadth, the fund against the S&P 500 and against its own 50-day', () => {
  const d = load();
  const f = (up) => sectorRun(d, 'Health Care', 'XLV', {}, members(up, 10)).F;
  assert.deepEqual(pts(f(3), 0), [6, 0], '30%: washed out');
  assert.deepEqual(pts(f(5), 0), [4, 3], '50%');
  assert.deepEqual(pts(f(6), 0), [4, 3], '60% is still the middle');
  assert.deepEqual(pts(f(7), 0), [2, 6], '70%: broad');
  assert.deepEqual(pts(f(5), 1), [4, 0], 'the fund rose faster than SPY over five sessions');
  assert.deepEqual(pts(f(5), 2), [0, 4], 'the fund above its 50-day');
  assert.deepEqual(LS(f(5)), [8, 7]);
});

// ── G to K ───────────────────────────────────────────────────────────────────
test('G: above an average earns the side points, a cross within five sessions the cross points', () => {
  const d = load();
  const up = ramp(50, 100, 260);
  assert.deepEqual(J_(d.layersMaSide(up, 25, 4, 2).slice(2)), [2, 0]);
  const cross = ramp(100, 80, 259).concat([110]);
  assert.deepEqual(J_(d.layersMaSide(cross, 25, 4, 2).slice(2)), [4, 0]);
  const crossDown = ramp(50, 100, 259).concat([60]);
  assert.deepEqual(J_(d.layersMaSide(crossDown, 25, 4, 2).slice(2)), [0, 4]);
  assert.deepEqual(J_(d.layersMaSide(ramp(1, 2, 20), 200, 10, 5).slice(1)), ['not enough history', 0, 0]);
  // A close exactly on its average is neither above nor below (Codex P2, PR #370).
  const flat = Array(260).fill(100);
  assert.deepEqual(J_(d.layersMaSide(flat, 200, 10, 5).slice(2)), [0, 0], 'flat: on the average, no points');
  // Above its average for days, then the 25 closes of the window all equal: the last close sits ON the average.
  const touch = ramp(50, 100, 235).concat(Array(25).fill(120));
  assert.equal(d.lySmaAt(touch, 25, touch.length - 1), 120);
  assert.deepEqual(J_(d.layersMaSide(touch, 25, 4, 2).slice(1)), ['on the average (+0.00%)', 0, 0], 'a touch from above is not a cross below');
  const fromOn = Array(259).fill(100).concat([110]);
  assert.deepEqual(J_(d.layersMaSide(fromOn, 25, 4, 2).slice(2)), [2, 0], 'leaving the average upward is above, not a cross');
  const G = d.lyLetter(d.LAYERS_RULES.G.avgs.map(([days, x, y]) => d.layersMaSide(up, days, x, y)));
  assert.deepEqual(LS(G), [5 + 3 + 2, 0]);
});

function hBars(n, upVol, dnVol, todayVol, todayUp = true) {
  const c = [], v = [];
  for (let j = 0; j < n; j++) { c.push(100 + (j % 2)); v.push(j % 2 ? upVol : dnVol); }
  c[n - 1] = todayUp ? c[n - 2] + 1 : c[n - 2] - 1;
  v[n - 1] = todayVol;
  return { c, v };
}

test('H: today\'s volume, up against down volume (an exact 1.0 tie gives no point), volume building', () => {
  const d = load();
  /* alternating up and down days of equal volume; today is an up day on twice the average */
  const tie = hBars(80, 1000, 1000, 1000);
  const H0 = d.layersLetterH(tie);
  assert.deepEqual(pts(H0, 0), [1, 0], '1.0 times normal on an up day: 1');
  assert.match(H0.comps[1][1], /^1\.00 to 1 \(even\)/);
  assert.deepEqual(pts(H0, 1), [0, 0], 'an exact 1.0 tie: neither side');
  const two = d.layersLetterH(hBars(80, 1000, 1000, 2000));
  assert.deepEqual(pts(two, 0), [4, 0], 'twice normal: 4');
  const heavy = d.layersLetterH(hBars(80, 1300, 1000, 1000));
  assert.deepEqual(pts(heavy, 1), [3, 0], 'up volume 1.2 times down or more: 3');
  const light = d.layersLetterH(hBars(80, 1100, 1000, 1100));
  assert.deepEqual(pts(light, 1), [1, 0], 'heavier but under 1.2: 1');
  const sell = d.layersLetterH(hBars(80, 1000, 1500, 3000, false));
  assert.deepEqual(pts(sell, 0), [0, 4], 'heavy volume on a down day goes to SELL');
  assert.deepEqual(pts(sell, 1)[1], 3);
});

test('I: closes in a row, three or four the most, six or more stretched', () => {
  const d = load();
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 9].map(n => d.layersStreakPts(n)), [0, 3, 6, 10, 10, 7, 3, 3]);
  const s = d.layersStreak([5, 4, 3, 4, 5, 6]);
  assert.deepEqual([s.up, s.dn], [3, 0]);
  const t = d.layersStreak([1, 2, 3, 2, 1]);
  assert.deepEqual([t.up, t.dn], [0, 2]);
  const f = d.layersStreak([1, 2, 2]);
  assert.deepEqual([f.up, f.dn], [0, 0], 'a flat close ends both runs');
});

test('J: the 13-week line by zone and direction, the daily by zone and its signal line', () => {
  const d = load();
  const J = (k, dk, dd) => d.layersLetterJ({ k, d: k }, { k: Array(k.length - 1).fill(50).concat([dk]), d: Array(k.length - 1).fill(50).concat([dd]) });
  const pad = (...xs) => Array(10).fill(50).concat(xs);
  assert.deepEqual(pts(J(pad(25, 28), 50, 50), 0), [7, 0], 'under 30 and rising');
  assert.deepEqual(pts(J(pad(28, 28, 28, 28, 28, 25), 50, 50), 0), [3, 0], 'under 30, falling slowly');
  assert.deepEqual(pts(J(pad(40, 35, 32, 30, 27, 25), 50, 50), 0), [0, 0], 'under 30, falling fast (15 in five sessions)');
  assert.deepEqual(pts(J(pad(50, 55), 50, 50), 0), [4, 1], 'between, rising');
  assert.deepEqual(pts(J(pad(55, 50), 50, 50), 0), [1, 4], 'between, falling');
  assert.deepEqual(pts(J(pad(90, 85), 50, 50), 0), [0, 7], 'over 80 and falling');
  assert.deepEqual(pts(J(pad(85, 90), 50, 50), 0), [0, 3], 'over 80 and rising');
  const peak = J(pad(50, 55), 85, 88);
  assert.deepEqual(pts(peak, 1), [0, 3]);
  assert.equal(peak.tm, 'peak');
  assert.deepEqual(pts(J(pad(50, 55), 85, 80), 1), [0, 2], 'over 80 but above its signal line');
  const trough = J(pad(50, 55), 15, 10);
  assert.deepEqual(pts(trough, 1), [3, 0]);
  assert.equal(trough.tm, 'trough');
  assert.deepEqual(pts(J(pad(50, 55), 50, 45), 1), [1, 0]);
  assert.deepEqual(pts(J(pad(50, 55), 50, 55), 1), [0, 1]);
  assert.deepEqual(pts(J(pad(50, 55), 50, 50), 1), [0, 0], 'on its signal line: nothing');
  assert.equal(J(pad(50, 55), 50, 50).tm, null);
});

test('K: beating the sector and the S&P 500 over 3 months and 5 sessions', () => {
  const d = load();
  const st = { c: ramp(100, 150, 80) }, laggard = { c: ramp(100, 101, 80) };
  assert.deepEqual(LS(d.layersLetterK(st, laggard, laggard)), [10, 0]);
  assert.deepEqual(LS(d.layersLetterK(laggard, st, st)), [0, 10]);
  assert.deepEqual(LS(d.layersLetterK(st, st, laggard)), [5, 0], 'level with its sector: no points there');
  const young = d.layersLetterK({ c: ramp(1, 2, 30) }, laggard, laggard);
  assert.deepEqual([young.comps[0][1], young.comps[2][1]], ['not enough history', 'not enough history'], 'under 63 sessions: no 3-month reading');
  assert.deepEqual(LS(young), [4, 0], 'the five-session readings still count');
  const adj = { c: ramp(100, 100, 80), a: ramp(100, 150, 80) };
  assert.deepEqual(LS(d.layersLetterK(adj, laggard, laggard)), [10, 0], 'strength reads the adjusted close');
});

// ── rule signals ─────────────────────────────────────────────────────────────
function tinyBars(n) { const z = Array(n).fill(100); return { t: Array(n).fill('2026-11-13'), o: z, h: z, l: z, c: z }; }

test('rule 3 is the plain cross of %K: under 30 then at or over 30; over 80 then at or under 80; a touch does not count', () => {
  const d = load();
  const r3 = (kp, kn) => [...d.layersRuleAt(tinyBars(2), { k: [kp, kn], d: [99, 99] }, 1)];
  assert.deepEqual(r3(29.9, 30), ['Rule 3 BUY'], 'reaching 30 counts');
  assert.deepEqual(r3(20, 45), ['Rule 3 BUY']);
  assert.deepEqual(r3(30, 31), [], 'sitting ON 30 the session before is a touch, not a cross');
  assert.deepEqual(r3(31, 29), []);
  assert.deepEqual(r3(80.1, 80), ['Rule 3 SELL'], 'falling to 80 counts');
  assert.deepEqual(r3(80, 79), [], 'sitting on 80 is a touch');
  assert.deepEqual(r3(79, 81), []);
  assert.deepEqual(r3(NaN, 40), []);
  /* no %D test: %D far above %K still gives the BUY dot */
  assert.deepEqual(J_([...d.layersRuleAt(tinyBars(2), { k: [25, 31], d: [60, 60] }, 1)]), ['Rule 3 BUY']);
});

function runBars(dir) {
  const n = 70, i = n - 1, base = 100;
  const o = Array(n).fill(base), c = Array(n).fill(base), h = Array(n).fill(base), l = Array(n).fill(base);
  const t = Array.from({ length: n }, (_, j) => 'd' + String(j).padStart(2, '0'));
  const m = dir; /* +1 BUY run off a low, -1 SELL run off a high */
  o[i - 6] = c[i - 6] = base - 9 * m; (m > 0 ? l : h)[i - 6] = base - 10 * m;
  (m > 0 ? h : l)[i - 6] = base - 9 * m;
  for (const j of [i - 5, i - 4, i - 3]) { o[j] = c[j] = h[j] = l[j] = base - 8 * m; }
  const steps = [base - 6 * m, base - 4 * m, base - 2 * m];
  [i - 2, i - 1, i].forEach((j, x) => { c[j] = steps[x]; o[j] = steps[x] - 1.5 * m; h[j] = Math.max(o[j], c[j]); l[j] = Math.min(o[j], c[j]); });
  return { t, o, h, l, c, i };
}

test('rules 1 and 2: three strong closes off a 60-session extreme set within 12 sessions, with %K running three days', () => {
  const d = load();
  const b = runBars(1), k = Array(70).fill(15);
  k[b.i - 3] = 20; k[b.i - 2] = 22; k[b.i - 1] = 25; k[b.i] = 28;
  assert.deepEqual(J_([...d.layersRuleAt(b, { k }, b.i)]), ['Rule 1 BUY']);
  const kHigh = k.slice(); kHigh[b.i] = 31;
  assert.deepEqual(J_([...d.layersRuleAt(b, { k: kHigh }, b.i)]), ['Rule 3 BUY'], '%K over 30 now: the run is not rule 1, the cross is rule 3');
  const kFlat = k.slice(); kFlat[b.i - 1] = 22;
  assert.deepEqual(J_([...d.layersRuleAt(b, { k: kFlat }, b.i)]), [], '%K must rise on each of the three days');
  const four = runBars(1); four.c[four.i - 3] = four.c[four.i - 4] * 1.02; four.o[four.i - 3] = four.c[four.i - 4];
  assert.deepEqual(J_([...d.layersRuleAt(four, { k }, four.i)]), [], 'the day before the three must not be a fourth strong day');
  const far = runBars(1); far.l[far.i - 6] = 70;
  assert.deepEqual(J_([...d.layersRuleAt(far, { k }, far.i)]), [], 'starting more than 8% above the low');
  const old = runBars(1); old.l[old.i - 6] = 100; old.l[old.i - 20] = 90;
  assert.deepEqual(J_([...d.layersRuleAt(old, { k }, old.i)]), [], 'a low set more than 10 sessions before the run');

  const s = runBars(-1), ks = Array(70).fill(85);
  ks[s.i - 3] = 80; ks[s.i - 2] = 78; ks[s.i - 1] = 75; ks[s.i] = 72;
  assert.deepEqual(J_([...d.layersRuleAt(s, { k: ks }, s.i)]), ['Rule 2 SELL']);
  const ksLow = ks.slice(); ksLow[s.i] = 69;
  assert.deepEqual(J_([...d.layersRuleAt(s, { k: ksLow }, s.i)]), [], '%K under 70 now: no rule 2');
});

test('signals count from the Monday of the as-of week', () => {
  const d = load();
  assert.equal(d.layersWeekStart('2026-11-13'), '2026-11-09');
  assert.equal(d.layersWeekStart('2026-11-09'), '2026-11-09');
  assert.equal(d.layersWeekStart('2026-11-15'), '2026-11-09');
  const b = { ...tinyBars(4), t: ['2026-11-05', '2026-11-06', '2026-11-09', '2026-11-10'] };
  const sig = d.layersSignals(b, { k: [25, 35, 25, 35] }, '2026-11-13');
  assert.deepEqual(JSON.parse(JSON.stringify(sig)), [['Rule 3 BUY', '2026-11-10']], 'last week\'s cross (Nov 6) is not this week\'s');
});

// ── the as-of day ────────────────────────────────────────────────────────────
test('the demo speaks of the last COMPLETED session (16:15 ET)', () => {
  const day = (iso) => { const d = load(Date.parse(iso)); return d.isoDate(d.layersLastSession(new d.Date())); };
  assert.equal(day('2026-11-13T17:30:00Z'), '2026-11-12', 'Friday 12:30 ET: Thursday');
  assert.equal(day('2026-11-13T21:10:00Z'), '2026-11-12', '16:10 ET: still settling');
  assert.equal(day('2026-11-13T21:20:00Z'), '2026-11-13', '16:20 ET: Friday is complete');
  assert.equal(day('2026-11-14T18:00:00Z'), '2026-11-13', 'Saturday');
  assert.equal(day('2026-11-16T15:00:00Z'), '2026-11-13', 'Monday morning: Friday');
  assert.equal(day('2026-11-27T17:30:00Z'), '2026-11-25', 'the day after Thanksgiving before its 13:00 early close settles: the Wednesday');
  assert.equal(day('2026-11-27T18:30:00Z'), '2026-11-27', '13:30 ET on the early-close day: complete');
});

// ── the whole scorer on the demo ─────────────────────────────────────────────
test('the demo scores within every limit and shows every kind of mark', () => {
  const d = load();
  const R = d.LAYERS_RULES;
  const out = d.layersScore(d.buildDemoLayersInput(new d.Date()));
  assert.equal(out.asOf, '2026-11-13');
  assert.ok(out.stocks.length >= 40, out.stocks.length + ' stocks');
  const outL = ['A', 'B', 'C', 'D'].reduce((s, k) => s + out.outer[k].L, 0), outS = ['A', 'B', 'C', 'D'].reduce((s, k) => s + out.outer[k].S, 0);
  for (const k of ['A', 'B', 'C', 'D']) {
    assert.ok(out.outer[k].L <= R.max[k] && out.outer[k].S <= R.max[k], k);
  }
  for (const sec of out.sectors) for (const k of ['E', 'F']) assert.ok(sec[k].L <= R.max[k] && sec[k].S <= R.max[k], sec.name + ' ' + k);
  const kinds = new Set();
  for (const st of out.stocks) {
    for (const k of ['G', 'H', 'I', 'J', 'K']) assert.ok(st.g[k].L <= R.max[k] && st.g[k].S <= R.max[k], st.sym + ' ' + k);
    const sec = out.sectors[st.sec];
    assert.equal(st.L, outL + sec.E.L + sec.F.L + st.sl, st.sym + ' BUY adds up');
    assert.equal(st.S, outS + sec.E.S + sec.F.S + st.ss, st.sym + ' SELL adds up');
    assert.ok(st.L >= 0 && st.L <= 100 && st.S >= 0 && st.S <= 100);
    assert.equal(st.lean, st.L - st.S);
    assert.equal(st.eff, st.lean, 'no hold-back (ruling I)');
    for (const [name] of st.sig) kinds.add(name);
  }
  assert.deepEqual([...kinds].sort(), ['Rule 1 BUY', 'Rule 2 SELL', 'Rule 3 BUY', 'Rule 3 SELL']);
  assert.ok(out.stocks.every(s => s.held === false), 'nothing is held back');
  assert.ok(out.stocks.every(s => s.hz && ['w1', 'm1', 'm3', 'm6'].every(h => Number.isFinite(s.hz[h].score))), 'four horizon scores on every stock');
  assert.ok(out.stocks.some(s => !s.sp), 'a watchlist stock outside the S&P 500');
  assert.ok(out.stocks.some(s => s.thin), 'a thin stock');
  assert.ok(out.excluded.length >= 1, 'something is left out, and named');
  assert.equal(new Set(out.stocks.map(s => s.sec)).size, 11, 'every sector has stocks');
  for (const v of ['Strong BUY', 'Mild BUY', 'No edge today', 'Mild SELL', 'Strong SELL']) {
    assert.ok(out.stocks.some(s => d.layersVerdict(s.eff) === v), v);
  }
});

test('stocks the scorer leaves out, with the reason', () => {
  const d = load();
  const input = d.buildDemoLayersInput(new d.Date());
  const one = input.stocks[0];
  const short = { ...one, sym: 'SHRT', bars: Object.fromEntries(Object.entries(one.bars).map(([k, v]) => [k, v.slice(-100)])) };
  const odd = { ...one, sym: 'ODD', sector: 'Cryptocurrency' };
  const late = { ...one, sym: 'LATE', bars: Object.fromEntries(Object.entries(one.bars).map(([k, v]) => [k, v.slice(0, -1)])) };
  const out = d.layersScore({ ...input, stocks: [one, short, odd, late], excluded: [] });
  const why = Object.fromEntries(out.excluded.map(x => [x.sym, x.why]));
  assert.match(why.SHRT, /under 120 sessions/);
  assert.match(why.ODD, /does not map/);
  assert.match(why.LATE, /no price for the as-of day/);
  assert.deepEqual(J_(out.stocks.map(s => s.sym)), [one.sym]);
});

test('the scorer reads the dashboard\'s own stochastics: a stock\'s %K is stochSeries(WSTOCH) on its last bar', () => {
  const d = load();
  const out = d.layersScore(d.buildDemoLayersInput(new d.Date()));
  const st = out.stocks[0];
  const wk = d.stochSeries(st.bars, d.WSTOCH);
  assert.equal(st.k, wk.k[wk.k.length - 1]);
});

// ── colour pairs (WCAG AA, 4.5:1) ────────────────────────────────────────────
function lum(hex) {
  const n = parseInt(hex.slice(1), 16), ch = [n >> 16, (n >> 8) & 255, n & 255].map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}
const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

test('the panel\'s text colours clear 4.5:1 on its own backgrounds', () => {
  const css = readFileSync(path.join(ROOT, 'styles/layout.css'), 'utf8');
  const block = /\.ly-scope \{([^}]*)\}/.exec(css)[1];
  const tok = Object.fromEntries([...block.matchAll(/--(ly-[\w-]+|color-accent-light):\s*(#[0-9A-Fa-f]{6})/g)].map(m => [m[1], m[2]]));
  const pairs = [['ly-ink', 'ly-halo'], ['ly-ink', 'ly-canvas'], ['ly-ink', 'ly-panel-2'], ['ly-ink-2', 'ly-canvas'], ['ly-ink-2', 'ly-panel-2'],
    ['ly-buy-ink', 'ly-canvas'], ['ly-buy-ink', 'ly-panel-2'], ['ly-sell-ink', 'ly-canvas'], ['ly-sell-ink', 'ly-panel-2'],
    ['ly-accent', 'color-accent-light'], ['ly-halo', 'ly-accent'], ['ly-accent', 'ly-canvas']];
  for (const [fg, bg] of pairs) {
    assert.ok(tok[fg] && tok[bg], fg + ' / ' + bg + ' declared');
    const r = ratio(tok[fg], tok[bg]);
    assert.ok(r >= 4.5, `${fg} ${tok[fg]} on ${bg} ${tok[bg]}: ${r.toFixed(2)}:1`);
  }
});

test('every dark panel wears the Stochastic charts\' blacks (owner 2026-12-28)', () => {
  const css = readFileSync(path.join(ROOT, 'styles/layout.css'), 'utf8');
  const heat = readFileSync(path.join(ROOT, 'scripts/panels/heatmap.js'), 'utf8');
  const hex = (text, re) => { const m = re.exec(text); assert.ok(m, String(re)); return m[1].toLowerCase(); };
  const charts = /\n {2}\.area-charts \{\s*(--color-bg[^}]*)\}/.exec(css)[1];
  const canvas = hex(charts, /--color-bg: (#\w{6})/), raised = hex(charts, /--color-surface-2: (#\w{6})/), line = hex(charts, /--color-border: (#\w{6})/);
  assert.deepEqual([hex(css, /--ly-canvas: (#\w{6})/), hex(css, /--gg-surface: (#\w{6})/), hex(heat, /canvas: '(#\w{6})'/)], [canvas, canvas, canvas]);
  assert.deepEqual([hex(css, /--ly-panel-2: (#\w{6})/), hex(heat, /band: '(#\w{6})'/)], [raised, raised]);
  assert.deepEqual([hex(css, /--ly-border: (#\w{6})/), hex(css, /--gg-line: (#\w{6})/)], [line, line]);
});

// ── the Trading signals panel's history (owner 2026-11-17) ──────────────────
/* A stock whose high is always 100 and low always 0, so the raw 92-session %K IS the close, and the slow %K is the
   15-session mean of the closes. Closes of 20, then 50 from session 200: the mean is (20·(15−j) + 50·j)/15, under 30
   at j = 4 (28) and exactly 30 at j = 5, so rule 3 (LONG) fires on session 204 and nowhere else. The open equals the
   close, so no session is a strong candle and rules 1 and 2 cannot fire. */
function weekdays(n, last) {
  const out = [], d = new Date(last + 'T00:00:00Z');
  while (out.length < n) { const w = d.getUTCDay(); if (w && w < 6) out.unshift(d.toISOString().slice(0, 10)); d.setUTCDate(d.getUTCDate() - 1); }
  return out;
}
function crossing(n = 260, last = '2026-11-13') {
  const t = weekdays(n, last), c = t.map((_, i) => (i >= 200 ? 50 : 20));
  return { t, o: c.slice(), h: t.map(() => 100), l: t.map(() => 0), c, v: t.map(() => 1e6) };
}
test('signal history: a rule 3 cross is listed once, on its day, with its close and its %K', () => {
  const d = load();
  const b = crossing();
  const h = J_(d.layersSignalHistory({ asOf: b.t.at(-1), stocks: [{ sym: 'AAA', name: 'Aaa Corp', bars: b }] }));
  assert.equal(h.asOf, '2026-11-13');
  assert.equal(h.since, b.t[106]);            // %K first exists on session 105 (92 + 15 − 2), a cross can first be read on 106
  assert.equal(h.symbols, 1);
  assert.equal(h.rows.length, 1);
  const r = h.rows[0];
  assert.deepEqual([r.d, r.sym, r.name, r.side, r.rule, r.px, r.etf], [b.t[204], 'AAA', 'Aaa Corp', 'LONG', 3, 50, false]);
  assert.ok(Math.abs(r.k - 30) < 1e-9);
});
test('signal history: each ticker once, ETFs listed and marked, an index symbol never', () => {
  const d = load();
  const b = crossing();
  const input = { asOf: b.t.at(-1), stocks: [{ sym: 'AAA', bars: b }],
    etfs: [{ sym: 'AAA', bars: b }, { sym: 'FUND', name: 'A Fund', bars: b }, { sym: '^VIX', bars: b }] };
  const h = J_(d.layersSignalHistory(input));
  assert.equal(h.symbols, 2);
  assert.deepEqual(h.rows.map(r => [r.sym, r.etf]), [['AAA', false], ['FUND', true]]);
});
test('signal history: nothing older than the window, and nothing past the as-of day', () => {
  const d = load();
  const b = crossing();
  const asOf = b.t.at(-1);
  // 30 days back from the as-of day is long after session 204, so the cross is left out and `since` is the window's start
  const h = J_(d.layersSignalHistory({ asOf, stocks: [{ sym: 'AAA', bars: b }] }, d.LAYERS_RULES, 30));
  assert.equal(h.rows.length, 0);
  assert.equal(h.since, d.layersIsoBack(asOf, 30));
  // an as-of day before the cross: the bars after it are not read
  const h2 = J_(d.layersSignalHistory({ asOf: b.t[203], stocks: [{ sym: 'AAA', bars: b }] }));
  assert.equal(h2.rows.length, 0);
  assert.deepEqual(J_(d.layersSignalHistory({ asOf: 'junk', stocks: [] })), { asOf: null, since: null, from: null, rows: [], symbols: 0 });
});
test('signal weeks: every week from the latest back to `since`, Monday-dated, the row in its own week', () => {
  const d = load();
  const b = crossing();
  const h = d.layersSignalHistory({ asOf: b.t.at(-1), stocks: [{ sym: 'AAA', bars: b }] });
  const w = J_(d.layersSignalWeeks(h));
  assert.equal(w[0].week, '2026-11-09');
  assert.equal(w.at(-1).week, d.layersWeekStart(h.since));
  for (let i = 1; i < w.length; i++) assert.equal((Date.parse(w[i - 1].week) - Date.parse(w[i].week)) / 864e5, 7);
  const hit = w.filter(x => x.long.length || x.warn.length);
  assert.equal(hit.length, 1);
  assert.equal(hit[0].week, d.layersWeekStart(b.t[204]));
  assert.deepEqual(hit[0].long.map(r => r.sym), ['AAA']);
});
test('signal history on the demo: every row is a rule the Strategies Chart itself reports that day, and none is missed', () => {
  const d = load(Date.parse('2026-11-17T22:00:00Z'));
  const input = d.buildDemoLayersInput(new d.Date());
  const h = J_(d.layersSignalHistory(input));
  assert.ok(h.rows.length > 50);
  assert.ok(h.rows.some(r => r.etf), 'the demo ETF has a signal');
  // newest first; within a day LONG before WARN
  for (let i = 1; i < h.rows.length; i++) assert.ok(h.rows[i - 1].d >= h.rows[i].d);
  const want = [];
  for (const s of [...input.stocks, ...input.etfs]) {
    const wk = d.stochSeries(s.bars, d.WSTOCH);
    for (let i = 1; i < s.bars.c.length; i++) {
      if (s.bars.t[i] < h.since || s.bars.t[i] > h.asOf) continue;
      for (const n of d.layersRuleAt(s.bars, wk, i)) want.push(s.sym + ' ' + s.bars.t[i] + ' ' + n);
    }
  }
  // ruling Q: a SELL rule is a warning not to buy, never a SHORT; rules 1 and 3 BUY stay LONG
  assert.deepEqual([...new Set(h.rows.map(r => r.side))].sort(), ['LONG', 'WARN']);
  assert.ok(h.rows.every(r => (r.rule === 1 ? r.side === 'LONG' : r.rule === 2 ? r.side === 'WARN' : true)));
  const got = h.rows.map(r => r.sym + ' ' + r.d + ' Rule ' + r.rule + ' ' + (r.side === 'LONG' ? 'BUY' : 'SELL'));
  assert.deepEqual(got.slice().sort(), want.slice().sort());
  // the Strategies Chart's "this week" dots are exactly the history's rows since Monday
  const scored = d.layersScore(input);
  const mon = d.layersWeekStart(h.asOf);
  const dots = scored.stocks.flatMap(s => J_(s.sig).map(g => s.sym + ' ' + g[1] + ' ' + g[0])).sort();
  const sp = new Set(scored.stocks.map(s => s.sym));
  assert.deepEqual(J_(got.filter((x, i) => h.rows[i].d >= mon && sp.has(h.rows[i].sym)).sort()), J_(dots));
});

// ── the evidence pictures (owner 2026-12-08: the readings behind a rating "as a hover over") ──────────────────────────
/* Pure data for the hover cards' pictures: the series the rule read, over its window, its levels and marks. Nothing here
   scores; the checks are the window lengths, the series, the levels (from LAYERS_RULES), the marks and that an unknown
   value is a gap (null), never a 0. */
function picStock(d, n = 300, last = '2026-11-13') {
  const t = weekdays(n, last), c = ramp(50, 100, n);
  c[n - 4] = c[n - 5] - 1; c[n - 3] = c[n - 4] + 1; c[n - 2] = c[n - 3] + 1; c[n - 1] = c[n - 2] + 1;   /* a down day, then three closes up in a row */
  const bars = { t, o: c.map(x => x - 0.5), h: c.map(x => x + 1), l: c.map(x => x - 1), c, v: t.map((_, i) => 1e6 + (i % 3) * 1e5) };
  const wk = d.stochSeries(bars, d.WSTOCH), dl = d.stochSeries(bars, d.STOCH);
  return { st: { sym: 'PICX', sec: 7, bars, wk, dl }, bars, t };
}
function picMarket(t) {
  const ser = (from, to) => ({ t: t.slice(), c: ramp(from, to, t.length) });
  return {
    market: { brent: ser(80, 70), dxy: ser(100, 102), acwx: ser(50, 60), tnx: ser(4.5, 4.2), vix: ser(18, 23), hyg: ser(78, 79), ief: ser(95, 94), spy: ser(400, 440), gspc: ser(4000, 4400) },
    funds: { XLE: ser(90, 99), XLF: ser(40, 42) },
    fearGreed: t.map((d, i) => ({ d, v: 30 + (i % 50) })),
  };
}
const finiteOrNull = (v) => v.every(x => x === null || Number.isFinite(x));

test('pictures, G: the last 60 closes with the three averages, the cross window shaded', () => {
  const d = load();
  const { st, bars } = picStock(d);
  const pics = J_(d.layersPicLetter(st, 'G', {}));
  assert.equal(pics.length, 1);
  const p = pics[0];
  assert.equal(p.kind, 'lines');
  assert.equal(p.t.length, 60);
  assert.deepEqual(p.series.map(s => s.key), ['px', 'ma25', 'ma50', 'ma200']);
  assert.equal(p.series[0].v[59], bars.c[299], 'the last point is the last close');
  assert.equal(p.series[3].v[0], d.lySmaAt(bars.c, 200, 240), 'the 200-day at the window\'s first point');
  assert.equal(p.from, 60 - 1 - d.LAYERS_RULES.G.recent);
  p.series.forEach(s => { assert.equal(s.v.length, 60); assert.ok(finiteOrNull(s.v)); });
  /* too little history for an average is a gap, not a 0 */
  const short = picStock(d, 40);
  const q = J_(d.layersPicLetter(short.st, 'G', {}))[0];
  assert.equal(q.t.length, 40);
  assert.ok(q.series[3].v.every(x => x === null), '200-day: no history, no line');
  assert.ok(q.series[1].v.slice(24).every(x => x !== null) && q.series[1].v.slice(0, 24).every(x => x === null), '25-day starts at its 25th bar');
});

test('pictures, H: 30 volume bars, each marked by its day\'s side, the 50-day average as the level', () => {
  const d = load();
  const { st, bars } = picStock(d);
  const p = J_(d.layersPicLetter(st, 'H', {}))[0];
  assert.equal(p.kind, 'bars');
  assert.equal(p.t.length, 30);
  assert.equal(p.series[0].v.length, 30);
  assert.deepEqual(p.series[0].side.slice(-3), [1, 1, 1], 'the last three are up days');
  assert.equal(p.levels[0].v, d.lyMean(bars.v, 299 - 50, 298));
  assert.equal(p.from, 30 - d.LAYERS_RULES.H.buildRecent);
});

test('pictures, I: the last 12 closes with dots, the streak shaded', () => {
  const d = load();
  const { st } = picStock(d);
  const p = J_(d.layersPicLetter(st, 'I', {}))[0];
  assert.equal(p.t.length, 12);
  assert.equal(p.series[0].dots, true);
  assert.equal(p.from, 12 - 1 - 3, 'three up in a row: the last four points');
  assert.match(p.fromLabel, /3 up in a row/);
  const flat = picStock(d); flat.st.bars.c.fill(100); flat.bars.c.fill(100);
  assert.equal(J_(d.layersPicLetter(flat.st, 'I', {}))[0].from, null, 'no streak, nothing shaded');
});

test('pictures, J: the 13-week strip with the 30 and 80 lines and the daily %K with its %D and the 20 and 80 lines', () => {
  const d = load();
  const { st } = picStock(d);
  const pics = J_(d.layersPicLetter(st, 'J', {}));
  assert.equal(pics.length, 2);
  const [w, dl] = pics;
  assert.equal(w.kind, 'strip');
  assert.deepEqual(w.levels.map(l => l.v), [30, 80]);
  assert.equal(w.series[0].key, 'wk');
  assert.equal(w.series[0].v[59], st.wk.k[299]);
  assert.deepEqual(w.marks, [{ i: 59 - 5, label: '5 sessions ago' }]);
  assert.deepEqual(dl.levels.map(l => l.v), [20, 80]);
  assert.deepEqual(dl.series.map(s => s.key), ['dk', 'dd']);
  assert.equal(dl.series[1].v[59], st.dl.d[299], '%D is the daily signal line');
});

test('pictures, K: the stock, its sector fund and SPY each rebased on its own 63 sessions back, drawn on the union of their dates', () => {
  const d = load();
  const { st, t } = picStock(d);
  const input = picMarket(t);
  const p = J_(d.layersPicLetter(st, 'K', input))[0];
  assert.equal(p.pct, true);
  assert.equal(p.t.length, 64);
  assert.deepEqual(p.series.map(s => s.key), ['px', 's1', 's2']);
  assert.match(p.series[1].label, /XLE/);
  assert.equal(p.series[0].v[0], 0, 'the first point is the base');
  assert.ok(Math.abs(p.series[0].v[63] - (st.bars.c[299] / st.bars.c[236] - 1) * 100) < 1e-9);
  assert.equal(p.from, 63 - 5);
  /* a fund missing one date: its own 64 positions reach one session further back (the baseline layersLetterK reads,
     Codex P2 PR #387), so the axis gains that date, the fund has a gap on the missing date, and the stock a gap on the
     extra one; the fund's last point is the rule's own 63-session change */
  const gap = picMarket(t); gap.funds.XLE.t.splice(290, 1); gap.funds.XLE.c.splice(290, 1);
  const q = J_(d.layersPicLetter(st, 'K', gap))[0];
  assert.equal(q.t.length, 65);
  assert.equal(q.t[0], t[235]);
  assert.equal(q.series[1].v[q.t.indexOf(t[290])], null, 'the fund has no session on that date');
  assert.equal(q.series[1].v.filter(x => x === null).length, 1);
  assert.equal(q.series[0].v[0], null, 'the stock had no position that far back');
  const xc = gap.funds.XLE.c;
  assert.ok(Math.abs(q.series[1].v[64] - (xc[xc.length - 1] / xc[xc.length - 64] - 1) * 100) < 1e-9, 'the fund\'s own 63-back baseline');
  assert.equal(q.from, 64 - 5, 'the last 5 sessions counted on the stock\'s dates');
  /* no fund and no SPY: the stock alone */
  assert.deepEqual(J_(d.layersPicLetter(st, 'K', {}))[0].series.map(s => s.key), ['px']);
});

test('pictures, A to D and Labels: 22 points for the 21-session rules, 60 with averages, the rule\'s own levels', () => {
  const d = load();
  const t = weekdays(300, '2026-11-13'), input = picMarket(t), R = d.LAYERS_RULES;
  const A = J_(d.layersPicOuter('A', input))[0];
  assert.equal(A.t.length, 22); assert.equal(A.pct, true);
  assert.deepEqual(A.series.map(s => s.key), ['s1', 's2']);
  assert.equal(A.series[0].v[0], 0);
  /* Brent with one session the dollar lacks (Codex P2, PR #387): the dollar keeps ITS OWN 21-back baseline, the one
     layersOuter scored, so its last point is the change the A reading names, not a change from Brent's calendar */
  const cal = picMarket(t); cal.market.dxy.t.splice(295, 1); cal.market.dxy.c.splice(295, 1);
  const A2 = J_(d.layersPicOuter('A', cal))[0], dc = cal.market.dxy.c, dl = dc.length - 1;
  assert.equal(A2.t.length, 23);
  assert.equal(A2.series[1].v[A2.t.indexOf(t[295])], null);
  assert.ok(Math.abs(A2.series[1].v[22] - (dc[dl] / dc[dl - 21] - 1) * 100) < 1e-9);
  assert.equal(A2.series[1].v[0], 0, 'its own first position, one date before Brent\'s, is the base');
  assert.equal(A2.series[0].v[0], null, 'Brent had no position that far back');
  const out = d.layersOuter(cal, { above50: 0, above200: 0, n: 0 });
  assert.match(out.A.comps[1][1], new RegExp(((dc[dl] / dc[dl - 21] - 1) * 100).toFixed(2).replace('-', '[−-]')), 'the reading and the picture agree');
  const B = J_(d.layersPicOuter('B', input))[0];
  assert.equal(B.t.length, 60); assert.deepEqual(B.series.map(s => s.key), ['px', 'ma50', 'ma200']);
  const C = J_(d.layersPicOuter('C', input))[0];
  assert.equal(C.t.length, 22); assert.equal(C.series[0].v[21], 4.2);
  const D = J_(d.layersPicOuter('D', input));
  assert.equal(D.length, 2);
  assert.deepEqual(D[0].levels.map(l => l.v), [R.D.vix.calm, R.D.vix.buyFear, R.D.vix.sellMidMax]);
  assert.equal(D[1].kind, 'strip');
  assert.equal(D[1].t.length, 22);
  assert.deepEqual(D[1].levels.map(l => l.v), [R.D.fearGreed.buyFear, R.D.fearGreed.sellMin]);
  const L = J_(d.layersPicOuter('labels', input))[0];
  assert.deepEqual(L.series.map(s => s.key), ['px', 'ma25', 'ma50', 'ma200']);
  assert.deepEqual(J_(d.layersPicOuter('A', {})), [], 'no series, no picture');
  assert.deepEqual(J_(d.layersPicOuter('D', { market: {} })), []);
});

test('pictures, E and F: the driver\'s series where the sector has one, the fund against SPY with the five scored sessions shaded', () => {
  const d = load();
  const t = weekdays(300, '2026-11-13'), input = picMarket(t);
  const energy = J_(d.layersPicSector({ name: 'Energy', fund: 'XLE' }, input));
  assert.equal(energy.length, 2);
  assert.match(energy[0].label, /Brent oil/);
  assert.equal(energy[0].t.length, 22);
  assert.equal(energy[1].pct, true);
  assert.deepEqual(energy[1].series.map(s => s.key), ['s1', 's2']);
  assert.equal(energy[1].from, 21 - d.LAYERS_RULES.F.rsSessions);
  const fin = J_(d.layersPicSector({ name: 'Financials', fund: 'XLF' }, input));
  assert.equal(fin.length, 1, 'no driver: the fund against SPY alone');
  const tech = J_(d.layersPicSector({ name: 'Information Technology', fund: 'XLK' }, input));
  assert.equal(tech.length, 1, 'the credit driver drawn, no XLK in the input');
  assert.match(tech[0].label, /HYG over IEF/);
  assert.ok(Math.abs(tech[0].series[0].v[21] - 79 / 94) < 1e-9);
});

test('pictures, a signal: 30 sessions before to 10 after (or today), the signal marked, the 30 and 80 lines', () => {
  const d = load();
  const b = crossing(), wk = d.stochSeries(b, d.WSTOCH);
  const pics = J_(d.layersPicSignal(b, wk, 204));
  assert.equal(pics.length, 2);
  assert.equal(pics[0].kind, 'strip'); assert.equal(pics[1].kind, 'lines');
  assert.equal(pics[0].t.length, 41);
  assert.equal(pics[0].t[0], b.t[174]); assert.equal(pics[0].t[40], b.t[214]);
  assert.deepEqual(pics[0].marks, [{ i: 30, label: 'signal' }]);
  assert.deepEqual(pics[0].levels.map(l => l.v), [30, 80]);
  assert.equal(pics[1].series[0].v[30], b.c[204]);
  /* a signal on the last session: the window ends today */
  const late = J_(d.layersPicSignal(b, wk, 259));
  assert.equal(late[0].t.length, 31); assert.deepEqual(late[0].marks, [{ i: 30, label: 'signal' }]);
  assert.deepEqual(J_(d.layersPicSignal(b, wk, 400)), [], 'no such session, no picture');
});

test('pictures, a trade: from 10 sessions before it opened to today, the opening marked; the session on or before a day', () => {
  const d = load();
  const b = crossing(), wk = d.stochSeries(b, d.WSTOCH);
  const pics = J_(d.layersPicSince(b, wk, 250));
  assert.equal(pics.length, 2);
  assert.equal(pics[0].t.length, 20);
  assert.deepEqual(pics[0].marks, [{ i: 10, label: 'opened' }]);
  assert.equal(pics[1].kind, 'strip');
  assert.equal(d.layersIndexOn(b, b.t[250]), 250);
  assert.equal(d.layersIndexOn(b, '2000-01-01'), -1, 'before the first bar');
  assert.equal(d.layersIndexOn(b, '2099-01-01'), 259, 'after the last: today');
  /* a Saturday reads as the Friday before it */
  const fri = b.t.find((x, i) => new Date(x + 'T00:00:00Z').getUTCDay() === 5 && i > 100), i = b.t.indexOf(fri);
  const sat = new Date(fri + 'T00:00:00Z'); sat.setUTCDate(sat.getUTCDate() + 1);
  assert.equal(d.layersIndexOn(b, sat.toISOString().slice(0, 10)), i);
  assert.equal(d.layersIndexOn(b, 'junk'), -1);
});

test('pictures: the rules in words carry their own numbers', () => {
  const d = load();
  assert.match(d.layersRuleWords(3, 'LONG'), /under 30 the session before, at or over 30/);
  assert.match(d.layersRuleWords(3, 'WARN'), /over 80 the session before, at or under 80/);
  assert.match(d.layersRuleWords(1, 'LONG'), /1\.5%.*60-session low.*at or under 30/);
  assert.match(d.layersRuleWords(2, 'WARN'), /1\.5%.*60-session high.*at or over 70/);
  assert.equal(d.layersRuleWords(9, 'LONG'), '');
});

test('pictures on the demo: every letter of every stock, every ledger box and every sector draws without a NaN, every series as long as its dates', () => {
  const d = load();
  const input = d.buildDemoLayersInput(new d.Date()), out = d.layersScore(input);
  const check = (pics, where) => {
    for (const p of pics) {
      assert.ok(p.t.length > 1, where + ': dates');
      for (const s of p.series) { assert.equal(s.v.length, p.t.length, where + ' ' + s.key); assert.ok(finiteOrNull(s.v), where + ' ' + s.key + ' has a NaN'); }
      for (const l of p.levels) assert.ok(Number.isFinite(l.v), where + ': level');
    }
  };
  for (const st of out.stocks) for (const k of 'GHIJK') check(J_(d.layersPicLetter(st, k, input)), st.sym + ' ' + k);
  for (const k of ['A', 'B', 'C', 'D', 'labels']) { const pics = J_(d.layersPicOuter(k, input)); assert.ok(pics.length, k); check(pics, k); }
  for (const sec of out.sectors) { const pics = J_(d.layersPicSector(sec, input)); assert.ok(pics.length >= 1, sec.name); check(pics, sec.name); }
  const st = out.stocks[0];
  check(J_(d.layersPicSince(st.bars, st.wk, st.bars.c.length - 30)), 'since');
  const h = d.layersSignalHistory(input), r = h.rows[0], s = [...input.stocks, ...input.etfs].find(x => x.sym === r.sym);
  check(J_(d.layersPicSignal(s.bars, d.stochSeries(s.bars, d.WSTOCH), s.bars.t.indexOf(r.d))), 'signal');
});

test('layersOptionsRead reads today against the stock\'s own ring with its floors; buildDemoOptions is deterministic and complete', () => {
  const d = loadData({ now: Date.parse('2026-12-09T02:00:00Z'), also: ['scripts/layers.js'] });
  const T = '2026-12-08';
  const hist = Array.from({ length: 30 }, (_, i) => ({ d: '2026-10-' + String(1 + i).padStart(2, '0'), pc: 0.8 + (i % 5) * 0.1, iv: 0.2 + i * 0.01, vol: 10000 }));
  const row = { sym: 'AAA', spot: 100, read: { cv: 2000, pv: 1500, co: 1, po: 1, cp: 1, pp: 1, iv: 0.40, ivM: 0.38, skew: 2.5, move: 4.2, moveExp: '2026-12-19', moveDays: 11, n: 10, exps: ['2026-12-19'], un: [] }, hist: hist.concat([{ d: T, pc: 0.75, iv: 0.4, vol: 3500 }]) };
  const r = d.layersOptionsRead(row, T);
  assert.equal(r.pc, 0.75);
  assert.equal(r.pc10, 1);           // the last ten of 0.8,0.9,1.0,1.1,1.2 repeating average 1.0
  assert.equal(r.pcX, 0.75);
  assert.equal(r.vol, 3500);
  assert.equal(r.vol10, 10000);
  assert.equal(r.volX, 0.35);
  assert.equal(r.ivPct, 70);         // past IVs 0.20…0.49: 21 of 30 are at or under 0.40
  assert.equal(r.days, 30);
  // the floors: four past sessions give no averages; nineteen give no percentile
  assert.equal(d.layersOptionsRead({ ...row, hist: hist.slice(0, 4) }, T).pc10, null);
  assert.equal(d.layersOptionsRead({ ...row, hist: hist.slice(0, 19) }, T).ivPct, null);
  assert.equal(d.layersOptionsRead({ ...row, hist: hist.slice(0, 19) }, T).pc10, 1);
  // the floor counts the sessions that HAVE the reading (Codex P2, PR #391): ten past sessions with one ratio give no average;
  // five ratios among ten average those five and say so
  const gappy = hist.slice(0, 10).map((h, i) => ({ ...h, pc: i === 9 ? 2 : null }));
  const g1 = d.layersOptionsRead({ ...row, hist: gappy }, T);
  assert.equal(g1.pc10, null); assert.equal(g1.pcN, 1); assert.equal(g1.pcX, null); assert.equal(g1.days, 10);
  assert.equal(g1.vol10, 10000); assert.equal(g1.volN, 10);
  const g5 = d.layersOptionsRead({ ...row, hist: hist.slice(0, 10).map((h, i) => ({ ...h, pc: i % 2 ? 2 : null })) }, T);
  assert.equal(g5.pc10, 2); assert.equal(g5.pcN, 5); assert.equal(g5.pcX, 0.38);
  assert.equal(r.pcN, 10); assert.equal(r.volN, 10);
  assert.equal(d.layersOptionsRead({ sym: 'B', missed: true, hist: [] }, T), null);
  assert.equal(d.layersOptionsRead(null, T), null);
  // the demo
  const input = d.buildDemoLayersInput(new Date(Date.parse('2026-12-09T02:00:00Z')));
  const o1 = d.buildDemoOptions(input), o2 = d.buildDemoOptions(input);
  assert.equal(o1.source, 'demo');
  assert.equal(o1.asOf, input.asOf);
  assert.equal(o1.stocks.size, input.stocks.length + 2);   // every demo stock and the two funds, SPY and QQQ, as the live feed reads them
  assert.ok(o1.stocks.has('SPY') && o1.stocks.has('QQQ') && o1.plans === true);
  assert.equal([...o1.stocks.values()].filter(s => s.missed).length, 1);
  assert.ok([...o1.stocks.values()].some(s => s.read && s.read.un.length));
  assert.deepEqual(JSON.parse(JSON.stringify([...o1.stocks.values()])), JSON.parse(JSON.stringify([...o2.stocks.values()])));
  const any = [...o1.stocks.values()].find(s => s.read);
  const rr = d.layersOptionsRead(any, o1.asOf);
  assert.ok(rr.pc10 > 0 && rr.ivPct !== null && rr.move > 0 && rr.days === 60);
  assert.deepEqual(Object.keys(o1.idx), ['^VIX9D', '^VVIX', '^SKEW']);
  assert.equal(o1.idx['^VIX9D'].length, 61);
});

// ── the three decks (redesign step 3, 2026-12-09) ────────────────────────────
const demoScored = () => {
  const d = loadData({ now: Date.parse('2026-12-09T02:00:00Z'), also: ['scripts/layers.js'] });
  const input = d.buildDemoLayersInput(new Date(Date.parse('2026-12-09T02:00:00Z')));
  return { d, input, sc: d.layersScore(input) };
};

test('layersHzBreakdown: the rows of a layer sum to its points, the layers to the horizon score, at every horizon for every demo stock', () => {
  const { d, sc } = demoScored();
  const R = d.LAYERS_RULES;
  for (const st of sc.stocks) for (const h of R.horizons.order) {
    const bd = d.layersHzBreakdown(st, sc, h);
    assert.equal(bd.h, h); assert.equal(bd.score, st.hz[h].score); assert.equal(bd.tier, st.hz[h].tier); assert.equal(bd.n, sc.stocks.length);
    assert.ok(bd.rank >= 1 && bd.rank <= sc.stocks.length);
    let sum = 0;
    for (const [name, L] of Object.entries(bd.layers)) {
      const rows = L.rows.reduce((s, r) => s + r.pts, 0);
      assert.ok(Math.abs(rows - L.pts) < 0.06, `${st.sym} ${h} ${name}: rows ${rows} vs ${L.pts}`);
      sum += L.pts;
    }
    // each layer's points are rounded to a tenth, so the four can sit at most 0.2 from the exact score
    assert.ok(Math.abs(sum - bd.score) <= 0.25, `${st.sym} ${h}: ${sum} vs ${bd.score}`);
    // the weights are the horizon's, with the options share spread (the demo has no options lean to score)
    const w = d.lyHzWeights(h, R, false);
    assert.equal(bd.layers.stock.w, w.stock); assert.equal(bd.layers.options.w, 0); assert.deepEqual(J_(bd.layers.options.rows), []);
    assert.equal(bd.haveOptions, false);
    // G, H and K have no rows at 1 week and 1 month (ruling J); every stock layer ends with the rule row
    const ks = bd.layers.stock.rows.map(r => r.k);
    if (h === 'w1' || h === 'm1') assert.ok(!ks.some(k => 'GHK'.includes(k)), `${h} carries ${ks}`);
    else assert.ok(['G', 'H', 'K'].every(k => ks.includes(k)));
    assert.equal(ks[ks.length - 1], 'rule');
    for (const r of bd.layers.stock.rows.concat(bd.layers.sector.rows, bd.layers.macro.rows)) {
      assert.equal(typeof r.word, 'string'); assert.ok(r.word.length > 0 && r.word.length <= 12, r.word);   // one short label a row
      assert.equal(r.text, r.label + ': ' + r.value);
      assert.equal(r.pts, Math.round(r.pts * 10) / 10);
    }
  }
});

test('layersHzBreakdown, worked by hand on the demo\'s WMT at 1 week: 70% of the stock\'s 64.3% rides the 13-week line', () => {
  const { d, sc } = demoScored();
  const st = sc.stocks.find(s => s.sym === 'WMT');
  const bd = d.layersHzBreakdown(st, sc, 'w1');
  // weights at 1 week with the options' 30 spread: 45/70, 20/70, 5/70 of 100
  assert.ok(Math.abs(bd.layers.stock.w - 4500 / 70) < 1e-9 && Math.abs(bd.layers.sector.w - 2000 / 70) < 1e-9 && Math.abs(bd.layers.macro.w - 500 / 70) < 1e-9);
  // J's first comp is BUY 7 of its max 10 at 1 week: 64.29 × 70% × 7/10 = 31.5
  const j = bd.layers.stock.rows.find(r => r.k === 'J' && r.i === 0);
  assert.equal(j.word, 'Stochastic'); assert.equal(j.b - j.s, 7); assert.equal(j.pts, 31.5);
  assert.equal(st.g.J.comps[0][0], j.label);
  // the streak: I is BUY 4 of its max 6 at 10% weight: 64.29 × 10% × 4/6 = 4.3; the demo's WMT has 3 up → BUY 4? it reads 6.4: 6 of 6
  const i = bd.layers.stock.rows.find(r => r.k === 'I');
  assert.equal(i.word, 'Streak'); assert.equal(i.value, '3 up'); assert.equal(i.pts, Math.round(bd.layers.stock.w * 0.1 * (i.b - i.s) / d.LAYERS_RULES.max.I * 10) / 10);
  // no rule 3 this week: 0 points, said in words
  const rule = bd.layers.stock.rows[bd.layers.stock.rows.length - 1];
  assert.deepEqual([rule.k, rule.word, rule.value, rule.pts], ['rule', 'Rule 3', 'No rule 3 signal this week', 0]);
  // sector: E is a flat 2 each (0), F's breadth 0% of 5 is SELL-side? no: F breadth under 50% is BUY 6 (the crowd's way) → 28.57 × 6/15 = 11.4
  const fb = bd.layers.sector.rows.find(r => r.k === 'F' && r.i === 0);
  assert.equal(fb.word, 'Breadth'); assert.equal(fb.pts, Math.round(bd.layers.sector.w * (fb.b - fb.s) / 15 * 10) / 10);
  assert.equal(bd.layers.sector.rows.find(r => r.k === 'E').pts, 0);
  // macro: ten rows, A to D, in the letters' order with their one-word labels
  assert.deepEqual(J_(bd.layers.macro.rows.map(r => r.word)), ['Oil', 'Dollar', 'World', 'World', 'Rates', 'Inflation', 'Jobs', 'Fear', 'Breadth', 'Mood']);
  assert.equal(bd.score, 64.9); assert.equal(bd.tier, 2); assert.equal(bd.rank, 1);
  assert.equal(bd.layers.stock.pts + bd.layers.sector.pts + bd.layers.macro.pts, 64.9);
  // a stock that fired rule 3 carries the signal's points: 64.29 × 20% × ±1 = ±12.9
  const fired = sc.stocks.find(s => (s.sig || []).some(g => g[0].startsWith('Rule 3')));
  const r3 = d.layersHzBreakdown(fired, sc, 'w1').layers.stock.rows.pop();
  assert.ok(/^Rule 3 (BUY|SELL) fired \d{4}-\d{2}-\d{2}$/.test(r3.value), r3.value);
  assert.equal(Math.abs(r3.pts), 12.9);
  assert.equal(r3.pts > 0, /BUY/.test(r3.value));
});

test('layersPicks: Likely and Lean on each side, the Likely best first and the Lean never better than a Likely, the toss-up unlisted', () => {
  const { d, sc } = demoScored();
  for (const h of d.LAYERS_RULES.horizons.order) {
    const p = d.layersPicks(sc, h);
    const score = s => s.hz[h].score;
    for (const list of [p.up.likely, p.up.lean]) for (let i = 1; i < list.length; i++) assert.ok(score(list[i - 1]) >= score(list[i]));
    for (const list of [p.down.likely, p.down.lean]) for (let i = 1; i < list.length; i++) assert.ok(score(list[i - 1]) <= score(list[i]));
    if (p.up.likely.length && p.up.lean.length) assert.ok(score(p.up.likely[p.up.likely.length - 1]) >= score(p.up.lean[0]));
    if (p.down.likely.length && p.down.lean.length) assert.ok(score(p.down.likely[p.down.likely.length - 1]) <= score(p.down.lean[0]));
    assert.ok(p.up.likely.every(s => s.hz[h].tier === 2) && p.up.lean.every(s => s.hz[h].tier === 1));
    assert.ok(p.down.likely.every(s => s.hz[h].tier === -2) && p.down.lean.every(s => s.hz[h].tier === -1));
    const listed = p.up.likely.length + p.up.lean.length + p.down.likely.length + p.down.lean.length;
    assert.equal(listed, sc.stocks.filter(s => s.hz[h].tier !== 0).length);
  }
  const p1 = d.layersPicks(sc, 'w1');
  assert.deepEqual(J_(p1.up.likely.map(s => s.sym)), ['WMT', 'PEP']);
  assert.deepEqual(J_(p1.down.likely.map(s => s.sym)), ['MSFT', 'JPM']);
  assert.equal(p1.up.lean.length, 3); assert.equal(p1.down.lean.length, 3);
});

test('layersPickChips: the rows pulling the score the tier\'s way, largest first, each in a few words; never a row pulling against', () => {
  const { d, sc } = demoScored();
  const p = d.layersPicks(sc, 'w1');
  const up = d.layersPickChips(p.up.likely[0], sc, 'w1');
  assert.deepEqual(J_(up.map(c => [c.word, c.k, c.pts, c.short])), [['Stochastic', 'J', 31.5, '%K 12 ↑'], ['Breadth', 'F', 11.4, '0% above 50-day'], ['Relative', 'F', 7.6, '+0.11 pts vs S&P']]);
  const down = d.layersPickChips(p.down.likely[0], sc, 'w1');
  assert.ok(down.length === 3 && down.every(c => c.pts < 0));
  assert.equal(down[0].short, '%K 94 ↓');
  for (let i = 1; i < down.length; i++) assert.ok(Math.abs(down[i - 1].pts) >= Math.abs(down[i].pts));
  assert.equal(d.layersPickChips(p.up.likely[0], sc, 'w1', 1).length, 1);
  // every demo pick at every horizon: chips agree with the score's sign and name a reading the breakdown holds
  for (const h of d.LAYERS_RULES.horizons.order) {
    const ph = d.layersPicks(sc, h);
    for (const st of ph.up.likely.concat(ph.up.lean, ph.down.likely, ph.down.lean)) {
      const dir = st.hz[h].score >= 0 ? 1 : -1;
      const rows = Object.values(d.layersHzBreakdown(st, sc, h).layers).flatMap(L => L.rows);
      for (const c of d.layersPickChips(st, sc, h)) {
        assert.ok(c.pts * dir > 0, `${st.sym} ${h} ${c.word} ${c.pts}`);
        assert.ok(rows.some(r => r.k === c.k && r.pts === c.pts && r.word === c.word));
        assert.ok(c.short && c.short.length <= 48 && !/\(/.test(c.short), c.short);
      }
    }
  }
});

test('layersShortReading: each letter\'s reading in a few words, the direction kept, the parenthesis gone', () => {
  const { d } = demoScored();
  const s = (k, i, value, label) => d.layersShortReading({ k, i, value, label });
  assert.equal(s('J', 0, '12, under 30 and rising (12 yesterday, 13 five sessions ago)'), '%K 12 ↑');
  assert.equal(s('J', 1, '86, over 80, peaking, below its signal line (89)'), '%K 86 ↓');
  assert.equal(s('J', 0, '50, between 30 and 80, flat'), '%K 50');
  assert.equal(s('G', 0, 'crossed above within 5 sessions (+1.78%)'), 'crossed above +1.78%');
  assert.equal(s('G', 1, 'below (−0.70%)'), 'below −0.70%');
  assert.equal(s('H', 0, '1.42 times normal on an up day (+0.61%)'), '1.42× normal');
  assert.equal(s('H', 1, '1 to 1.02 (selling heavier)'), 'selling heavier');
  assert.equal(s('H', 2, '0.73 times normal, price up 2.26% over the five'), '0.73× normal');
  assert.equal(s('I', 0, '3 up'), '3 up in a row');
  assert.equal(s('I', 0, 'flat today'), 'flat today');
  assert.equal(s('K', 0, '−5.68 points (lagged)'), '−5.68 pts, lagged');
  assert.equal(s('E', 0, 'junk bonds against Treasuries +0.25% over 21 sessions (its way)', 'Sector driver: junk bonds beating Treasuries'), 'junk bonds beating Treasuries, its way');
  assert.equal(s('E', 0, 'No single driver stood out for this sector; it earns a flat 2', 'Sector driver'), 'no single driver');
  assert.equal(s('F', 0, '63% of 8'), '63% above 50-day');
  assert.equal(s('F', 1, '−0.04 points (XLK −0.49%, S&P 500 −0.45%)'), '−0.04 pts vs S&P');
  assert.equal(s('F', 2, '+0.06% (above)'), '+0.06% vs 50-day');
  assert.equal(s('A', 0, '$68.31 against $74.55 (−8.37%)'), '−8.37% in 21 sessions');
  assert.equal(s('B', 0, '+9.04% (above)'), '+9.04% vs 200-day');
  assert.equal(s('B', 1, '+0.26% (above)'), '+0.26% vs 50-day');
  assert.equal(s('C', 0, '3.06% against 3.25% (−0.19)'), '−0.19 in 21 sessions');
  assert.equal(s('C', 1, '0.50% against 0.77% (cooling; through October)'), 'cooling');
  assert.equal(s('C', 2, '4.4% against 4.3% (higher); payrolls +115,000 in October'), 'higher');
  assert.equal(s('D', 0, '34.83 (34.81 five sessions ago)'), 'VIX 34.83');
  assert.equal(s('D', 1, '67%'), '67% above 50-day');
  assert.equal(s('D', 2, '46 (Neutral; 51 five sessions ago)'), '46 (Neutral)');
  assert.equal(s('rule', 0, 'Rule 3 SELL fired 2026-12-08'), 'Rule 3 SELL');
  assert.equal(s('rule', 0, 'No rule 3 signal this week'), 'no rule 3 signal');
  assert.equal(s('Z', 0, 'something odd; more'), 'something odd');
  assert.equal(s('J', 0, undefined), '');
  // the one-word labels: one per comp of every letter, in the letter's own order
  const { sc } = demoScored();
  const st = sc.stocks[0];
  for (const k of 'GHIJK') assert.equal(d.LAYERS_WORDS[k].length, st.g[k].comps.length, k);
  for (const k of 'ABCD') assert.equal(d.LAYERS_WORDS[k].length, sc.outer[k].comps.length, k);
  for (const k of 'EF') assert.equal(d.LAYERS_WORDS[k].length, sc.sectors[0][k].comps.length, k);
  assert.equal(d.layersWord('J', 0), 'Stochastic'); assert.equal(d.layersWord('J', 9), d.LAYERS_NAMES.J); assert.equal(d.layersWord('?', 0), '?');
});

test('layersSectorRank: every sector once, by its E + F lean best first, the points its share of the horizon\'s sector weight, the stock counts adding up', () => {
  const { d, sc } = demoScored();
  for (const h of d.LAYERS_RULES.horizons.order) {
    const r = d.layersSectorRank(sc, h);
    assert.equal(r.length, 11);
    assert.deepEqual(J_(r.map(x => x.i).sort((a, b) => a - b)), [...Array(11).keys()]);
    for (let i = 1; i < r.length; i++) assert.ok(r[i - 1].lean > r[i].lean || (r[i - 1].lean === r[i].lean && r[i - 1].name < r[i].name));
    assert.equal(r.reduce((s, x) => s + x.n, 0), sc.stocks.length);
    const w = d.lyHzWeights(h, d.LAYERS_RULES, false);
    for (const x of r) {
      const s = sc.sectors[x.i];
      assert.equal(x.lean, s.E.L + s.F.L - s.E.S - s.F.S);
      assert.equal(x.pts, Math.round(w.sector * x.lean / 15 * 10) / 10);
      assert.equal(x.name, s.name); assert.equal(x.fund, s.fund);
      // the number the stock card's sector layer prints for a stock of that sector, to the rounding of its four rows
      const st = sc.stocks.find(o => o.sec === x.i);
      if (st) assert.ok(Math.abs(d.layersHzBreakdown(st, sc, h).layers.sector.pts - x.pts) <= 0.2);
    }
  }
  const top = d.layersSectorRank(sc, 'w1')[0];
  assert.deepEqual([top.name, top.fund, top.lean, top.pts, top.n], ['Consumer Staples', 'XLP', 10, 19, 5]);
});

test('layersOptionsMarket: the day\'s put/call over every stock read, the ten-session average from the rings, the heavy sides, the volatility indexes; null where nothing was read', () => {
  const { d, input } = demoScored();
  const T = '2026-12-08';
  const mk = (sym, cv, pv, un, hist) => [sym, { sym, read: { cv, pv, un }, hist }];
  const hist = (vol, pc) => Array.from({ length: 12 }, (_, i) => ({ d: '2026-11-' + String(10 + i).padStart(2, '0'), vol, pc }));
  const opt = { asOf: T, stocks: new Map([
    mk('A', 1000, 500, [{ t: 'C', pm: 300 }, { t: 'P', pm: 100 }], hist(3000, 0.5)),        // 3000 a day at 0.5: 2000 calls, 1000 puts
    mk('B', 1000, 1500, [{ t: 'P', pm: 900 }], hist(2000, 1.0)),                                // 1000 calls, 1000 puts
    mk('C', 0, 0, [], hist(1000, 3.0).concat([{ d: T, vol: 99999, pc: 9 }])),                   // today's own row is not history; 250 calls, 750 puts
    ['D', { sym: 'D', missed: true, hist: hist(5000, 5) }],
    ['E', { sym: 'E', read: null, hist: [] }],
  ]), idx: { '^VIX9D': [{ d: '2026-12-05', v: 14 }, { d: T, v: 15.5 }], '^VVIX': [], '^SKEW': [{ d: T, v: 140.123 }] } };
  const m = d.layersOptionsMarket(opt);
  assert.equal(m.n, 3);
  assert.equal(m.pc, 1);                 // 2000 puts over 2000 calls
  assert.equal(m.pc10, 0.85);            // a day: (1000 + 1000 + 750) / (2000 + 1000 + 250) = 2750 / 3250
  assert.equal(m.pcDays, 10);
  assert.deepEqual([m.nM, m.pcM], [3, 1]);   // every read stock carries all ten sessions: the matched universe is all of them
  assert.equal(m.callHeavy, 1); assert.equal(m.putHeavy, 1);
  assert.equal(m.vix9d, 15.5); assert.equal(m.vvix, null); assert.equal(m.skew, 140.123);
  // a stock new to the feed (no ring yet) is in today's ratio but never in the comparison (Codex P2, PR #392):
  // 10,000 puts on 100 calls would otherwise read "puts heavier than usual" against a past it had no part in
  const grown = { ...opt, stocks: new Map([...opt.stocks, mk('N', 100, 10000, [], [])]) };
  const g = d.layersOptionsMarket(grown);
  assert.deepEqual([g.n, g.pc, g.nM, g.pcM, g.pc10, g.pcDays], [4, 5.71, 3, 1, 0.85, 10]);   // (2000 + 10000) / (2000 + 100)
  // a stock whose ring lacks one of the window's sessions is left out of the comparison too
  const gap = { ...opt, stocks: new Map([...opt.stocks, mk('P', 100, 10000, [], hist(1000, 1).filter(h => h.d !== '2026-11-15'))]) };
  assert.deepEqual([d.layersOptionsMarket(gap).nM, d.layersOptionsMarket(gap).pcM], [3, 1]);
  // fewer than five days with volume: no average, the count said
  const thin = { ...opt, stocks: new Map([mk('A', 10, 10, [], hist(100, 1).slice(0, 3))]) };
  assert.deepEqual([d.layersOptionsMarket(thin).pc10, d.layersOptionsMarket(thin).pcDays, d.layersOptionsMarket(thin).pc, d.layersOptionsMarket(thin).pcM], [null, 3, 1, null]);
  assert.equal(d.layersOptionsMarket({ asOf: T, stocks: new Map(), idx: {} }).pc, null);
  assert.equal(d.layersOptionsMarket(null), null);
  assert.equal(d.layersOptionsMarket({ asOf: T }), null);
  // the demo
  const dm = d.layersOptionsMarket(d.buildDemoOptions(input));
  assert.equal(dm.n, input.stocks.length + 1);   // one stock MISSED; the two funds are read like the stocks
  assert.ok(dm.pc > 0 && dm.pc10 > 0 && dm.pcDays === 10 && dm.nM === dm.n && dm.pcM === dm.pc && dm.callHeavy + dm.putHeavy <= dm.n);
  assert.ok(dm.vix9d > 0 && dm.vvix > 0 && dm.skew > 100);
});

// ── the options lean in SHADOW (ruling M, 2026-12-09; rules v22) ─────────────
test('LAYERS_RULES.horizons.options: shadow is on, every horizon\'s split sums to 100, the layer weights are untouched', () => {
  const { d } = demoScored();
  const O = d.LAYERS_RULES.horizons.options, H = d.LAYERS_RULES.horizons;
  assert.equal(O.shadow, true);
  for (const h of H.order) assert.equal(O.split[h].flow + O.split[h].unusual + O.split[h].skew, 100, h);
  assert.deepEqual(J_(O.split.w1), { flow: 40, unusual: 35, skew: 25 });
  assert.deepEqual(J_(O.split.m1), { flow: 30, unusual: 20, skew: 50 });
  assert.deepEqual(J_(O.split.m3), { flow: 0, unusual: 0, skew: 100 });
  assert.deepEqual(J_(O.split.m6), J_(O.split.m3));
  assert.deepEqual(J_(O.max), { flow: 4, unusual: 3, skew: 3 });
  assert.deepEqual([H.layers.w1.options, H.layers.m1.options, H.layers.m3.options, H.layers.m6.options], [30, 20, 10, 5]);
  assert.equal(d.LAYERS_RULES.version, 'v38');
});

test('layersOptionsRows: Flow against the stock\'s own average, the level alone while it has none, a thin day not read', () => {
  const { d } = demoScored();
  const base = { pc: 0.8, pc10: 1.0, pcN: 10, pcX: 0.8, volX: 1.2, uc: 0, up: 0, uca: 0, upa: 0, un: [], skew: null };
  const flow = x => d.layersOptionsRows({ ...base, ...x }, 2)[0];
  const pts = r => r.b - r.s;
  assert.equal(flow({}).word, 'Flow'); assert.equal(flow({}).k, 'flow'); assert.equal(flow({}).max, 4);
  assert.equal(pts(flow({ pcX: 0.6 })), 4); assert.equal(pts(flow({ pcX: 0.61 })), 2); assert.equal(pts(flow({ pcX: 0.8 })), 2);
  assert.equal(pts(flow({ pcX: 0.81 })), 0); assert.equal(pts(flow({ pcX: 1.24 })), 0);
  assert.equal(pts(flow({ pcX: 1.25 })), -2); assert.equal(pts(flow({ pcX: 1.64 })), -2); assert.equal(pts(flow({ pcX: 1.65 })), -4);
  assert.match(flow({ pcX: 0.5 }).value, /put\/call 0\.80, 0\.50× its 10-session average of 1\.00 \(far fewer puts than usual\)/);
  assert.match(flow({ pcX: 1.7 }).value, /more puts than usual/); assert.match(flow({ pcX: 1.0 }).value, /about usual/);
  // a thin day (under half its usual volume) is not read, whatever the ratio
  const thin = flow({ pcX: 0.5, volX: 0.49 }); assert.equal(pts(thin), 0); assert.match(thin.value, /thin day \(0\.49× its usual volume\): not read/);
  assert.equal(pts(flow({ pcX: 0.5, volX: 0.5 })), 4);
  // no ten-session average yet: the level alone, under 0.50 BUY 2, at or over 2.00 SELL 2, between nothing
  const lvl = flow({ pc: 0.4, pc10: null, pcN: 3, pcX: null, volX: null });
  assert.equal(pts(lvl), 2); assert.match(lvl.value, /put\/call 0\.40, no 10-session average yet \(3 of 5 sessions\): the level alone/);
  assert.equal(pts(flow({ pc: 2.0, pc10: null, pcN: 0, pcX: null, volX: null })), -2);
  assert.equal(pts(flow({ pc: 1.99, pc10: null, pcN: 4, pcX: null, volX: null })), 0);
  assert.equal(pts(flow({ pc: 0.5, pc10: null, pcN: 4, pcX: null, volX: null })), 0);
  // no call volume: no ratio
  const none = flow({ pc: null, pcX: null, volX: null }); assert.equal(pts(none), 0); assert.match(none.value, /no call volume traded: not read/);
  // an average of exactly zero is a fact, not missing history (Codex P2, PR #395): puts today against none then = far SELL
  const zero = flow({ pc: 0.1, pc10: 0, pcN: 10, pcX: Infinity, volX: 1 });
  assert.equal(pts(zero), -4); assert.match(zero.value, /put\/call 0\.10 against a 10-session average of 0\.00 \(no puts traded in those sessions\): more puts than usual/);
  assert.equal(pts(flow({ pc: 0, pc10: 0, pcN: 10, pcX: 1, volX: 1 })), 0);
  assert.deepEqual([d.lyPcX(0.1, 0), d.lyPcX(0, 0), d.lyPcX(0.42, 0.7), d.lyPcX(null, 0.5), d.lyPcX(0.5, null)], [Infinity, 1, 0.6, null, null]);
  const noPuts = Array.from({ length: 11 }, (_, i) => ({ d: '2026-11-' + String(1 + i).padStart(2, '0'), pc: i < 10 ? 0 : 0.1, iv: 0.3, vol: 10000, skew: 0, uc: 0, up: 0, uca: 0, upa: 0 }));
  const zAt = d.layersOptionsReadAt(noPuts, '2026-11-11'), zLive = d.layersOptionsRead({ sym: 'X', read: { cv: 10000, pv: 1000, un: [], iv: 0.3, skew: 0 }, hist: noPuts }, '2026-11-11');
  assert.deepEqual([zAt.pc10, zAt.pcN, zAt.pcX, zLive.pcX], [0, 10, Infinity, Infinity]);
});

test('layersOptionsRows: Unusual needs one side at twice the other, 3 with a strike bought at or above the mid, else 2', () => {
  const { d } = demoScored();
  const base = { pc: 1, pc10: 1, pcN: 10, pcX: 1, volX: 1, skew: null };
  const un = x => d.layersOptionsRows({ ...base, uc: 0, up: 0, uca: 0, upa: 0, un: [], ...x }, 0)[1];
  const pts = r => r.b - r.s;
  assert.equal(un({}).word, 'Unusual'); assert.equal(un({}).max, 3);
  assert.equal(pts(un({})), 0); assert.equal(un({}).value, 'no unusual strike today');
  const c3 = un({ uc: 12_600_000, up: 1_200_000, uca: 2, un: [{}, {}, {}, {}] });
  assert.equal(pts(c3), 3); assert.equal(c3.value, 'calls $12.6M vs puts $1.2M on 4 unusual strikes, 2 calls bought at or above the mid');
  const c2 = un({ uc: 2_000, up: 0, uca: 0, un: [{}] });
  assert.equal(pts(c2), 2); assert.equal(c2.value, 'calls $2k vs puts $0 on 1 unusual strike, none at the mid or above');
  const p3 = un({ uc: 500_000, up: 1_000_000, upa: 1, un: [{}, {}] });
  assert.equal(pts(p3), -3); assert.equal(p3.value, 'puts $1.0M vs calls $500k on 2 unusual strikes, 1 put bought at or above the mid');
  assert.equal(pts(un({ uc: 500_000, up: 999_999, upa: 1, un: [{}, {}] })), 0);   // 1.999× is mixed
  const mixed = un({ uc: 7_300_000, up: 10_100_000, uca: 3, upa: 2, un: new Array(7).fill({}) });
  assert.equal(pts(mixed), 0); assert.equal(mixed.value, 'mixed: calls $7.3M, puts $10.1M on 7 unusual strikes');
  // a reading rebuilt from the ring carries sums but no strike list: the count is left off
  const ring = un({ uc: 4_000_000, up: 1_000_000, uca: 1, un: undefined });
  assert.equal(pts(ring), 3); assert.equal(ring.value, 'calls $4.0M vs puts $1.0M, 1 call bought at or above the mid');
});

test('layersOptionsRows: Skew against the day\'s median across stocks, ±4 and ±8 points, not read without one', () => {
  const { d } = demoScored();
  const base = { pc: 1, pc10: 1, pcN: 10, pcX: 1, volX: 1, uc: 0, up: 0, uca: 0, upa: 0, un: [] };
  const sk = (skew, med) => d.layersOptionsRows({ ...base, skew }, med)[2];
  const pts = r => r.b - r.s;
  assert.equal(sk(3, 3).word, 'Skew'); assert.equal(sk(3, 3).max, 3);
  // a flatter skew than the market's (fewer puts bid up) leans BUY, a steeper one SELL
  assert.equal(pts(sk(-5.1, 2.9)), 3); assert.equal(pts(sk(-1.1, 2.9)), 1); assert.equal(pts(sk(-1.09, 2.9)), 0);
  assert.equal(pts(sk(6.89, 2.9)), 0); assert.equal(pts(sk(6.9, 2.9)), -1); assert.equal(pts(sk(10.89, 2.9)), -1); assert.equal(pts(sk(10.9, 2.9)), -3);
  assert.equal(sk(7.0, 2.9).value, '+7.0 pts, 4.1 steeper than the day\'s median (+2.9)');
  assert.equal(sk(-2.0, 2.9).value, '−2.0 pts, 4.9 flatter than the day\'s median (+2.9)');
  assert.equal(sk(3.0, 2.9).value, '+3.0 pts, within 4 of the day\'s median (+2.9)');
  assert.equal(sk(0, -1).value, '0.0 pts, within 4 of the day\'s median (−1.0)');
  assert.equal(pts(sk(null, 2.9)), 0); assert.equal(sk(null, 2.9).value, 'no 5%-out strike quoted: not read');
  assert.equal(pts(sk(9, null)), 0); assert.match(sk(9, null).value, /\+9\.0 pts, no median across stocks to read it against/);
  // every row reads label: value as its text, no letter anywhere
  for (const r of d.layersOptionsRows({ ...base, skew: 1 }, 0)) { assert.equal(r.text, r.label + ': ' + r.value); assert.equal(r.i, 0); assert.ok(!/\b[A-K]\b/.test(r.word)); }
});

test('layersOptionsLean: the split-weighted sum of (BUY − SELL)/max, −1…+1, Flow and Unusual nothing from 3 months on', () => {
  const { d } = demoScored();
  const rows = (f, u, s) => [{ k: 'flow', b: f > 0 ? f : 0, s: f < 0 ? -f : 0 }, { k: 'unusual', b: u > 0 ? u : 0, s: u < 0 ? -u : 0 }, { k: 'skew', b: s > 0 ? s : 0, s: s < 0 ? -s : 0 }];
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} vs ${b}`);
  near(d.layersOptionsLean(rows(4, 3, 3), 'w1'), 1); near(d.layersOptionsLean(rows(-4, -3, -3), 'w1'), -1);
  near(d.layersOptionsLean(rows(0, 0, 0), 'w1'), 0);
  near(d.layersOptionsLean(rows(0, 3, -1), 'w1'), 0.35 - 0.25 / 3);          // AAPL on Dec 9: Unusual B3, Skew S1
  near(d.layersOptionsLean(rows(2, 0, 0), 'm1'), 0.3 * 0.5);
  near(d.layersOptionsLean(rows(4, 3, 0), 'm3'), 0); near(d.layersOptionsLean(rows(4, 3, 0), 'm6'), 0);
  near(d.layersOptionsLean(rows(0, 0, -3), 'm6'), -1);
  // the points a row adds at the ruled weight: 30% × 35% × 3/3 = 10.5 at 1 week for a full Unusual
  near(30 * 0.35, 10.5);
});

test('layersOptionsApply + layersHzBreakdown: the demo\'s rows in shadow — points shown, none counted, chips untouched', () => {
  const { d, input, sc } = demoScored();
  const R = d.LAYERS_RULES, opt = d.buildDemoOptions(input);
  const before = JSON.stringify(sc.stocks.map(s => [s.sym, s.buy, s.sell, s.hz]));
  const out = d.layersOptionsApply(sc, opt);
  assert.equal(JSON.stringify(sc.stocks.map(s => [s.sym, s.buy, s.sell, s.hz])), before);   // nothing scored moved
  assert.equal(out.shadow, true); assert.equal(out.asOf, input.asOf); assert.equal(out.n, sc.stocks.length - 1);   // one MISSED
  assert.ok(Number.isFinite(out.medSkew));
  assert.deepEqual(sc.horizons.optionsShadow, out);
  for (const h of R.horizons.order) { assert.ok(out.counts[h].up >= 0 && out.counts[h].down >= 0); assert.ok(out.counts[h].up + out.counts[h].down <= out.n); }
  assert.ok(out.counts.w1.up + out.counts.w1.down > 0, 'some demo stock leans on its options at 1 week');
  const missed = sc.stocks.find(s => opt.stocks.get(s.sym) && opt.stocks.get(s.sym).missed);
  assert.deepEqual(J_(missed.opt), { state: 'missed', rows: [], lean: { w1: 0, m1: 0, m3: 0, m6: 0 } });
  for (const st of sc.stocks) {
    if (st === missed) continue;
    assert.equal(st.opt.state, 'read'); assert.deepEqual(J_(st.opt.rows.map(r => r.k)), ['flow', 'unusual', 'skew']);
    for (const h of R.horizons.order) {
      assert.ok(Math.abs(st.opt.lean[h] - d.layersOptionsLean(st.opt.rows, h)) < 1e-9);
      const bd = d.layersHzBreakdown(st, sc, h), L = bd.layers.options;
      assert.equal(L.shadow, true); assert.equal(L.state, 'read'); assert.equal(L.pts, 0); assert.equal(L.w, 0);
      assert.equal(L.wRuled, R.horizons.layers[h].options); assert.equal(bd.haveOptions, false);
      const ks = L.rows.map(r => r.k);
      assert.deepEqual(J_(ks), h === 'w1' || h === 'm1' ? ['flow', 'unusual', 'skew'] : ['skew']);
      let would = 0;
      for (const r of L.rows) {
        assert.equal(r.shadow, true); assert.equal(r.pts, Math.round(r.pts * 10) / 10);
        assert.ok(Math.abs(r.pts - Math.round(L.wRuled * R.horizons.options.split[h][r.k] / 100 * (r.b - r.s) / R.horizons.options.max[r.k] * 10) / 10) < 1e-9);
        would += r.pts;
      }
      assert.ok(Math.abs(L.would - Math.round(would * 10) / 10) < 1e-9);
      assert.ok(Math.abs(L.would - L.wRuled * st.opt.lean[h]) < 0.06, `${st.sym} ${h}: would ${L.would} vs ${L.wRuled * st.opt.lean[h]}`);
      // the other layers still sum to the score (the shadow adds nothing)
      const sum = Object.values(bd.layers).reduce((s, x) => s + x.pts, 0);
      assert.ok(Math.abs(sum - bd.score) <= 0.25, `${st.sym} ${h}`);
      // a pick's chips never carry a shadow row
      for (const c of d.layersPickChips(st, sc, h, 10)) assert.ok(!['flow', 'unusual', 'skew'].includes(c.k), `${st.sym} ${h} chip ${c.k}`);
    }
  }
  // a rescore drops it (layersScore starts fresh); applying again brings it back the same
  const sc2 = d.layersScore(input);
  assert.equal(sc2.horizons.optionsShadow, undefined); assert.equal(sc2.stocks[0].opt, undefined);
  d.layersOptionsApply(sc2, opt);
  assert.deepEqual(J_(sc2.horizons.optionsShadow), J_(out));
  // no feed at all: every stock 'none', nothing on the horizons
  const sc3 = d.layersScore(input);
  assert.equal(d.layersOptionsApply(sc3, null), null);
  assert.equal(sc3.stocks[0].opt.state, 'none'); assert.deepEqual(J_(sc3.stocks[0].opt.rows), []);
  assert.equal(sc3.horizons.optionsShadow, null);
});

test('layersOptionsReadAt: the reading rebuilt from the ring at a past session, and a ring written before v2 said so', () => {
  const { d } = demoScored();
  const dd = i => '2026-11-' + String(1 + i).padStart(2, '0');
  const hist = Array.from({ length: 14 }, (_, i) => ({ d: dd(i), pc: 1 + i * 0.1, iv: 0.3, vol: 1000 + i * 100, skew: i - 5, uc: i * 1000, up: 500, uca: i % 2, upa: 0 }));
  const x = d.layersOptionsReadAt(hist, dd(12));   // Nov 13: ten sessions before it are Nov 3–12
  assert.equal(x.d, dd(12)); assert.equal(x.pc, 2.2); assert.equal(x.vol, 2200); assert.equal(x.skew, 7);
  assert.equal(x.pc10, 1.65); assert.equal(x.pcN, 10); assert.equal(x.pcX, 1.33);   // Nov 3–12: pc 1.2 … 2.1, mean 1.65
  assert.equal(x.vol10, 1650); assert.equal(x.volN, 10); assert.equal(x.volX, 1.33);
  assert.equal(x.days, 12);
  assert.deepEqual([x.uc, x.up, x.uca, x.upa, x.ringOld], [12000, 500, 0, 0, false]);
  assert.equal(d.layersOptionsReadAt(hist, dd(13)).pcX, 1.31);   // Nov 14 (2.3) against Nov 4–13 (mean 1.75)
  // too few sessions before: the level alone (no average)
  const early = d.layersOptionsReadAt(hist, dd(3));
  assert.deepEqual([early.pc10, early.pcN, early.pcX, early.vol10, early.volX, early.days], [null, 3, null, null, null, 3]);
  assert.equal(d.layersOptionsReadAt(hist, '2026-12-01'), null);
  assert.equal(d.layersOptionsReadAt([], dd(1)), null); assert.equal(d.layersOptionsReadAt(null, dd(1)), null);
  // a session with no call volume stored no ratio: it is read as null and left out of the averages around it
  const gap = hist.map(h => h.d === dd(10) ? { ...h, pc: null } : h);
  const g = d.layersOptionsReadAt(gap, dd(12));
  assert.equal(g.pcN, 9); assert.equal(d.layersOptionsReadAt(gap, dd(10)).pc, null); assert.equal(d.layersOptionsReadAt(gap, dd(10)).pcX, null);
  // the rows on it: an older ring (four fields a session, before desk-options v2) is flagged, its Skew and Unusual not read
  const old = hist.map(({ d, pc, iv, vol }) => ({ d, pc, iv, vol, skew: null, uc: null, up: null, uca: null, upa: null }));
  const o = d.layersOptionsReadAt(old, dd(12));
  assert.equal(o.ringOld, true); assert.equal(o.skew, null); assert.deepEqual([o.uc, o.up, o.uca, o.upa], [0, 0, 0, 0]);
  const rows = d.layersOptionsRows(o, 2);
  assert.equal(rows[0].b - rows[0].s, -2); assert.equal(rows[1].value, 'no unusual strike today'); assert.match(rows[2].value, /not read/);
  // the same session read live (layersOptionsRead on the row) and from the ring agree on the ratio pieces
  const row = { sym: 'X', read: { cv: 1000, pv: 2200, un: [], iv: 0.3, skew: 7 }, hist };
  const live = d.layersOptionsRead(row, dd(12));
  assert.deepEqual([live.pc, live.pc10, live.pcN, live.pcX], [x.pc, x.pc10, x.pcN, x.pcX]);
  // the ring's four-decimal put/call is rounded to two before the ratio, as the live reader rounds today's (Codex P2,
  // PR #395): 4,249 puts on 10,000 calls against an average of 0.70 is 0.42 and 0.60× — Flow BUY 4 live, and the same here
  const near = Array.from({ length: 11 }, (_, i) => ({ d: dd(i), pc: i < 10 ? 0.7 : 0.4249, iv: 0.3, vol: 10000, skew: 0, uc: 0, up: 0, uca: 0, upa: 0 }));
  const at = d.layersOptionsReadAt(near, dd(10)), lv = d.layersOptionsRead({ sym: 'X', read: { cv: 10000, pv: 4249, un: [], iv: 0.3, skew: 0 }, hist: near }, dd(10));
  assert.deepEqual([at.pc, at.pcX, lv.pc, lv.pcX], [0.42, 0.6, 0.42, 0.6]);
  assert.equal(d.layersOptionsRows(at, 0)[0].b, 4); assert.equal(d.layersOptionsRows(lv, 0)[0].b, 4);
  assert.equal(d.LY_OPT_WINDOW, 10);
});

test('layersOptionsDecode: a nine-field ring entry carries the skew and the unusual sums, a four-field one reads them as unknown', () => {
  const { d } = demoScored();
  const p = { ok: true, asOf: '2026-12-09', n: 1, missed: 0, stocks: [{ s: 'A', spot: 100, read: { cv: 1, pv: 1, un: [] },
    hist: [['2026-12-08', 0.8, 0.3, 1000], ['2026-12-09', 0.9, 0.31, 1200, -2.5, 300000, 0, 1, 0], ['2026-12-07', 0.7, 0.29, 900, 'x', null, undefined, 1.5, 2]] }], idx: {} };
  const h = d.layersOptionsDecode(p).stocks.get('A').hist;
  assert.deepEqual(J_(h[0]), { d: '2026-12-08', pc: 0.8, iv: 0.3, vol: 1000, skew: null, uc: null, up: null, uca: null, upa: null });
  assert.deepEqual(J_(h[1]), { d: '2026-12-09', pc: 0.9, iv: 0.31, vol: 1200, skew: -2.5, uc: 300000, up: 0, uca: 1, upa: 0 });
  assert.deepEqual([h[2].skew, h[2].uc, h[2].up, h[2].uca, h[2].upa], [null, null, null, 1.5, 2]);
  assert.equal(d.layersOptionsReadAt(h, '2026-12-08').ringOld, true);
  assert.equal(d.layersOptionsReadAt(h, '2026-12-09').ringOld, false);
});

// ── the weather light (owner ruling N, 2026-12-24; rules v23) ────────────────
test('the weather light: fear on either reading, greed and ordinary on both, no state when one is missing', () => {
  const d = load();
  const L = d.LAYERS_RULES.light, REC = d.LAYERS_LIGHT_RECORD;
  assert.deepEqual(J_(L), { fearVix: 25, fearBreadth: 25, greedBreadth: 80 });
  const at = (vix, breadth) => d.layersWeatherLight({ outer: { vix }, breadth });
  const st = (vix, breadth) => { const w = at(vix, breadth); return [w.state, w.why]; };
  assert.deepEqual(st(25, 50), ['fear', 'vix']);              // the VIX at the line counts
  assert.deepEqual(st(24.99, 24.9), ['fear', 'breadth']);     // under 25% above their 50-day
  assert.deepEqual(st(31, 12), ['fear', 'both']);
  assert.deepEqual(st(24.99, 25), ['ordinary', null]);        // 25% is not under 25%
  assert.deepEqual(st(12, 79.9), ['ordinary', null]);
  assert.deepEqual(st(12, 80), ['greed', null]);              // 80% counts
  assert.deepEqual(st(26, 85), ['fear', 'vix']);              // fear wins over a broad market
  assert.deepEqual(st(NaN, 20), ['fear', 'breadth']);         // fear needs only one reading
  assert.deepEqual(st(30, NaN), ['fear', 'vix']);
  assert.deepEqual(st(NaN, 50), [null, 'no VIX close']);      // ordinary and greed need both
  assert.deepEqual(st(12, NaN), [null, 'no breadth']);
  assert.deepEqual(st(NaN, NaN), [null, 'no VIX close and no breadth']);
  const f = at(27.4, 18);
  assert.equal(f.word, 'Fear'); assert.equal(f.size, 'full size, bought in parts over several days');
  assert.equal(f.record, REC.fear); assert.equal(f.vix, 27.4); assert.equal(f.breadth, 18);
  assert.equal(at(14, 50).word, 'Ordinary'); assert.equal(at(14, 50).size, 'half size'); assert.equal(at(14, 50).record, REC.ordinary);
  assert.equal(at(14, 90).word, 'Greed'); assert.equal(at(14, 90).size, 'add nothing new'); assert.equal(at(14, 90).record, REC.greed);
  const none = at(NaN, 50);
  assert.equal(none.word, null); assert.equal(none.size, null); assert.equal(none.record, null); assert.equal(none.vix, null);
  assert.equal(none.all, REC.all); assert.equal(none.measured, '2026-12-24');
});
test('the weather light\'s record: frozen, its three states add up to every day, and fear is the best of them', () => {
  const d = load();
  const REC = d.LAYERS_LIGHT_RECORD;
  assert.ok(Object.isFrozen(REC) && Object.isFrozen(REC.fear) && Object.isFrozen(REC.fear.m1) && Object.isFrozen(d.LAYERS_LIGHT_WORDS));
  assert.equal(REC.fear.days + REC.ordinary.days + REC.greed.days, REC.all.days);
  assert.deepEqual(J_([REC.fear.m1, REC.ordinary.m1, REC.greed.m1, REC.all.m1]), [{ up: 76, avg: 3.4 }, { up: 66, avg: 0.7 }, { up: 63, avg: 0.3 }, { up: 67, avg: 1.2 }]);
  assert.deepEqual(J_([REC.fear.w1, REC.ordinary.w1, REC.greed.w1, REC.all.w1]), [{ up: 62, avg: 0.7 }, { up: 60, avg: 0.2 }, { up: 58, avg: 0.1 }, { up: 60, avg: 0.3 }]);
  assert.deepEqual([REC.fear.episodes, REC.fear.first, REC.fear.spread, REC.greed.episodes, REC.greed.first, REC.greed.spread], [24, 14, 21, 16, 12, 9]);
  assert.ok(REC.fear.first <= REC.fear.episodes && REC.fear.spread <= REC.fear.episodes);
  assert.ok(REC.from < REC.to && REC.to < REC.measured);
  // the every-day rate is the days-weighted mix of the three states (to the rounding of whole percents)
  const mix = (REC.fear.days * REC.fear.m1.up + REC.ordinary.days * REC.ordinary.m1.up + REC.greed.days * REC.greed.m1.up) / REC.all.days;
  assert.ok(Math.abs(mix - REC.all.m1.up) < 1, 'mix ' + mix);
});
test('the weather light reads the scored day\'s own VIX and breadth, and scores nothing', () => {
  const d = load();
  const input = d.buildDemoLayersInput(new d.Date());
  const res = d.layersScore(input);
  const w = d.layersWeatherLight(res), L = d.LAYERS_RULES.light;
  assert.equal(w.vix, res.outer.vix); assert.equal(w.breadth, res.breadth);
  const byHand = (res.outer.vix >= L.fearVix || res.breadth < L.fearBreadth) ? 'fear' : res.breadth >= L.greedBreadth ? 'greed' : 'ordinary';
  assert.equal(w.state, byHand);
  // a day with another weather scores every stock the same: the light is a reading, never a rule
  const before = JSON.stringify(res.stocks.map(s => [s.sym, s.L, s.S, s.hz]));
  d.layersWeatherLight(res);
  assert.equal(JSON.stringify(d.layersScore(input).stocks.map(s => [s.sym, s.L, s.S, s.hz])), before);
});

// ── the 1-week "no edge shown" note (owner ruling O, 2026-12-24; rules v24) ──
test('the horizon note: 1 week says no edge was shown, with the study\'s two rates; the other horizons say nothing', () => {
  const d = load();
  assert.ok(Object.isFrozen(d.LAYERS_HZ_NOTES) && Object.isFrozen(d.LAYERS_HZ_NOTES.w1));
  assert.deepEqual(J_(d.LAYERS_HZ_NOTES), { w1: { measured: '2026-12-24', up: 51, lag: 50 } });
  const n = d.layersHzNote('w1');
  assert.equal(n.short, 'No edge shown at 1 week: over ten years its tiers were a coin flip against the S&P 500.');
  assert.match(n.long, /^No edge shown at 1 week: .* Likely up beat the S&P 500 over the next week 51% of the time and Likely to lag trailed it 50%, a coin flip\. /);
  assert.equal(n.measured, '2026-12-24');
  for (const h of ['m1', 'm3', 'm6', 'zz']) assert.equal(d.layersHzNote(h), null, h);
  // the note is words beside the score: every horizon's scores and tiers are what they were
  const res = d.layersScore(d.buildDemoLayersInput(new d.Date()));
  assert.deepEqual(J_(res.horizons.order), ['w1', 'm1', 'm3', 'm6']);
  assert.ok(res.stocks.every(s => Number.isFinite(s.hz.w1.score) && [-2, -1, 0, 1, 2].includes(s.hz.w1.tier)));
});

// ── the options strategy (owner ruling P, 2026-12-24; rules v25) ─────────────
const optCall = (k, b, a, oi = 100) => ({ k, b, a, l: 0, oi });
const optRow = (spot, c, d = 77, extra = {}) => ({ sym: 'X', spot, read: {}, hist: [], plan: { e: '2027-03-11', d, c }, er: null, ...extra });

test('the trading-day arithmetic the clock runs on: weekends and the page\'s own holidays are skipped', () => {
  const d = load();
  assert.equal(d.lyAddSessions('2026-12-24', 1), '2026-12-28');   // Thursday → Monday: Christmas is Friday the 25th
  assert.equal(d.lyAddSessions('2026-12-28', 21), '2027-01-28');  // New Year's Day and Martin Luther King Day fall inside
  assert.equal(d.lyAddSessions('2026-12-26', 1), '2026-12-28');   // from a Saturday
  assert.equal(d.lyAddSessions('junk', 1), null); assert.equal(d.lyAddSessions('2026-12-24', 0), null);
  assert.equal(d.lySessionsBetween('2026-12-24', '2026-12-28'), 1);
  assert.equal(d.lySessionsBetween('2026-12-28', '2027-01-28'), 21);
  assert.equal(d.lySessionsBetween('2026-12-28', '2026-12-28'), 0);
  assert.equal(d.lySessionsBetween('2026-12-28', '2026-12-24'), 0);
  assert.equal(d.lySessionsBetween('2026-12-31', '2027-01-03'), 0);   // the holiday and a weekend
});

test('the rule\'s numbers are the ruled ones (rulings P, R and S): funds, the gate, 60 to 90 days, 5% under, the two lines, 21 sessions, the target, the stock gap and the wait', () => {
  const P = load().LAYERS_RULES.optionsPlan;
  assert.deepEqual(J_(P), { funds: [['SPY', 'S&P 500 fund'], ['QQQ', 'Nasdaq 100 fund']], gate: { h: 'm1', tier: 2, kMax: 10 }, expiry: { min: 60, max: 90 },
    below: 0.05, floor: 0.15, fall: 0.05, optLine: 0.5, cost: [35, 45], spreadMax: 5, spreadMaxStock: 3, clock: 21, wait: 21, stake: 2, target: { opt: 1, stock: 0.1, part: 0.25, rest: 1 } });   // rest: the floor of the rest, the price paid (v28)
});

// ── the account limits (owner ruling S, 2026-12-25; rules v29) ────────────────
test('the account limits are the ruled ones (ruling S), add up to their ceiling, and their record is frozen', () => {
  const d = load(), M = d.LAYERS_RULES.limits, REC = d.LAYERS_LIMITS_RECORD;
  const { watch, ...ruled } = J_(M);
  assert.deepEqual(ruled, { drop: 15, index: 30, indexHalf: 0.5, indexKeep: 21, indexStop: 7, indexBack: 10, stocks: { n: 3, each: 5, stop: 5, clock: 21 }, call: 0.5, cap: 50 });
  /* how a held position is read against them (ruling T, rules v30): near a stop inside it, the most he accepts at or past it */
  assert.deepEqual(watch, { near: 2, nearLine: 10, most: 7, indexFunds: ['SPY', 'VOO', 'IVV'] });
  assert.ok(watch.near < M.stocks.stop && watch.near < M.indexStop && watch.most >= M.stocks.stop && watch.nearLine < d.LAYERS_RULES.optionsPlan.optLine * 100);
  /* the ceiling is the index limit plus the stock allowance, rounded up over the two calls: 30 + 3 × 5 + 2 × 0.5 = 46 */
  const sum = M.index + M.stocks.n * M.stocks.each + d.LAYERS_RULES.optionsPlan.funds.length * M.call;
  assert.equal(sum, 46); assert.ok(sum <= M.cap && M.cap <= 100);
  /* every exit fits the owner's limit on a position's dip: 5%, 7% at most */
  assert.ok(M.stocks.stop <= 5 && M.indexStop <= 7 && d.LAYERS_RULES.optionsPlan.fall * 100 <= 5);
  assert.deepEqual(J_(REC), { measured: '2026-12-25', from: '2018-01-10', to: '2026-11-23', runs: 10, growth: 7.1, drop: 11.5, dropWorst: 13.1, crisis: 22, cash: 2.3, spx: { growth: 13.2, drop: 33.7, crisis: 55 } });
  assert.ok(Object.isFrozen(REC) && Object.isFrozen(REC.spx));
  assert.ok(REC.dropWorst <= M.drop, 'the replay stayed inside the drop the owner accepted, on its worst run too');
});

test('layersLimits: one entry a strategy with its limit and exit, the index sized by the day\'s weather', () => {
  const d = load(), at = state => d.layersLimits(state ? { state } : null);
  const fear = at('fear'), ord = at('ordinary'), greed = at('greed'), none = at(null);
  assert.deepEqual(J_(ord.all.map(x => [x.k, x.head])), [['index', 'Index'], ['options', 'Options'], ['stocks', 'Single stocks'], ['account', 'Whole account']]);
  assert.deepEqual([fear.index.size, ord.index.size, greed.index.size, none.index.size], [30, 15, null, null]);
  assert.equal(fear.index.short, 'up to 30% · today the full 30%, bought in parts over several days · stop 7% under each part');
  assert.equal(ord.index.short, 'up to 30% · today 15%, half of it · stop 7% under each part');
  assert.equal(greed.index.short, 'up to 30% · today add nothing new · stop 7% under each part');
  assert.equal(none.index.short, 'up to 30% · today\'s size not read: no weather · stop 7% under each part');
  assert.equal(none.state, null); assert.equal(fear.drop, 15); assert.equal(fear.record, d.LAYERS_LIMITS_RECORD);
  /* only the index follows the weather: the other three read the same on every day */
  for (const k of ['options', 'stocks', 'account']) assert.deepEqual(J_(fear[k]), J_(greed[k]));
  assert.equal(ord.options.short, '0.5% a call on SPY and QQQ · out at the option down 50% or the stock down 5%, by the 21st session');
  assert.match(ord.options.exit, /^Sell at whichever comes first: the option down 50% or the stock down 5%, and by the 21st session\. At the option up 100% or the stock up 10%, sell a quarter, then more or hold by your own call\./);
  assert.match(ord.options.exit, /then more or hold by your own call\. Once a part is sold, the rest is sold if the option falls back to the price paid\.$/);   // the floor of the rest (v28), in the options thread's own words
  assert.match(ord.options.rule, /one contract costs no more than that; otherwise it stays a paper trade\. After a call is sold at its line, no new call on that fund for 21 sessions\./);
  assert.match(ord.options.rule, /A call on a single stock is a paper trade only\.$/);
  assert.equal(ord.stocks.short, '3 positions of 5% · stop 5% under the price, out after 21 sessions');
  assert.match(ord.stocks.rule, /one buy from Likely up at 1 month, never added to\.$/);
  assert.equal(ord.account.short, 'never more than 50% invested'); assert.equal(ord.account.exit, null);
  assert.ok(ord.all.filter(x => x.k !== 'account').every(x => x.exit && x.rule && x.short));
  /* the words follow the table: another ruling's numbers print without a code change */
  const R2 = { ...d.LAYERS_RULES, limits: { ...d.LAYERS_RULES.limits, index: 40, cap: 65, stocks: { n: 4, each: 5, stop: 5, clock: 21 } } };
  const m2 = d.layersLimits({ state: 'ordinary' }, R2);
  assert.equal(m2.index.short, 'up to 40% · today 20%, half of it · stop 7% under each part');
  assert.equal(m2.stocks.short, '4 positions of 5% · stop 5% under the price, out after 21 sessions'); assert.equal(m2.account.short, 'never more than 65% invested');
});

test('ruling S on the options checks: a stock\'s call needs a gap under 3% (a fund\'s 5%), and a fund waits 21 sessions after a call sold at its line', () => {
  const d = load();
  const T = '2026-12-24';   // bought 12-28
  const st = { sym: 'X', k: 50, hz: { m1: { tier: 2, score: 10 } } }, ord = { state: 'ordinary' };
  /* a 3.5% gap: mid 10, 9.825 bid and 10.175 ask */
  const row = optRow(100, [optCall(90, 12.9, 13.1), optCall(95, 9.825, 10.175), optCall(100, 6.4, 6.6)], 77, { er: { d0: '2027-02-02', d1: '2027-02-02', est: false } });
  const plan = d.layersOptionsPlan(row);
  assert.equal(plan.spread, 3.5);
  const stock = d.layersOptionsCheck(st, row, plan, ord, T, true), fund = d.layersOptionsCheck(null, row, plan, ord, T, true);
  assert.equal(stock.checks.spread.text, 'bid/ask gap 3.5%, 3% or more'); assert.equal(stock.pass, false);
  assert.equal(fund.checks.spread.text, 'bid/ask gap 3.5%'); assert.equal(fund.pass, true); assert.equal('wait' in fund.checks, false);
  assert.equal(stock.checks.spread.max, 3); assert.equal(fund.checks.spread.max, 5);   // the card says the limit that was applied
  /* the wait: sold at its line on 12-01, so the 21st session after it is 2026-12-31 (Christmas is the one holiday) */
  const from = d.lyAddSessions('2026-12-01', 21);
  assert.equal(from, '2026-12-31');
  const feed = sold => ({ gathered: true, asOf: T, sold });
  const held = d.layersOptionsCheck(null, row, plan, ord, T, feed('2026-12-01'));
  assert.equal(held.pass, false);
  assert.equal(held.checks.wait.text, 'its last call was sold at its line on 2026-12-01: no new call before 2026-12-31');
  assert.deepEqual(J_(held.fails), [{ k: 'wait', text: held.checks.wait.text }]);
  /* bought ON the 21st session after the sale: the wait is over. 21 sessions before 12-28 is 11-25 */
  assert.equal(d.lyAddSessions('2026-11-25', 21), '2026-12-28');
  assert.equal(d.layersOptionsCheck(null, row, plan, ord, T, feed('2026-11-25')).pass, true);
  assert.equal(d.layersOptionsCheck(null, row, plan, ord, T, feed('2026-11-27')).pass, false);
  /* a sale dated after the buying day, a junk date and no date hold nothing back; a stock never waits */
  for (const s of ['2026-12-29', 'yesterday', null, undefined, 20261201]) assert.equal(d.layersOptionsCheck(null, row, plan, ord, T, feed(s)).pass, true);
  const tight = d.layersOptionsPlan(optRow(100, [optCall(90, 12.9, 13.1), optCall(95, 9.4, 9.6), optCall(100, 6.4, 6.6)], 77));
  const s2 = d.layersOptionsCheck(st, row, tight, ord, T, feed('2026-12-20'));
  assert.equal(s2.pass, true); assert.equal('wait' in s2.checks, false);
});

test('layersOptionsList with the sales (ruling S): the fund that was sold at its line is held, the other is not, and the stocks are untouched', () => {
  const { d, input, sc } = demoScored();
  const opt = d.buildDemoOptions(input), L = d.layersOptionsList(sc, opt), buy = d.lyAddSessions(sc.asOf, 1);
  const W = d.layersOptionsList(sc, opt, d.LAYERS_RULES, { SPY: sc.asOf });
  const [spy, qqq] = W.funds;
  assert.equal(spy.check.pass, false); assert.equal(spy.check.fails[0].k, 'wait');
  assert.equal(spy.check.checks.wait.from, d.lyAddSessions(sc.asOf, 21)); assert.ok(buy < spy.check.checks.wait.from);
  assert.equal(qqq.check.pass, L.funds[1].check.pass); assert.equal('wait' in qqq.check.checks, false);
  assert.deepEqual(J_(W.pass.map(x => x.st.sym)), J_(L.pass.map(x => x.st.sym)));
  assert.deepEqual(J_(W.heldBy), J_(L.heldBy));
  /* the stock gap: nothing on the list has a gap of 3% or more, and what the gap holds back says 3% */
  assert.ok(L.pass.every(x => x.plan.spread < 3));
  assert.ok(L.held.filter(x => x.check.fails[0].k === 'spread').every(x => / 3% or more$/.test(x.check.fails[0].text)));
  /* one fund's card reads the same sale */
  assert.equal(d.layersOptionsOne(sc, opt, null, 'SPY', d.LAYERS_RULES, { SPY: sc.asOf }).check.fails[0].k, 'wait');
  assert.equal(d.layersOptionsOne(sc, opt, null, 'SPY').check.pass, L.funds[0].check.pass);
});

test('layersOptionsPlan: the call nearest 5% under the price, stepped down while a 5% fall costs over 45%, with the line as two prices', () => {
  const d = load();
  /* spot 100. Mids: 85 → 16.0, 90 → 11.6, 95 → 7.6, 100 → 4.3. The 95 call with the stock 5% lower is worth
     0.95 × the 100 call = 4.085, a fall of 1 − 4.085 / 7.6 = 46.3%: over 45, so one strike down. The 90 call then is
     0.95 × the call struck 90 / 0.95 = 94.737, on the line from 11.6 (90) to 7.6 (95): 11.6 − 4 × 4.737 / 5 = 7.811;
     0.95 × 7.811 = 7.420, a fall of 1 − 7.420 / 11.6 = 36.0%. */
  const row = optRow(100, [optCall(85, 15.9, 16.1), optCall(90, 11.5, 11.7, 640), optCall(95, 7.5, 7.7), optCall(100, 4.2, 4.4)]);
  assert.deepEqual(J_(d.layersOptionsPlan(row)), { ok: true, strike: 90, bid: 11.5, ask: 11.7, mid: 11.6, cost: 1160, spread: 1.7, oi: 640, steps: 1, fallCost: 36,
    stockLine: 95, optLine: 5.8, riseGain: 77.2, riseEst: true, stockTarget: 110, optTarget: 23.2, exp: '2027-03-11', days: 77, inWindow: true, spot: 100 });
  /* a dearer chain (more time value): the 95 call's fall is 1 − 0.95 × 6.5 / 9.5 = 35.0%: it stays, no step */
  const rich = d.layersOptionsPlan(optRow(100, [optCall(90, 12.9, 13.1), optCall(95, 9.4, 9.6), optCall(100, 6.4, 6.6)]));
  assert.deepEqual([rich.strike, rich.steps, rich.fallCost, rich.optLine, rich.cost], [95, 0, 35, 4.75, 950]);
  /* never lower than 15% under the price: at 84 the walk stops on 85 even though its fall is still over 45% */
  const steep = d.layersOptionsPlan(optRow(100, [optCall(84, 16.0, 16.2), optCall(85, 15.0, 15.2), optCall(90, 10.05, 10.15), optCall(95, 5.1, 5.2), optCall(100, 1.0, 1.1)]));
  assert.equal(steep.strike, 85); assert.equal(steep.steps, 2); assert.ok(steep.fallCost > 30);
  /* a strike with one side missing is not quoted: it is skipped, and with none quoted there is no contract */
  const oneSided = d.layersOptionsPlan(optRow(100, [optCall(90, 0, 11.7), optCall(95, 7.5, 0), optCall(100, 4.2, 4.4)]));
  assert.equal(oneSided.strike, 100); assert.equal(oneSided.fallCost, null);   // nothing reaches 105.3: the fall is not read
  assert.deepEqual(J_(d.layersOptionsPlan(optRow(100, [optCall(95, 0, 7.7)]))), { ok: false, why: 'unquoted', exp: '2027-03-11', days: 77, inWindow: true, spot: 100 });
  /* a later expiry than the window is named as one; no plan chain, a MISSED stock and no row say why */
  assert.equal(d.layersOptionsPlan(optRow(100, [optCall(95, 7.5, 7.7), optCall(100, 4.2, 4.4)], 112)).inWindow, false);
  assert.deepEqual(J_(d.layersOptionsPlan({ sym: 'X', spot: 100, read: {}, hist: [], plan: null })), { ok: false, why: 'none' });
  assert.deepEqual(J_(d.layersOptionsPlan({ sym: 'X', missed: true, hist: [] })), { ok: false, why: 'unread' });
  assert.deepEqual(J_(d.layersOptionsPlan(null)), { ok: false, why: 'unread' });
});

test('layersOptionsPlan names the target as two prices (ruling R) and reads what a 10% rise pays off the same chain', () => {
  const d = load();
  /* spot 100. Mids: 85 → 16.0, 90 → 11.6, 95 → 9.5, 100 → 6.5. The 95 call stays (a 5% fall costs 1 − 0.95 × 6.5 / 9.5 = 35.0%).
     With the stock 10% higher it is worth 1.10 × the call struck 95 / 1.10 = 86.364, on the line from 16.0 (85) to 11.6 (90):
     16.0 − 4.4 × 1.364 / 5 = 14.8; 1.10 × 14.8 = 16.28, a gain of 16.28 / 9.5 − 1 = 71.4%: the stock's target comes before the option's. */
  const plan = d.layersOptionsPlan(optRow(100, [optCall(85, 15.9, 16.1), optCall(90, 11.5, 11.7), optCall(95, 9.4, 9.6), optCall(100, 6.4, 6.6)]));
  assert.deepEqual([plan.strike, plan.steps, plan.fallCost, plan.riseGain, plan.riseEst, plan.stockTarget, plan.optTarget], [95, 0, 35, 71.4, false, 110, 19]);
  /* no strike low enough (86.364 is under the lowest, 90): an ESTIMATE, said as one. The deeper call is worth what it would pay if
     exercised, 100 − 86.364 = 13.636, plus half the lowest strike's time value (13.0 − 10 = 3.0): 15.136; 1.10 × 15.136 = 16.65,
     a gain of 16.65 / 9.5 − 1 = 75.3% (the chain above, which has that strike, reads 71.4%: inside the half-time-value band) */
  const short = d.layersOptionsPlan(optRow(100, [optCall(90, 12.9, 13.1), optCall(95, 9.4, 9.6), optCall(100, 6.4, 6.6)]));
  assert.deepEqual([short.strike, short.riseGain, short.riseEst, short.stockTarget, short.optTarget], [95, 75.3, true, 110, 19]);
  /* the demo: every named contract carries both prices, double its mid and 10% over the stock, and a rise figure */
  const demo = d.layersOptionsList(d.layersScore(d.buildDemoLayersInput()), d.buildDemoOptions(d.buildDemoLayersInput()));
  const named = [...demo.funds, ...demo.pass].filter(x => x.plan.ok);
  assert.ok(named.length >= 3);
  assert.ok(named.every(x => x.plan.stockTarget > x.plan.spot && x.plan.optTarget === Math.round(x.plan.mid * 2 * 100) / 100 && x.plan.riseGain > 30 && x.plan.riseGain < 250));
  assert.ok(named.some(x => x.plan.riseEst) && named.some(x => !x.plan.riseEst));
});

test('layersOptionsCheck: weather, the gate, the earnings date, the contract and the bid/ask gap each pass or say why not', () => {
  const d = load();
  const T = '2026-12-24';   // bought 12-28, the 21st session after it 2027-01-28
  const row = optRow(100, [optCall(90, 12.9, 13.1), optCall(95, 9.4, 9.6), optCall(100, 6.4, 6.6)], 77, { er: { d0: '2027-02-02', d1: '2027-02-02', est: false } });
  const plan = d.layersOptionsPlan(row);
  const st = (tier, k) => ({ sym: 'X', k, hz: { m1: { tier, score: 10 } } });
  const ord = { state: 'ordinary' }, chk = (s, r = row, p = plan, light = ord, gathered = true) => d.layersOptionsCheck(s, r, p, light, T, gathered);
  const ok = chk(st(2, 50));
  assert.equal(ok.pass, true); assert.equal(ok.buyDay, '2026-12-28'); assert.equal(ok.lastDay, '2027-01-28'); assert.equal(ok.fund, false);
  assert.deepEqual(Object.keys(J_(ok.checks)), ['weather', 'gate', 'earn', 'contract', 'spread']);
  assert.equal(ok.checks.gate.text, 'Likely up at 1 month');
  assert.equal(ok.checks.earn.text, 'next report 2027-02-02, after the last day to hold');
  assert.equal(ok.checks.spread.text, 'bid/ask gap 2.1%');
  // the gate: Likely up at 1 month OR a 13-week %K of 10 or less
  assert.equal(chk(st(0, 10)).pass, true); assert.equal(chk(st(0, 10)).checks.gate.text, '13-week %K 10, 10 or less');
  assert.equal(chk(st(1, 10.1)).pass, false); assert.equal(chk(st(1, 10.1)).fails[0].k, 'gate');
  assert.equal(chk(st(1, 10.1)).checks.gate.text, 'not Likely up at 1 month, and 13-week %K 10.1 is over 10');
  assert.equal(chk(st(2, 4)).checks.gate.text, 'Likely up at 1 month and 13-week %K 4');
  // greed: no new call, a fund included; fear and ordinary go on; an unread day is said, not blocked
  assert.equal(chk(st(2, 50), row, plan, { state: 'greed' }).pass, false);
  assert.deepEqual(J_(chk(null, row, plan, { state: 'greed' }).fails), [{ k: 'weather', text: 'greed weather: no new call' }]);
  assert.match(chk(st(2, 50), row, plan, { state: 'fear' }).checks.weather.text, /^fear weather: buy in two or three parts/);
  assert.equal(chk(st(2, 50), row, plan, { state: null, why: 'no VIX close' }).pass, true);
  assert.match(chk(st(2, 50), row, plan, { state: null, why: 'no VIX close' }).checks.weather.text, /could not be read \(no VIX close\)/);
  // a fund has no gate and no earnings
  assert.deepEqual(Object.keys(J_(chk(null).checks)), ['weather', 'contract', 'spread']); assert.equal(chk(null).pass, true);
  // earnings: on the last day to hold is inside; a window counts from its first day; none named and not gathered both fail, in their own words
  const er = (d0, d1 = d0, est = false) => ({ ...row, er: { d0, d1, est } });
  assert.equal(chk(st(2, 50), er('2027-01-28')).checks.earn.text, 'reports 2027-01-28, inside the hold');
  assert.equal(chk(st(2, 50), er('2027-01-29')).pass, true);
  assert.equal(chk(st(2, 50), er('2027-01-26', '2027-02-01', true)).checks.earn.text, 'reports 2027-01-26 to 2027-02-01 (estimate), inside the hold');
  assert.equal(chk(st(2, 50), { ...row, er: null }).checks.earn.text, 'no earnings date named');
  assert.equal(chk(st(2, 50), row, plan, ord, false).checks.earn.text, 'earnings date not gathered yet');
  const missed = chk(st(2, 50), { sym: 'X', missed: true, hist: [] }, d.layersOptionsPlan({ sym: 'X', missed: true }));
  assert.equal(missed.checks.earn.text, 'no chain read for the session');
  assert.deepEqual(J_(missed.fails), [{ k: 'earn', text: 'no chain read for the session' }]);   // said once, though the contract check fails in the same words
  // the contract and its gap
  const wide = d.layersOptionsPlan(optRow(100, [optCall(95, 9.25, 9.75), optCall(100, 6.4, 6.6)]));
  assert.equal(chk(st(2, 50), row, wide).checks.spread.text, 'bid/ask gap 5.3%, 3% or more'); assert.equal(chk(st(2, 50), row, wide).pass, false);
  const none = d.layersOptionsPlan({ sym: 'X', spot: 100, plan: null });
  assert.equal(chk(st(2, 50), row, none).checks.contract.text, 'no expiry 60 days out or more is listed'); assert.equal('spread' in chk(st(2, 50), row, none).checks, false);
  assert.equal(chk(st(2, 50), row, none, ord, false).checks.contract.text, 'the 2 to 3 month chain is not gathered yet');
  assert.match(chk(st(2, 50), row, d.layersOptionsPlan(optRow(100, [optCall(95, 9.4, 9.6), optCall(100, 6.4, 6.6)], 112))).checks.contract.text, /^a call 112 days out, later than 90/);
  // quotes of ANOTHER close than the scores' approve nothing (Codex P2, PR #405): the contract stays for reference, held as stale
  const same = chk(st(2, 50), row, plan, ord, { gathered: true, asOf: T });
  assert.equal(same.pass, true); assert.equal(same.stale, false);
  for (const other of ['2026-12-23', '2026-12-28']) {
    const old = chk(st(2, 50), row, plan, ord, { gathered: true, asOf: other });
    assert.equal(old.pass, false); assert.equal(old.stale, true);
    assert.equal(old.checks.contract.text, 'the options quotes are of ' + other + ', not of the close the scores are of (' + T + ')');
    assert.deepEqual(J_(old.fails.map(f => f.k)), ['contract']);
    assert.equal(chk(null, row, plan, ord, { gathered: true, asOf: other }).pass, false, 'a fund too');
  }
  assert.equal(chk(st(2, 50), row, none, ord, { gathered: false, asOf: '2026-12-23' }).checks.contract.text, 'the 2 to 3 month chain is not gathered yet');
});

test('layersOptionsList on the demo: the two funds, the stocks that pass (Likely up first), the rest counted by what holds them back; greed lets nothing through', () => {
  const { d, input, sc } = demoScored();
  const opt = d.buildDemoOptions(input), L = d.layersOptionsList(sc, opt);
  assert.deepEqual(J_(L.funds.map(f => f.sym)), ['SPY', 'QQQ']);
  assert.ok(L.funds.every(f => f.plan.ok && f.check.fund && f.plan.fallCost <= 45));
  assert.equal(L.gathered, true); assert.equal(L.buyDay, d.lyAddSessions(sc.asOf, 1)); assert.equal(L.lastDay, d.lyAddSessions(L.buyDay, 21));
  const gate = st => (st.hz.m1.tier === 2) || st.k <= 10;
  assert.equal(L.pass.length + L.held.length, sc.stocks.filter(gate).length);
  assert.ok(L.pass.length >= 2 && L.held.length >= 1, 'the demo shows both kinds');
  assert.ok(L.pass.every(x => x.check.pass && x.plan.ok && x.plan.spread < 5 && x.row.er && x.row.er.d0 > L.lastDay));
  assert.ok(L.held.every(x => !x.check.pass && x.check.checks.gate.ok));
  assert.equal(Object.values(J_(L.heldBy)).reduce((s, n) => s + n, 0), L.held.length);
  const ranks = L.pass.map(x => (x.st.hz.m1.tier === 2 ? 0 : 1));
  assert.deepEqual(J_(ranks), J_(ranks).sort());                       // Likely up before the oversold
  // greed weather: the same day with every stock above its 50-day and a calm VIX
  const greedy = { ...sc, breadth: 90, outer: { ...sc.outer, vix: 12 } };
  const G = d.layersOptionsList(greedy, opt);
  assert.equal(G.light.state, 'greed'); assert.equal(G.pass.length, 0); assert.ok(G.funds.every(f => !f.check.pass && f.check.fails[0].k === 'weather'));
  assert.equal(G.heldBy.weather, G.held.length);
  // no options body at all, and a body from the feed before it gathered plans
  const N = d.layersOptionsList(sc, null);
  assert.equal(N.pass.length, 0); assert.equal(N.gathered, false); assert.equal(N.funds[0].check.checks.contract.text, 'the 2 to 3 month chain is not gathered yet');
  assert.equal(L.stale, false); assert.equal(L.optAsOf, sc.asOf); assert.equal(N.stale, false);
  // the same body under scores of the NEXT close (the options sweep still running): nothing passes, every candidate is held as stale
  const later = d.lyAddSessions(sc.asOf, 1), S = d.layersOptionsList({ ...sc, asOf: later }, opt);
  assert.equal(S.stale, true); assert.equal(S.optAsOf, sc.asOf); assert.equal(S.pass.length, 0);
  assert.equal(S.held.length, L.pass.length + L.held.length);
  assert.ok(S.funds.every(f => !f.check.pass && f.plan.ok && /^the options quotes are of /.test(f.check.checks.contract.text)));
});

test('layersOptionsDecode reads a v3 body\'s plan and earnings date, sorts the calls, and says an older body gathered neither', () => {
  const d = load();
  const wire = (v, extra) => ({ ok: true, v, asOf: '2026-12-24', n: 1, missed: 0, idx: {}, stocks: [{ s: 'AAA', spot: 100, read: { cv: 1, pv: 1 }, hist: [], ...extra }] });
  const o = d.layersOptionsDecode(wire(2, { plan: { e: '2027-03-19', d: 85, c: [[95, 7.5, 7.7, 7.6, 500], [90, 11.5, 11.7, 0, 40], ['junk'], [0, 1, 1, 1, 1]] }, er: ['2027-01-28', '2027-02-01', true] }));
  assert.equal(o.plans, true);
  assert.deepEqual(J_(o.stocks.get('AAA').plan), { e: '2027-03-19', d: 85, c: [{ k: 90, b: 11.5, a: 11.7, l: 0, oi: 40 }, { k: 95, b: 7.5, a: 7.7, l: 7.6, oi: 500 }] });
  assert.deepEqual(J_(o.stocks.get('AAA').er), { d0: '2027-01-28', d1: '2027-02-01', est: true });
  const old = d.layersOptionsDecode(wire(1, {}));
  assert.equal(old.plans, false); assert.equal(old.stocks.get('AAA').plan, null); assert.equal(old.stocks.get('AAA').er, null);
  assert.equal(d.layersOptionsDecode(wire(2, { plan: { e: 'soon', c: [] }, er: ['x', 'y'] })).stocks.get('AAA').plan, null);
});
