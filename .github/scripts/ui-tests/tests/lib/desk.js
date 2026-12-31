// The desk suite's shared fixtures and helpers: the `test` every spec file uses (with the PIN guard), the console
// allowlist, and the helpers two or more spec files call. A helper only one file calls lives in that file.
// Not the kit's tests/lib/auth.js or fixtures.js, which this project does not take (.main/CI.md).

import { test as base, expect } from '@playwright/test';
import { takeTurn } from './turn.js';
import { fitProblems, FIT_INCOMPLETE } from './fit.js';

// ─────────────────────────────────────────────────────────────────────────────
// RENDER WITNESS — evidence that a test BODY started at its project's width (#348)
// ─────────────────────────────────────────────────────────────────────────────
// check-ui-viewports.js reads the run's JSON report. A result there proves a test
// was SCHEDULED in a project declaring a width; it does not prove a page was ever
// that wide, because a hook that throws before the body still leaves a result.
// This fixture is the stronger evidence. It yields a FUNCTION and records nothing
// at setup; the test body CALLS it as its first statement, and the call records
// `page.viewportSize()` on the result as a `rendered-viewport` annotation (once
// per test, however often it is called). Only code running inside the test
// callback can make that call, so a witness means the callback was ENTERED with
// the page at that width. The gate reports RENDERED for a width class only where
// such a witness carries a width inside that class. Ported from the upstream kit
// (Codex P2, PR #286 round 2) rather than left unimplemented: without it every
// scenario here is permanently SCHEDULED-only, and the stronger disposition
// check-ui-viewports.js carries never has anything to read.
//
// ⚠️ It records the width the body STARTS at. A setViewportSize() later in the
// body is not seen, which is why S4 keeps its own `viewport-override` marker.
// EVERY scenario below requests `renderWitness` AND calls `renderWitness();` as
// its first statement, BEFORE any skip/throw preamble — an honest failing or
// skipping body still entered the callback with a real page at that width, which
// is exactly what the witness attests. A test added later should do both.
/* PIN GUARD (desk_026, 2026-11-11). Every wrong PIN that reaches the live database now counts toward the desk-wide
   lockout (10 misses in an hour lock every PIN door, the owner's included, for an hour). Many scenarios force the page
   live with an invented PIN and leave DESK_DB.url pointing at the REAL project, so a single PR run sent dozens of fake
   PINs there and locked the owner out within its first half hour (measured 2026-11-11, the PR #366 run). This fixture
   runs for EVERY scenario: a request to the real backend that carries a `pin` which is not TEST_AUTH_CREDENTIAL itself
   is answered here with the refusal the server would give and never leaves the browser. S11's one deliberate miss is
   the only exception. A scenario's own `page.route` stub still wins (page routes take precedence over context routes). */
const LIVE_BACKEND = 'https://kwugzhyfjevzwgplhtsd.supabase.co';

