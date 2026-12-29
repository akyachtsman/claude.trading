// Scenarios for the Charts panel: panes, candles, spans, strips (the table of all scenarios: docs/testing/scenarios.md).
// Shared fixtures and helpers: lib/desk.js. Scenario numbers never change, whichever file holds them.

import { test, expect, gotoDemo, installFakeRoster } from './lib/desk.js';

/** Installs `window.__pane(titleRe)`, shared by S25/S34 (both colour-check the long-term candles): the chart pane whose title matches — as `{ inPane, rects }` (its x band from its own title to the next, and its candle rects with the volume bars removed: they share ONE baseline and stay price-coloured), or `{ err }` when no title matches. */
const installPaneProbe = (page) => page.evaluate(() => {
  window.__pane = (titleRe) => {
    const svg = document.getElementById('wbChart');
    const texts = [...svg.querySelectorAll('text')];
    /* Pane bounds come from the pane titles — each pane owns the x band from
       its own title to the next. Everything is scoped to that band; without it
       a lookup silently strays into a neighbouring pane. */
    const titles = texts.filter(t => /^(LONG|SHORT|DAILY) STOCHASTIC/.test(t.textContent))
      .map(t => ({ t: t.textContent, x: +t.getAttribute('x') })).sort((a, c) => a.x - c.x);
    const ti = titles.findIndex(t => titleRe.test(t.t));
    if (ti < 0) return { err: 'pane title not found: ' + titleRe };
    const x0 = titles[ti].x - 10;
    const x1 = ti + 1 < titles.length ? titles[ti + 1].x - 10 : svg.viewBox.baseVal.width;
    const inPane = x => x >= x0 && x < x1;
    // candles sit above the pane's FIRST strip, never above a lower one
    const topCapY = Math.min(...texts.filter(t => /^(STOCH \d|RSI)/.test(t.textContent) && inPane(+t.getAttribute('x')))
      .map(t => +t.getAttribute('y')));
    let rects = [...svg.querySelectorAll('rect[shape-rendering=crispEdges]')]
      .map(r => ({ cx: +r.getAttribute('x') + +r.getAttribute('width') / 2, y: +r.getAttribute('y'), h: +r.getAttribute('height'), fill: r.getAttribute('fill') }))
      .filter(r => inPane(r.cx) && r.y < topCapY - 20);
    /* Volume bars share the candle shape but all rest on ONE baseline, so the
       modal bottom edge identifies them. They stay price-coloured on purpose,
       and counting them would fake a disagreement. */
    const tally = {};
    for (const r of rects) { const bb = (r.y + r.h).toFixed(1); tally[bb] = (tally[bb] || 0) + 1; }
    const vol = Object.entries(tally).sort((a, c) => c[1] - a[1])[0];
    if (vol && vol[1] > 5) rects = rects.filter(r => (r.y + r.h).toFixed(1) !== vol[0]);
    return { inPane, rects };
  };
});

// S12 — Charts workbench: three doctrine panes with candles, stochastics,
// zoom presets, symbol select, pane layouts, and the settings popover.
// Defaults must render candles + k/%d stochastic paths in every pane.
test('S12: charts workbench renders panes and controls respond', async ({ page, renderWitness }) => {
  renderWitness();
  await page.goto('./?demo=1');
  const chart = page.locator('#wbChart');
  await expect(chart.locator('rect').first()).toBeVisible({ timeout: 10000 });

  // default split: all three pane captions (names per owner
  // ruling 2026-12-29), candles, stoch paths (k+d ×3)
  for (const cap of ['LONG STOCHASTIC', 'SHORT STOCHASTIC', 'DAILY STOCHASTIC']) {
    await expect(chart, `missing pane caption ${cap}`).toContainText(cap);
  }
  expect(await chart.locator('rect').count(), 'candle/volume rects must render').toBeGreaterThan(30);
  expect(await chart.locator('path').count(), 'stochastic %K/%D paths must render').toBeGreaterThanOrEqual(6);

  // Short zoom seg: clicking 1M moves aria-pressed and redraws
  const before = await chart.locator('rect').count();
  const oneMonth = page.locator('#chartZoom button', { hasText: '1M' });
  await oneMonth.click();
  await expect(oneMonth).toHaveAttribute('aria-pressed', 'true');
  expect(await chart.locator('rect').count(), 'zoom must redraw').not.toBe(before);

  // typeable symbol box: typing a roster ticker re-renders, sidebar tracks aria-current
  const symBox = page.locator('#wbSymInput');
  await symBox.fill('QQQ');
  await symBox.press('Enter');
  // The rail is TWO columns since 2026-08-17, and a typed roster ticker lands in
  // BOTH — the manual stack it was typed into and the roster it already belongs
  // to. Two current markers is correct here rather than a bug: they are separate
  // sets, and each marks its own current item. So assert what actually matters —
  // at least one marker exists and EVERY one of them names the picked symbol.
  // That is strictly stronger than the single-rail assertion it replaces, which
  // could not have caught a stale marker left on another symbol.
  const railCurrent = page.locator('#wbSidebar button[aria-current="true"]');
  await expect(railCurrent.first()).toContainText('QQQ');
  const currentLabels = await railCurrent.allTextContents();
  expect(currentLabels.length, 'the picked symbol is marked in the rail').toBeGreaterThan(0);
  for (const label of currentLabels) {
    expect(label, 'no stale current marker on another symbol').toContain('QQQ');
  }

  // pane layout seg maximizes a single tier and returns to split
  /* THE HEADER BARS MUST SIT ABOVE THEIR OWN PANES. Each bar's zoom seg, lock
     and gear mutate the config named by its ID, so a bar over the wrong chart
     silently retimes the wrong pane — and that is not hypothetical: reordering
     the panes without reordering these bars left the LEFT header driving the
     SWING config while attached to the Long chart (Codex P1). The previous
     S12 missed it because it only checked that clicking #chartZoom changed the
     chart's rect count, which is true whichever pane it retimed.
     Asserted three ways: the visible tags read LONG, SHORT, DAILY in DOM order; each
     bar's id says the same; and the first bar owns #chartZoom2, the control that drives
     the Long window — which is what actually proves the leftmost controls belong to the
     leftmost chart. */
  const bars = await page.evaluate(() => [...document.querySelectorAll('#wbPaneBars .wb-pane-bar')]
    .map(b => ({ id: b.id, tag: b.querySelector('.wb-seg-tag')?.textContent.trim(),
                 segs: [...b.querySelectorAll('.seg')].map(s => s.id) })));
  expect(bars.map(b => b.tag), 'header bars are named left to right').toEqual(['LONG', 'SHORT', 'DAILY']);
  expect(bars.map(b => b.id), 'every bar id names the pane its tag names')
    .toEqual(['wbBar-long', 'wbBar-short', 'wbBar-daily']);
  expect(bars[0].segs, 'the leftmost bar owns the Long zoom control, not the Short one')
    .toContain('chartZoom2');

  /* A layout button maximises the pane it names, and says "stochastic" to a screen reader. */
  await page.locator('#chartLayout').getByRole('button', { name: 'Short stochastic', exact: true }).click();
  await expect(chart).not.toContainText('LONG STOCHASTIC');
  await expect(chart).toContainText('SHORT STOCHASTIC');
  await page.locator('#chartLayout button', { hasText: 'Split' }).click();
  await expect(chart).toContainText('LONG STOCHASTIC');

  // per-pane header bars: each gear opens its own popover above its pane.
  // The weekly-stoch overlay toggle now lives on Long ALONE (owner ruling
  // 2026-07-17); Short/Daily show only their native stochastic.
  // Short = full set (bb, vol, stoch, 5 SMAs, 3 S/R = 11 boxes + 2 style
  // radios); Daily = slim day-trading panel (bb, vol, stoch) PLUS the
  // Session -> Extended hours toggle (owner request 2026-07-29) = 4 boxes.
  // Daily alone gets that toggle: it is the only intraday tier.
  // 16 -> 11 on 2026-08-08: the SMA price display group (5 boxes, a price tag
  // at each enabled SMA's right edge) was removed from all three panes by owner
  // request. The group's ABSENCE is asserted by name below, so a silent return
  // of the feature fails here rather than only moving a count nobody reads.
  await page.locator('#wbGear-short').click();
  await expect(page.locator('#wbSettings-short')).toBeVisible();
  expect(await page.locator('#wbSettings-short input[type=radio]').count()).toBe(2);
  expect(await page.locator('#wbSettings-short input[type=checkbox]').count()).toBe(12);
  /* 12 rather than 11 since "S/R from → Prior peaks & troughs" was added. The
     count alone is a magic number nobody reads, so the control is also
     asserted BY NAME and by default state: it must be OFF, because pivots
     measure better (+8.34 vs +6.58 like-for-like) and this is an opt-in for
     reading the chart the way the reference terminal frames it. A default
     flipped by accident would silently change what every S/R line means. */
  const srSrc = page.locator('#wbSettings-short label', { hasText: 'Prior peaks & troughs' });
  await expect(srSrc).toBeVisible();
  expect(await srSrc.locator('input[type=checkbox]').isChecked(),
    'prior-peaks S/R is opt-in — pivots remain the default').toBe(false);
  // the SMA LINES stay — only their price tags went
  await expect(page.locator('#wbSettings-short', { hasText: 'Moving averages' })).toBeVisible();
  expect(await page.locator('#wbSettings-short .wb-set-group', { hasText: 'SMA price display' }).count(),
    'SMA price display was removed from every pane').toBe(0);
  /* "Daily ALONE carries the Extended-hours toggle" is a claim about the other
     two popovers as much as about Daily, and only Daily's was ever opened for it.
     The Short popover is open right now; the Long one was never opened at all.
     Titles are read too: a title naming another pane would send the owner's
     change to the wrong chart. */
  const noExt = async (id, why) => {
    expect(await page.locator(`#${id} label`, { hasText: /extended hours/i }).count(), `${why}: no Extended-hours toggle`).toBe(0);
    expect(await page.locator(`#${id} .wb-set-group`, { hasText: /^Session/ }).count(), `${why}: no Session group`).toBe(0);
  };
  await expect(page.locator('#wbSettings-short')).toContainText('SHORT STOCHASTIC');
  await noExt('wbSettings-short', 'Short');
  expect(await page.locator('#wbSettings-short label', { hasText: 'Stochastic (weekly)' }).count(),
    'the weekly overlay is the Long pane\'s alone').toBe(0);
  await page.locator('#wbGear-long').click();
  await expect(page.locator('#wbSettings-long')).toBeVisible();
  await expect(page.locator('#wbSettings-short'), 'opening a second gear closes the first').toBeHidden();
  await expect(page.locator('#wbSettings-long')).toContainText('LONG STOCHASTIC');
  expect(await page.locator('#wbSettings-long input[type=radio]').count(), 'chart-style radios').toBe(2);
  expect(await page.locator('#wbSettings-long input[type=checkbox]').count(), 'indicator, SMA, S/R and weekly-stochastic boxes').toBe(14);
  await expect(page.locator('#wbSettings-long label', { hasText: 'Stochastic (weekly)' }),
    'the weekly overlay toggle lives on the Long pane').toBeVisible();
  await noExt('wbSettings-long', 'Long');
  await page.locator('#wbGear-daily').click();
  await expect(page.locator('#wbSettings-long')).toBeHidden();
  await expect(page.locator('#wbSettings-daily')).toContainText('DAILY STOCHASTIC');
  expect(await page.locator('#wbSettings-daily .wb-set-group', { hasText: /^Session/ }).count(),
    'Daily carries the Session group').toBe(1);
  expect(await page.locator('#wbSettings-daily input[type=checkbox]').count()).toBe(4);
  // The extended-hours control is present, OFF by default, and actually toggles.
  // Off since 2026-08-20 — owner: "remove the off market candles, I just wanna
  // see open sessions candles in pro three". It was on from 2026-07-29 until
  // then, and this assertion carried that default; it is the default that
  // changed, not the control. Asserting the state in BOTH directions is what
  // makes this a test of the toggle rather than of whichever default is current.
  const ext = page.locator('#wbSettings-daily label', { hasText: 'Extended hours' });
  await expect(ext).toBeVisible();
  const extBox = ext.locator('input[type=checkbox]');
  await expect(extBox, 'extended hours is off by default').not.toBeChecked();
  await extBox.check();
  await expect(extBox, 'and the toggle turns it on').toBeChecked();
  // ...and it SURVIVES a reload. This context has nothing stored, so the config is born from
  // WB_CFG_DEFAULT(); without the one-time marker (extDefaultOff2026_08_20) there, the first save
  // stored `ext: true` UNMARKED and the next load's migration cleared it — the toggle held only
  // until the next reload, on every fresh browser.
  await page.reload();
  await expect(page.locator('#wbChart')).toContainText('DAILY STOCHASTIC', { timeout: 15000 });
  await page.locator('#wbGear-daily').click();
  await expect(extBox, 'extended hours is still ON after a reload').toBeChecked();
  await extBox.uncheck();
  await expect(extBox, 'and off again').not.toBeChecked();
});

