// Scenarios for the Economy panel: rows, charts, futures, the big chart (the table of all scenarios: docs/testing/scenarios.md).
// Shared fixtures and helpers: lib/desk.js. Scenario numbers never change, whichever file holds them.

import { test, expect, benignPageError, gotoDemo, readEconAxes, checkEconAxes } from './lib/desk.js';

// S55 — The Economy panel (owner request 2026-09-30): the desk row's 4th column. Seven indicators —
// 2Y/10Y/20Y Treasury, unemployment, CPI, PCE, core PCE — each row a value, a change, the date the
// reading is FOR and ITS OWN chart to the right, over a span the owner picks (1D 1W 1M 3M 6M 1Y 5Y; 1D is the yields' intraday
// chart and is covered by S58 — the monthly rows have no 1-day data).
//
// Everything is read off the LIVE layout and the LIVE DOM. The second half forces live mode and drives
// the real poller through a stubbed `deskEcon` on Playwright's clock (installed BEFORE navigation so the
// page's own 30s lamp ticker is faked too), so "the next fetch follows refreshInSec" is asserted in
// fake seconds, never by sleeping.
test('S55: the Economy panel — nine rows, each with its own chart to the right, over a selectable span', async ({ page, renderWitness }) => {
  renderWitness();
  test.setTimeout(150_000);
  await page.clock.install();
  await gotoDemo(page, '#econList .econ-row', 15000);

  const IDS = ['ust2y', 'ust10y', 'ust20y', 'wti', 'ng', 'unrate', 'cpi', 'pce', 'corepce'];   // the futures rows (WTI crude, natural gas 2026-10-08; Brent was dropped 2026-10-06) sit after the yields (S63)
  const OIL = ['wti', 'ng'];
  const rowsInfo = () => page.evaluate(() => [...document.querySelectorAll('#econList .econ-row')].map((li) => {
    const q = (s) => li.querySelector(s);
    const box = (e) => { const b = e.getBoundingClientRect(); return { l: b.left, r: b.right, t: b.top, b: b.bottom }; };
    const clipped = (e) => e.scrollWidth > e.clientWidth + 1;
    const svg = q('.econ-chart svg');
    const line = svg && svg.querySelector('path.econ-line');
    return {
      id: li.dataset.id, cadence: li.dataset.cadence, status: li.dataset.status,
      label: q('.econ-label').textContent, val: q('.econ-val').textContent, delta: q('.econ-delta').textContent,
      date: q('.econ-date').textContent, tag: q('.econ-tag:not(.econ-nolive)') ? q('.econ-tag:not(.econ-nolive)').textContent : null,   // NOT LIVE is a yield row's liveness chip (S57), not its data status
      isNew: !!q('.econ-new'), note: q('.econ-note') ? q('.econ-note').textContent : null,
      hasSvg: !!svg, d: line ? line.getAttribute('d') : null, noline: !!q('.econ-noline'),
      li: box(li), info: box(q('.econ-info')), val$: box(q('.econ-val')), delta$: box(q('.econ-delta')), chart: svg ? box(svg) : null,
      clip: { label: clipped(q('.econ-label')), val: clipped(q('.econ-val')), delta: clipped(q('.econ-delta')), date: clipped(q('.econ-date')) },
    };
  }));
  const pressed = () => page.evaluate(() => [...document.querySelectorAll('#econTf button[aria-pressed="true"]')].map((b) => b.dataset.tf));
  const pick = async (tf) => { await page.locator(`#econTf button[data-tf="${tf}"]`).click(); await expect.poll(pressed).toEqual([tf]); };

  // ── 1. DEMO: seven rows, each complete, each chart to the RIGHT of its value
  await expect(page.locator('#econLamp'), '#econLamp must read exactly Demo in demo mode').toHaveText(/^demo$/i);
  await expect(page.locator('#econStamp'), 'the panel carries an as-of stamp (the design signature)').toHaveText(/Last updated/);
  let rows = await rowsInfo();
  expect(rows.map((r) => r.id), 'the nine default rows (three yields, the WTI crude-oil and natural-gas prices, four monthly indicators), in order').toEqual(IDS);
  // demo's acknowledgement state is session-only (Codex review, PR #294): its synthetic readings must never reach the keys a REAL
  // visit reads, or the first live visit afterwards would mark all seven indicators NEW
  expect(await page.evaluate(() => [localStorage.getItem('econ_seen_v1'), localStorage.getItem('econ_pending_v1')]),
    'demo persists no acknowledgement state').toEqual([null, null]);
  expect(rows.map((r) => r.label)).toEqual(['2Y Treasury', '10Y Treasury', '20Y Treasury', 'WTI crude', 'Natural gas', 'Unemployment', 'CPI YoY', 'PCE YoY', 'Core PCE YoY']);
  for (const r of rows) {
    const who = `[${r.id}]`;
    expect(r.val, `${who} a value with its unit (a dollar price at the contract's own precision: WTI to the cent, natural gas to a tenth of a cent)`).toMatch(r.id === 'ng' ? /^\$\d+\.\d{3}$/ : OIL.includes(r.id) ? /^\$\d+\.\d{2}$/ : /^\d+\.\d+%$/);
    expect(r.delta, `${who} a change: an arrow (or "=") and the size of the move`).toMatch(/^[▲▼=] \d+\.\d+$/);
    expect(r.date, `${who} carries the date its reading is FOR`).toMatch(/^[A-Z][a-z]{2}( \d{1,2}| \d{4})?$/);
    expect(r.hasSvg && r.d && r.d.length > 20, `${who} has its own drawn chart`).toBeTruthy();
    expect(r.d, `${who} no NaN in the path`).not.toMatch(/NaN/);
    expect(r.chart.l, `${who} the chart starts to the RIGHT of the value block`).toBeGreaterThanOrEqual(Math.max(r.info.r, r.val$.r, r.delta$.r) - 0.5);
    expect(r.chart.r, `${who} and stays inside its row`).toBeLessThanOrEqual(r.li.r + 1);
    // a clipped value is a wrong value (a clipped date is a wrong date)
    expect(r.clip, `${who} nothing on the left block is clipped`).toEqual({ label: false, val: false, delta: false, date: false });
  }
  // the value and the change print at the row's own `decimals` (yields 2, unemployment/inflation 1), not one house format
  const decs = await page.evaluate(() => econState.shown.rows.map((r) => [r.id, r.decimals]));
  expect(rows.map((r) => [r.id, r.val.replace(/[%$]/g, '').split('.')[1].length]), 'the value prints at its own decimals').toEqual(decs);
  expect(rows.map((r) => [r.id, r.delta.split('.')[1].length]), 'and so does the change').toEqual(decs);
  // the arrow agrees with the sign of the payload's own delta, and a yield and an inflation rate both read as neutral ink
  const sign = await page.evaluate(() => econState.shown.rows.map((r) => [r.id, r.delta > 0 ? '▲' : r.delta < 0 ? '▼' : '=']));
  expect(rows.map((r) => [r.id, r.delta[0]]), 'the arrow follows the sign of the change').toEqual(sign);
  // a monthly reading names its MONTH ("Aug"), never "Aug 1" (a stale-looking day) or Jul 31 (UTC midnight read in Pacific)
  for (const r of rows.filter((x) => x.cadence === 'monthly')) expect(r.date, `[${r.id}] a monthly reading is a month`).toMatch(/^[A-Z][a-z]{2}( \d{4})?$/);
  for (const r of rows.filter((x) => x.cadence === 'daily')) expect(r.date, `[${r.id}] a daily reading is Mon D`).toMatch(/^[A-Z][a-z]{2} \d{1,2}$/);
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const asOfs = await page.evaluate(() => econState.shown.rows.filter((r) => r.cadence === 'monthly').map((r) => r.asOf));
  const thisYear = await page.evaluate(() => ptDateKey(new Date()).slice(0, 4));
  expect(rows.filter((r) => r.cadence === 'monthly').map((r) => r.date), 'rendered month = the asOf month (the year only when it is not this one)')
    .toEqual(asOfs.map((a) => MON[+a.slice(5, 7) - 1] + (a.slice(0, 4) === thisYear ? '' : ' ' + a.slice(0, 4))));
  // ...read by SLICING the string. A Date-parse lands on the previous month on any clock west of UTC, and the desk runs on Pacific;
  // the runner's own zone may not be west of UTC, so make the local-time getters behave as Pacific and the label must not move.
  const pacific = await page.evaluate((y) => {
    const real = { m: Date.prototype.getMonth, d: Date.prototype.getDate };
    const west = (t) => new Date(t - 8 * 3600e3);
    Date.prototype.getMonth = function () { return west(this.getTime()).getUTCMonth(); };
    Date.prototype.getDate = function () { return west(this.getTime()).getUTCDate(); };
    try { return [econDateLabel(`${y}-08-01`, 'monthly'), econDateLabel(`${y}-01-01`, 'monthly'), econDateLabel(`${y}-09-29`, 'daily')]; }
    finally { Date.prototype.getMonth = real.m; Date.prototype.getDate = real.d; }
  }, thisYear);
  expect(pacific, 'the first of a month is that month, not the one before it (Aug 1 is Aug, not Jul 31)').toEqual(['Aug', 'Jan', 'Sep 29']);

  // beside Markets (>=1120) the rows share the column's height: no dead band under the last row
  if (await page.evaluate(() => window.innerWidth) >= 1120) {
    const gap = await page.evaluate(() => document.querySelector('.area-econ').getBoundingClientRect().bottom - [...document.querySelectorAll('#econList .econ-row')].pop().getBoundingClientRect().bottom);
    expect(gap, 'the rows fill the column Markets sets (a body capped at 320px leaves ~400px of empty panel)').toBeLessThanOrEqual(40);
  }

  // ── 2. green and red: ONLY the change DIGITS (owner 2026-10-02: "only the digit after the up pointer and the digit after the down pointer", not the
  //    value): the digits after ▲ are green, after ▼ red, a real zero stays neutral; the arrow, the value, the chart, the chips, the axes and every
  //    other element are never painted in a gain/loss/danger/status colour or carry a P&L class
  const pl = await page.evaluate(() => {
    const probe = (c) => { const e = document.createElement('i'); e.style.color = c; document.body.appendChild(e); const v = getComputedStyle(e).color; e.remove(); return v; };
    const bad = ['--color-gain', '--color-loss', '--color-gain-dim', '--color-loss-dim', '--color-danger', '--color-status-live'].map((t) => probe(`var(${t})`));
    const offenders = [];
    for (const n of document.querySelectorAll('#econBody *')) {
      if (n.matches('.econ-delta-n.up, .econ-delta-n.down')) continue;   // the one thing that may be green or red
      const cs = getComputedStyle(n);
      for (const p of ['color', 'backgroundColor', 'borderTopColor']) if (bad.includes(cs[p])) offenders.push(`${n.className || n.tagName}:${p}`);
      if (n instanceof SVGElement) for (const p of ['stroke', 'fill']) if (bad.includes(cs[p])) offenders.push(`${n.getAttribute('class') || n.tagName}:${p}`);
      if (/\b(gain|loss|pill|up|down)\b|pill--/.test(n.getAttribute('class') || '')) offenders.push(`class ${n.getAttribute('class')}`);
    }
    const [gain, loss, neutral] = [probe('var(--color-gain)'), probe('var(--color-loss)'), probe('var(--color-text-secondary)')];
    const rows = [...document.querySelectorAll('#econList .econ-row')].map((li) => {
      const d = li.querySelector('.econ-delta'), n = d.querySelector('.econ-delta-n'), v = li.querySelector('.econ-val');
      return { id: li.dataset.id, text: d.textContent, digits: n ? n.textContent : null, cls: n ? n.className : null, digitColour: n ? getComputedStyle(n).color : null, arrowColour: getComputedStyle(d).color, valColour: getComputedStyle(v).color };
    });
    // a stale row keeps its muted ink: its number is not today's
    const li = document.querySelector('#econList .econ-row .econ-delta-n.down, #econList .econ-row .econ-delta-n.up').closest('.econ-row');
    li.classList.add('is-stale');
    const stale = getComputedStyle(li.querySelector('.econ-delta-n')).color;
    li.classList.remove('is-stale');
    return { offenders, rows, gain, loss, neutral, stale };
  });
  expect(pl.offenders, 'nothing in the Economy panel but the change digits is green or red — not the value, the arrow, the chart, a chip or an axis').toEqual([]);
  for (const r of pl.rows) {
    const arrow = r.text[0];
    expect(r.valColour, `[${r.id}] the value is never green or red`).not.toBe(pl.gain);
    expect(r.valColour, `[${r.id}] the value is never green or red`).not.toBe(pl.loss);
    expect(r.arrowColour, `[${r.id}] the arrow stays in the muted ink`).toBe(pl.neutral);
    expect(r.digits, `[${r.id}] the coloured thing is exactly the digits after the arrow`).toBe(r.text.slice(2));
    if (arrow === '▲') expect([r.cls, r.digitColour], `[${r.id}] digits after ▲ are green`).toEqual(['econ-delta-n up', pl.gain]);
    else if (arrow === '▼') expect([r.cls, r.digitColour], `[${r.id}] digits after ▼ are red`).toEqual(['econ-delta-n down', pl.loss]);
    else expect([r.cls, r.digitColour], `[${r.id}] a real zero stays neutral`).toEqual(['econ-delta-n', pl.neutral]);
  }
  expect(new Set(pl.rows.map((r) => r.text[0])), 'the demo has rows that rose, fell and did not move, so all three cases were checked').toEqual(new Set(['▲', '▼', '=']));
  expect(pl.stale, 'a stale row keeps its muted digits').toBe(pl.neutral);

  // ── 3. the span control: seven presets (1D first — S58), 3M pressed, and the title says what 1D is and what has no 1-day data
  const tfLabels = await page.locator('#econTf button').allTextContents();
  expect(tfLabels, 'the seven presets: 1D (the yields\' intraday chart) then 1W..5Y').toEqual(['1D', '1W', '1M', '3M', '6M', '1Y', '5Y']);
  expect(await pressed(), 'default 3M, exactly one pressed').toEqual(['3m']);
  await expect(page.locator('#econTf'), 'the control says the monthly indicators have no 1-day data').toHaveAttribute('title', /no 1-day data/i);
  // ...and names EVERY row 1D draws: the yields' bars and the 24 hours of each futures contract — natural gas included (Codex, PR #314: the help still said WTI only)
  await expect(page.locator('#econTf'), 'the control names both futures contracts').toHaveAttribute('title', /last 24 hours of WTI crude and natural gas;/);
  await expect(page.locator('#econTf button[data-tf="1d"]'), 'and so does the 1D button').toHaveAttribute('title', /last 24 hours of WTI crude and natural gas;/);
  expect(await page.evaluate(() => econFuturesNames()), 'the wording is derived from the configured contracts, not typed twice').toBe('WTI crude and natural gas');

  // ── 4. a monthly row on a span shorter than 6 readings shows its 6 latest AND says so; a daily one never does
  for (const tf of ['1w', '1m', '3m']) {
    await pick(tf);
    rows = await rowsInfo();
    for (const r of rows.filter((x) => x.cadence === 'monthly')) expect(r.note, `[${r.id}] @${tf}: the caption says why half a year is drawn`).toMatch(/6 latest/);
    for (const r of rows.filter((x) => x.cadence === 'daily')) expect(r.note, `[${r.id}] @${tf}: a daily row has no pointsNote`).toBeNull();
    // the chart's ACCESSIBLE name says what is drawn (Codex review, PR #294): a monthly row's 6 latest readings are not "over 1W"
    const names = await page.evaluate(() => [...document.querySelectorAll('#econList .econ-row')].map((li) => [li.dataset.id, li.dataset.cadence, li.querySelector('.econ-chart svg').getAttribute('aria-label')]));
    for (const [id, cadence, name] of names) {
      if (cadence === 'monthly') { expect(name, `[${id}] @${tf}: a fallback chart names the fallback`).toMatch(/\(monthly - 6 latest\)/); expect(name, `[${id}] @${tf}: and does not claim the short span`).not.toMatch(/ over /); }
      else if (tf === '1w' && ['ust2y', 'ust10y', 'ust20y', 'wti', 'ng'].includes(id)) {
        // the week of the yields and the futures is drawn from intraday BARS (S65), so it names the bars and their span, not "over 1W"
        expect(name, `[${id}] @1w: a bar chart names its prices and its span`).toMatch(/, \d+ prices [A-Z][a-z]{2} \d{1,2} \d\d:\d\d – [A-Z][a-z]{2} \d{1,2} \d\d:\d\d Pacific$/);
      } else expect(name, `[${id}] @${tf}: a daily chart names its span`).toContain(` over ${tf.toUpperCase()}`);
    }
    for (const r of rows) expect(r.hasSvg, `[${r.id}] @${tf}: still drawn`).toBe(true);
  }
  await pick('6m');
  expect((await rowsInfo()).filter((r) => r.note), 'on 6M every monthly row holds >= 6 readings: no caption').toEqual([]);

  // ── 5. picking 1Y redraws every chart to a DIFFERENT path, and survives a reload
  await pick('3m');
  const before = Object.fromEntries((await rowsInfo()).map((r) => [r.id, r.d]));
  await pick('1y');
  const after = Object.fromEntries((await rowsInfo()).map((r) => [r.id, r.d]));
  for (const id of IDS) expect(after[id], `[${id}] 1Y is a different chart from 3M`).not.toBe(before[id]);
  expect(await page.evaluate(() => localStorage.getItem('econ_tf_v1')), 'persisted under econ_tf_v1').toBe('1y');
  await page.reload();
  await expect(page.locator('#econList .econ-row')).toHaveCount(9);   // 7 from desk-econ + the two futures rows (WTI crude, natural gas)
  expect(await pressed(), '1Y survives a reload').toEqual(['1y']);
  expect(Object.fromEntries((await rowsInfo()).map((r) => [r.id, r.d])), 'and so does the drawing').toEqual(after);
  // each chart still knows what it covers (`data-span`, the old printed caption — the time axis carries it now): on a year-long span a
  // daily row's ends carry the YEAR, so "Sep 28 – Sep 28" (a five-year chart that reads as one day) can never appear
  for (const tf of ['1y', '5y']) {
    await pick(tf);
    const caps = await page.evaluate(() => [...document.querySelectorAll('#econList .econ-row')].map((li) => [li.dataset.id, li.dataset.cadence, li.querySelector('.econ-chart').dataset.span]));
    for (const [id, cadence, cap] of caps) {
      const [from, to] = cap.split(' – ');
      expect(from, `[${id}] @${tf}: the caption's two ends differ (${cap})`).not.toBe(to);
      expect(cap, `[${id}] @${tf}: both ends carry the year`).toMatch(/^[A-Z][a-z]{2} '\d{2} – [A-Z][a-z]{2} '\d{2}$/);
    }
  }
  await pick('3m');
  for (const [id, cadence, cap] of await page.evaluate(() => [...document.querySelectorAll('#econList .econ-row')].map((li) => [li.dataset.id, li.dataset.cadence, li.querySelector('.econ-chart').dataset.span]))) {
    if (cadence === 'daily') expect(cap, `[${id}] @3M a daily caption is Mon D – Mon D (no year needed)`).toMatch(/^[A-Z][a-z]{2} \d{1,2} – [A-Z][a-z]{2} \d{1,2}$/);
  }
  // ── the AXES, on EVERY range (owner 2026-10-01: "numbers across vertical and horizontal lines"): each drawn chart has up to three
  // round VALUES down its right edge, each on the height the line draws it at (a faint dashed gridline across), and up to three round
  // TIMES / DATES under it, on a baseline exactly as wide as the line — with no label touching another or leaving the chart, at this
  // project's own width (the panel is 232px at its narrowest, so the fit pass has to drop labels there).
  const DAYMON = /^([A-Z][a-z]{2} \d{1,2}|[A-Z][a-z]{2}( '\d{2})?)$/, MONYEAR = /^(\d{4}|[A-Z][a-z]{2}( '\d{2})?)$/;
  for (const [tf, xlabel] of [['1d', /^\d\d:\d\d$/], ['1w', DAYMON], ['1m', DAYMON], ['3m', DAYMON], ['6m', DAYMON], ['1y', MONYEAR], ['5y', MONYEAR]]) {
    await pick(tf);
    const rowsAx = await readEconAxes(page, tf);
    const drawn = checkEconAxes(expect, rowsAx, `@${tf}`, xlabel);
    expect(drawn.length, `@${tf}: ${tf === '1d' ? 'the three yields and the two futures prices' : 'all nine rows'} carry axes`).toBe(tf === '1d' ? 5 : 9);
    const dailyLabels = (r) => r.x.filter((l) => !l.hidden).map((l) => l.text);
    if (tf === '5y') for (const r of drawn.filter((x) => x.cadence === 'daily')) expect(dailyLabels(r).every((t) => /^\d{4}$/.test(t)), `@5y [${r.id}]: a five-year daily chart is labelled in YEARS (${dailyLabels(r)})`).toBe(true);
    if (tf === '1y') for (const r of drawn.filter((x) => x.cadence === 'daily')) expect(dailyLabels(r).every((t) => /^[A-Z][a-z]{2}( '\d{2})?$/.test(t)), `@1y [${r.id}]: a year-long daily chart is labelled in months, the year at January (${dailyLabels(r)})`).toBe(true);
  }
  await pick('1y');
  // a hand-edited / stale stored span falls back to the default instead of pressing nothing
  await page.evaluate(() => localStorage.setItem('econ_tf_v1', '2y'));
  await page.reload();
  await expect(page.locator('#econList .econ-row')).toHaveCount(9);   // 7 from desk-econ + the two futures rows (WTI crude, natural gas)
  expect(await pressed(), 'a stored span that is not a preset falls back to 3M').toEqual(['3m']);

  // ── 6. unknown is an em dash, never 0 — forged payloads through the real renderer
  await page.evaluate(() => {
    const base = buildDemoEcon(econTf);
    const std = base.rows.filter((x) => !Object.hasOwn(ECON_CRUDE, x.id));   // the seven desk-econ rows; the oil rows are S63's
    const r = std.slice(0, 5).map((x) => ({ ...x }));
    r[0] = { ...r[0], status: 'missing', value: null, prev: null, delta: null, asOf: null, prevAsOf: null, source: null, points: [] };
    r[1] = { ...r[1], delta: null, prev: null, prevAsOf: null };
    r[2] = { ...r[2], value: null };
    r[3] = { ...r[3], points: [['2026-08-01', 3.3]] };
    r[4] = { ...r[4], status: 'stale', staleSec: 600 };
    r.push({ ...std[5], points: [0, 1, 2, 3, 4, 5].map((i) => [`2026-0${i + 1}-01`, 3.3]) });   // a constant series
    renderEcon({ ...base, rows: r });
  });
  rows = await rowsInfo();
  expect([rows[0].val, rows[0].delta, rows[0].date], 'a missing row: value, change and date are all em dashes').toEqual(['—', '—', '—']);
  expect([rows[0].hasSvg, rows[0].noline, rows[0].tag], 'no chart, a dashed placeholder, an honest tag').toEqual([false, true, 'NO DATA']);
  expect(rows[1].val, 'a known value stays').toMatch(/^\d+\.\d+%$/);
  expect(rows[1].delta, 'an unknown change is an em dash — never "= 0.00"').toBe('—');
  expect(rows[2].val, 'a null value is an em dash, never 0.00%').toBe('—');
  expect([rows[3].hasSvg, rows[3].noline], 'a single reading cannot draw a line: a dashed placeholder, not a fake one').toEqual([false, true]);
  expect([rows[4].tag, rows[4].hasSvg], 'a stale row keeps its last good value and chart, tagged STALE').toEqual(['STALE', true]);
  expect(rows[4].val).toMatch(/^\d+\.\d+%$/);
  // a constant series is a level line through the middle, not a NaN path (0/0) and not a line glued to the floor
  expect(rows[5].d, 'a flat series draws a real path').not.toMatch(/NaN|Infinity/);
  expect([...new Set([...rows[5].d.matchAll(/ ([\d.]+)/g)].map((m) => m[1]))], 'at ONE height, mid-chart').toEqual(['16.0']);
  for (const r of rows.slice(0, 3)) for (const t of [r.val, r.delta]) expect(t, `[${r.id}] unknown never renders as zero`).not.toMatch(/^[=+−-]?\s*0(\.0+)?%?$/);
  await page.evaluate(() => renderEcon(buildDemoEcon(econTf)));

  // ── 6a. every row names its OWN source in a tiny line under its date (owner 2026-10-01: "I want a per index source", no footer).
  //    In demo that line is "Demo data" — the generated numbers are not FRED's, whatever the payload's `source` says — and the
  //    tooltip agrees. The REAL names are read off the pure row builder with the mode flipped for the call: a Treasury reading is a
  //    ~3:30 pm ET SNAPSHOT of bid-side quotes, not the actual close, and before today's rate posts it supplies YESTERDAY's, so
  //    neither the line nor the tooltip may call it a "close" or "same day" (Codex, PR #295). Nothing in the panel may be a footer.
  const demoSrc = await page.evaluate(() => [...document.querySelectorAll('#econList .econ-row')].map((li) => {
    const e = li.querySelector('.econ-src'); const cs = e ? getComputedStyle(e) : null;
    return { id: li.dataset.id, text: e ? e.textContent : null, title: li.title.includes('source demo data'), px: cs ? parseFloat(cs.fontSize) : null, clip: e ? e.scrollWidth > e.clientWidth + 1 : null };
  }));
  expect(demoSrc.map((d) => [d.id, d.text, d.title]), 'demo: every one of the nine rows says its numbers are demo data, on the row and in its tooltip')
    .toEqual(['ust2y', 'ust10y', 'ust20y', 'wti', 'ng', 'unrate', 'cpi', 'pce', 'corepce'].map((id) => [id, 'Source: Demo data', true]));
  for (const d of demoSrc) {
    expect(d.px, `[${d.id}] the source line is VERY small (9px, below the 11px of the figures around it)`).toBeLessThanOrEqual(10);
    expect(d.clip, `[${d.id}] and nothing is clipped (a clipped source is a wrong source)`).toBe(false);
  }
  expect(await page.locator('.econ-foot').count(), 'there is no footer note: the source is per row').toBe(0);
  const tsy = await page.evaluate(() => {
    const base = buildDemoEcon(econTf);
    const mk = (src) => ({ ...base.rows[0], source: src });
    const prev = DESK.mode;
    try {
      DESK.mode = 'live';   // econRow only builds a node; live mode is what names the real source
      const t = econRow(mk('treasury'), true), f = econRow(mk('fred'), true), u = econRow(mk('???'), true), m = econRow({ ...mk('fred'), status: 'missing', value: null }, true);
      // the longest real name must FIT the 104px value block at this viewport: put the nodes in the list to measure them
      // (the demo render below rebuilds the list, so nothing is left behind)
      const list = document.getElementById('econList'); list.appendChild(t); list.appendChild(f);
      const clipOf = (li) => { const e = li.querySelector('.econ-src'); return e.scrollWidth > e.clientWidth + 1; };
      return { tsyClip: clipOf(t), fredClip: clipOf(f), tsyLine: t.querySelector('.econ-src').textContent, tsyTitle: t.title, fredLine: f.querySelector('.econ-src').textContent, fredTitle: f.title,
        unknownLine: u.querySelector('.econ-src'), missingLine: m.querySelector('.econ-src') };
    } finally { DESK.mode = prev; }
  });
  expect([tsy.tsyClip, tsy.fredClip], 'the longest real names ("Source: U.S. Treasury") fit their 104px block at every viewport — a clipped source is a wrong source').toEqual([false, false]);
  expect(tsy.tsyLine, 'a Treasury row says so on the row').toBe('Source: U.S. Treasury');
  expect(tsy.fredLine, 'a FRED row says so on the row').toBe('Source: FRED');
  expect(tsy.tsyTitle, 'a Treasury row names its source in the tooltip').toMatch(/source U\.S\. Treasury daily rate/);
  expect(tsy.tsyTitle, 'and says what the rate is: a 3:30 pm ET snapshot').toMatch(/3:30 pm ET snapshot/);
  expect(tsy.tsyTitle, 'never "same day" — a pre-publication Treasury reading is yesterday\'s').not.toMatch(/same.day/i);
  expect(tsy.tsyTitle, 'and never a close').not.toMatch(/\bclose/i);
  expect(tsy.fredTitle, 'a FRED row\'s tooltip names FRED').toMatch(/source FRED/);
  expect([tsy.unknownLine, tsy.missingLine], 'an unknown source, and a row with no reading, print NO source line (never a guess)').toEqual([null, null]);
  await page.evaluate(() => renderEcon(buildDemoEcon(econTf)));

  // ── 6b. too little room: seven rows must not be cut off silently. The body is an ORDINARY scroller (no overscroll-behavior,
  //    which would eat the wheel), and the rows keep their height.
  const tight = await page.evaluate(() => {
    const body = document.getElementById('econBody');
    body.style.maxHeight = '260px';
    const cs = getComputedStyle(body);
    const rows = [...document.querySelectorAll('#econList .econ-row')];
    const out = {
      scrolls: body.scrollHeight > body.clientHeight + 1, overflowY: cs.overflowY, overscroll: [cs.overscrollBehaviorX, cs.overscrollBehaviorY],
      minRow: Math.min(...rows.map((r) => r.getBoundingClientRect().height)),
    };
    body.style.maxHeight = '';
    return out;
  });
  expect(tight.scrolls, 'with 260px the seven rows do not fit, so the body scrolls').toBe(true);
  expect(tight.overflowY, 'an ordinary scrollbar').toBe('auto');
  expect(tight.overscroll, 'and NO overscroll-behavior (it kills the wheel over a short panel)').toEqual(['auto', 'auto']);
  expect(tight.minRow, 'rows keep at least their 76px (a chart with its time axis, and the info block) rather than squashing').toBeGreaterThanOrEqual(75);

  // ── 7. LIVE (forced): the real poller, a stubbed desk-econ, Playwright's fake clock
  await page.evaluate(() => {
    DESK_DB.url = DESK_DB.url || 'https://stub.invalid';
    DESK.mode = 'live';
    localStorage.removeItem('econ_seen_v1'); localStorage.removeItem('econ_pending_v1'); econSeen = {}; econPending = {};
    // the real deskEcon's request and failure mapping (before it is stubbed): the function has no 1D (the panel never asks it for one — S58), `force` only when true
    const realFetch = window.fetch;
    window.__wire = [];
    window.fetch = (url, init) => {
      window.__wire.push({ url: String(url), body: JSON.parse(init.body) });
      const bad = window.__wire.length === 3;
      return Promise.resolve({ ok: !bad, status: bad ? 502 : 200, json: () => Promise.resolve(bad ? { ok: false, error: 'no series' } : { ok: true, rows: [] }) });
    };
    window.__wireP = Promise.all([deskEcon('1y', true), deskEcon('5y'), deskEcon('3m').then(() => 'resolved', () => 'rejected')])
      .then((v) => { window.fetch = realFetch; return v; });
  });
  const wire = await page.evaluate(() => window.__wireP.then((v) => ({ v: v.slice(2), wire: window.__wire })));
  expect(wire.wire.map((w) => [w.url.replace(/^.*\/functions/, '/functions'), w.body]), 'desk-econ is POSTed {range} and {force:true} only when forced')
    .toEqual([['/functions/v1/desk-econ', { range: '1y', force: true }], ['/functions/v1/desk-econ', { range: '5y' }], ['/functions/v1/desk-econ', { range: '3m' }]]);
  expect(wire.v, 'a 502 {ok:false} THROWS (the caller keeps its last good render), like every other feed').toEqual(['rejected']);

  await page.evaluate(() => {
    window.__calls = []; window.__mode = 'hang'; window.__refresh = 90; window.__rowsFn = null;
    // the live 10Y (S56) asks quote-proxy beside desk-econ; S55 is about desk-econ's own poller, so the quote is stubbed OFF
    // (a rejection: the rows stay exactly what the server sent) instead of reaching for the network from a forced-live page
    window.deskQuote = () => Promise.reject(new Error('quote-proxy stubbed off in S55'));
    window.econLiveCnbc = () => Promise.resolve(null);   // the live yields are S56/S57's business, not this scenario's
    window.deskEcon = (range, force) => {
      window.__calls.push({ range, force: force === true });
      const m = window.__mode;
      if (m === 'fail') return Promise.reject(new Error('desk-econ → HTTP 502'));
      if (m === 'hang') return new Promise(() => {});
      const p = buildDemoEcon(range);
      const rows = window.__rowsFn ? window.__rowsFn(p.rows) : p.rows;
      return Promise.resolve({ ...p, rows, range: m === 'wrongrange' ? (range === '1y' ? '5y' : '1y') : range,
        generatedAt: new Date().toISOString(), refreshInSec: window.__refresh, stale: m === 'stale' });
    };
  });
  const calls = () => page.evaluate(() => window.__calls.length);
  const last = () => page.evaluate(() => window.__calls[window.__calls.length - 1]);
  const due = () => page.evaluate(() => econState.dueAt - Date.now());
  const lamp = () => page.locator('#econLamp').innerText();
  const refresh = (force) => page.evaluate((f) => refreshEcon(f), force === true);
  const setMode = (mode, refreshSec) => page.evaluate(([m, r]) => { window.__mode = m; if (r) window.__refresh = r; }, [mode, refreshSec]);

  // 7a. before the first reply: nothing is drawn and the lamp is not Demo (real data or nothing)
  await page.evaluate(() => { econState.payload = null; econState.failed = false; econState.shown = null; startEcon(); });
  await expect(page.locator('#econLamp'), 'live, nothing yet: the lamp is not Demo').not.toHaveText(/^demo$/i);
  expect(await page.locator('#econList .econ-row').count(), 'live and waiting: NO rows — never demo values').toBe(0);
  expect(await last(), 'the first ask is the persisted span, not forced').toEqual({ range: '3m', force: false });
  // ...and a first load that FAILS is an honest empty state under a STALE lamp, still no demo rows
  await setMode('fail');
  await refresh();
  expect(await lamp(), 'first load failed: STALE').toMatch(/^stale$/i);
  expect(await page.locator('#econList .econ-row').count(), 'and still no rows').toBe(0);
  await expect(page.locator('#econList .econ-empty')).toContainText(/unavailable/i);
  expect(await due(), 'a failed first load retries in 60s').toBeGreaterThan(58_000);
  expect(await due()).toBeLessThanOrEqual(60_000);

  // 7b. a good reply: LIVE, seven rows, the stamp, and the next fetch scheduled from refreshInSec
  await setMode('ok');
  await refresh();
  await expect(page.locator('#econList .econ-row')).toHaveCount(9);   // 7 from desk-econ + the two futures rows (WTI crude, natural gas)
  expect(await lamp(), 'last poll ok, not stale: LIVE').toMatch(/^live$/i);
  await expect(page.locator('#econStamp'), 'live stamp: the Pacific clock of the last check').toHaveText(/^Last updated \d\d:\d\d, [A-Z][a-z]{2} \d{1,2}$/);
  expect(await due(), 'the next fetch is refreshInSec (90s) away').toBeGreaterThan(88_000);
  expect(await due()).toBeLessThanOrEqual(90_000);
  let n = await calls();
  await page.clock.runFor(86_000);
  expect(await calls(), '86s in: not asked again yet').toBe(n);
  await page.clock.runFor(6_000);
  await expect.poll(calls, 'past 90s the poller asks again').toBe(n + 1);
  expect(await last(), 'with the current span, unforced').toEqual({ range: '3m', force: false });
  // the delay is clamped to 30s..3600s whatever the server says
  await setMode('ok', 5);
  await refresh();
  expect(await due(), 'refreshInSec 5 is clamped UP to 30s').toBeGreaterThan(28_000);
  expect(await due()).toBeLessThanOrEqual(30_000);
  await setMode('ok', 99999);
  await refresh();
  expect(await due(), 'refreshInSec 99999 is clamped DOWN to an hour').toBeGreaterThan(3_598_000);
  expect(await due()).toBeLessThanOrEqual(3_600_000);
  await setMode('ok', 90);
  await refresh(true);
  expect((await last()).force, 'an explicit refresh forces').toBe(true);

  // 7b2. a FORCED refresh owns the clock while it is in flight (Codex review, PR #294): a poll timer that
  //      comes due meanwhile must not start a second, unforced request — it would take the newer generation and
  //      get the forced reply thrown away, leaving "Refresh now" showing the pre-refresh cache. The forced call is
  //      held open by a gate so the timer's due time can be crossed while it is still pending.
  await page.evaluate(() => {
    window.__inner = window.deskEcon;
    window.deskEcon = (range, force) => {
      if (force !== true && window.__holdRange === range) {            // an unforced request for this span is held open too
        window.__calls.push({ range, force: false });
        return new Promise((res) => { window.__releaseSpan = () => res({ ...buildDemoEcon(range), range, generatedAt: new Date().toISOString(), refreshInSec: 90, stale: false }); });
      }
      if (force !== true) return window.__inner(range, force);
      window.__calls.push({ range, force: true });
      return new Promise((res) => { window.__releaseForce = () => res({ ...buildDemoEcon(range), range, generatedAt: new Date().toISOString(), refreshInSec: 90, stale: false }); });
    };
  });
  await setMode('ok', 90);
  await refresh();                                                // a normal poll timer is now pending, ~90s out
  n = await calls();
  await page.evaluate(() => { window.__forced = refreshEcon(true); });
  expect(await calls(), 'the forced request is in flight').toBe(n + 1);
  expect(await page.evaluate(() => econState.dueAt), 'nothing else is pending while it runs').toBe(0);
  await page.clock.runFor(95_000);                                // past the moment the old timer was due
  expect(await calls(), 'no second request started while the forced one is pending').toBe(n + 1);
  const landedBefore = await page.evaluate(() => econState.landedAt);
  await page.evaluate(() => { window.__releaseForce(); return window.__forced; });
  await expect.poll(() => page.evaluate((t) => econState.landedAt > t, landedBefore), 'the forced reply LANDED (it was not discarded by a newer generation)').toBe(true);
  expect(await due(), 'and it re-armed the poll from its own refreshInSec').toBeGreaterThan(88_000);
  expect(await calls(), 'still exactly one request for the whole forced refresh').toBe(n + 1);

  // 7b2b. a SPAN change while a forced refresh is in flight is serialised behind it (Codex review, PR #294): a request of its
  //       own would take the newer generation and discard the forced reply, so the span is only recorded, marked pending,
  //       and asked for the moment the forced reply lands — which is not a failed poll. The forced refresh (what "Refresh now"
  //       awaits) stays pending until the span SHOWING has landed, however many times it is changed on the way.
  const cur = await page.evaluate(() => econTf);
  const [other, third] = ['1y', '6m', '1m'].filter((t) => t !== cur);
  n = await calls();
  await page.evaluate(() => { window.__forcedDone = false; window.__forced = refreshEcon(true); window.__forced.then(() => { window.__forcedDone = true; }); });
  expect(await calls(), 'the forced request is in flight').toBe(n + 1);
  await pick(other);
  expect(await calls(), 'a span change during it starts no request of its own').toBe(n + 1);
  expect(await page.evaluate(() => econState.pending), 'the span is recorded and the list is marked pending').toBe(true);
  await page.evaluate((r) => { window.__holdRange = r; window.__releaseForce(); }, other);
  await expect.poll(calls, 'the forced reply landing asks for the span now showing').toBe(n + 2);
  expect(await last(), 'unforced, for the span that was picked').toEqual({ range: other, force: false });
  const flush = () => page.evaluate(async () => { for (let i = 0; i < 25; i++) await Promise.resolve(); return window.__forcedDone; });
  expect(await flush(), 'the forced refresh is still pending while the span request is in flight').toBe(false);
  // ...and a SECOND span change while that follow-up is in flight is still only recorded: the lock is kept
  await pick(third);
  expect(await calls(), 'a second span change during the follow-up starts no request of its own either').toBe(n + 2);
  await page.evaluate(() => { window.__releaseSpan(); window.__holdRange = null; });
  await expect.poll(calls, 'the follow-up landing on a span that has moved asks for the one now showing').toBe(n + 3);
  expect(await last(), 'unforced, for the latest span').toEqual({ range: third, force: false });
  await expect.poll(() => page.evaluate(() => window.__forcedDone), 'and the forced refresh settles only once THAT has landed').toBe(true);
  expect(await page.evaluate(() => econState.payload && econState.payload.range), 'the drawn reply is the latest span').toBe(third);
  expect(await page.evaluate(() => econState.forcing), 'the forced lock is released').toBe(false);
  expect(await lamp(), 'a span change behind a forced refresh is not a failed poll').toMatch(/^live$/i);
  await pick(cur);
  await expect.poll(() => page.evaluate(() => econState.payload && econState.payload.range), 'back on the original span').toBe(cur);

  // 7b3. "Refresh now" stays pending until EVERY request is done: feedPollTick lands first and rebuilds the masthead,
  //      which used to re-enable a button whose clicks refreshNowClicked then ignored while the economy request ran.
  const pending = await page.evaluate(() => {
    const read = () => { const b = document.getElementById('refreshNowBtn'); return { disabled: b.disabled, text: b.textContent }; };
    refreshNowPending = true; renderMasthead(); const during = read();
    refreshNowPending = false; renderMasthead(); const after = read();
    return { during, after };
  });
  expect(pending.during, 'a masthead rebuilt under a pending refresh keeps the button disabled and says so').toEqual({ disabled: true, text: 'Refreshing…' });
  expect(pending.after, 'and a rebuild after it is over restores the normal button').toEqual({ disabled: false, text: 'Refresh now' });
  await page.evaluate(() => {
    window.__tick = window.feedPollTick; window.__sf = window.scheduleFeedPoll; window.__sm = window.scheduleMarketPoll;
    window.feedPollTick = async () => { renderMasthead(); };     // the feeds land at once, rebuilding the masthead
    window.scheduleFeedPoll = () => {}; window.scheduleMarketPoll = () => {};
    window.__clicked = refreshNowClicked();
  });
  await expect(page.locator('#refreshNowBtn'), 'the feeds are done but the economy request is not: still pending').toBeDisabled();
  await expect(page.locator('#refreshNowBtn')).toHaveText('Refreshing…');
  await page.evaluate(() => { window.__releaseForce(); return window.__clicked; });
  await expect(page.locator('#refreshNowBtn'), 'everything landed: the button is back').toBeEnabled();
  await expect(page.locator('#refreshNowBtn')).toHaveText('Refresh now');
  await page.evaluate(() => { window.feedPollTick = window.__tick; window.scheduleFeedPoll = window.__sf; window.scheduleMarketPoll = window.__sm; window.deskEcon = window.__inner; });

  // 7c. a failed poll keeps the last render, flips the lamp to STALE, and retries in a minute
  const vals = (await rowsInfo()).map((r) => r.val);
  await setMode('fail');
  await refresh();
  expect((await rowsInfo()).map((r) => r.val), 'the last good rows stay on screen').toEqual(vals);
  expect(await lamp(), 'under a STALE lamp').toMatch(/^stale$/i);
  n = await calls();
  await page.clock.runFor(58_000);
  expect(await calls(), 'the retry is 60s away').toBe(n);
  await page.clock.runFor(3_000);
  await expect.poll(calls).toBe(n + 1);
  await setMode('ok');
  await page.clock.runFor(61_000);
  await expect.poll(lamp, 'a good reply brings it back').toMatch(/^live$/i);

  // 7d. a body that SAYS it is stale reads STALE, with the row tagged and its last good value kept
  await page.evaluate(() => { window.__rowsFn = (rs) => rs.map((r) => (r.id === 'ust10y' ? { ...r, status: 'stale', staleSec: 900 } : r)); });
  await setMode('stale');
  await refresh();
  expect(await lamp(), 'stale:true on a successful poll').toMatch(/^stale$/i);
  rows = await rowsInfo();
  const t10 = rows.find((r) => r.id === 'ust10y');
  expect([t10.tag, t10.val], 'the stale row is tagged and keeps its value').toEqual(['STALE', vals[1]]);

  // 7e. the lamp AGES while nothing lands: LIVE at 100s, STALE past 3 x refreshInSec
  await page.evaluate(() => { window.__rowsFn = null; });
  await setMode('ok', 60);
  await refresh();
  expect(await lamp()).toMatch(/^live$/i);
  await setMode('hang');
  await page.clock.runFor(100_000);
  expect(await lamp(), '100s of silence on a 60s cadence: still LIVE').toMatch(/^live$/i);
  // 100s + 140s = 240s > 3 x 60s + one full 30s tick, so a tick is certain to land past the 180s mark whatever its phase
  await page.clock.runFor(140_000);
  await expect.poll(lamp, 'past 3 x refreshInSec with nothing landing: STALE, from the 30s ticker alone').toMatch(/^stale$/i);

  // 7f. a reply for a DIFFERENT span than the one asked is dropped, never drawn under the wrong label
  await setMode('ok', 90);
  await refresh();
  expect(await lamp()).toMatch(/^live$/i);
  const d3 = Object.fromEntries((await rowsInfo()).map((r) => [r.id, r.d]));
  await setMode('wrongrange');
  await refresh();
  expect(Object.fromEntries((await rowsInfo()).map((r) => [r.id, r.d])), 'the 3M drawing is untouched').toEqual(d3);
  expect(await lamp(), 'and the desk admits the poll did not deliver').toMatch(/^stale$/i);

  // 7g. NEW: the first look seeds silently except rows the server says changed; data that moves is NEW; it clears
  await setMode('ok');
  await page.evaluate(() => { localStorage.removeItem('econ_seen_v1'); localStorage.removeItem('econ_pending_v1'); econSeen = {}; econPending = {}; });
  await refresh();
  rows = await rowsInfo();
  expect(rows.filter((r) => r.isNew).map((r) => r.id), 'a fresh browser: only the rows the server flagged `changed`').toEqual(['ust10y', 'unrate']);
  const seenKeys = await page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('econ_seen_v1') || '{}')).sort());
  expect(seenKeys, 'the rest were recorded silently (no wall of NEW chips)').toEqual(['corepce', 'cpi', 'pce', 'ust20y', 'ust2y']);
  await page.locator('#econList .econ-row[data-id="ust10y"]').hover();
  await expect(page.locator('#econList .econ-row[data-id="ust10y"] .econ-new'), 'hovering its row clears NEW').toHaveCount(0);
  await refresh();
  expect((await rowsInfo()).find((r) => r.id === 'ust10y').isNew, 'and it stays cleared across the next poll, although the server still says changed').toBe(false);
  // the server's `changed` hint is per-isolate and TRANSIENT: the next refresh says changed:false for the very same reading. A row
  // flagged NEW and never acknowledged must keep its chip (and not be seeded as a silent first look) — Codex review, PR #294
  await page.evaluate(() => { window.__rowsFn = (rs) => rs.map((r) => ({ ...r, changed: false })); });
  await refresh();
  expect((await rowsInfo()).find((r) => r.id === 'unrate').isNew, 'unemployment stays NEW after the hint goes quiet (nobody has acknowledged it)').toBe(true);
  expect(await page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('econ_seen_v1') || '{}')).includes('unrate')), 'and it was not seeded as a silent first look').toBe(false);
  expect(await page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('econ_pending_v1') || '{}'))), 'it is pending in storage, so a reload keeps it too').toEqual(['unrate']);
  await page.evaluate(() => { window.__rowsFn = (rs) => rs.map((r) => (r.id === 'cpi' ? { ...r, asOf: '2099-01-01', value: 9.9, prev: r.value, delta: 0.1, changed: false } : r)); });
  await setMode('ok');
  await refresh();
  rows = await rowsInfo();
  expect(rows.find((r) => r.id === 'cpi').isNew, 'a reading that moved since this browser last saw it is NEW (client-side, from asOf — `changed` was false)').toBe(true);
  n = await page.locator('#econList .econ-new').count();
  expect(n, 'CPI and the still-unseen unemployment').toBe(2);
  // a chip is acknowledged only while ITS ROW has been in view (Codex review, PR #294): shrink the panel body so both rows sit below
  // its scrollport — out of view whatever the page scroll — and two minutes go by without a chip clearing or a timer running
  const timers = () => page.evaluate(() => econState.newTimers.size);
  await page.evaluate(() => { const b = document.getElementById('econBody'); b.style.maxHeight = '140px'; b.scrollTop = 0; });
  await expect.poll(timers, 'rows out of view hold no acknowledgement timer').toBe(0);
  await page.clock.runFor(120_000);
  await expect(page.locator('#econList .econ-new'), 'unseen NEW chips survive 2 minutes').toHaveCount(2);
  // bring both into view: each row starts its own ~60s
  await page.evaluate(() => {
    document.getElementById('econBody').style.maxHeight = '';
    document.querySelector('#econList .econ-row[data-id="unrate"]').scrollIntoView({ block: 'center' });
  });
  await expect.poll(timers, 'rows in view start their timers').toBe(2);
  // another tab acknowledges a different row meanwhile (Codex review, PR #294): this tab must MERGE its acknowledgements into what is
  // stored, not overwrite the whole record with its own stale copy
  await page.evaluate(() => { const c = JSON.parse(localStorage.getItem('econ_seen_v1') || '{}'); c.__other = 'from another tab'; localStorage.setItem('econ_seen_v1', JSON.stringify(c)); });
  await page.clock.runFor(61_000);
  await expect(page.locator('#econList .econ-new'), 'NEW clears by itself after ~60s IN VIEW').toHaveCount(0);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('econ_seen_v1')).cpi), 'and is remembered').toBe('2099-01-01|9.9');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('econ_seen_v1')).__other), 'without erasing what another tab stored').toBe('from another tab');
  await page.evaluate(() => window.dispatchEvent(new StorageEvent('storage', { key: 'econ_seen_v1' })));
  expect(await page.evaluate(() => econSeen.__other), 'and the storage event brings the other tab\'s record into this tab\'s memory').toBe('from another tab');

  // 7h. a span change asks for the new range, dims the old charts meanwhile, and never pushes a due poll out
  await page.evaluate(() => { window.__rowsFn = null; });
  await setMode('ok', 90);
  await refresh();
  const dueAt = await page.evaluate(() => econState.dueAt);
  await page.clock.runFor(5_000);
  await setMode('hang');
  await page.locator('#econTf button[data-tf="1y"]').click();
  expect(await last(), 'the new span is requested (a server-side slice)').toEqual({ range: '1y', force: false });
  await expect(page.locator('#econList'), 'old charts stay, dimmed, until the reply').toHaveClass(/is-pending/);
  expect((await rowsInfo()).length, 'rows stay on screen while it is in flight').toBe(9);
  await setMode('ok');
  await page.evaluate(() => refreshEcon(false, { span: true }));
  await expect(page.locator('#econList')).not.toHaveClass(/is-pending/);
  expect(await page.evaluate(() => econState.dueAt), 'changing the span does not push the pending poll out').toBe(dueAt);
  expect(await pressed()).toEqual(['1y']);
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO 63 — Futures in the Economy panel: WTI crude oil and natural gas (Brent was a row until the owner dropped it 2026-10-06: "I dont need Brent oil";
// natural gas, NG=F, joined 2026-10-08: "add natural gas to the economy panel" — a price quoted to a TENTH of a cent, so $3.252 and never $3.25).
// Owner request 2026-10-05 ("add price of crude oil to the economy table"); the owner chose the LIVE futures price over FRED's EIA daily
// spot (a week behind on the day this was built). One row right after the yields, from the quote feed (quote-proxy → Yahoo CL=F),
// fetched by the browser. Yahoo's futures run ~10 minutes behind, so a flowing price is DELAYED, never LIVE; a price that stops while
// the market is open says NOT LIVE; with the market shut, LAST; a feed that goes away says NO DATA after 30 minutes with the reason.
// Driven through the real functions against a stubbed `deskQuote` shaped like quote-proxy's replies, on a fake clock.
// ─────────────────────────────────────────────────────────────────────────────
test('S63: futures — the WTI crude-oil and natural-gas prices, DELAYED not LIVE, NOT LIVE when the feed stalls, NO DATA when it goes away', async ({ page, renderWitness }) => {
  renderWitness();
  test.setTimeout(150_000);
  await page.clock.install({ time: new Date('2026-10-05T17:00:00Z') });   // Monday 13:00 ET / 10:00 PT: the futures market is open
  await gotoDemo(page, '#econList .econ-row', 15000);

  const OIL = ['wti', 'ng'];
  const DEC = { wti: 2, ng: 3 };   // each contract's own precision
  const rowOf = (id) => page.locator(`#econList .econ-row[data-id="${id}"]`);
  const info = (id) => page.evaluate((i) => {
    const li = document.querySelector(`#econList .econ-row[data-id="${i}"]`);
    if (!li) return null;
    const q = (s) => li.querySelector(s);
    return { val: q('.econ-val').textContent, delta: q('.econ-delta').textContent, date: q('.econ-date').textContent,
      tag: q('.econ-tag') ? q('.econ-tag').textContent : null, nolive: !!q('.econ-nolive'), isNew: !!q('.econ-new'), src: q('.econ-src') ? q('.econ-src').textContent : null,
      state: li.dataset.crude || '', title: li.title, span: q('.econ-chart').dataset.span || '', note: q('.econ-note') ? q('.econ-note').textContent : null,
      cap: q('.econ-cap') ? q('.econ-cap').textContent : null, svg: !!q('.econ-chart svg'), up: !!q('.econ-delta-n.up'), down: !!q('.econ-delta-n.down') };
  }, id);

  // ── 1. demo: the rows are there, in order, seeded, never asking the network, 1D = the last 24 hours with both dates
  expect(await page.evaluate(() => [...document.querySelectorAll('#econList .econ-row')].map((li) => li.dataset.id)),
    'the futures rows sit right after the three yields').toEqual(['ust2y', 'ust10y', 'ust20y', 'wti', 'ng', 'unrate', 'cpi', 'pce', 'corepce']);
  for (const id of OIL) {
    const d = await info(id);
    expect(d.val, `[${id}] a dollar price at its contract's own precision (${DEC[id]} decimals)`).toMatch(new RegExp(`^\\$\\d+\\.\\d{${DEC[id]}}$`));
    expect([d.src, d.tag, d.isNew], `[${id}] demo says its numbers are demo data, carries no liveness tag and is never NEW`).toEqual(['Source: Demo data', null, false]);
  }
  await page.locator('#econTf button[data-tf="1d"]').click();
  for (const id of OIL) {
    const d = await info(id);
    expect(d.svg, `[${id}] 1D draws a chart`).toBe(true);
    expect(d.span, `[${id}] a rolling 24 hours: the caption carries BOTH dates (a day ending on the clock time it began would read as one instant)`)
      .toMatch(/^[A-Z][a-z]{2} \d{1,2} \d\d:\d\d – [A-Z][a-z]{2} \d{1,2} \d\d:\d\d$/);
  }
  expect(await page.evaluate(() => ['unrate', 'cpi'].map((id) => document.querySelector(`#econList .econ-row[data-id="${id}"] .econ-cap`).textContent)),
    'the monthly rows still have no 1-day data').toEqual(['no 1-day data', 'no 1-day data']);
  await page.locator('#econTf button[data-tf="3m"]').click();

  // ── 2. the pure functions, through the REAL ones
  const pure = await page.evaluate(() => {
    const T = Date.parse('2026-10-05T17:00:00Z');
    const bars = (t, c) => ({ t, c });
    const iso = (ms) => new Date(ms).toISOString().slice(0, 16).replace('T', ' ');
    const okSeries = bars(Array.from({ length: 400 }, (_, i) => iso(T - (400 - i) * 300000 + 600000)), Array.from({ length: 400 }, (_, i) => 90 + i / 100));
    const intra = econCrudeIntra(okSeries, T);
    const dirty = econCrudeIntra(bars(['2026-10-05 15:00', '2026-10-05 15:05', '2026-02-30 10:00', '2026-10-05 99:70', '2026-10-05 15:10', '2026-10-05 15:15', '2026-10-05 15:20', '2026-10-06 15:00', '2026-10-05 15:25'],
      [90, 91, 92, 93, 'x', -5, 0, 95, null]), T);
    const open = (iso) => econCrudeOpen(Date.parse(iso));
    return {
      n: intra.pts.length, last: intra.price, lastIsNewest: intra.ts === Date.parse('2026-10-05 16:50'.replace(' ', 'T') + ':00Z') || intra.ts,
      within24h: intra.pts[intra.pts.length - 1][0] - intra.pts[0][0] <= 86400000, sorted: intra.pts.every((p, i, a) => !i || a[i - 1][0] <= p[0]),
      dirtyPts: dirty && dirty.pts.map((p) => p[1]), dirtyNull: econCrudeIntra(bars(['2026-10-05 15:00'], [90]), T), none: econCrudeIntra(null, T),
      daily: econCrudeDaily(bars(['2026-10-01', 'oops', '2026-10-02', '2026-10-05'], [90, 91, -1, 92])), dailyNull: econCrudeDaily(bars(['2026-10-01'], [90])),
      nearTurnover: ['2026-10-05T20:59:00Z', '2026-10-05T21:00:00Z', '2026-10-05T21:59:00Z', '2026-10-05T22:14:00Z', '2026-10-05T22:15:00Z', '2026-10-05T16:00:00Z'].map((t) => econCrudeNearTurnover(Date.parse(t))),
    session: ['2026-10-04T22:30:00Z', '2026-10-05T20:59:00Z', '2026-10-05T21:01:00Z', '2026-10-05T21:59:00Z', '2026-10-05T22:01:00Z', '2026-10-06T13:00:00Z'].map((t) => econCrudeSession(Date.parse(t))),
    prev: [econCrudePrev({ ok: true, info: { price: 90.25, change: -0.86 } }), econCrudePrev({ ok: true, info: { price: 90.25, change: null } }), econCrudePrev({ ok: true, info: { price: null, change: 1 } }),
        econCrudePrev({ ok: false }), econCrudePrev(null), econCrudePrev({ ok: true, info: { price: 1, change: 5 } })].map((v) => v == null ? null : Number(v.toFixed(2))),
      // Sunday 17:59 / 18:00 ET, Friday 16:59 / 17:00 ET, Saturday, the Wednesday halt, Thursday night, an NYSE holiday
      open: [open('2026-10-04T21:59:00Z'), open('2026-10-04T22:00:00Z'), open('2026-10-09T20:59:00Z'), open('2026-10-09T21:00:00Z'), open('2026-10-10T15:00:00Z'),
        open('2026-10-07T21:30:00Z'), open('2026-10-08T07:00:00Z'), open('2026-11-26T15:00:00Z')],
      holiday: [econCrudeHoliday(Date.parse('2026-11-26T15:00:00Z')), econCrudeHoliday(Date.parse('2026-11-26T23:30:00Z')), econCrudeHoliday(Date.parse('2026-11-27T15:00:00Z')), econCrudeHoliday(Date.parse('2026-10-08T15:00:00Z'))],
      // the poll cadence on an ordinary Thursday, on Thanksgiving, on the shut Saturday after, and on Thanksgiving evening (18:30 ET, after the daily halt)
      holidayDelay: [econCrudeDelaySec(Date.parse('2026-10-08T15:00:00Z')), econCrudeDelaySec(Date.parse('2026-11-26T15:00:00Z')), econCrudeDelaySec(Date.parse('2026-11-28T15:00:00Z')), econCrudeDelaySec(Date.parse('2026-11-26T23:30:00Z'))],
    };
  });
  expect(pure.n, 'the intraday series is thinned to at most 150 real bars').toBeLessThanOrEqual(150);
  expect([pure.within24h, pure.sorted], 'and covers the newest 24 hours, oldest first').toEqual([true, true]);
  expect(pure.dirtyPts, 'a date that does not exist, minute 70, a non-number, a negative price, a zero, a null and a bar from the future are all skipped, never repaired').toEqual([90, 91]);
  expect([pure.dirtyNull, pure.none], 'one bar or nothing is not a series').toEqual([null, null]);
  expect(pure.daily, 'the daily series keeps real dated positive closes only').toEqual([['2026-10-01', 90], ['2026-10-05', 92]]);
  expect(pure.dailyNull, 'one daily bar is not a series').toBeNull();
  expect(pure.nearTurnover, 'a read that is not forced may be stale from 17:00 ET (the halt) until 18:15 ET (15 minutes after the open): 16:59 no, 17:00 yes, 17:59 yes, 18:14 yes, 18:15 no, midday no')
    .toEqual([false, true, true, true, false, false]);
  expect(pure.session, 'a futures session runs from 18:00 ET to 17:00 ET the next day (Sunday 18:30 and Monday 16:59 are ONE session), the 17:00–18:00 halt is a session of its own, and Monday 18:01 begins Tuesday\'s')
    .toEqual(['2026-10-05 trade', '2026-10-05 trade', '2026-10-05 halt', '2026-10-05 halt', '2026-10-06 trade', '2026-10-06 trade']);
  expect(pure.prev, 'the previous close is price − change; anything missing, a failed reply or a non-positive result is null — never 0').toEqual([91.11, null, null, null, null, null]);
  expect(pure.open, 'the futures market by its WEEKLY schedule: shut Sun 17:59 ET, open from 18:00; open Fri 16:59, shut from 17:00; shut Saturday and in the Mon–Thu 17:00–18:00 halt; open Thursday night; and open on a Thursday that happens to be an NYSE holiday (CME\'s calendar is not the NYSE\'s)')
    .toEqual([false, true, true, false, false, false, true, true]);
  expect(pure.holiday, 'a weekday NYSE holiday is its own question: Thanksgiving yes (morning and evening), the Friday after no, an ordinary Thursday no').toEqual([true, true, false, false]);
  const FAST = await page.evaluate(() => ECON_CRUDE_FAST_S), IDLE = await page.evaluate(() => ECON_CRUDE_IDLE_S);
  expect(pure.holidayDelay, 'the poll cadence: every minute on an open Thursday AND on Thanksgiving (CME may be trading a shortened or reopened session — Codex, PR #308), slow only on the shut Saturday; Thanksgiving evening is open too')
    .toEqual([FAST, FAST, IDLE, FAST]);

  // ── 3. force live; the feed is stubbed with quote-proxy's reply shapes and records every call
  await page.evaluate(() => {
    DESK_DB.url = DESK_DB.url || 'https://stub.invalid';
    DESK.mode = 'live';
    localStorage.removeItem('econ_seen_v1'); localStorage.removeItem('econ_pending_v1'); econSeen = {}; econPending = {};
    const iso = (ms) => new Date(ms).toISOString().slice(0, 16).replace('T', ' ');
    window.__oil = { mode: 'ok', calls: [], frozenAt: 0, badSym: null, px: { 'CL=F': 88.40, 'NG=F': 3.252 }, prev: { 'CL=F': 87.15, 'NG=F': 3.203 } };
    window.econLiveCnbc = () => Promise.resolve(null);   // the yields are not what is under test here
    window.deskQuote = async (sym, kind, prepost, opts) => {
      const o = window.__oil;
      o.calls.push({ sym, kind, force: !!(opts && opts.force) });
      if (o.mode === 'fail') throw new Error('quote-proxy → HTTP 502');
      if (o.mode === 'refuse' || o.badSym === sym) return { ok: false, error: 'no ' + kind + ' data found for ' + sym };   // `badSym`: ONE contract down while the other flows
      if (o.gate && kind === 'info') await o.gate;   // holds the info leg open so a request can straddle a session turnover
      if (o.infoEmpty && kind === 'info') return { ok: true, symbol: sym, kind, info: { price: null, change: null } };   // answers, but with no close in it
      if (o.infoDown && kind === 'info') return { ok: false, error: 'no info data found for ' + sym };   // ONE leg down: the bars still flow
      if (o.dailyDown && kind === 'daily') return { ok: false, error: 'no daily data found for ' + sym };
      const px = o.px[sym];
      if (kind === 'info') return { ok: true, symbol: sym, kind, info: { price: px, change: px - o.prev[sym] } };
      if (kind === 'intraday') {
        const end = (o.frozenAt || Date.now() - 600000), n = 320, dp = sym === 'NG=F' ? 3 : 2;   // newest bar ~10 minutes old, as Yahoo's futures are
        const t = [], c = [];
        for (let i = 0; i < n; i++) { t.push(iso(end - (n - 1 - i) * 300000)); c.push(Number((px - (n - 1 - i) * 0.003).toFixed(dp))); }
        return { ok: true, symbol: sym, kind, series: { t, c } };
      }
      const t = [], c = [];
      let d = new Date('2026-10-05T00:00:00Z');
      const amp = sym === 'NG=F' ? 0.3 : 3, dpd = sym === 'NG=F' ? 3 : 2;   // a daily wobble that never takes a 3-dollar gas price below zero
      while (t.length < 800) { if (d.getUTCDay() % 6) { t.unshift(d.toISOString().slice(0, 10)); c.unshift(Number((px + amp * Math.sin(t.length / 9)).toFixed(dpd))); } d = new Date(d.getTime() - 86400000); }
      c[c.length - 1] = px;
      return { ok: true, symbol: sym, kind, series: { t, c } };
    };
    // desk-econ is stubbed with the demo payload (which carries generated oil rows: live must NOT draw them)
    window.deskEcon = (range) => Promise.resolve({ ...buildDemoEcon(range), range, generatedAt: new Date().toISOString(), refreshInSec: 900, stale: false });
    econState.payload = null; econState.shown = null; econCrude.m = {}; econCrude.landedAt = 0;
    startEcon();
  });
  await expect(rowOf('wti').locator('.econ-val'), 'live: the real WTI price, not the demo row\'s seeded one').toHaveText('$88.40');
  await expect(rowOf('ng').locator('.econ-val'), 'live: the real natural-gas price to a tenth of a cent — $3.252, never rounded to $3.25').toHaveText('$3.252');
  expect(await page.evaluate(() => [...document.querySelectorAll('#econList .econ-row')].map((li) => li.dataset.id)),
    'live: the same nine rows in the same order — and only one of each (the demo payload\'s generated futures rows were dropped)').toEqual(['ust2y', 'ust10y', 'ust20y', 'wti', 'ng', 'unrate', 'cpi', 'pce', 'corepce']);
  const wti = await info('wti'), ng = await info('ng');
  expect([wti.delta, ng.delta], 'the change is the price less the previous close (88.40 − 87.15, 3.252 − 3.203), in dollars at the contract\'s own precision').toEqual(['▲ 1.25', '▲ 0.049']);
  expect([wti.up, wti.down, ng.up, ng.down], 'its digits follow the panel\'s rule: green after ▲ (red after ▼ is pinned by S55 and S57)').toEqual([true, false, true, false]);
  expect(wti.date, 'the date cell is the PACIFIC clock of the newest bar (10:00 PT less ten minutes)').toBe('09:50');
  expect([wti.tag, wti.nolive, wti.state, ng.tag, ng.nolive, ng.state], 'a flowing futures price is DELAYED — Yahoo runs ~10 minutes behind, so never LIVE').toEqual(['DELAYED', false, 'delayed', 'DELAYED', false, 'delayed']);
  expect([wti.src, ng.src], 'each names its own source and contract').toEqual(['Source: Yahoo CL=F', 'Source: Yahoo NG=F']);
  expect([wti.isNew, ng.isNew], 'a price ticking by the minute is never NEW').toEqual([false, false]);
  expect(wti.title, 'the tooltip says what it is and how late').toContain('source Yahoo Finance CL=F front-month futures, about 10 minutes behind');
  expect(ng.title, 'the natural-gas tooltip names its own contract and the change at its own precision').toContain('source Yahoo Finance NG=F front-month futures, about 10 minutes behind');
  expect(ng.title).toContain('change ▲ 0.049 dollars from the previous close');
  expect(ng.title, 'and a healthy row says nothing about a failed refresh').not.toMatch(/refresh of the (price|1W–5Y history) failed/);
  expect(wti.title, 'and a healthy row says nothing about a failed refresh').not.toMatch(/refresh of the (price|1W–5Y history) failed/);
  expect(wti.title).toContain('change ▲ 1.25 dollars from the previous close');
  expect(wti.title, 'and the time of the newest price').toContain('time of the newest price');

  // ── 4. the polling: each poll asks both contracts for intraday + info, the daily bars only the first time (then every 5 minutes), nothing forced
  const kinds = () => page.evaluate(() => window.__oil.calls.map((c) => c.sym + ':' + c.kind + (c.force ? ':force' : '')).sort());
  expect(await kinds(), 'the first poll: intraday, info and daily for each of the two contracts').toEqual(['CL=F:daily', 'CL=F:info', 'CL=F:intraday', 'NG=F:daily', 'NG=F:info', 'NG=F:intraday']);
  await page.evaluate(() => { window.__oil.calls.length = 0; });
  await page.clock.runFor(61_000);
  expect(await kinds(), 'a minute later (the market is open): intraday + info again, and no daily bars yet').toEqual(['CL=F:info', 'CL=F:intraday', 'NG=F:info', 'NG=F:intraday']);
  await page.evaluate(() => { window.__oil.calls.length = 0; });
  await page.clock.runFor(5 * 60_000);
  expect((await kinds()).filter((k) => k.endsWith(':daily')), 'and the daily bars are re-asked once five minutes have passed').toEqual(['CL=F:daily', 'NG=F:daily']);
  expect(await page.evaluate(() => [econCrude.dueAt - Date.now() <= 60_000, econCrude.dueAt - Date.now() > 0]), 'the next poll is at most a minute away').toEqual([true, true]);

  // ── 5. the spans: 1W is the last five sessions' 5-minute bars (S65), 1M..5Y the daily closes sliced like every other row; 5Y says what it really covers; 1D is the last 24 hours
  await page.locator('#econTf button[data-tf="1w"]').click();
  expect((await info('wti')).span, 'one week of 5-minute bars (S65): both dates, each with its Pacific clock').toMatch(/^[A-Z][a-z]{2} \d{1,2} \d\d:\d\d – [A-Z][a-z]{2} \d{1,2} \d\d:\d\d$/);
  expect((await info('wti')).note, 'and says nothing about a short span').toBeNull();
  await page.locator('#econTf button[data-tf="5y"]').click();
  expect((await info('wti')).note, 'the feed holds ~3 years, so a 5Y chart says since when instead of passing for five').toMatch(/^since [A-Z][a-z]{2} '\d\d$/);
  await page.locator('#econTf button[data-tf="1d"]').click();
  const d1 = await info('wti');
  expect(d1.svg, 'live 1D draws the last 24 hours of the bars it fetched').toBe(true);
  expect(d1.span, 'with both dates').toMatch(/^[A-Z][a-z]{2} \d{1,2} \d\d:\d\d – [A-Z][a-z]{2} \d{1,2} \d\d:\d\d$/);
  expect(d1.span.endsWith('Oct 5 ' + d1.date), 'and ends on the newest bar — the very time the row\'s date cell shows').toBe(true);
  await page.locator('#econTf button[data-tf="3m"]').click();

  // ── 6. a price that STOPS while the market is open says NOT LIVE (and keeps the last price it has); the clock then turns it to LAST
  await page.evaluate(() => { window.__oil.frozenAt = Date.now() - 600000; });
  await page.clock.runFor(25 * 60_000);
  const stuck = await info('wti');
  expect([stuck.tag, stuck.nolive, stuck.state, stuck.val], 'no new bar for 35 minutes, market open: the solid NOT LIVE chip, the last price kept').toEqual(['NOT LIVE', true, 'notlive', '$88.40']);
  expect(stuck.title, 'and the tooltip says why').toMatch(/NOT LIVE — no new price for 3\d min while the futures market is open/);
  const closedStates = await page.evaluate(() => {
    const r = { crude: { ts: Date.parse('2026-10-09T20:50:00Z') } };   // Friday 16:50 ET: the last bar before the close
    return [econCrudeState(r, Date.parse('2026-10-09T21:05:00Z')), econCrudeState(r, Date.parse('2026-10-09T21:30:00Z')), econCrudeState(r, Date.parse('2026-10-10T12:00:00Z')), econCrudeState(r, Date.parse('2026-10-09T20:55:00Z'))];
  });
  expect(closedStates, 'a bar 15 minutes old reads DELAYED, 40 minutes old after the Friday close reads LAST, and a Saturday reads LAST (the market is shut, so nothing is wrong)').toEqual(['delayed', 'last', 'last', 'delayed']);

  // ── 7. recovery, then a feed that goes away: the last good price is kept for 30 minutes, then NO DATA with the reason
  await page.evaluate(() => { window.__oil.frozenAt = 0; });
  await page.clock.runFor(61_000);
  expect((await info('wti')).tag, 'new bars again: DELAYED again').toBe('DELAYED');
  await page.evaluate(() => { window.__oil.mode = 'fail'; });
  await page.clock.runFor(10 * 60_000);
  const kept = await info('wti');
  expect([kept.val, kept.tag === 'DELAYED' || kept.tag === 'NOT LIVE'], 'ten minutes into an outage the row still shows its last good price').toEqual(['$88.40', true]);
  expect(kept.title, 'and its tooltip says the latest refresh failed, why, and how old the price is (Codex, PR #308: a retained price must not read as current)')
    .toMatch(/the last refresh of the price failed \(no answer from the quote feed\); this is the price read (9|10|11) min ago/);
  await page.clock.runFor(25 * 60_000);
  const gone = await info('wti');
  expect([gone.val, gone.delta, gone.date, gone.tag, gone.svg], 'thirty minutes on: NO DATA — em dashes, never an old number — and no chart').toEqual(['—', '—', '—', 'NO DATA', false]);
  expect(gone.title, 'with the reason in the tooltip').toContain('no price: ');
  await page.evaluate(() => { window.__oil.mode = 'refuse'; });
  await page.clock.runFor(61_000);
  expect((await info('wti')).title, 'a refusal from the feed is named in the tooltip').toContain('no intraday data found for CL=F');
  await page.evaluate(() => { window.__oil.mode = 'ok'; });
  await page.clock.runFor(61_000);
  expect([(await info('wti')).val, (await info('wti')).tag], 'the feed returns and so does the price').toEqual(['$88.40', 'DELAYED']);
  expect((await info('wti')).title, 'and the failure note goes with the outage').not.toContain('refresh of the price failed');

  // ── 7a. ONE contract down while the other flows: each row lives on its own quote (natural gas going away must not blank the crude price, nor the reverse)
  await page.evaluate(() => { window.__oil.badSym = 'NG=F'; });
  await page.clock.runFor(35 * 60_000);
  const ngDown = await info('ng'), wtiUp = await info('wti');
  expect([ngDown.val, ngDown.delta, ngDown.tag, ngDown.svg], 'natural gas refused for 35 minutes: NO DATA — em dashes, never an old number').toEqual(['—', '—', 'NO DATA', false]);
  expect(ngDown.title, 'with the feed\'s own reason, naming ITS contract').toContain('no intraday data found for NG=F');
  expect([wtiUp.val, wtiUp.tag], 'while the crude price flows on, untouched').toEqual(['$88.40', 'DELAYED']);
  await page.evaluate(() => { window.__oil.badSym = 'CL=F'; });
  await page.clock.runFor(61_000);
  expect([(await info('ng')).val, (await info('ng')).tag], 'the gas is back the minute its feed answers (3.252 to the tenth of a cent)').toEqual(['$3.252', 'DELAYED']);
  expect((await info('wti')).val, 'and the crude price (refused for one minute) keeps its last good price rather than blanking').toBe('$88.40');
  await page.evaluate(() => { window.__oil.badSym = null; });
  await page.clock.runFor(61_000);
  expect([(await info('wti')).val, (await info('wti')).tag], 'both flow again').toEqual(['$88.40', 'DELAYED']);

  // ── 7b. the previous close belongs to its futures session (Codex, PR #308) ──────────────────────────────────────────────────────────
  // The change is the price less the previous close, read from `info`. If `info` fails while the bars still flow, the stored baseline may be
  // kept only inside the session it was read in: across a turnover it would measure a new session's price against the old session's close and
  // show a multi-day move as today's. Dropped, the change is an em dash; and while the baseline is missing or from a past session the next
  // `info` call asks FRESH (quote-proxy caches it up to 15 minutes outside the NYSE day, which would hand back the old close).
  await page.evaluate(() => { window.__oil.mode = 'ok'; window.__oil.infoDown = false; window.__oil.px['CL=F'] = 88.40; window.__oil.prev['CL=F'] = 87.15; });
  await page.clock.setSystemTime(new Date('2026-10-06T16:00:00Z'));   // Tuesday 12:00 ET
  await page.evaluate(() => econCrudeFetch(false));
  expect((await info('wti')).delta, 'a baseline is read from info').toBe('▲ 1.25');
  await page.evaluate(() => { window.__oil.infoDown = true; window.__oil.calls.length = 0; });
  await page.clock.setSystemTime(new Date('2026-10-06T16:30:00Z'));   // 12:30 ET: the same session
  await page.evaluate(() => econCrudeFetch(false));
  const sameSession = await info('wti');
  expect([sameSession.val, sameSession.delta, sameSession.tag], 'info down inside the session: the baseline it read still stands').toEqual(['$88.40', '▲ 1.25', 'DELAYED']);
  expect(sameSession.title, 'and the tooltip says the change rests on a close read earlier, and why').toContain('the last refresh of the previous close failed (no info data found for CL=F); the change uses the close read earlier in this session');
  await page.evaluate(() => { window.__oil.infoEmpty = true; });
  await page.clock.setSystemTime(new Date('2026-10-06T16:31:00Z'));
  await page.evaluate(() => econCrudeFetch(false));
  expect((await info('wti')).title, 'an info reply that ANSWERED without a close in it is named too').toContain('the last refresh of the previous close failed (the quote feed sent no previous close)');
  await page.evaluate(() => { window.__oil.infoEmpty = false; });
  expect(await kinds(), 'and info is asked for the ordinary (cached) way').toContain('CL=F:info');
  await page.evaluate(() => { window.__oil.calls.length = 0; });
  await page.clock.setSystemTime(new Date('2026-10-06T22:30:00Z'));   // 18:30 ET: the next session has opened
  await page.evaluate(() => econCrudeFetch(false));
  const turned = await info('wti');
  expect([turned.val, turned.delta, turned.tag], 'info down across the turnover: the price is the new one, the change an em dash — never the old close\'s').toEqual(['$88.40', '—', 'DELAYED']);
  expect(turned.title, 'the tooltip says why there is no change').toContain('no change shown: no info data found for CL=F');
  expect(await kinds(), 'and info was asked for FRESH, past quote-proxy\'s cache').toEqual(expect.arrayContaining(['CL=F:info:force', 'NG=F:info:force']));
  await page.evaluate(() => { window.__oil.calls.length = 0; });
  await page.clock.setSystemTime(new Date('2026-10-06T22:31:00Z'));
  await page.evaluate(() => econCrudeFetch(false));
  expect(await kinds(), 'still down a minute on: it keeps asking fresh').toContain('CL=F:info:force');
  await page.evaluate(() => { window.__oil.infoDown = false; window.__oil.prev['CL=F'] = 88.0; window.__oil.calls.length = 0; });
  await page.clock.setSystemTime(new Date('2026-10-06T22:32:00Z'));
  await page.evaluate(() => econCrudeFetch(false));
  const infoBack = await info('wti');
  expect(infoBack.delta, 'info back: the new session\'s own previous close (88.40 − 88.00)').toBe('▲ 0.40');
  expect(infoBack.title, 'and the previous-close notes go').not.toMatch(/no change shown|previous close failed/);
  await page.evaluate(() => { window.__oil.calls.length = 0; });
  await page.clock.setSystemTime(new Date('2026-10-06T22:33:00Z'));
  await page.evaluate(() => econCrudeFetch(false));
  expect(await kinds(), 'with a baseline from the current session, info goes back to the ordinary cached call').toEqual(expect.arrayContaining(['CL=F:info']));
  expect((await kinds()).some((k) => k.endsWith(':info:force')), 'no forced info once the baseline is current').toBe(false);

  // ── 7c. a request that STRADDLES a turnover (Codex, PR #308, second round) ───────────────────────────────────────────────────────
  // The decision to ask `info` fresh is made when a request STARTS; if it lands after the turnover, a reply served from quote-proxy's cache can
  // still be the old session's close, and stamping it with the new session would hide that from every later poll. It is discarded instead (an em
  // dash for one poll) and the next poll asks fresh.
  await page.evaluate(() => { window.__oil.mode = 'ok'; window.__oil.infoDown = false; window.__oil.prev['CL=F'] = 88.0; window.__oil.calls.length = 0; });
  await page.clock.setSystemTime(new Date('2026-10-07T21:50:00Z'));   // Wednesday 17:50 ET: the halt
  await page.evaluate(() => econCrudeFetch(false));
  expect((await info('wti')).delta, 'a baseline read inside the halt').toBe('▲ 0.40');
  await page.clock.setSystemTime(new Date('2026-10-07T21:59:50Z'));   // 17:59:50 ET, ten seconds before the session opens
  await page.evaluate(() => { window.__oil.gate = new Promise((r) => { window.__oil.release = r; }); window.__oilReq = econCrudeFetch(false); });   // NOT awaited: info is held open
  await page.clock.setSystemTime(new Date('2026-10-07T22:00:10Z'));   // 18:00:10 ET: the session has opened while the request was in flight
  await page.evaluate(async () => { window.__oil.gate = null; window.__oil.release(); await window.__oilReq; });   // info answers with the OLD close (88.00), as a cache would
  const straddled = await info('wti');
  expect([straddled.val, straddled.delta], 'the price lands, but a close from a request that crossed the turnover is not trusted: an em dash').toEqual(['$88.40', '—']);
  expect(straddled.title, 'and the tooltip says why').toContain('no change shown: the reply crossed a session turnover, so it may be the old close; asking again');
  await page.evaluate(() => { window.__oil.prev['CL=F'] = 87.0; window.__oil.calls.length = 0; });   // the new session\'s own previous close
  await page.clock.setSystemTime(new Date('2026-10-07T22:01:00Z'));
  await page.evaluate(() => econCrudeFetch(false));
  expect(await kinds(), 'the next poll asks info FRESH').toContain('CL=F:info:force');
  expect((await info('wti')).delta, 'and reads the new session\'s close (88.40 − 87.00)').toBe('▲ 1.40');

  // ── 7d. a failed refresh of the DAILY history is not silent (Codex, PR #308, third round) ───────────────────────────────────────────
  // The 1W–5Y charts come from the daily leg, the price from the intraday leg, so the row stays `ok` while the history ages. Same rule as the
  // price: the last good series is kept for 30 minutes with the failure named in the tooltip, then the chart is dropped and only the reason is left.
  await page.evaluate(() => { window.__oil.infoDown = false; window.__oil.dailyDown = false; window.__oil.prev['CL=F'] = 87.0; });
  await page.clock.setSystemTime(new Date('2026-10-07T22:10:00Z'));
  await page.evaluate(() => econCrudeFetch(false));
  const histOk = await info('wti');
  expect([histOk.svg, /history .*failed/.test(histOk.title)], 'a healthy history: the chart is drawn and the tooltip says nothing about it').toEqual([true, false]);
  await page.evaluate(() => { window.__oil.dailyDown = true; });
  await page.clock.setSystemTime(new Date('2026-10-07T22:20:00Z'));   // the daily bars are due again (every 5 minutes) and the feed refuses them
  await page.evaluate(() => econCrudeFetch(false));
  const histKept = await info('wti');
  expect([histKept.val, histKept.tag, histKept.svg], 'the price keeps flowing and the last good history is still drawn').toEqual(['$88.40', 'DELAYED', true]);
  expect(histKept.title, 'but the tooltip says the history refresh failed, why, and how old the charts are').toMatch(/the last refresh of the 1W–5Y history failed \(no daily data found for CL=F\); the charts show the history read 10 min ago/);
  await page.clock.setSystemTime(new Date('2026-10-07T22:50:00Z'));   // 40 minutes since the last good history
  await page.evaluate(() => econCrudeFetch(false));
  const histGone = await info('wti');
  expect([histGone.val, histGone.tag, histGone.svg, histGone.cap], 'past the keep window the price is still there and the chart is not: no ageing history passing for current').toEqual(['$88.40', 'DELAYED', false, 'no chart']);
  expect(histGone.title, 'and the reason is in the tooltip').toContain('no 1W–5Y chart: no daily data found for CL=F');
  await page.evaluate(() => { window.__oil.dailyDown = false; });
  await page.clock.setSystemTime(new Date('2026-10-07T22:51:00Z'));
  await page.evaluate(() => econCrudeFetch(false));
  const histBack = await info('wti');
  expect([histBack.svg, /history .*failed|no 1W–5Y chart/.test(histBack.title)], 'the feed returns: the chart is back and the tooltip is quiet again').toEqual([true, false]);

  // ── 7e. nothing from desk-econ and both oil quotes expire (Codex, PR #308, fourth round) ────────────────────────────────────────────
  // With desk-econ empty the oil rows can be the only rows in the page. When both quotes later age out, the composed panel drops them so the
  // panel's own empty state speaks ONCE — the in-place repaint must not swap them for two lonely NO DATA rows.
  // (a) WITH desk-econ rows present, expired quotes become two NO DATA rows IN PLACE — the yields' rows are the very same nodes (a whole-panel rebuild
  // would restart every NEW watch, which is why the oil rows repaint alone)
  await page.evaluate(() => { window.__oil.mode = 'fail'; window.__oil.infoDown = false; window.__oil.dailyDown = false; document.querySelector('#econList .econ-row[data-id="ust10y"]').__kept = 7; });
  await page.clock.setSystemTime(new Date('2026-10-07T23:25:00Z'));   // 34 minutes since the last quote
  await page.evaluate(() => econCrudeFetch(false));
  const noData = await page.evaluate(() => ({ kept: (document.querySelector('#econList .econ-row[data-id="ust10y"]') || {}).__kept, tags: ['wti', 'ng'].map((i) => (document.querySelector(`#econList .econ-row[data-id="${i}"] .econ-tag`) || {}).textContent) }));
  expect(noData.tags, 'with the quotes gone the two futures rows say NO DATA beside the yields').toEqual(['NO DATA', 'NO DATA']);
  expect(noData.kept, 'and the yields\' rows were not rebuilt to say so').toBe(7);
  await page.evaluate(() => { window.__oil.mode = 'ok'; });
  await page.clock.setSystemTime(new Date('2026-10-07T23:26:00Z'));
  await page.evaluate(() => econCrudeFetch(false));
  expect((await info('wti')).val, 'the feed returns').toBe('$88.40');
  // (b) NOTHING from desk-econ: the oil rows stand alone, and when both quotes expire the panel's own empty state speaks once
  await page.evaluate(() => { window.__shownBackup = econState.shown; window.__oil.calls.length = 0; });
  await page.clock.setSystemTime(new Date('2026-10-07T23:30:00Z'));
  await page.evaluate(async () => { renderEcon({ rows: [], range: econRange, generatedAt: new Date().toISOString(), refreshInSec: 900, stale: false }); await econCrudeFetch(false); });
  const rowIds = () => page.evaluate(() => [...document.querySelectorAll('#econList .econ-row')].map((li) => li.dataset.id));
  expect(await rowIds(), 'desk-econ has nothing but the futures quotes are real: the two rows stand alone').toEqual(['wti', 'ng']);
  await page.evaluate(() => { window.__oil.mode = 'fail'; });
  await page.clock.setSystemTime(new Date('2026-10-08T00:10:00Z'));   // 40 minutes with no quote at all
  await page.evaluate(() => econCrudeFetch(false));
  expect(await rowIds(), 'both quotes gone and nothing else to show: no lonely NO DATA rows').toEqual([]);
  expect(await page.locator('#econList .econ-empty').count(), 'the panel\'s own empty state speaks once instead').toBe(1);
  await page.evaluate(() => { window.__oil.mode = 'ok'; });
  await page.clock.setSystemTime(new Date('2026-10-08T00:11:00Z'));
  await page.evaluate(() => econCrudeFetch(false));
  expect(await rowIds(), 'the feed returns: the futures rows come back').toEqual(['wti', 'ng']);
  expect(await page.locator('#econList .econ-empty').count(), 'and the empty state goes').toBe(0);
  await page.evaluate(() => { renderEcon(window.__shownBackup); });   // back to the full panel for the sections below

  // ── 7f. a cold load (no baseline stored) just after a turnover asks fresh too (Codex, PR #308, fifth round) ────────────────────────
  // With nothing stored to compare with there is no "the session has ended" to see, but quote-proxy's `info` cache can still hold the OLD session's
  // close for 15 minutes past the turnover — so from 17:00 to 18:15 ET a missing baseline is read fresh; at any other time the ordinary call.
  await page.evaluate(() => { window.__oil.mode = 'ok'; window.__oil.infoDown = false; window.__oil.dailyDown = false; });
  const coldPoll = async (iso) => {
    await page.evaluate(() => { econCrude.m = {}; econCrude.landedAt = 0; window.__oil.calls.length = 0; });
    await page.clock.setSystemTime(new Date(iso));
    await page.evaluate(() => econCrudeFetch(false));
    return page.evaluate(() => window.__oil.calls.filter((c) => c.kind === 'info').map((c) => c.sym + ':' + c.kind + (c.force ? ':force' : '')).sort());
  };
  expect(await coldPoll('2026-10-08T22:05:00Z'), 'a cold load at 18:05 ET (five minutes into the session): info is asked FRESH for both contracts').toEqual(['CL=F:info:force', 'NG=F:info:force']);
  expect(await coldPoll('2026-10-08T20:00:00Z'), 'a cold load at 16:00 ET: the ordinary (cached) call').toEqual(['CL=F:info', 'NG=F:info']);
  await page.evaluate(() => { window.__oil.calls.length = 0; });
  await page.clock.setSystemTime(new Date('2026-10-08T22:06:00Z'));
  await page.evaluate(() => econCrudeFetch(false));   // the cold-start read at 16:00 ET stored a 'trade' baseline; 22:06Z is the NEXT session, so it is read fresh
  expect((await page.evaluate(() => window.__oil.calls.filter((c) => c.kind === 'info').map((c) => c.sym + ':' + c.kind + (c.force ? ':force' : '')).sort())), 'a baseline from the session that has ended is read fresh').toEqual(['CL=F:info:force', 'NG=F:info:force']);
  await page.evaluate(() => { window.__oil.calls.length = 0; });
  await page.clock.setSystemTime(new Date('2026-10-08T22:07:00Z'));
  await page.evaluate(() => econCrudeFetch(false));
  expect((await page.evaluate(() => window.__oil.calls.filter((c) => c.kind === 'info').map((c) => c.sym + ':' + c.kind + (c.force ? ':force' : '')).sort())), 'and once a current baseline is stored, the ordinary call again').toEqual(['CL=F:info', 'NG=F:info']);

  // ── 7g. the oil charts do not depend on desk-econ's span (Codex, PR #308, seventh round) ──────────────────────────────────────────────
  // The oil rows slice the quote feed's own daily history for the span showing. When a span change's desk-econ request fails, the retained payload
  // still belongs to the OLD span, so the yields' charts are withheld ("span unavailable") — the healthy oil charts must not go with them.
  const spanMismatch = await page.evaluate(() => {
    const shown = econState.shown;
    renderEcon({ ...shown, range: econRange === '1w' ? '3m' : '1w' });   // a payload that is NOT for the span showing
    const q = (id) => document.querySelector(`#econList .econ-row[data-id="${id}"]`);
    const out = { oil: ['wti', 'ng'].map((id) => !!q(id).querySelector('.econ-chart svg')), yieldCap: (q('ust10y').querySelector('.econ-cap') || {}).textContent || null, yieldSvg: !!q('ust10y').querySelector('.econ-chart svg') };
    renderEcon(shown);
    return out;
  });
  expect(spanMismatch.oil, 'the futures rows keep their charts when desk-econ\'s payload is for another span').toEqual([true, true]);
  expect([spanMismatch.yieldSvg, spanMismatch.yieldCap], 'while the yields\' charts (which ARE desk-econ\'s) are withheld and say so').toEqual([false, 'span unavailable']);

  // ── 7h. a weekday NYSE holiday (Codex, PR #308, eighth round) ────────────────────────────────────────────────────────────────────
  // CME energy often trades a shortened or reopened session on an NYSE holiday (Thanksgiving evening), and this file carries no CME calendar: it
  // polls at the OPEN cadence all day (see the pure checks) and labels a STOPPED price LAST — never NOT LIVE (a false alarm on a day CME is shut)
  // and never silently "shut" — saying why in the tooltip. A fresh price is DELAYED as ever.
  const states = await page.evaluate(() => [
    econCrudeState({ crude: { ts: Date.parse('2026-10-08T12:00:00Z') } }, Date.parse('2026-10-08T15:00:00Z')),   // an ordinary Thursday, bar 3 h old
    econCrudeState({ crude: { ts: Date.parse('2026-11-26T12:00:00Z') } }, Date.parse('2026-11-26T15:00:00Z')),   // Thanksgiving, bar 3 h old
    econCrudeState({ crude: { ts: Date.parse('2026-11-28T12:00:00Z') } }, Date.parse('2026-11-28T15:00:00Z')),   // the shut Saturday after
    econCrudeState({ crude: { ts: Date.parse('2026-11-26T14:50:00Z') } }, Date.parse('2026-11-26T15:00:00Z')),   // Thanksgiving, a fresh bar
  ]);
  expect(states, 'a stopped quote: NOT LIVE on an ordinary open Thursday, LAST on Thanksgiving and on the shut Saturday; a fresh one on the holiday is DELAYED').toEqual(['notlive', 'last', 'last', 'delayed']);
  await page.evaluate(() => { window.__oil.mode = 'ok'; window.__oil.infoDown = false; window.__oil.dailyDown = false; });
  await page.clock.setSystemTime(new Date('2026-11-26T15:00:00Z'));   // Thanksgiving 10:00 ET
  await page.evaluate(() => { window.__oil.frozenAt = Date.now() - 3 * 3600000; });   // the newest bar is three hours old
  await page.evaluate(() => econCrudeFetch(false));
  const holiday = await info('wti');
  expect([holiday.tag, holiday.nolive, holiday.state], 'on Thanksgiving a stopped price reads LAST, not NOT LIVE').toEqual(['LAST', false, 'last']);
  expect(holiday.title, 'and the tooltip says why a stall cannot be told from a closure').toContain('LAST — an NYSE holiday, when CME\'s own hours differ');
  await page.evaluate(() => { window.__oil.frozenAt = 0; });

  // ── 8. "Refresh now" asks fresh (force) for everything; a hidden tab asks for nothing and asks at once on return
  await page.evaluate(() => { window.__oil.calls.length = 0; });
  await page.evaluate(() => econCrudeFetch(true));
  expect((await kinds()).every((k) => k.endsWith(':force')) && (await kinds()).length === 6, 'a forced refresh asks fresh for intraday, info and daily of both contracts').toBe(true);
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); econVisibility(); });
  expect(await page.evaluate(() => econCrude.timer), 'hidden: no timer').toBe(0);
  // a request already in flight when the tab was hidden lands afterwards: it must not arm a timer on a hidden tab either
  await page.evaluate(async () => { await econCrudeFetch(false); });
  expect(await page.evaluate(() => [econCrude.timer, econCrude.dueAt > 0]), 'a reply landing while hidden re-arms nothing (the return does)').toEqual([0, true]);
  await page.evaluate(() => { window.__oil.calls.length = 0; });
  await page.clock.runFor(120_000);
  expect(await kinds(), 'and nothing is asked while it stays hidden').toEqual([]);
  await page.evaluate(() => { delete document.hidden; econVisibility(); });
  await expect.poll(async () => (await kinds()).length, { message: 'back on screen with a poll due: it asks at once' }).toBeGreaterThan(0);
  // oil is never a yield: not once did the CNBC machinery or the yield rows see it
  expect(await page.evaluate(() => Object.keys(econLive.q)), 'no CNBC quote is ever stored for an oil row').toEqual([]);
});