const test = base.extend({
  /* ONE WEBKIT PROJECT AT A TIME (owner 2026-12-25). A WebKit worker waits here, before its first test, until no other
     WebKit worker of this run is alive (lib/turn.js has the measurement). Worker-scoped, so the wait happens once a
     worker and is not charged to a test: it has its own budget, longer than any project runs. The name carries the
     runner's process id, the parent of every worker, so two runs on one machine never wait on each other. */
  webkitTurn: [async ({ browserName }, use) => {
    const giveBack = browserName === 'webkit' ? await takeTurn(`desk-webkit-turn-${process.ppid}`) : null;
    await use();
    if (giveBack) await giveBack();
  }, { scope: 'worker', auto: true, timeout: 60 * 60_000 }],
  pinGuard: [async ({ context }, use, testInfo) => {
    const refuse = (route, body, status = 200) =>
      route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
    const body = (req) => { try { const j = req.postDataJSON(); return j && typeof j === 'object' ? j : null; } catch { return null; } };
    /* What the server counts. A PIN RPC counts ANY `pin` it is handed that is not a real PIN — null and '' included
       (desk_pin_who(null) is a miss: the probe proves it, and the forced-live scenarios send exactly that). desk-ask
       reads a null or '' PIN as an open, visitor question and checks nothing, so only a non-empty one counts there. */
    const spendsAMiss = (req, askFn) => {
      const j = body(req);
      if (!j || !('pin' in j)) return false;                                // no PIN sent: nothing is counted
      const pin = j.pin;
      if (askFn && (pin === null || pin === undefined || String(pin) === '')) return false;
      if (AUTH_CREDENTIAL && pin === AUTH_CREDENTIAL) return false;         // the real test PIN: a success, never counted
      return !/^S11:/.test(testInfo.title);                                 // S11's one deliberate miss passes
    };
    await context.route(`${LIVE_BACKEND}/rest/v1/rpc/desk_*`, (route) => {
      const req = route.request();
      if (req.method() !== 'POST' || !spendsAMiss(req, false)) return route.fallback();
      return refuse(route, /desk_chat_history$/.test(new URL(req.url()).pathname) ? [] : { ok: false });
    });
    await context.route(`${LIVE_BACKEND}/functions/v1/desk-ask`, (route) => {
      const req = route.request();
      if (req.method() !== 'POST' || !spendsAMiss(req, true)) return route.fallback();
      return refuse(route, { ok: false, error: 'PIN not recognized.' }, 401);
    });
    /* desk-watchlist asks for the PIN too since desk_029 (2026-11-16); like desk-ask it refuses a null or '' PIN without
       asking the database, so only a non-empty fake one would count. So do desk-layers and desk-options since 2026-12-29.
       Answered as a feed that is down, not with a 401: a real refusal makes the page forget its PIN and lock. */
    for (const fn of ['desk-watchlist', 'desk-layers', 'desk-options']) {
      await context.route(`${LIVE_BACKEND}/functions/v1/${fn}`, (route) => {
        const req = route.request();
        if (req.method() !== 'POST' || !spendsAMiss(req, true)) return route.fallback();
        return refuse(route, { ok: false, error: 'stubbed: a fake PIN' }, 503);
      });
    }
    /* And PROVE it: a scenario's own page route outranks this one, so a stub that calls route.continue() would send its
       fake PIN straight out. Any fake-PIN request answered by a real server (a response WITH a server address; a
       fulfilled route has none) fails the scenario at teardown, naming the call. */
    const leaks = [];
    const isLive = (u) => u.startsWith(`${LIVE_BACKEND}/rest/v1/rpc/desk_`) || u.startsWith(`${LIVE_BACKEND}/functions/v1/desk-ask`)
      || ['desk-watchlist', 'desk-layers', 'desk-options'].some((fn) => u.startsWith(`${LIVE_BACKEND}/functions/v1/${fn}`));
    const onResponse = async (res) => {
      const req = res.request();
      if (req.method() !== 'POST' || !isLive(req.url()) || !spendsAMiss(req, /\/functions\/v1\/desk-(ask|watchlist|layers|options)/.test(req.url()))) return;
      if (await res.serverAddr().catch(() => null)) leaks.push(new URL(req.url()).pathname);
    };
    context.on('response', onResponse);
    await use();
    context.off('response', onResponse);
    if (leaks.length) throw new Error(`PIN guard: ${leaks.length} fake PIN(s) reached the live backend (${[...new Set(leaks)].join(', ')}) — each one counts toward the desk lockout`);
  }, { auto: true }],
  /* LAYERS FEED STUB (2026-11-14, the switch shipped ON). Every live page load would otherwise fetch desk-layers' ~2 MB
     body from the real project (and, after the close, move its real sweep) — on every scenario that boots live, in four
     projects. It is answered here as "not ready" (the panel stays hidden), except for the live-only scenarios, which
     run against the deployed site in qa-live. S82 and S83 open their own pages (a new context) with their own stubs. */
  layersFeedStub: [async ({ context }, use, testInfo) => {
    if (!/live only/i.test(testInfo.title)) {
      for (const fn of ['desk-layers', 'desk-options']) {   /* both switches ship ON (desk-options since 2026-12-09): a live boot asks both */
        await context.route(`${LIVE_BACKEND}/functions/v1/${fn}`, (route) => route.fulfill({
          status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' },
          body: JSON.stringify({ ok: true, ready: false, target: '', done: 0, total: 0 }),
        }));
      }
    }
    await use();
  }, { auto: true }],
  renderWitness: async ({ page }, use, testInfo) => {
    // Records NOTHING at setup: the body's own call is the witness.
    let recorded = false;
    await use(() => {
      if (recorded) return;
      recorded = true;
      const vp = page.viewportSize();
      testInfo.annotations.push({ type: 'rendered-viewport',
        description: JSON.stringify(vp ? { width: vp.width, height: vp.height } : null) });
    });
  },
});

