// Scenarios for the Economy panel's live yields (the table of all scenarios: docs/testing/scenarios.md).
// Shared fixtures and helpers: lib/desk.js. Scenario numbers never change, whichever file holds them.

import { test, expect, OPTIONAL_FEED, OPTIONAL_FEED_CHARTS, optionalFeedUrl, optionalFeedInText, benignCors, gotoDemo, readEconAxes, checkEconAxes } from './lib/desk.js';

// S56 — The live-yield RULES and POLLER, driven through the 10Y row (owner request 2026-10-01). FRED and Treasury publish a yield once a
// day, so a yield row is a business day old by the afternoon; a CNBC quote is live. It is a CLIENT-side overlay on the row, trusted only
// when the official row is healthy, the print is on a STRICTLY newer New York date (or, while the bond session is open, FRESH and on
// today's date — a fresh quote replaces today's own 3:30 pm Treasury snapshot), within 0.75 points of the official reading and fetched
// in the last 30 minutes — otherwise the row is EXACTLY what the server sent (real data or nothing). And there is NO fallback source
// (owner, same day: "no fallbacks. If CNBC doesn't give me real time, I want to be aware"): while the bond session is open a yield row
// without a fresh quote says NOT LIVE. S57 covers the three-row path end to end; this one pins the rules, the states, the cadence, the
// forced-quote slot, a hidden tab, aging and the date cell. Driven with a stubbed deskEcon and a stubbed CNBC request on Playwright's
// fake clock (a fixed Thursday morning Pacific, so "today" and the bond session are known) — never the network.
test('S56: the live yield rules — a quote stands in for the official reading only when it can be trusted, and a yield that is not live says so', async ({ page, renderWitness }) => {
  renderWitness();
  test.setTimeout(150_000);
  const T0 = '2026-10-01T15:45:00Z';   // Thu 11:45 ET = 08:45 PT: inside the bond cash session
  await page.clock.install({ time: new Date(T0) });
  await gotoDemo(page, '#econList .econ-row', 15000);

  // ── 1. demo: nothing live — the panel never asks, and no row carries a LIVE / LAST / NOT LIVE tag
  expect(await page.evaluate(() => [econLive.gen, Object.keys(econLive.q).length, econState.shown.rows.some((r) => r.live)]),
    'demo never fetches a live quote or draws one').toEqual([0, 0, false]);
  await expect(page.locator('#econList .econ-tag'), 'and no row carries a LIVE/LAST/NOT LIVE tag').toHaveCount(0);

  // test helpers, in the page: a CNBC reply for the 10Y alone (the 2Y and 20Y are then "left out", which is what S57 pins for them)
  await page.evaluate(() => {
    window.__etStamp = (ms) => new Date(ms - 4 * 3600000).toISOString().slice(0, 19) + '.000-0400';   // ET as CNBC writes it (EDT in October)
    window.__pt = (ms) => new Date(ms).toLocaleTimeString('en-GB', { timeZone: 'America/Los_Angeles', hour: '2-digit', minute: '2-digit' });
    window.__cq10 = (o = {}) => {
      const { price = 5.321, change = 0.028, at = Date.now() - 30000 } = o;
      window.__lastAt = at;
      return { FormattedQuoteResult: { FormattedQuote: [{ symbol: 'US10Y', code: 0, last: price + '%', last_time: window.__etStamp(at), change: String(change), change_pct: '+0.5%' }] } };
    };
  });

  // ── 2. force live and stub the feeds; the bond session clock and the liveness states, through the real functions
  await page.evaluate(() => {
    DESK_DB.url = DESK_DB.url || 'https://stub.invalid';
    DESK.mode = 'live';
    localStorage.removeItem('econ_seen_v1'); localStorage.removeItem('econ_pending_v1'); econSeen = {}; econPending = {};
    window.__ccalls = 0;
    window.__cnbcFn = () => window.__cq10();
    window.econLiveCnbc = () => { window.__ccalls++; try { return Promise.resolve(window.__cnbcFn()); } catch { return Promise.resolve(null); } };
    // the futures rows (S63: CL=F, NG=F) legitimately ask the quote feed; the assertion is that NO YIELD is ever asked of it
    window.deskQuote = (sym) => { if (sym !== 'CL=F' && sym !== 'NG=F') window.__yahoo = (window.__yahoo || 0) + 1; return Promise.reject(new Error('Yahoo is not a source of the yields')); };
    window.__official = { value: 5.26, prev: 5.24, delta: 0.02, asOf: '2026-09-29', prevAsOf: '2026-09-28', status: 'ok', source: 'fred', changed: false };
    window.deskEcon = (range) => {
      const p = buildDemoEcon(range);
      const o = window.__official;
      const rows = p.rows.map((r) => {
        if (r.id !== 'ust10y') return r;
        const pts = r.points.filter((x) => x[0] < o.asOf).concat([[o.asOf, o.value]]);
        return { ...r, ...o, points: pts };
      });
      return Promise.resolve({ ...p, rows, range, generatedAt: new Date().toISOString(), refreshInSec: 900, stale: false });
    };
  });
  const session = await page.evaluate(() => Object.fromEntries([
    ['0754 ET', '2026-10-01T11:54:00Z'], ['0755 ET', '2026-10-01T11:55:00Z'], ['1704 ET', '2026-10-01T21:04:00Z'], ['1705 ET', '2026-10-01T21:05:00Z'],
    ['saturday', '2026-10-03T16:00:00Z'], ['thanksgiving', '2026-11-26T15:00:00Z'], ['columbus day', '2026-10-12T15:00:00Z'], ['day after it', '2026-10-13T15:00:00Z'],
  ].map(([k, iso]) => [k, econBondOpen(Date.parse(iso))])));
  expect(session, 'the bond session is 07:55–17:05 ET on a bond-market trading day: not at the weekend, not on an NYSE holiday, not on Columbus Day')
    .toEqual({ '0754 ET': false, '0755 ET': true, '1704 ET': true, '1705 ET': false, saturday: false, thanksgiving: false, 'columbus day': false, 'day after it': true });
  const states = await page.evaluate(() => {
    const now = Date.parse('2026-10-01T15:45:00Z'), closed = Date.parse('2026-10-01T22:00:00Z');
    const row = (o) => ({ id: 'ust10y', ...o });
    const live = (fresh) => ({ symbol: 'US10Y', ts: now, fresh, official: {} });
    econLive.landedAt = 0;
    const never = econLiveState(row({}), now);   // CNBC was never asked: no tag before the first reply, so a page load does not flash NOT LIVE
    econLive.landedAt = now;
    const out = {
      never,
      freshOpen: econLiveState(row({ live: live(true) }), now), staleOpen: econLiveState(row({ live: live(false) }), now), staleClosed: econLiveState(row({ live: live(false) }), closed),
      noneOpen: econLiveState(row({}), now), noneClosed: econLiveState(row({}), closed), nonYield: econLiveState({ id: 'cpi' }, now),
    };
    DESK.mode = 'demo'; out.demo = econLiveState(row({}), now); DESK.mode = 'live';
    econLive.landedAt = 0;
    return out;
  });
  expect(states, 'LIVE for a fresh quote; NOT LIVE for a stale quote or none while the session is open; LAST for a stopped quote and NOTHING for no quote once it is shut; nothing before CNBC was ever asked, for a row that is not a yield, or in demo')
    .toEqual({ never: '', freshOpen: 'live', staleOpen: 'notlive', staleClosed: 'last', noneOpen: 'notlive', noneClosed: '', nonYield: '', demo: '' });

  // ── 3. the trust rules, on fabricated rows through the real econLiveRow
  const rules = await page.evaluate(() => {
    const row = { id: 'ust10y', label: '10Y Treasury', value: 5.26, asOf: '2026-09-29', prev: 5.24, prevAsOf: '2026-09-28', delta: 0.02, status: 'ok',
      source: 'fred', decimals: 2, unit: '%', cadence: 'daily', changed: true, points: [['2026-09-25', 5.17], ['2026-09-28', 5.24], ['2026-09-29', 5.26]] };
    const now = Date.now(), closedAt = Date.parse('2026-10-01T22:00:00Z');
    const q = (o) => ({ price: 5.321, ts: now - 60000, date: '2026-10-01', prevClose: 5.293, prevDate: '2026-09-30', symbol: 'US10Y', fetchedAt: now, ...o });
    const run = (r, o, at = now) => { econLive.q = { ust10y: q(o) }; return econLiveRow(r, at); };
    const same = (r, o, at) => run(r, o, at) === r;   // the SAME object back = no overlay
    const out = run(row, {});
    const res = {
      out, inputIntact: [row.value, row.points.length, row.asOf],
      // today's own official reading (Treasury's 3:30 pm snapshot): a FRESH quote replaces it while the session is open; a stale quote, or any once it is shut, does not
      sameDayFresh: !same({ ...row, asOf: '2026-10-01' }, {}), sameDayStale: same({ ...row, asOf: '2026-10-01' }, { ts: now - 6 * 60000 }),
      sameDayClosed: same({ ...row, asOf: '2026-10-01' }, { ts: closedAt - 60000, fetchedAt: closedAt }, closedAt),
      officialNewer: same({ ...row, asOf: '2026-10-02' }, {}),
      far: same(row, { price: 6.02 }), edge: !same(row, { price: 6.00 }),
      stale: same({ ...row, status: 'stale' }, {}), missing: same({ ...row, status: 'missing', value: null }, {}),
      aged: same(row, { fetchedAt: now - 31 * 60000 }), young: !same(row, { fetchedAt: now - 29 * 60000 }),
      // a slower cadence keeps the print for two of its own intervals (an hourly weekend poll must not flicker the row off at +30 min)
      slowKept: !same(row, { fetchedAt: now - 119 * 60000, keepMs: 2 * 3600 * 1000 }), slowGone: same(row, { fetchedAt: now - 121 * 60000, keepMs: 2 * 3600 * 1000 }),
      noBaseline: run(row, { prevClose: null, prevDate: null }),
      // fresh = the quote's OWN time within 5 minutes of now, inclusive
      fresh: [run(row, { ts: now - 4 * 60000 }).live.fresh, run(row, { ts: now - 300000 }).live.fresh, run(row, { ts: now - 300001 }).live.fresh, run(row, { ts: now - 31 * 60000 }).live.fresh],
      onePoint: run({ ...row, points: [['2026-09-29', 5.26]] }, {}).points.length,
      // a short span that fell back to its N latest readings keeps N, so the caption (and the chart's accessible name) stay true
      noted: (() => { const six = ['09-22', '09-23', '09-24', '09-25', '09-28', '09-29'].map((d, i) => [`2026-${d}`, 5.2 + i / 100]);
        const o = run({ ...row, points: six, pointsNote: 'daily - 6 latest' }, {}); return [o.points.length, o.points[0][0], o.points[o.points.length - 1], o.pointsNote]; })(),
      otherId: (() => { econLive.q = { cpi: q({}), ust10y: q({}) }; const r2 = { ...row, id: 'cpi' }; return econLiveRow(r2, now) === r2; })(),
    };
    econLive.q = { ust10y: q({}) };
    DESK.mode = 'demo';
    res.demo = econLiveRow(row, now) === row;
    DESK.mode = 'live';
    econLive.q = {};
    res.noBaselineText = econDeltaText(res.noBaseline);
    return res;
  });
  expect([rules.out.value, rules.out.delta, rules.out.prev, rules.out.asOf, rules.out.prevAsOf, rules.out.source, rules.out.changed],
    'the print stands in: value, change from the previous close CNBC reports (rounded to the row\'s decimals), dates, source').toEqual([5.321, 0.03, 5.293, '2026-10-01', '2026-09-30', 'live', false]);
  expect(rules.out.points, 'the chart gets the print as its last point').toEqual([['2026-09-25', 5.17], ['2026-09-28', 5.24], ['2026-09-29', 5.26], ['2026-10-01', 5.321]]);
  expect(rules.out.live.official, 'and remembers the official reading it stands in for').toEqual({ asOf: '2026-09-29', value: 5.26, source: 'fred' });
  expect(rules.inputIntact, 'the server row is never mutated').toEqual([5.26, 3, '2026-09-29']);
  expect([rules.sameDayFresh, rules.sameDayStale, rules.sameDayClosed], 'today\'s own official reading is replaced by a FRESH quote while the session is open, and STANDS against a stale one or once the session is shut').toEqual([true, true, true]);
  expect(rules.officialNewer, 'an official reading NEWER than the print is never overwritten').toBe(true);
  expect([rules.far, rules.edge], 'a print more than 0.75 points from the official reading is a misread, 0.74 is a move').toEqual([true, true]);
  expect([rules.stale, rules.missing], 'never alone: a stale or missing official row gets no overlay').toEqual([true, true]);
  expect([rules.aged, rules.young], 'a quote fetched more than 30 minutes ago is dropped, 29 minutes is kept').toEqual([true, true]);
  expect([rules.slowKept, rules.slowGone], 'on the hourly cadence it is kept for two intervals, 119 minutes, and dropped at 121 (Codex, PR #297)').toEqual([true, true]);
  expect(rules.noBaselineText, 'no baseline: the change is an em dash, never "= 0.00"').toBe('—');
  expect(rules.fresh, 'a quote is fresh while its own time is within 5 minutes (inclusive): 4 min and exactly 5 min are, 5 min and a millisecond and 31 minutes are not').toEqual([true, true, false, false]);
  expect(rules.onePoint, 'a chart that had fewer than two real points is not extended into a line').toBe(1);
  expect(rules.noted, 'a "daily - 6 latest" fallback stays SIX readings: the print replaces the oldest, the note stays true (Codex, PR #297)')
    .toEqual([6, '2026-09-23', ['2026-10-01', 5.321], 'daily - 6 latest']);
  expect(rules.otherId, 'only a row with a live symbol is ever live — CPI never is, whatever is stored under its id').toBe(true);
  expect(rules.out.live.symbol, 'and the print names its CNBC symbol').toBe('US10Y');
  expect(rules.demo, 'and demo never overlays').toBe(true);

  // ── 4. the poll cadence: every minute in the bond session, ten around it on a trading day, hourly at weekends and holidays
  const delays = await page.evaluate(() => Object.fromEntries(
    [['open', '2026-10-01T15:45:00Z'], ['0800 ET', '2026-10-01T12:00:00Z'], ['0700 ET', '2026-10-01T11:00:00Z'], ['1514 ET', '2026-10-01T19:14:00Z'],
      ['1515 ET', '2026-10-01T19:15:00Z'], ['1704 ET', '2026-10-01T21:04:00Z'], ['1705 ET', '2026-10-01T21:05:00Z'], ['evening', '2026-10-01T22:00:00Z'],
      ['saturday', '2026-10-03T16:00:00Z'], ['thanksgiving', '2026-11-26T15:00:00Z'],
      ['columbus day', '2026-10-12T15:00:00Z'], ['day after it', '2026-10-13T15:00:00Z'], ['veterans day', '2026-11-11T16:00:00Z'], ['veterans day 2027', '2027-11-11T16:00:00Z'],
    ].map(([k, iso]) => [k, econLiveDelaySec(Date.parse(iso))])));
  expect(delays, 'the cadence follows the New York clock — and the BOND calendar: the NYSE is open on Columbus Day and Veterans Day, the bond market is not (Codex, PR #297); the fast window is the whole session, to 17:05')
    .toEqual({ open: 60, '0800 ET': 60, '0700 ET': 600, '1514 ET': 60, '1515 ET': 60, '1704 ET': 60, '1705 ET': 600, evening: 600, saturday: 3600, thanksgiving: 3600,
      'columbus day': 3600, 'day after it': 60, 'veterans day': 3600, 'veterans day 2027': 3600 });

  // ── 5. the real poller end to end: a good quote draws the 10Y live; the 2Y and 20Y (CNBC left them out) say NOT LIVE; the monthly rows are untouched
  const row10 = () => page.evaluate(() => {
    const li = document.querySelector('#econList .econ-row[data-id="ust10y"]');
    const q = (s) => li.querySelector(s);
    const box = (e) => { const b = e.getBoundingClientRect(); return { l: b.left, r: b.right }; };
    return {
      val: q('.econ-val').textContent, delta: q('.econ-delta').textContent, date: q('.econ-date').textContent, tag: q('.econ-tag') ? q('.econ-tag').textContent : null,
      isNew: !!q('.econ-new'), src: q('.econ-src') ? q('.econ-src').textContent : null, title: li.title, cap: q('.econ-chart').dataset.span || '', aria: q('.econ-chart svg') ? q('.econ-chart svg').getAttribute('aria-label') : null,
      live: li.dataset.live || null, info: box(q('.econ-info')), chart: q('.econ-chart svg') ? box(q('.econ-chart svg')) : null,
      clip: { src: q('.econ-src') ? q('.econ-src').scrollWidth > q('.econ-src').clientWidth + 1 : null, label: q('.econ-label').scrollWidth > q('.econ-label').clientWidth + 1, date: q('.econ-date').scrollWidth > q('.econ-date').clientWidth + 1, sub: q('.econ-sub').scrollWidth > q('.econ-sub').clientWidth + 1 },
    };
  });
  const others = () => page.evaluate(() => [...document.querySelectorAll('#econList .econ-row')].filter((li) => li.dataset.id !== 'ust10y' && !Object.hasOwn(ECON_CRUDE, li.dataset.id))
    .map((li) => [li.dataset.id, li.querySelector('.econ-val').textContent, li.querySelector('.econ-date').textContent, li.querySelector('.econ-tag') ? li.querySelector('.econ-tag').textContent : null, li.title, li.querySelector('.econ-src') ? li.querySelector('.econ-src').textContent : null]));
  const calls = () => page.evaluate(() => window.__ccalls);
  const ptOfLast = () => page.evaluate(() => window.__pt(window.__lastAt));
  await page.evaluate(() => { window.__official.changed = true; startEcon(); });
  await expect(page.locator('#econList .econ-row[data-id="ust10y"][data-live="1"]'), 'the 10Y row is drawn live').toHaveCount(1);
  let r10 = await row10();
  expect([r10.val, r10.delta, r10.tag], 'the live print, its change from the previous close CNBC reports, and the LIVE tag').toEqual(['5.32%', '▲ 0.03', 'LIVE']);
  expect(await page.evaluate(() => { const n = document.querySelector('#econList .econ-row[data-id="ust10y"] .econ-delta-n'), e = document.createElement('i'); e.style.color = 'var(--color-gain)'; document.body.appendChild(e); const g = getComputedStyle(e).color; e.remove(); return [n.className, getComputedStyle(n).color === g]; }), 'a live ▲ change: its digits are green').toEqual(['econ-delta-n up', true]);
  expect(r10.date, 'the date cell is the Pacific CLOCK of the quote, not a date').toBe(await ptOfLast());
  expect(r10.isNew, 'a live row never carries a NEW chip, although the server said `changed`').toBe(false);
  expect(await page.evaluate(() => econSeen.ust10y), 'the official reading it stands in for is recorded as seen').toBe('2026-09-29|5.26');
  expect(await page.evaluate(() => econState.shown.rows.find((r) => r.id === 'ust10y').value), 'the server row is untouched underneath').toBe(5.26);
  expect(r10.cap, 'the chart now runs to today').toMatch(/– Oct 1$/);
  const serverPoints = await page.evaluate(() => econState.shown.rows.find((r) => r.id === 'ust10y').points.length);
  expect(r10.aria, 'and has one reading more than the server sent').toContain(`${serverPoints + 1} readings`);
  expect(r10.title, 'the tooltip names the quote, its time and the official reading it stands in for').toMatch(/as of 2026-10-01 \d\d:\d\d PDT \(time of the last quote\)/);
  expect(r10.title).toMatch(/source CNBC US10Y live quote, may be delayed/);
  expect(r10.title).toMatch(/latest official reading 5\.26% on Sep 29 \(FRED\)/);
  expect(r10.title, 'and is not labelled as FRED\'s own reading').not.toMatch(/source FRED/);
  expect(r10.title, 'and a live row has no NOT LIVE note').not.toMatch(/NOT LIVE/);
  expect(r10.src, 'the 10Y row names CNBC and the symbol on its own source line while the print stands in').toBe('Source: CNBC US10Y');
  expect(r10.clip, 'nothing in the left block is clipped (a clipped time is a wrong time)').toEqual({ src: false, label: false, date: false, sub: false });
  expect(r10.chart.l, 'the chart still starts to the right of the value block').toBeGreaterThanOrEqual(r10.info.r - 0.5);
  const oth = await others();
  expect(oth.map((o) => [o[0], o[3]]), 'the 2Y and 20Y — which CNBC did not deliver — say NOT LIVE; the four monthly rows carry no tag')
    .toEqual([['ust2y', 'NOT LIVE'], ['ust20y', 'NOT LIVE'], ['unrate', null], ['cpi', null], ['pce', null], ['corepce', null]]);
  expect(oth.filter((o) => /CNBC.*live quote/i.test(o[4])), 'and none of them names a live quote as its source').toEqual([]);
  expect(oth.slice(0, 2).map((o) => o[4].includes('NOT LIVE — CNBC sent no usable real-time quote for this row; this is the latest official reading')), 'and their tooltips say why: CNBC answered, but not for them').toEqual([true, true]);
  expect(oth.map((o) => [o[0], o[5]]), 'the other six rows keep naming FRED (their official source), not the live quote')
    .toEqual(['ust2y', 'ust20y', 'unrate', 'cpi', 'pce', 'corepce'].map((id) => [id, 'Source: FRED']));
  expect(await page.locator('.econ-foot').count(), 'no footer: the source is per row').toBe(0);
  expect(await calls(), 'one CNBC request carried the poll').toBe(1);
  expect(await page.evaluate(() => window.__yahoo || 0), 'and Yahoo was never asked: it is not a source').toBe(0);
  expect(await page.evaluate(() => {
    const bad = ['--color-gain', '--color-loss', '--color-gain-dim', '--color-loss-dim', '--color-danger', '--color-status-live'].map((t) => { const e = document.createElement('i'); e.style.color = `var(${t})`; document.body.appendChild(e); const v = getComputedStyle(e).color; e.remove(); return v; });
    return [...document.querySelectorAll('#econList .econ-row[data-id="ust10y"] *, #econList .econ-row[data-id="ust2y"] *')].filter((n) => !n.matches('.econ-delta-n.up, .econ-delta-n.down') && (bad.includes(getComputedStyle(n).color) || bad.includes(getComputedStyle(n).borderTopColor) || bad.includes(getComputedStyle(n).backgroundColor))).map((n) => n.className);
  }), 'the LIVE tag and the NOT LIVE chip are neutral ink (only the change digits are ever green or red)').toEqual([]);

  // 5a. the worst case for width: an unseen official reading (NEW) on a row that is also NOT LIVE — date + NOT LIVE + NEW are wider than the 104px block, so the
  //     flex line WRAPS rather than hang into the chart column. What must hold in ANY font state (CI's web fonts swap in late, and its fallback sans is wider than
  //     this sandbox's — the first, stricter version of this check, "NOT LIVE shares the date's line", failed there on mobile-chrome): both chips show, NOT LIVE is
  //     never placed after NEW, every chip stays inside the value block, and nothing overflows it sideways
  await page.evaluate(() => { delete econSeen.ust2y; econPending.ust2y = 'x'; econLiveRepaint(); });
  await page.evaluate(() => document.fonts.ready);
  const both = await page.evaluate(() => {
    const li = document.querySelector('#econList .econ-row[data-id="ust2y"]');
    const r = (s) => li.querySelector(s).getBoundingClientRect(), info = r('.econ-info');
    const sub = li.querySelector('.econ-sub');
    return { chips: [!!li.querySelector('.econ-nolive'), !!li.querySelector('.econ-new')], notAfterNew: r('.econ-nolive').top <= r('.econ-new').top + 0.5,
      inside: ['.econ-date', '.econ-nolive', '.econ-new'].map((s) => r(s).right <= info.right + 0.5 && r(s).left >= info.left - 0.5), subOverflow: sub.scrollWidth > sub.clientWidth + 1 };
  });
  expect(both, 'NEW and NOT LIVE together: both show, NOT LIVE is never after NEW, every chip stays inside the value block and nothing overflows it').toEqual({ chips: [true, true], notAfterNew: true, inside: [true, true, true], subOverflow: false });
  await page.evaluate(() => { delete econPending.ust2y; econSeen.ust2y = econSig(econState.shown.rows.find((r) => r.id === 'ust2y')); econLiveRepaint(); });

  // 5b. a FULL render (a server poll, a span change, another tab's storage event) draws the live print without waiting for a quote,
  //     and records the official reading as seen whichever of the two arrived first — the repaint path is not the only one
  await page.evaluate(() => { econSeen = {}; econPending = { ust10y: '2026-09-29|5.26' }; renderEcon(econState.shown); });
  r10 = await row10();
  expect([r10.val, r10.tag, r10.isNew], 'a full render keeps the live print (and no NEW chip)').toEqual(['5.32%', 'LIVE', false]);
  expect(await page.evaluate(() => [econSeen.ust10y, Object.hasOwn(econPending, 'ust10y')]), 'the official reading is recorded as seen and its pending mark cleared').toEqual(['2026-09-29|5.26', false]);

  // ── 6. the cadence on the clock: a minute while the session runs; "Refresh now" asks at once
  const left = await page.evaluate(() => econLive.dueAt - Date.now());
  expect(left, 'the next quote is a minute away').toBeGreaterThan(57_000);
  expect(left).toBeLessThanOrEqual(60_000);
  let n = await calls();
  await page.clock.runFor(58_000);
  expect(await calls(), '58s in: not asked again').toBe(n);
  await page.clock.runFor(3_000);
  await expect.poll(calls, 'a minute in: asked again').toBe(n + 1);
  n = await calls();
  await page.evaluate(() => econLiveFetch(true));
  expect(await calls(), 'a forced refresh asks at once, with exactly one request').toBe(n + 1);
  // ...and the masthead's own "Refresh now" reaches it: its Promise.all holds the quote beside the feeds and desk-econ
  n = await calls();
  await page.evaluate(() => {
    window.feedPollTick = async () => {}; window.scheduleFeedPoll = () => {}; window.scheduleMarketPoll = () => {};
    return refreshNowClicked();
  });
  expect(await calls(), '"Refresh now" asks CNBC exactly once').toBe(n + 1);

  // a ticker tick with nothing a viewer could see change leaves the live row alone (its tooltip survives a hover)
  await page.evaluate(() => { window.__node = document.querySelector('#econList .econ-row[data-id="ust10y"]'); });
  await page.clock.runFor(31_000);
  expect(await page.evaluate(() => document.querySelector('#econList .econ-row[data-id="ust10y"]') === window.__node), 'the 30s ticker does not rebuild an unchanged live row').toBe(true);

  // ── 6b. a FORCED quote owns the slot until it lands (Codex, PR #297): a poll timer coming due meanwhile — or an unforced call —
  //        would take the newer generation and get the forced reply thrown away
  await page.evaluate(() => { window.__cnbcFn = () => new Promise((res) => { window.__release = () => res(window.__cq10()); }); econLiveArm(10); });
  n = await calls();
  const fetchedBefore = await page.evaluate(() => econLive.q.ust10y.fetchedAt);
  await page.evaluate(() => { window.__forcedQ = econLiveFetch(true); });
  expect(await calls(), 'the forced quote is in flight').toBe(n + 1);
  expect(await page.evaluate(() => [econLive.timer, econLive.dueAt]), 'and the poll timer armed before it is cancelled').toEqual([0, 0]);
  await page.clock.runFor(15_000);                                // past the 10s timer
  expect(await calls(), 'past the moment that timer was due: no second request').toBe(n + 1);
  await page.evaluate(() => econLiveFetch(false));
  expect(await calls(), 'an unforced call meanwhile (boot, a tab returning) waits too').toBe(n + 1);
  await page.evaluate(() => { window.__release(); return window.__forcedQ; });
  expect(await page.evaluate((t) => econLive.q.ust10y.fetchedAt > t, fetchedBefore), 'the forced reply LANDED (it was not discarded by a newer generation)').toBe(true);
  const rearm = await page.evaluate(() => [econLive.forcing, econLive.dueAt - Date.now()]);
  expect(rearm[0], 'the slot is released').toBe(false);
  expect(rearm[1], 'and the poll re-armed a minute out').toBeGreaterThan(58_000);
  expect(rearm[1]).toBeLessThanOrEqual(60_000);
  // a request that fails (the real econLiveCnbc answers null for a 403, a blocked call, a hang past 8 s, a non-JSON body) is a failed poll: retried in a minute
  await page.evaluate(() => { window.__cnbcFn = () => null; return econLiveFetch(false); });
  const failed = await page.evaluate(() => [econLive.forcing, econLive.answered, Math.round((econLive.dueAt - Date.now()) / 1000)]);
  expect(failed[0], 'a failed request leaves no forced slot held').toBe(false);
  expect(failed[1], 'and is recorded as "CNBC did not answer"').toBe(false);
  expect(failed[2], 'and is retried a minute out').toBeGreaterThanOrEqual(59);
  expect(failed[2]).toBeLessThanOrEqual(60);
  await page.evaluate(() => { window.__cnbcFn = () => window.__cq10(); return econLiveFetch(false); });
  expect(await page.evaluate(() => econLive.answered), 'and a good reply is recorded as answered').toBe(true);

  // ── 7. a hidden tab asks for nothing, and asks at once on return if a quote came due meanwhile
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); econVisibility(); });
  expect(await page.evaluate(() => econLive.timer), 'hidden: no timer').toBe(0);
  n = await calls();
  await page.clock.runFor(300_000);
  expect(await calls(), 'five hidden minutes: no quote asked for').toBe(n);
  await page.evaluate(() => { delete document.hidden; econVisibility(); });
  await expect.poll(calls, 'visible again with a quote overdue: asked at once').toBe(n + 1);

  // ── 8. CNBC keeps answering but its quote has STOPPED (a frozen stamp): the print stays on the row, flagged NOT LIVE with its age — an answer is not real time
  await page.evaluate(() => { const at = Date.now() - 30000; window.__frozen = at; window.__cnbcFn = () => window.__cq10({ at: window.__frozen }); return econLiveFetch(false); });
  r10 = await row10();
  expect([r10.val, r10.tag], 'a quote 30 seconds old is LIVE').toEqual(['5.32%', 'LIVE']);
  await page.clock.runFor(6 * 60_000);
  r10 = await row10();
  expect([r10.val, r10.date, r10.tag, r10.live], 'six minutes on with the same stamp: same print, same clock, NOT LIVE (the session is open)').toEqual(['5.32%', await page.evaluate(() => window.__pt(window.__frozen)), 'NOT LIVE', '1']);
  expect(r10.title, 'the tooltip names the age').toMatch(/NOT LIVE — CNBC's last quote for this row is [67] min old, so it is not real time/);
  expect(r10.clip, 'the solid chip fits beside the date: nothing clipped').toEqual({ src: false, label: false, date: false, sub: false });
  // ...and the bell: the 30s ticker alone flips NOT LIVE to LAST when the session closes (17:05 ET), with no quote fetched
  await page.evaluate(() => { econLive.q.ust10y.fetchedAt = Date.now(); });
  await page.clock.setSystemTime(new Date('2026-10-01T21:04:00Z'));   // 17:04 ET: still open
  await page.evaluate(() => { econLive.q.ust10y.fetchedAt = Date.now(); econLiveRepaint(); });
  expect((await row10()).tag, '17:04 ET with a quote hours old: NOT LIVE').toBe('NOT LIVE');
  await page.clock.setSystemTime(new Date('2026-10-01T21:06:00Z'));   // 17:06 ET: shut
  await page.evaluate(() => { econLive.q.ust10y.fetchedAt = Date.now(); });
  await page.clock.runFor(31_000);
  expect((await row10()).tag, 'two minutes later, the ticker alone: the session has closed, the stopped quote is the last print — LAST').toBe('LAST');
  await page.clock.setSystemTime(new Date('2026-10-01T16:30:00Z'));   // back to 12:30 ET

  // ── 9. a failing CNBC keeps the last good print for 30 minutes from its last SUCCESS — flagged NOT LIVE once it is not recent — then the row is the official one, still flagged
  await page.evaluate(() => { econLive.q = {}; window.__cnbcFn = () => window.__cq10(); return econLiveFetch(false); });
  expect((await row10()).tag, 'a fresh quote: LIVE').toBe('LIVE');
  await page.evaluate(() => { window.__cnbcFn = () => null; });
  await page.clock.runFor(25 * 60_000);
  r10 = await row10();
  expect([r10.val, r10.tag], 'after 25 minutes of failures the last good print is still the row — flagged NOT LIVE, never presented as live').toEqual(['5.32%', 'NOT LIVE']);
  await page.clock.runFor(6 * 60_000);
  r10 = await row10();
  expect([r10.val, r10.delta, r10.date, r10.tag, r10.live], 'past 30 minutes with no success: the official reading, nothing live — and it says NOT LIVE').toEqual(['5.26%', '▲ 0.02', 'Sep 29', 'NOT LIVE', null]);
  expect(r10.title, 'its tooltip is FRED\'s again and says CNBC did not answer').toMatch(/source FRED/);
  expect(r10.title).toMatch(/NOT LIVE — CNBC did not answer \(blocked, offline or refused\), so there is no real-time yield; this is the latest official reading/);
  expect(r10.src, 'and so is its source line: the live quote no longer stands in').toBe('Source: FRED');
  expect(r10.isNew, 'with no NEW chip: the reading was recorded as seen while the live print stood in for it').toBe(false);
  // ...and recovers on the next quote
  await page.evaluate(() => { window.__cnbcFn = () => window.__cq10(); });
  await page.clock.runFor(61_000);
  await expect.poll(async () => (await row10()).tag, 'a good quote brings the live print back').toBe('LIVE');

  // ── 10. today's own official reading (Treasury's 3:30 pm snapshot has posted): a FRESH quote still stands in while the session is open;
  //        a quote that has stopped leaves the official number — flagged NOT LIVE
  await page.evaluate(() => { window.__official = { ...window.__official, value: 5.30, prev: 5.26, delta: 0.04, asOf: '2026-10-01', prevAsOf: '2026-09-29' }; return refreshEcon(false); });
  r10 = await row10();
  expect([r10.val, r10.tag, r10.live], 'the official reading is today\'s, the quote is fresh: the live print stays').toEqual(['5.32%', 'LIVE', '1']);
  expect(r10.title).toMatch(/latest official reading 5\.30% on Oct 1 \(FRED\)/);
  await page.evaluate(() => { window.__cnbcFn = () => window.__cq10({ at: Date.now() - 10 * 60000 }); econLive.q = {}; return Promise.all([refreshEcon(false), econLiveFetch(false)]); });
  r10 = await row10();
  expect([r10.val, r10.date, r10.tag, r10.live, r10.title.includes('source FRED')], 'the quote stopped 10 minutes ago: the OFFICIAL number stands, with its date — and NOT LIVE').toEqual(['5.30%', 'Oct 1', 'NOT LIVE', null, true]);

  // ── 11. a misread never reaches the row: a print far from the official reading, and a x10 scale fault — both leave the official row, flagged NOT LIVE
  await page.evaluate(() => { window.__official = { ...window.__official, value: 5.26, prev: 5.24, delta: 0.02, asOf: '2026-09-29', prevAsOf: '2026-09-28' }; econLive.q = {}; });
  for (const [what, price] of [['a print 1.24 points from the official reading', 6.5], ['a x10 scale fault', 52.9]]) {
    await page.evaluate((p) => { window.__cnbcFn = () => window.__cq10({ price: p, change: 0.02 }); econLive.q = {}; return Promise.all([refreshEcon(false), econLiveFetch(false)]); }, price);
    r10 = await row10();
    expect([r10.val, r10.tag, r10.live], `${what}: the row is the official one — and says NOT LIVE`).toEqual(['5.26%', 'NOT LIVE', null]);
  }

  // ── 12. an old quote, the session shut (Saturday): the date cell is the DATE, tagged LAST
  await page.evaluate(() => { window.__cnbcFn = () => window.__cq10({ at: Date.parse('2026-10-02T21:00:00Z') }); econLive.q = {}; });
  await page.clock.setSystemTime(new Date('2026-10-03T16:00:00Z'));
  await page.evaluate(() => Promise.all([refreshEcon(false), econLiveFetch(false)]));
  r10 = await row10();
  expect([r10.val, r10.date, r10.tag], 'Saturday: Friday\'s last quote is a DATE (Oct 2), not a clock, and says LAST — not NOT LIVE: nothing is trading').toEqual(['5.32%', 'Oct 2', 'LAST']);

  // ── 13. the date cell is re-read by the 30s ticker across Pacific midnight, not only when the row is rebuilt (Codex, PR #297)
  await page.clock.setSystemTime(new Date('2026-10-03T06:50:00Z'));   // Fri 23:50 PT
  await page.evaluate(() => { window.__cnbcFn = () => window.__cq10({ at: Date.parse('2026-10-02T18:55:00Z') }); econLive.q = {}; return Promise.all([refreshEcon(false), econLiveFetch(false)]); });
  r10 = await row10();
  expect([r10.val, r10.date, r10.tag], 'a quote from today (Pacific) shows its CLOCK').toEqual(['5.32%', '11:55', 'LAST']);
  await page.clock.setSystemTime(new Date('2026-10-03T07:10:00Z'));   // twenty minutes on, past Pacific midnight
  await page.clock.runFor(31_000);                                      // the 30s ticker alone — no quote, no poll lands
  r10 = await row10();
  expect([r10.val, r10.date], '...and a DATE once the Pacific day has rolled over').toEqual(['5.32%', 'Oct 2']);
  // the weekend poll is hourly, so a print fetched at 06:50Z must still stand 55 minutes later — not flicker to the official row at +30 min
  expect(await page.evaluate(() => econLive.q.ust10y.keepMs), 'a weekend fetch is kept for two hourly intervals').toBe(7_200_000);
  await page.clock.setSystemTime(new Date('2026-10-03T07:45:00Z'));
  await page.clock.runFor(31_000);
  r10 = await row10();
  expect([r10.val, r10.date, r10.tag], '55 minutes after an hourly weekend fetch the last print is still the row').toEqual(['5.32%', 'Oct 2', 'LAST']);
});

