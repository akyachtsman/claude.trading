// Scenarios for the Strategies Chart (the table of all scenarios: docs/testing/scenarios.md).
// Shared fixtures and helpers: lib/desk.js. Scenario numbers never change, whichever file holds them.

import { gzipSync } from 'node:zlib';
import { test, expect, LIVE_BACKEND, gotoDemo, liveUnlockedStub, fitChecked } from './lib/desk.js';

// S82 — The Layers Heat Map (step 1, 2026-11-13; specs/layers-heat-map/LAYERS_HEAT_MAP.md). On the demo: it sits
// right above the Stochastic charts, carries its lamp and stamp, the ledger (A–D and Labels; since 2026-11-17 no
// sector boxes: each stock's sector is a column of the table and a reading on its Tiles heading), the filters (the
// sector dropdown, search, signals only), the BUY / SELL views, the sortable table, the hover card, a note and
// the write-up dialog (through openModal: focus in, Escape out, focus back) — and nothing scrolls the page sideways.
// In live it stays HIDDEN until its feed is deployed (real data or nothing).
test('S82: the Strategies Chart draws its three decks on the demo — picks by horizon, the weather, the stock card — filters, searches, and stays hidden in live', async ({ page, renderWitness, browser }, testInfo) => {
  renderWitness();
  test.setTimeout(150_000);
  const errs = [];
  page.on('pageerror', e => errs.push(String(e)));
  // A "ResizeObserver loop" is a pageerror in WebKit only (S42 on the iPad went red on one, PR #375): Chromium fires it
  // as a window error event and nothing more, so it is counted here, where every project sees it.
  await page.addInitScript(() => {
    window.__roLoops = [];
    window.addEventListener('error', (e) => { if (/ResizeObserver loop/.test(e.message || '')) window.__roLoops.push(e.message); });
  });
  await gotoDemo(page, '#layersGrid .ly-tile', 20000);
  const panel = page.locator('#layersPanel');
  const noSideways = async (what) => {
    const w = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
    expect(w[0], what + ': the page does not scroll sideways').toBeLessThanOrEqual(w[1] + 1);
  };
  const lyH = () => page.evaluate(() => Math.round(document.getElementById('layersPanel').getBoundingClientRect().height));
  // the picks the page should list at a horizon, worked from the scored data through the pure helper the page itself calls
  const picksAt = (h) => page.evaluate(h => {
    const p = layersPicks(lyData, h), syms = l => l.map(s => s.sym);
    return { upL: syms(p.up.likely), upN: syms(p.up.lean), dnL: syms(p.down.likely), dnN: syms(p.down.lean), n: p.up.likely.length + p.up.lean.length + p.down.likely.length + p.down.lean.length };
  }, h);
  const tiles = () => page.locator('#layersGrid .ly-tile').evaluateAll(ts => ts.map(t => t.dataset.sym));
  const REC = /^(\d+% (beat|lagged) the S&P 500 · [+−]\d+\.\d pts · [\d,]+ cases|no measured edge \(.*\)|not enough history( \([\d,]+ cases\))?)$/;

  // 1. Place, lamp, stamp; the picks deck at the default horizon (1 week): Likely up and Likely to lag columns, each its
  // Likely and Lean tiers headed by their measured record, best first; the count line; the weights line.
  // since 2026-11-15 it shares a row with the simulated trades (.ly-row); the ROW sits right above the charts
  // since 2026-11-17 the Trading signals panel sits between the row and the charts (S86)
  expect(await panel.evaluate(p => { const r = p.closest('.ly-row') || p; let n = r.nextElementSibling; if (n && n.id === 'sigPanel') n = n.nextElementSibling; return !!n && n.classList.contains('area-charts'); }), 'right above the charts').toBe(true);
  await expect(page.locator('#layersLamp')).toHaveText('Demo');
  await expect(page.locator('#layersStamp')).toContainText('Demo data · close of');
  const total = await page.evaluate(() => lyData.stocks.length);
  expect(total).toBeGreaterThan(40);
  await expect(page.locator('#layersHz button')).toHaveText(['1 week', '1 month', '3 months', '6 months']);
  await expect(page.locator('#layersHz button[data-h="w1"]')).toHaveAttribute('aria-pressed', 'true');
  const w1 = await picksAt('w1');
  expect(w1.upL.length + w1.dnL.length, 'the demo has Likely stocks on both sides').toBeGreaterThan(1);
  // the demo's few dozen stocks give at most 6 a side (2% + 5% of ~54), so every pick is drawn; the live roster's 560 fold past LY_PICK_ROWS
  expect(await tiles(), 'the picks, best first: up Likely, up Lean, down Likely, down Lean').toEqual([...w1.upL, ...w1.upN, ...w1.dnL, ...w1.dnN]);
  await expect(page.locator('#layersGrid .ly-col--up .ly-tile')).toHaveCount(w1.upL.length + w1.upN.length);
  await expect(page.locator('#layersGrid .ly-more'), 'nothing folded away on the demo').toHaveCount(0);
  await expect(page.locator('#layersCount')).toHaveText(`${w1.n} picks · ${total} stocks`);
  await expect(page.locator('#layersGrid .ly-tierh--up').first()).toContainText(/^Likely up · top 2% · \d+ stocks?/);
  await expect(page.locator('#layersGrid .ly-tierh--down').first()).toContainText(/^Likely to lag · top 2% · \d+ stocks?/);
  // ruling O (2026-12-24): the down column and its tiers name a lag against the S&P 500, never a fall
  await expect(page.locator('#layersGrid .ly-col--down .ly-colh')).toHaveText('Likely to lag');
  await expect(page.locator('#layersGrid .ly-col--up .ly-colh')).toHaveText('Likely up');
  expect(await page.locator('#layersGrid .ly-tiern').allTextContents().then(a => a.filter(t => /down/i.test(t))), 'no tier is called down').toEqual([]);
  await expect(page.locator('#layersGrid .ly-tierh .ly-hzrec')).toHaveCount(await page.locator('#layersGrid .ly-tierh').count());
  await expect(page.locator('#layersCal')).toHaveText(/^At 1 week the score weighs the stock 64%, its sector 29% and the market 7%; the options market's 30% is in shadow, spread over them until its record is in\. Likely up: .+\. Likely to lag: .+\. No edge shown at 1 week: over ten years its tiers were a coin flip against the S&P 500\.$/);
  // a pick: ticker and name, price and day change, the readings pulling its score the tier's way (a rule chip first where
  // one fired this week), in words — no letters anywhere (owner 2026-12-08: "I don't need the lettering back")
  const rowOk = await page.evaluate(() => [...document.querySelectorAll('#layersGrid .ly-col .ly-tile')].every(t => {
    const st = lyData.stocks.find(s => s.sym === t.dataset.sym), up = !!t.closest('.ly-col--up');
    const chips = [...t.querySelectorAll('.ly-chip')], rule = chips.filter(c => c.classList.contains('ly-chip--rule')), rest = chips.filter(c => !c.classList.contains('ly-chip--rule'));
    return t.querySelector('.ly-tk').textContent === st.sym && t.querySelector('.ly-nm').textContent === st.name
      && t.querySelector('.ly-px .ly-num').textContent === fmtUsd(st.px) && t.querySelector('.ly-chg').textContent === fmtPct(st.chg)
      && rule.length === (st.sig.length ? 1 : 0) && (!rule.length || chips[0] === rule[0])
      && rest.length >= 1 && rest.length <= 3 && rest.every(c => c.classList.contains(up ? 'ly-chip--buy' : 'ly-chip--sell') && / · /.test(c.textContent))
      && !/\b[A-K]\b/.test([...t.querySelectorAll('.ly-chip')].map(c => c.textContent).join(' ').replace(/S&P|%K/g, ''));   // %K is the stochastic's own name, not a letter
  }));
  expect(rowOk, 'each pick: ticker, name, price, change, its chips the tier\'s way, no letters').toBe(true);
  await noSideways('picks');

  // 1b. The weather light (owner ruling N, 2026-12-24): the head names the day Fear, Ordinary or Greed from the VIX close
  // and the breadth the scorer already read, with what the S&P 500 did after such days (LAYERS_LIGHT_RECORD), and "The
  // record" opens the count behind it. Its words follow the day, never a button: step 2 holds the panel's height.
  const light = await page.evaluate(() => {
    const w = layersWeatherLight(lyData), R = LAYERS_LIGHT_RECORD;
    return { state: w.state, word: w.word, size: w.size, vix: lyData.outer.vix, breadth: lyData.breadth, L: LAYERS_RULES.light, rec: w.record, fear: R.fear };
  });
  // the state worked from the two readings by hand, never through the helper
  const lightByHand = (light.vix >= light.L.fearVix || light.breadth < light.L.fearBreadth) ? 'fear' : light.breadth >= light.L.greedBreadth ? 'greed' : 'ordinary';
  expect(light.state, 'the demo carries both readings, so the day has a state').toBe(lightByHand);
  await expect(page.locator('#layersLight')).toBeVisible();
  await expect(page.locator('#layersLight')).toHaveAttribute('data-state', lightByHand);
  await expect(page.locator('#layersLightState')).toHaveText('Weather: ' + { fear: 'Fear', ordinary: 'Ordinary', greed: 'Greed' }[lightByHand]);
  await expect(page.locator('#layersLightState')).toHaveClass(new RegExp('ly-lstate--' + lightByHand));
  await expect(page.locator('#layersLightRead')).toHaveText(`VIX ${light.vix.toFixed(1)} · ${Math.round(light.breadth)}% of S&P 500 stocks above their 50-day`);
  await expect(page.locator('#layersLightRec')).toHaveText(new RegExp(`^(After (fear|greed) days|On ordinary days) the S&P 500 rose over the next month ${light.rec.m1.up}% of the time, [+−]\\d\\.\\d% on average \\([\\d,]+ days( in \\d+ episodes)?\\); over the next week ${light.rec.w1.up}%\\. Recipe: ${light.size}\\.$`));
  expect(await page.evaluate(() => getComputedStyle(document.getElementById('layersLightState')).color !== getComputedStyle(document.querySelector('#layersGrid .ly-chip--sell')).color), 'no state wears the SELL ink').toBe(true);
  const lightBtn = page.locator('#layersLight .ly-note > button');
  await expect(lightBtn).toHaveText('The record');
  await lightBtn.click();
  await expect(lightBtn).toHaveAttribute('aria-expanded', 'true');
  const lightPop = page.locator('#layersNoteLight');
  await expect(lightPop).toBeVisible();
  await expect(lightPop).toContainText(`${light.fear.days} days in ${light.fear.episodes} episodes`);
  await expect(lightPop).toContainText(`in ${light.fear.first} of ${light.fear.episodes}; averaged over the episode's days, in ${light.fear.spread} of ${light.fear.episodes}`);
  await expect(lightPop).toContainText('never an order');
  expect(await lightPop.evaluate(p => { const r = p.getBoundingClientRect(); return r.left >= -1 && r.right <= document.documentElement.clientWidth + 1; }), 'the record note stays inside the window').toBe(true);
  await noSideways('the weather light\'s note');
  await page.keyboard.press('Escape');
  await expect(lightBtn).toHaveAttribute('aria-expanded', 'false');
  // a hovering pointer still on the button holds the note open (the Hover switch is on): closed once it leaves
  await page.mouse.move(2, 2);
  await expect(lightPop, 'closed once the pointer leaves').toBeHidden();

  // 1c. The account limits (owner ruling S, 2026-12-25): under the light, one entry a strategy — Index, Options, Single
  // stocks — and one for the whole account, each with its limit and its exit; the index's size follows the day's
  // weather, worked by hand here from the ruled numbers. "Limits and exits" says every rule in full and the replay.
  const lim = await page.evaluate(() => ({ M: LAYERS_RULES.limits, P: LAYERS_RULES.optionsPlan, REC: LAYERS_LIMITS_RECORD }));
  const pc = v => (Math.round(v * 10) / 10) + '%';
  const todayByHand = { fear: `today the full ${pc(lim.M.index)}, bought in parts over several days`, ordinary: `today ${pc(lim.M.index / 2)}, half of it`, greed: 'today add nothing new' }[lightByHand];
  const limBox = page.locator('#layersLimits');
  await expect(limBox).toBeVisible();
  await expect(limBox).toHaveAttribute('data-state', lightByHand);
  await expect(limBox.locator('.ly-lmhead')).toHaveText('Account limits');
  await expect(limBox.locator('.ly-lm .ly-lmk')).toHaveText(['Index', 'Options', 'Single stocks', 'Whole account']);
  await expect(limBox.locator('.ly-lm[data-k="index"] .ly-lmv')).toHaveText(`up to ${pc(lim.M.index)} · ${todayByHand} · stop ${pc(lim.M.indexStop)} under each part`);
  await expect(limBox.locator('.ly-lm[data-k="options"] .ly-lmv')).toHaveText(`${pc(lim.M.call)} a call on SPY and QQQ · out at the option down ${lim.P.optLine * 100}% or the stock down ${lim.P.fall * 100}%, by the ${lim.P.clock}st session`);
  await expect(limBox.locator('.ly-lm[data-k="stocks"] .ly-lmv')).toHaveText(`${lim.M.stocks.n} positions of ${pc(lim.M.stocks.each)} · stop ${pc(lim.M.stocks.stop)} under the price, out after ${lim.M.stocks.clock} sessions`);
  await expect(limBox.locator('.ly-lm[data-k="account"] .ly-lmv')).toHaveText(`never more than ${pc(lim.M.cap)} invested`);
  expect(lim.M.index + lim.M.stocks.n * lim.M.stocks.each + 2 * lim.M.call, 'the three limits fit under the ceiling').toBeLessThanOrEqual(lim.M.cap);
  expect(await page.evaluate(() => { const ink = s => getComputedStyle(document.querySelector(s)).color; return [ink('#layersLimits .ly-lmk'), ink('#layersLimits .ly-lmv'), ink('#layersLimits .ly-lmhead')].every(c => c !== ink('#layersGrid .ly-chip--sell') && c !== ink('#layersGrid .ly-chip--buy')); }), 'a limit wears neither the BUY nor the SELL ink').toBe(true);
  const limBtn = limBox.locator('.ly-note > button');
  await expect(limBtn).toHaveText('Limits and exits');
  await limBtn.click();
  await expect(limBtn).toHaveAttribute('aria-expanded', 'true');
  const limPop = page.locator('#layersNoteLimits');
  await expect(limPop).toBeVisible();
  await expect(limPop.locator('.ly-ph')).toHaveText(['Index', 'Options', 'Single stocks', 'Whole account']);
  await expect(limPop).toContainText(`Your limits for a worst account drop of about ${lim.M.drop}%`);
  await expect(limPop).toContainText(`Exit: Each part carries a stop ${pc(lim.M.indexStop)} under its own price`);
  await expect(limPop).toContainText('Exit: Sell at whichever comes first: the option down 50% or the stock down 5%, and by the 21st session.');
  await expect(limPop).toContainText(`no new call on that fund for ${lim.P.wait} sessions`);
  await expect(limPop).toContainText(`Exit: A stop ${pc(lim.M.stocks.stop)} under the purchase price`);
  await expect(limPop).toContainText(`Never more than ${pc(lim.M.cap)} of the account invested across the three, and nothing borrowed.`);
  await expect(limPop).toContainText(`these limits grew ${lim.REC.growth}% a year (cash ${lim.REC.cash}%) and fell ${lim.REC.drop}% at worst`);
  await expect(limPop).toContainText('places no trade');
  expect(await limPop.evaluate(p => { const r = p.getBoundingClientRect(); return r.left >= -1 && r.right <= document.documentElement.clientWidth + 1; }), 'the limits note stays inside the window').toBe(true);
  await noSideways('the limits note');
  await page.keyboard.press('Escape');
  await expect(limBtn).toHaveAttribute('aria-expanded', 'false');
  await page.mouse.move(2, 2);
  await expect(limPop, 'closed once the pointer leaves').toBeHidden();

  // 2. The horizon switch rebuilds the picks for that horizon and never moves the panel's edges (owner 2026-11-15: "I
  // don't want the panel to resize when clicking buttons"). The weights line follows.
  const h0 = await lyH();
  await page.locator('#layersHz button[data-h="m6"]').click();
  await expect(page.locator('#layersHz button[data-h="m6"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#layersHz button[data-h="w1"]')).toHaveAttribute('aria-pressed', 'false');
  const m6 = await picksAt('m6');
  expect(await tiles(), '6 months: its own picks').toEqual([...m6.upL, ...m6.upN, ...m6.dnL, ...m6.dnN]);
  await expect(page.locator('#layersCal')).toContainText('At 6 months the score weighs the stock 42%, its sector 37% and the market 21%; the options market\'s 5% is in shadow, spread over them until its record is in.');
  await expect(page.locator('#layersCal'), 'the no-edge note belongs to 1 week alone').not.toContainText('No edge shown');
  expect(await lyH(), 'a horizon switch: the same height').toBe(h0);
  await page.locator('#layersHz button[data-h="w1"]').click();
  expect(await tiles()).toEqual([...w1.upL, ...w1.upN, ...w1.dnL, ...w1.dnN]);

  // 3. The Weather deck: the market's ten readings as tiles with their points, the eleven sectors ranked by their own
  // readings, the options market across every stock read. Side by side (a panel of 900px or more) it stands to the
  // right and sets the height of the picks' box; stacked it is swapped in by its button, in the same 70svh box.
  const wide = await page.evaluate(() => document.getElementById('layersPanel').getBoundingClientRect().width >= 900);
  const wx = page.locator('#layersWeather');
  if (wide) {
    await expect(wx).toBeVisible();
    await expect(page.locator('#layersWxBtn')).toBeHidden();
    const hts = await page.evaluate(() => [document.querySelector('#layersPanel .ly-picks').getBoundingClientRect().height, document.getElementById('layersWeather').getBoundingClientRect().height].map(Math.round));
    expect(Math.abs(hts[0] - hts[1]), 'the picks box is as tall as the weather').toBeLessThanOrEqual(1);
  } else {
    await expect(wx).toBeHidden();
    await page.locator('#layersWxBtn').click();
    await expect(page.locator('#layersWxBtn')).toHaveText('◂ Back to the picks');
    await expect(wx).toBeVisible();
    await expect(page.locator('#layersGrid')).toBeHidden();
    expect(await lyH(), 'the swap keeps the panel\'s height').toBe(h0);
  }
  const mk = wx.locator('.ly-wb--market .ly-wtile');
  await expect(mk).toHaveCount(10);
  await expect(mk.locator('.ly-wk')).toHaveText(['Oil', 'Dollar', 'World', 'World', 'Rates', 'Inflation', 'Jobs', 'Fear', 'Breadth', 'Mood']);
  for (const t of await mk.locator('.ly-wp').allTextContents()) expect(t).toMatch(/^[+−]?\d+(\.\d)? pts$/);
  await expect(mk.nth(0)).toHaveAttribute('data-out', 'A');
  await expect(mk.nth(9)).toHaveAttribute('data-out', 'D');
  await expect(wx.locator('.ly-wb--market .ly-net')).toContainText(/^Market, net[+−]?\d+(\.\d)? of ±\d+(\.\d)?$/);
  await expect(wx.locator('.ly-wb--market .ly-wh')).toContainText('counts 7% at 1 week');
  const secs = wx.locator('.ly-wb--sectors .ly-sec');
  await expect(secs).toHaveCount(11);
  await expect(secs.locator('.ly-rank')).toHaveText([...Array(11).keys()].map(i => String(i + 1)));
  const secVals = (await secs.locator('.ly-secv').allTextContents()).map(t => Number(t.replace('−', '-')));
  expect(secVals, 'sectors ranked best first').toEqual([...secVals].sort((x, y) => y - x));
  const secOk = await page.evaluate(() => [...document.querySelectorAll('#layersWeather .ly-sec')].every(b => {
    const s = lyData.sectors[Number(b.dataset.sec)], AB = { 'Information Technology': 'Tech', 'Communication Services': 'Comm', 'Consumer Discretionary': 'Disc', 'Consumer Staples': 'Staples', 'Health Care': 'Health', 'Financials': 'Fin', 'Industrials': 'Ind', 'Energy': 'Energy', 'Utilities': 'Util', 'Real Estate': 'RE', 'Materials': 'Mat' };
    return b.querySelector('.ly-secn').textContent === AB[s.name] && b.querySelector('.ly-secv').textContent === lySgn(s.E.L + s.F.L - s.E.S - s.F.S);
  }));
  expect(secOk, 'each sector: its short name and its E + F bias').toBe(true);
  const ot = wx.locator('.ly-wb--options .ly-wtile');
  await expect(ot.locator('.ly-wk')).toHaveText(['Put/call', 'VIX9D / VIX', 'SKEW', 'VVIX']);
  await expect(ot.nth(0).locator('.ly-wv')).toHaveText(/^\d\.\d\d$/);
  await expect(ot.nth(0).locator('.ly-ws')).toContainText(/10-day \d\.\d\d$/);
  await expect(ot.nth(2).locator('.ly-wv')).toHaveText(/^\d{3}$/);
  await expect(wx.locator('.ly-wb--options .ly-unus')).toContainText(/\d+ call-heavy · \d+ put-heavy · \d+ stocks read$/);
  await expect(wx.locator('.ly-wb--options .ly-wnote')).toContainText('demo: made-up numbers');
  await expect(wx.locator('.ly-wb--options .ly-wh')).toContainText('30% at 1 week, in shadow');
  await expect(wx.locator('.ly-wb--options .ly-wnote'), 'the shadow counts across the stocks read (ruling M)').toContainText(/In shadow: \d+ stocks lean up, \d+ down on their options rows at 1 week; nothing counts yet\./);
  expect(await page.evaluate(() => [...document.querySelectorAll('#layersWeather .ly-wb--options *')].every(n => !/^rgb\((91, 227, 138|255, 138, 140|47, 158, 79|191, 64, 69)\)$/.test(getComputedStyle(n).color))), 'no BUY or SELL ink anywhere in the options block, the call-heavy / put-heavy counts included (ruling A; a lean is not ruled, Codex P2)').toBe(true);
  // a sector click filters the picks to it, and a second click clears it; the height holds
  const topSec = Number(await secs.first().getAttribute('data-sec'));
  await secs.first().click();
  await expect(page.locator(`#layersWeather .ly-sec[data-sec="${topSec}"]`)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator(`#layersWeather .ly-sec[data-sec="${topSec}"]`)).toBeFocused();
  if (!wide) { await page.locator('#layersWxBtn').click(); await expect(page.locator('#layersGrid')).toBeVisible(); }
  const inSec = await page.evaluate(i => [...document.querySelectorAll('#layersGrid .ly-tile')].every(t => lyData.stocks.find(s => s.sym === t.dataset.sym).sec === i), topSec);
  expect(inSec, 'only that sector\'s picks').toBe(true);
  const nSec = await page.evaluate(i => layersPicks(lyData, 'w1'), topSec).then(() => page.evaluate(i => { const p = layersPicks(lyData, 'w1'); return [...p.up.likely, ...p.up.lean, ...p.down.likely, ...p.down.lean].filter(s => s.sec === i).length; }, topSec));
  await expect(page.locator('#layersGrid .ly-tile')).toHaveCount(nSec);
  await expect(page.locator('#layersCount')).toHaveText(`${nSec} of ${w1.n} picks · ${total} stocks`);
  expect(await page.locator('#layersClear').evaluate(b => !b.classList.contains('is-off') && getComputedStyle(b).visibility === 'visible'), 'Clear filters shows').toBe(true);
  expect(await lyH(), 'a sector filter on: the same height').toBe(h0);
  await page.locator('#layersClear').click();
  expect(await tiles()).toEqual([...w1.upL, ...w1.upN, ...w1.dnL, ...w1.dnN]);
  expect(await page.locator('#layersClear').evaluate(b => b.classList.contains('is-off') && getComputedStyle(b).visibility === 'hidden'), 'Clear filters keeps its place while off').toBe(true);
  expect(await page.evaluate(() => lyState.sec), 'the sector filter is off').toBe(-1);
  if (!wide) { await page.locator('#layersWxBtn').click(); await expect(page.locator(`#layersWeather .ly-sec[data-sec="${topSec}"]`)).toHaveAttribute('aria-pressed', 'false'); await page.locator('#layersWxBtn').click(); }

  // 4. The Options side (owner ruling P, 2026-12-24, "Build it, funds and stocks"; rules v25): not the picks with another
  // column, but the options rules' own list — the two index funds on top, then ONLY the stocks that pass (Likely up at
  // 1 month or a 13-week %K of 10 or less, no earnings inside the hold, a bid/ask gap under 3% since ruling S), each with the call the
  // rules name, what one costs and the line as two prices; the ones another step holds back are counted and shown on
  // request; in greed weather no new call. The height holds through all of it; Stocks brings the picks back.
  await expect(page.locator('#layersKind [data-kind="options"]')).toBeEnabled();
  await page.locator('#layersKind [data-kind="options"]').click();
  await expect(page.locator('#layersKind [data-kind="options"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#layersGrid .ly-oplist')).toHaveCount(1);
  await expect(page.locator('#layersGrid .ly-cols'), 'the two pick columns are not drawn in Options mode').toHaveCount(0);
  await expect(page.locator('#layersGrid .ly-tile .ly-chg')).toHaveCount(0);
  expect(await page.locator('#layersGrid .ly-opl[data-fund]').evaluateAll(els => els.map(e => e.dataset.fund)), 'the funds, first').toEqual(['SPY', 'QQQ']);
  expect(await page.evaluate(() => { const rows = [...document.querySelectorAll('#layersGrid .ly-opl')]; return rows.findIndex(r => r.dataset.sym) > rows.findIndex(r => r.dataset.fund === 'QQQ'); }), 'stocks come after the funds').toBe(true);
  for (const t of await page.locator('#layersGrid .ly-opl[data-fund] .ly-mv').allTextContents()) expect(t, 'a fund names its call: strike and expiry').toMatch(/^\$\d+(\.\d+)? call · \d{1,2}\/\d{1,2}$/);
  // the stocks on it are the rule's, worked here from the scored stocks and the feed's rows (never from the list's own helper)
  const opl = await page.evaluate(() => {
    const light = layersWeatherLight(lyData).state, buy = lyAddSessions(lyData.asOf, 1), last = lyAddSessions(buy, 21);
    const gate = lyData.stocks.filter(s => s.hz.m1.tier === 2 || s.k <= 10);
    const ok = s => { const r = lyOpt.stocks.get(s.sym); if (!r || r.missed || !r.plan || !r.er || r.er.d0 <= last) return false;
      const p = layersOptionsPlan(r); return p.ok && (p.ask - p.bid) / ((p.ask + p.bid) / 2) * 100 < 3; };   // a stock's gap: under 3% (ruling S, 2026-12-25); a fund's stays 5%
    return { light, last, gate: gate.length, pass: gate.filter(ok).map(s => s.sym).sort(), held: gate.filter(s => !ok(s)).map(s => s.sym).sort() };
  });
  expect(opl.light, 'the demo day is not a greed day').not.toBe('greed');
  expect(opl.pass.length, 'the demo has stocks that pass').toBeGreaterThan(1);
  expect(opl.held.length, 'and stocks a later step holds back').toBeGreaterThan(0);
  const passRows = page.locator('#layersGrid .ly-opl[data-sym][data-pass="true"]');
  const shownPass = await passRows.evaluateAll(els => els.map(e => e.dataset.sym));
  expect(shownPass.length, 'six rows before "N more"').toBe(Math.min(6, opl.pass.length));
  expect(shownPass.every(sym => opl.pass.includes(sym)) && new Set(shownPass).size === shownPass.length, 'only stocks that pass, each once').toBe(true);
  if (opl.pass.length <= 6) expect(shownPass.slice().sort(), 'exactly the stocks that pass').toEqual(opl.pass);
  for (const r of await passRows.all()) {
    await expect(r.locator('.ly-chip--buy'), 'why it is on the list').toHaveText(/^(Likely up 1M( · %K \d+)?|%K \d+(\.\d)?)$/);
    await expect(r.locator('.ly-chip--opt').nth(0)).toHaveText(/^One contract \$[\d,]+$/);
    await expect(r.locator('.ly-chip--opt').nth(1)).toHaveText(/^Line \$[\d,.]+ or option \$[\d,.]+$/);
    await expect(r.locator('.ly-chip--opt').last(), 'the target as two prices (ruling R)').toHaveText(/^Target \$[\d,.]+ or option \$[\d,.]+$/);
    await expect(r.locator('.ly-mv')).toHaveText(/^\$\d+(\.\d+)? call · \d{1,2}\/\d{1,2}$/);
  }
  await expect(page.locator('#layersCount')).toHaveText('2 funds · ' + opl.pass.length + ' stocks pass · ' + opl.held.length + ' held back');
  await expect(page.locator('#layersCal')).toHaveText(/^Options rules, for paper trading: a call 60 to 90 days out, struck about 5% under the price\. Sell when the option is down 50% or the stock 5%, whichever comes first, and by the 21st session\. When the option is up 100% or the stock 10%, sell a quarter, then more or hold by your own call\. Once a part is sold, the rest is sold if the option falls back to the price paid\. No new call in greed weather; never a put\./);
  await expect(page.locator('#layersCal'), 'ruling S: the stock gap and the wait after a call sold at its line').toContainText('A stock\'s call needs a bid/ask gap under 3%; after a fund\'s call is sold at its line, no new call on it for 21 sessions.');
  await expect(page.locator('#layersGrid .ly-colh').nth(1), 'the list\'s own heading names the stock gap').toContainText('bid/ask gap under 3%');
  await expect(page.locator('#layersGrid .ly-oplban').first()).toHaveText(opl.light === 'fear' ? /^Fear weather: the rules go on\. Buy in two or three parts/ : opl.light === 'ordinary' ? /^Ordinary weather: the rules go on\.$/ : /^The weather could not be read today/);
  await expect(page.locator('#layersGrid .ly-oplban.is-wait'), 'the demo body gathers the plan chain').toHaveCount(0);
  expect(await lyH(), 'options mode: the same height').toBe(h0);
  // the held-back stocks: counted by the step that holds them, listed on request, each saying why
  await expect(page.locator('#layersGrid .ly-oplheldh')).toContainText('· ' + opl.held.length + ' ·');
  await expect(page.locator('#layersGrid .ly-opl[data-sym][data-pass="false"]')).toHaveCount(0);
  await page.locator('#layersGrid .ly-oplmore[data-more="opl:held"]').click();
  const heldRows = page.locator('#layersGrid .ly-opl[data-sym][data-pass="false"]');
  expect((await heldRows.evaluateAll(els => els.map(e => e.dataset.sym))).sort()).toEqual(opl.held);
  for (const r of await heldRows.all()) await expect(r.locator('.ly-chip--rule').first()).toHaveText(/^Held: /);
  expect(await page.evaluate(() => [...document.querySelectorAll('#layersGrid .ly-opl .ly-chip--rule')].every(n => !/^rgb\((255, 138, 140|191, 64, 69)\)$/.test(getComputedStyle(n).color))), 'held back is not a SELL: never the SELL ink').toBe(true);
  expect(await lyH(), 'the held-back rows open inside the box: the same height').toBe(h0);
  // the wait (ruling S): a call on SPY sold at its line holds SPY's next call back for 21 sessions, QQQ's not at all;
  // the Options side redraws when the trades say so (no click), and passes again once that trade is gone
  const spyPass0 = await page.locator('#layersGrid .ly-opl[data-fund="SPY"]').getAttribute('data-pass');
  const wait = await page.evaluate(() => {
    const sold = lyData.asOf, d = new Date(sold + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - 9);
    const opened = d.toISOString().slice(0, 10), exp = new Date(Date.UTC(new Date().getUTCFullYear() + 1, 0, 15)).toISOString().slice(0, 10);
    const line = simLineFor(10, 400, opened);                       // bought at $10: its line is the option at $5
    simTrades.push({ id: 'wait1', sym: simOcc('SPY', exp, 'C', 380), side: 'buy', qty: 1, mult: 100, entry: 10, note: '', openedAt: opened + 'T15:00:00.000Z', snap: { line }, closedAt: sold + 'T19:30:00.000Z', exit: 4.9, exitSnap: null });
    renderSim();
    return { sold: lyDay(sold), from: lyDay(lyAddSessions(sold, LAYERS_RULES.optionsPlan.wait)), n: LAYERS_RULES.optionsPlan.wait, qqq: document.querySelector('#layersGrid .ly-opl[data-fund="QQQ"]').dataset.pass };
  });
  expect(wait.n, 'the wait is 21 sessions').toBe(21);
  const spyHeld = page.locator('#layersGrid .ly-opl[data-fund="SPY"]');
  await expect(spyHeld, 'sold at its line: no new call on SPY').toHaveAttribute('data-pass', 'false');
  await expect(spyHeld.locator('.ly-chip--rule').filter({ hasText: 'its last call was sold' })).toHaveText(`Held: its last call was sold at its line on ${wait.sold}: no new call before ${wait.from}`);
  expect(await page.locator('#layersGrid .ly-opl[data-fund="QQQ"] .ly-chip--rule').filter({ hasText: 'its last call was sold' }).count(), 'the wait is the fund\'s own: QQQ is not held by SPY\'s sale').toBe(0);
  expect(await lyH(), 'the held fund changes no height').toBe(h0);
  await page.evaluate(() => { simTrades.splice(simTrades.findIndex(t => t.id === 'wait1'), 1); renderSim(); });
  await expect(page.locator('#layersGrid .ly-opl[data-fund="SPY"]'), 'and without that sale SPY reads as it did').toHaveAttribute('data-pass', spyPass0);
  await expect(page.locator('#layersGrid .ly-opl[data-fund="SPY"] .ly-chip--rule').filter({ hasText: 'its last call was sold' })).toHaveCount(0);
  // a fund's card: the same dialog, its Options plan and the fund's own readings, no ladder (a fund is not scored)
  const spyRow = page.locator('#layersGrid .ly-opl[data-fund="SPY"]');
  await spyRow.click();
  await expect(page.locator('#layersDetailBackdrop')).toBeVisible();
  await expect(page.locator('#layersDetailTitle')).toHaveText('SPY');
  await expect(page.locator('#layersDetailName')).toHaveText('S&P 500 fund');
  await expect(page.locator('#layersDetailBody .ly-lad')).toHaveCount(0);
  const fundPlan = page.locator('#layersDetailBody .ly-plan');
  expect(await fundPlan.locator('.ly-optrow > span:first-child').allTextContents(), 'a fund has no earnings row').toEqual(['Contract', 'One contract', 'The line', 'A 5% fall costs', 'The target', 'A 10% rise pays', 'Last day to hold', 'Bid/ask gap', 'Weather']);
  const spy = await page.evaluate(() => { const r = lyOpt.stocks.get('SPY'), p = layersOptionsPlan(r); return { spot: r.spot, mid: p.mid, rise: p.riseGain, est: p.riseEst, last: lyAddSessions(lyAddSessions(lyData.asOf, 1), 21) }; });
  // the target (ruling R): the fund 10% over its close, or the option at double its mid; and what that 10% pays this call
  await expect(fundPlan.locator('.ly-optrow').nth(4).locator('.ly-num')).toHaveText('stock $' + (Math.round(spy.spot * 1.1 * 100) / 100).toFixed(2) + ' or option $' + (Math.round(spy.mid * 2 * 100) / 100).toFixed(2));
  await expect(fundPlan.locator('.ly-optrow').nth(4).locator('.ly-optnote')).toContainText('sell a quarter');
  await expect(fundPlan.locator('.ly-optrow').nth(4).locator('.ly-optnote')).toContainText('Then sell more or hold by your own call; the rest stays on the line and the clock, and once a part is sold it is sold if the option falls back to the price paid.');
  await expect(fundPlan.locator('.ly-optrow').nth(5).locator('.ly-num'), 'an estimate is said as one').toHaveText((spy.est ? 'about ' : '') + Math.round(spy.rise) + '%');
  await expect(fundPlan.locator('.ly-optrow').nth(2).locator('.ly-num'), 'the stock\'s line is 5% under the fund\'s close').toContainText('stock $' + (Math.round(spy.spot * 0.95 * 100) / 100).toFixed(2));
  expect(Number((await fundPlan.locator('.ly-optrow').nth(3).locator('.ly-num').textContent()).replace('%', '')), 'the contract was stepped down until a 5% fall costs no more than 45%').toBeLessThanOrEqual(45);
  await expect(fundPlan.locator('.ly-optrow').filter({ hasText: /^Bid\/ask gap/ }).locator('.ly-optnote'), 'a fund\'s gap is read against 5% (ruling S moved only a stock\'s)').toHaveText(/^(under 5%|5% or more) of the option's price/);
  await expect(page.locator('#layersDetailBody .ly-options .ly-layer-h .ly-muted')).toHaveText('Readings of the fund\'s own chain; a fund is not scored');
  await expect(page.locator('#layersDetailBody .ly-options .ly-optrow')).toHaveCount(7);
  await page.keyboard.press('Escape');
  await expect(page.locator('#layersDetailBackdrop')).toBeHidden();
  await expect(spyRow, 'focus returns to the fund\'s row').toBeFocused();
  // greed weather (the same day with nearly every stock above its 50-day and a calm VIX): no new call, the funds included
  await page.evaluate(() => { window.__lyKeep = [lyData.breadth, lyData.outer.vix]; lyData.breadth = 90; lyData.outer.vix = 12; renderLayers(); });
  await expect(page.locator('#layersGrid .ly-oplban.is-greed')).toHaveText('Greed weather: no new call today. The contracts below are what the rules would name, for reference.');
  await expect(page.locator('#layersGrid .ly-opl[data-pass="true"]')).toHaveCount(0);
  for (const r of await page.locator('#layersGrid .ly-opl[data-fund]').all()) await expect(r.locator('.ly-chip--rule')).toHaveText('Held: greed weather: no new call');
  await expect(page.locator('#layersCount')).toHaveText(/^2 funds · 0 stocks pass · \d+ held back$/);
  // (another day's weather line has other words, so the height is compared within the greed day: the mode switch still moves nothing)
  const hGreed = await lyH();
  await page.locator('#layersKind [data-kind="stocks"]').click();
  expect(await lyH(), 'greed day, Stocks: the same height as its Options side').toBe(hGreed);
  await page.locator('#layersKind [data-kind="options"]').click();
  expect(await lyH(), 'greed day, Options again: the same height').toBe(hGreed);
  await page.evaluate(() => { [lyData.breadth, lyData.outer.vix] = window.__lyKeep; delete window.__lyKeep; lyState.more = {}; renderLayers(); });
  await expect(page.locator('#layersGrid .ly-opl[data-sym][data-pass="true"]')).toHaveCount(Math.min(6, opl.pass.length));
  await page.locator('#layersKind [data-kind="stocks"]').click();
  await expect(page.locator('#layersGrid .ly-oplist')).toHaveCount(0);
  await expect(page.locator('#layersGrid .ly-tile .ly-mv')).toHaveCount(0);
  await expect(page.locator('#layersGrid .ly-tile .ly-chg')).toHaveCount(w1.n);

  // 5. Search: a pick is found in its column; a toss-up stock is listed under "Other matches" and Enter opens its card
  // (owner: "search/click opens any stock's card"); junk shows the empty state with a Clear search button.
  const tossUp = await page.evaluate(() => lyData.stocks.filter(s => s.hz.w1.tier === 0).map(s => s.sym).sort()[0]);
  const aPick = w1.dnL[0];
  await page.locator('#layersQ').fill(aPick.toLowerCase());
  await expect(page.locator('#layersGrid .ly-col--down .ly-tile')).toHaveCount(1);
  await expect(page.locator('#layersGrid .ly-col--down .ly-tile')).toHaveAttribute('data-sym', aPick);
  await expect(page.locator('#layersGrid .ly-others')).toHaveCount(0);
  await expect(page.locator('#layersCount')).toHaveText(`1 of ${w1.n} picks · ${total} stocks`);
  await page.locator('#layersQ').fill(tossUp);
  await expect(page.locator('#layersGrid .ly-others .ly-colh')).toHaveText('Other matches · toss-up at 1 week');
  await expect(page.locator('#layersGrid .ly-others .ly-tile').first()).toHaveAttribute('data-sym', tossUp);
  await expect(page.locator('#layersGrid .ly-col .ly-none')).toHaveCount(2);
  await page.locator('#layersQ').press('Enter');
  const dlg = page.locator('#layersDetailBackdrop');
  await expect(dlg).toBeVisible();
  await expect(page.locator('#layersDetailTitle')).toHaveText(tossUp);
  await expect(page.locator('#layersDetailBody .ly-horizons .ly-lad[data-h="w1"] .ly-hzchip')).toHaveText('Toss-up');
  await page.keyboard.press('Escape');
  await expect(dlg).toBeHidden();
  await expect(page.locator('#layersQ')).toBeFocused();
  await page.locator('#layersQ').fill('zzzz');
  await expect(page.locator('#layersGrid .ly-empty')).toContainText('No stocks match');
  await page.locator('#layersGrid .ly-clear-search').click();
  await expect(page.locator('#layersQ')).toHaveValue('');
  expect(await tiles()).toEqual([...w1.upL, ...w1.upN, ...w1.dnL, ...w1.dnN]);
  expect(await lyH(), 'after the searches: the same height').toBe(h0);

  // 6. The tier records: the measurement starts on the panel's first use (the clicks above) and settles under every
  // tier heading and in the weights line to the floors' words (ruling K; the demo's few dozen stocks give "not enough history").
  const recs = page.locator('#layersGrid .ly-tierh .ly-hzrec');
  for (let i = 0; i < await recs.count(); i++) await expect(recs.nth(i), 'the measurement settles').toHaveText(REC, { timeout: 30_000 });
  await expect(page.locator('#layersCal')).toHaveText(/Likely up: (\d+% beat the S&P 500|no measured edge|not enough history)/);

  // 7. The hover card (a pointer that hovers; a touch screen has none): a pick's card, a market tile's reading with the
  // series it was read on, a sector's; keyboard focus shows it too; Hover off hides it.
  if (!testInfo.project.use.hasTouch) {
    const tile = page.locator('#layersGrid .ly-tile').first();
    const sym = await tile.getAttribute('data-sym');
    await tile.hover();
    await expect(page.locator('#layersTip')).toBeVisible();
    await expect(page.locator('#layersTip')).toContainText(sym);
    // since 2026-12-08 (owner: the readings "as a hover over to support the rating in each of the pertinent display
    // boxes"): each stock letter in words with its points, and the 13-week strip the rule 3 line is read on
    await expect(page.locator('#layersTip')).toContainText('Moving averages');
    await expect(page.locator('#layersTip')).toContainText('Stochastic');
    await expect(page.locator('#layersTip svg.ly-pic'), 'the tile card carries the 13-week strip').toHaveCount(1);
    const tipBox = await page.locator('#layersTip').boundingBox(), vp = page.viewportSize();
    expect(tipBox.x >= 0 && tipBox.y >= 0 && tipBox.x + tipBox.width <= vp.width + 1 && tipBox.y + tipBox.height <= vp.height + 1, 'the card fits the screen').toBe(true);
    await page.mouse.move(1, 1);
    await expect(page.locator('#layersTip')).toBeHidden();
    if (!wide) await page.locator('#layersWxBtn').click();
    // a market tile: its readings and the series the rule read (D: the VIX with the rule's lines, Fear & Greed)
    await wx.locator('.ly-wtile[data-out="D"]').first().hover();
    await expect(page.locator('#layersTip')).toContainText('Fear gauge');
    await expect(page.locator('#layersTip svg.ly-pic'), 'VIX and Fear & Greed drawn').toHaveCount(2);
    await page.mouse.move(1, 1);
    await expect(page.locator('#layersTip')).toBeHidden();
    await secs.first().hover();
    await expect(page.locator('#layersTip')).toContainText('Sector trend');
    await expect(page.locator('#layersTip svg.ly-pic').first(), 'the sector fund against the S&P 500 drawn').toBeVisible();
    await page.mouse.move(1, 1);
    await expect(page.locator('#layersTip')).toBeHidden();
    if (!wide) await page.locator('#layersWxBtn').click();
    // keyboard: focus on a tile shows its card; leaving hides it (ruling 15: hover paired with focus). Only a KEYBOARD focus:
    // after a pointer press a programmatic focus (a tap, or a dialog handing focus back) draws nothing (Codex P2, PR #387)
    await page.mouse.click(1, 1);
    await tile.focus();
    await page.waitForTimeout(100);
    await expect(page.locator('#layersTip'), 'focus after a pointer press shows no card').toBeHidden();
    await page.locator('#layersHover').focus();
    await page.keyboard.press('Shift');
    await tile.focus();
    await expect(page.locator('#layersTip'), 'focus shows the card').toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#layersTip'), 'Escape hides a keyboard-shown card').toBeHidden();
    await page.locator('#layersHover').focus();
    await tile.focus();
    await expect(page.locator('#layersTip'), 'the next keyboard focus shows it again').toBeVisible();
    await page.locator('#layersHover').focus();
    await expect(page.locator('#layersTip')).toBeHidden();
    await page.locator('#layersHover').click();
    await expect(page.locator('#layersHover')).toHaveAttribute('aria-pressed', 'false');
    await tile.hover();
    await page.waitForTimeout(300);
    await expect(page.locator('#layersTip'), 'Hover off: no card').toBeHidden();
    await page.locator('#layersHover').click();
  }

  // 8. A note opens and Escape closes it.
  const note = page.locator('.ly-note > button').first();
  await note.click();
  await expect(note).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('.ly-note .ly-pop').first()).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(note).toHaveAttribute('aria-expanded', 'false');
  await page.mouse.move(1, 1);
  await expect(page.locator('.ly-note .ly-pop').first(), 'closed once the pointer leaves').toBeHidden();

  // 9. The panel's edges: it starts on the Stochastic charts' left edge; from the desk row's 1120px gate up it ends on
  // Ask the desk's right edge (owner 2026-11-13: "shrink its width so that it lines up with the ask desk"), and below it,
  // wider than a phone, on the charts' right edge. A horizon switch moves none of them.
  const lyBox = () => page.evaluate(() => {
    const r = document.getElementById('layersPanel').getBoundingClientRect(), c = document.querySelector('.area-charts').getBoundingClientRect();
    const a = document.querySelector('section[aria-labelledby="askTitle"]').getBoundingClientRect();
    return { l: Math.round(r.left), r: Math.round(r.right), h: Math.round(r.height), cl: Math.round(c.left), cr: Math.round(c.right), ar: Math.round(a.right) };
  });
  await page.evaluate(() => window.scrollTo(0, 0));
  const box1 = await lyBox();
  await page.locator('#layersHz button[data-h="m3"]').click();
  const box3 = await lyBox();
  expect(box3, '1 week and 3 months: the same panel box').toEqual(box1);
  // the weights line's length changes with the horizon: inside the fixed-height box a line it gains takes room from the
  // picks (on CI's web fonts the 3-month line wrapped once more at 393px and moved the panel 17px when it sat in the head)
  await expect(page.locator('.ly-decks .ly-picks > #layersCal'), 'the weights line is the picks box\'s footer').toHaveCount(1);
  await page.locator('#layersHz button[data-h="w1"]').click();
  const vw = (page.viewportSize() || { width: 0 }).width;
  if (vw >= 1120) expect([box1.l, box1.r], 'from the charts\' left edge to Ask the desk\'s right edge').toEqual([box1.cl, box1.ar]);
  else if (vw > 640) expect([box1.l, box1.r], 'stacked desk row: as wide as the Stochastic charts').toEqual([box1.cl, box1.cr]);
  expect(await page.evaluate(() => { const g = document.getElementById('layersGrid'); return g.scrollWidth - g.clientWidth; }), 'the picks fit their box: nothing to scroll sideways').toBeLessThanOrEqual(1);
  await noSideways('decks');

  // 10. The stock card opens through openModal: focus inside, the page behind inert, Escape closes, focus returns.
  // Its ladder (rulings J and K): the four horizons, each a tier in words, a signed score and its measured record; the
  // pressed rung is the panel's horizon and picking another rewrites the Why block in place. Why (owner 2026-12-08:
  // readings in words with their points, no letters, a one-word label a row): the score split into its four layers,
  // each into its rows, the rows adding up to the layer and the layers to the score.
  const opener = page.locator('#layersGrid .ly-tile').first();
  const sym = await opener.getAttribute('data-sym');
  await opener.click();
  await expect(dlg).toBeVisible();
  await expect(page.locator('#layersDetailTitle')).toContainText(sym);
  await expect(page.locator('#layersDetailClose')).toBeFocused();
  await expect(page.locator('#layersDetailBody svg').first()).toBeVisible();
  const lads = page.locator('#layersDetailBody .ly-horizons .ly-lad');
  await expect(lads).toHaveCount(4);
  await expect(lads.locator('.ly-ladh')).toHaveText(['1 week', '1 month', '3 months', '6 months']);
  await expect(lads.nth(0)).toHaveAttribute('aria-pressed', 'true');
  for (let i = 0; i < 4; i++) {
    await expect(lads.nth(i).locator('.ly-hzchip')).toHaveText(/^(Likely up|Lean up|Toss-up|Lean to lag|Likely to lag)$/);
    await expect(lads.nth(i).locator('.ly-num')).toHaveText(/^[+−]?\d+(\.\d)?$/);
    await expect(lads.nth(i).locator('.ly-hzrec'), 'the measurement settles').toHaveText(REC, { timeout: 30_000 });
  }
  await expect(page.locator('#layersDetailBody .ly-horizons p.ly-muted:not(.ly-hznote)').last()).toContainText(/every 5th session .* cuts/);
  // ruling O: the card says what the down side measures, and that 1 week has shown no edge, with the study's two rates
  await expect(page.locator('#layersDetailBody .ly-horizons p.ly-muted:not(.ly-hznote)').last()).toContainText('trailing the S&P 500, not a fall in price');
  await expect(page.locator('#layersDetailBody .ly-horizons .ly-hznote')).toHaveText(/^No edge shown at 1 week: .*Likely up beat the S&P 500 over the next week 51% of the time and Likely to lag trailed it 50%, a coin flip\./);
  const whyOk = async (h) => page.evaluate(([sym, h]) => {
    const st = lyData.stocks.find(s => s.sym === sym), bd = layersHzBreakdown(st, lyData, h), why = document.querySelector('#layersDetailBody .ly-why');
    const num = t => Number(t.replace('−', '-').replace('+', ''));
    const head = why.querySelector('.ly-layer-h .ly-muted').textContent;
    const lays = [...why.querySelectorAll('.ly-lay')].map(l => l.className.replace(/.*ly-lay--(\w+).*/, '$1'));
    let layerSum = 0; const problems = [];
    for (const name of lays) {
      const lay = why.querySelector('.ly-lay--' + name), rows = [...lay.querySelectorAll('.ly-ln')], L = bd.layers[name];
      if (rows.length !== L.rows.length) problems.push(name + ' rows ' + rows.length + ' vs ' + L.rows.length);
      rows.forEach((r, i) => { if (r.querySelector('.ly-lb').textContent !== L.rows[i].word || r.querySelector('.ly-lv').textContent !== L.rows[i].value || r.dataset.k !== L.rows[i].k) problems.push(name + ' row ' + i); });
      const sum = rows.reduce((s, r) => s + num(r.querySelector('.ly-lp').textContent), 0), lp = lay.querySelector('.ly-lpts');
      if (name === 'options') {
        // the options lean runs in SHADOW (ruling M): its rows are drawn with the points they WOULD add, flagged, and count in nothing
        if (!lay.querySelector('.ly-lnote') || !/In shadow \(ruling M/.test(lay.querySelector('.ly-lnote').textContent)) problems.push('options note');
        if (!L.shadow || L.pts !== 0 || L.w !== 0) problems.push('options counted');
        if (rows.length !== (st.opt && st.opt.state === 'read' ? (h === 'w1' || h === 'm1' ? 3 : 1) : 0)) problems.push('options rows ' + rows.length + ' at ' + h);
        if (rows.some(r => !r.classList.contains('is-shadow') || !/would add/.test(r.title))) problems.push('a shadow row not flagged');
        if (rows.length && !/^would add [+−]?\d+(\.\d)?$/.test(lp.textContent)) problems.push('options head ' + lp.textContent);
        if (rows.length && Math.abs(sum - num(lp.textContent.replace('would add ', ''))) > 0.06) problems.push('options sums ' + sum + ' vs ' + lp.textContent);
        if (!rows.length && lp) problems.push('options carries points');
        continue;
      }
      if (rows.length && Math.abs(sum - num(lp.textContent)) > 0.06) problems.push(name + ' sums ' + sum + ' vs ' + lp.textContent);
      if (rows.length) layerSum += num(lp.textContent);
    }
    if (!/^score [+−]?\d+(\.\d)? · \d+(st|nd|rd|th) of \d+ · (Likely up|Lean up|Toss-up|Lean to lag|Likely to lag)$/.test(head)) problems.push('head ' + head);
    if (Math.abs(layerSum - bd.score) > 0.25) problems.push('layers ' + layerSum + ' vs ' + bd.score);
    if (/\b[A-K]\b/.test([...why.querySelectorAll('.ly-lb')].map(e => e.textContent).join(' ').replace(/S&P/g, ''))) problems.push('a letter');
    return { lays, h3: why.querySelector('h3').textContent, words: [...why.querySelectorAll('.ly-lay--stock .ly-lb')].map(e => e.textContent),
      optWords: [...why.querySelectorAll('.ly-lay--options .ly-lb')].map(e => e.textContent), optRead: !!(st.opt && st.opt.state === 'read'), problems };
  }, [sym, h]);
  const why1 = await whyOk('w1');
  expect(why1.problems, 'Why at 1 week: rows in words, sums to the layer, layers to the score').toEqual([]);
  expect(why1.lays).toEqual(['stock', 'options', 'sector', 'macro']);
  expect(why1.h3).toBe('Why, at 1 week');
  expect(why1.words, 'at 1 week G, H and K carry nothing (ruling J): the streak, the two stochastics and the rule').toEqual(['Streak', 'Stochastic', 'Daily', 'Rule 3']);
  await expect(page.locator('#layersDetailBody .ly-lay--stock .ly-lh .ly-muted')).toHaveText('64% of the score');
  await expect(page.locator('#layersDetailBody .ly-lay--options .ly-lh .ly-muted').first()).toHaveText('30% in shadow');
  // the options lean's three rows (rules v22, ruling M, 2026-12-09): Flow, Unusual and Skew at 1 week, in words, muted and italic,
  // each saying what it would add; at 6 months the split leaves Skew alone
  expect(why1.optWords, 'the three options rows at 1 week').toEqual(why1.optRead ? ['Flow', 'Unusual', 'Skew'] : []);
  if (why1.optRead) {
    await expect(page.locator('#layersDetailBody .ly-lay--options .ly-ln.is-shadow')).toHaveCount(3);
    await expect(page.locator('#layersDetailBody .ly-ln[data-k="flow"] .ly-lv')).toHaveText(/^put\/call \d\.\d\d, /);
    await expect(page.locator('#layersDetailBody .ly-ln[data-k="unusual"] .ly-lv')).toHaveText(/^(no unusual strike today|calls \$|puts \$|mixed: calls \$)/);
    await expect(page.locator('#layersDetailBody .ly-ln[data-k="skew"] .ly-lv')).toHaveText(/^[+−]?\d+\.\d pts, (within 4 of|\d+\.\d (steeper|flatter) than) the day's median \([+−]?\d+\.\d\)$/);
    expect(await page.evaluate(() => getComputedStyle(document.querySelector('#layersDetailBody .ly-ln.is-shadow .ly-lp')).fontStyle), 'a shadow row\'s points in italics').toBe('italic');
    expect(await page.evaluate(() => [...document.querySelectorAll('#layersDetailBody .ly-lay--options .ly-lp')].every(n => !/^rgb\((91, 227, 138|255, 138, 140|47, 158, 79|191, 64, 69)\)$/.test(getComputedStyle(n).color))), 'no BUY or SELL ink on a shadow row').toBe(true);
  }
  await lads.nth(3).click();
  await expect(lads.nth(3)).toHaveAttribute('aria-pressed', 'true');
  await expect(lads.nth(0)).toHaveAttribute('aria-pressed', 'false');
  const why6 = await whyOk('m6');
  expect(why6.problems, 'Why at 6 months').toEqual([]);
  expect(why6.h3).toBe('Why, at 6 months');
  expect(why6.words.slice(0, 3)).toEqual(['200-day', '50-day', '25-day']);
  expect(why6.optWords, 'at 6 months Flow and Unusual have no split: Skew alone').toEqual(why6.optRead ? ['Skew'] : []);
  expect(await page.evaluate(() => lyState.h), 'the ladder changes the card, not the panel').toBe('w1');
  if (!testInfo.project.use.hasTouch) {
    // a Why row: the evidence behind it on hover — J is two strips (the 13-week %K with the 30 and 80 lines, the daily
    // with its %D), a macro row the market series the rule read
    await page.locator('#layersDetailBody .ly-ln[data-k="J"]').first().hover();
    await expect(page.locator('#layersTip')).toContainText('13-week stochastic');
    await expect(page.locator('#layersTip svg.ly-pic')).toHaveCount(2);
    await expect(page.locator('#layersTip svg.ly-pic path.ly-wk')).toHaveCount(1);
    await expect(page.locator('#layersTip svg.ly-pic path.ly-dd'), 'the daily %D is drawn').toHaveCount(1);
    expect(await page.locator('#layersTip svg.ly-pic').first().locator('text').allTextContents(), 'the 30 and 80 lines are labelled').toEqual(expect.arrayContaining(['30', '80']));
    await page.locator('#layersDetailBody .ly-ln[data-k="G"]').first().hover();
    await expect(page.locator('#layersTip svg.ly-pic path.ly-ma200'), 'the 200-day average drawn').toHaveCount(1);
    await page.locator('#layersDetailBody .ly-ln[data-k="A"]').first().hover();
    await expect(page.locator('#layersTip')).toContainText('Brent oil');
    if (why1.optRead) {
      await lads.nth(0).click();
      await page.locator('#layersDetailBody .ly-ln[data-k="flow"]').hover();
      await expect(page.locator('#layersTip'), 'a shadow row\'s evidence card says so').toContainText('In shadow (ruling M, 2026-12-09)');
      await expect(page.locator('#layersTip')).toContainText('Flow');
    }
    await page.mouse.move(1, 1);
    await expect(page.locator('#layersTip')).toBeHidden();
  }
  // The Options market block (step 2b, ruling L): READINGS only, right after Why — put/call against the stock's own ten-session
  // average, volume, the straddle's expected move, ATM implied volatility with its percentile, skew, premium, unusual strikes — and a
  // line pointing at Why for the points they would add, in shadow (ruling M). The demo's numbers are made up and say so.
  const opt = page.locator('#layersDetailBody .ly-options');
  await expect(opt).toHaveCount(1);
  expect(await page.evaluate(() => { const b = document.querySelector('#layersDetailBody .ly-why'), n = b && b.nextElementSibling; return !!b && b.previousElementSibling.classList.contains('ly-horizons') && !!n && n.classList.contains('ly-plan') && !!n.nextElementSibling && n.nextElementSibling.classList.contains('ly-options'); }), 'Horizons, Why, the Options plan (ruling P), then the Options market').toBe(true);
  // The Options plan (ruling P): whether a new call passes today, in the rule's own words, and — when the chain names a
  // contract — the line as two prices worked here from the feed's row: the stock 5% under its close, the option at half its mid.
  const planBlock = page.locator('#layersDetailBody .ly-plan');
  await expect(planBlock.locator('.ly-layer-h h3')).toHaveText('Options plan');
  await expect(planBlock.locator('.ly-planv')).toHaveText(/^(Passes the options rules today: |Held back today: |Not on the options list: )/);
  const planWant = await page.evaluate(() => { const sym = document.getElementById('layersDetailTitle').textContent, r = lyOpt.stocks.get(sym), p = r && !r.missed ? layersOptionsPlan(r) : null;
    return p && p.ok ? { stock: (Math.round(r.spot * 0.95 * 100) / 100).toFixed(2), opt: (Math.round((p.bid + p.ask) / 2 * 100) / 100 / 2), strike: p.strike } : null; });
  if (planWant) {
    await expect(planBlock.locator('.ly-optrow').nth(2).locator('.ly-num')).toContainText('stock $' + Number(planWant.stock).toLocaleString('en-US', { minimumFractionDigits: 2 }));
    await expect(planBlock.locator('.ly-optrow').first().locator('.ly-num')).toContainText('$' + planWant.strike + ' call, ');
    await expect(planBlock.locator('.ly-plansim'), 'the demo may simulate the call').toHaveText('Simulate this call');
  } else await expect(planBlock.locator('.ly-plansim')).toHaveCount(0);
  await expect(planBlock.locator('p.ly-muted').last()).toContainText('Paper trade first: the past option prices behind these rules were modelled, not measured.');
  await expect(opt.locator('.ly-layer-h .ly-muted')).toContainText('the points they would add are in Why above, in shadow');
  const optRows = opt.locator('.ly-optrow');
  const optDemo = await page.evaluate(sym => { const r = lyOpt.stocks.get(sym); return { missed: !!r.missed, un: r.missed ? 0 : r.read.un.length }; }, sym);
  if (optDemo.missed) await expect(opt.locator('.ly-optstate')).toContainText('Missed');
  else {
    await expect(optRows).toHaveCount(7);
    const labels = await optRows.locator('> span:first-child').allTextContents();
    expect(labels).toEqual(['Put/call', 'Volume', 'Expected move', 'Implied volatility', 'Skew', 'Premium traded', 'Unusual strikes']);
    await expect(optRows.nth(0).locator('.ly-num')).toHaveText(/^\d\.\d\d$/);
    await expect(optRows.nth(0).locator('.ly-optnote')).toContainText(/\d\.\d× the \d\.\d\d average of 10 of its last 10 sessions/);
    await expect(optRows.nth(1).locator('.ly-num')).toHaveText(/^[\d,]+ contracts$/);
    await expect(optRows.nth(2).locator('.ly-num')).toHaveText(/^±\d+\.\d%$/);
    await expect(optRows.nth(2).locator('.ly-optnote')).toContainText(/^by [A-Z][a-z]{2} \d+, \d{4} \(10 days\)/);
    await expect(optRows.nth(3).locator('.ly-num')).toHaveText(/^\d+%$/);
    await expect(optRows.nth(3).locator('.ly-optnote')).toContainText(/\d+th percentile of its last 60 sessions/);
    await expect(optRows.nth(4).locator('.ly-num')).toHaveText(/^[+−]?\d+\.\d pts$/);
    await expect(optRows.nth(5).locator('.ly-num')).toHaveText(/^\$[\d.]+[Mk]$/);
    await expect(optRows.nth(6).locator('.ly-num')).toHaveText(optDemo.un ? String(optDemo.un) : 'none');
    await expect(optRows.nth(6).locator('.ly-unusual li')).toHaveCount(optDemo.un);
    if (optDemo.un) await expect(optRows.nth(6).locator('.ly-unusual li').first()).toHaveText(/^(CALL|PUT) \d+ [A-Z][a-z]{2} \d+, \d{4} · [\d,]+ traded vs [\d,]+ open · \$[\d.]+[Mk] · (at the ask|at or under the mid)$/);
  }
  await expect(opt.locator('.ly-muted').last()).toContainText('demo: made-up numbers');
  expect(await page.evaluate(() => [...document.querySelectorAll('#layersDetailBody .ly-options *')].every(n => !/^rgb\((91, 227, 138|255, 138, 140|47, 158, 79|191, 64, 69)\)$/.test(getComputedStyle(n).color) && !/buy|sell/i.test(n.className))), 'no BUY or SELL ink on a reading (ruling A: the readings are not a verdict)').toBe(true);
  expect(await page.locator('#layersPanel .ly-ring, #layersPanel .is-held, #layersDetailBody .ly-ring').count(), 'the hold-back ring is gone (ruling I)').toBe(0);
  expect(await page.evaluate(() => !!document.getElementById('layersPanel').closest('[inert]')), 'the panel behind is inert').toBe(true);
  expect(await fitChecked(page.locator('#layersDetailBackdrop .modal-panel')), 'the stock card fits the screen').toEqual([]);
  await page.keyboard.press('Escape');
  await expect(dlg).toBeHidden();
  await expect(opener).toBeFocused();
  // The one demo stock whose chain had rolled on (MISSED) says so in place of readings; a stock with unusual strikes lists each one
  // (both reached through the search, which opens any scored stock's card); the not-yet list names the layer as reserved with its readings' date.
  const optCases = await page.evaluate(() => { const scored = lyData.stocks.map(s => s.sym); const rows = [...lyOpt.stocks.values()].filter(r => scored.includes(r.sym));
    return { missed: (rows.find(r => r.missed) || {}).sym || null, unusual: (rows.find(r => !r.missed && r.read.un.length > 1) || {}).sym || null, n: lyOpt.n, missedN: lyOpt.missed }; });
  expect(optCases.missed, 'the demo has one missed stock among the scored').toBeTruthy();
  expect(optCases.unusual, 'the demo has a stock with two unusual strikes').toBeTruthy();
  for (const [which, want] of [['missed', /^Missed: .+ chain had already rolled to the next session/], ['unusual', null]]) {
    await page.locator('#layersQ').fill(optCases[which]);
    await expect(page.locator('#layersGrid .ly-tile').first()).toHaveAttribute('data-sym', optCases[which]);
    await page.locator('#layersQ').press('Enter');
    await expect(dlg).toBeVisible();
    await expect(page.locator('#layersDetailTitle')).toHaveText(optCases[which]);
    if (want) { await expect(opt.locator('.ly-optstate')).toHaveText(want); await expect(opt.locator('.ly-optrow')).toHaveCount(0); }
    else { await expect(opt.locator('.ly-optrow .ly-unusual li')).toHaveCount(2); await expect(opt.locator('.ly-optstate')).toHaveCount(0); }
    await page.keyboard.press('Escape');
    await expect(dlg).toBeHidden();
  }
  await page.locator('#layersQ').fill('');
  await expect(page.locator('#layersNotYet')).toContainText('The options market layer counts nothing yet: its rule (the options lean, ruling M of 2026-12-09) runs in SHADOW');
  await expect(page.locator('#layersNotYet')).toContainText(`Readings for ${optCases.n} stocks at the close of`);
  await expect(page.locator('#layersNotYet')).toContainText(`(${optCases.missedN} missed) are in each stock's write-up`);
  expect(await lyH(), 'at the end: the same height').toBe(h0);
  expect(await page.evaluate(() => window.__roLoops), 'no ResizeObserver loop (WebKit raises it as a page error)').toEqual([]);
  expect(errs, 'no page errors on the demo').toEqual([]);

  // 11. Live: the panel stays hidden (real data or nothing). The backend is answered here, never reached.
  const live = await browser.newPage();
  await live.route(`${LIVE_BACKEND}/**`, r => r.fulfill({ status: 503, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{}' }));
  await liveUnlockedStub(live);
  await live.goto(new URL('./', page.url()).href);
  await live.waitForFunction(() => typeof DESK !== 'undefined' && DESK.mode !== 'demo', null, { timeout: 20000 });
  await live.waitForTimeout(1500);
  await expect(live.locator('#layersPanel')).toBeHidden();
  expect(await live.evaluate(() => [document.getElementById('layersPanel').hidden, lyData === null]), 'hidden, and nothing scored').toEqual([true, true]);
  await live.close();
});

// S83 — The Layers Heat Map's live feed (desk-layers; step 2 built 2026-11-14, step 3 deployed and switched on the same
// day). The switch ships ON (DESK_LAYERS_LIVE); with it off — the test rewrites config.js — the page never calls the
// feed. With it on the panel stays hidden until a real payload has been scored, then shows it under an EOD lamp with the close it
// is for; a sweep still gathering the next session is named in the stamp and does not rescore; a failed poll keeps
// the render under a STALE lamp; a Fear & Greed history that stopped is called STALE. The payload is the demo input
// encoded the way desk-layers encodes it (plain dates, cents, no dividend runs) and gzipped.
const lyEncode = (b) => {
  const cents = x => Math.round(x * 100), c = b.c.map(cents);
  const n = c.length, z = k => (b[k] || b.c);
  return { t: b.t, c: c.map((v, i) => (i ? v - c[i - 1] : v)), o: z('o').map((x, i) => cents(x) - c[i]), h: z('h').map((x, i) => cents(x) - c[i]),
    l: z('l').map((x, i) => cents(x) - c[i]), v: (b.v || new Array(n).fill(0)).map(x => Math.round(x)) };
};

test('S83: the Layers panel loads its live feed only when switched on, and shows real data or nothing', async ({ page, browser }) => {
  test.setTimeout(120_000);
  await gotoDemo(page, '#layersGrid .ly-tile', 20000);
  const demo = await page.evaluate(() => buildDemoLayersInput(new Date()));
  const prev = (iso, k) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - k); return d.toISOString().slice(0, 10); };
  const fgOld = prev(demo.asOf, 20);
  const payload = (fgLast, src = demo) => ({
    ok: true, v: 1, asOf: src.asOf, built: 'x', cal: [],
    market: Object.fromEntries(Object.entries(src.market).map(([k, b]) => [k, lyEncode(b)])),
    funds: Object.fromEntries(Object.entries(src.funds).map(([k, b]) => [k, lyEncode(b)])),
    stocks: src.stocks.map(s => ({ s: s.sym, n: s.name, sec: s.sector, sub: s.sub, sp: s.sp ? 1 : 0, b: lyEncode(s.bars) })),
    fred: Object.fromEntries(Object.entries(src.fred).map(([k, a]) => [k, a.map(x => [x.d, x.v])])),
    fg: (fgLast ? src.fearGreed.filter(x => x.d <= fgLast) : src.fearGreed).map(x => [x.d, x.v]),
    fgLast: fgLast || src.fearGreed[src.fearGreed.length - 1].d,
    etfs: src.etfs.map(s => ({ s: s.sym, n: s.name, b: lyEncode(s.bars) })),
    excluded: [{ sym: 'QQQ', name: 'Invesco QQQ Trust', why: 'a fund' }],
  });
  const CORS = { 'access-control-allow-origin': '*', 'access-control-expose-headers': 'x-layers-asof, x-layers-target, x-layers-done, x-layers-total, x-layers-failed' };
  const answers = [];
  const OCORS = { 'access-control-allow-origin': '*', 'access-control-expose-headers': 'x-options-asof, x-options-target, x-options-done, x-options-total, x-options-failed' };
  const calls = [], optCalls = [], optAnswers = [];
  const shutPages = new Set();
  const shut = async (live) => { shutPages.add(live); await live.close(); };
  const open = async (switchOn) => {
    const live = await browser.newPage();
    await live.route(`${LIVE_BACKEND}/**`, r => r.fulfill({ status: 503, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{}' }));
    await liveUnlockedStub(live);
    await live.route(`${LIVE_BACKEND}/functions/v1/desk-options`, r => {
      if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 200, headers: { ...OCORS, 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST, OPTIONS' } });
      optCalls.push(Date.now());
      const a = optAnswers.shift();
      if (!a) return r.fulfill({ status: 503, headers: OCORS, contentType: 'application/json', body: '{}' });
      const { sweepDone, sweepTotal, ...wire } = a;   // a sweep still going behind the body served (the feed gathering the session again)
      return r.fulfill({ status: 200, headers: { ...OCORS, 'x-options-asof': a.asOf, 'x-options-target': a.asOf, 'x-options-done': String(sweepDone ?? a.n), 'x-options-total': String(sweepTotal ?? a.n) }, contentType: 'application/octet-stream', body: gzipSync(JSON.stringify(wire)) });
    });
    await live.route(`${LIVE_BACKEND}/functions/v1/desk-layers`, r => {
      if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 200, headers: { ...CORS, 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST, OPTIONS' } });
      calls.push(Date.now());
      const a = answers.shift() || { status: 503 };
      if (a.status === 503) return r.fulfill({ status: 503, headers: CORS, contentType: 'application/json', body: '{}' });
      const head = { ...CORS, 'x-layers-target': a.target, 'x-layers-done': String(a.done), 'x-layers-total': String(a.total), ...(a.failed ? { 'x-layers-failed': '1' } : {}) };
      if (!a.payload) return r.fulfill({ status: 200, headers: head, contentType: 'application/json', body: JSON.stringify({ ok: true, ready: false, target: a.target, done: a.done, total: a.total }) });
      return r.fulfill({ status: 200, headers: { ...head, 'x-layers-asof': a.payload.asOf }, contentType: 'application/octet-stream', body: gzipSync(JSON.stringify(a.payload)) });
    });
    // config.js is asked for more than once: by the page, and by the measurement worker each time a payload is scored
    // (scripts/layers-worker.js, importScripts). WebKit sends the worker's request through this route too, and it can
    // still be here when the step closes the page: the fetched answer is then thrown away under the handler
    // ("apiResponse.text: Response has been disposed", iPhone and iPad, CI runs of #427 and #428). A request of a page
    // this test has closed (`shut`, below) has nobody to answer, so its failure is not one; any other failure still is.
    await live.route(/\/scripts\/config\.js/, async r => {
      try {
        const res = await r.fetch();
        const shipped = await res.text();
        expect(shipped, 'the switch is in config.js, on as shipped').toContain('const DESK_LAYERS_LIVE = true;');
        expect(shipped, 'the options feed\'s switch ships ON (deployed 2026-12-09)').toContain('const DESK_OPTIONS_LIVE = true;');
        await r.fulfill({ response: res, body: switchOn ? shipped : shipped.replace('const DESK_LAYERS_LIVE = true;', 'const DESK_LAYERS_LIVE = false;').replace('const DESK_OPTIONS_LIVE = true;', 'const DESK_OPTIONS_LIVE = false;') });
      } catch (e) {
        if (!shutPages.has(live)) throw e;
      }
    });
    await live.goto(new URL('./', page.url()).href);
    await live.waitForFunction(() => typeof DESK !== 'undefined' && DESK.mode !== 'demo', null, { timeout: 20000 });
    return live;
  };

  // 1. Switched off (the way back, no deploy): the feed is never asked, the panel stays hidden.
  let live = await open(false);
  await live.waitForTimeout(1500);
  expect(calls.length, 'switched off: desk-layers is never called').toBe(0);
  expect(optCalls.length, 'switched off: desk-options is never called either').toBe(0);
  await expect(live.locator('#layersPanel')).toBeHidden();
  await expect(live.locator('#sigPanel'), 'switched off: the Trading signals panel stays hidden too').toBeHidden();
  await expect(live.locator('#gaugesPanel'), 'switched off: the Gauges panel stays hidden too').toBeHidden();
  await shut(live);

  // 2. Switched on, the first sweep not finished: still hidden, nothing scored.
  answers.push({ target: demo.asOf, done: 40, total: 590 });
  live = await open(true);
  await expect.poll(() => calls.length, { timeout: 15000 }).toBe(1);
  await expect.poll(() => optCalls.length, { timeout: 15000 }, 'switched on: the options feed is asked at boot, on its own clock').toBe(1);
  await live.waitForTimeout(500);
  expect(await live.evaluate(() => [document.getElementById('layersPanel').hidden, lyData === null])).toEqual([true, true]);
  expect(await live.evaluate(() => [document.getElementById('sigPanel').hidden, sgHist === null]), 'no payload: no signals panel').toEqual([true, true]);
  expect(await live.evaluate(() => [document.getElementById('gaugesPanel').hidden, ggData === null, !!document.querySelector('#ggBig svg')]), 'no payload: no gauges, real data or nothing').toEqual([true, true, false]);

  // 3. A payload: scored and shown, EOD, the close it is for; the demo's own line is not there.
  answers.push({ target: demo.asOf, done: 590, total: 590, payload: payload() });
  await live.evaluate(() => lyLivePoll());
  await expect(live.locator('#layersPanel')).toBeVisible();
  await expect(live.locator('#layersGrid .ly-tile').first()).toBeVisible();
  const n = await live.evaluate(() => lyData.stocks.length);
  expect(n, 'every demo stock with enough history is scored').toBeGreaterThan(40);
  await expect(live.locator('#layersLamp')).toHaveText('EOD');
  await expect(live.locator('#layersLamp')).toHaveClass(/\blamp--eod\b/);
  const day = await live.evaluate(() => lyDay(lyData.asOf));
  await expect(live.locator('#layersStamp')).toHaveText('Close of ' + day);
  expect(await live.evaluate(() => lyData.source)).toBe('live');
  const notYet = live.locator('#layersNotYet');
  await expect(notYet).toContainText('QQQ (a fund)');
  // The options feed (on since 2026-12-09) answered 503 at boot (deskGzFeed throws on a non-2xx, so nothing was answered): the not-yet list and the write-up say so, and no made-up reading reaches live.
  expect(optCalls.length, 'the options feed was asked once').toBe(1);
  await expect(notYet).toContainText('No readings: its feed has not answered yet.');
  await live.locator('#layersGrid .ly-tile').first().click();
  await expect(live.locator('#layersDetailBody .ly-options .ly-optstate')).toHaveText('No options readings: its feed has not answered yet.');
  await expect(live.locator('#layersDetailBody .ly-options .ly-optrow')).toHaveCount(0);
  expect(await live.evaluate(() => lyOpt)).toBeNull();
  await live.keyboard.press('Escape');
  await expect(live.locator('#layersDetailBackdrop')).toBeHidden();
  // 3b. The options feed serves a body (the wire shape desk-options writes): read in place — the not-yet line counts it, a read stock's
  // write-up prints the block's rows and its unusual strike, a MISSED stock's says so. Nothing is scored by it (readings only, ruling L).
  const [sA, sB] = await live.evaluate(() => lyData.stocks.slice(0, 2).map(s => s.sym));
  const exp = await live.evaluate(a => lyAddDays(a, 9), demo.asOf);
  optAnswers.push({ ok: true, v: 1, asOf: demo.asOf, built: 'x', n: 1, missed: 1, stocks: [
    { s: sA, spot: 100, read: { cv: 1200, pv: 600, co: 5000, po: 4000, cp: 250000, pp: 90000, iv: 0.35, ivM: 0.32, skew: 4.2, move: 5.1, moveExp: exp, moveDays: 9, n: 80, exps: [exp],
      un: [{ t: 'C', k: 105, e: exp, d: 9, v: 3000, oi: 400, pm: 450000, ask: true }] }, hist: [] },
    { s: sB, missed: true, hist: [] },
  ], idx: { '^VIX9D': [[demo.asOf, 15.2]], '^VVIX': [[demo.asOf, 95.1]], '^SKEW': [[demo.asOf, 140.3]] } });
  await live.evaluate(() => lyOptPoll());
  await expect.poll(() => optCalls.length).toBe(2);
  await expect(notYet).toContainText('Readings for 1 stocks at the close of ' + day + ' (1 missed)');
  expect(await live.evaluate(() => [lyOpt.asOf, lyOpt.stocks.size, lyOpt.n, lyOpt.missed])).toEqual([demo.asOf, 2, 1, 1]);
  await live.evaluate(sym => openLayersDetail(lyData.stocks.find(s => s.sym === sym)), sA);
  const optA = live.locator('#layersDetailBody .ly-options');
  await expect(optA.locator('.ly-optstate')).toHaveCount(0);
  await expect(optA.locator('.ly-optrow')).toHaveCount(7);
  await expect(optA.locator('.ly-optrow').first().locator('.ly-num')).toHaveText('0.50');
  await expect(optA.locator('.ly-optrow .ly-unusual li')).toHaveCount(1);
  await expect(optA.locator('.ly-optrow .ly-unusual li').first()).toContainText('CALL 105');
  // The Options plan (ruling P) on a body from the feed BEFORE it gathered the plan chain (v: 1, what is deployed until
  // desk-options v3 is): nothing is invented — no contract is named, and the block and the Options list say what is missing.
  const planA = live.locator('#layersDetailBody .ly-plan');
  await expect(planA.locator('.ly-planv')).toContainText('the 2 to 3 month chain is not gathered yet');
  await expect(planA.locator('.ly-optrow').filter({ hasText: /^Contract/ }).locator('.ly-num')).toHaveText('none');
  await expect(planA.locator('.ly-plansim')).toHaveCount(0);
  await live.keyboard.press('Escape');
  await expect(live.locator('#layersDetailBackdrop')).toBeHidden();
  await live.locator('#layersKind [data-kind="options"]').click();
  await expect(live.locator('#layersGrid .ly-oplban.is-wait')).toHaveText('The options feed has not gathered the 2 to 3 month chain or the earnings dates for this close, so no contract can be named.');
  await expect(live.locator('#layersGrid .ly-opl[data-pass="true"]'), 'no contract, so nothing passes').toHaveCount(0);
  for (const t of await live.locator('#layersGrid .ly-opl[data-fund] .ly-mv').allTextContents()) expect(t).toBe('no contract');
  // …and on a v3 body (v: 2) of the NEXT session, in the wire shape desk-options v3 writes: the plan chain's calls as
  // [strike, bid, ask, last, open interest] and the next report as [first day, last day, estimate?]. Spot 100, mids 16.0 /
  // 11.6 / 7.6 / 4.3 at 85 / 90 / 95 / 100: the 95 call would lose 46% on a 5% fall, so the plan steps down to the 90 call
  // (36%), $1,160 a contract, the line at the stock's $95.00 or the option's $5.80 — the unit test's hand-worked example.
  const nextOpt = await live.evaluate(a => lyAddSessions(a, 1), demo.asOf), far = await live.evaluate(a => lyAddDays(a, 78), demo.asOf);
  const planWire = { e: far, d: 77, c: [[100, 4.2, 4.4, 4.3, 900], [85, 15.9, 16.1, 16, 50], [90, 11.5, 11.7, 11.6, 640], [95, 7.5, 7.7, 7.6, 300]] };
  const readWire = { cv: 1200, pv: 600, co: 5000, po: 4000, cp: 250000, pp: 90000, iv: 0.35, ivM: 0.32, skew: 4.2, move: 5.1, moveExp: exp, moveDays: 9, n: 80, exps: [exp], un: [] };
  const v3Body = { ok: true, v: 2, asOf: nextOpt, built: 'x', n: 2, missed: 1, stocks: [
    { s: sA, spot: 100, read: readWire, hist: [], plan: planWire, er: [far, far, true] },
    { s: 'SPY', spot: 100, read: readWire, hist: [], plan: planWire },
    { s: sB, missed: true, hist: [] },
  ], idx: {} };
  optAnswers.push(v3Body);
  await live.evaluate(() => lyOptPoll());
  await expect.poll(() => optCalls.length).toBe(3);
  // Its quotes are of the NEXT close while the scores are still of this one (the two feeds sweep on their own clocks):
  // the contract is shown for reference and NOTHING passes (Codex P2, PR #405) — a plan's prices and its days to expiry
  // belong to the close they were read at.
  const spyLive = live.locator('#layersGrid .ly-opl[data-fund="SPY"]');
  await expect(live.locator('#layersGrid .ly-oplban.is-wait')).toHaveText(/^The options quotes are of .+ and the scores of .+: no contract passes until both are of the same close\. The contracts below are for reference\.$/);
  await expect(spyLive).toHaveAttribute('data-pass', 'false');
  await expect(spyLive.locator('.ly-mv')).toHaveText(/^\$90 call · /);
  await expect(spyLive.locator('.ly-chip--rule')).toHaveText(/^Held: the options quotes are of [A-Z][a-z]{2} \d+, \d{4}, not of the close the scores are of \([A-Z][a-z]{2} \d+, \d{4}\)$/);
  await expect(live.locator('#layersGrid .ly-opl[data-pass="true"]')).toHaveCount(0);
  // …then a body of the scores' own close that an older version of the feed built (no plan chain: `v: 1`), and after it
  // the SAME session's body built again with the plans. The feed replaces a session's body once its stocks have been
  // gathered again, so the page must take a body whose `built` differs though its close does not (Codex P2, PR #406):
  // the first says "not gathered", the second is held by nothing.
  optAnswers.push({ ok: true, v: 1, asOf: demo.asOf, built: 'old', n: 2, missed: 1, stocks: v3Body.stocks.map(s => (s.missed ? s : { s: s.s, spot: s.spot, read: s.read, hist: [] })), idx: {}, sweepDone: 120, sweepTotal: 565 });
  await live.evaluate(() => lyOptPoll());
  await expect.poll(() => optCalls.length).toBe(4);
  // the feed is still gathering that session again behind the body it served: the page keeps to the fast pace, because
  // each request moves the sweep one step
  expect(await live.evaluate(() => lyOptLive.behind), 'a sweep still going is asked again at the fast pace').toBe(true);
  await expect(live.locator('#layersGrid .ly-oplban.is-wait')).toHaveText(/^The options feed has not gathered the 2 to 3 month chain or the earnings dates for this close/);
  await expect(spyLive.locator('.ly-mv')).toHaveText('no contract');
  optAnswers.push(Object.assign({}, v3Body, { asOf: demo.asOf, built: 'new' }));
  await live.evaluate(() => lyOptPoll());
  await expect.poll(() => optCalls.length).toBe(5);
  await expect(live.locator('#layersGrid .ly-oplban.is-wait')).toHaveCount(0);
  expect(await live.evaluate(() => lyOptLive.behind), 'the finished body of the session: the slow pace').toBe(false);
  // the same body once more changes nothing
  optAnswers.push(Object.assign({}, v3Body, { asOf: demo.asOf, built: 'new' }));
  const heldBody = await live.evaluate(async () => { const was = lyOpt; await lyOptPoll(); return was === lyOpt; });
  expect(heldBody, 'a body of the same close and the same build is not decoded again').toBe(true);
  await expect(spyLive).toHaveAttribute('data-pass', 'true');
  await expect(spyLive.locator('.ly-mv')).toHaveText(/^\$90 call · \d{1,2}\/\d{1,2}$/);
  await expect(spyLive.locator('.ly-chip--opt').nth(0)).toHaveText('One contract $1,160');
  await expect(spyLive.locator('.ly-chip--opt').nth(1)).toHaveText('Line $95.00 or option $5.80');
  await expect(spyLive.locator('.ly-chip--opt').nth(2)).toHaveText('5% fall costs 36%');
  await expect(spyLive.locator('.ly-chip--opt').nth(3), 'the target: 10% over the stock, double the option (ruling R)').toHaveText('Target $110.00 or option $23.20');
  await expect(live.locator('#layersGrid .ly-opl[data-fund="QQQ"] .ly-mv'), 'a fund the body does not carry names no contract').toHaveText('no contract');
  await live.locator('#layersKind [data-kind="stocks"]').click();
  await live.evaluate(sym => openLayersDetail(lyData.stocks.find(s => s.sym === sym)), sA);
  await expect(planA.locator('.ly-optrow').filter({ hasText: /^Contract/ }).locator('.ly-num')).toContainText('$90 call, ');
  await expect(planA.locator('.ly-optrow').filter({ hasText: /^The line/ }).locator('.ly-num')).toHaveText('stock $95.00 or option $5.80');
  await expect(planA.locator('.ly-optrow').filter({ hasText: /^The target/ }).locator('.ly-num')).toHaveText('stock $110.00 or option $23.20');
  // the chain's lowest strike is 85 and the 90 call with the stock 10% up needs 81.82: an estimate, and it says so
  await expect(planA.locator('.ly-optrow').filter({ hasText: /^A 10% rise pays/ }).locator('.ly-num')).toHaveText('about 77%');
  await expect(planA.locator('.ly-optrow').filter({ hasText: /^A 10% rise pays/ }).locator('.ly-optnote')).toContainText('estimated');
  await expect(planA.locator('.ly-optrow').filter({ hasText: /^Earnings/ }).locator('.ly-optnote')).toContainText('(estimate), after the last day to hold');
  await expect(planA.locator('.ly-optrow').filter({ hasText: /^Bid\/ask gap/ }).locator('.ly-optnote'), 'a stock\'s gap is read against 3% (ruling S)').toHaveText(/^(under 3%|3% or more) of the option's price/);
  await expect(planA.locator('.ly-plansim'), 'live and unlocked: the call can be paper traded').toHaveCount(await live.evaluate(() => (simOn() ? 1 : 0)));
  await live.keyboard.press('Escape');
  await expect(live.locator('#layersDetailBackdrop')).toBeHidden();
  await live.evaluate(sym => openLayersDetail(lyData.stocks.find(s => s.sym === sym)), sB);
  await expect(live.locator('#layersDetailBody .ly-options .ly-optstate')).toContainText('Missed: ' + sB);
  await expect(live.locator('#layersDetailBody .ly-plan .ly-planv'), 'a missed chain names no contract').toContainText('no chain read for the session');
  await expect(live.locator('#layersDetailBody .ly-plan .ly-plansim')).toHaveCount(0);
  await expect(live.locator('#layersDetailBody .ly-options .ly-optrow')).toHaveCount(0);
  await live.keyboard.press('Escape');
  await expect(live.locator('#layersDetailBackdrop')).toBeHidden();
  await expect(notYet).not.toContainText('this is the demo');
  await expect(notYet).not.toContainText('Fear & Greed');
  // The Trading signals panel (S86) reads the same payload: shown, the same lamp and stamp, the watchlist ETF's rows in it.
  await expect(live.locator('#sigPanel')).toBeVisible();
  await expect(live.locator('#sigLamp')).toHaveText('EOD');
  await expect(live.locator('#sigStamp')).toHaveText('Close of ' + day);
  const want = await page.evaluate(() => { const h = layersSignalHistory(buildDemoLayersInput(new Date())); return [h.rows.length, h.rows.filter(r => r.etf).length]; });
  expect(await live.evaluate(() => [sgHist.rows.length, sgHist.rows.filter(r => r.etf).length]), 'the payload gives the demo\'s own signals, the ETF\'s included').toEqual(want);
  expect(want[1], 'the demo ETF has signals to carry').toBeGreaterThan(0);
  // The Gauges panel (S90) reads the same payload and that day's breadth: shown, the same lamp and stamp, the rules' own big needle.
  await expect(live.locator('#gaugesPanel')).toBeVisible();
  await expect(live.locator('#ggLamp')).toHaveText('EOD');
  await expect(live.locator('#ggStamp')).toHaveText('Close of ' + day);
  /* the panel's own input is the payload's, with the 3-month VIX attached where the page fetched it (the event alarm) */
  expect(await live.evaluate(() => [ggInput[2] === lyInput, ggInput[0].asOf === lyInput.asOf])).toEqual([true, true]);
  const wantGg = await live.evaluate(() => { const g = layersGauges(ggInput[0], lyData.breadth); return [(g.big > 0 ? '+' : g.big < 0 ? '−' : '') + Math.abs(g.big) + ' of 100', g.word, g.list.map(x => x.needle).join()]; });
  await expect(live.locator('#ggRead')).toHaveText(wantGg[0]);
  await expect(live.locator('#ggWord')).toHaveText(wantGg[1]);
  expect(await live.evaluate(() => LAYERS_GAUGES.list.map(g => document.querySelector('#ggRows .gg-tile[data-k="' + g.k + '"]').dataset.needle).join()), 'nine needles off the payload').toBe(wantGg[2]);
  await expect(live.locator('#ggRows .gg-tile[data-k="events"]'), 'the event alarm has its tile').toHaveCount(1);
  await expect(live.locator('#panelStrip a[data-strip="gauges"]')).toBeVisible();

  // 4. The next session is still being gathered: named in the stamp, nothing rescored.
  const next = prev(demo.asOf, -1);
  // The panel is not rebuilt either (Codex P2, PR #372): the same tile node and the keyboard focus on it survive the poll.
  await live.evaluate(() => { window.__lyBefore = lyData; window.__lyTile = document.querySelector('#layersGrid .ly-tile'); window.__lyTile.focus(); });
  answers.push({ target: next, done: 120, total: 590, payload: payload() });
  await live.evaluate(() => lyLivePoll());
  expect(await live.evaluate(() => window.__lyTile.isConnected && document.activeElement === window.__lyTile),
    'an unchanged day leaves the panel as it was (no rebuild, focus kept)').toBe(true);
  await expect(live.locator('#layersStamp')).toHaveText(new RegExp('^Close of ' + day.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ' · gathering .+: 120 of 590$'));
  expect(await live.evaluate(() => window.__lyBefore === lyData), 'the same session is not scored again').toBe(true);

  // 5. A failed poll keeps the render, STALE.
  answers.push({ status: 503 });
  await live.evaluate(() => lyLivePoll());
  await expect(live.locator('#layersLamp')).toHaveText('STALE');
  await expect(live.locator('#layersLamp')).toHaveClass(/\blamp--stale\b/);
  await expect(live.locator('#layersStamp')).toContainText('feed unreachable');
  await expect(live.locator('#sigLamp'), 'the signals panel follows the feed\'s lamp').toHaveText('STALE');
  await expect(live.locator('#sigStamp')).toContainText('feed unreachable');
  await expect(live.locator('#ggLamp'), 'the Gauges panel follows the feed\'s lamp').toHaveText('STALE');
  await expect(live.locator('#ggStamp')).toContainText('feed unreachable');
  await expect(live.locator('#ggBig svg'), 'and keeps its last good render').toBeVisible();
  await expect(live.locator('#layersPanel')).toBeVisible();
  await expect(live.locator('#layersGrid .ly-tile').first()).toBeVisible();

  // 5b. The server answers with its last body but says its sweep failed (Codex P2, PR #372): STALE, never EOD.
  answers.push({ target: next, done: 0, total: 0, payload: payload(), failed: true });
  await live.evaluate(() => lyLivePoll());
  await expect(live.locator('#layersLamp')).toHaveText('STALE');
  await expect(live.locator('#layersLamp')).toHaveClass(/\blamp--stale\b/);
  await expect(live.locator('#layersStamp')).toHaveText('Close of ' + day + ' · feed failing');
  await expect(live.locator('#layersGrid .ly-tile').first()).toBeVisible();

  // 5c. A NEW session lands while a stock's card is open (Codex P2, PR #395): the card moves to that session's object for the
  // stock, every block rebuilt from it (the Why block's options rows are applied to lyData's objects, so a later options body
  // must repaint the object the card shows), its scroll kept; a stock the new session did not score keeps its card as it was.
  const demo2 = await page.evaluate(iso => buildDemoLayersInput(new Date(iso + 'T20:00:00Z')), prev(demo.asOf, -7));
  expect(demo2.asOf > demo.asOf, 'a later session').toBe(true);
  await live.evaluate(sym => openLayersDetail(lyData.stocks.find(s => s.sym === sym)), sA);
  await expect(live.locator('#layersDetailBackdrop')).toBeVisible();
  await expect(live.locator('#layersDetailBody .ly-meta p').last()).toContainText(' on ' + day);
  await live.evaluate(() => { const b = document.getElementById('layersDetailBody'); b.scrollTop = 120; window.__lyOldSt = lyDetailSt; });
  answers.push({ target: demo2.asOf, done: 590, total: 590, payload: payload(null, demo2) });
  await live.evaluate(() => lyLivePoll());
  const day2 = await live.evaluate(() => lyDay(lyData.asOf));
  expect(day2).not.toBe(day);
  await expect(live.locator('#layersDetailBackdrop'), 'the card stays open').toBeVisible();
  await expect(live.locator('#layersDetailBody .ly-meta p').last(), 'the meta line is the new session\'s').toContainText(' on ' + day2);
  expect(await live.evaluate(sym => [lyDetailSt !== window.__lyOldSt, lyDetailSt === lyData.stocks.find(s => s.sym === sym), document.getElementById('layersDetailTitle').textContent], sA),
    'the card\'s stock is the new session\'s object').toEqual([true, true, sA]);
  expect(await live.evaluate(() => document.getElementById('layersDetailBody').scrollTop), 'its scroll is kept').toBeGreaterThan(0);
  expect(await live.evaluate(() => { const st = lyDetailSt, bd = layersHzBreakdown(st, lyData, lyCardH());
    return [document.querySelector('#layersDetailBody .ly-verdict .ly-num').textContent === st.L + ' / 100', document.querySelectorAll('#layersDetailBody .ly-why .ly-lay').length,
      document.querySelector('#layersDetailBody .ly-why .ly-layer-h .ly-muted').textContent.includes('score ' + lyHzNum(bd.score) + ' ')]; }),
    'Today and Why are rebuilt from it').toEqual([true, 4, true]);
  // the stock left out of the next session keeps the card it had (nothing rebuilt, so every block is of one day)
  await live.evaluate(() => { lyData.stocks.splice(lyData.stocks.indexOf(lyDetailSt), 1); lyOptPaint(); });
  expect(await live.evaluate(() => [lyDetailSt === window.__lyOldSt, document.getElementById('layersDetailTitle').textContent]), 'a stock gone from the result: the card is left alone').toEqual([false, sA]);
  await live.keyboard.press('Escape');
  await expect(live.locator('#layersDetailBackdrop')).toBeHidden();
  await shut(live);

  // 6. A Fear & Greed history that stopped 20 days back is called STALE.
  answers.push({ target: demo.asOf, done: 590, total: 590, payload: payload(fgOld) });
  live = await open(true);
  await expect(live.locator('#layersPanel')).toBeVisible({ timeout: 20000 });
  await expect(live.locator('#layersNotYet')).toContainText('CNN Fear & Greed is STALE');
  await shut(live);
});