// ─────────────────────────────────────────────────────────────────────────────
// CREDENTIAL — TEST_AUTH_CREDENTIAL env var ONLY
// ─────────────────────────────────────────────────────────────────────────────
// This scenario file used to fall back to scraping CLAUDE.md for a "Valid test
// credential" line. This project's CLAUDE.md records the secret's NAME and never
// its value ("repo secret `TEST_AUTH_CREDENTIAL` (name only)"), so the scrape
// matched the table cell's first word and returned the string "repo" whenever
// the env var was unset — an invented value that S2/S10 then typed into the PIN
// box as though it were a real, merely wrong, credential: a confusing failure at
// best and a pass-by-luck at worst. Nothing here may invent a credential: with
// the secret absent the live-auth scenarios SKIP, saying why. An empty string
// (an unset GitHub secret exports as "") is absent too.
const AUTH_CREDENTIAL = (process.env.TEST_AUTH_CREDENTIAL ?? '').trim() || null;

const NO_CREDENTIAL = 'TEST_AUTH_CREDENTIAL is not set (a secret is never read from CLAUDE.md) — skipping the live-auth scenario';

/* Kept in step with playwright.config.js's baseURL — same env var, same
   default. Read here so a scenario can tell WHICH origin it is exercising,
   which is what separates a CI-only cross-origin refusal from a real one. */
const BASE_URL = process.env.APP_URL || 'https://akyachtsman.github.io/claude.trading/';

/* ── shared error allowlist ──────────────────────────────────────────────────
   S1 and S3 each grew their own copy of this, and on 2026-08-01 they drifted:
   S3's `pageerror` listener had no filter at all while its console twin had one,
   so the iphone project failed on errors Chromium was already dropping. The
   vocabulary and the pageerror rule live HERE now so there is one thing to
   change. Each scenario's console rule stays its own — S1 sweeps page load and
   S3 sweeps interactions, and they legitimately tolerate different breadth —
   but both are built from these constants rather than from re-typed literals. */
const FEED_ORIGIN = '.supabase.co/functions/v1/';

const FEED_CORS = /Access-Control-Allow-Origin|access control checks/i;

/* ONE optional third-party feed beside the desk's own (owner request 2026-10-01): the live 2Y/10Y/20Y come straight from the
   visitor's BROWSER to CNBC's quote service, because CNBC refuses every server. It is an unofficial endpoint and, from a CI runner
   or any blocked network, its refusal logs the same console errors a failed feed call does — which the app absorbs BY DESIGN (the
   rows show NOT LIVE). The 1D span adds its twin, CNBC's chart feed (`OPTIONAL_FEED_CHARTS`): S3 clicks every control, the 1D button
   included, and a CI runner is refused there too. Each is matched on its exact URL prefix and nothing wider: not CNBC's other hosts
   or pages, not a look-alike host, and not another URL that merely CARRIES a prefix inside its query string (S57 pins all four). A
   location URL must START with one (`optionalFeedUrl`); a message must hold one as a whole URL token — at the start or right after
   whitespace, a quote or an opening bracket (`optionalFeedInText`) — never after `=`, `?` or `/`. */
const OPTIONAL_FEED = 'https://quote.cnbc.com/quote-html-webservice/';

const OPTIONAL_FEED_CHARTS = 'https://ts-api.cnbc.com/harmony/app/charts/';

const OPTIONAL_FEEDS = [OPTIONAL_FEED, OPTIONAL_FEED_CHARTS];

const optionalFeedUrl = (u) => typeof u === 'string' && OPTIONAL_FEEDS.some((f) => u.startsWith(f));

