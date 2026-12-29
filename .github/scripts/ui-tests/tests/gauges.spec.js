// Scenarios for the Gauges panel (the table of all scenarios: docs/testing/scenarios.md).
// Shared fixtures and helpers: lib/desk.js. Scenario numbers never change, whichever file holds them.

import { test, expect, gotoDemo } from './lib/desk.js';

// S90 — Gauges (owner ruling U, 2026-12-26 and 2026-12-27: "a panel that has these gauge indicators, like the oil level
// gauge in the car"; "smaller gages for all the indicators below, and then one big gauge, which would be a weighted sum of
// all the other gages on top"). On the demo: the panel sits right above the Strategies Chart row with a Demo lamp; the big
// gauge's number, word and needle are layersGauges() over the demo input (the sums themselves are tools/unit/gauges.test.mjs);
// nine small gauges in three groups plus the options tile in shadow, each with its needle, its reading and its side and
// weight in words; every gauge with a reading wears both bands, red left and green right (the owner, 2026-12-27: "include
// those color tiles on all the gauges"), and the chip says what it counts for;
// the record of the big needle's shade is printed; the panel strip links to it; nothing scrolls sideways and every dial
// fits its tile. Live it rides on the Strategies Chart's feed (S83).
test('S90: the Gauges panel draws one big buy-or-short gauge over a small gauge for every reading', async ({ page, renderWitness }) => {
  renderWitness();
  test.setTimeout(120_000);   // about 30 s on WebKit, and a slow runner takes twice that (2026-12-29: over 60 s, on both tries)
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

  // One black (the owner, 2026-12-28: "make it all, even the gauges panel, as sharp as the stochastic"): each dark panel
  // is painted in the Stochastic charts' own canvas colour, flat, with no fade over it.
  const blacks = await page.evaluate(() => {
    const probe = document.createElement('i');
    probe.style.background = 'var(--color-bg)';
    document.querySelector('.area-charts').appendChild(probe);
    const canvas = getComputedStyle(probe).backgroundColor;
    probe.remove();
    const painted = ['gaugesPanel', 'layersPanel', 'simPanel', 'sigPanel', 'ggDetailPanel', 'layersDetailPanel'].map(id => {
      const c = getComputedStyle(document.getElementById(id));
      return id + ' ' + c.backgroundColor + ' ' + c.backgroundImage;
    });
    return { canvas, painted };
  });
  expect(blacks.canvas).toBe('rgb(2, 3, 5)');
  for (const p of blacks.painted) expect(p).toMatch(/ rgb\(2, 3, 5\) none$/);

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
  expect(await page.locator('#ggRows .gg-grp-h').allTextContents()).toEqual(['Mood', 'Momentum', 'World events', 'Sentiment', 'Options market']);
  expect(await page.locator('#ggRows .gg-grp').evaluateAll(g => g.map(x => x.querySelectorAll('.gg-tile').length))).toEqual([4, 3, 2, 2, 1]);
  /* the event alarm's two tiles are step 9's */
  const tiles = await page.locator('#ggRows .gg-tile:not([data-k="events"]):not([data-k="news"])').evaluateAll(ts => ts.map(t => {
    const needle = t.querySelector('.gg-needle'), svg = t.querySelector('svg');
    return { k: t.dataset.k, name: t.querySelector('.gg-name').textContent, val: t.querySelector('.gg-val').textContent, chip: t.querySelector('.gg-w').textContent, tone: t.querySelector('.gg-w').className,
      why: t.querySelector('.gg-why').textContent, unit: t.querySelector('.gg-unit').textContent, lean: t.dataset.lean,
      order: [...t.children].map(c => c.className.split(' ')[0]).join(' '),
      needle: t.dataset.needle, turn: needle ? needle.getAttribute('transform') : null, label: svg.getAttribute('aria-label'), role: svg.getAttribute('role'), title: t.title,
      bands: [...svg.querySelectorAll('.gg-band')].map(b => b.getAttribute('class').replace('gg-band ', '')), ticks: svg.querySelectorAll('.gg-tick').length };
  }));
  expect(tiles.length).toBe(10);
  /* ONE label on every gauge: how much it counts toward the big needle right now (the owner, 2026-12-27). It names no
     side and follows the needle (the owner, 2026-12-28: "The VIX's gauge is leaning towards red, and yet it's 50% buy.
     Very bad design"): "counts N%" in the needle's own colour only while the needle leans the way that feeds, grey
     "counts 0% now" otherwise, and grey "counts 0%" on a gauge that never feeds. */
  const feeds = g => (g.side === 'buy' && g.needle > 0) || (g.side === 'short' && g.needle < 0);
  const chip = g => (feeds(g) ? 'counts ' + g.weight + '%' : g.side ? 'counts 0% now' : 'counts 0%');
  const tone = g => 'gg-w gg-w--' + (feeds(g) ? g.side : 'zero');
  const GREY = ['gg-zn', 'gg-zn', 'gg-zn', 'gg-zn', 'gg-zn', 'gg-zn', 'gg-zn'];
  for (const [i, g] of want.list.entries()) {
    const t = tiles[i];
    expect([t.k, t.name, t.val, t.chip, t.tone, t.needle], g.k).toEqual([g.k, g.name, g.text, chip(g), tone(g), String(g.needle)]);
    expect(/gg-w--buy/.test(t.tone) && g.needle <= 0 || /gg-w--short/.test(t.tone) && g.needle >= 0, g.k + ': a label never wears a colour its needle does not lean').toBe(false);
    expect(angle(t.turn), g.k + ': its needle').toBeCloseTo(g.needle / 2, 1);
    expect(t.role).toBe('img');
    expect(t.label, g.k + ': the dial is named with its reading').toContain(g.name + ': ' + g.text);
    /* why it leans: the rule's own phrase for the side the needle stands on, above the dial, and in the dial's name */
    expect([t.why, t.unit], g.k + ': its phrase and its symbol').toEqual([g.why, g.unit]);
    expect(t.lean, g.k).toBe(g.needle > 20 ? 'buy' : g.needle < -20 ? 'short' : 'flat');
    expect(t.order, g.k + ': the name, the reason, the dial with its reading inside it and its label under it, the symbol').toBe('gg-name gg-why gg-sayrow gg-dial gg-unit');
    expect(t.label).toContain(g.why);
    expect(t.title, g.k + ': the scale is in the tooltip').toMatch(/: S at .+, 0 at .+, B at .+\.$/);
    expect(t.ticks, 'a small dial has a tick every 10 points').toBe(21);
    expect(t.bands, g.k + ': red on the left and green on the right, whatever it weighs (the owner, 2026-12-27)').toEqual(['gg-z0', 'gg-z1', 'gg-z2', 'gg-zn', 'gg-z4', 'gg-z5', 'gg-z6']);
  }
  expect(want.list.filter(g => g.side === 'buy').map(g => [g.k, g.weight]), 'the proposed buy side').toEqual([['vix', 50], ['breadth', 25], ['fearGreed', 25]]);
  expect(want.list.filter(g => g.side === 'short').map(g => [g.k, g.weight]), 'the proposed short side: the trend, and money leaving cyclicals (rules v39)').toEqual([['cross', 70], ['cyclicals', 30]]);
  expect([tiles[9].k, tiles[9].name, tiles[9].val, tiles[9].chip, tiles[9].turn, tiles[9].bands], 'the options tile: named, no needle, no weight')
    .toEqual(['options', 'Calls vs puts', 'shadow', 'counts 0%', null, GREY]);

  // 4. Green and red are the dial's own colours on every gauge, one that weighs nothing included; only the options tile is grey.
  //    The legend shows the three chips and says what each means.
  const paint = await page.evaluate(() => {
    const s = sel => getComputedStyle(document.querySelector(sel)).stroke;
    return { g: s('#ggBig .gg-z6'), r: s('#ggBig .gg-z0'), n: s('#ggBig .gg-zn'), zeroR: s('.gg-tile[data-k="junk"] .gg-z0'), zeroG: s('.gg-tile[data-k="junk"] .gg-z6'), shadow: s('.gg-tile--shadow[data-k="options"] .gg-band') };
  });
  expect(paint.g).toBe('rgb(18, 161, 80)');
  expect(paint.r).toBe('rgb(217, 43, 43)');
  expect([paint.zeroR, paint.zeroG, paint.shadow]).toEqual([paint.r, paint.g, paint.n]);
  expect(await page.locator('#gaugesPanel .gg-legend > span:not(.gg-note)').allTextContents()).toEqual(["counts 50% half of its lean is in the big needle now", 'counts 0% now counts only when its needle leans the other way', 'counts 0% shown to read; never moves the big needle', 'counts as a cap the event alarm holds the big needle at Lean buy']);
  expect(await page.locator('#gaugesPanel .gg-legend .gg-w').evaluateAll(w => w.map(x => x.className))).toEqual(['gg-w gg-w--buy', 'gg-w gg-w--zero', 'gg-w gg-w--zero', 'gg-w gg-w--cap']);
  await expect(page.locator('#gaugesPanel .gg-legend .gg-note')).toContainText("Every gauge's label says how much it counts toward the big needle right now. A green or red label is counting, in the colour its needle leans; a grey one adds nothing.");
  /* every tile carries exactly one label, and each is one of the legend's four wordings */
  const labels = await page.locator('#ggRows .gg-tile').evaluateAll(ts => ts.map(t => [...t.querySelectorAll('.gg-w')].map(w => w.textContent)));
  expect(labels.every(l => l.length === 1 && /^counts (\d+%|0% now|as a cap)$/.test(l[0])), 'one uniform label a tile, and none names a side: ' + JSON.stringify(labels)).toBe(true);
  /* the reading stands inside the dial, in its window, over the needle's foot and inside the face */
  const inside = await page.locator('#ggRows .gg-tile').evaluateAll(ts => ts.map(t => { const svg = t.querySelector('svg.gg-fan'), v = svg.querySelector('text.gg-val'), w = svg.querySelector('.gg-win');
    if (!v || !w) return t.dataset.k + ': no reading in the dial';
    const a = svg.getBoundingClientRect(), b = v.getBoundingClientRect(), c = w.getBoundingClientRect();
    return b.left >= c.left - 0.5 && b.right <= c.right + 0.5 && c.left >= a.left && c.right <= a.right && c.top >= a.top && c.bottom <= a.bottom && b.width > 0 && !t.querySelector('.gg-reading') ? null : t.dataset.k + ': the reading leaves its window or the dial'; }).filter(Boolean));
  expect(inside, 'the reading is inside every dial').toEqual([]);
  const dialW = await page.locator('#ggRows .gg-tile svg.gg-fan').evaluateAll(f => f.map(x => Math.round(x.getBoundingClientRect().width)));
  expect(Math.min(...dialW), 'the small dials are a tad bigger than the 72px they had: ' + dialW).toBeGreaterThanOrEqual(96);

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
    /* the ticker's own moving parts run past the panel's edge by design and are clipped by .gg-alert-view, which is itself measured here */
    const wide = [...document.querySelectorAll('#gaugesPanel *')].filter(e => !e.closest('.gg-alert-track')).filter(e => { const r = e.getBoundingClientRect(); return r.width && (r.left < p.left - 0.5 || r.right > p.right + 0.5); }).length
      + [...document.querySelectorAll('#gaugesPanel .gg-alert-view')].filter(v => getComputedStyle(v).overflowX !== 'hidden' && v.scrollWidth > v.clientWidth + 1).length;
    /* a reading or a weight cut off at its tile's edge, a name or a phrase cut short */
    const cut = [...document.querySelectorAll('#gaugesPanel .gg-tile')].filter(t => { const b = t.getBoundingClientRect();
      return [...t.querySelectorAll('.gg-val, .gg-w, .gg-name, .gg-why, .gg-unit')].some(e => { const r = e.getBoundingClientRect(); return r.right > b.right + 0.5 || r.left < b.left - 0.5 || e.scrollWidth > e.clientWidth + 1; }); }).length;
    const why = [...document.querySelectorAll('#gaugesPanel .gg-why')].map(e => e.getBoundingClientRect().height / parseFloat(getComputedStyle(e).lineHeight));
    /* the news watch's alert line is measured on its own: its length follows the day's events, not the panel's design */
    const alert = Math.round(document.getElementById('ggAlert').getBoundingClientRect().height);
    return { page: document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1, out, wide, cut, lines: Math.round(Math.max(...why)), vw: window.innerWidth, h: Math.round(p.height) - alert, alert };
  });
  /* 3b. The dial's words on the small gauges too (page only; the owner, 2026-12-28, of the live panel: "I'm not seeing
     the words on the gauges like greed and fear. It should show up even on the smaller gauges on the panel."): over
     every small dial the rules' own two words, in capitals, the short side's over the left half and the buy side's over
     the right, each in its side's shade and in the full shade only while the needle leans that way; inside the tile,
     above the dial, never touching each other. A dial with no words (the news watch, the options tile) keeps the row
     empty, so the dials of a row stand level. */
  const sayRows = await page.evaluate(() => {
    const probe = (v) => { const e = document.createElement('i'); e.style.color = 'var(' + v + ')'; document.getElementById('gaugesPanel').appendChild(e); const c = getComputedStyle(e).color; e.remove(); return c; };
    const ink = { short: [probe('--gg-r1'), probe('--gg-r2')], buy: [probe('--gg-g1'), probe('--gg-g2')] };
    return [...document.querySelectorAll('#ggRows .gg-tile')].map(t => { const row = t.querySelector('.gg-sayrow'), tb = t.getBoundingClientRect(), dial = t.querySelector('svg').getBoundingClientRect(), mid = (dial.left + dial.right) / 2;
      const ws = [...row.querySelectorAll('.gg-sayw')].map(w => { const b = w.getBoundingClientRect(), cs = getComputedStyle(w), side = w.classList.contains('gg-sayw--short') ? 'short' : 'buy', on = w.classList.contains('is-on');
        return { text: w.textContent, at: Number(w.dataset.at), side, on, caps: cs.textTransform, ink: cs.color === ink[side][on ? 1 : 0], lit: [Number(cs.fontWeight), Number(cs.opacity)], px: parseFloat(cs.fontSize), l: b.left, r: b.right, top: b.top, bottom: b.bottom }; });
      const full = ws.filter(w => w.text);
      return { k: t.dataset.k, needle: t.dataset.needle === '' ? null : Number(t.dataset.needle), words: full.map(w => [w.at, w.text]), sides: ws.map(w => [w.at, w.side]), on: full.filter(w => w.on).map(w => w.at),
        ok: full.every(w => w.caps === 'uppercase' && w.ink && w.px >= 9 && w.l >= tb.left - 0.5 && w.r <= tb.right + 0.5 && w.bottom <= dial.top + 1 && (w.at < 0 ? (w.l + w.r) / 2 < mid : (w.l + w.r) / 2 > mid)),
        apart: full.length < 2 || full[1].l - full[0].r >= 4, rowTop: Math.round(row.getBoundingClientRect().top - tb.top), rowH: Math.round(row.getBoundingClientRect().height),
        lit: full.every(w => w.on ? w.lit[0] === 600 && w.lit[1] === 1 : w.lit[0] === 500 && w.lit[1] < 0.7 && w.lit[1] > 0.5), hid: row.getAttribute('aria-hidden'), tileTop: Math.round(tb.top), dialTop: Math.round(dial.top - tb.top) }; }); });
  const sayWant = await page.evaluate(() => Object.fromEntries([...LAYERS_GAUGES.list.map(g => g.k), 'events', 'news'].map(k => [k, JSON.parse(JSON.stringify(layersGaugeSay(k).words))])));
  expect(sayRows.length, 'every small tile has the row').toBe(12);
  for (const t of sayRows) {
    expect(t.words, t.k + ': the rules\' own words over the small dial').toEqual(sayWant[t.k] || []);
    expect(t.sides, t.k + ': the short side on the left, the buy side on the right').toEqual([[-50, 'short'], [50, 'buy']]);
    expect([t.ok, t.apart], t.k + ': in capitals, in its side\'s shade, inside the tile, above the dial, over its own half, apart').toEqual([true, true]);
    expect(t.on, t.k + ': lit only on the side the needle leans to').toEqual(t.words.map(w => w[0]).filter(a => t.needle != null && (a < 0 ? t.needle < -20 : t.needle > 20)));
    expect(t.rowH, t.k + ': the row holds its height, words or not').toBeGreaterThanOrEqual(11);
    expect(t.lit, t.k + ': the lit word is heavier (600, a face the page loads) and at full strength, the other lighter (500) and stepped back').toBe(true);
    expect(t.hid, t.k + ': the row is a legend for the eye; the dial\'s own label gives the reading to a screen reader').toBe('true');
  }
  /* the tiles of one line across the panel: their rows of words start level and so do their dials, words or not */
  const tileLines = {};
  for (const t of sayRows) (tileLines[t.tileTop] = tileLines[t.tileTop] || []).push(t);
  for (const ts of Object.values(tileLines)) expect(ts.map(t => [t.k, t.rowTop, t.dialTop]), 'one line of tiles: the rows of words and the dials stand level').toEqual(ts.map(t => [t.k, ts[0].rowTop, ts[0].dialTop]));
  expect(await page.evaluate(() => document.querySelector('link[href*="IBM+Plex+Sans"]').href.match(/IBM\+Plex\+Sans:wght@([0-9;]+)/)[1].split(';')), 'both weights of the words are faces the page loads').toEqual(expect.arrayContaining(['500', '600']));
  expect((fg => fg.words)(sayRows.find(t => t.k === 'fearGreed')), 'Fear & Greed on the panel: Greed and Fear').toEqual([[-50, 'Greed'], [50, 'Fear']]);
  expect([sayRows.find(t => t.k === 'news').words, sayRows.find(t => t.k === 'options').words], 'no words where the rules give none').toEqual([[], []]);
  const fit = await fitOf();
  expect({ page: fit.page, out: fit.out, wide: fit.wide, cut: fit.cut }, 'nothing spills and nothing is cut off').toEqual({ page: true, out: 0, wide: 0, cut: 0 });
  expect(fit.lines, 'a phrase is brief: two lines at most above its dial').toBeLessThanOrEqual(2);
  /* The owner, 2026-12-27: "the gauge panel is way too big. Let's shrink it." It was 852px tall on a desktop, 2,541 on a
     tablet and 2,504 on a phone; these ceilings keep it from growing back. Raised once, on his word (2026-12-27: "you
     can make the gauges a tad bit bigger"): a dial went from 72px to 108px with its reading inside it and its label
     under it (measured 530, 965 and 1,758; before that 456, 820 and 1,467 under ceilings of 540, 920 and 1,750). Raised
     again for the row of words over every small dial, which he asked for (2026-12-28; 11px a row of tiles: measured
     569, 1,000 and 1,856 under the old ceilings of 580, 1,030 and 1,860). */
  const ceiling = fit.vw > 1180 ? 600 : fit.vw > 640 ? 1060 : 1900;
  expect(fit.h, 'the panel stays compact at ' + fit.vw + 'px wide').toBeLessThanOrEqual(ceiling);
  /* and the alert line above it stays a line: three events at most, one row on a desktop (measured 32, 74 and 133) */
  expect(fit.alert, 'the alert line stays brief at ' + fit.vw + 'px wide').toBeLessThanOrEqual(fit.vw > 1180 ? 64 : fit.vw > 640 ? 120 : 190);

  /* ...and so is every phrase a tile can show, whichever side its needle stands on, the event alarm's and the two
     needle-less tiles' included (a tablet's tile is the narrowest). Each must also leave room: set on one line it
     fills at most 89% of its two lines, because browsers break lines differently (a phrase at 94% took a third line
     in WebKit on a tablet while Chromium still showed two). The share depends on the machine's own sans-serif font,
     which stands in for IBM Plex Sans: the fullest phrase that holds two lines in WebKit on a tablet measures 82%
     on the build machine and 85% on the CI runner, so the limit sits between that and the phrase that broke. A
     desktop run measures the tablet's width too, so the narrowest tile is checked wherever the test runs. */
  const phrases = () => page.evaluate(() => { const bad = [];
    const oneLine = (e, text) => { const s = document.createElement('span'); s.style.cssText = 'position:absolute;visibility:hidden;white-space:nowrap;font:' + getComputedStyle(e).font; s.textContent = text; document.body.appendChild(s); const w = s.getBoundingClientRect().width; s.remove(); return w; };
    for (const t of document.querySelectorAll('#gaugesPanel .gg-tile[data-k]')) {
      const d = LAYERS_GAUGES.list.find(x => x.k === t.dataset.k), e = t.querySelector('.gg-why'), was = e.textContent;
      const all = d ? [d.why.short, d.why.flat, d.why.buy, 'No reading today.'] : t.dataset.k === 'events' ? [...LAYERS_GAUGES.events.why, 'No 3-month VIX for this close.']
        : t.dataset.k === 'news' ? [...LAYERS_NEWS.why, LAYERS_NEWS.off, ...Object.values(LAYERS_NEWS.fail), LAYERS_NEWS.failAny, layersNewsWatch(layersDemoWatch(Date.now() - 23 * 3600000), null, Date.now()).why] : [was];
      for (const text of all) {
        e.textContent = text;
        const lines = e.getBoundingClientRect().height / parseFloat(getComputedStyle(e).lineHeight), fill = oneLine(e, text) / (2 * e.clientWidth);
        if (lines > 2.2 || e.scrollWidth > e.clientWidth + 1 || fill > 0.89) bad.push(t.dataset.k + ': "' + text + '" ' + lines.toFixed(1) + ' lines, ' + Math.round(fill * 100) + '% full');
      }
      e.textContent = was;
    }
    return { bad, tiles: document.querySelectorAll('#gaugesPanel .gg-tile[data-k]').length }; });
  const long = await phrases();
  expect(long.tiles, 'every tile is measured').toBe(12);
  expect(long.bad, 'no phrase needs a third line, or comes close to one').toEqual([]);
  if (fit.vw > 1180) {
    const own = page.viewportSize();
    await page.setViewportSize({ width: 810, height: 1080 });
    expect(await phrases().then(p => p.bad), 'nor at a tablet\'s width').toEqual([]);
    await page.setViewportSize(own);
  }

  // 6. A day without Cyclicals still has its big needle: the trend carries the short side alone, and the panel says
  //    which reading is missing (rules v39). A day with no TREND reading draws no big needle and says why; the small
  //    gauges that can be read still are.
  //    First, what Cyclicals counts for: with every close of the month at XLY's low and XLP's high, money is leaving
  //    cyclicals as fast as the reading can say, its label turns red, and it takes 30 points off the big needle.
  const leaving = await page.evaluate(() => {
    const input = buildDemoLayersInput(new Date()), X = input.funds.XLY, P = input.funds.XLP;
    for (let i = X.c.length - 21; i < X.c.length; i++) X.c[i] = X.l[i];
    for (let i = P.c.length - 21; i < P.c.length; i++) P.c[i] = P.h[i];
    ggSetInput(input, 50);
    const t = document.querySelector('.gg-tile[data-k="cyclicals"]'), w = t.querySelector('.gg-w'), part = k => ggData.parts.short.find(p => p.k === k);
    return { chip: w.textContent, cls: w.className, needle: t.dataset.needle, why: t.querySelector('.gg-why').textContent, cyc: part('cyclicals').adds, cross: part('cross').adds, short: ggData.parts.shortV };
  });
  expect([leaving.chip, leaving.cls, leaving.needle, leaving.why]).toEqual(['counts 30%', 'gg-w gg-w--short', '-100', 'Money is leaving cyclicals for staples.']);
  expect([leaving.cyc, leaving.short - leaving.cross], 'its whole lean is 30 points of the short side').toEqual([30, 30]);
  await page.evaluate(() => { const input = buildDemoLayersInput(new Date()); delete input.funds.XLY; ggSetInput(input, 50); });
  await expect(page.locator('#ggBig .gg-needle')).toHaveCount(1);
  await expect(page.locator('.gg-tile[data-k="cyclicals"] .gg-val')).toHaveText('—');
  await expect(page.locator('.gg-tile[data-k="cyclicals"] .gg-w')).toHaveText('counts 0% now');
  await expect(page.locator('#ggSide .gg-says')).toContainText('Cyclicals is not available today: the big needle is read on the others.');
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
  /* (the news watch reads the headlines, not this input: its needle is its own, step 10) */
  await expect(page.locator('#gaugesPanel .gg-tile:not([data-k="news"]) .gg-needle')).toHaveCount(0);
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
  //    Line by line list."), in plain words and without the measured record (the owner, the same evening: "This is too
  //    technical", then "I just need an explanation of what it is, what's the science behind it, and what the numbers
  //    mean, and which sources did you use to obtain which numbers").
  const back = page.locator('#ggDetailBackdrop'), lines = page.locator('#ggDetailBody .gg-dli');
  await expect(back).toBeHidden();
  const cyc = page.locator('.gg-tile[data-k="cyclicals"]');
  await expect(cyc.locator('button.gg-open')).toHaveAttribute('aria-label', 'Cyclicals: show its readings and sources, line by line');
  await cyc.locator('button.gg-open').click();
  await expect(back).toBeVisible();
  await expect(page.locator('#ggDetailTitle')).toHaveText('Cyclicals');
  await expect(page.locator('#ggDetailSub')).toContainText('what this gauge is and how to read it · close of ');
  const wantCyc = await page.evaluate(() => { const input = buildDemoLayersInput(new Date()); return { det: layersGaugeDetail('cyclicals', input, layersScore(input).breadth), about: LAYERS_GAUGE_ABOUT.cyclicals }; });
  expect(await page.locator('#ggDetailBody .gg-dh').allTextContents()).toEqual(['What it is', 'The idea behind it', 'What the numbers mean', 'On the dial', 'Where each number comes from']);
  expect(await lines.locator('.gg-dk').allTextContents().then(t => t.length), 'every line of the rule is drawn').toBe(wantCyc.det.sections.flatMap(x => x.rows).length);
  expect(await lines.locator('.gg-dv').allTextContents(), 'every figure is the rule\'s own').toEqual(wantCyc.det.sections.flatMap(x => x.rows.filter(r => !r.note).map(r => r.v)));
  expect(await lines.count()).toBe(18);
  /* numbered straight through, 1 to 18, across the sections */
  expect(await page.locator('#ggDetailBody .gg-dl').evaluateAll(l => l.map(o => o.start))).toEqual([1, 2, 3, 12, 16]);
  /* the three explanations are sentences on their own, with no figure beside them */
  expect(await page.locator('#ggDetailBody .gg-dli--note').allTextContents()).toEqual([wantCyc.about.what, wantCyc.about.idea, wantCyc.about.read]);
  await expect(page.locator('#ggDetailBody .gg-dli--note .gg-dv')).toHaveCount(0);
  /* then the day's figures with their dates, the last of them the tile's own, and what it means today in the tile's own phrase */
  await expect(lines.nth(3).locator('.gg-dk')).toHaveText(/^XLY close, [A-Z][a-z]{2} \d{1,2}, \d{4}$/);
  await expect(lines.nth(4).locator('.gg-dk')).toHaveText('XLY shares traded over the last month (21 trading days)');
  await expect(lines.nth(4).locator('.gg-dv')).toHaveText(/^\d+\.\d million$/);
  await expect(lines.nth(5).locator('.gg-dk')).toHaveText('XLY money flow over that month (−100 to +100)');
  await expect(lines.nth(9).locator('.gg-dv')).toHaveText(await cyc.locator('.gg-val').textContent());
  await expect(lines.nth(10).locator('.gg-dk')).toHaveText('In plain words');
  await expect(lines.nth(10).locator('.gg-dv')).toHaveText(await cyc.locator('.gg-why').textContent());
  /* the dial: its ends, where today falls, the lean, and what it adds to the big needle */
  await expect(lines.nth(11).locator('.gg-dk')).toHaveText('Far left (S) is −40.0, straight up is 0.0, far right (B) is +40.0');
  await expect(lines.nth(12).locator('.gg-dv')).toHaveText(/^needle at [+−]?\d+$/);
  /* (rules v39: money leaving cyclicals is 30% of the short side; before, the gauge was only shown) */
  await expect(lines.nth(14).locator('.gg-dk')).toHaveText('In the big needle it makes up 30% of the short side, and counts only while it leans short');
  await expect(lines.nth(14).locator('.gg-dv')).toHaveText(/^adds (nothing|\d+\.\d\d) today$/);
  /* each number with its source */
  expect(await page.locator('#ggDetailBody .gg-dsec').nth(4).locator('.gg-dli').evaluateAll(l => l.map(li => [li.querySelector('.gg-dk').textContent, li.querySelector('.gg-dv').textContent]))).toEqual([
    ['XLY and XLP daily high, low, close and volume', 'Yahoo Finance'], ['Each fund\'s money flow and the gap between them', 'Worked out by this dashboard from those prices and volumes'], ['The needle and its lean', 'This dashboard\'s own scale, shown above']]);
  /* no history and none of the measurement's own terms */
  const NO_HISTORY = /\bspells?\b|\bsessions?\b|[Nn]eedle past|any day|ordinary day|\bhalves\b|rose \d+%|since 2010|\d{4} to \d{4}|After days/;
  expect(await page.locator('#ggDetailBody').textContent(), 'no track record in the list').not.toMatch(NO_HISTORY);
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
  await expect(lines.first()).toHaveClass(/gg-dli--note/);
  await expect(lines.first().locator('.gg-dk')).toContainText('The VIX is the market\'s "fear index"');
  await expect(lines.nth(3).locator('.gg-dk')).toContainText('VIX close, ');
  expect(await page.locator('#ggDetailBody').textContent()).not.toMatch(NO_HISTORY);
  await page.keyboard.press('Escape');
  /* the big gauge: its lines add up to the number on its face */
  await page.locator('#ggBig button.gg-open').click();
  await expect(page.locator('#ggDetailTitle')).toHaveText('Buy or short');
  const bigWant = await page.evaluate(() => ({ buy: (Math.round(ggData.parts.buyV * 100) / 100).toFixed(2), short: (Math.round(ggData.parts.shortV * 100) / 100).toFixed(2), read: document.getElementById('ggRead').firstChild.textContent, word: ggData.word }));
  await expect(page.locator('#ggDetailSub')).toContainText('what the big needle is and how it is summed · close of ');
  await expect(page.locator('#ggDetailBody .gg-dli--key .gg-dk').nth(3)).toHaveText('Buy side ' + bigWant.buy + ' minus short side ' + bigWant.short + ', rounded to a whole point');
  await expect(page.locator('#ggDetailBody .gg-dli--key .gg-dv').nth(3)).toHaveText(bigWant.read);
  expect(await page.locator('#ggDetailBody .gg-dli--note').allTextContents(), 'it opens with what it is, the idea and how to read it').toEqual(await page.evaluate(() => [LAYERS_GAUGE_ABOUT.big.what, LAYERS_GAUGE_ABOUT.big.idea, LAYERS_GAUGE_ABOUT.big.read]));
  await expect(lines.nth(3).locator('.gg-dk')).toHaveText('The big needle today');
  await expect(lines.nth(3).locator('.gg-dv'), 'the needle and its word').toHaveText(bigWant.read + ': ' + bigWant.word);
  expect(await page.locator('#ggDetailBody .gg-dh').allTextContents()).toEqual(['What it is', 'The idea behind it', 'What the numbers mean', 'The buy side: fear in the market', 'The short side: the trend and money flow', 'The big needle', 'Shown for you to read, not counted', 'Where each number comes from']);
  expect(await page.locator('#ggDetailBody').textContent(), 'no track record in the big list either').not.toMatch(NO_HISTORY);
  const adds = await page.locator('#ggDetailBody .gg-dsec').nth(3).locator('.gg-dv').allTextContents();
  expect(adds.filter(t => /^adds /.test(t)).length, 'three buy gauges').toBe(3);
  expect(Math.abs(adds.filter(t => /^adds \d/.test(t)).reduce((n, t) => n + Number(t.slice(5)), 0) - Number(bigWant.buy)), 'the buy lines add up').toBeLessThanOrEqual(0.02);
  expect(await page.locator('#ggDetailBody .gg-dsec').nth(4).locator('.gg-dk').allTextContents().then(k => k.slice(0, -1).map(t => t.replace(/ (leans|does not lean).*/, ''))), 'two short gauges: the trend, and Cyclicals (rules v39)').toEqual(['50-day vs 200-day', 'Cyclicals']);
  /* a new close arriving with the list open redraws it */
  await page.evaluate(() => { const input = buildDemoLayersInput(new Date()); delete input.market.vix; ggSetInput(input, 50); });
  await expect(lines.nth(4).locator('.gg-dk')).toHaveText('VIX: no reading today, left out');
  /* ...and the way back is the NEW dial (the redraw replaced every button): Escape returns the focus to it */
  expect(await page.evaluate(() => document.getElementById('ggDetailBackdrop').contains(document.activeElement)), 'the focus stays in the list').toBe(true);
  await page.keyboard.press('Escape');
  await expect(back).toBeHidden();
  expect(await page.evaluate(() => { const a = document.activeElement; return [a.dataset.open, a.isConnected, a === document.querySelector('#ggBig .gg-open')]; })).toEqual(['big', true, true]);
  /* the options tile has no reading to list: a click on it opens nothing */
  await page.locator('.gg-tile--shadow[data-k="options"]').click();
  await expect(back).toBeHidden();
  /* 8b. Every list opens on the gauge itself, drawn large (the owner, 2026-12-27: "When I click, can you also show me the
     gauge in more detail?"): the same needle, the gauge's own values at every step of its scale, its reading in the
     window, and beside it where it stands, its phrase and its one label. No two texts on the face touch.
     Rules v40 (the owner, 2026-12-28: "Put some more info on the gauge itself. Tell me what these numbers mean." and
     "You could just use one word, say greed on one side, and then say fear on the other side. And then the highest
     number, just say max next to that number."): one word stands round the top of each side, the side the needle
     leans to lit; "max" stands beside the dial's highest number and "min" beside its lowest ("So therefore you have to
     put a min."); and one sentence under the dial says what the numbers are. */
  await page.evaluate(() => { ggWatchGood = layersDemoWatch(Date.now()); ggSetInput(buildDemoLayersInput(new Date()), 50); });
  const figWant = await page.evaluate(() => { const input = buildDemoLayersInput(new Date()), br = 50;
    return ['big', ...LAYERS_GAUGES.list.map(g => g.k), 'events', 'news'].map(k => { const d = k === 'news' ? layersNewsDetail(ggWatchModel()) : layersGaugeDetail(k, input, br); return [k, d.dial]; }); });
  expect(figWant.map(f => f[0])).toEqual(['big', 'vix', 'breadth', 'fearGreed', 'stoch', 'spx200', 'cross', 'year', 'junk', 'cyclicals', 'events', 'news']);
  for (const [k, dl] of figWant) {
    await page.evaluate(k => openGaugeDetail(k), k);
    await expect(back).toBeVisible();
    const fig = await page.evaluate(() => { const f = document.querySelector('#ggDetailBody > .gg-dfig'), svg = f && f.querySelector('svg.gg-fan'); if (!svg) return null;
      const box = e => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; }, hit = (a, b) => a[0] < b[2] - 0.5 && b[0] < a[2] - 0.5 && a[1] < b[3] - 0.5 && b[1] < a[3] - 0.5;
      const marks = [...svg.querySelectorAll('.gg-t--mark')], win = svg.querySelector('.gg-win'), ends = [...svg.querySelectorAll('.gg-t--s, .gg-t--b, .gg-max')], needle = svg.querySelector('.gg-needle'), face = box(svg.querySelector('.gg-face'));
      const on = [...marks, ...ends, ...(win ? [win] : [])].map(e => [e.textContent || 'window', box(e)]), touch = [];
      for (let i = 0; i < on.length; i++) for (let j = i + 1; j < on.length; j++) if (hit(on[i][1], on[j][1])) touch.push(on[i][0] + ' / ' + on[j][0]);
      const s = box(svg), p = box(document.getElementById('ggDetailPanel')), ids = [...document.querySelectorAll('[id]')].map(e => e.id);
      return { first: f === document.getElementById('ggDetailBody').firstElementChild, k: f.dataset.k, needle: f.dataset.needle, marks: marks.map(m => m.textContent), read: svg.querySelector('text.gg-val').textContent, touch,
        turn: needle ? needle.getAttribute('transform') : null, ticks: svg.querySelectorAll('.gg-tick').length, role: svg.getAttribute('role'), label: svg.getAttribute('aria-label'),
        word: f.querySelector('.gg-dfig-side .gg-chip').textContent, why: (f.querySelector('.gg-dfig-why') || {}).textContent || null, counts: (f.querySelector('.gg-dfig-side .gg-w') || {}).textContent || null, tone: (f.querySelector('.gg-dfig-side .gg-w') || {}).className || null, countsWhy: (f.querySelector('.gg-dfig-counts') || {}).textContent || null,
        say: [...svg.querySelectorAll('text.gg-say')].map(t => { const b = box(t); return { text: t.textContent, at: Number(t.dataset.at), on: t.classList.contains('is-on'), weight: Number(getComputedStyle(t).fontWeight), tone: (t.getAttribute('class').match(/gg-say--(\w+)/) || [])[1], len: t.getComputedTextLength(), in: b[0] >= s[0] - 0.5 && b[2] <= s[2] + 0.5 && b[1] >= s[1] - 0.5 && b[2] > b[0], side: (b[0] + b[2]) / 2 < (s[0] + s[2]) / 2 ? 'left' : 'right' }; }),
        max: [...svg.querySelectorAll('text.gg-max')].map(t => { const b = box(t), m = marks.map(box).sort((x, y) => Math.abs((x[1] + x[3]) / 2 - (b[1] + b[3]) / 2) + Math.abs((x[0] + x[2]) / 2 - (b[0] + b[2]) / 2) - Math.abs((y[1] + y[3]) / 2 - (b[1] + b[3]) / 2) - Math.abs((y[0] + y[2]) / 2 - (b[0] + b[2]) / 2))[0];
          return { text: t.textContent, tone: (t.getAttribute('class').match(/gg-max--(\w+)/) || [])[1], in: b[0] >= face[0] && b[2] <= face[2] && b[1] >= face[1] && b[3] <= face[3], by: marks.find(e => box(e)[0] === m[0] && box(e)[1] === m[1]).textContent, gap: Math.round(Math.max(m[0] - b[2], b[0] - m[2])), level: Math.abs((m[1] + m[3]) / 2 - (b[1] + b[3]) / 2) < 3 }; }),
        note: (f.querySelector('.gg-dfig-note') || {}).textContent || null, noteIn: (n => !n || (box(n)[0] >= p[0] && box(n)[2] <= p[2] + 0.5 && n.scrollWidth <= n.clientWidth + 1))(f.querySelector('.gg-dfig-note')),
        width: Math.round(s[2] - s[0]), inside: s[0] >= p[0] && s[2] <= p[2] + 0.5, dup: ids.filter((x, i) => ids.indexOf(x) !== i),
        winIn: !win || (box(win)[0] >= s[0] && box(win)[2] <= s[2] && box(svg.querySelector('text.gg-val'))[0] >= box(win)[0] - 0.5 && box(svg.querySelector('text.gg-val'))[2] <= box(win)[2] + 0.5) }; });
    expect(fig, k + ': the list opens on the gauge').not.toBeNull();
    expect([fig.first, fig.k, fig.needle, fig.read, fig.word, fig.why, fig.counts, fig.tone, fig.countsWhy], k).toEqual([true, k, dl.v == null ? '' : String(dl.v), dl.text, dl.word, dl.why, dl.counts ? dl.counts.text : null, dl.counts ? 'gg-w gg-w--' + dl.counts.tone : null, dl.counts ? dl.counts.why : null]);
    expect(fig.marks, k + ': the scale carries its own values, from S to B').toEqual((dl.marks || []).slice().sort((a, b) => a[0] - b[0]).map(m => m[1]));
    expect(fig.touch, k + ': no two texts on the face touch').toEqual([]);
    /* one word round the top of each side: the rules' own, in capitals, each over its own half and inside the drawing,
       in its side's shade; lit only on the side the needle leans to (past the neutral band) */
    expect(fig.say.map(w => [w.at, w.text, w.side, w.tone]), k + ': its words').toEqual(dl.say.words.map(w => [w[0], w[1].toUpperCase(), w[0] < 0 ? 'left' : 'right', w[0] < 0 ? 'short' : 'buy']));
    expect(fig.say.filter(w => !w.in || w.len < 20).map(w => w.text), k + ': every word drawn, inside the drawing').toEqual([]);
    expect(fig.say.filter(w => w.weight !== (w.on ? 600 : 500)).map(w => w.text), k + ': the lit word is drawn heavier in a face the page loads (600 over 500)').toEqual([]);
    expect(fig.say.filter(w => w.on).map(w => w.at), k + ': the side the needle leans to is lit, and only it').toEqual(dl.say.words.map(w => w[0]).filter(a => dl.v != null && (a < 0 ? dl.v < -20 : dl.v > 20)));
    /* "max" beside the dial's highest number and "min" beside its lowest (his words), each level with its number,
       close to it, on the face, in its side's shade; none on a dial without end numbers */
    const endMarks = (dl.marks || []).filter(m => (dl.say.max != null && m[0] === dl.say.max) || (dl.say.min != null && m[0] === dl.say.min)).sort((a, b) => a[0] - b[0]);
    expect(endMarks.length, k + ': one highest and one lowest number, or the highest alone, or none').toBe((dl.say.max == null ? 0 : 1) + (dl.say.min == null ? 0 : 1));
    expect(fig.max.map(m => [m.text, m.by, m.tone, m.in, m.level]), k + ': max beside its highest number, min beside its lowest').toEqual(endMarks.map(m => [m[0] === dl.say.max ? 'MAX' : 'MIN', m[1], m[0] < 0 ? 'short' : 'buy', true, true]));
    for (const m of fig.max) { expect(m.gap, k + ': max stands next to ' + m.by).toBeGreaterThanOrEqual(2); expect(m.gap, k).toBeLessThanOrEqual(12); }
    expect([fig.note, fig.noteIn], k + ': one sentence under the dial says what the numbers are').toEqual([dl.say.note, true]);
    expect([fig.inside, fig.winIn, fig.dup, fig.role], k + ': inside the list, the reading inside its window, no id used twice').toEqual([true, true, [], 'img']);
    expect(fig.width, k + ': drawn large').toBeGreaterThanOrEqual(Math.min(400, page.viewportSize().width - 110));
    expect(fig.ticks, 'a tick every 5 points').toBe(41);
    expect(fig.label, k).toContain(dl.text);
    if (dl.v != null) expect(angle(fig.turn), k + ': the same needle').toBeCloseTo(dl.v / 2, 1);
    await page.keyboard.press('Escape');
    await expect(back).toBeHidden();
  }
  const cap = figWant.find(f => f[0] === 'events')[1], vixDial = figWant.find(f => f[0] === 'vix')[1];
  expect([cap.counts.text, figWant.find(f => f[0] === 'news')[1].counts.text, figWant[0][1].counts]).toEqual(['counts 0% now', 'counts 0%', null]);
  expect(vixDial.counts.text, 'the list carries the tile\'s own label').toBe(chip(want.list.find(g => g.k === 'vix')));
  expect(vixDial.marks.map(m => m[1]), 'idle zeros are dropped on the face').toEqual(['10', '12', '14', '16', '18', '20', '25', '30', '40']);
  expect(figWant.find(f => f[0] === 'fearGreed')[1].say.words.map(w => w[1]), 'Fear & Greed: the owner\'s two words').toEqual(['Greed', 'Fear']);
  expect((fg => [fg.say.max, fg.marks.find(m => m[0] === fg.say.max)[1], fg.say.min, fg.marks.find(m => m[0] === fg.say.min)[1]])(figWant.find(f => f[0] === 'fearGreed')[1]), 'Fear & Greed: max beside 95 at the greed end, min beside 5 at the fear end').toEqual([-100, '95', 100, '5']);
  expect((ev => [ev.say.max, ev.say.min])(figWant.find(f => f[0] === 'events')[1]), 'the event alarm: max at 1.20, no min (its lowest number is not an end)').toEqual([-100, null]);
  expect([figWant[0][1].say.words.map(w => w[1]), figWant[0][1].say.max, figWant.find(f => f[0] === 'events')[1].say.words.map(w => w[1])], 'the big gauge names its two ends and has no end number; the alarm names its one side').toEqual([['Short', 'Buy'], null, ['Alarm']]);
  await expect(page.locator('#gaugesPanel .gg-legend .gg-note')).toContainText('Click a gauge for its readings and sources, line by line.');

  // 9. The event alarm (the owner, 2026-12-27: "the fear is actually real ... Can you incorporate that as a major gauge?"):
  //    its own dial, which runs from calm to alarm and never leans buy, leads the second row beside the news watch
  //    (step 10). While it says Alarm the big needle is held at the top of Lean buy, and the panel says so.
  const evTile = page.locator('.gg-tile[data-k="events"]'), newsTile = page.locator('.gg-tile[data-k="news"]');
  const calm = await page.evaluate(() => { const input = buildDemoLayersInput(new Date()); ggSetInput(input, 50); return { ev: ggData.events, held: ggData.held, why: LAYERS_GAUGES.events.why }; });
  expect([calm.ev.text, calm.ev.word, calm.held]).toEqual(['0.89', 'Calm', false]);
  expect(await evTile.evaluate(t => [t.querySelector('.gg-name').textContent, t.querySelector('.gg-why').textContent, t.querySelector('.gg-val').textContent, t.querySelector('.gg-w').textContent, t.querySelector('.gg-unit').textContent, t.dataset.level, t.dataset.needle,
    [...t.querySelectorAll('.gg-band')].map(b => b.getAttribute('class').replace('gg-band ', '')).join(), [...t.querySelectorAll('svg text')].map(x => x.textContent).join('|')]))
    .toEqual(['Event alarm', calm.why[0], '0.89', 'counts 0% now', 'VIX vs its 3-month', '0', '0', 'gg-z0,gg-z1,gg-z2,gg-zc,gg-zn,gg-zn,gg-zn', '!|0.89']);
  /* the owner, 2026-12-28, of this dial and the news watch's: "Why is the green not painted?" The middle, where the
     needle rests while nothing is wrong, is green ("no trouble"); the right half, which it never reaches, stays bare */
  expect(await evTile.evaluate(t => [getComputedStyle(t.querySelector('.gg-zc')).stroke, getComputedStyle(t.querySelector('.gg-zn')).stroke, getComputedStyle(t.querySelector('.gg-z0')).stroke]), 'calm is green, the unreached half is bare, alarm is red')
    .toEqual(['rgb(76, 201, 126)', 'rgb(58, 61, 68)', 'rgb(217, 43, 43)']);
  await expect(page.locator('#ggHeld')).toHaveCount(0);
  await expect(page.locator('#ggSide .gg-alarm')).toHaveCount(0);
  await expect(page.locator('#gaugesPanel .gg-legend .gg-note')).toContainText('The news watch warns only and moves no needle; on it and on the event alarm, green in the middle means no trouble, not a buy.');
  /* a panic with the alarm on: fear alone would read Strong buy; the needle stands at +47 and says who holds it */
  const panic = (vix, far, fg, br) => page.evaluate(([vix, far, fg, br]) => { const input = buildDemoLayersInput(new Date()), m = input.market;
    m.vix.c[m.vix.c.length - 1] = vix; if (far == null) delete m.vix3m; else m.vix3m.c[m.vix3m.c.length - 1] = far;
    input.fearGreed.push({ d: input.asOf, v: fg }); ggSetInput(input, br);
    return { sum: ggData.sum, sumWord: ggData.sumWord, big: ggData.big, word: ggData.word, held: ggData.held, text: ggData.events.text, why: LAYERS_GAUGES.events.why, rec: LAYERS_GAUGES_RECORD.events }; }, [vix, far, fg, br]);
  const hot = await panic(45, 36, 5, 5);
  expect([hot.held, hot.big, hot.word, hot.text, hot.sum > 47]).toEqual([true, 47, 'Lean buy', '1.25', true]);
  await expect(page.locator('#ggRead')).toHaveText('+47 of 100');
  await expect(page.locator('#ggWord')).toHaveText('Lean buy');
  await expect(page.locator('#ggHeld')).toHaveText('Held by the event alarm');
  expect(angle(await page.locator('#ggBig .gg-needle').getAttribute('transform')), 'the big needle is drawn where it is held').toBeCloseTo(23.5, 1);
  expect(await evTile.evaluate(t => [t.querySelector('.gg-why').textContent, t.querySelector('.gg-val').textContent, t.querySelector('.gg-w').textContent, t.querySelector('.gg-w').className, t.dataset.level, t.dataset.needle]))
    .toEqual([hot.why[2], '1.25', 'counts as a cap', 'gg-w gg-w--cap', '2', '-100']);
  await expect(page.locator('#ggSide .gg-sum')).toContainText('held at +47 by the event alarm');
  await expect(page.locator('#ggSide .gg-alarm')).toHaveText('Held at Lean buy. Fear alone would read +' + hot.sum + ' (' + hot.sumWord + '), but the event alarm is on: the VIX is 1.25 times its 3-month version, so the market is pricing trouble now. On buy days like this since 2006 the S&P 500 fell 10% or more within a month '
    + hot.rec.buyOn.fell10 + '% of the time, against ' + hot.rec.buyOff.fell10 + '% with the alarm off.');
  expect(await fitOf().then(f => [f.page, f.out, f.wide, f.cut]), 'nothing is cut off while it holds').toEqual([true, 0, 0, 0]);
  expect(await fitOf().then(f => f.h), 'still compact while it holds').toBeLessThanOrEqual(await page.evaluate(() => innerWidth >= 1180 ? 630 : innerWidth >= 640 ? 1150 : 2040));   /* measured 581, 1,078 and 1,922 with the bigger dials */
  /* its own list: the same plain parts, the two closes, and what it is doing to the big needle */
  await evTile.locator('button.gg-open').click();
  await expect(page.locator('#ggDetailTitle')).toHaveText('Event alarm');
  expect(await page.locator('#ggDetailBody .gg-dh').allTextContents()).toEqual(['What it is', 'The idea behind it', 'What the numbers mean', 'On the dial', 'The news watch', 'Where each number comes from']);
  await expect(page.locator('#ggDetailBody .gg-dli--key .gg-dv')).toHaveText('1.25');
  await expect(page.locator('#ggDetailBody .gg-dsec').nth(3).locator('.gg-dv').last()).toHaveText('holding: +' + hot.sum + ' shown as +47');
  await expect(page.locator('#ggDetailBody .gg-dsec').nth(4)).toContainText('The News watch beside it reads world, US and sector headlines');
  expect(await page.locator('#ggDetailBody').textContent()).not.toMatch(NO_HISTORY);
  await page.keyboard.press('Escape');
  await page.locator('#ggBig button.gg-open').click();
  await expect(page.locator('#ggDetailBody')).toContainText('The event alarm is on (the VIX is 1.25 times its 3-month version), so the needle is held at the top of Lean buy');
  await page.keyboard.press('Escape');
  await expect(back).toBeHidden();
  /* the alarm on with nothing to hold: it says so and the needle is the sum */
  const mild = await panic(30, 25, 50, 55);
  expect([mild.held, mild.big === mild.sum, mild.text]).toEqual([false, true, '1.20']);
  await expect(page.locator('#ggHeld')).toHaveCount(0);
  await expect(evTile.locator('.gg-w'), 'the alarm is on but holds nothing, so it counts nothing now').toHaveText('counts 0% now');
  await expect(page.locator('#ggSide .gg-alarm')).toContainText('The event alarm is on. The VIX is 1.20 times its 3-month version');
  await expect(page.locator('#ggSide .gg-alarm')).toContainText(mild.rec.on.fell10 + '% of the time, against ' + mild.rec.off.fell10 + '% with the alarm off.');
  /* no 3-month VIX for the close: no reading, nothing held, and the demo asks the network for nothing */
  const blind = await panic(45, null, 5, 5);
  expect([blind.held, blind.big === blind.sum, blind.text]).toEqual([false, true, '—']);
  expect(await evTile.evaluate(t => [t.querySelector('.gg-why').textContent, t.querySelector('.gg-val').textContent, t.querySelector('.gg-w').textContent, t.querySelectorAll('.gg-needle').length]))
    .toEqual(['No 3-month VIX for this close.', '—', 'counts 0% now', 0]);

  // 10. The news watch (the owner, 2026-12-27: "look to the news and anticipate something that might be happening ... Not
  //     like something that you think is likely to happen, but that's imminent"; "I have a global, national, sector ...
  //     so I can see anything before I pull the trigger on any trade"): a tile with a three-position dial, an alert line
  //     across the top of the panel, and a list at his three levels, each event with the headline it came from. It
  //     warns only: no needle of the gauges moves with it. The demo's list is made up and says so.
  const alertBar = page.locator('#ggAlert'), tileOf = () => newsTile.evaluate(t => [t.querySelector('.gg-why').textContent, t.querySelector('.gg-val').textContent, t.querySelector('.gg-w').textContent, t.querySelector('.gg-unit').textContent,
    t.dataset.state, t.dataset.level, t.dataset.needle, t.querySelectorAll('.gg-needle').length, t.querySelectorAll('button.gg-open').length]);
  const N = await page.evaluate(() => { ggWatchGood = layersDemoWatch(Date.now()); ggWatchFail = null; ggSetInput(buildDemoLayersInput(new Date()), 50); return { why: LAYERS_NEWS.why, off: LAYERS_NEWS.off, fail: LAYERS_NEWS.fail, big: ggData.big, live: DESK_WATCH_LIVE }; });
  await expect(newsTile.locator('.gg-name')).toHaveText('News watch');
  expect(await tileOf()).toEqual([N.why[2], '4', 'counts 0%', 'World 1 · US 2 · Sector 1', 'ok', '2', '-100', 1, 1]);
  expect(await newsTile.evaluate(t => [...t.querySelectorAll('svg text')].map(x => x.textContent).join('|')), 'a one-sided dial: it never leans buy').toBe('!|4');
  expect(await newsTile.evaluate(t => [...t.querySelectorAll('.gg-band')].map(b => b.getAttribute('class').replace('gg-band ', '')).join()), 'red on the left, green over the middle (no trouble), the right half bare')
    .toBe('gg-z0,gg-z1,gg-z2,gg-zc,gg-zn,gg-zn,gg-zn');
  await expect(alertBar).toBeVisible();
  /* the line is a ticker (the owner, 2026-12-28: "I'd like this to be turned into a scroll. Scroll slowly so I can read
     all of the news. You don't have to say plus, whatever, at the right side."): EVERY event of the reading is on it,
     in the list's order, and nothing is counted off at the right */
  expect(await alertBar.evaluate(b => [b.dataset.level, b.querySelector('.gg-w').textContent, [...b.querySelectorAll('.gg-alert-run:not([aria-hidden]) .gg-alert-it')].map(i => i.textContent), b.querySelectorAll('.gg-alert-more').length, b.textContent.includes('more'),
    b.querySelectorAll('.gg-alert-run:not([aria-hidden]) .gg-alert-it--threat').length, ggWatchGood.alerts.length, b.compareDocumentPosition(document.querySelector('#gaugesPanel .gg-main')) & Node.DOCUMENT_POSITION_FOLLOWING ? 'above the gauges' : 'below']))
    .toEqual(['2', 'Threat', [expect.stringMatching(/^Under way now Demo: strikes reported near a major oil shipping lane$/), expect.stringMatching(/ Demo: central bank rate decision due$/), expect.stringMatching(/ Demo: ruling due on a drug-pricing rule$/), expect.stringMatching(/ Demo: /)], 0, false, 1, 4, 'above the gauges']);
  await page.evaluate(() => { ggWatchGood = layersDemoWatch(Date.now()); renderGauges(); });
  expect(await fitOf().then(f => [f.page, f.out, f.wide, f.cut]), 'nothing is cut off with the alert line up').toEqual([true, 0, 0, 0]);
  /* the News watch DIAL opens its write-up: the plain parts, then World, United States and Sectors, then the sources
     (the line above the gauges opens the news itself as a list: S96) */
  await newsTile.locator('button.gg-open').click();
  await expect(back).toBeVisible();
  await expect(page.locator('#ggDetailTitle')).toHaveText('News watch');
  expect(await page.locator('#ggDetailBody .gg-dh').allTextContents()).toEqual(['What it is', 'The idea behind it', 'What the numbers mean', 'World', 'United States', 'Sectors', 'Where each thing comes from']);
  await expect(page.locator('#ggDetailBody .gg-dli--key .gg-dv')).toHaveText('4');
  expect(await page.locator('#ggDetailBody .gg-dli--event').evaluateAll(ls => ls.map(l => [l.querySelector('.gg-dk').textContent, l.querySelector('.gg-dfrom .gg-w').textContent, l.classList.contains('gg-dli--threat'), l.querySelector('.gg-dhead').tagName, /^Demo headline: /.test(l.querySelector('.gg-dhead').textContent), /^Demo .+ wire, \d+ h ago$/.test(l.querySelector('.gg-dby').textContent)])))
    .toEqual([['Demo: strikes reported near a major oil shipping lane', 'Threat', true, 'SPAN', true, true], ['Demo: central bank rate decision due', 'Scheduled', false, 'SPAN', true, true], ['Demo: monthly jobs report due', 'Scheduled', false, 'SPAN', true, true], ['Demo: ruling due on a drug-pricing rule', 'Scheduled', false, 'SPAN', true, true]]);
  await expect(page.locator('#ggDetailBody .gg-dli--event .gg-dv').first()).toHaveText('Under way now');
  await expect(page.locator('#ggDetailBody .gg-dsector')).toHaveText('Health Care');
  await expect(page.locator('#ggDetailBody .gg-dsec').last()).toContainText('An AI model (Claude) reading those headlines. It can miss an event or misjudge one');
  expect(await page.evaluate(() => { const p = document.getElementById('ggDetailPanel').getBoundingClientRect(); return [...document.querySelectorAll('#ggDetailPanel *')].filter(e => { const r = e.getBoundingClientRect(); return r.width && (r.right > p.right + 0.5 || r.left < p.left - 0.5); }).length; }), 'the list fits its dialog').toBe(0);
  /* a real list's headline is a link out, only when its address is https; the page writes it as text, never as markup */
  await page.evaluate(() => { const a = ggWatchGood.alerts; a[0].url = 'https://example.com/story?a=1'; a[0].h = '<img src=x onerror=alert(1)> Strikes'; a[1].url = 'javascript:alert(1)'; a[2].url = 'http://example.com/plain'; ggTakeWatch({ ok: true, watch: ggWatchGood }); });
  await expect(page.locator('#ggDetailTitle'), 'a new list arrived with the dialog open: it stays open').toHaveText('News watch');
  expect(await page.locator('#ggDetailBody .gg-dli--event .gg-dhead').evaluateAll(hs => hs.map(h => [h.tagName, h.getAttribute('href'), h.getAttribute('target'), h.getAttribute('rel')])))
    .toEqual([['A', 'https://example.com/story?a=1', '_blank', 'noopener noreferrer'], ['SPAN', null, null, null], ['SPAN', null, null, null], ['SPAN', null, null, null]]);
  expect(await page.evaluate(() => [document.querySelectorAll('#ggDetailBody img').length, document.querySelector('#ggDetailBody a.gg-dhead').textContent])).toEqual([0, '<img src=x onerror=alert(1)> Strikes']);
  await page.keyboard.press('Escape');
  await expect(back).toBeHidden();
  /* the line opens another thing, the news as a list (S96) */
  await alertBar.locator('button.gg-alert-btn').click();
  await expect(page.locator('#ggDetailTitle')).toHaveText('News');
  await page.locator('#ggDetailClose').click();
  await expect(back).toBeHidden();
  /* a new list also redraws every OTHER dial: a list of another gauge that is open stays open and still returns the focus to its (new) button */
  await page.locator('#gaugesPanel .gg-tile[data-k="vix"] button.gg-open').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#ggDetailTitle')).toHaveText('VIX');
  await page.evaluate(() => ggTakeWatch({ ok: true, watch: ggWatchGood }));
  await expect(page.locator('#ggDetailTitle'), 'the VIX list is still the one open').toHaveText('VIX');
  await page.keyboard.press('Escape');
  await expect(back).toBeHidden();
  expect(await page.evaluate(() => { const e = document.activeElement; return [e.dataset.open, e.isConnected, e === document.querySelector('#gaugesPanel .gg-tile[data-k="vix"] .gg-open')]; }), 'the focus returns to the VIX dial drawn by the update').toEqual(['vix', true, true]);
  /* scheduled events only: halfway, and the line says Events ahead; nothing listed: Quiet, straight up, and the line
     carries today's headlines alone (S93), or nothing at all when the News panel has none */
  await page.evaluate(() => { ggWatchGood.alerts = ggWatchGood.alerts.filter(a => !a.threat); renderGauges(); });
  expect(await tileOf()).toEqual([N.why[1], '3', 'counts 0%', 'World 0 · US 2 · Sector 1', 'ok', '1', '-50', 1, 1]);
  expect(await alertBar.evaluate(b => [b.hidden, b.dataset.level, b.querySelector('.gg-w').textContent, b.querySelectorAll('.gg-alert-run:not([aria-hidden]) .gg-alert-it').length, b.querySelectorAll('.gg-alert-more').length])).toEqual([false, '1', 'Events ahead', 3, 0]);
  await page.evaluate(() => { ggWatchGood.alerts = []; renderGauges(); });
  expect(await tileOf()).toEqual([N.why[0], '0', 'counts 0%', 'World 0 · US 0 · Sector 0', 'ok', '0', '0', 1, 1]);
  expect(await alertBar.evaluate(b => [b.hidden, b.dataset.level, b.querySelector('.gg-w').textContent, b.querySelectorAll('.gg-alert-run:not([aria-hidden]) .gg-alert-it').length, b.querySelectorAll('.gg-alert-run:not([aria-hidden]) .gg-alert-hl').length]), 'quiet: headlines only, and the label claims nothing about threats').toEqual([false, '0', 'Headlines', 0, 6]);
  const newsRows = await page.evaluate(() => { const keep = DESK.data.news; DESK.data.news = []; renderGauges(); return keep.length; });
  await expect(alertBar, 'nothing listed and no headline: no line').toBeHidden();
  expect(newsRows).toBeGreaterThan(5);
  await page.evaluate(() => { DESK.data.news = buildDemoData().news; renderGauges(); });
  /* an old list never reads as today's: past two hours it loses its needle and keeps its list, and the line says so
     instead of going blank, which would read as "no threats" */
  const barOf = () => alertBar.evaluate(b => [b.hidden, b.dataset.state, b.dataset.level, [...b.querySelectorAll('.gg-alert-btn > *')].map(x => x.textContent)]);
  await page.evaluate(() => { ggWatchGood = layersDemoWatch(Date.now() - 3 * 3600000); renderGauges(); });
  expect(await tileOf().then(t => t.slice(1))).toEqual(['4', 'counts 0%', 'World 1 · US 2 · Sector 1', 'stale', '', '', 0, 1]);
  await expect(newsTile.locator('.gg-why')).toHaveText('Last read 3 h ago: too old to count.');
  expect(await barOf()).toEqual([false, 'none', '', ['News watch', 'The news was last read 3 h ago: too old to count. This is not an all-clear.', 'see why']]);
  /* the server's other answers: a reading that failed keeps the last list and says why in it; the function before the
     watch (no `watch` in its answer) and a failed call leave a dash and the reason, never a made-up reading */
  await page.evaluate(() => { ggWatchGood = layersDemoWatch(Date.now()); ggTakeWatch({ ok: true, watch: { state: 'limit', at: new Date().toISOString() } }); });
  expect(await tileOf().then(t => [t[1], t[2], t[4]])).toEqual(['4', 'counts 0%', 'ok']);
  await newsTile.locator('button.gg-open').click();
  await expect(page.locator('#ggDetailBody .gg-dsec').nth(2)).toContainText(N.fail.limit + ' The list below is the last one read, at ');
  await page.keyboard.press('Escape');
  await page.evaluate(() => { ggWatchGood = null; ggTakeWatch({ ok: true, groups: [] }); });
  expect(await tileOf()).toEqual([N.fail.old, '—', 'counts 0%', 'world, US and sectors', 'old', '', '', 0, 1]);
  expect(await barOf(), 'no list and no reading: the line says why, and that it is no all-clear').toEqual([false, 'none', '', ['News watch', N.fail.old + ' This is not an all-clear.', 'see why']]);
  await page.evaluate(() => ggTakeWatch(null));
  expect(await tileOf().then(t => [t[0], t[1], t[4]])).toEqual(['The last reading of the news failed.', '—', 'error']);
  expect(await barOf()).toEqual([false, 'none', '', ['News watch', 'The last reading of the news failed. This is not an all-clear.', 'see why']]);
  await alertBar.locator('button').click();
  await expect(page.locator('#ggDetailTitle'), 'the line opens the news list, which says what failed').toHaveText('News watch');
  await page.keyboard.press('Escape');
  await expect(back).toBeHidden();
  /* not connected (the live page with the switch off, or before any answer): named, no needle, no line, and it opens nothing */
  await page.evaluate(() => { ggWatchGood = null; ggWatchFail = null; renderGauges(); });
  expect(await tileOf()).toEqual([N.off, 'off', 'counts 0%', 'no feed yet', 'off', '', '', 0, 0]);
  await expect(alertBar).toBeHidden();
  await newsTile.click();
  await expect(back).toBeHidden();
  /* through all of it the gauges' own needle never moved, and the demo asked the server for nothing */
  expect(await page.evaluate(() => ggData.big)).toBe(N.big);
  const asked = [];
  page.on('request', q => { if (/desk-news/.test(q.url())) asked.push(q.url()); });
  await page.evaluate(() => ggSetInput(buildDemoLayersInput(new Date()), 50));
  expect([N.live, asked.length], 'the watch\'s switch is on (since the deploy of 2026-12-28), and the demo still never asks').toEqual([true, 0]);

  /* 11. With the switch on (as config.js ships it since the deploy of 2026-12-28) the page asks once at the
     start, and each answer sets ONE timer for the next request, counted from the reading's own time. A fixed half-hour
     timer would land seconds before the server's kept reading runs out, so the list would be an hour old before it
     is replaced. The server is a stand-in here and the timer is caught, never waited for. */
  const on = await page.context().newPage();
  let shut = false;
  on.on('pageerror', e => errs.push(String(e)));
  await on.route(/\/scripts\/config\.js/, async r => {
    try {
      const res = await r.fetch(), shipped = await res.text();
      expect(shipped, 'the watch\'s switch is in config.js, on as shipped').toContain('const DESK_WATCH_LIVE = true;');
      await r.fulfill({ response: res, body: shipped });
    } catch (e) { if (!shut) throw e; }
  });
  await gotoDemo(on, '#ggBig svg', 20000);
  const paced = await on.evaluate(async () => {
    const waits = [], calls = [], real = window.setTimeout;
    window.setTimeout = (fn, ms, ...rest) => (fn === ggLoadWatch ? (waits.push(ms), 0) : real(fn, ms, ...rest));
    const at = new Date(Date.now() - 20 * 60000).toISOString();   /* a reading the server made 20 minutes ago */
    window.deskFeed = async (name, params) => { calls.push(name + ':' + (params && params.action)); return { ok: true, watch: { ...layersDemoWatch(Date.now()), at } }; };
    ggWatchGood = null;
    ggStartWatch(); ggStartWatch();
    await new Promise(r => real(r, 60));
    ggStartWatch();   /* every new close starts the panel again: the watch is started once */
    await new Promise(r => real(r, 60));
    const first = { calls: calls.length, waits: waits.slice(), state: document.querySelector('#gaugesPanel .gg-tile[data-k="news"]').dataset.state };
    await ggLoadWatch();   /* the timer fires; the stand-in still holds the same reading */
    window.setTimeout = real;
    return { live: DESK_WATCH_LIVE, first, calls, waits };
  });
  expect([paced.live, paced.first.calls, paced.first.waits.length, paced.first.state], 'one request at the start, one timer, and the list is on the tile').toEqual([true, 1, 1, 'ok']);
  expect(paced.first.waits[0], 'the next request waits for THAT reading\'s 30 minutes plus a minute: 11 minutes, not 30').toBeGreaterThan(11 * 60000 - 5000);
  expect(paced.first.waits[0]).toBeLessThanOrEqual(11 * 60000);
  expect([paced.calls, paced.waits.length, paced.waits[1]], 'the same reading again (the clocks disagree): the full span, one timer still').toEqual([['desk-news:watch', 'desk-news:watch'], 2, 31 * 60000]);

  /* 12. The line above the gauges never goes blank for want of a reading (the owner, 2026-12-28: "Why did my threats
     panel disappear?": a reload waited 7 seconds for a fresh reading and the page showed nothing meanwhile). While a
     reading is under way with no list in hand the line and the tile say so; the last good list is kept in the browser,
     so a reload shows it at once; an OLDER reading from another server instance never replaces a newer one. */
  const kept = await on.evaluate(async () => {
    const real = window.setTimeout, KEY = 'desk_gg_watch_v1', out = {};
    window.setTimeout = (fn, ms, ...rest) => (fn === ggLoadWatch ? 0 : real(fn, ms, ...rest));
    const bar = () => { const b = document.getElementById('ggAlert'); return [b.hidden, b.dataset.state, b.dataset.level, [...b.querySelectorAll('.gg-alert-btn > *')].map(x => x.textContent).slice(0, 2).join(' | ').slice(0, 120)]; };
    const tile = () => { const t = document.querySelector('#gaugesPanel .gg-tile[data-k="news"]'); return [t.dataset.state, t.querySelector('.gg-why').textContent, t.querySelector('.gg-val').textContent]; };
    let answer = null;
    window.deskFeed = () => new Promise(r => { answer = r; });
    const load = () => { ggWatchGood = null; ggWatchFail = null; ggWatchOn = false; ggStartWatch(); renderGauges(); };   /* what a page load does */
    const reply = async w => { const a = answer; answer = null; a(w); await new Promise(r => real(r, 30)); };
    const list = (ago, alerts) => { const w = layersDemoWatch(Date.now() - ago); return { ok: true, watch: alerts ? { ...w, alerts } : w }; };
    /* a first visit: nothing kept, the reading is under way */
    localStorage.removeItem(KEY); load();
    out.wait = [bar(), tile(), answer != null];
    await reply(list(0));
    out.first = [bar().slice(0, 3), tile()[0], JSON.parse(localStorage.getItem(KEY)).watch.alerts.length];
    /* a reload: the kept list is on the line at once, with the new reading still under way */
    load();
    out.reload = [bar().slice(0, 3), tile()[0], answer != null];
    /* the answer is a reading ten minutes OLDER (another server instance) with nothing in it: the newer list stays */
    await reply(list(10 * 60000, []));
    out.older = [bar().slice(0, 3), tile()[2]];
    /* a newer reading with no event: now the line goes, and that is an all-clear the tile states ("Quiet") */
    ggWatchOn = false; ggStartWatch();
    await reply({ ok: true, watch: { ...layersDemoWatch(Date.now()), at: new Date(Date.now() + 1000).toISOString(), alerts: [] } });
    out.quiet = [bar().slice(0, 3), tile()];
    /* a kept list too old to count is not shown: the page says it is reading */
    localStorage.setItem(KEY, JSON.stringify({ v: 1, watch: layersDemoWatch(Date.now() - 3 * 3600000) })); load();
    out.oldKept = [bar().slice(0, 2), tile()[0]];
    await reply(null);
    out.failed = bar();
    /* storage that is not this page's JSON is ignored */
    localStorage.setItem(KEY, '{not json'); ggWatchBusy = false; load();
    out.junk = [bar().slice(0, 2), tile()[0]];
    await reply(list(0));
    localStorage.removeItem(KEY);
    window.setTimeout = real;
    return out;
  });
  expect(kept.wait, 'a reading under way with no list in hand: the line and the tile say so').toEqual([[false, 'wait', '', 'News watch | Reading the news now.'], ['loading', 'Reading the news now.', '—'], true]);
  expect(kept.first, 'the list arrives, and is kept in the browser').toEqual([[false, 'list', '2'], 'ok', 4]);
  expect(kept.reload, 'a reload shows the kept list at once, before the server answers').toEqual([[false, 'list', '2'], 'ok', true]);
  expect(kept.older, 'an older reading never replaces a newer one').toEqual([[false, 'list', '2'], '4']);
  expect(kept.quiet, 'a newer reading with no event: the line carries headlines alone (S93), and the tile says Quiet').toEqual([[false, 'list', '0'], ['ok', 'No imminent event in the headlines read.', '0']]);
  expect(kept.oldKept, 'a kept list past two hours is not shown').toEqual([[false, 'wait'], 'loading']);
  expect(kept.failed).toEqual([false, 'none', '', 'News watch | The last reading of the news failed. This is not an all-clear.']);
  expect(kept.junk).toEqual([[false, 'wait'], 'loading']);
  shut = true;
  await on.close();
  expect(errs, 'no page errors').toEqual([]);
});

