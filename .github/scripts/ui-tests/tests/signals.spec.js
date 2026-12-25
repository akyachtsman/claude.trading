// Scenarios for the Trading signals panel (the table of all scenarios: docs/testing/scenarios.md).
// Shared fixtures and helpers: lib/desk.js. Scenario numbers never change, whichever file holds them.

import { test, expect, gotoDemo } from './lib/desk.js';

// S86 — Trading signals (owner 2026-11-17: INVEST's 10 AM "Trading this week" email as a panel, "keep a history of 1 year",
// "I don't want to use a toggle to flip through the different days"). On the demo: the panel sits between the Strategies
// Chart row and the charts; ONE list, newest week first, each week headed like the email ("This week: 2 LONG, 3 DON'T BUY")
// with its LONG and "Don't buy this now" lists (the SELL rules warn, never a cue to short: owner ruling Q, 2026-12-24); the rows are exactly layersSignalHistory() over the demo input (the rules themselves are
// tools/unit/layers.test.mjs); "Jump to week" scrolls the list to that week and follows a scroll; the side and rule
// filters narrow it; a ticker charts the stock; nothing scrolls sideways. Live it rides on the Strategies Chart's feed (S83).
// Since 2026-12-09 (owner: "Can you make it close? The switch off and on.") the body starts COLLAPSED behind a Show / Hide
// switch in the head (the title, lamp and stamp stay), remembered per browser (sig_open_v1) like the heatmap's.
test('S86: the Trading signals panel lists a year of rule signals, newest week first, with jump, filters and charting', async ({ page, renderWitness }, testInfo) => {
  renderWitness();
  test.setTimeout(90_000);
  const errs = [];
  page.on('pageerror', e => errs.push(String(e)));
  await gotoDemo(page, '#sigToggle', 20000);
  const panel = page.locator('#sigPanel');

  // 0. Collapsed by default: the head shows, the body (sub-line, filters, rows) is hidden; Show opens it.
  const toggle = page.locator('#sigToggle');
  await expect(toggle).toHaveText('Show');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('#sigLamp')).toBeVisible();
  await expect(page.locator('#sigBody')).toBeHidden();
  await expect(page.locator('#sigList'), 'the rows are hidden with the body').toBeHidden();
  expect(await page.evaluate(() => document.querySelectorAll('#sigList .sig-row').length), 'rendered while closed, so Show costs no work').toBeGreaterThan(50);
  await toggle.click();
  await expect(toggle).toHaveText('Hide');
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#sigList .sig-row').first()).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('sig_open_v1')), 'the open is remembered').toBe('1');

  // 1. Place, lamp, stamp.
  expect(await panel.evaluate(p => [p.previousElementSibling && p.previousElementSibling.id, p.nextElementSibling && p.nextElementSibling.classList.contains('area-charts')]),
    'between the Strategies Chart row and the charts').toEqual(['layersRow', true]);
  await expect(page.locator('#sigLamp')).toHaveText('Demo');
  await expect(page.locator('#sigStamp')).toContainText('Demo data · close of');
  await expect(page.locator('#sigSub')).toContainText('newest first');

  // 2. The rows are the history, in its order; every week from the latest back, newest first, headed with its counts.
  const want = await page.evaluate(() => {
    const h = layersSignalHistory(buildDemoLayersInput(new Date()));
    return { rows: h.rows.map(r => r.sym + '|' + r.d + '|' + r.rule), weeks: layersSignalWeeks(h).map(w => [w.week, w.long.length, w.warn.length]), asOf: h.asOf };
  });
  expect(want.rows.length, 'a year of demo signals').toBeGreaterThan(50);
  expect(want.weeks.length, 'about a year of weeks').toBeGreaterThanOrEqual(50);
  const drawn = await page.evaluate(() => [...document.querySelectorAll('#sigList .sig-week')].map(s => ({
    week: s.dataset.week, head: s.querySelector('.sig-wh').textContent,
    long: [...s.querySelectorAll('.sig-col--long .sig-row')].map(r => r.dataset.sym + '|' + r.dataset.d + '|' + r.dataset.rule),
    warn: [...s.querySelectorAll('.sig-col--warn .sig-row')].map(r => r.dataset.sym + '|' + r.dataset.d + '|' + r.dataset.rule),
    nums: [...s.querySelectorAll('.sig-row')].map(r => r.value),
  })));
  expect(drawn.map(w => [w.week, w.long.length, w.warn.length]), 'every week, newest first').toEqual(want.weeks);
  for (let i = 1; i < drawn.length; i++) expect(drawn[i - 1].week > drawn[i].week).toBe(true);
  expect(drawn[0].head, 'the newest week reads like the email').toBe('This week: ' + want.weeks[0][1] + ' LONG, ' + want.weeks[0][2] + ' DON\'T BUY');
  expect(drawn[1].head).toMatch(/^Week of [A-Z][a-z]{2} \d{1,2}(, \d{4})?: \d+ LONG, \d+ DON'T BUY$/);
  const all = drawn.flatMap(w => [...w.long, ...w.warn]);
  expect(all.slice().sort(), 'exactly the history\'s rows').toEqual(want.rows.slice().sort());
  for (const w of drawn) expect(w.nums, w.week + ': numbered 1… across LONG then the warnings, like the email').toEqual(w.nums.map((_, i) => i + 1));
  // The SELL rules are a warning (ruling Q): no SHORT anywhere on the panel, amber and never the SELL red.
  await expect(page.locator('#sigList .sig-col--warn .sig-ch').first()).toHaveText(/^Don't buy this now · \d+$/);
  expect(await panel.evaluate(p => p.textContent + [...p.querySelectorAll('[title], [aria-label]')].map(n => n.title + ' ' + n.getAttribute('aria-label')).join(' ')),
    'the panel never says SHORT').not.toMatch(/\bshort\b/i);
  const warnRow = page.locator('#sigList .sig-row--warn').first();
  expect(await warnRow.evaluate(li => {
    const ink = n => getComputedStyle(li).getPropertyValue(n).trim(), probe = document.createElement('i');
    li.append(probe);
    const rgb = c => { probe.style.color = c; return getComputedStyle(probe).color; };
    const got = [getComputedStyle(li.querySelector('.sig-tk')).color, rgb(ink('--ly-warn-ink')), rgb(ink('--ly-sell-ink'))];
    probe.remove();
    return [got[0] === got[1], got[0] !== got[2]];
  }), 'a warning wears its amber, not the SELL red').toEqual([true, true]);
  const first = page.locator('#sigList .sig-row').first();
  await expect(first).toHaveText(/^[A-Z.\-]+ · \$[\d,]+\.\d{2} · rule [123] · (Mon|Tue|Wed|Thu|Fri) \d{1,2}\/\d{1,2} · %K \d{1,3}$/);
  await expect(page.locator('#sigCount')).toHaveText(want.rows.length + ' signals in ' + want.weeks.length + ' weeks');

  // 2b. The hover card (owner 2026-12-08): the rule in words, the close and the 13-week %K that day, today's verdict, and
  //     two pictures around the signal (the %K strip with the 30 and 80 lines, the closes), the signal day marked. Focus on
  //     the ticker shows the same card; Escape hides it; a touch screen has none.
  if (!testInfo.project.use.hasTouch) {
    const tip = page.locator('#layersTip');
    await first.hover();
    await expect(tip).toBeVisible();
    await expect(tip).toContainText(await first.getAttribute('data-sym'));
    await expect(tip).toContainText('Rule ' + (await first.getAttribute('data-rule')));
    await expect(tip).toContainText('13-week %K');
    await expect(tip.locator('svg.ly-pic'), 'the %K strip and the closes around the signal').toHaveCount(2);
    await expect(tip.locator('svg.ly-pic .ly-mark'), 'the signal day marked on both').toHaveCount(2);
    await page.mouse.move(1, 1);
    await expect(tip).toBeHidden();
    await warnRow.hover();
    await expect(tip, 'a warning says what it is').toContainText('Don\'t buy this now');
    await expect(tip).toContainText('not a cue to short');
    await expect(tip).toContainText('Rule ' + (await warnRow.getAttribute('data-rule')) + ' warning');
    await page.mouse.move(1, 1);
    await expect(tip).toBeHidden();
    await page.mouse.click(1, 1);
    await first.locator('.sig-tk').focus();
    await page.waitForTimeout(100);
    await expect(tip, 'a focus after a pointer press (a tap) shows no card').toBeHidden();
    await page.locator('#layersHover').focus();
    await page.keyboard.press('Shift');
    await first.locator('.sig-tk').focus();
    await expect(tip, 'keyboard focus on the ticker shows the card').toBeVisible();
    await page.keyboard.press('Escape');
    await expect(tip).toBeHidden();
  }

  // 3. Jump to week: the picker lists every week; choosing one brings its heading to the top of the list, and a scroll
  //    moves the picker with it. The page itself does not move.
  const pick = page.locator('#sigWeek');
  expect(await pick.locator('option').count()).toBe(want.weeks.length);
  const target = want.weeks[10][0];
  const pageY = await page.evaluate(() => scrollY);
  await pick.selectOption(target);
  const gap = await page.evaluate(w => { const l = document.getElementById('sigList'), s = l.querySelector(`.sig-week[data-week="${w}"]`); return s.getBoundingClientRect().top - l.getBoundingClientRect().top; }, target);
  expect(Math.abs(gap), 'the chosen week sits at the top of the list').toBeLessThanOrEqual(2);
  expect(await page.evaluate(() => scrollY), 'the page did not move').toBe(pageY);
  await page.evaluate(() => { const l = document.getElementById('sigList'); l.scrollTop = 0; l.dispatchEvent(new Event('scroll')); });
  await expect(pick).toHaveValue(want.weeks[0][0]);

  // 4. Filters: LONG only, DON'T BUY only, one rule; All brings everything back.
  await page.locator('#sigSide button[data-side="LONG"]').click();
  await expect(page.locator('#sigSide button[data-side="LONG"]')).toHaveAttribute('aria-pressed', 'true');
  expect(await page.locator('#sigList .sig-row--warn').count()).toBe(0);
  expect(await page.locator('#sigList .sig-row--long').count()).toBe(want.weeks.reduce((a, w) => a + w[1], 0));
  await expect(page.locator('#sigList .sig-wh').first(), 'the heading counts what is shown').toHaveText('This week: ' + want.weeks[0][1] + ' LONG, 0 DON\'T BUY');
  await expect(page.locator('#sigCount')).toHaveText(want.weeks.reduce((a, w) => a + w[1], 0) + ' signals in ' + want.weeks.length + ' weeks');
  await page.locator('#sigSide button[data-side="WARN"]').click();
  expect(await page.locator('#sigList .sig-row--long').count()).toBe(0);
  expect(await page.evaluate(() => [...document.querySelectorAll('#sigList .sig-week')].every(s => [...s.querySelectorAll('.sig-row')].every((r, i) => r.value === i + 1))),
    'a warnings-only list numbers from 1').toBe(true);
  await page.locator('#sigSide button[data-side="all"]').click();
  await page.locator('#sigRule').selectOption('1');
  const r1 = await page.evaluate(() => [...document.querySelectorAll('#sigList .sig-row')].map(r => r.dataset.rule));
  expect(r1.length).toBe(want.rows.filter(x => x.endsWith('|1')).length);
  expect(r1.every(x => x === '1')).toBe(true);
  await page.locator('#sigRule').selectOption('0');
  expect(await page.locator('#sigList .sig-row').count()).toBe(want.rows.length);

  // 5. A ticker charts the stock.
  await page.evaluate(() => { window.__sgLoads = []; const orig = window.wbLoadSymbol; window.wbLoadSymbol = (s, n) => { window.__sgLoads.push(s); return orig(s, n); }; });
  const sym = await first.getAttribute('data-sym');
  await first.locator('.sig-tk').click();
  expect(await page.evaluate(() => window.__sgLoads)).toEqual([sym]);

  // 6. Nothing runs past the panel or the page.
  const over = await page.evaluate(() => { const l = document.getElementById('sigList'); return [l.scrollWidth, l.clientWidth, document.documentElement.scrollWidth, document.documentElement.clientWidth]; });
  expect(over[0], 'the list does not scroll sideways').toBeLessThanOrEqual(over[1] + 1);
  expect(over[2], 'the page does not scroll sideways').toBeLessThanOrEqual(over[3] + 1);

  // 7. The switch is remembered: a reload opens on the body; Hide closes it and the next load starts closed again.
  await page.reload();
  await expect(page.locator('#sigList .sig-row').first(), 'a deliberate open survives a reload').toBeVisible({ timeout: 20000 });
  await expect(toggle).toHaveText('Hide');
  await toggle.click();
  await expect(page.locator('#sigBody')).toBeHidden();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  expect(await page.evaluate(() => localStorage.getItem('sig_open_v1'))).toBe('0');
  await page.reload();
  await expect(page.locator('#sigToggle')).toHaveText('Show', { timeout: 20000 });
  await expect(page.locator('#sigBody')).toBeHidden();
  expect(errs, 'no page errors').toEqual([]);
});