const OPTIONAL_FEED_TOKEN = new RegExp(`(?:^|[\\s'"(])(?:${OPTIONAL_FEEDS.map((f) => f.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')).join('|')})`);

const optionalFeedInText = (s) => OPTIONAL_FEED_TOKEN.test(String(s || ''));

/* The TradingView embed probes motion sensors from inside its OWN nested
   sub-frame, which an `allow=` on the outer iframe cannot reach (tried in
   PR #78). Exact string only — never a blanket console mute. */
const BENIGN_CONSOLE = /Permissions policy violation: accelerometer is not allowed/i;

const OWN_ORIGIN = (() => { try { return new URL(BASE_URL).origin; } catch { return ''; } })();

/* The origin-based half of the rule below is enabled ONLY for a LOCAL test
   server — the http-server qa.yml runs against — and not merely for "any origin
   that isn't production" (Codex review). qa-live accepts an `app_url` override,
   so a staging or preview deploy would otherwise inherit the carve-out and a
   genuine quote-proxy CORS misconfiguration there would be swallowed. S14 would
   not catch it either: it proves the MARKET feed, not quote-proxy. */
const LOCAL_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(OWN_ORIGIN);

/* A blocked cross-origin call to the desk's own feed layer.

   One blocked fetch emits a PAIR and only the second names the URL:
     "Origin http://localhost:8080 is not allowed by Access-Control-Allow-Origin…"
     "…/functions/v1/quote-proxy due to access control checks."
   so a feed-origin test alone drops half of it. The first is matched on the
   REFUSED ORIGIN being the one this run is served from — quote-proxy's guard is
   an allowlist holding exactly the Pages origin, so a localhost run is SUPPOSED
   to be refused: the control working, not a defect.

   Deliberately strict, and the reason this is a predicate rather than a regex:
   a message must be CORS-PHRASED **and** name either the feed origin or a LOCAL
   test origin. Everything else still fails. In particular the own-origin half
   never extends to `Failed to load resource` — on a local server a genuinely
   broken asset reference reports the run's own origin too, and swallowing that
   would turn a missing script into a green run.

   `src` is the console location URL when there is one; pageerror carries none,
   which is why it is optional rather than a second predicate. Passing the two
   as one haystack is safe — both halves demand the CORS phrasing first. */
const benignCors = (text, src) => {
  const t = `${text || ''} ${src || ''}`;
  return FEED_CORS.test(text || '') &&
    (t.includes(FEED_ORIGIN) || optionalFeedUrl(src) || optionalFeedInText(text) || (LOCAL_ORIGIN && t.includes(OWN_ORIGIN)));
};

/* WebKit raises a blocked cross-origin fetch as a pageerror where Chromium only
   logs it, so this is the iphone project's half of the same rule. */
const benignPageError = (text) => benignCors(text);

/* NO SCENARIO MAY WRITE THE OWNER'S REAL ROSTER. The watchlist RPCs are PIN-free
   and carry the live DESK_DB.url, so a sweep that authenticates for real and
   clicks controls (S3, NAV/CTRL via gotoAndAuth) or a forced-live drag (S42)
   can reach a replace-all against the actual table in CI. Register BEFORE the
   page loads. Only the WRITE is answered here (`desk_set_watchlists*`); reads
   stay real, because S3 exercises them. Returns a live counter of the writes
   that were intercepted, so a scenario that can assert on it may.

   The same holds for the Ask panel's MODEL SWITCH (desk_021): `desk_set_ask_model`
   moves the model that answers EVERY question the production desk gets, visitors
   included. A sweep with a real credential reaches it only if that credential is
   the owner's — today the CI test credential is `is_test` and the database refuses
   it (the switch sits in its "failed" state, all three options disabled) — but that
   is ONE predicate in two SQL functions, and nothing else in CI would notice it
   going. So the write is answered here with a refusal and counted apart
   (`tierWrites`), whatever the credential. Reads stay real.

   And for the ⚙ SYSTEM PROMPT and the ⏱ SCHEDULED ASKS (`desk_save_system_prompt`,
   `desk_save_ask_schedule`, and the two older doors behind them): both are global — the prompt is what the owner's assistant
   is told, the schedule what `desk-cron-ask` runs AS THE OWNER — and until desk_024 is
   applied the CI test credential's PIN passes both. Answered here with a refusal (what
   the database answers that credential once desk_024 is live) and counted apart
   (`ownerWrites`), whatever the credential. Reads stay real. */