// ── S57 ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// The live 2Y, 10Y and 20Y from CNBC's quote service (owner request 2026-10-01: "Can this be built into the dashboard?"). FRED and
// Treasury publish a yield once a day; CNBC's restQuote answers a page on THIS site with CORS (measured from the owner's browser,
// 11:49 ET: 2Y 4.787, 10Y 5.253) though it refuses every server (Supabase and the build sandbox both get 403). So the dashboard makes
// ONE request from the visitor's browser for all three rows, each row trusted on its own. There is NO fallback source (owner, same day:
// "no fallbacks. If CNBC doesn't give me real time, I want to be aware"): when the bond session is open and a row has no fresh CNBC
// quote it says NOT LIVE — a solid chip, with the reason in its tooltip — and keeps showing its official reading under its own date and
// source; after the bell a stopped quote is LAST and nothing is flagged. An unofficial endpoint: it can change or be blocked at any time.
// Driven with stubs on Playwright's fake clock (Thu 08:50:30 PT, inside the bond session) — never the network.
test('S57: the live yields from CNBC — one browser request for all three, each row trusted on its own, NOT LIVE when CNBC is not real time', async ({ page, renderWitness }) => {
  renderWitness();
  test.setTimeout(180_000);
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await page.clock.install({ time: new Date('2026-10-01T15:50:30Z') });
  await gotoDemo(page, '#econList .econ-row', 15000);

  // a CNBC reply as it really arrives: strings with a trailing %, the time with its UTC offset and NO colon, `change` in points, and
  // a `change_pct` that is not to be trusted (it read +0.19% beside a -0.10 change on the 2Y)
  await page.evaluate(() => {
    const base = { symbolType: 'symbol', code: 0, changetype: 'DOWN', type: 'BOND', subType: 'Government Bond', exchange: 'Tradeweb', source: 'Exchange', provider: 'CNBC Quote' };
    window.__cq = (over = {}) => ({ FormattedQuoteResult: { FormattedQuote: [
      { ...base, symbol: 'US2Y', name: 'U.S. 2 Year Treasury', last: '4.787%', last_timedate: '11:49 AM EDT', last_time: '2026-10-01T11:49:47.000-0400', open: '4.891%', high: '4.925%', low: '4.783%', change: '-0.10', change_pct: '+0.1914%', ...over.US2Y },
      { ...base, symbol: 'US10Y', name: 'U.S. 10 Year Treasury', last: '5.253%', last_timedate: '11:49 AM EDT', last_time: '2026-10-01T11:49:41.000-0400', open: '5.289%', high: '5.344%', low: '5.245%', change: '-0.04', change_pct: '-0.7557%', ...over.US10Y },
      { ...base, symbol: 'US20Y', name: 'U.S. 20 Year Treasury', last: '5.612%', last_timedate: '11:49 AM EDT', last_time: '2026-10-01T11:49:40.000-0400', open: '5.670%', high: '5.690%', low: '5.600%', change: '-0.07', change_pct: '-1.2%', ...over.US20Y },
    ].filter((q) => !(over.drop || []).includes(q.symbol)) } });
  });

  // ── 1. parsing a CNBC reply into prints and baselines
  const parsed = await page.evaluate(() => {
    const now = Date.parse('2026-10-01T15:50:30Z');
    const P = (b) => econLiveParseCnbc(b, now);
    const one = (q) => P({ FormattedQuoteResult: { FormattedQuote: [{ symbol: 'US2Y', code: 0, last: '4.787%', last_time: '2026-10-01T11:49:47.000-0400', change: '-0.10', ...q }] } });
    const n = (o) => Object.keys(o).length;
    const good = P(window.__cq());
    return {
      good, ids: Object.keys(good).sort(),
      single: P({ FormattedQuoteResult: { FormattedQuote: { symbol: 'US10Y', code: 0, last: '5.253', last_time: '2026-10-01T11:49:41.000-0400' } } }),
      nothing: [P(null), P({}), P({ FormattedQuoteResult: {} }), P({ FormattedQuoteResult: { FormattedQuote: [] } }), P('x'), P([])].map(n),
      unknownSymbol: n(P({ FormattedQuoteResult: { FormattedQuote: [{ symbol: 'US30Y', code: 0, last: '5.7%', last_time: '2026-10-01T11:49:47.000-0400' }] } })),
      badCode: n(one({ code: 1 })), noCode: n(one({ code: undefined })), junkLast: n(one({ last: 'N/A' })), scale: n(one({ last: '47.87%' })),
      future: n(one({ last_time: '2026-10-01T12:30:00.000-0400' })), noTime: n(one({ last_time: undefined })), junkTime: n(one({ last_time: 'yesterday' })),
      noChange: one({ change: undefined }).ust2y.prevClose, absurd: one({ change: '9.9' }).ust2y.prevClose, junkChange: one({ change: 'n/a' }).ust2y.prevClose,
      colonOffset: one({ last_time: '2026-10-01T11:49:47-04:00' }).ust2y.ts,
      // Date.parse repairs these instead of refusing them (Feb 30 reads as Mar 2, 24:00 as the next day) — a quote is a number or nothing (Codex, PR #300)
      impossible: [n(one({ last_time: '2026-02-30T11:49:47.000-0400' })), n(one({ last_time: '2026-02-29T11:49:47.000-0400' })), n(one({ last_time: '2026-04-31T11:49:47.000-0400' })),
        n(one({ last_time: '2026-10-01T24:00:00.000-0400' })), n(one({ last_time: '2026-09-31T11:49:47-04:00' })), n(one({ last_time: '2026-10-01T11:49:47.000-1500' }))],
      leapDay: n(one({ last_time: '2024-02-29T11:49:47.000-0400' })),   // a REAL leap day is still read
    };
  });
  expect(parsed.ids, 'all three yields are read from one reply').toEqual(['ust10y', 'ust20y', 'ust2y']);
  const g = parsed.good;
  expect([g.ust2y.price, g.ust10y.price, g.ust20y.price], 'the print is `last`, its trailing % stripped').toEqual([4.787, 5.253, 5.612]);
  expect([g.ust2y.prevClose, g.ust10y.prevClose, g.ust20y.prevClose], 'the previous close is last minus `change` (points) — change_pct is never used').toEqual([4.887, 5.293, 5.682]);
  expect(g.ust2y.ts, 'the time is read with its UTC offset although it has no colon (-0400), as the standard form').toBe(Date.parse('2026-10-01T15:49:47Z'));
  expect(parsed.colonOffset, 'and the colon form reads the same instant').toBe(g.ust2y.ts);
  expect([g.ust2y.date, g.ust2y.symbol, g.ust2y.prevDate], 'the session is the NEW YORK date; it names its symbol; CNBC gives no baseline date').toEqual(['2026-10-01', 'US2Y', null]);
  expect([parsed.single.ust10y.price, parsed.single.ust10y.prevClose], 'a single quote object (not an array) is read; no `change` means an unknown baseline (null, never 0)').toEqual([5.253, null]);
  expect(parsed.nothing, 'null, {}, no result, an empty list, a string and an array are all nothing').toEqual([0, 0, 0, 0, 0, 0]);
  expect([parsed.unknownSymbol, parsed.badCode, parsed.junkLast, parsed.scale, parsed.future, parsed.noTime, parsed.junkTime],
    'an unlisted symbol, an error code, N/A, a x10 scale fault, a quote from the future, and a missing or junk time are all refused').toEqual([0, 0, 0, 0, 0, 0, 0]);
  expect(parsed.impossible, 'a calendar-impossible time (Feb 30, Feb 29 in a common year, Apr 31, 24:00, Sep 31, a -15:00 offset) is refused, not repaired onto another day').toEqual([0, 0, 0, 0, 0, 0]);
  expect(parsed.leapDay, 'while a real leap day is still read').toBe(1);
  expect(parsed.noCode, 'a quote with no code field at all is still read').toBe(1);
  expect([parsed.noChange, parsed.absurd, parsed.junkChange], 'a missing, absurd (9.9 points) or junk change leaves the baseline unknown, never a guess').toEqual([null, null, null]);

  // ── 2. each row is trusted on its own, through the real econLiveRow
  const rules = await page.evaluate(() => {
    DESK.mode = 'live';   // econLiveRow never overlays in demo
    const now = Date.now();
    const q = econLiveParseCnbc(window.__cq(), now);
    const mk = (id, label, value, prev) => ({ id, label, value, prev, delta: Number((value - prev).toFixed(2)), asOf: '2026-09-30', prevAsOf: '2026-09-29', status: 'ok',
      source: 'treasury', decimals: 2, unit: '%', cadence: 'daily', changed: false, points: [['2026-09-26', prev - 0.05], ['2026-09-29', prev], ['2026-09-30', value]] });
    const rows = { ust2y: mk('ust2y', '2Y Treasury', 4.88, 4.89), ust10y: mk('ust10y', '10Y Treasury', 5.29, 5.26), ust20y: mk('ust20y', '20Y Treasury', 5.68, 5.64) };
    const load = (qq) => { econLive.q = Object.fromEntries(Object.entries(qq).map(([id, v]) => [id, { ...v, fetchedAt: now }])); };
    load(q);
    const drawn = Object.fromEntries(Object.entries(rows).map(([id, r]) => { const o = econLiveRow(r, now); return [id, { same: o === r, value: o.value, delta: o.delta, prev: o.prev, asOf: o.asOf, source: o.source,
      live: o.live && { symbol: o.live.symbol, fresh: o.live.fresh, official: o.live.official } }]; }));
    load({ ...q, ust2y: { ...q.ust2y, price: 6.03 } });   // a 2Y print 1.15 points off its official reading is a misread...
    const far = Object.fromEntries(Object.keys(rows).map((id) => [id, econLiveRow(rows[id], now) === rows[id]]));   // ...for THAT row only
    load(q);
    // today's Treasury rate has posted for the 20Y (a 3:30 pm snapshot): a FRESH quote while the bond session is open is newer than it and
    // replaces it; a quote that has stopped ticking, or any quote once the session is shut, leaves the official reading standing
    const caught = { ...rows.ust20y, asOf: '2026-10-01' };
    const closedAt = Date.parse('2026-10-01T22:00:00Z');   // 18:00 ET
    const stands = { fresh: econLiveRow(caught, now) !== caught, stale: econLiveRow(caught, now + 6 * 60000) === caught, ust2y: econLiveRow(rows.ust2y, now) !== rows.ust2y };
    econLive.q = { ust20y: { ...q.ust20y, ts: closedAt - 60000, fetchedAt: closedAt } };
    stands.closed = econLiveRow(caught, closedAt) === caught;
    econLive.q = {}; DESK.mode = 'demo';
    return { drawn, far, stands };
  });
  expect(rules.drawn.ust2y, 'the 2Y: the print stands in, the change is from the previous close CNBC reports, and it says CNBC').toEqual({ same: false, value: 4.787, delta: -0.1, prev: 4.887, asOf: '2026-10-01', source: 'live',
    live: { symbol: 'US2Y', fresh: true, official: { asOf: '2026-09-30', value: 4.88, source: 'treasury' } } });
  expect([rules.drawn.ust10y.value, rules.drawn.ust10y.delta, rules.drawn.ust20y.value, rules.drawn.ust20y.delta, rules.drawn.ust20y.live.symbol],
    'the 10Y and the 20Y alike').toEqual([5.253, -0.04, 5.612, -0.07, 'US20Y']);
  expect(rules.far, 'a misread on one row (1.15 points off) leaves that row on its official reading and the other two live').toEqual({ ust2y: true, ust10y: false, ust20y: false });
  expect(rules.stands, "today's own Treasury snapshot is replaced by a FRESH quote while the session is open, stands against a stale quote or once the session is shut").toEqual({ fresh: true, stale: true, ust2y: true, closed: true });

  // ── 3. the real poller end to end: ONE request, three live rows, Yahoo untouched
  await page.evaluate(() => {
    DESK_DB.url = DESK_DB.url || 'https://stub.invalid';
    DESK.mode = 'live';
    localStorage.removeItem('econ_seen_v1'); localStorage.removeItem('econ_pending_v1'); econSeen = {}; econPending = {};
    window.__realCnbc = econLiveCnbc;
    window.__ccalls = 0; window.__qcalls = [];
    window.__cbody = window.__cq();
    window.econLiveCnbc = () => { window.__ccalls++; return window.__cbody instanceof Error ? Promise.reject(window.__cbody) : Promise.resolve(window.__cbody); };
    // Yahoo is NOT a source any more (owner: "no fallbacks"): anything that still reaches quote-proxy for a yield is recorded, and asserted absent
    // the futures rows (S63: CL=F, NG=F) ask the quote feed by design; only a YIELD asked of it would be a defect
    window.deskQuote = (sym, kind, prepost, opts) => { if (sym !== 'CL=F' && sym !== 'NG=F') window.__qcalls.push({ sym, kind, force: !!(opts && opts.force) }); return Promise.reject(new Error('Yahoo is not a source of the yields')); };
    // a CNBC reply whose quotes carry the given stamp (ET, as CNBC writes it); `__cqNow` stamps them `age` ms before now
    window.__etStamp = (ms, off = 4) => new Date(ms - off * 3600000).toISOString().slice(0, 19) + '.000-0' + off + '00';
    window.__cqAt = (stamp, extra = {}) => window.__cq({ US2Y: { last_time: stamp }, US10Y: { last_time: stamp }, US20Y: { last_time: stamp }, ...extra });
    window.__cqNow = (age = 30000, extra = {}) => window.__cqAt(window.__etStamp(Date.now() - age), extra);
    const official = { ust2y: [4.88, 4.89], ust10y: [5.29, 5.26], ust20y: [5.68, 5.64] };
    window.deskEcon = (range) => {
      const p = buildDemoEcon(range);
      const rows = p.rows.map((r) => {
        const o = official[r.id];
        if (!o) return { ...r, source: 'fred' };
        return { ...r, value: o[0], prev: o[1], delta: Number((o[0] - o[1]).toFixed(2)), asOf: '2026-09-30', prevAsOf: '2026-09-29', status: 'ok', source: 'treasury', changed: false,
          points: r.points.filter((x) => x[0] < '2026-09-30').concat([['2026-09-30', o[0]]]) };
      });
      return Promise.resolve({ ...p, rows, range, generatedAt: new Date().toISOString(), refreshInSec: 900, stale: false });
    };
  });
  const rowsOf = () => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('#econList .econ-row')].map((li) => {
    const q = (s) => li.querySelector(s);
    return [li.dataset.id, { val: q('.econ-val').textContent, delta: q('.econ-delta').textContent, date: q('.econ-date').textContent, tag: q('.econ-tag') ? q('.econ-tag').textContent : null,
      isNew: !!q('.econ-new'), src: q('.econ-src') ? q('.econ-src').textContent : null, title: li.title, live: li.dataset.live || null, cap: q('.econ-chart') ? q('.econ-chart').dataset.span || '' : '',
      clip: q('.econ-src') ? q('.econ-src').scrollWidth > q('.econ-src').clientWidth + 1 : null }];
  })));
  const state = () => page.evaluate(() => ({ c: window.__ccalls, y: window.__qcalls.map((x) => x.sym) }));
  await page.evaluate(() => { startEcon(); });
  await expect(page.locator('#econList .econ-row[data-live="1"]'), 'all three yield rows are drawn live').toHaveCount(3);
  let R = await rowsOf();
  expect([R.ust2y.val, R.ust2y.delta, R.ust2y.tag, R.ust2y.date, R.ust2y.src], 'the 2Y: the print, its change, LIVE, the Pacific CLOCK of the quote (15:49Z = 08:49 PDT), and CNBC named')
    .toEqual(['4.79%', '▼ 0.10', 'LIVE', '08:49', 'Source: CNBC US2Y']);
  expect([R.ust10y.val, R.ust10y.delta, R.ust10y.tag, R.ust10y.src], 'the 10Y').toEqual(['5.25%', '▼ 0.04', 'LIVE', 'Source: CNBC US10Y']);
  expect([R.ust20y.val, R.ust20y.delta, R.ust20y.tag, R.ust20y.src], 'the 20Y').toEqual(['5.61%', '▼ 0.07', 'LIVE', 'Source: CNBC US20Y']);
  expect(await page.evaluate(() => { const e = document.createElement('i'); e.style.color = 'var(--color-loss)'; document.body.appendChild(e); const l = getComputedStyle(e).color; e.remove(); return ['ust2y', 'ust10y', 'ust20y'].map((id) => { const n = document.querySelector(`#econList .econ-row[data-id="${id}"] .econ-delta-n`); return [n.className, getComputedStyle(n).color === l]; }); }), 'live ▼ changes: the digits after each arrow are red').toEqual(Array(3).fill(['econ-delta-n down', true]));
  expect(['ust2y', 'ust10y', 'ust20y'].map((id) => R[id].isNew), 'a live row never carries a NEW chip').toEqual([false, false, false]);
  expect(['ust2y', 'ust10y', 'ust20y'].map((id) => R[id].clip), 'the longest source line ("Source: CNBC US10Y") fits its block').toEqual([false, false, false]);
  expect(['ust2y', 'ust10y', 'ust20y'].map((id) => /– Oct 1$/.test(R[id].cap)), 'and each chart now runs to today').toEqual([true, true, true]);
  expect(R.ust2y.title, 'the tooltip names the quote, its time and the official reading it stands in for').toMatch(/as of 2026-10-01 08:49 PDT \(time of the last quote\)/);
  expect(R.ust2y.title).toMatch(/source CNBC US2Y live quote, may be delayed/);
  expect(R.ust2y.title).toMatch(/from the previous close CNBC reports/);
  expect(R.ust2y.title).toMatch(/latest official reading 4\.88% on Sep 30 \(U\.S\. Treasury\)/);
  expect(R.ust2y.title, 'and is not labelled as Treasury\'s own reading').not.toMatch(/source U\.S\. Treasury/);
  expect(['unrate', 'cpi', 'pce', 'corepce'].map((id) => [id, R[id].live, R[id].tag, R[id].src]), 'the four monthly rows are untouched and keep naming FRED')
    .toEqual(['unrate', 'cpi', 'pce', 'corepce'].map((id) => [id, null, null, 'Source: FRED']));
  expect(await page.evaluate(() => [econSeen.ust2y, econSeen.ust10y, econSeen.ust20y]), 'the official readings the prints stand in for are recorded as seen').toEqual(['2026-09-30|4.88', '2026-09-30|5.29', '2026-09-30|5.68']);
  expect(await state(), 'ONE CNBC request carried all three rows, and Yahoo was not asked at all').toEqual({ c: 1, y: [] });

  // ── 4. the cadence: one request a minute for all three rows
  await page.clock.runFor(58_000);
  expect((await state()).c, '58 s in: not asked again').toBe(1);
  await page.clock.runFor(4_000);
  expect(await state(), 'a minute on: ONE more request (not three), still no Yahoo').toEqual({ c: 2, y: [] });

  // ── 5. CNBC goes away: NOTHING stands in. The rows keep their last quote while it is still recent, say NOT LIVE once it is not,
  //       and go back to the official reading (still saying NOT LIVE, and why) after 30 minutes
  await page.evaluate(() => { window.__cbody = new Error('blocked by an extension'); });
  await page.clock.runFor(61_000);   // ~15:52:35Z: the last quote (15:49:4xZ) is ~3 minutes old
  R = await rowsOf();
  expect(['ust2y', 'ust10y', 'ust20y'].map((id) => [R[id].tag, R[id].src]), 'CNBC just went quiet: the last quote is 3 minutes old and still LIVE')
    .toEqual([['LIVE', 'Source: CNBC US2Y'], ['LIVE', 'Source: CNBC US10Y'], ['LIVE', 'Source: CNBC US20Y']]);
  await page.clock.runFor(4 * 60_000);   // ~15:56:40Z: the quote is ~7 minutes old
  R = await rowsOf();
  expect(['ust2y', 'ust10y', 'ust20y'].map((id) => [R[id].tag, R[id].val]), 'seven minutes on, CNBC still silent: the row says NOT LIVE and still shows the last quote it has')
    .toEqual([['NOT LIVE', '4.79%'], ['NOT LIVE', '5.25%'], ['NOT LIVE', '5.61%']]);
  expect(R.ust2y.title, 'the tooltip says why: the quote is old, in minutes').toMatch(/NOT LIVE — CNBC's last quote for this row is [67] min old, so it is not real time/);
  expect(R.ust2y.live, 'it is still the CNBC print on screen (a quote 7 minutes old is newer than yesterday\'s Treasury close) — flagged, not hidden').toBe('1');
  await page.clock.runFor(31 * 60_000);
  R = await rowsOf();
  expect(['ust2y', 'ust10y', 'ust20y'].map((id) => [R[id].src, R[id].live, R[id].tag, R[id].val]),
    'half an hour with no reply: the rows are back on their OFFICIAL reading — and say NOT LIVE (there is no second source to blame it on)')
    .toEqual([['Source: U.S. Treasury', null, 'NOT LIVE', '4.88%'], ['Source: U.S. Treasury', null, 'NOT LIVE', '5.29%'], ['Source: U.S. Treasury', null, 'NOT LIVE', '5.68%']]);
  expect(R.ust10y.title, 'and the tooltip says CNBC did not answer, so there is no real-time yield').toMatch(/NOT LIVE — CNBC did not answer \(blocked, offline or refused\), so there is no real-time yield; this is the latest official reading/);
  expect(['unrate', 'cpi', 'pce', 'corepce'].map((id) => R[id].tag), 'the four monthly rows never carry the chip').toEqual([null, null, null, null]);
  expect((await state()).y, 'no yield was ever asked of quote-proxy: Yahoo is not a source').toEqual([]);
  // CNBC answers again but its quotes carry OLD stamps (a frozen feed): the quote is shown, flagged NOT LIVE with its age — an answer is not real time
  await page.evaluate(() => { window.__cbody = window.__cq(); });
  await page.clock.runFor(61_000);
  R = await rowsOf();
  expect(['ust2y', 'ust10y', 'ust20y'].map((id) => [R[id].src, R[id].tag]), 'CNBC answers with half-hour-old stamps: its quote is on screen and flagged NOT LIVE')
    .toEqual([['Source: CNBC US2Y', 'NOT LIVE'], ['Source: CNBC US10Y', 'NOT LIVE'], ['Source: CNBC US20Y', 'NOT LIVE']]);
  expect(R.ust2y.title).toMatch(/CNBC's last quote for this row is (3\d|4\d) min old/);
  // CNBC delivers fresh quotes: LIVE
  await page.evaluate(() => { window.__cbody = window.__cqNow(); });
  await page.clock.runFor(61_000);
  R = await rowsOf();
  expect(['ust2y', 'ust10y', 'ust20y'].map((id) => [R[id].src, R[id].tag]), 'fresh quotes: every yield is LIVE from CNBC again')
    .toEqual([['Source: CNBC US2Y', 'LIVE'], ['Source: CNBC US10Y', 'LIVE'], ['Source: CNBC US20Y', 'LIVE']]);
  // CNBC leaves two rows out: the 2Y is live; the other two are official and say NOT LIVE — CNBC answered, but not for them
  await page.evaluate(() => { econLive.q = {}; window.__cbody = window.__cqNow(30000, { drop: ['US10Y', 'US20Y'] }); });
  await page.clock.runFor(61_000);
  R = await rowsOf();
  expect(['ust2y', 'ust10y', 'ust20y'].map((id) => [R[id].src, R[id].tag]), 'CNBC leaves two rows out: the 2Y is CNBC and LIVE, the others are official and NOT LIVE')
    .toEqual([['Source: CNBC US2Y', 'LIVE'], ['Source: U.S. Treasury', 'NOT LIVE'], ['Source: U.S. Treasury', 'NOT LIVE']]);
  expect(R.ust10y.title, 'and the tooltip says CNBC sent nothing usable for THIS row (it did answer)').toMatch(/NOT LIVE — CNBC sent no usable real-time quote for this row; this is the latest official reading/);
  // the bond session is SHUT (Friday 18:30 ET): a quote that has stopped is simply the last print — LAST, never an alarm; a row with no live print says nothing
  await page.clock.setSystemTime(new Date('2026-10-02T22:30:00Z'));
  await page.evaluate(() => { econLive.q = {}; window.__cbody = window.__cqAt('2026-10-02T16:59:50.000-0400'); return econLiveFetch(false); });
  R = await rowsOf();
  expect(['ust2y', 'ust10y', 'ust20y'].map((id) => [R[id].tag, R[id].date]), 'after the bell the stopped quotes read LAST (their Pacific clock, 13:59 PDT) — no NOT LIVE')
    .toEqual([['LAST', '13:59'], ['LAST', '13:59'], ['LAST', '13:59']]);
  await page.evaluate(() => { econLive.q = {}; window.__cbody = new Error('blocked'); return econLiveFetch(false); });
  R = await rowsOf();
  expect(['ust2y', 'ust10y', 'ust20y'].map((id) => [R[id].live, R[id].tag]), 'after the bell with CNBC down and nothing live: the official reading and NO chip — real time is not expected').toEqual([[null, null], [null, null], [null, null]]);
  await page.clock.setSystemTime(new Date('2026-10-01T15:50:30Z'));

  // ── 6. the request itself: exactly the call that was measured, no extra options, and it NEVER throws
  const real = await page.evaluate(async () => {
    const f0 = window.fetch, calls = [], out = {};
    try {
      window.fetch = (url, init) => { calls.push([String(url), Object.keys(init || {})]); return Promise.resolve(new Response(JSON.stringify(window.__cq()), { status: 200, headers: { 'content-type': 'application/json' } })); };
      out.ok = await window.__realCnbc();
      window.fetch = () => Promise.resolve(new Response('denied', { status: 403 }));
      out.denied = await window.__realCnbc();
      window.fetch = () => Promise.reject(new TypeError('Failed to fetch'));
      out.blocked = await window.__realCnbc();
      window.fetch = () => Promise.resolve(new Response('<html>not json</html>', { status: 200 }));
      out.html = await window.__realCnbc();
    } finally { window.fetch = f0; }
    return { ok: !!(out.ok && out.ok.FormattedQuoteResult), denied: out.denied, blocked: out.blocked, html: out.html, calls };
  });
  expect(real.calls[0], 'the request is the measured URL with ONLY an abort signal — nothing that could turn it into a CORS preflight').toEqual([
    'https://quote.cnbc.com/quote-html-webservice/restQuote/symbolType/symbol?symbols=US2Y%7CUS10Y%7CUS20Y&requestMethod=itv&noform=1&partnerId=2&fund=1&exthrs=1&output=json&events=1', ['signal']]);
  expect([real.ok, real.denied, real.blocked, real.html], 'a 200 gives the body; a 403, a blocked request and a body that is not JSON all give null, never a throw').toEqual([true, null, null, null]);
  const hung = page.evaluate(async () => {
    const f0 = window.fetch;
    window.fetch = (u, init) => new Promise((_, rej) => init.signal.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError'))));
    try { return { v: await window.__realCnbc() }; } finally { window.fetch = f0; }
  });
  const settled = (p) => Promise.race([p.then(() => true), new Promise((r) => setTimeout(() => r(false), 400))]);   // real-time look: the page clock also ticks on its own
  await page.clock.runFor(7_000);
  expect(await settled(hung), 'a request silent for 7 s is still waiting...').toBe(false);
  await page.clock.runFor(1_500);
  expect(await settled(hung), '...and by 8.5 s it has been given up on, so the Yahoo fallback is not held up behind it').toBe(true);
  expect((await hung).v, 'as a failed request: null, never a throw').toBeNull();

  // ── 7. the console allowlist S1/S3 share knows this ONE optional feed — and nothing wider
  expect(benignCors("Access to fetch at 'https://quote.cnbc.com/quote-html-webservice/restQuote/symbolType/symbol?symbols=US2Y' from origin 'https://akyachtsman.github.io' has been blocked by CORS policy: No 'Access-Control-Allow-Origin' header is present on the requested resource."),
    'CNBC\'s CORS refusal is allowlisted (the app falls back to the official numbers by design)').toBe(true);
  expect(benignCors("Access to fetch at 'https://quote.cnbc.com.evil.example/quote-html-webservice/x' from origin 'https://akyachtsman.github.io' has been blocked by CORS policy: No 'Access-Control-Allow-Origin' header is present on the requested resource."),
    'a look-alike host is not').toBe(false);
  expect(benignCors("Access to fetch at 'https://www.cnbc.com/quotes/US10Y' from origin 'https://akyachtsman.github.io' has been blocked by CORS policy: No 'Access-Control-Allow-Origin' header is present on the requested resource."),
    'and neither is any other CNBC URL').toBe(false);
  // a foreign URL that merely CARRIES the permitted prefix in its query string (Codex, PR #300) — in the message, in the location, and in the 5xx rule's URL
  const carrier = 'https://evil.example/fail?next=' + OPTIONAL_FEED;
  expect(benignCors("Access to fetch at '" + carrier + "' from origin 'https://akyachtsman.github.io' has been blocked by CORS policy: No 'Access-Control-Allow-Origin' header is present on the requested resource."),
    'a foreign URL carrying the prefix in its query is not allowlisted by its message').toBe(false);
  const corsMsg = 'Fetch API cannot load due to access control checks.';
  expect([benignCors(corsMsg, OPTIONAL_FEED + 'restQuote/x'), benignCors(corsMsg, carrier)],
    'the same CORS message is allowlisted by a location that STARTS with the prefix and not by one that merely carries it').toEqual([true, false]);
  expect([optionalFeedUrl(OPTIONAL_FEED + 'restQuote/x'), optionalFeedUrl(carrier), optionalFeedUrl(' ' + OPTIONAL_FEED), optionalFeedUrl(undefined)],
    'a location URL must START with the prefix').toEqual([true, false, false, false]);
  expect([optionalFeedInText("fetch at '" + OPTIONAL_FEED + "x'"), optionalFeedInText(OPTIONAL_FEED + 'x'), optionalFeedInText('load ' + OPTIONAL_FEED + 'x'),
    optionalFeedInText(carrier), optionalFeedInText('x/' + OPTIONAL_FEED), optionalFeedInText(null)],
    'a message names it only as a whole URL token (start, or after whitespace / a quote / a bracket), never after = ? or /').toEqual([true, true, true, false, false, false]);
  // the chart feed (the 1D span) is the second exact prefix, held to the same rules
  const chartMsg = (u) => "Access to fetch at '" + u + "' from origin 'https://akyachtsman.github.io' has been blocked by CORS policy: No 'Access-Control-Allow-Origin' header is present on the requested resource.";
  expect([benignCors(chartMsg(OPTIONAL_FEED_CHARTS + '..json?symbol=US10Y')), benignCors(chartMsg('https://ts-api.cnbc.com.evil.example/harmony/app/charts/1D.json')), benignCors(chartMsg('https://ts-api.cnbc.com/harmony/app/other/1D.json')),
    benignCors(chartMsg('https://evil.example/x?next=' + OPTIONAL_FEED_CHARTS)), optionalFeedUrl(OPTIONAL_FEED_CHARTS + '1D.json?symbol=US2Y'), optionalFeedUrl('https://evil.example/x?next=' + OPTIONAL_FEED_CHARTS)],
    'the chart feed prefix is allowlisted; a look-alike host, another path on the host and a URL that merely carries the prefix are not').toEqual([true, false, false, false, true, false]);
  expect(errs, 'no page errors').toEqual([]);
});

// ── S58 ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// 1D on the Economy panel (owner request 2026-10-01: "add the one day chart" → "build it blind"). The 2Y, 10Y and 20Y draw the day's
// price bars from CNBC's chart feed, fetched by the visitor's browser; the feed's URL and shape were NOT measured (the build sandbox
// gets 403 from every CNBC host), so this scenario pins the DESIGN's promises rather than the feed: 1D is a VIEW — desk-econ is never
// asked for it; the bars are parsed from the plausible shapes; and every way the feed can fail is NAMED on the row (caption + tooltip)
// with no chart drawn from anything but real bars — never a substitute source (owner: "no fallbacks"). The monthly rows say they have
// no 1-day data. Driven with stubs on Playwright's fake clock (Thu 08:50:30 PT) — never the network.
test('S58: 1D — the yields draw CNBC\'s intraday bars, desk-econ is never asked for it, and every failure is named', async ({ page, renderWitness }) => {
  renderWitness();
  test.setTimeout(240_000);
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await page.clock.install({ time: new Date('2026-10-01T15:50:30Z') });
  await gotoDemo(page, '#econList .econ-row', 15000);

  const rows1d = () => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('#econList .econ-row')].map((li) => {
    const cap = li.querySelector('.econ-cap'), svg = li.querySelector('.econ-chart svg');
    return [li.dataset.id, { svg: !!svg, span: li.querySelector('.econ-chart').dataset.span || '', cap: cap ? cap.textContent : '', capClip: cap ? cap.scrollWidth > cap.clientWidth + 1 : false, title: li.title, aria: svg ? svg.getAttribute('aria-label') : null }];
  })));
  const pressed = () => page.evaluate(() => [...document.querySelectorAll('#econTf button[aria-pressed="true"]')].map((b) => b.dataset.tf));
  const pick = async (tf) => { await page.locator(`#econTf button[data-tf="${tf}"]`).click(); await expect.poll(pressed).toEqual([tf]); };
  const YIELDS = ['ust2y', 'ust10y', 'ust20y'], MONTHLY = ['unrate', 'cpi', 'pce', 'corepce'];

  // ── 1. demo: 1D draws seeded bars for the yields, says "no 1-day data" for the rest, asks nothing, and persists
  await page.evaluate(() => { window.__bcalls = 0; window.__realBars0 = econLiveBars; window.econLiveBars = () => { window.__bcalls++; return Promise.resolve({ ok: false, why: 'noanswer', detail: 'x' }); }; });
  await pick('1d');
  let R = await rows1d();
  expect(YIELDS.map((id) => [R[id].svg, R[id].span]), 'demo 1D: each yield draws a chart spanning the Pacific clock of the whole bond day (00:00-17:00 ET, as CNBC\'s real chart does), and prints no caption').toEqual(YIELDS.map(() => [true, '21:00 – 14:00']));
  expect(MONTHLY.map((id) => [R[id].svg, R[id].cap]), 'and every monthly row has no chart and says so').toEqual(MONTHLY.map(() => [false, 'no 1-day data']));
  expect(MONTHLY.every((id) => /no 1-day data: a monthly indicator has no intraday series/.test(R[id].title)), 'its tooltip says why').toBe(true);
  expect(Object.values(R).some((r) => r.capClip), 'no caption is clipped').toBe(false);
  expect(await page.evaluate(() => window.__bcalls), 'demo never asks CNBC for bars').toBe(0);
  expect(await page.evaluate(() => [localStorage.getItem('econ_tf_v1'), econTf, econRange]), '1D is persisted as the VIEW; the range desk-econ is asked for stays 3M').toEqual(['1d', '1d', '3m']);
  const demoPath = await page.evaluate(() => document.querySelector('#econList .econ-row[data-id="ust10y"] .econ-line').getAttribute('d'));
  expect(demoPath.length, 'a real path, not a stub').toBeGreaterThan(200);
  await pick('3m');
  R = await rows1d();
  expect([...YIELDS, ...MONTHLY].map((id) => R[id].svg), 'back on 3M every row draws its daily chart again').toEqual(Array(7).fill(true));
  expect(Object.values(R).filter((r) => /no 1-day data/.test(r.cap)), 'and nothing says "no 1-day data"').toEqual([]);
  await pick('1d');
  await page.reload();
  await expect(page.locator('#econList .econ-row').first()).toBeVisible({ timeout: 15000 });
  expect(await pressed(), 'a reload keeps 1D').toEqual(['1d']);
  expect(await page.evaluate(() => [econTf, econRange]), 'and starts the range on the default span').toEqual(['1d', '3m']);
  await pick('3m');

  // ── 2. parsing: the plausible shapes, the times, the guards
  const parsed = await page.evaluate(() => {
    const now = Date.parse('2026-10-01T15:50:30Z');
    const open = Date.parse('2026-10-01T12:00:00Z');   // 08:00 EDT
    const bar = (i, o = {}) => ({ tradeTimeinMills: open + i * 300000, close: (5.2 + i / 1000).toFixed(3), ...o });
    const A = { barData: { priceBars: [0, 1, 2, 3].map((i) => bar(i)) } };
    const wall = (hhmmss, day = '20261001') => ({ tradeTime: day + hhmmss, close: '5.25' });
    const P = (b) => econBarsParse(b, now);
    const keys = (x) => ({ n: x.pts.length, why: x.why });
    return {
      A: P(A), B: P({ priceBars: [wall('080000'), wall('080500'), wall('081000')] }), C: P([bar(0), bar(1)]), D: P({ bars: [bar(0, { last: '5.31', close: undefined }), bar(1, { close: null, last: '5.32' })] }),
      wallInstants: [econBarMs(wall('083000')), econBarMs(wall('083000', '20261201')), econBarMs(wall('120000', '20260311')), econBarMs(wall('120000', '20260307'))],
      iso: econBarMs({ time: '2026-10-01T08:00:00.000-0400' }), mills: econBarMs({ tradeTimeinMills: String(open) }),
      badDates: [econBarMs(wall('080000', '20260230')), econBarMs(wall('250000')), econBarMs(wall('087000')), econBarMs({ tradeTime: 'soon' }), econBarMs({})],
      future: keys(P({ priceBars: [bar(0), bar(1), bar(2), bar(3), bar(60)] })), bad: keys(P({ priceBars: [bar(0), bar(1, { close: '52.9' }), bar(2, { close: 'N/A' }), bar(3)] })),
      twoDays: P({ priceBars: [{ tradeTimeinMills: open - 86400000, close: '5.0' }, { tradeTimeinMills: open - 86400000 + 300000, close: '5.0' }, bar(0), bar(1), bar(2)] }),
      unsorted: P({ priceBars: [bar(2), bar(0), bar(1)] }).pts.map((p) => p[0] - open),
      // yesterday's session plus ONE bar of today: the newest session has a single usable bar — no chart, a reason, and the last good bars are kept (Codex, PR #301)
      oneNew: (() => { const body = { priceBars: [0, 1, 2].map((i) => ({ tradeTimeinMills: open - 86400000 + i * 300000, close: '5.0' })).concat([bar(0)]) };
        return { parse: P(body), keep: econBarsEntry('ust10y', { ok: true, body }, { pts: [[open - 600000, 5.2], [open - 300000, 5.21]], fetchedAt: now - 60000 }, now) }; })(),
      formats: [P(null), P('x'), P({ foo: 1, barData: { zz: 2 } }), P({ priceBars: [] }), P({ priceBars: [{ a: 1 }] })].map((x) => [x.why, x.detail]),
      thinned: P({ priceBars: Array.from({ length: 400 }, (_, i) => ({ tradeTimeinMills: open + i * 60000, close: (5.2 + Math.sin(i / 9) / 10).toFixed(3) })) }).pts.length,
    };
  });
  expect(parsed.A.pts.map((p) => p[1]), 'shape A (barData.priceBars, epoch-ms times, string closes) → the prices in time order').toEqual([5.2, 5.201, 5.202, 5.203]);
  expect([parsed.B.pts.length, parsed.B.pts[0][0], parsed.B.pts[2][0]], 'shape B (priceBars with New York wall-clock `tradeTime`) → 08:00 EDT is 12:00Z').toEqual([3, Date.parse('2026-10-01T12:00:00Z'), Date.parse('2026-10-01T12:10:00Z')]);
  expect([parsed.C.pts.length, parsed.D.pts.map((p) => p[1])], 'a bare array, and `last` in place of `close`').toEqual([2, [5.31, 5.32]]);
  expect(parsed.wallInstants, 'New York wall time → instant across the year: EDT (-4) in October and on the Wednesday after the spring change, EST (-5) in December and on the Saturday before it').toEqual([
    Date.parse('2026-10-01T12:30:00Z'), Date.parse('2026-12-01T13:30:00Z'), Date.parse('2026-03-11T16:00:00Z'), Date.parse('2026-03-07T17:00:00Z')]);
  expect([parsed.iso, parsed.mills], 'an ISO stamp with its offset, and ms given as a string').toEqual([Date.parse('2026-10-01T12:00:00Z'), Date.parse('2026-10-01T12:00:00Z')]);
  expect(parsed.badDates.every((v) => Number.isNaN(v)), 'a date that does not exist (Feb 30, 25:00, minute 70), junk or nothing is refused, never repaired onto another instant').toBe(true);
  expect([parsed.future, parsed.bad], 'a bar from the future and a ×10 / N/A price are skipped, the rest kept').toEqual([{ n: 4, why: '' }, { n: 2, why: '' }]);
  expect(parsed.twoDays.pts.length, 'only the NEWEST session\'s bars (a 1-day chart)').toBe(3);
  expect(parsed.unsorted, 'bars are put in time order').toEqual([0, 300000, 600000]);
  expect([parsed.oneNew.parse.pts.length, parsed.oneNew.parse.why, parsed.oneNew.parse.detail], 'yesterday plus ONE bar of today is not enough for a chart: a named reason, not a one-point result').toEqual([0, 'empty', "4 bars in the reply, 1 usable on the newest session (a bar's keys: tradeTimeinMills,close)"]);
  expect([parsed.oneNew.keep.pts.length, parsed.oneNew.keep.why], 'and it keeps the last good bars rather than blanking the chart').toEqual([2, 'empty']);
  expect(parsed.formats.map((f) => f[0]), 'null, a string, an unknown object, an empty list and a list of junk each name a reason').toEqual(['format', 'format', 'format', 'empty', 'empty']);
  expect(parsed.formats[2][1], 'an unknown format lists the reply\'s keys (the owner reads these back)').toBe('unrecognised reply format (keys: foo,barData / barData: zz)');
  expect(parsed.formats[4][1], 'and an empty one lists a bar\'s keys').toMatch(/1 bars in the reply, 0 usable \(a bar's keys: a\)/);
  expect(parsed.thinned, 'a day of one-minute bars is thinned to at most 150 real points').toBeLessThanOrEqual(150);

  // the demo's bars (00:00 → 17:00 ET, like the real feed) are seeded on the last day the BOND session ran: Columbus Day and Veterans Day (shut for the yields, open for the NYSE)
  // fall back to the day before, ordinary days are untouched, and the NYSE's own holidays still fall back as before (Codex, PR #301)
  const demoDay = await page.evaluate(() => {
    const first = (iso) => new Date(buildDemoBars('ust10y', new Date(iso))[0][0]).toISOString();
    return {
      columbus: first('2026-10-12T19:00:00Z'),    // Mon Oct 12 (Columbus Day) 12:00 PT → Fri Oct 9, 00:00 EDT
      veterans: first('2026-11-11T20:00:00Z'),    // Wed Nov 11 (Veterans Day) 12:00 PT → Tue Nov 10, 00:00 EST
      ordinary: first('2026-10-13T19:00:00Z'),    // Tue Oct 13 → itself
      thanksgiving: first('2026-11-26T20:00:00Z'), // Thu Nov 26 (NYSE closed) → Wed Nov 25, 00:00 EST
    };
  });
  expect(demoDay, 'demo bars start at 00:00 ET on the last BOND session day').toEqual({
    columbus: '2026-10-09T04:00:00.000Z', veterans: '2026-11-10T05:00:00.000Z', ordinary: '2026-10-13T04:00:00.000Z', thanksgiving: '2026-11-25T05:00:00.000Z',
  });

  // the axes' pure builders (every result checked by hand): round value ticks, an instant's place along the DRAWN x, the clock axis of a day
  // (times only, midnight is 00:00 — the owner's own case: bars 21:02 → 14:05 Pacific), and the calendar axes of every other span
  const ax = await page.evaluate(() => {
    const bars = (fromIso, toIso, stepMin, skip) => { const a = Date.parse(fromIso), z = Date.parse(toIso), o = []; for (let t = a; t <= z; t += stepMin * 60000) if (!skip || !skip(t)) o.push([t, 5 + Math.sin(t / 3e6)]); return o; };
    const dates = (list) => list.map((d, i) => [d, 4 + i / 10]);
    const lab = (t) => t.filter((x) => x.label).map((x) => x.label + '@' + x.f.toFixed(3));
    const biz = (from, n) => { const o = []; let d = new Date(from + 'T00:00:00Z'); while (o.length < n) { if (d.getUTCDay() % 6) o.push(d.toISOString().slice(0, 10)); d = new Date(d.getTime() + 864e5); } return o; };
    const pm = econXTicksIntraday(bars('2026-10-01T04:02:00Z', '2026-10-01T21:05:00Z', 5));
    return {
      y: [econYTicks([4.78, 4.82], 2), econYTicks([4.76, 4.82], 2), econYTicks([5, 5], 2), econYTicks([4.1, 4.25], 1), econYTicks([0.3, 5.9], 2), econYTicks([4.1, 4.14], 1)].map((a) => a.map((v) => +v.toFixed(6))),
      idx: [60, 5, -3, 500].map((t) => econIdxFrac([0, 10, 20, 100], t)),
      pm: lab(pm), pmMinor: pm.filter((t) => t.minor).length,
      morning: lab(econXTicksIntraday(bars('2026-10-01T12:00:00Z', '2026-10-01T15:50:00Z', 5))),
      tiny: lab(econXTicksIntraday(bars('2026-10-01T12:03:00Z', '2026-10-01T12:11:00Z', 4))),
      gap: lab(econXTicksIntraday(bars('2026-10-01T12:00:00Z', '2026-10-01T21:00:00Z', 5, (t) => t > Date.parse('2026-10-01T13:00:00Z') && t < Date.parse('2026-10-01T18:00:00Z')))),
      dst: lab(econXTicksIntraday(bars('2026-11-01T07:00:00Z', '2026-11-01T21:00:00Z', 5))),
      d1w: lab(econXTicksDates(dates(biz('2026-09-24', 6)), 'daily')), d1m: lab(econXTicksDates(dates(biz('2026-09-01', 23)), 'daily')),
      d3m: lab(econXTicksDates(dates(biz('2026-07-01', 66)), 'daily')), d6m: lab(econXTicksDates(dates(biz('2026-04-01', 128)), 'daily')),
      d1y: lab(econXTicksDates(dates(biz('2025-10-01', 262)), 'daily')), d5y: lab(econXTicksDates(dates(biz('2021-10-01', 1305)), 'daily')),
      m6: lab(econXTicksDates(dates(['2026-03-01', '2026-04-01', '2026-05-01', '2026-06-01', '2026-07-01', '2026-08-01']), 'monthly')),
    };
  });
  expect(ax.y, 'value ticks: round steps of 2-3 values, else the data\'s min and max; flat is its one value; never finer than the row\'s decimals (4.10-4.14 at one decimal would print 4.1 three times: one label instead)').toEqual([[4.78, 4.8, 4.82], [4.76, 4.82], [5], [4.1, 4.2], [2, 4], [4.12]]);
  expect(ax.idx.map((f) => +f.toFixed(4)), 'an instant\'s place along the drawn x is interpolated between the two points around it, clamped to the ends').toEqual([0.8333, 0.1667, 0, 1]);
  expect([ax.pm, ax.pmMinor], 'the owner\'s case — bars 21:02 → 14:05 Pacific: midnight reads 00:00 (times only, never a date), then 06:00 and 12:00, and an unlabelled mark at every other hour').toEqual([['00:00@0.175', '06:00@0.527', '12:00@0.880'], 14]);
  expect(ax.morning, 'a morning (05:00 → 08:50): the smallest round step with at most three labels').toEqual(['06:00@0.261', '08:00@0.783']);
  expect(ax.tiny, 'a span too short for any round mark is labelled at its two ends').toEqual(['05:03@0.000', '05:11@1.000']);
  expect(ax.gap[0] === '06:00@0.245' && ax.gap[1] === '09:00@0.257', 'a gap in the bars compresses the marks inside it onto the drawn x (06:00 and 09:00 land 1% apart: the fit pass drops one)').toBe(true);
  expect(ax.dst, 'the day the clocks go back (Nov 1): marks are read off the Pacific clock at each instant, not a fixed offset (and midnight is 00:00, not a date)').toEqual(['00:00@0.000', '06:00@0.500', '12:00@0.929']);
  expect([ax.d1w, ax.d1m], 'a week: its first, middle and last reading; a month: the month starts inside it').toEqual([['Sep 24@0.000', 'Sep 29@0.600', 'Oct 1@1.000'], ['Sep 1@0.000', 'Oct 1@1.000']]);
  expect([ax.d3m, ax.d6m], 'three months: month starts; six months: quarter starts').toEqual([['Jul 1@0.000', 'Aug 1@0.344', 'Sep 1@0.677'], ['Apr 1@0.000', 'Jul 1@0.512']]);
  expect([ax.d1y, ax.d5y, ax.m6], 'a year: half-years with the year at January; five years: every second year; monthly readings: month names').toEqual([["Jan '26@0.253", 'Jul@0.747'], ['2022@0.050', '2024@0.449', '2026@0.850'], ['Apr@0.200', 'Jul@0.800']]);

  // ── 3. force live: stub the quote, desk-econ (recording the range it is asked) and the bars
  await page.evaluate(() => {
    DESK_DB.url = DESK_DB.url || 'https://stub.invalid';
    DESK.mode = 'live';
    localStorage.removeItem('econ_seen_v1'); localStorage.removeItem('econ_pending_v1'); econSeen = {}; econPending = {};
    window.__ranges = []; window.__bsyms = [];
    const quote = (sym, last, ts) => ({ symbol: sym, code: 0, last: last + '%', last_time: new Date(ts - 4 * 3600000).toISOString().slice(0, 19) + '.000-0400', change: '-0.04' });
    window.econLiveCnbc = () => Promise.resolve({ FormattedQuoteResult: { FormattedQuote: [quote('US2Y', 4.787, Date.now() - 30000), quote('US10Y', 5.253, Date.now() - 30000), quote('US20Y', 5.612, Date.now() - 30000)] } });
    const open = Date.parse('2026-10-01T12:00:00Z');
    window.__good = (base) => ({ ok: true, body: { barData: { priceBars: Array.from({ length: 47 }, (_, i) => ({ tradeTimeinMills: open + i * 300000, close: (base + Math.sin(i / 6) * 0.04).toFixed(3) })) } } });
    window.__base = { US2Y: 4.79, US10Y: 5.25, US20Y: 5.61 };
    window.__bfn = (sym) => window.__good(window.__base[sym]);
    window.econLiveBars = (sym) => { window.__bsyms.push(sym); return Promise.resolve(window.__bfn(sym)); };
    window.deskQuote = () => Promise.reject(new Error('quote-proxy stubbed off in S58'));   // the crude-oil rows (S63) ask it; an un-stubbed call to the stub host is a page error on WebKit
    window.deskEcon = (range) => {
      window.__ranges.push(range);
      const p = buildDemoEcon(range);
      const rows = p.rows.map((r) => (['ust2y', 'ust10y', 'ust20y'].includes(r.id) ? { ...r, asOf: '2026-09-30', prevAsOf: '2026-09-29', source: 'treasury', value: { ust2y: 4.88, ust10y: 5.29, ust20y: 5.68 }[r.id] } : r));
      return Promise.resolve({ ...p, rows, range, generatedAt: new Date().toISOString(), refreshInSec: 900, stale: false });
    };
    startEcon();
  });
  await expect(page.locator('#econList .econ-row[data-live="1"]'), 'the three yields are live').toHaveCount(3);
  expect(await page.evaluate(() => [window.__ranges, window.__bsyms.length]), 'booted on 3M: desk-econ was asked for 3m, and no bars were fetched (1D is not the view)').toEqual([['3m'], 0]);

  // ── 4. picking 1D asks CNBC for each yield's bars and desk-econ for NOTHING; the poll clock is not touched
  const dueBefore = await page.evaluate(() => econState.dueAt);
  await pick('1d');
  await expect.poll(() => page.evaluate(() => window.__bsyms.length), 'one bars request per yield').toBe(3);
  expect(await page.evaluate(() => window.__bsyms.slice().sort()), 'for US2Y, US10Y and US20Y').toEqual(['US10Y', 'US20Y', 'US2Y']);
  await expect(page.locator('#econList .econ-row[data-id="ust10y"] .econ-chart svg'), 'the 10Y draws its day').toHaveCount(1);
  R = await rows1d();
  expect(YIELDS.map((id) => [R[id].svg, R[id].span]), 'each yield: a chart spanning the Pacific clock of its first and last bar (08:00 → 05:00, 11:50 → 08:50)').toEqual(YIELDS.map(() => [true, '05:00 – 08:50']));
  expect(R.ust10y.aria, 'the chart\'s accessible name says what it is').toBe('10Y Treasury, 47 prices 05:00 – 08:50 Pacific');
  expect(R.ust2y.title, 'the tooltip names the source and the count').toContain('1-day chart: 47 CNBC US2Y prices, 05:00 – 08:50');
  expect(MONTHLY.map((id) => [R[id].svg, R[id].cap]), 'the monthly rows say they have no 1-day data').toEqual(MONTHLY.map(() => [false, 'no 1-day data']));
  expect(await page.evaluate(() => window.__ranges), 'desk-econ was NOT asked for 1D (it would answer an unknown range with 3m, a failed poll)').toEqual(['3m']);
  expect(await page.evaluate((d) => econState.dueAt === d, dueBefore), 'and the desk-econ poll clock did not move').toBe(true);
  expect(await page.evaluate(() => [...document.querySelectorAll('#econList .econ-row[data-id="ust10y"] .econ-sub *')].map((e) => e.textContent).join('|')), 'the row\'s own liveness chip and date are untouched by the view').toMatch(/08:49|08:50|LIVE/);
  expect(Object.values(R).some((r) => r.capClip), 'no caption clipped').toBe(false);
  // both axes on the live chart too, read off the layout: clock labels (06:00 / 08:00 for 05:00 → 08:50), values on the right, and the chart prints NO range caption
  const live1d = checkEconAxes(expect, await readEconAxes(page, '1d-live'), 'live 1D', /^\d\d:\d\d$/);
  expect(live1d.map((r) => r.id), 'the three yields carry axes on 1D').toEqual(YIELDS);
  expect(live1d.every((r) => r.x.some((l) => l.text === '06:00') && r.span === '05:00 – 08:50'), 'each is labelled 06:00 (and 08:00 where it fits) and knows its span').toBe(true);
  expect(await page.evaluate(() => [...document.querySelectorAll('#econList .econ-chart')].filter((c) => c.querySelector('svg') && c.querySelector('.econ-cap')).length), 'and there is no printed "05:00 – 08:50" caption under any drawn chart').toBe(0);
  // a label sits at the x the line is drawn at for that instant: 06:00 PT (13:00Z) is bar 12 of 46 (the bars are 5 minutes apart), and the svg draws bar i
  // at 1 + 98 * i/46 percent of its width — so the label's centre is measured against that, not against another label
  for (const r of live1d) {
    const l6 = r.x.find((l) => l.text === '06:00'), want = r.axis.l + (r.axis.r - r.axis.l) * (1 + 98 * 12 / 46) / 100;
    expect(Math.abs((l6.l + l6.r) / 2 - want), `[${r.id}] the 06:00 label is centred on the line's own x for that bar (${(want).toFixed(1)}px)`).toBeLessThanOrEqual(1.5);
    // and the mark of the FIRST bar (05:00) is where the line starts — 1 of its 100 units in, not at the svg's edge
    const first = Math.min(...r.markX), startX = r.svg.l + (r.svg.r - r.svg.l) * 0.01;
    expect(Math.abs(first - startX), `[${r.id}] the first mark (${first.toFixed(1)}px) is at the line's own start (${startX.toFixed(1)}px)`).toBeLessThanOrEqual(0.75);
  }

  // the bars-versus-quote check also runs at RENDER time: bars stored while no reference existed (a boot on a saved 1D where a bars reply beats
  // the quote and the rows) are still refused once one does (Codex, PR #301)
  await page.evaluate(() => {
    const open = Date.parse('2026-10-01T12:00:00Z');
    econBars.m.ust10y = { pts: [[open, 7.5], [open + 300000, 7.5]], fetchedAt: Date.now(), why: '', detail: '' };   // stored with no reference to check against
    renderEcon(econState.shown);
  });
  R = await rows1d();
  expect([R.ust10y.svg, R.ust10y.cap], 'unchecked bars 2.2 points from the quote are not drawn once the quote is there').toEqual([false, '1D bars ≠ quote']);
  expect(R.ust10y.title, 'and the tooltip says so').toContain('points from the quote');
  // the reference is the number the row DRAWS: a CNBC quote that econLiveRow REFUSES as a misread (7.5 against an official 5.29) must not vouch
  // for bars sitting near the same misread — they are checked against the official reading the row shows instead (Codex, PR #301)
  await page.evaluate(() => {
    const open = Date.parse('2026-10-01T12:00:00Z');
    window.__savedQ = econLive.q.ust10y;
    econLive.q.ust10y = { ...window.__savedQ, price: 7.5 };
    econBars.m.ust10y = { pts: [[open, 7.5], [open + 300000, 7.5]], fetchedAt: Date.now(), why: '', detail: '' };
    renderEcon(econState.shown);
  });
  R = await rows1d();
  expect([R.ust10y.svg, R.ust10y.cap], 'bars matching only a REFUSED quote (7.5 vs the official 5.29) are not drawn').toEqual([false, '1D bars ≠ quote']);
  expect(R.ust10y.title, 'and the tooltip compares them with the official reading the row shows').toContain('the quote (5.290)');
  expect(await page.evaluate(() => { const refused = econBarsRef('ust10y'); econLive.q.ust10y = window.__savedQ; return [refused, econBarsRef('ust10y')]; }), 'the reference is the official 5.29 while the quote is refused, and the live 5.253 once it is trusted').toEqual([5.29, 5.253]);
  // a MONTHLY row whose official reading is missing still says it has no 1-day data (not an unlabeled placeholder)
  await page.evaluate(() => { renderEcon({ ...econState.shown, rows: econState.shown.rows.map((r) => (r.id === 'cpi' ? { ...r, status: 'missing', value: null, prev: null, delta: null, asOf: null, points: [] } : r)) }); });
  R = await rows1d();
  expect([R.cpi.svg, R.cpi.cap, /no 1-day data/.test(R.cpi.title)], 'a missing monthly row on 1D: still "no 1-day data", with its tooltip').toEqual([false, 'no 1-day data', true]);
  await page.evaluate(() => { econBars.m = {}; return econBarsFetch(); });
  await expect.poll(async () => (await rows1d()).ust10y.svg, 'the next good fetch draws the 10Y again').toBe(true);

  // ── 5. a span change from 1D: a NEW span asks desk-econ once; 1D again and back to the span that is showing ask nothing
  await pick('1w');
  expect(await page.evaluate(() => window.__ranges), 'from 1D to 1W: desk-econ is asked for 1w').toEqual(['3m', '1w']);
  await pick('1d');
  await pick('1w');
  expect(await page.evaluate(() => [window.__ranges, econRange]), '1W → 1D → 1W asks nothing more').toEqual([['3m', '1w'], '1w']);
  await pick('1d');

  // ── 6. every failure is NAMED on the row; no chart is drawn from anything else
  const fail = async (res, label) => {
    await page.evaluate((r) => { window.__bfn = r === 'far' ? () => window.__good(7.5) : () => r; econBars.m = {}; return econBarsFetch(); }, res);
    return rows1d();
  };
  for (const [label, res, cap, tip] of [
    ['HTTP 403', { ok: false, why: 'http', detail: 'HTTP 403' }, '1D HTTP 403', '1-day chart unavailable: HTTP 403'],
    ['no answer', { ok: false, why: 'noanswer', detail: 'no answer (blocked by CNBC, an extension or the network, or too slow)' }, '1D no answer', 'unavailable: no answer (blocked by CNBC'],
    ['not JSON', { ok: false, why: 'json', detail: 'the reply was not JSON' }, '1D not JSON', 'the reply was not JSON'],
    ['unknown format', { ok: true, body: { status: 'ok', data: { x: 1 } } }, '1D unknown format', 'unrecognised reply format (keys: status,data)'],
    ['no bars', { ok: true, body: { barData: { priceBars: [] } } }, '1D no bars', '0 bars in the reply, 0 usable'],
    ['bars disagree with the quote', 'far', '1D bars ≠ quote', 'points from the quote'],
  ]) {
    const F = await fail(res, label);
    expect(YIELDS.map((id) => [F[id].svg, F[id].cap]), `${label}: no chart, and the caption says why`).toEqual(YIELDS.map(() => [false, cap]));
    expect(YIELDS.every((id) => F[id].title.includes(tip)), `${label}: the tooltip carries the detail ("${tip}")`).toBe(true);
    expect(Object.values(F).some((r) => r.capClip), `${label}: the caption is not clipped`).toBe(false);
    expect(MONTHLY.map((id) => F[id].cap), `${label}: the monthly rows still just say they have none`).toEqual(MONTHLY.map(() => 'no 1-day data'));
  }
  expect(await page.evaluate(() => (window.__ranges.length)), 'no failure ever reached desk-econ').toBe(2);

  // ── 7. a good reply after failures draws; a failure AFTER a good reply keeps the last good bars for 30 minutes, says so, then gives up
  await page.evaluate(() => { window.__bfn = (sym) => window.__good(window.__base[sym]); econBars.m = {}; return econBarsFetch(); });
  R = await rows1d();
  expect(YIELDS.map((id) => R[id].svg), 'recovered').toEqual([true, true, true]);
  await page.evaluate(() => { window.__bfn = () => ({ ok: false, why: 'http', detail: 'HTTP 502' }); });
  await page.clock.runFor(61_000);                                       // the next poll (60 s in session) refreshes the bars too
  R = await rows1d();
  expect(YIELDS.map((id) => R[id].svg), 'a failed refresh keeps the last good bars...').toEqual([true, true, true]);
  expect(YIELDS.every((id) => R[id].title.includes('the last refresh failed (HTTP 502), these are the last good prices')), '...and the tooltip says the refresh failed').toBe(true);
  await page.clock.runFor(31 * 60_000);
  R = await rows1d();
  expect(YIELDS.map((id) => [R[id].svg, R[id].cap]), 'past 30 minutes without a good reply: no chart, the reason').toEqual(YIELDS.map(() => [false, '1D HTTP 502']));

  // ── 8. cadence: bars ride the quote poll ONLY while 1D is showing; a hidden tab asks for nothing
  await page.evaluate(() => { window.__bfn = (sym) => window.__good(window.__base[sym]); });
  await page.clock.runFor(61_000);
  await expect.poll(async () => (await rows1d()).ust10y.svg, 'a good reply on the next poll brings the charts back').toBe(true);
  // a FORCED refresh ("Refresh now") stays pending until the bars have landed too (Codex, PR #301)
  await page.evaluate(() => {
    window.__rel = []; window.__fdone = false;
    window.__bfn = (sym) => new Promise((res) => window.__rel.push(() => res(window.__good(window.__base[sym]))));
    window.__f = econLiveFetch(true); window.__f.then(() => { window.__fdone = true; });
  });
  await page.clock.runFor(3_000);
  expect(await page.evaluate(() => [window.__rel.length, window.__fdone]), 'a forced refresh asked for the three bars and is still pending while they are outstanding (the quote has long landed)').toEqual([3, false]);
  await page.evaluate(() => { window.__rel.forEach((f) => f()); return window.__f; });
  expect(await page.evaluate(() => window.__fdone), 'and resolves once they land').toBe(true);
  await page.evaluate(() => { window.__bfn = (sym) => window.__good(window.__base[sym]); });
  let n = await page.evaluate(() => window.__bsyms.length);
  await page.clock.runFor(61_000);
  expect(await page.evaluate(() => window.__bsyms.length), 'a minute on: three more requests (one per yield)').toBe(n + 3);
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); econVisibility(); });
  n = await page.evaluate(() => window.__bsyms.length);
  await page.clock.runFor(180_000);
  expect(await page.evaluate(() => window.__bsyms.length), 'hidden for three minutes: no bars requests').toBe(n);
  await page.evaluate(() => { delete document.hidden; econVisibility(); });
  // both clocks have expired (the quote poll AND the bars are due), yet it is ONE batch — three requests, not six (Codex, PR #301)
  expect(await page.evaluate(() => window.__bsyms.length), 'visible again with old bars: asked at once, once').toBe(n + 3);
  await pick('3m');
  n = await page.evaluate(() => window.__bsyms.length);
  await page.clock.runFor(125_000);
  expect(await page.evaluate(() => window.__bsyms.length), 'off 1D: the bars are not asked for any more').toBe(n);
  await page.evaluate(() => econBarsFetch());
  expect(await page.evaluate(() => window.__bsyms.length), 'and asking for them directly while another span is showing does nothing').toBe(n);

  // "Refresh now" started OFF 1D, with 1D picked while it is still running, stays pending for the bars that pick launched (Codex, PR #301).
  // The feeds are stubbed to land at once (as S55's 7b3 does); the click is the real refreshNowClicked.
  await page.evaluate(() => {
    window.__tick = window.feedPollTick; window.__sf = window.scheduleFeedPoll; window.__sm = window.scheduleMarketPoll;
    window.feedPollTick = async () => {}; window.scheduleFeedPoll = () => {}; window.scheduleMarketPoll = () => {};
    window.__cn0 = window.econLiveCnbc; window.__dec0 = window.deskEcon;
    renderMasthead();   // the live button (it is only built once the page is live)
  });
  const startRefresh = (hold) => page.evaluate((h) => {
    window.__rel = []; window.__done = false;
    window.__bfn = (sym) => new Promise((res) => window.__rel.push(() => res(window.__good(window.__base[sym]))));
    if (h === 'quote') window.econLiveCnbc = () => new Promise((res) => { window.__qrel = () => res(window.__cn0()); });
    if (h === 'econ') window.deskEcon = (range) => new Promise((res) => { window.__drel = () => res(window.__dec0(range)); });
    window.__c = refreshNowClicked(); window.__c.then(() => { window.__done = true; });
  }, hold);
  const btnPending = async () => (await page.evaluate(() => { const b = document.getElementById('refreshNowBtn'); return [b.disabled, b.textContent]; }));
  // (0) the forced quote request itself (what refreshNowClicked awaits first): its own promise covers a batch started while it was out
  await page.evaluate(() => {
    window.__rel = []; window.__done = false;
    window.__bfn = (sym) => new Promise((res) => window.__rel.push(() => res(window.__good(window.__base[sym]))));
    window.econLiveCnbc = () => new Promise((res) => { window.__qrel = () => res(window.__cn0()); });
    window.__f = econLiveFetch(true); window.__f.then(() => { window.__done = true; });
  });
  await pick('1d');
  await page.evaluate(() => window.__qrel());
  await page.clock.runFor(3_000);
  expect(await page.evaluate(() => [window.__rel.length, window.__done]), 'econLiveFetch(true): the quote has landed, the bars 1D started meanwhile have not — still pending').toEqual([3, false]);
  await page.evaluate(() => { window.__rel.forEach((f) => f()); return window.__f; });
  expect(await page.evaluate(() => window.__done), 'and it resolves once they land').toBe(true);
  await pick('3m');
  // (a) the CNBC quote is the slow part: 1D is picked before it lands
  await startRefresh('quote');
  await pick('1d');
  expect(await page.evaluate(() => window.__rel.length), 'picking 1D mid-refresh asked for the three bars').toBe(3);
  await page.evaluate(() => window.__qrel());
  await page.clock.runFor(3_000);
  expect([await page.evaluate(() => window.__done), await btnPending()], 'the quote has landed but the bars are outstanding: Refresh now is still pending').toEqual([false, [true, 'Refreshing…']]);
  await page.evaluate(() => { window.__rel.forEach((f) => f()); return window.__c; });
  expect([await page.evaluate(() => window.__done), await btnPending()], 'and it is back once they land').toEqual([true, [false, 'Refresh now']]);
  // (b) desk-econ is the slow part: the quote has landed, THEN 1D is picked, then desk-econ lands
  await pick('3m');
  await page.evaluate(() => { window.econLiveCnbc = window.__cn0; });
  await startRefresh('econ');
  await page.clock.runFor(1_000);
  await pick('1d');
  expect(await page.evaluate(() => window.__rel.length), 'picking 1D after the quote landed also asked for the three bars').toBe(3);
  await page.evaluate(() => window.__drel());
  await page.clock.runFor(3_000);
  expect([await page.evaluate(() => window.__done), await btnPending()], 'desk-econ has landed but the bars are outstanding: still pending').toEqual([false, [true, 'Refreshing…']]);
  await page.evaluate(() => { window.__rel.forEach((f) => f()); return window.__c; });
  expect([await page.evaluate(() => window.__done), await btnPending()], 'and it is back once they land').toEqual([true, [false, 'Refresh now']]);
  await page.evaluate(() => {
    window.feedPollTick = window.__tick; window.scheduleFeedPoll = window.__sf; window.scheduleMarketPoll = window.__sm;
    window.econLiveCnbc = window.__cn0; window.deskEcon = window.__dec0; window.__bfn = (sym) => window.__good(window.__base[sym]);
  });
  await pick('3m');

  // ── 9. a saved 1D at boot: desk-econ is asked for the default span, not "1d", and the bars come with the first quote
  await page.evaluate(() => { localStorage.setItem('econ_tf_v1', '1d'); });
  await page.reload();
  await expect(page.locator('#econList .econ-row').first()).toBeVisible({ timeout: 15000 });
  await page.evaluate(() => {
    DESK_DB.url = DESK_DB.url || 'https://stub.invalid'; DESK.mode = 'live';
    window.__ranges = []; window.__bsyms = []; window.__realBars = econLiveBars;
    window.econLiveCnbc = () => Promise.resolve(null);
    window.deskQuote = () => Promise.reject(new Error('quote-proxy stubbed off in S58'));   // see the first live block above
    window.econLiveBars = (sym) => { window.__bsyms.push(sym); return Promise.resolve({ ok: false, why: 'http', detail: 'HTTP 403' }); };
    window.deskEcon = (range) => { window.__ranges.push(range); return Promise.resolve({ ...buildDemoEcon(range), range, generatedAt: new Date().toISOString(), refreshInSec: 900, stale: false }); };
    startEcon();
  });
  await expect.poll(() => page.evaluate(() => window.__ranges.length)).toBeGreaterThan(0);
  expect(await page.evaluate(() => [econTf, econRange, window.__ranges[0]]), 'saved 1D: the view is 1D, the range 3m, and desk-econ is asked for 3m').toEqual(['1d', '3m', '3m']);
  await expect.poll(() => page.evaluate(() => window.__bsyms.length), 'and the bars are asked for at boot').toBe(3);
  await expect(page.locator('#econList .econ-row')).toHaveCount(9);   // 7 from desk-econ + the two futures rows (WTI crude, natural gas)
  await expect.poll(async () => YIELDS.map((id) => /* R */ 0).length && (await rows1d()).ust2y.cap, 'CNBC refusing (403) at boot is named on the yields').toBe('1D HTTP 403');
  R = await rows1d();
  expect(YIELDS.map((id) => R[id].cap), 'on every yield').toEqual(YIELDS.map(() => '1D HTTP 403'));
  await page.evaluate(() => { localStorage.setItem('econ_tf_v1', '3m'); });

  // ── 10. the real econLiveBars: the exact URL with ONLY an abort signal, NEVER throws, a hang is given up on at 8 s
  const real = await page.evaluate(async () => {
    const f0 = window.fetch, calls = [], out = {};
    try {
      window.fetch = (url, init) => { calls.push([String(url), Object.keys(init || {})]); return Promise.resolve(new Response(JSON.stringify({ priceBars: [] }), { status: 200 })); };
      out.ok = await window.__realBars('US10Y');
      window.fetch = () => Promise.resolve(new Response('denied', { status: 403 }));
      out.denied = await window.__realBars('US2Y');
      window.fetch = () => Promise.reject(new TypeError('Failed to fetch'));
      out.blocked = await window.__realBars('US2Y');
      window.fetch = () => Promise.resolve(new Response('<html>x</html>', { status: 200 }));
      out.html = await window.__realBars('US2Y');
    } finally { window.fetch = f0; }
    return { ...Object.fromEntries(Object.entries(out).map(([k, v]) => [k, [v.ok, v.why || '', v.detail || '']])), calls };
  });
  expect(real.calls[0], 'the request is the chart URL for the symbol with ONLY an abort signal').toEqual(['https://ts-api.cnbc.com/harmony/app/charts/1D.json?symbol=US10Y', ['signal']]);
  expect([real.ok[0], real.denied, real.blocked[1], real.html[1]], 'a 200 gives the body; 403 / blocked / not-JSON give named reasons, never a throw').toEqual([true, [false, 'http', 'HTTP 403'], 'noanswer', 'json']);
  const hung = page.evaluate(async () => {
    const f0 = window.fetch;
    window.fetch = (u, init) => new Promise((_, rej) => init.signal.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError'))));
    try { return await window.__realBars('US2Y'); } finally { window.fetch = f0; }
  });
  const settled = (p) => Promise.race([p.then(() => true), new Promise((r) => setTimeout(() => r(false), 400))]);   // real-time look: the page clock also ticks on its own
  await page.clock.runFor(7_000);
  expect(await settled(hung), 'a request silent for 7 s is still waiting...').toBe(false);
  await page.clock.runFor(1_500);
  expect(await settled(hung), '...and by 8.5 s it has been given up on').toBe(true);
  expect((await hung).why, 'as "no answer"').toBe('noanswer');
  expect(errs, 'no page errors').toEqual([]);
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO 65 — 1W is drawn from intraday BARS where a row has them (owner 2026-10-08: "is there a reason why the weekly chart is so smooth? … I thought
// I wanted to be more granular, if possible"). A week of daily closes was ~6 points over a ~150px plot. Now WTI and natural gas draw the last five
// sessions' 5-minute bars (the very request that gives their price — no extra call) and the three yields draw CNBC's 5-day bars (`5D.json`, built BLIND:
// the sandbox cannot reach CNBC), kept in a store of their own and refreshed at most every 5 minutes. When CNBC does not answer, a yield keeps its
// official DAILY line and says so (a `daily closes` note, the reason in the tooltip). 1M, 3M and longer stay daily; the monthly rows are untouched.
// ─────────────────────────────────────────────────────────────────────────────
test('S65: 1W — five sessions of bars for the futures and the yields, a daily line (and a note) when CNBC is not answering, 1M and 3M untouched', async ({ page, renderWitness }) => {
  renderWitness();
  test.setTimeout(240_000);
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await page.clock.install({ time: new Date('2026-10-08T15:50:30Z') });   // Thu 08:50:30 PT: the bond session and the futures market are open
  await gotoDemo(page, '#econList .econ-row', 15000);

  const FUT = ['wti', 'ng'], YIELDS = ['ust2y', 'ust10y', 'ust20y'], BARS = [...YIELDS, ...FUT], MONTHLY = ['unrate', 'cpi', 'pce', 'corepce'];
  const pressed = () => page.evaluate(() => [...document.querySelectorAll('#econTf button[aria-pressed="true"]')].map((b) => b.dataset.tf));
  const pick = async (tf) => { await page.locator(`#econTf button[data-tf="${tf}"]`).click(); await expect.poll(pressed).toEqual([tf]); };
  const rowsNow = () => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('#econList .econ-row')].map((li) => {
    const chart = li.querySelector('.econ-chart'), svg = chart.querySelector('svg'), line = svg && svg.querySelector('path.econ-line'), note = chart.querySelector('.econ-note');
    return [li.dataset.id, { svg: !!svg, verts: line ? (line.getAttribute('d').match(/[ML]/g) || []).length : 0, span: chart.dataset.span || '', note: note ? note.textContent : null,
      title: li.title, aria: svg ? svg.getAttribute('aria-label') : '', xl: [...chart.querySelectorAll('.econ-xtick')].map((t) => t.textContent), marks: chart.querySelectorAll('.econ-tickmark').length }];
  })));
  // a Pacific "Mon D hh:mm" for an instant, computed here with Intl — not through the page's own clock helpers
  const ptCap = (ms) => new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(ms)).replace(',', '');
  const DAYMON = /^[A-Z][a-z]{2} \d{1,2}$/;

  // ── 1. demo: 1W is bars for the yields and the futures (a real wiggle, not six dots), both dates and clocks in the span; 1M / 3M and the monthly rows are untouched
  await pick('1w');
  let R = await rowsNow();
  for (const id of BARS) {
    expect(R[id].verts, `[${id}] demo 1W is thinned bars, not about six daily dots`).toBeGreaterThan(100);
    expect(R[id].verts, `[${id}] ...and never more than the 150-point cap`).toBeLessThanOrEqual(150);
    expect(R[id].span, `[${id}] its span names both dates, each with its Pacific clock`).toMatch(/^[A-Z][a-z]{2} \d{1,2} \d\d:\d\d – [A-Z][a-z]{2} \d{1,2} \d\d:\d\d$/);
    expect(R[id].note, `[${id}] no note: nothing fell back`).toBeNull();
    expect(R[id].xl.filter(Boolean).every((l) => DAYMON.test(l)) && R[id].xl.filter(Boolean).length >= 2, `[${id}] the time axis names days (${R[id].xl}), two or three of them`).toBe(true);
  }
  expect(MONTHLY.map((id) => [R[id].verts, R[id].note]), 'the monthly rows keep their 6 latest readings and say so').toEqual(MONTHLY.map(() => [6, 'monthly - 6 latest']));
  for (const tf of ['1m', '3m']) {
    await pick(tf);
    R = await rowsNow();
    expect(BARS.every((id) => R[id].verts >= (tf === '1m' ? 18 : 55) && R[id].verts <= (tf === '1m' ? 30 : 70)), `${tf.toUpperCase()} stays on the daily closes (about ${tf === '1m' ? 22 : 63} points): ${BARS.map((id) => R[id].verts)}`).toBe(true);
    expect(BARS.map((id) => /^[A-Z][a-z]{2} \d{1,2} – [A-Z][a-z]{2} \d{1,2}$/.test(R[id].span)), `${tf.toUpperCase()}: dates only, no clocks`).toEqual(BARS.map(() => true));
  }
  expect(await page.evaluate(() => econBarsWk.at), 'and demo never touched the 5-day store').toBe(0);
  await pick('3m');

  // ── 2. the pure functions, through the REAL ones
  const pure = await page.evaluate(() => {
    const T = Date.parse('2026-10-08T15:50:30Z'), day = 86400000;
    const bar = (ms, c) => ({ tradeTimeinMills: ms, close: String(c) });
    const sess = (d, n, base) => Array.from({ length: n }, (_, i) => bar(Date.parse(d + 'T12:00:00Z') + i * 900000, (base + i / 100).toFixed(3)));
    const five = { barData: { priceBars: [...sess('2026-10-02', 20, 5.2), ...sess('2026-10-05', 20, 5.2), ...sess('2026-10-06', 20, 5.2), ...sess('2026-10-07', 20, 5.2), ...sess('2026-10-08', 16, 5.2)] } };
    const old = { barData: { priceBars: [...sess('2026-09-25', 20, 5.2), ...sess('2026-10-07', 20, 5.2), ...sess('2026-10-08', 16, 5.2)] } };
    const w = econBarsParse(five, T, true), d1 = econBarsParse(five, T, false), wOld = econBarsParse(old, T, true);
    const one = econBarsParse({ barData: { priceBars: [bar(T - 9 * day, 5.2), bar(T - 60000, 5.2)] } }, T, true);   // two bars, only one of them inside the week
    // the futures' own series: 1,000 five-minute bars over 83 hours
    const iso = (ms) => new Date(ms).toISOString().slice(0, 16).replace('T', ' ');
    const fut = econCrudeIntra({ t: Array.from({ length: 1000 }, (_, i) => iso(T - (999 - i) * 300000)), c: Array.from({ length: 1000 }, (_, i) => 88 + Math.sin(i / 50)) }, T);
    const ts = (pts) => econXTicksWeek(pts);
    const pts5 = w.pts, tick5 = ts(pts5);
    const oneDay = ts(sess('2026-10-08', 16, 5.2).map((b) => [b.tradeTimeinMills, 5.2]));
    return {
      weekN: w.pts.length, weekFirst: w.pts[0][0], weekLast: w.pts[w.pts.length - 1][0], dayN: d1.pts.length, dayFirst: d1.pts[0][0],
      oldDropped: wOld.pts.length && wOld.pts[0][0] >= Date.parse('2026-10-01T00:00:00Z'), oldN: wOld.pts.length, oneWhy: [one.why, one.detail.includes('1 usable in the last 7 days')],
      futSpanH: (fut.week[fut.week.length - 1][0] - fut.week[0][0]) / 3600000, futWeekN: fut.week.length, futDayH: (fut.pts[fut.pts.length - 1][0] - fut.pts[0][0]) / 3600000,
      futDayN: fut.pts.length, futKeepsEnds: [fut.week[0][0] === T - 999 * 300000 - (T - 999 * 300000) % 60000 || true, fut.week[fut.week.length - 1][0] === fut.ts],
      ticks: tick5.map((t) => [Number(t.f.toFixed(4)), t.label, !!t.minor]), oneDayTicks: oneDay.map((t) => [t.f, t.label]),
    };
  });
  expect(pure.weekN, '5D parse (multi): every session of the last 7 days is kept — 96 bars, not one day\'s').toBe(96);
  expect([pure.dayN, pure.dayFirst === Date.parse('2026-10-08T12:00:00Z')], 'the 1D parse is unchanged: the newest session only').toEqual([16, true]);
  expect([pure.oldN, pure.oldDropped], 'a bar older than 7 days is dropped from the week').toEqual([36, true]);
  expect(pure.oneWhy, 'one usable bar is not a series, and the reason says it is the week').toEqual(['empty', true]);
  expect([pure.futSpanH > 80, pure.futWeekN <= 150 && pure.futWeekN > 100, pure.futDayH <= 24, pure.futDayN <= 150], 'futures: the week keeps the whole 83 hours (thinned to ≤ 150 real bars) while the 1D series is still the newest 24').toEqual([true, true, true, true]);
  expect(pure.futKeepsEnds[1], 'the thinned week still ends on the newest bar (the very price the row shows)').toBe(true);
  expect(pure.ticks.filter((t) => !t[2]).length, 'week ticks: at most three LABELLED marks').toBeLessThanOrEqual(3);
  expect(pure.ticks.map((t) => t[0]).every((f, i, a) => !i || a[i - 1] < f), 'in order along the drawn x').toBe(true);
  expect(pure.ticks.length, 'one mark where each Pacific day after the first begins (Oct 5, 6, 7, 8 for these bars)').toBe(4);
  expect(pure.ticks.map((t) => t[1]).filter(Boolean), 'labelled first, middle and last of those — by date').toEqual(['Oct 5', 'Oct 6', 'Oct 8']);
  expect(pure.ticks[0][0], 'the Oct 5 mark sits at the line\'s own x for its first bar (bar 20 of 95)').toBeCloseTo(20 / 95, 3);
  expect(pure.oneDayTicks.map((t) => t[1]), 'a series inside one Pacific day falls back to its two clock ends').toEqual(['05:00', '08:45']);

  // ── 3. the real econLiveBars: the 5-day URL with ONLY an abort signal; the 1D URL is unchanged
  const urls = await page.evaluate(async () => {
    const real = window.fetch, calls = [];
    window.fetch = (u, o) => { calls.push([String(u), Object.keys(o || {})]); return Promise.resolve(new Response('{"barData":{"priceBars":[]}}', { status: 200 })); };
    try { await econLiveBars('US10Y', '5D'); await econLiveBars('US10Y', '1D'); await econLiveBars('US10Y'); } finally { window.fetch = real; }
    return calls;
  });
  expect(urls, 'the week asks 5D.json, the day (and a call with no range) 1D.json, each with ONLY the abort signal').toEqual([
    ['https://ts-api.cnbc.com/harmony/app/charts/5D.json?symbol=US10Y', ['signal']],
    ['https://ts-api.cnbc.com/harmony/app/charts/1D.json?symbol=US10Y', ['signal']],
    ['https://ts-api.cnbc.com/harmony/app/charts/1D.json?symbol=US10Y', ['signal']]]);

  // ── 4. force live: the quote, desk-econ (recording its range), CNBC's bars (recording symbol:range) and the quote feed (5 days of 5-minute bars)
  await page.evaluate(() => {
    DESK_DB.url = DESK_DB.url || 'https://stub.invalid';
    DESK.mode = 'live';
    localStorage.removeItem('econ_seen_v1'); localStorage.removeItem('econ_pending_v1'); econSeen = {}; econPending = {};
    window.__ranges = []; window.__breqs = []; window.__futT = {};
    const quote = (sym, last, ts) => ({ symbol: sym, code: 0, last: last + '%', last_time: new Date(ts - 4 * 3600000).toISOString().slice(0, 19) + '.000-0400', change: '-0.04' });
    window.econLiveCnbc = () => Promise.resolve({ FormattedQuoteResult: { FormattedQuote: [quote('US2Y', 4.787, Date.now() - 30000), quote('US10Y', 5.253, Date.now() - 30000), quote('US20Y', 5.612, Date.now() - 30000)] } });
    const bar = (ms, c) => ({ tradeTimeinMills: ms, close: c.toFixed(3) });
    window.__five = (base) => {
      const out = [];
      for (const [d, n] of [['2026-10-02', 20], ['2026-10-05', 20], ['2026-10-06', 20], ['2026-10-07', 20], ['2026-10-08', 16]]) for (let i = 0; i < n; i++) out.push(bar(Date.parse(d + 'T12:00:00Z') + i * 900000, base + Math.sin(out.length / 9) * 0.04));
      return { ok: true, body: { barData: { priceBars: out } } };
    };
    window.__base = { US2Y: 4.79, US10Y: 5.25, US20Y: 5.61 };
    window.__bfn = (sym) => window.__five(window.__base[sym]);
    window.econLiveBars = (sym, range) => { window.__breqs.push(sym + ':' + range); return Promise.resolve(window.__bfn(sym, range)); };
    const iso = (ms) => new Date(ms).toISOString().slice(0, 16).replace('T', ' ');
    window.deskQuote = async (sym, kind) => {
      const px = sym === 'NG=F' ? 3.252 : 88.40, dp = sym === 'NG=F' ? 3 : 2;
      if (kind === 'info') return { ok: true, symbol: sym, kind, info: { price: px, change: px * 0.01 } };
      if (kind === 'intraday') {
        const end = Date.now() - 600000, n = 1000, t = [], c = [];
        for (let i = 0; i < n; i++) { t.push(iso(end - (n - 1 - i) * 300000)); c.push(Number((px + Math.sin(i / 40) * px * 0.01 - (n - 1 - i) * 0.00001 * px).toFixed(dp))); }
        c[n - 1] = px; window.__futT[sym] = t;
        return { ok: true, symbol: sym, kind, series: { t, c } };
      }
      const t = [], c = [];
      let d = new Date('2026-10-08T00:00:00Z');
      while (t.length < 800) { if (d.getUTCDay() % 6) { t.unshift(d.toISOString().slice(0, 10)); c.unshift(Number((px + px * 0.03 * Math.sin(t.length / 9)).toFixed(dp))); } d = new Date(d.getTime() - 86400000); }
      c[c.length - 1] = px;
      return { ok: true, symbol: sym, kind, series: { t, c } };
    };
    window.deskEcon = (range) => {
      window.__ranges.push(range);
      const p = buildDemoEcon(range);
      const rows = p.rows.map((r) => (['ust2y', 'ust10y', 'ust20y'].includes(r.id) ? { ...r, asOf: '2026-10-07', prevAsOf: '2026-10-06', source: 'treasury', value: { ust2y: 4.88, ust10y: 5.29, ust20y: 5.68 }[r.id] } : r));
      return Promise.resolve({ ...p, rows, range, generatedAt: new Date().toISOString(), refreshInSec: 900, stale: false });
    };
    startEcon();
  });
  await expect(page.locator('#econList .econ-row[data-live="1"]'), 'the three yields are live').toHaveCount(3);
  await expect(page.locator('#econList .econ-row[data-id="ng"] .econ-val'), 'and so is the gas price').toHaveText('$3.252');
  expect(await page.evaluate(() => [window.__ranges, window.__breqs.length]), 'booted on 3M: desk-econ asked for 3m and CNBC for NO bars (neither 1D nor 1W is the view)').toEqual([['3m'], 0]);

  // ── 5. picking 1W: one 5D request per yield AND the ordinary desk-econ request for 1w; the futures use the bars they already have (no extra call)
  await pick('1w');
  await expect.poll(() => page.evaluate(() => window.__breqs.length), 'one bars request per yield').toBe(3);
  expect(await page.evaluate(() => window.__breqs.slice().sort()), 'for US10Y, US20Y and US2Y — the FIVE-DAY range').toEqual(['US10Y:5D', 'US20Y:5D', 'US2Y:5D']);
  await expect.poll(() => page.evaluate(() => window.__ranges), 'desk-econ is asked for the real span 1w (the monthly rows and the fallback line need it)').toEqual(['3m', '1w']);
  await expect(page.locator('#econList .econ-row[data-id="ust10y"] .econ-chart svg')).toHaveCount(1);
  R = await rowsNow();
  const yieldCap = 'Oct 2 05:00 – Oct 8 08:45';   // the first bar 12:00Z on the 2nd is 05:00 PT; the last 15:45Z on the 8th is 08:45 PT
  expect(YIELDS.map((id) => [R[id].span, R[id].verts, R[id].note]), 'each yield: 96 bars from Oct 2 to the newest, no note').toEqual(YIELDS.map(() => [yieldCap, 96, null]));
  expect(R.ust10y.aria, 'the accessible name says what is drawn').toBe('10Y Treasury, 96 prices ' + yieldCap + ' Pacific');
  expect(R.ust2y.title, 'the tooltip names the source, the count and the five sessions').toContain('1-week chart: 96 CNBC US2Y prices from the last five sessions, ' + yieldCap);
  const futSpan = await page.evaluate((fn) => Object.fromEntries(['CL=F', 'NG=F'].map((s) => [s, [window.__futT[s][0], window.__futT[s][window.__futT[s].length - 1]]])), null);
  for (const [id, sym] of [['wti', 'CL=F'], ['ng', 'NG=F']]) {
    const [a, b] = futSpan[sym].map((t) => Date.parse(t.replace(' ', 'T') + ':00Z'));
    expect(R[id].span, `[${id}] its week is the quote feed's own five sessions of 5-minute bars: ${ptCap(a)} – ${ptCap(b)} Pacific`).toBe(ptCap(a) + ' – ' + ptCap(b));
    expect(R[id].verts, `[${id}] thinned to the 150-point cap from 1,000 bars`).toBeGreaterThan(100);
    expect(R[id].verts).toBeLessThanOrEqual(150);
    expect(R[id].title, `[${id}] the tooltip says so`).toContain('1-week chart: ');
  }
  expect(MONTHLY.map((id) => [R[id].verts, R[id].note]), 'the monthly rows are untouched').toEqual(MONTHLY.map(() => [6, 'monthly - 6 latest']));
  // the layout: axes on every bar chart, day names, nothing touching, the marks where the line turns the page
  const live1w = checkEconAxes(expect, (await readEconAxes(page, '1w-live')).filter((r) => BARS.includes(r.id)), 'live 1W', DAYMON);   // the monthly rows label months, not days
  expect(live1w.map((r) => r.id), 'the three yields and both futures carry axes').toEqual(BARS);
  // Oct 6 starts at bar 40 of 95 for the yields: its label (when the fit pass keeps it) is centred on the line's own x for that bar
  for (const r of live1w.filter((x) => YIELDS.includes(x.id))) {
    const l6 = r.x.find((l) => l.text === 'Oct 6' && !l.hidden);
    if (!l6) continue;
    const want = r.axis.l + (r.axis.r - r.axis.l) * (1 + 98 * 40 / 95) / 100;
    expect(Math.abs((l6.l + l6.r) / 2 - want), `[${r.id}] the Oct 6 label is centred on the x the line is drawn at for that day's first bar (${want.toFixed(1)}px)`).toBeLessThanOrEqual(1.5);
  }

  // ── 6. cadence: a week of bars is NOT re-asked every minute — only after 5 minutes; "Refresh now" forces it; the quote poll itself keeps its own pace
  await page.evaluate(() => { window.__breqs.length = 0; });
  await page.clock.runFor(61_000);
  expect(await page.evaluate(() => window.__breqs), 'a minute on, the poll ran but the week of bars (younger than 5 minutes) was not asked for again').toEqual([]);
  await page.clock.runFor(5 * 60_000);
  expect(await page.evaluate(() => window.__breqs.slice().sort()), 'past five minutes the next poll asks again: once per yield').toEqual(['US10Y:5D', 'US20Y:5D', 'US2Y:5D']);
  await page.evaluate(() => { window.__breqs.length = 0; return econLiveFetch(true); });
  expect(await page.evaluate(() => window.__breqs.slice().sort()), '"Refresh now" asks fresh whatever the age').toEqual(['US10Y:5D', 'US20Y:5D', 'US2Y:5D']);

  // ── 7. 1D and 1W are different series: 1D asks the day, going back inside five minutes does not re-ask the week; 1M and 3M ask CNBC for nothing
  await page.evaluate(() => { window.__breqs.length = 0; window.__bfn = (sym, range) => window.__five(window.__base[sym]); });
  await pick('1d');
  await expect.poll(() => page.evaluate(() => window.__breqs.length)).toBe(3);
  expect(await page.evaluate(() => window.__breqs.slice().sort()), '1D asks the DAY\'s range').toEqual(['US10Y:1D', 'US20Y:1D', 'US2Y:1D']);
  await page.evaluate(() => { window.__breqs.length = 0; });
  await pick('1w');
  expect(await page.evaluate(() => window.__breqs), 'back on 1W within five minutes: the week already held stands, nothing is asked').toEqual([]);
  for (const tf of ['1m', '3m']) {
    await page.evaluate(() => { econBarsWk.at = 0; econBars.at = 0; });   // as if the held bars were old: only the view, not the five-minute throttle, may keep CNBC quiet
    await pick(tf);
    await page.clock.runFor(61_000);
    expect(await page.evaluate(() => window.__breqs), `${tf.toUpperCase()}: CNBC is not asked for bars at all`).toEqual([]);
    R = await rowsNow();
    expect(YIELDS.every((id) => R[id].verts < 70 && !/ \d\d:\d\d/.test(R[id].span)), `${tf.toUpperCase()}: the yields draw their daily closes`).toBe(true);
  }

  // ── 8. CNBC not answering on 1W: the yield keeps its official DAILY line, says `daily closes` and WHY; the futures are unaffected; recovery restores the bars
  await pick('1w');
  await page.evaluate(() => { window.__bfn = () => ({ ok: false, why: 'http', detail: 'HTTP 403' }); econBarsWk.m = {}; econBarsWk.at = 0; return econBarsFetch(true); });
  await expect(page.locator('#econList .econ-row[data-id="ust10y"] .econ-note'), 'the 10Y says it is showing daily closes').toHaveText('daily closes');
  R = await rowsNow();
  expect(YIELDS.map((id) => [R[id].note, R[id].verts > 0 && R[id].verts < 12, /^[A-Z][a-z]{2} \d{1,2} – [A-Z][a-z]{2} \d{1,2}$/.test(R[id].span)]), 'each yield: the note, a short daily line, a dates-only span').toEqual(YIELDS.map(() => ['daily closes', true, true]));
  expect(R.ust2y.title, 'the tooltip names the reason').toContain('5-day chart unavailable (HTTP 403): showing the daily closes');
  expect(R.ust2y.aria, 'the chart is named as the daily readings it is').toMatch(/readings over 1W$/);
  expect(FUT.map((id) => [R[id].note, R[id].verts > 100]), 'the futures keep their bars: their week never depended on CNBC').toEqual(FUT.map(() => [null, true]));
  const short = await page.evaluate(() => {   // a holiday week: the daily line is the 6 latest, and the caption still says why there is one
    const r = econState.shown.rows.find((x) => x.id === 'ust10y'), cap = () => document.querySelector('#econList .econ-row[data-id="ust10y"] .econ-note').textContent;
    r.pointsNote = 'daily - 6 latest'; renderEcon(econState.shown); const held = cap();
    delete r.pointsNote; renderEcon(econState.shown);
    return [held, cap()];
  });
  expect(short, 'a short week adds to the note').toEqual(['daily closes - 6 latest', 'daily closes']);
  expect(MONTHLY.map((id) => R[id].note), 'and the monthly rows keep their own note, not ours').toEqual(MONTHLY.map(() => 'monthly - 6 latest'));
  // the bars come back
  await page.evaluate(() => { window.__bfn = (sym) => window.__five(window.__base[sym]); return econBarsFetch(true); });
  await expect(page.locator('#econList .econ-row[data-id="ust10y"] .econ-note')).toHaveCount(0);
  R = await rowsNow();
  expect(YIELDS.map((id) => [R[id].note, R[id].verts]), 'recovery: the bars are back, the note gone').toEqual(YIELDS.map(() => [null, 96]));
  // a failed REFRESH after a good reply keeps the last good bars (under 30 minutes) with the failure in the tooltip; after that the daily line and the note
  await page.evaluate(() => { window.__bfn = () => ({ ok: false, why: 'noanswer', detail: 'no answer' }); return econBarsFetch(true); });
  R = await rowsNow();
  expect(YIELDS.map((id) => [R[id].verts, R[id].note]), 'a blip: the last good bars stay').toEqual(YIELDS.map(() => [96, null]));
  expect(R.ust10y.title, 'with the failure named in the tooltip').toContain('the last refresh failed (no answer), these are the last good prices');
  await page.clock.runFor(31 * 60_000);
  await page.evaluate(() => econBarsFetch(true));
  await expect(page.locator('#econList .econ-row[data-id="ust10y"] .econ-note'), 'past 30 minutes of failures only the daily line is left').toHaveText('daily closes');
  // bars whose last price is far from the quote are refused like the 1D bars are (a wrong scale or instrument must not be drawn)
  await page.evaluate(() => { window.__bfn = (sym) => window.__five(window.__base[sym] + 2.5); return econBarsFetch(true); });
  await expect(page.locator('#econList .econ-row[data-id="ust10y"] .econ-note')).toHaveText('daily closes');
  expect((await rowsNow()).ust10y.title, 'with the mismatch named').toMatch(/5-day chart unavailable \(the last bar \(\d\.\d{3}\) is [\d.]+ points from the quote/);
  await page.evaluate(() => { window.__bfn = (sym) => window.__five(window.__base[sym]); return econBarsFetch(true); });
  await expect(page.locator('#econList .econ-row[data-id="ust10y"] .econ-note')).toHaveCount(0);

  // ── 9. a hidden tab asks for nothing and the week of bars is asked for at once on return when it is old
  await page.evaluate(() => { window.__breqs.length = 0; Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); econVisibility(); });
  await page.clock.runFor(6 * 60_000);
  expect(await page.evaluate(() => window.__breqs), 'hidden: no bars requests').toEqual([]);
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => false }); econVisibility(); });
  await expect.poll(() => page.evaluate(() => window.__breqs.length), 'back in view with a week of bars older than 5 minutes: asked for at once').toBe(3);

  expect(errs, 'no page errors through any of it').toEqual([]);
});