// S92 — the news line is a ticker (the owner, 2026-12-28, with a picture of the line showing three of five threats and
// "+2 more · see the list": "I'd like this to be turned into a scroll. Scroll slowly so I can read all of the news. You
// don't have to say plus, whatever, at the right side."). S90 holds that every event is on the line and that it opens
// the list; this holds how it moves.
test('S92: the news line scrolls slowly through every event, a short list too', async ({ page, renderWitness, isMobile }) => {
  renderWitness();
  const errs = [];
  page.on('pageerror', e => errs.push(String(e)));
  await gotoDemo(page, '#ggBig svg', 20000);
  /* a "ResizeObserver loop" is a page error in WebKit only; Chromium reports it as a window error event, so listen for that too */
  await page.evaluate(() => { window.__ggLoop = []; window.addEventListener('error', e => { window.__ggLoop.push(String(e.message)); }); });
  const alertBar = page.locator('#ggAlert');
  /* how the line MOVES is held here on the events alone; the headlines that follow them are S93's */
  await page.evaluate(() => { DESK.data.news = []; ggWatchGood = layersDemoWatch(Date.now()); ggWatchFail = null; ggSetInput(buildDemoLayersInput(new Date()), 50); });
  await expect(alertBar).toBeVisible();
  const spillOf = () => page.evaluate(() => { const p = document.getElementById('gaugesPanel').getBoundingClientRect(), v = document.querySelector('#ggAlert .gg-alert-view').getBoundingClientRect();
    return [document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1, v.left >= p.left - 0.5 && v.right <= p.right + 0.5]; });
  const lineOf = () => alertBar.evaluate(b => { const t = b.querySelector('.gg-alert-track'), v = b.querySelector('.gg-alert-view'), cs = getComputedStyle(t), runs = [...t.children];
    return { scroll: b.dataset.scroll, anim: cs.animationName, state: cs.animationPlayState, secs: parseFloat(cs.animationDuration), x: t.getBoundingClientRect().left - v.getBoundingClientRect().left,
      runW: runs[0].getBoundingClientRect().width, viewW: v.clientWidth, lines: (bs => Math.round((b.querySelector('.gg-alert-btn').getBoundingClientRect().height - parseFloat(bs.paddingTop) - parseFloat(bs.paddingBottom)) / parseFloat(bs.lineHeight)))(getComputedStyle(b.querySelector('.gg-alert-btn'))),
      copies: runs.map(r => [r.getAttribute('aria-hidden'), getComputedStyle(r).display !== 'none', r.querySelectorAll('.gg-alert-it').length]) }; });
  /* it always moves. A long reading: one line, moving left at the one slow speed
     (40 px a second however many events there are; a pass takes 8 seconds at least), a second copy closing the loop; it holds still under the pointer; a
     redraw of the panel does not send it back to its start; and reduced motion wraps every event instead. */
  await page.mouse.move(0, 0);
  await page.evaluate(() => { const a = ggWatchGood.alerts; ggWatchGood.alerts = [...a, ...a, ...a].map((x, i) => ({ ...x, what: x.what + ' (' + (i + 1) + ')' })); renderGauges(); });
  const run = await lineOf();
  expect([run.scroll, run.anim, run.state, run.lines, run.copies], 'a long reading scrolls on one line').toEqual(['1', 'gg-tick', 'running', 1, [[null, true, 12], ['true', true, 12]]]);
  expect(run.runW, 'it does not fit').toBeGreaterThan(run.viewW);
  expect(Math.abs(run.runW / run.secs - 40), 'one slow speed: ' + (run.runW / run.secs).toFixed(1) + ' px a second').toBeLessThan(1);
  await expect.poll(async () => (await lineOf()).x, { timeout: 8000, message: 'it moves left' }).toBeLessThan(run.x - 20);
  const before = (await lineOf()).x;
  await page.evaluate(() => renderGauges());
  expect((await lineOf()).x, 'a redraw leaves the ticker where it was').toBeLessThanOrEqual(before + 1);
  if (!isMobile) {   /* a pointer over the line holds it still, to read or to click */
    await alertBar.locator('button.gg-alert-btn').hover();
    expect((await lineOf()).state).toBe('paused');
    const held = (await lineOf()).x;
    await page.waitForTimeout(400);
    expect(Math.abs((await lineOf()).x - held), 'held still under the pointer').toBeLessThan(0.5);
    await page.mouse.move(0, 0);
  }
  expect(await spillOf(), 'the ticker spills nowhere: no side scroll, the line inside the panel').toEqual([true, true]);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect.poll(async () => (await lineOf()).scroll, { message: 'reduced motion: no ticker' }).toBe('0');
  const still = await lineOf();
  expect([still.anim, still.copies, still.lines > 1], 'reduced motion: every event wraps onto the line, nothing moves').toEqual(['none', [[null, true, 12], ['true', false, 12]], true]);
  expect(await alertBar.evaluate(b => { const v = b.getBoundingClientRect(); return [...b.querySelectorAll('.gg-alert-run:not([aria-hidden]) .gg-alert-it')].filter(i => { const r = i.getBoundingClientRect(); return r.left < v.left - 0.5 || r.right > v.right + 0.5; }).length; }), 'no event is cut off when it wraps').toBe(0);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  /* a short reading moves too (the owner, 2026-12-28, of three events that fitted and stood still: "I'm not seeing the
     top news for today scrolling, which you should"): one event crosses the line at the same slow speed and comes round
     again. A copy of the list is as wide as the line, so the event is never whole on the line twice at once. */
  await page.evaluate(() => { ggWatchGood = layersDemoWatch(Date.now()); ggWatchGood.alerts = ggWatchGood.alerts.slice(0, 1).map(a => ({ ...a, what: 'Demo: strikes' })); renderGauges(); });
  const short = await lineOf();
  expect([short.scroll, short.anim, short.state, short.copies, short.lines], 'a reading that fits moves too').toEqual(['1', 'gg-tick', 'running', [[null, true, 1], ['true', true, 1]], 1]);
  expect(Math.abs(short.runW - short.viewW), 'a copy of a short list is as wide as the line: ' + short.runW + ' in ' + short.viewW).toBeLessThan(1);
  expect(Math.abs(short.secs - Math.max(8, short.runW / 40)), 'the same slow speed, and never faster: a pass takes its width at 40 px a second, 8 seconds at least: ' + short.secs.toFixed(2) + ' s for ' + short.runW + 'px (the page writes it to a tenth of a second)').toBeLessThan(0.06);
  const wholeOf = () => alertBar.evaluate(b => { const v = b.querySelector('.gg-alert-view').getBoundingClientRect(); return [...b.querySelectorAll('.gg-alert-it')].filter(i => { const q = i.getBoundingClientRect(); return q.left >= v.left - 0.5 && q.right <= v.right + 0.5; }).length; });
  expect(await wholeOf(), 'the one event is whole on the line once').toBe(1);
  await expect.poll(async () => (await lineOf()).x, { timeout: 8000, message: 'the short list moves left' }).toBeLessThan(short.x - 20);
  expect(await wholeOf(), 'and never twice at once').toBeLessThanOrEqual(1);
  expect(await spillOf(), 'a short ticker spills nowhere either').toEqual([true, true]);
  /* a narrower line keeps the copy as wide as itself */
  const narrow = await alertBar.evaluate(b => { const v = b.querySelector('.gg-alert-view'), run = b.querySelector('.gg-alert-run'); v.style.flex = 'none'; v.style.width = '260px'; ggAlertFit();
    const out = [Math.round(run.getBoundingClientRect().width), v.clientWidth, b.dataset.scroll]; v.style.flex = ''; v.style.width = ''; ggAlertFit(); return out; });
  expect(narrow, 'the copy follows the line\'s width').toEqual([260, 260, '1']);
  await page.waitForTimeout(100);   /* a frame or two, for anything the observer still had to say */
  expect(await page.evaluate(() => window.__ggLoop), 'no observer loop on any of these changes').toEqual([]);
  expect(errs, 'no page errors').toEqual([]);
});