async function blockRosterWrites(page) {
  const blocked = { count: 0, tierWrites: 0, ownerWrites: 0 };
  await page.route('**/rest/v1/rpc/desk_set_watchlists*', (route) => {
    blocked.count++;
    return route.fulfill({ status: 200, contentType: 'application/json',
      body: JSON.stringify({ ok: true, version: null }) });
  });
  await page.route('**/rest/v1/rpc/desk_set_ask_model*', (route) => {
    blocked.tierWrites++;
    return route.fulfill({ status: 200, contentType: 'application/json',
      body: JSON.stringify({ ok: false }) });
  });
  for (const rpc of ['desk_save_system_prompt', 'desk_save_ask_schedule', 'desk_set_system_prompt', 'desk_set_ask_schedule']) {
    await page.route(`**/rest/v1/rpc/${rpc}*`, (route) => {
      blocked.ownerWrites++;
      return route.fulfill({ status: 200, contentType: 'application/json',
        body: JSON.stringify({ ok: false }) });
    });
  }
  return blocked;
}

async function gotoDemo(page, sel, timeout, settle = 0) {
  await page.goto('./?demo=1');
  await expect(page.locator(sel).first()).toBeVisible({ timeout });
  if (settle) await page.waitForTimeout(settle);
}

/** `wb_sticky_v1`'s positional `syms` array as stored (holes included). */
const storedSyms = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('wb_sticky_v1') || '{}').syms || []);

// ─────────────────────────────────────────────────────────────────────────────
// SHARED — load the app and authenticate if a real auth gate is present
// (mirrors the S3/S4 preamble: skips the test when gated with no credential, so
// the navigation/control invariants below never just exercise the login screen)
// ─────────────────────────────────────────────────────────────────────────────
// A live page in a fresh tab is LOCKED as a whole since 2026-11-15: this seeds the tab with an invented PIN (and its
// unlock time) and answers desk_login for it in the browser, so the desk boots unlocked and nothing reaches Supabase.
async function liveUnlockedStub(live) {
  await live.addInitScript(() => { try { sessionStorage.setItem('desk_pin', 'stub-pin'); sessionStorage.setItem('desk_pin_at', String(Date.now())); } catch {} });
  await live.route(`${LIVE_BACKEND}/rest/v1/rpc/desk_login`, r => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"ok":true}' }));
}

// LOCAL: S48 and S77 must not pass on a fit check that did not finish, and
// must not flake on one either. A FIT_INCOMPLETE line (lib/fit.js: a cold
// WebKit's first call can outrun the 2s cap) is retried ONCE, warm, with a
// longer cap; whatever that returns, incomplete included, is asserted.
async function fitChecked(locator) {
  const first = await fitProblems(locator);
  if (!first.some(p => p.startsWith(FIT_INCOMPLETE))) return first;
  return fitProblems(locator, { timeout: 5000 });
}

// Live-only scenarios (S10/S11) skip cleanly while the site is demo-only
// (empty DESK_DB in scripts/config.js — no backend to authenticate against).
async function liveBackendConfigured(page) {
  const res = await page.request.get('scripts/config.js');
  if (!res.ok()) return false;
  const src = await res.text();
  const m = src.match(/url:\s*'([^']*)'/);
  return Boolean(m && m[1]);
}

/* A stateful stand-in for the roster RPCs (desk_get/set_watchlists_pin since desk_029; the PIN-free `_open` doors before)
   and the desk-watchlist feed, seeded from whatever the demo panel is showing.
   Scenarios that force `DESK.mode = 'live'` and then DROP a tile, remove one or
   quick-add another have to install this first, for two reasons. The write
   controls funnel through wlMutate, whose RPCs are anon-callable and carry the
   real DESK_DB.url, so where the backend is reachable (CI) an un-stubbed drop
   REORDERS THE OWNER'S REAL ROSTER on every run. And with no backend a drop
   answers "Could not reach the desk" and commits nothing, so a test that never
   looks at the write cannot tell a drag that arranged the panel from one that
   drew a ghost and dropped it on the floor. `window.__rosterWrites` records every
   replace-all; `window.__roster` is the store those writes produced. */
