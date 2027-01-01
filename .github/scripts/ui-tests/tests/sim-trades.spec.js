// Scenarios for the Simulated trades panel (the table of all scenarios: docs/testing/scenarios.md).
// Shared fixtures and helpers: lib/desk.js. Scenario numbers never change, whichever file holds them.

import { test, expect, LIVE_BACKEND, gotoDemo, liveUnlockedStub, fitChecked } from './lib/desk.js';

// ─────────────────────────────────────────────────────────────────────────────
// S85 — Simulated trades (owner 2026-11-15: "a non-funded testing of our strategies, both options and stock purchases";
// "fill that space top to bottom"; "all the data points at the moment that I initiate or trigger a trade ... recorded and
// displayed, versus the current time"; "dollar and percentage"). On the demo: the panel fills the space right of the
// Strategies Chart, sums the whole simulation for every period in $ and %, lists the trades with what each was opened
// on, opens a trade's write-up through openModal with the chart's readings THEN and NOW, opens a new trade (from the
// panel and from a stock's write-up on the Strategies Chart) and refuses a junk one. The money sums themselves are
// tools/unit/sim.test.mjs. Live, the panel is hidden until its table is switched on (DESK_SIM_LIVE).
// ─────────────────────────────────────────────────────────────────────────────
test('S85: the simulated trades panel sits beside the Strategies Chart, sums $ and % for every period, and records the chart readings when a trade opens', async ({ page, renderWitness }, testInfo) => {
  renderWitness();
  // 66 s on the WebKit projects beside another WebKit file (47-52 s before): 90 s left a quarter to spare.
  test.setTimeout(150_000);
  const errs = [];
  page.on('pageerror', e => errs.push(String(e)));
  // this scenario is the simulated side's: the switch stands there, as after the owner's own pick (S89 covers the switch)
  await page.addInitScript(() => { try { localStorage.setItem('sim_kind_v1', 'sim'); } catch {} });
  await gotoDemo(page, '#simList .sim-row', 20000);
  const wide = (page.viewportSize() || { width: 0 }).width >= 1120;
  const box = id => page.locator(id).boundingBox();
  const ly = await box('#layersPanel'), sim = await box('#simPanel');
  if (wide) {
    expect(sim.x, 'to the right of the Strategies Chart').toBeGreaterThan(ly.x + ly.width - 1);
    expect(Math.abs(sim.y - ly.y), 'top to bottom: the same top').toBeLessThan(2);
    expect(Math.abs(sim.height - ly.height), '...and the same height').toBeLessThan(2);
  } else {
    expect(sim.y, 'below the Strategies Chart on a narrower screen').toBeGreaterThan(ly.y + ly.height - 1);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'no sideways page scroll').toBe(true);
  await expect(page.locator('#simLamp')).toHaveText('Demo');
  await expect(page.locator('#simStamp')).toContainText(/started/);
  await expect(page.locator('#deskLockBtn'), 'demo has no desk lock').toBeHidden();

  // The hover card (owner 2026-12-08): the readings when the trade opened against today's, each letter in words, and the
  // closes and the 13-week %K since it opened, the opening day marked. It follows the Strategies Chart's Hover switch.
  if (!testInfo.project.use.hasTouch) {
    const row = page.locator('#simList .sim-row').first(), tip = page.locator('#layersTip');
    await row.hover();
    await expect(tip).toBeVisible();
    await expect(tip).toContainText('Then → now');
    await expect(tip).toContainText('BUY score');
    await expect(tip).toContainText('Stochastic');
    await expect(tip.locator('svg.ly-pic'), 'the closes and the %K since the trade opened').toHaveCount(2);
    await expect(tip.locator('svg.ly-pic .ly-mark'), 'the opening day marked on both').toHaveCount(2);
    await page.mouse.move(1, 1);
    await expect(tip).toBeHidden();
    await page.locator('#layersHover').click();
    await row.hover();
    await page.waitForTimeout(200);
    await expect(tip, 'Hover off: no card on a trade row either').toBeHidden();
    await page.locator('#layersHover').click();
    await page.mouse.move(1, 1);
    // the card's header says when the trade was OPENED (its own time), not the snapshot's session (Codex P2, PR #387)
    const opened = await row.evaluate(r => (simTrades.find(t => t.id === r.dataset.id) || {}).openedAt);
    await row.hover();
    await expect(tip).toContainText('opened ' + new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', month: 'short', day: 'numeric' }).format(new Date(opened)));
    await expect(tip).toContainText('close of ');
    await page.mouse.move(1, 1);
    // a write-up closed by a pointer hands focus back to the row; that focus draws no card (Codex P2, PR #387), a keyboard focus does
    await row.click();
    await expect(page.locator('#simDetailBackdrop')).toBeVisible();
    await page.locator('#simDetailClose').click();
    await expect(page.locator('#simDetailBackdrop')).toBeHidden();
    await expect(row).toBeFocused();
    await page.waitForTimeout(100);
    await expect(tip, 'focus handed back after a click: no card').toBeHidden();
    await page.locator('#layersHover').focus();
    await page.keyboard.press('Shift');
    await row.focus();
    await expect(tip, 'keyboard focus on a trade row shows its card').toBeVisible();
    await expect(tip).toContainText('Then → now');
    await page.keyboard.press('Escape');
    await expect(tip).toBeHidden();
    // a short window: the card never clips in silence — the pictures go and a line says so, the readings stay (Codex P2, PR #387)
    const vp0 = page.viewportSize();
    await page.setViewportSize({ width: vp0.width, height: 420 });
    await row.scrollIntoViewIfNeeded();
    await row.hover();
    await expect(tip).toBeVisible();
    await expect(tip).toContainText('BUY score');
    await expect(tip).toContainText('Pictures left out');
    expect(await tip.locator('svg.ly-pic').count(), 'at least one picture dropped').toBeLessThan(2);
    expect(await tip.evaluate(t => t.scrollHeight <= t.clientHeight + 1), 'nothing in the card is cut off').toBe(true);
    const sb = await tip.boundingBox();
    expect(sb.y).toBeGreaterThanOrEqual(0); expect(sb.y + sb.height).toBeLessThanOrEqual(420 + 1);
    await page.mouse.move(1, 1);
    await page.setViewportSize(vp0);
  }

  // the whole simulation: ONE period at a time, picked from a selector (owner 2026-11-16: "a selector of day, week,
  // year, month", not all five at once) — the line shows that period's $ and %, and each open trade's second figure follows it
  const pick = page.locator('#simPeriod [data-period]');
  expect(await pick.allTextContents(), 'the five periods, in order').toEqual(['Today', 'Week', 'Month', 'YTD', 'All']);
  await expect(page.locator('#simPeriod [aria-pressed="true"]'), 'Today is picked first').toHaveText('Today');
  const sumNow = () => page.locator('#simSum > span').allTextContents();
  const seen = {};
  for (const [key, label] of [['day', 'Today'], ['week', 'Week'], ['month', 'Month'], ['year', 'YTD'], ['all', 'Since start']]) {
    await page.locator(`#simPeriod [data-period="${key}"]`).click();
    await expect(page.locator(`#simPeriod [data-period="${key}"]`)).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#simPeriod [aria-pressed="true"]'), 'one period at a time').toHaveCount(1);
    const sum = await sumNow();
    expect(sum.length, label + ': one line, not five').toBe(3);
    expect(sum[0], 'the line names its period, and that it is the simulation').toBe('Sim · ' + label);
    expect(sum[1], label + ' in dollars').toMatch(/^([+−][\d,]+(\.\d\d)?|—)$/);
    expect(sum[2], label + ' in percent').toMatch(/^([+−-]?\d+\.\d\d%|—)$/);
    expect(sum[1], label + ' matches simTotals for that period').toBe(await page.evaluate((k) => simSignedMoney(simTotals(simTrades.map(t => simNumbersOf(t, simNyDay(new Date()))), k).pnl), key));
    for (const sp of await page.locator('#simSum > span').all()) {
      expect(await sp.evaluate(e => e.scrollWidth <= e.clientWidth + 1), 'the summary is never cut: ' + await sp.textContent()).toBe(true);
    }
    await expect(page.locator('#simList .sim-row').first(), 'an open trade\'s second figure follows the period').toContainText(label.toLowerCase() + ' ');
    seen[key] = sum[1];
  }
  expect(seen.all, 'since start is known on the demo').not.toBe('—');
  for (const b of await pick.all()) expect(await b.evaluate(e => e.scrollWidth <= e.clientWidth + 1), 'a period button is not cut: ' + await b.textContent()).toBe(true);
  await page.reload();
  await page.waitForSelector('#simList .sim-row');
  await expect(page.locator('#simPeriod [aria-pressed="true"]'), 'the pick survives a reload').toHaveText('All');
  await page.evaluate(() => localStorage.setItem('sim_period_v1', 'junk'));
  await page.reload();
  await page.waitForSelector('#simList .sim-row');
  await expect(page.locator('#simPeriod [aria-pressed="true"]'), 'a bad stored pick falls back to Today').toHaveText('Today');

  // the list: open trades, one of them an option, each saying what it was opened on; the closed tab holds the closed one
  const rows = page.locator('#simList .sim-row');
  await expect(rows).toHaveCount(3);
  await expect(rows.filter({ hasText: /Call|Put/ }), 'an option shows its contract line').toHaveCount(1);
  for (const r of await rows.all()) await expect(r).toContainText(/Opened .* BUY \d+ \/ SELL \d+/);
  await page.locator('#simTabs [data-tab="closed"]').click();
  await expect(page.locator('#simTabs [data-tab="closed"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(rows).toHaveCount(1);
  await page.locator('#simTabs [data-tab="open"]').click();

  // a trade's write-up: through openModal, the periods in $ and %, the chart's readings when opened and now
  const first = rows.first();
  await first.click();
  const det = page.locator('#simDetailBackdrop');
  await expect(det).toBeVisible();
  await expect(page.locator('#simDetailClose')).toBeFocused();
  const body = page.locator('#simDetailBody');
  for (const p of ['Today', 'Week', 'Month', 'YTD', 'Since start']) await expect(body.locator('tr', { hasText: p }).first()).toBeVisible();
  await expect(body.locator('th', { hasText: /^Opened$/ })).toHaveCount(1);
  await expect(body.locator('th', { hasText: /^Now$/ })).toHaveCount(1);
  for (const r of ['Verdict', 'BUY score', 'SELL score', 'Bias', '13-week %K', 'Letter A', 'Letter K', 'Signals that week']) await expect(body.locator('tr', { hasText: r }).first(), r).toHaveCount(1);
  expect(await fitChecked(page.locator('#simDetailPanel')), 'the write-up fits the screen').toEqual([]);
  await page.keyboard.press('Escape');
  await expect(det).toBeHidden();
  await expect(first).toBeFocused();

  // a new trade from the panel: refused junk, then MSFT saved with today's chart readings
  await page.locator('#simAddBtn').click();
  await expect(page.locator('#simTradeBackdrop')).toBeVisible();
  expect(await fitChecked(page.locator('#simTradePanel')), 'the form fits the screen').toEqual([]);
  await page.fill('#simSym', '!!');
  await page.locator('#simSym').dispatchEvent('change');
  await page.click('#simTradeSubmit');
  await expect(page.locator('#simTradeErr')).toBeVisible();
  await expect(rows, 'nothing saved').toHaveCount(3);
  await page.fill('#simSym', 'msft');
  await page.locator('#simSym').dispatchEvent('change');
  await expect(page.locator('#simEntry')).not.toHaveValue('');
  await expect(page.locator('#simSnapNote'), 'it says what will be recorded').toContainText(/MSFT on the Strategies Chart/);
  // the size follows the price (owner 2026-11-16): the whole number of shares closest to $100,000, said in words
  const sized = async (budget, mult) => {
    const entry = Number(await page.inputValue('#simEntry')), qty = Number(await page.inputValue('#simQty'));
    expect(Number.isInteger(qty) && qty >= 1, 'a whole number').toBe(true);
    expect(qty, `sized to about $${budget}`).toBe(Math.max(1, Math.round(budget / (entry * mult))));
    for (const q of [qty - 1, qty + 1]) if (q >= 1) expect(Math.abs(qty * entry * mult - budget), 'no whole size is closer').toBeLessThanOrEqual(Math.abs(q * entry * mult - budget));
    await expect(page.locator('#simSize')).toContainText(new RegExp('^Worth \\$[\\d,]+ \\(' + qty + (mult > 1 ? ' contract' : ' share')));
    await expect(page.locator('#simSize')).toContainText('sized to about $' + budget.toLocaleString('en-US'));
    return qty;
  };
  const msftQty = await sized(100000, 1);
  // a price typed by hand sizes it again; a quantity typed by hand is the owner's and stays through a price change
  await page.fill('#simEntry', '400');
  await expect(page.locator('#simQty')).toHaveValue('250');
  await page.fill('#simQty', '7');
  await page.fill('#simEntry', '123.45');
  await expect(page.locator('#simQty')).toHaveValue('7');
  await expect(page.locator('#simSize')).toHaveText('Worth $864 (7 shares × 123.45), your size.');
  // pressing the kind already chosen is not a switch: the owner's quantity stays (Codex P2, PR #379)
  await page.click('#simTradeForm [data-kind="stock"]');
  await expect(page.locator('#simQty')).toHaveValue('7');
  // an option: contracts of 100 shares, the count closest to $10,000 (switching to Option sizes it again)
  await page.click('#simTradeForm [data-kind="option"]');
  await page.fill('#simEntry', '3.20');
  await expect(page.locator('#simQty'), '10000 / 320 = 31.25').toHaveValue('31');
  await sized(10000, 100);
  await page.fill('#simEntry', '150');
  await expect(page.locator('#simQty'), 'one contract is $15,000: never fewer than one').toHaveValue('1');
  // back to the stock: the lookup's price again, sized again
  await page.click('#simTradeForm [data-kind="stock"]');
  // a price under $0.10 sizes to the most a trade may hold, never to a quantity that would not save (Codex P2, PR #379)
  await page.fill('#simEntry', '0.05');
  await expect(page.locator('#simQty')).toHaveValue('1000000');
  await expect(page.locator('#simSize')).toContainText('the most a simulated trade can hold');
  await page.fill('#simEntry', '');
  await page.locator('#simSym').dispatchEvent('change');
  await expect(page.locator('#simEntry')).not.toHaveValue('');
  await expect(page.locator('#simQty')).toHaveValue(String(msftQty));
  await page.click('#simTradeSubmit');
  await expect(page.locator('#simTradeBackdrop')).toBeHidden();
  await expect(rows).toHaveCount(4);
  const msft = rows.filter({ hasText: 'MSFT' }).first();
  await expect(msft).toContainText('BUY ' + msftQty);
  const snap = await page.evaluate(() => simTrades.find(t => t.sym === 'MSFT').snap);
  expect(Object.keys(snap.letters).join(''), 'every letter recorded').toBe('ABCDEFGHIJK');
  expect(typeof snap.buy === 'number' && typeof snap.sell === 'number' && typeof snap.verdict === 'string', 'scores and verdict recorded').toBe(true);

  // from a stock's write-up on the Strategies Chart
  await page.locator('#layersGrid .ly-tile').first().click();
  await expect(page.locator('#layersSimBtn')).toBeVisible();
  const sym = (await page.locator('#layersDetailTitle').textContent()).trim();
  await page.click('#layersSimBtn');
  await expect(page.locator('#layersDetailBackdrop')).toBeHidden();
  await expect(page.locator('#simTradeBackdrop')).toBeVisible();
  await expect(page.locator('#simSym')).toHaveValue(sym);
  await page.keyboard.press('Escape');
  await expect(page.locator('#simTradeBackdrop')).toBeHidden();

  // An option paper trade keeps its LINE and its CLOCK (owner ruling P, 2026-12-24): opened from a stock's Options plan, the
  // form says the line before the trade exists (half the price paid, the stock 5% under its price, the last day to hold);
  // a put or a sold option carries none and the form says so; the row and the write-up say where the trade stands, in the
  // accent — never the loss ink — once the line is crossed or the clock has run out; a closed trade says whether it was
  // closed inside the rules.
  await expect(page.locator('#simList .sim-row').filter({ hasText: /Call/ }).locator('.sim-linel'), 'the demo\'s call carries its line').toHaveText(/^(Line holds · day \d+ of 21|Line crossed [A-Z][a-z]{2} \d+: |Clock |Target reached [A-Z][a-z]{2} \d+: )/);
  await expect(page.locator('#simList .sim-row').filter({ hasNotText: /Call|Put/ }).locator('.sim-linel'), 'a stock trade carries none').toHaveCount(0);
  await page.locator('#layersKind [data-kind="options"]').click();
  const passRow = page.locator('#layersGrid .ly-opl[data-sym][data-pass="true"]').first();
  const oSym = await passRow.getAttribute('data-sym');
  await passRow.click();
  await page.locator('#layersDetailBody .ly-plansim').click();
  await expect(page.locator('#layersDetailBackdrop')).toBeHidden();
  await expect(page.locator('#simTradeBackdrop')).toBeVisible();
  await expect(page.locator('#simUnder')).toHaveValue(oSym);
  await expect(page.locator('#simRight')).toHaveValue('C');
  await expect(page.locator('#simNote')).toHaveValue('Options plan (ruling P)');
  const lineNote = page.locator('#simLineNote');
  await expect(lineNote).toHaveText(/^Line: sell at option \d+\.\d\d or [A-Z.]+ \d+\.\d\d, whichever comes first\. Last day to hold: [A-Z][a-z]{2} \d+, \d{4}\. Target: sell a quarter at option \d+\.\d\d or [A-Z.]+ \d+\.\d\d\. Once a part is sold, the rest is sold if the option falls back to \d+\.\d\d\.$/);
  const formNums = await page.evaluate(() => ({ entry: Number(document.getElementById('simEntry').value), under: simQuotes.get(document.getElementById('simUnder').value).price,
    plan: (() => { const r = lyOpt.stocks.get(document.getElementById('simUnder').value), k = Number(document.getElementById('simStrike').value), c = r.plan.c.find(x => x.k === k); return Math.round((c.b + c.a) / 2 * 100) / 100; })() }));
  expect(formNums.entry, 'the form prices the contract the plan named, at the plan\'s mid').toBe(formNums.plan);
  const half = (Math.round(formNums.entry * 0.5 * 100) / 100).toFixed(2), stop = (Math.round(formNums.under * 0.95 * 100) / 100).toFixed(2);
  await expect(lineNote, 'half the price paid, and the stock 5% under its price').toContainText('option ' + half + ' or ' + oSym + ' ' + stop + ',');
  const dbl = (Math.round(formNums.entry * 2 * 100) / 100).toFixed(2), up10 = (Math.round(formNums.under * 1.1 * 100) / 100).toFixed(2);
  await expect(lineNote, 'the target (ruling R): double the price paid, and the stock 10% over its price').toContainText('Target: sell a quarter at option ' + dbl + ' or ' + oSym + ' ' + up10 + '.');
  await page.locator('#simTradeForm [data-side="sell"]').click();
  await expect(lineNote).toHaveText('The options rules cover bought calls only: no line or clock is kept for this trade.');
  await page.locator('#simTradeForm [data-side="buy"]').click();
  await expect(lineNote).toContainText('option ' + half + ' or ' + oSym + ' ' + stop + ',');
  await page.selectOption('#simRight', 'P');
  await expect(lineNote, 'never a put: no line is drawn for one').toHaveText('The options rules cover bought calls only: no line or clock is kept for this trade.');
  await page.selectOption('#simRight', 'C');
  await expect(lineNote).toContainText('option ' + half + ' or ' + oSym + ' ' + stop + ',');
  await expect(page.locator('#simEntry')).toHaveValue(String(formNums.entry));
  await page.click('#simTradeSubmit');
  await expect(page.locator('#simTradeBackdrop')).toBeHidden();
  const kept = await page.evaluate(() => { const t = simTrades[simTrades.length - 1]; return { sym: t.sym, line: t.snap.line, asOf: t.snap.asOf, buy: typeof t.snap.buy, today: simNyDay(new Date()) }; });
  expect(kept.line, 'the line and the clock are stored with the trade, beside the chart\'s readings').toEqual({ v: 3, o: Number(half), u: Math.round(formNums.under * 100) / 100, s: Number(stop), last: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), n: 21, to: Number(dbl), ts: Number(up10), part: 0.25, f: Math.round(formNums.entry * 100) / 100 });   // f: the floor of the rest, the price paid (rules v28)
  expect(typeof kept.asOf === 'string' && kept.buy === 'number', 'the readings are still recorded').toBe(true);
  const calDays = (Date.parse(kept.line.last) - Date.parse(kept.today)) / 86400000;
  expect(calDays >= 29 && calDays <= 36, 'the last day is 21 sessions on: about a month (' + calDays + ' days)').toBe(true);
  const lineRow = page.locator('#simList .sim-row').filter({ hasText: oSym }).filter({ hasText: /Call/ }).first();
  await expect(lineRow.locator('.sim-linel')).toHaveText(/^Line holds · day 0 of 21 · stock 5\.3% above its line, option 100% above its line$/);
  await expect(lineRow.locator('.sim-linel')).toHaveAttribute('data-state', 'holds');
  await lineRow.click();
  const lbox = page.locator('#simDetailBody .sim-linebox');
  await expect(lbox.locator('h3')).toHaveText('The line and the clock');
  await expect(lbox.locator('tr').nth(0)).toHaveText(new RegExp('^Option line\\s*' + half.replace('.', '\\.') + ' \\(half the '));
  await expect(lbox.locator('tr').nth(1)).toContainText(stop + ' (5% under ' + oSym + ' at ');
  await expect(lbox.locator('tr').nth(2)).toHaveText(/^Last day to hold\s*[A-Z][a-z]{2} \d+, \d{4} \(session 21\)$/);
  await expect(lbox.locator('tr').filter({ hasText: /^Option target/ })).toHaveText(new RegExp('^Option target\\s*' + dbl.replace('.', '\\.') + ' \\(double the '));
  await expect(lbox.locator('tr').filter({ hasText: /^Stock target/ })).toContainText(up10 + ' (10% over ' + oSym + ' at ');
  await expect(lbox.locator('tr').filter({ hasText: /^At the target/ })).toContainText('Sell a quarter at whichever target comes first, then more or hold by your own call.');
  await expect(lbox.locator('tr').filter({ hasText: /^At the target/ }), 'the floor of the rest (rules v28)').toContainText(/The rest stays on its line and its clock, and once a part is sold it is sold if the option falls back to the [\d,]+\.\d\d paid\./);
  await expect(lbox.locator('tr').filter({ hasText: /^At the target/ }), 'where the part is sold, or that one contract has none').toContainText(/Sell part of it below: the rest stays open\.|One contract cannot be sold in parts\./);
  await page.keyboard.press('Escape');
  await expect(page.locator('#simDetailBackdrop')).toBeHidden();
  // the stock at its line: the row says so, in the accent and not the loss ink
  const inks = await page.evaluate(({ sym, s }) => {
    const u = simParseSym(sym).under, q = simQuotes.get(u);
    window.__simKeep = q.price; q.price = s; renderSim();
    const row = [...document.querySelectorAll('#simList .sim-row')].find(r => r.querySelector('.sim-linel[data-state="line"]'));
    const probe = document.createElement('span'); probe.className = 'sim-down'; document.getElementById('simList').appendChild(probe);
    const out = { text: row ? row.querySelector('.sim-linel').textContent : null, ink: row ? getComputedStyle(row.querySelector('.sim-linel')).color : null, loss: getComputedStyle(probe).color,
      accent: getComputedStyle(document.getElementById('simPanel')).getPropertyValue('--ly-accent').trim() };
    probe.remove();
    return out;
  }, { sym: kept.sym, s: kept.line.s });
  expect(inks.text, 'crossed: the stock is at its line').toMatch(new RegExp('^Line crossed [A-Z][a-z]{2} \\d+: the stock reached its \\$' + stop.replace('.', '\\.') + ' line: sell$'));
  expect(inks.ink !== inks.loss && !!inks.ink, 'a crossed line is a rule to act on, not a loss: never the loss ink (' + inks.ink + ' vs ' + inks.loss + ')').toBe(true);
  // the stock back above its line: the crossing is KEPT (Codex P2, PR #405) — a later poll that finds the price recovered
  // must not unsay "sell"; the opening day's low is never read from the bars, so only what was seen can say it. The demo's
  // crossing is kept for the page only, never on the device.
  const afterBack = await page.evaluate(({ sym }) => { const u = simParseSym(sym).under; simQuotes.get(u).price = window.__simKeep; renderSim();
    const n = document.querySelector('#simList .sim-linel[data-state="line"]'), t = simTrades.find(x => x.sym === sym && x.snap && x.snap.line && !x.closedAt);
    return { text: n ? n.textContent : null, seen: simSeenMap().get(simSeenKey(t)) || null, stored: localStorage.getItem('sim_line_seen_v1') }; }, { sym: kept.sym });
  expect(afterBack.text, 'the price recovered, the crossing stands').toBe(inks.text);
  expect(afterBack.seen).toEqual({ which: 'stock', on: kept.today, at: kept.line.s });
  expect(afterBack.stored, 'a made-up trade writes nothing to the device').toBeNull();
  // (the kept crossing set aside, so each of the other states can be shown on the same trade)
  const forget = () => page.evaluate(({ sym }) => { const t = simTrades.find(x => x.sym === sym && x.snap && x.snap.line && !x.closedAt); simSeenMap().delete(simSeenKey(t)); renderSim(); }, { sym: kept.sym });
  await forget();
  await expect(lineRow.locator('.sim-linel')).toHaveAttribute('data-state', 'holds');
  // The target (ruling R): the stock at 10% over its price when the trade opened. The row says to sell a quarter and
  // where the REST stands, in the accent; the price falling back does not unsay it; the write-up's box wears the state.
  const tgt = await page.evaluate(({ sym, ts }) => {
    const u = simParseSym(sym).under, q = simQuotes.get(u), keep = q.price; q.price = ts; renderSim();
    const n = document.querySelector('#simList .sim-linel[data-state="target"]'), at = n ? n.textContent : null, ink = n ? getComputedStyle(n).color : null;
    const probe = document.createElement('span'); probe.style.color = 'var(--ly-accent)'; document.getElementById('simList').appendChild(probe); const accent = getComputedStyle(probe).color; probe.remove();
    q.price = keep; renderSim();
    const b = document.querySelector('#simList .sim-linel[data-state="target"]');
    return { at, ink, accent, back: b ? b.textContent : null, lines: document.querySelectorAll('#simList .sim-linel[data-state="line"]').length };
  }, { sym: kept.sym, ts: kept.line.ts });
  expect(tgt.at).toMatch(/^Target reached [A-Z][a-z]{2} \d+: the stock reached its \$[\d,]+\.\d\d target\. Sell a quarter, then more or hold by your own call · the rest: line holds · day 0 of 21 · /);
  expect(tgt.ink, 'the target wears the accent').toBe(tgt.accent);
  expect(tgt.back, 'the stock fell back under its target: the reach stands').toMatch(/^Target reached [A-Z][a-z]{2} \d+: the stock reached its /);
  expect(tgt.lines, 'reaching the target crosses no line').toBe(0);
  // The floor of the rest (rules v28): with the target reached and a part sold, the rest is sold if the option falls
  // back to the price paid. Well above it the row names the floor; at it the row says "Back to cost: sell the rest",
  // and a price that recovers does not unsay it. With the part gone again there is no floor.
  const flo = await page.evaluate(({ sym }) => {
    const t = simTrades.find(x => x.sym === sym && x.snap && x.snap.line && !x.closedAt), q = simQuotes.get(sym), keep = q.price, f = t.snap.line.f;
    const row = () => document.querySelector(`#simList .sim-row[data-id="${t.id}"] .sim-linel`), read = () => ({ text: row().textContent, state: row().dataset.state });
    const part = { ...t, id: 'd-floor-probe', qty: 1, closedAt: new Date().toISOString(), exit: f * 2, exitSnap: null, partOf: t.id };
    simTrades.push(part); q.price = f * 1.5; renderSim(); const above = read();
    // (a fall back kept from before the floor applies — the first of several part sales was removed since — does not
    // count, and must not keep the next one from being kept: Codex P2, PR #416)
    simSeenMap().set(simSeenKey(t) + SIM_SEEN_F, { which: 'floor', on: '2020-01-02', at: f });
    q.price = f; renderSim(); const at = read(), keptOn = simSeenMap().get(simSeenKey(t) + SIM_SEEN_F).on;
    q.price = f * 1.5; renderSim(); const back = read();
    // a SECOND part sold now, after the fall back and the recovery, is a row beside the first: it reads the trade's
    // first part sale and the crossing stored with its exit, and says what it was sold after (Codex P2, PR #416)
    const second = { ...t, id: 'd-floor-probe-2', qty: 1, closedAt: new Date().toISOString(), exit: f * 1.5, exitSnap: simExitSnap(t), partOf: t.id };
    const later = { floor: second.exitSnap && second.exitSnap.floor ? second.exitSnap.floor.which : null, cross: second.exitSnap && second.exitSnap.cross ? second.exitSnap.cross.which : null, words: simLineWords(simLineOf(second), simLineState(second), true) };
    // the part is removed again: no floor applies, and the kept fall back is dropped
    const kF = simSeenKey(t) + SIM_SEEN_F, kT = simSeenKey(t) + SIM_SEEN_T, hadT = simSeenMap().get(kT);
    const keptF = simSeenMap().has(kF), lineKept = simSeenMap().has(simSeenKey(t));
    simTrades.splice(simTrades.indexOf(part), 1); renderSim();
    const dropped = !simSeenMap().has(kF), after0 = read();
    // A quote under the option's OWN line while the floor applies is a fall back and a line crossing at once (the target
    // is made a gap up here, which counts before a line crossed the same day). The fall back ranks first; when the price
    // has recovered and the part is removed, the floor goes and the line crossing still stands (Codex P2, PR #416).
    simSeenMap().set(kT, { which: 'tgap', on: hadT.on, at: t.snap.line.ts });
    simTrades.push(part); q.price = t.snap.line.o; renderSim(); const both = read();
    q.price = f * 1.5; renderSim(); const bothBack = read();
    simTrades.splice(simTrades.indexOf(part), 1); renderSim(); const stands = read();
    simSeenMap().set(kT, hadT); simSeenMap().delete(simSeenKey(t)); simSeenMap().delete(kF); q.price = keep; renderSim();
    return { f, entry: t.entry, above, at, keptOn, back, later, keptF, lineKept, dropped, after0, both, bothBack, stands, after: read() };
  }, { sym: kept.sym });
  expect(flo.f, 'the floor is the price paid').toBe(Math.round(flo.entry * 100) / 100);
  expect(flo.above.state).toBe('target');
  expect(flo.above.text).toMatch(/^Target reached [A-Z][a-z]{2} \d+: .*\. 1 sold so far; sell more or hold by your own call · the rest: line holds · day 0 of 21 · .*sold if the option falls back to the \$[\d,]+\.\d\d paid \(now 50% above\)$/);
  expect(flo.at.state, 'back at its cost: the rest is sold').toBe('line');
  expect(flo.at.text).toMatch(/^Back to cost [A-Z][a-z]{2} \d+: the option fell back to the \$[\d,]+\.\d\d paid: sell the rest · the target was reached [A-Z][a-z]{2} \d+$/);
  expect(flo.keptOn, 'the stale fall back was replaced by this one').not.toBe('2020-01-02');
  expect(flo.back.text, 'the option recovered: the fall back stands').toBe(flo.at.text);
  expect(flo.later, 'the exit of a later part stores the fall back, apart from the line').toMatchObject({ floor: 'floor', cross: null });
  expect([flo.keptF, flo.lineKept], 'the fall back is kept apart from the line: under the id + ":f", nothing under the id').toEqual([true, false]);
  expect(flo.later.words).toMatch(/^Closed on day 0 of 21, after the rest fell back to its cost [A-Z][a-z]{2} \d+ \(the option fell back to the \$[\d,]+\.\d\d paid\) · its target was reached /);
  expect(flo.dropped, 'with the part gone the kept fall back is dropped').toBe(true);
  expect(flo.after0.state).toBe('target');
  expect(flo.both.text, 'under both: the fall back ranks first').toMatch(/^Back to cost [A-Z][a-z]{2} \d+: the option fell back to the \$[\d,]+\.\d\d paid: sell the rest/);
  expect(flo.bothBack.text).toBe(flo.both.text);
  expect(flo.stands.text, 'the part removed after the price recovered: the line crossing still stands').toMatch(/^Line crossed [A-Z][a-z]{2} \d+: the option reached its \$[\d,]+\.\d\d line: sell/);
  expect(flo.after.state, 'no part sold, no floor').toBe('target');
  expect(flo.after.text).toMatch(/Sell a quarter, then more or hold by your own call · the rest: line holds/);
  await lineRow.click();
  await expect(page.locator('#simDetailBody .sim-linebox')).toHaveAttribute('data-state', 'target');
  await expect(page.locator('#simDetailBody .sim-linebox .sim-linenow')).toContainText('Sell a quarter, then more or hold by your own call');
  // at its target with nothing sold yet, "Sell how many" starts at the rule's quarter (desk_030); all of it closes the trade
  const tq = await page.evaluate(({ sym }) => { const t = simTrades.find(x => x.sym === sym && x.snap && x.snap.line && !x.closedAt); return { qty: t.qty, part: simPartQty(t.qty, t.snap.line.part) }; }, { sym: kept.sym });
  if (tq.part) {
    await expect(page.locator('#simExitQty')).toHaveValue(String(tq.part));
    await expect(page.locator('#simCloseBtn')).toHaveText('Sell ' + tq.part + ' of ' + tq.qty);
    await expect(page.locator('#simPartHint')).toContainText('A quarter of ' + tq.qty + ' is ' + tq.part + '.');
    await page.locator('#simExitQty').fill(String(tq.qty));
    await expect(page.locator('#simCloseBtn')).toHaveText('Close trade');
  } else {
    await expect(page.locator('#simExitQty'), 'one contract cannot be sold in parts').toHaveCount(0);
    await expect(lbox.locator('tr').filter({ hasText: /^At the target/ })).toContainText('One contract cannot be sold in parts.');
  }
  await page.keyboard.press('Escape');
  await expect(page.locator('#simDetailBackdrop')).toBeHidden();
  // the option at double the price paid reaches it too, when the stock has not
  await page.evaluate(({ sym }) => { const t = simTrades.find(x => x.sym === sym && x.snap && x.snap.line && !x.closedAt); simSeenMap().delete(simSeenKey(t) + SIM_SEEN_T); renderSim(); }, { sym: kept.sym });
  await expect(lineRow.locator('.sim-linel')).toHaveAttribute('data-state', 'holds');
  expect(await page.evaluate(({ sym, to }) => { const q = simQuotes.get(sym), keep = q.price; q.price = to; renderSim();
    const n = document.querySelector('#simList .sim-linel[data-state="target"]'), out = n ? n.textContent : null; q.price = keep;
    const t = simTrades.find(x => x.sym === sym && x.snap && x.snap.line && !x.closedAt); simSeenMap().delete(simSeenKey(t) + SIM_SEEN_T); renderSim(); return out; }, { sym: kept.sym, to: kept.line.to }))
    .toMatch(/^Target reached [A-Z][a-z]{2} \d+: the option reached its \$[\d,]+\.\d\d target\. Sell a quarter/);
  await expect(lineRow.locator('.sim-linel')).toHaveAttribute('data-state', 'holds');
  // the option at its own line, the stock above its own; and it too stays crossed once the option is back
  const optCross = await page.evaluate(({ sym, o }) => { const q = simQuotes.get(sym); window.__simKeepO = q.price; q.price = o; renderSim();
    const at = document.querySelector('#simList .sim-linel[data-state="line"]').textContent; q.price = window.__simKeepO; renderSim();
    const n = document.querySelector('#simList .sim-linel[data-state="line"]'); return { at, back: n ? n.textContent : null }; }, { sym: kept.sym, o: kept.line.o });
  expect(optCross.at).toMatch(/^Line crossed [A-Z][a-z]{2} \d+: the option reached its \$\d+\.\d\d line: sell$/);
  expect(optCross.back, 'the option recovered, the crossing stands').toBe(optCross.at);
  // …and it goes WITH a part sold now (Codex P2, PR #412): the part is a row with an id of its own, so the crossing the
  // device keeps under its trade's id is stored with the exit and read back by the closed row
  const partKeeps = await page.evaluate(({ sym }) => {
    const t = simTrades.find(x => x.sym === sym && x.snap && x.snap.line && !x.closedAt), snap = simExitSnap(t);
    const part = { ...t, id: 'd-part-probe', qty: 1, closedAt: new Date().toISOString(), exit: simQuotes.get(sym).price, exitSnap: snap, partOf: t.id };
    const bare = { ...part, exitSnap: simSnapshot(t.sym) };
    return { cross: snap && snap.cross ? snap.cross.which : null, words: simLineWords(simLineOf(part), simLineState(part), true), bare: simLineWords(simLineOf(bare), simLineState(bare), true) };
  }, { sym: kept.sym });
  expect(partKeeps.cross, 'the exit stores the crossing known then').toBe('option');
  expect(partKeeps.words).toMatch(/^Closed on day 0 of 21, after its line was crossed [A-Z][a-z]{2} \d+ \(the option reached its \$\d+\.\d\d line\)$/);
  expect(partKeeps.bare, 'without it the part would read as inside its line').toBe('Closed on day 0 of 21, inside its line and its clock');
  await forget();
  // the clock: the last day reached with both lines holding
  expect(await page.evaluate(({ sym }) => { const t = simTrades.find(x => x.sym === sym && x.snap && x.snap.line && !x.closedAt); window.__simKeepL = t.snap.line.last; t.snap.line.last = simNyDay(new Date()); renderSim();
    const n = document.querySelector('#simList .sim-linel[data-state="clock"]'); const out = n ? n.textContent : null; t.snap.line.last = window.__simKeepL; renderSim(); return out; }, { sym: kept.sym })).toMatch(/^Clock ran out [A-Z][a-z]{2} \d+ \(day 0 of 21\): sell$/);
  await expect(lineRow.locator('.sim-linel')).toHaveAttribute('data-state', 'holds');
  // closed inside its line and its clock: the closed tab says so
  await lineRow.click();
  await page.click('#simCloseBtn');
  await expect(page.locator('#simDetailBackdrop')).toBeHidden();
  await page.locator('#simTabs [data-tab="closed"]').click();
  await expect(page.locator('#simList .sim-row').filter({ hasText: oSym }).filter({ hasText: /Call/ }).locator('.sim-linel')).toHaveText('Closed on day 0 of 21, inside its line and its clock');
  await page.locator('#simTabs [data-tab="open"]').click();
  await page.locator('#layersKind [data-kind="stocks"]').click();

  // Part sales (desk_030, owner 2026-12-25): "Sell how many" starts at all of it; fewer sells a PART, which becomes a
  // closed trade of its own with the trade's entry and opening time, while the rest stays open.
  await page.locator('#simTabs [data-tab="open"]').click();
  const psale = await page.evaluate(() => { const t = simTrades.find(x => !x.closedAt && x.partOf == null && Number.isInteger(x.qty) && x.qty >= 8 && simParsed(x).kind === 'stock'); return t ? { id: t.id, qty: t.qty } : null; });
  expect(psale, 'the demo holds an open stock trade to sell part of').not.toBeNull();
  const psRest = page.locator(`#simList .sim-row[data-id="${psale.id}"]`);
  await psRest.click();
  const psQty = page.locator('#simExitQty'), psBtn = page.locator('#simCloseBtn');
  await expect(psQty, 'all of it unless said otherwise').toHaveValue(String(psale.qty));
  await expect(psBtn).toHaveText('Close trade');
  await expect(page.locator('#simPartHint')).toHaveText('Fewer than all ' + psale.qty + ' sells a part: it becomes a closed trade of its own and the rest stays open.');
  await psQty.fill('0');
  await psBtn.click();
  await expect(page.locator('#simDetailErr')).toHaveText('Sell a whole number from 1 to ' + psale.qty + '.');
  await expect(page.locator('#simDetailBackdrop'), 'nothing was sold').toBeVisible();
  await psQty.fill('3');
  await expect(psBtn).toHaveText('Sell 3 of ' + psale.qty);
  await psBtn.click();
  await expect(page.locator('#simDetailBackdrop')).toBeHidden();
  const psSplit = await page.evaluate(id => { const t = simTrades.find(x => x.id === id), parts = simTrades.filter(x => x.partOf === id);
    return { qty: t.qty, open: !t.closedAt, parts: parts.map(x => ({ qty: x.qty, closed: !!x.closedAt, entry: x.entry === t.entry, opened: x.openedAt === t.openedAt, exit: x.exit > 0, own: x.id !== id })) }; }, psale.id);
  expect(psSplit, 'the trade keeps the rest; the part is a closed trade of its own').toEqual({ qty: psale.qty - 3, open: true, parts: [{ qty: 3, closed: true, entry: true, opened: true, exit: true, own: true }] });
  await expect(psRest.locator('.sim-side'), 'what is left, and how many were sold out of it').toHaveText(new RegExp('^(BUY|SELL) ' + (psale.qty - 3) + ' · 3 sold$'));
  await psRest.click();
  await expect(page.locator('#simDetailBody')).toContainText('3 shares in 1 sale, each on the Closed tab');
  await expect(psQty, 'what is left').toHaveValue(String(psale.qty - 3));
  await page.keyboard.press('Escape');
  await expect(page.locator('#simDetailBackdrop')).toBeHidden();
  await page.locator('#simTabs [data-tab="closed"]').click();
  const psPart = page.locator('#simList .sim-row').filter({ has: page.locator('.sim-side', { hasText: /· part$/ }) });
  await expect(psPart).toHaveCount(1);
  await expect(psPart.locator('.sim-side')).toHaveText(/^(BUY|SELL) 3 · part$/);
  await psPart.click();
  await expect(page.locator('#simDetailBody')).toContainText('Sold out of a larger trade; the rest of it is its own row.');
  await expect(psQty, 'a closed part has nothing left to sell').toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.locator('#simDetailBackdrop')).toBeHidden();
  await page.locator('#simTabs [data-tab="open"]').click();

  // the demo's made-up trades never outlive the mode they were made for: this page forced live (the way S68 and
  // others do) drops them and prices nothing through the real quote feed (WebKit raised six CORS page errors when
  // they were priced from a CI runner, PR #376)
  const flipped = await page.evaluate(async () => {
    const asked = [];
    window.deskQuote = (sym) => { asked.push(sym); return Promise.resolve({ ok: false }); };
    window.deskSimList = () => Promise.resolve({ ok: false, error: 'refused' });
    DESK.mode = 'live'; DESK.authed = true;
    await simRepaint();
    const out = { trades: simTrades.length, rows: document.querySelectorAll('#simPanel .sim-row').length, asked };
    DESK.mode = 'demo'; DESK.authed = false;
    return out;
  });
  expect(flipped, 'forced live: no demo trade kept, drawn or priced').toEqual({ trades: 0, rows: 0, asked: [] });

  // A LIVE trade's first crossing is kept on the device (`sim_line_seen_v1`; the table has no door that rewrites an open
  // trade): seen once, it survives the price's recovery AND a reload of the page's memory; a trade that is gone takes its
  // entry with it; a stored entry that is not a crossing is not read. An invented ticker, never a holding.
  const seenLive = await page.evaluate(() => {
    const today = simNyDay(new Date()), occ = simOcc('ZZZT', '2027-03-19', 'C', 100), keepFor = simFor;
    const t = { id: 'L1', sym: occ, side: 'buy', qty: 1, mult: 100, entry: 10, openedAt: new Date().toISOString(), snap: { line: simLineFor(10, 100, today) }, closedAt: null, exit: null };
    const out = {};
    try {
      localStorage.setItem('sim_line_seen_v1', JSON.stringify({ L1: { which: 'clock', on: today, at: 1 }, gone: { which: 'stock', on: today, at: 1 } }));
      DESK.mode = 'live'; simSeen = null; simTrades = [t];
      simQuotes.set(occ, { price: 9 }); simQuotes.set('ZZZT', { price: 94 });
      out.unread = [simLineState(t).state, simSeenMap().has('L1') && simSeenMap().get('L1').which === 'stock'];   // splits not read: said, not kept
      simQuotes.set('ZZZT', { price: 99, splits: [], barsFor: simPriceDay() });
      out.start = simLineState(t).state;                                   // a stored "clock" is not a crossing
      simQuotes.get('ZZZT').price = 94; out.crossed = simLineState(t).state;
      out.stored = JSON.parse(localStorage.getItem('sim_line_seen_v1'));   // written, and the trade that is gone pruned
      simQuotes.get('ZZZT').price = 99; out.recovered = simLineState(t).state;
      simSeen = null; out.reloaded = simLineState(t).hit;                  // read back from the device
      out.words = simLineWords(t.snap.line, simLineState(t), false);
      // a CLOSED trade is judged on what came before its exit (Codex P2, PR #405): closed at 9 with both lines holding, and
      // the day's bar — read later — shows the stock ending under its line: the trade's outcome is not rewritten
      const c = Object.assign({}, t, { id: 'L2', closedAt: new Date().toISOString(), exit: 9 });
      simTrades = [t, c];
      simQuotes.set('ZZZT', { price: 90, series: { t: [today], o: [100], h: [101], l: [90], c: [90] } });
      out.closed = simLineWords(c.snap.line, simLineState(c), true);
    } finally {
      simTrades = []; simQuotes.delete(occ); simQuotes.delete('ZZZT'); simSeen = null; localStorage.removeItem('sim_line_seen_v1');
      DESK.mode = 'demo'; simFor = keepFor;
    }
    out.today = today;
    return out;
  });
  expect(seenLive.unread, 'splits not read yet: the fall is said, never kept').toEqual(['line', false]);
  expect(seenLive.start).toBe('holds');
  expect(seenLive.crossed).toBe('line');
  expect(seenLive.stored, 'the crossing is on the device, the gone trade\'s entry is not').toEqual({ L1: { which: 'stock', on: seenLive.today, at: 94 } });
  expect(seenLive.recovered, 'the price recovered: still crossed').toBe('line');
  expect(seenLive.reloaded).toEqual({ which: 'stock', on: seenLive.today, at: 94 });
  expect(seenLive.words).toMatch(/^Line crossed [A-Z][a-z]{2} \d+: the stock reached its \$95\.00 line: sell$/);
  expect(seenLive.closed, 'prices from after the exit do not rewrite a closed trade').toBe('Closed on day 0 of 21, inside its line and its clock');

  // A trade's daily bars are read ONCE per New York day (dashboard review E5, owner 2026-12-09: they only give the closes
  // before the week, month and year began); the price (`info`) is read on every poll. A forced refresh reads both, a new
  // day reads the bars again, and a failed read keeps the bars it had and is asked again on the next poll.
  const dailyRounds = await page.evaluate(async () => {
    const asked = [], real = window.deskQuote;
    let dailyOk = true;
    window.deskQuote = (sym, kind) => {
      asked.push(kind);
      if (kind === 'info') return Promise.resolve({ ok: true, info: { price: 10, change: 1 } });
      return Promise.resolve(dailyOk ? { ok: true, series: { t: ['2026-11-02'], c: [9] }, splits: [] } : { ok: false, error: 'down' });
    };
    DESK.mode = 'live';
    const out = [];
    try {
      for (const step of ['first', 'again', 'force', 'newday-fails', 'retry', 'after']) {
        asked.length = 0;
        dailyOk = step !== 'newday-fails';
        if (step === 'newday-fails') simQuotes.get('ZZQA').seriesDay = '2000-01-03';
        const q = await simQuote('ZZQA', step === 'force');
        out.push({ step, asked: asked.slice().sort().join('+'), price: q.price, bars: !!(q.series && q.series.c.length) });
      }
    } finally { DESK.mode = 'demo'; window.deskQuote = real; simQuotes.delete('ZZQA'); }
    return out;
  });
  expect(dailyRounds, 'daily bars once a New York day, the price every poll').toEqual([
    { step: 'first', asked: 'daily+info', price: 10, bars: true },
    { step: 'again', asked: 'info', price: 10, bars: true },
    { step: 'force', asked: 'daily+info', price: 10, bars: true },
    { step: 'newday-fails', asked: 'daily+info', price: 10, bars: true },
    { step: 'retry', asked: 'daily+info', price: 10, bars: true },
    { step: 'after', asked: 'info', price: 10, bars: true },
  ]);

  expect(errs, 'no page errors').toEqual([]);

  // Live, through the REAL boot of an unlocked desk with the table's doors stubbed in the browser (nothing reaches
  // Supabase; every other backend call is a fast 503). Switched off (config.js rewritten, the way back with no deploy)
  // the panel is not shown and no door is asked. Switched on it lists the owner's trades, and an open, a close and a
  // remove each go through their own door with the tab's PIN and the exact argument names desk_028 declares, then
  // read the list again. A refused read says so under a STALE lamp and never draws made-up trades.
  const doors = [];
  let simRows = [], listOk = true;
  const ROW = { id: 7, opened_at: '2026-11-02T15:00:00+00:00', sym: 'ZZQA', side: 'buy', qty: 10, mult: 1, entry: 50, note: '',
    snap: { buy: 61, sell: 22, letters: { A: [1, 0] } }, closed_at: null, exit: null, exit_snap: null };
  const openLive = async (switchOn) => {
    const live = await page.context().newPage();
    await live.route(`${LIVE_BACKEND}/**`, r => r.fulfill({ status: 503, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{}' }));
    await liveUnlockedStub(live);
    await live.route(new RegExp('/rest/v1/rpc/desk_sim_'), r => {
      const fn = r.request().url().split('/rpc/')[1], body = JSON.parse(r.request().postData() || '{}');
      doors.push({ fn, body });
      const ok = (o) => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(o) });
      if (fn === 'desk_sim_list') return ok(listOk ? { ok: true, trades: simRows } : { ok: false });
      if (fn === 'desk_sim_open_once') { simRows = [...simRows, { ...ROW, id: 8, sym: body.p_sym, side: body.p_side, qty: body.p_qty, entry: body.p_entry, snap: body.p_snap }]; return ok({ ok: true, id: 8 }); }
      if (fn === 'desk_sim_close') { simRows = simRows.map(t => (t.id === body.p_id ? { ...t, closed_at: '2026-11-14T15:00:00+00:00', exit: body.p_exit } : t)); return ok({ ok: true }); }
      if (fn === 'desk_sim_part_once') {   // desk_030: the part is a new closed row pointing at its trade, which keeps the rest
        const t = simRows.find(x => x.id === body.p_id);
        simRows = [...simRows.map(x => (x.id === body.p_id ? { ...x, qty: x.qty - body.p_qty } : x)), { ...t, id: 9, qty: body.p_qty, closed_at: '2026-11-14T15:00:00+00:00', exit: body.p_exit, exit_snap: body.p_exit_snap, part_of: t.id }];
        return ok({ ok: true, id: 9 });
      }
      if (fn === 'desk_sim_remove') { simRows = simRows.filter(t => t.id !== body.p_id); return ok({ ok: true }); }
      return ok({ ok: false });
    });
    await live.route(/\/scripts\/config\.js/, async r => {
      const res = await r.fetch();
      const shipped = await res.text();
      expect(shipped, 'the switch is in config.js, on as shipped').toContain('const DESK_SIM_LIVE = true;');
      await r.fulfill({ response: res, body: switchOn ? shipped : shipped.replace('const DESK_SIM_LIVE = true;', 'const DESK_SIM_LIVE = false;') });
    });
    await live.goto(new URL('./', page.url()).href);
    await live.waitForFunction(() => typeof DESK !== 'undefined' && DESK.mode !== 'demo' && DESK.authed, null, { timeout: 20000 });
    return live;
  };
  simRows = [ROW];
  let live = await openLive(false);
  await live.waitForTimeout(1000);
  await expect(live.locator('#simPanel'), 'switched off: not shown').toBeHidden();
  expect(doors.length, 'switched off: no door is asked').toBe(0);
  await live.close();

  live = await openLive(true);
  await expect(live.locator('#simPanel')).toBeVisible();
  await expect(live.locator('#simList .sim-row')).toHaveCount(1);
  await expect(live.locator('#simList')).toContainText('ZZQA');
  expect(doors[0], 'the list is read with the tab\'s PIN and nothing else').toEqual({ fn: 'desk_sim_list', body: { pin: 'stub-pin' } });
  await expect(live.locator('#simLamp')).not.toHaveText(/Demo|Stale/);

  doors.length = 0;
  expect(await live.evaluate(() => simSave({ sym: 'ZZQB', side: 'sell', qty: 3, mult: 1, entry: 42.5, note: 'n', snap: { buy: 40 } }).then(o => o.ok))).toBe(true);
  expect(doors.map(d => d.fn), 'an open, then the list read again').toEqual(['desk_sim_open_once', 'desk_sim_list']);
  expect(doors[0].body).toEqual({ pin: 'stub-pin', p_press: expect.any(String), p_sym: 'ZZQB', p_side: 'sell', p_qty: 3, p_mult: 1, p_entry: 42.5, p_note: 'n', p_snap: { buy: 40 } });
  await live.evaluate(() => renderSim());
  await expect(live.locator('#simList .sim-row')).toHaveCount(2);

  // a part sale goes through its own door with the exact argument names desk_030 declares, then reads the list again:
  // the trade keeps the rest, and the part comes back as a closed row that names it
  doors.length = 0;
  expect(await live.evaluate(() => simClosePart('7', 4, 60, { buy: 66 }, 10).then(o => o.ok))).toBe(true);
  expect(doors.map(d => d.fn)).toEqual(['desk_sim_part_once', 'desk_sim_list']);
  expect(doors[0].body).toEqual({ pin: 'stub-pin', p_press: expect.any(String), p_id: 7, p_seen_qty: 10, p_qty: 4, p_exit: 60, p_exit_snap: { buy: 66 } });
  expect(await live.evaluate(() => simTrades.filter(t => t.sym === 'ZZQA').map(t => ({ id: t.id, qty: t.qty, exit: t.exit, partOf: t.partOf, closed: !!t.closedAt }))))
    .toEqual([{ id: '7', qty: 6, exit: null, partOf: null, closed: false }, { id: '9', qty: 4, exit: 60, partOf: '7', closed: true }]);
  expect(await live.evaluate(() => simPartsOf(simTrades.find(t => t.id === '7')))).toEqual({ sold: 4, n: 1 });
  expect(await live.evaluate(() => simRemoveTrade('9').then(o => o.ok)), 'a part is removed like any trade').toBe(true);

  doors.length = 0;
  expect(await live.evaluate(() => simCloseTrade('7', 55, { buy: 70 }).then(o => o.ok))).toBe(true);
  expect(doors[0]).toEqual({ fn: 'desk_sim_close', body: { pin: 'stub-pin', p_id: 7, p_exit: 55, p_exit_snap: { buy: 70 } } });
  expect(await live.evaluate(() => simTrades.find(t => t.id === '7').exit)).toBe(55);

  doors.length = 0;
  expect(await live.evaluate(() => simRemoveTrade('8').then(o => o.ok))).toBe(true);
  expect(doors[0]).toEqual({ fn: 'desk_sim_remove', body: { pin: 'stub-pin', p_id: 8 } });
  expect(await live.evaluate(() => simTrades.map(t => t.sym))).toEqual(['ZZQA']);

  // a save that lands while a read is still out still sees its own row
  doors.length = 0;
  expect(await live.evaluate(async () => { const a = simLoad(); const b = simSave({ sym: 'ZZQC', side: 'buy', qty: 1, mult: 1, entry: 9, note: '' }); await Promise.all([a, b]); return simTrades.map(t => t.sym); }))
    .toEqual(['ZZQA', 'ZZQC']);

  // a refused read: STALE, said in words, no trade drawn that the server did not send
  listOk = false;
  await live.evaluate(() => { simTrades = []; simStored = []; simLoaded = false; return simRepaint(); });
  await expect(live.locator('#simLamp')).toHaveText('Stale');
  await expect(live.locator('#simStamp')).toContainText('Could not read');
  await expect(live.locator('#simList .sim-row')).toHaveCount(0);
  await live.close();
});

// ─────────────────────────────────────────────────────────────────────────────
// S89 — real positions beside the simulated trades, read against the account limits (owner 2026-12-25: "use the
// simulated trading as that panel and include real trades and simulated trades", "an indicator that says this is
// simulated versus real money", "alerts and red boxes around the position ... updated during trading hours"). Every
// position here is INVENTED (ZZQ…, and index funds anyone may hold): no real holding enters a test. The sums are
// tools/unit/sim.test.mjs. On the demo: every row says REAL or SIM in a word, the filter shows one kind, a position
// past a limit sits in a box with a worded flag, and the account's own limits stand above the list. Live, through
// the real boot of an unlocked desk with every door stubbed in the browser: the positions come from the accounts
// door, are priced on the panel's own poll (price only, no bars), and a price that falls through a stop on a later
// poll boxes the row; a failed price leaves the imported value, said so; Lock takes every real row off the page.
// ─────────────────────────────────────────────────────────────────────────────
const S89_POS = [
  { sym: 'ZZQA', qty: 100, mkt: 9300, dayPct: -1.2, unrl: -700 },                    // down 7.0%: past the 5% stop and the 7%
  { sym: 'ZZQB', qty: 50, mkt: 4850, dayPct: 0.4, unrl: -150 },                      // down 3.0%: near the stop
  { sym: 'ZZQC', qty: 400, mkt: 24000, dayPct: 0.9, unrl: 3000 },                    // 12% of the account
  { sym: 'SPY', qty: 100, mkt: 68000, dayPct: 0.3, unrl: 2000 },                     // 34% of the account
  { sym: 'SPY   270115C00700000', qty: 1, mkt: 1900, dayPct: 12, unrl: 1000 },       // up 111%: its target
  { sym: 'QQQ   270115C00600000', qty: 2, mkt: 800, dayPct: -20, unrl: -900 },       // down 53%: its line; stake 0.85%
  { sym: 'ZZQD  270115P00050000', qty: 1, mkt: 300, dayPct: 0, unrl: 20 },           // a put
  { sym: 'ZZQE', qty: 10, mkt: 1000, dayPct: 0.1, unrl: 100 },                       // inside everything
];
test('S89: one switch shows the real positions or the simulated trades, each marked REAL or SIM; a real position is boxed and flagged when past a limit, and re-read on the panel\'s poll', async ({ page, renderWitness }) => {
  renderWitness();
  test.setTimeout(150_000);
  const errs = [];
  page.on('pageerror', e => errs.push(String(e)));
  // a choice an older page stored ("all", the three buttons before the switch) is no pick of his
  await page.addInitScript(() => { try { localStorage.setItem('sim_kind_v1', 'all'); } catch {} });
  await gotoDemo(page, '#simList .sim-pos', 20000);
  await expect(page.locator('#simTitle'), 'the panel holds both kinds').toHaveText('Trades');

  // ONE switch (owner 2026-12-28): Real on its left, Sim on its right, the knob on the side shown. With no pick of his
  // it stands on the real side while the accounts hold a position; each side says how many rows it holds.
  const sw = page.locator('#simTabs .sim-switch'), kind = k => sw.locator(`[data-kind="${k}"]`);
  const demo = await page.evaluate(() => ({ real: simRealRows(DESK.data.accounts).length, sim: simTrades.filter(t => !t.closedAt).length }));
  expect(demo.real, 'the demo accounts hold positions').toBeGreaterThan(3);
  await expect(sw).toHaveAttribute('data-on', 'real');
  await expect(sw.locator('button')).toHaveText(['Real ' + demo.real, 'Sim ' + demo.sim]);
  await expect(kind('real')).toHaveAttribute('aria-pressed', 'true');
  await expect(kind('sim')).toHaveAttribute('aria-pressed', 'false');
  const knobX = () => sw.locator('.sim-swt').evaluate(e => new DOMMatrix(getComputedStyle(e, '::after').transform).m41);
  expect(await knobX(), 'the knob is at the left for the real side').toBe(0);
  expect(await sw.evaluate(e => { const [a, t, b] = [...e.children].map(c => c.getBoundingClientRect()); return a.right <= t.left + 1 && t.right <= b.left + 1; }), 'Real, the track, Sim, left to right').toBe(true);
  // every demo position once, REAL on each; the simulated trades are the other side's
  await expect(page.locator('#simList .sim-pos')).toHaveCount(demo.real);
  await expect(page.locator('#simList .sim-pos .sim-kind')).toHaveText(Array(demo.real).fill('REAL'));
  await expect(page.locator('#simList .sim-row')).toHaveCount(0);
  await expect(page.locator('#simSum .sim-rl'), 'the total says it is the simulation\'s').toHaveText(/^Sim · /);
  await expect(page.locator('#simAlerts')).toBeVisible();
  await expect(page.locator('#simAlerts .sim-alh')).toHaveText('Real money against your limits · demo accounts');

  // made-up accounts, one of every state
  await page.evaluate((pos) => { DESK.data.accounts = [{ key: '1', label: 'Account one', nav: 200000, positions: pos }]; renderSim(); }, S89_POS);
  const rowsNow = () => page.evaluate(() => [...document.querySelectorAll('#simList .sim-pos')].map(r => [r.dataset.sym, r.dataset.alert, [...r.querySelectorAll('.sim-flag')].map(f => f.textContent).join('+')]));
  expect(await rowsNow(), 'the ones to act on first, each flagged in a word').toEqual([
    ['ZZQA', 'stop', 'EXIT'], ['QQQ270115C00600000', 'stop', 'EXIT+OVER'], ['SPY', 'over', 'OVER'], ['ZZQC', 'over', 'OVER'],
    ['ZZQB', 'near', 'NEAR'], ['SPY270115C00700000', 'target', 'TARGET'], ['ZZQD270115P00050000', 'outside', 'OUTSIDE'], ['ZZQE', 'holds', '']]);
  const pos = sym => page.locator(`#simList .sim-pos[data-sym="${sym}"]`);
  await expect(pos('ZZQA').locator('.sim-alertl')).toHaveText(['EXIT Past its 5% stop: down 7.0% from cost, past the 7% you accept at most: sell']);
  await expect(pos('ZZQB').locator('.sim-alertl')).toHaveText(['NEAR Near its stop: 2.0 points above the 5% stop']);
  await expect(pos('SPY').locator('.sim-alertl')).toHaveText(['Holds: 10.0 points above its 7% stop', 'OVER 34% of the account: over the 30% index limit']);
  await expect(pos('QQQ270115C00600000').locator('.sim-alertl')).toHaveText(['EXIT At its line: the option is down 53% from cost, the line is 50%: sell', 'OVER Stake 0.9% of the account: over the 0.5% a call']);
  await expect(pos('SPY270115C00700000').locator('.sim-alertl')).toHaveText(['TARGET Target reached: the option is up 111% from cost: sell a quarter, then more or hold by your own call']);
  await expect(pos('ZZQD270115P00050000').locator('.sim-alertl').last()).toHaveText('OUTSIDE A put: your options rules buy calls only');
  await expect(pos('ZZQE').locator('.sim-alertl')).toHaveText(['Holds: 16.1 points above its 5% stop']);
  await expect(pos('ZZQA')).toHaveAttribute('aria-label', /^ZZQA, real money, 100 shares, result −700\.00 −7\.00%\. Past its 5% stop/);
  // the box: the alert red, heavier at an exit; the warning ink near one, dashed outside the rules; the accent at a target; none inside
  const edge = sym => pos(sym).evaluate(e => { const s = getComputedStyle(e); return [s.borderTopColor, s.borderTopWidth, s.borderTopStyle].join(' '); });
  expect(await edge('ZZQA')).toBe('rgb(255, 107, 107) 2px solid');
  expect(await edge('ZZQC')).toBe('rgb(255, 107, 107) 1px solid');
  expect(await edge('ZZQB')).toBe('rgb(255, 181, 71) 1px solid');
  expect(await edge('ZZQD270115P00050000')).toBe('rgb(255, 181, 71) 1px dashed');
  expect(await edge('SPY270115C00700000')).toBe('rgb(253, 224, 71) 1px solid');
  expect(await pos('ZZQE').evaluate(e => getComputedStyle(e).borderTopWidth), 'a position inside its limits has no box').toBe('0px');
  // the account's own limits above the list
  const al = page.locator('#simAlerts .sim-al');
  await expect(al.nth(0)).toHaveText('OVER Invested 55%: over your 50% ceiling');
  await expect(al.nth(1)).toHaveText('OVER 4 single stocks: your limit is 3');
  await expect(al.nth(2)).toHaveText(/^OVER Index 34%: over the 30% limit · /);
  await expect(al.last()).toHaveText('EXIT Positions: 2 at an exit · 2 over size · 1 near an exit · 1 at target · 1 outside the rules');
  await expect(page.locator('#simAlerts')).toHaveAttribute('data-alert', 'stop');
  // nothing is cut or pushed off the panel
  for (const sym of ['ZZQA', 'QQQ270115C00600000']) {
    expect(await pos(sym).locator('.sim-sym').evaluate(e => e.scrollWidth <= e.clientWidth + 1), sym + ': the name and its REAL mark are whole').toBe(true);
    expect(await pos(sym).locator('.sim-mv').evaluate(e => e.scrollWidth <= e.clientWidth + 1), sym + ': its value is whole').toBe(true);
  }
  expect(await page.locator('#simPanel').evaluate(e => e.scrollWidth <= e.clientWidth + 1), 'the panel does not scroll sideways').toBe(true);
  expect(await page.locator('#simTabs').evaluate(e => [...e.querySelectorAll('button')].every(b => b.getBoundingClientRect().right <= e.getBoundingClientRect().right + 1)), 'the tabs and the switch fit one row').toBe(true);
  // a real row opens nothing
  await pos('ZZQE').click();
  await expect(page.locator('#simDetailBackdrop')).toBeHidden();

  // the same stock in two accounts is ONE position against its size: 4% and 4% are 8% (Codex P2)
  await page.evaluate(() => {
    DESK.data.accounts = [{ key: '1', label: 'Account one', nav: 100000, positions: [{ sym: 'ZZQF', qty: 80, mkt: 8000, dayPct: 0, unrl: 0 }] },
      { key: '2', label: 'Account two', nav: 100000, positions: [{ sym: 'ZZQF', qty: 80, mkt: 8000, dayPct: 0, unrl: 0 }] }];
    renderSim();
  });
  await expect(pos('ZZQF')).toHaveCount(2);
  await expect(pos('ZZQF').first()).toHaveAttribute('data-alert', 'over');
  await expect(pos('ZZQF').first().locator('.sim-alertl').last()).toHaveText('OVER 8% of the account across 2 accounts: over the 5% a position');
  await expect(pos('ZZQF').last().locator('.sim-alertl').last()).toHaveText('OVER 8% of the account across 2 accounts: over the 5% a position');
  await expect(pos('ZZQF').first()).toContainText('4% of the account · Account one');
  await page.evaluate((p) => { DESK.data.accounts = [{ key: '1', label: 'Account one', nav: 200000, positions: p }]; renderSim(); }, S89_POS);

  // the switch: the right side is the simulation alone, and his pick is kept in this browser
  expect(await page.evaluate(() => localStorage.getItem('sim_kind_v1')), 'nothing is stored before he picks').toBe('all');
  await kind('sim').click();
  await expect(sw).toHaveAttribute('data-on', 'sim');
  await expect(kind('sim')).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(knobX, 'the knob is at the right for the simulated side').toBe(14);
  await expect(page.locator('#simList .sim-pos')).toHaveCount(0);
  await expect(page.locator('#simList .sim-row')).toHaveCount(demo.sim);
  await expect(page.locator('#simList .sim-row .sim-kind')).toHaveText(Array(demo.sim).fill('SIM'));
  await expect(page.locator('#simAlerts'), 'the simulation alone: no real-money block').toBeHidden();
  expect(await page.evaluate(() => localStorage.getItem('sim_kind_v1'))).toBe('sim');
  // ... and the simulated side never hides that a real position needs him: the real side's count is flagged, in words too
  await expect(kind('real').locator('.sim-swn')).toHaveText('8');
  await expect(kind('real').locator('.sim-swn')).toHaveAttribute('data-state', 'stop');
  await expect(kind('real')).toHaveAttribute('title', 'Real money: the positions read from IBKR: one is at an exit or a limit is passed');
  expect(await kind('real').locator('.sim-swn').evaluate(e => getComputedStyle(e).backgroundColor)).toBe('rgb(255, 107, 107)');
  // the track between the names throws the switch over, each way
  await sw.locator('.sim-swt').click();
  await expect(sw).toHaveAttribute('data-on', 'real');
  await expect(page.locator('#simList .sim-pos')).toHaveCount(8);
  await expect(page.locator('#simList .sim-row')).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('sim_kind_v1'))).toBe('real');
  await page.locator('#simTabs [data-tab="closed"]').click();
  await expect(page.locator('#simList .sim-empty')).toHaveText('IBKR\'s import carries open positions only: a closed real trade is not listed.');
  await expect(kind('real').locator('.sim-swn'), 'no count of real rows on the closed tab').toBeHidden();
  await page.locator('#simTabs [data-tab="open"]').click();
  // made-up accounts read and holding no position: the real side says so rather than showing a blank, and with no
  // pick the switch stands on the simulated side
  await page.evaluate(() => { DESK.data.accounts = [{ key: '1', label: 'Account one', nav: 200000, positions: [] }]; renderSim(); });
  await expect(page.locator('#simList .sim-empty')).toHaveText('No open positions at IBKR: the accounts hold no stock, fund or option.');
  await expect(kind('real').locator('.sim-swn')).toHaveText('0');
  await expect(kind('real').locator('.sim-swn')).not.toHaveAttribute('data-state');
  await expect(page.locator('#simAlerts')).toBeHidden();
  await page.evaluate(() => { localStorage.removeItem('sim_kind_v1'); simKindPick = null; renderSim(); });
  await expect(sw, 'no pick and no real position: the simulated side').toHaveAttribute('data-on', 'sim');
  await expect(page.locator('#simList .sim-row')).toHaveCount(demo.sim);
  await page.evaluate((p) => { DESK.data.accounts = [{ key: '1', label: 'Account one', nav: 200000, positions: p }]; renderSim(); }, S89_POS);
  await expect(sw, 'no pick and a real position: the real side').toHaveAttribute('data-on', 'real');
  // a press on the name of the side it already stands on is his pick too: kept, and held when the positions go (Codex P2)
  await kind('real').click();
  expect(await page.evaluate(() => localStorage.getItem('sim_kind_v1')), 'the side shown by default, once pressed, is stored').toBe('real');
  await page.evaluate(() => { DESK.data.accounts = [{ key: '1', label: 'Account one', nav: 200000, positions: [] }]; renderSim(); });
  await expect(sw, 'his pick holds with no position').toHaveAttribute('data-on', 'real');
  await expect(page.locator('#simList .sim-empty')).toHaveText('No open positions at IBKR: the accounts hold no stock, fund or option.');
  await page.evaluate((p) => { DESK.data.accounts = [{ key: '1', label: 'Account one', nav: 200000, positions: p }]; renderSim(); }, S89_POS);
  await sw.locator('.sim-swt').click();
  await expect(sw).toHaveAttribute('data-on', 'sim');
  await expect(page.locator('#simTabs [data-kind][aria-pressed="true"]')).toHaveCount(1);

  // a simulated BUY of a stock is read against the same stop: 8% under its entry it is boxed and says so
  const simStop = await page.evaluate(() => {
    const t = simTrades.find(x => !x.closedAt && x.side === 'buy' && simParsed(x).kind === 'stock');
    t.entry = simQuotes.get(t.sym).price / 0.92;
    renderSim();
    return String(t.id);
  });
  const srow = page.locator(`#simList .sim-row[data-id="${simStop}"]`);
  await expect(srow).toHaveAttribute('data-alert', 'stop');
  await expect(srow.locator('.sim-alertl')).toHaveText('EXIT Past its 5% stop: down 8.0% from cost, past the 7% you accept at most: sell');
  expect(await srow.evaluate(e => { const s = getComputedStyle(e); return s.borderTopColor + ' ' + s.borderTopWidth; })).toBe('rgb(255, 107, 107) 2px');
  await srow.click();
  await expect(page.locator('#simDetailBackdrop'), 'a simulated row still opens its write-up').toBeVisible();
  await page.locator('#simDetailClose').click();
  expect(errs, 'no page errors on the demo').toEqual([]);

  // ── live: the real boot of an unlocked desk, every door stubbed in the browser (no pick stored: the real side) ──
  await page.evaluate(() => localStorage.removeItem('sim_kind_v1'));
  const live = await page.context().newPage();
  const lerrs = [];
  live.on('pageerror', e => lerrs.push(String(e)));
  await live.clock.install({ time: new Date('2026-11-16T15:00:00Z') });   // Monday 10:00 in New York: the session is open
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
  const json = (r, o) => r.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify(o) });
  const px = { ZZQA: 99, ZZQB: 50, SPY270115C00700000: 9 }, asked = [];
  await live.route(`${LIVE_BACKEND}/**`, r => r.fulfill({ status: 503, contentType: 'application/json', headers: cors, body: '{}' }));
  await liveUnlockedStub(live);
  await live.route(new RegExp('/rest/v1/rpc/desk_sim_list'), r => json(r, { ok: true, trades: [] }));
  await live.route(new RegExp('/rest/v1/rpc/desk_get_dashboard'), r => json(r, { ok: true,
    accounts: [{ account_key: '1', label: 'Account one', nav: 1000000, day_pnl: 0, total_unrl: 0, cash: 0, as_of: '2026-11-13', created_at: '2026-11-14T02:00:00+00:00',
      positions: [{ sym: 'ZZQA', qty: 100, mkt: 9800, dayPct: 0.5, unrl: -200 }, { sym: 'ZZQB', qty: 10, mkt: 480, dayPct: 0, unrl: -20 }, { sym: 'SPY   270115C00700000', qty: 1, mkt: 1000, dayPct: 0, unrl: 0 }] }],
    equity: [{ as_of: '2026-11-13', account_key: '1', nav: 1000000 }] }));
  await live.route(new RegExp('/functions/v1/quote-proxy'), r => {
    if (r.request().method() !== 'POST') return json(r, {});
    const b = JSON.parse(r.request().postData() || '{}'), p = px[b.symbol];
    if (b.symbol in px) asked.push(b.symbol + ':' + b.kind);
    return b.kind === 'info' && Number.isFinite(p) ? json(r, { ok: true, info: { price: p, change: 1, bid: p - 0.05, ask: p + 0.05 } }) : json(r, { ok: false, error: 'no price' });
  });
  await live.goto(new URL('./', page.url()).href);
  await live.waitForFunction(() => typeof DESK !== 'undefined' && DESK.mode !== 'demo' && DESK.authed, null, { timeout: 20000 });
  const lpos = sym => live.locator(`#simList .sim-pos[data-sym="${sym}"]`);
  await expect(live.locator('#simList .sim-pos')).toHaveCount(3, { timeout: 20000 });
  // priced from the quote feed: 100 × 99 against the 10,000 paid, not the 9,800 of the import
  await expect(lpos('ZZQA').locator('.sim-mv')).toHaveText('9,900');
  await expect(lpos('ZZQA')).toHaveAttribute('data-alert', 'holds');
  await expect(lpos('ZZQA').locator('.sim-alertl')).toHaveText(['Holds: 4.0 points above its 5% stop']);
  await expect(live.locator('#simAlerts .sim-alh')).toHaveText('Real money against your limits · IBKR import of Nov 13, prices now');
  expect(asked.filter(a => a.endsWith(':daily')), 'a real position is read on its price alone: no bars are asked').toEqual([]);
  expect([...new Set(asked)].sort()).toEqual(['SPY270115C00700000:info', 'ZZQA:info', 'ZZQB:info']);
  // the poll of an open session reads the price again: under its stop, the row is boxed without a reload
  px.ZZQA = 94; px.SPY270115C00700000 = 4.9; delete px.ZZQB; px.ZZQB = NaN;
  asked.length = 0;
  await live.clock.fastForward(61_000);
  await expect(lpos('ZZQA'), 'the next poll boxes it').toHaveAttribute('data-alert', 'stop', { timeout: 15000 });
  await expect(lpos('ZZQA').locator('.sim-alertl')).toHaveText(['EXIT Past its 5% stop: down 6.0% from cost: sell']);
  await expect(lpos('SPY270115C00700000').locator('.sim-alertl')).toHaveText(['EXIT At its line: the option is down 51% from cost, the line is 50%: sell']);
  expect(asked.includes('ZZQA:info'), 'the poll asked the price').toBe(true);
  // a price that fails keeps the last one read, never a made-up one; one never read stays as imported, and says so
  await expect(lpos('ZZQB').locator('.sim-mv'), 'the last price read stands').toHaveText('500.00');
  // ... and is no longer called "now": the row says how old it is, the block how many were not refreshed (Codex P2)
  await expect(lpos('ZZQB')).toContainText('50.00 · 1 min old');
  await expect(lpos('ZZQB')).toHaveAttribute('title', /The last refresh failed \(no price\): this is the price read 1 min ago/);
  await expect(lpos('ZZQA')).not.toHaveAttribute('data-stale', '1');
  await expect(live.locator('#simAlerts .sim-alh')).toHaveText('Real money against your limits · IBKR import of Nov 13, 1 price not refreshed');
  await live.evaluate(() => { simQuotes.delete('ZZQB'); simQuotes.set('ZZQB', { err: 'no price' }); renderSim(); });
  await expect(lpos('ZZQB').locator('.sim-mv')).toHaveText('480.00');
  await expect(lpos('ZZQB')).toContainText('as imported');
  await expect(lpos('ZZQB')).toHaveAttribute('title', /No price could be read \(no price\): this is the value in IBKR's last import\./);
  // the accounts read and holding no position: with no pick the simulated side shows, the
  // real side counts 0, and switched to it says so with the import's date
  const held = await live.evaluate(() => { const was = DESK.data.accounts; DESK.data.accounts = was.map(a => ({ ...a, positions: [] })); renderSim(); return was.length; });
  expect(held).toBe(1);
  const lsw = live.locator('#simTabs .sim-switch');
  await expect(lsw).toHaveAttribute('data-on', 'sim');
  await expect(lsw.locator('button')).toHaveText(['Real 0', 'Sim 0']);
  await lsw.locator('[data-kind="real"]').click();
  await expect(live.locator('#simList .sim-empty')).toHaveText('No open positions at IBKR in the import of Nov 13: the accounts hold no stock, fund or option.');
  await expect(live.locator('#simAlerts')).toBeHidden();
  // the accounts not read at all: no count, and the row says they come with the accounts
  await live.evaluate(() => { DESK.data.accounts = []; renderSim(); });
  await expect(lsw.locator('[data-kind="real"] .sim-swn')).toBeHidden();
  await expect(live.locator('#simList .sim-empty')).toHaveText('No IBKR positions read. They come with the accounts once the desk is unlocked.');
  // locked: nothing of the real money stays on the page
  await live.evaluate(() => { DESK.authed = false; renderSim(); });
  await expect(live.locator('#simList .sim-pos')).toHaveCount(0);
  await expect(live.locator('#simAlerts')).toBeHidden();
  expect(await live.locator('#simPanel').innerText()).not.toMatch(/ZZQ|Invested/);
  expect(lerrs.filter(e => !/503|Failed to fetch|Load failed|NetworkError/.test(e)), 'no page errors live').toEqual([]);
  await live.close();
});