// S93 — today's headlines follow the events on the news line (the owner, 2026-12-28, of a line that held three threats:
// "I'm not seeing the top news for today scrolling, which you should"; read by the coordinator as today's headlines
// running after the threats). They are the News panel's own rows and must never be taken for threats.
test('S93: today\'s headlines run after the events on the news line, marked as headlines', async ({ page, renderWitness }) => {
  renderWitness();
  /* twice the usual limit, as S90 has: WebKit in CI steps this line's clock about four times slower than Chromium
     here (a tablet ran out of the usual 30 seconds), and what the open list does is S95's */
  test.setTimeout(60_000);
  const errs = [];
  page.on('pageerror', e => errs.push(String(e)));
  await gotoDemo(page, '#ggBig svg', 20000);
  const alertBar = page.locator('#ggAlert');
  await page.evaluate(() => { ggWatchGood = layersDemoWatch(Date.now()); ggWatchFail = null; ggSetInput(buildDemoLayersInput(new Date()), 50); });
  await expect(alertBar).toBeVisible();
  const lineOf = () => alertBar.evaluate(b => { const run = b.querySelector('.gg-alert-run:not([aria-hidden])'), kids = run ? [...run.children] : [], bs = b.querySelector('.gg-alert-btn') && getComputedStyle(b.querySelector('.gg-alert-btn'));
    return { hidden: b.hidden, level: b.dataset.level, state: b.dataset.state, chip: (b.querySelector('.gg-w') || {}).textContent, order: kids.map(k => k.className.split(' ')[0].replace('gg-alert-', '')).join(' '),
      hl: kids.filter(k => k.classList.contains('gg-alert-hl')).map(k => [(k.querySelector('b') || { textContent: null }).textContent, k.textContent]), sep: kids.filter(k => k.classList.contains('gg-alert-sep')).map(k => [k.textContent, getComputedStyle(k).textTransform]),
      threatInk: kids.filter(k => k.classList.contains('gg-alert-hl')).some(k => k.classList.contains('gg-alert-it') || k.classList.contains('gg-alert-it--threat') || (k.querySelector('b') && run.querySelector('.gg-alert-it--threat b') && getComputedStyle(k.querySelector('b')).color === getComputedStyle(run.querySelector('.gg-alert-it--threat b')).color)),
      copies: [...b.querySelectorAll('.gg-alert-run')].map(r => r.querySelectorAll('.gg-alert-hl').length), scroll: b.dataset.scroll,
      lines: bs ? Math.round((b.querySelector('.gg-alert-btn').getBoundingClientRect().height - parseFloat(bs.paddingTop) - parseFloat(bs.paddingBottom)) / parseFloat(bs.lineHeight)) : 0,
      x: run ? run.getBoundingClientRect().left : 0, page: document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1 }; });
  /* the demo: four events, then the mark, then the News panel's first six rows, each under its source's name */
  const rows = await page.evaluate(() => DESK.data.news.map(n => [String(n.src), n.h]));
  expect(rows.length, 'the demo News panel has more rows than the line takes').toBeGreaterThan(6);
  const full = await lineOf();
  expect([full.hidden, full.level, full.state, full.chip], 'the label still counts the threats').toEqual([false, '2', 'list', await page.evaluate(() => { const w = ggWatchModel(); return w.threats === 1 ? 'Threat' : w.threats + ' threats'; })]);
  expect(full.order, 'the events, the mark, then the headlines').toBe('it it it it sep hl hl hl hl hl hl');
  expect(full.sep, 'the mark says what follows').toEqual([['Today\u2019s headlines', 'uppercase']]);
  expect(full.hl, 'the News panel\'s first six rows, each with its source').toEqual(rows.slice(0, 6).map(r => [r[0], r[0] + ' ' + r[1]]));
  expect(full.threatInk, 'a headline never wears an event\'s class or a threat\'s ink').toBe(false);
  /* the mark scrolls away while the label and a threat's paint stay, so every headline carries its own small tag */
  expect(await alertBar.evaluate(b => [...b.querySelectorAll('.gg-alert-run:not([aria-hidden]) > *')].map(k => { const cs = getComputedStyle(k, '::before'); return k.classList.contains('gg-alert-hl') ? cs.content + ' ' + cs.textTransform : cs.content; })),
    'each headline is tagged News; no event and no mark is').toEqual([...Array(5).fill('none'), ...Array(6).fill('"News" uppercase')]);
  expect(await alertBar.evaluate(b => getComputedStyle(b.querySelector('.gg-alert-btn')).backgroundColor), 'with a threat listed the line is painted').not.toBe('rgba(0, 0, 0, 0)');
  expect([full.copies, full.scroll, full.lines, full.page], 'both copies carry them, on the one moving line, with no side scroll').toEqual([[6, 6], '1', 1, true]);
  /* the watch on and nothing listed: headlines alone, under a label that says only that, with no mark to cross */
  await page.evaluate(() => { ggWatchGood.alerts = []; renderGauges(); });
  const quiet = await lineOf();
  expect([quiet.hidden, quiet.level, quiet.chip, quiet.order], 'quiet: headlines alone').toEqual([false, '0', 'Headlines', 'hl hl hl hl hl hl']);
  expect(await alertBar.evaluate(b => getComputedStyle(b.querySelector('.gg-alert-btn')).backgroundColor), 'and the line is not painted at all, where a line with a threat is').toBe('rgba(0, 0, 0, 0)');
  /* new rows in the News panel reach the line; the same rows leave it running where it was */
  await page.evaluate(() => { DESK.data.news = [{ t: '09:00', src: 'Demo wire', h: 'A first demo headline' }, { t: '08:00', src: 'Demo wire', h: '' }, { t: '07:00', h: 'A row with no source' }]; renderNews(DESK.data.news, { cls: 'lamp--demo', text: 'Demo' }); });
  expect((await lineOf()).hl, 'a row with no headline is skipped; one with no source is its headline alone, under the tag every headline has (never "News News")').toEqual([['Demo wire', 'Demo wire A first demo headline'], [null, 'A row with no source']]);
  await page.mouse.move(0, 0);
  const x0 = (await lineOf()).x;
  await expect.poll(async () => (await lineOf()).x, { timeout: 8000, message: 'it is moving: 30px to the left of where it stood' }).toBeLessThan(x0 - 30);
  const same = await page.evaluate(() => { const run = () => document.querySelector('#ggAlert .gg-alert-run').getBoundingClientRect().left, a = run(); renderNews(DESK.data.news, { cls: 'lamp--demo', text: 'Demo' }); return [a, run()]; });
  expect(Math.abs(same[1] - same[0]), 'the same rows leave the ticker where it was: ' + same).toBeLessThan(1.5);
  expect(same[0], 'and it had left its start').toBeLessThan(x0 - 30);
  /* NEW rows, the same events (the News panel's own refresh, many times a day). The line's text never changes in the
     middle of a pass: the newer headlines wait until the pass comes round and go on at the start of the next one. So
     what is being read stays as it is, the line is never sent back to its start for a headline, and the button and
     the keyboard's focus stay. */
  const kept = await page.evaluate(() => { const bar = document.getElementById('ggAlert'), btn = bar.querySelector('.gg-alert-btn'), run = () => bar.querySelector('.gg-alert-run').getBoundingClientRect().left;
    const hls = () => [...bar.querySelectorAll('.gg-alert-run:not([aria-hidden]) .gg-alert-hl')].map(h => h.textContent);
    const two = DESK.data.news;
    DESK.data.news = buildDemoData().news; renderNews(DESK.data.news, { cls: 'lamp--demo', text: 'Demo' });   /* a pass is under way, so these six wait too */
    const waited = [hls().length, ggAlertLate];
    DESK.data.news = two; renderNews(two, { cls: 'lamp--demo', text: 'Demo' }); waited.push(ggAlertLate);   /* the rows on the line are wanted again: nothing waits */
    DESK.data.news = buildDemoData().news; renderNews(DESK.data.news, { cls: 'lamp--demo', text: 'Demo' }); waited.push(ggAlertLate);
    /* a later pass, four tenths in: the clock is moved there, and the row arrives */
    const anim = bar.querySelector('.gg-alert-track').getAnimations()[0], tm = anim.effect.getComputedTiming(); anim.currentTime = tm.delay + 1.4 * tm.duration;
    btn.focus(); btn.dataset.mark = 'kept'; const before = hls(), a = run();
    DESK.data.news = [{ t: '09:30', src: 'Demo wire', h: 'A second demo headline, newly arrived' }, ...DESK.data.news]; renderNews(DESK.data.news, { cls: 'lamp--demo', text: 'Demo' });
    const out = { waited, sameBtn: bar.querySelector('.gg-alert-btn') === btn, focus: document.activeElement === btn, a, b: run(), same: JSON.stringify(hls()) === JSON.stringify(before), late: ggAlertLate, n: before.length,
      secs: parseFloat(getComputedStyle(bar.querySelector('.gg-alert-track')).animationDuration) };
    /* the pass comes round (the clock is moved to a hair before its end; the browser itself says when it has turned).
       The keyboard leaves the line first: a line under the keyboard holds still, so its pass would not end. */
    btn.blur(); anim.currentTime = tm.delay + 2 * tm.duration - 60;
    return out; });
  expect(kept.waited, 'rows that arrive during a pass wait: the two rows stay on the line; nothing waits once the line\'s own rows are the wanted ones again').toEqual([2, true, false, true]);
  expect([kept.sameBtn, kept.focus, kept.same, kept.late, kept.n], 'a new headline in the middle of a pass: the same button, still focused, the same text on the line, the new row waiting').toEqual([true, true, true, true, 2]);
  expect(Math.abs(kept.a - kept.b), 'and the line is where it was: ' + [kept.a, kept.b]).toBeLessThan(1.5);
  expect(kept.a, 'well past its start').toBeLessThan(x0 - 30);
  await expect.poll(() => alertBar.evaluate(b => b.querySelector('.gg-alert-hl').textContent), { timeout: 5000, message: 'the pass ends, and the newest headline leads the next one' }).toBe('Demo wire A second demo headline, newly arrived');
  const turnedOn = await alertBar.evaluate((b, start) => { const btn = b.querySelector('.gg-alert-btn'), track = b.querySelector('.gg-alert-track'), cs = getComputedStyle(track);
    const out = { sameBtn: btn.dataset.mark === 'kept', copies: [...b.querySelectorAll('.gg-alert-run')].map(r => r.querySelectorAll('.gg-alert-hl').length), late: ggAlertLate, state: cs.animationPlayState,
      fromStart: b.querySelector('.gg-alert-view').getBoundingClientRect().left - b.querySelector('.gg-alert-run').getBoundingClientRect().left,
      secs: parseFloat(cs.animationDuration), runW: b.querySelector('.gg-alert-run').getBoundingClientRect().width, viewW: b.querySelector('.gg-alert-view').clientWidth };
    return out; });
  expect([turnedOn.sameBtn, turnedOn.copies, turnedOn.late, turnedOn.state], 'at the turn: the same button, both copies carry the six, nothing is left waiting, and it runs on').toEqual([true, [6, 6], false, 'running']);
  expect(turnedOn.fromStart, 'the new pass starts at its start, with no jump: ' + turnedOn.fromStart.toFixed(1) + 'px in').toBeLessThan(120);
  expect(turnedOn.fromStart).toBeGreaterThanOrEqual(-0.5);
  expect(turnedOn.runW, 'six long headlines are wider than the line, so the pass takes longer than the two rows did').toBeGreaterThan(turnedOn.viewW + 20);
  expect([turnedOn.secs > kept.secs + 0.3, Math.abs(turnedOn.runW / turnedOn.secs - 40) < 1], 'and the speed is the same 40 px a second: ' + [kept.secs, turnedOn.secs, turnedOn.runW]).toEqual([true, true]);
  /* what counts as a turn. The browser also reports one in the MIDDLE of a pass when the pass's length changes under it
     (the window resized): that is none, and the rows wait on. A real one finds the line at its start, give or take a
     late frame, and puts them on without a second look at the line's exact place. */
  const late = await page.evaluate(() => { const bar = document.getElementById('ggAlert'), anim = bar.querySelector('.gg-alert-track').getAnimations()[0], tm = anim.effect.getComputedTiming(), first = () => bar.querySelector('.gg-alert-hl').textContent;
    anim.currentTime = tm.delay + 0.5 * tm.duration;
    DESK.data.news = [{ t: '09:35', src: 'Demo wire', h: 'Waiting for the turn' }, ...DESK.data.news]; renderNews(DESK.data.news, { cls: 'lamp--demo', text: 'Demo' });
    const a = [first(), ggAlertLate]; ggAlertTurn(); const mid = [first(), ggAlertLate];   /* reported in the middle of a pass */
    anim.currentTime = tm.delay + 3 * tm.duration + 250; ggAlertTurn();   /* a quarter of a second into a later pass: ten pixels, a late frame */
    return [a, mid, [first(), ggAlertLate]]; });
  expect(late, 'waiting; still waiting after a turn reported mid-pass; on at a real one').toEqual([['Demo wire A second demo headline, newly arrived', true], ['Demo wire A second demo headline, newly arrived', true], ['Demo wire Waiting for the turn', false]]);
  /* and so in the browser itself: a line of another width gives the pass another length, the browser reports a turn for
     it in the middle of the pass, and rows waiting stay waiting. The moment is worked out from both lengths, so the line
     is half a pass from its start when the turn is reported. */
  const refit = await page.evaluate(async () => { const bar = document.getElementById('ggAlert'), keep = [DESK.data.news, ggWatchGood.alerts];
    const frames = n => new Promise(r => { const f = () => (n-- > 0 ? requestAnimationFrame(f) : r()); f(); });
    bar.querySelector('.gg-alert-track').getAnimations()[0].currentTime = 0;   /* back at its start, where the line takes new rows at once */
    ggWatchGood.alerts = []; DESK.data.news = [{ t: '09:00', src: 'Demo wire', h: 'One short row' }]; renderGauges();   /* a short list: its pass is as long as the line is wide */
    const view = bar.querySelector('.gg-alert-view'), tk = bar.querySelector('.gg-alert-track'), w0 = view.clientWidth, secs = () => parseFloat(getComputedStyle(tk).animationDuration);
    const narrow = on => { view.style.flex = on ? 'none' : ''; view.style.width = on ? Math.round(w0 * (w0 > 480 ? 0.75 : 2.5)) + 'px' : ''; ggAlertFit(); };   /* narrower; on a phone wider, where a pass is at its eight-second floor already */
    const d1 = secs(); narrow(true); const d2 = secs(); narrow(false); await frames(3);
    let n = 2; const at = k => (k + 0.5) * d2 / d1; while (n < 12 && (Math.floor(at(n)) === n || Math.abs(at(n) % 1 - 0.5) > 0.4)) n++;   /* (n + ½) passes of the new length, in another pass of the old, clear of its ends */
    let turns = 0; const count = () => { turns++; }; tk.addEventListener('animationiteration', count);
    const anim = tk.getAnimations()[0]; anim.currentTime = anim.effect.getComputedTiming().delay + (n + 0.5) * d2 * 1000; await frames(3);
    DESK.data.news = [{ t: '09:10', src: 'Demo wire', h: 'Waiting while the line is resized' }, ...DESK.data.news]; renderNews(DESK.data.news, { cls: 'lamp--demo', text: 'Demo' });
    const before = ggAlertLate, t0 = turns; narrow(true); await frames(6);
    const off = Math.round(view.getBoundingClientRect().left - tk.firstElementChild.getBoundingClientRect().left), run = Math.round(tk.firstElementChild.getBoundingClientRect().width);
    const out = { d1, d2, n, before, late: ggAlertLate, row: bar.querySelector('.gg-alert-hl').textContent, reported: turns - t0, off, run };
    narrow(false); tk.removeEventListener('animationiteration', count); DESK.data.news = keep[0]; ggWatchGood.alerts = keep[1]; renderGauges(); return out; });
  expect([Math.abs(refit.d2 - refit.d1) > 1, refit.reported > 0, refit.off > 40], 'the pass changed its length, the browser reported a turn for it, and the line was in the middle of a pass: ' + JSON.stringify(refit)).toEqual([true, true, true]);
  expect([refit.before, refit.late, refit.row], 'a row waiting, and still waiting after the resize, the old row on the line').toEqual([true, true, 'Demo wire One short row']);
  /* a line still holding at its start takes newer headlines at once, and keeps its two-second hold: the newest row is
     never put on behind the reader. So does a line that stands still under reduced motion. */
  const atStart = await page.evaluate(() => { const bar = document.getElementById('ggAlert'), first = () => bar.querySelector('.gg-alert-hl').textContent;
    ggWatchGood = layersDemoWatch(Date.now()); renderGauges();   /* events where there were none: a new line, holding at its start */
    const btn = bar.querySelector('.gg-alert-btn'), anim = bar.querySelector('.gg-alert-track').getAnimations()[0], tm = anim.effect.getComputedTiming(), t0 = anim.currentTime;
    DESK.data.news = [{ t: '09:40', src: 'Demo wire', h: 'Arrived during the hold' }, ...DESK.data.news]; renderNews(DESK.data.news, { cls: 'lamp--demo', text: 'Demo' });
    return { first: first(), late: ggAlertLate, sameBtn: bar.querySelector('.gg-alert-btn') === btn, hold: tm.delay, t0, t1: bar.querySelector('.gg-alert-track').getAnimations()[0].currentTime,
      x: bar.querySelector('.gg-alert-view').getBoundingClientRect().left - bar.querySelector('.gg-alert-run').getBoundingClientRect().left }; });
  expect([atStart.first, atStart.late, atStart.sameBtn], 'during the hold: on the line at once, nothing waiting, the same button').toEqual(['Demo wire Arrived during the hold', false, true]);
  expect([atStart.hold, atStart.t0 < 500, atStart.t1 < 500, Math.abs(atStart.x) < 0.6], 'and the two-second hold is kept, the line still at its start: ' + [atStart.t0, atStart.t1, atStart.x]).toEqual([2000, true, true, true]);
  /* rows waiting for a pass to end, and the line is stopped (reduced motion turned on): there is no pass to end, so they go on as it stops */
  expect(await page.evaluate(() => { const bar = document.getElementById('ggAlert'), anim = bar.querySelector('.gg-alert-track').getAnimations()[0], tm = anim.effect.getComputedTiming();
    anim.currentTime = tm.delay + 0.5 * tm.duration;
    DESK.data.news = [{ t: '09:45', src: 'Demo wire', h: 'Waiting as the line is stopped' }, ...DESK.data.news]; renderNews(DESK.data.news, { cls: 'lamp--demo', text: 'Demo' });
    return [bar.querySelector('.gg-alert-hl').textContent, ggAlertLate]; }), 'in the middle of a pass it waits').toEqual(['Demo wire Arrived during the hold', true]);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect.poll(() => alertBar.evaluate(b => b.dataset.scroll), { message: 'reduced motion: the line stands still' }).toBe('0');
  await expect.poll(() => alertBar.evaluate(b => [b.querySelector('.gg-alert-hl').textContent, ggAlertLate]), { message: 'the waiting row goes on as the line stops' }).toEqual(['Demo wire Waiting as the line is stopped', false]);
  /* a still line wraps onto the page, so it shows the events, the mark and the first two headlines only; none is cut off */
  expect(await alertBar.evaluate(b => { const v = b.getBoundingClientRect(), run = b.querySelector('.gg-alert-run:not([aria-hidden])'), shown = [...run.children].filter(k => getComputedStyle(k).display !== 'none');
    return [run.querySelectorAll('.gg-alert-it').length, shown.map(k => k.className.split(' ')[0].replace('gg-alert-', '')).join(' '), run.querySelectorAll('.gg-alert-hl').length, shown.filter(k => { const q = k.getBoundingClientRect(); return q.left < v.left - 0.5 || q.right > v.right + 0.5; }).length]; }),
    'still: four events, the mark, two of the six headlines, nothing cut off').toEqual([4, 'it it it it sep hl hl', 6, 0]);
  const stillLine = await page.evaluate(() => { DESK.data.news = [{ t: '09:50', src: 'Demo wire', h: 'Arrived on a still line' }, ...DESK.data.news]; renderNews(DESK.data.news, { cls: 'lamp--demo', text: 'Demo' });
    return [document.querySelector('#ggAlert .gg-alert-hl').textContent, ggAlertLate]; });
  expect(stillLine, 'a still line takes it at once').toEqual(['Demo wire Arrived on a still line', false]);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await expect.poll(() => alertBar.evaluate(b => b.dataset.scroll)).toBe('1');
  expect(await alertBar.evaluate(b => [...b.querySelectorAll('.gg-alert-run:not([aria-hidden]) .gg-alert-hl')].filter(k => getComputedStyle(k).display !== 'none').length), 'moving again: all six').toBe(6);
  /* new EVENTS start it afresh, so a new danger is read first; the keyboard's focus moves to the new button */
  await page.evaluate(() => { ggWatchGood = layersDemoWatch(Date.now()); renderGauges(); });
  const s0 = (await lineOf()).x;
  await expect.poll(async () => (await lineOf()).x, { timeout: 8000, message: 'the line with its events has left its start' }).toBeLessThan(s0 - 30);
  const fresh = await page.evaluate(() => { const bar = document.getElementById('ggAlert'), view = () => bar.querySelector('.gg-alert-view').getBoundingClientRect().left, run = () => bar.querySelector('.gg-alert-run').getBoundingClientRect().left;
    bar.querySelector('.gg-alert-btn').focus();
    ggWatchGood.alerts = [{ ...ggWatchGood.alerts[0], what: 'Demo: a new event' }, ...ggWatchGood.alerts]; renderGauges();
    const out = [Math.abs(run() - view()) < 1.5, document.activeElement === bar.querySelector('.gg-alert-btn'), bar.querySelectorAll('.gg-alert-run:not([aria-hidden]) .gg-alert-it').length];
    document.activeElement.blur(); ggWatchGood.alerts = []; renderGauges(); return out; });
  expect(fresh, 'a new event: back at the start, the focus on the new button').toEqual([true, true, 5]);
  /* yesterday's headlines leave the line when the Pacific date turns (`retickNewsDate`), not at the next refresh of the
     News panel, and at once even in the middle of a pass: the one change of headlines that does not wait for the pass to end */
  const midnight = await page.evaluate(() => { const bar = document.getElementById('ggAlert'), keep = [DESK.data.news, ggWatchGood.alerts], n = () => bar.querySelectorAll('.gg-alert-run:not([aria-hidden]) .gg-alert-hl').length;
    ggWatchGood = layersDemoWatch(Date.now()); DESK.data.news = [{ src: 'Demo wire', h: 'Dated now, with events on the line', ts: new Date().toISOString() }]; renderGauges();
    const anim = bar.querySelector('.gg-alert-track').getAnimations()[0], tm = anim.effect.getComputedTiming(); anim.currentTime = tm.delay + 0.5 * tm.duration;   /* a pass is under way */
    const a = [n(), bar.querySelectorAll('.gg-alert-run:not([aria-hidden]) .gg-alert-it').length];
    DESK.data.news[0].ts = new Date(Date.now() - 2 * 86400000).toISOString(); lastPtDate = 'another day'; retickNewsDate();
    const out = [a, [n(), bar.querySelectorAll('.gg-alert-run:not([aria-hidden]) .gg-alert-it').length, ggAlertLate]];
    DESK.data.news = keep[0]; ggWatchGood.alerts = keep[1]; renderGauges(); return out; });
  expect(midnight, 'one headline after four events; the date turns in the middle of a pass and it is gone at once, the events staying').toEqual([[1, 4], [0, 4, false]]);
  const turned = await page.evaluate(() => { const keep = DESK.data.news, n = () => document.querySelectorAll('#ggAlert .gg-alert-run:not([aria-hidden]) .gg-alert-hl').length;
    DESK.data.news = [{ src: 'Demo wire', h: 'Dated now', ts: new Date().toISOString() }]; renderNews(DESK.data.news, { cls: 'lamp--demo', text: 'Demo' }); const a = n();
    DESK.data.news[0].ts = new Date(Date.now() - 2 * 86400000).toISOString(); const b = n();
    lastPtDate = 'another day'; retickNewsDate(); const c = n();
    DESK.data.news = keep; renderNews(DESK.data.news, { cls: 'lamp--demo', text: 'Demo' }); return [a, b, c]; });
  expect(turned, 'a row of an earlier day leaves the line as the date turns').toEqual([1, 1, 0]);
  expect(errs, 'no page errors').toEqual([]);
});

