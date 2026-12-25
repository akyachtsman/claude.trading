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
import { fitProblems, FIT_INCOMPLETE } from './lib/fit.js';
import { test, expect, AUTH_CREDENTIAL, NO_CREDENTIAL, FEED_ORIGIN, FEED_CORS, optionalFeedUrl, optionalFeedInText, BENIGN_CONSOLE, benignCors, benignPageError, blockRosterWrites } from './lib/desk.js';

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