// ─────────────────────────────────────────────────────────────────────────────
// S99 — an expired simulated option closes itself and a split adjusts the shares (owner 2026-12-29: close it "at what
// it's worth that day, and adjust share counts when a stock splits"). Live, through the real boot of an unlocked desk
// with the doors and the quote feed stubbed: the sums are tools/unit/sim.test.mjs; here, that the panel draws them,
// that nothing is written by it, and that a sale after a split is stored in the units the trade was opened in.
// ─────────────────────────────────────────────────────────────────────────────
test('S99: an expired simulated option closes at its value on the expiry day, and a split adjusts the shares and the entry price', async ({ page }) => {
  await gotoDemo(page, '#simList .sim-pos', 20000);
  const live = await page.context().newPage(), errs = [];
  live.on('pageerror', e => errs.push(String(e)));
  await live.clock.install({ time: new Date('2026-11-16T15:00:00Z') });   // Monday 10:00 in New York
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
  const json = (r, o) => r.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify(o) });
  const T = (id, sym, qty, mult, entry) => ({ id, opened_at: '2026-11-02T15:00:00+00:00', sym, side: 'buy', qty, mult, entry, note: '', snap: null, closed_at: null, exit: null, exit_snap: null });
  const rows = [T(1, 'ZZQA', 100, 1, 200), T(2, 'ZZQB261113C00600000', 2, 100, 10), T(3, 'ZZQB261113C00650000', 1, 100, 5), T(4, 'ZZQC261113C00050000', 1, 100, 5), T(5, 'ZZQD', 10, 1, 100)];
  const bars = (c13) => ({ t: ['2026-10-30', '2026-11-12', ...(c13 ? ['2026-11-13'] : [])], o: [50, 50, 50], h: [50, 50, 50], l: [50, 50, 50], c: [49, 50, ...(c13 ? [c13] : [])] });
  const daily = { ZZQA: { series: bars(54), splits: [{ t: '2026-11-10', n: 4, d: 1 }] }, ZZQB: { series: bars(612.5), splits: [] }, ZZQC: { series: bars(null), splits: [] } };
  const price = { ZZQA: 55, ZZQB: 610, ZZQC: 52, ZZQD: 101 }, doors = [], asked = [];
  await live.route(`${LIVE_BACKEND}/**`, r => r.fulfill({ status: 503, contentType: 'application/json', headers: cors, body: '{}' }));
  await liveUnlockedStub(live);
  await live.route(new RegExp('/rest/v1/rpc/desk_sim_'), r => {
    const fn = r.request().url().split('/rpc/')[1];
    doors.push({ fn, body: JSON.parse(r.request().postData() || '{}') });
    return json(r, fn === 'desk_sim_list' ? { ok: true, trades: rows } : { ok: true, id: 9 });
  });
  await live.route(new RegExp('/functions/v1/quote-proxy'), r => {
    if (r.request().method() !== 'POST') return json(r, {});
    const b = JSON.parse(r.request().postData() || '{}');
    asked.push(b.symbol);
    if (b.kind === 'info') return json(r, b.symbol in price ? { ok: true, info: { price: price[b.symbol], change: 1 } } : { ok: false, error: 'no price' });
    return json(r, daily[b.symbol] ? { ok: true, ...daily[b.symbol] } : { ok: false, error: 'no data' });
  });
  await live.goto(new URL('./', page.url()).href);
  await live.waitForFunction(() => typeof DESK !== 'undefined' && DESK.mode !== 'demo' && DESK.authed, null, { timeout: 20000 });
  const row = id => live.locator(`#simList .sim-row[data-id="${id}"]`);
  // open: the stock after its split, one whose bars never come, and the one option whose stock has no bar of the expiry day
  await expect(live.locator('#simList .sim-row')).toHaveCount(3, { timeout: 20000 });
  await expect(row(1).locator('.sim-side')).toHaveText('BUY 400');
  await expect(row(1).locator('.sim-mv')).toHaveText('22,000');
  await expect(row(1)).toContainText('4-for-1 split Nov 10');
  await expect(row(1)).toContainText('+2,000');
  await expect(row(4), 'no close of the day: open, unpriced, and saying why').toContainText('Expired Nov 13: closed at its value once ZZQC\'s close of that day is read');
  await expect(row(4).locator('.sim-mv')).toHaveText('—');
  await row(1).click();
  await expect(live.locator('#simDetailBody')).toContainText('4-for-1 split Nov 10: 100 at 200.00 became 400 at 50.00');
  // sold after the split: 100 of the 400 at 60 is a quarter of the 100 stored, at 240
  await live.locator('#simExitPx').fill('60');
  await live.locator('#simExitQty').fill('100');
  await live.locator('#simCloseBtn').click();
  await expect(live.locator('#simDetailBackdrop')).toBeHidden();
  expect(doors.filter(d => d.fn !== 'desk_sim_list'), 'one sale, and nothing written for the split or the expiries').toEqual([
    { fn: 'desk_sim_part_once', body: { pin: 'stub-pin', p_press: expect.any(String), p_id: 1, p_seen_qty: 100, p_qty: 25, p_exit: 240, p_exit_snap: null } }]);
  // closing the window while the splits are being read calls the sale off
  doors.length = 0;
  await row(5).click();
  await live.evaluate(async () => {
    const real = window.simQuote; let go;
    window.simQuote = () => new Promise(r => { go = r; });
    document.getElementById('simCloseBtn').click();
    document.getElementById('simDetailClose').click();
    go(); await new Promise(r => queueMicrotask(r)); await Promise.resolve();
    window.simQuote = real;
  });
  await expect(live.locator('#simDetailBackdrop')).toBeHidden();
  await row(5).click();
  expect(doors, 'no sale from a window that was closed').toEqual([]);
  await live.keyboard.press('Escape');
  // splits that cannot be read are not "no split": the first press says so and sends nothing, the second sells
  doors.length = 0;
  await row(5).click();
  await live.locator('#simExitPx').fill('101');
  await live.locator('#simCloseBtn').click();
  await expect(live.locator('#simDetailErr')).toHaveText('Could not check whether ZZQD has split since this trade was opened. If it has not, press again to sell.');
  expect(doors, 'nothing is sent on the first press').toEqual([]);
  await live.locator('#simCloseBtn').click();
  await expect(live.locator('#simDetailBackdrop')).toBeHidden();
  expect(doors[0]).toEqual({ fn: 'desk_sim_close', body: { pin: 'stub-pin', p_id: 5, p_exit: 101, p_exit_snap: null } });
  // a split read only when the sale is made: the window opens again on the new shares and nothing is sent
  doors.length = 0;
  await live.evaluate(() => { const q = simQuotes.get('ZZQA'); q.splits = null; q.barsFor = null; renderSim(); });
  await expect(row(1).locator('.sim-side')).toHaveText('BUY 100');
  await row(1).click();
  await live.locator('#simCloseBtn').click();
  await expect(live.locator('#simDetailErr')).toContainText('ZZQA has split');
  await expect(live.locator('#simExitQty')).toHaveValue('400');
  expect(doors, 'nothing is sent in the old shares').toEqual([]);
  await live.keyboard.press('Escape');
  // a poll that reads the split while the window is open: the window follows it. With something typed in it, it waits, and
  // the old shares on screen are not sold either
  await live.evaluate(() => { const q = simQuotes.get('ZZQA'); q.keep = q.splits; q.splits = []; renderSim(); });
  await row(1).click();
  await expect(live.locator('#simExitQty')).toHaveValue('100');
  await live.evaluate(() => { const q = simQuotes.get('ZZQA'); q.splits = q.keep; renderSim(); });
  await expect(live.locator('#simExitQty')).toHaveValue('400');
  await live.keyboard.press('Escape');
  await live.evaluate(() => { const q = simQuotes.get('ZZQA'); q.splits = []; renderSim(); });
  await row(1).click();
  await live.locator('#simExitPx').fill('240');
  await live.evaluate(() => { const q = simQuotes.get('ZZQA'); q.splits = q.keep; renderSim(); });
  await expect(live.locator('#simExitQty')).toHaveValue('100');
  await live.locator('#simCloseBtn').click();
  await expect(live.locator('#simDetailErr')).toContainText('ZZQA has split');
  await expect(live.locator('#simExitQty')).toHaveValue('400');
  expect(doors, 'nothing is sent in the old shares').toEqual([]);
  await live.keyboard.press('Escape');
  // the fallback source names no splits: that answer does not make yesterday's list today's
  expect(await live.evaluate(async () => {
    const real = window.deskQuote, was = simQuotes.get('ZZQA');
    window.deskQuote = (s, kind) => Promise.resolve(kind === 'info' ? { ok: true, info: { price: 55, change: 1 } } : { ok: true, series: { t: ['2026-11-13'], c: [54] } });
    try { simQuotes.set('ZZQA', { ...was, splits: [], barsFor: '2026-11-13' }); await simQuote('ZZQA', false); return [simSplitsKnown(simStored.find(t => t.id === '1')), simQuotes.get('ZZQA').series === was.series]; }
    finally { window.deskQuote = real; simQuotes.set('ZZQA', was); }
  }), 'nor do its bars stand beside it').toEqual([false, true]);
  // nor is a list that names no split believed while the price stands far from the last close
  expect(await live.evaluate(() => {
    const was = simQuotes.get('ZZQA'), t = simStored.find(x => x.id === '1'), at = p => { simQuotes.set('ZZQA', { ...was, splits: [], price: p }); return simSplitsKnown(t); };
    const out = [at(54), at(40), at(13.5), at(216)]; simQuotes.set('ZZQA', was); return out;
  })).toEqual([true, true, false, false]);
  // an option that expires past its line was not sold at it: it starts no wait on that fund (ruling S)
  expect(await live.evaluate(() => {
    const was = simStored;
    simStored = was.map(t => (t.id === '3' ? { ...t, snap: { line: simLineFor(5, null, '2026-11-02') } } : t)); simViewBuild();
    const t = simTrades.find(x => x.id === '3'), out = [!!t.settled, simLineState(t).state, lyLineSales()];
    simStored = was; simViewBuild(); return out;
  })).toEqual([true, 'line', {}]);
  // closed: both expired options, at 12.50 and at nothing
  await live.locator('#simTabs [data-tab="closed"]').click();
  await expect(live.locator('#simList .sim-row')).toHaveCount(2);
  await expect(row(2)).toContainText('expired 12.50');
  await expect(row(2)).toContainText('+500');
  await expect(row(3)).toContainText('expired 0.000');
  await expect(row(3)).toContainText('−500');
  await row(3).click();
  await expect(live.locator('#simDetailBody')).toContainText('Value at expiry');
  await expect(live.locator('#simDetailBody')).toContainText('(ZZQB closed at 612.50, strike 650.00)');
  await expect(live.locator('#simCloseBtn'), 'nothing left to close').toHaveCount(0);
  expect(asked.some(s => /^ZZQ[BC]2611/.test(s)), 'an expired contract is never asked of the feed').toBe(false);
  expect(errs.filter(e => !/503|Failed to fetch|Load failed|NetworkError/.test(e)), 'no page errors').toEqual([]);
  await live.close();
});