async function installFakeRoster(page) {
  await page.evaluate(() => {
    const realFetch = window.fetch;
    const json = (o) => Promise.resolve(new Response(JSON.stringify(o),
      { headers: { 'content-type': 'application/json' } }));
    window.__roster = wlState.payload.lists.map(l => ({
      title: l.title, symbols: (l.symbols || l.rows.map(r => r.sym)).slice() }));
    window.__rosterWrites = [];
    window.fetch = (url, init) => {
      const u = String(url);
      if (u.endsWith('desk_get_watchlists_pin'))
        return json({ ok: true, version: 'v' + window.__rosterWrites.length,
          lists: window.__roster.map(l => ({ title: l.title, symbols: l.symbols.slice() })) });
      if (u.endsWith('desk_set_watchlists_pin')) {
        window.__roster = JSON.parse(init.body).new_lists
          .map(l => ({ title: l.title, symbols: (l.symbols || []).slice() }));
        window.__rosterWrites.push(window.__roster.map(l => ({ title: l.title, symbols: l.symbols.slice() })));
        return json({ ok: true, version: 'v' + window.__rosterWrites.length });
      }
      if (u.includes('/functions/v1/desk-watchlist')) {
        /* `window.__feedCap` (unset = no cap) mirrors the real feed, which prices only the first N UNIQUE symbols across the whole roster in
           roster order and reports the rest as missing — so the rendered rows can hold fewer symbols than the roster does. */
        const cap = window.__feedCap || Infinity;
        const quoted = new Set([...new Set(window.__roster.flatMap(l => l.symbols))].slice(0, cap));
        return json({ ok: true, range: wlTf, missing: [...new Set(window.__roster.flatMap(l => l.symbols))].filter(x => !quoted.has(x)),
          lists: window.__roster.map(l => ({
            title: l.title, symbols: l.symbols.slice(),
            rows: l.symbols.filter(sym => quoted.has(sym)).map(sym => ({ sym, last: 100, pct: 1, spark: [1, 2] })) })) });
      }
      return realFetch(url, init);
    };
  });
}

const rosterWrites = (page) => page.evaluate(() => (window.__rosterWrites || []).length);