test('S95: the news line and an open list keep the keyboard\'s place, and a watch with no list says so', async ({ page, renderWitness }) => {
  renderWitness();
  /* twice the usual limit, as S90 and S93 have (WebKit in CI runs these about four times slower than Chromium here); S93's other half:
     what the line carries and when it changes is there, what an open list and the keyboard do is here */
  test.setTimeout(60_000);
  const errs = [];
  page.on('pageerror', e => errs.push(String(e)));
  await gotoDemo(page, '#ggBig svg', 20000);
  const alertBar = page.locator('#ggAlert');
  await page.evaluate(() => { ggWatchGood = layersDemoWatch(Date.now()); ggWatchFail = null; ggSetInput(buildDemoLayersInput(new Date()), 50); });
  await expect(alertBar).toBeVisible();
  const lineOf = () => alertBar.evaluate(b => { const run = b.querySelector('.gg-alert-run:not([aria-hidden])'), kids = run ? [...run.children] : [], bs = b.querySelector('.gg-alert-btn') && getComputedStyle(b.querySelector('.gg-alert-btn'));
    return { hidden: b.hidden, level: b.dataset.level, state: b.dataset.state, chip: (b.querySelector('.gg-w') || {}).textContent, order: kids.map(k => k.className.split(' ')[0].replace('gg-alert-', '')).join(' '),
      hl: kids.filter(k => k.classList.contains('gg-alert-hl')).map(k => [(k.querySelector('b') || { textContent: null }).textContent, k.textContent]), sep: kids.filter(k => k.classList.contains('gg-alert-sep')).map(k => [k.textContent, getComputedStyle(k).textTransform]),
      threatInk: kids.filter(k => k.classList.contains('gg-alert-hl')).some(k => k.classList.contains('gg-alert-it') || k.classList.contains('gg-alert-it--threat') || (k.querySelector('b') && run.querySelector('.gg-alert-it--threat b') && getComputedStyle(k.querySelector('b')).color === getComputedStyle(run.querySelector('.gg-alert-it--threat b')).color)),
      copies: [...b.querySelectorAll('.gg-alert-run')].map(r => r.querySelectorAll('.gg-alert-hl').length), scroll: b.dataset.scroll,
      lines: bs ? Math.round((b.querySelector('.gg-alert-btn').getBoundingClientRect().height - parseFloat(bs.paddingTop) - parseFloat(bs.paddingBottom)) / parseFloat(bs.lineHeight)) : 0,
      x: run ? run.getBoundingClientRect().left : 0, page: document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1 }; });
  /* Escape returns the focus to where the list was opened from. From the DIAL, with a headline landing meanwhile: the
     dial, not the line. From the LINE, with a headline landing: the line. */
  for (const [from, sel] of [['dial', '.gg-tile[data-k="news"] .gg-open'], ['line', '#ggAlert .gg-alert-btn'], ['VIX dial', '.gg-tile[data-k="vix"] .gg-open']]) {
    await page.locator('#gaugesPanel ' + sel.replace('#ggAlert ', '')).first().click();
    await expect(page.locator('#ggDetailBackdrop')).toBeVisible();
    await page.evaluate(() => { DESK.data.news = [{ t: '09:45', src: 'Demo wire', h: 'Landed while the list was open ' + DESK.data.news.length + Math.random() }, ...DESK.data.news]; renderNews(DESK.data.news, { cls: 'lamp--demo', text: 'Demo' }); });
    await page.keyboard.press('Escape');
    await expect(page.locator('#ggDetailBackdrop')).toBeHidden();
    expect(await page.evaluate(s => document.activeElement === document.querySelector(s), sel), 'opened from the ' + from + ': Escape returns there').toBe(true);
  }
  /* the list opened from the DIAL, then the dial loses its button (the watch gone off, the line still saying why): the line is the way back */
  await page.evaluate(() => { ggWatchGood = layersDemoWatch(Date.now()); ggWatchFail = null; renderGauges(); });
  await page.locator('#gaugesPanel .gg-tile[data-k="news"] .gg-open').click();
  await expect(page.locator('#ggDetailBackdrop')).toBeVisible();
  await page.evaluate(() => { ggWatchGood = null; ggTakeWatch({ ok: true, watch: { state: 'off' } }); });
  expect(await page.evaluate(() => [!!document.querySelector('#gaugesPanel .gg-tile[data-k="news"] .gg-open'), !!document.querySelector('#ggAlert .gg-alert-btn')]), 'no button on the dial, one on the line').toEqual([false, true]);
  /* and a refresh of the News panel draws that line's button anew: the way back follows it */
  expect(await page.evaluate(() => { const was = document.querySelector('#ggAlert .gg-alert-btn'); renderNews(DESK.data.news, { cls: 'lamp--demo', text: 'Demo' }); return was.isConnected; }), 'the line\'s button is a new one').toBe(false);
  await page.keyboard.press('Escape');
  await expect(page.locator('#ggDetailBackdrop')).toBeHidden();
  expect(await page.evaluate(() => document.activeElement === document.querySelector('#ggAlert .gg-alert-btn')), 'the focus returns to the line').toBe(true);
  await page.evaluate(() => { document.activeElement.blur(); ggWatchGood = layersDemoWatch(Date.now()); ggWatchFail = null; renderGauges(); });
  /* the list opened from the line, then the line's button goes (no event, no headline): Escape still has a way back */
  await page.evaluate(() => { ggWatchGood.alerts = []; renderGauges(); });
  await alertBar.locator('.gg-alert-btn').click();
  await expect(page.locator('#ggDetailBackdrop')).toBeVisible();
  await page.evaluate(() => { DESK.data.news = []; renderNews(DESK.data.news, { cls: 'lamp--demo', text: 'Demo' }); });
  await expect(alertBar).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(page.locator('#ggDetailBackdrop')).toBeHidden();
  expect(await page.evaluate(() => { const a = document.activeElement; return [a.isConnected && a !== document.body, a.dataset.open, !!a.closest('.gg-tile[data-k="news"]')]; }), 'the focus returns to the news watch\'s own dial').toEqual([true, 'news', true]);
  await page.evaluate(() => { DESK.data.news = [{ t: '09:00', src: 'Demo wire', h: 'A first demo headline' }, { t: '07:00', h: 'A row with no source' }]; ggWatchGood = layersDemoWatch(Date.now()); renderNews(DESK.data.news, { cls: 'lamp--demo', text: 'Demo' }); renderGauges(); });
  /* live rows carry their instant: only today's (Pacific) count, and a row with no date counts in the demo only */
  const live = await page.evaluate(() => { const keep = [DESK.data.news, DESK.mode], now = Date.now();
    DESK.data.news = [{ src: 'A', h: 'now', ts: new Date(now).toISOString() }, { src: 'B', h: 'two days old', ts: new Date(now - 2 * 86400000).toISOString() }, { src: 'C', h: 'no date' }, { src: 'D', h: 'bad date', ts: 'never' }];
    DESK.mode = 'live'; const liveOut = ggHeadlines().map(n => n.what); DESK.mode = 'demo'; const demoOut = ggHeadlines().map(n => n.what);
    DESK.data.news = Array.from({ length: 9 }, (_, i) => ({ src: 'S', h: 'row ' + i })); const cap = ggHeadlines().length;
    DESK.data.newsTopic = 'tariffs'; const topic = ggHeadlines().length; DESK.data.newsTopic = '';
    DESK.data.news = keep[0]; DESK.mode = keep[1]; return { liveOut, demoOut, cap, topic }; });
  expect(live, 'today only; no date counts in the demo alone; six at most; none while a topic search is in force').toEqual({ liveOut: ['now'], demoOut: ['now', 'no date'], cap: 6, topic: 0 });
  /* a headline landing draws ONLY the line (it lands at every refresh of the News panel): no dial is built again, and
     an open list is left as it is, with the keyboard where it was in it */
  await page.evaluate(() => { ggWatchGood.alerts[0].url = 'https://example.com/a-demo-headline'; renderGauges(); });   /* an event whose headline is a link, as live ones are */
  await page.locator('#gaugesPanel .gg-tile[data-k="news"] .gg-open').click();
  await expect(page.locator('#ggDetailBackdrop')).toBeVisible();
  expect(await page.evaluate(() => { const dial = document.querySelector('#gaugesPanel .gg-tile[data-k="vix"] .gg-open'), body = document.getElementById('ggDetailBody'), inList = body.querySelector('a[href]');
    body.firstElementChild.dataset.mark = 'kept'; if (inList) inList.focus();
    DESK.data.news = [{ t: '09:55', src: 'Demo wire', h: 'Landed with the list open and a link under the keyboard' }, ...DESK.data.news]; renderNews(DESK.data.news, { cls: 'lamp--demo', text: 'Demo' });
    return [!!inList, dial.isConnected, body.firstElementChild.dataset.mark, document.activeElement === inList]; }), 'the demo list has a link; the VIX dial is the same element; the list was not filled again; the link still has the focus').toEqual([true, true, 'kept', true]);
  /* a reply of the news watch DOES fill the list again (its events may have changed): the link under the keyboard hands
     the focus to the same link in the new list, not to the Close button */
  expect(await page.evaluate(() => { const body = document.getElementById('ggDetailBody'), was = document.activeElement.getAttribute('href');
    ggTakeWatch({ ok: true, watch: { ...ggWatchGood, at: new Date(Date.now() + 1000).toISOString() } });
    const a = document.activeElement; return [was, body.firstElementChild.dataset.mark || '', a.tagName, a.getAttribute('href'), body.contains(a)]; }), 'the list is a new one, and the same link has the focus').toEqual(['https://example.com/a-demo-headline', '', 'A', 'https://example.com/a-demo-headline', true]);
  await page.keyboard.press('Escape');
  await expect(page.locator('#ggDetailBackdrop')).toBeHidden();
  /* a watch with no list that counts (failed with nothing kept, too old, off) says so on the line, and no headline runs under it */
  await page.evaluate(() => { DESK.data.news = buildDemoData().news; ggWatchGood = null; ggWatchFail = 'error'; renderGauges(); });
  const failed = await lineOf();
  expect([failed.hidden, failed.state, failed.hl.length, failed.order], 'a failed watch with nothing kept: its own words, no headlines').toEqual([false, 'none', 0, '']);
  /* a request that failed while a quiet list under two hours old is kept: that list stands, as a list with events
     does, so the headlines run; the news watch's own list, one click away, says the last request failed */
  await page.evaluate(() => { ggWatchGood = layersDemoWatch(Date.now()); ggWatchGood.alerts = []; ggWatchFail = 'error'; renderGauges(); });
  const keptQuiet = await lineOf();
  expect([keptQuiet.hidden, keptQuiet.state, keptQuiet.level, keptQuiet.chip, keptQuiet.hl.length], 'a kept quiet list with a failed request: the headlines run').toEqual([false, 'list', '0', 'Headlines', 6]);
  await alertBar.locator('.gg-alert-btn').click();
  await expect(page.locator('#ggDetailBody'), 'and the list it opens says the last request failed').toContainText('The last reading of the news failed. The list below is the last one read, at ');
  await page.keyboard.press('Escape');
  await expect(page.locator('#ggDetailBackdrop')).toBeHidden();
  /* the dial and the line never disagree: a reading that passes its two hours between two replies of the watch turns
     BOTH, not the line alone, at the next headline, at the date tick, and when a pass of the line ends with headlines
     waiting. That one time every dial is drawn again, and a dial under the keyboard keeps the focus. */
  const agree = await page.evaluate(() => { const tile = () => document.querySelector('#gaugesPanel .gg-tile[data-k="news"]').dataset.state, line = () => document.getElementById('ggAlert').dataset.state;
    const fresh = () => { ggWatchGood = layersDemoWatch(Date.now()); ggWatchFail = null; renderGauges(); }, age = () => { ggWatchGood.at = new Date(Date.now() - 3 * 3600000).toISOString(); };   /* time passes: nothing is drawn yet */
    fresh(); const a = [tile(), line()];
    age(); const b = [tile(), line()];
    const dial = document.querySelector('#gaugesPanel .gg-tile[data-k="vix"] .gg-open'); dial.focus();
    renderNews(DESK.data.news, { cls: 'lamp--demo', text: 'Demo' }); const c = [tile(), line()];
    const now = document.activeElement, focus = [dial.isConnected, now.isConnected, now.dataset.open, !!now.closest('.gg-tile[data-k="vix"]')]; now.blur();
    fresh(); age(); lastPtDate = 'another day'; retickNewsDate(); const d = [tile(), line()];
    fresh(); age(); ggAlertLate = true; ggAlertTurn(); const e = [tile(), line()];
    return { states: [a, b, c, d, e], focus }; });
  expect(agree.states, 'fresh; then too old on the dial and the line together: at a headline, at the date tick, at the end of a pass').toEqual([['ok', 'list'], ['ok', 'list'], ['stale', 'none'], ['stale', 'none'], ['stale', 'none']]);
  expect(agree.focus, 'the VIX dial was drawn anew, and the focus is on its new button').toEqual([false, true, 'vix', true]);
  await page.evaluate(() => { ggWatchGood = layersDemoWatch(Date.now() - 3 * 3600000); ggWatchFail = null; renderGauges(); });
  const old = await lineOf();
  expect([old.state, old.hl.length], 'a list too old to count: its own words, no headlines').toEqual(['none', 0]);
  /* a quiet line under the keyboard, and the News panel's rows go (a topic search): the line goes, and the focus moves
     to the news watch's own dial, not to the page */
  await page.evaluate(() => { ggWatchGood = layersDemoWatch(Date.now()); ggWatchGood.alerts = []; ggWatchFail = null; DESK.data.newsTopic = ''; renderGauges(); document.querySelector('#ggAlert .gg-alert-btn').focus(); });
  expect(await page.evaluate(() => { const was = document.activeElement.className; DESK.data.newsTopic = 'tariffs'; renderNews(DESK.data.news, { cls: 'lamp--demo', text: 'Demo' });
    const a = document.activeElement, out = [was, document.getElementById('ggAlert').hidden, a.dataset.open, !!a.closest('.gg-tile[data-k="news"]')]; a.blur(); DESK.data.newsTopic = ''; return out; }), 'the line is gone and the news watch dial has the focus').toEqual(['gg-alert-btn', true, 'news', true]);
  /* a topic search in the News panel: its rows answer the search, so a quiet line shows nothing */
  await page.evaluate(() => { ggWatchGood = layersDemoWatch(Date.now()); ggWatchGood.alerts = []; DESK.data.newsTopic = 'tariffs'; renderGauges(); });
  await expect(alertBar, 'a topic search: no headlines, so a quiet line is hidden').toBeHidden();
  await page.evaluate(() => { DESK.data.newsTopic = ''; });
  expect(errs, 'no page errors').toEqual([]);
});

