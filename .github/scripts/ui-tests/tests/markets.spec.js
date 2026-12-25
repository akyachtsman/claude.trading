// Scenarios for the Markets panel (the table of all scenarios: docs/testing/scenarios.md).
// Shared fixtures and helpers: lib/desk.js. Scenario numbers never change, whichever file holds them.

import { test, expect, gotoDemo } from './lib/desk.js';

// S23 — Extended hours across the desk (owner request 2026-07-30). Demo-gated so
// it runs every PR; the demo generator mirrors the live payload's shape,
// including the parts that must be ABSENT.
test('S23: post-market prints render, and only where the instrument trades', async ({ page, renderWitness }) => {
  renderWitness();
  await gotoDemo(page, '#mktTiles .mk-tile', 10000);

  // All four index tiles carry an after-hours line, and each NAMES its proxy —
  // an index has no extended session, so an unlabelled number here would claim
  // SPY's move was the S&P 500's value.
  const exts = page.locator('#mktTiles .mk-ext');
  expect(await exts.count(), 'every index tile shows an after-hours line').toBe(4);
  for (const [i, sym] of [[0, 'SPY'], [1, 'QQQ'], [2, 'IWM'], [3, 'DIA']]) {
    await expect(exts.nth(i), 'the proxy must be named').toContainText(sym);
    await expect(exts.nth(i)).toContainText(/after hrs/i);
  }
  // The extended figure must be a DIFFERENT number than the regular one —
  // if they matched, the second line would be telling the reader nothing.
  // Checked on EVERY tile, and by exact text: the first tile alone let three
  // proxies repeat the close unseen, and a substring test lets "-0.42%" pass as
  // different from "0.42%" without being a different number.
  const tileTexts = await page.evaluate(() => [...document.querySelectorAll('#mktTiles .mk-tile')].map(t => ({
    regular: (t.querySelector('.mk-pct')?.textContent || '').trim(),
    // the pill leads with the proxy's name ("SPY +0.42%"); compare the NUMBER
    after: (t.querySelector('.mk-ext-pct')?.textContent || '').trim().replace(/^[A-Z]+\s+/, ''),
  })));
  expect(tileTexts, 'four index tiles').toHaveLength(4);
  for (const [i, t] of tileTexts.entries()) {
    expect(t.regular, `tile ${i}: the regular move is a number`).toMatch(/\d\.\d\d%/);
    expect(t.after, `tile ${i}: the after-hours figure is a number`).toMatch(/^[+\-−]?\d+\.\d\d%$/);
    expect(t.after, `tile ${i}: after-hours must not just repeat the close`).not.toBe(t.regular);
  }

  // Sector ETFs genuinely trade after the bell, so they need no proxy, and the
  // print is VISIBLE on every row — it was briefly tooltip-only while the
  // column was 258px, and the column was widened to 311px (2026-08-07)
  // specifically to bring it back, so a regression to the tooltip would undo
  // the width as well as the number.
  const secRows = page.locator('#mktSectors .mk-sec');
  expect(await secRows.count(), 'all 11 sectors render').toBe(11);
  expect(await page.locator('#mktSectors .mk-sec-ext').count(),
    'every sector shows its own after-hours move').toBe(11);
  // ...and each one is a READABLE move, not an empty pill: a node that exists
  // and says nothing satisfies a count of eleven.
  expect(await page.locator('#mktSectors .mk-sec-ext').evaluateAll(els => els.map(e => e.textContent.trim())
      .filter(t => !/\d\.\d\d%/.test(t))),
    'every sector after-hours pill carries a percentage').toEqual([]);
  // The whole point of the widening is that BOTH fit: a sparkline on every row
  // and the after-hours figure beside the day-%. Losing either silently is the
  // regression this guards.
  expect(await page.locator('#mktSectors .mk-sec .wl-spark').count(),
    'and keeps its sparkline').toBe(11);
  // Nothing may be clipped to make that fit — a crushed label is how the first
  // attempt failed, and it fails silently.
  const clipped = await page.evaluate(() => [...document.querySelectorAll('#mktSectors .mk-sec *')]
    .filter(e => e.scrollWidth > e.clientWidth + 1 && e.clientWidth > 0).length);
  expect(clipped, 'no sector row element is clipped').toBe(0);

  // Heatmap: the print rides in the TOOLTIP (a tile is a few pixels at the
  // tail), and is absent on names that didn't trade rather than shown as 0.
  const demo = await page.evaluate(() => {
    const all = buildDemoHeatmap().sectors.flatMap(s => s.tiles);
    return { total: all.length, withExt: all.filter(t => t.extPct != null).length };
  });
  expect(demo.withExt, 'some names carry a post-market print').toBeGreaterThan(0);
  expect(demo.withExt, 'and some genuinely do not — absent, not zero').toBeLessThan(demo.total);

  /* The same claim AS RENDERED. The block above reads the generator's own
     output, so it stays green if the tooltip prints the line for every name (or
     for none, or as "+0.00%" where the print is absent). Open the map, enter
     every tile the way the pointer does, and read the card each one raises: the
     "After hours" line must be there exactly where the data carries a print. */
  await page.locator('#heatToggle').click();
  await expect(page.locator('#heatBody')).toBeVisible();
  await expect(page.locator('#heatmapSvg text.heat-label').first()).toBeAttached({ timeout: 10000 });
  const tips = await page.evaluate(() => {
    const tip = document.getElementById('heatTip');
    const data = new Map(buildDemoHeatmap().sectors.flatMap(s => s.tiles).map(t => [t.sym, t.extPct]));
    const seen = new Map();
    for (const r of document.querySelectorAll('#heatmapSvg rect')) {
      tip._hide();
      r.dispatchEvent(new PointerEvent('pointerenter'));
      if (tip.style.display !== 'block') continue;            // not a tile: no card
      const sym = tip.querySelector('.tip-sym').textContent;
      const line = tip.querySelector('.tip-ext');
      seen.set(sym, { hasLine: !!line, text: line ? line.textContent : '', printed: data.get(sym) != null });
    }
    tip._hide();
    return [...seen].map(([sym, v]) => ({ sym, ...v }));
  });
  expect(tips.length, 'tiles raised their cards').toBeGreaterThan(40);
  expect(tips.filter(t => t.hasLine).length, 'some rendered cards carry the after-hours line').toBeGreaterThan(0);
  expect(tips.filter(t => !t.hasLine).length, 'and some do not — absent, never a fabricated 0').toBeGreaterThan(0);
  expect(tips.filter(t => t.hasLine !== t.printed).map(t => t.sym),
    'the line renders exactly where a print exists').toEqual([]);
  for (const t of tips.filter(t => t.hasLine)) {
    expect(t.text, `${t.sym}: the after-hours line names itself and states a move`)
      .toMatch(/After hours.*\d\.\d\d%/);
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// S51 — the Markets chart stays honest about its two legs.
//
// fetchMktSeries used to be a true one-shot: the Today line froze at whatever the
// page loaded with while pinEnd() re-tilted that frozen path onto the ticking
// tile — by afternoon the drawn shape was fabricated. Now each market poll
// re-pulls the INTRADAY leg while the session is open, and the DAILY leg is
// fetched once per index and reused (the multi-year history does not change
// intraday, and re-pulling it every minute is the cost that argues for the
// split). And when one leg is down the chart says WHICH: Today reads "Index series
// unavailable" while 1M — a different leg — still draws its lines.
//
// Demo page, forced live with quotes stubbed in-page (as S28 does): no request
// leaves it. Each index's second intraday reply ends higher than its first, so a
// Today line that is still frozen shows the SAME end after both polls.
// ─────────────────────────────────────────────────────────────────────────────
test('S51: the Markets chart follows the market poll and names the leg that is down', async ({ page, renderWitness }) => {
  renderWitness();
  await gotoDemo(page, '#mktTiles .mk-tile', 10000);

  const out = await page.evaluate(async () => {
    const r = {};
    DESK.mode = 'live'; if (!DESK_DB.url) DESK_DB.url = 'https://stub.invalid';
    marketSessionOpen = () => true; withinCloseSettleGrace = () => false;
    let mode = 'ok', dailyCalls = 0, intraCalls = 0;
    const day = '2026-09-29';
    const daily = { c: Array.from({ length: 300 }, (_, i) => 100 + i * 0.1) };
    deskQuote = async (proxy, kind) => {
      if (mode === 'fail') return { ok: false };
      if (kind === 'daily') { dailyCalls++; return { ok: true, series: daily }; }
      intraCalls++;
      const last = intraCalls <= MKT_INDEX.length ? 102 : 110;   // 1st poll ends 102, the 2nd ends 110
      return { ok: true, series: { t: [day + 'T13:30', day + 'T13:35', day + 'T13:40'], c: [100, 101, last] } };
    };
    const reset = () => { mktSeriesDone = false; mktPer = null; mktState.series = null; mktState.legFailed = null; };
    const text = () => { const t = document.querySelector('#mktChart text'); return t && t.textContent; };
    const paths = () => document.querySelectorAll('#mktChart path').length;

    reset(); const k = MKT_INDEX[0].key;
    await fetchMktSeries();
    r.end1 = mktState.series.today[k].slice(-1)[0];
    await fetchMktSeries();                                   // a SECOND market poll, session still open
    r.end2 = mktState.series.today[k].slice(-1)[0];
    r.dailyCalls = dailyCalls; r.intraCalls = intraCalls; r.indices = MKT_INDEX.length;

    /* Today's leg down, the daily leg up */
    mode = 'ok'; dailyCalls = 0;
    deskQuote = async (proxy, kind) => kind === 'daily' ? { ok: true, series: daily } : { ok: false };
    reset(); await fetchMktSeries();
    mktState.tf = 'today'; drawMktChart(); r.todayText = text(); r.todayPaths = paths();
    mktState.tf = '1m'; drawMktChart(); r.monthText = text(); r.monthPaths = paths();

    /* both legs down */
    deskQuote = async () => ({ ok: false });
    reset(); await fetchMktSeries();
    mktState.tf = 'today'; drawMktChart(); r.bothText = text();
    return r;
  });

  expect(out.end2, 'the Today line follows the SECOND poll — a frozen one-shot would still end where the first left it').toBeGreaterThan(out.end1);
  expect(out.dailyCalls, 'the daily leg is fetched ONCE per index and reused across polls').toBe(out.indices);
  expect(out.intraCalls, 'while the intraday leg is pulled again on every poll').toBe(2 * out.indices);
  expect(out.todayText, 'Today, with only the intraday leg down, says the series is unavailable').toMatch(/Index series unavailable/);
  expect(out.monthText, '1M, on the leg that IS up, shows no failure notice').not.toMatch(/unavailable|Loading/);
  expect(out.monthPaths, '1M still draws its lines').toBeGreaterThan(out.todayPaths);
  expect(out.bothText, 'with both legs down the chart says so rather than loading forever').toMatch(/Index series unavailable/);
});

// S78 — The 1-minute Markets poll starts by itself at the bell (audit 2026-10-25, I3). It used to return without arming
// while the market was shut, and only a tab switch or "Refresh now" called it again, so a tab opened before 09:30 ET
// refreshed the index tiles every 5 minutes all session. On Playwright's clock (installed before navigation), with the
// fetches stubbed: from 09:25 ET nothing is asked while the market is shut, the market feed is asked within a minute of
// the open and then once a minute, and the all-feeds poll is re-armed on its open cadence at that moment.
test('S78: the 1-minute Markets poll starts by itself when the market opens', async ({ page, renderWitness }) => {
  renderWitness();
  test.setTimeout(60_000);
  await page.clock.install({ time: new Date('2026-10-19T13:25:00Z') });   // Monday 09:25 EDT, an ordinary session day
  await gotoDemo(page, '#mktTiles .mk-tile', 15000);
  await page.evaluate(() => {
    window.__s78 = { market: [], feed: 0 };
    window.refreshMarket = async () => { window.__s78.market.push(Date.now()); };
    window.refreshWbQuote = () => {}; window.renderMasthead = () => {};
    window.scheduleFeedPoll = () => { window.__s78.feed++; };
    window.scheduleMarketPoll();
  });
  const state = () => page.evaluate(() => ({ market: window.__s78.market.slice(), feed: window.__s78.feed }));
  await page.clock.runFor(4 * 60_000);                                   // 09:29
  let s = await state();
  expect(s.market, 'nothing is asked while the market is shut').toEqual([]);
  expect(s.feed, 'the all-feeds poll is left alone while shut').toBe(0);
  await page.clock.runFor(2 * 60_000 + 5_000);                           // 09:31:05
  s = await state();
  expect(s.market.length, 'the market feed is asked within a minute of the open').toBeGreaterThanOrEqual(1);
  expect(new Date(s.market[0]).toISOString() >= '2026-10-19T13:30:00Z', 'and not before the bell').toBe(true);
  expect(s.feed, 'the all-feeds poll is re-armed on its open cadence once, at the open').toBe(1);
  await page.clock.runFor(3 * 60_000);
  const s2 = await state();
  expect(s2.market.length - s.market.length, 'then once a minute').toBeGreaterThanOrEqual(2);
  expect(s2.market.length - s.market.length).toBeLessThanOrEqual(4);
  expect(s2.feed, 'and the all-feeds poll is not re-armed again').toBe(1);
});