// ── the Economy charts' AXES (owner 2026-10-01: "numbers across vertical and horizontal lines", on every range) ──────────────
// Read off the LIVE layout: for every drawn chart, the value axis (right of the plot) and the time axis (under it) with each label's
// box, text and whether the fit pass hid it, plus the svg and the gridlines. `lo`/`hi` are the extremes of the series the line is drawn
// from (read from the chart's own path-independent data: the payload row, or the demo bars on 1D) so a label's VALUE and HEIGHT can be
// checked against what is drawn rather than against itself.
async function readEconAxes(page, tf) {
  return page.evaluate((frame) => [...document.querySelectorAll('#econList .econ-row')].map((li) => {
    const chart = li.querySelector('.econ-chart'), svg = chart.querySelector('svg'), ax = chart.querySelector('.econ-axis'), ya = chart.querySelector('.econ-yaxis');
    if (!svg) return { id: li.dataset.id, drawn: false };
    const box = (e) => { const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom }; };
    const sr = box(svg), shown = econState.shown && econState.shown.rows.find((r) => r.id === li.dataset.id);
    const oil = Object.hasOwn(ECON_CRUDE, li.dataset.id);   // the crude-oil rows draw their own 24-hour bars (S63), not CNBC's
    const vals = frame === '1d' ? (oil ? buildDemoCrudeBars(li.dataset.id, Date.now()) : buildDemoBars(li.dataset.id)).map((p) => p[1])
      : frame === '1d-live' ? (oil ? ((econCrude.m[li.dataset.id] || {}).pts || []) : (econBars.m[li.dataset.id] ? econBars.m[li.dataset.id].pts : [])).map((p) => p[1])
      : frame === '1w-live' ? (oil ? ((econCrude.m[li.dataset.id] || {}).week || []) : (econBarsWk.m[li.dataset.id] ? econBarsWk.m[li.dataset.id].pts : [])).map((p) => p[1])
      : frame === '1w' && (oil || ['ust2y', 'ust10y', 'ust20y'].includes(li.dataset.id)) ? (oil ? buildDemoCrudeBars(li.dataset.id, Date.now(), true) : buildDemoBars(li.dataset.id, null, 5)).map((p) => p[1])   // the week of the yields and the futures is bars too (S65)
      : (shown && shown.points || []).map((p) => Number(p[1])).filter(Number.isFinite);
    return {
      id: li.dataset.id, cadence: li.dataset.cadence, drawn: true, svg: sr, chart: box(chart), axis: box(ax), span: chart.dataset.span || '',
      lo: Math.min(...vals), hi: Math.max(...vals), n: vals.length,
      y: [...ya.querySelectorAll('.econ-ytick')].map((t) => ({ text: t.textContent, hidden: getComputedStyle(t).visibility === 'hidden', ...box(t) })),
      grid: [...svg.querySelectorAll('.econ-grid')].map((g) => ({ t: box(g).t, hidden: getComputedStyle(g).visibility === 'hidden' })),
      x: [...ax.querySelectorAll('.econ-xtick')].map((t) => ({ text: t.textContent, hidden: getComputedStyle(t).visibility === 'hidden', ...box(t) })),
      desc: (document.getElementById(svg.getAttribute('aria-describedby') || '') || { textContent: null }).textContent, title: li.title, name: svg.getAttribute('aria-label'), srHidden: (() => { const d = document.getElementById(svg.getAttribute('aria-describedby') || ''); if (!d) return null; const r = d.getBoundingClientRect(); return r.width <= 2 && r.height <= 2; })(), axesHidden: [ax, ya].every((n) => n.getAttribute('aria-hidden') === 'true'),
      markX: [...ax.querySelectorAll('.econ-tickmark')].map((m) => { const r = m.getBoundingClientRect(); return (r.left + r.right) / 2; }), note: !!chart.querySelector('.econ-note'),
    };
  }), tf);
}