test('S96: a click on the news line lists all the news, one short paragraph an item', async ({ page, renderWitness }) => {
  test.setTimeout(60_000);   // about 17 s on WebKit; a slow runner (every test 1.3 to 1.7 times longer, 2026-12-29) ran out of 30 s here
  renderWitness();
  const errs = [];
  page.on('pageerror', e => errs.push(String(e)));
  await gotoDemo(page, '#ggBig svg', 20000);
  const alertBar = page.locator('#ggAlert'), back = page.locator('#ggDetailBackdrop'), body = page.locator('#ggDetailBody');
  await page.evaluate(() => { ggWatchGood = layersDemoWatch(Date.now()); ggWatchFail = null; ggSetInput(buildDemoLayersInput(new Date()), 50); });
  await expect(alertBar).toBeVisible();
  /* what the pop-up holds: its headings, its unnumbered sentences, and every numbered item as [number, kind, text...] */
  const listOf = () => page.evaluate(() => { const b = document.getElementById('ggDetailBody'), p = document.getElementById('ggDetailPanel').getBoundingClientRect(), t = (e, s) => (e.querySelector(s) || { textContent: null }).textContent;
    const items = [...b.querySelectorAll('ol.gg-dl')].flatMap(ol => [...ol.children].map((li, i) => li.classList.contains('gg-dli--news')
      ? [ol.start + i, 'news', t(li, '.gg-dhead'), t(li, '.gg-dby'), li.querySelector('.gg-dhead').tagName, li.querySelector('.gg-dhead').getAttribute('href')]
      : [ol.start + i, li.classList.contains('gg-dli--threat') ? 'threat' : 'event', t(li, '.gg-dk'), t(li, '.gg-dv'), t(li, '.gg-dfrom .gg-w'), t(li, '.gg-dsector'), t(li, '.gg-dhead'), t(li, '.gg-dby')]));
    return { title: document.getElementById('ggDetailTitle').textContent, sub: document.getElementById('ggDetailSub').textContent, list: b.dataset.list, dial: b.querySelectorAll('.gg-dfig').length,
      heads: [...b.querySelectorAll('.gg-dh')].map(h => h.textContent), say: [...b.querySelectorAll('p.gg-dsay')].map(e => e.textContent), items,
      out: [...document.querySelectorAll('#ggDetailPanel *')].filter(e => { const q = e.getBoundingClientRect(); return q.width && (q.right > p.right + 0.5 || q.left < p.left - 0.5); }).length }; });
  const rows = await page.evaluate(() => DESK.data.news.map(n => [n.h, [n.src, n.t].filter(Boolean).join(', ')]));
  expect(rows.length, 'the demo News panel has more rows than the line takes').toBeGreaterThan(6);
  const onLine = await alertBar.evaluate(b => [...b.querySelectorAll('.gg-alert-run:not([aria-hidden]) .gg-alert-it')].map(i => i.textContent));
  await alertBar.locator('button.gg-alert-btn').click();
  await expect(back).toBeVisible();
  const full = await listOf();
  /* the news and nothing else: no dial, no explanation of the watch */
  expect([full.title, full.list, full.dial, full.heads], 'a list of the news, with no dial and no write-up').toEqual(['News', '1', 0, ['Threats and events', 'Today\u2019s headlines']]);
  expect(full.sub, 'when the events were read').toMatch(/^threats and events read at \d{1,2}:\d{2} PT$/);
  /* first what the watch listed, in the line's own order, each with its day, its tag, where it bears and the headline it came from */
  const events = full.items.filter(i => i[1] !== 'news'), news = full.items.filter(i => i[1] === 'news');
  expect(events.map(e => e[3] + ' ' + e[2]), 'the events as the line carries them, in its order').toEqual(onLine);
  expect(events.map(e => [e[1], e[4], e[5]]), 'a threat is marked, and every event says where it bears').toEqual([['threat', 'Threat', 'World'], ['event', 'Scheduled', 'United States'], ['event', 'Scheduled', 'Health Care'], ['event', 'Scheduled', 'United States']]);
  expect(events.every(e => /^Demo headline: /.test(e[6]) && /^Demo .+ wire, \d+ h ago$/.test(e[7])), 'each with its real headline, its source and its age').toBe(true);
  /* then EVERY headline of today in the News panel, not the line's six, each with who printed it and when */
  expect(news.map(n => [n[2], n[3]]), 'every row of the News panel, in its order').toEqual(rows);
  expect(full.items.map(i => i[0]), 'numbered one after another, the news only').toEqual(full.items.map((_, i) => i + 1));
  expect(full.say, 'one closing sentence, not numbered').toEqual([expect.stringMatching(/^Threats and events are picked out of the headlines by an AI model, which can miss one or misjudge one: open the headline before acting on it\./)]);
  expect(full.out, 'the list fits its dialog').toBe(0);
  /* a headline is a link out only when its address is https, and is written as text, never as markup */
  await page.keyboard.press('Escape');
  await expect(back).toBeHidden();
  expect(await page.evaluate(() => document.activeElement === document.querySelector('#ggAlert .gg-alert-btn')), 'Escape returns the focus to the line').toBe(true);
  await page.evaluate(() => { const n = DESK.data.news; n[0].url = 'https://example.com/story?a=1'; n[0].h = '<img src=x onerror=alert(1)> Markets'; n[1].url = 'javascript:alert(1)'; n[2].url = 'http://example.com/plain'; n[3].src = ''; n[3].t = ''; });
  await alertBar.locator('button.gg-alert-btn').click();
  const links = (await listOf()).items.filter(i => i[1] === 'news').slice(0, 4);
  expect(links.map(n => [n[4], n[5]]), 'https only').toEqual([['A', 'https://example.com/story?a=1'], ['SPAN', null], ['SPAN', null], ['SPAN', null]]);
  expect([links[0][2], links[3][3], await page.evaluate(() => [document.querySelectorAll('#ggDetailBody img').length, document.querySelector('#ggDetailBody a.gg-dhead').target, document.querySelector('#ggDetailBody a.gg-dhead').rel])], 'markup is text; a row with no source and no time has no by-line').toEqual(['<img src=x onerror=alert(1)> Markets', null, [0, '_blank', 'noopener noreferrer']]);
  /* a reply of the watch with the list open fills it again AS A LIST */
  await page.evaluate(() => { ggWatchGood = layersDemoWatch(Date.now()); ggWatchGood.alerts = ggWatchGood.alerts.slice(0, 2); ggTakeWatch({ ok: true, watch: ggWatchGood }); });
  const refilled = await listOf();
  expect([refilled.title, refilled.list, refilled.dial, refilled.items.filter(i => i[1] !== 'news').length], 'still the list, now with two events').toEqual(['News', '1', 0, 2]);
  await page.keyboard.press('Escape');
  /* the News watch DIAL keeps its own write-up, with its dial (the owner: "You can show me the other one, other places that you click") */
  await page.locator('#gaugesPanel .gg-tile[data-k="news"] .gg-open').click();
  const writeUp = await listOf();
  expect([writeUp.title, writeUp.list, writeUp.dial, writeUp.heads.slice(0, 3)], 'the dial opens the write-up').toEqual(['News watch', '', 1, ['What it is', 'The idea behind it', 'What the numbers mean']]);
  await page.keyboard.press('Escape');
  /* nothing listed: the list says so, and the headlines follow */
  await page.evaluate(() => { ggWatchGood = layersDemoWatch(Date.now()); ggWatchGood.alerts = []; renderGauges(); });
  await alertBar.locator('button.gg-alert-btn').click();
  const quiet = await listOf();
  expect([quiet.heads, quiet.items.length, quiet.items.every(i => i[1] === 'news')], 'no event: said in the heading, then every headline').toEqual([['Threats and events: none listed', 'Today\u2019s headlines'], rows.length, true]);
  await page.keyboard.press('Escape');
  /* a failed request with a quiet list kept: the list stands, and says the last reading failed */
  await page.evaluate(() => { ggWatchFail = 'fetch'; renderGauges(); });
  await alertBar.locator('button.gg-alert-btn').click();
  const keptList = await listOf();
  expect([keptList.say.length, keptList.heads[0]], 'a sentence first, then the list that stands').toEqual([2, 'Threats and events: none listed']);
  expect(keptList.say[0], 'the last reading failed').toMatch(/ The list below is the last one read, at \d{1,2}:\d{2} PT\.$/);
  await page.keyboard.press('Escape');
  /* a watch with no list that counts (failed with nothing kept; a list too old): the line carries no news, only that
     sentence and "see why", and its click opens the News watch's write-up, where the why is */
  for (const [what, set] of [['failed, nothing kept', () => { ggWatchGood = null; ggWatchFail = 'fetch'; renderGauges(); }], ['too old to count', () => { ggWatchGood = layersDemoWatch(Date.now() - 3 * 3600000); ggWatchFail = null; renderGauges(); }]]) {
    await page.evaluate(set);
    expect(await alertBar.evaluate(b => [b.querySelectorAll('.gg-alert-list--say').length, (b.querySelector('.gg-alert-more') || {}).textContent]), what + ': a sentence and "see why"').toEqual([1, 'see why']);
    await alertBar.locator('button.gg-alert-btn').click();
    const why = await listOf();
    expect([why.title, why.list, why.dial], what + ': the write-up').toEqual(['News watch', '', 1]);
    await page.keyboard.press('Escape');
  }
  /* the list open, and the watch loses its list meanwhile: it stays a list, the line's own words lead it, no event is
     shown, no reading time is claimed, and today's headlines still follow under words that stay in view */
  await page.evaluate(() => { ggWatchGood = layersDemoWatch(Date.now()); ggWatchFail = null; renderGauges(); });
  await alertBar.locator('button.gg-alert-btn').click();
  await expect(page.locator('#ggDetailTitle')).toHaveText('News');
  await page.evaluate(() => { ggWatchGood = null; ggWatchFail = 'fetch'; ggRedraw(); });
  const lost = await listOf(), words = await alertBar.evaluate(b => b.querySelector('.gg-alert-list--say').textContent);
  expect([lost.title, lost.list, lost.heads, lost.items.length, lost.say.length, lost.sub], 'no events, the headlines, two sentences').toEqual(['News', '1', ['Today\u2019s headlines'], rows.length, 2, '']);
  expect([lost.say[0], / This is not an all-clear\.$/.test(words)], 'the line\'s own words lead the list').toEqual([words, true]);
  await page.keyboard.press('Escape');
  await expect(back).toBeHidden();
  expect(await page.evaluate(() => document.activeElement === document.querySelector('#ggAlert .gg-alert-btn')), 'Escape returns the focus to the line as it now stands').toBe(true);
  /* the same when the list it showed grows too old to count while it is open: its events are not shown as if they stood */
  await page.evaluate(() => { ggWatchGood = layersDemoWatch(Date.now()); ggWatchFail = null; renderGauges(); });
  await alertBar.locator('button.gg-alert-btn').click();
  await expect(page.locator('#ggDetailTitle')).toHaveText('News');
  await page.evaluate(() => { ggWatchGood = layersDemoWatch(Date.now() - 3 * 3600000); ggRedraw(); });
  const old = await listOf();
  expect([old.title, old.heads, old.items.length, old.sub], 'too old: no events, the headlines, no reading time').toEqual(['News', ['Today\u2019s headlines'], rows.length, '']);
  expect(old.say[0], 'and the line\'s words say so').toMatch(/^The news was last read 3 h ago: too old to count\. This is not an all-clear\.$/);
  await page.keyboard.press('Escape');
  await expect(back).toBeHidden();
  /* a topic search in the News panel: its rows answer the search, so the list shows none of them and says why */
  await page.evaluate(() => { ggWatchGood = layersDemoWatch(Date.now()); ggWatchFail = null; DESK.data.newsTopic = 'tariffs'; renderGauges(); });
  await alertBar.locator('button.gg-alert-btn').click();
  const topic = await listOf();
  expect([topic.heads, topic.items.length], 'the four events, and no headline while a topic is searched').toEqual([['Threats and events', 'Today\u2019s headlines: not shown while the News panel is searching a topic'], 4]);
  await page.keyboard.press('Escape');
  await page.evaluate(() => { DESK.data.newsTopic = ''; });
  expect(errs, 'no page errors').toEqual([]);
});
