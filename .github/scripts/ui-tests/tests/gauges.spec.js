// Scenarios for the Gauges panel (the table of all scenarios: docs/testing/scenarios.md).
// Shared fixtures and helpers: lib/desk.js. Scenario numbers never change, whichever file holds them.

import { test, expect, gotoDemo } from './lib/desk.js';

// S90 — Gauges (owner ruling U, 2026-12-26 and 2026-12-27: "a panel that has these gauge indicators, like the oil level
// gauge in the car"; "smaller gages for all the indicators below, and then one big gauge, which would be a weighted sum of
// all the other gages on top"). On the demo: the panel sits right above the Strategies Chart row with a Demo lamp; the big
// gauge's number, word and needle are layersGauges() over the demo input (the sums themselves are tools/unit/gauges.test.mjs);
// nine small gauges in three groups plus the options tile in shadow, each with its needle, its reading and its side and
// weight in words; green is drawn only on a gauge that counts toward buy and red only on the one that counts toward short;
// the record of the big needle's shade is printed; the panel strip links to it; nothing scrolls sideways and every dial
// fits its tile. Live it rides on the Strategies Chart's feed (S83).
test('S90: the Gauges panel draws one big buy-or-short gauge over a small gauge for every reading', async ({ page, renderWitness }) => {
  renderWitness();
  test.setTimeout(60_000);
  const errs = [];
  page.on('pageerror', e => errs.push(String(e)));
  await gotoDemo(page, '#ggBig svg', 20000);
  const panel = page.locator('#gaugesPanel');

  // 1. Place, lamp, stamp, the strip's link.
  expect(await panel.evaluate(p => p.nextElementSibling && p.nextElementSibling.id), 'right above the Strategies Chart row').toBe('layersRow');
  await expect(page.locator('#ggTitle')).toHaveText('Gauges');
  await expect(page.locator('#ggLamp')).toHaveText('Demo');
  await expect(page.locator('#ggLamp')).toHaveClass(/\blamp--demo\b/);
  await expect(page.locator('#ggStamp')).toContainText('Demo data · close of');
  const link = page.locator('#panelStrip a[data-strip="gauges"]');
  await expect(link).toBeVisible();
  await link.click();
  await expect(page.locator('#ggTitle')).toBeFocused();

  // 2. The big gauge is the rules' own answer for the demo input: number, word, needle angle, both sides.
  const want = await page.evaluate(() => {
    const input = buildDemoLayersInput(new Date()), g = layersGauges(input, layersScore(input).breadth);
    return { big: g.big, word: g.word, zone: g.zone, buy: g.buy, short: g.short, days: g.record.days, spells: g.record.spells, up: g.record.up,
      list: g.list.map(x => ({ k: x.k, name: x.name, needle: x.needle, text: x.text, side: x.side, weight: x.weight, why: x.why, unit: LAYERS_GAUGES.list.find(d => d.k === x.k).unit })) };
  });
  expect(Number.isInteger(want.big), 'the demo has a big needle').toBe(true);
  const sign = v => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v);
  await expect(page.locator('#ggRead')).toHaveText(sign(want.big) + ' of 100');
  await expect(page.locator('#ggWord')).toHaveText(want.word);
  await expect(page.locator('#ggWord')).toHaveClass(new RegExp('gg-chip--' + (want.zone === 3 ? 'flat' : want.zone > 3 ? 'buy' : 'short')));
  const bigSvg = page.locator('#ggBig svg.gg-fan');
  await expect(bigSvg).toHaveAttribute('role', 'img');
  await expect(bigSvg).toHaveAttribute('aria-label', 'Buy or short: ' + sign(want.big) + ' of 100, ' + want.word);
  const angle = s => Number(/rotate\((-?[\d.]+)/.exec(s)[1]);
  expect(angle(await bigSvg.locator('.gg-needle').getAttribute('transform')), 'the needle stands at half a degree a point').toBeCloseTo(want.big / 2, 1);
  expect(await bigSvg.locator('.gg-band').evaluateAll(b => b.map(x => x.getAttribute('class').replace('gg-band ', ''))), 'seven shades, deep red to deep green')
    .toEqual(['gg-z0', 'gg-z1', 'gg-z2', 'gg-zn', 'gg-z4', 'gg-z5', 'gg-z6']);
  expect(await bigSvg.locator('.gg-tick').count(), 'a tick every 5 points').toBe(41);
  expect(await bigSvg.locator('text').allTextContents(), 'S and B at the ends, a number every 20, the index named').toEqual(['S', 'B', '80', '60', '40', '20', '0', '20', '40', '60', '80', 'S&P 500']);
  await expect(page.locator('#ggSide .gg-sum')).toContainText('buy side ' + want.buy + ' minus short side ' + want.short);
  await expect(page.locator('#ggSide .gg-sum')).toContainText('points, not a percent chance');
  expect(await page.locator('#ggSide .gg-bar-v').allTextContents()).toEqual([String(want.buy), String(want.short)]);
  expect(await page.locator('#ggSide .gg-fill').evaluateAll(f => f.map(x => x.style.width))).toEqual([want.buy + '%', want.short + '%']);
  await expect(page.locator('#ggSide .gg-rec-cell')).toHaveCount(5);
  await expect(page.locator('#ggSide .gg-rec-cell').first()).toHaveText('S&P rose over a month' + want.up + '%');
  await expect(page.locator('#ggSide .gg-words').first()).toContainText(want.days.toLocaleString('en-US') + ' days like this in ' + want.spells + ' spells since 1993.');
  await expect(page.locator('#gaugesPanel .gg-legend .gg-note'), 'the weights are said to be a proposal, and the panel an order of nothing').toContainText('first proposal');
  await expect(page.locator('#gaugesPanel .gg-legend .gg-note')).toContainText('never an order');

  // 3. The small gauges: nine in three groups (no Macro: the owner, 2026-12-27) and the options tile in shadow, each the rules' own needle and reading.
  expect(await page.locator('#ggRows .gg-grp-h').allTextContents()).toEqual(['Mood', 'Momentum', 'Sentiment', 'Options market']);
  expect(await page.locator('#ggRows .gg-grp').evaluateAll(g => g.map(x => x.querySelectorAll('.gg-tile').length))).toEqual([4, 3, 2, 1]);
  const tiles = await page.locator('#ggRows .gg-tile').evaluateAll(ts => ts.map(t => {
    const needle = t.querySelector('.gg-needle'), svg = t.querySelector('svg');
    return { k: t.dataset.k, name: t.querySelector('.gg-name').textContent, val: t.querySelector('.gg-val').textContent, chip: t.querySelector('.gg-w').textContent,
      why: t.querySelector('.gg-why').textContent, unit: t.querySelector('.gg-unit').textContent, lean: t.dataset.lean,
      order: [...t.children].map(c => c.className.split(' ')[0]).join(' '),
      needle: t.dataset.needle, turn: needle ? needle.getAttribute('transform') : null, label: svg.getAttribute('aria-label'), role: svg.getAttribute('role'), title: t.title,
      bands: [...svg.querySelectorAll('.gg-band')].map(b => b.getAttribute('class').replace('gg-band ', '')), ticks: svg.querySelectorAll('.gg-tick').length };
  }));
  expect(tiles.length).toBe(10);
  const chip = g => (g.side === 'buy' ? 'buy ' + g.weight + '%' : g.side === 'short' ? 'short ' + g.weight + '%' : 'weight 0');
  const GREY = ['gg-zn', 'gg-zn', 'gg-zn', 'gg-zn', 'gg-zn', 'gg-zn', 'gg-zn'];
  for (const [i, g] of want.list.entries()) {
    const t = tiles[i];
    expect([t.k, t.name, t.val, t.chip, t.needle], g.k).toEqual([g.k, g.name, g.text, chip(g), String(g.needle)]);
    expect(angle(t.turn), g.k + ': its needle').toBeCloseTo(g.needle / 2, 1);
    expect(t.role).toBe('img');
    expect(t.label, g.k + ': the dial is named with its reading').toContain(g.name + ': ' + g.text);
    /* why it leans: the rule's own phrase for the side the needle stands on, above the dial, and in the dial's name */
    expect([t.why, t.unit], g.k + ': its phrase and its symbol').toEqual([g.why, g.unit]);
    expect(t.lean, g.k).toBe(g.needle > 20 ? 'buy' : g.needle < -20 ? 'short' : 'flat');
    expect(t.order, g.k + ': the name, the reason, the dial with its reading, the symbol').toBe('gg-name gg-why gg-dial gg-unit');
    expect(t.label).toContain(g.why);
    expect(t.title, g.k + ': the scale is in the tooltip').toMatch(/: S at .+, 0 at .+, B at .+\.$/);
    expect(t.ticks, 'a small dial has a tick every 10 points').toBe(21);
    expect(t.bands, g.k + ': green only where it counts toward buy, red only toward short').toEqual(
      g.side === 'buy' ? ['gg-zn', 'gg-zn', 'gg-zn', 'gg-zn', 'gg-z4', 'gg-z5', 'gg-z6'] : g.side === 'short' ? ['gg-z0', 'gg-z1', 'gg-z2', 'gg-zn', 'gg-zn', 'gg-zn', 'gg-zn'] : GREY);
  }
  expect(want.list.filter(g => g.side === 'buy').map(g => [g.k, g.weight]), 'the proposed buy side').toEqual([['vix', 50], ['breadth', 25], ['fearGreed', 25]]);
  expect(want.list.filter(g => g.side === 'short').map(g => [g.k, g.weight]), 'the proposed short side').toEqual([['cross', 100]]);
  expect([tiles[9].k, tiles[9].name, tiles[9].val, tiles[9].chip, tiles[9].turn, tiles[9].bands], 'the options tile: named, no needle, no weight')
    .toEqual(['options', 'Calls vs puts', 'shadow', 'weight 0', null, GREY]);

  // 4. Green and red are the dial's own colours, and the arc of a gauge that weighs nothing is grey.
  const paint = await page.evaluate(() => {
    const s = sel => getComputedStyle(document.querySelector(sel)).stroke;
    return { g: s('#ggBig .gg-z6'), r: s('#ggBig .gg-z0'), n: s('#ggBig .gg-zn'), zero: s('.gg-tile[data-k="junk"] .gg-band') };
  });
  expect(paint.g).toBe('rgb(18, 161, 80)');
  expect(paint.r).toBe('rgb(217, 43, 43)');
  expect(paint.zero).toBe(paint.n);

  expect(want.list.find(g => g.k === 'stoch').unit, 'the Stochastic names its symbol').toBe('SPY, 13-week %K');
  expect(new Set(want.list.map(g => g.why)).size, 'nine phrases of their own').toBe(9);
  // ...and the phrase follows the needle to the other side. Cyclicals leans the owner's way (2026-12-27: "Money moving
  // into the cyclicals. That would be a buy, and money moving out would be a sell"): money into cyclicals is the buy side.
  // The reading is MONEY FLOW, price with volume (same day: "Money flows equals pricing and volume"): closes at the
  // day's high in cyclicals and at the low in staples is money moving in, the reverse is money leaving.
  const sides = await page.evaluate(() => {
    const read = () => { const t = document.querySelector('.gg-tile[data-k="cyclicals"]'); return [t.dataset.lean, t.querySelector('.gg-why').textContent, Number(t.dataset.needle) > 0]; };
    const make = to => { const input = buildDemoLayersInput(new Date()), y = input.funds.XLY, p = input.funds.XLP;
      const set = (f, at) => { for (let i = f.c.length - 21; i < f.c.length; i++) f.c[i] = at === 'h' ? f.h[i] : at === 'l' ? f.l[i] : (f.h[i] + f.l[i]) / 2; };
      set(y, to); set(p, to === 'h' ? 'l' : to === 'l' ? 'h' : 'm');
      ggSetInput(input, 50); return read(); };
    const out = [make('h'), make('l'), make('m')];
    const input = buildDemoLayersInput(new Date()); ggSetInput(input, layersScore(input).breadth);
    return out;
  });
  expect(sides).toEqual([['buy', 'Money is moving into cyclicals over staples.', true], ['short', 'Money is leaving cyclicals for staples.', false], ['flat', 'Money flow is even between the two.', false]]);

  // 5. It fits: no sideways scroll, every dial inside its box, nothing wider than the panel.
  const fitOf = () => page.evaluate(() => {
    const p = document.getElementById('gaugesPanel').getBoundingClientRect();
    const out = [...document.querySelectorAll('#gaugesPanel svg.gg-fan')].filter(s => { const r = s.getBoundingClientRect(), b = s.parentElement.getBoundingClientRect(); return r.left < b.left - 0.5 || r.right > b.right + 0.5 || r.width < 60; }).length;
    const wide = [...document.querySelectorAll('#gaugesPanel *')].filter(e => { const r = e.getBoundingClientRect(); return r.width && (r.left < p.left - 0.5 || r.right > p.right + 0.5); }).length;
    /* a reading or a weight cut off at its tile's edge, a name or a phrase cut short */
    const cut = [...document.querySelectorAll('#gaugesPanel .gg-tile')].filter(t => { const b = t.getBoundingClientRect();
      return [...t.querySelectorAll('.gg-val, .gg-w, .gg-name, .gg-why, .gg-unit')].some(e => { const r = e.getBoundingClientRect(); return r.right > b.right + 0.5 || r.left < b.left - 0.5 || e.scrollWidth > e.clientWidth + 1; }); }).length;
    const why = [...document.querySelectorAll('#gaugesPanel .gg-why')].map(e => e.getBoundingClientRect().height / parseFloat(getComputedStyle(e).lineHeight));
    return { page: document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1, out, wide, cut, lines: Math.round(Math.max(...why)), vw: window.innerWidth, h: Math.round(p.height) };
  });
  const fit = await fitOf();
  expect({ page: fit.page, out: fit.out, wide: fit.wide, cut: fit.cut }, 'nothing spills and nothing is cut off').toEqual({ page: true, out: 0, wide: 0, cut: 0 });
  expect(fit.lines, 'a phrase is brief: two lines at most above its dial').toBeLessThanOrEqual(2);
  /* The owner, 2026-12-27: "the gauge panel is way too big. Let's shrink it." It was 852px tall on a desktop, 2,541 on a
     tablet and 2,504 on a phone; these ceilings keep it from growing back (measured 443, 793 and 1,523). */
  const ceiling = fit.vw > 1180 ? 540 : fit.vw > 640 ? 920 : 1750;
  expect(fit.h, 'the panel stays compact at ' + fit.vw + 'px wide').toBeLessThanOrEqual(ceiling);

  /* ...and so is every phrase a gauge can show, whichever side its needle stands on (a tablet's tile is the narrowest) */
  const long = await page.evaluate(() => { const bad = [];
    for (const side of ['short', 'flat', 'buy']) for (const t of document.querySelectorAll('#gaugesPanel .gg-tile[data-k]')) {
      const d = LAYERS_GAUGES.list.find(x => x.k === t.dataset.k), e = t.querySelector('.gg-why'); if (!d) continue;
      e.textContent = d.why[side];
      if (e.getBoundingClientRect().height / parseFloat(getComputedStyle(e).lineHeight) > 2.2 || e.scrollWidth > e.clientWidth + 1) bad.push(d.k + ' ' + side);
    }
    ggSetInput(buildDemoLayersInput(new Date()), 50); return bad; });
  expect(long, 'no phrase needs a third line').toEqual([]);

  // 6. A day with no short-side reading draws no big needle and says why; the small gauges that can be read still are.
  await page.evaluate(() => { const input = buildDemoLayersInput(new Date()); delete input.market.spy; ggSetInput(input, 50); });
  await expect(page.locator('#ggWord')).toHaveText('No reading');
  await expect(page.locator('#ggRead')).toHaveText('—');
  await expect(page.locator('#ggBig .gg-needle')).toHaveCount(0);
  await expect(page.locator('#ggSide .gg-sum')).toContainText('cannot be read today');
  await expect(page.locator('#ggSide .gg-sum')).toContainText('50-day vs 200-day');
  await expect(page.locator('#ggSide .gg-rec-cell')).toHaveCount(0);
  await expect(page.locator('.gg-tile[data-k="cross"] .gg-val')).toHaveText('—');
  await expect(page.locator('.gg-tile[data-k="vix"] .gg-needle')).toHaveCount(1);
  /* a gauge with no reading still fits its tile (the label was 'not available', too wide beside a compact dial) */
  expect(await fitOf().then(f => [f.page, f.out, f.wide, f.cut]), 'nothing is cut off when readings are missing').toEqual([true, 0, 0, 0]);
  await page.evaluate(() => ggSetInput({ market: {}, fearGreed: [] }, null));
  await expect(page.locator('#gaugesPanel .gg-tile .gg-needle')).toHaveCount(0);
  expect(await fitOf().then(f => [f.page, f.out, f.wide, f.cut]), 'nor when every reading is missing').toEqual([true, 0, 0, 0]);

  // 7. A Fear & Greed reading more than seven days older than the close is not today's: the tile says so with its
  //    date, the panel names it STALE, and the big needle is read without it (the same rule's own number).
  const stale = await page.evaluate(() => {
    const input = buildDemoLayersInput(new Date());
    const back = iso => new Date(Date.parse(iso) - 30 * 86400000).toISOString().slice(0, 10);
    input.fearGreed = input.fearGreed.map(r => ({ d: back(r.d), v: r.v }));
    ggSetInput(input, 50);
    const g = layersGauges(input, 50);
    return { big: g.big, at: g.stale.length ? lyDay(g.stale[0].d) : null, missing: g.missing };
  });
  expect(stale.missing, 'the rule leaves it out').toEqual(['Fear & Greed']);
  await expect(page.locator('.gg-tile[data-k="fearGreed"] .gg-val')).toHaveText('—');
  await expect(page.locator('.gg-tile[data-k="fearGreed"] .gg-unit')).toHaveText('stale: last reading ' + stale.at);
  await expect(page.locator('.gg-tile[data-k="fearGreed"] .gg-needle')).toHaveCount(0);
  await expect(page.locator('#ggSide .gg-stale')).toHaveCount(1);
  await expect(page.locator('#ggSide .gg-stale')).toContainText('Fear & Greed is STALE: its last reading is from ' + stale.at);
  await expect(page.locator('#ggSide .gg-stale')).toContainText('left out and not counted');
  await expect(page.locator('#ggBig')).toHaveAttribute('data-big', String(stale.big));
  expect(await fitOf().then(f => [f.page, f.out, f.wide, f.cut]), 'the stale tile fits too').toEqual([true, 0, 0, 0]);
  // ...and a fresh reading clears every trace of it
  await page.evaluate(() => ggSetInput(buildDemoLayersInput(new Date()), 50));
  await expect(page.locator('#ggSide .gg-stale')).toHaveCount(0);
  await expect(page.locator('.gg-tile[data-k="fearGreed"] .gg-unit')).toHaveText('CNN index, 0 to 100');

  // 8. A click on a gauge opens its detail, line by line (the owner, 2026-12-27: "when I click on the gauge, I need
  //    details of where all the indicators and the sources you're getting to actually come up with your conclusion.
  //    Line by line list."): the readings with their dates, the needle's sum, its weight, its own record, its source.
  const back = page.locator('#ggDetailBackdrop'), lines = page.locator('#ggDetailBody .gg-dli');
  await expect(back).toBeHidden();
  const cyc = page.locator('.gg-tile[data-k="cyclicals"]');
  await expect(cyc.locator('button.gg-open')).toHaveAttribute('aria-label', 'Cyclicals: show its readings and sources, line by line');
  await cyc.locator('button.gg-open').click();
  await expect(back).toBeVisible();
  await expect(page.locator('#ggDetailTitle')).toHaveText('Cyclicals');
  await expect(page.locator('#ggDetailSub')).toContainText('how this gauge is read · close of ');
  const wantCyc = await page.evaluate(() => { const input = buildDemoLayersInput(new Date()); return layersGaugeDetail('cyclicals', input, layersScore(input).breadth); });
  expect(await page.locator('#ggDetailBody .gg-dh').allTextContents()).toEqual(wantCyc.sections.map(x => x.h));
  expect(await lines.locator('.gg-dv').allTextContents(), 'every figure is the rule\'s own').toEqual(wantCyc.sections.flatMap(x => x.rows.map(r => r.v)));
  expect(await lines.count()).toBe(19);
  /* numbered straight through, 1 to 19, across the sections */
  expect(await page.locator('#ggDetailBody .gg-dl').evaluateAll(l => l.map(o => o.start))).toEqual([1, 8, 11, 12, 19]);
  /* the reading's last line is the tile's own figure, with the date of the close; each fund shows its close, its volume and its money flow */
  await expect(lines.nth(6).locator('.gg-dv')).toHaveText(await cyc.locator('.gg-val').textContent());
  await expect(lines.nth(0).locator('.gg-dk')).toHaveText(/^XLY close, [A-Z][a-z]{2} \d{1,2}, \d{4}$/);
  await expect(lines.nth(1).locator('.gg-dk')).toHaveText('XLY shares traded over the last 21 sessions');
  await expect(lines.nth(1).locator('.gg-dv')).toHaveText(/^\d+\.\d million$/);
  await expect(lines.nth(2).locator('.gg-dk')).toContainText('XLY money flow: each close within its day\'s range, weighted by that day\'s volume');
  await expect(lines.nth(18).locator('.gg-dv')).toHaveText('Yahoo Finance, XLY and XLP, daily high, low, close and volume');
  /* the list fits the screen and scrolls inside itself */
  expect(await page.evaluate(() => { const p = document.getElementById('ggDetailPanel').getBoundingClientRect();
    return [document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1, p.left >= 0, p.right <= innerWidth + 0.5, p.bottom <= innerHeight + 0.5,
      [...document.querySelectorAll('#ggDetailBody .gg-dk, #ggDetailBody .gg-dv')].every(e => e.scrollWidth <= e.clientWidth + 1)]; })).toEqual([true, true, true, true, true]);
  /* Escape closes it and the dial has the focus back */
  await page.keyboard.press('Escape');
  await expect(back).toBeHidden();
  expect(await page.evaluate(() => document.activeElement && document.activeElement.dataset.open)).toBe('cyclicals');
  /* the keyboard opens it too, and so does a click on the gauge's name */
  await page.keyboard.press('Enter');
  await expect(page.locator('#ggDetailTitle')).toHaveText('Cyclicals');
  await page.locator('#ggDetailClose').click();
  await expect(back).toBeHidden();
  await page.locator('.gg-tile[data-k="vix"] .gg-name').click();
  await expect(page.locator('#ggDetailTitle')).toHaveText('VIX');
  await expect(lines.first().locator('.gg-dk')).toContainText('VIX close, ');
  await page.keyboard.press('Escape');
  /* the big gauge: its lines add up to the number on its face */
  await page.locator('#ggBig button.gg-open').click();
  await expect(page.locator('#ggDetailTitle')).toHaveText('Buy or short');
  const bigWant = await page.evaluate(() => ({ buy: (Math.round(ggData.parts.buyV * 100) / 100).toFixed(2), short: (Math.round(ggData.parts.shortV * 100) / 100).toFixed(2), read: document.getElementById('ggRead').firstChild.textContent, word: ggData.word }));
  await expect(page.locator('#ggDetailBody .gg-dli--key .gg-dk').nth(2)).toHaveText('Buy side ' + bigWant.buy + ' minus short side ' + bigWant.short + ', rounded to a whole point');
  await expect(page.locator('#ggDetailBody .gg-dli--key .gg-dv').nth(2)).toHaveText(bigWant.read);
  expect(await page.locator('#ggDetailBody .gg-dh').allTextContents()).toEqual(['The buy side', 'The short side', 'The big needle', 'Days in this shade, 1993 to 2026', 'Shown, not counted (weight 0)', 'Sources']);
  const adds = await page.locator('#ggDetailBody .gg-dsec').first().locator('.gg-dv').allTextContents();
  expect(Math.abs(adds.filter(t => /^adds /.test(t)).reduce((n, t) => n + Number(t.slice(5)), 0) - Number(bigWant.buy)), 'the buy lines add up').toBeLessThanOrEqual(0.02);
  /* a new close arriving with the list open redraws it */
  await page.evaluate(() => { const input = buildDemoLayersInput(new Date()); delete input.market.vix; ggSetInput(input, 50); });
  await expect(lines.first().locator('.gg-dk')).toHaveText('VIX: no reading today, left out');
  /* ...and the way back is the NEW dial (the redraw replaced every button): Escape returns the focus to it */
  expect(await page.evaluate(() => document.getElementById('ggDetailBackdrop').contains(document.activeElement)), 'the focus stays in the list').toBe(true);
  await page.keyboard.press('Escape');
  await expect(back).toBeHidden();
  expect(await page.evaluate(() => { const a = document.activeElement; return [a.dataset.open, a.isConnected, a === document.querySelector('#ggBig .gg-open')]; })).toEqual(['big', true, true]);
  /* the options tile has no reading to list: a click on it opens nothing */
  await page.locator('.gg-tile--shadow').click();
  await expect(back).toBeHidden();
  await expect(page.locator('#gaugesPanel .gg-legend .gg-note')).toContainText('Click a gauge for its readings and sources, line by line.');
  expect(errs, 'no page errors').toEqual([]);
});