// ─────────────────────────────────────────────────────────────────────────────
// S88 — One Economy chart, big and interactive (owner 2026-12-24: "expand on these charts and have it be more
// interactive … X out of it to get back to the original dashboard"). Every row with a reading opens; the crosshair reads
// the very points the line is drawn from; a mouse drag zooms and a finger never does; the window's span is its own, so
// ✕ leaves the panel exactly as it was. Live: a span the panel is not showing is asked of desk-econ once, a refusal says
// so and draws nothing, and a row rebuilt behind the window still gets the focus back.
// ─────────────────────────────────────────────────────────────────────────────
test('S88: an Economy chart opens big, reads and zooms, and closing it leaves the dashboard as it was', async ({ page, renderWitness }) => {
  renderWitness();
  // 96 s on the iPhone project beside another WebKit file (60 s beside a Chromium one): 120 s left a fifth to spare.
  test.setTimeout(180_000);
  const errs = [];
  page.on('pageerror', e => { if (!benignPageError(String(e))) errs.push(String(e)); });
  await gotoDemo(page, '#econList .econ-row', 15000);

  const back = page.locator('#econBigBackdrop'), hit = page.locator('.econ-hit'), tip = page.locator('.econ-tip');
  const open = (id) => page.locator(`.econ-row[data-id="${id}"] .econ-open`).click();
  const span = (tf) => page.locator(`#econBigTf button[data-tf="${tf}"]`);
  const panel = () => page.evaluate(() => [econTf, econRange, localStorage.getItem('econ_tf_v1'), document.getElementById('econList').innerHTML]);
  const shown = () => page.evaluate(() => econBigShown().map((p) => p[0]));
  const at = async (f) => { const b = await hit.boundingBox(); return [b.x + b.width * (0.01 + 0.98 * f), b.y + b.height / 2]; };

  // 1. all nine rows offer it, and the mark never sits on a label
  expect(await page.locator('#econList .econ-open').count(), 'every row with a reading opens').toBe(9);
  const before = await panel();

  // 2. the 10Y: the panel's own span, the panel's own numbers, the panel's own points
  await open('ust10y');
  await expect(back).toBeVisible();
  await expect(page.locator('#econBigTitle')).toHaveText('10Y Treasury');
  await expect(span('3m')).toHaveAttribute('aria-pressed', 'true');
  expect(await page.locator('#econBigNow .econ-val').textContent()).toBe(await page.locator('.econ-row[data-id="ust10y"] .econ-val').textContent());
  const pts = await page.evaluate(() => econState.shown.rows.find((r) => r.id === 'ust10y').points);
  expect(await shown(), 'the points are the row\'s own').toEqual(pts.map((p) => p[0]));
  const size = await page.evaluate(() => [document.querySelector('#econBigChart svg').getBoundingClientRect(), document.querySelector('.econ-row[data-id="ust10y"] svg').getBoundingClientRect()].map((r) => r.width * r.height));
  expect(size[0], 'and the chart is many times the row\'s').toBeGreaterThan(size[1] * 4);

  // 3. the crosshair names the reading under it, and its dot is on the line
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const day = (iso) => `${MON[+iso.slice(5, 7) - 1]} ${+iso.slice(8, 10)}, ${iso.slice(0, 4)}`;
  await expect(tip, 'nothing is read before the pointer arrives').toBeHidden();
  const k = Math.round((pts.length - 1) * 0.4);
  await page.mouse.move(...await at(k / (pts.length - 1)));
  await expect(tip).toHaveText(pts[k][1].toFixed(2) + '%' + day(pts[k][0]));
  const off = await page.evaluate((i) => {
    const svg = document.querySelector('#econBigChart svg'), r = svg.getBoundingClientRect(), d = document.querySelector('.econ-dot').getBoundingClientRect();
    const v = svg.querySelector('.econ-line').getAttribute('d').match(/[ML][^ML]+/g)[i].slice(1).split(' ').map(Number);
    return [d.left + d.width / 2 - (r.left + v[0] / 100 * r.width), d.top + d.height / 2 - (r.top + v[1] / 32 * r.height)].map(Math.abs);
  }, k);
  expect(Math.max(...off), 'the dot sits on the drawn point').toBeLessThanOrEqual(1);

  // 4. a mouse drag shows the move across it and zooms to exactly that stretch; Reset brings the span back
  const j = Math.round((pts.length - 1) * 0.8);
  await page.mouse.down();
  await page.mouse.move(...await at(j / (pts.length - 1)), { steps: 5 });
  const move = pts[j][1] - pts[k][1];
  await expect(tip).toHaveText(`${move > 0.004 ? '▲' : move < -0.004 ? '▼' : '='} ${Math.abs(move).toFixed(2)} pts${day(pts[k][0])} – ${day(pts[j][0])}`);
  const kept = await page.evaluate(() => { const h = document.querySelector('.econ-hit'); econBig.sig = 'a poll landed'; econBigSync(); return h.isConnected; });
  expect(kept, 'a poll landing mid-drag does not redraw the chart under it').toBe(true);
  await page.mouse.up();
  expect(await shown(), 'the zoom is the stretch dragged').toEqual(pts.slice(k, j + 1).map((p) => p[0]));
  const stats = await page.locator('#econBigStats').textContent();
  const cut = pts.slice(k, j + 1).map((p) => p[1]);
  expect(stats, 'and the high and low are that stretch\'s').toContain(`High${Math.max(...cut).toFixed(2)}%`);
  expect(stats).toContain(`Low${Math.min(...cut).toFixed(2)}%`);
  await page.locator('#econBigAll').click();
  expect((await shown()).length, 'Reset').toBe(pts.length);
  await expect(hit, 'Reset turned itself off: the focus is on the chart, not lost').toBeFocused();

  // 5. the keyboard reads and zooms; the buttons do too, and stop at the ends
  await page.keyboard.press('Home');
  await expect(hit).toHaveAttribute('aria-valuetext', `${day(pts[0][0])}, ${pts[0][1].toFixed(2)}%`);
  await page.keyboard.press('ArrowRight');
  await expect(hit).toHaveAttribute('aria-valuetext', `${day(pts[1][0])}, ${pts[1][1].toFixed(2)}%`);
  await page.keyboard.press('+');
  expect((await shown()).length, '+ halves it').toBe(Math.round(pts.length / 2));
  await page.keyboard.press('-');
  await expect(page.locator('#econBigOut'), '− brings it all back').toBeDisabled();
  for (let i = 0; i < 12 && await page.locator('#econBigIn').isEnabled(); i++) await page.locator('#econBigIn').click();
  expect((await shown()).length, 'zooming in stops at four readings').toBe(4);

  // 6. a finger reads the chart and never starts a zoom
  await page.locator('#econBigAll').click();
  await hit.evaluate((h) => {
    const b = h.getBoundingClientRect(), send = (t, f) => h.dispatchEvent(new PointerEvent(t, { pointerType: 'touch', pointerId: 7, button: t === 'pointermove' ? -1 : 0, bubbles: true, clientX: b.left + b.width * f, clientY: b.top + 40 }));
    send('pointerdown', 0.2); send('pointermove', 0.7); send('pointerup', 0.7);
  });
  await expect(tip, 'the reading stays up once the finger lifts').toBeVisible();
  expect((await shown()).length, 'and nothing zoomed').toBe(pts.length);

  // 7. every span draws, with axis labels that do not touch; 1D and 1W are the bars, with their Pacific clock
  for (const tf of ['1d', '1w', '1m', '6m', '1y', '5y']) {
    await span(tf).click();
    await expect(page.locator('#econBigChart .econ-line'), `${tf} draws`).toHaveCount(1);
    await hit.focus(); await page.keyboard.press('End');
    await expect(tip).toHaveText(tf === '1d' || tf === '1w' ? /^\d+\.\d{3}%[A-Z][a-z]{2} \d+, \d\d:\d\d PT$/ : /^\d+\.\d{2}%[A-Z][a-z]{2} \d+, \d{4}$/);
    const lab = await page.evaluate(() => [...document.querySelectorAll('#econBigChart .econ-xtick:not(.is-hide)')].map((n) => n.getBoundingClientRect()).map((r) => [r.left, r.right]).sort((a, b) => a[0] - b[0]));
    expect(lab.length, `${tf}: the time axis is labelled`).toBeGreaterThanOrEqual(2);
    for (let i = 1; i < lab.length; i++) expect(lab[i][0] - lab[i - 1][1], `${tf}: labels do not touch`).toBeGreaterThanOrEqual(3);
    const side = await page.evaluate(() => { const p = document.getElementById('econBigPanel'); return p.scrollWidth - p.clientWidth; });
    expect(side, `${tf}: nothing runs off the side`).toBeLessThanOrEqual(0);
  }

  // 8. ✕: the dashboard is as it was — its span, what it remembers, its rows — with the focus back on the chart
  await page.locator('#econBigCloseBtn').click();
  await expect(back).toBeHidden();
  await expect(page.locator('.econ-row[data-id="ust10y"] .econ-open')).toBeFocused();
  const after = await panel();
  expect(after.slice(0, 3), 'the panel\'s span is untouched').toEqual(before.slice(0, 3));
  expect(after[3].replace(/ is-new|<span class="econ-new">NEW<\/span>/g, ''), 'and so are its rows').toBe(before[3].replace(/ is-new|<span class="econ-new">NEW<\/span>/g, ''));

  // 9. a monthly row has no 1-day data: opened from 1D it shows the last real span, with 1D off; a dollar row reads in dollars
  await page.locator('#econTf button[data-tf="1d"]').click();
  await open('cpi');
  await expect(span('1d')).toBeDisabled();
  await expect(span('3m')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#econBigNote')).toHaveText('Shows monthly, 6 latest.');
  await hit.focus(); await page.keyboard.press('End');
  await expect(tip, 'a monthly reading names its month').toHaveText(/^\d+\.\d%[A-Z][a-z]{2} \d{4}$/);
  await page.keyboard.press('Escape');
  await open('ng');
  await expect(span('1d'), 'the span the panel is showing').toHaveAttribute('aria-pressed', 'true');
  await hit.focus(); await page.keyboard.press('End');
  await expect(tip).toHaveText(/^\$\d\.\d{3}/);
  await expect(page.locator('#econBigStats')).toHaveText(/^Change[▲▼=] \$\d+\.\d{3} /);
  await page.keyboard.press('Escape');
  await page.locator('#econTf button[data-tf="3m"]').click();

  // 10. live: the window asks desk-econ only for a span the panel is not showing, once; a refusal is said, never drawn
  await page.evaluate(() => {
    window.__calls = []; window.__fail = false;
    window.deskQuote = () => Promise.reject(new Error('stubbed off in S88'));
    window.econLiveCnbc = () => Promise.resolve(null);
    window.econLiveBars = () => Promise.resolve({ ok: false, why: 'http', detail: 'HTTP 403' });
    window.deskEcon = (range) => {
      window.__calls.push(range);
      return window.__fail ? Promise.reject(new Error('HTTP 502')) : Promise.resolve({ ...buildDemoEcon(range), generatedAt: new Date().toISOString() });
    };
    DESK_DB.url = DESK_DB.url || 'https://example.invalid'; DESK.mode = 'live';
    econState.shown = null; startEcon();
  });
  await expect(page.locator('.econ-row[data-id="ust10y"]')).toHaveCount(1);
  const calls = () => page.evaluate(() => window.__calls.splice(0));
  await calls();
  await open('ust10y');
  await expect(page.locator('#econBigChart .econ-line')).toHaveCount(1);
  expect(await calls(), 'the panel\'s own span is not asked for again').toEqual([]);
  await span('1y').click();
  await expect.poll(async () => (await shown()).length).toBeGreaterThan(80);
  await page.evaluate(() => { econBigSync(); econBigSync(); });
  await span('3m').click(); await span('1y').click();
  expect(await calls(), 'another span is asked for once and kept').toEqual(['1y']);
  await page.evaluate(() => { window.__fail = true; });
  await span('5y').click();
  await expect(page.locator('.econ-big-empty')).toHaveText('This span is unavailable right now. Trying again shortly.');
  await expect(page.locator('#econBigChart svg'), 'no chart stands in for it').toHaveCount(0);
  await page.evaluate(() => { econBigSync(); econBigSync(); });
  expect(await calls(), 'and a refusal is not hammered').toEqual(['5y']);
  await page.evaluate(() => { window.__fail = false; econBig.got['5y'].at = 0; econBigSync(); });
  await expect(page.locator('#econBigChart .econ-line'), 'the next try draws it').toHaveCount(1);
  await span('1d').click();
  await expect(page.locator('.econ-big-empty'), 'CNBC refusing is named').toHaveText('No 1-day chart: HTTP 403.');
  await span('1w').click();
  await expect(page.locator('#econBigNote'), 'a week without bars is the daily closes, and says so').toContainText('Daily closes: the 5-day prices are unavailable (HTTP 403).');
  // a holiday week holds fewer than 6 readings, so the daily line is the 6 latest: that is said AS WELL, never instead (set here, so it holds on any date)
  await page.evaluate(() => { econBigPayload().rows.find((r) => r.id === 'ust10y').pointsNote = 'daily - 6 latest'; econBigSync(); });
  await expect(page.locator('#econBigNote'), 'a holiday week keeps the reason').toHaveText('Daily closes: the 5-day prices are unavailable (HTTP 403). Shows daily, 6 latest.');
  // with no daily readings either there is no chart, and the reason still stands
  await page.evaluate(() => { const r = econBigPayload().rows.find((x) => x.id === 'ust10y'); window.__pts = r.points; r.points = []; econBigSync(); });
  await expect(page.locator('.econ-big-empty')).toHaveText('No 1-week chart: the 5-day prices are unavailable (HTTP 403), and there are no daily readings to show instead.');
  await page.evaluate(() => { econBigPayload().rows.find((r) => r.id === 'ust10y').points = window.__pts; econBigSync(); });

  // 11. 1Y → 5Y → 1Y before anything answers is ONE 1Y request, and a refresh that fails keeps the chart, says so, and is retried in a minute
  await page.evaluate(() => {
    window.__open = [];
    window.deskEcon = (range) => { window.__calls.push(range); return new Promise((ok, no) => window.__open.push({ range, ok: () => ok({ ...buildDemoEcon(range), generatedAt: new Date().toISOString() }), no: () => no(new Error('HTTP 502')) })); };
    econBig.got = {}; window.__calls = [];
    // The window is still on 1W, and with its replies gone the NEXT repaint asks for 1W again. Ask here, so that request is
    // out (and held open) before the count below starts: left to the next repaint, it landed before or after `calls()` by
    // chance, and after it the list read ['1w', '1y', '5y'].
    econBigSync();
  });
  expect(await calls(), 'the span on screen is asked for once its replies are gone').toEqual(['1w']);
  for (const tf of ['1y', '5y', '1y']) await span(tf).click();
  expect(await calls(), 'one request a span, whatever the clicks').toEqual(['1y', '5y']);
  await page.evaluate(() => window.__open.splice(0).forEach((r) => r.ok()));
  const line = page.locator('#econBigChart .econ-line'), note = page.locator('#econBigNote');
  await expect(line).toHaveCount(1);
  await expect(note).toHaveText('');
  const later = (s) => page.evaluate((sec) => { econBig.got['1y'].at -= sec * 1000; econBigSync(); }, s);
  await later(3601 * 24);
  expect(await calls(), 'an aged reply is refreshed').toEqual(['1y']);
  await page.evaluate(() => window.__open.splice(0).forEach((r) => r.no()));
  await expect(note).toHaveText(/^The last refresh failed; these readings were fetched [A-Z][a-z]{2} \d+, \d\d:\d\d PT\.$/);
  await expect(line, 'the last good readings stay').toHaveCount(1);
  await later(30);
  expect(await calls(), 'not before a minute').toEqual([]);
  await later(31);
  expect(await calls(), 'and then again').toEqual(['1y']);
  // closed and opened again: the earlier window's reply is not this one's
  await page.locator('#econBigCloseBtn').click();
  await open('ust10y');
  await span('1y').click();
  expect(await calls()).toEqual(['1y']);
  await page.evaluate(() => window.__open[1].ok());
  await expect(line).toHaveCount(1);
  await page.evaluate(async () => { window.__open[0].no(); await new Promise((r) => setTimeout(r, 50)); econBigSync(); });
  await expect(note, 'a late refusal of an old request changes nothing').toHaveText('');
  await expect(line).toHaveCount(1);
  await page.locator('#econBigCloseBtn').click();

  // 12. the futures: a failed refresh is named while the prices are still usable, and past the keep window the chart goes with the row
  await page.evaluate(() => {
    const now = Date.now(), wk = buildDemoCrudeBars('wti', now, true), pts = buildDemoCrudeBars('wti', now);
    econCrude.landedAt = now;
    econCrude.m.wti = { price: pts[pts.length - 1][1], ts: now, pts, week: wk, fetchedAt: now, why: 'intraday', detail: 'HTTP 502', prevClose: 60, daily: buildDemoEcon('5y').rows.find((r) => r.id === 'wti').points, dailyAt: now, dailyWhy: 'HTTP 504' };
    econCrudeRepaint();
  });
  await open('wti');
  for (const tf of ['1d', '1w']) {
    await span(tf).click();
    await expect(line).toHaveCount(1);
    await expect(note, `${tf}: the failure is named`).toHaveText('The last refresh failed (HTTP 502); these are the last good prices.');
  }
  await span('6m').click();
  await expect(line).toHaveCount(1);
  await expect(note, 'and the history\'s own failure').toContainText('The last refresh of the 1W–5Y history failed (HTTP 504)');
  await page.evaluate(() => { econCrude.m.wti.fetchedAt -= 24 * 3600000; econCrudeRepaint(); });
  for (const tf of ['1d', '1w', '6m']) {
    await span(tf).click();
    await expect(page.locator('.econ-big-empty'), `${tf}: expired prices are not drawn`).toHaveText('No chart: HTTP 502.');
    await expect(line).toHaveCount(0);
  }
  await page.locator('#econBigCloseBtn').click();
  await open('ust10y');

  // the rows are rebuilt while the window is up: the focus still finds the row's new button
  await page.evaluate(() => renderEcon(econState.shown));
  await page.locator('#econBigCloseBtn').click();
  await expect(page.locator('.econ-row[data-id="ust10y"] .econ-open')).toBeFocused();
  await page.evaluate(() => renderEcon(econState.shown));
  await expect(page.locator('.econ-row[data-id="ust10y"] .econ-open'), 'a poll does not take the keyboard\'s place away').toBeFocused();
  expect(errs, 'no page errors').toEqual([]);
});