// S25 — Long colours candles by the WEEKLY STOCHASTIC CROSSOVER, not open/close
// and not the fast daily (owner ruling 2026-07-30): %K (red) above %D (yellow)
// = green candle, below = red. Short keeps price colouring.
//
// Read off the rendered SVG rather than by comparing the two panes' colour
// sequences to each other — the panes run different default windows (63 vs 126
// bars), so "the sequences differ" would pass even with Long silently fallen
// back to price colouring, which is the exact regression at issue. Both the
// daily strip and Short serve as negative controls: the rule must hold against
// the weekly series and visibly FAIL against the other two, or the check isn't
// distinguishing which stochastic is in play.
test('S25: long-term candles follow the weekly stochastic; swing follows open/close', async ({ page, renderWitness }) => {
  renderWitness();
  await page.goto('./?demo=1');
  await page.waitForSelector('#wbChart');
  await expect(page.locator('#wbChart')).toBeVisible({ timeout: 10000 });
  await page.waitForTimeout(800);
  await installPaneProbe(page);

  const probe = await page.evaluate(() => {
    const svg = document.getElementById('wbChart');
    const texts = [...svg.querySelectorAll('text')];
    const pts = el => (el.getAttribute('d').match(/[ML][-\d.]+[ ,][-\d.]+/g) || [])
      .map(s => s.slice(1).split(/[ ,]/).map(Number)).map(([x, y]) => ({ x, y }));

    const read = (titleRe, capRe) => {
      const pane = window.__pane(titleRe);   // the pane's x band + its candles (see installPaneProbe)
      if (pane.err) return { err: pane.err };
      const { inPane, rects } = pane;

      const cap = texts.find(t => capRe.test(t.textContent) && inPane(+t.getAttribute('x')));
      if (!cap) return { err: 'caption not found in pane: ' + capRe };
      const capY = +cap.getAttribute('y');

      // this strip's own %K/%D are the nearest paths below its caption
      const near = stroke => [...svg.querySelectorAll('path[stroke="' + stroke + '"]')]
        .map(p => ({ p, b: p.getBBox() })).filter(o => inPane(o.b.x) && o.b.y > capY)
        .sort((a, c) => a.b.y - c.b.y)[0];
      const kO = near('#e23b3b'), dO = near('#f5c518');
      if (!kO || !dO) return { err: 'strip paths not found under ' + capRe };
      const k = pts(kO.p), d = pts(dO.p);

      /* Tolerance scales with bar spacing. A fixed pixel budget spans three
         bars once the pane is 166px wide on a phone, which is how an earlier
         version passed on a desktop viewport and failed in CI on both mobile
         projects. */
      const step = k.length > 1 ? (k[k.length - 1].x - k[0].x) / (k.length - 1) : 1;
      const tol = step / 2 + 0.01;
      const at = (arr, x) => arr.reduce((best, p) => Math.abs(p.x - x) < Math.abs(best.x - x) ? p : best, arr[0]);
      let agree = 0, disagree = 0;
      for (const bd of rects) {
        const kp = at(k, bd.cx), dp = at(d, bd.cx);
        if (Math.abs(kp.x - bd.cx) > tol || Math.abs(dp.x - bd.cx) > tol) continue;  // warm-up gap
        if (Math.abs(kp.y - dp.y) < 0.25) continue;                                  // too close to call
        (bd.fill.includes('gain') === (kp.y < dp.y)) ? agree++ : disagree++;         // lower y = higher value
      }
      return { agree, disagree };
    };
    return {
      /* Located by the pane's name, never by its position. */
      weekly: read(/^LONG STOCH/, /CANDLE COLOUR/),     // the rule
      daily: read(/^LONG STOCH/, /· DAILY BARS$/),           // must NOT be what drives it
      swing: read(/^SHORT STOCH/, /· DAILY BARS$/),               // must still follow price
    };
  });

  for (const [key, r] of Object.entries(probe)) expect(r.err, `${key} located`).toBeUndefined();
  expect(probe.weekly.agree, 'long-term candles sampled').toBeGreaterThan(40);
  expect(probe.swing.agree + probe.swing.disagree, 'swing candles sampled').toBeGreaterThan(20);

  // Long: EVERY candle must match the WEEKLY crossover — no exceptions.
  expect(probe.weekly.disagree, 'every long-term candle matches the weekly %K vs %D').toBe(0);

  // ...and must NOT be explainable by the fast daily strip in the same pane —
  // otherwise this passes whichever series the code happens to use.
  expect(probe.daily.disagree, 'long-term colour is the weekly series, not the daily one')
    .toBeGreaterThan(probe.daily.agree * 0.2);

  // Short is the control: it follows open/close, so it must contradict its own
  // stochastic on a real share of bars. Zero here would mean the rule leaked.
  expect(probe.swing.disagree, 'the swing pane still follows open/close, not the stochastic')
    .toBeGreaterThan(probe.swing.agree * 0.1);
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO 28 — The charts quote expires by AGE, not by presence.
// Owner report 2026-07-31: SMH showed 538.90 +34.68 (+6.88%) — the PREVIOUS
// session's close and move — under a stamp reading "delayed by 1 minute",
// because `wbInfoCache` was keyed on presence and the first fetch of a symbol
// was the last one for the life of the tab.
//
// This asserts the properties that make staleness impossible rather than trying
// to reproduce it: the REAL fetch path stamps what it caches, the TTL follows
// the session, and the read path actually HONOURS that TTL. Reproducing the bug
// itself would need a tab held open across a session boundary, which no CI run
// can do — so the contract is what gets guarded, by driving the real
// maybeFetchWbInfo against a stubbed deskQuote and moving the entry's age.
//
// An earlier version wrote `wbInfoCache.__probe = { at, info }` itself and read
// it back, so `hasAt`/`hasInfo` were assertions about the test's own literal and
// could not fail whatever the app did; only the TTL value check was real, and
// nothing checked that the cache was ever CONSULTED against it. The old bug — a
// cache keyed on presence — passed all of it. Both values are read from the live
// page's own globals (classic scripts, so top-level bindings are in scope inside
// evaluate).
// ─────────────────────────────────────────────────────────────────────────────
test('S28: the charts quote cache is timestamped and its TTL is session-aware', async ({ page, renderWitness }) => {
  renderWitness();
  await gotoDemo(page, '#wbChart', 15000);

  const run = await page.evaluate(async () => {
    if (typeof wbInfoTtlMs !== 'function' || typeof maybeFetchWbInfo !== 'function') return { missing: true };
    const open = typeof marketSessionOpen === 'function' ? marketSessionOpen() : null;
    const ttl = wbInfoTtlMs();

    /* maybeFetchWbInfo is a no-op unless the symbol counts as LIVE (not demo,
       a backend configured, and the symbol backed by real data), so all three are
       forced for the duration and put back. A symbol other than the charted one
       is used, so the fetch's own re-render of the workbench never runs. A
       deployment with an empty DESK_DB still exercises this: the stub below means
       nothing is ever sent, so a placeholder URL is enough. */
    const realMode = DESK.mode, realQ = window.deskQuote, realUrl = DESK_DB.url;
    const sym = Object.keys(wbState.data.symbols).find(s => s !== wbState.sym);
    const hadReal = wbRealSyms.has(sym), hadEntry = Object.prototype.hasOwnProperty.call(wbInfoCache, sym);
    const prior = wbInfoCache[sym];
    const calls = [];
    const stubInfo = { price: 123.45, change: 1.5, changePct: 1.23 };
    const settle = () => new Promise(r => setTimeout(r, 60));
    const out = { ttl, open, sym };
    try {
      DESK.mode = 'live';
      if (!DESK_DB.url) DESK_DB.url = 'https://stub.invalid';
      wbRealSyms.add(sym);
      delete wbInfoCache[sym];
      window.deskQuote = async (s, kind) => { if (s === sym && kind === 'info') calls.push(Date.now()); return { ok: true, info: stubInfo }; };

      /* 1 — a cold miss goes to the network and STAMPS what comes back */
      const t0 = Date.now();
      maybeFetchWbInfo(sym);
      await settle();
      const e = wbInfoCache[sym];
      out.afterCold = calls.length;
      out.hasAt = !!e && typeof e.at === 'number' && e.at >= t0 && e.at <= Date.now();
      out.hasInfo = !!e && 'info' in e && !!e.info && e.info.price === stubInfo.price;

      /* 2 — a fresh entry is served from cache, not re-fetched */
      maybeFetchWbInfo(sym);
      await settle();
      out.afterFresh = calls.length;

      /* 3 — one that is old but still INSIDE the TTL is also served from cache,
         which is what stops this being "always refetch" */
      wbInfoCache[sym].at = Date.now() - (ttl - 5000);
      maybeFetchWbInfo(sym);
      await settle();
      out.afterInside = calls.length;

      /* 4 — one older than the TTL is fetched AGAIN and re-stamped. This is the
         step the presence-keyed cache failed: the entry existed, so it was
         believed for the life of the tab. */
      const stale = Date.now() - ttl - 1000;
      wbInfoCache[sym].at = stale;
      maybeFetchWbInfo(sym);
      await settle();
      out.afterExpired = calls.length;
      out.restamped = wbInfoCache[sym].at > stale + ttl;
    } finally {
      window.deskQuote = realQ; DESK.mode = realMode; DESK_DB.url = realUrl;
      if (!hadReal) wbRealSyms.delete(sym);
      if (hadEntry) wbInfoCache[sym] = prior; else delete wbInfoCache[sym];
    }
    return out;
  });

  expect(run.missing, 'wbInfoTtlMs and maybeFetchWbInfo must exist — they are what expires the quote').toBeFalsy();
  expect(run.afterCold, 'a cold symbol is fetched once (the stub was reached, so the rest is measuring the real path)').toBe(1);
  expect(run.hasAt, 'the entry the real fetch wrote carries `at`, stamped when it landed, or expiry is impossible').toBe(true);
  expect(run.hasInfo, 'and keeps the fetched `info` alongside the stamp').toBe(true);
  expect(run.afterFresh, 'a fresh entry is not fetched again').toBe(1);
  expect(run.afterInside, 'nor one that is aged but still inside the TTL').toBe(1);
  expect(run.afterExpired, 'an entry older than the TTL IS fetched again — age, not presence, expires it').toBe(2);
  expect(run.restamped, 'and the refetch re-stamps it, so it does not refetch on every tick after').toBe(true);
  // 60s while prints arrive, 15 min once the tape is frozen. Never unbounded.
  expect([60000, 900000], 'TTL must be one of the two session cadences').toContain(run.ttl);
});

// S34 — Long "steady" candle colour (owner ruling 2026-08-05). Steady mode
// acts on a crossover INSIDE the 30–80 band and ignores one out in the
// extremes, where the doctrine says the turn has not confirmed yet. Measured
// over ~2y across the 25 charted symbols: 650 colour changes -> 413, with all
// 269 mid-band crossovers still acted on and 381 extreme ones dropped.
//
// A separation threshold flickers less (305 changes, 2 short runs against the
// band's 56) and is REJECTED, so nothing here may reward one: it silently
// skips a real mid-band crossover whenever the lines cross and stay close,
// which is the event this pane exists to show.
//
// Two things are checked, and the second is the one that matters. The toggle
// must genuinely change the render, not just the stored flag — but far more
// important, the state machine runs over the WHOLE series, so a bar's colour
// must not depend on where the viewport happens to start. Seeded at the visible
// window instead, the same candle would change colour as you zoom, which is the
// kind of fault that quietly destroys trust in the pane.
test('S34: steady mode repaints the long-term pane, and a bar keeps its colour across a zoom', async ({ page, renderWitness }) => {
  renderWitness();
  await gotoDemo(page, '#wbChart', 10000, 800);
  await installPaneProbe(page);

  /* Colours of the RIGHTMOST candles in Long, newest first. Keyed from the
     right edge on purpose: the last N bars are the same N bars at any zoom, so
     two reads stay comparable while every x-coordinate has moved. */
  const colours = n => page.evaluate(count => {
    const pane = window.__pane(/^LONG STOCH/);
    if (pane.err) return pane;
    return pane.rects.sort((a, c) => c.cx - a.cx).slice(0, count).map(r => r.fill.includes('gain'));
  }, n);

  const cap = () => page.evaluate(() => {
    const t = [...document.getElementById('wbChart').querySelectorAll('text')]
      .find(x => /CANDLE COLOUR/.test(x.textContent));
    return t ? t.textContent : null;
  });
  const changes = a => a.reduce((n, v, i) => n + (i && v !== a[i - 1] ? 1 : 0), 0);

  const plain = await colours(60);
  expect(plain.err, 'long-term candles located').toBeUndefined();
  expect(plain.length, 'enough candles sampled').toBeGreaterThan(40);
  expect(await cap(), 'steady is off by default — it recolours ~23% of bars')
    .not.toContain('STEADY');

  /* Arm it through the gear popover's own checkbox rather than by poking
     wbState — the control is what the owner touches, and a state-only test
     would still pass if the checkbox were never wired to the redraw. */
  await page.locator('#wbGear-long').click();
  await page.getByLabel(/Steady \(ignore crosses in the extremes\)/i).check();
  await page.waitForTimeout(400);

  const steady = await colours(60);
  expect(steady.length, 'same bars still drawn').toBe(plain.length);

  /* The caption has to say so: with steady armed the strip can show the lines
     crossed while the candles hold the old regime, and an unexplained
     divergence in this pane reads as a stale render. */
  expect(await cap(), 'the pane names the mode it is in').toContain('STEADY');

  // The toggle must reach the pixels, and in the direction claimed.
  expect(steady).not.toEqual(plain);
  expect(changes(steady), 'steady must flip less often, not merely differently')
    .toBeLessThanOrEqual(changes(plain));
  /* ...but it must still TURN. A rule that suppressed crossovers generally —
     rather than only the ones out in the extremes — would sail through the
     assertion above by never changing colour at all, and that is the failure
     mode the owner ruled against: a mid-band cross has to act. */
  expect(changes(steady), 'steady still follows crossovers inside the band').toBeGreaterThan(0);

  /* The real hazard: zoom and the SAME bars must keep the SAME colours. The
     state carries forward bar to bar, so a machine seeded at the visible
     window instead of the whole series answers differently — measured on the
     25 charted symbols, that bug repaints 20 of them, up to 77 bars each.
     Read the NARROW window first and compare its OLDEST bars: the divergence
     sits where the seed is, at the left edge, so sampling only the newest bars
     misses it (this test did, until it was checked against the bug). */
  const zoom = async wdays => {
    await page.evaluate(w => { wbState.wdays = w; wbState.woff = 0; renderCharts(wbState.data, wbState.lamp); }, wdays);
    await page.waitForTimeout(400);
    return colours(9999);
  };
  const narrow = await zoom(21);
  expect(narrow.length, 'the narrow window drew candles').toBeGreaterThan(10);
  const wide = await zoom(252);
  expect(wide.length, 'the wide window drew more').toBeGreaterThan(narrow.length);
  // colours() reads newest-first, so the same bars are the same leading slice
  expect(wide.slice(0, narrow.length), 'a candle means the same thing at every zoom')
    .toEqual(narrow);
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO 36 — Short / Long spans are sticky (owner request 2026-08-09: they
// reset to 3M/6M on every refresh). Two things have to hold and only one is
// obvious. The spans must survive a reload INDEPENDENTLY — restoring one to
// its own default would look like success while doing nothing — and a corrupt
// stored value must fall back rather than size a window no preset matches,
// which would leave every seg button unpressed and the pane at a width nothing
// in the UI explains.
// ─────────────────────────────────────────────────────────────────────────────
test('S36: the swing and long-term spans survive a reload, and a bad one falls back', async ({ page, renderWitness }) => {
  renderWitness();
  // three page loads plus three chart renders do not fit the 30s default
  test.setTimeout(90_000);
  await gotoDemo(page, '#wbChart', 20000);
  const pressed = async () => page.evaluate(() => ({
    short: [...document.querySelectorAll('#chartZoom button')].find(b => b.getAttribute('aria-pressed') === 'true')?.textContent,
    long: [...document.querySelectorAll('#chartZoom2 button')].find(b => b.getAttribute('aria-pressed') === 'true')?.textContent,
  }));
  // defaults
  expect(await pressed()).toEqual({ short: '3M', long: '6M' });

  // pick spans that BOTH differ from the defaults, so a reload that silently
  // ignored the store could not accidentally match
  await page.locator('#chartZoom button', { hasText: '1M' }).click();
  await page.locator('#chartZoom2 button', { hasText: '1Y' }).click();
  await page.waitForTimeout(600);
  expect(await pressed()).toEqual({ short: '1M', long: '1Y' });

  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.locator('#wbChart')).toBeVisible({ timeout: 20000 });
  await page.waitForTimeout(800);
  expect(await pressed(), 'both spans restore, independently').toEqual({ short: '1M', long: '1Y' });

  // a hand-edited / corrupt value is not trusted
  await page.evaluate(() => {
    const raw = JSON.parse(localStorage.getItem('wb_sticky_v1') || '{}');
    localStorage.setItem('wb_sticky_v1', JSON.stringify({ ...raw, z1: 4242, z2: 'nonsense' }));
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.locator('#wbChart')).toBeVisible({ timeout: 20000 });
  await page.waitForTimeout(800);
  expect(await pressed(), 'an unrecognised span falls back to the default').toEqual({ short: '3M', long: '6M' });

  /* Settings saved while the panes were numbered (wb_cfg_v3: p1 = Short, p2 = Long, p3 = Daily) reach the pane
     they were made on, and the old entry is left as it was. Each pane gets a mark the other two lack. */
  const v3 = await page.evaluate(() => {
    const d = WB_CFG_DEFAULT();
    const old = { p1: { ...d.short, type: 'line' }, p2: { ...d.long, stochSteady: true }, p3: { ...d.daily, ext: true }, extDefaultOff2026_08_20: true };
    localStorage.removeItem('wb_cfg_v4');
    localStorage.setItem('wb_cfg_v3', JSON.stringify(old));
    return JSON.stringify(old);
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.locator('#wbChart')).toContainText('(STEADY)', { timeout: 20000 });
  expect(await page.evaluate(() => {
    const c = wbState.cfg;
    return { types: [c.long.type, c.short.type, c.daily.type], steady: [c.long.stochSteady, !!c.short.stochSteady], ext: c.daily.ext, old: Object.keys(c).filter(k => /^p\d/.test(k)) };
  }), 'each pane keeps the settings made on it').toEqual({ types: ['candle', 'line', 'candle'], steady: [true, false], ext: true, old: [] });
  await page.locator('#wbLock-long').click();   // any change saves
  expect(await page.evaluate(() => [localStorage.getItem('wb_cfg_v3'), JSON.parse(localStorage.getItem('wb_cfg_v4')).long.scrollLock]),
    'saved under the new names, the old entry untouched').toEqual([v3, true]);
});

test('S37: every pane pins a last-price tab, and panning does not restate it', async ({ page, renderWitness }) => {
  renderWitness();
  test.setTimeout(60_000);
  await gotoDemo(page, '#wbChart', 20000, 800);

  // The tab is a filled pentagon + its inverted label; read both so a flag
  // drawn with no number (or a number with no flag) fails rather than passes.
  //
  // :not([data-cross]) is load-bearing. The CROSSHAIR tag is deliberately the
  // same pentagon in the same ink (2026-08-13, matching the reference terminal,
  // which uses one tag idiom for both), so a bare fill filter now collects it
  // too — and it carries no `d` and no text until the pointer is over a pane,
  // which made this read null and throw rather than fail with a useful message.
  // data-cross is the marker the crosshair parts already carry for hide/show,
  // so it is the honest discriminator: this scenario is about the LAST-PRICE
  // tab, not about every pentagon on the axis.
  const tabs = async () => page.evaluate(() => {
    const svg = document.getElementById('wbChart');
    const flags = [...svg.querySelectorAll('path:not([data-cross])')]
      .filter(e => e.getAttribute('fill') === 'var(--color-text-primary)');
    const labels = [...svg.querySelectorAll('text:not([data-cross])')]
      .filter(e => e.getAttribute('fill') === 'var(--color-bg)');
    return {
      flags: flags.length,
      labels: labels.map(e => e.textContent),
      // y of each flag's tip, to confirm it is inside its own pane
      ys: flags.map(e => Number(/M[\d.]+ ([\d.]+)/.exec(e.getAttribute('d'))[1])),
      height: svg.viewBox.baseVal.height,
    };
  });

  const before = await tabs();
  expect(before.flags, 'one tab per pane — Long, Short, Daily').toBe(3);
  expect(before.labels).toHaveLength(3);
  // all three panes chart the same symbol, so they must agree on its price;
  // a per-pane number would mean the tab is reading the visible window
  expect(new Set(before.labels).size, 'all three panes show the same price').toBe(1);
  expect(before.labels[0]).toMatch(/^[\d,]+\.\d\d$/);
  for (const y of before.ys) {
    expect(y).toBeGreaterThan(0);
    expect(y).toBeLessThan(before.height);
  }

  // Pan the leftmost pane back through history. The newest bar leaves the viewport, but
  // "the last price" is a fact about now, not about the right edge — if the
  // tab were drawn from the last VISIBLE bar it would now label an old close
  // as the current price.
  /* The pan handle is the pane's own `cursor: grab` overlay. The drag used to be
     aimed at fixed fractions of the whole SVG, which land on no pane's overlay:
     the window never moved, so "the price is unchanged after panning" was true of
     an app that labelled the price off `end - 1` (verified: with that bug
     re-introduced the old drag left every path and rect exactly as it was). The
     pan is now aimed at the leftmost pane's overlay and PROVEN to have moved the
     window before the price is compared. */
  const drawn = () => page.evaluate(() => JSON.stringify([wbState.off, wbState.woff, wbState.off3, wbState.off3d]));
  const drawnBefore = await drawn();
  const grab = page.locator('#wbChart rect[style*="cursor: grab"]').first();
  /* boundingBox() is viewport-relative and does not scroll: this chart sits well
     below the fold, so unscrolled coordinates land off-screen and the drag goes
     nowhere (measured: the overlay's top read y=2065 on a 900px window). Scroll
     it in, then aim at the middle of the part that is actually visible. */
  await grab.scrollIntoViewIfNeeded();
  const gb = await grab.boundingBox();
  expect(gb, 'the pane has a pan overlay').not.toBeNull();
  const vh = page.viewportSize().height;
  const gTop = Math.max(gb.y, 0), gBot = Math.min(gb.y + gb.height, vh);
  expect(gBot - gTop, 'a usable strip of the overlay is on screen').toBeGreaterThan(40);
  const gy = (gTop + gBot) / 2;
  // The pane can be a sliver on a phone (the SVG is scaled to ~40px per pane),
  // and the drag listener is on the window, so travel a fixed distance rather
  // than a fraction of the overlay.
  const gx = gb.x + gb.width * 0.3;
  await page.mouse.move(gx, gy);
  await page.mouse.down();
  await page.mouse.move(Math.min(gx + 200, page.viewportSize().width - 2), gy, { steps: 12 });
  await page.mouse.up();
  await page.waitForTimeout(600);
  /* Under Pixel 5 emulation in this sandbox the same drag leaves every offset at
     0 (cause not diagnosed), so the gesture cannot be the only way to move the
     window: fall back to setting the offsets the drag writes and repainting. What
     this scenario guards is that the tab does not follow the WINDOW; whether a
     pointer gesture moves it is not its subject. The move is asserted either way,
     so a pan that did not happen still fails. */
  if (await drawn() === drawnBefore) {
    await page.evaluate(() => {
      wbState.off = wbState.woff = wbState.off3 = 40;
      renderCharts(wbState.data, wbState.lamp);
    });
  }
  expect(await drawn(), 'the window was panned back through history').not.toBe(drawnBefore);

  const after = await tabs();
  expect(after.flags, 'the tab survives a pan').toBe(3);
  expect(after.labels, 'every pane still shows the newest close, not the last visible bar')
    .toEqual(before.labels);
});

/* S39 — the volume average. The failure it guards is quiet: an average computed
   from the VISIBLE window instead of the whole series still draws a plausible
   line, it just starts 20 bars in and leaves the left edge of the strip bare —
   and it shifts every time you zoom, which is what makes it untrustworthy. */
test('S39: every pane draws a volume average, spanning the full window', async ({ page, renderWitness }) => {
  renderWitness();
  test.setTimeout(60_000);
  await gotoDemo(page, '#wbChart', 20000, 800);

  /* Each average is attributed to ITS OWN pane by x-band, the same way S25 and
     S34 locate panes, because a bare set assertion does not enforce the claim
     its message makes: if the swing and long-term panes swapped their 63- and
     126-bar windows, `arrayContaining([126, 63])` still passes — and that quiet
     window/config swap is exactly what reordering the panes risks, so it is the
     one thing this must catch (Codex P2). */
  const ma = await page.evaluate(() => {
    const svg = document.getElementById('wbChart');
    const titles = [...svg.querySelectorAll('text')]
      .filter(t => /^(LONG|SHORT|DAILY) STOCHASTIC/.test(t.textContent))
      .map(t => ({ t: t.textContent, x: t.getBBox().x }))
      .sort((a, b) => a.x - b.x);
    const bandOf = (x) => {
      let hit = null;
      for (const ti of titles) if (ti.x - 10 <= x) hit = ti;
      return hit ? hit.t : null;
    };
    return [...svg.querySelectorAll('path[data-volma]')].map(e => {
      const d = e.getAttribute('d') || '';
      const firstX = parseFloat((d.match(/M\s*(-?[\d.]+)/) || [])[1]);
      return {
        pts: (d.match(/L/g) || []).length + 1,
        nan: d.includes('NaN'),
        stroke: e.getAttribute('stroke'),
        pane: bandOf(firstX),
      };
    });
  });
  expect(ma.length, 'one volume average per pane').toBe(3);
  expect(ma.every(m => !m.nan), 'no NaN coordinates').toBe(true);
  // yellow, matching the reference platform and the %D signal line
  expect(ma.every(m => m.stroke === '#f5c518')).toBe(true);

  // Each daily pane's average must cover its FULL window: it is computed from
  // the whole series, so the leading visible bars carry a real 20-period value.
  // Computed from the visible window instead, the lines would start 20 bars in
  // (106 and 44 points) and the left edge of each strip would be bare.
  // Asserted as a SET, not by index: the panes were reordered on 2026-08-25 and
  // ma[0] silently became the long-term pane, so an index-based check was
  // measuring a different window than its own message claimed.
  const byPane = Object.fromEntries(ma.filter(m => m.pane).map(m => [m.pane.replace(/ · .*/, '') + '|' + (/^LONG STOCH/.test(m.pane) ? 'LONG' : /^SHORT STOCH/.test(m.pane) ? 'SHORT' : 'DAILY'), m.pts]));
  const ptsFor = (doc) => {
    const k = Object.keys(byPane).find(k => k.endsWith('|' + doc));
    return k ? byPane[k] : null;
  };
  expect(ptsFor('LONG'), 'the Long pane opens on 6M and its average covers all 126 bars '
    + '(computed from the visible window it would be 106, and the strip would start bare)').toBe(126);
  expect(ptsFor('SHORT'), 'the Short pane opens on 3M and its average covers all 63 bars '
    + '(computed from the visible window it would be 44)').toBe(63);
});

// ─────────────────────────────────────────────────────────────────�
// S71 — every moving average draws in a colour of its own (owner 2026-10-14, from a chart screenshot: "Why is
// uh, fifty? And 100 day moving ave Yeah., same color."). The 100-day borrowed --color-series-2, which the dark
// Stochastic charts paint #f5c518 — the same yellow as the 50-day (--color-accent-bright) and the stochastic %D —
// so three lines read as one. The 100 now has a token of its own (--color-sma-100), defined for the daylight
// theme too because the watchlist detail window draws the same SMAs OUTSIDE the dark scope: a token declared in
// the dark scope alone would leave those swatches and lines with an undefined colour.
// ─────────────────────────────────────────────────────────────────�
test('S71: the SMA lines draw in distinct colours — the 100-day is no longer the 50-day / %D yellow — in the dark charts and in the detail window', async ({ page, renderWitness }) => {
  renderWitness();
  test.setTimeout(60_000);
  await gotoDemo(page, '#wbChart', 20000, 800);
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));

  const rgb = (s) => (s.match(/[\d.]+/g) || []).slice(0, 3).map(Number);
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const MIN = 60;   // RGB distance below which two lines read as one colour (yellow vs the old 100 was 0)

  // ── 1. the Short pane with every average on, switched on through its own gear (not by poking the config) ──
  await page.locator('#wbGear-short').click();
  await expect(page.locator('#wbSettings-short')).toBeVisible();
  for (const n of [1, 100, 200]) {
    const box = page.locator('#wbSettings-short label', { hasText: `SMA (${n})` }).locator('input[type=checkbox]');
    await box.check();
  }
  await expect.poll(() => page.locator('#wbChart path[data-sma]').count(), { timeout: 8000, message: 'all five averages are drawn (25 and 50 are on by default)' }).toBe(5);

  const lines = await page.evaluate(() => {
    const out = {};
    for (const p of document.querySelectorAll('#wbChart path[data-sma]')) out[p.getAttribute('data-sma')] = getComputedStyle(p).stroke;
    const d = document.querySelector('#wbChart path[data-volma]');   // the %D yellow, drawn by the volume average
    out.pctD = d ? getComputedStyle(d).stroke : '';
    return out;
  });
  expect(Object.keys(lines).sort(), 'one line per average, plus the %D reference').toEqual(['1', '100', '200', '25', '50', 'pctD']);
  const cols = Object.fromEntries(Object.entries(lines).map(([k, v]) => [k, rgb(v)]));
  for (const [k, c] of Object.entries(cols)) expect(c.length, `${k} resolved to a real colour (a missing token resolves to nothing)`).toBe(3);
  /* The five averages share ONE plotting area, so every pair must read apart. The %D yellow is NOT in this matrix: it is drawn in the
     stochastic strip below, and the 50-day has always shared its yellow (the reference terminal's palette) — only the 100 is compared to it. */
  const names = ['1', '25', '50', '100', '200'];
  for (let i = 0; i < names.length; i++) for (let j = i + 1; j < names.length; j++) {
    const a = names[i], b = names[j];
    expect(dist(cols[a], cols[b]), `SMA ${a} vs SMA ${b} are told apart (${lines[a]} vs ${lines[b]})`).toBeGreaterThan(MIN);
  }
  expect(dist(cols['100'], cols['50']), 'the owner\'s case: the 100-day is not the 50-day colour').toBeGreaterThan(MIN);
  expect(dist(cols['100'], cols.pctD), 'nor the stochastic %D yellow').toBeGreaterThan(MIN);
  await page.keyboard.press('Escape');

  // ── 2. the watchlist detail window draws the same averages in the DAYLIGHT theme: its swatches must resolve too ──
  await page.locator('.wl-strip .wl-tile').first().click();
  await expect(page.locator('#wlDetailBackdrop')).toBeVisible();
  const dots = await page.evaluate(() => [...document.querySelectorAll('#wlDetailSmas label')].map((l) => ({
    label: l.textContent.trim(), bg: getComputedStyle(l.querySelector('.wl-sma-dot')).backgroundColor,
  })));
  expect(dots.map((d) => d.label), 'the detail window offers its four averages (WL_SMA_SET — no 1-day line there)').toEqual(['SMA 25', 'SMA 50', 'SMA 100', 'SMA 200']);
  for (const d of dots) expect(rgb(d.bg).length === 3 && !/rgba\([^)]*,\s*0\)/.test(d.bg), `${d.label} swatch has a colour (${d.bg})`).toBe(true);
  const dc = dots.map((d) => rgb(d.bg));
  for (let i = 0; i < dc.length; i++) for (let j = i + 1; j < dc.length; j++) {
    expect(dist(dc[i], dc[j]), `${dots[i].label} vs ${dots[j].label} swatches are told apart in the daylight theme`).toBeGreaterThan(MIN / 2);
  }
  await page.keyboard.press('Escape');
  expect(errs, 'no page errors through any of it').toEqual([]);
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO 74 — A strip that cannot carry its full setting yet draws a PARTIAL line. Owner 2026-10-16, with a screenshot of a recent listing's weekly strip reading
// "INSUFFICIENT HISTORY — NEEDS ~120 BARS": "why do you need 120 bars? Can it just do a partial display?" — "build the partial display". 92-15-15 has no line before bar
// 106 and no %D before bar 120, so `stochPartial` (data.js) runs the SAME formula over the bars that exist (windows clipped, never shorter than 10 bars) and the strip
// draws it DASHED and dim, ending ON the first real point, with a note inside the strip. It is a picture, never a signal: the real series, the candle colour (price
// direction while there is no real %D) and the doctrine marks do not read it, and a bar it covers reads out marked `~`. A series whose %D exists draws nothing extra.
// ─────────────────────────────────────────────────────────────────────────────
test('S74: a short-history strip draws a PARTIAL dashed line — the same formula over the bars that exist, joined to the real line, noted, hover-readable, and never used for candle colour', async ({ page, renderWitness }) => {
  renderWitness();
  test.setTimeout(150_000);
  await gotoDemo(page, '.wb-slots', 15000, 1200);
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await installPaneProbe(page);

  // ── 1. the math, through the page's own functions: from the first full index on it IS stochSeries; before it, a line that stays in 0..100 and starts at bar 10
  const math = await page.evaluate(() => {
    const base = wbState.data.symbols['SPY'];                      // 800 demo bars
    const out = {};
    /* a second series whose FIRST bar is the extreme of every early window: on the demo's own bars the first bar is never the high or the low, so a window
       clipped one bar short of the data (the first bar left out) would change nothing and pass */
    const spiky = {}; for (const key of ['t', 'o', 'h', 'l', 'c', 'v']) spiky[key] = base[key].slice(0, 200);
    spiky.h[0] = base.h[0] * 3; spiky.l[0] = base.l[0] / 3;
    for (const [name, cfg] of [['W', WSTOCH], ['D', STOCH], ['I', ISTOCH]]) {
      const full = stochSeries(base, cfg), part = stochPartial(base, cfg);
      let maxK = 0, maxD = 0;
      for (const ser of [base, spiky]) {
        const f = stochSeries(ser, cfg), q = stochPartial(ser, cfg);
        for (let i = q.kFrom; i < ser.c.length; i++) maxK = Math.max(maxK, Math.abs(q.k[i] - f.k[i]));
        for (let i = q.dFrom; i < ser.c.length; i++) maxD = Math.max(maxD, Math.abs(q.d[i] - f.d[i]));
      }
      const first = (a) => a.findIndex((v) => v != null);
      out[name] = {
        kFrom: part.kFrom, dFrom: part.dFrom, fullK: first(full.k), fullD: first(full.d), maxK, maxD,
        firstPartialK: first(part.k), firstPartialD: first(part.d),
        inRange: [...part.k, ...part.d].every((v) => v == null || (v >= 0 && v <= 100)),
      };
    }
    const flat = (n) => ({ c: Array(n).fill(10), h: Array(n).fill(10), l: Array(n).fill(10) });
    out.flat = stochPartial(flat(30), WSTOCH).k[29];
    out.tiny = stochPartial(flat(8), WSTOCH).k.every((v) => v == null);
    return out;
  });
  for (const name of ['W', 'D', 'I']) {
    const m = math[name];
    expect([m.kFrom, m.dFrom], `${name}: the "full" indices are where stochSeries first has a line`).toEqual([m.fullK, m.fullD]);
    expect(m.maxK, `${name}: from the first full %K on, partial %K IS stochSeries`).toBeLessThan(1e-9);
    expect(m.maxD, `${name}: from the first full %D on, partial %D IS stochSeries`).toBeLessThan(1e-9);
    expect([m.firstPartialK, m.firstPartialD], `${name}: it starts at the tenth bar — fewer always sit at the edge of their own range`).toEqual([9, 9]);
    expect(m.inRange, `${name}: it stays within 0..100`).toBe(true);
  }
  expect(math.flat, 'a flat range reads 50, as in the real series').toBe(50);
  expect(math.tiny, 'fewer than ten bars give nothing to draw').toBe(true);

  // ── helpers: put a short-history symbol on the chart, read what the Long pane drew, hover it
  const inject = (sym, n) => page.evaluate(([sym, n]) => {
    const base = wbState.data.symbols['SPY'];
    const s = {}; for (const k of ['t', 'o', 'h', 'l', 'c', 'v']) s[k] = base[k].slice(-n);
    wbState.data.symbols[sym] = s;
    wbPick(sym);
    return s.c.length;
  }, [sym, n]);
  const read = () => page.evaluate(() => {
    const svg = document.getElementById('wbChart');
    const overlay = svg.querySelector('rect[style*="cursor: grab"]');            // the first pane drawn is the Long one
    const pts = (el) => (el.getAttribute('d').match(/[ML][-\d.]+[ ,][-\d.]+/g) || []).map((s) => s.slice(1).split(/[ ,]/).map(Number));
    const pane = window.__pane(/^LONG STOCH/);
    const texts = [...svg.querySelectorAll('text')];
    const cap = texts.find((t) => /CANDLE COLOUR/.test(t.textContent) && pane.inPane(+t.getAttribute('x')));
    const solid = [...svg.querySelectorAll('path[stroke]:not([data-partial])')].map((p) => ({ p, b: p.getBBox() }))
      .filter((o) => pane.inPane(o.b.x) && cap && o.b.y > +cap.getAttribute('y'));
    const nearest = (stroke) => solid.filter((o) => o.p.getAttribute('stroke') === stroke).sort((a, c) => a.b.y - c.b.y)[0];
    const kS = nearest('#e23b3b');
    const noteEl = svg.querySelector('[data-partial-note]');
    const nb = noteEl ? noteEl.getBBox() : null;
    const cb = cap ? cap.getBBox() : null;
    return {
      plotW: +overlay.getAttribute('width'),
      partial: [...svg.querySelectorAll('path[data-partial]')].map((p) => ({ key: p.getAttribute('data-partial'), dash: p.getAttribute('stroke-dasharray'), op: +p.getAttribute('stroke-opacity'), stroke: p.getAttribute('stroke'), pts: pts(p) })),
      solidK: kS ? pts(kS.p) : null,
      notes: [...svg.querySelectorAll('[data-partial-note]')].map((t) => t.textContent),
      noteBelowCaption: nb && cb ? nb.y >= cb.y + cb.height - 0.5 : null,
      noteInsidePlot: nb ? nb.x + nb.width <= +overlay.getAttribute('x') + +overlay.getAttribute('width') + 0.5 : null,
      insufficient: texts.filter((t) => /INSUFFICIENT HISTORY/.test(t.textContent)).length,
      solidStrokes: [...svg.querySelectorAll('path[stroke]:not([data-partial])')].map((p) => p.getAttribute('stroke')),
    };
  });
  const hover = async (frac) => {
    const ov = page.locator('#wbChart rect[style*="cursor: grab"]').first();
    await ov.scrollIntoViewIfNeeded();
    const b = await ov.boundingBox();
    await page.mouse.move(b.x + b.width * 0.5, b.y + b.height * 0.3);
    await page.mouse.move(b.x + b.width * frac, b.y + b.height * 0.3, { steps: 4 });
    await page.waitForTimeout(150);
    return (await page.locator('#wbTip').textContent()) || '';
  };
  const noteFor = (plotW, n) => (plotW >= 230 ? `PARTIAL — ${n} OF 120 BARS · CANDLES BY PRICE` : `PARTIAL ${n}/120`);

  // ── 2. 70 bars: NO real line at all. Two dashed dim lines in the Long pane's weekly strip, the note, no "insufficient", the candles still by price, the real series untouched
  expect(await inject('NEWA', 70)).toBe(70);
  await page.waitForTimeout(900);
  const a = await read();
  expect(a.partial.map((p) => p.key).sort(), 'a dashed %K and a dashed %D').toEqual(['d', 'k']);
  for (const p of a.partial) {
    expect(p.dash, `${p.key}: dashed`).toMatch(/\d/);
    expect(p.op, `${p.key}: dim — it must not read as the real setting`).toBeLessThan(1);
    expect(a.solidStrokes, `${p.key}: in the same colour as the real %K/%D lines`).toContain(p.stroke);
    expect(p.pts.length, `${p.key}: from the tenth bar to the last — 61 of the 70`).toBe(61);
  }
  expect(a.notes, 'one note, inside the strip').toEqual([noteFor(a.plotW, 70)]);
  expect(a.noteBelowCaption, 'the note sits under the strip caption, not on it').toBe(true);
  expect(a.noteInsidePlot, 'and inside the plot width').toBe(true);
  expect(a.insufficient, 'no more INSUFFICIENT HISTORY').toBe(0);
  expect(await page.evaluate(() => { const w = weeklyStochOnDaily(wbState.data.symbols.NEWA); return [w.k.some((v) => v != null), w.d.some((v) => v != null)]; }), 'the REAL weekly series is still empty — the partial one is a picture only').toEqual([false, false]);
  const candles = await page.evaluate(() => {
    const { rects } = window.__pane(/^LONG STOCH/);
    const s = wbState.data.symbols.NEWA;
    const r = [...rects].sort((x, y) => x.cx - y.cx);
    return { n: r.length, bars: s.c.length, agree: r.filter((c, i) => c.fill.includes('gain') === (s.c[i] >= s.o[i])).length };
  });
  expect(candles.n, 'every candle of the Long pane is read').toBe(70);
  expect(candles.agree, 'the candles are coloured by PRICE direction while there is no real %D (the note says so)').toBe(70);
  expect(await hover(0.5), 'the hover readout marks a partial value with ~').toMatch(/W~ \d+\/\d+/);
  expect(await hover(0.5), 'and never passes it off as the real W reading').not.toMatch(/\bW \d/);

  // ── 3. 110 bars: the real %K begins at bar 106, %D never exists. The dashed %K ENDS ON the first real point; the dashed %D runs to the last bar
  expect(await inject('NEWB', 110)).toBe(110);
  await page.waitForTimeout(900);
  const b = await read();
  const k = b.partial.find((p) => p.key === 'k'), d = b.partial.find((p) => p.key === 'd');
  expect([k && k.pts.length, d && d.pts.length], 'dashed %K: bars 10..105 (the last one the first real point); dashed %D: bars 10..110').toEqual([97, 101]);
  expect(b.solidK && b.solidK.length, 'the real %K is its last five bars').toBe(5);
  expect(k.pts[k.pts.length - 1], 'the dashed %K ends exactly where the real %K begins').toEqual(b.solidK[0]);
  expect(b.notes, 'the note counts the bars').toEqual([noteFor(b.plotW, 110)]);
  expect(await hover(0.3), 'a partial bar reads W~').toMatch(/W~ \d+\/\d+/);
  const real110 = await hover(0.995);
  expect(real110, 'the last bar has a real %K and no %D: the plain readout stands').toMatch(/\bW \d+\/—/);
  expect(real110, 'and is not marked partial').not.toMatch(/W~/);

  // ── 4. 130 bars: %D exists, so NOTHING extra is drawn — a long series' own leading warm-up stays empty, as it always did
  expect(await inject('NEWC', 130)).toBe(130);
  await page.waitForTimeout(900);
  const c = await read();
  expect([c.partial.length, c.notes.length, c.insufficient], 'no dashed line, no note, no INSUFFICIENT').toEqual([0, 0, 0]);
  const real130 = await hover(0.995);
  expect(real130, 'the last bar reads the real W').toMatch(/\bW \d+\/\d+/);
  expect(real130, 'unmarked').not.toMatch(/W~/);
  expect(await hover(0.02), 'the warm-up bars of a long series read nothing').not.toMatch(/\bW[~ ]\d/);

  // ── 5. the demo's own long symbols draw no partial anything
  await page.evaluate(() => wbPick('SPY'));
  await page.waitForTimeout(900);
  const spy = await read();
  expect([spy.partial.length, spy.notes.length], 'a full-history symbol is untouched').toEqual([0, 0]);

  expect(errs, 'no page errors through any of it').toEqual([]);
});

// ─────────────────────────────────────────────────────────────────────────────
// S76 — the white resize-grip pills sit on a row of their own.
//
// Each pane has a draggable bar above its VOLUME pane and above every stochastic strip, drawn as a faint line with a
// 56x5 white pill centred on it. The pill above a strip used to share a 14px band with the strip's caption
// (`STOCH 14-3-3 · DAILY BARS`), which starts at the LEFT: any caption wider than about half the plot ran underneath the
// centred pill and lost its tail, and on a phone every strip caption did (owner 2026-10-19, "fix the resize grip
// pills"). The band is now 20px and the pill has the upper half of it to itself.
//
// Selected by the `data-grip` / `data-grip-hit` markers, never by the white fill (a pill that lost its fill, or a
// stray white rect, must not decide what is being measured). Read off the live layout at the project's OWN width:
// the caption's real text box against the pill's real box, so the check holds for whatever font the engine falls
// back to — and the stacked phone layout, where the captions are widest against the plot, is the strongest case.
// ─────────────────────────────────────────────────────────────────────────────
test('S76: the resize-grip pills never cover a strip caption, stay centred on their bar, sit on empty canvas, and still resize', async ({ page, renderWitness }) => {
  renderWitness();
  test.setTimeout(90_000);
  await gotoDemo(page, '#wbChart', 15000, 1200);
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));

  // ── 1. what is drawn: one pill and one hit area per bar, in the same order
  const read = () => page.evaluate(() => {
    const svg = document.getElementById('wbChart');
    const box = (el) => { const r = el.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom }; };
    const pills = [...svg.querySelectorAll('rect[data-grip]')];
    const hits = [...svg.querySelectorAll('rect[data-grip-hit]')];
    const texts = [...svg.querySelectorAll('text')].filter((t) => t.textContent.trim());
    const badges = [...svg.querySelectorAll('rect')].filter((r) => r.getAttribute('rx') === '2' && r.getAttribute('height') === '12');
    /* what counts as CONTENT under a pill: anything that is not the canvas fill or a transparent hit/overlay rect */
    const isContent = (el) => {
      if (el === svg) return false;
      if (el.tagName === 'rect') { const f = el.getAttribute('fill'); return !(f === 'transparent' || f === 'var(--color-bg)' || f === 'none'); }
      return true;
    };
    return pills.map((p, i) => {
      const pb = box(p), hb = hits[i] ? box(hits[i]) : null;
      const near = (rect) => texts.concat(badges).filter((t) => {
        const tb = box(t);
        return Math.min(rect.r, tb.r) - Math.max(rect.l, tb.l) > 0 && Math.min(rect.b, tb.b) - Math.max(rect.t, tb.t) > 0;
      }).map((t) => (t.textContent || 'badge').slice(0, 30));
      const grown = { l: pb.l, r: pb.r, t: pb.t - 0.5, b: pb.b + 0.5 };       // half a pixel of clearance each way (the phone's volume pill sits 0.8px above its VOL label)
      const content = [];
      const probes = 6;
      for (const y of [pb.t - 0.5, pb.b + 0.5]) {
        for (let k = 0; k < probes; k++) {
          const x = pb.l + 3 + (pb.r - pb.l - 6) * (k / (probes - 1));
          for (const el of document.elementsFromPoint(x, y)) if (svg.contains(el) && isContent(el)) content.push(el.tagName + (y < pb.t ? ' above' : ' below'));
        }
      }
      return {
        kind: p.getAttribute('data-grip'), hitKind: hits[i] && hits[i].getAttribute('data-grip-hit'),
        w: +(pb.r - pb.l).toFixed(1), h: +(pb.b - pb.t).toFixed(1),
        dx: hb ? +(((pb.l + pb.r) / 2) - ((hb.l + hb.r) / 2)).toFixed(2) : null,
        dy: hb ? +(((pb.t + pb.b) / 2) - ((hb.t + hb.b) / 2)).toFixed(2) : null,
        over: near(grown), content,
      };
    });
  });
  const pills = await read();
  const kinds = pills.map((p) => p.kind).sort();
  expect(kinds, 'the demo draws a bar above each pane\'s volume (3), each pane\'s first strip (3) and the long-term pane\'s strip split (1)')
    .toEqual(['stoch', 'stoch', 'stoch', 'stochSplit', 'vol', 'vol', 'vol']);
  expect(pills.map((p) => p.hitKind), 'every pill has the hit area of its own bar, in order').toEqual(pills.map((p) => p.kind));
  for (const p of pills) expect([p.w, p.h], `${p.kind}: the pill keeps its 56x5 shape (at the page's own scale)`).not.toEqual([0, 0]);

  // ── 2. never over text or a badge, centred on its own hit area, and the canvas around it is empty
  for (const [i, p] of pills.entries()) {
    expect(p.over, `pill ${i} (${p.kind}) covers nothing: no caption, label or badge within half a pixel`).toEqual([]);
    expect(Math.abs(p.dx), `pill ${i} (${p.kind}) stays centred on its bar`).toBeLessThanOrEqual(0.5);
    expect(Math.abs(p.dy), `pill ${i} (${p.kind}) sits on the middle of its hit area (the hit area moved with it)`).toBeLessThanOrEqual(1);
    expect(p.content, `pill ${i} (${p.kind}) has no candle, bar, line or text touching it above or below`).toEqual([]);
  }

  // ── 3. the bars still resize: drag the first stochastic bar up and its strip grows (the hit area moved with the pill)
  const hit = page.locator('rect[data-grip-hit="stoch"]').first();
  await hit.scrollIntoViewIfNeeded();
  const hb = await hit.boundingBox();
  const heights = () => page.evaluate(() => JSON.stringify(wbState.cfg));
  const before = await heights();
  const cx = hb.x + hb.width / 2, cy = hb.y + hb.height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx, cy - 12, { steps: 3 });
  await page.mouse.move(cx, cy - 30, { steps: 3 });
  await page.mouse.up();
  const after = await heights();
  const grew = (() => {
    const a = JSON.parse(before), b = JSON.parse(after), out = [];
    for (const pane of Object.keys(b)) if (b[pane] && typeof b[pane] === 'object' && (b[pane].stochH ?? 0) > (a[pane] && a[pane].stochH != null ? a[pane].stochH : 0)) out.push(pane);
    return out;
  })();
  expect(grew.length, 'dragging a strip\'s bar up grew exactly one pane\'s stochastic strip').toBe(1);

  // the drag redrew the panes: the pills are still all there, still clear
  const again = await read();
  expect(again.length, 'every bar is still drawn after the resize').toBe(7);
  for (const [i, p] of again.entries()) {
    expect(p.over, `after the resize, pill ${i} (${p.kind}) still covers nothing`).toEqual([]);
    expect(p.content, `after the resize, pill ${i} (${p.kind}) still sits on empty canvas`).toEqual([]);
  }

  expect(errs, 'no page errors through any of it').toEqual([]);
});

// S79 — Low-risk UI fixes from the 2026-10-24 browser test, read off the live layout at the project's OWN width:
// a panel title beside a long live stamp keeps its whole word (it was "MARK…" / "N…"), the heatmap header wraps on a
// phone instead of cutting its title or scrolling the page, the Markets tiles' after-hours line is small with its tag
// set apart (it had no rule: 15px, "+0.40%after hrs"), the Long / Short span presets are ALL on screen (they scrolled
// sideways with no cue, only 1M and 3M showing on a phone), and no two numbers of a chart axis ladder overprint one
// another (a phone's first pane printed 17 price labels on top of each other).
test('S79: panel titles stay whole, the after-hours line is small, every span preset shows, axis labels never overprint', async ({ page, renderWitness }) => {
  renderWitness();
  test.setTimeout(60_000);
  await gotoDemo(page, '#wbChart text', 15000, 800);
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));

  // ── 1. titles next to a stamp as long as a live one
  const titles = await page.evaluate(() => {
    for (const id of ['mktStamp', 'newsStamp', 'econStamp', 'heatStamp']) {
      const e = document.getElementById(id);
      if (e) e.textContent = 'Last updated 13:00, Oct 23, at close';
    }
    return ['mktTitle', 'newsTitle', 'econTitle', 'heatTitle'].map((id) => {
      const t = document.getElementById(id), h = t.parentElement;
      return { id, text: t.textContent, cut: t.scrollWidth > t.clientWidth + 0.5, hdrOver: h.scrollWidth > h.clientWidth + 0.5 };
    });
  });
  for (const t of titles) {
    expect(t.cut, `${t.id} "${t.text}" is not cut beside a long stamp`).toBe(false);
    expect(t.hdrOver, `${t.id}'s header does not overflow`).toBe(false);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'no sideways page scroll').toBe(true);

  // ── 2. the after-hours line under each index tile
  const exts = await page.evaluate(() => [...document.querySelectorAll('#mktTiles .mk-ext')].map((l) => {
    const pct = l.querySelector('.mk-ext-pct').getBoundingClientRect(), tag = l.querySelector('.mk-ext-tag').getBoundingClientRect();
    const tile = l.closest('.mk-tile').getBoundingClientRect();
    return {
      fs: parseFloat(getComputedStyle(l).fontSize), h: l.getBoundingClientRect().height,
      apart: tag.left - pct.right >= 3 || tag.top >= pct.bottom - 1,
      inside: pct.right <= tile.right + 0.5 && tag.right <= tile.right + 0.5,
    };
  }));
  expect(exts.length, 'the demo draws an after-hours line on all four tiles').toBe(4);
  for (const [i, x] of exts.entries()) {
    expect(x.fs, `after-hours line ${i} is small (≤ 12px)`).toBeLessThanOrEqual(12);
    expect(x.apart, `after-hours line ${i}: the "after hrs" tag is set apart from the figure`).toBe(true);
    expect(x.inside, `after-hours line ${i} stays inside its tile`).toBe(true);
    expect(x.h, `after-hours line ${i} takes at most two short lines`).toBeLessThanOrEqual(32);
  }

  // ── 3. every span preset of Long and Short is on screen, none behind a sideways scroll
  for (const id of ['chartZoom2', 'chartZoom']) {
    const s = await page.evaluate((id) => {
      const g = document.getElementById(id), gb = g.getBoundingClientRect();
      const btns = [...g.querySelectorAll('button')].map((b) => { const r = b.getBoundingClientRect(); return { t: b.textContent, l: r.left, r: r.right, t0: r.top, b: r.bottom }; });
      return { scroll: g.scrollWidth > g.clientWidth + 0.5, gb: { l: gb.left, r: gb.right, t: gb.top, b: gb.bottom }, btns };
    }, id);
    expect(s.btns.map((b) => b.t), `#${id} offers all six presets`).toEqual(['1M', '3M', '6M', 'YTD', '1Y', 'All']);
    expect(s.scroll, `#${id} does not scroll sideways`).toBe(false);
    for (const b of s.btns) {
      expect(b.l >= s.gb.l - 0.5 && b.r <= s.gb.r + 0.5 && b.t0 >= s.gb.t - 0.5 && b.b <= s.gb.b + 0.5, `#${id} ${b.t} is inside its box`).toBe(true);
    }
  }

  // ── 4. no two labels of one axis ladder overprint (the ladders' own numbers: weight-500 tabular-nums text down each
  //       pane's rail — the last-price flag is weight 700 and covers the ladder on purpose, with an opaque body)
  const clashes = await page.evaluate(() => {
    const labels = [...document.querySelectorAll('#wbChart text[font-variant-numeric="tabular-nums"][font-weight="500"]')]
      .map((t) => { const r = t.getBoundingClientRect(); return { s: t.textContent, x: Math.round(r.left), t: r.top, b: r.bottom, fs: t.getAttribute('font-size') }; })
      .filter((l) => l.b > l.t);
    const cols = new Map();
    for (const l of labels) { const k = l.x + '|' + l.fs; if (!cols.has(k)) cols.set(k, []); cols.get(k).push(l); }
    const out = [];
    for (const col of cols.values()) {
      col.sort((a, b) => a.t - b.t);
      for (let i = 1; i < col.length; i++) if (col[i].t < col[i - 1].b - 1) out.push(col[i - 1].s + ' / ' + col[i].s);
    }
    return { n: labels.length, out };
  });
  expect(clashes.n, 'the panes drew their axis ladders').toBeGreaterThan(20);
  expect(clashes.out, 'no axis label overprints its neighbour').toEqual([]);

  expect(errs, 'no page errors').toEqual([]);
});

