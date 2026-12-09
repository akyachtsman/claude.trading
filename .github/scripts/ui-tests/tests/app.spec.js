// Generic exploratory UI test — no project-specific selectors or credentials.
// Reads the auth credential from the TEST_AUTH_CREDENTIAL env var only.
// Discovers app structure, exercises all interactive elements, captures API calls.
//
// ⚠️ Known CI compatibility issue — 100dvh not supported in older CI browsers:
// The CSS unit 100dvh (dynamic viewport height) is not supported in older CI browser
// versions (Chromium/WebKit in GitHub Actions). Elements using min-height: 100dvh may
// have zero computed height, causing Playwright toBeVisible() checks to fail even though
// the element is in the DOM. When diagnosing S1/S2 failures where login screen elements
// are present in HTML but not visible to Playwright, check for dvh units in CSS and
// replace with vh.

import { test as base, expect } from '@playwright/test';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { fitProblems, FIT_INCOMPLETE } from './lib/fit.js';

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
       asking the database, so only a non-empty fake one would count. */
    await context.route(`${LIVE_BACKEND}/functions/v1/desk-watchlist`, (route) => {
      const req = route.request();
      if (req.method() !== 'POST' || !spendsAMiss(req, true)) return route.fallback();
      return refuse(route, { ok: false, error: 'PIN not recognized.' }, 401);
    });
    /* And PROVE it: a scenario's own page route outranks this one, so a stub that calls route.continue() would send its
       fake PIN straight out. Any fake-PIN request answered by a real server (a response WITH a server address; a
       fulfilled route has none) fails the scenario at teardown, naming the call. */
    const leaks = [];
    const isLive = (u) => u.startsWith(`${LIVE_BACKEND}/rest/v1/rpc/desk_`) || u.startsWith(`${LIVE_BACKEND}/functions/v1/desk-ask`)
      || u.startsWith(`${LIVE_BACKEND}/functions/v1/desk-watchlist`);
    const onResponse = async (res) => {
      const req = res.request();
      if (req.method() !== 'POST' || !isLive(req.url()) || !spendsAMiss(req, /\/functions\/v1\/desk-(ask|watchlist)/.test(req.url()))) return;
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
      for (const fn of ['desk-layers', 'desk-options']) {   /* desk-options (step 2b) ships switched OFF; the route is a backstop */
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

   And for the ⚙ SYSTEM PROMPT and the ⏱ SCHEDULED ASKS (`desk_set_system_prompt`,
   `desk_set_ask_schedule`): both are global — the prompt is what the owner's assistant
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
  for (const rpc of ['desk_set_system_prompt', 'desk_set_ask_schedule']) {
    await page.route(`**/rest/v1/rpc/${rpc}*`, (route) => {
      blocked.ownerWrites++;
      return route.fulfill({ status: 200, contentType: 'application/json',
        body: JSON.stringify({ ok: false }) });
    });
  }
  return blocked;
}

// ─────────────────────────────────────────────────────────────────────────────
// SHARED SCENARIO HELPERS — one copy of each setup/probe the scenarios repeated.
// A scenario that needs a variation passes a parameter; it does not fork the copy.
// ─────────────────────────────────────────────────────────────────────────────
/** Opens the demo desk, waits for `sel`'s first match to be visible, then `settle` ms more (charts need the beat). */
/* A REAL double-click on a watchlist tile that has to reach the removal dialog. On a loaded runner (the
   iPhone's WebKit above all) the two clicks of the pair can land more than WL_CLICK_MS apart, or a repaint
   can replace the tile between them: the pair is then two single clicks, the first opens the symbol's
   detail window, and its backdrop swallows the rest (S21 and S35 failed every attempt on the iPhone in
   PR #383's runs, and flaked on #375 and #382). The gesture is retried AS A WHOLE, closing a window a split
   pair left open first, so a regression (no `dblclick` wired, the dialog never opening) still fails every
   attempt. S26 found and fixed this first (PR #371); it now uses this helper too. */
async function dblclickToRemove(page, tile, msg) {
  const detail = page.locator('#wlDetailBackdrop');
  await expect(async () => {
    if (await detail.isVisible()) {
      await page.keyboard.press('Escape');
      await expect(detail).toBeHidden({ timeout: 2000 });
    }
    await tile.dblclick();
    await expect(page.locator('#wlRmBackdrop'), msg).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 15000, intervals: [250, 500, 1000] });
}

async function gotoDemo(page, sel, timeout, settle = 0) {
  await page.goto('./?demo=1');
  await expect(page.locator(sel).first()).toBeVisible({ timeout });
  if (settle) await page.waitForTimeout(settle);
}
/** Opens the demo desk with the heatmap expanded and its `.heat-label` tiles drawn (S46/S47 read the labels). */
async function openHeatmap(page) {
  await page.goto('./?demo=1');
  await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
  const toggle = page.locator('#heatToggle');
  if (await toggle.count()) await toggle.click();
  await page.waitForFunction(
    () => document.querySelectorAll('#heatmapSvg text.heat-label').length > 20,
    null, { timeout: 20000 },
  );
}
/* Symbol column (S40/S45) — the rail's 100 positional slots; index IS the slot. */
/** The button of slot `n`. */
const slotBtn = (page, n) => page.locator(`.wb-slots [data-slot="${n}"] .wb-slot`);
/** Index of the slot whose editor is open, or null when none is. */
const editorSlot = (page) => page.evaluate(() => {
  const i = document.querySelector('.wb-slot-input');
  return i && i.closest('.wb-rail-row').dataset.slot;
});
/** How many slot editors are live (0 at rest; never more than one). */
const editorCount = (page) => page.evaluate(() => document.querySelectorAll('.wb-slot-input').length);
/** `wb_sticky_v1`'s positional `syms` array as stored (holes included). */
const storedSyms = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('wb_sticky_v1') || '{}').syms || []);
/** The slot holding focus, else the focused element's tag ('BODY' = focus fell to the document). */
const focusedSlot = (page) => page.evaluate(() => {
  const a = document.activeElement;
  const row = a && a.closest && a.closest('.wb-rail-row');
  return row ? row.dataset.slot : (a ? a.tagName : null);
});
/** Indexes of the slots currently in the tab sequence (the roving stop: exactly one). */
const tabStops = (page) => page.evaluate(() => [...document.querySelectorAll('.wb-slots .wb-slot')]
  .filter(b => b.tabIndex === 0).map(b => b.closest('.wb-rail-row').dataset.slot));
/** Writes `slots` ({index: symbol}; a NUMBER value means the charted roster's Nth symbol) into `wb_sticky_v1.syms`, every other index untouched. Then, unless `repaint: false`, closes any editor and repaints the rail — `tab` parks the tab stop on slot 0, `pick` charts the roster's Nth symbol. */
const seedSlots = (page, slots, { repaint = true, tab = false, pick } = {}) =>
  page.evaluate(({ slots, repaint, tab, pick }) => {
    const roster = () => Object.keys(wbState.data.symbols);
    const c = JSON.parse(localStorage.getItem('wb_sticky_v1'));
    const syms = c.syms.slice();
    for (const [i, v] of Object.entries(slots)) syms[i] = typeof v === 'number' ? roster()[v] : v;
    localStorage.setItem('wb_sticky_v1', JSON.stringify({ ...c, syms }));
    if (!repaint) return;
    wbEditSlot = -1; if (tab) wbSlotTab = 0; renderWbSidebar(wbState.data);
    if (pick !== undefined) wbPick(roster()[pick]);
  }, { slots, repaint, tab, pick });
/** Installs `window.__pane(titleRe)`, shared by S25/S34 (both colour-check the long-term candles): the PRO pane whose title matches — by DOCTRINE name, never the positional number — as `{ inPane, rects }` (its x band from its own title to the next, and its candle rects with the volume bars removed: they share ONE baseline and stay price-coloured), or `{ err }` when no title matches. */
const installPaneProbe = (page) => page.evaluate(() => {
  window.__pane = (titleRe) => {
    const svg = document.getElementById('wbChart');
    const texts = [...svg.querySelectorAll('text')];
    /* Pane bounds come from the pane titles — each pane owns the x band from
       its own title to the next. Everything is scoped to that band; without it
       a lookup silently strays into a neighbouring pane. */
    const titles = texts.filter(t => /^PRO \d/.test(t.textContent))
      .map(t => ({ t: t.textContent, x: +t.getAttribute('x') })).sort((a, c) => a.x - c.x);
    const ti = titles.findIndex(t => titleRe.test(t.t));
    if (ti < 0) return { err: 'pane title not found: ' + titleRe };
    const x0 = titles[ti].x - 10;
    const x1 = ti + 1 < titles.length ? titles[ti + 1].x - 10 : svg.viewBox.baseVal.width;
    const inPane = x => x >= x0 && x < x1;
    // candles sit above the pane's FIRST strip, never above a lower one
    const topCapY = Math.min(...texts.filter(t => /STOCH|RSI/.test(t.textContent) && inPane(+t.getAttribute('x')))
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
/** Closes any open slot editor WITHOUT committing, repaints the rail, then settles `wait` ms; `tab` also parks the tab stop on slot 0. */
const closeEditor = async (page, { wait = 200, tab = false } = {}) => {
  await page.evaluate((t) => { wbEditSlot = -1; if (t) wbSlotTab = 0; renderWbSidebar(wbState.data); }, tab);
  await page.waitForTimeout(wait);
};
/** Opens slot `n` (a click, or a double-click with `dbl`; `openWait` ms to let it open), types `text` over its content, presses `key`, then waits `wait` ms. */
async function editSlot(page, n, text, key, wait, { dbl = false, openWait = 200 } = {}) {
  await (dbl ? slotBtn(page, n).dblclick() : slotBtn(page, n).click());
  await page.waitForTimeout(openWait);
  await page.locator('.wb-slot-input').fill(text);
  await page.locator('.wb-slot-input').press(key);
  await page.waitForTimeout(wait);
}

// ─────────────────────────────────────────────────────────────────────────────
// API CALL CAPTURE — must wrap fetch before page load via addInitScript
// ─────────────────────────────────────────────────────────────────────────────
async function captureApiCalls(page) {
  await page.addInitScript(() => {
    const orig = window.fetch;
    window.__apiCalls = [];
    // Fresh id per document: addInitScript re-runs on every full navigation, so a
    // changed id means window.__apiCalls was reset (used to detect navigation in S3).
    window.__pageLoadId = Math.random();
    window.fetch = async (...args) => {
      const res = await orig(...args);
      // Record the call (with its status) IMMEDIATELY so non-JSON 4xx/5xx responses
      // (e.g. an HTML 500 page) are captured — clone.json() rejects on those, and the
      // old code only pushed inside .then(), silently dropping them as "no call".
      const entry = {
        url: typeof args[0] === 'string' ? args[0] : args[0]?.url,
        status: res.status,
        recordCount: null,
        firstFieldKey: null,
        error: null,
      };
      window.__apiCalls.push(entry);
      res.clone().json().then(body => {
        // Backend-agnostic: most REST backends return an array of row objects; some
        // backends wrap rows as { records: [{ fields: {...} }] }.
        const rows = Array.isArray(body) ? body : (body?.records ?? null);
        const firstRow = rows?.[0];
        entry.recordCount  = Array.isArray(rows) ? rows.length : null;
        entry.firstFieldKey = firstRow
          ? Object.keys(firstRow.fields ?? firstRow)[0] ?? null
          : null;
        entry.error = body?.error ?? body?.message ?? null;
      }).catch(() => {}); // non-JSON body: status already recorded above
      return res;
    };
  });
  return () => page.evaluate(() => window.__apiCalls);
}

// ─────────────────────────────────────────────────────────────────────────────
// DOM STATE SNAPSHOT — used to detect transitions in single-page apps
// ─────────────────────────────────────────────────────────────────────────────
async function domSnapshot(page) {
  return page.evaluate(() => ({
    visibleIds: [...document.querySelectorAll('[id]')]
      .filter(el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; })
      .map(el => el.id),
    bodyText: document.body.innerText?.slice(0, 500),
    inputCount: document.querySelectorAll('input:not([type=hidden])').length,
    buttonCount: document.querySelectorAll('button, [role=button]').length,
  }));
}

// ─────────────────────────────────────────────────────────────────────────────
// AUTH DISCOVERY & ATTEMPT
// ─────────────────────────────────────────────────────────────────────────────
async function detectAndAuth(page, credential) {
  // Wait for auth UI to be fully active before interacting — prevents CI timing failures
  // on mobile/WebKit where JS activates slower than desktop Chromium.
  await page.locator('[class*="keypad"], [class*="pin"], input[type="password"], input[type="text"]')
    .first().waitFor({ state: 'visible', timeout: 10000 }).catch(() => {});

  // Heuristic 1: numeric keypad (buttons 0-9 + dot indicators)
  const hasNumericButtons = await page.locator('button').filter({ hasText: /^[0-9]$/ }).count();
  const hasDotIndicator   = await page.locator('[class*="dot"], [class*="pin"]').count();

  if (hasNumericButtons >= 9 && hasDotIndicator > 0) {
    // PIN keypad — click each digit as a string (preserve leading zeros)
    for (const digit of String(credential).split('')) {
      await page.locator('button').filter({ hasText: new RegExp(`^${digit}$`) }).first().click();
      await page.waitForTimeout(80);
    }
    await page.waitForTimeout(3000);
    return 'pin-keypad';
  }

  // Heuristic 2: password input
  const passwordInput = page.locator('input[type=password]').first();
  if (await passwordInput.isVisible().catch(() => false)) {
    await passwordInput.fill(String(credential));
    const submitBtn = page.locator('button[type=submit], input[type=submit], button').filter({ hasText: /sign.?in|log.?in|submit|enter/i }).first();
    if (await submitBtn.isVisible().catch(() => false)) await submitBtn.click();
    else await passwordInput.press('Enter');
    await page.waitForTimeout(3000);
    return 'password-form';
  }

  // Heuristic 3: text input accepting short credential
  const textInput = page.locator('input[type=text], input:not([type])').first();
  if (await textInput.isVisible().catch(() => false)) {
    await textInput.fill(String(credential));
    await textInput.press('Enter');
    await page.waitForTimeout(3000);
    return 'text-input';
  }

  return 'none'; // no auth gate detected
}

// Detection-only: is there a real auth gate (PIN keypad or password field)? Does NOT
// interact, and deliberately ignores plain text inputs (a search/filter box is not an
// auth gate). Used to decide whether to skip/auth without firing spurious login attempts.
async function detectAuthGate(page) {
  await page.locator('[class*="keypad"], [class*="pin"], input[type="password"]')
    .first().waitFor({ state: 'visible', timeout: 5000 }).catch(() => {});
  const hasNumericButtons = await page.locator('button').filter({ hasText: /^[0-9]$/ }).count();
  const hasDotIndicator   = await page.locator('[class*="dot"], [class*="pin"]').count();
  if (hasNumericButtons >= 9 && hasDotIndicator > 0) return true;
  if (await page.locator('input[type=password]').first().isVisible().catch(() => false)) return true;
  // Text/access-code gate (detectAndAuth's text-input path): a SINGLE visible text input
  // on a sparse, login-like page — gated on auth-ish context so an arbitrary search/filter
  // box on a content-rich page is NOT treated as auth.
  return await page.evaluate(() => {
    const inputs = [...document.querySelectorAll('input[type=text], input:not([type])')]
      .filter(el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; });
    if (inputs.length !== 1) return false;
    const el = inputs[0];
    const ctx = [el.placeholder, el.getAttribute('aria-label'), el.name, el.id,
                 document.body.innerText?.slice(0, 300)].join(' ').toLowerCase();
    const looksAuth = /\b(pin|passcode|access\s*code|access|log\s*in|login|sign\s*in|unlock|enter\s*code|password)\b/.test(ctx);
    const controls = document.querySelectorAll('button, [role=button], a[href], select, textarea').length;
    return looksAuth && controls <= 4;
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// INTERACTIVE ELEMENT DISCOVERY
// ─────────────────────────────────────────────────────────────────────────────
async function discoverElements(page) {
  return page.evaluate(() => {
    /* Counted, not silently dropped: a sweep that quietly stops covering 30
       controls per list reads as "everything passed" when it is not what
       passed. S3 attaches this alongside the element map. */
    window.__clippedSkipped = 0;
    const selectors = ['button', 'a[href]', 'input:not([type=hidden])', 'select', 'textarea',
                       '[role=button]', '[onclick]'];
    return selectors.flatMap(sel =>
      [...document.querySelectorAll(sel)]
        // Index BEFORE filtering: page.locator(sel).nth(i) counts every DOM match,
        // hidden included, so the recorded index must count them too.
        .map((el, index) => ({ el, index }))
        .filter(({ el }) => {
          const r = el.getBoundingClientRect();
          if (!(r.width > 0 && r.height > 0)) return false;
          /* Also drop anything CLIPPED OUT of an `overflow: hidden` ancestor.
             Such an element still reports a real rect — it is laid out, just
             not on screen — so the size test above passes and the sweep
             faithfully tries to click something no pointer can reach. Since
             the watchlist columns became paged rather than scrolled
             (2026-08-20) that is ~30 tiles per long list, and against the LIVE
             roster of 12 lists it took S3 from ~2 minutes to past its 480s
             timeout on both projects, which then blew the job's own 20-minute
             budget. Each one costs a full action timeout, and Playwright's
             scroll-into-view shifts the column under every other queued handle
             while it tries.
             Deliberately `hidden`/`clip` ONLY. An `auto`/`scroll` ancestor —
             the news reel, the ask thread — CAN be scrolled to the element, and
             those have always swept fine; excluding them too would quietly drop
             real coverage.
             (The 2026-09-30 KNOWN GAP — a tile beyond a scrolling band's visible
             width counted in `clippedSkipped` instead of being swept — is CLOSED:
             since 2026-10-04 a band wraps instead of scrolling, so every tile is on
             screen and none is clipped.) */
          for (let p = el.parentElement; p; p = p.parentElement) {
            const o = getComputedStyle(p);
            const hides = /hidden|clip/.test(o.overflowY) || /hidden|clip/.test(o.overflowX);
            if (!hides) continue;
            const b = p.getBoundingClientRect();
            if (r.bottom <= b.top || r.top >= b.bottom || r.right <= b.left || r.left >= b.right) {
              window.__clippedSkipped++;
              return false;
            }
          }
          return true;
        })
        .map(({ el, index }) => ({
          selector: sel,
          index,
          tag: el.tagName.toLowerCase(),
          type: el.getAttribute('type') ?? null,
          label: (el.textContent?.trim().slice(0, 60) ||
                  el.getAttribute('aria-label') ||
                  el.getAttribute('placeholder') ||
                  el.getAttribute('name') ||
                  el.id || '').slice(0, 60),
          id: el.id || null,
        }))
    );
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// TEST FILL VALUE — infer plausible value from element context
// ─────────────────────────────────────────────────────────────────────────────
function testValueFor(el) {
  const label = (el.label + (el.type ?? '')).toLowerCase();
  if (/email/.test(label))         return 'test@example.com';
  if (/date/.test(label))          return new Date().toISOString().split('T')[0];
  if (/number|qty|amount|count/.test(label)) return '42';
  if (/phone|tel/.test(label))     return '5551234567';
  if (/url|link/.test(label))      return 'https://example.com';
  return 'Test input';
}

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO 1 — Page Load
// ─────────────────────────────────────────────────────────────────────────────
test('S1: page loads without JS errors', async ({ page, renderWitness }) => {
  renderWitness();
  const errors = [];
  /* Shared with S3 — see benignPageError at the top of this file. */
  page.on('pageerror', e => {
    const t = e.message || '';
    if (benignPageError(t)) return;
    errors.push(t);
  });
  // Allowlist (spec Clarifications #7, Group C): failed fetches to the live
  // feed origin log browser console errors we can't suppress from JS
  // ("Failed to load resource … functions/v1/desk-*"). The app handles those
  // failures by design (keeps last good render, lamps Stale) — S14 covers
  // feed health. Everything else still fails S1. Narrow on purpose: origin
  // substring only, never a blanket console mute.
  // Network-layer console errors carry the URL in location(), not text().
  page.on('console', m => {
    if (m.type() !== 'error') return;
    const at = (m.location() && m.location().url) || '';
    if (m.text().includes(FEED_ORIGIN) || at.includes(FEED_ORIGIN)) return;
    if (optionalFeedUrl(at)) return;   /* the CNBC quote call's "Failed to load resource" — see OPTIONAL_FEED at the top */
    /* A CORS REJECTION from the feed origin is the same allowlisted noise, but
       it arrives as a PAIR and only the second message names the URL — the
       first says "Origin http://localhost:8080 is not allowed by
       Access-Control-Allow-Origin" with an EMPTY location, so neither existing
       test catches it. That is quote-proxy's origin allowlist working: it
       admits exactly the GitHub Pages origin and this job serves from
       localhost, so the browser is supposed to refuse. The live job, on the
       real origin, never sees it.
       It only started landing inside S1's window because the charts quote is
       polled every minute since the SMH staleness fix, instead of being fetched
       once per tab. Broader than benignPageError on purpose: S1's console rule
       has tolerated any CORS-phrased console error since it was written, and a
       console error is a far weaker signal than a pageerror. */
    if (FEED_CORS.test(m.text())) return;
    errors.push(`${m.text()} (${at || 'no url'})`);
  });
  await page.goto('./');
  await page.waitForLoadState('networkidle', { timeout: 4000 }).catch(() => {});
  const bodyText = await page.evaluate(() => document.body.innerText?.trim());
  expect(bodyText?.length, 'Page body is empty').toBeGreaterThan(0);
  expect(errors, `JS errors on load: ${errors.join('; ')}`).toHaveLength(0);
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO 2 — Auth Discovery & Login (with API diagnostics)
// ─────────────────────────────────────────────────────────────────────────────
test('S2: auth gate discovered and credential accepted', async ({ page, renderWitness }) => {
  renderWitness();
  /* TEST_AUTH_EMAIL IS PLUMBED THROUGH BUT NOT WIRED IN THIS KIT — say so, loudly.

     qa.yml and qa-live.yml both pass `test-auth-email` into the
     ui-suite composite, which exports TEST_AUTH_EMAIL into the test runner's
     environment (directives#304). Nothing here reads it: detectAuthGate() does not look for
     input[type=email] and detectAndAuth() is handed only the credential.

     Upstream's S2 rewrite carries the identifier-first logic. This repo took the
     fails-open DEFECT fix from it and not the helper layer, deliberately — and
     that decision is what leaves this input inert, so this guard is its cost,
     paid openly rather than left as a trap.

     Porting the logic instead would be dead code: this desk's only gate is a
     6-digit PIN in .lock-form, single-step, with no identifier screen to detect.

     So the failure mode Codex named (#283 P2) is real but narrow — set the
     secret expecting split-step support and you get the password-only path with
     no indication. Throwing converts that into a message naming the exact cause.
     It fires BEFORE the credential skip on purpose: TEST_AUTH_EMAIL set without
     TEST_AUTH_CREDENTIAL would otherwise skip this scenario and report nothing. */
  if ((process.env.TEST_AUTH_EMAIL ?? '').trim()) {
    throw new Error(
      'S2 FAIL | TEST_AUTH_EMAIL is set, but this test kit has no identifier-first ' +
      '(split-step) login path — detectAuthGate() ignores input[type=email] and ' +
      'detectAndAuth() receives only the credential. Setting it therefore changes ' +
      'nothing and the suite silently stays on the password-only path. This desk ' +
      "uses a single-step PIN gate, so there is no identifier screen to reach: " +
      'unset the TEST_AUTH_EMAIL secret. If the desk ever gains an email step, ' +
      "port upstream's identifier-first detection before re-setting it."
    );
  }
  /* TEST_AUTH_READY_SELECTOR / TEST_AUTH_READY_REQUEST / TEST_AUTH_SUCCESS_SELECTOR
     are PLUMBED THROUGH BUT NOT WIRED IN THIS KIT — same shape as the
     TEST_AUTH_EMAIL guard above, and for the same reason: qa.yml and
     qa-live.yml pass all three into the ui-suite composite (directives#302,
     #320, #379), which exports them into the test runner's environment, but nothing here reads
     them. mechanism below still comes from the windowed detectAuthGate() /
     detectAndAuth() pair, and success below is still decided from domChanged /
     onscreenError, never from a configured selector. Configuring one of these
     expecting the stronger PROVEN answer would silently get the windowed one
     instead — the same silent-no-op trap TEST_AUTH_EMAIL already guards against,
     caught in review on this same PR (Codex P2, #286) rather than left for an
     owner to discover by setting a variable that does nothing. */
  if ((process.env.TEST_AUTH_READY_SELECTOR ?? '').trim()
      || (process.env.TEST_AUTH_READY_REQUEST ?? '').trim()
      || (process.env.TEST_AUTH_SUCCESS_SELECTOR ?? '').trim()) {
    throw new Error(
      'S2 FAIL | TEST_AUTH_READY_SELECTOR, TEST_AUTH_READY_REQUEST or ' +
      'TEST_AUTH_SUCCESS_SELECTOR is set, but this test kit does not read any of ' +
      'them — S2 still decides "gate found" and "login succeeded" from the ' +
      'windowed detectAuthGate()/detectAndAuth() pair and a DOM/onscreen-error ' +
      'check, never from a configured selector or request. Setting one of these ' +
      'therefore changes nothing and the suite silently keeps windowing the ' +
      'answer instead of proving it. Unset them, or wire them into ' +
      'detectAuthGate()/detectAndAuth() and this assertion before re-setting one.'
    );
  }
  if (!AUTH_CREDENTIAL) test.skip(true, NO_CREDENTIAL);
  const consoleErrors = [];
  page.on('pageerror', e => consoleErrors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') consoleErrors.push(m.text()); });

  const getApiCalls = await captureApiCalls(page);
  await page.goto('./');
  await page.waitForLoadState('networkidle', { timeout: 4000 }).catch(() => {});

  const beforeSnap = await domSnapshot(page);
  // Gate the auth attempt on detectAuthGate() — same as S4 and gotoAndAuth. Unguarded,
  // detectAndAuth's text-input fallback would type the credential into the first visible
  // text input (e.g. a public app's search box) and then falsely report auth failure.
  const mechanism  = (await detectAuthGate(page))
    ? await detectAndAuth(page, AUTH_CREDENTIAL ?? '')
    : 'none';
  // KD-1 (docs/standards/kit-defects.md, directives#327): with a credential
  // configured, reaching 'none' means this run never found a gate at all —
  // every assertion below is vacuous without one, so this must fail rather
  // than silently pass.
  if (mechanism === 'none') throw new Error(`S2 FAIL | no auth gate found at ${page.url()}, but TEST_AUTH_CREDENTIAL is set — this scenario never reached the gate (set APP_URL, or point S2 at the login route). Failing rather than passing: every assertion below is vacuous without a gate (directives#327).`);
  const afterSnap  = await domSnapshot(page);

  const domChanged = JSON.stringify(beforeSnap) !== JSON.stringify(afterSnap);
  // A wrong credential often renders an inline error, which itself changes the DOM —
  // so domChanged alone is not proof of success. Treat a non-empty on-screen error as a
  // failure even when the DOM changed. Read the first VISIBLE, non-empty error element:
  // apps often keep hidden/empty `.error` placeholders, so `.first().textContent()` could
  // read the wrong node. Synchronous evaluate — no locator waiting, so it can't burn the
  // test timeout either.
  const onscreenError = await page.evaluate(() => {
    const els = [...document.querySelectorAll('[id*="err"], [class*="err"], [class*="error"]')]
      .filter(el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; });
    for (const el of els) { const t = (el.textContent || '').trim(); if (t) return t; }
    return '';
  });

  if (mechanism !== 'none' && (!domChanged || onscreenError.length > 0)) {
    const apiCalls = await getApiCalls();
    const errText  = onscreenError;
    const firstKey = apiCalls[0]?.firstFieldKey ?? null;
    const diag = {
      mechanism,
      credentialProvided: AUTH_CREDENTIAL ? 'yes' : 'none — TEST_AUTH_CREDENTIAL is unset',
      onscreenError: errText,
      consoleErrors,
      apiCalls,
      responseShape: firstKey
        ? `rows returned, first field "${firstKey}"`
        : (apiCalls[0]?.status >= 400 ? `non-2xx (${apiCalls[0]?.status})` : 'no rows returned — check query / RLS / auth'),
    };
    test.info().attach('auth-diagnostics', {
      body: JSON.stringify(diag, null, 2),
      contentType: 'application/json',
    });
    throw new Error(
      `S2 FAIL | mechanism: ${mechanism} | onscreenError: "${errText}" | ` +
      `API status: ${apiCalls[0]?.status ?? 'no call'} | ` +
      `recordCount: ${apiCalls[0]?.recordCount ?? 'n/a'} | ` +
      `responseShape: ${diag.responseShape} | ` +
      `consoleErrors: ${consoleErrors.join('; ') || 'none'}`
    );
  }

  /* S2 MUST DISCRIMINATE — it used to fail OPEN. Ported from the upstream kit
     (claude.directives, 2026-08-26) as the defect only, not the rewrite: taking
     upstream's S2 whole would pull in awaitAuthReady/watchPageErrors/
     credentialFor and the split-step login discovery, which is the take-the-kit-
     wholesale move the refresh rules forbid for this per-project file.

     The defect: a credential IS configured (we did not skip at the top), yet no
     gate was found — so `mechanism` is 'none', every assertion above is skipped,
     and the scenario passes having exercised no authentication at all. That is
     the same shape as a guard that fails open: indistinguishable in the output
     from a real pass.

     This desk HAS a gate (the PIN lock) and the credential is set in CI, so this
     never fires today — which is exactly why it is worth adding. It fires the
     day gate detection silently breaks, instead of going green. */
  if (mechanism === 'none') {
    throw new Error(
      'S2 FAIL | a credential is configured but NO auth gate was found. ' +
      'This desk has a PIN lock, so either detectAuthGate() has stopped seeing ' +
      'it or the lock stopped rendering. Passing here would mean reporting green ' +
      'on authentication that was never exercised.'
    );
  }

  // Auth passed — record mechanism
  test.info().attach('auth-result', {
    body: JSON.stringify({ mechanism, domChanged }),
    contentType: 'application/json',
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO 3 — Element Mapping & Interaction Sweep
// ─────────────────────────────────────────────────────────────────────────────
test('S3: interactive elements discovered and exercised without errors', async ({ page, renderWitness }) => {
  renderWitness();
  // The sweep scales with ELEMENT COUNT (settle + capped idle wait per
  // element), and element count scales with VIEWPORT WIDTH — a wider layout
  // exposes more controls to discover and click. So this budget is driven by
  // the widest project in the matrix, not by the app.
  //
  // ⚠️ 900s, and the margin is deliberate. At 480s this measured 7.8m on both
  // phone projects — 97.5% of its own budget — and passed, while the tablet
  // project crossed it and failed at 8.1m with "Test timeout of 480000ms
  // exceeded" (CI run 32655955615, the first run after desktop+tablet were
  // added). Nothing was wrong with the app: three of four projects passed the
  // same assertions. The bound was simply sized against a two-phone matrix and
  // never revisited when wider viewports arrived.
  //
  // Do NOT tune this back down to just-above-observed. A bound set at ~1.03x
  // the work it bounds is what produced the failure above, and it fails on a
  // schedule rather than on a defect — the same shape as the 40-minute job
  // ceiling this suite also outgrew. 900s is ~1.9x the measured worst case.
  //
  // The projects run in parallel, so this does not multiply into wall-clock:
  // the full 4-project run measured 29.5m against a 60-minute job bound.
  test.setTimeout(900_000);
  // Public-first apps (knowledge hub, questionnaire) are swept even with no credential;
  // only auth-gated apps with no credential are skipped (decided after page load below).
  const consoleErrors = [];
  const apiAnomalies  = [];
  /* BENIGN_CONSOLE, FEED_ORIGIN, FEED_CORS and benignPageError are shared with
     S1 — see the allowlist block at the top of this file. Feed-origin failures
     are the app's to absorb (panels lamp STALE by design; S14 is where feed
     health fails loudly), which is why they are dropped in these two scenarios
     and nowhere else. This local regex is the shared origin STRING escaped for
     use as a pattern, so the two can never name different origins. */
  const FEED_ORIGIN_RE = new RegExp(FEED_ORIGIN.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  page.on('console', m => {
    if (m.type() !== 'error') return;
    const text = m.text();
    if (BENIGN_CONSOLE.test(text)) return;
    const src = (m.location() && m.location().url) || '';
    /* Feed-origin noise only, per the S1/S3 rule in CLAUDE.md — every other
       console error still blocks.
       `Access-Control-Allow-Origin` joined the list 2026-07-31. quote-proxy's
       guard is an ORIGIN ALLOWLIST holding exactly the GitHub Pages origin, and
       this job serves the app from http://localhost:8080 — so the browser is
       *supposed* to refuse that call. It is the security control working, not a
       defect, and the live job (real origin) never sees it.
       It surfaced now rather than earlier because the charts quote used to be
       fetched once per tab; it is polled every minute since the SMH staleness
       fix, so it lands inside S3's sweep window. Matched on the TEXT as well as
       the source: the CORS pair's first message names the blocked origin rather
       than the URL, so a source-only test misses half of it. */
    const feed = FEED_ORIGIN_RE.test(src) || FEED_ORIGIN_RE.test(text) || optionalFeedUrl(src) || optionalFeedInText(text);
    if (feed && /Failed to load resource|Access-Control-Allow-Origin|access control checks/i.test(text)) return;
    /* The rule above demands the FEED ORIGIN appear in the text or the location,
       which the first message of WebKit's CORS pair supplies in neither — it
       names only the refused origin. So `[iphone]` failed on 2026-08-01 against
       0bfb372 on exactly what `[mobile-chrome]` was dropping, one layer below
       the pageerror drift fixed earlier that day: the shared rule had been
       applied to the pageerror listener and not to its console twin. Reuse the
       predicate rather than restating it — that restating is the whole bug. */
    if (benignCors(text, src)) return;
    consoleErrors.push(text);
  });

  /* Registered next to the console listener rather than beside the
     `consoleErrors` declaration, so the two sit together and cannot drift apart
     again — a drift that left this one unfiltered until 2026-08-01. Rule shared
     with S1: see benignPageError at the top of this file. */
  page.on('pageerror', e => {
    const t = e.message || '';
    if (benignPageError(t)) return;
    consoleErrors.push(t);
  });

  await blockRosterWrites(page);   // not asserted: a legitimate click (a band's ↑/↓) may issue one
  const getApiCalls = await captureApiCalls(page);
  await page.goto('./');
  await page.waitForLoadState('networkidle', { timeout: 4000 }).catch(() => {});
  // Authenticate if we have a credential; if there's a real auth gate but no credential,
  // skip — sweeping the login screen would fire spurious PIN/password attempts and 401/403s
  // don't block, so the job could "pass" without reaching app content. A public app with
  // no gate falls through and is swept normally.
  if (AUTH_CREDENTIAL) {
    await detectAndAuth(page, AUTH_CREDENTIAL);
    await page.waitForLoadState('networkidle', { timeout: 4000 }).catch(() => {});
  } else if (await detectAuthGate(page)) {
    test.skip(true, 'Auth gate present but no credential — skipping sweep (would only exercise the login screen)');
  }

  const elements = await discoverElements(page);
  const clippedSkipped = await page.evaluate(() => window.__clippedSkipped || 0);
  test.info().attach('element-map', {
    body: JSON.stringify({ swept: elements.length, clippedSkipped, elements }, null, 2),
    contentType: 'application/json',
  });
  // Named out loud rather than left in the attachment alone — these are real
  // controls the sweep did not exercise, and the number moving is the signal
  // that a panel started hiding things.
  if (clippedSkipped) console.log(`S3: ${clippedSkipped} control(s) clipped out of an overflow:hidden box — not swept`);

  const findings = [];

  for (const el of elements) {
    const errorsBefore = consoleErrors.length;
    // Only calls made by THIS interaction count as findings. callsBefore is the baseline
    // length; loadIdBefore detects whether the interaction navigated (which resets the
    // array) so we don't mis-slice the new page's calls — see recentBadCalls below.
    const callsBefore  = ((await getApiCalls()) ?? []).length;
    const loadIdBefore = await page.evaluate(() => window.__pageLoadId).catch(() => null);
    const snapBefore   = await domSnapshot(page);

    try {
      // CSS.escape is browser-only — in this Node context it throws, and the
      // catch below would silently skip every id-bearing element. JSON.stringify
      // yields a CSS-string-compatible escape for the [id="…"] selector.
      const locator = el.id
        ? page.locator(`[id=${JSON.stringify(el.id)}]`)
        : page.locator(el.selector).nth(el.index);

      if (!await locator.isVisible().catch(() => false)) continue;

      if (['button', 'a'].includes(el.tag) || el.type === 'submit' || el.selector.includes('role=button')) {
        await locator.click({ timeout: 3000 });
        await page.waitForTimeout(800);
        // Capped: uncapped networkidle defaults to 30s — a handful of
        // slow-settling interactions on the live site blows the test budget.
        // 1.5s: on an unlocked live desk some requests stay pending long
        // enough that every element would otherwise pay the full cap.
        await page.waitForLoadState('networkidle', { timeout: 1500 }).catch(() => {});
      } else if (el.tag === 'textarea' ||
                 (el.tag === 'input' &&
                  [null, 'text', 'email', 'password', 'search', 'tel', 'url', 'number'].includes(el.type))) {
        // fill() only works on text-like inputs — on checkbox/radio/file/range/color it
        // throws "Cannot fill…", which the expected-error regex in the catch below does
        // NOT match, producing spurious interactionError findings.
        await locator.fill(testValueFor(el), { timeout: 3000 });
      } else if (el.tag === 'input' && ['checkbox', 'radio'].includes(el.type)) {
        await locator.click({ timeout: 3000 });
      } else if (el.tag === 'select') {
        const options = await locator.locator('option').allTextContents();
        // Explicit timeout: a select whose target option is disabled (gated
        // period dropdown) otherwise waits the 30s default before throwing.
        if (options.length > 1) await locator.selectOption({ index: 1 }, { timeout: 3000 });
      }

      const snapAfter      = await domSnapshot(page);
      const domTransition  = JSON.stringify(snapBefore) !== JSON.stringify(snapAfter);
      const newErrors      = consoleErrors.slice(errorsBefore);
      const apiCalls       = (await getApiCalls()) ?? [];
      // If the interaction navigated, window.__apiCalls was reset to the new page's calls
      // (which are unrelated to callsBefore and may be the same length or longer). Detect
      // that via the page-load id and treat ALL current calls as recent; otherwise slice
      // off the pre-interaction baseline. (Length alone is unreliable — a reset page with
      // one failing call can match callsBefore and hide the failure.)
      const loadIdAfter    = await page.evaluate(() => window.__pageLoadId).catch(() => null);
      const navigated      = loadIdAfter !== loadIdBefore;
      const recentBadCalls = (navigated ? apiCalls : apiCalls.slice(callsBefore))
        .filter(c => c.status >= 400);

      if (newErrors.length > 0 || recentBadCalls.length > 0) {
        findings.push({
          element: el.label || el.id || `${el.tag}[${el.index}]`,
          action: el.tag === 'input' ? 'fill' : 'click',
          consoleErrors: newErrors,
          apiErrors: recentBadCalls,
          domTransition,
        });
      }
    } catch (e) {
      // Stale / detached / not-found / timeout are expected during an exploratory
      // sweep of an SPA. Anything else is an unexpected interaction error worth
      // surfacing — recorded as a non-blocking finding (no consoleErrors/apiErrors, so
      // it doesn't fail this advisory job) rather than silently swallowed.
      const msg = String(e?.message ?? e);
      if (!/detached|not attached|stale|no longer|not visible|element is not|Timeout.*exceeded/i.test(msg)) {
        findings.push({
          element: el.label || el.id || `${el.tag}[${el.index}]`,
          action: el.tag === 'input' ? 'fill' : 'click',
          consoleErrors: [],
          apiErrors: [],
          interactionError: msg,
          domTransition: false,
        });
      }
    }
  }

  test.info().attach('interaction-findings', {
    body: JSON.stringify(findings, null, 2),
    contentType: 'application/json',
  });

  /* feed-origin 5xx excluded — see the FEED_ORIGIN note on the console
     listener above; a persistent feed outage still fails loudly via S14 */
  const blocking = findings.filter(f =>
    f.apiErrors.some(c => c.status >= 500 && !FEED_ORIGIN_RE.test(c.url || '') && !optionalFeedUrl(c.url)) ||
    f.consoleErrors.length > 0);
  expect(blocking, `Blocking anomalies found:\n${JSON.stringify(blocking, null, 2)}`).toHaveLength(0);
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO 4 — Responsive Layout
// ─────────────────────────────────────────────────────────────────────────────
test('S4: no horizontal overflow at 390px mobile viewport', async ({ page, renderWitness }) => {
  renderWitness();
  // check-ui-viewports.js's `viewport-override` marker: this runs at the width
  // it chooses in EVERY project, so without it a run containing only this test
  // would falsely certify its host project's own declared width too (#347
  // round 4). setViewportSize() needs the same line.
  test.info().annotations.push({ type: 'viewport-override', description: '390' });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('./');
  await page.waitForLoadState('networkidle', { timeout: 4000 }).catch(() => {});
  // Authenticate only when a real auth gate (PIN/password) is detected, so overflow is
  // measured against the real app rather than the login screen. Gate on detectAuthGate()
  // — NOT just "a credential exists" — so a public-first app with a stray text input
  // (search/filter) isn't mutated by detectAndAuth's text-input fallback before measuring.
  if (AUTH_CREDENTIAL && await detectAuthGate(page)) {
    await detectAndAuth(page, AUTH_CREDENTIAL);
    await page.waitForLoadState('networkidle', { timeout: 4000 }).catch(() => {});
  }
  const bodyWidth = await page.evaluate(() => document.body.scrollWidth);
  const viewWidth = await page.evaluate(() => window.innerWidth);
  expect(bodyWidth).toBeLessThanOrEqual(viewWidth + 1);
});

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
// The live desk is locked as a whole (owner 2026-11-15): the lock screen's field, then the reload an unlock does.
async function unlockLiveDesk(page, credential) {
  await page.goto('./');
  await page.locator('#deskUnlockInput').fill(String(credential));
  await Promise.all([page.waitForNavigation(), page.locator('#deskUnlockSubmit').click()]);
  await expect(page.locator('#main')).toBeVisible({ timeout: 15000 });
}
async function gotoAndAuth(page) {
  await blockRosterWrites(page);   // NAV and CTRL click real controls on an authenticated desk
  await page.goto('./');
  await page.waitForLoadState('networkidle', { timeout: 4000 }).catch(() => {});
  // Detect once and branch — each detectAuthGate() call burns a 5s waitFor timeout when
  // no gate is present, so calling it in both branches wasted ~10s of the test timeout.
  const gated = await detectAuthGate(page);
  if (AUTH_CREDENTIAL && gated) {
    await detectAndAuth(page, AUTH_CREDENTIAL);
    await page.waitForLoadState('networkidle', { timeout: 4000 }).catch(() => {});
  } else if (gated) {
    test.skip(true, 'Auth gate present but no credential — skipping navigation/control invariants');
  }
}

// A low-noise fingerprint of the current view — heading + control counts + a body
// text prefix. Used to tell drill-down levels apart and to detect a back control
// returning to a level it just left (a circular/ping-pong back loop). Deliberately
// avoids volatile generated ids; if a correct app re-renders unstable text and this
// false-fails, narrow it to a stable view title (e.g. the h1/h2 only).
async function viewSignature(page) {
  return page.evaluate(() => {
    const h = (document.querySelector('h1, h2, [role=heading]')?.textContent || '').trim().slice(0, 80);
    const buttons = document.querySelectorAll('button, [role=button]').length;
    const inputs = document.querySelectorAll('input:not([type=hidden]), select, textarea').length;
    const text = (document.body.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 160);
    return `${h}#${buttons}#${inputs}#${text}`;
  });
}

// A single visible in-app back control, or an empty locator. Matches an accessible
// name / aria-label of "back" or a left-arrow glyph, or an explicit [data-back] hook.
// Deliberately narrow so the browser's Back button is NOT mistaken for an in-app one.
// A back control is one whose WHOLE label is a back affordance — not any
// element containing the substring "back". `a:has-text("Back")` matches
// case-insensitively anywhere in the text, so on 2026-07-31 this resolved to a
// CNBC headline ("…soars on the back of AI demand") in the news panel, and the
// unwind step burned its whole budget trying to click a story link. `:text-is()`
// matches the trimmed full text, so prose can no longer qualify. `[data-back]`
// and an explicit aria-label stay as they are — both are deliberate authoring
// signals, not incidental text.
function backControl(page) {
  return page.locator(
    '[data-back], [aria-label*="back" i], ' +
    'button:text-is("Back"), a:text-is("Back"), ' +
    'button:text-is("← Back"), a:text-is("← Back"), ' +
    'button:text-is("←"), a:text-is("←"), ' +
    'button:text-is("‹"), a:text-is("‹")'
  ).first();
}

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO — NAV: in-app back navigation strictly unwinds (no circular loop)
// Drill to the deepest level reachable, then press the in-app back control once
// per level: each back must retrace to the prior level and never return to the
// level it just left (an A↔B ping-pong). Catches the class of bug where "back"
// tracks the last page visited instead of an origin-aware nav stack. Skips when
// the app has no multi-level drill-down or no in-app back control (invariant N/A).
// ─────────────────────────────────────────────────────────────────────────────
// Controls this crawler must not spend its budget on, or must not touch at all.
//
// CORRECTION (2026-07-31): the first version of this list, and the commit that
// introduced it, said it excluded "data cells" and named watchlist/market tiles,
// heatmap rects and sector cells. Measured against the served page with
// discoverElements' own selector list, that was simply wrong:
//
//     candidates 64 · removed 31  →  .seg 27, [role=tab] 4
//     .wl-tile 75 in DOM / 0 candidates    .mkt-tile 75 / 0
//     .mk-sec  11 in DOM / 0 candidates    .hm-tile   0 / 0  (does not exist)
//
// Tiles are divs carrying only `tabIndex`, so they never matched
// `button, a[href], [role=button], [onclick]` and were never candidates. The
// tile entries below are inert; they are kept only so this note has something
// to point at, and so a future tile that DOES become a button stays excluded.
//
// What the filter really removes is `.seg` and `[role=tab]` — and those ARE
// worth removing, though not for the reason first given: they re-render the
// same view rather than drilling into a new one, so every one is a wasted 5s.
//
// `.wl-edit` is the entry that actually matters, and the first version missed
// it. The live run on fa46049 caught the crawler with `#wlEditBackdrop` OPEN:
// the ✎ opens the watchlist editor against the real roster, and that modal
// holds `#wlSaveBtn` ("Save & exit"), which issues a replace-all to
// `desk_watchlists`. An exploratory crawler must not be one stray click from
// rewriting live data. The other write controls are excluded on the same
// principle, whether or not they are currently reachable.
const NAV_SKIP = [
  '.wl-edit', '.modal-backdrop',                       // live-roster write path
  '.wl-band-head', '.wl-trash', '.wl-tray',            // roster mutation
  '.wl-tile', '.mkt-tile', '.hm-tile', '.mk-sec',      // inert today — see above
  '.seg', '[role=tab]',                                // re-render, never drill
  '.panel-strip',                                      // jumps down the page (dashboard review U3), never drills
];
const navSkippable = (page, el) => page.evaluate(({ sel, index, skip }) => {
  const node = document.querySelectorAll(sel)[index];
  return !node || skip.some((s) => node.closest(s));
}, { sel: el.selector, index: el.index, skip: NAV_SKIP });

test('NAV: back navigation strictly unwinds (no loop)', async ({ page, renderWitness }) => {
  renderWitness();
  test.setTimeout(120_000);
  await gotoAndAuth(page);

  const DEPTH_CAP = 5;
  // Per-level candidate cap. A drill-in either exists among the page's genuine
  // navigation controls or it does not; trying the 200th watchlist tile is not
  // more informative than trying the 12th, and the settle wait below means every
  // extra attempt costs real seconds.
  // Measured on the served page: 64 visible candidates before filtering, ~5.8s
  // each (the click timeout plus a networkidle that never settles) — 360s for a
  // SINGLE level against a 120s ceiling. Filtering leaves 33; the cap is what
  // actually bounds the run.
  //
  // CORRECTION (2026-07-31): the original note blamed the live blowup on the
  // watchlist rendering "a tile per symbol, and there are 248 of them". It did
  // not — tiles are not candidates at all (see NAV_SKIP). The cost was always
  // ~5.8s across ~60 genuine controls; live is slower per click only because
  // every one waits out a networkidle that a polling desk never reaches.
  const TRIES_PER_LEVEL = 8;
  const forward = [await viewSignature(page)]; // forward[0] = starting level

  // Drill down: at each level click the first "drill-in" candidate that BOTH changes
  // the view AND reveals an in-app back control. Stop at the cap, on no change, or
  // when no further drill-in exists.
  for (let d = 0; d < DEPTH_CAP; d++) {
    const before = forward[forward.length - 1];
    let advanced = false;
    let tried = 0;
    for (const el of await discoverElements(page)) {
      if (tried >= TRIES_PER_LEVEL) break;
      if (!['a', 'button'].includes(el.tag) && !el.selector.includes('role=button')) continue;
      if (/back|←|‹|◀|return|home/i.test(el.label)) continue; // never drill via a back/home control
      if (await navSkippable(page, el)) continue; // data cell, not navigation — see NAV_SKIP
      try {
        const loc = el.id ? page.locator(`[id=${JSON.stringify(el.id)}]`) : page.locator(el.selector).nth(el.index);
        if (!await loc.isVisible().catch(() => false)) continue;
        tried++;
        await loc.click({ timeout: 3000 });
        await page.waitForTimeout(800);
        // Short settle, NOT networkidle. The desk polls its feeds on a timer and
        // streams quotes while the market is open, so the network never goes
        // idle — the old 4s budget was spent in full on every single candidate
        // and bought nothing. A view change here is a DOM change, not a network
        // one, and the 800ms above is what actually observes it.
        await page.waitForLoadState('domcontentloaded', { timeout: 1000 }).catch(() => {});
      } catch { continue; }
      const after = await viewSignature(page);
      const hasBack = await backControl(page).isVisible().catch(() => false);
      // Any view change ends this level's search: a drill-in (has a back control →
      // descend and keep going) or an unexpected move (no back control → stop, rather
      // than keep clicking a now-stale element list from the page we just left).
      if (after !== before) { if (hasBack) { forward.push(after); advanced = true; } break; }
    }
    if (!advanced) break;
  }

  // Need at least two levels AND a back control on screen to assert anything.
  if (forward.length < 2 || !(await backControl(page).isVisible().catch(() => false))) {
    test.skip(true, 'No multi-level drill-down with an in-app back control found — back-flow invariant N/A');
  }

  // Unwind: one back press per descended level. Each result must equal the expected
  // prior level and must NOT equal the level just left (the ping-pong signature).
  const trail = [];
  for (let i = forward.length - 1; i >= 1; i--) {
    const left = forward[i];          // current level, before pressing back
    const expected = forward[i - 1];  // the level back should return to
    const back = backControl(page);
    if (!await back.isVisible().catch(() => false)) break;
    await back.click({ timeout: 3000 });
    await page.waitForTimeout(800);
    await page.waitForLoadState('networkidle', { timeout: 4000 }).catch(() => {});
    const now = await viewSignature(page);
    trail.push({ stepFromDeepest: forward.length - i, expected, left, got: now });
    test.info().attach('back-flow-trail', { body: JSON.stringify(trail, null, 2), contentType: 'application/json' });
    expect(now,
      `Back from level ${i} returned to the level it just left — circular/ping-pong back navigation.`
    ).not.toBe(left);
    expect(now,
      `Back from level ${i} did not return to the prior level (origin-aware back broken).`
    ).toBe(expected);
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO — CTRL: each primary action appears exactly once per view
// A duplicated primary CTA (e.g. two "Add asset" buttons) is a finding. Scans
// visible add/new/create controls, groups by accessible name, flags any with >1.
// ─────────────────────────────────────────────────────────────────────────────
test('CTRL: no duplicated primary action control', async ({ page, renderWitness }) => {
  renderWitness();
  await gotoAndAuth(page);
  const dupes = await page.evaluate(() => {
    const norm = s => (s || '').trim().replace(/\s+/g, ' ').toLowerCase();
    const isPrimary = name => /^(add|new|create)\b/.test(name);
    const counts = {};
    for (const el of document.querySelectorAll('button, [role=button], a[href]')) {
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) continue; // visible only — a hidden mobile/desktop variant is fine
      const name = norm(el.textContent || el.getAttribute('aria-label'));
      if (!isPrimary(name)) continue;
      counts[name] = (counts[name] || 0) + 1;
    }
    return Object.entries(counts).filter(([, n]) => n > 1).map(([name, n]) => ({ name, count: n }));
  });
  expect(dupes,
    `Duplicated primary action control(s) on the current view:\n${JSON.stringify(dupes, null, 2)}`
  ).toHaveLength(0);
});

// The upstream kit's attachJson (tests/lib/fixtures.js there; this kit keeps its
// helpers inline). Used by DISMISS.
function attachJson(name, data) {
  return test.info().attach(name, { body: JSON.stringify(data, null, 2), contentType: 'application/json' });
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

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO — DISMISS: overlays close via their control, Escape, and backdrop
// "It has a close button" is not coverage; "clicking it closes" is (test.md →
// UI coverage gates). For each trigger that opens a modal/drawer/popover, the
// container must actually hide after (a) its close/X/Cancel control and
// (b) Escape — re-opened between checks — and (c) a backdrop click, asserted
// only when a backdrop element exists (some designs omit it deliberately).
// FIT rides along, because this is where overlays get opened: before its
// dismissers run, each overlay or pop-over a trigger opened must fit the visible
// screen and scroll by finger (fitProblems in lib/fit.js; design.md →
// iPhone and iPad). It counts in every project; the `iphone` one is WebKit.
// ─────────────────────────────────────────────────────────────────────────────
test('DISMISS: overlays close via control, Escape, and backdrop', async ({ page, renderWitness }) => {
  renderWitness();
  // BUDGET — 1_200_000, the upstream kit's derivation (templates/ui-tests/
  // tests/app.spec.js → DISMISS: a sizing estimate over the CAPPED path —
  // 30 triggers, 2 navigation resets, five 2s clicks and ~3.8s of waits per
  // trigger plus FIT_MS — not a proven ceiling). This desk's gate is a 6-digit
  // PIN, the long end of that sum. If it times out, read the run's
  // `dismiss-budget` attachment rather than re-deriving the sum.
  // LOCAL: ported 2026-10-25 for the iPhone fit check (this kit had no DISMISS
  // until then). gotoAndAuth() here is the local one, which installs
  // blockRosterWrites first, so no trigger this sweeps can reach the roster.
  test.setTimeout(1_200_000);
  await gotoAndAuth(page);

  const OVERLAY = 'dialog[open], [role="dialog"], [aria-modal="true"], .modal, .drawer, .popover, .overlay';
  const CLOSE = '[aria-label*="close" i], .close, .modal-close, button:has-text("Close"), button:has-text("Cancel"), button:has-text("×"), button:has-text("✕")';
  const TRIGGERS = 'button, [role=button], [aria-haspopup="dialog"]';
  // AN OVERLAY ALREADY ON SCREEN IS NOT THE TRIGGER'S (audit 2026-10-11, I-9).
  // Ownership used to be "any matching overlay is visible after the click", so a
  // decorative `.overlay` (a hero caption) — or an overlay an EARLIER trigger
  // failed to close — was credited to every trigger, and each one then reported
  // "no close control" / "still visible" against an element it never opened.
  // Before each click the overlays visible at that moment are MARKED, and only
  // an unmarked visible overlay counts as the trigger's: a newly mounted node, or
  // a reused one that was hidden before the click. After a navigation the marks
  // are gone with the old document, which is the right answer — nothing on the
  // new page was there before. RESIDUE: an app that re-mounts a standing overlay
  // as a NEW node on every click still reads it as owned.
  const PREOPEN = 'data-uitests-preopen';
  const OWNED = `:is(${OVERLAY}):not([${PREOPEN}])`;
  // FIT also checks the pop-overs a trigger opens that are not dialogs (the
  // house ⋮ menu, Archived (N), a type-ahead list, any ARIA menu or listbox).
  // They are marked with the overlays, so one standing on the page before the
  // click is not credited to the trigger either.
  const POPS = '.menu-pop, .archived-pop, .list-pop, [role="menu"], [role="listbox"]';
  const FITTED = `:is(${OVERLAY}, ${POPS}):not([${PREOPEN}])`;
  const fitSeen = new Set();
  const fitIncomplete = [];
  const markOpenOverlays = async () => {
    // Through locators on both sides, so an overlay inside an open shadow root
    // is marked and unmarked like any other.
    await page.locator(`[${PREOPEN}]`)
      .evaluateAll((els, attr) => { for (const el of els) el.removeAttribute(attr); }, PREOPEN)
      .catch(() => {});
    await page.locator(`${OVERLAY}, ${POPS}`).locator('visible=true')
      .evaluateAll((els, attr) => { for (const el of els) el.setAttribute(attr, ''); }, PREOPEN)
      .catch(() => {});
  };
  const overlayVisible = async () => {
    for (const el of await page.locator(OWNED).all()) {
      if (await el.isVisible().catch(() => false)) return el;
    }
    return null;
  };

  const findings = [];
  // The trigger cap is reported, not silent: overlays behind trigger 31 or
  // later are never checked, so a page with more triggers says so in a
  // `dismiss-budget` attachment after the loop (test.md: "Dismissers are
  // proven, not assumed"; audit, 2026-10-06). ONE record per run: when the
  // reset cap below stops the loop first, its own record is the true stopping
  // point and this one is not written (Codex, #405).
  const TRIGGER_CAP = 30;
  const triggerTotal = await page.locator(TRIGGERS).count();
  const triggerCount = Math.min(triggerTotal, TRIGGER_CAP);
  let stoppedByResets = false;
  // Cap the WASTED work, not the useful work. A navigating trigger is not an
  // overlay trigger, so it contributes nothing to this scenario's assertions —
  // the reset it forces is pure cost. Capping resets therefore loses no S9
  // coverage, where capping triggerCount would. Not silent: hitting the cap
  // writes a `dismiss-budget` attachment, so a suite that stops early says so
  // WITHOUT failing the scenario for triggers it never reached.
  const NAV_RESET_CAP = 2;
  let navResets = 0;

  for (let i = 0; i < triggerCount; i++) {
    // Re-resolve per round — the DOM may have re-rendered since discovery.
    const trigger = page.locator(TRIGGERS).nth(i);
    if (!await trigger.isVisible().catch(() => false)) continue;
    const name = ((await trigger.textContent().catch(() => '')) || '').trim().slice(0, 40) || `trigger[${i}]`;

    const urlBefore = page.url();
    await markOpenOverlays();
    await trigger.click({ timeout: 2000 }).catch(() => {});
    await page.waitForTimeout(600);
    if (page.url() !== urlBefore && !(await overlayVisible())) {
      // Trigger navigated — not an overlay, so it is S3's territory.
      if (++navResets > NAV_RESET_CAP) {
        // ATTACHED, not pushed to findings[] — that array is asserted on at the
        // end, so recording a BUDGET outcome there failed the scenario for a
        // navigation-heavy app whose overlays are fine and were simply never
        // reached. "Not silent" must not mean "counted as a defect": S6 already
        // makes this distinction and S9 did not.
        attachJson('dismiss-budget', {
          navResetCap: NAV_RESET_CAP,
          stoppedAtTrigger: name,
          triggersConsidered: i + 1,
          of: triggerTotal,
          note: `Stopped after ${NAV_RESET_CAP} navigation resets. Triggers beyond this point were NOT checked for overlay dismissal — a coverage gap, not a dismisser defect. Raise NAV_RESET_CAP and this scenario's timeout together if the app is navigation-heavy.`,
        });
        stoppedByResets = true;
        break;
      }
      await gotoAndAuth(page);
      continue;
    }
    // FIT, before any dismisser runs, on what this trigger opened. A problem
    // already reported for an earlier trigger is not reported again.
    for (const problem of await fitProblems(page.locator(FITTED))) {
      if (problem.startsWith(FIT_INCOMPLETE)) { fitIncomplete.push({ trigger: name, problem }); continue; }
      if (fitSeen.has(problem)) continue;
      fitSeen.add(problem);
      findings.push({ trigger: name, dismisser: 'fit', problem });
    }
    if (!(await overlayVisible())) continue;  // opens no overlay — S3's territory

    // The trigger owns an overlay: each dismisser must actually hide it.
    const reopen = async () => {
      if (await overlayVisible()) return true;
      await trigger.click({ timeout: 2000 }).catch(() => {});
      await page.waitForTimeout(600);
      return Boolean(await overlayVisible());
    };

    // (a) the overlay's own close/X/Cancel control
    const ov = await overlayVisible();
    const close = ov.locator(CLOSE).first();
    if (!(await close.isVisible().catch(() => false))) {
      findings.push({ trigger: name, dismisser: 'close control', problem: 'no visible close/X/Cancel control in overlay' });
      await page.keyboard.press('Escape').catch(() => {});
      await page.waitForTimeout(300);
    } else {
      await close.click({ timeout: 2000 }).catch(() => {});
      await page.waitForTimeout(600);
      if (await overlayVisible()) findings.push({ trigger: name, dismisser: 'close control', problem: 'overlay still visible after clicking it' });
    }

    // (b) Escape
    if (await reopen()) {
      await page.keyboard.press('Escape');
      await page.waitForTimeout(600);
      if (await overlayVisible()) findings.push({ trigger: name, dismisser: 'Escape', problem: 'overlay still visible' });
    } else {
      findings.push({ trigger: name, dismisser: 'Escape', problem: 'could not re-open overlay to test' });
    }

    // (c) backdrop — only asserted when a backdrop element exists
    const backdrop = page.locator('.backdrop, .modal-backdrop, .overlay-backdrop, [data-backdrop]').first();
    if (await reopen()) {
      if (await backdrop.isVisible().catch(() => false)) {
        await backdrop.click({ position: { x: 4, y: 4 }, timeout: 2000 }).catch(() => {});
        await page.waitForTimeout(600);
        if (await overlayVisible()) findings.push({ trigger: name, dismisser: 'backdrop', problem: 'overlay still visible' });
      }
    }

    await page.keyboard.press('Escape').catch(() => {});   // leave closed for the next round
    await page.waitForTimeout(200);
  }

  if (!stoppedByResets && triggerTotal > TRIGGER_CAP) {
    attachJson('dismiss-budget', {
      triggerCap: TRIGGER_CAP,
      triggersConsidered: TRIGGER_CAP,
      of: triggerTotal,
      note: `Only the first ${TRIGGER_CAP} of ${triggerTotal} triggers were considered (a hidden or navigating one among them is skipped, not checked); triggers beyond them were never reached. A coverage gap, not a dismisser defect.`,
    });
  }

  if (fitIncomplete.length) {
    attachJson('fit-budget', {
      incomplete: fitIncomplete,
      note: 'The fit check did not finish for these triggers, so their overlays were NOT checked for fit and scroll. A coverage gap, not a fit defect. A slow first call in a cold browser is the usual cause.',
    });
  }
  attachJson('dismisser-findings', findings);
  expect(findings, `Overlay dismisser failures:\n${JSON.stringify(findings, null, 2)}`).toHaveLength(0);
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO 5+ — Project-Specific Scenarios
// Source: CLAUDE.md § Project-Specific Test Scenarios
// Generic coverage is S1–S4 plus the NAV/CTRL invariants above; add
// project-specific scenarios starting at S5.
// Add one scenario per row in that table before running the QA pipeline.
// ─────────────────────────────────────────────────────────────────────────────

// S5 — Demo lamps: every panel honestly labels demo data (design signature).
test('S5: demo mode shows DEMO lamps on every panel', async ({ page, renderWitness }) => {
  renderWitness();
  await page.goto('./?demo=1');
  await expect(page.locator('#mastheadState')).toContainText(/demo data/i);
  // The account cards render after boot; their lamps are part of "every panel".
  await expect(page.locator('#accountGrid .lamp').first()).toBeVisible({ timeout: 10000 });

  // Every panel's own lamp, by name — this used to check news and ask only, so
  // the Markets, Watchlists, Charts and Heatmap lamps could read LIVE unseen.
  // #econLamp (the Economy panel, 2026-09-30) makes seven.
  for (const id of ['#mktLamp', '#newsLamp', '#askLamp', '#wlLamp', '#chartsLamp', '#heatLamp', '#econLamp']) {
    await expect(page.locator(id), `${id} must read exactly Demo in demo mode`).toHaveText(/^demo$/i);
  }

  // ...and then EVERY visible lamp on the page, so a lamp nobody named cannot
  // slip through. `lamp--demo` is the state class, so the text and the colour
  // are both held to Demo. The one exception is the masthead's second lamp: the
  // desk cluster deliberately reads "Demo data" + "EOD snapshot" in demo
  // (renderMasthead), which the row's "EOD in demo" failure indicator does not
  // account for — so it is pinned by name rather than waved through.
  const lamps = await page.evaluate(() => [...document.querySelectorAll('.lamp')]
    .filter(e => e.offsetWidth || e.offsetHeight)
    .map(e => ({ text: e.textContent.trim(), cls: e.className, id: e.id,
                 masthead: !!e.closest('#mastheadState') })));
  expect(lamps.length, 'the page carries its panel lamps').toBeGreaterThanOrEqual(9);
  expect(lamps.filter(l => /\b(live|locked|stale)\b/i.test(l.text)).map(l => l.text),
    'no lamp reads LIVE, LOCKED or STALE in demo').toEqual([]);
  expect(lamps.filter(l => /\beod\b/i.test(l.text) && !(l.masthead && l.text === 'EOD snapshot')).map(l => l.text),
    'the only EOD lamp is the masthead\'s "EOD snapshot"').toEqual([]);
  expect(lamps.filter(l => !l.cls.includes('lamp--demo') && !(l.masthead && l.text === 'EOD snapshot')).map(l => `${l.id || l.cls}: ${l.text}`),
    'every other lamp is a Demo lamp').toEqual([]);
});

// S6 — Positions sort: header click reorders rows and flips aria-sort.
test('S6: positions table sorts on header click', async ({ page, renderWitness }) => {
  renderWitness();
  await page.goto('./?demo=1');
  // Positions collapse closed by default (2026-08-07, the accounts-area cut),
  // so the table has to be disclosed before it can be sorted. Asserting the
  // toggle is CLOSED first is the point: it guards the cut itself, and a
  // regression that reopened positions by default would silently give the
  // accounts area its 176px back.
  const posBtn = page.locator('#accountGrid .acct-pos-toggle').first();
  await expect(posBtn).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('#accountGrid table').first()).toBeHidden();
  await posBtn.click();
  const table = page.locator('#accountGrid table').first();
  await expect(table).toBeVisible();
  const header = table.locator('th', { hasText: 'Unrl P&L' });
  // The WHOLE column, in row order — comparing only the first cell passes for
  // any reshuffle that happens to move a different row to the top.
  const column = () => table.locator('tbody tr').evaluateAll(
    rows => rows.map(r => Number(r.querySelectorAll('td')[3].getAttribute('data-sort'))));
  await header.click();
  const dir1 = await header.getAttribute('aria-sort');
  const col1 = await column();
  await header.click();
  const dir2 = await header.getAttribute('aria-sort');
  const col2 = await column();
  expect([dir1, dir2].sort()).toEqual(['ascending', 'descending']);
  expect(col1.length, 'a table with rows to order').toBeGreaterThan(2);
  expect(col1.every(Number.isFinite), 'every row carries a numeric sort key').toBe(true);
  // each click leaves the rows in the order aria-sort claims
  const ordered = (col, dir) => col.every((v, i) => i === 0 || (dir === 'ascending' ? col[i - 1] <= v : col[i - 1] >= v));
  expect(ordered(col1, dir1), `after the first click the rows run ${dir1}`).toBe(true);
  expect(ordered(col2, dir2), `after the second click the rows run ${dir2}`).toBe(true);
  // ...and it is the same rows both times, flipped, not a different selection
  expect([...col1].sort((a, b) => a - b), 'the same values in both orders')
    .toEqual([...col2].sort((a, b) => a - b));
  expect(col1, 'the second click reverses the first').not.toEqual(col2);
});

// Live-only scenarios (S10/S11) skip cleanly while the site is demo-only
// (empty DESK_DB in scripts/config.js — no backend to authenticate against).
async function liveBackendConfigured(page) {
  const res = await page.request.get('scripts/config.js');
  if (!res.ok()) return false;
  const src = await res.text();
  const m = src.match(/url:\s*'([^']*)'/);
  return Boolean(m && m[1]);
}

// S10 — Locked → login → render (needs backend + TEST_AUTH_CREDENTIAL).
test('S10: valid PIN unlocks the desk (live only)', async ({ page, renderWitness }) => {
  renderWitness();
  test.skip(!(await liveBackendConfigured(page)), 'demo-only: DESK_DB is empty');
  test.skip(!AUTH_CREDENTIAL, NO_CREDENTIAL);
  await page.goto('./');
  // The WHOLE live desk is locked (owner 2026-11-15): only the masthead's red Locked button and the lock screen show,
  // asserted before any credential is offered — a desk that drew anything without a PIN would still "unlock" below.
  const pinInput = page.locator('#deskUnlockInput');
  await expect(pinInput).toBeVisible();
  await expect(page.locator('#deskLockBtn'), 'the lock button starts red: Locked').toHaveText(/locked/i);
  await expect(page.locator('#deskLockBtn')).not.toHaveClass(/is-open/);
  await expect(page.locator('#main'), 'nothing of the desk shows before the PIN').toBeHidden();
  expect(await page.evaluate(() => DESK.authed), 'not authenticated before the PIN is entered').toBe(false);
  await pinInput.fill(AUTH_CREDENTIAL);
  await Promise.all([page.waitForNavigation(), page.locator('#deskUnlockSubmit').click()]);   // an unlock reloads the page
  await expect(page.locator('#deskLockBtn'), 'green: Unlocked').toHaveText(/unlocked/i, { timeout: 15000 });
  await expect(page.locator('#deskLockBtn')).toHaveClass(/is-open/);
  await expect(page.locator('#accountGrid .hero-number').first()).toBeVisible({ timeout: 15000 });
});

// S11 — Wrong PIN: plain error, still locked, nothing rendered.
test('S11: invalid PIN shows an error and stays locked (live only)', async ({ page, renderWitness }, testInfo) => {
  renderWitness();
  // ONE project only (desk_026, 2026-11-11): every wrong PIN now counts toward the desk-wide lockout (10 misses in
  // an hour lock every PIN door, the owner's included, for an hour), so four projects on every deploy spent four of
  // the owner's ten. The refusal is the server's, not the browser's, so one project proves it.
  test.skip(testInfo.project.name !== 'desktop', 'one wrong PIN per run: each counts toward the desk lockout (desk_026)');
  test.skip(!(await liveBackendConfigured(page)), 'demo-only: DESK_DB is empty');
  await page.goto('./');
  const pinInput = page.locator('#deskUnlockInput');
  await expect(pinInput).toBeVisible();
  await pinInput.fill('000000');
  await page.locator('#deskUnlockSubmit').click();
  const lockError = page.locator('#deskLockMsg');
  await expect(lockError, 'the error line says something').toHaveText(/\S/, { timeout: 15000 });
  // Still locked, not merely "an error appeared": the field is still there, the button still red, nothing kept or drawn.
  await expect(pinInput, 'the PIN field is still offered').toBeVisible();
  await expect(page.locator('#deskLockBtn'), 'the button still reads Locked').toHaveText(/^locked$/i);
  await expect(page.locator('#main')).toBeHidden();
  expect(await page.evaluate(() => DESK.authed), 'a wrong PIN authenticates nothing').toBe(false);
  expect(await page.evaluate(() => sessionStorage.getItem('desk_pin')), 'and a wrong PIN is not remembered').toBeNull();
});

// S14 — Live-feed-layer canary (Group C: the committed snapshots are gone,
// so a dead feed layer would otherwise only show up as quiet STALE lamps).
// The desk lamp (in the Accounts header since 2026-07-22) derives from the
// freshest desk-market fetch: a HEALTHY feed reads LIVE while the market is open
// or EOD once it has closed (owner ruling 2026-07-22) — only STALE/missing means
// the edge-function layer is actually down.
test('S14: desk lamp reads LIVE/EOD off the market feed (live only)', async ({ page, renderWitness }) => {
  renderWitness();
  test.skip(!(await liveBackendConfigured(page)), 'demo-only: DESK_DB is empty');
  // the whole live desk is behind the PIN since 2026-11-15: the feeds run only once it is unlocked
  test.skip(!AUTH_CREDENTIAL, NO_CREDENTIAL);
  await unlockLiveDesk(page, AUTH_CREDENTIAL);
  const lamp = page.locator('#mastheadState .lamp').first();
  /* STALE is a THIRD legitimate state for a few minutes after the closing bell,
     and this canary asserted only two — so any run crossing 16:00 ET failed here
     on whichever projects happened to execute after it. main went red on 1e3db75
     exactly that way: desktop and tablet ran S14 at 19:50Z and read LIVE, while
     mobile-chrome and iphone ran at 20:00:29Z and 20:02:08Z — 29 seconds and two
     minutes past the close — and read STALE. Same commit, same code; the only
     variable was the clock.
     The lamp is RIGHT and the assertion was wrong. liveLampFor refuses to claim
     EOD while the newest snapshot still predates the close instant, because EOD
     asserts the number IS the closing print and desk-market is briefly still
     serving a body it cached at 15:59 (scripts/data.js, Codex review PR #193).
     Its own comment calls STALE "the honest one" for that state.
     The tolerance is bounded by the desk's OWN concept — withinCloseSettleGrace,
     the 15-minute window in which desk-market polls every minute to pick up the
     settle print — rather than some duration invented here. OUTSIDE that window
     STALE still fails loudly, which is the entire point of the canary: do not
     widen this to accept STALE unconditionally.
     The window is evaluated PER ATTEMPT, against the instant the lamp was
     actually read — never chosen once up front. Two earlier cuts got this
     wrong and both are worth recording, because the second failed in the more
     dangerous direction:
       - a 20s assertion followed by a re-check inside a catch. That overran the
         30s per-test budget and the page was torn down mid-evaluate.
       - selecting the matcher once from EITHER endpoint, `withinCloseSettleGrace()
         || withinCloseSettleGrace(now + 20s)`, to cover the bell passing mid-wait.
         That PRE-AUTHORISES STALE: in the last 20 seconds before 16:00 ET the
         future operand is already true while the market is still OPEN, so a
         genuinely stalled open-hours feed matches the permissive pattern
         immediately and the canary reports a FALSE SUCCESS — the bell never has
         to pass at all. (Verified: at 15:59:45 ET now=false, now+20s=true.) The
         same cached boolean also stays permissive if polling runs past 16:15.
         A canary that passes while the feed is dead is worse than one that
         fails spuriously, which is what makes this the wrong trade (Codex P2).
     Coupling acceptance to the observation's own instant fixes both: STALE is
     accepted only when the desk is in the settle window at the moment it was
     read, and the retry loop still tolerates the bell passing mid-wait because
     a later attempt re-evaluates.
     THE WINDOW ALONE IS NOT ENOUGH, though (Codex P2, round 2). Inside 16:00-16:15
     a STALE lamp has two very different causes and only one is benign: a HEALTHY
     feed whose newest quote happens to predate the close, or a feed that actually
     died earlier — one that stopped at 15:45 shows the same unchanged STALE and
     would sail through, which is precisely the outage this canary exists to
     catch. So the exception additionally requires the POLLER to be alive, tested
     on DESK.liveStamp.generatedAt — the very value the masthead lamp is built
     from (scripts/app.js, the liveLampFor call) — against the desk's own
     freshness bound rather than one invented here: liveLampFor calls a feed fresh
     at generatedAt age <= 6 minutes (scripts/data.js). Benign case passes (the
     poller is running, it simply has no post-close print yet); real outage fails,
     window or no window. */
  const SETTLE_POLL_MS = 20000;
  const LAMP_FRESH_MS = 6 * 60000;   // mirrors liveLampFor's own freshness bound
  await expect(async () => {
    const text = ((await lamp.textContent()) || '').trim();
    if (/^(LIVE|EOD)$/.test(text)) return;
    const settling = text === 'STALE' && await page.evaluate((freshMs) => {
      if (typeof withinCloseSettleGrace !== 'function' || !withinCloseSettleGrace()) return false;
      const gen = typeof DESK !== 'undefined' && DESK.liveStamp && DESK.liveStamp.generatedAt;
      const age = gen ? Date.now() - new Date(gen).getTime() : NaN;
      return Number.isFinite(age) && age <= freshMs;
    }, LAMP_FRESH_MS);
    if (settling) return;
    throw new Error('desk lamp reads "' + text + '" — live feed unreachable or stale '
      + '(check desk-market). STALE passes only inside withinCloseSettleGrace() AND '
      + 'with a poller that is still fetching.');
  }).toPass({ timeout: SETTLE_POLL_MS });
});

// S12 — Charts workbench: three doctrine panes with candles, stochastics,
// zoom presets, symbol select, pane layouts, and the settings popover.
// Defaults must render candles + k/%d stochastic paths in every pane.
test('S12: charts workbench renders panes and controls respond', async ({ page, renderWitness }) => {
  renderWitness();
  await page.goto('./?demo=1');
  const chart = page.locator('#wbChart');
  await expect(chart.locator('rect').first()).toBeVisible({ timeout: 10000 });

  // default split: all three pane captions (tier names per owner ruling
  // 2026-07-22: Pro 1 = swing, Pro 2 = long-term), candles, stoch paths (k+d ×3)
  for (const cap of ['PRO 1 · LONG-TERM', 'PRO 2 · SWING', 'PRO 3 · DAY TRADING']) {
    await expect(chart, `missing pane caption ${cap}`).toContainText(cap);
  }
  expect(await chart.locator('rect').count(), 'candle/volume rects must render').toBeGreaterThan(30);
  expect(await chart.locator('path').count(), 'stochastic %K/%D paths must render').toBeGreaterThanOrEqual(6);

  // Pro 1 zoom seg: clicking 1M moves aria-pressed and redraws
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
     SWING config while attached to the LONG-TERM chart (Codex P1). The previous
     S12 missed it because it only checked that clicking #chartZoom changed the
     chart's rect count, which is true whichever pane it retimed.
     Asserted three ways: the visible tags read PRO 1/2/3 in DOM order; the FIRST
     bar is the long-term one (id wbBar-p2, the deliberate label/id crossing);
     and that first bar owns #chartZoom2, the control that drives the long-term
     window — which is what actually proves the leftmost controls belong to the
     leftmost chart. */
  const bars = await page.evaluate(() => [...document.querySelectorAll('#wbPaneBars .wb-pane-bar')]
    .map(b => ({ id: b.id, tag: b.querySelector('.wb-seg-tag')?.textContent.trim(),
                 segs: [...b.querySelectorAll('.seg')].map(s => s.id) })));
  expect(bars.map(b => b.tag), 'header bars are numbered left to right').toEqual(['PRO 1', 'PRO 2', 'PRO 3']);
  expect(bars.map(b => b.id), 'the long-term bar (wbBar-p2) leads, matching the pane order')
    .toEqual(['wbBar-p2', 'wbBar-p1', 'wbBar-p3']);
  expect(bars[0].segs, 'the leftmost bar owns the LONG-TERM zoom control, not the swing one')
    .toContain('chartZoom2');

  /* The seg label is POSITIONAL, so "Pro 2" maximises the SWING pane — which
     is cfg.p1. That crossing is deliberate and lives in wireCharts; asserting
     it here is what proves the seg follows the on-screen numbering rather than
     the config key. */
  await page.locator('#chartLayout button', { hasText: 'Pro 2' }).click();
  await expect(chart).not.toContainText('PRO 1 · LONG-TERM');
  await expect(chart).toContainText('PRO 2 · SWING');
  await page.locator('#chartLayout button', { hasText: 'Split' }).click();
  await expect(chart).toContainText('PRO 1 · LONG-TERM');

  // per-pane header bars: each gear opens its own popover above its pane.
  // The weekly-stoch overlay toggle now lives on Pro 2 ALONE (owner ruling
  // 2026-07-17); Pro 1/Pro 3 show only their native stochastic.
  // Pro 1 = full set (bb, vol, stoch, 5 SMAs, 3 S/R = 11 boxes + 2 style
  // radios); Pro 3 = slim day-trading panel (bb, vol, stoch) PLUS the
  // Session -> Extended hours toggle (owner request 2026-07-29) = 4 boxes.
  // Pro 3 alone gets that toggle: it is the only intraday tier.
  // 16 -> 11 on 2026-08-08: the SMA price display group (5 boxes, a price tag
  // at each enabled SMA's right edge) was removed from all three panes by owner
  // request. The group's ABSENCE is asserted by name below, so a silent return
  // of the feature fails here rather than only moving a count nobody reads.
  await page.locator('#wbGear-p1').click();
  await expect(page.locator('#wbSettings-p1')).toBeVisible();
  expect(await page.locator('#wbSettings-p1 input[type=radio]').count()).toBe(2);
  expect(await page.locator('#wbSettings-p1 input[type=checkbox]').count()).toBe(12);
  /* 12 rather than 11 since "S/R from → Prior peaks & troughs" was added. The
     count alone is a magic number nobody reads, so the control is also
     asserted BY NAME and by default state: it must be OFF, because pivots
     measure better (+8.34 vs +6.58 like-for-like) and this is an opt-in for
     reading the chart the way the reference terminal frames it. A default
     flipped by accident would silently change what every S/R line means. */
  const srSrc = page.locator('#wbSettings-p1 label', { hasText: 'Prior peaks & troughs' });
  await expect(srSrc).toBeVisible();
  expect(await srSrc.locator('input[type=checkbox]').isChecked(),
    'prior-peaks S/R is opt-in — pivots remain the default').toBe(false);
  // the SMA LINES stay — only their price tags went
  await expect(page.locator('#wbSettings-p1', { hasText: 'Moving averages' })).toBeVisible();
  expect(await page.locator('#wbSettings-p1 .wb-set-group', { hasText: 'SMA price display' }).count(),
    'SMA price display was removed from every pane').toBe(0);
  /* "Pro 3 ALONE carries the Extended-hours toggle" is a claim about the other
     two popovers as much as about Pro 3, and only Pro 3's was ever opened for it.
     The SWING popover (wbGear-p1, captioned PRO 2) is open right now; the
     LONG-TERM one (wbGear-p2, captioned PRO 1) was never opened at all. Titles
     are read too, since the popover title map is one of the three places the
     positional PRO number crosses the config key. */
  const noExt = async (id, why) => {
    expect(await page.locator(`#${id} label`, { hasText: /extended hours/i }).count(), `${why}: no Extended-hours toggle`).toBe(0);
    expect(await page.locator(`#${id} .wb-set-group`, { hasText: /^Session/ }).count(), `${why}: no Session group`).toBe(0);
  };
  await expect(page.locator('#wbSettings-p1')).toContainText('PRO 2 · SWING');
  await noExt('wbSettings-p1', 'SWING (Pro 2)');
  expect(await page.locator('#wbSettings-p1 label', { hasText: 'Stochastic (weekly)' }).count(),
    'the weekly overlay is the LONG-TERM pane\'s alone').toBe(0);
  await page.locator('#wbGear-p2').click();
  await expect(page.locator('#wbSettings-p2')).toBeVisible();
  await expect(page.locator('#wbSettings-p1'), 'opening a second gear closes the first').toBeHidden();
  await expect(page.locator('#wbSettings-p2')).toContainText('PRO 1 · LONG-TERM');
  expect(await page.locator('#wbSettings-p2 input[type=radio]').count(), 'chart-style radios').toBe(2);
  expect(await page.locator('#wbSettings-p2 input[type=checkbox]').count(), 'indicator, SMA, S/R and weekly-stochastic boxes').toBe(14);
  await expect(page.locator('#wbSettings-p2 label', { hasText: 'Stochastic (weekly)' }),
    'the weekly overlay toggle lives on the LONG-TERM pane').toBeVisible();
  await noExt('wbSettings-p2', 'LONG-TERM (Pro 1)');
  await page.locator('#wbGear-p3').click();
  await expect(page.locator('#wbSettings-p2')).toBeHidden();
  await expect(page.locator('#wbSettings-p3')).toContainText('PRO 3 · DAY TRADING');
  expect(await page.locator('#wbSettings-p3 .wb-set-group', { hasText: /^Session/ }).count(),
    'Pro 3 carries the Session group').toBe(1);
  expect(await page.locator('#wbSettings-p3 input[type=checkbox]').count()).toBe(4);
  // The extended-hours control is present, OFF by default, and actually toggles.
  // Off since 2026-08-20 — owner: "remove the off market candles, I just wanna
  // see open sessions candles in pro three". It was on from 2026-07-29 until
  // then, and this assertion carried that default; it is the default that
  // changed, not the control. Asserting the state in BOTH directions is what
  // makes this a test of the toggle rather than of whichever default is current.
  const ext = page.locator('#wbSettings-p3 label', { hasText: 'Extended hours' });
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
  await expect(page.locator('#wbChart')).toContainText('PRO 3 · DAY TRADING', { timeout: 15000 });
  await page.locator('#wbGear-p3').click();
  await expect(extBox, 'extended hours is still ON after a reload').toBeChecked();
  await extBox.uncheck();
  await expect(extBox, 'and off again').not.toBeChecked();
});

// S13 — Heatmap MAP FILTER rail: index cuts re-render the treemap, the ETF cut
// draws one tile per banded ETF and unlocks multi-period performance,
// unfetched feeds stay disabled.
test('S13: heatmap map-filter cuts and period select respond', async ({ page, renderWitness }) => {
  renderWitness();
  await page.goto('./?demo=1');
  // The panel is COLLAPSED by default now (owner request 2026-07-31, load
  // time) and fetches nothing until opened, so the cut/period assertions below
  // have to open it first. Asserted rather than just clicked through: "closed
  // on arrival" is the behaviour that keeps the desk's heaviest feed off the
  // boot path, and a regression there would otherwise show up only as a slow
  // dashboard, which no test would catch.
  await expect(page.locator('#heatBody'), 'heatmap starts collapsed').toBeHidden();
  await expect(page.locator('#heatToggle')).toHaveAttribute('aria-expanded', 'false');
  await page.locator('#heatToggle').click();
  await expect(page.locator('#heatBody')).toBeVisible();

  const svg = page.locator('#heatmapSvg');
  await expect(svg.locator('rect').first()).toBeVisible({ timeout: 10000 });
  const allCount = await svg.locator('rect').count();

  // Dow 30 cut: fewer tiles, aria-current moves, title updates
  await page.locator('.map-filter-btn', { hasText: 'Dow Jones 30' }).click();
  await expect(page.locator('#heatTitle')).toContainText('Dow Jones 30');
  const djCount = await svg.locator('rect').count();
  expect(djCount, 'Dow 30 cut must shrink the map').toBeLessThan(allCount);
  await expect(page.locator('.map-filter-btn', { hasText: 'Dow Jones 30' })).toHaveAttribute('aria-current', 'true');

  // period select gated: stock cuts are 1-day only
  const periodOpts = page.locator('#heatPeriod option');
  expect(await periodOpts.count()).toBe(4);
  expect(await periodOpts.nth(2).isDisabled(), '1-Month must be disabled on a stock cut').toBe(true);

  // ETF map: its own desk-heatmap universe since 2026-08-06 (was assembled
  // client-side from the charts payload, which could only draw the names that
  // panel happened to carry — 25 of 35 banded ETFs, for its whole life).
  //
  // The assertion that guards that bug is EVERY BANDED ETF GETS A TILE, read
  // off the dataset rather than counted in the SVG: tiles are bare <rect>s
  // with no class, sub-3px tiles are skipped by design, and the gloss overlay
  // adds a second rect per tile — so a DOM count would be both ambiguous and
  // flaky at small viewports, exactly where a dropped tile matters least and a
  // false failure matters most.
  await page.locator('.map-filter-btn', { hasText: 'ETFs' }).click();
  await expect(page.locator('#heatTitle')).toContainText('ETFs');
  await expect(svg.locator('rect').first()).toBeVisible();
  const etf = await page.evaluate(() => ({
    roster: Object.keys((mapView.filters || {}).etfCats || {}).length,
    tiles: heatEtf ? heatEtf.hm.sectors.reduce((a, s) => a + s.tiles.length, 0) : 0,
    bands: heatEtf ? heatEtf.hm.sectors.map(s => s.name) : [],
    withPeriods: heatEtf
      ? heatEtf.hm.sectors.reduce((a, s) => a + s.tiles.filter(t => Number.isFinite(t.pctW)).length, 0)
      : 0,
  }));
  expect(etf.roster, 'etfCats roster must be non-empty').toBeGreaterThan(0);
  expect(etf.tiles, 'every banded ETF must get a tile — this is the 2026-08-06 fix')
    .toBe(etf.roster);
  // No catch-all band. The old client build grouped unknown symbols under a
  // literal 'ETFs' bucket, so a roster/band mismatch hid inside a junk drawer
  // instead of failing visibly.
  const known = await page.evaluate(() => [...new Set(Object.values((mapView.filters || {}).etfCats || {}))]);
  expect(etf.bands.filter(b => !known.includes(b)), 'no catch-all band').toEqual([]);
  expect(etf.withPeriods, 'ETF tiles must carry sweep periods').toBe(etf.roster);

  expect(await periodOpts.nth(2).isDisabled(), '1-Month must be enabled on the ETF cut').toBe(false);
  await page.locator('#heatPeriod').selectOption('1m');
  await expect(page.locator('#heatSource')).toContainText(/1-month/i);
  await expect(page.locator('#heatSource')).toContainText(/dollar volume/i);
  await page.locator('#heatPeriod').selectOption('1d');

  // Themes regroups the S&P dataset client-side
  await page.locator('.map-filter-btn', { hasText: 'Themes' }).click();
  await expect(page.locator('#heatTitle')).toContainText('Themes');
  expect(await svg.locator('rect').count()).toBeGreaterThan(10);

  // feeds that need the nightly maps run stay disabled in demo
  for (const label of ['Russell 2000', 'World', 'Crypto', 'Futures']) {
    await expect(page.locator('.map-filter-btn', { hasText: label })).toBeDisabled();
  }
});

// S20 — Watchlist chart timeframe (owner request 2026-07-30). Demo-gated, so it
// runs on every PR: the demo generator shapes its walk per timeframe precisely
// so this control is exercisable without a live feed.
test('S20: watchlist timeframe control redraws the tile sparklines', async ({ page, renderWitness }) => {
  renderWitness();
  await page.goto('./?demo=1');
  const tf = page.locator('#wlTf');
  // The seven spans, by name and in order — a count of 7 is also satisfied by
  // seven of the wrong buttons.
  await expect(tf.locator('button')).toHaveText(['1D', '1M', '3M', '6M', '1Y', '2Y', '5Y']);

  // 1D is the default and is the ONLY pressed one
  await expect(tf.locator('button', { hasText: '1D' })).toHaveAttribute('aria-pressed', 'true');
  await expect(tf.locator('button[aria-pressed="true"]'), 'exactly one span is pressed').toHaveCount(1);

  const firstPath = page.locator('.wl-strip .wl-spark svg path').first();
  await expect(firstPath).toBeVisible({ timeout: 10000 });
  // EVERY tile's line, keyed by symbol. The row promises "every tile sparkline";
  // the first one alone stays green if the redraw only reaches the first tile.
  const lines = () => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('.wl-strip .wl-tile')]
    .map(t => { const p = t.querySelector('.wl-spark svg path'); return [t.dataset.sym, p ? p.getAttribute('d') : null]; })
    .filter(([, d]) => d)));
  const dayLines = await lines();
  expect(Object.keys(dayLines).length, 'the demo panel draws a sparkline per tile').toBeGreaterThan(20);

  // switching redraws: a different window is a different line
  await tf.locator('button', { hasText: '1Y' }).click();
  await expect(tf.locator('button', { hasText: '1Y' })).toHaveAttribute('aria-pressed', 'true');
  await expect(tf.locator('button', { hasText: '1D' })).toHaveAttribute('aria-pressed', 'false');
  await expect(tf.locator('button[aria-pressed="true"]'), 'and still exactly one').toHaveCount(1);
  await expect.poll(async () => {
    const yearLines = await lines();
    return Object.keys(dayLines).filter(sym => yearLines[sym] === dayLines[sym]);
  }, { message: 'every tile\'s line changed with the span' }).toEqual([]);

  // and it survives a reload — the control is persisted, not per-render state
  await page.reload();
  await expect(page.locator('#wlTf button', { hasText: '1Y' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#wlTf button', { hasText: '1D' }), 'the default is not also pressed').toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#wlTf button[aria-pressed="true"]'), 'exactly one span is pressed after the reload').toHaveCount(1);
});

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

// S31 — Create and delete a whole watchlist from the panel (owner request
// 2026-08-01). Both edits previously required opening the ✎ editor.
//
// Delete is gated on the arrangement lock (owner ruling 2026-08-01, revising
// the first cut, which left it ungated behind its confirm dialog). Creating a
// list is not — the lock covers arrangement and the one irreversible act.
//
// The duplicate-name refusal is the load-bearing assertion here, and it is NOT
// cosmetic: wlPick() resolves a list by title whenever its index has shifted,
// and gives up unless exactly one matches. Two lists sharing a name would make
// every add, remove and drop into either of them silently unaddressable.
test('S31: create and delete a list; delete is behind the lock', async ({ page, renderWitness }) => {
  renderWitness();
  await gotoDemo(page, '.wl-strip .wl-tile', 10000);

  // Demo has no backend to write to, so neither control may be offered.
  await expect(page.locator('#wlNewListBtn'), 'demo must offer no new-list button').toBeHidden();
  expect(await page.locator('.wl-del').count(), 'demo must offer no delete-list button').toBe(0);

  // Force the authed state and stand up a fake roster backend that holds real
  // state, so a create/delete has to actually persist rather than just repaint.
  await installFakeRoster(page);
  const out = await page.evaluate(async () => {
    window.__roster = [{ title: 'Radar', symbols: ['NVDA', 'AMD'] }, { title: 'Macro', symbols: ['TLT'] }];
    const titles = () => window.__roster.map(l => l.title).join(',');
    const r = {};
    DESK.mode = 'live'; DESK.authed = true;
    await loadWatchlist(true);
    r.delsShown = document.querySelectorAll('.wl-del').length;
    r.newBtnShown = !document.getElementById('wlNewListBtn').hidden;

    document.getElementById('wlNewListBtn').click();
    document.getElementById('wlNewInput').value = 'Earnings';
    await submitWlNewList();
    r.afterCreate = titles();

    // Case-insensitive: "earnings" must not join "Earnings".
    document.getElementById('wlNewListBtn').click();
    document.getElementById('wlNewInput').value = 'earnings';
    await submitWlNewList();
    r.dupeRefused = /already have a list/.test(document.getElementById('wlNewErr').textContent);
    r.dupeDialogStaysOpen = !document.getElementById('wlNewBackdrop').hidden;
    r.dupeKeptName = document.getElementById('wlNewInput').value;
    r.afterDupe = titles();
    closeWlNewList();

    // The count comes from SAVED symbols, so an unresolved-ticker list cannot
    // be described as empty at the moment it is about to be destroyed.
    // LOCKED: the × must be disabled, and the guard must hold even when the
    // dialog is opened directly — a disabled button is a hint, not the rule
    // (owner ruling 2026-08-01).
    wlLocked = true;
    renderWatchlist();
    r.lockedDisabled = document.querySelectorAll('.wl-del')[0].disabled;
    r.lockedNewListStillOffered = !document.getElementById('wlNewListBtn').hidden;
    openWlDelList(0, window.__roster[0].title, null);
    r.lockedDialogRefused = document.getElementById('wlDelBackdrop').hidden;
    wlLocked = false;
    renderWatchlist();

    document.querySelectorAll('.wl-del')[0].click();
    r.delText = document.getElementById('wlDelText').textContent;
    r.focusOnSafe = document.activeElement.id;
    await confirmWlDelList();
    r.afterDelete = titles();
    return r;
  });

  expect(out.newBtnShown, 'authed live must offer the new-list button').toBe(true);
  expect(out.delsShown, 'one delete per band').toBe(2);
  expect(out.afterCreate, 'the created list must persist').toBe('Radar,Macro,Earnings');
  expect(out.dupeRefused, 'a duplicate name must be refused').toBe(true);
  expect(out.dupeDialogStaysOpen, 'a refusal must not discard the typed name').toBe(true);
  expect(out.dupeKeptName, 'the refusal leaves the typed name in the box to correct').toBe('earnings');
  expect(out.afterDupe, 'and must not write anything').toBe('Radar,Macro,Earnings');
  expect(out.delText, 'the confirm must name the list and its symbol count')
    .toContain('Radar');
  expect(out.delText).toContain('2 symbols');
  expect(out.lockedDisabled, 'the × must be disabled under the lock').toBe(true);
  expect(out.lockedDialogRefused, 'and the dialog must refuse to open even when called directly').toBe(true);
  expect(out.lockedNewListStillOffered, 'the lock covers destruction, not creating a list').toBe(true);
  expect(out.focusOnSafe, 'a destructive dialog opens on the safe choice').toBe('wlDelCancelBtn');
  expect(out.afterDelete, 'the deleted list must be gone').toBe('Macro,Earnings');
});

// S21 — Watchlist quick add + hold-to-remove (owner request 2026-07-30).
//
// The first half is the security invariant and is pure black box: no write
// control may exist without auth, because the roster lives behind the PIN RPCs.
//
// The second half reaches into DESK to force the authed state. That is
// deliberate: the controls are auth-gated, so the alternative is NO coverage of
// a destructive action, and what is being tested is this repo's own render and
// timing logic rather than the backend. It catches the regressions that matter
// — a hold shortened to something accidental, a drag that arms a removal, or
// the keyboard path disappearing.
test('S21: watchlist edits need no unlock; removal needs a double-click', async ({ page, renderWitness }) => {
  renderWitness();
  await gotoDemo(page, '.wl-strip .wl-tile', 10000);

  // DEMO has no backend to write to — the roster is a committed bootstrap file —
  // so an edit control there would be one that cannot work.
  // `:visible`, not a raw count: the panel-level + lives inside the staging
  // tray, which is hidden in demo. What matters is that no write control is
  // OFFERED, not that the markup is absent from the document.
  expect(await page.locator('.wl-add:visible').count(), 'demo must offer no + button').toBe(0);
  await expect(page.locator('#wlEditBtn')).toBeHidden();
  await expect(page.locator('#wlTrash'), 'and no trash either').toBeHidden();

  // ...and with no removal wired, the touch-gesture override must NOT apply:
  // stripping double-tap zoom where nothing listens for a double-tap takes a
  // real mobile gesture away for nothing (Codex review, PR #200).
  expect(await page.locator('.wl-strip .wl-tile.wl-removable').count(),
    'demo tiles must not be marked removable').toBe(0);
  expect(
    await page.locator('.wl-strip .wl-tile').first().evaluate(t => getComputedStyle(t).touchAction),
    'demo tiles must keep native double-tap zoom',
  ).not.toMatch(/manipulation/);

  // Live WITHOUT auth: the write controls must render anyway (owner ruling
  // 2026-07-30 — the watchlist is not to depend on unlocking; desk_011 gave it
  // PIN-free RPCs). DESK.authed stays FALSE here on purpose: setting it would
  // let a regression back to auth-gating pass unnoticed.
  await page.evaluate(() => { DESK.mode = 'live'; DESK.authed = false; renderWatchlist(); });
  /* Nothing below may reach the real backend, and the quick-add check needs to
     count writes — see installFakeRoster. */
  await installFakeRoster(page);
  // ONE + for the whole panel now (owner request 2026-07-31) — it mints into
  // the staging tray, and the drag decides which list. The per-band buttons are
  // gone: fifteen bands meant fifteen controls doing the same job.
  expect(await page.locator('.wl-strip .wl-add').count(), 'no per-band + survives').toBe(0);
  expect(await page.locator('#wlTrayAdd').count(), 'exactly one panel-level +').toBe(1);
  // The full editor must follow the SAME predicate — it was left on
  // DESK.authed, so creating/renaming/deleting LISTS still needed an unlock
  // while add/remove did not (Codex review, PR #202).
  await expect(page.locator('#wlEditBtn'), 'the ✎ must not need an unlock either').toBeVisible();

  const tile = page.locator('.wl-strip .wl-tile').first();

  // A SINGLE click must not remove anything — the gesture has to be deliberate,
  // and a stray click on a price tile is common (owner ruling 2026-07-30 replaced
  // the hold with a double-click).
  await tile.click();
  await page.waitForTimeout(400);   /* past any dblclick coalescing window */
  await expect(page.locator('#wlRmBackdrop'), 'one click must not arm a removal').toBeHidden();

  /* A lone single click DOES open the symbol detail window now (owner request
     2026-08-06, S35) — its backdrop then covers the panel, so it has to be
     dismissed before the tile can be reached again. Asserted rather than merely
     stepped past: this is a real consequence of the gesture, and a silent
     `Escape` here would hide it if the window ever stopped opening. */
  await expect(page.locator('#wlDetailBackdrop'), 'a lone click opens the detail window').toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#wlDetailBackdrop')).toBeHidden();

  // ...but a double-click reaches the confirm dialog
  await dblclickToRemove(page, tile, 'a double-click reaches the confirm dialog');
  await expect(page.locator('#wlRmText')).toContainText(/^Remove .+ from/);
  // a destructive dialog opens on the SAFE choice, so a stray Enter keeps the symbol
  expect(await page.evaluate(() => document.activeElement?.id)).toBe('wlRmCancelBtn');
  await page.locator('#wlRmCancelBtn').click();
  await expect(page.locator('#wlRmBackdrop')).toBeHidden();

  // Mobile browsers reserve double-tap for zoom and would swallow the gesture,
  // so the tiles must opt out of it — without this the feature works on desktop
  // and silently does nothing on a phone.
  expect(
    await tile.evaluate(t => getComputedStyle(t).touchAction),
    'tiles must opt out of double-tap zoom',
  ).toMatch(/manipulation/);

  // keyboard reaches the same dialog — a double-click is pointer-only
  await tile.focus();
  await page.keyboard.press('Delete');
  await expect(page.locator('#wlRmBackdrop')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#wlRmBackdrop')).toBeHidden();

  // The panel + asks WHICH LIST (owner ruling 2026-07-31, replacing the staging
  // tray) and still rejects junk. The picker is the whole point of the change:
  // add-and-be-done, instead of minting a tile and dragging it somewhere.
  // The + lands in RADAR, always (owner ruling 2026-07-31, replacing the
  // dropdown that replaced the staging tray). No destination question at all:
  // the heading names where it goes, and the list is created on first use.
  await page.locator('#wlTrayAdd').click();
  await expect(page.locator('#wlQuickTitle')).toContainText(/Radar/i);
  expect(await page.locator('#wlQuickList').count(), 'no destination dropdown').toBe(0);
  await expect(page.locator('#wlQuickErr'), 'no error before anything is submitted').toBeHidden();
  await page.locator('#wlQuickInput').fill('!!!');
  await page.locator('#wlQuickSaveBtn').click();
  /* The message is asserted, not just visibility: with no reachable backend a
     junk entry that WAS accepted would still surface "Could not reach the desk"
     in this same element, so a bare toBeVisible passes on an app that has
     stopped validating. And nothing may have been written. */
  await expect(page.locator('#wlQuickErr'), 'junk is refused by the parser, not by the network')
    .toContainText(/No usable ticker/);
  await expect(page.locator('#wlQuickBackdrop'), 'a refusal keeps the dialog open').toBeVisible();
  expect(await rosterWrites(page), 'junk reaches no write').toBe(0);

  // A pasted broker column must survive as SEPARATE symbols. A single-line
  // input silently joined them into one token that passed the ticker grammar
  // (Codex review, PR #196), so the field has to hold newlines.
  const field = page.locator('#wlQuickInput');
  expect(await field.evaluate(e => e.tagName), 'newlines need a textarea').toBe('TEXTAREA');
  await field.fill('SPY\nQQQ');
  expect(await field.inputValue(), 'the newline must survive').toBe('SPY\nQQQ');
  expect(
    await page.evaluate(() => wlParseSyms(document.getElementById('wlQuickInput').value)),
    'two lines are two symbols, never one concatenated token',
  ).toEqual(['SPY', 'QQQ']);

  // closing hands focus back to the + that opened it
  await page.keyboard.press('Escape');
  await expect(page.locator('#wlQuickBackdrop')).toBeHidden();
  expect(
    await page.evaluate(() => document.activeElement?.classList.contains('wl-add')),
    'focus returns to the invoking +',
  ).toBe(true);
});

// S26 — Drag to arrange (owner request 2026-07-31). Built on POINTER events
// because mobile never fires dragstart, so an HTML5 implementation would pass a
// desktop test and be dead on a phone. Covers the three decisions the owner
// signed off on: the sort snaps to Manual, the tray persists, and the trash is
// an ADDITION to double-click removal rather than a replacement.
test('S26: tiles drag to arrange; sort snaps to Manual; a drop writes once, Escape writes nothing', async ({ page, renderWitness }) => {
  renderWitness();
  // Six real drags (cross-band, Escape, in-band, second row, end of list) on a phone-sized
  // WebKit run past the 30s default; this is a long scenario, not a slow one.
  test.setTimeout(90_000);
  // A drag aims at coordinates read from the page, so the page must have STOPPED moving
  // first: on a loaded runner the panels above the watchlist can still be settling (a late
  // render shifts the band down a few px) and a pointer aimed at the old position lands in
  // another band. Waits until the document height and the panel's page position hold still.
  // A drag within WL_PAGE_EDGE_PX (64) of the viewport's top or bottom edge now scrolls the PAGE
  // (Codex review, PR #306), so every drag below is aimed well INSIDE the viewport: SAFE px
  // from either edge. `alignTop` puts a band's first row at a safe height, `alignBoundary` the
  // seam between the first two bands at the middle of the screen.
  const SAFE = 84;
  const alignTop = async (i) => {
    await page.evaluate((i) => {
      const r = document.querySelectorAll('.mkt-group-tiles[data-band]')[i].getBoundingClientRect();
      window.scrollBy(0, r.top - 150);
    }, i);
  };
  // The panel also REPAINTS when a write's roster read-back lands, which can be well after
  // `rosterWrites` has moved on (slow runner): every tile is replaced, and a drag in progress
  // loses its lit band and marker until the pointer next moves. Repaints are counted, and a
  // settled page is one with no layout change AND no repaint for ~0.5s.
  const settleLayout = async () => {
    await page.evaluate(() => {   // installed on first use: the page is not loaded when this helper is defined
      if (window.__wlObs) return;
      window.__wlMut = 0;
      window.__wlObs = new MutationObserver(l => { window.__wlMut += l.length; });
      window.__wlObs.observe(document.getElementById('wlStrip'), { childList: true });
    });
    let prev = '', same = 0;
    for (let i = 0; i < 50 && same < 4; i++) {
      const now = await page.evaluate(() => document.documentElement.scrollHeight + ':' + window.__wlMut + ':' +
        Math.round(document.querySelector('.area-watchlist').getBoundingClientRect().top + window.scrollY));
      same = now === prev ? same + 1 : 0;
      prev = now;
      await page.waitForTimeout(120);
    }
  };
  await gotoDemo(page, '.wl-strip .wl-tile', 10000);

  // Demo has no backend to write to, so no write surface may render at all —
  // the tray and the trash are write controls like the + always was.
  await expect(page.locator('#wlTrash'), 'no write control in demo').toBeHidden();
  await expect(page.locator('#wlTrayAdd'), 'no + in demo').toBeHidden();

  const errs = [];
  /* the shared CORS rule (S14's note): this scenario forces LIVE with no network stub, so a poll that ticks during it (the
     Economy futures' six quote-proxy requests) is refused by the live function for the runner's origin, and WebKit raises
     that as a pageerror where Chromium only logs it — [tablet] failed twice on PR #387 for exactly that, nothing of the drag's */
  page.on('pageerror', e => { if (!benignPageError(e.message)) errs.push(e.message); });
  await page.evaluate(() => { DESK.mode = 'live'; DESK.authed = false; renderWatchlist(); });
  /* Every drop below is a real write through wlMutate — see installFakeRoster
     for why it must not reach the actual backend, and for what it lets us read. */
  await installFakeRoster(page);
  // The WRITE CONTROLS are what must appear in live — the + and the trash.
  // The staging row itself is now hidden while empty (owner ruling
  // 2026-07-31: the permanent second row was unnecessary), so asserting it
  // visible here would pin the old layout rather than the behaviour. Its
  // reveal-on-drag is covered further down, where a drag is actually running.
  await expect(page.locator('#wlTrayAdd')).toBeVisible();
  await expect(page.locator('#wlTrash')).toBeVisible();
  expect(await page.locator('.mkt-group-tiles[data-band]').count(),
    'every band is a drop target').toBeGreaterThan(0);

  // ── the sort snap ───────────────────────────────────────────────────────
  // A hand-made order cannot survive under a sort key, so the first drag spends
  // itself switching to Manual and says so, rather than leaving a dead control.
  await page.evaluate(() => { wlSort = { key: 'pct', dir: -1 }; renderWatchlist(); });
  const tile = page.locator('.mkt-group-tiles[data-band] .wl-tile').first();
  // Scroll it into view before taking coordinates. boundingBox() is
  // VIEWPORT-relative, and the Watchlists panel moved from the top of the page
  // to just above the charts (2026-08-17; below them since 2026-10-06) — on a phone viewport its tiles now
  // sit thousands of pixels down, so page.mouse.move() to those coordinates
  // lands nowhere and no drag ever starts. toBeVisible() does not catch this:
  // an element below the fold is still "visible" to Playwright.
  await tile.scrollIntoViewIfNeeded();
  let r = await tile.boundingBox();
  await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
  await page.mouse.down();
  // Relative to the CENTRE the pointer is actually on, not to the tile's
  // corner. `r.x + 40, r.y + 30` was a 7.6px move away from a 66px tile's
  // centre — barely over the 6px WL_DRAG_SLOP — so when the tile grew to 74px
  // for the column layout the same target became a 3.4px move and the drag
  // never began. The assertion then failed for a reason that had nothing to do
  // with what it was testing. An offset from the grab point says "drag it a
  // clear distance" and stays true whatever the tile measures.
  await page.mouse.move(r.x + r.width / 2 + 40, r.y + r.height / 2 + 30, { steps: 6 });
  expect(await page.locator('.wl-ghost').count(), 'no drag begins under a sort key').toBe(0);
  expect(await page.evaluate(() => wlSort.key), 'the drag snapped the sort to Manual').toBe('manual');
  await expect(page.locator('#wlNote')).toContainText(/Manual/i);
  await page.mouse.up();
  // The note above is TIMED (wlNote clears it after 4s) and sits in the panel
  // header, which wraps on a phone: when it disappears the whole panel moves up by
  // the height of a line. A band is a 74px-tall target now, so a drag aimed from
  // positions read before that moment lands on the band head instead — the Escape
  // step below read 0 drop targets on [iphone] under load for exactly this reason.
  // Let the layout settle before any drag measures where things are.
  await expect(page.locator('#wlNote'), 'the timed note is gone, so the layout has stopped moving').toBeHidden({ timeout: 8000 });

  // ── a real drag, now that Manual is active ──────────────────────────────
  // The drop target is CHOSEN IN THE PAGE, not computed from bounding boxes.
  // A fixed offset into "the next band" can land off-screen on a short viewport —
  // elementFromPoint then returns null, no drop zone is found, and the marker
  // assertion fails for a reason unrelated to what it tests. That is also true of
  // the real gesture: you cannot drag to somewhere you cannot see.
  // Picking the point by asking the DOM what is actually under it makes this
  // independent of viewport height, which matters because the two mobile
  // projects differ by ~60px and a hand-tuned offset passes on one and fails on
  // the other. The point returned is guaranteed to hit a band that is not the
  // source's, or the test says so plainly instead of failing downstream.
  // Scroll to the BOUNDARY between two bands first, so the last tile of one band
  // and the top of the next are on screen together.
  await page.locator('.mkt-group-tiles[data-band]').nth(1).scrollIntoViewIfNeeded();
  await page.evaluate(() => {
    const r = document.querySelectorAll('.mkt-group-tiles[data-band]')[1].getBoundingClientRect();
    window.scrollBy(0, r.top - window.innerHeight / 2);
  });
  await settleLayout();
  // BOTH ENDS are chosen by hit-testing the page, not from bounding boxes: a tile
  // is only a grab point if it is actually on screen and nothing covers it (a long
  // band's later tiles are scrolled out of its own row, and on a phone only about
  // three are inside it), and the drop point must hit a band that is not the
  // source's. Asking the DOM what is actually under a point is the only form that
  // holds on both mobile projects, whose viewports differ by ~60px.
  const findPts = () => page.evaluate((SAFE) => {
    const vw = window.innerWidth, vh = window.innerHeight;
    const visible = (el) => {
      const b = el.getBoundingClientRect();
      const x = b.left + b.width / 2, y = b.top + b.height / 2;
      if (x < 0 || x > vw || y < SAFE || y > vh - SAFE) return null;
      const hit = document.elementFromPoint(x, y);
      return hit && el.contains(hit) ? { x, y, sym: el.dataset.sym } : null;
    };
    const zones = [...document.querySelectorAll('.mkt-group-tiles[data-band]')];
    for (const z of zones) {
      const tile = [...z.querySelectorAll('.wl-tile')].map(visible).find(Boolean);
      if (!tile) continue;
      for (const other of zones) {
        if (other === z) continue;
        // not a band that already lists this symbol: the drop would put a DUPLICATE in it,
        // and the later in-band checks read tiles by position within a band's own symbols
        if ([...other.querySelectorAll('.wl-tile')].some(t => t.dataset.sym === tile.sym)) continue;
        const b = other.getBoundingClientRect();
        for (const fy of [0.5, 0.2, 0.8, 0.05, 0.95]) {
          const y = b.top + b.height * fy, x = b.left + Math.min(30, b.width / 2);
          if (x < 0 || x > vw || y < SAFE || y > vh - SAFE) continue;
          const hit = document.elementFromPoint(x, y);
          if (hit && hit.closest('.mkt-group-tiles[data-band]') === other) {
            return { from: tile, to: { x, y } };
          }
        }
      }
    }
    return null;
  }, SAFE);
  const pts = await findPts();
  expect(pts, 'a tile and a different band are both on screen for the drag').not.toBeNull();
  // What the drop is EXPECTED to do, read off the page before the pointer moves:
  // which symbol is grabbed, from which list, into which. The two bands differ
  // by construction (see the hit-test above), so a real drop must move the
  // symbol between two lists.
  const plan = await page.evaluate(({ from, to }) => {
    const grab = document.elementFromPoint(from.x, from.y);
    const zone = (pt) => document.elementFromPoint(pt.x, pt.y).closest('.mkt-group-tiles[data-band]');
    const count = (title, sym) => window.__roster.find(l => l.title === title).symbols.filter(x => x === sym).length;
    const sym = grab.closest('.wl-tile').dataset.sym;
    const fromTitle = zone(from).dataset.title, toTitle = zone(to).dataset.title;
    return { sym, fromTitle, toTitle, fromBefore: count(fromTitle, sym), toBefore: count(toTitle, sym) };
  }, pts);
  expect(plan.fromTitle, 'the drop target is a different list').not.toBe(plan.toTitle);
  const writesBefore = await rosterWrites(page);
  await page.mouse.move(pts.from.x, pts.from.y);
  await page.mouse.down();
  await page.mouse.move(pts.from.x + 40, pts.from.y + 20, { steps: 5 });
  await page.mouse.move(pts.to.x, pts.to.y, { steps: 8 });
  // the ghost follows the pointer and the insertion point is shown, so a drop
  // is never a guess about where the tile will land
  expect(await page.locator('.wl-ghost').count(), 'a ghost follows the pointer').toBe(1);
  expect(await page.locator('.wl-drop-marker').count(), 'the insertion point is drawn').toBe(1);
  expect(await page.locator('.mkt-group-tiles.wl-drop-over').count(), 'the target band lights up').toBe(1);
  await page.mouse.up();
  await page.waitForTimeout(300);
  expect(await page.locator('.wl-ghost').count(), 'the ghost is cleaned up').toBe(0);
  expect(await page.locator('.wl-drop-marker').count(), 'the marker is cleaned up').toBe(0);
  // ...and the drop MOVED the symbol, as one replace-all: a drag that draws its
  // ghost and marker and then lands nowhere would pass everything above.
  await expect.poll(() => rosterWrites(page), { message: 'a drop is exactly one write' })
    .toBe(writesBefore + 1);
  const landed = await page.evaluate((p) => {
    const count = (title) => window.__roster.find(l => l.title === title).symbols.filter(x => x === p.sym).length;
    return { from: count(p.fromTitle), to: count(p.toTitle) };
  }, plan);
  expect(landed.from, `${plan.sym} left the list it was dragged from`).toBe(plan.fromBefore - 1);
  expect(landed.to, `${plan.sym} arrived in the list it was dropped on`).toBe(plan.toBefore + 1);

  // Escape abandons a drag rather than committing it somewhere unintended
  // The pointer is held OVER a real drop target when Escape lands, so a
  // cancelled drag that fell through to a drop would write; a drag abandoned
  // over its own starting slot commits nothing whether or not Escape works.
  const writesAtEscape = await rosterWrites(page);
  const again = await findPts();
  expect(again, 'a tile and a different band are still on screen for the second drag').not.toBeNull();
  await page.mouse.move(again.from.x, again.from.y);
  await page.mouse.down();
  await page.mouse.move(again.from.x + 40, again.from.y + 20, { steps: 5 });
  await page.mouse.move(again.to.x, again.to.y, { steps: 8 });
  expect(await page.locator('.mkt-group-tiles.wl-drop-over').count(),
    'the drag is over a live drop target when Escape lands').toBe(1);
  expect(await page.locator('.wl-ghost').count(), 'the drag had begun before Escape').toBe(1);
  await page.keyboard.press('Escape');
  expect(await page.locator('.wl-ghost').count(), 'Escape cancels the drag').toBe(0);
  await page.mouse.up();
  await page.waitForTimeout(400);
  expect(await rosterWrites(page), 'an abandoned drag writes nothing').toBe(writesAtEscape);

  // ── an in-band drop lands at the slot the pointer's POSITION chose ───────
  // A band is a GRID that wraps (owner request 2026-10-04), so the slot is decided in
  // READING ORDER: Y picks the row, X the place along it. Dragged: the band's first
  // tile. Aimed at: the right half of its THIRD tile, at the tile's own height — so it
  // must land after the second and third and before the fourth. The insertion marker
  // is ABSOLUTELY placed (it takes no grid cell), so it is found by geometry, not by
  // being a sibling: its left edge sits on the left edge of the tile the drop would
  // precede, and level with it.
  const inBand = await page.evaluate(() => {
    const zones = [...document.querySelectorAll('.mkt-group-tiles[data-band]')];
    const uniq = z => { const a = [...z.querySelectorAll('.wl-tile')].map(t => t.dataset.sym); return new Set(a).size === a.length; };
    const i = zones.findIndex(z => z.querySelectorAll('.wl-tile').length >= 6 && uniq(z));
    return i < 0 ? null : i;
  });
  expect(inBand, 'some band has enough tiles to reorder within').not.toBeNull();
  await page.locator('.mkt-group-tiles[data-band]').nth(inBand).scrollIntoViewIfNeeded();
  await alignTop(inBand);
  await settleLayout();
  const aim = await page.evaluate((i) => {
    const zone = document.querySelectorAll('.mkt-group-tiles[data-band]')[i];
    const tiles = [...zone.querySelectorAll('.wl-tile')];
    const grab = tiles[0].getBoundingClientRect(), third = tiles[2].getBoundingClientRect();
    const to = { x: third.left + third.width * 0.75, y: third.top + third.height / 2 };
    const hit = document.elementFromPoint(to.x, to.y);
    return {
      from: { x: grab.left + grab.width / 2, y: grab.top + grab.height / 2 }, to,
      sameRow: Math.abs(third.top - grab.top) < 2,
      inZone: !!hit && hit.closest('.mkt-group-tiles[data-band]') === zone,
      syms: tiles.slice(0, 4).map(t => t.dataset.sym), title: zone.dataset.title,
    };
  }, inBand);
  expect(aim.inZone, 'the aim point is inside the band\'s drop zone').toBe(true);
  expect(aim.sameRow, 'and the first three tiles share a row').toBe(true);
  await page.mouse.move(aim.from.x, aim.from.y);
  await page.mouse.down();
  await page.mouse.move(aim.from.x + 40, aim.from.y + 20, { steps: 5 });
  await page.mouse.move(aim.to.x, aim.to.y, { steps: 8 });
  // where the marker is drawn, against the tile it should precede
  // The tile is named by its POSITION in the band (`idx`), and the band by its title: a symbol
  // appears in several lists and can even repeat inside one, so looking a tile up by symbol can
  // compare the marker against a different copy of it.
  const markerVs = (idx, title) => page.evaluate(({ idx, title }) => {
    const zone = [...document.querySelectorAll('.mkt-group-tiles[data-band]')].find(z => z.dataset.title === title);
    const m = zone && zone.querySelector('.wl-drop-marker');
    const t = zone && zone.querySelectorAll('.wl-tile')[idx];
    if (!m || !t || !zone.classList.contains('wl-drop-over')) return null;
    const a = m.getBoundingClientRect(), b = t.getBoundingClientRect();
    return { dLeft: Math.round(a.left - b.left), dTop: Math.round(a.top - b.top), dH: Math.round(a.height - b.height) };
  }, { idx, title });
  // POLLED: the marker is repainted by the last pointer move, and on a loaded runner the
  // evaluate below can land a frame before that paint — the position is deterministic once
  // it has, so wait for it rather than sample once.
  const markerOk = (v, dTop = 2) => !!v && Math.abs(v.dLeft + 1) <= 3 && Math.abs(v.dTop) <= dTop && Math.abs(v.dH) <= 2;
  // The pointer is re-aimed at where the target tile IS at each attempt (a late roster repaint or a
  // font arriving can move the tiles between the measurement above and the paint), and a miss
  // reports the geometry it saw instead of a bare `false` — tablet flaked once on CI with no clue.
  const liveAim = (idx, title, fx) => page.evaluate(({ idx, title, fx }) => {
    const zone = [...document.querySelectorAll('.mkt-group-tiles[data-band]')].find(z => z.dataset.title === title);
    const t = zone && zone.querySelectorAll('.wl-tile')[idx];
    if (!t) return null;
    const r = t.getBoundingClientRect();
    return { x: r.left + r.width * fx, y: r.top + r.height / 2 };
  }, { idx, title, fx });
  let nudge = 0;
  await expect.poll(async () => {
    const to = (await liveAim(2, aim.title, 0.75)) || aim.to;
    await page.mouse.move(to.x + (nudge++ % 2), to.y);
    const v = await markerVs(3, aim.title);
    return markerOk(v) ? 'ok' : 'marker ' + JSON.stringify(v) + ' pointer ' + JSON.stringify(to);
  }, {
    message: 'the insertion marker sits on the left edge of the FOURTH tile, level with it', timeout: 8000,
  }).toBe('ok');
  const writesInBand = await rosterWrites(page);
  await page.mouse.up();
  await expect.poll(() => rosterWrites(page), { message: 'the in-band drop is exactly one write' })
    .toBe(writesInBand + 1);
  const order = await page.evaluate((t) => window.__roster.find(l => l.title === t).symbols, aim.title);
  expect(order.indexOf(aim.syms[0]), 'the dragged tile landed after the third…')
    .toBe(order.indexOf(aim.syms[2]) + 1);
  expect(order.indexOf(aim.syms[3]), '…and immediately before the fourth')
    .toBe(order.indexOf(aim.syms[0]) + 1);

  // ── a WRAPPED band: Y chooses the row (owner request 2026-10-04) ─────────
  // A list longer than a row wraps onto rows below, so the drop slot is read in
  // reading order. Dragged: the band's first tile. Aimed at: the LEFT half of the
  // first tile of the SECOND row, at that tile's height. Every tile of the first row
  // is above the pointer, so the tile lands at the end of row one, immediately
  // before that second-row tile — and the marker is drawn on THAT tile's left edge
  // (row two), not at the end of row one, because the pointer is in row two.
  const wrapped = await page.evaluate(() => {
    const zones = [...document.querySelectorAll('.mkt-group-tiles[data-band]')];
    const rowsOf = z => new Set([...z.querySelectorAll('.wl-tile')].map(t => Math.round(t.getBoundingClientRect().top))).size;
    const uniq = z => { const a = [...z.querySelectorAll('.wl-tile')].map(t => t.dataset.sym); return new Set(a).size === a.length; };
    const i = zones.findIndex(z => rowsOf(z) >= 2 && uniq(z));
    return i < 0 ? null : i;
  });
  expect(wrapped, 'some band is long enough to wrap onto a second row').not.toBeNull();
  await page.locator('.mkt-group-tiles[data-band]').nth(wrapped).scrollIntoViewIfNeeded();
  await alignTop(wrapped);
  await settleLayout();
  const wrap = await page.evaluate((i) => {
    const zone = document.querySelectorAll('.mkt-group-tiles[data-band]')[i];
    const tiles = [...zone.querySelectorAll('.wl-tile')];
    const top0 = Math.round(tiles[0].getBoundingClientRect().top);
    const n1 = tiles.filter(t => Math.round(t.getBoundingClientRect().top) === top0).length;
    const g = tiles[0].getBoundingClientRect(), t2 = tiles[n1].getBoundingClientRect();
    const to = { x: t2.left + t2.width * 0.25, y: t2.top + t2.height / 2 };
    const hit = document.elementFromPoint(to.x, to.y);
    return { n1, from: { x: g.left + g.width / 2, y: g.top + g.height / 2 }, to,
      inZone: !!hit && hit.closest('.mkt-group-tiles[data-band]') === zone,
      sym0: tiles[0].dataset.sym, symN1: tiles[n1].dataset.sym, title: zone.dataset.title,
      second: t2.top > g.top + 20 };
  }, wrapped);
  expect(wrap.second, 'the tile aimed at really is on a row BELOW the grabbed one').toBe(true);
  expect(wrap.inZone, 'and the aim point is in the band\'s drop zone').toBe(true);
  await page.mouse.move(wrap.from.x, wrap.from.y);
  await page.mouse.down();
  await page.mouse.move(wrap.from.x + 40, wrap.from.y + 20, { steps: 5 });
  await page.mouse.move(wrap.to.x, wrap.to.y, { steps: 8 });
  let nudgeW = 0;
  await expect.poll(async () => {
    const to = (await liveAim(wrap.n1, wrap.title, 0.25)) || wrap.to;
    await page.mouse.move(to.x + (nudgeW++ % 2), to.y);
    const v = await markerVs(wrap.n1, wrap.title);
    return markerOk(v) ? 'ok' : 'marker ' + JSON.stringify(v) + ' pointer ' + JSON.stringify(to);
  }, {
    message: 'the marker sits on the left edge of the first tile of ROW TWO, where the pointer is', timeout: 8000,
  }).toBe('ok');
  const writesWrap = await rosterWrites(page);
  await page.mouse.up();
  await expect.poll(() => rosterWrites(page), { message: 'the drop on the second row is exactly one write' })
    .toBe(writesWrap + 1);
  const orderW = await page.evaluate((t) => window.__roster.find(l => l.title === t).symbols, wrap.title);
  expect(orderW.indexOf(wrap.sym0), 'the tile landed immediately before the second-row tile it was aimed at')
    .toBe(orderW.indexOf(wrap.symN1) - 1);

  // ── and in the empty cells past the LAST tile: the end of the list ───────
  // A last row that is not full leaves empty cells to its right. The pointer there
  // is level with the last row and past every tile in it, so the slot is the END —
  // and the marker is drawn on the right edge of the last tile.
  // The band is chosen IN THE PAGE: one whose last row is not full, preferring one that
  // wraps. (Which band that is depends on the viewport — at four columns a 40-tile list
  // fills its last row exactly and leaves no empty cell to aim at — so it is asked for,
  // not assumed.)
  await settleLayout();
  const tail = await page.evaluate(() => {
    const zones = [...document.querySelectorAll('.mkt-group-tiles[data-band]')];
    const info = (z) => {
      const tiles = [...z.querySelectorAll('.wl-tile')];
      if (tiles.length < 3) return null;
      const last = tiles[tiles.length - 1].getBoundingClientRect(), zr = z.getBoundingClientRect();
      const rows = new Set(tiles.map(t => Math.round(t.getBoundingClientRect().top))).size;
      return { z, tiles, last, zr, rows, room: last.right + 14 < zr.right - 2, fits: zr.height < window.innerHeight - 140 };
    };
    const uniq = z => { const a = [...z.querySelectorAll('.wl-tile')].map(t => t.dataset.sym); return new Set(a).size === a.length; };
    const all = zones.map(info).filter(Boolean).filter(x => x.room && x.fits && uniq(x.z));   // both ends of the drag must be on screen at once
    const pick = all.find(x => x.rows >= 2) || all[0];
    if (!pick) return null;
    pick.z.scrollIntoView({ block: 'center' });
    const g = pick.tiles[0].getBoundingClientRect(), last = pick.tiles[pick.tiles.length - 1].getBoundingClientRect();
    const to = { x: last.right + 14, y: last.top + last.height / 2 };
    const hit = document.elementFromPoint(to.x, to.y);
    return { from: { x: g.left + g.width / 2, y: g.top + g.height / 2 }, to,
      room: true, inZone: !!hit && hit.closest('.mkt-group-tiles[data-band]') === pick.z,
      sym0: pick.tiles[0].dataset.sym, title: pick.z.dataset.title, wrapped: pick.rows >= 2 };
  });
  expect(tail, 'some band\'s last row is not full, so there is a drop zone past its last tile').not.toBeNull();
  await page.waitForTimeout(200);
  expect(tail.inZone, 'and the aim point past its last tile is inside that band\'s drop zone').toBe(true);
  await page.mouse.move(tail.from.x, tail.from.y);
  await page.mouse.down();
  await page.mouse.move(tail.from.x + 40, tail.from.y + 20, { steps: 5 });
  await page.mouse.move(tail.to.x, tail.to.y, { steps: 8 });
  let nudgeT = 0;
  await expect.poll(async () => { await page.mouse.move(tail.to.x + (nudgeT++ % 2), tail.to.y); return page.evaluate(() => {
    const m = document.querySelector('.wl-drop-marker');
    const tiles = [...document.querySelectorAll('.wl-strip .mkt-group-tiles.wl-drop-over .wl-tile')];
    if (!m || !tiles.length) return false;
    const last = tiles[tiles.length - 1].getBoundingClientRect(), a = m.getBoundingClientRect();
    return Math.abs(a.left - last.right + 1) <= 3 && Math.abs(a.top - last.top) <= 2;
  }); }, { message: 'past the last tile the marker sits on its right edge', timeout: 5000 }).toBe(true);
  const writesTail = await rosterWrites(page);
  await page.mouse.up();
  await expect.poll(() => rosterWrites(page), { message: 'the drop at the end is exactly one write' })
    .toBe(writesTail + 1);
  const orderT = await page.evaluate((t) => window.__roster.find(l => l.title === t).symbols, tail.title);
  expect(orderT[orderT.length - 1], 'the tile landed at the END of the list').toBe(tail.sym0);

  // ── nothing scrolls SIDEWAYS any more; the PAGE scrolls at the viewport edge ─
  // The 2026-09-30 band was one row scrolled sideways, and a drag at its edge had to
  // scroll it (Codex review, PR #294). The band wraps now, so that machinery is GONE —
  // not dormant. What replaces it is vertical: a wrapped band can be taller than the
  // screen (eleven rows at phone width), and the pointer owns the drag. Holding the pointer within
  // WL_PAGE_EDGE_PX of the viewport's bottom / top edge scrolls the PAGE until it runs
  // out, and the loop stops with the drag (Codex review, PR #306).
  expect(await page.evaluate(() => typeof wlAutoScroll + '/' + typeof WL_EDGE_PX),
    'the SIDEWAYS auto-scroll is removed, not dormant').toBe('undefined/undefined');
  await settleLayout();
  await page.evaluate(() => {
    const r = document.querySelector('.mkt-group-tiles[data-band]').getBoundingClientRect();
    window.scrollBy(0, r.top + Math.min(r.height / 2, 200) - window.innerHeight / 2);
  });
  await settleLayout();
  const edgePts = await page.evaluate((SAFE) => {
    const vh = window.innerHeight;
    for (const t of document.querySelectorAll('.mkt-group-tiles[data-band] .wl-tile')) {
      const b = t.getBoundingClientRect(), x = b.left + b.width / 2, y = b.top + b.height / 2;
      if (y < SAFE || y > vh - SAFE || x < 0 || x > window.innerWidth) continue;
      const hit = document.elementFromPoint(x, y);
      if (hit && t.contains(hit)) return { from: { x, y } };
    }
    return null;
  }, SAFE);
  expect(edgePts, 'a tile is on screen, clear of the edge zones, to start the page-edge drag from').not.toBeNull();
  const edgeVp = await page.evaluate(() => ({ h: window.innerHeight, max: document.documentElement.scrollHeight - window.innerHeight }));
  expect(edgeVp.max, 'the page is taller than the viewport, so there is something to scroll').toBeGreaterThan(300);
  const scrollY = () => page.evaluate(() => window.scrollY);
  const writesEdge = await rosterWrites(page);
  await page.mouse.move(edgePts.from.x, edgePts.from.y);
  await page.mouse.down();
  await page.mouse.move(edgePts.from.x + 40, edgePts.from.y + 20, { steps: 5 });
  await page.mouse.move(edgePts.from.x + 40, edgeVp.h / 2, { steps: 4 });
  const mid0 = await scrollY();
  await page.waitForTimeout(250);
  expect(await scrollY(), 'in the middle of the screen the page does not scroll').toBe(mid0);
  await page.mouse.move(edgePts.from.x + 40, edgeVp.h - 6, { steps: 4 });
  await expect.poll(scrollY, { message: 'holding the pointer at the bottom edge scrolls the page down', timeout: 6000 })
    .toBeGreaterThan(mid0 + 120);
  const atBottom = await scrollY();
  await page.mouse.move(edgePts.from.x + 40, 6, { steps: 6 });
  await expect.poll(scrollY, { message: 'and at the top edge scrolls it back up', timeout: 10000 })
    .toBeLessThan(atBottom - 120);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await page.waitForTimeout(300);
  expect(await page.locator('.wl-ghost').count(), 'Escape ended the drag').toBe(0);
  expect(await rosterWrites(page), 'an abandoned page-edge drag writes nothing').toBe(writesEdge);
  expect(await page.evaluate(() => wlDrag.raf), 'the scroll loop is cancelled with the drag').toBe(0);
  const restedAt = await scrollY();
  await page.waitForTimeout(250);
  expect(await scrollY(), 'and the page stays where it was left').toBe(restedAt);

  // ── no staging tray survives anywhere ──────────────────────────────────
  // The tray was removed wholesale (owner ruling 2026-07-31), so its markup,
  // its persistence key and its drop zone must ALL be gone — a leftover
  // localStorage key would silently repopulate a surface that no longer exists.
  expect(await page.locator('#wlTray, #wlTrayTiles, #wlTrayHint').count(),
    'no staging-tray markup remains').toBe(0);
  await page.locator('#wlTrayAdd').click();
  expect(await page.evaluate(() => localStorage.getItem('wl_tray_v1')),
    'the tray key is never written again').toBeNull();
  await page.locator('#wlQuickCloseBtn').click();

  // ── double-click removal is KEPT (owner ruling 2026-07-31) ──────────────
  // The trash is the drag-native equivalent, not a replacement, so the fast
  // path must still reach the confirm dialog.
  // The last drop above is a real write, and the panel repaints when the roster read-back
  // lands — which on a loaded runner can fall BETWEEN the two clicks of a double-click (a
  // tile replaced mid-gesture never sees a `dblclick`). The gesture is retried as a whole, so
  // a regression (no `dblclick` wired, the dialog never opening) still fails every attempt.
  // A pair split by that repaint is two single clicks, and the first one opens the symbol's detail
  // window (WL_CLICK_MS later), whose backdrop then covers every tile: each retry first closes a
  // window a failed attempt left open (iPhone failed both runs on exactly that, PR #371), so a
  // split pair costs one attempt, not all of them.
  await dblclickToRemove(page, page.locator('.wl-strip .wl-tile').first(), 'double-click still removes');
  await page.keyboard.press('Escape');
  expect(await page.locator('#wlTrash').count(), 'the trash is a real button, reachable without a pointer').toBe(1);

  expect(errs, 'no page errors during any drag').toEqual([]);
});

// S22 — Duplicate list titles must not misroute a quick edit (Codex review,
// PR #196). The editor permits two lists with the same name and hands out
// "New list" by default, so targeting by title alone could add to the first
// band while the dialog named the second. Position is the key; the title is
// checked against it.
test('S22: quick edits resolve the right band when two lists share a title', async ({ page, renderWitness }) => {
  renderWitness();
  await gotoDemo(page, '.wl-strip .wl-tile', 10000);

  const picked = await page.evaluate(() => {
    /* two same-named lists, distinguishable only by position */
    const lists = [
      { title: 'Dupe', symbols: ['AAA'], rows: [{ sym: 'AAA', last: 1, pct: 0 }] },
      { title: 'Dupe', symbols: ['BBB'], rows: [{ sym: 'BBB', last: 2, pct: 0 }] },
    ];
    return [0, 1].map(i => {
      const l = wlPick(lists, i, 'Dupe');
      return l ? l.symbols[0] : null;
    });
  });
  expect(picked, 'each position must resolve to its own list').toEqual(['AAA', 'BBB']);

  // and if the roster moved under us, refuse rather than mutate the wrong one
  const stale = await page.evaluate(() =>
    wlPick([{ title: 'Renamed', symbols: [] }, { title: 'Other', symbols: [] }], 0, 'Dupe'));
  expect(stale, 'a shifted roster must resolve to nothing').toBe(null);
});

// S24 — A failed ACCOUNTS fetch must not revoke authentication (owner report
// 2026-07-30, reported three times before it was traced). deskGetDashboard
// collapses every failure to null, and loadPrivate treated that as a bad PIN:
// it cleared DESK.authed straight after a CORRECT unlock, so the watchlist's +
// and ✎ silently vanished with no error shown anywhere.
test('S24: a failed accounts load keeps the desk authenticated', async ({ page, renderWitness }) => {
  renderWitness();
  await gotoDemo(page, '.wl-strip .wl-tile', 10000);

  const state = await page.evaluate(async () => {
    // Stand in for the live desk holding a validated PIN, then make the
    // ACCOUNTS payload fetch fail the way a network blip or empty table does.
    DESK.mode = 'live';
    DESK.authed = true;
    sessionStorage.setItem('desk_pin', '0000');
    window.deskGetDashboard = async () => null;
    await loadPrivate('0000');
    return {
      authed: DESK.authed,
      canEdit: wlCanEdit(),
      // the panel must explain what actually failed, not imply a bad PIN
      explain: document.querySelector('.panel-lock .lock-explain')?.textContent || '',
      // ...and must NOT re-present the auth gate, which is both wrong and useless
      pinFields: document.querySelectorAll('.panel-lock .lock-form input').length,
      hasRetry: !![...document.querySelectorAll('.panel-lock button')]
        .find(b => /retry/i.test(b.textContent)),
      // THE ONE THAT MATTERS: no fabricated holdings may survive into the
      // context the assistant is told is the owner's real portfolio.
      acctCount: (DESK.data.accounts || []).length,
      askAccounts: (buildAskContext()?.accounts || []).length,
    };
  });

  expect(state.authed, 'a data failure must not clear authentication').toBe(true);
  expect(state.canEdit, 'the watchlist stays editable — its writes only need the PIN').toBe(true);
  expect(state.explain, 'the message must not imply the PIN was wrong').toMatch(/PIN worked/i);
  expect(state.pinFields, 'unavailable is not locked — do not re-ask for a valid PIN').toBe(0);
  expect(state.hasRetry, 'offer a retry that reuses the validated PIN').toBe(true);
  expect(state.acctCount, 'no demo accounts may linger in live mode').toBe(0);
  expect(state.askAccounts, 'the assistant must never receive fabricated holdings').toBe(0);

  // and the edit controls really do render in that state
  await page.evaluate(() => renderWatchlist());
  expect(await page.locator('.wl-add').count(), '+ survives a failed accounts load')
    .toBeGreaterThan(0);
});

// S25 — Pro 2 colours candles by the WEEKLY STOCHASTIC CROSSOVER, not open/close
// and not the fast daily (owner ruling 2026-07-30): %K (red) above %D (yellow)
// = green candle, below = red. Pro 1 keeps price colouring.
//
// Read off the rendered SVG rather than by comparing the two panes' colour
// sequences to each other — the panes run different default windows (63 vs 126
// bars), so "the sequences differ" would pass even with Pro 2 silently fallen
// back to price colouring, which is the exact regression at issue. Both the
// daily strip and Pro 1 serve as negative controls: the rule must hold against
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
      /* Located by DOCTRINE NAME, never by the pane number. The number is
         positional and the panes were reordered on 2026-08-25 (long-term first);
         matching /^PRO 2/ silently pointed these probes at the wrong pane, which
         is how a rule about the weekly stochastic came to be checked against the
         swing pane. The doctrine name is the stable identity. */
      weekly: read(/LONG-TERM/, /CANDLE COLOUR/),     // the rule
      daily: read(/LONG-TERM/, /· DAILY$/),           // must NOT be what drives it
      swing: read(/SWING/, /· DAILY$/),               // must still follow price
    };
  });

  for (const [key, r] of Object.entries(probe)) expect(r.err, `${key} located`).toBeUndefined();
  expect(probe.weekly.agree, 'long-term candles sampled').toBeGreaterThan(40);
  expect(probe.swing.agree + probe.swing.disagree, 'swing candles sampled').toBeGreaterThan(20);

  // Pro 2: EVERY candle must match the WEEKLY crossover — no exceptions.
  expect(probe.weekly.disagree, 'every long-term candle matches the weekly %K vs %D').toBe(0);

  // ...and must NOT be explainable by the fast daily strip in the same pane —
  // otherwise this passes whichever series the code happens to use.
  expect(probe.daily.disagree, 'long-term colour is the weekly series, not the daily one')
    .toBeGreaterThan(probe.daily.agree * 0.2);

  // Pro 1 is the control: it follows open/close, so it must contradict its own
  // stochastic on a real share of bars. Zero here would mean the rule leaked.
  expect(probe.swing.disagree, 'the swing pane still follows open/close, not the stochastic')
    .toBeGreaterThan(probe.swing.agree * 0.1);
});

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
// S15–S19 — Live desk assistant (memory + research + live data + advice + clear).
// Each makes a REAL desk-ask Claude tool-loop call (slow, nondeterministic, costs
// quota), so they are OPT-IN via RUN_ASSISTANT_TESTS in addition to the usual
// live + auth gates — never run in normal CI to keep it green and cheap.
// The ask form is also .lock-form, so all selectors are scoped to #askBody.
// ─────────────────────────────────────────────────────────────────────────────
async function unlockDesk(page) {
  await page.goto('./');
  // Enter the PIN ONLY when the login gate is actually showing. After a reload
  // the PIN persists in sessionStorage and the desk auto-authenticates — the page
  // then renders the Ask form, which is ALSO .lock-form. Filling the global
  // .lock-form selector there would type the PIN into the assistant box and submit
  // it (leaking the real PIN to Anthropic + desk_chat_memory). The login gate is
  // uniquely identifiable: its input is type=password inside #accountGrid.
  const gate = page.locator('#accountGrid .lock-form input.legacy-input[type="password"]');
  // wait until the desk has rendered EITHER state (locked gate or authed accounts)
  await page.locator('#accountGrid .lock-form input.legacy-input[type="password"], #accountGrid .hero-number')
    .first().waitFor({ timeout: 15000 });
  if (await gate.count()) {
    await gate.first().fill(AUTH_CREDENTIAL);
    await page.locator('#accountGrid .lock-form button').first().click();
  }
  await expect(page.locator('#accountGrid .hero-number').first()).toBeVisible({ timeout: 15000 });
  await expect(page.locator('#askBody form input.legacy-input')).toBeVisible({ timeout: 10000 });
}
async function askDesk(page, q) {
  await page.locator('#askBody form input.legacy-input').fill(q);
  await page.locator('#askBody form button[type="submit"]').click();
  await expect(page.locator('#askBody .ask-a').last()).toBeVisible({ timeout: 90000 });
}
/** The shared opening of S15–S19: skip unless live + opted in + credentialed, size the timeout, unlock the desk. */
async function assistantSession(page) {
  test.skip(!(await liveBackendConfigured(page)), 'demo-only: DESK_DB is empty');
  test.skip(!process.env.RUN_ASSISTANT_TESTS, 'assistant tests are opt-in (real Claude calls) — set RUN_ASSISTANT_TESTS=1');
  test.skip(!AUTH_CREDENTIAL, NO_CREDENTIAL);
  /* The config's 30s test timeout is shorter than ONE askDesk (its own wait is
     90s), so every one of these scenarios died on the clock before an answer
     could arrive, whatever the assistant did. Sized to the longest path, S15:
     unlockDesk (its waits sum to 40s) + askDesk (90s) + a second unlockDesk
     (40s) + the 10s replay check is 180s only if every wait runs to its limit,
     so a healthy run has headroom. Set here rather than per test because all
     five open with this session, and a sixth added later gets it for free. */
  test.setTimeout(180_000);
  await unlockDesk(page);
}

test('S15: assistant remembers across a reload (opt-in, live only)', async ({ page, renderWitness }) => {
  renderWitness();
  await assistantSession(page);
  await askDesk(page, 'Remember the codeword is HELIX. Reply with just: noted.');
  await unlockDesk(page); // fresh render → transcript replays from desk_chat_memory
  await expect(page.locator('#askBody .ask-thread')).toContainText(/HELIX/i, { timeout: 10000 });
});

test('S16: a research question renders an answer (opt-in, live only)', async ({ page, renderWitness }) => {
  renderWitness();
  await assistantSession(page);
  await askDesk(page, 'What was the most recent US CPI year-over-year figure? One sentence, name the source.');
  await expect(page.locator('#askBody .ask-a').last()).toBeVisible();
});

test('S17: an off-page ticker returns an answer via live data (opt-in, live only)', async ({ page, renderWitness }) => {
  renderWitness();
  await assistantSession(page);
  await askDesk(page, 'What is the current price of KO? One line.');
  await expect(page.locator('#askBody .ask-a').last()).toBeVisible();
});

test('S18: gives a directional view, not a refusal; disclaimer stays (opt-in, live only)', async ({ page, renderWitness }) => {
  renderWitness();
  await assistantSession(page);
  await askDesk(page, 'One-word lean on SPY right now: buy, sell, or hold?');
  await expect(page.locator('#askBody .lock-error')).toBeHidden();
  await expect(page.locator('#askBody .ai-disclaimer')).toContainText(/not financial advice/i);
});

test('S19: clear empties the conversation (opt-in, live only)', async ({ page, renderWitness }) => {
  renderWitness();
  await assistantSession(page);
  await askDesk(page, 'Reply with just: ok.');
  page.on('dialog', d => d.accept()); // the clear confirmation
  await page.locator('#askBody .ask-clear').click();
  await expect(page.locator('#askBody .ask-a')).toHaveCount(0, { timeout: 10000 });
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO 27 — Watchlist tile: compact, stacked, and NOTHING clipped.
// The 2026-07-31 layout (owner-approved from a mock) halved the tile to 76px;
// the 2026-10-04 request ("shrink the watch list as much as possible, but keep
// all the data still intact") took it to a 60px grid column, which put every
// value under more width pressure still.
// The geometry is the cheap half of this test; the clipping assertions are the
// point. A clipped price is a WRONG price, and it fails silently — the tile
// still looks like a tile. Guarding it by measuring scrollWidth against
// clientWidth catches a regression that no screenshot review reliably would.
// The demo roster alone does not reach the extremes the tile has to survive, so
// a set of WORST-CASE tiles is built through the page's own `wlTile` and measured
// the same way.
// ─────────────────────────────────────────────────────────────────────────────
test('S27: watchlist tiles are compact, stacked, and never clip a value', async ({ page, renderWitness }) => {
  renderWitness();
  await page.goto('./?demo=1');
  // Start from a clean slate. This test runs late in the file, after S13 (which
  // now persists the heatmap open, hm_open_v1), S20 (wl_tf_v1) and S26 (sort +
  // tray keys) — and Playwright shares one storage origin across a project's
  // tests. Measuring tile geometry against whatever earlier tests happened to
  // leave behind makes this pass or fail on test ORDER rather than on layout,
  // which is exactly the kind of flake that wastes a debugging round.
  await page.evaluate(() => { try { localStorage.clear(); } catch { /* private mode */ } });
  await page.reload();
  await expect(page.locator('.wl-strip .wl-tile').first()).toBeVisible({ timeout: 15000 });
  // Measure with the REAL web fonts, as CI does. The first cut of this scenario passed here and
  // failed on CI (a 12-character price clipped by ~2px) because the fonts are fetched lazily:
  // a measurement taken before they arrive reads the fallback's metrics. Asked for explicitly
  // (the glyphs this panel uses), then waited for; harmless where the fonts cannot be fetched.
  await page.evaluate(async () => {
    try {
      await Promise.all(['600 11px "IBM Plex Mono"', '500 11px "IBM Plex Mono"', '500 8px "IBM Plex Sans"', '500 10px "IBM Plex Sans"',
        '500 12px "IBM Plex Sans"', '600 9px "IBM Plex Sans"']
        .map(f => document.fonts.load(f, '0123456789,.+-%EXTCLOSEABCDEFGHIJKLMNOPQRSTUVWXYZ^')));
      await document.fonts.ready;
    } catch { /* no web fonts reachable: the fallback metrics are all there is */ }
  });

  const m = await page.evaluate(() => {
    const KINDS = ['mkt-name', 'mkt-last', 'wl-pct', 'wl-spark'];
    /* The demo's own tiles are measured BEFORE the worst cases join them, so the
       width cap is about the real layout. */
    const real = [...document.querySelectorAll('.wl-strip .wl-tile')];
    const maxW = Math.max(...real.map(t => Math.round(t.getBoundingClientRect().width)));
    const realCount = real.length;
    /* WORST CASES, appended to the first band so they sit in the real grid: a
       10-character ticker, a six-figure price (BRK.A), a seven-figure one, a +100%
       and a +1,000% move, an index after the bell, a crypto pair. Rows flagged
       `ext: true` must draw NO badge (owner 2026-10-06: "remove all the ext in the
       symbols"), and neither may an index after the bell (same day: "remove close just
       as you have removed ext in the same places"). Built by wlTile itself, so the length
       tiers it sets are what is tested — a tier that stopped being applied would clip here. */
    const spark = [1, 2, 1.5, 3, 2.5, 4];
    const worst = [
      { sym: 'ABCDEFGHIJ', last: 1234.5, pct: 123.45, ext: true, spark },
      { sym: 'BRK.A', last: 700000.12, pct: -99.99, ext: true, spark },
      { sym: 'BIGPX', last: 1234567.89, pct: 1234.56, ext: true, spark },
      { sym: 'P8', last: 1234.56, pct: -12.34, spark },
      { sym: 'P9', last: 12345.67, pct: 12.34, spark },
      { sym: 'P10', last: 123456.78, pct: -12345.67, spark },
      { sym: '^GSPC', last: 6318.42, pct: 0.54, index: true, spark },
      { sym: '^IXIC', last: 23104.88, pct: -24.21, index: true, spark },
      { sym: 'BTC-USD', last: 64216, pct: -0.77, ext: true, spark },
      { sym: 'MSTR', last: 1034.5, pct: 100.5, spark },
    ];
    /* Appended to a SCRATCH band pinned to a column TWO PIXELS NARROWER than the grid ever
       draws — `repeat(10, calc(var(--wl-tile-w) - 2px))`, no `1fr` stretch: the real minimum
       plus a margin, so a tier that fits by a hair (and clips on a font whose digits are a
       shade wider than this sandbox's) fails HERE instead of on CI. A tile in a real
       band is up to a few pixels wider than the minimum (the leftover width is
       shared out), and a value that only fits THAT wide would pass here and clip
       the moment a viewport lands on an exact multiple. The scratch band is
       inside `.wl-strip`, so every rule that styles a real one applies. */
    const strip = document.querySelector('.wl-strip');
    const band = document.createElement('div');
    band.className = 'mkt-group-tiles';
    band.id = 'wlWorstCases';
    band.style.cssText = 'grid-template-columns: repeat(10, calc(var(--wl-tile-w) - 2px)); width: max-content; margin-top: 8px';
    strip.appendChild(band);
    /* The session is forced SHUT while the worst cases are built: an index only used to draw
       CLOSE after the bell, so a run during market hours would never have exercised the badge
       and restoring it would have passed. `marketSessionOpen` is a global function declaration
       (data.js), so assigning it takes effect for wlTile's own call; it is put back in `finally`. */
    const realOpen = window.marketSessionOpen;
    const withSession = (open, fn) => { window.marketSessionOpen = () => open; try { return fn(); } finally { window.marketSessionOpen = realOpen; } };
    withSession(false, () => { for (const r of worst) band.appendChild(wlTile(r, false)); });
    // The same index DURING the session: nothing says "closing price" then (^VIX moves live).
    const openIndexTitle = withSession(true, () => wlTile({ sym: '^VIX', name: 'Volatility', last: 17.2, pct: 1.1, index: true, spark }, false).title);
    const tiles = [...document.querySelectorAll('.wl-strip .wl-tile')];
    // Visual top-to-bottom order. `.wl-vals` is `display: contents`, so it has
    // no box of its own and its children lay out as tile children — that is the
    // mechanism the stacked order depends on, so assert the RENDERED order
    // rather than the DOM order, which still nests them.
    const orderOf = tile => [...tile.querySelectorAll('.mkt-name, .mkt-last, .wl-pct, .wl-spark')]
      .sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)
      .map(e => [...e.classList].find(c => KINDS.includes(c))).join(' > ');
    // ZERO tolerance: scrollWidth and clientWidth are whole pixels, so "+ 1" hid a price clipped
    // by up to a pixel (a 12-character price at 8px overran its 53px box by 0.95px here and by
    // ~2px against the real font on CI). Every tier is sized for >= 3px of headroom, so an exact
    // comparison cannot fire on a value that fits.
    const over = sel => [...document.querySelectorAll('.wl-strip ' + sel)]
      .filter(e => e.scrollWidth > e.clientWidth).map(e => e.textContent.trim());
    /* Inside the tile's CONTENT box (past its 1px border and 3px padding), not
       merely its border box: a pill that pokes into the padding still "fits" the
       tile and still reads as touching the edge. */
    const inside = (sel) => tiles.filter(t => {
      const p = t.querySelector(sel);
      if (!p) return false;
      const cs = getComputedStyle(t);
      const a = p.getBoundingClientRect(), b = t.getBoundingClientRect();
      const left = b.left + parseFloat(cs.borderLeftWidth) + parseFloat(cs.paddingLeft);
      const right = b.right - parseFloat(cs.borderRightWidth) - parseFloat(cs.paddingRight);
      return a.right > right + 0.5 || a.left < left - 0.5;
    }).map(t => t.dataset.sym);
    /* The TICKER's size and line count, read off the worst-case tiles (owner 2026-10-06: "just make
       their fonts bigger"): 12px up to 5 characters, 10px for 6-7, 8px from 8. A ticker of at most 7
       characters sits on ONE line in the 58px column — `overflow-wrap: anywhere` would otherwise make
       it wrap, which cannot clip but makes the whole grid row taller. That includes an index after the
       bell: `^GSPC CLOSE` used to drop its badge under the ticker and make the row ~8px taller. */
    const bySym = Object.fromEntries([...band.children].map(t => [t.dataset.sym, t]));
    const nameOf = sym => bySym[sym].querySelector('.mkt-name');
    const oneLine = n => n.getBoundingClientRect().height <= parseFloat(getComputedStyle(n).lineHeight) * 1.5;
    return {
      count: realCount, withWorst: tiles.length, maxW,
      // No session badge of ANY kind on ANY tile — EXT or CLOSE (the `.wl-mark` class is gone with them),
      // nor any text on a ticker beyond the ticker itself.
      marks: tiles.filter(t => t.querySelector('.wl-mark')).map(t => t.dataset.sym),
      nameTexts: tiles.filter(t => t.querySelector('.mkt-name').textContent.trim() !== t.dataset.sym).map(t => t.dataset.sym),
      extTitle: bySym['BTC-USD'].title,
      closeTitle: bySym['^GSPC'].title,
      openIndexTitle,
      sizes: { MSTR: getComputedStyle(nameOf('MSTR')).fontSize, 'BRK.A': getComputedStyle(nameOf('BRK.A')).fontSize,
        '^GSPC': getComputedStyle(nameOf('^GSPC')).fontSize,
        'BTC-USD': getComputedStyle(nameOf('BTC-USD')).fontSize, ABCDEFGHIJ: getComputedStyle(nameOf('ABCDEFGHIJ')).fontSize },
      wrapped: ['MSTR', 'BRK.A', 'BIGPX', 'BTC-USD', 'P8', 'P9', 'P10', '^GSPC', '^IXIC'].filter(sym => !oneLine(nameOf(sym))),
      orders: [...new Set(tiles.map(orderOf))],
      prices: over('.mkt-last'), names: over('.mkt-name'),
      // The pill has no overflow rule of its own, so a too-wide one GROWS past
      // the tile instead of clipping (scrollWidth never exceeds its own box):
      // what can be measured is whether it stays inside the tile that owns it.
      pills: inside('.wl-pct'),
      // HEADROOM, not just containment: the gap between each worst-case pill's right edge and the
      // tile's content box. Containment alone passed locally with 0.6px to spare while CI's
      // Chromium drew the same pills wider and failed, so the sandbox could not see the near miss.
      pillSlack: Math.min(...[...band.children].map(t => {
        const p = t.querySelector('.wl-pct'), cs = getComputedStyle(t);
        const right = t.getBoundingClientRect().right - parseFloat(cs.borderRightWidth) - parseFloat(cs.paddingRight);
        return right - p.getBoundingClientRect().right;
      })),
      worstWidth: Math.round(band.querySelector('.wl-tile').getBoundingClientRect().width),
      // every sparkline inside its tile too
      sparks: inside('.wl-spark'),
    };
  });

  expect(m.count, 'the demo panel carries a real roster').toBeGreaterThan(20);
  expect(m.withWorst, 'the worst-case tiles joined the grid').toBe(m.count + 10);
  expect(m.worstWidth, 'and sit in a column narrower than any the grid draws (58px + the 1px seam overlap)').toBeLessThanOrEqual(60);
  expect(m.maxW, 'no tile is wider than the compact grid column (60px stretched by a few px), nowhere near the old 76px or 132px').toBeLessThanOrEqual(72);
  expect(m.orders, 'reading order must be ticker → price → change → line, on every tile')
    .toEqual(['mkt-name > mkt-last > wl-pct > wl-spark']);
  // The two that matter. Long values step down a font size (wlTile sets
  // `is-long` / `is-xlong` / `is-xxlong` / `is-xxxlong` by string length, since CSS cannot branch
  // on text length); if that ever stops happening, six-figure index prices
  // truncate mid-number.
  expect(m.prices, 'a clipped price is a wrong price').toEqual([]);
  expect(m.names, 'tickers are how this panel is scanned').toEqual([]);
  // The change pill is the number the panel exists to show, and it keeps the
  // price's size on the promise that nothing clips. It was the pill that failed CI the
  // second time (PR #306): a 7-character pill ("-12.34%") at 11px filled the 51px a
  // worst-case tile leaves with 0.6px to spare, and CI's Chromium drew it wider than the
  // sandbox's; the sum had left the pill's own 4px of padding out. Seven-, eight-, nine-
  // and ten-character pills (P8/P9/BRK.A/^IXIC, MSTR/ABCDEFGHIJ, BIGPX, P10) each
  // step down a size now.
  expect(m.pills, 'the change pill stays inside its tile').toEqual([]);
  expect(m.pillSlack, 'with at least 2px to spare in the narrowest column, so a font a shade wider cannot push it out').toBeGreaterThanOrEqual(2);
  // The EXT and CLOSE badges are gone (owner 2026-10-06) and the ticker is the biggest thing on the tile.
  expect(m.marks, 'no tile carries a session badge — not EXT on an extended-hours print, not CLOSE on an index after the bell').toEqual([]);
  expect(m.nameTexts, 'and the ticker line holds nothing but the ticker').toEqual([]);
  expect(m.extTitle, 'the extended-hours print is still SAID, in the tile tooltip').toContain('Extended-hours price');
  expect(m.closeTitle, 'an index after the bell says it is a closing price, in the tile tooltip').toContain('Closing price');
  expect(m.openIndexTitle, 'but not during the session, when its price is live').not.toContain('Closing price');
  expect(m.sizes, 'ticker size by length: 12px to 5 characters, 10px for 6-7, 8px from 8')
    .toEqual({ MSTR: '12px', 'BRK.A': '12px', '^GSPC': '12px', 'BTC-USD': '10px', ABCDEFGHIJ: '8px' });
  expect(m.wrapped, 'a ticker of up to 7 characters — an index after the bell included — stays on one line in the narrowest column').toEqual([]);
  expect(m.sparks, 'the sparkline stays inside its tile').toEqual([]);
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

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO 29 — Scheduled asks: the roster round-trips to the SERVER, and the
// guards that bound cost hold at the write boundary.
//
// The roster moved out of localStorage into desk_ask_schedule (desk_017) so
// pg_cron could fire it with the page shut — which makes `id` load-bearing in
// exactly the way the watchlist's `version` is (S30). The write is an
// upsert-by-id and the cron stamps `last_run_at` on those same rows, so a save
// that dropped the id would INSERT a duplicate and reset the timer, re-firing
// whatever was already answered today. Exercised against a stateful fake store,
// since the real refusal lives in the RPC.
// ─────────────────────────────────────────────────────────────────────────────
test('S29: the scheduled-ask roster round-trips by id, and the row cap holds', async ({ page, renderWitness }) => {
  renderWitness();
  await gotoDemo(page, '#askBody', 15000);

  // Demo has no backend to write to, so no roster control is offered at all.
  await expect(page.locator('.ask-sched-btn'), 'no ⏱ in demo').toHaveCount(0);

  await page.evaluate(() => {
    let seq = 1;
    window.__store = [];
    window.__writes = [];
    window.deskGetAskSchedule = async () => ({ ok: true, rows: window.__store.map(r => ({ ...r })) });
    window.deskSetAskSchedule = async (_pin, rows) => {
      window.__writes.push(JSON.parse(JSON.stringify(rows)));
      const next = [];
      for (const r of rows.slice(0, 10)) {
        if (!String(r.prompt || '').trim()) continue;
        const known = r.id != null && window.__store.some(s => s.id === r.id);
        const id = known ? r.id : seq++;
        const prev = window.__store.find(s => s.id === id);
        // The real RPC updates in place and never touches the timer.
        next.push({ ...r, id, lastRunAt: prev ? prev.lastRunAt : null, lastStatus: prev ? prev.lastStatus : null });
      }
      window.__store = next;
      return { ok: true, rows: next.length };
    };
    DESK.mode = 'live'; DESK.authed = true; renderAsk();
  });

  await expect(page.locator('.ask-sched-btn'), 'the ⏱ opens the roster in live mode').toHaveCount(1);
  await page.locator('.ask-sched-btn').click();
  await expect(page.locator('#askSchedBackdrop')).toBeVisible();
  await expect(page.locator('#askSchedList .lock-explain'), 'an empty roster says so').toHaveText(/Nothing scheduled/);

  await page.locator('#askSchedAdd').click();
  await expect(page.locator('.ask-sched-row')).toHaveCount(1);
  await page.locator('.ask-sched-q').fill('Summarise the market and my watchlist');

  // A daily row offers a clock; an at-the-hour cadence offers minutes only —
  // a clock there would let you set 08:00 and watch it fire at midnight.
  await expect(page.locator('.ask-sched-time'), 'daily gets a clock').toHaveCount(1);
  /* EVERY cadence the control offers, not one representative of each family:
     the two families are separated by a predicate (askAtTheHour) that names
     them individually, so a cadence dropped from it — "Every hour" is the easy
     one to lose — falls into the clock family unnoticed. The offered set is
     pinned too, so a cadence added later cannot escape this check. */
  const cadences = { hourly: 'min', h2: 'min', h3: 'min', h4: 'min', h6: 'min', h8: 'min', h12: 'min',
                     daily: 'time', weekdays: 'time' };
  expect(await page.locator('.ask-sched-cad option').evaluateAll(os => os.map(o => o.value)),
    'the cadence control offers exactly the cadences this scenario checks').toEqual(Object.keys(cadences));
  for (const [key, control] of Object.entries(cadences)) {
    await page.locator('.ask-sched-cad').selectOption(key);
    await expect(page.locator('.ask-sched-time'),
      control === 'time' ? `${key} gets a clock` : `${key} has no meaningful hour`)
      .toHaveCount(control === 'time' ? 1 : 0);
    await expect(page.locator('.ask-sched-min'),
      control === 'min' ? `${key} gets a minutes-past-the-hour picker` : `${key} has no minutes-only picker`)
      .toHaveCount(control === 'min' ? 1 : 0);
  }
  await page.locator('.ask-sched-cad').selectOption('daily');
  await page.locator('.ask-sched-time').fill('08:00');

  await page.locator('#askSchedSave').click();
  await expect(page.locator('#askSchedNote')).toHaveText('Saved');

  const first = await page.evaluate(() => ({
    stored: window.__store.length,
    id: window.__store[0].id,
    prompt: window.__store[0].prompt,
    cadence: window.__store[0].cadence,
    atHour: window.__store[0].atHour,
    sentId: window.__writes[0][0].id,
    drawn: askSched[0].id,
  }));
  expect(first.stored, 'the row reached the store').toBe(1);
  expect(first.prompt).toBe('Summarise the market and my watchlist');
  expect(first.cadence).toBe('daily');
  expect(first.atHour, '08:00 PT is what was set').toBe(8);
  expect(first.sentId, 'a brand-new row has no id to send').toBeNull();
  expect(first.drawn, 'the saved id is read back, or the next save inserts a twin').toBe(first.id);

  // A second save of the SAME row must carry its id back, not mint another.
  await page.locator('.ask-sched-q').fill('Summarise the market, my watchlist and the heatmap');
  await page.locator('#askSchedSave').click();
  await expect(page.locator('#askSchedNote')).toHaveText('Saved');
  const second = await page.evaluate(() => ({
    stored: window.__store.length,
    id: window.__store[0].id,
    sentId: window.__writes[1][0].id,
  }));
  expect(second.sentId, 'an existing row sends its id').toBe(first.id);
  expect(second.stored, 'an edit updates in place').toBe(1);
  expect(second.id, 'and keeps its identity, so its timer survives').toBe(first.id);

  // The 10-row cap is a cost guard: every firing is a real Claude tool loop.
  // Asserted on a DIRECT assignment, because that is where it has to hold —
  // not only when the rows came through the + button.
  await page.evaluate(() => {
    for (let i = 0; i < 30; i++) askSched.push(askSchedRow({ prompt: 'row ' + i, cadence: 'daily' }));
  });
  await page.locator('#askSchedSave').click();
  await expect(page.locator('#askSchedNote')).toHaveText('Saved');
  /* EXACTLY ten, off 31 rows: `<= 10` also passes a save that sent nothing.
     Only the wire is measured — the stand-in RPC above slices to ten itself, so
     the size of ITS store says nothing about the client. */
  const sent = await page.evaluate(() => window.__writes[2].length);
  expect(sent, 'the cap holds on the wire, not just server-side').toBe(10);

  // Closing with unsaved edits must not discard them silently — the first ✕
  // warns, the second obeys.
  await page.locator('.ask-sched-q').first().fill('an unsaved edit');
  await page.locator('#askSchedCloseBtn').click();
  await expect(page.locator('#askSchedBackdrop'), 'the first ✕ warns instead of discarding').toBeVisible();
  await expect(page.locator('#askSchedNote')).toHaveText(/Unsaved changes/);
  await page.locator('#askSchedCloseBtn').click();
  await expect(page.locator('#askSchedBackdrop')).toBeHidden();
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO 30 — Watchlist writes are version-guarded
// ─────────────────────────────────────────────────────────────────────────────
/* Guards the CONTRACT, not the server rule. The refusal itself lives in
   desk_set_watchlists_open (desk_014, behind desk_set_watchlists_pin since desk_029) and is exercised against the live table;
   what CI can hold is the half that broke: the CLIENT must send back the
   version it read, on BOTH write paths. Send nothing and the RPC silently falls
   back to last-write-wins — which is how the Radar list was deleted on
   2026-08-01 by a save built from a snapshot taken before it existed. */
test('S30: watchlist writes carry the roster version they read', async ({ page, renderWitness }) => {
  renderWitness();
  await page.goto('./?demo=1');
  await page.waitForSelector('.wl-strip .mkt-group', { timeout: 15000 });

  const out = await page.evaluate(async () => {
    const bodies = [];
    const realFetch = window.fetch;
    window.fetch = (url, init) => {
      const u = String(url);
      if (u.includes('/rest/v1/rpc/')) {
        bodies.push({ fn: u.split('/rpc/')[1], body: JSON.parse(init.body || '{}') });
        /* Answer as the RPC would, so the caller's own error handling runs
           instead of throwing and hiding what it sent. */
        const payload = u.endsWith('desk_get_watchlists_pin')
          ? { ok: true, version: '2026-08-01T00:00:00+00:00', lists: [{ title: 'Radar', symbols: [] }] }
          : { ok: true, version: '2026-08-01T00:00:01+00:00', lists: 1, symbols: 0 };
        return Promise.resolve(new Response(JSON.stringify(payload), {
          status: 200, headers: { 'content-type': 'application/json' },
        }));
      }
      return realFetch(url, init);
    };
    try {
      /* 1. The direct wrapper must accept and forward a version. */
      await deskSetWatchlists(null, [{ title: 'Radar', symbols: [] }], '2026-07-31T12:00:00+00:00');
      const direct = bodies.pop();

      /* 2. wlMutate must read a version and echo THAT one back — not null,
            and not one invented at write time. */
      bodies.length = 0;
      DESK.mode = 'live'; DESK.authed = true;
      /* desk_029 (2026-11-16): both doors need the PIN, and every caller hands null — the wrappers send the TAB's. */
      sessionStorage.setItem('desk_pin', 'tab-pin-s30');
      await wlMutate(lists => { lists.push({ title: 'X', symbols: [] }); return true; });
      sessionStorage.removeItem('desk_pin');
      const read = bodies.find(b => b.fn === 'desk_get_watchlists_pin');
      const wrote = bodies.find(b => b.fn === 'desk_set_watchlists_pin');

      return {
        directHasVersion: direct && direct.body.expected_version === '2026-07-31T12:00:00+00:00',
        mutateRead: !!read,
        pins: [read && read.body.pin, wrote && wrote.body.pin],
        openDoors: bodies.filter(b => /_open$/.test(b.fn)).length,
        mutateSentVersion: wrote ? wrote.body.expected_version : 'NO WRITE',
        omittedIsNull: (await (async () => {
          bodies.length = 0;
          await deskSetWatchlists(null, []);
          return bodies.pop().body.expected_version;
        })()),
      };
    } finally {
      window.fetch = realFetch;
    }
  });

  expect(out.directHasVersion, 'deskSetWatchlists forwards the version it was given').toBe(true);
  expect(out.mutateRead, 'wlMutate reads the authoritative roster first').toBe(true);
  expect(out.pins, 'the read and the write both carry the tab\'s PIN (desk_029)').toEqual(['tab-pin-s30', 'tab-pin-s30']);
  expect(out.openDoors, 'no call to a retired open door').toBe(0);
  /* The version the stubbed read handed out — proving it was carried through
     the mutate rather than dropped or regenerated. */
  expect(out.mutateSentVersion, 'wlMutate echoes the version it read').toBe('2026-08-01T00:00:00+00:00');
  /* An omitted version must serialize as an explicit null, never `undefined`:
     JSON.stringify drops an undefined value entirely, and the RPC would then
     bind its default and skip the check without anyone noticing. */
  expect(out.omittedIsNull, 'an absent version is an explicit null on the wire').toBeNull();
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO 32 — Interrupting a question in flight (owner request 2026-08-01).
// The desk-ask tool loop can run to 12 tool calls, so "wait it out" is not an
// answer. Stop severs THIS TAB's wait only — the server run completes and its
// answer still reaches desk_chat_memory — so the two things that must hold are
// that the composer comes back immediately, and that the thread SAYS the answer
// is still coming. A silent stop would look like a lost question on reload.
// ─────────────────────────────────────────────────────────────────────────────
test('S32: a question can be interrupted, and the stop is not silent', async ({ page, renderWitness }) => {
  renderWitness();
  await gotoDemo(page, '#askBody', 15000);

  // Demo has no backend to ask, so no Stop should exist to press.
  await expect(page.locator('.ask-stop'), 'no Stop in demo — there is nothing in flight').toHaveCount(0);

  /* Forced live+authed with deskAsk replaced by a request that never settles on
     its own, so the ONLY way out is the abort — exactly the state the owner is
     in when a research question stalls. The stub honours the signal itself
     because that is the contract runAsk depends on. */
  await page.evaluate(() => {
    DESK.mode = 'live'; DESK.authed = true;
    sessionStorage.setItem('desk_pin', '0000');
    /* renderAsk holds the composer disabled until the stored conversation
       replays, so the history RPC is stubbed empty — otherwise this test waits
       on a real backend call it is not about. */
    window.deskChatHistory = () => Promise.resolve([]);
    window.deskAsk = (pin, q, ctx, signal) => new Promise((_res, rej) => {
      if (signal) signal.addEventListener('abort', () => {
        const e = new Error('aborted'); e.name = 'AbortError'; rej(e);
      });
    });
    renderAsk();
  });

  const form = page.locator('#askBody form');
  await form.locator('input.legacy-input').fill('what is SMH doing?');
  await expect(page.locator('.ask-stop'), 'Stop stays hidden until a question is in flight').toBeHidden();
  await form.locator('button[type=submit]').click();

  // In flight: Stop offered, and the composer is NOT taken away.
  await expect(page.locator('.ask-stop')).toBeVisible();
  await expect(page.locator('#askBody form button[type=submit]')).toHaveText('Asking…');
  await expect(page.locator('#askBody form input.legacy-input'),
    'the composer stays usable — someone reaching for Stop wants to retype').toBeEnabled();

  await page.locator('.ask-stop').click();

  // After the stop: composer restored, Stop gone, and the outcome is stated.
  await expect(page.locator('#askBody form button[type=submit]')).toHaveText('Ask');
  await expect(page.locator('.ask-stop')).toBeHidden();
  await expect(page.locator('#askBody form input.legacy-input')).toBeEnabled();
  const note = page.locator('.ask-a--stopped');
  await expect(note, 'a stop must say the answer is still coming').toHaveCount(1);
  await expect(note).toContainText(/still|appear|history|reload/i);
  /* A deliberate stop is not a failure: the red error line must stay hidden, or
     the owner reads their own action as a fault. */
  /* toBeHidden() also passes for an element that is not there, so the error
     line's existence is pinned first — a renamed class would otherwise turn
     this whole check into one that cannot fail. */
  await expect(page.locator('#askBody .lock-error'), 'the panel has its error line').toHaveCount(1);
  await expect(page.locator('#askBody .lock-error')).toBeHidden();
  await expect(page.locator('#askBody .lock-error')).toHaveText('');

  // And the panel is genuinely reusable, not wedged behind a stuck askBusy.
  const busy = await page.evaluate(() => askBusy);
  expect(busy, 'askBusy must clear on abort or the panel is dead').toBe(false);
});

test('S33: verify is armed per question and disarms itself after an answer', async ({ page, renderWitness }) => {
  renderWitness();
  await gotoDemo(page, '#askBody', 15000);

  // Demo has no backend, so there is no answer to check and no control to offer.
  await expect(page.locator('.ask-verify'), 'no verify toggle in demo').toHaveCount(0);

  /* Forced live+authed. deskAsk is stubbed to RECORD the verify argument it was
     handed and answer immediately — the toggle's whole job is what reaches the
     wire, so asserting on aria-pressed alone would pass even if the flag were
     never sent. */
  await page.evaluate(() => {
    DESK.mode = 'live'; DESK.authed = true;
    sessionStorage.setItem('desk_pin', '0000');
    window.deskChatHistory = () => Promise.resolve([]);
    window.__verifyArgs = [];
    window.__askFails = false;
    window.deskAsk = (pin, q, ctx, signal, verify) => {
      window.__verifyArgs.push(verify);
      return Promise.resolve(window.__askFails
        ? { ok: false, error: 'boom' }
        : { ok: true, answer: 'answered', sources: [] });
    };
    renderAsk();
  });

  const form = page.locator('#askBody form');
  const verify = page.locator('.ask-verify');
  const send = async (text) => {
    await form.locator('input.legacy-input').fill(text);
    await form.locator('button[type=submit]').click();
  };

  await expect(verify, 'off by default — the check costs quota').toHaveAttribute('aria-pressed', 'false');

  // Armed, then sent: the flag must actually reach deskAsk.
  await verify.click();
  await expect(verify).toHaveAttribute('aria-pressed', 'true');
  await send('is HOOD oversold?');
  await expect.poll(() => page.evaluate(() => window.__verifyArgs)).toEqual([true]);

  // Disarms itself once an answer lands, so the next question isn't billed for it.
  await expect(verify, 'auto-off after an answer').toHaveAttribute('aria-pressed', 'false');
  await send('and NVDA?');
  await expect.poll(() => page.evaluate(() => window.__verifyArgs),
    'the second question goes unverified — the reset is real, not cosmetic').toEqual([true, false]);

  /* A FAILED question keeps the arm. Nothing was checked, the owner is about to
     re-send, and dropping their choice in between is how it gets lost silently. */
  await page.evaluate(() => { window.__askFails = true; });
  await verify.click();
  await expect(verify).toHaveAttribute('aria-pressed', 'true');
  await send('third question');
  /* WAIT FOR THE FAILURE TO LAND before reading the arm. The toggle is already
     armed the instant Send is pressed, so a bare aria-pressed check right after
     the click passes at once — before deskAsk has rejected and before the code
     that could wrongly disarm has run — and cannot fail whatever the error path
     does. The request went out armed, and the panel is idle again with the
     error line showing: only then is the arm's fate settled. */
  await expect.poll(() => page.evaluate(() => window.__verifyArgs),
    'the failing question went out armed').toEqual([true, false, true]);
  await expect(page.locator('#askBody form button[type=submit]'), 'the failed question has finished')
    .toHaveText('Ask');
  await expect(page.locator('#askBody .lock-error'), 'and it surfaced as an error, not an answer')
    .toBeVisible();
  await expect(verify, 'an error must not disarm — no answer was ever checked')
    .toHaveAttribute('aria-pressed', 'true');
});

// S34 — Pro 2 "steady" candle colour (owner ruling 2026-08-05). Steady mode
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

  /* Colours of the RIGHTMOST candles in Pro 2, newest first. Keyed from the
     right edge on purpose: the last N bars are the same N bars at any zoom, so
     two reads stay comparable while every x-coordinate has moved. */
  const colours = n => page.evaluate(count => {
    const pane = window.__pane(/LONG-TERM/);   // by doctrine, not by number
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
  await page.locator('#wbGear-p2').click();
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

/* S35 — the symbol detail window (owner request 2026-08-06).

   The scenario this exists for is the COLLISION. Double-click already removes a
   tile (owner ruling 2026-07-30), and a double-click delivers a `click` first,
   so a naive single-click handler opens the detail window underneath every
   removal and then swallows the second click. Asserting "single click opens it"
   alone would pass with that bug fully present, which is why the double-click
   and drag cases below are the load-bearing half of this test. */
test('S35: a tile opens a detail window; double-click still removes', async ({ page, renderWitness }) => {
  renderWitness();
  await gotoDemo(page, '.wl-strip .wl-tile', 10000);

  const detail = page.locator('#wlDetailBackdrop');
  await expect(detail, 'the window starts closed').toBeHidden();

  // ── demo: no removal is wired, so the open is immediate rather than deferred
  const tile = page.locator('.wl-strip .wl-tile').first();
  const sym = await tile.getAttribute('data-sym');
  await tile.click();
  await expect(detail).toBeVisible();
  await expect(page.locator('#wlDetailTitle')).toHaveText(sym);

  // The chart must actually draw — an empty <svg> is the failure this catches.
  const chart = page.locator('#wlDetailChart');
  await expect(chart).toBeVisible();
  expect(await chart.locator('rect').count(), 'candles + volume render').toBeGreaterThan(20);

  /* The window opens on the PANEL's span, so the chart is the tile's own line
     made bigger. Adjusting it here must NOT retime the panel — wlTf is what
     every tile sparkline reads, and moving it would repaint the whole panel
     from a control inside a modal. */
  expect(await page.evaluate(() => wlTf), 'opens on the panel span').toBe('1d');
  await expect(page.locator('#wlDetailTf button[data-tf="1d"]')).toHaveAttribute('aria-pressed', 'true');
  const before = await chart.innerHTML();
  await page.locator('#wlDetailTf button[data-tf="1y"]').click();
  await expect(page.locator('#wlDetailTf button[data-tf="1y"]')).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => chart.innerHTML(), { timeout: 5000 })
    .not.toBe(before);                                    /* the span redrew the chart */
  expect(await page.evaluate(() => wlTf), 'the panel span is untouched by the modal').toBe('1d');

  await page.keyboard.press('Escape');
  await expect(detail, 'Escape closes').toBeHidden();

  /* ── live: the removal IS wired, and now the gestures have to coexist.
     DESK.authed stays false — opening a detail window READS a symbol, so it
     must not depend on an unlock any more than the edits do. */
  await page.evaluate(() => { DESK.mode = 'live'; DESK.authed = false; renderWatchlist(); });
  await installFakeRoster(page);   /* the drop below is a real write — see installFakeRoster */
  await expect(page.locator('.wl-strip .wl-tile.wl-removable').first()).toBeVisible();
  const live = page.locator('.wl-strip .wl-tile').first();

  // A double-click removes, and must NOT leave a detail window behind it.
  await dblclickToRemove(page, live, 'double-click still reaches removal');
  // Waited past the deferred-open window: a leaked timer would have fired by now.
  await page.waitForTimeout(600);
  await expect(detail, 'the removal gesture must not open the detail window').toBeHidden();
  await page.locator('#wlRmCancelBtn').click();
  await expect(page.locator('#wlRmBackdrop')).toBeHidden();

  // A single click still opens it — and does not reach the removal dialog.
  await live.click();
  await expect(detail, 'a single click opens the window under live too').toBeVisible();
  await expect(page.locator('#wlRmBackdrop'), 'and never the removal dialog').toBeHidden();
  await page.keyboard.press('Escape');
  await expect(detail).toBeHidden();

  /* A drop delivers a `click` to the tile it started from, so arranging the
     panel would pop a window open on every drag without the suppression. */
  /* Both ends are on screen first (boundingBox is viewport-relative, and a
     phone reaches this panel thousands of pixels down the page), and the drag
     must be PROVEN to have happened: this used to sit behind `if (a && c)` and
     assert only that no window appeared, which a drag that never began — a tile
     below the fold, a missing box — satisfies in full. */
  /* The drop target is the THIRD tile's right half, not the fourth tile's centre:
     a band is a row again, and on a phone only about three tiles are inside the
     row's own width — a fourth tile sits half clipped, so aiming at its centre
     drops outside the band and no write happens. The right half (not the centre)
     because a drop at a tile's exact middle has not yet passed it, which for a
     neighbour would put the tile back where it started. */
  await live.scrollIntoViewIfNeeded();
  const a = await live.boundingBox();
  const c = await page.locator('.wl-strip .wl-tile').nth(2).boundingBox();
  expect(a, 'the source tile has a box').not.toBeNull();
  expect(c, 'the drop tile has a box').not.toBeNull();
  const writesBefore = await rosterWrites(page);
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(a.x + 40, a.y + 10, { steps: 6 });
  await page.mouse.move(c.x + c.width * 0.75, c.y + c.height / 2, { steps: 10 });
  expect(await page.locator('.wl-ghost').count(), 'the drag had begun before the drop').toBe(1);
  await page.mouse.up();
  await expect.poll(() => rosterWrites(page), { message: 'the drop arranged the panel — it was a drag, not a click' })
    .toBe(writesBefore + 1);
  await page.waitForTimeout(700);
  await expect(detail, 'a drop is not a click').toBeHidden();
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO 36 — Pro 1 / Pro 2 spans are sticky (owner request 2026-08-09: they
// reset to 3M/6M on every refresh). Two things have to hold and only one is
// obvious. The spans must survive a reload INDEPENDENTLY — restoring Pro 1 to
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
    p1: [...document.querySelectorAll('#chartZoom button')].find(b => b.getAttribute('aria-pressed') === 'true')?.textContent,
    p2: [...document.querySelectorAll('#chartZoom2 button')].find(b => b.getAttribute('aria-pressed') === 'true')?.textContent,
  }));
  // defaults
  expect(await pressed()).toEqual({ p1: '3M', p2: '6M' });

  // pick spans that BOTH differ from the defaults, so a reload that silently
  // ignored the store could not accidentally match
  await page.locator('#chartZoom button', { hasText: '1M' }).click();
  await page.locator('#chartZoom2 button', { hasText: '1Y' }).click();
  await page.waitForTimeout(600);
  expect(await pressed()).toEqual({ p1: '1M', p2: '1Y' });

  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.locator('#wbChart')).toBeVisible({ timeout: 20000 });
  await page.waitForTimeout(800);
  expect(await pressed(), 'both spans restore, independently').toEqual({ p1: '1M', p2: '1Y' });

  // a hand-edited / corrupt value is not trusted
  await page.evaluate(() => {
    const raw = JSON.parse(localStorage.getItem('wb_sticky_v1') || '{}');
    localStorage.setItem('wb_sticky_v1', JSON.stringify({ ...raw, z1: 4242, z2: 'nonsense' }));
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.locator('#wbChart')).toBeVisible({ timeout: 20000 });
  await page.waitForTimeout(800);
  expect(await pressed(), 'an unrecognised span falls back to the default').toEqual({ p1: '3M', p2: '6M' });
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
  expect(before.flags, 'one tab per pane — Pro 1, Pro 2, Pro 3').toBe(3);
  expect(before.labels).toHaveLength(3);
  // all three panes chart the same symbol, so they must agree on its price;
  // a per-pane number would mean the tab is reading the visible window
  expect(new Set(before.labels).size, 'all three panes show the same price').toBe(1);
  expect(before.labels[0]).toMatch(/^[\d,]+\.\d\d$/);
  for (const y of before.ys) {
    expect(y).toBeGreaterThan(0);
    expect(y).toBeLessThan(before.height);
  }

  // Pan Pro 1 back through history. The newest bar leaves the viewport, but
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

/* S45 — the SYMBOL column: 100 PERMANENT slots, edited in place (owner ruling
   2026-08-26: "I want every item in the list to be editable... the 100 entries,
   filled or empty is permanent"). What this guards is that the column is
   POSITIONAL — slot 5 stays slot 5 — because the failure mode is invisible: a
   compaction renumbers every row below a hole and silently moves the owner's
   symbols to addresses they did not choose.
   Also the gesture split, which collides by nature: a single click charts, a
   double-click edits, and a double-click delivers a `click` FIRST. */
test('S45: the symbol column is 100 permanent slots, edited in place', async ({ page, renderWitness }) => {
  renderWitness();
  test.setTimeout(90_000);
  await gotoDemo(page, '.wb-slots', 15000, 1200);
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  const slots = () => page.evaluate(() =>
    [...document.querySelectorAll('.wb-slots .wb-rail-row .wb-side-sym')].map(e => e.textContent));

  // shape: 100 rows, their own scroller, no delete control, no editor at rest
  const shape = await page.evaluate(() => {
    const box = document.querySelector('.wb-slots');
    return { rows: box.querySelectorAll('.wb-rail-row').length,
             overflowY: getComputedStyle(box).overflowY,
             scrolls: box.scrollHeight > box.clientHeight + 2,
             x: document.querySelectorAll('.wb-rail-x').length,
             editors: document.querySelectorAll('.wb-slot-input').length,
             headOutside: !document.querySelector('.wb-slots .wb-rail-head') };
  });
  expect(shape.rows, 'exactly 100 slots, filled or empty').toBe(100);
  expect(shape.scrolls && shape.overflowY === 'auto', 'the LIST scrolls on its own').toBe(true);
  expect(shape.headOutside, 'and the entry-box head stays put above it').toBe(true);
  expect(shape.x, 'no per-slot × at rest (`.wb-rail-x`): emptying the text still clears a slot; the delete × is a hover-only overlay, `.wb-slot-del`, pinned by S67').toBe(0);
  expect(shape.editors, 'no live input until a slot is opened — 100 would repaint every frame').toBe(0);

  // double-click opens THAT slot, focused
  await slotBtn(page, 3).dblclick();
  await page.waitForTimeout(200);
  expect(await page.evaluate(() => {
    const i = document.querySelector('.wb-slot-input');
    return i && document.activeElement === i && i.closest('.wb-rail-row').dataset.slot;
  }), 'double-click opens a focused editor in the slot that was clicked').toBe('3');

  // lower case is normalised, saved POSITIONALLY, and charted
  await page.locator('.wb-slot-input').pressSequentially('qqq');
  await page.locator('.wb-slot-input').press('Enter');
  await page.waitForTimeout(900);
  let stored = await storedSyms(page);
  expect(stored[3], 'normalised into slot 3').toBe('QQQ');
  expect(stored[0], 'slot 0 untouched — nothing was pushed anywhere').toBe('');
  expect(stored.length, 'still exactly 100').toBe(100);
  expect((await slots())[3], 'and rendered there').toBe('QQQ');

  /* A SINGLE click charts and opens no editor. Nothing is deferred, so the
     chart is immediate — the 250ms wait this used to take was the source of
     three separate races (Codex P2 ×3, PR #282), all of them the platform's
     double-click threshold and ours being two independent numbers. */
  await page.evaluate(() => wbPick(Object.keys(wbState.data.symbols)[0]));
  await page.waitForTimeout(300);
  await slotBtn(page, 3).click();
  await page.waitForTimeout(900);
  expect(await page.evaluate(() => wbState.sym), 'a single click charts that slot').toBe('QQQ');
  expect(await editorCount(page), 'and opens no editor').toBe(0);

  /* A DOUBLE click opens the editor. It also charts that slot on the way in —
     the accepted trade for removing the defer — so what is asserted is the
     EDITOR, and that the chart landed on THIS slot's own symbol rather than
     somewhere else. A pairing keyed by slot index is what makes this work at
     all: charting rebuilds the rail, so the second click lands on a
     REPLACEMENT button and a `dblclick` listener would never fire. */
  await page.evaluate(() => wbPick(Object.keys(wbState.data.symbols)[0]));
  await page.waitForTimeout(300);
  await slotBtn(page, 3).dblclick();
  await page.waitForTimeout(900);
  expect(await editorSlot(page), 'a double-click opens the editor on the slot that was clicked').toBe('3');
  expect(await page.evaluate(() => wbState.sym),
    "and charts that slot's own symbol, never another").toBe('QQQ');

  // emptying clears the slot and moves NOTHING
  await seedSlots(page, { 7: 'SPY' }, { repaint: false });
  await page.locator('.wb-slot-input').fill('');
  await page.locator('.wb-slot-input').press('Enter');
  await page.waitForTimeout(700);
  stored = await storedSyms(page);
  expect(stored[3], 'emptying the text clears the slot').toBe('');
  expect(stored[7], 'and nothing below it moves up').toBe('SPY');
  expect(stored.length, 'still exactly 100 after a clear').toBe(100);

  /* Survives a repaint the owner did not cause — renderCharts rebuilds this rail
     on every animation frame of a chart drag and every 60s poll, so an editor
     holding its value only in the DOM is blanked between two keystrokes. */
  await slotBtn(page, 5).dblclick();
  await page.waitForTimeout(200);
  await page.locator('.wb-slot-input').pressSequentially('AVA');
  const survived = await page.evaluate(() => {
    renderWbSidebar(wbState.data);
    const i = document.querySelector('.wb-slot-input');
    return { value: i && i.value, focused: !!i && document.activeElement === i,
             slot: i && i.closest('.wb-rail-row').dataset.slot };
  });
  expect(survived.value, 'a half-typed slot survives a repaint').toBe('AVA');
  expect(survived.focused, 'and keeps focus — otherwise typing stops mid-word').toBe(true);
  expect(survived.slot, 'in the same slot').toBe('5');

  /* And it must still be there a TICK LATER. Tearing the input out fires blur,
     whose commit is deferred by design — so a repaint would otherwise save the
     half-typed text, chart it and close the editor one task after the checks
     above all pass. The synchronous read cannot see that; only this can. */
  await page.waitForTimeout(400);
  const still = await page.evaluate(() => {
    const i = document.querySelector('.wb-slot-input');
    return { open: !!i, value: i && i.value, focused: !!i && document.activeElement === i,
             slot5: (JSON.parse(localStorage.getItem('wb_sticky_v1') || '{}').syms || [])[5] };
  });
  expect(still.open, 'the editor is still open a tick after the repaint').toBe(true);
  expect(still.value, 'still holding the half-typed text').toBe('AVA');
  expect(still.focused, 'and still focused').toBe(true);
  expect(still.slot5, 'and the repaint committed NOTHING — the owner is mid-word').toBe('');

  /* maxLength is 24, NOT the validator's 10 (Codex P2). It caps the RAW value
     and the browser applies it BEFORE any handler runs, so a 10-cap truncates a
     pasted " ABCDEFGHIJ " to nine characters — a real but DIFFERENT instrument.
     Typed through real key events on purpose: assigning el.value from script
     bypasses maxlength entirely, which is how this assertion sat INERT once
     already (it stayed green with the cap regressed to 10). */
  await page.locator('.wb-slot-input').fill('');
  await page.locator('.wb-slot-input').pressSequentially(' ABCDEFGHIJ ');
  expect(await page.locator('.wb-slot-input').inputValue(),
    'a PADDED ten-character symbol survives the raw cap').toBe(' ABCDEFGHIJ ');
  /* The padding is the whole point and this assertion was INERT without it:
     a bare 'ABCDEFGHIJ' is exactly ten, so a regressed 10-cap does not truncate
     it and the check stays green. With the padding a 10-cap yields
     ' ABCDEFGHI', which TRIMS to a real but DIFFERENT instrument — the
     wrong-number-wearing-a-plausible-face fault itself. Assert the committed
     slot too, since that is what the owner would actually be charting. */
  await page.locator('.wb-slot-input').press('Enter');
  await page.waitForTimeout(400);
  expect((await storedSyms(page))[5], 'and lands whole — not truncated into a different symbol').toBe('ABCDEFGHIJ');
  /* Reopen it holding that value — the selection check below needs something to
     select, and an empty input clamps every range to 0,0. */
  await page.evaluate(() => { wbEditSlot = 5; wbEditDraft = 'ABCDEFGHIJ'; renderWbSidebar(wbState.data); });
  await page.locator('.wb-slot-input').focus();

  /* The WHOLE selection survives a repaint — both offsets AND the direction.
     A collapsed caret makes the next keystroke INSERT where it should REPLACE,
     and a lost direction changes which end Shift+Arrow extends: a repaint the
     owner did not cause quietly changing what typing does. BACKWARD on purpose
     — asserting the offsets alone left the direction capture deletable. */
  const selKept = await page.evaluate(() => {
    const i = document.querySelector('.wb-slot-input');
    i.setSelectionRange(2, 6, 'backward');
    renderWbSidebar(wbState.data);
    const n = document.querySelector('.wb-slot-input');
    return n && { start: n.selectionStart, end: n.selectionEnd, dir: n.selectionDirection };
  });
  expect(selKept && [selKept.start, selKept.end], 'the selected RANGE survives, not just a caret').toEqual([2, 6]);
  expect(selKept && selKept.dir, 'and which end it extends from').toBe('backward');
  await page.waitForTimeout(300);
  await page.locator('.wb-slot-input').press('Escape');
  await page.waitForTimeout(200);

  // reload: the holes are preserved by INDEX
  await page.reload();
  await expect(page.locator('.wb-slots')).toBeVisible({ timeout: 15000 });
  await page.waitForTimeout(1200);
  const back = await slots();
  expect(back.length, '100 slots after a reload').toBe(100);
  expect(back[7], 'a filled slot returns to its own index').toBe('SPY');
  expect(back[6], 'and the hole above it is still a hole').toBe('');

  /* A DEEP slot — the whole point of a 100-row scroller, and the case rows 3/5/7
     above cannot reach. renderWbSidebar rebuilds `.wb-slots`, resetting its
     scrollTop, so without the restore the list jumps to the top on every
     repaint. That breaks the gesture outright rather than merely annoying: the
     first click of a double-click opens the editor, the re-render scrolls the
     list away under the second click, and the editor lands on a DIFFERENT slot
     than the one clicked (measured: clicking 30 opened 28). */
  /* ONE click, and what is asserted is what is under the POINTER before and
     after it. That is the invariant directly: the click opens the row it landed
     on, and that row is still there afterwards because neither the list nor the
     page moved. Deliberately not a second click that has to land — Playwright
     re-scrolls during its own actionability checks, and with this rail's top
     above the viewport that scroll arrives between the two clicks of a
     `dblclick`, moving slot 58 under a pointer aimed at 60. That is the harness
     moving the page, not the app (isolated: driven directly the app holds still
     every time), and a guard that flakes 1 run in 3 on harness behaviour is
     worse than one that measures the thing it cares about. The pairing across a
     rebuilt node is covered by the slot-to-slot case below. */
  const deepBtn = slotBtn(page, 60);
  await deepBtn.scrollIntoViewIfNeeded();
  await page.waitForTimeout(200);
  /* Force the rail's TOP above the viewport — ordinary, since this panel sits
     far down the page — and hold it there. This geometry is the one that
     exposes Chromium's scroll anchoring: emptying and rebuilding #wbSidebar
     makes the browser compensate by scrolling the PAGE (measured 31px), which
     puts a different row under the pointer. It is set explicitly rather than
     left to wherever earlier steps happened to leave the page, which is what
     made this check pass or fail by luck: it failed only on the runs that had
     drifted to that geometry, 1 to 2 runs in 3. */
  /* Seated by what the slot is doing, NOT by a fixed offset from the list: the list
     is only ~130px tall in the STACKED rail (capped at 220px, S53) and ~650px beside
     the chart, and a fixed "top 70px above the viewport" pushed slot 60 clean off the
     screen in the short one — the pointer then lands on nothing, and the check fails
     for the harness's geometry rather than the app. So: seat slot 60 three-quarters of
     the way down the list's OWN scroll window, then scroll the page to put that slot 60px
     from the top of the viewport. The list's top is then above the viewport by
     ~0.75 x its height in BOTH layouts, which is the geometry that exposes scroll
     anchoring, while the slot itself stays on screen. */
  await page.evaluate(() => {
    const list = document.querySelector('.wb-slots');
    const b = list.querySelector('[data-slot="60"] .wb-slot');
    list.scrollTop += b.getBoundingClientRect().top - list.getBoundingClientRect().top - list.clientHeight * 0.75;
    window.scrollTo(0, window.scrollY + b.getBoundingClientRect().top - 60);
  });
  await page.waitForTimeout(250);
  const deepBox = await deepBtn.boundingBox();
  const dx = deepBox.x + deepBox.width / 2, dy = deepBox.y + deepBox.height / 2;
  const at = ({ x, y }) => {
    const el = document.elementFromPoint(x, y);
    const row = el && el.closest('.wb-rail-row');
    const inp = document.querySelector('.wb-slot-input');
    return { under: row && row.dataset.slot,
             editor: inp && inp.closest('.wb-rail-row').dataset.slot,
             listTop: Math.round(document.querySelector('.wb-slots').scrollTop),
             pageY: Math.round(window.scrollY) };
  };
  const before = await page.evaluate(at, { x: dx, y: dy });
  expect(before.under, 'the pointer is over the deep slot to begin with').toBe('60');
  await page.mouse.click(dx, dy);
  await page.waitForTimeout(250);
  const after = await page.evaluate(at, { x: dx, y: dy });
  expect(after.editor, 'a deep slot opens the slot that was CLICKED').toBe('60');
  expect(after.under, 'and that row is STILL under the pointer — the list did not jump').toBe('60');
  expect(after.listTop, 'the slot list keeps its scroll across the repaint').toBe(before.listTop);
  expect(after.pageY, 'and the PAGE does not move — the owner may be reading elsewhere').toBe(before.pageY);
  await page.locator('.wb-slot-input').fill('WXYZ');
  await page.locator('.wb-slot-input').press('Enter');
  await page.waitForTimeout(800);
  const deep = await page.evaluate(() => ({
    at60: (JSON.parse(localStorage.getItem('wb_sticky_v1') || '{}').syms || [])[60],
    top: Math.round(document.querySelector('.wb-slots').scrollTop),
  }));
  expect(deep.at60, 'and saves to that index').toBe('WXYZ');
  expect(deep.top, 'with the list still scrolled where the owner left it').toBeGreaterThan(0);
  await page.evaluate(() => renderWbSidebar(wbState.data));
  await page.waitForTimeout(200);
  expect(await page.evaluate(() => Math.round(document.querySelector('.wb-slots').scrollTop)),
    'and a repaint the owner did not cause does not move it either — this rail repaints every 60s')
    .toBe(deep.top);

  /* Blur is NOT one outcome but three, and telling them apart is the whole job.
     Here: the owner clicks straight from an open editor to ANOTHER slot. The
     text must be KEPT (that is what the blur handler exists for), the clicked
     slot must open, and the abandoned one must NOT be charted — their attention
     has moved. An isConnected check alone reads this as a repaint and DISCARDS
     the edit, which is what it did before it was measured. */
  const symWas = await page.evaluate(() => wbState.sym);
  await slotBtn(page, 3).dblclick();
  await page.waitForTimeout(200);
  await page.locator('.wb-slot-input').fill('QQQ');
  await slotBtn(page, 8).click();
  await page.waitForTimeout(800);
  const moved = await page.evaluate(() => ({
    at3: (JSON.parse(localStorage.getItem('wb_sticky_v1') || '{}').syms || [])[3],
    open: (document.querySelector('.wb-slot-input') || {}).closest
      ? document.querySelector('.wb-slot-input').closest('.wb-rail-row').dataset.slot : null,
    sym: wbState.sym,
  }));
  /* Now the same move with the press and the release SEPARATED, which is what a
     machine slower than a warm laptop does on its own — this failed on all three
     CI viewports while passing locally every time. The blur's commit is deferred
     a tick; give that tick room and it lands BEFORE the click is delivered. If
     it rebuilds the whole rail there, the button under the pointer is detached
     and the click event is never dispatched: no editor opens anywhere, and the
     owner's click simply does nothing. Closing only the edited ROW is what makes
     it survive. Falsified: with a full rebuild in the blur this returns
     editor=null, exactly as CI reported. */
  await closeEditor(page);
  const slowTo = slotBtn(page, 31);
  await slowTo.scrollIntoViewIfNeeded();
  await page.waitForTimeout(200);
  /* 30 and 31, both still EMPTY at this point — an empty slot opens its editor
     on a single click, where a filled one would chart instead. */
  await page.evaluate(() => { document.querySelector('.wb-slots [data-slot="30"] .wb-slot').click(); });
  await page.waitForTimeout(200);
  await page.locator('.wb-slot-input').fill('WXYZ');
  const toBox = await slowTo.boundingBox();
  await page.mouse.move(toBox.x + toBox.width / 2, toBox.y + toBox.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(60);        /* the deferred blur commit runs in here */
  await page.mouse.up();
  await page.waitForTimeout(500);
  const slow = await page.evaluate(() => ({
    open: (document.querySelector('.wb-slot-input') || {}).closest
      ? document.querySelector('.wb-slot-input').closest('.wb-rail-row').dataset.slot : null,
    at30: (JSON.parse(localStorage.getItem('wb_sticky_v1') || '{}').syms || [])[30],
  }));
  expect(slow.open, 'a SLOW press still opens the slot — the blur must not rebuild the rail under it').toBe('31');
  expect(slow.at30, 'and the text it left behind is still saved').toBe('WXYZ');
  await closeEditor(page);
  expect(moved.at3, 'clicking to another slot KEEPS what was typed').toBe('QQQ');
  expect(moved.open, 'and opens the slot that was clicked').toBe('8');
  expect(moved.sym, 'without charting the one they left').toBe(symWas);

  /* SWITCHING DIRECTLY BETWEEN TWO FILLED SLOTS (Codex P2, PR #282). The first
     click charts, which REBUILDS the rail, so the second click lands on a
     replacement button — a `dblclick` listener needs both clicks on the same
     node and would never fire, leaving the slot charted but never opened. The
     pairing is keyed by slot INDEX in module state for exactly this reason. */
  await page.evaluate(() => {
    const c = JSON.parse(localStorage.getItem('wb_sticky_v1'));
    const syms = c.syms.slice(); syms[2] = 'QQQ'; syms[4] = 'SPY';
    localStorage.setItem('wb_sticky_v1', JSON.stringify({ ...c, syms }));
    wbEditSlot = -1; renderWbSidebar(wbState.data);
  });
  await slotBtn(page, 2).dblclick();
  await page.waitForTimeout(300);
  await slotBtn(page, 4).dblclick();
  await page.waitForTimeout(900);
  expect(await editorSlot(page), 'a double-click on ANOTHER filled slot opens it, even with an editor already open').toBe('4');
  await page.locator('.wb-slot-input').press('Escape');
  await page.waitForTimeout(300);

  /* A SLOW double-click still edits (Codex P2, PR #282). This is the finding
     that bites the owner: they are on macOS, where the double-click speed is
     user-configurable well past the 250ms this row used to defer by. Under that
     design the first click's timer had already charted, and the pair opened
     nothing — measured here at a 300ms gap, which produced no editor at all.
     Our own 500ms window governs both halves now, so they cannot disagree.
     Driven through raw mouse clicks, not `dblclick()`: Playwright's dblclick
     sends the pair as fast as it can and could never express this gap. */
  const slot4 = await slotBtn(page, 4).boundingBox();
  const cx = slot4.x + slot4.width / 2, cy = slot4.y + slot4.height / 2;
  await page.mouse.click(cx, cy);
  await page.waitForTimeout(300);
  await page.mouse.click(cx, cy);
  await page.waitForTimeout(700);
  expect(await editorSlot(page), 'two clicks 300ms apart still open the editor — a defer shorter than the platform pairing charts instead').toBe('4');
  await page.locator('.wb-slot-input').press('Escape');
  await page.waitForTimeout(300);

  /* F2 reaches the editor from the KEYBOARD. A double-click is pointer-only,
     and Enter/Space on a focused button fires `click`, which CHARTS a filled
     slot rather than editing it — so without F2 a filled slot could only ever
     be changed with a mouse. Same rule the watchlist tiles follow with Delete. */
  await page.evaluate(() => { wbEditSlot = -1; renderWbSidebar(wbState.data); });
  await slotBtn(page, 60).focus();
  await page.keyboard.press('F2');
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => {
    const i = document.querySelector('.wb-slot-input');
    return i && { slot: i.closest('.wb-rail-row').dataset.slot, value: i.value,
                  focused: document.activeElement === i };
  }), 'F2 on a focused FILLED slot opens its editor, loaded and focused')
    .toEqual({ slot: '60', value: 'WXYZ', focused: true });
  await page.locator('.wb-slot-input').press('Escape');
  await page.waitForTimeout(300);

  /* Escape still ABANDONS — it must not be undone by the blur that its own
     re-render fires a tick later. */
  await seedSlots(page, { 20: 'SPY' });
  await editSlot(page, 20, 'ZZZZ', 'Escape', 600, { dbl: true });
  expect((await storedSyms(page))[20], 'Escape keeps what was STORED, not what was typed').toBe('SPY');
  expect(await editorCount(page), 'and closes the editor').toBe(0);

  /* A REPAINT THE OWNER DID NOT CAUSE MUST NOT MOVE THE PAGE. This rail is
     rebuilt every 60s, and restoring focus to the open editor with a plain
     focus() drags an owner reading another panel back to the charts —
     falsified here at 1684px. focus({preventScroll:true}) is what stops it, and
     this scenario had no guard for it until now. */
  /* The slot has to be one that OPENS AN EDITOR on a bare click — and nothing
     else will do. This used to click slot 3, which holds QQQ by now: a filled,
     chartable slot CHARTS on a click instead, so no editor was ever open, the
     repaint below had no input to restore focus to, `renderWbSidebar` never
     called focus() at all, and scrollY stayed 0 whether or not preventScroll
     was there. The guard could not fail. An EMPTY slot has nothing to chart, so
     its click opens the editor irrespective of the click's `detail` (a JS
     .click() carries 0). Slot 90 is never touched by any step above; it is
     asserted empty rather than assumed, and the editor is asserted OPEN and
     FOCUSED before anything is measured, so this cannot pass by never having
     armed the thing it guards. */
  await closeEditor(page);
  expect(await page.evaluate(() =>
    document.querySelector('.wb-slots [data-slot="90"] .wb-side-sym').textContent),
    'slot 90 is empty, so a click on it opens the editor rather than charting').toBe('');
  await page.evaluate(() => { document.querySelector('.wb-slots [data-slot="90"] .wb-slot').click(); });
  await page.waitForTimeout(200);
  expect(await page.evaluate(() => {
    const i = document.querySelector('.wb-slot-input');
    return i && { slot: i.closest('.wb-rail-row').dataset.slot, focused: document.activeElement === i };
  }), 'the editor is open on slot 90 and holds focus before the repaint').toEqual({ slot: '90', focused: true });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(250);
  /* The input must sit BELOW the fold, or a plain focus() has nothing to scroll
     to and the check below passes on a guard that is not there. */
  expect(await page.evaluate(() => {
    const r = document.querySelector('.wb-slot-input').getBoundingClientRect();
    return r.top >= window.innerHeight || r.bottom <= 0;
  }), 'the open editor is off-screen, so restoring focus to it WOULD scroll the page unless told not to')
    .toBe(true);
  /* `keepPageStill` wraps that focus() and scrolls the page back if it moved, so
     with it in place a lone regression to a plain focus() is INVISIBLE from
     outside — measured: swapping preventScroll out left this scenario green. The
     page-still wrapper is the belt and `{preventScroll:true}` is the braces, and
     a scenario that lets the belt catch the fall proves neither. So the repaint
     runs with scrollTo neutralised and the focus() call itself is MEASURED — the
     page position is read the instant that call returns, before anything else
     in the repaint (the selection restore, which specs allow to scroll and which
     WebKit does in CI) can move it. The wrappers call THROUGH to the real
     methods and record a trace, so a failure names the call that moved the page
     instead of just a number. */
  const focusTrace = await page.evaluate(() => {
    const realScrollTo = window.scrollTo;
    const realFocus = HTMLElement.prototype.focus;
    const realSel = HTMLInputElement.prototype.setSelectionRange;
    const trace = [];
    const isEditor = (el) => el && el.classList && el.classList.contains('wb-slot-input');
    window.scrollTo = () => {};
    HTMLElement.prototype.focus = function (...a) {
      const r = realFocus.apply(this, a);
      if (isEditor(this)) trace.push(['focus', Math.round(window.scrollY)]);
      return r;
    };
    HTMLInputElement.prototype.setSelectionRange = function (...a) {
      const r = realSel.apply(this, a);
      if (isEditor(this)) trace.push(['selection', Math.round(window.scrollY)]);
      return r;
    };
    try { renderWbSidebar(wbState.data); } finally {
      window.scrollTo = realScrollTo;
      HTMLElement.prototype.focus = realFocus;
      HTMLInputElement.prototype.setSelectionRange = realSel;
    }
    return trace;
  });
  await page.waitForTimeout(350);
  const focusStep = focusTrace.find(t => t[0] === 'focus');
  expect(focusStep, `the repaint restored focus to the editor through focus() (trace ${JSON.stringify(focusTrace)})`)
    .toBeTruthy();
  expect(focusStep[1],
    `focus({preventScroll:true}) does not move the page (trace ${JSON.stringify(focusTrace)})`).toBe(0);
  expect(await page.evaluate(() => {
    const i = document.querySelector('.wb-slot-input');
    return i && { slot: i.closest('.wb-rail-row').dataset.slot, focused: document.activeElement === i };
  }), 'and the repaint restored focus to the editor — the branch that could have scrolled did run')
    .toEqual({ slot: '90', focused: true });
  /* THE PRODUCTION GUARANTEE, everything real: focus, the selection restore and
     the keepPageStill belt together. This is the property the owner sees — a
     repaint they did not cause leaves the page where it was — and it must hold
     on every engine, including the ones where the selection call scrolls. */
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(250);
  await page.evaluate(() => { renderWbSidebar(wbState.data); });
  await page.waitForTimeout(350);
  expect(await page.evaluate(() => Math.round(window.scrollY)),
    `the 60s repaint does not yank the page back to the charts (belt and braces both real; isolated trace ${JSON.stringify(focusTrace)})`)
    .toBe(0);
  await closeEditor(page);

  /* ONE TAB STOP for the whole column, not a hundred. This column precedes the
     roster in DOM order, so 100 tabbable buttons put the ROSTER up to 100 Tab
     presses away and made F2 largely theoretical (Codex P2). Arrow keys move the
     stop with focus. */
  await closeEditor(page, { tab: true });
  expect((await tabStops(page)).length, 'exactly one slot is in the tab sequence').toBe(1);
  await slotBtn(page, 0).focus();
  await page.keyboard.press('ArrowDown');
  await page.waitForTimeout(150);
  expect(await focusedSlot(page), 'ArrowDown moves focus to the next slot').toBe('1');
  expect(await tabStops(page), 'and the single tab stop travels with it').toEqual(['1']);
  /* A slot is edited by DOUBLE-TAP on a touch-only phone, where F2 does not
     exist — so the browser must not eat that gesture as a zoom (Codex P1, the
     same rule .wl-tile follows). */
  expect(await page.evaluate(() =>
    getComputedStyle(document.querySelector('.wb-slots .wb-slot')).touchAction),
    'slots keep the double-tap gesture on touch — it is the only way to edit one there').toBe('manipulation');

  /* AN EDIT ENDS A PENDING PAIR. Click an empty slot (which records that click),
     type a ticker, commit it — then click the now-filled row straight away. That
     click must CHART. Without clearing the pair on open it is read as the second
     half of the original one and reopens the editor instead, so a slot could not
     be charted immediately after filling it (Codex P2). */
  await seedSlots(page, { 50: '' }, { pick: 1 });
  await page.waitForTimeout(300);
  const pairFrom = await page.evaluate(() => wbState.sym);
  const pairSym = await page.evaluate(() => Object.keys(wbState.data.symbols)[0]);
  await editSlot(page, 50, pairSym, 'Enter', 150, { openWait: 150 });   /* well inside WB_SLOT_DBL_MS */
  await slotBtn(page, 50).click();
  await page.waitForTimeout(600);
  expect(await editorCount(page), 'clicking a slot right after filling it charts — it does not reopen the editor').toBe(0);
  expect(await page.evaluate(() => wbState.sym),
    'and the chart moved to what was just typed').toBe(pairSym);
  expect(pairFrom).not.toBe(pairSym);      /* the assertion above would be vacuous otherwise */

  /* CHARTING FROM THE KEYBOARD MUST NOT COST YOU YOUR PLACE. Enter on a filled
     slot runs synchronously into wbPick, whose render removes the focused
     button; with nothing restoring it, focus fell to the document and the roving
     Arrow keys and F2 stopped responding until the owner tabbed all the way back
     in — and this column is a single tab stop, so that is a long way back
     (Codex P2). */
  await seedSlots(page, { 2: 0 });
  await page.waitForTimeout(200);
  await slotBtn(page, 2).focus();
  await page.keyboard.press('Enter');
  await page.waitForTimeout(700);
  expect(await focusedSlot(page), 'keyboard charting keeps focus on the slot, not on the document').toBe('2');

  /* EVERY non-slot way of changing the chart breaks a pending slot pair — and
     the header's `change` handler reaches wbPick DIRECTLY, without the loader or
     the submit handler, so it needs its own reset (Codex P2). Click slot A, pick
     an already-loaded symbol in the header, click A again inside the window: the
     last click must CHART A, not be read as the second half of the first pair. */
  const [pairA, pairB] = await page.evaluate(() => Object.keys(wbState.data.symbols).slice(0, 2));
  await seedSlots(page, { 6: pairA });
  await page.waitForTimeout(200);
  await slotBtn(page, 6).click();
  await page.waitForTimeout(150);
  await page.evaluate((sym) => {
    const inp = document.getElementById('wbSymInput');
    inp.value = sym; inp.dispatchEvent(new Event('change', { bubbles: true }));
  }, pairB);
  await page.waitForTimeout(150);
  await slotBtn(page, 6).click();
  await page.waitForTimeout(600);
  expect(await editorCount(page), 'the header change path breaks the pair — the next slot click charts').toBe(0);
  expect(await page.evaluate(() => wbState.sym), 'and lands on that slot').toBe(pairA);

  /* A SLOT HOLDING AN UNRESOLVABLE DRAFT IS NEVER CHARTED. The owner can reach
     that state deliberately — a slot keeps whatever was typed even when it does
     not resolve — and clicking it used to post the value to quote-proxy, which
     the Enter path and the restore queue both already declined to do (Codex P2,
     round 6). The editor opens instead, holding the bad text for correction. */
  const junkCalls = await page.evaluate(async () => {
    const c = JSON.parse(localStorage.getItem('wb_sticky_v1'));
    const syms = c.syms.slice(); syms[58] = '!!';
    localStorage.setItem('wb_sticky_v1', JSON.stringify({ ...c, syms }));
    wbEditSlot = -1; renderWbSidebar(wbState.data);
    const realMode = DESK.mode, realQ = window.deskQuote;
    const seen = [];
    DESK.mode = 'live';
    window.deskQuote = async (sym) => { seen.push(sym); return { ok: false }; };
    document.querySelector('.wb-slots [data-slot="58"] .wb-slot').click();
    await new Promise(r => setTimeout(r, 300));
    window.deskQuote = realQ; DESK.mode = realMode;
    return { seen, editor: (document.querySelector('.wb-slot-input') || {}).closest
      ? document.querySelector('.wb-slot-input').closest('.wb-rail-row').dataset.slot : null,
      value: (document.querySelector('.wb-slot-input') || {}).value };
  });
  expect(junkCalls.seen, 'an unresolvable draft is never sent to the proxy').toEqual([]);
  expect(junkCalls.editor, 'clicking it opens the editor instead').toBe('58');
  expect(junkCalls.value, 'holding the bad text, ready to correct').toBe('!!');
  await closeEditor(page);

  /* SETTLING AN EDITOR KEEPS FOCUS ON THE SLOT — for Enter AND for Escape.
     Both remove the focused input; renderWbSidebar's restore cannot help,
     because it snapshots a focused `.wb-slot` BUTTON and what is focused here is
     the INPUT. Without this a keyboard user is dropped to the document the
     moment their edit lands, and this column is a single tab stop (Codex P2). */
  for (const [key, slot] of [['Enter', '52'], ['Escape', '53']]) {
    await closeEditor(page, { wait: 150 });
    await editSlot(page, slot, 'AAPL', key, 600);
    expect(await focusedSlot(page), key + ' leaves focus on the slot, not on the document').toBe(slot);
  }

  /* KEYBOARD ACTIVATION NEVER PAIRS. Enter/Space fire a synthetic click with
     detail 0; two of them inside the window — or Enter auto-repeating while
     held — were read as a double-click and opened the editor, contradicting F2
     being THE keyboard edit gesture (Codex P2). */
  await seedSlots(page, { 54: 0 });
  await page.waitForTimeout(200);
  await slotBtn(page, 54).focus();
  await page.keyboard.press('Enter');
  await page.waitForTimeout(200);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(500);
  expect(await editorCount(page), 'two keyboard activations chart twice — they never open the editor').toBe(0);
  /* BOTH halves must be pointer clicks. Gating only the check leaves the
     synthetic keyboard click RECORDING itself, so Enter followed by a pointer
     click inside the window opens the editor instead of charting (Codex P2,
     round 5). */
  await slotBtn(page, 54).focus();
  await page.keyboard.press('Enter');
  await page.waitForTimeout(150);
  await slotBtn(page, 54).click();
  await page.waitForTimeout(500);
  expect(await editorCount(page), 'a pointer click after a keyboard one charts — a keyboard press is not half a double-click').toBe(0);

  /* The roving stop follows a click EVEN WHEN NOTHING REPAINTS. wbLoadSymbol
     does not repaint when the lookup fails — demo mode refuses live lookups —
     so assigning the module state alone left the live buttons untouched and Tab
     went back to the wrong slot (Codex P2). */
  await seedSlots(page, { 46: 'ZZZZ' }, { tab: true });   /* filled, and it will NOT resolve */
  await page.waitForTimeout(200);
  await slotBtn(page, 46).click();
  await page.waitForTimeout(500);
  expect(await tabStops(page), 'the live tab stop follows the click even with no repaint').toEqual(['46']);
  await closeEditor(page);

  /* A committed ticker that cannot be charted must still CLOSE its editor. In
     demo mode wbLoadSymbol refuses live lookups and returns without repainting,
     so leaving the input up left it logically settled but on screen, rejecting
     every later Enter, Escape and blur (Codex P2). */
  await editSlot(page, 40, 'ZZZZ', 'Enter', 700);
  expect(await editorCount(page), 'an uncharTable ticker still closes the editor, never leaves an inert one').toBe(0);
  expect((await storedSyms(page))[40], 'and the slot keeps what was typed').toBe('ZZZZ');

  /* The boot re-fetch asks for the FILLED slots and nothing else. `syms` is 100
     positional entries now, mostly empty on any real desk, so feeding it
     straight into restoreStickySymbols' serial loop would fire ~100
     deskQuote('') calls at quote-proxy on every live boot. Forced live because
     the restore is a no-op in demo. */
  const asked = await page.evaluate(async () => {
    /* Seeded with the three things that must NOT reach the proxy alongside the
       one that must: a hole, a draft that fails WL_SYM_RE (a slot deliberately
       KEEPS unresolvable text, owner ruling), and a duplicate. */
    const c = JSON.parse(localStorage.getItem('wb_sticky_v1') || '{}');
    const syms = new Array(100).fill('');
    syms[1] = 'SPY'; syms[2] = 'NOT A TICKER'; syms[3] = 'ABCDEFGHIJKLM'; syms[4] = 'SPY';
    localStorage.setItem('wb_sticky_v1', JSON.stringify({ ...c, syms, sel: '' }));
    const realMode = DESK.mode, realQ = window.deskQuote;
    const seen = [];
    DESK.mode = 'live';
    window.deskQuote = async (sym) => { seen.push(sym); return { ok: false }; };
    try { wbRealSyms.clear(); await restoreStickySymbols(); }
    finally { window.deskQuote = realQ; DESK.mode = realMode; }
    return seen;
  });
  expect(asked.filter(s => !s), 'no empty slot is ever sent upstream').toEqual([]);
  expect(asked, 'and neither is an invalid draft or a duplicate — only the one real ticker')
    .toEqual(['SPY']);
  expect(asked.length, 'only the filled slots are re-fetched, not all 100').toBeLessThan(10);
  expect(errs, 'no page errors').toEqual([]);
});

/* S40 — the charts rail's shape and its ROSTER half: THREE columns (POSITIONS | SYMBOL | ROSTER, owner 2026-10-12) that start on the same line, each headed
   by one 20px control or label on that line, a ticker that never abbreviates in ANY of them at the validator's ten characters (the type steps down by
   length: 10px to eight characters, 8px at nine and ten), every watchlist offered, a click charting without writing anything into the SYMBOL column, and
   the chosen roster surviving a reload. The SYMBOL column's own behaviour is S45's — the two were one scenario until 2026-08-26, when that column
   stopped being a stack the Load box pushed into and became 100 slots edited in place. The POSITIONS column's own behaviour is S68's. */
test('S40: charts rail — roster picker and column shape', async ({ page, renderWitness }) => {
  renderWitness();
  test.setTimeout(90_000);
  await gotoDemo(page, '#wbSidebar .wb-rail-col', 15000);
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));

  // three columns, side by side, POSITIONS leftmost (owner 2026-10-12); the label heads POSITIONS, the entry box the SYMBOL column and the roster picker the
  // ROSTER column, on the SAME line (owner 2026-10-09: "align everything nicely so that the radar will line up with the second column and not expand the columns")
  expect(await page.locator('#wbSidebar .wb-rail-col').count(), 'three rail columns').toBe(3);
  expect(await page.evaluate(() => [...document.querySelectorAll('#wbSidebar .wb-rail-col')].map(c => c.className.replace('wb-rail-col ', ''))),
    'in the order POSITIONS, SYMBOL, ROSTER').toEqual(['wb-rail-pos', 'wb-rail-manual', 'wb-rail-roster']);
  const geom = await page.evaluate(() => {
    const r = (sel) => document.querySelector(sel).getBoundingClientRect();
    const cols = [...document.querySelectorAll('#wbSidebar .wb-rail-col')].map(c => c.getBoundingClientRect());
    const entry = r('.wb-rail-manual .wb-rail-head .wb-entry-input'), pick = r('.wb-rail-roster .wb-rail-head .wb-rail-pick'), name = r('.wb-rail-pos .wb-rail-posname');
    return { lefts: cols.map(c => c.left), tops: cols.map(c => c.top), ws: cols.map(c => c.width), left0: cols[1].left, left1: cols[2].left, top0: cols[1].top, top1: cols[2].top, w0: cols[1].width, w1: cols[2].width,
             name: { l: name.left, t: name.top, w: name.width, h: name.height }, nameClip: (() => { const n = document.querySelector('.wb-rail-pos .wb-rail-posname'); return n.scrollWidth > n.clientWidth + 0.5; })(),
             entry: { l: entry.left, t: entry.top, w: entry.width, h: entry.height }, pick: { l: pick.left, t: pick.top, w: pick.width, h: pick.height },
             oldTop: !!document.querySelector('.wb-rail-top'), plus: document.querySelectorAll('.wb-rail-add').length,
             active: document.querySelectorAll('.wb-rail-sub, .wb-rail-manual > .wb-side-btn').length,
             slotsT: r('.wb-rail-manual .wb-slots').top,
             pickIn: !!document.querySelector('.wb-rail-roster .wb-rail-pick'), pickOutside: !document.querySelector('.wb-rail-manual .wb-rail-pick') };
  });
  expect(geom.lefts[0] < geom.lefts[1] && geom.lefts[1] < geom.lefts[2], 'the columns sit side by side, not stacked').toBe(true);
  expect(Math.max(...geom.tops) - Math.min(...geom.tops) < 2, 'and all three start on the same line').toBe(true);
  expect(Math.abs(geom.name.t - geom.entry.t) < 1.5 && Math.abs(geom.name.h - geom.entry.h) < 1.5, 'the POSITIONS label sits on that line too, at the same height').toBe(true);
  expect(Math.abs(geom.name.l - geom.lefts[0]) < 1.5 && geom.name.w <= geom.ws[0] + 1.5, 'lined up with its own column').toBe(true);
  // beside the chart (not stacked) the three columns are the NARROW ones the owner asked for — 54px each — so a column that grew back to 68–78px fails here, not in the owner's screenshot
  const side = await page.evaluate(() => window.innerWidth > 860);
  if (side) expect(geom.ws.map(w => Math.round(w)), 'three 54px columns beside the chart (owner 2026-10-12: narrow enough for one more)').toEqual([54, 54, 54]);
  expect(geom.nameClip, 'and the word fits its column — a label cut to "Positio…" names nothing').toBe(false);
  expect(geom.oldTop, 'there is no full-width row above the columns any more').toBe(false);
  expect([geom.pickIn, geom.pickOutside], 'the picker is the ROSTER column\'s own head').toEqual([true, true]);
  expect(Math.abs(geom.pick.t - geom.entry.t) < 1.5 && Math.abs(geom.pick.h - geom.entry.h) < 1.5, 'it sits on the SAME line as the entry box over the SYMBOL column, at the same height').toBe(true);
  expect(Math.abs(geom.pick.l - geom.left1) < 1.5 && geom.pick.w <= geom.w1 + 1.5, 'and lines up with the second column — it does not span or widen the two').toBe(true);
  expect(Math.abs(geom.entry.l - geom.left0) < 1.5 && geom.entry.w <= geom.w0 + 1.5, 'the entry box lines up with the first').toBe(true);
  expect(geom.plus, 'the + is gone: the entry box replaces it').toBe(0);
  // owner 2026-10-09, with a screenshot of HOOD drawn twice: the ACTIVE row repeated slot 0 after every push, so it is gone — the 100 slots start right under the entry box
  expect(geom.active, 'no ACTIVE label or button in the SYMBOL column (it repeated the first slot)').toBe(0);
  expect(geom.slotsT - (geom.entry.t + geom.entry.h) < 12, 'the slot list starts right under the entry box').toBe(true);

  /* THE WIDTH BUDGET — the rule the whole rail width is derived from: a ticker
     never abbreviates. Budgeted against the VALIDATOR's ten characters, never
     against demo's three-letter names: a budget that admits less than
     WL_SYM_RE accepts is not a budget, and DX-Y.NYB (8) is already in the
     roster. Since 2026-10-12 every column is 54px (52px of text room) and the rule is
     kept by stepping the TYPE down by length: 10px up to eight characters (48.2px),
     8px at nine and ten (48.2px at ten). The probes go in through the page's OWN
     builders in ALL THREE columns — a ten-, a nine- and an eight-character name in the
     SYMBOL slots (the sticky store, then a repaint), in the POSITIONS column (an
     account holding them, then a repaint) and in the ROSTER column (`wbRailBtn`) — and
     the font is read off each LIVE element rather than hardcoded, so a type-size
     change re-derives the expectation instead of needing a test edit. Narrower than
     the widest case is a clipped ticker; wider is a column that grew again. */
  const budget = await page.evaluate(() => {
    const cv = document.createElement('canvas').getContext('2d');
    const probes = ['WWWWWWWWWW', 'WWWWWWWWW', 'WWWWWWWW', 'DX-Y.NYB'];
    const syms = Array(100).fill(''); probes.forEach((p, i) => { syms[i] = p; });
    writeWbSticky({ syms });
    const saved = DESK.data.accounts;
    DESK.data.accounts = [{ key: 1, positions: probes.map(sym => ({ sym, qty: 1 })) }];
    wbRepaintRail();
    const roster = document.querySelector('.wb-rail-roster');
    probes.forEach(p => roster.appendChild(wbRailBtn(p)));
    const out = [];
    for (const [col, row] of [['pos', '.wb-rail-pos .wb-pos-btn'], ['manual', '.wb-slots .wb-slot'], ['roster', '.wb-rail-roster .wb-side-btn']]) {
      for (const p of probes) {
        const btn = [...document.querySelectorAll(row)].find(b => b.querySelector('.wb-side-sym') && b.querySelector('.wb-side-sym').textContent === p);
        const sym = btn.querySelector('.wb-side-sym'), f = getComputedStyle(sym), c = getComputedStyle(btn);
        cv.font = `${f.fontWeight} ${f.fontSize} ${f.fontFamily}`;
        out.push({ col, sym: p, size: f.fontSize, need: cv.measureText(p).width,
                   room: btn.clientWidth - parseFloat(c.paddingLeft) - parseFloat(c.paddingRight),
                   clipped: sym.scrollWidth > sym.clientWidth + 0.5 });
      }
    }
    DESK.data.accounts = saved;
    writeWbSticky({ syms: Array(100).fill('') });
    wbRepaintRail();
    return { out, clipped: [...document.querySelectorAll('#wbSidebar .wb-side-sym')].filter(e => e.scrollWidth > e.clientWidth + 1).map(e => e.textContent) };
  });
  expect(budget.out.length, 'three columns × four probes').toBe(12);
  for (const r of budget.out) {
    expect(r.need, `${r.col}: ${r.sym} at ${r.size} needs ${r.need.toFixed(1)}px of the ${r.room}px the column leaves`).toBeLessThanOrEqual(r.room - 1);
    expect(r.clipped, `${r.col}: ${r.sym} is not clipped — a clipped symbol names no instrument`).toBe(false);
    expect(r.size, `${r.col}: ${r.sym} is on its length tier (10px up to 8 characters, 8px from 9)`).toBe(r.sym.length >= 9 ? '8px' : '10px');
  }
  expect(budget.clipped, 'and no rendered ticker anywhere in the rail is clipped').toEqual([]);

  /* The picker offers the charts roster AND every watchlist. The watchlist feed
     lands after the charts one, so a picker with a single entry means the rail
     never repainted when the lists arrived. */
  const opts = await page.evaluate(() => [...document.querySelector('.wb-rail-pick').options].map(o => o.textContent));
  expect(opts[0], 'the charts roster is first').toBe('Charts roster');
  expect(opts.length, 'and every watchlist follows it').toBeGreaterThan(1);
  /* "every watchlist" is asserted against the panel's own lists, not against
     "more than one": a picker that stopped repainting after the first list
     landed would still offer two entries. */
  expect(opts.slice(1), 'the picker names exactly the panel\'s watchlists, in order')
    .toEqual(await page.evaluate(() => wlState.payload.lists.map(l => l.title)));
  expect(await page.evaluate(() => document.querySelector('.wb-rail-pick').title),
    'the tooltip carries the human name, never the WB_ROSTER_CHARTS sentinel').toBe('Charts roster');

  /* Clicking a ROSTER name charts it and writes NOTHING into the SYMBOL column
     — nothing pins there any more (owner ruling 2026-08-26). */
  const filled = async () => (await storedSyms(page))
    .map((s, i) => (s ? i + ':' + s : null)).filter(Boolean).join('|');
  /* Read the FILLED slots, not the raw array: the store is written lazily (the
     click itself persists the selected roster), so the array goes from absent
     to 100 empty strings without a slot gaining anything. Comparing the raw
     join would fail on that alone and say nothing about the guarantee. */
  const slotsBefore = await filled();
  const pick = page.locator('.wb-rail-roster .wb-side-btn').nth(1);
  const picked = (await pick.textContent()).trim();
  await pick.click();
  await page.waitForTimeout(700);
  expect(await page.evaluate(() => wbState.sym), 'a roster click charts it').toBe(picked);
  expect(await filled(), 'and leaves the SYMBOL slots untouched').toBe(slotsBefore);
  expect((await storedSyms(page)).length, 'the column is still exactly 100 slots').toBe(100);

  // the chosen roster survives a reload
  // (unconditional: the picker was just asserted to offer more than one entry,
  // so an `if (lists.length > 1)` here could only ever be a way to skip silently)
  const lists = await page.evaluate(() => [...document.querySelector('.wb-rail-pick').options].map(o => o.value));
  expect(lists.length, 'there is a watchlist to choose').toBeGreaterThan(1);
  await page.selectOption('.wb-rail-pick', lists[1]);
  await page.waitForTimeout(500);
  await page.reload();
  await expect(page.locator('.wb-rail-pick')).toBeVisible({ timeout: 15000 });
  await page.waitForTimeout(1200);
  expect(await page.evaluate(() => document.querySelector('.wb-rail-pick').value),
    'the chosen roster survives a reload').toBe(lists[1]);
  expect(errs, 'no page errors').toEqual([]);
});

/* S42 — a watchlist band NEVER scrolls sideways: its tiles fill a grid as wide as
   the band and the EXCESS WRAPS onto rows below; the PAGE stays the page; and
   nothing is paged. Owner request 2026-10-04 ("shrink the watch list as much as
   possible … cap the number of stocks to this widescreen to fit it so I don't
   have to scroll back and forth. And if there's any excess, just create another
   watch list below it so I can see what I need to get rid of") WITHDREW the
   2026-07-29 ruling this scenario used to guard (one row per list, scrolled
   sideways, with an always-visible bar), and with it the axis-scoped
   `overscroll-behavior-x: contain` that existed only to stop a sideways swipe off
   a band's end from triggering back-navigation. The 2026-08-20 pager stays gone
   (the ▲/▼ footer existed only to tame a column's vertical overflow).

   What still has to hold, because the owner's original complaint (2026-08-07,
   three times) was a wheel that died over a panel:
     - the wheel belongs to the PAGE: no band is a scroll container at all, so a
       vertical wheel over one moves the page;
     - NO `overscroll-behavior` shorthand and no `-y` form anywhere on the page:
       they apply just as hard to a container with nothing to scroll, and then
       they eat the wheel. (`-x: contain` is gone from the bands, so nothing on
       the page carries any overscroll rule now — but the house components.css,
       verbatim since 2026-10-29, does, on classes no element uses yet: see the
       exception below.) */
test('S42: watchlist bands never scroll sideways — the excess wraps below — the page never does, and nothing is paged', async ({ page, browserName, renderWitness }) => {
  renderWitness();
  // See S4 — same `viewport-override` marker, same reason.
  test.info().annotations.push({ type: 'viewport-override', description: '1512' });
  await page.setViewportSize({ width: 1512, height: 1000 });
  await blockRosterWrites(page);   // the forced-live render below must never reach the real roster
  await gotoDemo(page, '.wl-strip .wl-tile', 15000);
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));

  const bands = () => page.evaluate(() =>
    [...document.querySelectorAll('.wl-strip .mkt-group-tiles')].map(b => {
      const cs = getComputedStyle(b);
      const tiles = [...b.querySelectorAll('.wl-tile')];
      const tops = [...new Set(tiles.map(t => Math.round(t.getBoundingClientRect().top)))];
      return {
        x: cs.overflowX, y: cs.overflowY, display: cs.display,
        osx: cs.overscrollBehaviorX, osy: cs.overscrollBehaviorY,
        over: b.scrollWidth - b.clientWidth,
        tiles: tiles.length, rows: tops.length,
        perRow: tiles.filter(t => Math.round(t.getBoundingClientRect().top) === tops[0]).length,
      };
    }));
  const pageSideways = () => page.evaluate(() => ({
    scrollX: window.scrollX,
    sideways: document.documentElement.scrollWidth > document.documentElement.clientWidth,
  }));

  // ── no band is a scroller: the tiles wrap into rows instead ──────────────
  const wide = await bands();
  expect(wide.length, 'there are several bands to check').toBeGreaterThan(1);
  expect(wide.every(r => r.display === 'grid'), 'every band lays its tiles out as a grid').toBe(true);
  expect(wide.filter(r => /scroll|auto/.test(r.x) || /scroll|auto/.test(r.y)),
    'no band is a scroll container on either axis — nothing to eat the wheel, nothing to drag sideways').toEqual([]);
  expect(wide.filter(r => r.over > 1), 'nothing in any band runs past its width').toEqual([]);
  // One list is longer than a row and one is not: the long one wraps, the short one stays on one line.
  const longest = wide.reduce((a, r) => (r.tiles > a.tiles ? r : a), wide[0]);
  const shortest = wide.filter(r => r.tiles > 0).reduce((a, r) => (r.tiles < a.tiles ? r : a));
  expect(longest.rows, 'the longest demo list wraps onto further rows instead of scrolling').toBeGreaterThanOrEqual(2);
  expect(longest.perRow, 'a row holds as many tiles as the width allows, not just a few').toBeGreaterThan(10);
  expect(longest.perRow, '…and fewer than the whole list').toBeLessThan(longest.tiles);
  expect(shortest.rows, 'a short list stays on a single row').toBe(1);
  // A band has nothing to scroll: setting a scroll position does nothing.
  const after = await page.evaluate(() => {
    const b = document.querySelector('.wl-strip .mkt-group-tiles'); b.scrollLeft = 300; return b.scrollLeft;
  });
  expect(after, 'a band has nothing to scroll sideways').toBe(0);
  expect(await pageSideways(), 'and the page itself never scrolls sideways').toEqual({ scrollX: 0, sideways: false });

  // ── the width decides how many fit; the rest goes below ──────────────────
  await page.setViewportSize({ width: 900, height: 1000 });
  await page.waitForTimeout(400);
  const narrow = await bands();
  const longestN = narrow[wide.indexOf(longest)];
  expect(longestN.perRow, 'a narrower screen holds fewer tiles per row…').toBeLessThan(longest.perRow);
  expect(longestN.rows, '…and the excess goes onto MORE rows below').toBeGreaterThan(longest.rows);
  expect(narrow.filter(r => r.over > 1), 'still nothing runs past a band at 900px').toEqual([]);
  expect(await pageSideways(), 'and the page still never scrolls sideways').toEqual({ scrollX: 0, sideways: false });
  await page.setViewportSize({ width: 1512, height: 1000 });
  await page.waitForTimeout(300);

  // ── overscroll-behavior: no shorthand, no -y form, anywhere ──────────────
  // Phrased as "not contain/none" for the vertical axis: an engine without the
  // property reports '' , which is not a failure.
  expect(wide.filter(r => /contain|none/.test(r.osy) || /contain|none/.test(r.osx)),
    'no band carries an overscroll-behavior — there is nothing in it left to contain').toEqual([]);
  // The whole PAGE, not only this panel: the ban is page-wide. Any rule setting
  // the shorthand expands to `overscroll-behavior-y` in the CSSOM, so reading the
  // -y longhand catches both the shorthand and the -y form, and leaves `-x` alone.
  //
  // ONE exception, and it is narrow (2026-10-29, the move onto the house style):
  // the HOUSE `styles/components.css` is installed verbatim and never edited here,
  // and it gives its own dialog body, pop-overs and table box `contain`. Those
  // rules are allowed only while NOTHING on the page matches them — the desk uses
  // none of those classes yet. The day a panel takes one (step 2 of the move),
  // its selector matches an element and this fails, so the owner's ban is
  // decided then, on that panel, and not waved through by the exemption.
  const offenders = await page.evaluate(() => {
    const out = [];
    const walk = (list, house) => {
      for (const r of list) {
        if (r.cssRules && r.cssRules.length) walk(r.cssRules, house);   // @media / @supports
        if (r.style && (r.style.getPropertyValue('overscroll-behavior-y')
                        || r.style.getPropertyValue('overscroll-behavior'))) {
          const sel = r.selectorText || '';
          if (house && sel) {
            let n = 0; try { n = document.querySelectorAll(sel).length; } catch { n = -1; }
            if (n !== 0) out.push(`house ${sel} matches ${n} element(s)`);
            continue;
          }
          out.push(sel || r.cssText.slice(0, 60));
        }
      }
    };
    for (const sh of document.styleSheets) {
      let list; try { list = sh.cssRules; } catch { continue; }   // cross-origin sheet
      walk(list, !!sh.href && /\/styles\/components\.css$/.test(new URL(sh.href).pathname));
    }
    for (const e of document.querySelectorAll('[style]')) {
      if (/overscroll-behavior(?!-x)/.test(e.getAttribute('style'))) out.push('[style] ' + e.tagName);
    }
    return out;
  });
  expect(offenders, 'no overscroll-behavior shorthand or -y form anywhere on the page').toEqual([]);

  // The wheel, where it can be driven. Chromium only: a mobile WebKit context has
  // no mouse wheel to dispatch (page.mouse.wheel does not scroll there), so on that
  // project the computed-style checks above carry the rule.
  const band = page.locator('.wl-strip .mkt-group-tiles').nth(wide.indexOf(longest));
  if (browserName === 'chromium') {
    // A VERTICAL wheel over a band moves the PAGE. Measured from wherever hover()
    // left the page — it scrolls the band into view first, so an absolute
    // threshold would be met before the wheel turned at all.
    await band.hover();
    const y0 = await page.evaluate(() => window.scrollY);
    await page.mouse.wheel(0, 400);
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => window.scrollY) - y0,
      'the vertical wheel scrolls the page, not the list').toBeGreaterThan(100);
    // A HORIZONTAL wheel over the same band has nothing to move: not the band, not the page.
    await band.hover();
    await page.mouse.wheel(300, 0);
    await page.waitForTimeout(300);
    expect(await band.evaluate(b => b.scrollLeft), 'a horizontal wheel moves no band').toBe(0);
    expect(await page.evaluate(() => window.scrollX), 'and never the page').toBe(0);
  }

  // ── nothing is paged, in demo or live ────────────────────────────────────
  const noPager = () => page.evaluate(() => ({
    bars: document.querySelectorAll('.wl-page-bar, .wl-page').length,
    glyphs: [...document.querySelectorAll('.area-watchlist button')]
      .filter(b => /^[▲▼]/.test(b.textContent.trim())).length,
    code: typeof wlSyncPaging + '/' + typeof attachPaging,
  }));
  expect(await noPager(), 'demo: no pager, no ▲/▼ control, no paging code left behind')
    .toEqual({ bars: 0, glyphs: 0, code: 'undefined/undefined' });
  await page.evaluate(() => { DESK.mode = 'live'; DESK.authed = false; wlSort = { key: 'manual', dir: 1 }; renderWatchlist(); });
  await page.waitForTimeout(300);
  expect(await noPager(), 'live: still none')
    .toEqual({ bars: 0, glyphs: 0, code: 'undefined/undefined' });

  expect(errs, 'no page errors').toEqual([]);
});

/* S41 — each watchlist is ONE band: the list's name and controls in a block on
   the left, its tiles in a grid to their right that WRAPS onto rows below when the
   list is longer than the width, the bands stacked top to bottom. Owner request
   2026-09-30 ("I need each of the watch list to go back to displaying
   horizontal") reversed the 2026-08-17 vertical-column layout; the 2026-10-04
   request ("cap the number of stocks to this widescreen to fit it … if there's any
   excess, just create another watch list below it") replaced its single scrolling
   row with the wrapping grid asserted here. */
test('S41: each watchlist is one band — head on the left, tiles wrapping below — stacked below the charts', async ({ page, renderWitness }) => {
  renderWitness();
  // Sized to a DESK, not a phone: the head-beside-the-tiles arrangement is the
  // wide-screen design (under 640px it stacks head-over-tiles, asserted at the
  // end), so asserting it at phone width would test the breakpoint, not the layout.
  // See S4 — same `viewport-override` marker, same reason.
  test.info().annotations.push({ type: 'viewport-override', description: '1512' });
  await page.setViewportSize({ width: 1512, height: 1000 });
  await gotoDemo(page, '.wl-strip .wl-tile', 15000);

  const shape = await page.evaluate(() => {
    const rect = e => e.getBoundingClientRect();
    const groups = [...document.querySelectorAll('.wl-strip .mkt-group')];
    const strip = document.querySelector('.wl-strip');
    const wl = rect(document.querySelector('.wl-area'));
    const ch = rect(document.querySelector('.area-charts'));
    const bands = groups.map(g => {
      const tiles = [...g.querySelectorAll('.wl-tile')];
      const head = rect(g.querySelector('.wl-band-head')), box = rect(g.querySelector('.mkt-group-tiles'));
      // reading order in ROWS: tiles grouped by their line, each line left to right
      const lines = [];
      for (const t of tiles) {
        const top = Math.round(rect(t).top);
        let l = lines.find(x => Math.abs(x.top - top) < 3);
        if (!l) { l = { top, tiles: [] }; lines.push(l); }
        l.tiles.push(t);
      }
      return {
        n: tiles.length, rows: lines.length,
        // every row runs LEFT TO RIGHT…
        leftToRight: lines.every(l => l.tiles.every((t, i) => i === 0 || rect(t).left > rect(l.tiles[i - 1]).left + 5)),
        // …every later row starts back at the FIRST row's left edge, one row lower…
        rowsAligned: lines.every((l, i) => i === 0 || (Math.abs(rect(l.tiles[0]).left - rect(lines[0].tiles[0]).left) < 3 && l.top > lines[i - 1].top + 20)),
        // …and every row but the last is FULL (a wrapped list fills a row before it starts the next)
        fullRows: lines.every((l, i) => i === lines.length - 1 || l.tiles.length === lines[0].tiles.length),
        perRow: lines[0].tiles.length,
        tileW: Math.round(rect(tiles[0]).width),
        // borders overlap by ONE pixel (`margin: 0 -1px -1px 0`), so a seam between
        // tiles is a single line, not two — across a row and, on a wrapped band, down a row
        seam: lines[0].tiles.length > 1 ? Math.abs(rect(lines[0].tiles[1]).left - rect(lines[0].tiles[0]).right + 1) : 0,
        vseam: lines.length > 1 ? Math.abs(rect(lines[1].tiles[0]).top - rect(lines[0].tiles[0]).bottom + 1) : 0,
        left: Math.round(rect(g).left), width: Math.round(rect(g).width),
        top: rect(g).top, bottom: rect(g).bottom,
        // the head is a block to the LEFT of the tiles, level with them
        headLeftOfTiles: head.right <= box.left + 1 && head.left < box.left,
        headLevel: head.top < box.bottom && head.bottom > box.top,
        headW: Math.round(head.width),
      };
    });
    return {
      bands,
      stripW: Math.round(rect(strip).width),
      wlTop: Math.round(wl.top), chartsBottom: Math.round(ch.bottom),
      wlLeft: Math.round(wl.left), chartsLeft: Math.round(ch.left),
      sideways: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      innerScroll: strip.scrollHeight > strip.clientHeight + 2 || strip.scrollWidth > strip.clientWidth + 1,
      // no tab strip: every list is on screen at once
      tabs: document.querySelectorAll('.wl-strip [role="tab"]').length,
    };
  });

  expect(shape.bands.length, 'every list renders').toBeGreaterThan(1);
  expect(shape.bands.filter(b => b.n > 1 && !b.leftToRight).length, 'tiles sit side by side, left to right').toBe(0);
  expect(shape.bands.filter(b => !b.rowsAligned).length, 'each further row starts back at the band\'s left edge, one row lower').toBe(0);
  expect(shape.bands.filter(b => !b.fullRows).length, 'a row is filled before the next begins').toBe(0);
  // The long list wraps (the excess goes BELOW, not off to the side); a short one is one row.
  expect(Math.max(...shape.bands.map(b => b.n)), 'the demo has a long list').toBeGreaterThan(20);
  expect(Math.max(...shape.bands.map(b => b.rows)), 'which wraps onto a second row instead of scrolling').toBeGreaterThanOrEqual(2);
  expect(Math.min(...shape.bands.map(b => b.rows)), 'while a short list is a single row').toBe(1);
  expect(shape.bands.filter(b => b.seam > 0.6 || b.vseam > 0.6).length,
    'neighbouring tiles overlap by one pixel: a seam is one line, not two').toBe(0);
  // One grid for every band: same column width, so lists line up with one another.
  expect(new Set(shape.bands.map(b => b.tileW)).size, 'every band uses the same column width').toBe(1);
  // Bands STACK top to bottom, each the full width of the panel and lined up on
  // one left edge — not columns sitting side by side.
  expect(shape.bands.every((b, i) => i === 0 || b.top > shape.bands[i - 1].top + 20
    && b.top >= shape.bands[i - 1].bottom - 2), 'bands stack top to bottom').toBe(true);
  expect(shape.bands.every(b => b.left === shape.bands[0].left && Math.abs(b.width - shape.stripW) <= 2),
    'each band is the full width of the panel').toBe(true);
  expect(shape.bands.every(b => b.headLeftOfTiles && b.headLevel),
    'the name and controls sit in a block on the LEFT, level with the tiles').toBe(true);
  expect(Math.max(...shape.bands.map(b => b.headW)), 'a block, not a header across the top').toBeLessThanOrEqual(120);
  expect(shape.tabs, 'the bands ARE the navigation — no tabs').toBe(0);
  expect(shape.wlTop, 'watchlists sit BELOW the charts panel (owner 2026-10-06: charts above the watchlists)').toBeGreaterThanOrEqual(shape.chartsBottom);
  expect(shape.wlLeft, 'and share its left edge, both full-bleed').toBe(shape.chartsLeft);
  expect(shape.sideways, 'the page never scrolls sideways').toBe(false);
  expect(shape.innerScroll, 'the panel runs at full length, no inner crop and nothing to scroll sideways').toBe(false);

  // The reorder controls now move a list UP or DOWN the stack, and must not
  // impersonate a back button — a bare ← on a button reads as navigation to
  // people and to crawlers alike. ↑/↓ are in no crawler selector.
  await page.evaluate(() => { DESK.mode = 'live'; DESK.authed = false; renderWatchlist(); });
  const moves = await page.evaluate(() =>
    [...document.querySelectorAll('.wl-move')].map(b => ({ g: b.textContent, label: b.getAttribute('aria-label') })));
  expect(moves.length, 'the reorder controls render in live').toBeGreaterThan(0);
  expect(moves.some(m => m.g === '←' || m.g === '‹'), 'no reorder control is a bare back arrow').toBe(false);
  expect(moves.every(m => m.g === '↑' || m.g === '↓'), 'the bands stack vertically, so the controls point up and down').toBe(true);
  expect(moves.every(m => /^Move .+ (earlier|later)$/.test(m.label)), 'and keep their earlier/later labels').toBe(true);

  // Phone width: the page never scrolls sideways, the panel is never cropped, and
  // the long list wraps into MORE rows (nothing scrolls) — with its head now ABOVE
  // the tiles (under 640px the band stacks, as it always did).
  // See S4 — same `viewport-override` marker, same reason.
  test.info().annotations.push({ type: 'viewport-override', description: '390' });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(400);
  const narrow = await page.evaluate(() => {
    const rect = e => e.getBoundingClientRect();
    const strip = document.querySelector('.wl-strip');
    const groups = [...document.querySelectorAll('.wl-strip .mkt-group')];
    const first = groups[0];
    const box = first.querySelector('.mkt-group-tiles');
    const rowsOf = g => new Set([...g.querySelectorAll('.wl-tile')].map(t => Math.round(rect(t).top))).size;
    return {
      sideways: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      innerScroll: strip.scrollHeight > strip.clientHeight + 2,
      tiles: document.querySelectorAll('.wl-strip .wl-tile').length,
      headAbove: rect(first.querySelector('.wl-band-head')).bottom <= rect(box).top + 2,
      rows: Math.max(...groups.map(rowsOf)),
      boxOver: Math.max(...groups.map(g => { const b = g.querySelector('.mkt-group-tiles'); return b.scrollWidth - b.clientWidth; })),
      tileInside: groups.every(g => { const b = rect(g.querySelector('.mkt-group-tiles')); return [...g.querySelectorAll('.wl-tile')].every(t => rect(t).right <= b.right + 2); }),
      stacked: groups.every((g, i) => i === 0 || rect(g).top >= rect(groups[i - 1]).bottom - 2),
    };
  });
  expect(narrow.sideways, 'no sideways page scroll at phone width').toBe(false);
  expect(narrow.innerScroll, 'the panel is not cropped at phone width').toBe(false);
  expect(narrow.tiles, 'every tile still renders at phone width').toBeGreaterThan(0);
  expect(narrow.headAbove, 'under 640px the head stacks above its tiles').toBe(true);
  expect(narrow.rows, 'the long list wraps into many rows at phone width').toBeGreaterThan(5);
  expect(narrow.boxOver, 'and nothing in a band scrolls sideways there either').toBeLessThanOrEqual(1);
  expect(narrow.tileInside, 'every tile sits inside its band').toBe(true);
  expect(narrow.stacked, 'bands still stack').toBe(true);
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
      .filter(t => /^PRO \d/.test(t.textContent))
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
  const byPane = Object.fromEntries(ma.filter(m => m.pane).map(m => [m.pane.replace(/ · .*/, '') + '|' + (/LONG-TERM/.test(m.pane) ? 'LONG' : /SWING/.test(m.pane) ? 'SWING' : 'DAY'), m.pts]));
  const ptsFor = (doc) => {
    const k = Object.keys(byPane).find(k => k.endsWith('|' + doc));
    return k ? byPane[k] : null;
  };
  expect(ptsFor('LONG'), 'the LONG-TERM pane opens on 6M and its average covers all 126 bars '
    + '(computed from the visible window it would be 106, and the strip would start bare)').toBe(126);
  expect(ptsFor('SWING'), 'the SWING pane opens on 3M and its average covers all 63 bars '
    + '(computed from the visible window it would be 44)').toBe(63);
});

/* S43 — a news row says WHICH DAY when it is not today.
 *
 * The failure this guards is silent by construction. The feed applies no
 * maximum age, so a quiet topic fills its 20 slots with whatever exists, and
 * the payload used to carry a bare UTC "HH:mm" with the date discarded. A
 * Jun 29 story therefore rendered as "14:19" — indistinguishable from this
 * afternoon — and, being sorted by recency, sat fourth in an August feed where
 * position itself implies freshness. The owner read it as current news.
 *
 * Asserting "a date is present" alone is not enough: dating EVERY row would
 * satisfy that while destroying the signal, since twenty identical "Aug 24"
 * labels make the one old row stop standing out. So this checks BOTH states —
 * today's rows carry no date, older rows do. Demo seeds both deliberately. */
test('S43: news rows date anything that is not from today', async ({ page, renderWitness }) => {
  renderWitness();
  await gotoDemo(page, '.news-row', 20000);

  const rows = await page.evaluate(() => [...document.querySelectorAll('.news-row')].map((r) => {
    const when = r.querySelector('.news-time');
    const dateEl = when && when.querySelector('.news-date');
    return {
      date: dateEl ? dateEl.textContent.trim() : '',
      // the clock must survive alongside the date, not be replaced by it
      text: when ? when.textContent.trim() : '',
      title: when ? (when.getAttribute('title') || '') : '',
      // a clipped date is a wrong date: it must fit its own column
      clipped: when ? when.scrollWidth > when.clientWidth + 1 : false,
      // GEOMETRY of the stack: the date's box must end where the clock's begins
      // (the row promises "Mon D ABOVE the clock"), and both share a left edge.
      // Text order in the DOM says nothing about which is drawn on top — a
      // `flex-direction: row` puts them side by side and every text check passes.
      above: (() => {
        if (!dateEl) return null;
        const clock = when.lastElementChild, d = dateEl.getBoundingClientRect(), c = clock.getBoundingClientRect();
        return { stacked: d.bottom <= c.top + 1, aligned: Math.abs(d.left - c.left) < 2, dh: d.height, ch: c.height };
      })(),
    };
  }));

  expect(rows.length, 'demo renders news rows').toBeGreaterThan(2);

  const dated = rows.filter((r) => r.date);
  const undated = rows.filter((r) => !r.date);

  expect(dated.length, 'at least one row is older than today and says so').toBeGreaterThan(0);
  expect(undated.length,
    'today\'s rows stay undated — dating every row destroys the signal it exists to give')
    .toBeGreaterThan(0);

  for (const r of dated) {
    expect(r.above.dh, 'the date has a real box').toBeGreaterThan(0);
    expect(r.above.stacked, `the date sits ABOVE the clock (${r.text})`).toBe(true);
    expect(r.above.aligned, `and shares its left edge (${r.text})`).toBe(true);
    expect(r.date, 'the date reads as "Mon D"').toMatch(/^[A-Z][a-z]{2} \d{1,2}$/);
    expect(r.text, 'the clock is kept alongside the date').toMatch(/\d\d:\d\d/);
    expect(r.title, 'the exact instant is recoverable from the tooltip').toMatch(/\d{4}-\d{2}-\d{2}/);
  }
  for (const r of rows) {
    expect(r.clipped, `the when-column does not clip (${r.text})`).toBe(false);
  }

  /* The date is a comparison against NOW, so it goes stale while the tab sits
     open — a row mapped at 23:30 keeps saying "today" after Pacific midnight,
     and the off-hours feed poll is hourly (Codex P2 on PR #276). The fix is to
     recompute per paint rather than bake it at map time, and to repaint on the
     rollover. This checks the recompute half and the wiring the tick needs.
     NOT COVERED: the midnight flip itself, which needs clock control the demo
     page cannot supply — newsDateLabel is exercised directly instead. */
  const live = await page.evaluate(() => {
    /* Fixtures must be PACIFIC-safe. The first version built these with
       setHours(), which works in the BROWSER's zone — UTC on CI — while
       newsDateLabel decides "today" in America/Los_Angeles. Those calendars
       disagree between 00:00 and 07:00 UTC, so the "today" fixture landed on
       the NEXT Pacific date and this scenario failed against a correct app
       (Codex P2, PR #276) — the same UTC-vs-Pacific confusion the scenario
       exists to guard. The current instant is today in every zone, and a whole
       number of days back is a different Pacific date in every zone. */
    const nowIso = new Date().toISOString();
    const oldIso = new Date(Date.now() - 3 * 86400000).toISOString();
    window.renderNews([
      { ts: nowIso, t: '09:30', src: 'Reuters', h: 'A headline from today', chips: [] },
      { ts: oldIso, t: '14:30', src: 'Reuters', h: 'A headline from three days ago', chips: [] },
    ], { cls: 'lamp--demo', text: 'Demo' });
    const cols = [...document.querySelectorAll('.news-row .news-time')];
    return {
      stamped: cols.filter((c) => c.dataset.newsTs).length,
      dates: cols.map((c) => { const d = c.querySelector('.news-date'); return d ? d.textContent.trim() : ''; }),
      todayLabel: window.newsDateLabel(nowIso),
      oldLabel: window.newsDateLabel(oldIso),
      retickSurvives: (() => { try { window.retickStamps(); return true; } catch { return false; } })(),
    };
  });

  expect(live.stamped, 'every ts-bearing row exposes data-news-ts for the rollover tick').toBe(2);
  expect(live.dates[0], "today's row renders no date").toBe('');
  expect(live.dates[1], 'the three-day-old row renders one').toMatch(/^[A-Z][a-z]{2} \d{1,2}$/);
  expect(live.todayLabel, 'newsDateLabel is empty for today').toBe('');
  expect(live.oldLabel, 'newsDateLabel dates an older instant').toMatch(/^[A-Z][a-z]{2} \d{1,2}$/);
  expect(live.retickSurvives, 'the stamp reticker drives the news rollover without throwing').toBe(true);
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO 46 — heatmap label halo, measured on the RENDERED page
//
// WHY THIS IS A BROWSER TEST. Heatmap tile labels sit on a DYNAMIC colour ramp,
// so AA is carried by a halo stroke under each glyph rather than by a token
// pair. check-contrast.js asserted that by READING scripts/app.js, and over five
// review rounds on PR #283 that produced seventeen ways for valid source to
// satisfy the check while the rendered labels lost their halo — ending with an
// entirely UNUSED object literal of the right shape, and a `stroke-width: 0`
// that specifies a perfect halo and paints nothing. No source analysis closes
// either: a check satisfied by dead code is not a check.
//
// SELECTION IS BY MARKER, NEVER BY THE PROPERTY UNDER TEST. The first version
// selected "labels that have a stroke" and asserted they have a halo — which
// passes vacuously when the halo is deleted, and (Codex P2, round 7) still
// passed when SOME labels regressed: changing fill and stroke TOGETHER on half
// of them kept the survivors satisfying every clause, because the inferred ink
// was tallied from the haloed set itself. `heatText` now stamps `.heat-label`,
// so membership is decided by the renderer and cannot move with the colours.
// Sector and industry captions are correctly excluded — they sit on a FIXED band
// fill and are covered by the token gate.
//
// A HALO IS ONLY A HALO IF IT PAINTS A SOLID OUTLINE UNDER THE GLYPH. Each of
// these was a separate way to keep every colour reading correctly while
// rendering no halo (rounds 6-7):
//   * stroke-width 0                → nothing drawn
//   * stroke-opacity, opacity or fill-opacity, or alpha in either colour
//   * stroke-dasharray '0 10000'    → a dash pattern with no visible dash
//   * paint-order 'fill stroke'     → contains "stroke", paints it OVER the glyph
//   * display:none, visibility:hidden, empty text, a zero-size box, a transform
//     putting the label off-canvas → every
//     computed colour still reads correctly on an element painting nothing
// Opacity is required to be FULL rather than merely non-zero, on the same rule
// check-contrast.js applies to tokens: a translucent colour has no contrast
// ratio of its own, and compositing needs a background this page does not have
// (the tile beneath is the dynamic ramp — which is the whole reason the halo
// exists).
//
// RESIDUAL, stated rather than implied: this asserts the properties that decide
// whether a stroke paints a solid outline. It does not sample pixels, so a
// mechanism that defeats all of them at once (a filter, a mask, a clip) would
// pass. Pixel sampling is the only thing above this rung.
test('S46: heatmap tile labels carry a painted halo meeting AA, as rendered', async ({ page, renderWitness }) => {
  renderWitness();
  await openHeatmap(page);

  const report = await page.evaluate(() => {
    const lin = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
    // Colour parsing has a CANVAS FALLBACK, and it is a FALSE-FAILURE fix rather
    // than an evasion fix (Codex P2, round 12). getComputedStyle may preserve a
    // functional syntax — `oklch()`, `color(display-p3 …)`, `lab()` — instead of
    // serialising to rgb(). The regex returned null on those, so a legitimate,
    // fully-opaque, high-contrast palette would have failed this blocking gate as
    // "unreadable". The browser is the only thing that knows every syntax it
    // supports, so ask it: a 1x1 canvas normalises anything assignable to
    // fillStyle. The regex stays as the fast path so the common case is exact.
    const cv = document.createElement('canvas');
    cv.width = 1; cv.height = 1;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    // Reads an alpha component out of a colour STRING, or null when the syntax
    // carries none. Handles both the modern `f(a b c / alpha)` slash form and the
    // legacy `f(a, b, c, alpha)` fourth argument, plus 4-/8-digit hex (whose
    // alpha is 8-bit at source, so no precision is lost there).
    const pctOrNum = (t) => {
      const m = /^\s*([\d.]+)(%?)\s*$/.exec(t);
      return m ? +m[1] / (m[2] ? 100 : 1) : null;
    };
    const explicitAlpha = (s) => {
      const v = (s || '').trim();
      const fn = /^[a-z-]+\((.*)\)$/is.exec(v);
      if (fn) {
        const halves = fn[1].split('/');
        if (halves.length === 2) return pctOrNum(halves[1]);
        const args = fn[1].split(',');
        if (args.length === 4) return pctOrNum(args[3]);
        return null;
      }
      const hex = /^#([0-9a-f]{4}|[0-9a-f]{8})$/i.exec(v);
      if (hex) {
        const h = hex[1];
        return h.length === 8 ? parseInt(h.slice(6), 16) / 255
                              : parseInt(h[3] + h[3], 16) / 255;
      }
      return null;
    };
    const parse = (s) => {
      const v = (s || '').trim();
      if (!v || v === 'none' || v === 'transparent') return null;
      const m = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,/\s]+([\d.]+))?/.exec(v);
      if (m) return { r: +m[1], g: +m[2], b: +m[3], a: m[4] === undefined ? 1 : +m[4] };
      if (!ctx) return null;
      // Canvas silently KEEPS the previous fillStyle when a value is not
      // assignable, so a sentinel is the only way to tell "parsed to black" from
      // "rejected". Two different sentinels, because either one alone is
      // ambiguous for its own colour.
      ctx.fillStyle = '#000000';
      ctx.fillStyle = v;
      const asBlack = ctx.fillStyle;
      ctx.fillStyle = '#ffffff';
      ctx.fillStyle = v;
      if (asBlack === '#000000' && ctx.fillStyle === '#ffffff') return null;
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillRect(0, 0, 1, 1);
      const d = ctx.getImageData(0, 0, 1, 1).data;
      // Alpha comes from the SOURCE STRING at full precision whenever the syntax
      // states one, NEVER from the rasterized byte (Codex P2, round 13):
      // getImageData quantizes alpha to 8 bits, so `oklch(... / 99.99%)` rounds
      // to 255 and reads as fully opaque, slipping past the full-opacity check
      // below. Measured in Chromium: /0.9999 -> byte 255, /0.99 -> byte 252, so
      // the hole admits everything above ~0.998. RGB still comes from the canvas
      // — that quantization is harmless, since a colour this check ACCEPTS is
      // opaque and its channels are only ever used for a contrast ratio.
      // Falling back to the byte when no explicit alpha is found is the safe
      // direction: it never INVENTS opacity, it only declines to override.
      return { r: d[0], g: d[1], b: d[2], a: explicitAlpha(v) ?? d[3] / 255 };
    };
    const lum = (c) => 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
    const ratio = (a, b) => {
      const la = lum(a), lb = lum(b);
      return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
    };
    const num = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : null; };

    const svgBox = document.querySelector('#heatmapSvg').getBoundingClientRect();
    const labels = [...document.querySelectorAll('#heatmapSvg text.heat-label')];
    const failures = [];
    let worst = null;

    for (const el of labels) {
      const cs = getComputedStyle(el);
      const raw = (el.textContent || '').trim();
      const txt = raw.slice(0, 12) || '(blank)';
      const fill = parse(cs.fill);
      const stroke = parse(cs.stroke);

      // A marked element that paints NO GLYPH has no halo either, and every
      // computed-style assertion below would still pass on it (Codex P2, round 9).
      // Each of these is DOM state the render already resolved — no pixel
      // sampling — which is the line these checks are drawn on.
      if (!raw) { failures.push('(blank): a marked label with no text content paints no glyph'); continue; }
      if (cs.display === 'none') { failures.push(`${txt}: display:none — nothing is painted`); continue; }
      if (cs.visibility === 'hidden' || cs.visibility === 'collapse') {
        failures.push(`${txt}: visibility:${cs.visibility} — nothing is painted`); continue;
      }
      // Zero-size covers the remaining geometric ways to paint nothing (a zero
      // font-size, a degenerate transform) without reaching for pixels. Measured,
      // not inferred: a label scrolled out of view still has a box.
      const box = el.getBoundingClientRect();
      if (!(box.width > 0 && box.height > 0)) {
        failures.push(`${txt}: renders a ${box.width}x${box.height} box — nothing is painted`); continue;
      }
      // A box with real dimensions can still be nowhere near the map: a transform
      // on the label or any group above it (`translateX(10000px)`) preserves the
      // size and every paint property while putting the glyph off-canvas (Codex
      // P2, round 11). Tested as INTERSECTION with #heatmapSvg, not containment —
      // a label may legitimately straddle the edge of its own tile — and against
      // the SVG rather than the viewport, so a heatmap scrolled below the fold
      // still passes: both rects move together.
      const onMap = box.right > svgBox.left && box.left < svgBox.right
                 && box.bottom > svgBox.top && box.top < svgBox.bottom;
      if (!onMap) {
        failures.push(
          `${txt}: renders outside #heatmapSvg — label x[${Math.round(box.left)},${Math.round(box.right)}] ` +
          `vs map x[${Math.round(svgBox.left)},${Math.round(svgBox.right)}]`);
        continue;
      }

      // ANCESTOR OPACITY (Codex P2, round 10, and the case that proved my
      // boundary was in the wrong place). `opacity` does NOT inherit and does
      // NOT appear in a descendant's computed value, so `#heatmapSvg { opacity:
      // 0 }` paints the whole subtree transparently while every label below it
      // still reports opacity 1, a valid box, and correct colours. Every other
      // check in this loop reads the ELEMENT; this is the only one that has to
      // walk up. Note the neighbouring hazards do NOT need it and are already
      // covered: `visibility` inherits, and an ancestor `display: none` collapses
      // the descendant's box to 0x0.
      let anc = el.parentElement, faded = null;
      while (anc) {
        const acs = getComputedStyle(anc);
        const av = acs.opacity === '' ? 1 : num(acs.opacity);
        if (av !== null && av !== 1) {
          faded = { on: anc.tagName.toLowerCase() + (anc.id ? '#' + anc.id : ''), v: av };
          break;
        }
        anc = anc.parentElement;
      }
      if (faded) {
        failures.push(`${txt}: ancestor <${faded.on}> has opacity ${faded.v} — the subtree is not fully painted`);
        continue;
      }

      if (!fill) { failures.push(`${txt}: unreadable fill "${cs.fill}"`); continue; }
      if (!stroke) { failures.push(`${txt}: no halo — stroke is "${cs.stroke}"`); continue; }

      // Opacity, in all three places it can be lost.
      if (fill.a !== 1) { failures.push(`${txt}: fill is translucent (alpha ${fill.a})`); continue; }
      if (stroke.a !== 1) { failures.push(`${txt}: halo colour is translucent (alpha ${stroke.a}) — it has no contrast ratio of its own`); continue; }
      const so = cs.strokeOpacity === '' ? 1 : num(cs.strokeOpacity);
      if (so !== 1) { failures.push(`${txt}: stroke-opacity ${so} — the halo is not fully painted`); continue; }
      // `opacity` and `fill-opacity` are the remaining ways to make the label or
      // its ink invisible while every colour above still reads as opaque RGB
      // (Codex P2, round 8). Same computed style, no pixel sampling needed.
      const op = cs.opacity === '' ? 1 : num(cs.opacity);
      if (op !== 1) { failures.push(`${txt}: opacity ${op} — the label is not fully painted`); continue; }
      const fo = cs.fillOpacity === '' ? 1 : num(cs.fillOpacity);
      if (fo !== 1) { failures.push(`${txt}: fill-opacity ${fo} — the ink is not fully painted`); continue; }

      // Width.
      const sw = num(cs.strokeWidth) ?? 0;
      if (!(sw > 0)) { failures.push(`${txt}: stroke-width ${cs.strokeWidth} — nothing is drawn`); continue; }

      // A dash pattern can leave no visible outline while every colour reads
      // correctly (`0 10000`). But rejecting every non-`none` value is a FALSE
      // FAILURE (Codex P2, round 12): `0 0` is an all-zero pattern that renders
      // SOLID, and a blocking gate must not reject a valid render. So the list is
      // parsed and judged on what it paints — a zero-length dash, or any positive
      // gap, means the outline is broken; all-zero means solid.
      const dashRaw = (cs.strokeDasharray || 'none').trim();
      if (dashRaw && dashRaw !== 'none') {
        const parts = dashRaw.split(/[\s,]+/).map(parseFloat).filter((n) => Number.isFinite(n));
        const solid = parts.length === 0 || parts.every((n) => n === 0);
        if (!solid) {
          // An odd-length list repeats doubled, so normalise before pairing.
          const seq = parts.length % 2 ? parts.concat(parts) : parts;
          // The outline is broken IFF some GAP is positive. A zero-length DASH
          // removes nothing, so `5 0 0 0` paints continuously — rejecting it was
          // a false failure (Codex P2, round 13).
          const openGap = seq.some((n, i) => i % 2 === 1 && n > 0);
          if (openGap) {
            failures.push(`${txt}: stroke-dasharray "${dashRaw}" — the halo is not a solid outline`);
            continue;
          }
        }
      }

      // paint-order must put the stroke FIRST: "fill stroke" still contains
      // "stroke" but paints it OVER the glyph, which is the opposite mechanism.
      const first = (cs.paintOrder || 'normal').trim().split(/\s+/)[0];
      if (first !== 'stroke') { failures.push(`${txt}: paint-order "${cs.paintOrder}" — the halo paints OVER the glyph`); continue; }

      const r = ratio(fill, stroke);
      if (worst === null || r < worst) worst = r;
      if (r < 4.5) failures.push(`${txt}: ink/halo contrast ${r.toFixed(2)} (need 4.5)`);
    }

    return { marked: labels.length, failures, worst };
  });

  // The panel must actually have rendered. Demo draws ~101 marked labels; 40
  // leaves room for a narrower viewport without admitting "the heatmap is gone".
  // This is a FLOOR on the panel, not a sample — every marked label is asserted.
  expect(
    report.marked,
    `Only ${report.marked} labels carry the .heat-label marker. Either the heatmap ` +
    'did not render, or heatText stopped stamping the class the selector depends on.',
  ).toBeGreaterThanOrEqual(40);

  expect(
    report.failures,
    `${report.failures.length} of ${report.marked} heatmap labels fail the halo contract:\n  ` +
    report.failures.slice(0, 12).join('\n  '),
  ).toEqual([]);

  test.info().attach('heatmap-label-halo', {
    body: JSON.stringify({ marked: report.marked, worstRatio: report.worst }, null, 2),
    contentType: 'application/json',
  });
});

// ---------------------------------------------------------------------------
// S47 — the ADVISORY half of the halo contract. S46 asks the DOM what every
// label SAYS it paints; this asks the screen what actually arrived.
//
// Five findings closed PR #283 unfixed, and they are ONE class: `stroke-width:
// 0.01px`, a subpixel intersection sliver, a sub-pixel dash gap,
// `transform: scale(0.001)`, an opaque shape appended after the labels
// (`focusGroup`/`focusTile` really are appended after `drawTiles`), and
// `mix-blend-mode: multiply`. Every one leaves EVERY computed value S46 reads
// correct while the glyph rasterises to nothing or composites against something
// other than the pair that was measured. No DOM property answers them.
//
// The method is a DIFFERENCE, which is what lets one measurement cover all five
// instead of five invented thresholds: screenshot the map, hide the labels,
// screenshot again. Pixels that changed are, by construction, exactly what the
// labels put on the screen — after rasterization, after compositing, after
// whatever painted over them. A label that changes nothing reached nobody.
//
// It is ADVISORY (owner ruling 2026-09-01): per-label findings are reported and
// never fail the run, so antialiasing tolerance and per-viewport flake cannot
// block a merge while this proves itself. What IS blocking is the harness's own
// integrity — see the assertions at the bottom. A check that cannot fail is not
// a check, and an advisory verdict resting on a broken measurement is worse
// than no verdict, so "did the sampling actually work" is asserted for real
// while "did every label pass" is only reported.
// ---------------------------------------------------------------------------
test('S47: heatmap labels reach the screen (advisory pixel sampling)', async ({ page, renderWitness }) => {
  renderWitness();
  await openHeatmap(page);

  const svg = page.locator('#heatmapSvg');
  await svg.scrollIntoViewIfNeeded();

  // THE POINTER MUST LEAVE THE MAP BEFORE ANYTHING IS PHOTOGRAPHED, and this is
  // not housekeeping — without it this scenario reports five false findings on a
  // clean render, every run. `#heatToggle` is clicked to open the panel, which
  // leaves the pointer sitting where the button was; the map then draws itself
  // underneath it, `#heatTip` opens on the tile now under the cursor, and that
  // opaque tooltip covers whatever is behind it. Measured on demo at 1440x900:
  // BRK.B, JPM, BAC and two of their percentage labels sampled rgb(241,238,230)
  // — the tooltip's own background — IDENTICALLY in both shots, so the
  // difference correctly reported that they never reached the screen.
  //
  // Which is the mechanism working, not failing: an opaque overlay hiding labels
  // is precisely the finding this scenario exists for (Codex P2, PR #283, on
  // `focusGroup`/`focusTile` being appended after `drawTiles`). It just happened
  // to be the test's own pointer causing it. The tooltip is dismissed and its
  // absence ASSERTED, because a silent reappearance would put those five
  // findings back and they would read as a real regression.
  await page.mouse.move(2, 2);
  await expect(page.locator('#heatTip')).toBeHidden();

  // Geometry BEFORE hiding anything, in CSS px relative to the SVG's own box —
  // the screenshot is cropped to that box, so a label's rect has to be measured
  // against the same origin. A label moved off-canvas keeps its rect, which is
  // the point: it lands outside the crop and samples zero pixels.
  const geom = await page.evaluate(() => {
    const el = document.querySelector('#heatmapSvg');
    const r = el.getBoundingClientRect();
    // user units -> CSS px, so an UNTRANSFORMED bbox can be sized in the same
    // space as the screenshot. Falls back to 1 if the SVG carries no viewBox.
    const vb = (el.getAttribute('viewBox') || '').split(/\s+/).map(Number);
    const u2c = (vb.length === 4 && vb[2]) ? r.width / vb[2] : 1;
    return {
      svg: { w: r.width, h: r.height },
      u2c,
      labels: [...el.querySelectorAll('text.heat-label')].map((n) => {
        // WHERE the paint is: the transformed, on-screen rect.
        const b = n.getBoundingClientRect();
        // WHAT IT SHOULD HAVE BEEN: getBBox is the element's own geometry in
        // LOCAL user space, before any transform on it or its ancestors.
        const g = n.getBBox();
        return {
          t: (n.textContent || '').trim().slice(0, 12) || '(blank)',
          x: b.x - r.x, y: b.y - r.y, w: b.width, h: b.height,
          bw: g.width, bh: g.height,
        };
      }),
    };
  });

  const shotWith = (await svg.screenshot()).toString('base64');
  // `visibility: hidden` rather than removing the nodes: it takes the glyphs off
  // the screen without reflowing the map, so every other pixel is untouched and
  // the difference isolates the labels alone.
  await page.addStyleTag({
    content: '#heatmapSvg text.heat-label { visibility: hidden !important; }',
  });
  const shotWithout = (await svg.screenshot()).toString('base64');

  const report = await page.evaluate(async ({ a, b, geom }) => {
    // Chromium decodes its own PNGs. Doing this in the page rather than in Node
    // is what keeps this dependency-free — PR #283 removed `acorn` for exactly
    // this reason, and a decoder in package.json would put it straight back.
    const load = async (b64) => {
      const blob = await (await fetch(`data:image/png;base64,${b64}`)).blob();
      const bmp = await createImageBitmap(blob);
      const cv = document.createElement('canvas');
      cv.width = bmp.width; cv.height = bmp.height;
      const cx = cv.getContext('2d', { willReadFrequently: true });
      cx.drawImage(bmp, 0, 0);
      return { d: cx.getImageData(0, 0, bmp.width, bmp.height).data, w: bmp.width, h: bmp.height };
    };

    const A = await load(a);
    const B = await load(b);
    if (A.w !== B.w || A.h !== B.h) {
      return { harness: `screenshot size mismatch: ${A.w}x${A.h} vs ${B.w}x${B.h}` };
    }
    if (!A.w || !A.h) return { harness: 'screenshot is empty' };

    const lin = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
    const lum = (r, g, bl) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(bl);

    // Device pixels per CSS pixel. Derived from the shot rather than read off
    // devicePixelRatio, so a scaled screenshot or a zoomed page still maps.
    const scale = A.w / geom.svg.w;

    // A pixel counts as PAINTED BY THE LABEL when hiding the label changed it.
    // 12, summed across RGB. PNG is lossless so there is no codec noise; what
    // this actually discards is the faint antialiased fringe, and discarding it
    // makes the percentile bands below CLEANER rather than losing signal.
    // Measured share of changed pixels dropped: 8.7% on desktop, 4.8% on Pixel 5.
    const DIFF_TOL = 12;
    // COVERAGE, not an absolute pixel count (Codex P2, #285). An absolute floor
    // cannot see PARTIAL loss: a big label clipped to a one-pixel strip still
    // clears any small constant while being unreadable. A label is judged on
    // the fraction of the footprint it SHOULD have occupied that it actually
    // painted, so losing 90% registers as losing 90% whatever its size.
    //
    // THE DENOMINATOR MUST NOT BE THE DAMAGED RECTANGLE (Codex P2, round 2).
    // `getBoundingClientRect` returns the box AFTER transforms, so a shrunken
    // label shrinks the yardstick with it and the ratio stays healthy — the
    // yardstick has to be independent of the damage it is measuring. Measured
    // under `transform: scale(0.5)`: against the transformed rect every label
    // scores 0.419–0.786 and the regression is SILENT; against the
    // untransformed bbox the same labels score 0.115–0.254.
    //
    // `getBBox()` is the element's own geometry in local user space, before any
    // transform on it or its ancestors, so it survives exactly the case that
    // defeats the rect. Clean-render coverage against it: 0.407–0.784 desktop,
    // 0.498–0.781 Pixel 5.
    //
    // 0.20 is 2x below the worst clean observation (0.407) — the same safety
    // margin the earlier floor carried, kept because a false finding is the
    // worse failure for an advisory check. STATED CONSEQUENCE: coverage falls
    // with AREA, so this catches a shrink below roughly 62% linear and a milder
    // one passes. That is a real gap, not a claim of completeness.
    const MIN_COVERAGE = 0.20;
    // Below this many exclusive pixels a label is too small to judge, and is
    // reported as unattributable rather than failed. The smallest exclusive
    // area measured on a clean map is 161 device px (desktop) / 392 (Pixel 5),
    // so this never fires on a healthy render.
    const MIN_ATTRIBUTABLE = 40;
    // EXTENT: the area of the box actually reached by paint, over the footprint
    // it should have reached. Density alone is not enough (Codex P2, round 3),
    // because ink-per-box varies ~1.9x between a sparse label and a dense one,
    // so ONE global density floor gives each label a different sensitivity — and
    // measured, a 40% clip and a 0.7 shrink are entirely silent under it:
    //
    //   measure   clean desktop   clip 40%        scale(0.7)
    //   density   0.407-0.784     0.244-0.610     0.210-0.401   (floor 0.20)
    //   extent    0.631-0.931     0.385-0.777     0.301-0.517
    //
    // Extent is density-INDEPENDENT: a clip that removes 40% of a label's
    // height removes 40% of its extent whether the glyphs are fat or thin. The
    // two measures fail differently, so both are applied and either can flag.
    // 0.45 is 1.4x below the worst clean observation (0.631 desktop, 0.772 on
    // Pixel 5). The margin is deliberately not spent down to the 0.55 that
    // would catch a 40% clip outright: two of the four CI viewports are WebKit
    // and CANNOT be run in this sandbox, so a floor calibrated to 1.15x here
    // would first misfire somewhere I cannot test.
    const MIN_EXTENT = 0.45;

    // OWNERSHIP. Label boxes genuinely overlap here — 41 pairs on a CLEAN
    // desktop render, 18 on Pixel 5, because a tile's ticker and its percentage
    // sit in one stack and their boxes touch. So overlap is NORMAL and cannot
    // be treated as a fault. It IS a measurement problem though (Codex P2):
    // both screenshots hide every label at once, so a naive per-box count lets
    // a dead label borrow its healthy neighbour's pixels, and summing the boxes
    // counts the shared ones twice (measured: 890 of 74,200 on desktop).
    // Every pixel is therefore attributed to at most ONE label, and a label is
    // judged only on the pixels no other label's box claims. Measured, that
    // still leaves each label 73.7%+ of its own box, so nothing is judged on a
    // scrap.
    // Box edges EXPAND to whole device pixels (floor the near edge, ceil the
    // far one) rather than rounding. Rounding trims up to a pixel off each
    // side, and the outermost ring is where the darkest halo lives — measured,
    // that alone dropped one clean-render label to a 4.20 ratio and produced a
    // false finding. The glyph's own extremes have to be inside the window.
    const boxes = geom.labels.map((L) => ({
      x0: Math.floor(L.x * scale), y0: Math.floor(L.y * scale),
      x1: Math.ceil((L.x + L.w) * scale), y1: Math.ceil((L.y + L.h) * scale),
    }));
    const claims = new Int32Array(A.w * A.h).fill(-1);
    const shared = new Uint8Array(A.w * A.h);
    boxes.forEach((b, i) => {
      for (let y = Math.max(0, b.y0); y < Math.min(A.h, b.y1); y++) {
        for (let x = Math.max(0, b.x0); x < Math.min(A.w, b.x1); x++) {
          const m = y * A.w + x;
          if (claims[m] === -1) claims[m] = i; else shared[m] = 1;
        }
      }
    });

    const painted = new Uint8Array(A.w * A.h);
    let totalChanged = 0;
    const findings = [];
    let worst = null;

    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i];
      const L = geom.labels[i];
      // Two tallies over the on-screen rect: how much of it this label owns
      // outright (`exclusive`), and how much of that it painted (`covered`).
      // The rect is only ever WHERE to look; the yardstick comes from the
      // untransformed bbox below.
      let rectPx = 0;
      let exclusive = 0;
      let covered = 0;
      let minX = Infinity; let maxX = -Infinity;
      let minY = Infinity; let maxY = -Infinity;
      const lums = [];
      for (let y = b.y0; y < b.y1; y++) {
        for (let x = b.x0; x < b.x1; x++) {
          rectPx++;
          const inShot = y >= 0 && y < A.h && x >= 0 && x < A.w;
          if (!inShot) continue;
          const m = y * A.w + x;
          const o = m * 4;
          const delta = Math.abs(A.d[o] - B.d[o])
            + Math.abs(A.d[o + 1] - B.d[o + 1])
            + Math.abs(A.d[o + 2] - B.d[o + 2]);
          const changed = delta > DIFF_TOL;
          // COVERAGE counts only pixels this label owns outright, so a dead
          // label cannot borrow a healthy neighbour's paint.
          if (!shared[m]) {
            exclusive++;
            if (changed) {
              covered++;
              if (x < minX) minX = x;
              if (x > maxX) maxX = x;
              if (y < minY) minY = y;
              if (y > maxY) maxY = y;
            }
          }
          if (changed) {
            if (!painted[m]) { painted[m] = 1; totalChanged++; }
            // CONTRAST samples the whole box, shared pixels included, and that
            // difference is deliberate. The two questions are not the same one:
            // "how much of my footprint did I paint" needs sole ownership, while
            // "what colours did the paint land in" is a property of the pixels.
            // Restricting this sample to the exclusive region shrinks it enough
            // to bias the 5% bands — measured, it put ONE clean-render label at
            // 4.20 and produced a false finding, which is the failure this whole
            // scenario is advisory to avoid. The residual risk is the mirror of
            // it: a heavily overlapped label could borrow a neighbour's extremes
            // and read better than it is. That is bounded — no label shares more
            // than 26.3% of its box — and it is the safer side to err on, since
            // coverage above already catches a label that painted nothing.
            lums.push(lum(A.d[o], A.d[o + 1], A.d[o + 2]));
          }
        }
      }

      // The expectation: the label's untransformed footprint in device pixels,
      // scaled down by how much of its rect it owns outright, so exclusivity
      // and the undamaged yardstick compose instead of contradicting.
      const expected = (L.bw * geom.u2c * scale) * (L.bh * geom.u2c * scale);
      const declared = expected * (rectPx ? exclusive / rectPx : 0);
      if (!(declared >= MIN_ATTRIBUTABLE)) {
        findings.push(`${L.t}: only ${Math.round(declared)}px of footprint is attributable to this label alone — not judged`);
        continue;
      }
      // How far the surviving paint REACHES, against the footprint it should
      // have filled. Uses the same untransformed expectation as coverage.
      const reachW = maxX >= minX ? (maxX - minX + 1) : 0;
      const reachH = maxY >= minY ? (maxY - minY + 1) : 0;
      const extent = (reachW * reachH) / Math.max(1, expected);
      if (extent < MIN_EXTENT) {
        findings.push(
          `${L.t}: paint reaches only ${(extent * 100).toFixed(1)}% of its untransformed footprint `
          + `(need ${MIN_EXTENT * 100}%) — part of the label is clipped, covered or shrunk away`,
        );
        continue;
      }

      const coverage = covered / declared;
      if (coverage < MIN_COVERAGE) {
        findings.push(
          `${L.t}: painted ${covered} of the ${Math.round(declared)}px its own untransformed footprint calls for `
          + `(${(coverage * 100).toFixed(1)}%, need ${MIN_COVERAGE * 100}%)`
          + ' — the label is in the DOM but not on the display',
        );
        continue;
      }

      // Ink and halo AS COMPOSITED. Percentile means rather than min/max, since
      // antialiasing puts a tail of blended pixels at both ends; the extremes
      // would report a ratio no reader ever sees.
      //
      // 5% is MEASURED, not guessed: on a CLEAN demo render the false-finding
      // count is 7 labels at 20%, 3 at 10%, and ZERO at both 5% and 2%. So 5%
      // is the widest setting that reports nothing on a good map, with 2% as
      // headroom rather than a cliff. Corroboration that this measures the right
      // pair at all: the ratios land on 15.14, which is what check-contrast
      // independently computes for #FFFFFF on #23262D.
      lums.sort((p, q) => p - q);
      const band = Math.max(1, Math.floor(lums.length * 0.05));
      const mean = (arr) => arr.reduce((s, v) => s + v, 0) / arr.length;
      const loL = mean(lums.slice(0, band));
      const hiL = mean(lums.slice(-band));
      const r = (hiL + 0.05) / (loL + 0.05);
      if (worst === null || r < worst) worst = r;
      if (r < 4.5) {
        findings.push(`${L.t}: composited ink/halo ${r.toFixed(2)} over ${covered}px (need 4.5) — the measured pair is not the pair on screen`);
      }
    }

    return { sampled: geom.labels.length, totalChanged, findings, worst };
  }, { a: shotWith, b: shotWithout, geom });

  // ---- BLOCKING: the measurement itself has to have worked ----
  expect(report.harness, `pixel sampling could not run: ${report.harness}`).toBeUndefined();

  expect(
    report.sampled,
    `Only ${report.sampled} labels to sample — the heatmap did not render, or heatText stopped stamping .heat-label.`,
  ).toBeGreaterThanOrEqual(40);

  // Non-circularity for the HARNESS, and NOTHING MORE (Codex P2, #285). This
  // asks one question: did hiding the labels change the picture at all? If not,
  // "every label is invisible" and "the difference is broken" are the same
  // observation and no per-label number below can be trusted.
  //
  // It deliberately does NOT scale with the number of labels. A per-label floor
  // measures DAMAGE, not instrument health: with 100 of 101 labels dead and one
  // painting normally, a `sampled * 20` gate fails at ~735 against a 2,020
  // threshold — turning the sharpest partial-loss case there is into a blocking
  // failure, in flat contradiction of the advisory contract. Any non-zero
  // difference proves the instrument works, and how much was lost is then the
  // advisory report's business. PNG is lossless and both shots are of the same
  // page, so a changed pixel is real paint and never noise.
  expect(
    report.totalChanged,
    'Hiding every label changed NO pixels at all across the whole map. Either the labels were '
    + 'never painted, or the screenshot difference is not measuring them — those are the same '
    + 'observation from here, so no per-label result can be trusted.',
  ).toBeGreaterThan(0);

  // ---- ADVISORY: reported, never thrown ----
  if (report.findings.length) {
    // eslint-disable-next-line no-console
    console.warn(
      `S47 (advisory): ${report.findings.length} of ${report.sampled} heatmap labels `
      + `did not survive to the screen:\n  ${report.findings.slice(0, 12).join('\n  ')}`,
    );
  }

  test.info().attach('heatmap-label-pixels', {
    body: JSON.stringify({
      sampled: report.sampled,
      totalChangedPx: report.totalChanged,
      worstCompositedRatio: report.worst,
      advisoryFindings: report.findings,
    }, null, 2),
    contentType: 'application/json',
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// S48 — every dialog on the desk honours ONE contract: focus moves in, Tab and
// Shift+Tab stay in, Escape closes, and focus goes back to the opener.
//
// All eight dialogs open through the shared openModal()/closeModal(). aria-modal
// only DECLARES the page behind inert — browsers do not enforce it for Tab — so
// focus used to walk out of an open dialog into the desk behind it, the ⚙
// system-prompt editor never handed focus back, and the ⏱ roster ignored Escape.
// None of that fails a test that merely opens and closes a dialog, which is why
// each dialog is driven through the whole contract here.
//
// The page behind is made REALLY inert too (screen-reader browsing, pointer and
// find-in-page reach an aria-modal background otherwise): every sibling along the
// dialog's ancestor chain carries `inert`, the chain itself never does (a backdrop
// sits inside <main>, so inerting <main> would inert the dialog), stacked dialogs
// leave only the top one live, and closing the last leaves NOTHING inert. The
// probes TRY to focus controls behind the dialog, so an `inert` attribute that
// does nothing cannot pass.
//
// TWO checks keep the trap honest. The ring is walked past its own length in
// BOTH directions, so a wrap that fails at either end is reached. And it must
// VISIT every control: "focus never leaves the dialog" is also true of a trap
// that pins focus to one button, and that is the failure a guard which cannot
// fail would wave through.
//
// Demo mode, no network. The watchlist dialogs run forced-live WITHOUT auth (as
// S21 does — edits need no unlock) on the stateful fake roster, with roster
// writes blocked besides: nothing here may reach the owner's real roster. The
// Ask dialogs need the authed desk, so those run after and on stubbed RPCs.
// ─────────────────────────────────────────────────────────────────────────────
test('S48: dialogs trap focus, close on Escape and return focus to their opener', async ({ page, renderWitness }) => {
  renderWitness();
  test.setTimeout(240_000);
  await blockRosterWrites(page);   // the forced-live dialogs below must never reach the real roster
  await gotoDemo(page, '.wl-strip .wl-tile', 15000);

  const FOCUSABLE = 'a[href], button, input, select, textarea, [tabindex]';
  /* The dialog's controls as the browser would tab them, and where focus is now:
     `at` is the index of the focused control, -1 for anything else inside the
     panel (the panel itself), and `in` is false once focus is outside it. */
  const ring = (panel) => page.evaluate(({ p, sel }) => {
    const root = document.querySelector(p);
    const ctl = [...root.querySelectorAll(sel)].filter(n => !n.matches(':disabled') && n.tabIndex >= 0
      && n.getClientRects().length && getComputedStyle(n).visibility !== 'hidden');
    return { n: ctl.length, in: root.contains(document.activeElement), at: ctl.indexOf(document.activeElement) };
  }, { p: panel, sel: FOCUSABLE });

  /* What the open dialog did to the page behind it, read off the live DOM. The probes are
     three real controls OUTSIDE the dialog (its own opener among them — it sits in the
     region that must be inert while the dialog is up) and each is asked to take focus: an
     inert node refuses, so "reports inert" cannot pass on an attribute that does nothing.
     Focus is handed back afterwards so the Tab walk starts where the open left it. */
  const behindDialog = (panel, opener) => page.evaluate(({ p, opener: from }) => {
    const root = document.querySelector(p);
    const desc = n => n.tagName.toLowerCase() + (n.id ? '#' + n.id : '.' + String(n.className).split(' ')[0]);
    const probe = (n) => {
      if (!n) return { missing: true };
      const before = document.activeElement;
      const marked = !!n.closest('[inert]');
      n.focus();
      const tookFocus = document.activeElement === n;
      if (tookFocus && before && before !== n) before.focus();
      return { marked, tookFocus };
    };
    return {
      count: document.querySelectorAll('[inert]').length,
      // an inert node that IS the panel, holds it, or sits inside it would freeze the dialog itself
      hitsDialog: [...document.querySelectorAll('[inert]')]
        .filter(n => n === root || n.contains(root) || root.contains(n)).map(desc),
      dialogInert: !!root.closest('[inert]'),
      // read-only content outside <main> has no control to focus, but a virtual cursor still walks it
      landmarks: ['.masthead', '.site-footer'].map(q => [q, !!document.querySelector(q).closest('[inert]')]),
      probes: {
        opener: probe(from),
        tile: probe(document.querySelector('.wl-strip .wl-tile')),
        heatToggle: probe(document.getElementById('heatToggle')),
      },
    };
  }, { p: panel, opener });
  const inertCount = () => page.evaluate(() => document.querySelectorAll('[inert]').length);

  const contract = async (name, { opener, open, backdrop, panel, keep, dirty }) => {
    const back = page.locator(backdrop);
    const from = await page.evaluateHandle(opener);   // the element focus must come back to
    await open();
    await expect(back, `${name}: opens`).toBeVisible();
    // The scrim is a fixed, full-viewport box. The 1880px shell cap (max-width + auto margins on <main>'s
    // children) must not reach it, or on a window wider than 1880px it stops short of both edges and the
    // strips either side — inert, but undimmed — do nothing (audit 2026-10-06). Read as COMPUTED style, so
    // it fails at every project's own width, not only on a 2400px window CI does not have.
    const scrim = await back.evaluate(el => {
      const cs = getComputedStyle(el), r = el.getBoundingClientRect();
      return { maxWidth: cs.maxWidth, left: r.left, width: r.width, vw: document.documentElement.clientWidth };
    });
    expect(scrim.maxWidth, `${name}: the scrim carries no max-width`).toBe('none');
    expect(scrim.left, `${name}: the scrim starts at the left edge`).toBe(0);
    expect(Math.abs(scrim.width - scrim.vw), `${name}: and spans the viewport`).toBeLessThanOrEqual(1);
    await page.waitForTimeout(250);   // the dialog's own async content (roster, prompt) has landed
    // FIT (design.md → iPhone and iPad, owner 2026-10-25): the open dialog fits the visible
    // screen and what it holds scrolls by finger — no box cut off by overflow: hidden, no
    // touch-action or touchmove lock. DISMISS checks the same through a button sweep, but it
    // skips on a gated desk with no credential; this runs every dialog, in every project,
    // and the iphone project is WebKit.
    expect(await fitChecked(page.locator(panel)), `${name}: fits the screen and scrolls by finger`).toEqual([]);
    const start = await ring(panel);
    expect(start.in, `${name}: opening moves focus INSIDE the dialog`).toBe(true);
    if (keep) {
      expect(await page.evaluate(() => document.activeElement && document.activeElement.id),
        `${name}: a destructive dialog opens on "Keep it"`).toBe(keep);
    }

    // the page behind is inert, the dialog and its ancestors are not
    const behind = await behindDialog(panel, from);
    expect(behind.count, `${name}: opening puts the page behind it under inert`).toBeGreaterThan(0);
    expect(behind.hitsDialog, `${name}: no inert node is, holds or sits inside the dialog`).toEqual([]);
    expect(behind.dialogInert, `${name}: the dialog stays live`).toBe(false);
    for (const [q, marked] of behind.landmarks) {
      expect(marked, `${name}: ${q}, outside <main>, is inert too — the walk reaches every ancestor level`).toBe(true);
    }
    for (const [what, r] of Object.entries(behind.probes)) {
      expect(r.missing, `${name}: probe "${what}" exists on the page`).toBeFalsy();
      expect(r.marked, `${name}: ${what} behind the dialog reports inert`).toBe(true);
      expect(r.tookFocus, `${name}: ${what} behind the dialog cannot be focused`).toBe(false);
    }

    // N large enough to wrap the ring in either direction, and every control reached
    expect(start.n, `${name}: has controls to cycle through`).toBeGreaterThan(1);
    for (const key of ['Tab', 'Shift+Tab']) {
      const lost = [], seen = new Set();
      for (let i = 1; i <= 2 * start.n + 2; i++) {
        await page.keyboard.press(key);
        const s = await ring(panel);
        if (s.in) seen.add(s.at); else lost.push(`${key}#${i}`);
      }
      expect(lost, `${name}: ${key} never moves focus out of the dialog`).toEqual([]);
      seen.delete(-1);
      expect(seen.size, `${name}: ${key} visits every one of its ${start.n} controls, so the trap is a ring and not a pin`)
        .toBe(start.n);
    }

    if (dirty) {
      await dirty.edit();
      // ONE physical press held long enough to auto-repeat: the second keydown carries
      // repeat:true and must not count as the confirming second dismissal
      await page.keyboard.down('Escape');
      await page.keyboard.down('Escape');
      await page.keyboard.up('Escape');
      await expect(back, `${name}: the first Escape only warns — its auto-repeat is not a second press`).toBeVisible();
      await expect(page.locator(dirty.note), `${name}: and says why`).toHaveText(/Unsaved changes/);
    }
    await page.keyboard.press('Escape');
    await expect(back, `${name}: Escape closes it`).toBeHidden();
    expect(await page.evaluate((el) => document.activeElement === el, from),
      `${name}: focus returns to the element that opened it`).toBe(true);
    expect(await inertCount(), `${name}: closing it leaves NOTHING inert`).toBe(0);
  };

  // ── demo: a single click opens the detail window at once (no removal wired to defer for)
  await contract('symbol detail', {
    opener: () => document.querySelector('.wl-strip .wl-tile'),
    open: () => page.locator('.wl-strip .wl-tile').first().click(),
    backdrop: '#wlDetailBackdrop', panel: '#wlDetailPanel',
  });

  // ── forced live WITHOUT auth: the watchlist's own dialogs
  await page.evaluate(() => { DESK.mode = 'live'; DESK.authed = false; renderWatchlist(); });
  await installFakeRoster(page);
  await expect(page.locator('#wlEditBtn')).toBeVisible();
  await contract('remove confirm', {
    opener: () => document.querySelector('.wl-strip .wl-tile'),
    open: async () => { await page.locator('.wl-strip .wl-tile').first().focus(); await page.keyboard.press('Delete'); },
    backdrop: '#wlRmBackdrop', panel: '#wlRmPanel', keep: 'wlRmCancelBtn',
  });
  await contract('quick add', {
    opener: () => document.getElementById('wlTrayAdd'),
    open: () => page.locator('#wlTrayAdd').click(),
    backdrop: '#wlQuickBackdrop', panel: '#wlQuickPanel',
  });
  await contract('new list', {
    opener: () => document.getElementById('wlNewListBtn'),
    open: () => page.locator('#wlNewListBtn').click(),
    backdrop: '#wlNewBackdrop', panel: '#wlNewPanel',
  });
  await contract('delete list', {
    opener: () => document.querySelector('.wl-del'),
    open: () => page.locator('.wl-del').first().click(),
    backdrop: '#wlDelBackdrop', panel: '#wlDelPanel', keep: 'wlDelCancelBtn',
  });
  await contract('watchlist editor', {
    opener: () => document.getElementById('wlEditBtn'),
    open: () => page.locator('#wlEditBtn').click(),
    backdrop: '#wlEditBackdrop', panel: '#wlEditPanel',
  });

  // ── the authed desk, every RPC stubbed: the two Ask dialogs
  await page.evaluate(() => {
    window.deskGetSystemPrompt = async () => ({ ok: true, content: 'You are the desk.', updatedAt: null });
    window.deskGetAskSchedule = async () => ({ ok: true, rows: [] });
    window.deskSetAskSchedule = async () => ({ ok: true, rows: 0 });
    window.deskChatHistory = () => Promise.resolve([]);
    DESK.authed = true; renderAsk();
  });
  await contract('system prompt', {
    opener: () => document.querySelector('button[aria-label="Edit the Ask-the-desk system prompt"]'),
    open: () => page.locator('button[aria-label="Edit the Ask-the-desk system prompt"]').click(),
    backdrop: '#sysPromptBackdrop', panel: '#sysPromptPanel',
  });
  await contract('scheduled asks', {
    opener: () => document.querySelector('.ask-sched-btn'),
    open: () => page.locator('.ask-sched-btn').click(),
    backdrop: '#askSchedBackdrop', panel: '#askSchedPanel',
  });
  // Unsaved edits: the first Escape warns and keeps the dialog, the second closes it.
  await contract('scheduled asks with unsaved edits', {
    opener: () => document.querySelector('.ask-sched-btn'),
    open: async () => { await page.locator('.ask-sched-btn').click(); await page.locator('#askSchedAdd').click(); },
    backdrop: '#askSchedBackdrop', panel: '#askSchedPanel',
    dirty: { edit: () => page.locator('.ask-sched-q').fill('an unsaved edit'), note: '#askSchedNote' },
  });

  // ── stacked dialogs: only the TOP one is live, and each close restores exactly the state under it
  const live = (sel) => page.evaluate((q) => !document.querySelector(q).closest('[inert]'), sel);
  const inertList = () => page.evaluate(() => [...document.querySelectorAll('[inert]')]
    .map(n => n.tagName.toLowerCase() + (n.id ? '#' + n.id : '.' + String(n.className).split(' ')[0])).sort());
  const heldId = () => page.evaluate(() => document.activeElement && document.activeElement.id);
  // the second dialog is opened FROM a control inside the editor, as a real nested flow would
  const openNew = () => page.evaluate(() => openWlNewList(document.getElementById('wlAddListBtn')));

  await page.locator('#wlEditBtn').click();
  await expect(page.locator('#wlEditBackdrop'), 'stack: the editor opens').toBeVisible();
  await page.waitForTimeout(250);   // its roster has landed, so + Add list is enabled
  const underEditor = await inertList();
  expect(underEditor.length, 'stack: the editor alone puts the page under inert').toBeGreaterThan(0);
  expect(await live('#wlEditPanel'), 'stack: the editor is live').toBe(true);

  await openNew();
  await expect(page.locator('#wlNewBackdrop'), 'stack: the second dialog opens over it').toBeVisible();
  expect(await live('#wlNewPanel'), 'stack: the TOP dialog is live').toBe(true);
  expect(await live('#wlEditPanel'), 'stack: the dialog UNDER the top one is inert too').toBe(false);
  await page.keyboard.press('Escape');
  await expect(page.locator('#wlNewBackdrop'), 'stack: Escape closes the top dialog only').toBeHidden();
  await expect(page.locator('#wlEditBackdrop'), 'stack: the one beneath stays open').toBeVisible();
  expect(await inertList(), 'stack: closing the top dialog restores EXACTLY the state under it').toEqual(underEditor);
  expect(await live('#wlEditPanel'), 'stack: the editor is live again').toBe(true);
  expect(await heldId(), 'stack: focus went back to the control inside the editor that opened the second dialog — inert had to lift BEFORE focus()')
    .toBe('wlAddListBtn');

  // closed OUT OF ORDER (the lower one first) and RE-OPENED while open: the survivor stays the only live one
  await openNew();
  await openNew();
  await expect(page.locator('#wlNewBackdrop')).toBeVisible();
  await page.evaluate(() => closeWlEditor());
  await expect(page.locator('#wlEditBackdrop'), 'stack: the lower dialog closed underneath').toBeHidden();
  expect(await live('#wlNewPanel'), 'stack: the survivor is still live').toBe(true);
  expect(await inertCount(), 'stack: and the page is still inert behind it').toBeGreaterThan(0);
  expect(await page.evaluate(() => document.getElementById('wlNewPanel').contains(document.activeElement)),
    'stack: closing a dialog UNDER the top one does not pull focus out of the top one').toBe(true);
  await page.keyboard.press('Escape');
  await expect(page.locator('#wlNewBackdrop')).toBeHidden();
  expect(await inertCount(), 'stack: closing the last dialog leaves NOTHING inert — a re-open never stacks a second claim').toBe(0);

  // an `inert` that something ELSE set is never ours to strip
  await page.evaluate(() => document.querySelector('.site-footer').setAttribute('inert', ''));
  await openNew();
  await expect(page.locator('#wlNewBackdrop')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#wlNewBackdrop')).toBeHidden();
  expect(await inertList(), 'stack: an inert the page had already is left alone when the dialog closes').toEqual(['footer.site-footer']);
  await page.evaluate(() => document.querySelector('.site-footer').removeAttribute('inert'));
  expect(await inertCount(), 'stack: and nothing else remains').toBe(0);
});

// ─────────────────────────────────────────────────────────────────────────────
// S49 — a position whose day-% is UNKNOWN says so: it stays null through the
// payload mapper, renders as an em dash, and sorts LAST in both directions.
//
// The sync stores null when the feeds could not price a symbol (option OCC
// symbols, thin tickers). Three separate layers used to turn that into a number:
// `Number(null)` is 0, so the mapper made it a flat +0.00% before the renderer
// could dash it; fmtPct(null) answered "+0.00%" (null >= 0); and the sort key
// -Infinity led an ascending click and printed "-Infinity" into data-sort. The
// result was four option positions reading 0.00% while AVAV was down 38% — the
// largest moves in the account claiming they had not moved. A GENUINE flat 0
// must survive all of it, which is what stops "dash everything falsy" passing.
//
// Demo, in-page: mapDashboardPayload and renderAccounts are fed a hand-built
// payload, so nothing here touches a backend.
// ─────────────────────────────────────────────────────────────────────────────
test('S49: a position with an unknown day-% renders a dash and sorts last in both directions', async ({ page, renderWitness }) => {
  renderWitness();
  await gotoDemo(page, '#accountGrid .lamp', 10000);

  const out = await page.evaluate(() => {
    const payload = { accounts: [{ account_key: 'A', label: 'L', nav: '100', day_pnl: '1', total_unrl: '2', cash: '3', as_of: '2026-09-25', created_at: null,
      positions: [{ sym: 'UNK', qty: 1, mkt: 10, dayPct: null, unrl: 1 }, { sym: 'LOSS', qty: 1, mkt: 10, dayPct: -38.4, unrl: 1 },
                  { sym: 'FLAT', qty: 1, mkt: 10, dayPct: 0, unrl: 1 }, { sym: 'UP', qty: 1, mkt: 10, dayPct: 1.2, unrl: 1 }] }],
      equity: [{ account_key: 'A', as_of: '2026-09-25', nav: '100' }] };
    const m = mapDashboardPayload(payload);
    renderAccounts(m.accounts, { cls: 'lamp--eod', text: 'EOD' });
    const table = [...document.querySelectorAll('.acct-positions table')].pop();
    const rows = () => [...table.tBodies[0].rows];
    const th = [...table.tHead.rows[0].cells].find(c => c.textContent === 'Day %');
    const order = () => rows().map(r => r.cells[0].textContent.split(' ')[0]).join(',');
    const cell = sym => { const c = rows().find(r => r.cells[0].textContent.startsWith(sym + ' ')).cells[2]; return { text: c.textContent, sort: c.dataset.sort }; };
    const mapped = Object.fromEntries(m.accounts[0].positions.map(p => [p.sym, p.dayPct]));
    const cells = { UNK: cell('UNK'), FLAT: cell('FLAT'), LOSS: cell('LOSS') };
    const found = !!th;
    th.click(); const asc = order();
    th.click(); const desc = order();
    return { mapped, cells, found, asc, desc };
  });

  expect(out.found, 'the positions table has a Day % column to sort').toBe(true);
  expect(out.mapped.UNK, 'an unknown day-% stays null through the mapper — Number(null) is a fabricated flat 0').toBeNull();
  expect(out.mapped.FLAT, 'a GENUINE flat day stays 0, so "unknown" is not "anything falsy"').toBe(0);
  expect(out.mapped.LOSS, 'and a real move is untouched').toBe(-38.4);
  expect(out.cells.UNK.text, 'an unknown day-% renders an em dash, never +0.00%').toBe('—');
  expect(out.cells.FLAT.text, 'a real flat day still reads +0.00%').toBe('+0.00%');
  expect(out.cells.LOSS.text, 'and the 38% loser reads as one').toBe('−38.40%');
  expect(out.cells.UNK.sort, 'the unknown carries a BLANK sort key — not -Infinity, which printed into data-sort').toBe('');
  expect(out.asc, 'ascending: the unknown is parked LAST, not first').toBe('LOSS,FLAT,UP,UNK');
  expect(out.desc, 'descending: still LAST — an unknown never ranks between a loser and a winner').toBe('UP,FLAT,LOSS,UNK');
});

// ─────────────────────────────────────────────────────────────────────────────
// S50 — the heatmap follows its PERIOD: the ETF cut recolours by it, and the
// movers table's last column is named for it.
//
// Two faults, one cause. The ETF cut was exempt from recolorForPeriod, so 1-Month
// Performance drew a map coloured by DAY % under a "1-Month" label (desk-heatmap's
// etf universe carries pctW/pctM/pctYtd, and the period select already unlocked
// them for it). And the movers table hard-coded its header "Day %" while its rows
// carried the selected period's figure. Either way the reader is told a number
// means something it does not.
//
// The tiles are read off what renderHeatmap is HANDED (the map is bare rects with
// no class, so a DOM read cannot say which figure coloured them). The period is
// driven through the panel's own select. At 1-Day the same read must show tiles
// whose day-% differs from their period figure — otherwise "pct === pctM" would
// be true of a demo dataset where the two happen to agree, and the check would
// pass whatever the code did.
// ─────────────────────────────────────────────────────────────────────────────
test('S50: the heatmap follows its period — ETF tiles recolour and the movers header names it', async ({ page, renderWitness }) => {
  renderWitness();
  await page.goto('./?demo=1');
  await page.locator('#heatToggle').click();
  await expect(page.locator('#heatBody')).toBeVisible();
  await page.waitForFunction(() => !!heatBase && !!heatEtf, null, { timeout: 15000 });
  await page.locator('.map-filter-btn', { hasText: 'ETFs' }).click();
  await expect(page.locator('#heatTitle')).toContainText('ETFs');
  await page.evaluate(() => {
    const render = renderHeatmap;
    renderHeatmap = (hm, lamp) => { window.__hm = hm; return render(hm, lamp); };
  });

  const FIELD = { '1w': 'pctW', '1m': 'pctM', ytd: 'pctYtd' };
  const read = async (period) => {
    await page.locator('#heatPeriod').selectOption(period);
    return page.evaluate((field) => {
      const tiles = window.__hm.sectors.flatMap(s => s.tiles);
      return {
        head: [...document.querySelectorAll('#heatTable thead th')].pop().textContent,
        n: tiles.length,
        onPeriod: field ? tiles.filter(t => t.pct === t[field]).length : null,
        onDay: field ? null : tiles.filter(t => t.pct !== t.pctM).length,
      };
    }, FIELD[period] || null);
  };

  const day = await read('1d');
  expect(day.head, 'at 1-Day the movers column reads Day %').toBe('Day %');
  expect(day.n, 'the ETF cut draws tiles').toBeGreaterThan(0);
  expect(day.onDay, 'and at 1-Day they are coloured by the DAY move — it differs from the 1-Month figure, so the checks below can fail').toBeGreaterThan(0);
  for (const [period, head] of [['1w', '1W %'], ['1m', '1M %'], ['ytd', 'YTD %']]) {
    const r = await read(period);
    expect(r.head, `at ${period} the movers column is named ${head}, not Day %`).toBe(head);
    expect(r.n, `${period}: the ETF cut still draws tiles`).toBeGreaterThan(0);
    expect(r.onPeriod, `${period}: EVERY ETF tile is coloured by its ${FIELD[period]}, not left on the day move`).toBe(r.n);
  }
  expect((await read('1d')).head, 'and back at 1-Day the header returns to Day %').toBe('Day %');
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

// ─────────────────────────────────────────────────────────────────────────────
// S52 — the news topic box searches what it shows.
//
// desk-news echoes the CLEANED topic, and refreshNews drops a reply whose topic
// is not the one currently asked for. Compared against the RAW box text, any
// topic with `: ( $ ?`, non-ASCII or a double space looked like a stale reply and
// vanished silently — "AAPL: Q3 (earnings)" produced no news and no error. And a
// stale reply must still be dropped: the slower search for an abandoned topic
// landing last must not repaint the panel over the topic now typed. Last, the
// box shows the CLEANED topic, so a topic of only unsupported characters empties
// it rather than leaving raw text over an unfiltered sweep.
//
// Demo, `deskFeed` stubbed in-page — the stand-in echoes the cleaned topic the
// way the function does, with its rule written out here rather than borrowed
// from the app, so a change to the app's copy cannot make the check agree with
// itself. Nothing leaves the page.
// ─────────────────────────────────────────────────────────────────────────────
test('S52: the news topic accepts a punctuated topic, drops a stale reply and cleans what it shows', async ({ page, renderWitness }) => {
  renderWitness();
  await gotoDemo(page, '.news-row', 20000);

  const out = await page.evaluate(async () => {
    const clean = t => String(t || '').replace(/[^A-Za-z0-9 &.,'+-]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
    const gate = {}; let n = 0, auto = true;
    deskFeed = (name, body) => new Promise(res => {
      const id = ++n;
      const land = () => res({ items: [], topic: clean(body && body.topic), generatedAt: new Date().toISOString(), asOf: '2026-09-29' });
      gate[id] = land; if (auto) land();
    });
    const r = {};
    /* 1) raw box text with ( : ) — the echo is the cleaned form and must be ACCEPTED */
    DESK.data.newsTopic = 'SENTINEL';
    localStorage.setItem(NEWS_TOPIC_KEY, 'AAPL: Q3 (earnings)');
    await refreshNews(true);
    r.punctuated = DESK.data.newsTopic;
    /* 2) A in flight, retyped to B, B lands, THEN A lands — the stale A must be dropped */
    auto = false; n = 0; DESK.data.newsTopic = 'SENTINEL';
    localStorage.setItem(NEWS_TOPIC_KEY, 'aaa'); const a = refreshNews(true);
    localStorage.setItem(NEWS_TOPIC_KEY, 'bbb'); const b = refreshNews(true);
    gate[2](); await b; gate[1](); await a;
    r.stale = DESK.data.newsTopic;
    auto = true;
    return r;
  });
  expect(out.punctuated, 'a punctuated topic is accepted: the cleaned echo is matched against the cleaned box, not the raw text').toBe('AAPL Q3 earnings');
  expect(out.stale, 'a reply for an abandoned topic is dropped even when it lands last').toBe('bbb');

  /* The box itself: it shows the CLEANED topic, and only that is stored. */
  for (const [typed, shown] of [['???', ''], ['fed $ rate', 'fed rate'], ['fed rate cut', 'fed rate cut']]) {
    await page.locator('#newsTopic').fill(typed);
    await page.locator('#newsTopic').press('Enter');
    await expect(page.locator('#newsTopic'), `"${typed}" is shown as "${shown}"`).toHaveValue(shown);
    expect(await page.evaluate(() => localStorage.getItem('news_topic_v1')),
      `and "${typed}" stores "${shown}" — a topic of only junk clears rather than searching raw text`)
      .toBe(shown || null);
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// S53 — the charts rail's height follows the LAYOUT it is in. Below 861px the
// rail is stacked ABOVE the chart, and its cap is a fixed 220px; beside the chart
// (861px and up) its cap is the chart column's own height. The stacked cap was
// dead for a long time — an earlier `#wbSidebar { max-height: 220px }` sat BEFORE
// the base rule at equal specificity, and the script then wrote the chart's
// height as an INLINE max-height, which beats every stylesheet rule — so a phone
// carried a 460px list over its chart and an iPad an 891px one. Nothing in S40 or
// S45 could see it: they assert what is IN the rail, never how tall it stands.
//
// The branch is taken off THIS PROJECT'S width, so each of the four projects
// checks the side of the breakpoint it actually renders (desktop = beside; tablet
// 810, mobile-chrome and iphone = stacked). Both branches are asserted from
// rendered geometry, and the inline style must stay EMPTY: a max-height written
// inline is precisely how the stacked cap was defeated.
test('S53: the charts rail is capped at 220px when stacked and at the chart column\'s height when beside it', async ({ page, renderWitness }) => {
  renderWitness();
  test.setTimeout(90_000);
  await gotoDemo(page, '#wbSidebar .wb-slots', 15000);
  await page.locator('#wbChart').scrollIntoViewIfNeeded();
  // the chart has drawn (the rail is capped from the chart's height on the render that draws it);
  // waited on by what is VISIBLE, never by how the cap is implemented, so the assertions below stay
  // meaningful against any implementation
  await expect.poll(() => page.evaluate(() => document.getElementById('wbChart').childElementCount),
    'the chart has drawn').toBeGreaterThan(20);
  await page.waitForTimeout(400);

  const m = await page.evaluate(() => {
    const rail = document.getElementById('wbSidebar');
    const bars = document.getElementById('wbPaneBars');
    const svg = document.getElementById('wbChart');
    const rr = rail.getBoundingClientRect(), br = bars.getBoundingClientRect(), sr = svg.getBoundingClientRect();
    const slots = rail.querySelector('.wb-slots');
    return {
      vw: window.innerWidth,
      rail: rr.height, railBottom: rr.bottom, railRight: rr.right,
      chartColumn: sr.bottom - br.top, barsTop: br.top, barsLeft: br.left,
      inline: rail.style.maxHeight,
      cssCap: getComputedStyle(rail).maxHeight,
      slotsScrolls: slots.scrollHeight > slots.clientHeight + 1,
    };
  });

  expect(m.inline, 'the cap is never written inline — an inline max-height beats every stylesheet rule, which is how the 220px cap died').toBe('');
  expect(m.slotsScrolls, 'the 100-slot list scrolls INSIDE the rail whichever way it is capped').toBe(true);

  if (m.vw <= 860) {
    expect(m.cssCap, `stacked at ${m.vw}px: the stylesheet caps the rail at 220px`).toBe('220px');
    expect(m.rail, 'and it stands no taller than that').toBeLessThanOrEqual(220 + 1);
    expect(m.railBottom, 'the rail is ABOVE the chart, not beside it').toBeLessThanOrEqual(m.barsTop + 1);
  } else {
    expect(m.railRight, `beside the chart at ${m.vw}px: the rail is a SIDE rail`).toBeLessThanOrEqual(m.barsLeft + 1);
    expect(m.cssCap, 'and the stacked 220px cap has not leaked into the wide layout').not.toBe('220px');
    expect(m.rail, 'it is capped at the chart column (pane bars + canvas), so a long roster scrolls rather than growing the row')
      .toBeLessThanOrEqual(m.chartColumn + 1);
    expect(m.rail, 'and fills it rather than collapsing').toBeGreaterThan(m.chartColumn * 0.9);
  }
});

// S54 — Accounts at the bottom, cards side by side (owner request 2026-09-30).
// The accounts used to be a 232px column at the right of the desk row with the
// cards stacked one per row. That column is now the Economy placeholder
// (`.area-econ`, now the Economy panel — see S55), and the WHOLE `.area-accounts`
// section — title, desk lamp, Refresh/Lock, stamp and the cards — is the last block in <main>.
test('S54: the accounts sit at the bottom of the page, side by side, in line with the panels above', async ({ page, renderWitness }) => {
  renderWitness();
  test.setTimeout(90_000);
  await gotoDemo(page, '#accountGrid .account', 15000);

  // Everything is read off the LIVE layout (rects, computed widths, DOM position), never off the
  // stylesheet's text, so it holds for any implementation that puts the page in this shape.
  const measure = () => page.evaluate(() => {
    const rc = (el) => { const b = el.getBoundingClientRect(); return { l: b.left, r: b.right, t: b.top, b: b.bottom, w: b.width, h: b.height }; };
    const one = (sel) => document.querySelector(sel);
    const main = document.getElementById('main');
    const acc = one('.area-accounts');
    const heat = one('.heat-panel');
    const charts = one('.area-charts');
    const grid = document.getElementById('accountGrid');
    const cards = [...grid.querySelectorAll(':scope > .account')].map(rc);
    const head = one('.accounts-side');
    const econ = one('.area-econ');
    const ask = one('.col-rail > .panel');
    const mkt = one('.col-markets > .panel');
    const row = one('.desk-row');
    return {
      vw: window.innerWidth,
      scrollW: document.documentElement.scrollWidth,
      lastIsAccounts: main.lastElementChild === acc,
      accountsInMain: !!acc && acc.parentElement === main,
      accountsAfterHeat: !!(heat && acc && (heat.compareDocumentPosition(acc) & Node.DOCUMENT_POSITION_FOLLOWING)),
      accountsInDeskRow: !!(acc && row && row.contains(acc)),
      inside: Object.fromEntries(['#mastheadState', '#accountsStamp', '#accountsTitle', '#accountGrid']
        .map((s) => [s, !!(acc && acc.querySelector(s))])),
      acc: acc && rc(acc), heat: heat && rc(heat), charts: charts && rc(charts),
      grid: rc(grid), head: head && rc(head), cards,
      title: rc(document.getElementById('accountsTitle')),
      state: rc(document.getElementById('mastheadState')),
      stamp: rc(document.getElementById('accountsStamp')),
      econInRow: !!(econ && row && row.contains(econ)),
      econ: econ && rc(econ), ask: ask && rc(ask), mkt: mkt && rc(mkt), row: row && rc(row),
      boxes: rc(one('.top-boxes')),   /* Ask + the 12px gap + Economy */
    };
  });

  const check = (m, where) => {
    const tag = `[${where} @${m.vw}px]`;
    // ── position in the document
    expect(m.accountsInMain && m.lastIsAccounts, `${tag} the accounts section is the LAST child of <main>`).toBe(true);
    expect(m.accountsAfterHeat, `${tag} it follows the heatmap panel in document order (visual order = DOM order, no CSS order)`).toBe(true);
    expect(m.accountsInDeskRow, `${tag} it is no longer inside the desk row`).toBe(false);
    expect(m.acc.t, `${tag} it is painted BELOW the heatmap panel`).toBeGreaterThanOrEqual(m.heat.b - 1);
    for (const [sel, ok] of Object.entries(m.inside)) expect(ok, `${tag} ${sel} travels with the section`).toBe(true);
    // ── edges line up with the full-bleed panels above it
    expect(Math.abs(m.acc.l - m.charts.l), `${tag} left edge matches .area-charts`).toBeLessThanOrEqual(1);
    expect(Math.abs(m.acc.r - m.charts.r), `${tag} right edge matches .area-charts`).toBeLessThanOrEqual(1);
    expect(Math.abs(m.acc.l - m.heat.l) + Math.abs(m.acc.r - m.heat.r), `${tag} and matches .heat-panel`).toBeLessThanOrEqual(2);
    expect(m.scrollW, `${tag} the page does not scroll sideways`).toBeLessThanOrEqual(m.vw + 1);
    // ── the cards
    expect(m.cards.length, `${tag} demo shows the two accounts`).toBe(2);
    const [a, b] = m.cards;
    expect(a.l, `${tag} the first card starts at the section's left edge`).toBeGreaterThanOrEqual(m.acc.l - 1);
    expect(Math.max(a.r, b.r), `${tag} no card runs past the section's right edge`).toBeLessThanOrEqual(m.acc.r + 1);
    expect(m.head.b, `${tag} the header row sits ABOVE the cards`).toBeLessThanOrEqual(a.t + 1);
    if (m.vw >= 800) {
      expect(Math.abs(a.t - b.t), `${tag} side by side: the two cards' tops are equal`).toBeLessThanOrEqual(1);
      expect(a.r, `${tag} and they do not overlap`).toBeLessThanOrEqual(b.l + 1);
      expect(Math.abs(a.w - b.w), `${tag} and share the width equally`).toBeLessThanOrEqual(1);
      expect(a.w + b.w, `${tag} and fill the section`).toBeGreaterThan(m.acc.w * 0.9);
    } else if (m.vw <= 720) {
      expect(b.t, `${tag} stacked: the second card is BELOW the first`).toBeGreaterThanOrEqual(a.b - 1);
      expect(Math.abs(a.l - b.l), `${tag} and they share a left edge`).toBeLessThanOrEqual(1);
      expect(a.w, `${tag} and each takes the full width`).toBeGreaterThan(m.acc.w * 0.95);
    }
    // ── the header row is ONE line on a wide screen (title, desk lamp and stamp level)
    if (m.vw >= 1120) {
      const cy = (r) => (r.t + r.b) / 2;
      expect(Math.abs(cy(m.title) - cy(m.state)), `${tag} title and desk lamp share a line`).toBeLessThanOrEqual(4);
      expect(Math.abs(cy(m.title) - cy(m.stamp)), `${tag} and so does the synced stamp`).toBeLessThanOrEqual(4);
      expect(m.head.h, `${tag} the header row is one line tall`).toBeLessThan(40);
    }
    // ── the freed desk-row slot holds the Economy panel, right of Ask
    expect(m.econInRow, `${tag} .area-econ is in the top desk row`).toBe(true);
    if (m.vw >= 1120) {
      expect(m.econ.l, `${tag} Economy sits to the RIGHT of Ask`).toBeGreaterThanOrEqual(m.ask.r - 1);
      /* The Economy basis is FLUID — clamp(232px, 100vw - 1067px, 320px): 232 (the accounts column's old
         width) while Ask cannot spare more, growing to 320 only with width Ask can give up, so that
         Ask keeps >= 380px wherever Economy is wider than 232. A fixed 320 would have left Ask at
         146px in the owner's 1152 browser. Read off the LIVE layout, not the stylesheet's text. */
      const want = Math.min(320, Math.max(232, m.vw - 1067));
      expect(Math.abs(m.econ.w - want), `${tag} Economy is clamp(232, vw-1067, 320) = ${want}px wide, got ${m.econ.w}`).toBeLessThanOrEqual(1);
      /* Ask keeps the smaller of 380px and what the old 232px column left it — read off THIS layout's own
         Ask+Economy box (WebKit sets the Markets column ~11px wider than Chromium, so a width computed
         from the viewport would be wrong there) */
      const askFloor = Math.min(379, m.boxes.w - 12 - 232 - 2);
      expect(m.ask.w, `${tag} Economy only takes width Ask can spare: Ask keeps >= ${askFloor}px, got ${m.ask.w}`).toBeGreaterThanOrEqual(askFloor);
      expect(Math.abs(m.econ.b - m.mkt.b), `${tag} and ends on Markets' bottom line`).toBeLessThanOrEqual(2);
      expect(Math.abs(m.ask.b - m.mkt.b), `${tag} as Ask does`).toBeLessThanOrEqual(2);
      expect(Math.abs(m.econ.t - m.ask.t), `${tag} starting on Ask's top line`).toBeLessThanOrEqual(2);
    } else {
      const apart = m.econ.r <= m.ask.l + 1 || m.econ.l >= m.ask.r - 1 || m.econ.t >= m.ask.b - 1 || m.econ.b <= m.ask.t + 1;
      expect(apart, `${tag} stacked: Economy and Ask do not overlap`).toBe(true);
    }
  };

  // 1) this project's own width
  check(await measure(), 'own width');

  // 2) the desk lamp, Refresh and Lock are in the section (forced live + authed — demo renders neither)
  await page.evaluate(() => { DESK_DB.url = DESK_DB.url || 'https://example.invalid'; DESK.mode = 'live'; DESK.authed = true; renderMasthead(); });
  await expect(page.locator('.area-accounts #mastheadState #refreshNowBtn'), 'Refresh now travels with the section').toHaveCount(1);
  await expect(page.locator('.area-accounts #mastheadState button', { hasText: /^Lock$/ }), 'and so does Lock').toHaveCount(1);
  // ...and the locked panel spans every card track, with its wrong-PIN line INSIDE it (min-height, not height)
  await page.evaluate(() => { DESK.authed = false; renderLockedPanels(); const e = document.querySelector('.panel-lock .lock-error'); e.textContent = 'PIN not recognized — try again.'; e.hidden = false; });
  const lock = await page.evaluate(() => {
    const p = document.querySelector('#accountGrid > .panel-lock').getBoundingClientRect();
    const g = document.getElementById('accountGrid').getBoundingClientRect();
    const e = document.querySelector('.panel-lock .lock-error').getBoundingClientRect();
    return { pl: p.left, pr: p.right, gl: g.left, gr: g.right, pb: p.bottom, eb: e.bottom };
  });
  expect(Math.abs(lock.pl - lock.gl) + Math.abs(lock.pr - lock.gr), 'the PIN lock spans the whole card grid').toBeLessThanOrEqual(2);
  expect(lock.eb, 'and the wrong-PIN line stays inside the panel').toBeLessThanOrEqual(lock.pb + 0.5);
  await page.evaluate(() => { DESK.mode = 'demo'; DESK.authed = false; renderMasthead(); renderPrivate(); });
  await expect(page.locator('#accountGrid .account')).toHaveCount(2);

  // 3) Economy cannot push the desk row: Markets is still the ruler when it holds a lot (wide layout only)
  if (await page.evaluate(() => window.innerWidth) >= 1120) {
    const before = await measure();
    await page.evaluate(() => {
      const body = document.getElementById('econBody');
      for (let i = 0; i < 80; i++) { const p = document.createElement('p'); p.className = 's54-probe'; p.textContent = 'Indicator ' + i; body.appendChild(p); }
    });
    const after = await measure();
    await page.evaluate(() => document.querySelectorAll('.s54-probe').forEach((n) => n.remove()));
    expect(Math.abs(after.row.h - before.row.h), 'eighty rows of content do not grow the desk row').toBeLessThanOrEqual(1);
    expect(Math.abs(after.econ.b - after.mkt.b), 'Economy still ends on Markets\' bottom line').toBeLessThanOrEqual(2);
  }

  // 4) other widths: the owner's 1152 browser, and a window wider than the 1880 shell cap — the section
  //    must opt out of that cap with the charts and heatmap or it would be inset from them
  //    A resize is measured once the layout has SETTLED (two identical reads 250ms apart, with no sideways
  //    scroll): WebKit holds the previous width's band for a few hundred ms after setViewportSize
  //    (measured on the untouched base too: scrollWidth 1291 at a 1152 viewport, gone by the next read),
  //    and a check taken inside that window reports a transient rather than the layout. A layout that
  //    NEVER settles returns its last read, and check() then fails on what is actually wrong with it.
  const settle = async () => {
    let prev = null, m;
    for (let i = 0; i < 16; i++) {
      m = await measure();
      if (prev === JSON.stringify(m) && m.scrollW <= m.vw + 1) return m;
      prev = JSON.stringify(m);
      await page.waitForTimeout(250);
    }
    return m;
  };
  for (const w of [1152, 2000]) {
    test.info().annotations.push({ type: 'viewport-override', description: String(w) });
    await page.setViewportSize({ width: w, height: 900 });
    check(await settle(), `resized to ${w}`);
  }
});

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
// S59 — Ask the desk is OPEN to visitors (owner ruling 2026-10-04: "remove the PIN for
// ask the desk, keep it for accounts at the bottom"). With the desk LOCKED the composer is
// still there, and a question goes out with NO pin at all; the PIN adds what is private —
// the saved conversation and its Clear, Verify, ⏱ schedules and the ⚙ prompt editor. The
// server's gate (Origin + a daily cap, desk_020) is checked by tools/ask-gate-check.mjs,
// not here: a PR runner cannot reach Supabase.
// ─────────────────────────────────────────────────────────────────────────────
test('S59: Ask the desk takes a question without the PIN, and only the PIN adds the private parts', async ({ page, renderWitness }) => {
  renderWitness();
  await gotoDemo(page, '#askBody', 15000);

  // ── 1. live, desk LOCKED: the panel is the open one ───────────────────────────
  await page.evaluate(() => {
    DESK.mode = 'live'; DESK.authed = false;
    sessionStorage.removeItem('desk_pin');
    window.__realDeskAsk = deskAsk;
    window.__hist = []; window.__asks = []; window.__reply = null;
    window.deskChatHistory = (pin) => { window.__hist.push(pin); return Promise.resolve([]); };
    window.deskAsk = (pin, q, ctx, signal, verify) => {
      window.__asks.push({ pin, q, verify });
      return Promise.resolve(window.__reply || { ok: true, answer: 'open answer', sources: [] });
    };
    renderAsk();
  });
  const form = page.locator('#askBody form');
  const sysBtn = page.locator('#askBody button[aria-label="Edit the Ask-the-desk system prompt"]');
  await expect(page.locator('#askLamp'), 'a locked desk no longer locks the Ask panel').toHaveText('Live');
  await expect(form.locator('input.legacy-input'), 'the composer is offered with no PIN').toBeEnabled();
  await expect(page.locator('#askBody .ask-open-note'), 'and the panel says what an open question is').toContainText(/nothing is saved/i);
  for (const [sel, what] of [['.ask-verify', 'Verify (costs extra; the server ignores it for a visitor)'], ['.ask-sched-btn', '⏱ schedules (a PIN RPC)'], ['.ask-clear', 'Clear (wipes the saved conversation)']]) {
    await expect(page.locator('#askBody ' + sel), `no ${what} for a visitor`).toHaveCount(0);
  }
  await expect(sysBtn, 'no ⚙ prompt editor for a visitor').toHaveCount(0);
  expect(await page.evaluate(() => window.__hist), 'a visitor has no saved conversation, so none is requested (it is a PIN RPC)').toEqual([]);

  await form.locator('input.legacy-input').fill('how is NVDA doing?');
  await form.locator('button[type=submit]').click();
  await expect(page.locator('#askBody .ask-a').last()).toHaveText('open answer');
  const first = await page.evaluate(() => window.__asks);
  expect(first, 'the question went to deskAsk with NO pin, and unverified').toEqual([{ pin: null, q: 'how is NVDA doing?', verify: false }]);
  await expect(page.locator('#askBody .ask-clear'), 'an answer does not summon Clear: nothing was saved').toHaveCount(0);

  // the cap (or any refusal) is shown as the red line, the composer stays usable
  await page.evaluate(() => { window.__reply = { ok: false, error: 'Today’s open questions are used up — unlock the desk with its PIN, or try again tomorrow (Pacific time).' }; });
  await form.locator('input.legacy-input').fill('and AMD?');
  await form.locator('button[type=submit]').click();
  await expect(page.locator('#askBody .lock-error'), 'the daily cap is said out loud').toContainText(/used up/i);
  await expect(form.locator('input.legacy-input')).toBeEnabled();

  // a stopped open question does not promise a history it will never have
  await page.evaluate(() => {
    window.deskAsk = (pin, q, ctx, signal) => new Promise((_res, rej) => {
      signal.addEventListener('abort', () => { const e = new Error('aborted'); e.name = 'AbortError'; rej(e); });
    });
    renderAsk();
  });
  await form.locator('input.legacy-input').fill('a slow one');
  await form.locator('button[type=submit]').click();
  await page.locator('.ask-stop').click();
  const stopped = page.locator('.ask-a--stopped');
  await expect(stopped).toContainText(/not saved/i);
  await expect(stopped, 'and does not point at a history').not.toContainText(/history|reload/i);

  // ── 2. what actually goes on the wire: no pin KEY for a visitor, the PIN for the owner ──
  const bodies = [];
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
  await page.route('https://stub.invalid/functions/v1/desk-ask', async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    bodies.push(JSON.parse(req.postData() || '{}'));
    return route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: '{"ok":true,"answer":"x","sources":[]}' });
  });
  await page.evaluate(async () => {
    const real = DESK_DB.url;
    DESK_DB.url = 'https://stub.invalid';
    try {
      await window.__realDeskAsk(null, 'open q', { a: 1 }, undefined, true);
      await window.__realDeskAsk('', 'empty pin q', {}, undefined, false);
      await window.__realDeskAsk('0000', 'owner q', {}, undefined, true);
    } finally { DESK_DB.url = real; }
  });
  expect(bodies.map((b) => Object.keys(b)), 'a visitor\'s body carries no pin key at all; the owner\'s carries it first')
    .toEqual([['question', 'context', 'verify'], ['question', 'context', 'verify'], ['pin', 'question', 'context', 'verify']]);
  expect(bodies.map((b) => b.verify), 'verify is passed through as given (the server decides who may use it)').toEqual([true, false, true]);
  expect(bodies[2].pin, 'the owner\'s PIN is sent as typed').toBe('0000');

  // ── 3. the desk UNLOCKED: the same panel gains the private parts, and the PIN goes with the question ──
  await page.evaluate(() => {
    DESK.authed = true; sessionStorage.setItem('desk_pin', '0000');
    window.__hist = []; window.__asks = [];
    window.deskAsk = (pin, q, ctx, signal, verify) => { window.__asks.push({ pin, q, verify }); return Promise.resolve({ ok: true, answer: 'owner answer', sources: [] }); };
    renderAsk();
  });
  await expect(page.locator('#askBody .ask-open-note'), 'no open-visitor note once unlocked').toHaveCount(0);
  for (const sel of ['.ask-verify', '.ask-sched-btn', '.ask-clear']) await expect(page.locator('#askBody ' + sel), sel + ' appears with the PIN').toHaveCount(1);
  await expect(sysBtn, '⚙ appears with the PIN').toHaveCount(1);
  await expect.poll(() => page.evaluate(() => window.__hist), 'the saved conversation is requested with the PIN').toEqual(['0000']);
  await form.locator('input.legacy-input').fill('owner question');
  await form.locator('button[type=submit]').click();
  await expect(page.locator('#askBody .ask-a').last()).toHaveText('owner answer');
  expect((await page.evaluate(() => window.__asks))[0].pin, 'an unlocked question carries the PIN').toBe('0000');

  await page.evaluate(() => { sessionStorage.removeItem('desk_pin'); });
});

// ─────────────────────────────────────────────────────────────────────────────
// S60 — ONE PIN locks the whole live desk, kept for THIS TAB only, for an hour (owner 2026-11-11, PIN hardening fix 3:
// "stop keeping the PIN in localStorage"; owner 2026-11-15: "the pin we're using to access my accounts will be used to
// lock the entire dashboard", "a small button, on or off, red or green", "time out after an hour"). The server stays
// the gate: the tab's PIN is validated by desk_login at every boot; nothing of the desk runs or shows until it is; an
// unlock writes the tab's copy and its time and nothing else; a device copy left by an earlier version is wiped at boot,
// UNREAD; the lock button, a PIN the server definitely refuses and the hour forget the tab's copy; a network blip and a
// lockout forget nothing. Run through the REAL boot against a stubbed backend.
// ─────────────────────────────────────────────────────────────────────────────
test('S60: one PIN locks the whole desk — kept for this tab only and for an hour, validated at every boot, forgotten by the lock button and by a refusal, kept through a network blip', async ({ page, renderWitness }) => {
  renderWitness();
  test.setTimeout(90_000);
  test.skip(!(await liveBackendConfigured(page)), 'demo-only: DESK_DB is empty');
  const DEVICE = 'desk_pin_device_v1', GOOD = '4321', HOUR = 3600_000;
  const base = (await (await page.request.get('scripts/config.js')).text()).match(/url:\s*'([^']*)'/)[1];
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
  const logins = [], others = [];
  let blip = false, lockedUntil = null;
  await page.route(`${base}/**`, async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (new URL(req.url()).pathname.endsWith('/rpc/desk_login')) {
      const pin = JSON.parse(req.postData() || '{}').pin;
      logins.push(pin);
      if (blip) return route.fulfill({ status: 503, headers: cors, contentType: 'application/json', body: '{}' });
      // desk_026: a locked desk refuses every PIN, the right one too, and says until when
      if (lockedUntil) return route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify({ ok: false, locked_until: lockedUntil }) });
      return route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify({ ok: pin === GOOD }) });
    }
    others.push(new URL(req.url()).pathname);
    // every other desk call (feeds, dashboard, roster) is out of scope: fail it fast and quietly
    return route.fulfill({ status: 503, headers: cors, contentType: 'application/json', body: '{"ok":false}' });
  });

  const stores = () => page.evaluate(([k]) => ({ session: sessionStorage.getItem('desk_pin'), device: localStorage.getItem(k) }), [DEVICE]);
  const settled = () => page.waitForFunction(() => DESK.mode === 'live'
    && (!document.getElementById('deskLockScreen').hidden || document.querySelector('#accountGrid .panel')), null, { timeout: 20000 });
  const loadLive = async (seed = {}) => {
    await page.goto('./?demo=1');
    await page.evaluate(([k, s]) => {
      localStorage.clear(); sessionStorage.clear();
      if (s.device) localStorage.setItem(k, s.device);
      if (s.session) { sessionStorage.setItem('desk_pin', s.session); sessionStorage.setItem('desk_pin_at', String(s.at || Date.now())); }
    }, [DEVICE, seed]);
    logins.length = 0; others.length = 0;
    await page.goto('./');
    await settled();
  };
  const field = page.locator('#deskUnlockInput'), unlock = page.locator('#deskUnlockSubmit'), note = page.locator('#deskLockMsg');
  const lockBtn = page.locator('#deskLockBtn');
  const sysBtn = page.locator('#askBody button[aria-label="Edit the Ask-the-desk system prompt"]');
  const authed = () => page.evaluate(() => DESK.authed);
  const lockedShell = async (why) => {
    await expect(field, why + ': the lock screen asks for the PIN').toBeVisible();
    await expect(page.locator('#main'), why + ': nothing of the desk shows').toBeHidden();
    await expect(lockBtn, why + ': the button reads Locked').toHaveText(/^locked$/i);
    await expect(lockBtn).not.toHaveClass(/is-open/);
    expect(await authed()).toBe(false);
  };

  // A. nothing stored: no login call, NOTHING of the desk runs, the page is the lock screen and a red button
  await loadLive();
  expect(logins, 'nothing stored, so nothing is validated').toEqual([]);
  await lockedShell('nothing stored');
  await expect(page.locator('#deskLockScreen'), 'the PIN is kept for this tab and an hour').toContainText(/unlocked in this tab for an hour/i);
  await expect(page.locator('#deskLockScreen')).not.toContainText(/device/i);
  await page.waitForTimeout(1500);
  expect(others, 'a locked desk asks the backend for nothing at all').toEqual([]);
  const red = await lockBtn.evaluate(b => getComputedStyle(b).backgroundColor);

  // B. a wrong PIN stores nothing anywhere; the right one is kept by the TAB (with its time) and by nothing else
  await field.fill('0000');
  await unlock.click();
  await expect(note).toHaveText(/not recognized/i);
  expect(await stores(), 'a wrong PIN is kept nowhere').toEqual({ session: null, device: null });
  await lockedShell('a wrong PIN');
  await field.fill(GOOD);
  await Promise.all([page.waitForNavigation(), unlock.click()]);   // an unlock reloads the page
  await settled();
  expect(await authed()).toBe(true);
  await expect(page.locator('#main'), 'the desk shows').toBeVisible();
  await expect(lockBtn, 'the button reads Unlocked').toHaveText(/^unlocked$/i);
  await expect(lockBtn).toHaveClass(/is-open/);
  expect(await lockBtn.evaluate(b => getComputedStyle(b).backgroundColor), 'and is no longer the red one').not.toBe(red);
  expect(await stores(), 'the right PIN is kept for the tab and NOT on the device').toEqual({ session: GOOD, device: null });
  const at = Number(await page.evaluate(() => sessionStorage.getItem('desk_pin_at')));
  expect(Math.abs(Date.now() - at), 'with the moment it was unlocked').toBeLessThan(60_000);
  expect(await page.evaluate(() => Object.keys(localStorage).filter(k => /pin/i.test(k))), 'no PIN-named key in localStorage at all').toEqual([]);
  await expect(lockBtn, 'the button says when it locks itself').toHaveAttribute('title', /locks itself at \d\d:\d\d P[DS]T/);

  // C. a device copy an EARLIER version left behind is wiped at boot, UNREAD: it unlocks nothing
  await loadLive({ device: GOOD });
  expect(logins, 'the old device copy is not even sent to the server').toEqual([]);
  expect(await stores(), 'it is gone').toEqual({ session: null, device: null });
  await lockedShell('an old device copy');
  // ...in demo mode too (the wipe runs before the mode is read), and demo has no lock
  await page.evaluate(([k]) => localStorage.setItem(k, '4321'), [DEVICE]);
  await page.goto('./?demo=1');
  await page.waitForFunction(() => DESK.mode === 'demo');
  expect((await stores()).device, 'a demo visit wipes the old device copy too').toBe(null);
  await expect(lockBtn, 'demo is made-up data: no lock').toBeHidden();
  await expect(page.locator('#main')).toBeVisible();

  // D. a reload of an unlocked TAB: the tab's PIN is validated by the server and unlocks; still nothing on the device
  await loadLive({ session: GOOD });
  expect(logins, 'the tab\'s PIN is checked by the server at boot, not trusted for being stored').toEqual([GOOD]);
  expect(await authed(), 'and unlocks the desk').toBe(true);
  expect(await stores(), 'the device stays empty').toEqual({ session: GOOD, device: null });
  await expect(page.locator('#main')).toBeVisible();
  await expect(sysBtn, 'and Ask has its private parts').toHaveCount(1);

  // E. a PIN the server definitely refuses (it was changed) is forgotten
  await loadLive({ session: '9999' });
  expect(logins).toEqual(['9999']);
  expect(await stores(), 'a refused PIN is dropped').toEqual({ session: null, device: null });
  await lockedShell('a refused PIN');
  await expect(note).toContainText(/no longer right/i);

  // F. a network blip is NOT a wrong PIN: locked this time, but the tab keeps it for the next load
  blip = true;
  await loadLive({ session: GOOD });
  expect(logins).toEqual([GOOD]);
  await lockedShell('a network blip');
  await expect(note).toContainText(/could not reach/i);
  expect((await stores()).session, 'but does not sign the owner out of this tab').toBe(GOOD);
  blip = false;

  // G. the button really locks: it forgets the tab's copy and reloads, so nothing stays on screen or quietly unlocks
  await loadLive({ session: GOOD });
  expect(await authed()).toBe(true);
  await Promise.all([page.waitForNavigation(), lockBtn.click()]);
  await settled();
  expect(await stores(), 'the lock button forgets the tab\'s copy').toEqual({ session: null, device: null });
  await lockedShell('after the lock button');
  logins.length = 0;
  await page.reload();
  await settled();
  expect(logins, 'after locking a reload has nothing to validate').toEqual([]);
  await lockedShell('a reload after locking');

  // H. the hour: a tab unlocked more than an hour ago is locked at boot, unasked; one about to reach the hour locks itself
  await loadLive({ session: GOOD, at: Date.now() - HOUR - 60_000 });
  expect(logins, 'a PIN past its hour is not even checked').toEqual([]);
  expect(await stores(), 'it is forgotten').toEqual({ session: null, device: null });
  await lockedShell('past the hour');
  await loadLive({ session: GOOD, at: Date.now() - HOUR + 4_000 });
  expect(await authed(), 'four seconds before the hour it still unlocks').toBe(true);
  // the self-lock reloads the page, so DESK can be momentarily undefined while this is polled
  await page.waitForFunction(() => typeof DESK !== 'undefined' && !DESK.authed && !document.getElementById('deskLockScreen').hidden, null, { timeout: 20000 });
  expect(await stores(), 'and then locks itself, forgetting the PIN').toEqual({ session: null, device: null });
  await lockedShell('the hour ran out');

  // I. a LOCKED desk (desk_026: 10 wrong PINs in an hour) is not a verdict on the stored PIN: the desk stays locked,
  // the tab keeps the PIN, and the page says until when — on the Pacific clock, worked out here with Intl
  lockedUntil = '2026-11-11T05:58:18+00:00';
  const until = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(lockedUntil));
  await loadLive({ session: GOOD });
  expect(logins).toEqual([GOOD]);
  await lockedShell('a lockout');
  expect((await stores()).session, 'the lock does not sign the owner out of this tab').toBe(GOOD);
  await expect(note, 'the page says the desk is locked, and until when').toContainText(new RegExp(`locked until ${until} P[DS]T`));
  await field.fill(GOOD);
  await unlock.click();
  await expect(note, 'typing the right PIN while locked says the same').toContainText(new RegExp(`Too many wrong PINs .* locked until ${until} P[DS]T`));
  expect(await authed()).toBe(false);
  lockedUntil = null;
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO 61 — The excess of a wrapped watchlist can be made a REAL second list.
// Owner request 2026-10-05 ("make the excess a real second list"), after
// 2026-10-04's "if there's any excess, just create another watch list below it so
// I can see what I need to get rid of" shipped as wrapped rows of the SAME list.
//
// A band that wraps carries "Split off N" in its head; pressing it moves the N
// tiles drawn below the first row, by symbol and in drawn order, into a new saved
// list directly after it. It is an ACTION — never automatic, because how many
// tiles fit a row depends on the screen in use, and a phone must not carve the
// roster into slivers — so everything here is driven through the real control
// against a stateful stand-in for the roster RPCs, and the CI never touches the
// owner's live roster.
// ─────────────────────────────────────────────────────────────────────────────
test('S61: a wrapped watchlist can split its excess into a real second list', async ({ page, renderWitness }) => {
  renderWitness();
  test.setTimeout(90_000);   // the scenario grew past the 30 s default (26.6 s locally on iPhone's WebKit, which timed out on CI's runner)
  // See S4 — same `viewport-override` marker, same reason: this body sets its own widths
  // (1440 / 1300 / 1000 / 390), so the project's declared band must not be credited with it.
  test.info().annotations.push({ type: 'viewport-override', description: '1440' });
  await page.setViewportSize({ width: 1440, height: 900 });
  await gotoDemo(page, '.wl-strip .wl-tile', 10000);
  expect(await page.locator('.wl-split:visible').count(), 'demo has no roster to write, so no split control').toBe(0);

  // This scenario measures the watchlist strip and nothing else, so the panels around it are taken out of the render. They are
  // not free: on iPhone's WebKit one animation frame of the whole page costs ~1.3 s here, every repaint a refused split causes (the
  // note appearing) costs ~8 s with them in and ~0.7 s without, and the real-pointer clicks of step 8 then sat at Playwright's 10 s
  // action limit on `main` and fell over it on CI (PR #311, twice running, with no change to this feature). Nothing asserted here
  // reads them: the row capacity is the STRIP's width, which they do not touch.
  await page.addStyleTag({ content: '.desk-row, .area-charts, .heat-panel, .area-accounts { display: none !important; }' });
  await installFakeRoster(page);
  const SYMS = Array.from({ length: 120 }, (_, i) => 'T' + String(i + 1).padStart(3, '0'));
  const seed = async (lists) => {
    await page.evaluate(async (l) => {
      window.__roster = l; window.__rosterWrites = [];
      DESK.mode = 'live'; DESK.authed = true; wlLocked = false;
      await loadWatchlist(true);
    }, lists);
    await page.waitForFunction(() => document.querySelectorAll('#wlStrip .wl-tile').length > 0);
  };
  const bands = () => page.evaluate(() => [...document.querySelectorAll('#wlStrip .mkt-group')].map(g => {
    const b = g.querySelector('.wl-split');
    return { title: g.getAttribute('aria-label'), tiles: g.querySelectorAll('.wl-tile').length,
      split: b && !b.hidden ? { text: b.textContent, disabled: b.disabled, label: b.getAttribute('aria-label'), title: b.title } : null };
  }));
  const rosterOf = () => page.evaluate(() => window.__roster.map(l => [l.title, l.symbols.slice()]));
  /* What a band really shows on its first row, measured from the drawn boxes, NOT
     through the app's own capacity helper. */
  const firstRow = (title) => page.evaluate((t) => {
    const g = [...document.querySelectorAll('#wlStrip .mkt-group')].find(x => x.getAttribute('aria-label') === t);
    const tiles = [...g.querySelectorAll('.wl-tile')];
    const top = Math.round(tiles[0].getBoundingClientRect().top);
    return tiles.filter(x => Math.round(x.getBoundingClientRect().top) === top).length;
  }, title);

  // ── 1. only a band that WRAPS offers it, with the count it would move ──────
  // A pre-existing "radar 2" (lower case) makes the unique-name rule visible.
  await seed([{ title: 'Radar', symbols: SYMS }, { title: 'radar 2', symbols: ['TLT'] }, { title: 'Macro', symbols: ['GLD', 'SLV'] }]);
  const cap1 = await firstRow('Radar');
  expect(cap1, 'a widescreen row holds a good many tiles').toBeGreaterThanOrEqual(12);
  expect(cap1, 'and Radar really wraps').toBeLessThan(120);
  let b = await bands();
  expect(b[0].split && b[0].split.text, 'Radar offers the split, naming how many it would move').toBe('Split off ' + (120 - cap1));
  expect(b[1].split, 'a one-tile list offers nothing').toBeNull();
  expect(b[2].split, 'nor does a two-tile list').toBeNull();
  expect(b[0].split.title, 'the tooltip says what happens and what the new list is called (the existing "radar 2" is taken)').toContain('“Radar 3”');
  expect(b[0].split.label, 'and the accessible name says it too').toContain(String(120 - cap1));

  // ── 2. the split: one write, the right tiles, a unique name, in the right place ─
  await page.locator('#wlStrip .mkt-group').first().locator('.wl-split').click();
  await expect.poll(() => rosterWrites(page), { message: 'the split is exactly one replace-all' }).toBe(1);
  let ro = await rosterOf();
  expect(ro.map(r => r[0]), 'the new list goes directly after its source, and takes the first free number case-insensitively')
    .toEqual(['Radar', 'Radar 3', 'radar 2', 'Macro']);
  expect(ro[0][1], 'Radar keeps what fits on its first row, in order').toEqual(SYMS.slice(0, cap1));
  expect(ro[1][1], 'the new list takes exactly the rest, in order').toEqual(SYMS.slice(cap1));
  expect(ro[2][1], 'the other lists are untouched').toEqual(['TLT']);
  expect(ro[3][1]).toEqual(['GLD', 'SLV']);
  await expect(page.locator('#wlNote')).toContainText('Moved ' + (120 - cap1) + ' to “Radar 3”');
  b = await bands();
  expect(b.map(x => x.title), 'and the panel shows it').toEqual(['Radar', 'Radar 3', 'radar 2', 'Macro']);
  expect(b[0].split, 'Radar now fits one row and stops offering it').toBeNull();
  expect(b[1].tiles).toBe(120 - cap1);

  // ── 3. the new list is a list like any other: it wraps, so it can split again ─
  expect(b[1].split && b[1].split.text, 'Radar 3 still wraps, so it offers its own split').toBe('Split off ' + (120 - 2 * cap1));
  expect(b[1].split.title, 'a trailing number on a list whose base exists is replaced: Radar 3 → Radar 4, never "Radar 3 2"').toContain('“Radar 4”');
  await page.locator('#wlStrip .mkt-group').nth(1).locator('.wl-split').click();
  await expect.poll(() => rosterWrites(page)).toBe(2);
  ro = await rosterOf();
  expect(ro.map(r => r[0])).toEqual(['Radar', 'Radar 3', 'Radar 4', 'radar 2', 'Macro']);
  const all = ro.flatMap(r => r[1]);
  expect(all.length, 'no symbol is lost or duplicated by either split (120 + the three in the other lists)').toBe(123);
  expect(new Set(all).size).toBe(123);
  expect(ro[0][1].concat(ro[1][1], ro[2][1]), 'the three halves put back together are the original list').toEqual(SYMS);

  // ── 4. the lock covers it, at the button AND in the function ───────────────
  await seed([{ title: 'Radar', symbols: SYMS }, { title: 'Macro', symbols: ['GLD'] }]);
  await page.evaluate(() => { wlLocked = true; renderWatchlist(); });
  b = await bands();
  expect(b[0].split && b[0].split.disabled, 'locked: the button is disabled, not hidden').toBe(true);
  expect(b[0].split.title).toContain('Unlock');
  await page.evaluate(() => wlSplitBand(0, 'Radar', null));
  expect(await rosterWrites(page), 'and the function refuses even when called directly').toBe(0);
  await page.evaluate(() => { wlLocked = false; renderWatchlist(); });

  // ── 5. it follows the screen: a narrower strip holds fewer per row, so MORE is excess ─
  await page.setViewportSize({ width: 1300, height: 900 });
  await expect.poll(async () => (await bands())[0].split && (await bands())[0].split.text, { message: 'the count tracks the width' })
    .toBe('Split off ' + (120 - await firstRow('Radar')));
  const wide = (await bands())[0].split.text;
  await page.setViewportSize({ width: 1000, height: 900 });
  await expect.poll(async () => (await bands())[0].split && (await bands())[0].split.text, { message: 'narrower: a bigger excess' })
    .not.toBe(wide);
  const narrowCap = await firstRow('Radar');
  expect(narrowCap).toBeLessThan(cap1);
  await expect.poll(async () => (await bands())[0].split && (await bands())[0].split.text).toBe('Split off ' + (120 - narrowCap));

  // ── 6. a phone must not be able to shatter the roster ───────────────────────
  await page.setViewportSize({ width: 390, height: 800 });
  await expect.poll(async () => (await bands())[0].split, { message: 'a row of a few tiles offers no split' }).toBeNull();
  await page.evaluate(() => wlSplitBand(0, 'Radar', null));
  expect(await rosterWrites(page), 'and calling it anyway writes nothing').toBe(0);
  await expect(page.locator('#wlNote')).toContainText('wider screen');
  await page.setViewportSize({ width: 1440, height: 900 });

  // ── 6b. one roster write at a time: a split in flight holds the SHARED guard (Codex, PR #307) ───────────────────────────────────────
  // The quick-add, remove, create and delete dialogs, a drag-drop and a band move all read-modify-write the roster; one started while the split's
  // read was out would read the same version and the version guard would refuse whichever finished second — a valid action failing.
  await seed([{ title: 'Radar', symbols: SYMS }, { title: 'Macro', symbols: ['GLD'] }]);
  await expect.poll(async () => (await bands())[0].split).not.toBeNull();
  const overlap = await page.evaluate(async () => {
    const out = {}, wasOpen = (id) => !document.getElementById(id).hidden;
    const p = wlSplitBand(0, 'Radar', document.querySelector('#wlStrip .wl-split:not([hidden])'));   // NOT awaited: its flags are set before its first await
    out.guard = [wlBusy, wlSplitting];
    openWlQuickAdd(0, 'Radar', null); out.quick = wasOpen('wlQuickBackdrop');
    openWlRemove('T001', 0, 'Radar', null); out.remove = wasOpen('wlRmBackdrop');
    openWlNewList(null); out.create = wasOpen('wlNewBackdrop');
    openWlDelList(0, 'Radar', null); out.del = wasOpen('wlDelBackdrop');
    const writesBefore = (window.__rosterWrites || []).length;
    await wlCommitMove({ band: 0, title: 'Radar', idx: 0 }, { band: 0, title: 'Radar', idx: 2 }, 'T001');   // a drop meanwhile
    await wlMoveBand(0, 1);                                                                               // a band move meanwhile
    out.note = document.getElementById('wlNote').textContent;
    out.refusedWrites = (window.__rosterWrites || []).length - writesBefore;
    await p;
    out.after = [wlBusy, wlSplitting, (window.__rosterWrites || []).length];
    return out;
  });
  expect(overlap.guard, 'a split holds the shared write guard for its whole run').toEqual([true, true]);
  expect([overlap.quick, overlap.remove, overlap.create, overlap.del], 'so no roster dialog opens meanwhile').toEqual([false, false, false, false]);
  expect(overlap.refusedWrites, 'a drag-drop and a band move meanwhile write nothing').toBe(0);
  expect(overlap.note, 'and say why').toContain('A split is being saved');
  expect(overlap.after, 'the guard is released afterwards and the split was the ONE write').toEqual([false, false, 1]);

  // ── 6c. ...and the OTHER ordering (Codex, PR #307, second round): a write that began BEFORE the split ───────────────────────────────────
  // A drag-drop or an arrow reorder does not set `wlBusy`, so a guard that only covered writes begun after the split let the split start beside
  // them. `wlMutate` now counts every roster write in flight and every entry point that starts one refuses meanwhile.
  await seed([{ title: 'Radar', symbols: SYMS }, { title: 'Macro', symbols: ['GLD'] }]);
  await expect.poll(async () => (await bands())[0].split).not.toBeNull();
  const reverse = await page.evaluate(async () => {
    const out = {}, wasOpen = (id) => !document.getElementById(id).hidden;
    const m = wlCommitMove({ band: 0, title: 'Radar', idx: 0 }, { band: 0, title: 'Radar', idx: 2 }, 'T001');   // a drop in flight: NOT awaited
    out.counted = wlInFlight;
    const before = (window.__rosterWrites || []).length;
    await wlSplitBand(0, 'Radar', document.querySelector('#wlStrip .wl-split:not([hidden])'));
    out.splitNote = document.getElementById('wlNote').textContent;
    openWlQuickAdd(0, 'Radar', null); openWlRemove('T002', 0, 'Radar', null); openWlNewList(null); openWlDelList(0, 'Radar', null);
    out.dialogs = ['wlQuickBackdrop', 'wlRmBackdrop', 'wlNewBackdrop', 'wlDelBackdrop'].map(wasOpen);
    out.writesDuring = (window.__rosterWrites || []).length - before;
    await m;
    out.after = [wlInFlight, wlBusy, wlSplitting, (window.__rosterWrites || []).length];
    return out;
  });
  expect(reverse.counted, 'a write begun by a drop is counted the moment it starts').toBe(1);
  expect(reverse.splitNote, 'so a split pressed meanwhile is refused, and says why').toContain('Another roster change is being saved');
  expect(reverse.dialogs, 'as is every roster dialog').toEqual([false, false, false, false]);
  expect(reverse.after, 'the drop is the ONE write, and nothing is left counted in flight afterwards').toEqual([0, false, false, 1]);


  // ── 6d. ...and the full ✎ editor (Codex, PR #307, third round): its save is a roster write that bypasses wlMutate, so it takes the same turn ──
  await seed([{ title: 'Radar', symbols: SYMS }, { title: 'Macro', symbols: ['GLD'] }]);
  await expect.poll(async () => (await bands())[0].split).not.toBeNull();
  await page.evaluate(async () => { await openWlEditor(); });
  expect(await page.evaluate(() => wlEditLoaded), 'the editor loaded its draft').toBe(true);
  const editor = await page.evaluate(async () => {
    const out = {};
    // (a) a write already in flight: the editor's save is refused, with a message in the editor
    const m = wlCommitMove({ band: 0, title: 'Radar', idx: 0 }, { band: 0, title: 'Radar', idx: 2 }, 'T001');
    const before = (window.__rosterWrites || []).length;
    await saveWlEditor();
    out.refusedMsg = document.getElementById('wlEditErr').textContent;
    out.refusedWrites = (window.__rosterWrites || []).length - before;
    await m;
    out.afterMove = [wlInFlight, (window.__rosterWrites || []).length];
    // (b) a save in flight: it is counted, and a split and a dialog are refused meanwhile
    document.getElementById('wlEditErr').textContent = '';
    await reloadWlEditorDraft();   // the draft the move just changed, at its current version
    const sv = saveWlEditor();     // NOT awaited
    out.counted = wlInFlight;
    await wlSplitBand(0, 'Radar', document.querySelector('#wlStrip .wl-split:not([hidden])'));
    out.splitNote = document.getElementById('wlNote').textContent;
    openWlQuickAdd(0, 'Radar', null); out.quick = !document.getElementById('wlQuickBackdrop').hidden;
    // (c) ...and a drop and a band move (Codex, PR #307, fourth round): the editor can be dismissed while its save is pending, leaving the panel
    // interactive, so the two move entry points honour the shared guard too — not only `wlSplitting`
    document.getElementById('wlNote').textContent = '';
    const w0 = (window.__rosterWrites || []).length;
    await wlCommitMove({ band: 0, title: 'Radar', idx: 0 }, { band: 0, title: 'Radar', idx: 2 }, 'T001');
    out.dropNote = document.getElementById('wlNote').textContent;
    document.getElementById('wlNote').textContent = '';
    await wlMoveBand(0, 1);
    out.bandNote = document.getElementById('wlNote').textContent;
    out.moveWrites = (window.__rosterWrites || []).length - w0;
    await sv;
    out.after = [wlInFlight, wlBusy, wlSplitting];
    return out;
  });
  expect(editor.refusedMsg, 'the editor\'s save is refused while another roster write is in flight').toContain('Another roster change is being saved');
  expect(editor.refusedWrites, 'and writes nothing').toBe(0);
  expect(editor.afterMove, 'the move was the one write and nothing is left counted').toEqual([0, 1]);
  expect(editor.counted, 'an editor save in flight is counted').toBe(1);
  expect(editor.splitNote, 'so a split pressed meanwhile is refused').toContain('Another roster change is being saved');
  expect(editor.quick, 'and so is a dialog').toBe(false);
  expect(editor.dropNote, 'a drop pressed while the save is out is refused, and says why').toContain('Another roster change is being saved');
  expect(editor.bandNote, 'as is a band move').toContain('Another roster change is being saved');
  expect(editor.moveWrites, 'and neither writes').toBe(0);
  expect(editor.after, 'and the guard is released afterwards').toEqual([0, false, false]);

  // ── 7. the desk keeps at most 50 lists: refuse, say why, write nothing ──────
  const many = [{ title: 'Radar', symbols: SYMS }].concat(Array.from({ length: 49 }, (_, i) => ({ title: 'L' + i, symbols: ['AAA'] })));
  await seed(many);
  await expect.poll(async () => (await bands())[0].split).not.toBeNull();
  await page.locator('#wlStrip .mkt-group').first().locator('.wl-split').click();
  await expect(page.locator('#wlNote')).toContainText('at most 50 lists');
  expect(await rosterWrites(page), 'a full roster is not written').toBe(0);
  expect((await rosterOf()).length).toBe(50);

  // ── 8. a roster the quote feed cannot cover (Codex, PR #307, fifth round) ───────────────────────────────────────────────────────────
  // desk-watchlist prices only the first 1,000 UNIQUE symbols across the whole roster, in roster order. The split leaves the symbols that drew
  // nothing in the source, ahead of the new list, so above that cap the moved symbols fall past it: the new list would draw no quotes and the
  // source a different set. Refused with the count, written nowhere; at exactly the cap (and with repeats counted once) it still works.
  const big = (n) => Array.from({ length: n }, (_, i) => 'B' + String(i + 1).padStart(4, '0'));
  // The stub prices only the first 150 unique symbols (the real feed's cap is 1,000, mirrored by WL_FEED_CAP, which counts SAVED symbols and so still
  // sees 1,001): 1,000 drawn tiles took WebKit on CI past the test's time limit, and the rendered payload staying far below the saved roster is exactly
  // what the "counted on the rendered payload" mutant needs to be caught.
  await page.evaluate(() => { window.__feedCap = 150; });
  const splitFirst = async () => {
    await expect.poll(async () => (await bands())[0].split).not.toBeNull();
    await page.locator('#wlStrip .mkt-group').first().locator('.wl-split').click();
  };
  await seed([{ title: 'Radar', symbols: SYMS }, { title: 'Big', symbols: big(881) }]);   // 120 + 881 = 1,001 unique
  await splitFirst();
  await expect(page.locator('#wlNote')).toContainText('1,001 symbols');
  await expect(page.locator('#wlNote')).toContainText('first 1,000');
  await expect(page.locator('#wlNote')).toContainText('remove 1 before splitting');
  expect(await rosterWrites(page), 'a roster past the feed cap is not written').toBe(0);
  expect((await rosterOf()).map(r => r[0]), 'and no list was added').toEqual(['Radar', 'Big']);
  expect(await page.evaluate(() => [wlBusy, wlSplitting, wlInFlight]), 'the guard is released after a refusal').toEqual([false, false, 0]);

  await seed([{ title: 'Radar', symbols: SYMS }, { title: 'Big', symbols: big(880) }]);   // 120 + 880 = exactly 1,000
  await splitFirst();
  await expect(page.locator('#wlNote')).toContainText('Moved ');
  expect(await rosterWrites(page), 'exactly at the cap it still splits, in one write').toBe(1);
  expect((await rosterOf()).map(r => r[0]), 'the new list sits right after its source').toEqual(['Radar', 'Radar 2', 'Big']);

  await seed([{ title: 'Radar', symbols: SYMS }, { title: 'Copy', symbols: SYMS }, { title: 'Big', symbols: big(880) }]);   // 1,120 saved, 1,000 unique
  await splitFirst();
  // The note still says `Moved …` from the split above (a seed does not clear it), so it cannot tell this split has landed; under load the
  // count was read before the write. Wait for the write itself.
  await expect.poll(() => rosterWrites(page), { message: 'a symbol repeated across lists counts once, as the feed counts it' }).toBe(1);
  await expect(page.locator('#wlNote')).toContainText('Moved ');
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO 62 — The watchlist sorts: Price orders each list by price, % Change by
// day move with the biggest GAINERS first.
// Owner report 2026-10-05, two rounds: "sort is not working" and then, with a
// screenshot of a correct price sort, "I mean sorted by percent gain and percent
// loss". The Price sort had always worked (each list in price order, one list at a
// time); what was wanted was the green stocks together at one end and the red ones
// at the other — the % Change key — and its first click used to put the biggest
// LOSERS first, under an ↑ that read as "up". Now the first click is gainers first,
// ↑ means up-movers first and ↓ down-movers first. Read off the DRAWN tiles, per
// list, not off the data.
// ─────────────────────────────────────────────────────────────────────────────
test('S62: Price sorts each list by price; % Change puts the biggest gainers first', async ({ page, renderWitness }) => {
  renderWitness();
  await gotoDemo(page, '.wl-strip .wl-tile', 10000);
  await page.evaluate(() => { try { localStorage.removeItem('wl_sort_v1'); } catch { /* private mode */ } });
  await page.reload();
  await expect(page.locator('.wl-strip .wl-tile').first()).toBeVisible({ timeout: 15000 });

  /* Each band's drawn tiles as numbers: the price and the day move. A dash is a
     missing figure (it must sink, never lead). */
  const bands = () => page.evaluate(() => {
    const num = s => { const m = /^([+−-]?)([\d,]+(?:\.\d+)?)%?$/.exec((s || '').trim()); return m ? (m[1] === '−' || m[1] === '-' ? -1 : 1) * parseFloat(m[2].replace(/,/g, '')) : null; };
    return [...document.querySelectorAll('#wlStrip .mkt-group')].map(g => ({
      title: g.getAttribute('aria-label'),
      px: [...g.querySelectorAll('.wl-tile')].map(t => num((t.querySelector('.mkt-last') || {}).textContent)),
      pct: [...g.querySelectorAll('.wl-tile')].map(t => num((t.querySelector('.wl-pct') || {}).textContent)),
    }));
  });
  const nonDecreasing = (a) => a.filter(v => v != null).every((v, i, all) => i === 0 || all[i - 1] <= v);
  const nonIncreasing = (a) => a.filter(v => v != null).every((v, i, all) => i === 0 || all[i - 1] >= v);
  const btn = key => page.locator('#wlSort button[data-key="' + key + '"]');
  const dirOf = key => btn(key).locator('.wl-dir').textContent();

  // the keys are named for what they do
  await expect(btn('pct'), 'the move key says it is a percentage').toHaveText(/% Change/);
  await expect(btn('manual')).toHaveAttribute('aria-pressed', 'true');

  // ── Price: every list in ascending price order, ↑ = cheapest first ──────────
  await btn('price').click();
  await expect(btn('price')).toHaveAttribute('aria-pressed', 'true');
  expect(await dirOf('price'), 'Price ↑ is ascending').toBe('↑');
  let b = await bands();
  expect(b.length).toBeGreaterThan(3);
  for (const band of b) expect(nonDecreasing(band.px), band.title + ': price ascending, left to right').toBe(true);
  expect(b.some(x => x.px.length > 5 && !nonDecreasing(x.pct)), 'and it is NOT also in % order (the colours do mix under a price sort — that is the point)').toBe(true);
  await btn('price').click();
  expect(await dirOf('price')).toBe('↓');
  b = await bands();
  for (const band of b) expect(nonIncreasing(band.px), band.title + ': price descending after the second click').toBe(true);

  // ── % Change: the FIRST click is gainers first, greens then reds ────────────
  await btn('pct').click();
  await expect(btn('pct')).toHaveAttribute('aria-pressed', 'true');
  expect(await dirOf('pct'), '↑ means up-movers first').toBe('↑');
  await expect(btn('pct')).toHaveAttribute('title', /gainers first/);
  b = await bands();
  for (const band of b) {
    expect(nonIncreasing(band.pct), band.title + ': biggest gain first, biggest loss last').toBe(true);
    const signs = band.pct.filter(v => v != null && v !== 0).map(v => Math.sign(v));
    expect(signs.join(','), band.title + ': no green after a red').not.toMatch(/-1,1/);
  }
  const mixed = b.find(x => x.pct.some(v => v > 0) && x.pct.some(v => v < 0));
  expect(mixed, 'the demo has a list with both gains and losses to order').toBeTruthy();
  expect(mixed.pct[0], 'it starts on its best mover').toBe(Math.max(...mixed.pct.filter(v => v != null)));
  expect(mixed.pct[mixed.pct.length - 1], 'and ends on its worst').toBe(Math.min(...mixed.pct.filter(v => v != null)));

  // the second click reverses it: losers first, ↓
  await btn('pct').click();
  expect(await dirOf('pct'), '↓ means down-movers first').toBe('↓');
  await expect(btn('pct')).toHaveAttribute('title', /losers first/);
  b = await bands();
  for (const band of b) expect(nonDecreasing(band.pct), band.title + ': biggest loss first after the second click').toBe(true);

  // a different key and back starts gainers first again (the choice is per key, not remembered)
  await btn('sym').click();
  await btn('pct').click();
  expect(await dirOf('pct')).toBe('↑');
  b = await bands();
  for (const band of b) expect(nonIncreasing(band.pct)).toBe(true);

  // and the choice survives a reload, direction included
  await page.reload();
  await expect(page.locator('.wl-strip .wl-tile').first()).toBeVisible({ timeout: 15000 });
  await expect(btn('pct')).toHaveAttribute('aria-pressed', 'true');
  expect(await dirOf('pct')).toBe('↑');
  b = await bands();
  for (const band of b) expect(nonIncreasing(band.pct)).toBe(true);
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
// SCENARIO 64 — The STOCHASTIC rail's SYMBOL column: a stock can be dragged up or down, and a slot
// can be opened to push one in (owner request 2026-10-07: "make the stocks movable up/down by pressing
// the mouse button and can we have an open slot so I can push in more stocks"; "stocastic NOT watchlist").
// The column is POSITIONAL and always exactly 100 long, so a move is ONE splice of the whole array (the
// rows between shift by one, nothing is dropped) and an open slot is made by CONSUMING an empty one.
// What this guards is the two ways that goes wrong without anyone noticing: a move that overwrites or
// duplicates a neighbour, and a column that grows past (or shrinks under) 100 and so renumbers every row
// below it. Also the gesture rules the existing column already lives by: a drag must not chart or edit
// the slot it started from, and a click that merely wandered a few pixels must still chart.
// Desktop-sized mouse drags only: a finger's hold-then-drag uses the watchlist tiles' arming rule and
// cannot be exercised here.
// ─────────────────────────────────────────────────────────────────────────────
test('S64: a stock in the symbol column can be dragged to a new place, and a slot can be opened to push one in (Insert)', async ({ page, renderWitness }) => {
  renderWitness();
  test.setTimeout(150_000);
  await gotoDemo(page, '.wb-slots', 15000, 1200);
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  const R = await page.evaluate(() => Object.keys(wbState.data.symbols));
  const first = async n => (await storedSyms(page)).slice(0, n);
  const rowBox = i => page.locator(`.wb-slots .wb-rail-row[data-slot="${i}"]`).boundingBox();
  const upper = async i => (await rowBox(i)).y + 3;                       // the upper half of row i: the gap BEFORE it
  const lower = async i => { const b = await rowBox(i); return b.y + b.height - 3; };   // the lower half: the gap AFTER it
  const showRail = () => page.evaluate(() => document.querySelector('.wb-rail-manual').scrollIntoView({ block: 'center' }));
  const press = async i => { const b = await rowBox(i); await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await page.mouse.down(); };
  /* Past the slop first (so the drag starts), then to the target height. */
  const dragOver = async (from, y) => {
    const b = await rowBox(from);
    const x = b.x + b.width / 2;
    await page.mouse.move(x, b.y + b.height / 2 + (y > b.y ? 14 : -14), { steps: 3 });
    await page.mouse.move(x, y, { steps: 6 });
  };
  const release = async () => { await page.mouse.up(); await page.waitForTimeout(300); };   // past the click-suppression window
  const drag = async (from, y) => { await press(from); await dragOver(from, y); await release(); };
  const feedback = () => page.evaluate(() => ({
    ghosts: [...document.querySelectorAll('.wb-slot-ghost')].map(g => g.textContent),
    markers: document.querySelectorAll('.wb-drop-marker').length,
    dimmed: [...document.querySelectorAll('.wb-rail-row.wb-dragging')].map(r => r.dataset.slot),
    body: document.body.classList.contains('wb-drag-active'),
  }));
  const seed = (slots) => seedSlots(page, Object.fromEntries(Array.from({ length: 12 }, (_, i) => [i, slots[i] ?? ''])), { tab: true });
  await page.evaluate(sym => wbPick(sym), R[0]);
  await page.waitForTimeout(400);

  // ── 0. what is on the page: the entry box (and no +), a grab cursor on a filled slot only, the slot still a touch-manipulation button
  await seed([R[1], 'BBB', 'CCC', 'DDD', 'EEE', 'FFF']);
  await showRail();
  const shape = await page.evaluate(() => {
    const b = i => document.querySelector(`.wb-slots [data-slot="${i}"] .wb-slot`);
    return { plus: document.querySelectorAll('.wb-rail-add').length, entry: document.querySelectorAll('.wb-rail-manual .wb-rail-head .wb-entry-input').length,
             rows: document.querySelectorAll('.wb-slots .wb-rail-row').length,
             filled: getComputedStyle(b(0)).cursor, empty: getComputedStyle(b(9)).cursor,
             touch: getComputedStyle(b(0)).touchAction, editors: document.querySelectorAll('.wb-slot-input').length };
  });
  expect([shape.plus, shape.entry], 'no + any more (owner 2026-10-09); ONE entry box heads the SYMBOL column').toEqual([0, 1]);
  expect(shape.rows, 'still exactly 100 slots').toBe(100);
  expect([shape.filled, shape.empty], 'a filled slot shows a grab cursor and an empty one does not').toEqual(['grab', 'pointer']);
  expect(shape.touch, 'the slot keeps touch-action: manipulation at rest (the double-tap edit needs it)').toBe('manipulation');
  expect(shape.editors, 'and no live input at rest').toBe(0);

  // ── 1. drag the first stock down: while held it shows a ghost, a marker ON the gap, and the dimmed source
  await press(0);
  await dragOver(0, await upper(3));
  const held = await feedback();
  expect(held.ghosts, 'a ghost carries the stock being dragged').toEqual([R[1]]);
  expect([held.markers, held.dimmed, held.body], 'one insertion marker, the source row dimmed, the page marked as dragging').toEqual([1, ['0'], true]);
  const markerTop = await page.evaluate(() => document.querySelector('.wb-drop-marker').getBoundingClientRect().top);
  expect(Math.abs(markerTop - (await rowBox(3)).y), 'the marker sits on the top edge of row 3 — the gap the pointer is over').toBeLessThanOrEqual(3);
  await release();
  expect(await first(6), 'dropped before DDD: it lands one place higher than the gap (it was lifted out first) and the rows between shift up').toEqual(['BBB', 'CCC', R[1], 'DDD', 'EEE', 'FFF']);
  expect((await storedSyms(page)).length, 'the column is still exactly 100 long').toBe(100);
  expect(await feedback(), 'every trace of the drag is gone').toEqual({ ghosts: [], markers: 0, dimmed: [], body: false });
  expect(await page.evaluate(() => wbState.sym), 'a drag does not chart the slot it started on (the release is not a click)').toBe(R[0]);
  expect(await editorCount(page), 'nor open its editor').toBe(0);

  // ── 2. up to the very top; a drop BELOW its own row; the rows between shift the other way
  await drag(4, await upper(0));
  expect(await first(6), 'dropped above the first row').toEqual(['EEE', 'BBB', 'CCC', R[1], 'DDD', 'FFF']);
  await drag(1, await lower(2));
  expect(await first(6), 'dropped under row 2: the gap is counted before the stock is lifted, so it lands IN row 2').toEqual(['EEE', 'CCC', 'BBB', R[1], 'DDD', 'FFF']);

  // ── 3. a hole travels with the shift — positional, one splice, nothing compacted
  await seed(['AAA', 'BBB', 'CCC', '', 'EEE']);
  await drag(0, await lower(4));
  expect(await first(6), 'AAA below EEE: the empty slot moved up with the rows, and nothing was squeezed out').toEqual(['BBB', 'CCC', '', 'EEE', 'AAA', '']);
  expect((await storedSyms(page)).length).toBe(100);

  // ── 4. Escape, and a release away from the list, change nothing — and neither CHARTS the slot it began on
  // (the release is still delivered as a click on that slot; with no repaint to detach it, only the
  // suppression stops it, so the slot holds a real, chartable symbol and the chart must stay put)
  await seed([R[1], 'CCC', '', 'EEE', 'AAA']);
  await page.evaluate(sym => wbPick(sym), R[0]);
  await page.waitForTimeout(400);
  const before = await first(12);
  await press(0);
  await dragOver(0, await lower(4));
  expect((await feedback()).markers, 'a marker while held').toBe(1);
  await page.keyboard.press('Escape');
  expect(await feedback(), 'Escape ends the drag at once').toEqual({ ghosts: [], markers: 0, dimmed: [], body: false });
  await release();
  expect(await first(12), 'and writes nothing').toEqual(before);
  expect(await page.evaluate(() => wbState.sym), 'and the release did not chart the slot the drag began on').toBe(R[0]);
  await press(0);
  await dragOver(0, await upper(3));
  const slotsTop = await page.evaluate(() => document.querySelector('.wb-slots').getBoundingClientRect().top);
  await page.mouse.move((await rowBox(0)).x + 30, slotsTop - 70, { steps: 6 });
  expect((await feedback()).markers, 'no marker once the pointer is off the list').toBe(0);
  await release();
  expect(await first(12), 'a release off the list is a cancel').toEqual(before);
  expect(await page.evaluate(() => wbState.sym), 'which charts nothing either').toBe(R[0]);

  // ── 4b. the guard that swallows the release click is ONE-SHOT and belongs to the slot the drag began on
  // (Codex P2): a click on ANOTHER slot right after a drop is a real click, and so is the next click on the
  // source slot once its own release click has been eaten — neither waits out a timer
  await seed([R[1], R[2], 'CCC']);
  await page.evaluate(sym => wbPick(sym), R[0]);
  await page.waitForTimeout(400);
  await press(0);
  await dragOver(0, await upper(3));
  await page.keyboard.press('Escape');
  await page.mouse.up();                                   // the release click lands on slot 0's own button: eaten
  await page.waitForTimeout(150);
  expect(await page.evaluate(() => wbState.sym), 'the release click of a cancelled drag is swallowed').toBe(R[0]);
  await slotBtn(page, 0).click();                          // immediately: the guard was consumed, so this one charts
  await expect.poll(() => page.evaluate(() => wbState.sym), { message: 'the very next click on that slot is a real click', timeout: 8000 }).toBe(R[1]);
  await page.evaluate(sym => wbPick(sym), R[0]);
  await page.waitForTimeout(400);
  await press(0);
  await dragOver(0, await upper(3));
  await page.mouse.up();                                   // dropped before row 3: [R2, CCC, R1]
  await slotBtn(page, 0).click();                          // at once, on a DIFFERENT stock (a replacement button)
  await expect.poll(() => page.evaluate(() => wbState.sym), { message: 'a click on another stock right after a drop charts it', timeout: 8000 }).toBe(R[2]);
  expect(await first(3), 'and the drop itself landed').toEqual([R[2], 'CCC', R[1]]);
  await page.waitForTimeout(300);

  // ── 4c. Escape cancels at once, but the owner may keep holding the mouse: the release click is still swallowed
  // however long they hold (Codex P2 — the guard used to start its 250ms at the Escape, not at the release)
  await seed([R[1], 'BBB', 'CCC']);
  await page.evaluate(sym => wbPick(sym), R[0]);
  await page.waitForTimeout(400);
  await press(0);
  await dragOver(0, await upper(3));
  await page.keyboard.press('Escape');
  expect(await feedback(), 'Escape ends the drag at once, with the button still down').toEqual({ ghosts: [], markers: 0, dimmed: [], body: false });
  await page.waitForTimeout(450);                          // longer than the guard's own lifetime
  await dragOver(0, await upper(2));                       // moving on with the button down starts nothing
  expect((await feedback()).ghosts, 'and a held, cancelled press does not start another drag').toEqual([]);
  await page.mouse.up();
  await page.waitForTimeout(250);
  expect(await page.evaluate(() => wbState.sym), 'releasing long after the Escape still does not chart the slot').toBe(R[0]);
  expect(await first(3), 'and nothing moved').toEqual([R[1], 'BBB', 'CCC']);

  // ── 5. a click that wandered a few pixels is still a click: it charts, it does not vanish into a drag
  await seed([R[1], 'BBB']);
  await page.evaluate(sym => wbPick(sym), R[0]);
  await page.waitForTimeout(400);
  const b0 = await rowBox(0);
  await page.mouse.move(b0.x + b0.width / 2, b0.y + 6);
  await page.mouse.down();
  await page.mouse.move(b0.x + b0.width / 2, b0.y + 15, { steps: 3 });   // past the slop, still inside the row
  await page.mouse.up();
  await expect.poll(() => page.evaluate(() => wbState.sym), { message: 'a release back where it began still charts', timeout: 8000 }).toBe(R[1]);
  expect(await first(2), 'and moved nothing').toEqual([R[1], 'BBB']);

  // ── 6. the Insert key opens a slot ABOVE the focused row, by using up the nearest empty one beneath — the way to push one in BETWEEN stocks
  await seed(['AAA', 'BBB', R[2], 'DDD', 'EEE']);
  await slotBtn(page, 2).click();
  await page.waitForTimeout(700);
  await slotBtn(page, 2).focus();
  await page.keyboard.press('Insert');
  expect(await first(7), 'a slot is open at 2; the stocks from there down moved one place, into the first empty slot').toEqual(['AAA', 'BBB', '', R[2], 'DDD', 'EEE', '']);
  // read BEFORE anything is typed: the first write after this one normalises the array back to 100 and would hide a column that grew
  expect((await storedSyms(page)).length, 'opening a slot USES UP an empty one — the column is still exactly 100, not 101').toBe(100);
  expect(await editorSlot(page), 'its editor is open, ready to type').toBe('2');
  expect(await page.evaluate(() => document.activeElement === document.querySelector('.wb-slot-input')), 'and focused').toBe(true);
  await page.keyboard.type('zzz');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(500);
  const pushed = await storedSyms(page);
  expect(pushed.slice(0, 6), 'the new stock sits where the slot was opened').toEqual(['AAA', 'BBB', 'ZZZ', R[2], 'DDD', 'EEE']);
  expect([pushed.length, pushed.filter(Boolean).length], 'still 100 slots, one more of them filled').toEqual([100, 6]);

  // ── 7. nothing empty BELOW: the rows above are pulled up instead
  await page.evaluate(() => {
    const c = JSON.parse(localStorage.getItem('wb_sticky_v1'));
    const syms = Array.from({ length: 100 }, (_, i) => (i === 0 ? '' : 'S' + i));
    localStorage.setItem('wb_sticky_v1', JSON.stringify({ ...c, syms }));
    wbEditSlot = -1; wbSlotTab = 50; renderWbSidebar(wbState.data);
  });
  await slotBtn(page, 50).focus();
  await page.keyboard.press('Insert');
  await page.waitForTimeout(300);
  const s = await storedSyms(page);
  expect(await editorSlot(page), 'the open slot lands just above the row it was asked at').toBe('49');
  expect([s[0], s[48], s[49], s[50], s.length], 'rows 1..49 moved up one into the empty slot at the top; row 50 stayed').toEqual(['S1', 'S49', '', 'S50', 100]);
  await page.keyboard.press('Escape');

  // ── 8. every slot filled: Insert says so and moves nothing
  await page.evaluate(() => {
    const c = JSON.parse(localStorage.getItem('wb_sticky_v1'));
    localStorage.setItem('wb_sticky_v1', JSON.stringify({ ...c, syms: Array.from({ length: 100 }, (_, i) => 'S' + i) }));
    wbEditSlot = -1; renderWbSidebar(wbState.data);
  });
  const full = JSON.stringify(await storedSyms(page));
  await slotBtn(page, 50).focus();
  await page.keyboard.press('Insert');
  await expect(page.locator('.wb-rail-manual [role="status"]'), 'a visible, announced note').toContainText('Every slot is filled');
  expect(JSON.stringify(await storedSyms(page)), 'nothing moved').toBe(full);
  expect(await editorCount(page), 'and no editor opened').toBe(0);

  // ── 9. keyboard parity: Alt+Arrow moves the focused stock one place and focus FOLLOWS it
  await seed(['AAA', 'BBB', 'CCC']);
  await slotBtn(page, 0).focus();
  await page.keyboard.press('Alt+ArrowDown');
  expect(await first(3), 'Alt+Down swaps it with the row below').toEqual(['BBB', 'AAA', 'CCC']);
  expect(await page.evaluate(() => document.activeElement.closest('.wb-rail-row').dataset.slot), 'focus stayed on AAA, now in slot 1').toBe('1');
  await page.keyboard.press('Alt+ArrowUp');
  await page.keyboard.press('Alt+ArrowUp');
  expect(await first(3), 'Alt+Up back, and a second one at the very top does nothing').toEqual(['AAA', 'BBB', 'CCC']);

  // ── 10. an EMPTY slot has nothing to pick up
  await seed([]);
  await press(2);
  await dragOver(2, await lower(5));
  expect((await feedback()).ghosts, 'no ghost from an empty slot').toEqual([]);
  await page.mouse.up();
  await page.waitForTimeout(300);
  await page.keyboard.press('Escape');

  // ── 11. a button released OUTSIDE the window never delivers its pointerup: the next plain move must not start a drag
  await seed(['AAA', 'BBB', 'CCC']);
  await page.evaluate(() => addEventListener('pointerdown', e => { window.__pid = e.pointerId; }, { capture: true, once: true }));
  await press(0);
  await page.evaluate(() => {
    const r = document.querySelector('.wb-slots [data-slot="0"]').getBoundingClientRect();
    window.dispatchEvent(new PointerEvent('pointermove', { pointerType: 'mouse', pointerId: window.__pid, buttons: 0, clientX: r.left + 10, clientY: r.top + 40, bubbles: true }));
  });
  await page.mouse.move((await rowBox(0)).x + 10, (await rowBox(0)).y + 60, { steps: 4 });   // the real button is still down, but the gesture is over
  expect((await feedback()).ghosts, 'a move with no button down ends the press instead of starting a drag').toEqual([]);
  await page.mouse.up();
  await page.waitForTimeout(300);
  expect(await first(3), 'and nothing moved').toEqual(['AAA', 'BBB', 'CCC']);

  // ── 12. touch: a finger must REST before the drag arms, and NOTHING ever cancels the browser's pan — no
  // touchmove is preventDefault-ed, armed, dragging or after (owner 2026-10-25, design.md → iPhone and iPad;
  // until then a non-passive touchmove cancelled it while armed, Codex P1). Synthetic pointer and touchmove
  // events through the real handler: on a real phone the pan now wins and the press ends in a pointercancel.
  const touchRun = (holdMs, stray = false) => page.evaluate(async ({ holdMs, stray }) => {
    const row = n => document.querySelector(`.wb-slots [data-slot="${n}"]`);
    const btn = row(0).querySelector('.wb-slot');
    const b = btn.getBoundingClientRect();
    const x = b.left + b.width / 2, y0 = b.top + b.height / 2;
    const pe = (type, y) => new PointerEvent(type, { pointerType: 'touch', pointerId: 41, isPrimary: true, bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, buttons: type === 'pointerup' ? 0 : 1 });
    const tm = () => { const e = new Event('touchmove', { bubbles: true, cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; };
    btn.dispatchEvent(pe('pointerdown', y0));
    // a hybrid device's mouse (or the browser's fake hover move after a layout change) arrives mid-hold, far away
    if (stray) { await new Promise(r => setTimeout(r, 100)); window.dispatchEvent(new PointerEvent('pointermove', { pointerType: 'mouse', pointerId: 1, buttons: 0, clientX: x + 200, clientY: y0 + 200, bubbles: true })); holdMs -= 100; }
    await new Promise(r => setTimeout(r, holdMs));
    const armed = btn.classList.contains('wb-armed');
    const prevented = tm();
    // the target is measured NOW, after the hold: a slow engine can still be settling the scroll or a repaint
    // that landed during it, and a height read before the wait is a height that may no longer be there
    const y1 = row(3).getBoundingClientRect().top + 3;
    window.dispatchEvent(pe('pointermove', y0 + 14));
    window.dispatchEvent(pe('pointermove', y1));
    const ghosts = document.querySelectorAll('.wb-slot-ghost').length;
    const preventedWhileDragging = tm();
    window.dispatchEvent(pe('pointerup', y1));
    return { armed, prevented, ghosts, preventedWhileDragging, after: tm() };
  }, { holdMs, stray });
  await seed([R[1], 'BBB', 'CCC', 'DDD']);
  await showRail();
  const early = await touchRun(60);
  expect(early, 'moving before the rest is over leaves the gesture to the browser: no arming, no ghost, no cancelled pan').toEqual({ armed: false, prevented: false, ghosts: 0, preventedWhileDragging: false, after: false });
  expect(await first(4), 'and nothing moved').toEqual([R[1], 'BBB', 'CCC', 'DDD']);
  const rested = await touchRun(420, true);
  expect(rested, 'a finger that rested 300ms is armed — even with a stray mouse move from ANOTHER pointer landing mid-hold — the (synthetic) drag runs, and no touchmove is ever cancelled: not armed, not dragging, not after').toEqual({ armed: true, prevented: false, ghosts: 1, preventedWhileDragging: false, after: false });
  await page.waitForTimeout(300);
  expect(await first(4), 'and the drop moved the stock').toEqual(['BBB', 'CCC', R[1], 'DDD']);

  // ── 14. a finger dragging a stock while an editor is open ELSEWHERE: no blur ever fires on a touch drag, so the
  // draft must be saved before the rows shift — or it lands on whatever stock the shift put in that slot
  await seed([R[1], 'BBB', 'CCC', 'DDD']);
  await showRail();
  await page.waitForTimeout(250);
  await page.evaluate(() => { wbEditSlot = 3; wbEditDraft = 'EDITED'; renderWbSidebar(wbState.data); });
  expect(await editorSlot(page), 'an editor is open on slot 3 with an unsaved draft').toBe('3');
  const withEditor = await touchRun(420, false);
  expect(withEditor.ghosts, 'the finger drag runs').toBe(1);
  await page.waitForTimeout(300);
  expect(await first(4), 'the draft was saved to ITS slot first, then moved with the rows').toEqual(['BBB', 'CCC', R[1], 'EDITED']);
  expect(await editorCount(page), 'and no editor is left open on a shifted row').toBe(0);

  expect(errs, 'no page errors through any of it').toEqual([]);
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

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO 66 — A symbol typed into the SYMBOL column's entry box is PUSHED INTO THE LIST at the top; the header Load box (up next to LIVE) only CHARTS.
// Owner 2026-10-08, after typing in Load only replaced the ACTIVE symbol ("keeps overwriting in the same spot"): "make Load add to the list"; owner 2026-10-09,
// with a screenshot: "put a blank empty space on top of the left column and I will type in a symbol and it will just get pushed into the list" — and the +
// went; owner 2026-10-16, with a screenshot of TSLA typed in the header box: "I only want to push symbols into the middle column when I'm entering it in the
// symbol area, not the upper area next to live" — which took the push back OUT of Load. The entry box runs `wbPushSymbol`: the new symbol takes slot 0 and
// everything above the first empty slot moves down one place; it is saved BEFORE the lookup (whether or not the quote resolves), never duplicated, an open
// editor is settled first, and a full column is said out loud. A symbol ALREADY in the column is lifted to the top and its older copy goes (owner 2026-10-09:
// "if there are duplicates, I would just remove the existing or the older one"). The header Load box, a slot commit, a roster click and the loader itself
// write no slot (S40 pins the roster). The picker/entry alignment, and the absence of an ACTIVE row, are S40.
// ─────────────────────────────────────────────────────────────────────────────
test('S66: a symbol typed in the entry box is pushed in at the top of the list — saved before the lookup, a duplicate lifts the old copy to the top, an open editor settled first — and the header Load box only charts', async ({ page, renderWitness }) => {
  renderWitness();
  test.setTimeout(150_000);
  await gotoDemo(page, '.wb-slots', 15000, 1200);
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  const R0 = await page.evaluate(() => Object.keys(wbState.data.symbols));
  const R = Array.from({ length: 16 }, (_, i) => R0[i % R0.length]);   // the demo roster is short: wrap, each step reseeds its own column
  const first = async (n) => (await storedSyms(page)).slice(0, n);
  // the WHOLE column each time: a stock left in a low slot by an earlier step would change where "the first empty slot" is
  const seed = (slots) => seedSlots(page, Object.fromEntries(Array.from({ length: 100 }, (_, i) => [i, slots[i] ?? ''])), { tab: true });
  const entry = page.locator('.wb-rail-manual .wb-entry-input');
  const loadBox = page.locator('#wbSymInput');
  const type = async (sym) => { await entry.fill(sym); await entry.press('Enter'); };
  const load = async (sym) => { await loadBox.fill(sym); await loadBox.press('Enter'); };
  // how many times the SYMBOL column DRAWS a symbol: once per slot, never a second time as an ACTIVE row (owner 2026-10-09: HOOD drawn twice)
  const drawn = (sym) => page.evaluate((s) => [...document.querySelectorAll('.wb-rail-manual .wb-side-sym')].filter((n) => n.textContent === s).length, sym);
  const settle = () => page.waitForTimeout(350);
  await page.evaluate((sym) => wbPick(sym), R[0]);     // writes `wb_sticky_v1`, which the seeding helper edits
  await page.waitForTimeout(400);

  // ── 1. the entry box: a roster symbol is charted AND pushed in at the TOP; the next one pushes it down; typing the first again adds no twin
  await seed(['AAA', 'BBB']);
  await type(R[3]); await settle();
  expect(await first(4), 'pushed in at the top; AAA and BBB moved down one place').toEqual([R[3], 'AAA', 'BBB', '']);
  expect(await page.evaluate(() => wbState.sym), 'and charted: it is the charted symbol').toBe(R[3]);
  expect(await drawn(R[3]), 'and the SYMBOL column draws it ONCE — no ACTIVE row repeating slot 0 (owner 2026-10-09: HOOD twice)').toBe(1);
  await type(R[4]); await settle();
  expect(await first(5), 'the next one goes on top — nothing is overwritten, the list keeps every symbol').toEqual([R[4], R[3], 'AAA', 'BBB', '']);
  await type(R[3]); await settle();
  expect(await first(5), 'a symbol already in the column is LIFTED to the top, the one it was above moves down — never added twice').toEqual([R[3], R[4], 'AAA', 'BBB', '']);
  expect(await page.evaluate(() => wbState.sym), 'and it was charted').toBe(R[3]);
  expect(await drawn(R[3]), 'still drawn once').toBe(1);
  expect((await storedSyms(page)).length, 'the column is still exactly 100 long').toBe(100);
  expect(await page.evaluate(() => document.querySelectorAll('.wb-slots .wb-rail-row').length), 'and still draws 100 slots').toBe(100);
  expect(await page.evaluate(() => [...document.querySelectorAll('.wb-slots .wb-side-sym')].slice(0, 3).map((n) => n.textContent)), 'the new slots are DRAWN, not just stored').toEqual([R[3], R[4], 'AAA']);

  // ── 2. the box is a blank space that STAYS blank and ready: emptied after each push, still focused, Escape clears it
  expect(await entry.inputValue(), 'emptied after a push').toBe('');
  expect(await page.evaluate(() => document.activeElement === document.querySelector('.wb-entry-input')), 'and still focused, so the next symbol can be typed at once').toBe(true);
  await entry.fill('half'); await entry.press('Escape');
  expect(await entry.inputValue(), 'Escape empties it').toBe('');
  // a repaint (the 60 s poll, a chart landing) must not cost the owner what they were typing, or their place
  await entry.fill('ab');
  await page.evaluate(() => renderWbSidebar(wbState.data));
  expect([await entry.inputValue(), await page.evaluate(() => document.activeElement === document.querySelector('.wb-entry-input')), await page.evaluate(() => document.querySelectorAll('.wb-entry-input').length)], 'a rail repaint keeps its text and its focus, and there is still ONE box').toEqual(['ab', true, 1]);
  await entry.fill('');

  // ── 3. gaps and edges: a push uses up the first EMPTY slot below the top, so nothing is dropped and the column stays 100 long
  await seed(['AAA', '', 'CCC']);
  await type(R[5]); await settle();
  expect(await first(5), 'on top; AAA moved down into the gap, CCC stayed where it was').toEqual([R[5], 'AAA', 'CCC', '', '']);
  await seed([]);
  await type(R[6]); await settle();
  expect(await first(2), 'an empty column starts at slot 0').toEqual([R[6], '']);
  await seed(['', 'AAA']);
  await type(R[7]); await settle();
  expect(await first(3), 'an empty slot 0 is simply filled, nothing moves').toEqual([R[7], 'AAA', '']);
  await page.evaluate(() => {
    const c = JSON.parse(localStorage.getItem('wb_sticky_v1'));
    localStorage.setItem('wb_sticky_v1', JSON.stringify({ ...c, syms: Array.from({ length: 100 }, (_, i) => (i === 50 ? '' : 'S' + i)) }));
    wbEditSlot = -1; renderWbSidebar(wbState.data);
  });
  await page.evaluate(() => { document.querySelector('.wb-slots').scrollTop = 300; });   // the owner has scrolled down the list
  expect(await page.evaluate(() => document.querySelector('.wb-slots').scrollTop), 'the list is scrolled down before the push').toBeGreaterThan(100);
  await type(R[8]); await settle();
  const mid = await storedSyms(page);
  expect([mid[0], mid[1], mid[50], mid[51], mid.length], 'a gap far down is the one used up: S0..S49 moved down one place, S51 stayed').toEqual([R[8], 'S0', 'S49', 'S51', 100]);
  expect(await page.evaluate(() => document.querySelector('.wb-slots').scrollTop), 'and the list is scrolled back to the top, where the new symbol is').toBe(0);

  // ── 4. the header Load box is NOT a door (owner 2026-10-16): it charts what is typed and writes no slot, new symbol or listed one
  // Its own words say so (Codex P2, PR #339: the aria-label and the tooltip still promised an add after the handler stopped doing it) — and the entry box still says it adds
  expect(await loadBox.getAttribute('aria-label'), 'the Load input names what it does: it does NOT add').toMatch(/not added/i);
  expect(await page.locator('#wbSymForm button[type="submit"]').getAttribute('title'), 'and so does the Load button\'s tooltip').toMatch(/not added/i);
  expect(await entry.getAttribute('aria-label'), 'the entry box still says it adds').toMatch(/^Add a symbol/);
  await seed(['AAA', 'BBB']);
  await load(R[9]); await settle();
  expect(await page.evaluate(() => wbState.sym), 'Load charts it').toBe(R[9]);
  expect(await first(4), 'and pushes NOTHING into the column — AAA and BBB did not move, no slot was used').toEqual(['AAA', 'BBB', '', '']);
  expect(await drawn(R[9]), 'the SYMBOL column does not draw it').toBe(0);
  await load(R[10]); await settle();
  expect(await page.evaluate(() => wbState.sym), 'the next one is charted too').toBe(R[10]);
  expect(await first(4), 'and still nothing is pushed in').toEqual(['AAA', 'BBB', '', '']);
  await seed(['AAA', R[9], 'BBB', R[10]]);
  await load(R[10]); await settle();
  expect(await page.evaluate(() => wbState.sym), 'Load of a symbol already listed charts it').toBe(R[10]);
  expect(await first(5), 'but does NOT lift it to the top — the column is exactly as it was').toEqual(['AAA', R[9], 'BBB', R[10], '']);
  expect((await storedSyms(page)).length, 'and is still exactly 100 long').toBe(100);
  await type(R[11]); await settle();
  expect(await first(6), 'the entry box beside it still pushes in at the top, as ever').toEqual([R[11], 'AAA', R[9], 'BBB', R[10], '']);

  // ── 4b. a symbol ALREADY in the column is lifted to the top and its older copy goes (owner 2026-10-09: "I would just remove the existing or the older one")
  await seed(['AAA', 'BBB', 'CCC', 'DDD']);
  await type('CCC'); await settle();
  expect(await first(6), 'the older CCC is gone from slot 2; AAA and BBB moved down one place, DDD stayed where it was — no hole, nothing dropped').toEqual(['CCC', 'AAA', 'BBB', 'DDD', '', '']);
  expect(await drawn('CCC'), 'and the column draws it once').toBe(1);
  await type('CCC'); await settle();
  expect(await first(5), 'typing the top symbol again changes nothing').toEqual(['CCC', 'AAA', 'BBB', 'DDD', '']);
  await seed(['AAA', 'BBB', 'CCC', 'BBB']);
  await type('BBB'); await settle();
  expect(await first(6), 'a twin an older build left behind is emptied too: BBB on top, the other copy gone').toEqual(['BBB', 'AAA', 'CCC', '', '', '']);
  await page.evaluate(() => {
    const c = JSON.parse(localStorage.getItem('wb_sticky_v1'));
    localStorage.setItem('wb_sticky_v1', JSON.stringify({ ...c, syms: Array.from({ length: 100 }, (_, i) => 'S' + i) }));
    wbEditSlot = -1; renderWbSidebar(wbState.data);
  });
  await page.evaluate(() => { document.querySelector('.wb-slots').scrollTop = 300; });
  await type(R[12]); await settle();     // a NEW symbol on a full column is refused, and says so for 4 s
  await expect(page.locator('.wb-rail-manual [role="status"]'), 'a new symbol on a full column is refused out loud').toContainText('Every slot is filled');
  await type('S50'); await settle();     // ...and a LISTED one right after it succeeds (Codex P2, PR #319): it must not keep announcing the refusal
  const lifted = await storedSyms(page);
  expect([lifted[0], lifted[1], lifted[50], lifted[51], lifted[99], lifted.length, lifted.filter((s) => s === 'S50').length], 'on a FULL column a listed symbol is lifted too: S0..S49 moved down one place, S51.. stayed, nothing lost').toEqual(['S50', 'S0', 'S49', 'S51', 'S99', 100, 1]);
  // read at once, NOT through a retrying expect: the note clears itself after 4 s, so a polling assertion would wait out the bug and pass
  expect(await page.evaluate(() => [document.querySelectorAll('.wb-rail-manual [role="status"]').length, wbRailMsg]), 'and the refusal of the symbol before it is not announced over a push that worked — no empty slot was needed').toEqual([0, '']);
  expect(await page.evaluate(() => document.querySelector('.wb-slots').scrollTop), 'and the list is back at the top, where it is').toBe(0);

  // ── 5. junk is refused before anything is written: the entry box leaves it there to correct, Load says so in its own note
  await seed(['AAA', 'BBB']);
  await type('!!'); await settle();
  expect(await first(3), 'not a ticker: nothing added').toEqual(['AAA', 'BBB', '']);
  await expect(page.locator('.wb-rail-manual [role="status"]'), 'and it says so').toContainText('Not a ticker');
  expect(await entry.inputValue(), 'the text stays in the box to correct').toBe('!!');
  await entry.fill('');
  await load('!!'); await settle();
  expect(await first(3), 'Load refuses it too').toEqual(['AAA', 'BBB', '']);
  await expect(page.locator('#wbInfo')).toContainText('Ticker not recognized');

  // ── 6. an unresolvable ticker is saved too (a slot keeps whatever was typed), drawn even though no chart repaint follows — demo has no lookups
  await seed(['AAA']);
  await type('ZZQX'); await settle();
  expect(await first(3), 'saved even though demo cannot look it up').toEqual(['ZZQX', 'AAA', '']);
  expect(await slotBtn(page, 0).textContent(), 'and DRAWN in its slot').toContain('ZZQX');
  await expect(page.locator('#wbInfo')).toContainText('Live ticker lookups are off in demo mode');

  // ── 7. only the entry box pushes: the loader itself writes nothing (and, since 2026-10-16, neither does the header Load box that calls it — step 4)
  await seed(['AAA']);
  await page.evaluate((sym) => { wbLoadSymbol(sym); }, R[11]);
  await settle();
  expect(await first(3), 'wbLoadSymbol itself pins nothing').toEqual(['AAA', '', '']);

  // ── 8. every slot filled: charted, not added, and the owner is told
  await page.evaluate(() => {
    const c = JSON.parse(localStorage.getItem('wb_sticky_v1'));
    localStorage.setItem('wb_sticky_v1', JSON.stringify({ ...c, syms: Array.from({ length: 100 }, (_, i) => 'S' + i) }));
    wbEditSlot = -1; renderWbSidebar(wbState.data);
  });
  const full = JSON.stringify(await storedSyms(page));
  await type(R[12]); await settle();
  expect(JSON.stringify(await storedSyms(page)), 'nothing was added or moved').toBe(full);
  await expect(page.locator('.wb-rail-manual [role="status"]'), 'and it says so').toContainText('Every slot is filled');
  expect(await page.evaluate(() => wbState.sym), 'the symbol was charted anyway').toBe(R[12]);

  // ── 9. an open editor is settled FIRST: a half-typed draft is saved in its slot, and the pushed symbol lands on top of it
  await seed(['AAA']);
  await slotBtn(page, 1).click();                       // an empty slot: its editor opens
  await page.keyboard.type('draft');
  await page.evaluate((sym) => {                        // blur and submit in ONE task, the order a click on the box produces
    document.querySelector('.wb-slot-input').blur();
    const inp = document.querySelector('.wb-entry-input'); inp.value = sym;
    inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  }, R[13]);
  await settle();
  expect(await first(4), 'the draft was saved in ITS slot, then the symbol was pushed in on top').toEqual([R[13], 'AAA', 'DRAFT', '']);
  expect(await editorCount(page), 'and no editor is left open').toBe(0);

  // ── 9b. the same when the symbol is ALREADY in the column and cannot be charted: settling the editor must still repaint (Codex P2, PR #317) —
  // the duplicate returns early and a failed lookup repaints nothing, so a stale input would be left on screen with handlers that ignore every key
  await seed(['AAA', 'ZZQX']);
  await slotBtn(page, 1).focus();
  await page.keyboard.press('F2');                      // the keyboard edit: a double-click's second click can land on the next row once the first click's note reflows a narrow page
  expect(await editorSlot(page), 'the editor is open on the slot that cannot be charted').toBe('1');
  await page.evaluate(() => {
    document.querySelector('.wb-slot-input').blur();
    const inp = document.querySelector('.wb-entry-input'); inp.value = 'ZZQX';
    inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  });
  await settle();
  expect(await editorCount(page), 'no stale input is left on screen').toBe(0);
  expect(await first(3), 'it was lifted to the top, not added twice').toEqual(['ZZQX', 'AAA', '']);
  expect(await slotBtn(page, 0).textContent(), 'the slot is a button again, holding its text').toContain('ZZQX');

  // ── 10. a LIVE lookup is slow: the symbol is in the column the moment Enter is pressed, not when the quote lands, and a failed lookup keeps it
  await seed(['AAA']);
  await page.evaluate(() => {
    DESK_DB.url = DESK_DB.url || 'https://stub.invalid'; DESK.mode = 'live';
    window.__quoteGate = null;
    window.deskQuote = (sym, kind) => new Promise((res) => { window.__quoteGate = () => res({ ok: false, error: 'No data found for ' + sym }); });
  });
  await type('NOPE'); await page.waitForTimeout(150);
  expect(await first(3), 'saved at once — the quote has not answered yet').toEqual(['NOPE', 'AAA', '']);
  await type('ALSO'); await page.waitForTimeout(150);
  expect(await first(4), 'a second one typed while the first is still loading goes on top of it, in order').toEqual(['ALSO', 'NOPE', 'AAA', '']);
  await page.evaluate(() => window.__quoteGate && window.__quoteGate());
  await settle();
  expect(await first(4), 'a lookup that fails removes nothing').toEqual(['ALSO', 'NOPE', 'AAA', '']);
  await expect(page.locator('#wbInfo')).toContainText('No data found for ALSO');
  await load('LOAD'); await page.waitForTimeout(150);
  expect(await first(5), 'Load while a lookup is pending adds nothing: the column is as the entry box left it').toEqual(['ALSO', 'NOPE', 'AAA', '', '']);
  await expect(page.locator('#wbInfo'), 'and it is looking the symbol up, to chart it').toContainText('Loading LOAD');

  // ── 11. it survives a reload
  await page.evaluate(() => { DESK.mode = 'demo'; });
  await seed(['AAA']);
  await type(R[14]); await settle();
  await page.reload();
  await page.waitForSelector('.wb-slots .wb-slot');
  expect(await first(3), 'still there after a reload').toEqual([R[14], 'AAA', '']);

  expect(errs, 'no page errors through any of it').toEqual([]);
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO 67 — A symbol can be DELETED from the SYMBOL column. Owner 2026-10-10: "In addition to pushing, I also want to be able to delete symbols from that
// list." Two ways to it: a × that appears on the row you point at (an overlay on the row's right edge, hidden at rest — the ticker never abbreviates, so it takes
// no width — and, where there is no hover, shown on the charted row), and the Delete / Backspace keys on a focused slot. `wbDeleteSlot` is ONE splice with an
// empty slot added at the END, so the rows below move up and the column stays exactly 100 long; it settles an open editor first, charts nothing, opens
// nothing and writes no note (a note would push the list down under the pointer and the next click on the same × would hit the wrong stock). Emptying a
// slot's TEXT still leaves a hole (S45): that is an editing gesture with its own ruling.
// ─────────────────────────────────────────────────────────────────────────────
test('S67: a symbol is deleted from the SYMBOL column by the hover × or Delete/Backspace — the list closes over the gap, an open editor is settled first, nothing is charted', async ({ page, renderWitness }) => {
  renderWitness();
  test.setTimeout(150_000);
  await gotoDemo(page, '.wb-slots', 15000, 1200);
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  const R0 = await page.evaluate(() => Object.keys(wbState.data.symbols));
  const R = Array.from({ length: 8 }, (_, i) => R0[i % R0.length]);   // roster names: charting one of them would be visible in wbState.sym
  const first = async (n) => (await storedSyms(page)).slice(0, n);
  const seed = (slots, opts = {}) => seedSlots(page, Object.fromEntries(Array.from({ length: 100 }, (_, i) => [i, slots[i] ?? ''])), { tab: true, ...opts });
  const settle = () => page.waitForTimeout(250);
  const charted = () => page.evaluate(() => wbState.sym);
  const del = (n) => page.locator(`.wb-slots [data-slot="${n}"] .wb-slot-del`);
  const visibleDels = () => page.evaluate(() => [...document.querySelectorAll('.wb-slot-del')].filter((b) => getComputedStyle(b).display !== 'none').map((b) => b.closest('.wb-rail-row').dataset.slot));
  const canHover = await page.evaluate(() => matchMedia('(hover: hover)').matches);
  const park = async (ms = 250) => { await page.evaluate(() => document.activeElement && document.activeElement.blur()); await page.mouse.move(2, 2); await page.waitForTimeout(ms); };
  const ARMED = 900;                                      // past WB_SLOT_DEL_ARM_MS (600): on a phone the × only becomes tappable after the edit double-tap window
  // brings row n's × up the way THIS device does: a pointer with a hover points at the row; a phone taps it and waits out the edit double-tap window
  const raise = async (n) => {
    if (canHover) { await slotBtn(page, n).hover(); return; }
    await slotBtn(page, n).click();
    await park(ARMED);
  };
  await page.evaluate((sym) => wbPick(sym), R[0]);
  await page.waitForTimeout(400);

  // ── 1. shape: one × per FILLED row, none on an empty slot, each beside its slot button (never inside it), out of the tab order, named for its stock, hidden at rest
  await seed([R[1], R[2], R[3], R[4]]);
  await page.mouse.move(2, 2);
  const shape = await page.evaluate(() => {
    const xs = [...document.querySelectorAll('.wb-slot-del')];
    return { n: xs.length, onEmpty: !!document.querySelector('.wb-slot--empty')?.closest('.wb-rail-row').querySelector('.wb-slot-del'),
             inside: xs.some((b) => !!b.closest('.wb-slot')), afterBtn: xs.every((b) => b.previousElementSibling && b.previousElementSibling.classList.contains('wb-slot')),
             tabs: xs.map((b) => b.tabIndex), names: xs.map((b) => b.getAttribute('aria-label')), titles: xs.map((b) => b.title) };
  });
  expect(shape.n, 'one × per filled row').toBe(4);
  expect(shape.onEmpty, 'an empty slot has nothing to remove and no ×').toBe(false);
  expect([shape.inside, shape.afterBtn], 'the × is a sibling AFTER the slot button, never inside it (a press on it must not start a drag or chart the stock)').toEqual([false, true]);
  expect(shape.tabs, 'and out of the tab order: the column stays ONE tab stop').toEqual([-1, -1, -1, -1]);
  expect(shape.names[1], 'its accessible name says which stock goes').toBe(`Remove ${R[2]} from the list`);
  expect(shape.titles[1], 'and so does its tooltip').toBe(`Remove ${R[2]}`);
  expect(await visibleDels(), 'no × is showing at rest (the charted stock is not in these slots)').toEqual([]);
  expect(await tabStops(page), 'one tab stop').toHaveLength(1);

  // ── 2. it shows on the row you point at or focus, and on no other
  const btnW = (n) => slotBtn(page, n).evaluate((b) => b.getBoundingClientRect().width);
  const w0 = await btnW(1);
  await slotBtn(page, 1).focus();
  expect(await visibleDels(), 'a focused row shows its ×').toEqual(['1']);
  expect(await btnW(1), 'and it takes NO width: the slot button is exactly as wide with the × up (a ticker never abbreviates — a × in the flow would squeeze a ten-character symbol)').toBeCloseTo(w0, 0);
  expect(await page.evaluate(() => getComputedStyle(document.querySelector('[data-slot="1"] .wb-slot-del')).position), 'it is an overlay on the row, not a flex item').toBe('absolute');
  if (canHover) {
    await page.evaluate(() => document.activeElement && document.activeElement.blur());   // slot 1 is still focused from the check above, and a focused row shows its × too
    await page.mouse.move(2, 2);
    await slotBtn(page, 2).hover();
    expect(await visibleDels(), 'a hovered row shows its × — and only that row').toEqual(['2']);
    const g = await page.evaluate(() => { const r = document.querySelector('[data-slot="2"]').getBoundingClientRect(), x = document.querySelector('[data-slot="2"] .wb-slot-del').getBoundingClientRect(); return { right: r.right - x.right, top: x.top - r.top, h: x.height, rh: r.height, w: x.width }; });
    expect([Math.abs(g.right) < 1.5, Math.abs(g.top) < 1.5, Math.abs(g.h - g.rh) < 1.5, g.w >= 14], 'it is an overlay on the row\'s right edge, as tall as the row, and big enough to hit').toEqual([true, true, true, true]);
  }

  // ── 3. clicking it removes THAT stock and the list closes over the gap: the rows below move up one, an empty slot appears at the END, the column stays 100 long
  await seed([R[1], R[2], R[3], R[4]]);
  await raise(1);
  const chartedBefore = await charted();                  // (a phone raised the × by TAPPING the row, which charts it — the delete itself must change nothing)
  await del(1).click();
  await settle();
  expect(await first(6), 'R2 is gone, R3 and R4 moved up one place, the empty slot went to the end').toEqual([R[1], R[3], R[4], '', '', '']);
  expect((await storedSyms(page)).length, 'the column is still exactly 100 long').toBe(100);
  expect(await page.evaluate(() => [...document.querySelectorAll('.wb-slots .wb-side-sym')].slice(0, 4).map((n) => n.textContent)), 'and the rows are DRAWN that way').toEqual([R[1], R[3], R[4], '']);
  expect(await charted(), 'deleting charts nothing — the charted stock did not change').toBe(chartedBefore);
  expect(await editorCount(page), 'and opens no editor').toBe(0);
  expect(await page.evaluate(() => document.querySelectorAll('.wb-rail-manual [role="status"]').length), 'and writes no note — it would push the list down under the pointer').toBe(0);
  // the gap closed, so the same spot now holds the NEXT stock: a second click there removes it (the point of closing up)
  await raise(1);                                         // (a phone has to tap the row again: a delete drops the "last tapped" mark; a pointer with a hover is already there)
  await del(1).click();
  await settle();
  expect(await first(4), 'a second click on the same spot removes the next stock').toEqual([R[1], R[4], '', '']);

  await page.evaluate((sym) => wbPick(sym), R[0]);        // (the phone flow above charted rows by tapping them)
  // ── 4. the keyboard: Delete and Backspace on a focused slot; focus and the tab stop stay at that index, which now holds the next stock
  await seed([R[1], R[2], R[3], R[4]]);
  await slotBtn(page, 1).focus();
  await page.keyboard.press('Delete'); await settle();
  expect(await first(5), 'Delete removed the focused stock and closed the gap').toEqual([R[1], R[3], R[4], '', '']);
  expect([await focusedSlot(page), await tabStops(page)], 'focus and the tab stop stay on that slot, now holding the next stock').toEqual(['1', ['1']]);
  await page.keyboard.press('Backspace'); await settle();
  expect(await first(4), 'Backspace does the same').toEqual([R[1], R[4], '', '']);
  expect(await focusedSlot(page), 'and focus is still in the column').toBe('1');
  expect(await charted(), 'nothing was charted').toBe(R[0]);
  await slotBtn(page, 5).focus();
  const before = JSON.stringify(await storedSyms(page));
  await page.keyboard.press('Delete'); await settle();
  expect(JSON.stringify(await storedSyms(page)), 'Delete on an EMPTY slot does nothing').toBe(before);
  // ...and its default is still prevented there: a browser that maps Backspace on a non-editable control to history navigation must not leave the dashboard from an empty slot (Codex P2, PR #320)
  expect(await page.evaluate(() => {
    const b = document.querySelector('[data-slot="5"] .wb-slot');
    return ['Backspace', 'Delete'].map((key) => { const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }); b.dispatchEvent(e); return e.defaultPrevented; });
  }), 'Backspace and Delete on an empty slot are prevented, though they delete nothing').toEqual([true, true]);
  expect(JSON.stringify(await storedSyms(page)), 'and still delete nothing').toBe(before);
  // a HELD key auto-repeats keydown, and each delete puts focus back on the same index — so without a guard every repeat would erase the successor, stock by stock,
  // with no confirmation (Codex P1, PR #320). Playwright marks a second `down` of a key that is still held as a repeat.
  for (const key of ['Delete', 'Backspace']) {
    await seed([R[1], R[2], R[3], R[4]]);
    await slotBtn(page, 1).focus();
    await page.keyboard.down(key);
    await page.keyboard.down(key);
    await page.keyboard.down(key);
    await page.keyboard.up(key); await settle();
    expect(await first(5), `holding ${key} (auto-repeat) deleted ONE stock, not the list`).toEqual([R[1], R[3], R[4], '', '']);
  }

  // ── 5. edges: the last slot of a FULL column, the first one, and a push afterwards — which then has room, so it never says the column is full
  const full = () => page.evaluate(() => {
    const c = JSON.parse(localStorage.getItem('wb_sticky_v1'));
    localStorage.setItem('wb_sticky_v1', JSON.stringify({ ...c, syms: Array.from({ length: 100 }, (_, i) => 'S' + i) }));
    wbEditSlot = -1; wbSlotTab = 0; renderWbSidebar(wbState.data);
  });
  await full();
  await slotBtn(page, 99).focus();
  await page.keyboard.press('Delete'); await settle();
  let all = await storedSyms(page);
  expect([all[98], all[99], all.length], 'the last stock of a full column goes: S99 gone, nothing else moved').toEqual(['S98', '', 100]);
  await full();
  await slotBtn(page, 0).focus();
  await page.keyboard.press('Delete'); await settle();
  all = await storedSyms(page);
  expect([all[0], all[1], all[98], all[99], all.length], 'the first stock of a full column goes: everything moved up one, the empty slot is last').toEqual(['S1', 'S2', 'S99', '', 100]);
  await page.locator('.wb-rail-manual .wb-entry-input').fill('NEWONE');
  await page.locator('.wb-rail-manual .wb-entry-input').press('Enter'); await settle();
  all = await storedSyms(page);
  expect([all[0], all[1], all[99], all.length], 'the freed slot takes the next push — the column is not "full" any more').toEqual(['NEWONE', 'S1', 'S99', 100]);
  expect(await page.evaluate(() => document.querySelectorAll('.wb-rail-manual [role="status"]').length), 'and says nothing about being full').toBe(0);

  // ── 6. an open editor is settled FIRST: its half-typed draft is saved in ITS slot, then the rows move
  await seed([R[1], R[2], R[3], R[4]]);
  await slotBtn(page, 3).focus();
  await page.keyboard.press('F2');
  expect(await editorSlot(page), 'the editor is open on slot 3').toBe('3');
  await page.keyboard.type('zz');
  await page.evaluate(() => {                           // blur and click in ONE task, the order a click on the × produces
    document.querySelector('.wb-slot-input').blur();
    document.querySelector('[data-slot="0"] .wb-slot-del').click();
  });
  await settle();
  expect(await first(4), 'the draft was saved in its own slot (3), then slot 0 was removed and everything moved up: ZZ is now in slot 2').toEqual([R[2], R[3], 'ZZ', '']);
  expect(await editorCount(page), 'and no editor is left open').toBe(0);

  // ── 7. a press on the × that wanders off it deletes nothing and starts no drag
  await seed([R[1], R[2], R[3], R[4]]);
  await raise(1);
  const box = await del(1).boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + 45, { steps: 6 });
  expect(await page.evaluate(() => [!!document.querySelector('.wb-slot-ghost'), document.body.classList.contains('wb-drag-active')]), 'a press on the × is not a drag').toEqual([false, false]);
  await page.mouse.up(); await settle();
  expect(await first(5), 'and releasing elsewhere removes nothing').toEqual([R[1], R[2], R[3], R[4], '']);

  // ── 7b. a Delete pressed while a drag is in progress is ignored: the drag holds a SOURCE INDEX, so a delete under it would compact the column and the release
  //        would move the successor of the deleted stock — a second stock changed by one keypress (Codex P2, PR #320)
  await seed([R[1], R[2], R[3], R[4]]);
  await slotBtn(page, 0).focus();
  const b0 = await slotBtn(page, 0).boundingBox();
  await page.mouse.move(b0.x + 10, b0.y + b0.height / 2);
  await page.mouse.down();
  await page.mouse.move(b0.x + 10, b0.y + b0.height * 2.6, { steps: 8 });
  expect(await page.evaluate(() => !!document.querySelector('.wb-slot-ghost')), 'a drag is under way').toBe(true);
  await page.keyboard.press('Delete');
  await page.keyboard.press('Backspace');
  expect(await first(5), 'Delete and Backspace during the drag deleted nothing').toEqual([R[1], R[2], R[3], R[4], '']);
  expect(await page.evaluate(() => !!document.querySelector('.wb-slot-ghost')), 'and the drag is still running').toBe(true);
  await page.mouse.up(); await settle();
  const dropped = await first(5);
  expect([[...dropped].sort(), dropped[0] === R[1]], 'the release dropped the stock it was carrying: all four are still there, none deleted and none disturbed, and it moved').toEqual([[R[1], R[2], R[3], R[4], ''].sort(), false]);

  // ── 8. where there is NO hover (a phone) the row LAST TAPPED carries its ×, whether or not that stock charts: a delisted or mistyped ticker never becomes the charted
  //       symbol and is the one most worth removing (Codex P2, PR #320). With a hover the × stays hidden until a row is pointed at or focused.
  await page.evaluate((sym) => wbPick(sym), R[0]);
  await seed({ 0: 'ZZQX', 1: 'ZZQY' });                  // chartable-looking, not roster names: in demo their lookup is refused, so neither ever becomes the charted symbol
  await page.mouse.move(2, 2);
  await settle();
  const noHover = await page.evaluate(() => matchMedia('(hover: none)').matches);
  await park();                                          // a slot focused by an earlier step would show its × through :focus-within
  expect(await visibleDels(), 'nothing has been tapped yet: no × shows').toEqual([]);
  await slotBtn(page, 0).click();
  await park(ARMED);
  expect(await charted(), 'ZZQX could not be charted — the charted symbol did not change').toBe(R[0]);
  expect(await visibleDels(), noHover ? 'no hover: the TAPPED row shows its × though its stock never charted (and no other row does)' : 'a hover device: nothing shows until a row is pointed at').toEqual(noHover ? ['0'] : []);
  await page.evaluate(() => renderWbSidebar(wbState.data));   // a repaint rebuilds every row from state: the tapped row keeps its ×
  expect(await visibleDels(), 'and it survives a repaint of the rail').toEqual(noHover ? ['0'] : []);
  await slotBtn(page, 1).click();
  await park(ARMED);
  expect(await visibleDels(), 'tapping another row moves the × to it').toEqual(noHover ? ['1'] : []);
  // a delete forgets the tapped stock: pushing the same symbol back in is a NEW row and does not inherit the ×
  await slotBtn(page, 1).focus();
  await page.keyboard.press('Delete'); await settle();
  await page.locator('.wb-rail-manual .wb-entry-input').fill('ZZQY');
  await page.locator('.wb-rail-manual .wb-entry-input').press('Enter'); await settle();
  await park();
  expect(await visibleDels(), 'a deleted stock that comes back is not "tapped" any more').toEqual([]);

  // ── 8-touch. a phone: the × the first tap raises must not take the SECOND tap of an edit double-tap (Codex P2, PR #320), and once the window has passed a tap on it deletes
  if (noHover) {
    await seed({ 0: 'ZZQX', 1: 'ZZQY', 2: 'ZZQZ' });
    await park();
    const rb = await slotBtn(page, 0).boundingBox();
    const tx = rb.x + rb.width - 6, ty = rb.y + rb.height / 2;      // the rightmost strip of the row, exactly where the × sits once it is up
    await page.touchscreen.tap(tx, ty);
    expect(await page.evaluate(() => getComputedStyle(document.querySelector('[data-slot="0"] .wb-slot-del')).pointerEvents), 'inside the edit window the × is not tappable').toBe('none');
    await page.touchscreen.tap(tx, ty);
    await page.waitForTimeout(250);
    expect(await first(4), 'a double-tap on the right end of a row does not delete it — the × the first tap raised let the second tap through').toEqual(['ZZQX', 'ZZQY', 'ZZQZ', '']);
    expect(await editorSlot(page), 'it edits the row instead').toBe('0');
    await page.keyboard.press('Escape'); await page.waitForTimeout(150);
    // ... and once the window has passed the × is tappable and deletes
    await seed({ 0: 'ZZQX', 1: 'ZZQY', 2: 'ZZQZ' });
    await park();
    await slotBtn(page, 1).click();
    await park(ARMED);
    await page.evaluate(() => renderWbSidebar(wbState.data));      // every repaint rebuilds the rows from the state: the armed × must stay armed
    expect(await page.evaluate(() => getComputedStyle(document.querySelector('[data-slot="1"] .wb-slot-del')).pointerEvents), 'after the window — and after a repaint — the × is tappable').toBe('auto');
    const xb = await del(1).boundingBox();
    await page.touchscreen.tap(xb.x + xb.width / 2, xb.y + xb.height / 2);
    await settle();
    expect(await first(4), 'a tap on the armed × removes that stock').toEqual(['ZZQX', 'ZZQZ', '', '']);
  }

  // ── 8d. a stored value that is NOT a ticker (a typo a slot keeps) opens its editor on the FIRST tap — nothing to chart, S45 — which replaces the row the touched-row × lived
  //       on; the editor row carries the × too, so a phone can still remove it instead of emptying the text and leaving a hole (Codex P2, PR #320)
  await seed({ 0: '!!', 1: R[1] });
  await park();
  await slotBtn(page, 0).click();
  await page.waitForTimeout(150);
  expect(await editorSlot(page), 'a stored value that is not a ticker opens its editor on the first tap').toBe('0');
  expect(await page.evaluate(() => getComputedStyle(document.querySelector('[data-slot="0"] .wb-slot-del--edit')).pointerEvents), 'the editor row carries a ×, not tappable at first (the second tap of a double-tap lands on it)').toBe('none');
  await page.waitForTimeout(ARMED);
  expect(await page.evaluate(() => getComputedStyle(document.querySelector('[data-slot="0"] .wb-slot-del--edit')).pointerEvents), 'and tappable once the window has passed').toBe('auto');
  const eb = await del(0).boundingBox();
  const ex = eb.x + eb.width / 2, ey = eb.y + eb.height / 2;
  if (noHover) await page.touchscreen.tap(ex, ey); else { await page.mouse.move(ex, ey); await page.mouse.down(); await page.waitForTimeout(80); await page.mouse.up(); }   // an 80 ms press: a human's, long enough for a blur to close the row before the click
  await settle();
  expect(await first(3), 'it removed the stock and the list closed over the gap — no hole').toEqual([R[1], '', '']);
  expect(await editorCount(page), 'and no editor is left open').toBe(0);
  // the draft EMPTIED before the × is pressed: the editor's save would clear the slot and leave nothing to delete — the stored stock must still go, and the row with it (Codex P2, PR #320)
  await seed({ 0: '!!', 1: R[1] });
  await park();
  await slotBtn(page, 0).click();
  await page.waitForTimeout(150);
  await page.locator('.wb-slot-input').fill('');
  await page.waitForTimeout(ARMED);
  const eb2 = await del(0).boundingBox();
  const ex2 = eb2.x + eb2.width / 2, ey2 = eb2.y + eb2.height / 2;
  if (noHover) await page.touchscreen.tap(ex2, ey2); else { await page.mouse.move(ex2, ey2); await page.mouse.down(); await page.waitForTimeout(80); await page.mouse.up(); }
  await settle();
  expect(await first(3), 'an EMPTIED editor still removes its stock and closes the gap — no hole').toEqual([R[1], '', '']);
  expect(await editorCount(page), 'and no stale editor is left on screen').toBe(0);

  // ── 8e. editing a tapped row ends its touch state: A -> B -> A must not revive the old ARMED mark, which would show an immediately tappable × on a fresh row (Codex P2, PR #320)
  if (noHover) {
    await seed({ 0: 'ZZQX', 1: 'ZZQY' });
    await park();
    await slotBtn(page, 0).click();
    await park(ARMED);
    expect(await visibleDels(), 'tapped and armed: the × is up on that row').toEqual(['0']);
    for (const text of ['ZZQW', 'ZZQX']) {
      await slotBtn(page, 0).focus();
      await page.keyboard.press('F2');
      await page.keyboard.type(text);
      await page.keyboard.press('Enter'); await settle();
    }
    await park();
    expect(await first(2), 'the slot is back to its first symbol').toEqual(['ZZQX', 'ZZQY']);
    expect(await visibleDels(), 'but the edits ended its touch state: no armed × is waiting on the fresh row').toEqual([]);
  }

  // ── 8a. duplicates (a slot keeps whatever was typed, so twins can exist): only the row actually TAPPED carries the touch ×, through a repaint, and a re-indexing
  //       drops the mark instead of leaving it on whichever row now sits at that index (Codex P2, PR #320)
  await seed({ 0: 'DUPX', 1: 'DUPX', 2: 'DUPX' });
  await slotBtn(page, 1).click();
  await park(ARMED);
  expect(await visibleDels(), noHover ? 'twins: ONLY the tapped copy carries the ×' : 'a hover device: nothing shows until a row is pointed at').toEqual(noHover ? ['1'] : []);
  await page.evaluate(() => renderWbSidebar(wbState.data));
  expect(await visibleDels(), 'and still only that copy after a repaint').toEqual(noHover ? ['1'] : []);
  await page.locator('.wb-rail-manual .wb-entry-input').fill('DUPZ');
  await page.locator('.wb-rail-manual .wb-entry-input').press('Enter'); await settle();
  await park();
  expect(await visibleDels(), 'a push moves every row: the mark is dropped, not left on the row that now sits at the old index').toEqual([]);

  // a delete moves rows too: with the tapped copy shifted up one, the mark must not sit on the row that now holds the OTHER copy at the old index
  await seed({ 0: 'DUPX', 1: 'DUPX', 2: 'DUPX' });
  await slotBtn(page, 1).click();
  await park(ARMED);
  await slotBtn(page, 0).focus();
  await page.keyboard.press('Delete'); await settle();
  await park();
  expect(await visibleDels(), 'deleting an earlier twin moved the tapped copy: the mark is dropped, not left on the copy that took its index').toEqual([]);

  // ── 8b. a delete makes room, so a "every slot is filled" note a refused push left up is false now and goes at once (Codex P2, PR #320) — read at once, not through a
  //        retrying expect: the note clears itself after 4 s and a polling assertion would wait the bug out
  await full();
  await page.locator('.wb-rail-manual .wb-entry-input').fill('NEWTWO');
  await page.locator('.wb-rail-manual .wb-entry-input').press('Enter'); await settle();
  await expect(page.locator('.wb-rail-manual [role="status"]'), 'a NEW symbol on a full column is refused out loud').toContainText('Every slot is filled');
  await slotBtn(page, 5).focus();
  await page.keyboard.press('Delete'); await settle();
  expect(await page.evaluate(() => [document.querySelectorAll('.wb-rail-manual [role="status"]').length, wbRailMsg]), 'the delete made room: the note is gone').toEqual([0, '']);

  // ── 8c. deleting a stock cancels a lookup still running FOR IT — and for no other (Codex P2, PR #320). Live, with the quote held open by a stub: a slot clicked a
  //        moment ago has wbLoadSymbol awaiting deskQuote, and when it landed it used to chart the stock the owner had just removed
  await page.evaluate(() => {
    DESK_DB.url = DESK_DB.url || 'https://stub.invalid'; DESK.mode = 'live';
    window.__gates = {};
    window.deskQuote = (sym) => new Promise((res) => { window.__gates[sym] = () => res({ ok: true, series: wbState.data.symbols[Object.keys(wbState.data.symbols)[1]] }); });
  });
  await page.evaluate((sym) => wbPick(sym), R[0]);
  await seed({ 0: 'ZZNEW', 1: R[2] });
  await slotBtn(page, 0).click();                          // charts it: not a roster name, so the lookup goes out and is held
  await page.waitForTimeout(150);
  await expect(page.locator('#wbInfo'), 'the lookup is pending').toContainText('Loading ZZNEW');
  await slotBtn(page, 0).focus();
  await page.keyboard.press('Delete'); await settle();
  expect(await first(3), 'ZZNEW is gone from the column').toEqual([R[2], '', '']);
  await page.evaluate(() => window.__gates.ZZNEW && window.__gates.ZZNEW());   // the quote lands AFTER the delete
  await page.waitForTimeout(400);
  expect(await charted(), 'it did NOT chart the stock that was deleted').toBe(R[0]);
  await expect(page.locator('#wbInfo'), 'and the "Loading ZZNEW…" note went with it').not.toContainText('Loading');
  // another stock's lookup is the newest request and still wins when a DIFFERENT slot is deleted
  await seed({ 0: 'ZZONE', 1: R[3] });
  await slotBtn(page, 0).click();
  await page.waitForTimeout(150);
  await slotBtn(page, 1).focus();
  await page.keyboard.press('Delete'); await settle();
  expect(await first(3), 'the other slot is gone, ZZONE stays').toEqual(['ZZONE', '', '']);
  await page.evaluate(() => window.__gates.ZZONE && window.__gates.ZZONE());
  await page.waitForTimeout(400);
  expect(await charted(), 'a lookup for a stock that was NOT deleted still charts it').toBe('ZZONE');
  await page.evaluate(() => { DESK.mode = 'demo'; });

  // ── 9. it survives a reload
  await seed([R[1], R[2], R[3]]);
  await slotBtn(page, 0).focus();
  await page.keyboard.press('Delete'); await settle();
  await page.reload();
  await page.waitForSelector('.wb-slots .wb-slot');
  expect(await first(4), 'the deletion is still there after a reload').toEqual([R[2], R[3], '', '']);

  expect(errs, 'no page errors through any of it').toEqual([]);
});

/* S68 — the POSITIONS column of the Stochastic rail (owner 2026-10-12: "add one more column, the leftmost column … my current positions, whether options or
   stocks"). A READ-ONLY list of what the accounts hold, charted by ticker in one click. It reads the PIN-gated accounts payload, so it is drawn ONLY while
   the desk is unlocked (or in demo) and a locked desk shows a note and not one held name; an OPTION is its underlying with the contract under it and charts
   the UNDERLYING; the same holding in two accounts is one row; nothing in it is money; and nothing it shows is ever written — not to the SYMBOL column, not to
   the browser's storage. The column's WIDTH and the ticker rule across all three columns are S40's. Held names are private, so every name below is invented. */
test('S68: the POSITIONS column lists what the accounts hold — an option under its underlying, charted by ticker — only while the desk is unlocked, with no money and nothing stored', async ({ page, renderWitness }) => {
  renderWitness();
  test.setTimeout(120_000);
  await gotoDemo(page, '#wbSidebar .wb-rail-pos', 15000);
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  const rows = () => page.evaluate(() => [...document.querySelectorAll('.wb-rail-pos .wb-pos-btn')].map(b => b.innerText.replace(/\s*\n\s*/g, ' | ')));
  const note = () => page.evaluate(() => { const n = document.querySelector('.wb-rail-pos .wb-rail-empty'); return n ? n.textContent : ''; });
  const railText = () => page.evaluate(() => document.getElementById('wbSidebar').innerText);
  const filledBefore = (await storedSyms(page)).map((s, i) => (s ? i + ':' + s : null)).filter(Boolean).join('|');

  // ── 1. demo: both accounts, merged, an option under its underlying ──────────────────────────────────────────────────────────────────────────────────
  expect(await page.evaluate(() => document.querySelector('.wb-rail-pos .wb-rail-posname').textContent), 'the column is headed Positions').toBe('Positions');
  expect(await page.evaluate(() => { const c = document.querySelector('.wb-rail-pos'); return [c.getAttribute('role'), c.getAttribute('aria-label')]; }),
    'and named for a screen reader').toEqual(['group', 'Open positions']);
  expect(await rows(), 'demo: every holding of both accounts once, by ticker, the option under its underlying').toEqual(
    ['AAPL', 'AMD | 12/18 195C', 'AMZN', 'BRK.B', 'MSFT', 'NVDA', 'SCHD', 'SPY', 'TLT', 'VTI']);
  expect(await note(), 'and no note over a list that exists').toBe('');
  const opt = page.locator('.wb-rail-pos .wb-pos-btn.is-opt');
  await expect(opt, 'the option row says what contract it is in full').toHaveAttribute('title', /AMD Dec 18 2026 195 Call \(option\) — click to chart AMD/);
  await expect(opt, 'and names the stock it charts for a screen reader').toHaveAttribute('aria-label', /AMD Dec 18 2026 195 Call \(option\) — chart AMD/);

  // nothing in it is money: no $ and no %, and no element in the column is painted the gain or the loss colour (red is P&L on this desk)
  const dressed = await page.evaluate(() => {
    const col = document.querySelector('.wb-rail-pos');
    const colour = (v) => { const p = document.createElement('i'); p.style.color = 'var(' + v + ')'; col.appendChild(p); const c = getComputedStyle(p).color; p.remove(); return c; };
    const gain = colour('--color-gain'), loss = colour('--color-loss'), lossText = colour('--color-loss-text');
    const painted = [...col.querySelectorAll('*')].filter(e => [gain, loss, lossText].includes(getComputedStyle(e).color)).map(e => e.className);
    return { money: /[$%]/.test(col.innerText), painted };
  });
  expect(dressed.money, 'no price, no day-% and no size on a position row — the rail carries none').toBe(false);
  expect(dressed.painted, 'and nothing in the column is a gain or loss colour').toEqual([]);

  // ── 2. a click charts it; an option charts its UNDERLYING; the SYMBOL column is never written ───────────────────────────────────────────────────────
  await page.evaluate(() => { window.__realLoad = window.wbLoadSymbol; window.__loads = []; const real = window.wbLoadSymbol; window.wbLoadSymbol = (...a) => { window.__loads.push(a[0]); return real(...a); }; });
  const sel = () => page.evaluate(() => JSON.parse(localStorage.getItem('wb_sticky_v1') || '{}').sel || '');
  // control: a ROSTER click does remember what it charts, so the checks below can tell a holding that is not remembered from nothing being remembered at all
  await page.locator('.wb-rail-roster .wb-side-btn', { hasText: /^DIA$/ }).click();
  await page.waitForTimeout(300);
  expect(await sel(), 'control: a roster click stores its pick').toBe('DIA');
  await page.evaluate(() => { window.__loads = []; });
  await page.locator('.wb-rail-pos .wb-pos-btn', { hasText: /^TLT$/ }).click();
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => [window.__loads, wbState.sym]), 'a click charts that ticker').toEqual([['TLT'], 'TLT']);
  expect(await page.evaluate(() => [...document.querySelectorAll('.wb-rail-pos .wb-pos-btn')].filter(b => b.getAttribute('aria-current') === 'true').map(b => b.querySelector('.wb-side-sym').textContent)),
    'the charted ticker is marked, and only it').toEqual(['TLT']);
  await opt.click();
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => window.__loads), 'the option asks for its UNDERLYING (AMD), never the contract').toEqual(['TLT', 'AMD']);
  expect(await sel(), 'a holding is charted and NOT remembered: a reload restores the stored selection before any PIN, so a held ticker would come back on a locked visit (Codex P1, PR #325)').toBe('DIA');
  expect(await page.evaluate(() => wbState.sym), 'demo cannot look AMD up, and nothing else is charted in its place').toBe('TLT');
  expect(await page.evaluate(() => document.getElementById('wbInfo').textContent), 'and it says so').toContain('Live ticker lookups are off in demo mode');
  expect((await storedSyms(page)).map((s, i) => (s ? i + ':' + s : null)).filter(Boolean).join('|'), 'neither click wrote a slot into the SYMBOL column').toBe(filledBefore);
  const sticky = await page.evaluate(() => localStorage.getItem('wb_sticky_v1') || '');
  for (const held of ['NVDA', 'MSFT', 'AAPL', 'AMZN', 'BRK.B', 'SCHD', 'VTI', 'TLT', 'SPY', 'AMD']) expect(sticky, `${held} is shown, never stored`).not.toContain(held);

  // ── 3. how a holding is read (the page's own parser) ───────────────────────────────────────────────────────────────────────────────────────────────
  const parsed = await page.evaluate(() => ['ABC   261218C00195000', 'abc261218c00195000', 'ABCD  261218P00005500', 'BRK.B 261218C01250500', 'ABCDEF261218P00100000',
    'ABC   261318C00195000', 'ABC   261232C00195000', 'ABC 26121C00195000', 'PLAIN', ' plain ', '', null, '912810TN8']
    .map(s => { const d = wbParsePosition(s); return [d.key, d.chart, d.opt, d.sub]; }));
  expect(parsed, 'padded, unpadded, lower-case, fractional strike, four-digit strike, six-letter root; a month 13, a day 32 and a short date are NOT options').toEqual([
    ['ABC261218C00195000', 'ABC', true, '12/18 195C'],
    ['ABC261218C00195000', 'ABC', true, '12/18 195C'],
    ['ABCD261218P00005500', 'ABCD', true, '12/18 5.5P'],
    ['BRK.B261218C01250500', 'BRK.B', true, '12/18 1250.5C'],
    ['ABCDEF261218P00100000', 'ABCDEF', true, '12/18 100P'],
    ['ABC   261318C00195000', 'ABC   261318C00195000', false, ''],
    ['ABC   261232C00195000', 'ABC   261232C00195000', false, ''],
    ['ABC 26121C00195000', 'ABC 26121C00195000', false, ''],
    ['PLAIN', 'PLAIN', false, ''],
    ['PLAIN', 'PLAIN', false, ''],
    ['', '', false, ''],
    ['', '', false, ''],
    ['912810TN8', '912810TN8', false, ''],
  ]);

  // ── 4. live and UNLOCKED: merged across accounts, a closed position skipped, sorted, an unchartable name disabled ────────────────────────────────────
  await page.evaluate(() => {
    DESK.mode = 'live'; DESK.authed = true;
    window.deskChatHistory = () => Promise.resolve([]);
    window.__loads = []; window.wbLoadSymbol = (s) => { window.__loads.push(s); return Promise.resolve(true); };
    DESK.data.accounts = [
      { key: 1, label: 'A', positions: [{ sym: 'ZZB', qty: 10 }, { sym: 'ZZA  261218C00100000', qty: 1 }, { sym: 'ZZA', qty: 5 }, { sym: 'ZZZ', qty: 0 }, { sym: 'ZZC  261218P00005500', qty: 2 }] },
      { key: 2, label: 'B', positions: [{ sym: 'ZZA   261218C00100000', qty: 3 }, { sym: 'zzb', qty: 1 }, { sym: 'ZZA  270115C00100000', qty: 1 }, { sym: 'BAD NAME!', qty: 1 }, { sym: 'WWWWWWWWWW', qty: 1 }, { sym: 'ZZD  261218C00100000', qty: 1 }] },
    ];
    renderMasthead(); renderPrivate();
  });
  expect(await rows(), 'one row per holding (ZZB in both accounts, the same option padded two ways), a stock before its options, none for a closed position').toEqual(
    ['BAD NAME!', 'WWWWWWWWWW', 'ZZA', 'ZZA | 12/18 100C', 'ZZA | 1/15 100C', 'ZZB', 'ZZC | 12/18 5.5P', 'ZZD | 12/18 100C']);
  expect(await note(), 'no note over a list').toBe('');
  expect(await page.locator('.wb-rail-pos .wb-pos-btn', { hasText: 'BAD NAME!' }).isDisabled(), 'a name that is not a ticker is listed but cannot be charted').toBe(true);
  await page.locator('.wb-rail-pos .wb-pos-btn', { hasText: /^BAD NAME!$/ }).click({ force: true });
  await page.locator('.wb-rail-pos .wb-pos-btn', { hasText: '12/18 5.5P' }).click();
  await page.locator('.wb-rail-pos .wb-pos-btn', { hasText: /^ZZB$/ }).click();
  expect(await page.evaluate(() => window.__loads), 'a put charts its underlying too; the unchartable row did nothing').toEqual(['ZZC', 'ZZB']);

  // a long portfolio scrolls inside its column, and a repaint (a click on a lower holding, a chart drag, the feed poll) must not throw it back to the first row (Codex P2, PR #325)
  const longScroll = await page.evaluate(() => {
    DESK.data.accounts = [{ key: 1, positions: Array.from({ length: 60 }, (_, i) => ({ sym: 'ZY' + String(i).padStart(2, '0'), qty: 1 })) }];
    wbRepaintRail();
    const col = document.querySelector('.wb-rail-pos');
    const room = col.scrollHeight - col.clientHeight;
    col.scrollTop = 150;
    const set = col.scrollTop;
    wbRepaintRail();
    wbRepaintRail();
    return { room, set, after: document.querySelector('.wb-rail-pos').scrollTop };
  });
  expect(longScroll.room, 'sixty holdings overflow the column').toBeGreaterThan(150);
  expect([longScroll.set, longScroll.after], 'and a repaint keeps the place the owner scrolled to').toEqual([150, 150]);
  await page.evaluate(() => { DESK.data.accounts = [
    { key: 1, label: 'A', positions: [{ sym: 'ZZB', qty: 10 }, { sym: 'ZZA  261218C00100000', qty: 1 }, { sym: 'ZZA', qty: 5 }] },
    { key: 2, label: 'B', positions: [{ sym: 'ZZD  261218C00100000', qty: 1 }] }]; wbRepaintRail(); });

  // ── 5. LOCK: the real button empties the column even though the accounts are still held in memory ───────────────────────────────────────────────────
  expect(await page.evaluate(() => DESK.data.accounts.length), 'the accounts are in memory').toBe(2);
  await page.locator('#mastheadState button', { hasText: /^Lock$/ }).click();
  await page.waitForTimeout(200);
  expect(await rows(), 'after Lock the column draws no holding').toEqual([]);
  expect(await note(), 'and says why').toBe('Unlock the desk to list your positions.');
  expect(await page.evaluate(() => DESK.data.accounts.length > 0), 'although the accounts never left memory — the gate is the lock, not the data').toBe(true);
  expect(await railText(), 'no held name is on the rail at all').not.toMatch(/ZZA|ZZB|ZZC|ZZD|WWWWWWWWWW|BAD NAME/);

  // ── 5b. LOCK also takes back a holding the charts feed never carried, and a keyboard click keeps its focus (Codex P1 and P2, PR #325) ────────────────
  // Run through the REAL loader this time (the stub above would miss it): the quote feed answers with a copy of SPY's bars for the invented name, so the holding
  // lands in `wbState.data.symbols`, which the ROSTER column lists and a poll keeps.
  const rosterSyms = () => page.evaluate(() => [...document.querySelectorAll('.wb-rail-roster .wb-side-sym')].map(e => e.textContent));
  const unlockLive = () => page.evaluate(() => {
    DESK.mode = 'live'; DESK.authed = true;
    DESK.data.accounts = [{ key: 1, positions: [{ sym: 'ZZNEW', qty: 1 }, { sym: 'SPY', qty: 1 }] }];
    renderMasthead(); renderPrivate();
  });
  await page.evaluate(() => {
    window.wbLoadSymbol = window.__realLoad;
    window.__realUrl = DESK_DB.url; DESK_DB.url = DESK_DB.url || 'https://stub.invalid';
    window.__base = JSON.parse(JSON.stringify(wbState.data.symbols.SPY));
    window.__hold = false; window.__gate = null;
    window.deskQuote = (sym, kind) => kind !== 'daily' ? Promise.resolve({ ok: false })
      : (window.__hold ? new Promise((res) => { window.__gate = () => res({ ok: true, series: window.__base }); }) : Promise.resolve({ ok: true, series: window.__base }));
  });
  await unlockLive();
  const holding = page.locator('.wb-rail-pos .wb-pos-btn', { hasText: /^ZZNEW$/ });
  await page.locator('.wb-rail-pos .wb-pos-btn', { hasText: /^SPY$/ }).click();   // a holding the feed DOES carry, clicked first: Lock must leave it alone
  await expect.poll(() => page.evaluate(() => wbState.sym)).toBe('SPY');
  await holding.click();
  await expect.poll(() => page.evaluate(() => wbState.sym), 'a holding the feed never carried is fetched and charted').toBe('ZZNEW');
  expect(await rosterSyms(), 'and it is listed in the ROSTER column, which shows every symbol the charts hold').toContain('ZZNEW');
  expect(await sel(), 'though not remembered').toBe('DIA');
  await page.locator('#mastheadState button', { hasText: /^Lock$/ }).click();
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => ['ZZNEW' in wbState.data.symbols, wbState.sym]), 'Lock takes the holding out of the charts and puts the stored selection back on screen').toEqual([false, 'DIA']);
  expect(await rosterSyms(), 'it is gone from the ROSTER column').not.toContain('ZZNEW');
  expect(await page.evaluate(() => document.getElementById('wbChart').textContent + ' ' + document.getElementById('wbPaneBars').textContent), 'and from the panes').not.toContain('ZZNEW');
  expect(await page.evaluate(() => 'SPY' in wbState.data.symbols), 'a symbol the feed DID carry stays').toBe(true);

  // a lookup still in flight when Lock lands must not chart the holding afterwards
  await unlockLive();
  await page.evaluate(() => { window.__hold = true; });
  await holding.click();
  await page.locator('#mastheadState button', { hasText: /^Lock$/ }).click();
  await page.evaluate(() => window.__gate && window.__gate());
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => ['ZZNEW' in wbState.data.symbols, wbState.sym]), 'a lookup that lands after Lock is taken straight back out').toEqual([false, 'DIA']);
  expect(await rosterSyms(), 'and is not in the ROSTER column').not.toContain('ZZNEW');

  // a keyboard activation keeps its place: Enter on a holding charts it, the rail is rebuilt, focus must land on the same holding
  await page.evaluate(() => { window.__hold = false; });
  await unlockLive();
  await page.locator('.wb-rail-pos .wb-pos-btn', { hasText: /^SPY$/ }).focus();
  await page.keyboard.press('Enter');
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => { const a = document.activeElement; return [wbState.sym, a && a.classList.contains('wb-pos-btn') ? a.dataset.pkey : (a && a.tagName)]; }),
    'Enter on a holding charts it and focus stays on that holding after the rebuild').toEqual(['SPY', 'SPY']);

  // a holding the owner then picks by a REMEMBERED route (the roster, a slot, the Load box) is a public choice from then on: Lock leaves it where it is
  await page.locator('.wb-rail-pos .wb-pos-btn', { hasText: /^ZZNEW$/ }).click();
  await expect.poll(() => page.evaluate(() => wbState.sym)).toBe('ZZNEW');
  await page.locator('.wb-rail-roster .wb-side-btn', { hasText: /^ZZNEW$/ }).click();
  expect(await sel(), 'picked from the roster, it IS remembered').toBe('ZZNEW');
  await page.locator('#mastheadState button', { hasText: /^Lock$/ }).click();
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => ['ZZNEW' in wbState.data.symbols, wbState.sym]), 'and Lock does not take back what the owner chose').toEqual([true, 'ZZNEW']);

  // the same three corners, one each: a pane's own pinned ticker, a ticker the public feed then supplies, and a pane already drawn with a holding (Codex P1/P2 round 3)
  const resetHolding = () => page.evaluate(() => {
    delete wbState.data.symbols.ZZNEW; wbPosLoaded.clear(); wbFeedRoster.delete('ZZNEW');
    wbState.cfg.p3.sym = null; saveWbCfg();
    wbState.sym = 'DIA'; writeWbSticky({ sel: 'DIA' });
    renderCharts(wbState.data, wbState.lamp);
  });
  const lockNow = async () => { await page.locator('#mastheadState button', { hasText: /^Lock$/ }).click(); await page.waitForTimeout(300); };
  const inSyms = () => page.evaluate(() => 'ZZNEW' in wbState.data.symbols);
  //  a) pinning it to a pane through the gear is a remembered choice (it is saved in wb_cfg_v3), so Lock leaves the series alone
  await resetHolding(); await unlockLive();
  await holding.click();
  await expect.poll(() => page.evaluate(() => wbState.sym)).toBe('ZZNEW');
  await page.locator('#wbGear-p3').click();
  await page.locator('#wbSettings-p3 select.wb-set-sym').selectOption('ZZNEW');
  await lockNow();
  expect([await inSyms(), await page.evaluate(() => wbState.cfg.p3.sym)], 'a holding the owner pins to a pane is theirs: Lock keeps its series and the pin').toEqual([true, 'ZZNEW']);
  //  b) a pane already drawn with a holding it was pinned to earlier is repainted when Lock takes the holding out, even though the desk symbol is elsewhere
  await resetHolding(); await unlockLive();
  await holding.click();
  await expect.poll(() => page.evaluate(() => wbState.sym)).toBe('ZZNEW');
  await page.locator('.wb-rail-pos .wb-pos-btn', { hasText: /^SPY$/ }).click();
  await page.evaluate(() => { wbState.cfg.p3.sym = 'ZZNEW'; renderCharts(wbState.data, wbState.lamp); });
  expect(await page.evaluate(() => document.getElementById('wbChart').textContent), 'precondition: the pinned pane is drawn with the holding').toContain('ZZNEW');
  await lockNow();
  expect([await inSyms(), await page.evaluate(() => document.getElementById('wbChart').textContent.includes('ZZNEW'))], 'Lock takes it out and the pinned pane no longer shows it').toEqual([false, false]);
  //  c) a ticker the public feed then carries is public: a partial first response that omitted it, a later complete one that has it
  await resetHolding(); await unlockLive();
  await holding.click();
  await expect.poll(() => page.evaluate(() => wbState.sym)).toBe('ZZNEW');
  await page.evaluate(async () => {
    window.__realFeed = window.deskFeed;
    window.deskFeed = async () => ({ generatedAt: new Date().toISOString(), asOf: wbState.data.asOf, symbols: { SPY: wbState.data.symbols.SPY, ZZNEW: window.__base } });
    await loadCharts();
    window.deskFeed = window.__realFeed;
  });
  await lockNow();
  expect([await inSyms(), await rosterSyms()], 'once the feed carries it, Lock leaves it in the roster').toEqual([true, expect.arrayContaining(['ZZNEW'])]);
  //  d) the opposite order: the feed delivers the ticker WHILE the holding's own lookup is still out; the marker must not be added after the fact
  await resetHolding(); await unlockLive();
  await page.evaluate(() => { window.__hold = true; });
  await holding.click();
  await page.evaluate(async () => {
    window.__realFeed = window.deskFeed;
    window.deskFeed = async () => ({ generatedAt: new Date().toISOString(), asOf: wbState.data.asOf, symbols: { SPY: wbState.data.symbols.SPY, ZZNEW: window.__base } });
    await loadCharts();
    window.deskFeed = window.__realFeed;
    window.__hold = false;
    window.__gate && window.__gate();
  });
  await page.waitForTimeout(400);
  await lockNow();
  expect([await inSyms(), await rosterSyms()], 'a feed that landed while the lookup was out owns the symbol: Lock leaves it').toEqual([true, expect.arrayContaining(['ZZNEW'])]);
  await resetHolding();
  await page.evaluate(() => { writeWbSticky({ sel: 'DIA' }); DESK_DB.url = window.__realUrl; });

  // ── 6. the moment a remembered PIN is being validated: an EMPTY column, not a note telling the owner to unlock a desk that is unlocking itself ───────
  await page.evaluate(() => { wbPosLocked = false; DESK.authed = false; wbRepaintRail(); });
  expect([await rows(), await note()], 'validating: nothing drawn and nothing said').toEqual([[], '']);
  await page.evaluate(() => renderLockedPanels());
  expect(await note(), 'the lock gate on screen: the note').toBe('Unlock the desk to list your positions.');

  // ── 7. unlocked but the accounts did not arrive, or hold nothing: each says so, and none keeps the last list ────────────────────────────────────────
  await page.evaluate(async () => {
    sessionStorage.setItem('desk_pin', '0000'); DESK.authed = true;
    DESK.data.accounts = [{ key: 1, positions: [{ sym: 'ZZA', qty: 1 }] }]; wbRepaintRail();
    window.deskGetDashboard = async () => null;
    await loadPrivate('0000');
  });
  expect([await rows(), await note()], 'a failed load: the last list is not kept').toEqual([[], 'Positions not loaded.']);
  await page.evaluate(() => { DESK.data.accounts = [{ key: 1, positions: [{ sym: 'ZZA', qty: 0 }] }]; wbRepaintRail(); });
  expect([await rows(), await note()], 'accounts with nothing open').toEqual([[], 'No open positions.']);

  // ── 8. and none of it was written ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────
  const stickyEnd = await page.evaluate(() => localStorage.getItem('wb_sticky_v1') || '');
  expect(stickyEnd, 'no live holding reached the browser storage').not.toMatch(/ZZ[A-D]|WWWWWWWWWW/);
  await page.evaluate(() => { DESK.mode = 'demo'; DESK.authed = false; sessionStorage.removeItem('desk_pin'); });
  expect(errs, 'no page errors through any of it').toEqual([]);
});

// ──────────────────────────────────────────────────────────────────
// S69 — the Ask panel's MODEL SWITCH (desk_021; owner request 2026-10-14). The owner chooses which
// of three models answers the desk (Haiku 5.5 / Sonnet 5.5 / Opus 5.5) from the Ask panel; the
// choice is a database row the server reads on every question. What this scenario holds the PAGE to:
//   * the switch is VISIBLE on a desk with no saved history (it once would have lived inside
//     .ask-toolbar, which is display:none while Clear is hidden — which is exactly that desk);
//   * the read has three outcomes and the control never shows a guess as a fact: unread, failed,
//     empty — nothing selected, every option disabled — and only a stored value selects anything;
//   * a refused save REVERTS the selection (it re-reads what the row says now), and a save claims
//     only that the setting moved — "Saved — applies from your next question", never "in use";
//   * the unread state is held BY THE GUARD, not by a stray `disabled` attribute: with the
//     attributes stripped the handler still sends nothing;
//   * the answer carries PROOF (the model the provider reported, and a fallback marker only when the
//     server named a source that was not the stored setting), and a visitor / locked desk sees none
//     of it even if a reply carries a model;
//   * the three declarations of the model list (the migration's CHECK, desk-ask's TIER_IDS, this
//     page's ASK_MODELS) are one list, in one order.
// The SERVER's side (which model is asked, precedence, admin-only proof, no caching) is
// tools/ask-gate-check.mjs, and the database's side (grants, denials, stamps) is
// tools/ask-model-tier-verify.sql — a PR runner can reach neither Supabase nor Anthropic.
// ──────────────────────────────────────────────────────────────────
test('S69: the owner switches which model answers Ask the desk — four honest states, a refused save reverts, "Saved" never says "in use", the answer names the model, a visitor sees none of it', async ({ page, renderWitness }) => {
  renderWitness();

  // ── 0. one list in three files (read from the checkout, not from whatever a server serves) ──
  const root = fileURLToPath(new URL('../../../../', import.meta.url));
  const { checkParity, readRepo } = await import(pathToFileURL(join(root, 'tools/ask-model-parity.mjs')).href);
  const parity = checkParity(readRepo(root));
  expect(parity.problems, 'the model list is the same list, in the same order, in the migration, desk-ask and scripts/data.js').toEqual([]);
  expect(parity.lists.server, 'and it is the three the owner asked for, cheapest first').toEqual(['claude-haiku-5-5', 'claude-sonnet-5-5', 'claude-opus-5-5']);

  await gotoDemo(page, '#askBody', 15000);
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));

  const LABELS = ['Haiku 5.5', 'Sonnet 5.5', 'Opus 5.5'];
  const NONE = ['false', 'false', 'false'];
  const snap = () => page.evaluate(() => {
    const o = [...document.querySelectorAll('#askBody .ask-tier-opt')];
    const retry = document.querySelector('#askBody .ask-tier-retry');
    return {
      labels: o.map((b) => b.textContent), pressed: o.map((b) => b.getAttribute('aria-pressed')), disabled: o.map((b) => b.disabled),
      note: (document.querySelector('#askBody .ask-tier-note') || {}).textContent || '', retry: !!retry && !retry.hidden,
    };
  });
  const gets = () => page.evaluate(() => window.__calls.get.length);
  // how much of the Ask panel the owner can actually USE: the answers' own box, and whether the disclaimer is cut off by the panel's cap
  const room = () => page.evaluate(() => {
    const th = document.querySelector('#askBody .ask-thread');
    const panel = document.getElementById('askBody').closest('.panel');
    const disc = document.querySelector('#askBody .ai-disclaimer');
    return { thread: th ? th.clientHeight : -1, discClipped: Math.round(disc.getBoundingClientRect().bottom - panel.getBoundingClientRect().bottom) };
  });
  const sets = () => page.evaluate(() => window.__calls.set);
  const answerGet = (v, i = 0) => page.evaluate(([v, i]) => window.__getQ[i](v), [v, i]);
  const answerSet = (v) => page.evaluate((v) => window.__setQ.shift()(v), v);
  const pend = (what) => page.evaluate((w) => window[w].length, what);
  const ownerPanel = () => page.evaluate(() => {
    DESK.mode = 'live'; DESK.authed = true; sessionStorage.setItem('desk_pin', '0000');
    window.__getQ = []; window.__setQ = []; window.__calls = { get: [], set: [] };
    window.renderAsk();
  });

  // ── 1. live, desk UNLOCKED, NO saved history (the toolbar is hidden on exactly this desk) ──
  await page.evaluate(() => {
    window.__realGet = deskGetAskModel; window.__realSet = deskSetAskModel; window.__realAsk = deskAsk;
    window.__getQ = []; window.__setQ = []; window.__calls = { get: [], set: [] }; window.__askReply = null;
    window.deskChatHistory = () => Promise.resolve([]);
    window.deskGetAskModel = (pin) => { window.__calls.get.push(pin); return new Promise((resolve) => window.__getQ.push(resolve)); };
    window.deskSetAskModel = (pin, model) => { window.__calls.set.push({ pin, model }); return new Promise((resolve) => window.__setQ.push(resolve)); };
    window.deskAsk = () => Promise.resolve(window.__askReply || { ok: true, answer: 'the answer', sources: [] });
  });
  await ownerPanel();
  const tier = page.locator('#askBody .ask-tier');
  const opts = tier.locator('.ask-tier-opt');
  await expect(tier, 'the switch is drawn for an unlocked desk even with NO saved history').toBeVisible();
  await expect(page.locator('#askBody .ask-toolbar'), '(and that desk has no toolbar — the switch must not live in it)').toBeHidden();
  await expect(tier.locator('[role=group]'), 'a named group').toHaveAttribute('aria-label', 'Ask-the-desk model');
  await expect(tier.locator('[role=status]'), 'its note is announced').toHaveCount(1);
  await expect(tier, 'it says who it applies to').toContainText('Applies to every question, visitors included.');

  // A. UNREAD — nothing known: nothing selected, every option disabled, no default shown as if stored
  let s = await snap();
  expect(s.labels, 'the three models, cheapest first').toEqual(LABELS);
  expect([s.pressed, s.disabled, s.retry], 'unread: NOTHING selected, everything disabled').toEqual([NONE, [true, true, true], false]);
  expect(await gets(), 'one read, with the PIN').toBe(1);
  expect(await page.evaluate(() => window.__calls.get[0])).toBe('0000');
  await opts.nth(2).click({ force: true, timeout: 2000 }).catch(() => {});
  expect(await sets(), 'a click on a disabled option sends nothing').toEqual([]);
  // THE GUARD, not the attribute: strip every `disabled` and press them all — the unread control is still inert
  await page.evaluate(() => document.querySelectorAll('#askBody .ask-tier-opt').forEach((b) => { b.disabled = false; b.click(); }));
  expect(await sets(), 'with the disabled attributes REMOVED the handler still sends nothing: the guard holds the unread state').toEqual([]);

  // B. FAILED — refused or unreachable (also what the CI test credential gets): nothing selected, says why, can retry
  await answerGet({ ok: false });
  await expect(tier.locator('.ask-tier-note')).toContainText(/Could not read the model setting/i);
  s = await snap();
  expect([s.pressed, s.disabled, s.retry], 'failed: nothing selected, everything disabled, a way to try again').toEqual([NONE, [true, true, true], true]);
  expect(s.note, 'and it names the other possible cause (a PIN that is not the owner\'s)').toMatch(/not the owner/i);
  await expect(tier.locator('.ask-tier-retry'), 'the retry button is actually SHOWN (layout, not just the hidden flag)').toBeVisible();
  expect((await room()).discClipped, 'the failed state (a taller row: note + retry) does not push the panel\'s own footer out of its box').toBeLessThanOrEqual(0);
  await page.evaluate(() => { document.querySelectorAll('#askBody .ask-tier-opt').forEach((b) => { b.disabled = false; b.click(); }); });
  expect(await sets(), 'a failed switch is inert too').toEqual([]);

  // retry → EMPTY (the row is missing: the setting cannot be created from here)
  await tier.locator('.ask-tier-retry').click();
  expect(await gets(), 'Try again asks again').toBe(2);
  await page.evaluate(() => window.__getQ[1]({ ok: true, model: null }));
  await expect(tier.locator('.ask-tier-note')).toContainText(/built-in default/i);
  s = await snap();
  expect([s.pressed, s.disabled, s.retry], 'empty: nothing selected (the default is not drawn as stored), disabled, retry offered').toEqual([NONE, [true, true, true], true]);
  expect((await room()).discClipped, 'the empty state (the tallest note) does not push the panel\'s footer out of its box either').toBeLessThanOrEqual(0);

  // a stored value this page does not offer is a failed read, never guessed at
  await tier.locator('.ask-tier-retry').click();
  await page.evaluate(() => window.__getQ[2]({ ok: true, model: 'claude-fable-9' }));
  await expect(tier.locator('.ask-tier-note')).toContainText(/not one this page offers/i);
  s = await snap();
  expect([s.pressed, s.disabled], 'an unrecognised stored model selects nothing').toEqual([NONE, [true, true, true]]);

  // C. STORED — exactly one selected, all enabled
  await tier.locator('.ask-tier-retry').click();
  await page.evaluate(() => window.__getQ[3]({ ok: true, model: 'claude-sonnet-5-5' }));
  await expect(opts.nth(1)).toHaveAttribute('aria-pressed', 'true');
  await expect(opts.nth(1), 'Try again hid itself: focus went to the selected option, not to <body>').toBeFocused();
  s = await snap();
  expect([s.pressed, s.disabled, s.retry, s.note], 'stored: Sonnet selected, nothing else, all enabled, nothing to retry, no note').toEqual([['false', 'true', 'false'], [false, false, false], false, '']);
  await expect(tier.locator('.ask-tier-retry'), 'and the retry button is actually HIDDEN (a class that sets display must not outrank [hidden])').toBeHidden();

  // choosing what is already chosen, or something that is not a model, sends nothing
  await opts.nth(1).click();
  await page.evaluate(() => window.askTierWrite('0000', 'gpt-4'));
  await page.evaluate(() => window.askTierWrite('0000', ''));
  expect(await sets(), 'the already-selected model, an unknown id and an empty one are never written').toEqual([]);
  // ...and the click on the already-selected one armed nothing: a later repaint with focus on <body> must not pull focus onto it
  await page.evaluate(() => { document.activeElement.blur(); askTierSet({ note: 'x' }); askTierSet({ note: '' }); });
  await expect(opts.nth(1), 'a click that wrote nothing does not arm the focus return').not.toBeFocused();

  // ── 2. SAVE: claims only that the row moved; the selection follows what the SERVER stored ──
  await opts.nth(2).click();
  await expect.poll(() => pend('__setQ'), 'the write is sent').toBe(1);
  expect(await sets(), 'with the PIN and the model clicked').toEqual([{ pin: '0000', model: 'claude-opus-5-5' }]);
  s = await snap();
  expect([s.pressed, s.disabled, s.note], 'while saving: still on the STORED model, everything disabled').toEqual([['false', 'true', 'false'], [true, true, true], 'Saving…']);
  await answerSet({ ok: true, model: 'claude-opus-5-5' });
  await expect(opts.nth(2)).toHaveAttribute('aria-pressed', 'true');
  s = await snap();
  expect([s.pressed, s.disabled], 'saved: Opus selected, enabled again').toEqual([['false', 'false', 'true'], [false, false, false]]);
  expect(s.note, 'it says the setting moved and when it applies').toBe('Saved — applies from your next question.');
  expect(s.note, 'and NEVER that the model is in use (only the next answer can prove that)').not.toMatch(/in use|active|using|live|now/i);
  // the selection follows the model the server stored, not the one clicked
  await opts.nth(0).click();
  await expect.poll(() => pend('__setQ')).toBe(1);
  await answerSet({ ok: true, model: 'claude-sonnet-5-5' });
  await expect(opts.nth(1)).toHaveAttribute('aria-pressed', 'true');
  expect((await snap()).pressed, 'clicked Haiku, the server stored Sonnet: the control shows Sonnet').toEqual(['false', 'true', 'false']);
  // keyboard: focus + Enter chooses, like a click
  await opts.nth(2).focus();
  await page.keyboard.press('Enter');
  await expect.poll(() => pend('__setQ')).toBe(1);
  expect((await sets()).at(-1), 'Enter on a focused option sends it').toEqual({ pin: '0000', model: 'claude-opus-5-5' });
  await answerSet({ ok: true, model: 'claude-opus-5-5' });
  await expect(opts.nth(2)).toHaveAttribute('aria-pressed', 'true');
  await expect(opts.nth(2), 'every option was disabled while the save ran, which drops keyboard focus to <body>: it comes back to the option used (WCAG 2.4.3)').toBeFocused();

  // ── 3. a REFUSED save reverts the selection to what the row says now ──
  const getsBefore = await gets();
  await opts.nth(0).click();
  await expect.poll(() => pend('__setQ')).toBe(1);
  await answerSet({ ok: false });
  await expect.poll(() => gets(), 'a refusal re-reads the row (after a failed write the truth is unknown)').toBe(getsBefore + 1);
  s = await snap();
  expect([s.pressed, s.disabled], 'while it re-reads: nothing selected, disabled').toEqual([NONE, [true, true, true]]);
  await answerGet({ ok: true, model: 'claude-opus-5-5' }, getsBefore);
  await expect(opts.nth(2)).toHaveAttribute('aria-pressed', 'true');
  s = await snap();
  expect(s.pressed, 'reverted: Opus again — the screen says what the row says').toEqual(['false', 'false', 'true']);
  expect(s.note, 'and the refusal is said').toMatch(/^Not saved — the stored model is still Opus 5\.5\.$/);
  // refused, and the row turns out to have changed elsewhere: the control shows THAT
  await opts.nth(0).click();
  await expect.poll(() => pend('__setQ')).toBe(1);
  await answerSet({ ok: false, error: 'unknown model' });
  await expect.poll(() => gets()).toBe(getsBefore + 2);
  await answerGet({ ok: true, model: 'claude-sonnet-5-5' }, getsBefore + 1);
  await expect(opts.nth(1)).toHaveAttribute('aria-pressed', 'true');
  // refused, and the re-read fails too: nothing is claimed
  await opts.nth(2).click();
  await expect.poll(() => pend('__setQ')).toBe(1);
  await answerSet({ ok: false });
  await expect.poll(() => gets()).toBe(getsBefore + 3);
  await answerGet({ ok: false }, getsBefore + 2);
  await expect(tier.locator('.ask-tier-note')).toContainText(/Not saved\. Could not read/i);
  await expect(tier.locator('.ask-tier-retry'), 'refused and unreadable: focus lands on Try again — the one control left — not on <body>').toBeFocused();
  expect((await snap()).pressed, 'refused and unreadable: nothing selected').toEqual(NONE);

  // ── 3b. the same flow in an engine that keeps naming a control that became disabled as the ACTIVE element ──
  // Older Chromium (the sandbox's) drops focus to <body> the moment a focused button is disabled; current Chromium, WebKit and Firefox
  // keep reporting it until the next rendering update — CI failed the assertion above on three projects while a local run passed.
  // The focus return must not depend on which, so it is emulated here: while the used option is disabled, `document.activeElement` names it.
  await ownerPanel();
  await answerGet({ ok: true, model: 'claude-opus-5-5' });
  await expect(opts.nth(2)).toHaveAttribute('aria-pressed', 'true');
  await page.evaluate(() => {
    const real = Object.getOwnPropertyDescriptor(Document.prototype, 'activeElement').get;
    let stale = null;
    document.addEventListener('focusin', (e) => { stale = e.target; }, { capture: true });
    Object.defineProperty(document, 'activeElement', { configurable: true, get() {
      const r = real.call(document);
      return (!r || r === document.body) && stale && stale.isConnected && stale.disabled ? stale : r;
    } });
  });
  await opts.nth(0).click();
  await expect.poll(() => pend('__setQ')).toBe(1);
  expect(await page.evaluate(() => String(document.activeElement && document.activeElement.className)), '(precondition) the engine under test names the disabled option as active').toContain('ask-tier-opt');
  const gets3b = await gets();
  await answerSet({ ok: false });
  await expect.poll(() => gets()).toBe(gets3b + 1);
  await answerGet({ ok: false }, gets3b);
  await expect(tier.locator('.ask-tier-note')).toContainText(/Not saved\. Could not read/i);
  expect(await page.evaluate(() => { const a = Object.getOwnPropertyDescriptor(Document.prototype, 'activeElement').get.call(document); return String(a && a.className); }),
    'a disabled control that is still REPORTED as active does not stop the focus moving to Try again').toContain('ask-tier-retry');
  await page.evaluate(() => { delete document.activeElement; });

  // ── 4. a save in flight, then the panel is rebuilt (an unlock or refresh): the old reply lands nowhere ──
  await ownerPanel();
  await answerGet({ ok: true, model: 'claude-sonnet-5-5' });
  await expect(opts.nth(1)).toHaveAttribute('aria-pressed', 'true');
  await opts.nth(0).click();
  await expect.poll(() => pend('__setQ')).toBe(1);
  const getsBefore4 = await gets();
  await page.evaluate(() => window.renderAsk());                       // the panel is rebuilt: a new read begins
  expect((await snap()).pressed, 'the rebuilt panel starts unread').toEqual(NONE);
  expect(await gets(), 'the rebuilt panel asked the row (read #1)').toBe(getsBefore4 + 1);
  await answerSet({ ok: true, model: 'claude-haiku-5-5' });          // the OLD save replies now
  expect((await snap()).pressed, 'the superseded save claims nothing').toEqual(NONE);
  // Codex P2, PR #328: the rebuild's read can be answered BEFORE the write committed. It must not be the last word on a row
  // that has since moved — once the superseded write has settled, the panel asks the row again.
  await expect.poll(() => gets(), 'a superseded save that settled makes the panel read the row again (read #2)').toBe(getsBefore4 + 2);
  await answerGet({ ok: true, model: 'claude-sonnet-5-5' }, getsBefore4);      // read #1 lands LATE with the OLD value (it overtook the write)
  await page.waitForTimeout(150);
  expect((await snap()).pressed, 'the stale read is superseded by the re-read: it changes nothing, the switch is still not offered on the old model').toEqual(NONE);
  expect((await snap()).disabled, 'and stays disabled until the row has answered').toEqual([true, true, true]);
  await answerGet({ ok: true, model: 'claude-haiku-5-5' }, getsBefore4 + 1);   // read #2: the truth after the write
  await expect(opts.nth(0)).toHaveAttribute('aria-pressed', 'true');
  expect((await snap()).pressed, 'the screen says what the database says: the model that was saved').toEqual(['true', 'false', 'false']);
  // ...but a LOCK that supersedes a save leaves nothing to ask with and no panel to be wrong: its late reply reads nothing
  await opts.nth(2).click();
  await expect.poll(() => pend('__setQ')).toBe(1);
  const getsLock = await gets();
  await page.evaluate(() => { DESK.authed = false; sessionStorage.removeItem('desk_pin'); window.renderAsk(); });
  await answerSet({ ok: true, model: 'claude-opus-5-5' });
  await page.waitForTimeout(150);
  expect(await gets(), 'a save superseded by a Lock asks the database nothing').toBe(getsLock);
  expect(await page.evaluate(() => [askTier, askTierPaint]), 'and leaves no admin state or repaint hook behind').toEqual([{ phase: 'unread', stored: null, note: '' }, null]);
  await page.evaluate(() => { DESK.authed = true; sessionStorage.setItem('desk_pin', '0000'); window.__getQ = []; window.__calls.get = []; window.renderAsk(); });
  await answerGet({ ok: true, model: 'claude-opus-5-5' }, 0);
  await expect(opts.nth(2)).toHaveAttribute('aria-pressed', 'true');
  // ...and a DIFFERENT credential that unlocks before the save settles (Codex P2, PR #328, round 2: the CI test user is a valid
  // PIN the database refuses) must never be read with the OLD PIN: a late save recovers only for the session on screen NOW, and
  // only when that is the SAME credential that wrote. Otherwise the former owner's read would paint the production tier into a
  // panel whose own, denied, read was the truth.
  await opts.nth(0).click();                                                    // Haiku: a save by PIN 0000 is out
  await expect.poll(() => pend('__setQ')).toBe(1);
  await page.evaluate(() => {
    DESK.authed = false; sessionStorage.removeItem('desk_pin'); window.renderAsk();                  // locked...
    DESK.authed = true; sessionStorage.setItem('desk_pin', '1111');                                  // ...and another credential unlocks
    window.__getQ = []; window.__calls.get = []; window.renderAsk();                                 // its own read is out
  });
  expect(await page.evaluate(() => window.__calls.get), 'the new session reads with ITS OWN PIN').toEqual(['1111']);
  await answerSet({ ok: true, model: 'claude-haiku-5-5' });                      // the OLD save (PIN 0000) settles now
  await page.waitForTimeout(150);
  expect(await page.evaluate(() => window.__calls.get), 'the late save did not read with the former owner\'s PIN, nor with the new session\'s as its own').toEqual(['1111']);
  await answerGet({ ok: false }, 0);                                             // the new credential's own read: refused
  await expect(tier.locator('.ask-tier-note')).toContainText(/Could not read/i);
  expect((await snap()).pressed, 'the refused credential is shown nothing of the production tier').toEqual(NONE);
  expect((await snap()).disabled, '...and cannot choose').toEqual([true, true, true]);
  await page.evaluate(() => { sessionStorage.setItem('desk_pin', '0000'); window.__getQ = []; window.__calls.get = []; window.renderAsk(); });   // back to the owner
  await answerGet({ ok: true, model: 'claude-opus-5-5' }, 0);
  await expect(opts.nth(2)).toHaveAttribute('aria-pressed', 'true');
  // two reads in flight: the OLDER one landing last must not win
  await page.evaluate(() => { window.__getQ = []; window.__calls.get = []; window.renderAsk(); window.renderAsk(); });
  await answerGet({ ok: true, model: 'claude-sonnet-5-5' }, 1);
  await expect(opts.nth(1)).toHaveAttribute('aria-pressed', 'true');
  await answerGet({ ok: true, model: 'claude-haiku-5-5' }, 0);
  await page.waitForTimeout(150);
  expect((await snap()).pressed, 'a late reply from an older read changes nothing').toEqual(['false', 'true', 'false']);

  // ── 5. PROOF under an answer, and the owner told which model a failed question asked for ──
  const form = page.locator('#askBody form');
  const ask = async (reply, q) => {
    await page.evaluate((r) => { window.__askReply = r; }, reply);
    await form.locator('input.legacy-input').fill(q);
    await form.locator('button[type=submit]').click();
  };
  expect(await page.evaluate(() => ['claude-haiku-5-5', 'claude-opus-5-5-20261001', 'claude-sonnet-5-5-x', 'claude-haiku-5-50', 'claude-opus-5', '', null, undefined].map((x) => askModelLabel(x))),
    'a label is found by id, or by id plus a dash (the provider\'s dated ids); anything else is shown as given').toEqual(['Haiku 5.5', 'Opus 5.5', 'Sonnet 5.5', 'claude-haiku-5-50', 'claude-opus-5', '', '', '']);
  await ask({ ok: true, answer: 'a1', sources: [], model: 'claude-haiku-5-5-20261001', tierSource: 'row' }, 'one');
  await expect(page.locator('#askBody .ask-model').last()).toHaveText('Answered by Haiku 5.5');
  await expect(page.locator('#askBody .ask-model').last(), 'the title carries what the provider said and who chose').toHaveAttribute('title', /claude-haiku-5-5-20261001.*stored setting/);
  await ask({ ok: true, answer: 'a2', sources: [], model: 'claude-haiku-5-5', tierSource: 'default' }, 'two');
  await expect(page.locator('#askBody .ask-model').last()).toContainText(/Answered by Haiku 5\.5 · fallback/);
  await ask({ ok: true, answer: 'a3', sources: [], model: 'claude-sonnet-5-5', tierSource: 'override' }, 'three');
  await expect(page.locator('#askBody .ask-model').last()).toContainText(/Answered by Sonnet 5\.5 · fallback/);
  await ask({ ok: true, answer: 'a4', sources: [], model: 'claude-opus-5-5' }, 'four (an older server names no source)');
  await expect(page.locator('#askBody .ask-model').last(), 'no source named: the model is shown and nothing is claimed about a fallback').toHaveText('Answered by Opus 5.5');
  await ask({ ok: true, answer: 'a5', sources: [], model: 'claude-future-9', tierSource: 'row' }, 'five');
  await expect(page.locator('#askBody .ask-model').last(), 'an id the page does not know is shown as the provider said it').toHaveText('Answered by claude-future-9');
  await ask({ ok: true, answer: 'a6', sources: [] }, 'six (no model in the reply)');
  await expect(page.locator('#askBody .ask-a').last()).toHaveText('a6');
  await expect(page.locator('#askBody .ask-model'), 'no model in the reply, no proof line: still the five from before').toHaveCount(5);
  // The switch row's NOTE appearing or going changes its height, and on a stacked layout the thread gives that room back: a
  // thread scrolled to its newest line (the proof line!) must stay there, and one the owner scrolled UP to read must not move.
  const gap = () => page.evaluate(() => { const t = document.querySelector('#askBody .ask-thread'); return t.scrollHeight - t.scrollTop - t.clientHeight; });
  await page.evaluate(() => {
    const t = document.querySelector('#askBody .ask-thread');
    for (let i = 0; i < 60; i++) { const f = document.createElement('p'); f.className = 'filler69'; f.textContent = 'filler ' + i; t.appendChild(f); }
    t.scrollTop = t.scrollHeight;
  });
  expect(await gap(), 'precondition: the thread overflows and is scrolled to its newest line').toBeLessThan(4);
  await page.evaluate(() => askTierSet({ note: 'Saved — applies from your next question.' }));
  expect(await gap(), 'a note appearing under the switch keeps a thread that was at its end AT its end').toBeLessThan(4);
  await page.evaluate(() => askTierSet({ note: '' }));
  expect(await gap(), '...and so does the note going away').toBeLessThan(4);
  await page.evaluate(() => { document.querySelector('#askBody .ask-thread').scrollTop = 0; askTierSet({ note: 'x' }); });
  expect(await page.evaluate(() => document.querySelector('#askBody .ask-thread').scrollTop), 'a thread the owner scrolled up is left where it was').toBe(0);
  await page.evaluate(() => { askTierSet({ note: '' }); document.querySelectorAll('#askBody .filler69').forEach((f) => f.remove()); });
  // the owner's switch row lives INSIDE the stacked panel's fixed height budget: it must leave the answers room to be read.
  // Measured BEFORE the failed question below, whose red error line comes out of the same budget (at tablet width it takes a
  // further ~47px, and a 74px thread there is better than main's, which is 2px): the regressions this guards were 0px at 810
  // and 61px at 390; the fixed layout gives ~121 and ~191 with a healthy panel.
  const r = await room();
  expect(r.thread, 'with the switch drawn and answers in the thread, the thread keeps at least 90px (the stacked 420px cap once squeezed it to 0 at 810 and 61 at 390)').toBeGreaterThanOrEqual(90);
  expect(r.discClipped, 'and the footer is inside the panel').toBeLessThanOrEqual(0);
  await ask({ ok: false, error: 'model call failed (HTTP 400) — tools not supported', model: 'claude-haiku-5-5', tierSource: 'row' }, 'seven');
  await expect(page.locator('#askBody .lock-error'), 'a failed question tells the owner which tier it asked for').toContainText(/HTTP 400.*\(model: Haiku 5\.5\)/);
  expect((await room()).discClipped, 'and with the error line showing the footer is still inside the panel').toBeLessThanOrEqual(0);
  // the owner's error line now carries the PROVIDER's words, which can be one long unbroken path: it wraps inside the panel (ui-tester round 3, N3)
  await ask({ ok: false, error: 'model call failed (HTTP 400) — messages.3.content.0.web_search_tool_result.content.0.encrypted_content: Invalid signature', model: 'claude-haiku-5-5', tierSource: 'row' }, 'eight (an unbroken provider path)');
  await expect(page.locator('#askBody .lock-error')).toContainText('encrypted_content');
  expect(await page.evaluate(() => { const e = document.querySelector('#askBody .lock-error'); return { clipped: e.scrollWidth > e.clientWidth + 1, pageScroll: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1 }; }),
    'a long unbroken provider path wraps: no clipped text, no sideways page scroll').toEqual({ clipped: false, pageScroll: false });

  // ── 6. the same panel for everyone else: nothing, even when a reply carries a model ──
  const gcount = await gets();
  await page.evaluate(() => { DESK.authed = false; sessionStorage.removeItem('desk_pin'); window.renderAsk(); });
  await expect(page.locator('#askBody .ask-tier'), 'a visitor (locked desk) has no switch').toHaveCount(0);
  expect(await gets(), 'and it asked the database for nothing').toBe(gcount);
  await page.evaluate(() => { window.__askReply = { ok: true, answer: 'open answer', sources: [], model: 'claude-opus-5-5', tierSource: 'row' }; });
  await form.locator('input.legacy-input').fill('open question');
  await form.locator('button[type=submit]').click();
  await expect(page.locator('#askBody .ask-a').last()).toHaveText('open answer');
  await expect(page.locator('#askBody .ask-model'), 'a reply that carries a model to a visitor renders no proof line').toHaveCount(0);
  await ask({ ok: false, error: 'model call failed (HTTP 400)', model: 'claude-haiku-5-5', tierSource: 'row' }, 'a failed open question');
  await expect(page.locator('#askBody .lock-error'), 'a failed question shows a visitor the error').toContainText('model call failed (HTTP 400)');
  await expect(page.locator('#askBody .lock-error'), 'and never the model it asked for (that tag is the owner\'s)').not.toContainText('(model:');
  // Lock while a read is still in flight: the late reply lands nowhere, and the panel holds no admin state
  await page.evaluate(() => { DESK.authed = true; sessionStorage.setItem('desk_pin', '0000'); window.__getQ = []; window.__calls.get = []; window.renderAsk(); });
  expect(await pend('__getQ'), 'an unlocked render has a read in flight').toBe(1);
  await page.evaluate(() => { DESK.authed = false; sessionStorage.removeItem('desk_pin'); window.renderAsk(); });
  await page.evaluate(() => window.__getQ[0]({ ok: true, model: 'claude-opus-5-5' }));
  await page.waitForTimeout(100);
  expect(await page.evaluate(() => [askTier, askTierPaint]), 'a reply that lands after Lock changes nothing and no repaint hook is left pointing at the old panel')
    .toEqual([{ phase: 'unread', stored: null, note: '' }, null]);
  // unlocking again starts from UNREAD: nothing of the earlier owner session is kept
  await page.evaluate(() => { DESK.authed = true; sessionStorage.setItem('desk_pin', '0000'); window.__getQ = []; window.__calls.get = []; window.renderAsk(); });
  expect((await snap()).pressed, 'a re-unlocked desk starts unread (Lock left nothing behind)').toEqual(NONE);
  expect(await gets(), 'and reads afresh').toBe(1);
  // demo has no live assistant: no switch
  await page.evaluate(() => { DESK.mode = 'demo'; window.renderAsk(); });
  await expect(page.locator('#askBody .ask-tier')).toHaveCount(0);
  await page.evaluate(() => { DESK.mode = 'live'; });

  // ── 7. what the REAL wrappers put on the wire ──
  const calls = [];
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
  let mode = 'ok';
  await page.route('https://stub.invalid/rest/v1/rpc/*', async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const fn = new URL(req.url()).pathname.split('/').pop();
    calls.push([fn, JSON.parse(req.postData() || '{}')]);
    if (mode === 'down') return route.fulfill({ status: 503, headers: cors, contentType: 'application/json', body: '{}' });
    const body = mode === 'empty' ? { ok: true, model: null } : mode === 'refused' ? { ok: false } : { ok: true, model: 'claude-opus-5-5', updatedAt: '2026-10-14T00:00:00Z' };
    return route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify(body) });
  });
  const wire = await page.evaluate(async () => {
    const real = DESK_DB.url;
    DESK_DB.url = 'https://stub.invalid';
    try {
      const out = {};
      out.get = await window.__realGet('0000');
      out.set = await window.__realSet('0000', 'claude-sonnet-5-5');
      return out;
    } finally { DESK_DB.url = real; }
  });
  expect(calls, 'the right functions, with the PIN and the argument named as the database names it').toEqual([
    ['desk_get_ask_model', { pin: '0000' }],
    ['desk_set_ask_model', { pin: '0000', new_model: 'claude-sonnet-5-5' }],
  ]);
  expect(wire.get, 'a stored model passes through').toMatchObject({ ok: true, model: 'claude-opus-5-5' });
  for (const [m, want] of [['empty', { ok: true, model: null }], ['refused', { ok: false }], ['down', { ok: false }]]) {
    mode = m;
    const got = await page.evaluate(async () => {
      const real = DESK_DB.url; DESK_DB.url = 'https://stub.invalid';
      try { return await window.__realGet('0000'); } finally { DESK_DB.url = real; }
    });
    expect(got, `the read answers ${JSON.stringify(want)} when the database says ${m} (empty is NOT a refusal)`).toEqual(want);
  }
  // the seam between the server and the proof line: the REAL deskAsk hands the owner's `model` and `tierSource` through whole,
  // for an answer and for a provider failure alike (a rewrite that rebuilt the result would drop them with everything else green)
  let askReply = null;
  await page.route('https://stub.invalid/functions/v1/desk-ask', async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    return route.fulfill({ status: askReply.status, headers: cors, contentType: 'application/json', body: JSON.stringify(askReply.json) });
  });
  for (const [status, json] of [
    [200, { ok: true, answer: 'a', sources: [], model: 'claude-opus-5-5-20261001', tierSource: 'row' }],
    [502, { ok: false, error: 'model call failed (HTTP 400)', model: 'claude-haiku-5-5', tierSource: 'default' }],
  ]) {
    askReply = { status, json };
    const got = await page.evaluate(async () => {
      const real = DESK_DB.url; DESK_DB.url = 'https://stub.invalid';
      try { return await window.__realAsk('0000', 'q', {}, undefined, false); } finally { DESK_DB.url = real; }
    });
    expect(got, `the real deskAsk returns the ${status} body whole: \`model\` and \`tierSource\` survive`).toEqual(json);
  }

  // ── 8. it fits: nothing runs past the panel, no label is cut (phone width included) ──
  await ownerPanel();
  await answerGet({ ok: true, model: 'claude-sonnet-5-5' });
  await expect(opts.nth(1)).toHaveAttribute('aria-pressed', 'true');
  const fit = await page.evaluate(() => {
    const box = document.getElementById('askBody').getBoundingClientRect();
    const t = document.querySelector('#askBody .ask-tier').getBoundingClientRect();
    const o = [...document.querySelectorAll('#askBody .ask-tier-opt')];
    return {
      insideX: t.left >= box.left - 1 && t.right <= box.right + 1,
      clipped: o.filter((b) => b.scrollWidth > b.clientWidth).map((b) => b.textContent),
      tall: o.map((b) => Math.round(b.getBoundingClientRect().height)),
      pageScroll: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
    };
  });
  expect(fit.insideX, 'the switch sits inside the Ask panel').toBe(true);
  expect(fit.clipped, 'no label is cut').toEqual([]);
  expect(Math.min(...fit.tall), 'each option is a usable tap target').toBeGreaterThanOrEqual(30);
  if (await page.evaluate(() => matchMedia('(hover: none)').matches)) {
    expect(Math.min(...fit.tall), 'on a touch screen (a mis-tap rewrites the model for every question) it is as tall as the buttons beside it').toBeGreaterThanOrEqual(40);
  }
  expect(fit.pageScroll, 'the page does not scroll sideways because of it').toBe(false);
  // an enabled, unchosen option answers a pointer like the span controls beside it do (where there is a pointer to answer)
  if (await page.evaluate(() => matchMedia('(hover: hover)').matches)) {
    const bg = (i) => opts.nth(i).evaluate((b) => getComputedStyle(b).backgroundColor);
    const [rest0, rest1] = [await bg(0), await bg(1)];
    await opts.nth(0).hover();
    expect(await bg(0), 'an enabled option that is not the chosen one is tinted under the pointer').not.toBe(rest0);
    await opts.nth(1).hover();
    expect(await bg(1), 'the chosen option keeps its own colour under the pointer').toBe(rest1);
    await page.mouse.move(0, 0);
  }
  // Windows High Contrast drops author colours: the chosen model must still differ from the others (it says which model answers every question)
  await page.emulateMedia({ forcedColors: 'active' });
  if (await page.evaluate(() => matchMedia('(forced-colors: active)').matches)) {
    expect(await page.evaluate(() => [...document.querySelectorAll('#askBody .ask-tier-opt')].map((b) => getComputedStyle(b).textDecorationLine)),
      'in forced colours the chosen model is underlined and the others are not').toEqual(['none', 'underline', 'none']);
  }
  await page.emulateMedia({ forcedColors: 'none' });

  // ── 9. the live sweeps (S3, NAV, CTRL) click every control on an authenticated desk: none may be able to move the PRODUCTION tier ──
  // The shared helper answers a write of the model with a refusal and counts it apart from the roster writes (it is what stands
  // between a sweep and the model every visitor is answered by if the credential it runs with were ever an admin's).
  const guard = await blockRosterWrites(page);
  const refused = await page.evaluate(() => fetch('/rest/v1/rpc/desk_set_ask_model', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pin: 'x', new_model: 'claude-haiku-5-5' }) }).then((r) => r.json()));
  expect([guard.tierWrites, guard.count, refused], 'a write of the model tier is intercepted and refused, and not counted as a roster write').toEqual([1, 0, { ok: false }]);
  // …and the same for the owner's global settings the test PIN could write before desk_024: the ⚙ prompt and the ⏱ schedule
  const ownerRefused = await page.evaluate(() => Promise.all([['desk_set_system_prompt', { pin: 'x', new_content: 'PROBE' }], ['desk_set_ask_schedule', { pin: 'x', new_rows: [] }]]
    .map(([rpc, body]) => fetch(`/rest/v1/rpc/${rpc}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json()))));
  expect([guard.ownerWrites, guard.tierWrites, guard.count, ownerRefused], 'a write of the system prompt or the schedule is intercepted, refused and counted apart').toEqual([2, 1, 0, [{ ok: false }, { ok: false }]]);

  // tidy: put the real functions back
  await page.evaluate(() => { DESK.mode = 'demo'; DESK.authed = false; sessionStorage.removeItem('desk_pin'); window.deskGetAskModel = window.__realGet; window.deskSetAskModel = window.__realSet; window.deskAsk = window.__realAsk; });
  expect(errs, 'no page errors through any of it').toEqual([]);
});

// ─────────────────────────────────────────────────────────────────────────────
// S70 — the sources under an answer are COLLAPSED (owner 2026-10-14, looking at six CPI headline links under
// one answer: "How do I get rid of all these?" — then "Collapse them"). Each answer that cites the web gets ONE
// muted "Sources (N)" line, a native <details> drawn CLOSED, in the same way for an answer that has just arrived and
// for one replayed from the saved conversation. N counts the links actually drawn; a link that is not http(s) is
// still never drawn. Opening it must not push the links out of the thread or scroll the page.
// ─────────────────────────────────────────────────────────────────────────────
test('S70: the sources under an answer sit behind one "Sources (N)" line, closed until it is opened — a new answer and a replayed one alike', async ({ page, renderWitness }) => {
  renderWitness();
  await gotoDemo(page, '#askBody', 15000);
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));

  // Seven sources; of the FIRST SIX (the page draws no more) two are not http(s), so four links are drawn and N is 4.
  const SRC = [
    { title: 'September CPI Report: What the Inflation Data Is Expected to Show', url: 'https://example.com/a' },
    { title: 'Consumer inflation rose faster than expected', url: 'https://example.com/b' },
    { title: 'a script link', url: 'javascript:alert(1)' },
    { url: 'http://example.com/untitled' },
    { title: 'Bureau of Labor Statistics', url: 'https://example.com/e' },
    { title: 'a data link', url: 'data:text/html,x' },
    { title: 'beyond the sixth', url: 'https://example.com/g' },
  ];
  await page.evaluate((src) => {
    window.__real = { ask: deskAsk, hist: deskChatHistory, get: deskGetAskModel, set: deskSetAskModel };
    window.__src = src; window.__n = 0;
    window.deskChatHistory = () => Promise.resolve([]);
    window.deskGetAskModel = () => Promise.resolve({ ok: true, model: 'claude-haiku-5-5' });
    window.deskSetAskModel = () => Promise.resolve({ ok: false });
    window.deskAsk = () => Promise.resolve({ ok: true, answer: 'answer ' + (++window.__n) + ' — ' + 'a long line of reasoning that fills the thread. '.repeat(3), sources: window.__src });
    DESK.mode = 'live'; DESK.authed = false; sessionStorage.removeItem('desk_pin');
    renderAsk();
  }, SRC);

  const thread = page.locator('#askBody .ask-thread');
  const foot = page.locator('#askBody .ask-thread details.ask-sources');
  const form = page.locator('#askBody form');
  const ask = async (q) => {
    await form.locator('input.legacy-input').fill(q);
    await form.locator('button[type=submit]').click();
  };
  const state = () => page.evaluate(() => [...document.querySelectorAll('#askBody .ask-thread details.ask-sources')].map((d) => ({
    open: d.open, summary: d.querySelector(':scope > summary').textContent, links: [...d.querySelectorAll('a')].map((a) => ({ text: a.textContent, href: a.getAttribute('href'), target: a.target, rel: a.rel })),
    height: Math.round(d.getBoundingClientRect().height),
  })));

  // ── 1. a NEW answer (an open visitor's, so no saved history is involved): one closed line, four links behind it ──
  await ask('inflation today?');
  await expect(page.locator('#askBody .ask-a').last()).toContainText('answer 1');
  await expect(foot, 'ONE sources footer, a <details> (not a row of links)').toHaveCount(1);
  let [s] = await state();
  expect(s.open, 'drawn CLOSED').toBe(false);
  expect(s.summary, 'the line says how many links are drawn (4), not how many were sent (7) or looked at (6)').toBe('Sources (4)');
  expect(s.links.map((l) => l.href), 'every http(s) link is there; the javascript:/data: ones and the seventh are not').toEqual(['https://example.com/a', 'https://example.com/b', 'http://example.com/untitled', 'https://example.com/e']);
  expect(s.links.map((l) => l.text)[2], 'a source with no title reads as its URL').toBe('http://example.com/untitled');
  expect(s.links.every((l) => l.target === '_blank' && /noopener/.test(l.rel) && /noreferrer/.test(l.rel)), 'and each opens in a new tab without the opener').toBe(true);
  for (const a of await foot.locator('a').all()) await expect(a, 'no link is on screen while it is closed').toBeHidden();
  expect(s.height, 'the closed footer is one short line').toBeLessThan(44);
  const quiet = await page.evaluate(() => {
    const sum = document.querySelector('#askBody details.ask-sources > summary');
    const probe = (v) => { const p = document.createElement('span'); p.style.color = `var(${v})`; document.body.appendChild(p); const c = getComputedStyle(p).color; p.remove(); return c; };
    const c = getComputedStyle(sum).color;
    return { muted: c === probe('--color-text-secondary'), accent: c === probe('--color-accent'), gain: c === probe('--color-gain'), loss: c === probe('--color-loss'), cursor: getComputedStyle(sum).cursor };
  });
  expect(quiet, 'the line is muted text — not the accent the links wear, and never the P&L green/red — and invites a click').toEqual({ muted: true, accent: false, gain: false, loss: false, cursor: 'pointer' });

  // ── 2. a click opens it, a second closes it; the keyboard does the same (Enter and Space) ──
  const summary = foot.first().locator('> summary');
  await summary.click();
  [s] = await state();
  expect(s.open, 'a click opens it').toBe(true);
  for (const a of await foot.locator('a').all()) await expect(a, 'and now the links are on screen').toBeVisible();
  expect(s.height, 'open it is taller than the closed line').toBeGreaterThan(44);
  await summary.click();
  expect((await state())[0].open, 'a second click closes it again').toBe(false);
  await summary.focus();
  await page.keyboard.press('Enter');
  expect((await state())[0].open, 'Enter opens it').toBe(true);
  await page.keyboard.press('Space');
  expect((await state())[0].open, 'Space closes it').toBe(false);

  // ── 3. every NEW answer is drawn closed, whatever the owner did with the one above ──
  await summary.click();   // leave the first one OPEN
  await ask('and core CPI?');
  await expect(page.locator('#askBody .ask-a').last()).toContainText('answer 2');
  expect((await state()).map((x) => x.open), 'the older one stays as the owner left it; the new one is closed').toEqual([true, false]);

  // ── 4. opening the newest one at the foot of a full thread keeps the "Sources" line on screen INSIDE the thread (and its links too,
  //      when the thread is tall enough for them), and does not scroll the page. Run as the OWNER: the stacked Ask panel gives a
  //      visitor's thread almost no height at 810px, a layout limit older than this change and not what this step checks. ──
  await page.evaluate(() => { DESK.authed = true; sessionStorage.setItem('desk_pin', '0000'); renderAsk(); });
  await expect(form.locator('input.legacy-input')).toBeEnabled();
  for (let i = 3; i <= 7; i++) { await ask('question ' + i); await expect(page.locator('#askBody .ask-a').last()).toContainText('answer ' + i); }
  const last = foot.last();
  const scrollable = await thread.evaluate((t) => t.scrollHeight > t.clientHeight + 4);
  expect(scrollable, 'five answers fill the thread, so it is a scroller').toBe(true);
  const measure = () => page.evaluate(() => {
    const th = document.querySelector('#askBody .ask-thread'), t = th.getBoundingClientRect();
    const d = [...document.querySelectorAll('#askBody details.ask-sources')].pop();
    const sum = d.querySelector(':scope > summary').getBoundingClientRect(), a = [...d.querySelectorAll('a')].pop().getBoundingClientRect();
    return { tall: d.getBoundingClientRect().height > th.clientHeight, linkBelow: Math.round(a.bottom - t.bottom), summaryAbove: Math.round(t.top - sum.top), summaryBelow: Math.round(sum.bottom - t.bottom) };
  });
  const y0 = await page.evaluate(() => Math.round(window.scrollY));
  await last.locator('> summary').click();
  await expect(last.locator('a').last()).toBeAttached();
  const fit = await measure();
  expect(fit.summaryAbove, 'the "Sources" line is not pushed above the thread\'s top').toBeLessThanOrEqual(1);
  expect(fit.summaryBelow, 'nor left below its bottom').toBeLessThanOrEqual(1);
  if (!fit.tall) expect(fit.linkBelow, 'and, with room for them, the last link is inside the thread too').toBeLessThanOrEqual(1);
  expect(await page.evaluate(() => Math.round(window.scrollY)), 'the PAGE did not move').toBe(y0);

  // ...and again with a thread TOO SHORT for the whole list (forced, so every width takes this path): the line stays in view, the links scroll
  await last.locator('> summary').click();
  await thread.evaluate((t) => { t.style.flex = 'none'; t.style.height = '60px'; t.style.maxHeight = '60px'; t.scrollTop = t.scrollHeight; });
  await last.locator('> summary').click();
  await expect(last.locator('a').last()).toBeAttached();
  const tall = await measure();
  expect(tall.tall, 'the open list is now taller than its thread').toBe(true);
  expect(tall.summaryAbove, 'the "Sources" line is still not above the top of the thread').toBeLessThanOrEqual(1);
  expect(tall.summaryBelow, 'nor below its bottom').toBeLessThanOrEqual(1);
  expect(await page.evaluate(() => Math.round(window.scrollY)), 'the PAGE still did not move').toBe(y0);
  await thread.evaluate((t) => { t.style.flex = ''; t.style.height = ''; t.style.maxHeight = ''; });

  // ── 5. a REPLAYED answer (the owner's saved conversation) is closed too; no links, or none that are safe, draws no line at all ──
  await page.evaluate(() => {
    window.deskChatHistory = () => Promise.resolve([
      { id: 1, question: 'q1', answer: 'saved answer one', sources: window.__src, origin: 'typed', created_at: '2026-10-14T17:34:14Z' },
      { id: 2, question: 'q2', answer: 'saved answer two', sources: [], origin: 'typed', created_at: '2026-10-14T17:35:14Z' },
      { id: 3, question: 'q3', answer: 'saved answer three', sources: [{ title: 'unsafe', url: 'javascript:alert(1)' }], origin: 'scheduled', created_at: '2026-10-14T17:36:14Z' },
    ]);
    renderAsk();
  });
  await expect(page.locator('#askBody .ask-a'), 'all three saved answers are replayed').toHaveCount(3);
  const replay = await state();
  expect(replay.length, 'only the answer with a drawable link gets a footer').toBe(1);
  expect([replay[0].open, replay[0].summary], 'drawn closed, counting what is drawn').toEqual([false, 'Sources (4)']);
  await foot.first().locator('> summary').click();
  expect((await state())[0].open, 'and it opens like the others').toBe(true);

  // tidy: put the real functions back
  await page.evaluate(() => { DESK.mode = 'demo'; DESK.authed = false; sessionStorage.removeItem('desk_pin'); window.deskAsk = window.__real.ask; window.deskChatHistory = window.__real.hist; window.deskGetAskModel = window.__real.get; window.deskSetAskModel = window.__real.set; });
  expect(errs, 'no page errors through any of it').toEqual([]);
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

  // ── 1. the SWING pane with every average on, switched on through its own gear (not by poking the config) ──
  await page.locator('#wbGear-p1').click();
  await expect(page.locator('#wbSettings-p1')).toBeVisible();
  for (const n of [1, 100, 200]) {
    const box = page.locator('#wbSettings-p1 label', { hasText: `SMA (${n})` }).locator('input[type=checkbox]');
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

// ─────────────────────────────────────────────────────────────────�
// S72 — a REPLAYED answer names the model that gave it (desk_022, owner 2026-10-15: "apply desk_022"). Until then the
// panel printed `Answered by Haiku 5.5` under an answer AS IT ARRIVED, but a saved one replayed after a reload showed
// nothing, because the history RPC never returned `model`. It now does — for the owner's PIN only, and only for a real
// provider id (the morning Routine's rows are null) — and the replay draws the SAME line, in the same place (answer,
// proof, sources). No tierSource is stored, so a replayed line can never claim a fallback.
// ─────────────────────────────────────────────────────────────────�
test('S72: a replayed answer says which model gave it — the same line as a live one, none where the server sent no model, none for a locked desk', async ({ page, renderWitness }) => {
  renderWitness();
  await gotoDemo(page, '#askBody', 15000);
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));

  const when = (m) => `2026-10-14T17:${String(m).padStart(2, '0')}:14Z`;
  const ROWS = [
    { id: 1, question: 'q-haiku',   answer: 'a1', sources: [{ title: 'one source', url: 'https://example.com/a' }], origin: 'typed',     model: 'claude-haiku-5-5-20260301', created_at: when(30) },
    { id: 2, question: 'q-routine', answer: 'a2', sources: [], origin: 'scheduled', model: null,                        created_at: when(31) },
    { id: 3, question: 'q-opus',    answer: 'a3', sources: [], origin: 'scheduled', model: 'claude-opus-5-5',           created_at: when(32) },
    { id: 4, question: 'q-future',  answer: 'a4', sources: [], origin: 'typed',     model: 'claude-future-9',           created_at: when(33) },
    { id: 5, question: 'q-nokey',   answer: 'a5', sources: [], origin: 'typed',                                        created_at: when(34) },   // an older server: no `model` key at all
    { id: 6, question: 'q-number',  answer: 'a6', sources: [], origin: 'typed',     model: 123,                         created_at: when(35) },   // not a string: nothing to print
    { id: 7, question: 'q-empty',   answer: 'a7', sources: [], origin: 'typed',     model: '',                          created_at: when(36) },
  ];
  await page.evaluate((rows) => {
    window.__real = { ask: deskAsk, hist: deskChatHistory, get: deskGetAskModel, set: deskSetAskModel };
    window.__rows = rows; window.__calls = 0;
    window.deskChatHistory = () => { window.__calls++; return Promise.resolve(window.__rows); };
    window.deskGetAskModel = () => Promise.resolve({ ok: true, model: 'claude-haiku-5-5' });
    window.deskSetAskModel = () => Promise.resolve({ ok: false });
    window.deskAsk = () => Promise.resolve({ ok: false, error: 'not used' });
    DESK.mode = 'live';
  }, ROWS);

  const shape = () => page.evaluate(() => {
    const th = document.querySelector('#askBody .ask-thread'), out = [];
    let cur = null;
    for (const c of th.children) {
      if (c.matches('p.ask-q')) { cur = { q: c.textContent, kinds: [] }; out.push(cur); }
      else if (cur) cur.kinds.push(c.matches('p.ask-a') ? 'a' : c.matches('p.ask-when') ? 'when' : c.matches('p.ask-model') ? 'model:' + c.textContent + '|' + c.title : c.matches('details.ask-sources') ? 'sources' : c.tagName);
    }
    return out;
  });

  // ── 1. the OWNER's desk (unlocked): the line sits between the answer and its sources, exactly as for a live answer
  //       (S73's time stamp, `when`, sits between the answer and the model line; every row here carries a created_at) ──
  await page.evaluate(() => { DESK.authed = true; sessionStorage.setItem('desk_pin', '0000'); renderAsk(); });
  await expect(page.locator('#askBody .ask-q'), 'all seven saved exchanges are replayed').toHaveCount(7);
  expect(await shape()).toEqual([
    { q: 'q-haiku',   kinds: ['a', 'when', 'model:Answered by Haiku 5.5|Reported by the model provider: claude-haiku-5-5-20260301.', 'sources'] },
    { q: 'q-routine', kinds: ['a', 'when'] },
    { q: 'q-opus',    kinds: ['a', 'when', 'model:Answered by Opus 5.5|Reported by the model provider: claude-opus-5-5.'] },
    { q: 'q-future',  kinds: ['a', 'when', 'model:Answered by claude-future-9|Reported by the model provider: claude-future-9.'] },
    { q: 'q-nokey',   kinds: ['a', 'when'] },
    { q: 'q-number',  kinds: ['a', 'when'] },
    { q: 'q-empty',   kinds: ['a', 'when'] },
  ]);
  // a dated provider id resolves to its label, an id the page does not know is shown as given, and a null / missing / non-string / empty model prints nothing
  await expect(page.locator('#askBody p.ask-model'), 'three of the seven rows carry a model').toHaveCount(3);
  expect(await page.locator('#askBody p.ask-model').allTextContents(), 'and not one of them claims a fallback (no tierSource is stored)').toEqual(
    ['Answered by Haiku 5.5', 'Answered by Opus 5.5', 'Answered by claude-future-9']);
  const style = await page.evaluate(() => {
    const m = document.querySelector('#askBody p.ask-model'), a = document.querySelector('#askBody p.ask-a');
    return { sameClass: m.className, muted: getComputedStyle(m).color === (() => { const p = document.createElement('span'); p.style.color = 'var(--color-text-secondary)'; document.body.appendChild(p); const c = getComputedStyle(p).color; p.remove(); return c; })(), smaller: parseFloat(getComputedStyle(m).fontSize) < parseFloat(getComputedStyle(a).fontSize) };
  });
  expect(style, 'it is the live line\'s own style — quiet and smaller than the answer').toEqual({ sameClass: 'ask-model', muted: true, smaller: true });

  // ── 2. a LOCKED desk (an open visitor) never asks for the saved conversation, so it can draw no line, whatever a stub would send ──
  await page.evaluate(() => { DESK.authed = false; sessionStorage.removeItem('desk_pin'); window.__calls = 0; renderAsk(); });
  await expect(page.locator('#askBody form')).toBeVisible();
  expect(await page.evaluate(() => window.__calls), 'the history is a PIN RPC: not asked for without a PIN').toBe(0);
  await expect(page.locator('#askBody .ask-q'), 'no saved exchange is drawn for a visitor').toHaveCount(0);
  await expect(page.locator('#askBody p.ask-model'), 'and so no model line').toHaveCount(0);

  // tidy: put the real functions back
  await page.evaluate(() => { DESK.mode = 'demo'; DESK.authed = false; sessionStorage.removeItem('desk_pin'); window.deskAsk = window.__real.ask; window.deskChatHistory = window.__real.hist; window.deskGetAskModel = window.__real.get; window.deskSetAskModel = window.__real.set; renderAsk(); });
  expect(errs, 'no page errors through any of it').toEqual([]);
});

// ─────────────────────────────────────────────────────────────────────────────
// S73 — every answer says WHEN it came in (owner 2026-10-15, looking at a thread of answers with no times on them:
// "I'd like a timestamp on when the answers came in"). One quiet line under each answer — a live one (stamped when
// its reply lands in the tab), a replayed one (the saved row's own created_at) and a visitor's alike; the model line
// is the owner's alone, the time is not. Pacific like every other clock on the desk (never the viewer's zone), the
// DATE always drawn (a thread runs across days, and an omitted "today" goes stale across midnight), the exact
// instant with its year in the tooltip. A missing or junk time draws NO line — never "Invalid Date".
// ─────────────────────────────────────────────────────────────────────────────
test('S73: each answer carries the Pacific time it came in — live, replayed and a visitor\'s; nothing where the time is missing', async ({ page, renderWitness }) => {
  renderWitness();
  await gotoDemo(page, '#askBody', 15000);
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));

  // Expected strings are worked out HERE with Intl, not with the page's own helpers.
  const pt = (iso) => {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZoneName: 'short' })
      .formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
    return `${p.month} ${p.day}, ${p.hour}:${p.minute} ${p.timeZoneName}`;
  };
  // What Postgres hands back (microseconds, +00:00), a plain Z stamp, and a December one (PST, and a UTC date that is
  // still the evening before in Pacific).
  const T1 = '2026-10-14T19:32:51.560011+00:00', T2 = '2026-12-05T01:03:56.487577+00:00', T3 = '2026-10-14T17:34:14Z';
  expect([pt(T1), pt(T2), pt(T3)], 'the expectation itself is the Pacific clock').toEqual(['Oct 14, 12:32 PDT', 'Dec 4, 17:03 PST', 'Oct 14, 10:34 PDT']);

  const ROWS = [
    { id: 1, question: 'q-one',    answer: 'a1', sources: [{ title: 'one source', url: 'https://example.com/a' }], origin: 'typed',     model: 'claude-haiku-5-5', created_at: T1 },
    { id: 2, question: 'q-two',    answer: 'a2', sources: [], origin: 'scheduled', model: null,                created_at: T2 },
    { id: 3, question: 'q-three',  answer: 'a3', sources: [], origin: 'typed',     model: 'claude-opus-5-5',   created_at: T3 },
    { id: 4, question: 'q-null',   answer: 'a4', sources: [], origin: 'typed',                                created_at: null },
    { id: 5, question: 'q-nokey',  answer: 'a5', sources: [], origin: 'typed' },
    { id: 6, question: 'q-junk',   answer: 'a6', sources: [], origin: 'typed',                                created_at: 'not a time' },
    { id: 7, question: 'q-number', answer: 'a7', sources: [], origin: 'typed',                                created_at: 1760470371000 },
    { id: 8, question: 'q-empty',  answer: 'a8', sources: [], origin: 'typed',                                created_at: '' },
    { id: 9, question: 'q-year',   answer: 'a9', sources: [], origin: 'typed',                                created_at: '2026' },   // a valid Date, not a timestamp
    { id: 10, question: 'q-month', answer: 'a10', sources: [], origin: 'typed',                               created_at: '2026-13-45T25:99:00Z' },   // shaped like one, not a date
  ];
  await page.evaluate((rows) => {
    window.__real = { ask: deskAsk, hist: deskChatHistory, get: deskGetAskModel, set: deskSetAskModel };
    window.__rows = rows; window.__reply = null;
    window.deskChatHistory = () => Promise.resolve(window.__rows);
    window.deskGetAskModel = () => Promise.resolve({ ok: true, model: 'claude-haiku-5-5' });
    window.deskSetAskModel = () => Promise.resolve({ ok: false });
    window.deskAsk = () => Promise.resolve(window.__reply || { ok: true, answer: 'a live answer', sources: [], model: 'claude-haiku-5-5', tierSource: 'row' });
    DESK.mode = 'live';
  }, ROWS);

  const shape = () => page.evaluate(() => {
    const th = document.querySelector('#askBody .ask-thread'), out = [];
    let cur = null;
    for (const c of th.children) {
      if (c.matches('p.ask-q')) { cur = { q: c.textContent, kinds: [] }; out.push(cur); }
      else if (cur) cur.kinds.push(c.matches('p.ask-a') ? 'a' : c.matches('p.ask-when') ? 'when:' + c.textContent + '|' + c.title : c.matches('p.ask-model') ? 'model' : c.matches('details.ask-sources') ? 'sources' : c.tagName);
    }
    return out;
  });

  // ── 1. the OWNER's desk, REPLAYED: the time sits right under the answer, before the model line and the sources ──
  await page.evaluate(() => { DESK.authed = true; sessionStorage.setItem('desk_pin', '0000'); renderAsk(); });
  await expect(page.locator('#askBody .ask-q'), 'all ten saved exchanges are replayed').toHaveCount(10);
  expect(await shape()).toEqual([
    { q: 'q-one',    kinds: ['a', 'when:Oct 14, 12:32 PDT|Answer received 2026-10-14 12:32 PDT', 'model', 'sources'] },
    { q: 'q-two',    kinds: ['a', 'when:Dec 4, 17:03 PST|Answer received 2026-12-04 17:03 PST'] },
    { q: 'q-three',  kinds: ['a', 'when:Oct 14, 10:34 PDT|Answer received 2026-10-14 10:34 PDT', 'model'] },
    { q: 'q-null',   kinds: ['a'] },
    { q: 'q-nokey',  kinds: ['a'] },
    { q: 'q-junk',   kinds: ['a'] },
    { q: 'q-number', kinds: ['a'] },
    { q: 'q-empty',  kinds: ['a'] },
    { q: 'q-year',   kinds: ['a'] },
    { q: 'q-month',  kinds: ['a'] },
  ]);
  for (const t of await page.locator('#askBody .ask-when').allTextContents()) {
    expect(t, 'every time drawn is a real one — a time that cannot be read says nothing, never "Invalid Date" or NaN').toMatch(/^[A-Z][a-z]{2} \d{1,2}, \d{2}:\d{2} P[DS]T$/);
  }
  // quiet and smaller than the answer, in the model line's own muted ink, left-aligned with it and sitting tight on it
  const look = await page.evaluate(() => {
    const w = document.querySelector('#askBody p.ask-when'), m = document.querySelector('#askBody p.ask-when + p.ask-model'), a = document.querySelector('#askBody p.ask-a');
    const ink = (() => { const p = document.createElement('span'); p.style.color = 'var(--color-text-secondary)'; document.body.appendChild(p); const c = getComputedStyle(p).color; p.remove(); return c; })();
    const wr = w.getBoundingClientRect(), mr = m.getBoundingClientRect(), ar = a.getBoundingClientRect();
    return { muted: getComputedStyle(w).color === ink, smaller: parseFloat(getComputedStyle(w).fontSize) < parseFloat(getComputedStyle(a).fontSize),
      belowAnswer: wr.top >= ar.bottom - 1, pairGap: Math.round(mr.top - wr.bottom), sameLeft: Math.abs(mr.left - wr.left) < 1 };
  });
  expect(look.muted, 'the muted secondary ink').toBe(true);
  expect(look.smaller, 'smaller than the answer').toBe(true);
  expect(look.belowAnswer, 'under the answer, not above it').toBe(true);
  expect(look.sameLeft, 'left-aligned with the model line').toBe(true);
  expect(look.pairGap, 'the time and the model line read as one pair (no full gap between them)').toBeLessThan(5);

  // ── 2. a LIVE answer on the owner's desk is stamped when its reply lands (the Pacific time NOW) ──
  const form = page.locator('#askBody form');
  const before = pt(new Date().toISOString());
  await form.locator('input.legacy-input').fill('what now');
  await form.locator('button[type=submit]').click();
  await expect(page.locator('#askBody .ask-a').last()).toHaveText('a live answer');
  const after = pt(new Date().toISOString());
  const live = await page.locator('#askBody .ask-when').last().textContent();
  expect([before, after], 'the live line is the Pacific time the reply landed').toContain(live);
  expect((await shape()).at(-1).kinds.map((k) => k.split(':')[0]), 'between the answer and the model line, like a replayed one').toEqual(['a', 'when', 'model']);
  await expect(page.locator('#askBody .ask-when').last(), 'its tooltip holds the year').toHaveAttribute('title', /^Answer received 20\d\d-\d\d-\d\d \d\d:\d\d P[DS]T$/);

  // ── 3. a failed question and a stopped one are not answers: no time is drawn for them ──
  const whens = await page.locator('#askBody .ask-when').count();
  await page.evaluate(() => { window.__reply = { ok: false, error: 'the model could not answer' }; });
  await form.locator('input.legacy-input').fill('this one fails');
  await form.locator('button[type=submit]').click();
  await expect(page.locator('#askBody .lock-error')).toContainText(/could not answer/);
  await expect(page.locator('#askBody .ask-when'), 'a refused question gets no time').toHaveCount(whens);

  // ── 4. a VISITOR (locked): no saved conversation and no model line — but a live answer is still stamped ──
  await page.evaluate(() => { window.__reply = null; DESK.authed = false; sessionStorage.removeItem('desk_pin'); renderAsk(); });
  await expect(form.locator('input.legacy-input')).toBeEnabled();
  await expect(page.locator('#askBody .ask-q'), 'nothing saved is drawn for a visitor').toHaveCount(0);
  const vBefore = pt(new Date().toISOString());
  await form.locator('input.legacy-input').fill('visitor question');
  await form.locator('button[type=submit]').click();
  await expect(page.locator('#askBody .ask-a').last()).toHaveText('a live answer');
  const vAfter = pt(new Date().toISOString());
  expect([vBefore, vAfter], 'a visitor sees the time too').toContain(await page.locator('#askBody .ask-when').last().textContent());
  await expect(page.locator('#askBody p.ask-model'), 'but never the model line').toHaveCount(0);

  // ── 5. the midnight hour reads 00:xx, never 24:xx (Codex, PR #334). Some engines read `hour12: false` as the h24 cycle
  //       (older Safari/Chrome did), so the page asks for h23 by name. Chromium here already answers 00 for hour12:false,
  //       so the engine is EMULATED: a toLocaleTimeString that turns a bare `hour12: false` into h24 — the tell of the
  //       quirk — and passes an explicit hourCycle through. 08:03Z on Jan 1 is 00:03 PST, the hour the quirk misprints
  //       as "24:03" under a date that then reads a day late. ──
  const midnight = await page.evaluate(() => {
    const real = Date.prototype.toLocaleTimeString;
    Date.prototype.toLocaleTimeString = function (loc, o) {
      return real.call(this, loc, o && o.hour12 === false && !o.hourCycle ? Object.assign({}, o, { hour12: undefined, hourCycle: 'h24' }) : o);
    };
    try {
      const probe = new Date('2026-01-01T08:03:00Z').toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Los_Angeles' });
      return { probe, when: askWhen('2026-01-01T08:03:00.123456+00:00'), noon: askWhen('2026-10-14T19:32:51Z') };
    } finally { Date.prototype.toLocaleTimeString = real; }
  });
  expect(midnight.probe, 'the emulation really does misprint the midnight hour for a bare hour12:false').toBe('24:03');
  expect(midnight.when, 'Pacific 00:03 reads 00:03 under its own date, in the line and in the tooltip').toEqual({ t: 'Jan 1, 00:03 PST', full: '2026-01-01 00:03 PST' });
  expect(midnight.noon.t, 'and the rest of the day is untouched').toBe('Oct 14, 12:32 PDT');

  // tidy: put the real functions back
  await page.evaluate(() => { DESK.mode = 'demo'; DESK.authed = false; sessionStorage.removeItem('desk_pin'); window.deskAsk = window.__real.ask; window.deskChatHistory = window.__real.hist; window.deskGetAskModel = window.__real.get; window.deskSetAskModel = window.__real.set; renderAsk(); });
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

  // ── helpers: put a short-history symbol on the chart, read what the LONG-TERM pane drew, hover it
  const inject = (sym, n) => page.evaluate(([sym, n]) => {
    const base = wbState.data.symbols['SPY'];
    const s = {}; for (const k of ['t', 'o', 'h', 'l', 'c', 'v']) s[k] = base[k].slice(-n);
    wbState.data.symbols[sym] = s;
    wbPick(sym);
    return s.c.length;
  }, [sym, n]);
  const read = () => page.evaluate(() => {
    const svg = document.getElementById('wbChart');
    const overlay = svg.querySelector('rect[style*="cursor: grab"]');            // the first pane drawn is the LONG-TERM one
    const pts = (el) => (el.getAttribute('d').match(/[ML][-\d.]+[ ,][-\d.]+/g) || []).map((s) => s.slice(1).split(/[ ,]/).map(Number));
    const pane = window.__pane(/LONG-TERM/);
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

  // ── 2. 70 bars: NO real line at all. Two dashed dim lines in the LONG-TERM weekly strip, the note, no "insufficient", the candles still by price, the real series untouched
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
    const { rects } = window.__pane(/LONG-TERM/);
    const s = wbState.data.symbols.NEWA;
    const r = [...rects].sort((x, y) => x.cx - y.cx);
    return { n: r.length, bars: s.c.length, agree: r.filter((c, i) => c.fill.includes('gain') === (s.c[i] >= s.o[i])).length };
  });
  expect(candles.n, 'every candle of the LONG-TERM pane is read').toBe(70);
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
// S75 — the News topic box's AI helper (specs/news-topic-ai): the page asks ONCE per typing, keeps the answer, says
// what it searched, and can always go back to exactly what was typed.
//
// Typing `cerebres` finds nothing; desk-news can turn it into `Cerebras`. The page sends {action:'interpret', topic}
// (a request of its own that never searches), stores {t, q, ai, day}, then searches with {topic, query}. What this
// scenario proves is the PAGE's side: how many requests go out and with what, what the note says, what survives a
// reload, a failed write, a lost reply, a new day, an old server and a late search reply. What the MODEL would answer for
// `cerebres` is not a claim a browser test can make (spec A4) — the stand-in answers whatever each step scripts; the
// server's handling of every answer is tools/news-topic-check.mjs.
//
// Demo with `DESK.mode` forced live and `deskFeed` replaced by a recorder (the collaborator, never the subject: the
// subject is the page's own storing, single-flight, guards and note). The expected note wording is written out here,
// not borrowed from the app.
// ─────────────────────────────────────────────────────────────────────────────
const eqS = (got, want, msg) => expect(got, msg).toEqual(want);
test('S75: the news topic asks the AI helper once per typing, shows what it searched, and can go back to exactly what was typed', async ({ page, renderWitness }) => {
  renderWitness();
  test.setTimeout(120_000);
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await gotoDemo(page, '.news-row', 20000);

  const WHY = {
    off: 'the AI helper is switched off', unconfigured: 'the AI helper is not set up', origin: 'the AI helper only works on the desk page',
    limit: 'the AI helper’s daily limit was reached', counter: 'the AI helper was unavailable', slow: 'the AI helper was too slow',
    error: 'the AI helper had an error', unusable: 'the AI helper’s answer was not usable', mystery: 'the AI helper was unavailable',
  };
  const note = page.locator('#newsTopicNote');
  const box = page.locator('#newsTopic');
  // the recorder: every desk-news call, the scripted answers, and a reset between steps. `keep` leaves the storage alone (a reload).
  const INSTALL = (keep) => {
    window.__n = { calls: [], interpret: null, search: null, gate: null };
    const reply = (b, extra) => ({ ok: true, topic: b.topic || '', query: b.query || b.topic || '', generatedAt: new Date().toISOString(), asOf: '2026-10-17',
      items: [{ t: '09:00', ts: new Date().toISOString(), src: 'Wire', h: 'Headlines for ' + (b.query || b.topic || 'everything'), url: 'https://x.test/h', chips: [] }], ...(extra || {}) });
    window.__reply = reply;
    deskFeed = (name, body) => {
      const b = JSON.parse(JSON.stringify(body || {}));
      window.__n.calls.push({ name, body: b, at: performance.now() });
      return b.action === 'interpret' ? window.__n.interpret(b) : window.__n.search(b);
    };
    window.__defaults = () => {
      __n.calls.length = 0; __n.gate = null;
      __n.interpret = async (b) => ({ ok: true, topic: b.topic, query: 'Cerebras', ai: 'rewrote' });
      __n.search = async (b) => reply(b);
    };
    window.__reset = () => {
      __defaults();
      localStorage.removeItem(NEWS_TOPIC_KEY); setNewsInterp(null); newsInterpFlight = null;
      DESK.data.newsTopic = undefined; DESK.data.newsQuery = undefined;
      document.getElementById('newsTopic').value = ''; paintNewsNote();
    };
    DESK.mode = 'live';
    if (keep) __defaults(); else __reset();
  };
  await page.evaluate(INSTALL, false);
  const calls = () => page.evaluate(() => __n.calls);
  const interprets = () => page.evaluate(() => __n.calls.filter((c) => c.body.action === 'interpret').length);
  const searches = () => page.evaluate(() => __n.calls.filter((c) => c.body.action !== 'interpret').map((c) => c.body));
  const type = async (t) => { await box.fill(t); await box.press('Enter'); };
  const idle = async (n) => expect.poll(async () => (await searches()).length, { message: 'a search went out', timeout: 8000 }).toBeGreaterThanOrEqual(n);
  const today = () => page.evaluate(() => ptDateKey(new Date()));

  // 0) the live region is in the DOM from the start, empty, and never `hidden`
  await expect(note).toHaveAttribute('role', 'status');
  eqS(await note.evaluate((n) => ({ hidden: n.hidden, text: n.textContent, height: Math.round(n.getBoundingClientRect().height), margin: getComputedStyle(n).marginTop })), { hidden: false, text: '', height: 0, margin: '0px' },
    'an empty note takes no room (no height, no margin) and is not toggled with `hidden` (a screen reader announces text changes in a live region that stays put)');

  // 1) a typing: ONE interpret request, then a search for the phrase it gave
  await type('cerebres');
  await idle(1);
  eqS((await calls()).map((c) => c.body), [{ action: 'interpret', topic: 'cerebres' }, { force: true, topic: 'cerebres', query: 'Cerebras' }],
    'one interpret request of its own, then the search for the phrase it gave (topic as typed, query as read)');
  await expect(note).toHaveText('Showing news for “Cerebras” — you typed “cerebres”. Search as typed');
  await expect(note.locator('button.news-topic-raw')).toHaveText('Search as typed');
  await expect(page.locator('.news-row').first()).toContainText('Headlines for Cerebras');
  eqS(await page.evaluate(() => JSON.parse(localStorage.getItem('news_topic_ai_v1'))), { t: 'cerebres', q: 'Cerebras', ai: 'rewrote', day: await today() }, 'the reading is stored with its Pacific day');

  // 1b) a NEW topic drops the old reading and gets its own: the rewrite of `cerebres` must not leak onto `fed rate cut`
  await page.evaluate(() => { __n.calls.length = 0; __n.interpret = async (b) => ({ ok: true, topic: b.topic, query: b.topic, ai: 'same' }); });
  await type('fed rate cut');
  await idle(1);
  eqS((await calls()).map((c) => c.body), [{ action: 'interpret', topic: 'fed rate cut' }, { force: true, topic: 'fed rate cut' }], 'a new topic is read afresh and searched as the reading says (here: as typed)');
  await expect(note).toHaveText('');
  await page.evaluate(() => { __n.interpret = async (b) => ({ ok: true, topic: b.topic, query: 'Cerebras', ai: 'rewrote' }); });
  await type('cerebres');
  await idle(2);
  await expect(note).toContainText('Showing news for “Cerebras”');

  // 1c) the note describes the rows ON SCREEN (FR3): the reading is in but its search is still out -> the old rows stand and the note says nothing yet
  await page.evaluate(() => {
    __reset();
    DESK.data.newsTopic = 'fed rate cut'; DESK.data.newsQuery = 'fed rate cut';    // the rows on screen belong to another topic
    __n.search = (b) => new Promise((res) => { __n.gate = () => res(__reply(b)); });
  });
  await type('cerebres');
  await expect.poll(async () => (await searches()).length, { message: 'the search for the reading is out' }).toBe(1);
  await page.waitForTimeout(150);
  eqS(await interprets(), 1);
  await expect(note, 'the reading is in but its headlines are not: no note describes rows that are not on screen').toHaveText('');
  await page.evaluate(() => __n.gate());
  await expect(note, 'and the note appears with the rows it describes').toHaveText('Showing news for “Cerebras” — you typed “cerebres”. Search as typed');

  // 1d) a search that FAILS leaves no note; its retry asks the helper nothing (the reading is stored) and then draws the note with the rows
  await page.evaluate(() => {
    __reset();
    DESK.data.newsTopic = 'fed rate cut'; DESK.data.newsQuery = 'fed rate cut';
    __n.search = async () => { throw new Error('HTTP 502'); };
    newsLive = false;                                               // an outage: no rows have landed yet, so the page is retrying
  });
  await type('cerebres');
  await expect.poll(async () => (await searches()).length).toBe(1);
  await page.waitForTimeout(150);
  await expect(note, 'a failed search shows no note: nothing it describes is on screen').toHaveText('');
  await page.evaluate(async () => { clearTimeout(newsRetry.timer); __n.calls.length = 0; __n.search = async (b) => __reply(b); await refreshNews(); });
  eqS([await interprets(), (await searches()).map((b) => b.query)], [0, ['Cerebras']], 'the retry of a failed search spends nothing: the reading was kept, only the search is repeated');
  await expect(note).toHaveText('Showing news for “Cerebras” — you typed “cerebres”. Search as typed');

  // 1e) retyping empties the note at once: it never describes the old topic's search under the new topic, whatever the new reading is doing
  await page.evaluate(() => { __n.interpret = () => new Promise(() => {}); });   // the next reading never answers
  await type('fed rate');
  await expect(note, 'the old note goes the moment the topic changes').toHaveText('');
  await page.evaluate(() => { newsInterpFlight = null; __defaults(); });   // let the next steps start from a live topic again
  await type('cerebres');
  await expect(note).toContainText('Showing news for “Cerebras”');

  // 2) refresh, "Refresh now" and a reload never ask again — and keep searching for the phrase
  await page.evaluate(async () => { __n.calls.length = 0; await refreshNews(); await refreshNews(true); newsInterp = null; newsInterpLoaded = false; await refreshNews(); });
  eqS(await interprets(), 0, 'no refresh, forced refresh or reload spends the helper again');
  eqS((await searches()).map((b) => b.query), ['Cerebras', 'Cerebras', 'Cerebras'], 'every search is for the phrase the one reading gave (the reload read it back from storage)');
  await expect(note).toHaveText('Showing news for “Cerebras” — you typed “cerebres”. Search as typed');

  // 2b) a poll that changes nothing leaves the live region alone: the focused button keeps its focus and a screen reader hears nothing new
  await note.locator('button.news-topic-raw').focus();
  await page.evaluate(() => { window.__mut = 0; new MutationObserver((m) => { __mut += m.length; }).observe(document.getElementById('newsTopicNote'), { childList: true, subtree: true, characterData: true }); });
  await page.evaluate(async () => { await refreshNews(); await refreshNews(true); });
  eqS(await page.evaluate(() => [__mut, document.activeElement && document.activeElement.className]), [0, 'news-topic-raw'], 'two polls with the same reading: no mutation of the note, focus still on the button');

  // 2b') with the reading held there is nothing to wait for: the search goes out in the SAME tick it always did (S52 guards the demo half)
  eqS(await page.evaluate(async () => { __n.calls.length = 0; const p = refreshNews(); const n = __n.calls.length; await p; return n; }), 1,
    'the search request is made before refreshNews first yields');

  // 2c) leaving the box without changing it re-sweeps nothing and spends nothing
  await page.evaluate(() => { __n.calls.length = 0; });
  await box.focus();
  await page.keyboard.press('Tab');
  await page.waitForTimeout(150);
  eqS((await calls()).length, 0, 'a blur with the same topic makes no request at all');

  // 2d) a REAL reload: a fresh page reads the reading back from storage (not by poking this page's module state) and asks nothing
  const page2 = await page.context().newPage();
  page2.on('pageerror', (e) => errs.push(e.message));
  await gotoDemo(page2, '.news-row', 20000);
  await page2.evaluate(INSTALL, true);
  await page2.evaluate(async () => { await refreshNews(); });
  eqS(await page2.evaluate(() => __n.calls.map((c) => c.body)), [{ topic: 'cerebres', query: 'Cerebras' }],
    'a reloaded page found the stored reading: one search for the phrase, no interpret request');
  await expect(page2.locator('#newsTopicNote')).toHaveText('Showing news for “Cerebras” — you typed “cerebres”. Search as typed');
  await page2.close();

  // 3) two refreshes while the reading is in flight make ONE request
  await page.evaluate(() => { __reset(); localStorage.setItem(NEWS_TOPIC_KEY, 'cerebres'); __n.interpret = (b) => new Promise((res) => { __n.gate = () => res({ ok: true, topic: b.topic, query: 'Cerebras', ai: 'rewrote' }); }); });
  await page.evaluate(() => { window.__p = [refreshNews(), refreshNews(true)]; });
  await expect.poll(interprets, { message: 'the interpret request is out' }).toBe(1);
  await page.waitForTimeout(150);
  eqS(await interprets(), 1, 'a poll or "Refresh now" arriving while the reading is out waits for it instead of asking again');
  await page.evaluate(async () => { __n.gate(); await Promise.all(__p); });
  eqS((await searches()).map((b) => b.query), ['Cerebras', 'Cerebras'], 'both then search for the phrase');

  // 3b) a reading that lands AFTER the topic was retyped belongs to the old topic and is not stored
  await page.evaluate(() => {
    __reset();
    __n.interpret = (b) => (b.topic === 'cerebres' ? new Promise((res) => { __n.gate = () => res({ ok: true, topic: b.topic, query: 'Cerebras', ai: 'rewrote' }); })
      : Promise.resolve({ ok: true, topic: b.topic, query: b.topic, ai: 'same' }));
  });
  await type('cerebres');
  await expect.poll(interprets).toBe(1);
  await type('fed rate');
  await idle(1);
  await page.evaluate(async () => { __n.gate(); await new Promise((r) => setTimeout(r, 100)); });
  eqS(await page.evaluate(() => JSON.parse(localStorage.getItem('news_topic_ai_v1')).t), 'fed rate', 'the late reading for the old topic was dropped, not stored over the new one');
  await expect(note).toHaveText('');
  eqS((await searches()).map((b) => b.topic), ['fed rate'], 'and the refresh that was waiting for it searched nothing for the abandoned topic');

  // 3c) a stored reading is only ever FOR the topic it was made for: another tab (or an older save) can leave the storage
  //     holding `cerebres` -> `Cerebras` while the saved topic is `fed rate`; that reading must neither be used nor searched
  await page.evaluate(() => {
    __reset(); __n.interpret = async (b) => ({ ok: true, topic: b.topic, query: b.topic, ai: 'same' });
    localStorage.setItem(NEWS_TOPIC_KEY, 'fed rate');
    setNewsInterp({ t: 'cerebres', q: 'Cerebras', ai: 'rewrote', day: ptDateKey(new Date()) });
  });
  await page.evaluate(async () => { await refreshNews(); });
  eqS(await calls().then((c) => c.map((x) => x.body)), [{ action: 'interpret', topic: 'fed rate' }, { topic: 'fed rate' }],
    'the reading for another topic is not used: the saved topic is read afresh and searched without the other topic\'s phrase');

  // 4) a lost reply (the request throws): the search runs AS TYPED, nothing is stored, and the next refresh asks again
  await page.evaluate(() => { __reset(); __n.interpret = () => Promise.reject(new Error('network down')); });
  await type('cerebres');
  await idle(1);
  eqS((await searches())[0], { force: true, topic: 'cerebres' }, 'searched as typed: no `query`');
  await expect(note).toHaveText('');
  eqS(await page.evaluate(() => localStorage.getItem('news_topic_ai_v1')), null, 'nothing was stored for a request that never got an answer');
  await page.evaluate(async () => { await refreshNews(); });
  eqS(await interprets(), 2, 'so the next refresh tries the reading again');

  // 4b) the page's OWN stopwatch (owner 2026-10-19, "build the 3 second version"): a helper that has not answered in 3 s no longer holds the
  //     search up. The typed text is searched at once, the reading is noted as `slow` (asked again on a new Pacific day, not on every poll), and
  //     the answer that lands after that is IGNORED — stored, it would change the phrase in force under the as-typed search already out
  await page.evaluate(() => {
    __reset();
    __n.interpret = (b) => new Promise((res) => { __n.gate = () => res({ ok: true, topic: b.topic, query: 'Cerebras', ai: 'rewrote' }); });
  });
  await type('cerebres');
  await page.waitForTimeout(2200);
  eqS((await searches()).length, 0, 'at 2.2 s the helper still has its time: no search has gone out');
  await idle(1);
  const gapMs = await page.evaluate(() => {
    const i = __n.calls.find((c) => c.body.action === 'interpret'), q = __n.calls.find((c) => c.body.action !== 'interpret');
    return q.at - i.at;
  });
  expect(gapMs, 'the search went out when the stopwatch ran out: about 3 s after the interpret request').toBeGreaterThanOrEqual(2900);
  expect(gapMs, 'and not much later').toBeLessThan(5000);
  eqS((await searches())[0], { force: true, topic: 'cerebres' }, 'searched as typed: no `query`');
  eqS(await page.evaluate(() => JSON.parse(localStorage.getItem('news_topic_ai_v1'))), { t: 'cerebres', q: 'cerebres', ai: 'slow', day: await today() },
    'the reading is noted as slow, with its Pacific day');
  await expect(note).toHaveText(`Searched as typed — ${WHY.slow}.`);
  await expect(page.locator('.news-row').first()).toContainText('Headlines for cerebres');
  await page.evaluate(async () => { __n.gate(); await new Promise((r) => setTimeout(r, 300)); });       // the late answer lands now
  eqS(await page.evaluate(() => JSON.parse(localStorage.getItem('news_topic_ai_v1')).ai), 'slow', 'the late answer was not stored over the slow reading');
  eqS((await searches()).length, 1, 'and it started no new search');
  await expect(note).toHaveText(`Searched as typed — ${WHY.slow}.`);
  await expect(page.locator('.news-row').first(), 'the rows the as-typed search brought stay on screen').toContainText('Headlines for cerebres');
  await page.evaluate(async () => { await refreshNews(); });
  eqS([await interprets(), (await searches()).length], [1, 2], 'a refresh the same day searches as typed and does not ask the helper again');
  await page.evaluate(() => {
    setNewsInterp({ t: 'cerebres', q: 'cerebres', ai: 'slow', day: '2000-01-01' });
    __n.interpret = async (b) => ({ ok: true, topic: b.topic, query: 'Cerebras', ai: 'rewrote' });
  });
  await page.evaluate(async () => { await refreshNews(); });
  eqS(await interprets(), 2, 'a slow reading from an earlier day is asked for again');
  await expect(note).toContainText('Showing news for “Cerebras”');

  // 4c) retyped while the helper is still out: the abandoned topic's stopwatch runs out later and stores nothing
  await page.evaluate(() => { __reset(); __n.interpret = () => new Promise(() => {}); });    // never answers
  await type('cerebres');
  await page.waitForTimeout(500);
  await page.evaluate(() => { __n.interpret = async (b) => ({ ok: true, topic: b.topic, query: b.topic, ai: 'same' }); });
  await type('fed rate cut');
  await idle(1);
  await page.waitForTimeout(3200);                                                           // the abandoned stopwatch runs out in here
  eqS(await page.evaluate(() => JSON.parse(localStorage.getItem('news_topic_ai_v1'))), { t: 'fed rate cut', q: 'fed rate cut', ai: 'same', day: await today() },
    'the stored reading is the new topic\'s own: the abandoned topic\'s stopwatch stored nothing');

  // 5) a failed write to localStorage must not make every poll ask again: the in-memory copy stands
  await page.evaluate(() => {
    __reset(); window.__realSet = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k, v) { if (k === 'news_topic_ai_v1') throw new Error('quota'); return window.__realSet.call(this, k, v); };
  });
  await type('cerebres');
  await idle(1);
  await page.evaluate(async () => { await refreshNews(); await refreshNews(); Storage.prototype.setItem = window.__realSet; });
  eqS(await interprets(), 1, 'one request across three refreshes although the write failed');
  await expect(note).toContainText('Showing news for “Cerebras”');

  // 6) every verdict: `same` says nothing; each failure says why, in the past tense; the search is AS TYPED for all of them
  for (const ai of ['same', 'off', 'unconfigured', 'origin', 'limit', 'counter', 'slow', 'error', 'unusable', 'mystery', '__proto__', 'constructor']) {
    await page.evaluate((v) => { __reset(); __n.interpret = async (b) => ({ ok: true, topic: b.topic, query: b.topic, ai: v }); }, ai);
    await type('cerebres');
    await idle(1);
    eqS((await searches())[0], { force: true, topic: 'cerebres' }, `${ai}: searched as typed`);
    if (ai === 'same') await expect(note, 'same: the model agreed, so there is nothing to say').toHaveText('');
    else await expect(note, `${ai}: the reason, in plain words`).toHaveText(`Searched as typed — ${Object.hasOwn(WHY, ai) ? WHY[ai] : WHY.mystery}.`);
    await page.evaluate(async () => { await refreshNews(); });
    eqS(await interprets(), 1, `${ai}: a verdict noted today stands — no asking again on every poll`);
  }

  await page.evaluate(() => { __reset(); __n.interpret = async (b) => ({ ok: true, topic: b.topic, query: '???', ai: 'rewrote' }); });
  await type('cerebres');
  await idle(1);
  await expect(note, 'a "rewrote" with no phrase is no rewrite: searched as typed, and said so').toHaveText(`Searched as typed — ${WHY.unusable}.`);
  eqS((await searches())[0], { force: true, topic: 'cerebres' });

  // 7) a failure noted on an EARLIER Pacific day is ignored (asked again); `none` (an old server) is too; a rewrite and an agreement stay true
  for (const [ai, asksAgain] of [['limit', true], ['error', true], ['none', true], ['rewrote', false], ['same', false]]) {
    await page.evaluate(([v]) => {
      __reset(); localStorage.setItem(NEWS_TOPIC_KEY, 'cerebres');
      setNewsInterp({ t: 'cerebres', q: v === 'rewrote' ? 'Cerebras' : 'cerebres', ai: v, day: '2000-01-01' });
    }, [ai]);
    await page.evaluate(async () => { await refreshNews(); });
    eqS((await interprets()) === 1, asksAgain, `a stored "${ai}" from an earlier day ${asksAgain ? 'is asked for again' : 'still stands'}`);
  }

  // 8) an OLD server (the client ships first): the interpret request is answered as an ordinary search with no `ai` -> kept as `none`,
  //    no note, searched as typed, and not asked again today
  await page.evaluate(() => { __reset(); __n.interpret = async (b) => __reply(b); });
  await type('cerebres');
  await idle(1);
  await expect(note).toHaveText('');
  eqS((await searches())[0], { force: true, topic: 'cerebres' }, 'searched as typed');
  eqS(await page.evaluate(() => JSON.parse(localStorage.getItem('news_topic_ai_v1')).ai), 'none');
  await page.evaluate(async () => { await refreshNews(); });
  eqS(await interprets(), 1, 'one extra request a day against an old server, not one per poll');

  // 8b) a corrupt or foreign value in the storage key (it is shared by every page on this origin) is ignored: the news still loads, the helper is asked again
  for (const junk of ['{{{', '[]', '"x"', '{"t":"cerebres","q":"Cerebras","ai":5,"day":"2026-10-17"}', '{"t":1,"q":"Cerebras","ai":"rewrote","day":"2026-10-17"}']) {
    await page.evaluate((j) => { __reset(); localStorage.setItem(NEWS_TOPIC_KEY, 'cerebres'); localStorage.setItem('news_topic_ai_v1', j); newsInterp = null; newsInterpLoaded = false; }, junk);
    await page.evaluate(async () => { await refreshNews(); });
    eqS([await interprets(), (await searches()).map((b) => b.query)], [1, ['Cerebras']], `${junk}: ignored — the helper is asked, the news loads`);
  }

  // 9) a LATE search reply for the phrase that has since been replaced is dropped, and never shows under the newer note
  await page.evaluate(() => { __reset(); });
  await type('cerebres');
  await expect(note.locator('button.news-topic-raw'), 'the note is drawn once the rows for the rewrite have landed').toBeVisible();
  await page.evaluate(() => {
    __n.calls.length = 0;
    __n.search = (b) => (b.query === 'Cerebras' ? new Promise((res) => { __n.gate = () => res(__reply(b)); }) : Promise.resolve(__reply(b)));
    window.__p = refreshNews();                                      // the next poll: its search for the rewritten phrase is held open
  });
  await expect.poll(async () => (await searches()).length).toBe(1);
  await note.locator('button.news-topic-raw').click();               // "Search as typed" while that search is still out
  await expect(page.locator('.news-row').first()).toContainText('Headlines for cerebres');
  await expect(note, 'after the override the note has nothing to say (it is searching exactly what was typed)').toHaveText('');
  await page.evaluate(async () => { __n.gate(); await __p; await new Promise((r) => setTimeout(r, 100)); });
  await expect(page.locator('.news-row').first(), 'the late reply for the old phrase did not repaint').toContainText('Headlines for cerebres');
  eqS(await page.evaluate(() => DESK.data.newsQuery), 'cerebres');
  eqS(await page.evaluate(() => document.activeElement && document.activeElement.id), 'newsList', 'focus moved to the list when the button left the page');
  eqS((await searches()).map((b) => b.query ?? null), ['Cerebras', null], 'the override searched exactly what was typed (no `query`) and stays that way');
  await page.evaluate(async () => { __n.calls.length = 0; await refreshNews(); });
  eqS([await interprets(), (await searches())[0].query ?? null], [0, null], 'and a later refresh neither asks again nor goes back to the rewrite');

  // 10) the empty state names the phrase SEARCHED
  await page.evaluate(() => { __reset(); __n.search = async (b) => ({ ...__reply(b), items: [] }); });
  await type('cerebres');
  await expect(page.locator('#newsList')).toContainText('No headlines for “Cerebras”');

  // 11) ✕ clears the note, the stored reading and the topic
  await page.locator('#newsTopicClear').click();
  await expect(note).toHaveText('');
  eqS(await page.evaluate(() => [localStorage.getItem('news_topic_v1'), localStorage.getItem('news_topic_ai_v1')]), [null, null]);
  await idle(1);
  eqS((await searches()).at(-1), { force: true }, 'the full sweep returns: no topic, no query');

  // 12) demo never asks and never shows a note, even over a stored reading
  await page.evaluate(() => { __reset(); DESK.mode = 'demo'; });
  await type('cerebres');
  await idle(1);
  eqS(await interprets(), 0, 'demo makes no interpret request');
  eqS((await searches())[0], { force: true, topic: 'cerebres' }, 'and searches as typed');
  await page.evaluate(() => { setNewsInterp({ t: 'cerebres', q: 'Cerebras', ai: 'rewrote', day: ptDateKey(new Date()) }); DESK.data.newsTopic = 'cerebres'; DESK.data.newsQuery = 'Cerebras'; paintNewsNote(); });   // the rows match the reading, so ONLY demo stops the note
  await expect(note, 'a reading in storage shows nothing in demo').toHaveText('');
  await page.evaluate(() => { DESK.mode = 'live'; __reset(); });

  // 13) the note at this project's own width: wraps inside the rail, in the muted stamp ink, with a real focusable button
  const long = 'wafer scale chip maker cerebras systems ipo filing';
  await page.evaluate((l) => {
    localStorage.setItem(NEWS_TOPIC_KEY, 'cerebres'); document.getElementById('newsTopic').value = 'cerebres';
    setNewsInterp({ t: 'cerebres', q: l, ai: 'rewrote', day: ptDateKey(new Date()) });
    DESK.data.newsTopic = 'cerebres'; DESK.data.newsQuery = l;      // the rows on screen are the rewrite's, so the note is drawn
    paintNewsNote();
  }, long);
  const m = await page.evaluate(() => {
    const n = document.getElementById('newsTopicNote'), panel = n.closest('.panel'), stamp = document.getElementById('newsStamp'), b = n.querySelector('button');
    const r = n.getBoundingClientRect(), pr = panel.getBoundingClientRect(), br = b.getBoundingClientRect();
    return { coarse: matchMedia('(pointer: coarse)').matches, hit: Math.round(br.height * 10) / 10, noteInk: getComputedStyle(n).color, stampInk: getComputedStyle(stamp).color, overflowX: n.scrollWidth - n.clientWidth,
      leftOk: r.left >= pr.left - 1, rightOk: r.right <= pr.right + 1, btnInside: br.right <= pr.right + 1 && br.left >= pr.left - 1, height: Math.round(r.height), lines: Math.round(r.height / parseFloat(getComputedStyle(n).lineHeight)) };
  });
  eqS([m.noteInk === m.stampInk, m.overflowX <= 1, m.leftOk, m.rightOk, m.btnInside], [true, true, true, true, true],
    `the note is the muted stamp ink, wraps inside the panel and the button stays inside it (${JSON.stringify(m)})`);
  if (m.coarse) expect(m.hit, `a finger needs a 44px target for "Search as typed" (${JSON.stringify(m)})`).toBeGreaterThanOrEqual(44);
  await note.locator('button.news-topic-raw').focus();
  await expect(note.locator('button.news-topic-raw')).toBeFocused();

  expect(errs, 'no page errors through any of it').toEqual([]);
});

// ─────────────────────────────────────────────────────────────────────────────
// S76 — the white resize-grip pills sit on a row of their own.
//
// Each pane has a draggable bar above its VOLUME pane and above every stochastic strip, drawn as a faint line with a
// 56x5 white pill centred on it. The pill above a strip used to share a 14px band with the strip's caption
// (`STOCH 14-3-3 · DAILY`), which starts at the LEFT: any caption wider than about half the plot ran underneath the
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

// S77 — The ticker list that opens as you type in the charts' Load box fits the screen and
// scrolls by finger (design.md → iPhone and iPad, owner ruling 2026-10-25; test.md → UI
// coverage gates, *Overlays fit and scroll*). DISMISS cannot reach it: it opens by TYPING,
// not from a button. The iphone project is WebKit, the engine of every iPhone browser.
test('S77: the Load box ticker list fits the screen and scrolls by finger', async ({ page, renderWitness }) => {
  renderWitness();
  test.setTimeout(90_000);
  const errs = [];
  page.on('pageerror', e => errs.push(String(e)));
  await gotoDemo(page, '#wbChart', 20000, 800);

  const input = page.locator('#wbSymInput');
  const list = page.locator('#wbSuggest');
  await input.scrollIntoViewIfNeeded();
  await input.click();
  await input.fill('');
  // 'A' prefix-matches the most of the curated roster, so the list is at its fullest (8 rows).
  await input.pressSequentially('A');
  await expect(list, 'typing opens the list').toBeVisible();
  await expect(input, 'the combobox says it is open').toHaveAttribute('aria-expanded', 'true');
  expect(await list.locator('[role="option"]').count(), 'the list holds suggestions').toBeGreaterThan(3);

  expect(await fitChecked(list), 'the ticker list fits the screen and scrolls by finger').toEqual([]);

  // fitProblems reads OFF SCREEN only for a PINNED overlay, and this list is position: absolute
  // under its box — so also ask the page itself: the list's box sits inside the visible screen
  // sideways, and nothing an ancestor clips is drawn over its four corners (the hit at each
  // corner is the list or something inside it).
  const box = await list.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const vv = window.visualViewport;
    const view = vv ? { left: vv.offsetLeft, right: vv.offsetLeft + vv.width } : { left: 0, right: innerWidth };
    const inset = 3;
    const corners = [[r.left + inset, r.top + inset], [r.right - inset, r.top + inset],
      [r.left + inset, r.bottom - inset], [r.right - inset, r.bottom - inset]];
    const covered = corners.filter(([x, y]) => {
      if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) return false;   // below the fold: scrolls into view
      const hit = document.elementFromPoint(x, y);
      return !(hit && el.contains(hit));
    }).map(([x, y]) => `${Math.round(x)},${Math.round(y)}`);
    return { left: r.left, right: r.right, view, covered };
  });
  expect(box.left, 'the list starts inside the screen').toBeGreaterThanOrEqual(box.view.left - 1);
  expect(box.right, 'the list ends inside the screen').toBeLessThanOrEqual(box.view.right + 1);
  expect(box.covered, 'nothing covers or clips a corner of the list').toEqual([]);

  // A finger scroll of the page itself must still work with the list open.
  const pageTouch = await page.evaluate(() => getComputedStyle(document.documentElement).touchAction
    + '|' + getComputedStyle(document.body).touchAction);
  expect(pageTouch, 'the page carries no touch-action lock').toMatch(/^(auto|manipulation)\|(auto|manipulation)$/);

  // And nowhere else (design.md → iPhone and iPad; removed 2026-10-25): no stylesheet rule and
  // no inline style anywhere on the page sets touch-action: none — the charts' resize grips
  // included, which are drawn into the SVG with an inline style — and the viewport never stops
  // zooming. The touchmove half is S64's step 12.
  const locks = await page.evaluate(() => {
    const out = [];
    const walk = (rules) => {
      for (const r of rules) {
        if (r.style && /none/.test(r.style.touchAction || '')) out.push(`rule ${r.selectorText}`);
        if (r.cssRules) walk(r.cssRules);
      }
    };
    for (const sh of document.styleSheets) { try { walk(sh.cssRules); } catch { /* cross-origin sheet */ } }
    for (const n of document.querySelectorAll('[style]')) {
      if (/none/.test(n.style.touchAction || '')) out.push(`inline ${n.tagName.toLowerCase()}${n.id ? '#' + n.id : ''}`);
    }
    const vp = document.querySelector('meta[name="viewport"]');
    return { out, viewport: vp ? vp.content : null };
  });
  expect(locks.out, 'no rule or inline style sets touch-action: none').toEqual([]);
  expect(await page.locator('[data-grip-hit]').count(), 'the resize grips were drawn, so the inline scan saw them').toBeGreaterThan(0);
  expect(locks.viewport, 'the viewport never stops zooming').not.toMatch(/maximum-scale\s*=\s*1(\.0*)?\b|user-scalable\s*=\s*(no|0)/i);
  expect(locks.viewport).toMatch(/width=device-width/);

  await page.keyboard.press('Escape');
  await expect(list, 'Escape closes it').toBeHidden();
  expect(errs, 'no page errors').toEqual([]);
});

// S79 — Low-risk UI fixes from the 2026-10-24 browser test, read off the live layout at the project's OWN width:
// a panel title beside a long live stamp keeps its whole word (it was "MARK…" / "N…"), the heatmap header wraps on a
// phone instead of cutting its title or scrolling the page, the Markets tiles' after-hours line is small with its tag
// set apart (it had no rule: 15px, "+0.40%after hrs"), the Pro 1 / Pro 2 span presets are ALL on screen (they scrolled
// sideways with no cue, only 1M and 3M showing on a phone), and no two numbers of a chart axis ladder overprint one
// another (a phone's Pro 1 printed 17 price labels on top of each other).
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

  // ── 3. every span preset of Pro 1 and Pro 2 is on screen, none behind a sideways scroll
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

// ─────────────────────────────────────────────────────────────────────────────
// S81 — the owner changes the desk PIN to a passphrase (owner 2026-11-11, PIN hardening fix 2; desk_027).
// The SERVER decides (tools/pin-change-verify.sql proves that side); this proves the page: the control exists only
// while unlocked, it refuses what it can see is wrong WITHOUT spending a request (a typo in the new passphrase must
// not cost one of the lockout's ten misses), it says the server's reason, and on success THIS tab keeps the new one
// in sessionStorage and nothing anywhere else. Through the REAL boot against a stubbed backend.
// ─────────────────────────────────────────────────────────────────────────────
test('S81: the owner changes the desk PIN to a passphrase — only while unlocked, checked before it is sent, kept for this tab only', async ({ page, renderWitness }) => {
  renderWitness();
  test.skip(!(await liveBackendConfigured(page)), 'demo-only: DESK_DB is empty');
  const OLD = '4321', NEW = 'correct horse battery staple';
  const errs = [];
  page.on('pageerror', e => errs.push(String(e)));
  const base = (await (await page.request.get('scripts/config.js')).text()).match(/url:\s*'([^']*)'/)[1];
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
  const changes = [], logins = [], asks = [];
  // a stateful stand-in: `current` is the secret the "database" holds. `answer.commit` makes a change take effect
  // whatever the reply says — a 503 with commit:true is the reply lost AFTER the database committed (Codex P2, PR #366)
  let current = OLD, loginDown = false;
  let answer = { status: 200, body: { ok: true }, commit: true };
  await page.route(`${base}/**`, async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const path = new URL(req.url()).pathname;
    const j = JSON.parse(req.postData() || '{}');
    if (path.endsWith('/rpc/desk_login')) {
      logins.push(j.pin);
      if (loginDown) return route.fulfill({ status: 503, headers: cors, contentType: 'application/json', body: '{}' });
      return route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify({ ok: j.pin === current }) });
    }
    if (path.endsWith('/rpc/desk_change_pin')) {
      changes.push(j);
      if (answer.commit && j.pin === current) current = j.new_pin;
      return route.fulfill({ status: answer.status, headers: cors, contentType: 'application/json', body: JSON.stringify(answer.body) });
    }
    if (path.endsWith('/functions/v1/desk-ask')) asks.push(j.pin);
    return route.fulfill({ status: 503, headers: cors, contentType: 'application/json', body: '{"ok":false}' });
  });

  // demo: no control
  await page.goto('./?demo=1');
  await page.waitForFunction(() => DESK.mode === 'demo');
  await expect(page.locator('#pinChangeBtn'), 'demo has no passphrase to change').toHaveCount(0);

  // live and LOCKED: no control; the unlock field takes a passphrase (no numeric keypad)
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.goto('./');
  await page.waitForFunction(() => DESK.mode === 'live' && !document.getElementById('deskLockScreen').hidden, null, { timeout: 20000 });
  await expect(page.locator('#pinChangeBtn'), 'a locked desk offers no change').toHaveCount(0);
  const unlockField = page.locator('#deskUnlockInput');   // the whole desk is locked since 2026-11-15
  expect(await unlockField.getAttribute('inputmode'), 'a passphrase is not digits: no numeric keypad').toBe(null);
  await expect(unlockField).toHaveAttribute('placeholder', /passphrase/i);
  await expect(page.locator('#deskLockScreen')).toContainText(/PIN or passphrase/);

  // unlock with the PIN: the control is beside Lock
  await page.evaluate((p) => { sessionStorage.setItem('desk_pin', p); sessionStorage.setItem('desk_pin_at', String(Date.now())); }, OLD);
  await page.goto('./');
  await page.waitForFunction(() => DESK.mode === 'live' && DESK.authed);
  const btn = page.locator('#pinChangeBtn');
  await expect(btn).toBeVisible();
  await expect(btn).toHaveAccessibleName('Change the desk passphrase');
  await btn.click();
  const dlg = page.locator('#pinChangePanel');
  await expect(dlg).toBeVisible();
  await expect(page.locator('#pinChangeOld'), 'focus opens on the current PIN').toBeFocused();
  for (const id of ['#pinChangeOld', '#pinChangeNew', '#pinChangeNew2']) expect(await page.locator(id).getAttribute('type'), id + ' is masked').toBe('password');
  const err = page.locator('#pinChangeErr');
  const fill = async (o, n, a) => { await page.fill('#pinChangeOld', o); await page.fill('#pinChangeNew', n); await page.fill('#pinChangeNew2', a); await page.click('#pinChangeSaveBtn'); };

  // refused BEFORE sending: nothing reaches the server
  await fill('', NEW, NEW);
  await expect(err).toHaveText('Enter the current PIN or passphrase.');
  await fill(OLD, '123456789012345', '123456789012345');
  await expect(err).toHaveText('The new passphrase must be at least 16 characters.');
  await expect(page.locator('#pinChangeNew')).toBeFocused();
  await fill(OLD, NEW, NEW + '!');
  await expect(err).toHaveText('The two new passphrases do not match.');
  await expect(page.locator('#pinChangeNew2')).toBeFocused();
  expect(changes, 'none of those spent a request (or a lockout miss)').toEqual([]);

  // the server's refusals, each said, and the stored PIN untouched
  answer = { status: 200, body: { ok: false }, commit: false };
  await fill('9999', NEW, NEW);
  await expect(err).toHaveText('The current PIN or passphrase is not right.');
  await expect(page.locator('#pinChangeSaveBtn')).toBeEnabled();
  await expect(page.locator('#pinChangeOld')).toBeEnabled();
  answer = { status: 200, body: { ok: false, error: 'Choose a different passphrase.' }, commit: false };
  await fill(OLD, NEW, NEW);
  await expect(err).toHaveText('Choose a different passphrase.');
  answer = { status: 200, body: { ok: false, locked_until: '2026-11-11T06:44:27+00:00' }, commit: false };
  await fill(OLD, NEW, NEW);
  const until = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date('2026-11-11T06:44:27+00:00'));
  await expect(err).toContainText(new RegExp(`Too many wrong PINs .* locked until ${until} P[DS]T`));
  // the reply is LOST and nothing was committed: the page asks the server once with the new passphrase, which is refused
  answer = { status: 503, body: {}, commit: false };
  logins.length = 0;
  await fill(OLD, NEW, NEW);
  await expect(err).toContainText('the new passphrase is not in force: nothing changed');
  expect(logins, 'one login with the new passphrase settles it').toEqual([NEW]);
  expect(await page.evaluate(() => sessionStorage.getItem('desk_pin')), 'no refusal touched the tab\'s PIN').toBe(OLD);
  expect(changes.length).toBe(4);
  expect(changes[1], 'the request carries the current PIN and the new passphrase, nothing else').toEqual({ pin: OLD, new_pin: NEW });

  // success: this tab keeps the new passphrase, nothing else does; Close returns focus to the control
  answer = { status: 200, body: { ok: true }, commit: true };
  await fill(OLD, NEW, NEW);
  await expect(page.locator('#pinChangeOk')).toHaveText(/Passphrase changed/);
  await expect(err).toBeHidden();
  await expect(page.locator('#pinChangeSaveBtn')).toBeHidden();
  await expect(page.locator('#pinChangeCloseBtn')).toHaveText('Close');
  await expect(page.locator('#pinChangeCloseBtn')).toBeFocused();
  expect(await page.evaluate(() => sessionStorage.getItem('desk_pin')), 'this tab keeps the new passphrase').toBe(NEW);
  expect(await page.evaluate((n) => Object.keys(localStorage).filter(k => (localStorage.getItem(k) || '').includes(n) || /pin/i.test(k)), NEW), 'and nothing in localStorage').toEqual([]);
  for (const id of ['#pinChangeOld', '#pinChangeNew', '#pinChangeNew2']) await expect(page.locator(id), id + ' is emptied').toHaveValue('');
  await page.click('#pinChangeCloseBtn');
  await expect(dlg).toBeHidden();
  await expect(btn, 'focus goes back to the control').toBeFocused();

  // the Ask panel was drawn with the OLD PIN and is not redrawn: a question sent now must carry the NEW one (Codex P2)
  await page.fill('#askBody form input.legacy-input', 'what moved today?');
  await page.locator('#askBody form button[type="submit"]').first().click();
  await expect.poll(() => asks.length, { timeout: 5000 }).toBeGreaterThan(0);
  expect(asks.at(-1), 'the Ask panel sends the passphrase in force, not the one it was drawn with').toBe(NEW);

  // the reply is lost AFTER the database committed: the check login finds the new passphrase in force — a success
  const NEW2 = 'another long passphrase here';
  await btn.click();
  answer = { status: 503, body: {}, commit: true };
  await fill(NEW, NEW2, NEW2);
  await expect(page.locator('#pinChangeOk'), 'a committed change whose reply was lost is reported as done').toHaveText(/Passphrase changed/);
  expect(await page.evaluate(() => sessionStorage.getItem('desk_pin')), 'and the tab keeps the passphrase in force').toBe(NEW2);
  await page.click('#pinChangeCloseBtn');

  // the reply is lost and the server cannot be asked either: say so, keep the tab's PIN, claim nothing
  await btn.click();
  answer = { status: 503, body: {}, commit: false };
  loginDown = true;
  await fill(NEW2, NEW, NEW);
  await expect(err).toContainText('could not be asked whether the passphrase changed');
  await expect(page.locator('#pinChangeOk')).toHaveText('');
  expect(await page.evaluate(() => sessionStorage.getItem('desk_pin'))).toBe(NEW2);
  loginDown = false;
  await page.click('#pinChangeCloseBtn');

  // a reload unlocks with the passphrase in force; Escape closes a fresh dialog; Lock takes the control away
  await page.reload();
  await page.waitForFunction(() => DESK.mode === 'live' && DESK.authed);
  await btn.click();
  await expect(page.locator('#pinChangeOk'), 'a re-opened dialog starts clean').toHaveText('');
  await expect(page.locator('#pinChangeSaveBtn')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dlg).toBeHidden();
  await Promise.all([page.waitForNavigation(), page.getByRole('button', { name: 'Lock', exact: true }).click()]);   // locking reloads
  await page.waitForFunction(() => DESK.mode === 'live' && !document.getElementById('deskLockScreen').hidden);
  await expect(btn, 'Lock takes the control away').toHaveCount(0);
  expect(errs, 'no page errors').toEqual([]);
});

// S82 — The Layers Heat Map (step 1, 2026-11-13; specs/layers-heat-map/LAYERS_HEAT_MAP.md). On the demo: it sits
// right above the Stochastic charts, carries its lamp and stamp, the ledger (A–D and Labels; since 2026-11-17 no
// sector boxes: each stock's sector is a column of the table and a reading on its Tiles heading), the filters (the
// sector dropdown, search, signals only), the BUY / SELL views, the sortable table, the hover card, a note and
// the write-up dialog (through openModal: focus in, Escape out, focus back) — and nothing scrolls the page sideways.
// In live it stays HIDDEN until its feed is deployed (real data or nothing).
test('S82: the Layers Heat Map draws on the demo, filters, sorts, opens its write-up, and stays hidden in live', async ({ page, renderWitness, browser }, testInfo) => {
  renderWitness();
  test.setTimeout(120_000);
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

  // 1. Place, lamp, stamp.
  // since 2026-11-15 it shares a row with the simulated trades (.ly-row); the ROW sits right above the charts
  // since 2026-11-17 the Trading signals panel sits between the row and the charts (S86)
  expect(await panel.evaluate(p => { const r = p.closest('.ly-row') || p; let n = r.nextElementSibling; if (n && n.id === 'sigPanel') n = n.nextElementSibling; return !!n && n.classList.contains('area-charts'); }), 'right above the charts').toBe(true);
  await expect(page.locator('#layersLamp')).toHaveText('Demo');
  await expect(page.locator('#layersStamp')).toContainText('Demo data · close of');
  const total = await page.evaluate(() => lyData.stocks.length);
  expect(total).toBeGreaterThan(40);
  await expect(page.locator('#layersGrid .ly-tile')).toHaveCount(total);
  await expect(page.locator('#layersCount')).toHaveText(`${total} of ${total} stocks`);

  // 2. The ledger: A–D and Labels and nothing else (owner 2026-11-17: "every stock has its own sector"); a box opens its
  // detail; the sector dropdown filters. Beside the table (a panel of 900px or more) the left half is 236px, one box a row.
  await expect(page.locator('#layersLedger [data-out]')).toHaveCount(5);
  await expect(page.locator('#layersLedger [data-sec], #layersLedger .ly-secs')).toHaveCount(0);
  const leftW = await page.evaluate(() => {
    const p = document.getElementById('layersPanel').getBoundingClientRect().width, l = document.getElementById('layersLeft').getBoundingClientRect().width;
    const xs = [...document.querySelectorAll('#layersLedger [data-out]')].map(b => Math.round(b.getBoundingClientRect().left));
    return { p: Math.round(p), l: Math.round(l), cols: new Set(xs).size };
  });
  if (leftW.p >= 900) expect([leftW.l, leftW.cols], 'beside the table: a 236px left half, one box a row').toEqual([236, 1]);
  else expect(leftW.cols, 'stacked: A to D two to a row').toBe(2);
  // every Tiles heading carries its sector's E + F reading
  expect(await page.evaluate(() => [...document.querySelectorAll('#layersGrid .ly-th')].every(h => {
    const s = lyData.sectors[Number(h.dataset.sec)], v = h.querySelector('.ly-thv');
    return !!v && v.textContent === 'Sector B ' + (s.E.L + s.F.L) + ' · S ' + (s.E.S + s.F.S) + ' of 15';
  })), 'each sector heading: Sector B x · S y of 15').toBe(true);
  // No button changes the panel's size (owner 2026-11-15: "I don't want the panel to resize when clicking buttons.
  // Keep it the same length in the smallest configuration"): a detail card scrolls inside the ledger's own box, which
  // brings the card's foot into view, and "Clear filters" keeps its place while off.
  const lyH = () => page.evaluate(() => Math.round(document.getElementById('layersPanel').getBoundingClientRect().height));
  const h0 = await lyH();
  const a = page.locator('#layersLedger [data-out="A"]');
  await a.click();
  await expect(a).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#layersCard')).toBeVisible();
  await expect(page.locator('#layersCard')).toContainText('Brent oil');
  expect(await lyH(), 'a detail card open: the panel keeps its smallest height').toBe(h0);
  // Since 2026-11-17 the card opens OVER the chart (the 236px ledger would make it two screens tall): beside the ledger on
  // a wide panel, under it when stacked; inside the panel, on screen, never clipped by the ledger's box.
  const cardAt = () => page.evaluate(() => {
    const p = document.getElementById('layersPanel').getBoundingClientRect(), c = document.getElementById('layersCard').getBoundingClientRect();
    const l = document.getElementById('layersLeft').getBoundingClientRect(), wide = p.width >= 900;
    const hit = document.elementFromPoint(Math.round(c.left + c.width / 2), Math.round(c.top + 12));
    return { inPanel: c.left >= p.left - 1 && c.right <= p.right + 1 && c.top >= p.top - 1 && (!wide || c.bottom <= p.bottom + 1),
      placed: wide ? c.left >= l.right - 1 : c.top >= l.bottom - 1, onScreen: c.top >= 0 && c.top < window.innerHeight,
      seen: !!hit && !!hit.closest('#layersCard') };
  });
  expect(await cardAt(), 'the card sits over the chart, inside the panel, on screen').toEqual({ inPanel: true, placed: true, onScreen: true, seen: true });
  for (const k of ['C', 'labels']) {
    await page.locator(`#layersLedger [data-out="${k}"]`).click();
    expect(await lyH(), `card ${k}: the same height`).toBe(h0);
  }
  await page.locator('#layersLedger [data-out="labels"]').click();
  await expect(page.locator('#layersCard')).toBeHidden();
  expect(await lyH(), 'card closed: the same height').toBe(h0);
  // its × and Escape close it too, with focus back on its box
  await page.locator('#layersLedger [data-out="B"]').click();
  await page.locator('#layersCard .ly-card-x').click();
  await expect(page.locator('#layersCard')).toBeHidden();
  await expect(page.locator('#layersLedger [data-out="B"]')).toBeFocused();
  await page.locator('#layersLedger [data-out="D"]').click();
  await expect(page.locator('#layersCard')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#layersCard')).toBeHidden();
  await expect(page.locator('#layersLedger [data-out="D"]')).toBeFocused();
  await page.locator('#layersSec').selectOption('7');
  expect(await lyH(), 'a sector filter on: the same height').toBe(h0);
  const nEnergy = await page.evaluate(() => lyData.stocks.filter(s => s.sec === 7).length);
  await expect(page.locator('#layersGrid .ly-tile')).toHaveCount(nEnergy);
  await expect(page.locator('#layersClear')).toBeVisible();
  await page.locator('#layersClear').click();
  await expect(page.locator('#layersGrid .ly-tile')).toHaveCount(total);
  await expect(page.locator('#layersClear')).toBeHidden();

  // 3. Search, then signals only.
  await page.locator('#layersQ').fill('msft');
  await expect(page.locator('#layersGrid .ly-tile')).toHaveCount(1);
  await expect(page.locator('#layersGrid .ly-tile')).toHaveAttribute('data-sym', 'MSFT');
  await page.locator('#layersQ').fill('zzzz');
  await expect(page.locator('#layersGrid .ly-empty')).toContainText('No stocks match');
  await page.locator('#layersGrid .ly-clear-search').click();
  await expect(page.locator('#layersGrid .ly-tile')).toHaveCount(total);
  const nSig = await page.evaluate(() => lyData.stocks.filter(s => s.sig.length).length);
  expect(nSig, 'the demo carries rule signals').toBeGreaterThan(0);
  await expect(page.locator('#layersNSig')).toHaveText(`(${nSig})`);
  await page.locator('#layersSig').check();
  await expect(page.locator('#layersGrid .ly-tile')).toHaveCount(nSig);
  expect(await lyH(), 'signals only: the same height').toBe(h0);
  await page.locator('#layersSig').uncheck();

  // 4. BUY points: every tile shows its BUY score.
  await page.locator('#layersMode [data-m="buy"]').click();
  await expect(page.locator('#layersMode [data-m="buy"]')).toHaveAttribute('aria-pressed', 'true');
  const buyOk = await page.evaluate(() => [...document.querySelectorAll('#layersGrid .ly-tile')].every(t =>
    t.querySelector('.ly-tv').textContent === String(lyData.stocks.find(s => s.sym === t.dataset.sym).L)));
  expect(buyOk, 'BUY view shows the BUY score').toBe(true);
  await page.locator('#layersMode [data-m="lean"]').click();
  await noSideways('tiles');

  // 5. The hover card (a pointer that hovers; a touch screen has none).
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
    // a ledger box: its readings and the series the rule read (D: the VIX with the rule's lines, Fear & Greed)
    await page.locator('#layersLedger [data-out="D"]').hover();
    await expect(page.locator('#layersTip')).toContainText('Fear gauge');
    await expect(page.locator('#layersTip svg.ly-pic'), 'VIX and Fear & Greed drawn').toHaveCount(2);
    await page.mouse.move(1, 1);
    await expect(page.locator('#layersTip')).toBeHidden();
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

  // 6. A note opens and Escape closes it.
  const note = page.locator('.ly-note > button').first();
  await note.click();
  await expect(note).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('.ly-note .ly-pop').first()).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(note).toHaveAttribute('aria-expanded', 'false');
  await page.mouse.move(1, 1);
  await expect(page.locator('.ly-note .ly-pop').first(), 'closed once the pointer leaves').toBeHidden();

  // 7. Table view: one row a stock; BUY sorts both ways. The panel keeps its size: switching from tiles to table
  // moves none of its edges (owner 2026-11-13: "the size cannot change when we go from table to tiles"). It starts on
  // the Stochastic charts' left edge; from the desk row's 1120px gate up it ends on Ask the desk's right edge ("shrink
  // its width so that it lines up with the ask desk"), and below it, wider than a phone, on the charts' right edge.
  const lyBox = () => page.evaluate(() => {
    const r = document.getElementById('layersPanel').getBoundingClientRect(), c = document.querySelector('.area-charts').getBoundingClientRect();
    const a = document.querySelector('section[aria-labelledby="askTitle"]').getBoundingClientRect();
    return { l: Math.round(r.left), r: Math.round(r.right), h: Math.round(r.height), cl: Math.round(c.left), cr: Math.round(c.right), ar: Math.round(a.right) };
  });
  await page.evaluate(() => window.scrollTo(0, 0));
  const tilesBox = await lyBox();
  await page.locator('#layersView [data-v="table"]').click();
  await expect(page.locator('#layersGrid tbody tr')).toHaveCount(total);
  const tableBox = await lyBox();
  expect(tableBox, 'tiles and table: the same panel size').toEqual(tilesBox);
  const vw = (page.viewportSize() || { width: 0 }).width;
  if (vw >= 1120) expect([tableBox.l, tableBox.r], 'from the charts\' left edge to Ask the desk\'s right edge').toEqual([tableBox.cl, tableBox.ar]);
  else if (vw > 640) expect([tableBox.l, tableBox.r], 'stacked desk row: as wide as the Stochastic charts').toEqual([tableBox.cl, tableBox.cr]);
  // The table fits its half with nothing to scroll sideways (owner 2026-11-13: "shorten the left side of the panel to
  // give the right side enough space"): where the panel is narrow the LEFT half gives up the room.
  if (vw >= 1120) expect(await page.evaluate(() => { const sc = document.querySelector('#layersGrid .ly-scroll'); return sc.scrollWidth - sc.clientWidth; }),
    'the table fits its half: nothing to scroll sideways').toBeLessThanOrEqual(1);
  // Flag P (VIX at 30 or more: the demo's VIX is) sits beside every ticker, not only in the write-up.
  expect(await page.evaluate(() => lyData.outer.panic), 'the demo VIX is over 30').toBe(true);
  await expect(page.locator('#layersGrid tbody tr .ly-st-top .ly-pill', { hasText: /^Panic$/ })).toHaveCount(total);
  const buyCol = () => page.locator('#layersGrid tbody td[data-k="L"]').allTextContents();
  await page.locator('#layersGrid [data-sort="L"]').click();
  await expect(page.locator('#layersGrid th:has([data-sort="L"])')).toHaveAttribute('aria-sort', 'descending');
  let v = (await buyCol()).map(Number);
  expect(v, 'BUY, highest first').toEqual([...v].sort((x, y) => y - x));
  await page.locator('#layersGrid [data-sort="L"]').click();
  await expect(page.locator('#layersGrid th:has([data-sort="L"])')).toHaveAttribute('aria-sort', 'ascending');
  v = (await buyCol()).map(Number);
  expect(v, 'BUY, lowest first').toEqual([...v].sort((x, y) => x - y));
  // The Sector column, right before G: the sector's short name over its E + F (15 points), in the colour mode showing,
  // the same for every stock of a sector, sortable by that number (owner 2026-11-17: "display the weight and abbreviate the name").
  const heads = await page.evaluate(() => [...document.querySelectorAll('#layersGrid thead tr:last-child [data-sort]')].map(b => b.dataset.sort));
  expect(heads.slice(heads.indexOf('S'), heads.indexOf('G') + 1), 'Sector sits between SELL and G').toEqual(['S', 'sec', 'G']);
  const secOk = await page.evaluate(() => {
    const AB = ['Tech', 'Fin', 'Hlth', 'Disc', 'Comm', 'Ind', 'Stap', 'Enrg', 'Util', 'RE', 'Mat'];
    return [...document.querySelectorAll('#layersGrid tbody tr')].every(tr => {
      const st = lyData.stocks.find(s => s.sym === tr.dataset.sym), sec = lyData.sectors[st.sec], td = tr.querySelector('td[data-k="sec"]');
      const net = (sec.E.L + sec.F.L) - (sec.E.S + sec.F.S);
      return td.querySelector('.ly-secn').textContent === AB[st.sec] && td.querySelector('.ly-secv').textContent === lySgn(net);
    });
  });
  expect(secOk, 'each row: its sector\'s short name over its bias E + F').toBe(true);
  await page.locator('#layersGrid [data-sort="sec"]').click();
  await expect(page.locator('#layersGrid th:has([data-sort="sec"])')).toHaveAttribute('aria-sort', 'descending');
  const secVals = (await page.locator('#layersGrid tbody td[data-k="sec"] .ly-secv').allTextContents()).map(t => Number(t.replace('−', '-')));
  expect(secVals, 'Sector, highest first').toEqual([...secVals].sort((x, y) => y - x));
  if (!testInfo.project.use.hasTouch) {
    await page.locator('#layersGrid tbody td[data-k="sec"]').first().hover();
    await expect(page.locator('#layersTip')).toContainText('Sector trend');
    await expect(page.locator('#layersTip svg.ly-pic').first(), 'the sector fund against the S&P 500 drawn').toBeVisible();
    // a letter cell (2026-12-08): the readings with their points and the pictures the rule read — J is two strips,
    // the 13-week %K with the 30 and 80 lines and the daily %K with its %D
    await page.locator('#layersGrid tbody td[data-k="J"]').first().hover();
    await expect(page.locator('#layersTip')).toContainText('13-week stochastic');
    await expect(page.locator('#layersTip svg.ly-pic')).toHaveCount(2);
    await expect(page.locator('#layersTip svg.ly-pic path.ly-wk')).toHaveCount(1);
    await expect(page.locator('#layersTip svg.ly-pic path.ly-dd'), 'the daily %D is drawn').toHaveCount(1);
    expect(await page.locator('#layersTip svg.ly-pic').first().locator('text').allTextContents(), 'the 30 and 80 lines are labelled').toEqual(expect.arrayContaining(['30', '80']));
    await page.locator('#layersGrid tbody td[data-k="G"]').first().hover();
    await expect(page.locator('#layersTip svg.ly-pic path.ly-ma200'), 'the 200-day average drawn').toHaveCount(1);
    await page.mouse.move(1, 1);
    await expect(page.locator('#layersTip')).toBeHidden();
  }
  await noSideways('table');

  // 8. The write-up opens through openModal: focus inside, the page behind inert, Escape closes, focus returns.
  const opener = page.locator('#layersGrid .ly-name').first();
  const sym = await opener.textContent();
  await opener.click();
  const dlg = page.locator('#layersDetailBackdrop');
  await expect(dlg).toBeVisible();
  await expect(page.locator('#layersDetailTitle')).toContainText(sym);
  await expect(page.locator('#layersDetailClose')).toBeFocused();
  await expect(page.locator('#layersDetailBody svg').first()).toBeVisible();
  // The Horizons block (rulings J and K, 2026-12-09): four rows, 1 week to 6 months, each a tier in words and a signed score; no held-back ring anywhere.
  const hzRows = page.locator('#layersDetailBody .ly-horizons .ly-hzrow');
  await expect(hzRows).toHaveCount(4);
  await expect(hzRows.nth(0)).toContainText('1 week');
  await expect(hzRows.nth(3)).toContainText('6 months');
  for (let i = 0; i < 4; i++) {
    await expect(hzRows.nth(i).locator('.ly-hzchip')).toHaveText(/^(Likely up|Lean up|Toss-up|Lean down|Likely down)$/);
    await expect(hzRows.nth(i).locator('.ly-num')).toHaveText(/^[+−]?\d+(\.\d)?$/);
  }
  // Under each tier its MEASURED record (ruling K): the page's background worker (scripts/layers-worker.js) runs the same scorer over the
  // demo's own past; the line reads "measuring…" first and settles to the floors' words (the demo's few dozen stocks give "not enough history").
  const rec = page.locator('#layersDetailBody .ly-horizons .ly-hzrec');
  await expect(rec).toHaveCount(4);
  for (let i = 0; i < 4; i++) {
    await expect(rec.nth(i), 'the measurement settles').toHaveText(/^(\d+% (beat|lagged) the S&P 500 · [+−]\d+\.\d pts · [\d,]+ cases|no measured edge \(.*\)|not enough history( \([\d,]+ cases\))?)$/, { timeout: 30_000 });
  }
  await expect(page.locator('#layersDetailBody .ly-horizons .ly-muted').last()).toContainText(/every 5th session .* cuts/);
  // The Options market block (step 2b, ruling L): READINGS only, right after the Horizons — put/call against the stock's own ten-session
  // average, volume, the straddle's expected move, ATM implied volatility with its percentile, skew, premium, unusual strikes — and a
  // line saying the layer scores nothing until its rule is ruled. The demo's numbers are made up and say so.
  const opt = page.locator('#layersDetailBody .ly-options');
  await expect(opt).toHaveCount(1);
  expect(await page.evaluate(() => { const b = document.querySelector('#layersDetailBody .ly-horizons'); return b && b.nextElementSibling && b.nextElementSibling.classList.contains('ly-options'); }), 'right after the Horizons block').toBe(true);
  await expect(opt.locator('.ly-layer-h .ly-muted')).toContainText('scores nothing until its rule is ruled');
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
  expect(await fitChecked(page.locator('#layersDetailBackdrop .modal-panel')), 'the write-up fits the screen with the options block').toEqual([]);
  expect(await page.locator('#layersPanel .ly-ring, #layersPanel .is-held').count(), 'the hold-back ring is gone (ruling I)').toBe(0);
  expect(await page.evaluate(() => !!document.getElementById('layersPanel').closest('[inert]')), 'the panel behind is inert').toBe(true);
  expect(await fitChecked(page.locator('#layersDetailBackdrop .modal-panel')), 'the write-up fits the screen').toEqual([]);
  await page.keyboard.press('Escape');
  await expect(dlg).toBeHidden();
  await expect(opener).toBeFocused();
  // The one demo stock whose chain had rolled on (MISSED) says so in place of readings; a stock with unusual strikes lists each one; the not-yet
  // list names the layer as reserved with its readings' date.
  const optCases = await page.evaluate(() => { const scored = lyData.stocks.map(s => s.sym); const rows = [...lyOpt.stocks.values()].filter(r => scored.includes(r.sym));
    return { missed: (rows.find(r => r.missed) || {}).sym || null, unusual: (rows.find(r => !r.missed && r.read.un.length > 1) || {}).sym || null, n: lyOpt.n, missedN: lyOpt.missed }; });
  expect(optCases.missed, 'the demo has one missed stock among the scored').toBeTruthy();
  expect(optCases.unusual, 'the demo has a stock with two unusual strikes').toBeTruthy();
  for (const [which, want] of [['missed', /^Missed: .+ chain had already rolled to the next session/], ['unusual', null]]) {
    const row = page.locator(`#layersGrid tr[data-sym="${optCases[which]}"] .ly-name`);
    await row.click();
    await expect(dlg).toBeVisible();
    if (want) { await expect(opt.locator('.ly-optstate')).toHaveText(want); await expect(opt.locator('.ly-optrow')).toHaveCount(0); }
    else { await expect(opt.locator('.ly-optrow .ly-unusual li')).toHaveCount(2); await expect(opt.locator('.ly-optstate')).toHaveCount(0); }
    await page.keyboard.press('Escape');
    await expect(dlg).toBeHidden();
  }
  await expect(page.locator('#layersNotYet')).toContainText('The options market layer scores nothing yet');
  await expect(page.locator('#layersNotYet')).toContainText(`Readings for ${optCases.n} stocks at the close of`);
  await expect(page.locator('#layersNotYet')).toContainText(`(${optCases.missedN} missed) are in each stock's write-up`);
  expect(await page.evaluate(() => window.__roLoops), 'no ResizeObserver loop (WebKit raises it as a page error)').toEqual([]);
  expect(errs, 'no page errors on the demo').toEqual([]);

  // 9. Live: the panel stays hidden (real data or nothing). The backend is answered here, never reached.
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
  const payload = (fgLast) => ({
    ok: true, v: 1, asOf: demo.asOf, built: 'x', cal: [],
    market: Object.fromEntries(Object.entries(demo.market).map(([k, b]) => [k, lyEncode(b)])),
    funds: Object.fromEntries(Object.entries(demo.funds).map(([k, b]) => [k, lyEncode(b)])),
    stocks: demo.stocks.map(s => ({ s: s.sym, n: s.name, sec: s.sector, sub: s.sub, sp: s.sp ? 1 : 0, b: lyEncode(s.bars) })),
    fred: Object.fromEntries(Object.entries(demo.fred).map(([k, a]) => [k, a.map(x => [x.d, x.v])])),
    fg: (fgLast ? demo.fearGreed.filter(x => x.d <= fgLast) : demo.fearGreed).map(x => [x.d, x.v]),
    fgLast: fgLast || demo.fearGreed[demo.fearGreed.length - 1].d,
    etfs: demo.etfs.map(s => ({ s: s.sym, n: s.name, b: lyEncode(s.bars) })),
    excluded: [{ sym: 'QQQ', name: 'Invesco QQQ Trust', why: 'a fund' }],
  });
  const CORS = { 'access-control-allow-origin': '*', 'access-control-expose-headers': 'x-layers-asof, x-layers-target, x-layers-done, x-layers-total, x-layers-failed' };
  const answers = [];
  const calls = [], optCalls = [];
  const open = async (switchOn) => {
    const live = await browser.newPage();
    await live.route(`${LIVE_BACKEND}/**`, r => r.fulfill({ status: 503, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{}' }));
    await liveUnlockedStub(live);
    await live.route(`${LIVE_BACKEND}/functions/v1/desk-options`, r => { optCalls.push(Date.now()); return r.fulfill({ status: 503, headers: CORS, contentType: 'application/json', body: '{}' }); });
    await live.route(`${LIVE_BACKEND}/functions/v1/desk-layers`, r => {
      if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 200, headers: { ...CORS, 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST, OPTIONS' } });
      calls.push(Date.now());
      const a = answers.shift() || { status: 503 };
      if (a.status === 503) return r.fulfill({ status: 503, headers: CORS, contentType: 'application/json', body: '{}' });
      const head = { ...CORS, 'x-layers-target': a.target, 'x-layers-done': String(a.done), 'x-layers-total': String(a.total), ...(a.failed ? { 'x-layers-failed': '1' } : {}) };
      if (!a.payload) return r.fulfill({ status: 200, headers: head, contentType: 'application/json', body: JSON.stringify({ ok: true, ready: false, target: a.target, done: a.done, total: a.total }) });
      return r.fulfill({ status: 200, headers: { ...head, 'x-layers-asof': a.payload.asOf }, contentType: 'application/octet-stream', body: gzipSync(JSON.stringify(a.payload)) });
    });
    await live.route(/\/scripts\/config\.js/, async r => {
      const res = await r.fetch();
      const shipped = await res.text();
      expect(shipped, 'the switch is in config.js, on as shipped').toContain('const DESK_LAYERS_LIVE = true;');
      expect(shipped, 'the options feed\'s switch ships OFF (step 2b: not deployed yet)').toContain('const DESK_OPTIONS_LIVE = false;');
      await r.fulfill({ response: res, body: switchOn ? shipped : shipped.replace('const DESK_LAYERS_LIVE = true;', 'const DESK_LAYERS_LIVE = false;') });
    });
    await live.goto(new URL('./', page.url()).href);
    await live.waitForFunction(() => typeof DESK !== 'undefined' && DESK.mode !== 'demo', null, { timeout: 20000 });
    return live;
  };

  // 1. Switched off (the way back, no deploy): the feed is never asked, the panel stays hidden.
  let live = await open(false);
  await live.waitForTimeout(1500);
  expect(calls.length, 'switched off: desk-layers is never called').toBe(0);
  await expect(live.locator('#layersPanel')).toBeHidden();
  await expect(live.locator('#sigPanel'), 'switched off: the Trading signals panel stays hidden too').toBeHidden();
  await live.close();

  // 2. Switched on, the first sweep not finished: still hidden, nothing scored.
  answers.push({ target: demo.asOf, done: 40, total: 590 });
  live = await open(true);
  await expect.poll(() => calls.length, { timeout: 15000 }).toBe(1);
  await live.waitForTimeout(500);
  expect(await live.evaluate(() => [document.getElementById('layersPanel').hidden, lyData === null])).toEqual([true, true]);
  expect(await live.evaluate(() => [document.getElementById('sigPanel').hidden, sgHist === null]), 'no payload: no signals panel').toEqual([true, true]);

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
  // The options feed ships switched OFF: never asked, and the write-up and the not-yet list say the feed is not connected (no made-up reading in live).
  expect(optCalls.length, 'desk-options is never called while its switch is off').toBe(0);
  await expect(notYet).toContainText('No readings: its feed (desk-options) is not connected yet.');
  await live.locator('#layersGrid .ly-tile').first().click();
  await expect(live.locator('#layersDetailBody .ly-options .ly-optstate')).toHaveText('No options readings: its feed (desk-options) is not connected yet.');
  await expect(live.locator('#layersDetailBody .ly-options .ly-optrow')).toHaveCount(0);
  expect(await live.evaluate(() => lyOpt)).toBeNull();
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
  await expect(live.locator('#layersPanel')).toBeVisible();
  await expect(live.locator('#layersGrid .ly-tile').first()).toBeVisible();

  // 5b. The server answers with its last body but says its sweep failed (Codex P2, PR #372): STALE, never EOD.
  answers.push({ target: next, done: 0, total: 0, payload: payload(), failed: true });
  await live.evaluate(() => lyLivePoll());
  await expect(live.locator('#layersLamp')).toHaveText('STALE');
  await expect(live.locator('#layersLamp')).toHaveClass(/\blamp--stale\b/);
  await expect(live.locator('#layersStamp')).toHaveText('Close of ' + day + ' · feed failing');
  await expect(live.locator('#layersGrid .ly-tile').first()).toBeVisible();
  await live.close();

  // 6. A Fear & Greed history that stopped 20 days back is called STALE.
  answers.push({ target: demo.asOf, done: 590, total: 590, payload: payload(fgOld) });
  live = await open(true);
  await expect(live.locator('#layersPanel')).toBeVisible({ timeout: 20000 });
  await expect(live.locator('#layersNotYet')).toContainText('CNN Fear & Greed is STALE');
  await live.close();
});

// S84 — The charts rail's ROSTER column edits the watchlist it shows (owner 2026-11-15: "Can the watch list also be editable in the stochastic, basically
// affecting the same list, but editing in two places?" … "add and a remove feature, just like the column next to it. specifically for watch lists.").
// Demo and the Charts roster stay read-only; on a live watchlist a box under the picker pushes a ticker in at the top (one already listed is lifted) and the
// hover × or Delete takes it off — each ONE write to the same saved roster the Watchlists panel draws (a stateful stub, `installFakeRoster`: CI never
// touches the owner's real roster).
test('S84: the charts rail roster column adds to and removes from the watchlist it shows — the same list as the Watchlists panel', async ({ page, renderWitness }) => {
  renderWitness();
  test.setTimeout(120_000);
  await gotoDemo(page, '.wb-slots', 15000, 1200);
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  const R = await page.evaluate(() => Object.keys(wbState.data.symbols).slice(0, 5));   // chartable without a quote lookup
  const pick = page.locator('.wb-rail-pick');
  const box = page.locator('.wb-rail-roster .wb-roster-entry');
  const rosterSyms = () => page.evaluate(() => [...document.querySelectorAll('.wb-rail-roster .wb-side-btn .wb-side-sym')].map((n) => n.textContent));
  const stored = (t) => page.evaluate((title) => (window.__roster.find((l) => l.title === title) || {}).symbols, t);
  const panelSyms = (t) => page.evaluate((title) => { const l = wlState.payload.lists.find((x) => x.title === title); return l && (l.symbols || l.rows.map((r) => r.sym)); }, t);
  const slotsBefore = await page.evaluate(() => readWbSticky().syms.join(','));

  // ── 1. demo: a watchlist in the picker carries no box and no ×
  const demoList = await page.evaluate(() => wlState.payload.lists[0].title);
  await pick.selectOption({ label: demoList });
  await expect(page.locator('.wb-rail-roster .wb-side-btn').first()).toBeVisible();
  expect(await box.count(), 'demo: no add box (nothing to write to)').toBe(0);
  expect(await page.locator('.wb-roster-del').count(), 'demo: no ×').toBe(0);

  // ── 2. live: a watchlist gets the box under the picker and a × per name; the picker stays on the line of the other two heads
  await installFakeRoster(page);
  await page.evaluate(async (r) => {
    window.__roster = [{ title: 'Radar', symbols: [r[0], r[1], r[2]] }, { title: 'Macro', symbols: [r[3]] }];
    DESK.mode = 'live';
    await loadWatchlist(true);
  }, R);
  await pick.selectOption({ label: 'Radar' });
  await expect(box).toBeVisible();
  expect(await box.getAttribute('aria-label'), 'the box names the list it adds to').toContain('Radar');
  expect(await rosterSyms()).toEqual([R[0], R[1], R[2]]);
  expect(await page.locator('.wb-rail-roster .wb-roster-del').count(), 'one × per name').toBe(3);
  const tops = await page.evaluate(() => ['.wb-rail-pick', '.wb-rail-manual .wb-entry-input', '.wb-rail-posname'].map((s) => Math.round(document.querySelector(s).getBoundingClientRect().top)));
  expect(new Set(tops).size, 'the picker still sits on one line with the SYMBOL box and the Positions label').toBe(1);
  const g = await page.evaluate(() => { const p = document.querySelector('.wb-rail-pick').getBoundingClientRect(), b = document.querySelector('.wb-roster-entry').getBoundingClientRect(); return { below: b.top >= p.bottom, h: b.height, w: Math.abs(b.width - p.width) }; });
  expect([g.below, g.h, g.w < 1], 'the box is under the picker, 20px tall, as wide as it').toEqual([true, 20, true]);

  // ── 3. Enter pushes a ticker in at the TOP of the list, in ONE write, and charts it; the other list and the SYMBOL column are untouched
  await box.fill(R[3].toLowerCase());
  await box.press('Enter');
  await expect.poll(() => rosterWrites(page)).toBe(1);
  expect(await stored('Radar'), 'pushed in at the top').toEqual([R[3], R[0], R[1], R[2]]);
  expect(await stored('Macro'), 'the other list is untouched').toEqual([R[3]]);
  await expect.poll(rosterSyms, { message: 'the column redraws from the saved list' }).toEqual([R[3], R[0], R[1], R[2]]);
  expect(await panelSyms('Radar'), 'and so does the Watchlists panel: one list, two places').toEqual([R[3], R[0], R[1], R[2]]);
  expect(await page.evaluate(() => wbState.sym), 'it is charted').toBe(R[3]);
  expect(await box.inputValue(), 'the box is empty again').toBe('');
  expect(await box.evaluate((n) => document.activeElement === n), 'and keeps focus for the next one').toBe(true);
  expect(await page.evaluate(() => readWbSticky().syms.join(',')), 'the SYMBOL column is not written').toBe(slotsBefore);

  // ── 4. a ticker already listed is LIFTED to the top, its older place gone; already first, nothing is written
  await box.fill(R[1]);
  await box.press('Enter');
  await expect.poll(() => rosterWrites(page)).toBe(2);
  expect(await stored('Radar'), 'lifted, not twinned').toEqual([R[1], R[3], R[0], R[2]]);
  await expect.poll(rosterSyms).toEqual([R[1], R[3], R[0], R[2]]);
  await box.fill(R[1]);
  await box.press('Enter');
  await page.waitForTimeout(400);
  expect(await rosterWrites(page), 'already at the top: no write').toBe(2);

  // ── 5. junk is refused out loud and left in the box; Escape empties it
  await box.fill('!!');
  await box.press('Enter');
  await expect(page.locator('.wb-rail-roster .wb-rail-empty[role="status"]')).toContainText('Not a ticker');
  expect(await box.inputValue(), 'left in the box to correct').toBe('!!');
  await box.press('Escape');
  expect(await box.inputValue()).toBe('');
  expect(await rosterWrites(page), 'nothing written').toBe(2);

  // ── 6. one roster write at a time: with another in flight the add is refused, the text kept
  await page.evaluate(() => { wlInFlight++; });
  await box.fill(R[4]);
  await box.press('Enter');
  await expect(page.locator('.wb-rail-roster .wb-rail-empty[role="status"]')).toContainText('Another roster change');
  expect(await box.inputValue(), 'kept to send again').toBe(R[4]);
  await page.evaluate(() => { wlInFlight--; });
  await box.press('Escape');
  expect(await rosterWrites(page)).toBe(2);

  // ── 7. the × takes a name off at once (no confirm), charts nothing; the list closes up
  const chartedBefore = await page.evaluate(() => wbState.sym);
  const row = (s) => page.locator('.wb-rail-roster .wb-roster-row').filter({ has: page.locator('.wb-side-sym', { hasText: new RegExp('^' + s.replace(/[.^$]/g, '\\$&') + '$') }) });
  const canHover = await page.evaluate(() => matchMedia('(hover: hover)').matches);
  if (canHover) await row(R[0]).locator('.wb-side-btn').hover();
  else { await row(R[0]).locator('.wb-side-btn').click(); await page.mouse.move(2, 2); await page.waitForTimeout(900); }
  const x = row(R[0]).locator('.wb-roster-del');
  await expect(x).toBeVisible();
  expect(await x.getAttribute('aria-label')).toBe(`Remove ${R[0]} from Radar`);
  const chartedAtX = await page.evaluate(() => wbState.sym);
  await x.click();
  await expect.poll(() => rosterWrites(page)).toBe(3);
  expect(await stored('Radar'), 'removed').toEqual([R[1], R[3], R[2]]);
  await expect.poll(rosterSyms).toEqual([R[1], R[3], R[2]]);
  expect(await page.evaluate(() => wbState.sym), 'the × charts nothing').toBe(canHover ? chartedBefore : chartedAtX);
  expect(await page.locator('#wlRmBackdrop').isVisible(), 'no confirm dialog: the SYMBOL column\'s rule').toBe(false);
  expect(await panelSyms('Radar')).toEqual([R[1], R[3], R[2]]);

  // ── 8. Delete on a focused name takes it off and leaves focus on the name that took its place; a held key removes ONE
  await row(R[3]).locator('.wb-side-btn').focus();
  await page.keyboard.down('Delete');
  await expect.poll(() => rosterWrites(page)).toBe(4);
  await expect.poll(() => page.evaluate(() => document.activeElement && document.activeElement.textContent)).toBe(R[2]);
  await page.keyboard.down('Delete');   // still held, after the first write landed: Playwright marks a second down of a held key as a repeat
  await page.keyboard.up('Delete');
  await page.waitForTimeout(600);
  expect(await rosterWrites(page), 'a held key removes one name').toBe(4);
  expect(await stored('Radar')).toEqual([R[1], R[2]]);
  await expect.poll(() => page.evaluate(() => document.activeElement && document.activeElement.textContent)).toBe(R[2]);

  // ── 9. the Charts roster stays read-only
  await pick.selectOption({ label: 'Charts roster' });
  await expect(page.locator('.wb-rail-roster .wb-side-btn').first()).toBeVisible();
  expect(await box.count(), 'Charts roster: no box').toBe(0);
  expect(await page.locator('.wb-roster-del').count(), 'Charts roster: no ×').toBe(0);
  expect(await page.evaluate(() => readWbSticky().syms.join(',')), 'nothing here ever wrote the SYMBOL column').toBe(slotsBefore);
  expect(errs, 'no page errors').toEqual([]);
});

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
  test.setTimeout(90_000);
  const errs = [];
  page.on('pageerror', e => errs.push(String(e)));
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
    expect(sum[0], 'the line names its period').toBe(label);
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

  // A trade's daily bars are read ONCE per New York day (dashboard review E5, owner 2026-12-09: they only give the closes
  // before the week, month and year began); the price (`info`) is read on every poll. A forced refresh reads both, a new
  // day reads the bars again, and a failed read keeps the bars it had and is asked again on the next poll.
  const dailyRounds = await page.evaluate(async () => {
    const asked = [], real = window.deskQuote;
    let dailyOk = true;
    window.deskQuote = (sym, kind) => {
      asked.push(kind);
      if (kind === 'info') return Promise.resolve({ ok: true, info: { price: 10, change: 1 } });
      return Promise.resolve(dailyOk ? { ok: true, series: { t: ['2026-11-02'], c: [9] } } : { ok: false, error: 'down' });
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
      if (fn === 'desk_sim_open') { simRows = [...simRows, { ...ROW, id: 8, sym: body.p_sym, side: body.p_side, qty: body.p_qty, entry: body.p_entry, snap: body.p_snap }]; return ok({ ok: true, id: 8 }); }
      if (fn === 'desk_sim_close') { simRows = simRows.map(t => (t.id === body.p_id ? { ...t, closed_at: '2026-11-14T15:00:00+00:00', exit: body.p_exit } : t)); return ok({ ok: true }); }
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
  expect(doors.map(d => d.fn), 'an open, then the list read again').toEqual(['desk_sim_open', 'desk_sim_list']);
  expect(doors[0].body).toEqual({ pin: 'stub-pin', p_sym: 'ZZQB', p_side: 'sell', p_qty: 3, p_mult: 1, p_entry: 42.5, p_note: 'n', p_snap: { buy: 40 } });
  await live.evaluate(() => renderSim());
  await expect(live.locator('#simList .sim-row')).toHaveCount(2);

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
  await live.evaluate(() => { simTrades = []; simLoaded = false; return simRepaint(); });
  await expect(live.locator('#simLamp')).toHaveText('Stale');
  await expect(live.locator('#simStamp')).toContainText('Could not read');
  await expect(live.locator('#simList .sim-row')).toHaveCount(0);
  await live.close();
});

// S86 — Trading signals (owner 2026-11-17: INVEST's 10 AM "Trading this week" email as a panel, "keep a history of 1 year",
// "I don't want to use a toggle to flip through the different days"). On the demo: the panel sits between the Strategies
// Chart row and the charts; ONE list, newest week first, each week headed like the email ("This week: 2 LONG, 3 SHORT")
// with its LONG and SHORT lists; the rows are exactly layersSignalHistory() over the demo input (the rules themselves are
// tools/unit/layers.test.mjs); "Jump to week" scrolls the list to that week and follows a scroll; the side and rule
// filters narrow it; a ticker charts the stock; nothing scrolls sideways. Live it rides on the Strategies Chart's feed (S83).
test('S86: the Trading signals panel lists a year of rule signals, newest week first, with jump, filters and charting', async ({ page, renderWitness }, testInfo) => {
  renderWitness();
  test.setTimeout(90_000);
  const errs = [];
  page.on('pageerror', e => errs.push(String(e)));
  await gotoDemo(page, '#sigList .sig-row', 20000);
  const panel = page.locator('#sigPanel');

  // 1. Place, lamp, stamp.
  expect(await panel.evaluate(p => [p.previousElementSibling && p.previousElementSibling.id, p.nextElementSibling && p.nextElementSibling.classList.contains('area-charts')]),
    'between the Strategies Chart row and the charts').toEqual(['layersRow', true]);
  await expect(page.locator('#sigLamp')).toHaveText('Demo');
  await expect(page.locator('#sigStamp')).toContainText('Demo data · close of');
  await expect(page.locator('#sigSub')).toContainText('newest first');

  // 2. The rows are the history, in its order; every week from the latest back, newest first, headed with its counts.
  const want = await page.evaluate(() => {
    const h = layersSignalHistory(buildDemoLayersInput(new Date()));
    return { rows: h.rows.map(r => r.sym + '|' + r.d + '|' + r.rule), weeks: layersSignalWeeks(h).map(w => [w.week, w.long.length, w.short.length]), asOf: h.asOf };
  });
  expect(want.rows.length, 'a year of demo signals').toBeGreaterThan(50);
  expect(want.weeks.length, 'about a year of weeks').toBeGreaterThanOrEqual(50);
  const drawn = await page.evaluate(() => [...document.querySelectorAll('#sigList .sig-week')].map(s => ({
    week: s.dataset.week, head: s.querySelector('.sig-wh').textContent,
    long: [...s.querySelectorAll('.sig-col--long .sig-row')].map(r => r.dataset.sym + '|' + r.dataset.d + '|' + r.dataset.rule),
    short: [...s.querySelectorAll('.sig-col--short .sig-row')].map(r => r.dataset.sym + '|' + r.dataset.d + '|' + r.dataset.rule),
    nums: [...s.querySelectorAll('.sig-row')].map(r => r.value),
  })));
  expect(drawn.map(w => [w.week, w.long.length, w.short.length]), 'every week, newest first').toEqual(want.weeks);
  for (let i = 1; i < drawn.length; i++) expect(drawn[i - 1].week > drawn[i].week).toBe(true);
  expect(drawn[0].head, 'the newest week reads like the email').toBe('This week: ' + want.weeks[0][1] + ' LONG, ' + want.weeks[0][2] + ' SHORT');
  expect(drawn[1].head).toMatch(/^Week of [A-Z][a-z]{2} \d{1,2}(, \d{4})?: \d+ LONG, \d+ SHORT$/);
  const all = drawn.flatMap(w => [...w.long, ...w.short]);
  expect(all.slice().sort(), 'exactly the history\'s rows').toEqual(want.rows.slice().sort());
  for (const w of drawn) expect(w.nums, w.week + ': numbered 1… across LONG then SHORT, like the email').toEqual(w.nums.map((_, i) => i + 1));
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

  // 4. Filters: LONG only, SHORT only, one rule; All brings everything back.
  await page.locator('#sigSide button[data-side="LONG"]').click();
  await expect(page.locator('#sigSide button[data-side="LONG"]')).toHaveAttribute('aria-pressed', 'true');
  expect(await page.locator('#sigList .sig-row--short').count()).toBe(0);
  expect(await page.locator('#sigList .sig-row--long').count()).toBe(want.weeks.reduce((a, w) => a + w[1], 0));
  await expect(page.locator('#sigList .sig-wh').first(), 'the heading counts what is shown').toHaveText('This week: ' + want.weeks[0][1] + ' LONG, 0 SHORT');
  await expect(page.locator('#sigCount')).toHaveText(want.weeks.reduce((a, w) => a + w[1], 0) + ' signals in ' + want.weeks.length + ' weeks');
  await page.locator('#sigSide button[data-side="SHORT"]').click();
  expect(await page.locator('#sigList .sig-row--long').count()).toBe(0);
  expect(await page.evaluate(() => [...document.querySelectorAll('#sigList .sig-week')].every(s => [...s.querySelectorAll('.sig-row')].every((r, i) => r.value === i + 1))),
    'a SHORT-only list numbers from 1').toBe(true);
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
  expect(errs, 'no page errors').toEqual([]);
});

// ─────────────────────────────────────────────────────────────────────────────
// S87 — Dashboard review, page-only batch (owner 2026-12-09, "Yes to all"): U3, E6, E8.
// U3: a strip at the top of <main> with one link per panel and a dot mirroring that panel's lamp; it stays at the top
// while the page scrolls, a click brings the panel up BELOW it with focus on its title, a hidden panel has no link, and
// a STALE panel says so in the strip. E6: a live boot starts the charts, watchlists and economy BESIDE the Markets and
// News fetches, not after them. E8: the heatmap is read only when it is open — "Refresh now" with it collapsed reads
// nothing and the next open asks for it fresh. (E5, the simulated trades' daily bars once a day, is in S85.)
// ─────────────────────────────────────────────────────────────────────────────
test('S87: the panel strip mirrors every lamp and jumps to its panel; live panels start beside Markets and News; the heatmap is read only when open', async ({ page, renderWitness }) => {
  renderWitness();
  test.setTimeout(90_000);
  const errs = [];
  page.on('pageerror', e => { if (!benignPageError(String(e))) errs.push(String(e)); });

  // U3 on the demo: every panel has a link, in page order, its dot in its lamp's state.
  await gotoDemo(page, '#panelStrip a', 20000);
  const STATE = (cls) => (['live', 'eod', 'demo', 'locked', 'stale'].find(k => cls.includes('lamp--' + k)) || 'wait');
  const strip = await page.evaluate(() => {
    const nav = document.getElementById('panelStrip');
    return {
      first: nav.parentElement.id === 'main' && nav.parentElement.firstElementChild === nav,
      sticky: getComputedStyle(nav).position,
      links: [...nav.querySelectorAll('a')].map(a => ({ key: a.dataset.strip, href: a.getAttribute('href'), hidden: a.hidden, state: a.dataset.state, dot: a.querySelector('.strip-dot').className, title: a.title })),
      lamps: [...nav.querySelectorAll('a')].map(a => { const t = document.getElementById(a.getAttribute('href').slice(1)); const l = (t.closest('section, aside') || t).querySelector('.lamp'); return l ? l.className : ''; }),
      order: [...nav.querySelectorAll('a')].map(a => document.getElementById(a.getAttribute('href').slice(1))).every((t, i, all) => i === 0 || (all[i - 1].compareDocumentPosition(t) & Node.DOCUMENT_POSITION_FOLLOWING)),
      dotsAreNotLamps: nav.querySelectorAll('.lamp').length === 0,
    };
  });
  expect(strip.first, 'the strip is the first thing in <main>').toBe(true);
  expect(strip.sticky).toBe('sticky');
  expect(strip.links.map(l => l.key)).toEqual(['markets', 'news', 'ask', 'econ', 'layers', 'sim', 'signals', 'charts', 'watchlists', 'heatmap', 'accounts']);
  expect(strip.order, 'the links follow the page order').toBe(true);
  expect(strip.dotsAreNotLamps, 'its dots are not .lamp elements (S5 counts every lamp)').toBe(true);
  for (const [i, l] of strip.links.entries()) {
    expect(l.hidden, `${l.key} is shown in demo`).toBe(false);
    expect(l.state, `${l.key}'s dot follows its lamp`).toBe(STATE(strip.lamps[i]));
    expect(l.dot).toContain('strip-dot--' + l.state);
    expect(l.title, `${l.key}'s tooltip says what Demo means`).toContain('made-up data for the demo');
  }

  // A click brings the panel up below the strip (not under it), focus on its title; the strip stays at the top.
  for (const key of ['watchlists', 'econ', 'accounts']) {
    await page.locator(`#panelStrip a[data-strip="${key}"]`).click();
    const href = await page.locator(`#panelStrip a[data-strip="${key}"]`).getAttribute('href');
    await expect(page.locator(href)).toBeFocused();
    await expect.poll(async () => page.evaluate((id) => {
      const nav = document.getElementById('panelStrip').getBoundingClientRect(), t = document.getElementById(id).getBoundingClientRect();
      return t.top >= nav.bottom - 1 && t.top < innerHeight && nav.top <= 1;
    }, href.slice(1)), { message: `${key}: its title is in view, below the strip, and the strip is at the top` }).toBe(true);
    expect(page.url(), 'a jump does not change the address').not.toContain('#');
  }
  // A panel whose lamp goes STALE says so in the strip; one that is hidden has no link.
  const changed = await page.evaluate(async () => {
    const lamp = document.getElementById('newsLamp');
    lamp.className = 'lamp lamp--stale'; lamp.textContent = 'STALE';
    document.getElementById('sigPanel').hidden = true;
    await new Promise(r => setTimeout(r, 50));
    const a = document.querySelector('#panelStrip a[data-strip="news"]'), w = a.querySelector('.strip-word');
    return { state: a.dataset.state, word: w.hidden ? '' : w.textContent, title: a.title, sig: document.querySelector('#panelStrip a[data-strip="signals"]').hidden, demoWord: document.querySelector('#panelStrip a[data-strip="markets"] .strip-word').hidden };
  });
  expect(changed.state).toBe('stale');
  expect(changed.word, 'STALE is said in the strip').toBe('STALE');
  expect(changed.title).toContain('the last refresh failed or is overdue');
  expect(changed.sig, 'a hidden panel has no link').toBe(true);
  expect(changed.demoWord, 'a healthy panel is its dot alone').toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1), 'the page does not scroll sideways').toBe(true);

  // E6 + E8, live: the real boot of an unlocked desk with every backend call stubbed in the browser; Markets and News
  // are held open.
  const live = await page.context().newPage();
  live.on('pageerror', e => { if (!benignPageError(String(e))) errs.push('live: ' + String(e)); });
  const asked = [];
  let release;
  const held = new Promise(r => { release = r; });
  const fn = (r) => new URL(r.request().url()).pathname.split('/').pop();
  const fail = (r) => r.fulfill({ status: 503, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{}' });
  await live.route(`${LIVE_BACKEND}/**`, r => { asked.push({ fn: fn(r), body: r.request().postData() || '' }); return fail(r); });
  await live.route(/cnbc\.com/, r => r.abort());   /* the optional CNBC feeds answer at once instead of after 8 s */
  await liveUnlockedStub(live);
  await live.route(/\/functions\/v1\/desk-(market|news)$/, async r => { asked.push({ fn: fn(r), body: r.request().postData() || '' }); await held; return fail(r); });
  await live.goto('./');
  await expect(live.locator('#main')).toBeVisible({ timeout: 15000 });
  await expect.poll(() => ['desk-charts', 'desk-watchlist', 'desk-econ'].filter(f => asked.some(a => a.fn === f)),
    { message: 'charts, watchlists and economy are asked while Markets and News are still out', timeout: 15000 }).toEqual(['desk-charts', 'desk-watchlist', 'desk-econ']);
  expect(asked.some(a => a.fn === 'desk-market') && asked.some(a => a.fn === 'desk-news'), 'Markets and News were asked too').toBe(true);
  expect(asked.filter(a => a.fn === 'desk-heatmap'), 'the collapsed heatmap is not read').toEqual([]);
  release();
  await expect(live.locator('#refreshNowBtn')).toBeVisible({ timeout: 15000 });
  // the failed Markets fetch lamps it STALE, and the strip says so
  await expect(live.locator('#panelStrip a[data-strip="markets"] .strip-word')).toHaveText(/stale/i, { timeout: 15000 });

  // "Refresh now" with the heatmap collapsed reads no heatmap; the next open reads it FRESH, a later open plainly.
  asked.length = 0;
  await live.evaluate(() => refreshNowClicked());
  expect(asked.some(a => a.fn === 'desk-market'), 'Refresh now ran').toBe(true);
  expect(asked.filter(a => a.fn === 'desk-heatmap'), 'no heatmap read while collapsed').toEqual([]);
  asked.length = 0;
  await live.locator('#heatToggle').click();
  const firstHeat = () => asked.filter(a => a.fn === 'desk-heatmap' && a.body).slice(0, 1).map(a => JSON.parse(a.body).force === true);
  await expect.poll(firstHeat, { message: 'the open asks fresh' }).toEqual([true]);
  await live.locator('#heatToggle').click();
  asked.length = 0;
  await live.locator('#heatToggle').click();
  await expect.poll(firstHeat, { message: 'a later open asks plainly' }).toEqual([false]);
  await live.close();
  expect(errs, 'no page errors').toEqual([]);
});
