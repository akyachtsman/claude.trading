// Scenarios for the Gauges panel (the table of all scenarios: docs/testing/scenarios.md).
// Shared fixtures and helpers: lib/desk.js. Scenario numbers never change, whichever file holds them.

import { test, expect, gotoDemo } from './lib/desk.js';

// S90 — Gauges (owner ruling U, 2026-12-26 and 2026-12-27: "a panel that has these gauge indicators, like the oil level
// gauge in the car"; "smaller gages for all the indicators below, and then one big gauge, which would be a weighted sum of
// all the other gages on top"). On the demo: the panel sits right above the Strategies Chart row with a Demo lamp; the big
// gauge's number, word and needle are layersGauges() over the demo input (the sums themselves are tools/unit/gauges.test.mjs);
// thirteen small gauges in four groups plus the options tile in shadow, each with its needle, its reading and its side and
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
      list: g.list.map(x => ({ k: x.k, name: x.name, needle: x.needle, text: x.text, side: x.side, weight: x.weight })) };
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
  await expect(page.locator('#ggSide .gg-note'), 'the weights are said to be a proposal, and the panel an order of nothing').toContainText('first proposal');

  // 3. The small gauges: thirteen in four groups and the options tile in shadow, each the rules' own needle and reading.
  expect(await page.locator('#ggRows .gg-grp-h').allTextContents()).toEqual(['Mood', 'Momentum', 'Sentiment', 'Macro', 'Options market']);
  expect(await page.locator('#ggRows .gg-grp').evaluateAll(g => g.map(x => x.querySelectorAll('.gg-tile').length))).toEqual([4, 3, 2, 4, 1]);
  const tiles = await page.locator('#ggRows .gg-tile').evaluateAll(ts => ts.map(t => {
    const needle = t.querySelector('.gg-needle'), svg = t.querySelector('svg');
    return { k: t.dataset.k, name: t.querySelector('.gg-name').textContent, val: t.querySelector('.gg-val').textContent, chip: t.querySelector('.gg-w').textContent,
      needle: t.dataset.needle, turn: needle ? needle.getAttribute('transform') : null, label: svg.getAttribute('aria-label'), role: svg.getAttribute('role'), title: t.title,
      bands: [...svg.querySelectorAll('.gg-band')].map(b => b.getAttribute('class').replace('gg-band ', '')), ticks: svg.querySelectorAll('.gg-tick').length };
  }));
  expect(tiles.length).toBe(14);
  const chip = g => (g.side === 'buy' ? 'buy side ' + g.weight + '%' : g.side === 'short' ? 'short side ' + g.weight + '%' : 'weight 0');
  const GREY = ['gg-zn', 'gg-zn', 'gg-zn', 'gg-zn', 'gg-zn', 'gg-zn', 'gg-zn'];
  for (const [i, g] of want.list.entries()) {
    const t = tiles[i];
    expect([t.k, t.name, t.val, t.chip, t.needle], g.k).toEqual([g.k, g.name, g.text, chip(g), String(g.needle)]);
    expect(angle(t.turn), g.k + ': its needle').toBeCloseTo(g.needle / 2, 1);
    expect(t.role).toBe('img');
    expect(t.label, g.k + ': the dial is named with its reading').toContain(g.name + ': ' + g.text);
    expect(t.title, g.k + ': the scale is in the tooltip').toMatch(/: S at .+, 0 at .+, B at .+\.$/);
    expect(t.ticks, 'a small dial has a tick every 10 points').toBe(21);
    expect(t.bands, g.k + ': green only where it counts toward buy, red only toward short').toEqual(
      g.side === 'buy' ? ['gg-zn', 'gg-zn', 'gg-zn', 'gg-zn', 'gg-z4', 'gg-z5', 'gg-z6'] : g.side === 'short' ? ['gg-z0', 'gg-z1', 'gg-z2', 'gg-zn', 'gg-zn', 'gg-zn', 'gg-zn'] : GREY);
  }
  expect(want.list.filter(g => g.side === 'buy').map(g => [g.k, g.weight]), 'the proposed buy side').toEqual([['vix', 50], ['breadth', 25], ['fearGreed', 25]]);
  expect(want.list.filter(g => g.side === 'short').map(g => [g.k, g.weight]), 'the proposed short side').toEqual([['cross', 100]]);
  expect([tiles[13].k, tiles[13].name, tiles[13].val, tiles[13].chip, tiles[13].turn, tiles[13].bands], 'the options tile: named, no needle, no weight')
    .toEqual(['options', 'Calls vs puts', 'in shadow', 'weight 0', null, GREY]);

  // 4. Green and red are the dial's own colours, and the arc of a gauge that weighs nothing is grey.
  const paint = await page.evaluate(() => {
    const s = sel => getComputedStyle(document.querySelector(sel)).stroke;
    return { g: s('#ggBig .gg-z6'), r: s('#ggBig .gg-z0'), n: s('#ggBig .gg-zn'), zero: s('.gg-tile[data-k="oil"] .gg-band') };
  });
  expect(paint.g).toBe('rgb(18, 161, 80)');
  expect(paint.r).toBe('rgb(217, 43, 43)');
  expect(paint.zero).toBe(paint.n);

  // 5. It fits: no sideways scroll, every dial inside its box, nothing wider than the panel.
  const fit = await page.evaluate(() => {
    const p = document.getElementById('gaugesPanel').getBoundingClientRect();
    const out = [...document.querySelectorAll('#gaugesPanel svg.gg-fan')].filter(s => { const r = s.getBoundingClientRect(), b = s.parentElement.getBoundingClientRect(); return r.left < b.left - 0.5 || r.right > b.right + 0.5 || r.width < 100; }).length;
    const wide = [...document.querySelectorAll('#gaugesPanel *')].filter(e => { const r = e.getBoundingClientRect(); return r.width && (r.left < p.left - 0.5 || r.right > p.right + 0.5); }).length;
    return { page: document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1, out, wide };
  });
  expect(fit, 'nothing spills').toEqual({ page: true, out: 0, wide: 0 });

  // 6. A day with no short-side reading draws no big needle and says why; the small gauges that can be read still are.
  await page.evaluate(() => { const input = buildDemoLayersInput(new Date()); delete input.market.spy; ggSetInput(input, 50); });
  await expect(page.locator('#ggWord')).toHaveText('No reading');
  await expect(page.locator('#ggRead')).toHaveText('—');
  await expect(page.locator('#ggBig .gg-needle')).toHaveCount(0);
  await expect(page.locator('#ggSide .gg-sum')).toContainText('cannot be read today');
  await expect(page.locator('#ggSide .gg-sum')).toContainText('50-day vs 200-day');
  await expect(page.locator('#ggSide .gg-rec-cell')).toHaveCount(0);
  await expect(page.locator('.gg-tile[data-k="cross"] .gg-val')).toHaveText('not available');
  await expect(page.locator('.gg-tile[data-k="vix"] .gg-needle')).toHaveCount(1);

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
  await expect(page.locator('.gg-tile[data-k="fearGreed"] .gg-val')).toHaveText('not available');
  await expect(page.locator('.gg-tile[data-k="fearGreed"] .gg-unit')).toHaveText('stale: last reading ' + stale.at);
  await expect(page.locator('.gg-tile[data-k="fearGreed"] .gg-needle')).toHaveCount(0);
  await expect(page.locator('#ggSide .gg-stale')).toHaveCount(1);
  await expect(page.locator('#ggSide .gg-stale')).toContainText('Fear & Greed is STALE: its last reading is from ' + stale.at);
  await expect(page.locator('#ggSide .gg-stale')).toContainText('left out and not counted');
  await expect(page.locator('#ggBig')).toHaveAttribute('data-big', String(stale.big));
  // ...and a fresh reading clears every trace of it
  await page.evaluate(() => ggSetInput(buildDemoLayersInput(new Date()), 50));
  await expect(page.locator('#ggSide .gg-stale')).toHaveCount(0);
  await expect(page.locator('.gg-tile[data-k="fearGreed"] .gg-unit')).toHaveText('CNN index, 0 to 100');
  expect(errs, 'no page errors').toEqual([]);
});