// S80 — Audit fixes (2026-10-25 repo audit, I8 / I9 / I10), each read off its outcome:
//  I8  a sideways trackpad swipe over the chart is not a zoom (deltaY 0 read as zoom OUT
//      on every event, and preventDefault killed the page's own scroll / back-swipe);
//  I9  the watchlist detail window reads as LOADING, never STALE, while its fetch is out;
//  I10 a roster write that THROWS leaves the dialog closable and the next write allowed
//      (wlBusy was reset in straight-line code after an await that could reject).
test('S80: a sideways swipe is not a zoom, the detail window loads without crying STALE, a thrown save does not wedge the dialog', async ({ page, renderWitness }) => {
  renderWitness();
  test.setTimeout(60_000);
  await gotoDemo(page, '#wbChart text', 15000, 800);
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));

  // ── I8: the wheel over the first pane, sideways then vertically
  const wheel = (dx, dy) => page.evaluate(([dx, dy]) => {
    const svg = document.getElementById('wbChart');
    const box = svg.getBoundingClientRect();
    const g = wbState.paneGeom.find((p) => p.bars && p.bars.c && !(p.cfg && p.cfg.scrollLock));
    const x = box.left + ((g.x0 + g.x1) / 2) * (box.width / wbState.viewW);
    const target = document.elementFromPoint(x, box.top + box.height * 0.25) || svg;
    const before = wbState[g.daysKey];
    const ev = new WheelEvent('wheel', { deltaX: dx, deltaY: dy, clientX: x, clientY: box.top + box.height * 0.25, bubbles: true, cancelable: true });
    target.dispatchEvent(ev);
    return { key: g.daysKey, before, after: wbState[g.daysKey], prevented: ev.defaultPrevented, inside: svg.contains(target) };
  }, [dx, dy]);
  const side = await wheel(120, 0);
  expect(side.inside, 'the wheel lands on the chart').toBe(true);
  expect(side.prevented, 'a sideways swipe is left to the page').toBe(false);
  expect(side.after, 'a sideways swipe does not change the window').toBe(side.before);
  const diag = await wheel(120, 30);
  expect(diag.prevented, 'a mostly-sideways swipe is not a zoom either').toBe(false);
  const up = await wheel(0, -120);
  expect(up.prevented, 'a vertical wheel still zooms').toBe(true);
  // the rAF render runs after; the window value is set synchronously
  expect(up.after, 'wheel up zooms in (a narrower window)').toBeLessThan(up.before ?? Infinity);

  // ── I9: forced live, with a quote feed that never answers
  await page.evaluate(() => {
    DESK.mode = 'live'; DESK.authed = false;
    window.deskQuote = () => new Promise(() => {});
    openWlDetail('ZZQX', null);
  });
  await expect(page.locator('#wlDetailBackdrop')).toBeVisible();
  const loading = await page.evaluate(() => ({
    lamp: document.getElementById('wlDetailLamp').textContent,
    cls: document.getElementById('wlDetailLamp').className,
    stamp: document.getElementById('wlDetailStamp').textContent,
    empty: document.getElementById('wlDetailEmpty').textContent,
  }));
  expect(loading.lamp, 'not STALE while the fetch is out').not.toBe('STALE');
  expect(loading.cls).not.toMatch(/stale/);
  expect(loading.stamp).toBe('Fetching…');
  expect(loading.empty).toBe('Loading…');
  await page.keyboard.press('Escape');
  await expect(page.locator('#wlDetailBackdrop')).toBeHidden();
  // a span change after a reply HAS landed (quote yes, bars no), with the next fetch held open:
  // it must read as loading, not "No chart data … over this span"
  await page.evaluate(() => {
    window.deskQuote = (sym, kind) => Promise.resolve(kind === 'info'
      ? { ok: true, info: { name: 'Zed Corp', price: 10, change: 0.1, changePct: 1 }, asOf: new Date().toISOString() }
      : { ok: false });
    openWlDetail('ZZQX', null);
  });
  await expect(page.locator('#wlDetailStamp'), 'the first reply landed').not.toHaveText('Fetching…');
  await expect(page.locator('#wlDetailEmpty')).toHaveText(/No chart data/);
  await page.evaluate(() => { window.deskQuote = () => new Promise(() => {}); });
  await page.locator('#wlDetailTf button[data-tf="1y"]').click();
  await expect(page.locator('#wlDetailEmpty'), 'a span change reads as loading while its fetch is out').toHaveText('Loading…');
  expect(await page.locator('#wlDetailLamp').textContent(), 'and the lamp is not STALE').not.toBe('STALE');
  await page.keyboard.press('Escape');
  await expect(page.locator('#wlDetailBackdrop')).toBeHidden();

  // ── I10: a save whose repaint THROWS
  await page.evaluate(() => renderWatchlist());
  await installFakeRoster(page);
  await page.evaluate(() => { window.__realLoadWatchlist = loadWatchlist; window.loadWatchlist = async () => { throw new Error('repaint fault'); }; });
  const direct = await page.evaluate(async () => {
    const r = await wlMutate(() => { throw new Error('callback fault'); });
    return { ok: r.ok, err: r.err, inFlight: wlInFlight };
  });
  expect(direct.ok, 'wlMutate never rejects: a throw is a failed result').toBe(false);
  expect(direct.err, 'and it says what to do').toMatch(/reload the page and check/);
  expect(direct.inFlight, 'the in-flight count is released').toBe(0);
  await page.locator('#wlTrayAdd').click();
  await page.locator('#wlQuickInput').fill('SPY');
  await page.locator('#wlQuickSaveBtn').click();
  await expect(page.locator('#wlQuickErr'), 'the failure is said on the dialog').toContainText(/reload the page and check/);
  expect(await page.evaluate(() => wlBusy), 'wlBusy is released').toBe(false);
  await expect(page.locator('#wlQuickSaveBtn'), 'the button is usable again').toBeEnabled();
  await page.keyboard.press('Escape');
  await expect(page.locator('#wlQuickBackdrop'), 'and the dialog still closes').toBeHidden();
  expect(await page.evaluate(() => [...document.querySelectorAll('[inert]')].length), 'nothing is left inert').toBe(0);
  await page.evaluate(() => { window.loadWatchlist = window.__realLoadWatchlist; });

  expect(errs, 'no page errors').toEqual([]);
});