// `xlabel` is the pattern every VISIBLE time label of that span must match (a clock time, a day, a month, a year).
function checkEconAxes(expect, rows, label, xlabel) {
  const drawn = rows.filter((r) => r.drawn);
  expect(drawn.length, `${label}: charts are drawn`).toBeGreaterThan(0);
  for (const r of drawn) {
    const w = `${label} [${r.id}]`;
    // the axes are aria-hidden, so everything they say is said once in WORDS (Codex, PR #302): the chart's accessible DESCRIPTION (a visually hidden
    // node, the accessible NAME unchanged) and the row's tooltip both carry the span, every value label and every time label
    expect([r.axesHidden, r.srHidden], `${w}: both axes are aria-hidden and the description node is visually hidden`).toEqual([true, true]);
    const wordsOf = (txt) => [r.span, ...r.y.map((y) => y.text), ...r.x.map((l) => l.text)].filter((t) => !txt.includes(t));
    expect(wordsOf(r.desc || ''), `${w}: the accessible description names the span and every value and time label (${r.desc})`).toEqual([]);
    expect(r.title.includes(r.desc), `${w}: and so does the row's tooltip`).toBe(true);
    expect(r.name, `${w}: the accessible name is unchanged — it carries the point count and the span`).toMatch(/\d+ (readings|prices)/);
    // the time axis is exactly as wide as the line, directly under it — so a tick's position IS the line's x
    expect([Math.abs(r.axis.l - r.svg.l) <= 1, Math.abs(r.axis.r - r.svg.r) <= 1, r.axis.t >= r.svg.b - 5], `${w}: the time axis spans the plot, under it`).toEqual([true, true, true]);
    const vis = r.x.filter((l) => !l.hidden);
    expect(vis.length, `${w}: at least one time label survives the fit`).toBeGreaterThanOrEqual(1);
    for (const l of vis) {
      expect(l.text, `${w}: time label "${l.text}"`).toMatch(xlabel);
      expect(l.l >= r.axis.l - 1 && l.r <= r.axis.r + 1, `${w}: "${l.text}" is inside the axis (${l.l.toFixed(1)}–${l.r.toFixed(1)} in ${r.axis.l.toFixed(1)}–${r.axis.r.toFixed(1)})`).toBe(true);
      expect(l.t >= r.svg.b - 5, `${w}: "${l.text}" is under the plot`).toBe(true);
    }
    const byX = [...vis].sort((a, b) => a.l - b.l);
    for (let i = 1; i < byX.length; i++) expect(byX[i].l - byX[i - 1].r, `${w}: time labels "${byX[i - 1].text}" and "${byX[i].text}" do not touch`).toBeGreaterThanOrEqual(3);
    // the value axis: one to three round values, to the RIGHT of the line, each on the height the line draws that value at. A label the fit
    // pass hid (two values closer than a label is tall) takes its gridline with it, so the visible ones pair up in order.
    const yv = r.y.filter((y) => !y.hidden), gv = r.grid.filter((g) => !g.hidden);
    expect(yv.length >= 1 && yv.length <= 3, `${w}: one to three value labels (${yv.map((y) => y.text).join(' ')})`).toBe(true);
    expect(r.grid.length, `${w}: a gridline for every value`).toBe(r.y.length);
    expect(gv.length, `${w}: a visible gridline at every visible value label (and none without one)`).toBe(yv.length);
    const span = r.hi - r.lo, tol = (y0) => 0.5 * Math.pow(10, -((y0.split('.')[1] || '').length)) + 1e-9;   // half a unit of the label's own last decimal
    yv.forEach((y, i) => {
      const shownV = Number(y.text.replace('−', '-')), t = tol(y.text);
      expect(Number.isFinite(shownV), `${w}: "${y.text}" is a number`).toBe(true);
      expect(y.l >= r.svg.r - 1 && y.r <= r.chart.r + 1, `${w}: "${y.text}" sits right of the plot, inside the chart column`).toBe(true);
      // a label is either a round value at its own height, or — when no round step fits — the data's own minimum or maximum, rounded to the
      // row's decimals ("3.0" for 3.008) and drawn at THAT extreme's height: it must match one of those readings
      expect(shownV >= r.lo - t && shownV <= r.hi + t, `${w}: ${shownV} is within the data (${r.lo.toFixed(3)}–${r.hi.toFixed(3)})`).toBe(true);
      if (span > 0) {
        const yOf = (c) => r.svg.t + (32 - 3 - (c - r.lo) / span * 26) / 32 * (r.svg.b - r.svg.t);
        const reads = [shownV, r.lo, r.hi].filter((c) => Math.abs(c - shownV) <= t);
        const centre = (y.t + y.b) / 2;
        expect(Math.min(...reads.map((c) => Math.abs(centre - yOf(c)))), `${w}: "${y.text}" is on the height the line draws it at`).toBeLessThanOrEqual(1.6);
        expect(Math.min(...reads.map((c) => Math.abs(gv[i].t - yOf(c)))), `${w}: and so is its gridline`).toBeLessThanOrEqual(1.6);
      }
    });
    const byY = [...yv].sort((a, b) => a.t - b.t);
    for (let i = 1; i < byY.length; i++) expect(byY[i].t - byY[i - 1].b, `${w}: value labels do not touch`).toBeGreaterThanOrEqual(0);
  }
  return drawn;
}

export { expect, LIVE_BACKEND, test, AUTH_CREDENTIAL, NO_CREDENTIAL, BASE_URL, FEED_ORIGIN, FEED_CORS, OPTIONAL_FEED, OPTIONAL_FEED_CHARTS, OPTIONAL_FEEDS, optionalFeedUrl, OPTIONAL_FEED_TOKEN, optionalFeedInText, BENIGN_CONSOLE, OWN_ORIGIN, LOCAL_ORIGIN, benignCors, benignPageError, blockRosterWrites, gotoDemo, storedSyms, liveUnlockedStub, fitChecked, liveBackendConfigured, installFakeRoster, rosterWrites, readEconAxes, checkEconAxes };
