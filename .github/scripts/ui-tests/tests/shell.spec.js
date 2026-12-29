// Scenarios for the page shell: demo lamps, the PIN lock, dialogs, the panel strip (the table of all scenarios: docs/testing/scenarios.md).
// Shared fixtures and helpers: lib/desk.js. Scenario numbers never change, whichever file holds them.

import { test, expect, LIVE_BACKEND, AUTH_CREDENTIAL, NO_CREDENTIAL, benignPageError, blockRosterWrites, gotoDemo, liveUnlockedStub, fitChecked, liveBackendConfigured, installFakeRoster } from './lib/desk.js';

// The live desk is locked as a whole (owner 2026-11-15): the lock screen's field, then the reload an unlock does.
async function unlockLiveDesk(page, credential) {
  await page.goto('./');
  await page.locator('#deskUnlockInput').fill(String(credential));
  await Promise.all([page.waitForNavigation(), page.locator('#deskUnlockSubmit').click()]);
  await expect(page.locator('#main')).toBeVisible({ timeout: 15000 });
}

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

// S94 — The browser tab's icon (owner, 2026-12-28: "Everyone has an icon. Why don't we have an icon for this tab?").
// The tab itself is outside the page, so each icon the page names is loaded and painted at the size it is shown at:
// 16px on a tab, 60px on a phone's home screen.
test('S94: the page names a browser tab icon, and every icon it names loads and shows a green and a red arrow on black', async ({ page, renderWitness }) => {
  renderWitness();
  await page.goto('./?demo=1');
  const icons = await page.evaluate(() => Promise.all([...document.querySelectorAll('link[rel="icon"], link[rel="apple-touch-icon"]')].map(async (l) => {
    const img = new Image();
    img.src = l.href;
    const ok = await img.decode().then(() => true, () => false);
    const c = document.createElement('canvas');
    const px = c.width = c.height = l.rel === 'icon' ? 16 : 60;
    const g = c.getContext('2d');
    if (ok) g.drawImage(img, 0, 0, px, px);
    const d = g.getImageData(0, 0, px, px).data;
    let green = 0, red = 0, black = 0;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 200) continue;
      if (d[i + 1] > 120 && d[i] < 100) green++;
      else if (d[i] > 150 && d[i + 1] < 100) red++;
      else if (d[i] < 40 && d[i + 1] < 40 && d[i + 2] < 40) black++;
    }
    return { rel: l.rel, href: l.getAttribute('href'), ok, green: green / (px * px), red: red / (px * px), black: black / (px * px) };
  })));
  expect(icons.map(i => i.rel).sort(), 'two tab icons (sharp and fallback) and the home-screen one').toEqual(['apple-touch-icon', 'icon', 'icon']);
  for (const i of icons) {
    expect(i.ok, `${i.href} loads as a picture`).toBe(true);
    expect(i.green, `${i.href} shows its green arrow`).toBeGreaterThan(0.1);
    expect(i.red, `${i.href} shows its red arrow`).toBeGreaterThan(0.08);
    expect(i.black, `${i.href} sits on the charts' black`).toBeGreaterThan(0.4);
  }
});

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

// ─────────────────────────────────────────────────────────────────────────────
// S48 — every dialog on the desk honours ONE contract: focus moves in, Tab and
// Shift+Tab stay in, Escape closes, and focus goes back to the opener.
//
// All nine dialogs open through the shared openModal()/closeModal(). aria-modal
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
  await contract('economy chart', {
    opener: () => document.querySelector('.econ-row[data-id="ust10y"] .econ-open'),
    open: () => page.locator('.econ-row[data-id="ust10y"] .econ-open').click(),
    backdrop: '#econBigBackdrop', panel: '#econBigPanel',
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
// S81 — the owner changes the desk PIN to a passphrase (owner 2026-11-11, PIN hardening fix 2; desk_027).
// The SERVER decides (tools/pin-change-verify.sql proves that side); this proves the page: the control exists only
// while unlocked, it refuses what it can see is wrong WITHOUT spending a request (a typo in the new passphrase must
// not cost one of the lockout's ten misses), it says the server's reason, and on success THIS tab keeps the new one
// in sessionStorage and nothing anywhere else. Through the REAL boot against a stubbed backend.
// ─────────────────────────────────────────────────────────────────────────────
test('S81: the owner changes the desk PIN to a passphrase — only while unlocked, checked before it is sent, kept for this tab only', async ({ page, renderWitness }) => {
  renderWitness();
  // 22 s on the iPhone project beside another WebKit file: the 30s default left a quarter to spare.
  test.setTimeout(60_000);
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
  expect(strip.links.map(l => l.key)).toEqual(['markets', 'news', 'ask', 'econ', 'gauges', 'layers', 'sim', 'signals', 'charts', 'watchlists', 'heatmap', 'accounts']);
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

// ─────────────────────────────────────────────────────────────────────────────
// S91 — the desk lamp before the open (LOCAL: the live canary S14 went red on
// 2026-12-28 08:44Z on a healthy feed). desk-market's as-of is the newest core
// tile's date and the VIX prints from 3:15 ET, so before the open the feed can
// carry TODAY's date over the last session's closing quotes. The lamp measured
// those against a close still hours ahead and said STALE. Through the real boot
// of an unlocked desk, every door stubbed in the browser, at that instant.
// ─────────────────────────────────────────────────────────────────────────────
test('S91: before the open, a feed that already carries today\'s date reads EOD on the desk lamp, never STALE', async ({ page, renderWitness }) => {
  renderWitness();
  const errs = [];
  page.on('pageerror', e => { if (!benignPageError(String(e))) errs.push(String(e)); });
  await page.clock.install({ time: new Date('2026-12-28T08:45:00Z') });   // Monday 03:45 in New York; Dec 25 a holiday, Dec 24 an early close
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
  const tile = (name, last, asOf, quoteTs) => ({ name, last, chg: 0.1, spark: [1, 2, 3], asOf, quoteTs });
  const close = Date.UTC(2026, 11, 24, 18, 0, 0) / 1000, vix = Date.UTC(2026, 11, 28, 8, 32, 46) / 1000;
  const feed = { quoteAt: '2026-12-24T18:00:00.000Z' };
  await page.route(`${LIVE_BACKEND}/**`, r => r.fulfill({ status: 503, contentType: 'application/json', headers: cors, body: '{}' }));
  await page.route(/cnbc\.com/, r => r.abort());
  await liveUnlockedStub(page);
  await page.route(/\/functions\/v1\/desk-market$/, r => r.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify({
    ok: true, asOf: '2026-12-28', quoteAt: feed.quoteAt, extAt: null, generatedAt: '2026-12-28T08:45:00.000Z',
    tiles: [tile('S&P 500', '6,000.00', '2026-12-24', close + 60), tile('Nasdaq Composite', '20,000.00', '2026-12-24', close + 90), tile('Dow Jones', '45,000.00', '2026-12-24', close + 30),
      tile('IWM (R2K proxy)', '220.00', '2026-12-24', close), tile('VIX', '15.00', '2026-12-28', vix)] }) }));
  await page.goto('./');
  await expect(page.locator('#main')).toBeVisible({ timeout: 15000 });
  const lamp = page.locator('#mastheadState .lamp').first();
  await expect(lamp, 'the last close is on screen and the feed answers: EOD').toHaveText('EOD', { timeout: 15000 });
  // the Markets panel reads the same stamp: its lamp agrees, and the stamp names the close it is (10:00 Pacific, Dec 24)
  await expect(page.locator('#mktStamp'), 'the stamp names the close it is').toHaveText('Last updated 10:00, Dec 24, at close');
  // a quote from BEFORE that close is still not the close: the canary's STALE keeps its teeth
  feed.quoteAt = '2026-12-24T17:30:00.000Z';
  await page.locator('#refreshNowBtn').click();
  await expect(lamp, 'a mid-session price under a shut market').toHaveText('STALE', { timeout: 15000 });
  await expect(page.locator('#mktStamp')).toContainText('refresh overdue');
  expect(errs, 'no page errors').toEqual([]);
});

// ─────────────────────────────────────────────────────────────────────────────
// S97 — What the page tells the public feeds, and what it does when its PIN is refused (review of 2026-12-29). desk-news
// used to read the owner's accounts and mark their stocks on a reply anyone could ask for; now the unlocked page sends its
// own tickers, and only once the accounts are in. desk-layers and desk-options name watchlist stocks, so both get the
// tab's PIN. A door that refuses that PIN (changed in another tab) locks this one at once: its polls would otherwise spend
// a counted miss each and lock the desk for an hour.
// ─────────────────────────────────────────────────────────────────────────────
test('S97: the news is asked for with the tickers held, the sweeps with the PIN, and a refused PIN locks the tab instead of being sent again', async ({ page, renderWitness }) => {
  renderWitness();
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
  const json = (body, status = 200) => ({ status, contentType: 'application/json', headers: cors, body: JSON.stringify(body) });
  const sent = { news: [], layers: [], options: [], watch: [] };
  let refuse = false;
  await page.route(`${LIVE_BACKEND}/**`, r => r.fulfill(json({}, 503)));
  await page.route(/cnbc\.com/, r => r.abort());
  /* liveUnlockedStub seeds the PIN on EVERY load; here the reload after the lock has to find the tab as the lock left it */
  await page.addInitScript(() => { if (sessionStorage.getItem('s97')) return; sessionStorage.setItem('s97', '1'); sessionStorage.setItem('desk_pin', 'stub-pin'); sessionStorage.setItem('desk_pin_at', String(Date.now())); });
  await page.route(`${LIVE_BACKEND}/rest/v1/rpc/desk_login`, r => r.fulfill(json({ ok: true })));
  const pos = [['ZZA', 5, 100], ['ZZZ B', 1, 900], ['ZZOPT 270115C00100000', 1, 5000], ['ZZOUT', 0, 800]].map(([sym, qty, mkt]) => ({ sym, qty, mkt, dayPct: 1, unrl: 1 }));
  await page.route(`${LIVE_BACKEND}/rest/v1/rpc/desk_get_dashboard`, r => r.fulfill(json({ ok: true,
    accounts: [{ account_key: 1, label: 'A', nav: 1000, day_pnl: 1, total_unrl: 1, cash: 1, as_of: '2026-12-28', positions: pos }], equity: [{ as_of: '2026-12-28', account_key: 1, nav: 1000 }] })));
  await page.route(`${LIVE_BACKEND}/functions/v1/desk-news`, r => {
    const b = r.request().postDataJSON() || {};
    if (!b.action) sent.news.push(b.tickers || null);
    const h = b.tickers ? 'Marked for ' + b.tickers.join(' ') : 'The general wire';
    return r.fulfill(json({ ok: true, topic: '', query: '', asOf: '2026-12-29', generatedAt: new Date().toISOString(), items: [{ t: '10:00', ts: new Date().toISOString(), src: 'Wire', h, url: null, chips: (b.tickers || []).map(s => [s, 1]) }] }));
  });
  for (const [fn, key] of [['desk-layers', 'layers'], ['desk-options', 'options']]) {
    await page.route(`${LIVE_BACKEND}/functions/v1/${fn}`, r => { sent[key].push((r.request().postDataJSON() || {}).pin); return r.fulfill(json({ ok: true, ready: false, target: '', done: 0, total: 0 })); });
  }
  await page.route(`${LIVE_BACKEND}/functions/v1/desk-watchlist`, r => {
    sent.watch.push((r.request().postDataJSON() || {}).pin);
    return r.fulfill(refuse ? json({ ok: false, error: 'PIN not recognized.' }, 401) : json({ ok: true, source: 'config', missing: ['ZZQ'], generatedAt: new Date().toISOString(), asOf: new Date().toISOString(), range: '1d', lists: [{ title: 'One', symbols: ['ZZA', 'ZZQ'], rows: [] }] }));
  });
  await page.goto('./');
  await expect(page.getByText('Marked for ZZZ.B ZZA').first(), 'the stocks held, largest first, a share class in one spelling; no option, no closed position').toBeVisible({ timeout: 15000 });
  expect(sent.news.at(-1)).toEqual(['ZZZ.B', 'ZZA']);
  await expect.poll(() => sent.layers[0]).toBe('stub-pin');
  await expect(page.locator('#wlMissing'), 'the built-in lists are named as such').toContainText('Your saved lists could not be read');
  expect(await page.evaluate(() => buildAskContext().watchlist[0].unresolved), 'and the assistant is told which ticker had no price').toEqual(['ZZQ']);
  // the PIN is changed elsewhere: the next poll is refused, once
  refuse = true;
  const n = sent.watch.length;
  await Promise.all([page.waitForNavigation(), page.evaluate(() => { loadWatchlist(); })]).catch(() => {});
  await expect(page.locator('#deskLockScreen')).toBeVisible({ timeout: 15000 });
  await expect(page.locator('#deskLockMsg')).toContainText('no longer right');
  expect(sent.watch.length, 'the refused PIN went out once').toBe(n + 1);
});

// S98 — The review's smaller page faults, each on the page's own functions with a made-up feed (2026-12-29).
test('S98: a hand-loaded chart follows the day, a 5-minute move is never the day\'s change, and the round-the-clock maps are lamped by their age', async ({ page, renderWitness }) => {
  renderWitness();
  await gotoDemo(page, '#wbChart', 15000, 500);
  const got = await page.evaluate(async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const real = window.fetch, asked = [];
    const some = Object.values(wbState.data.symbols)[0];
    const series = last => ({ ...some, x: some.c.map(() => 0), c: [...some.c.slice(0, -1), last] });
    let last = 101, live = true;
    window.fetch = (url, init) => {
      const b = init && init.body ? JSON.parse(init.body) : {};
      if (!String(url).includes('/quote-proxy')) return Promise.resolve(new Response('{"ok":false}', { status: 503 }));
      asked.push(b.symbol + ' ' + b.kind);
      return Promise.resolve(new Response(JSON.stringify(b.kind === 'daily' && live ? { ok: true, series: series(last) } : { ok: false, error: 'x' }), { status: 200 }));
    };
    DESK.mode = 'live';
    const out = {};
    const daily = () => asked.filter(a => a === 'ZZHAND daily').length;
    const close = () => wbState.data.symbols.ZZHAND.c.at(-1);
    await wbLoadSymbol('ZZHAND', true);
    out.loaded = [daily(), close()];
    last = 109;
    renderCharts(wbState.data, wbState.lamp); await wait(50);
    out.soon = [daily(), close()];
    wbDailyAt.set('ZZHAND', Date.now() - 6 * 60000);
    renderCharts(wbState.data, wbState.lamp); await wait(50);
    out.later = [daily(), close()];
    live = false; wbDailyAt.set('ZZHAND', 0);
    renderCharts(wbState.data, wbState.lamp); await wait(50); renderCharts(wbState.data, wbState.lamp); await wait(50);
    out.failed = [daily(), close()];
    /* the symbol window, its price lookup down */
    const bars = { c: [95, 96, 99.9, 100] }, quote = () => document.getElementById('wlDetailQuote').textContent;
    renderWlDetailQuote(null, bars, true); out.oneDay = quote();
    renderWlDetailQuote(null, bars, false); out.daily = quote();
    /* the crypto map */
    if (!heatBase) heatBase = { hm: buildDemoHeatmap(), lamp: { cls: 'lamp--demo', text: 'Demo' } };
    const at = ago => { heatExtra = { asOf: '2026-12-29', generatedAt: new Date(Date.now() - ago).toISOString(), cuts: { crypto: { sectors: heatBase.hm.sectors } } }; mapView.key = 'crypto'; applyMapView();
      return [document.getElementById('heatLamp').textContent, /refresh overdue/.test(document.getElementById('heatStamp').textContent)]; };
    out.mapNew = at(30000); out.mapOld = at(3 * 86400000);
    /* the 3-month VIX: a failure is asked again, never in a loop */
    const fed = { asOf: '2026-12-29', market: {} }; ggInput = [fed, 50, fed]; ggVix3mFor = ''; ggVix3m = null;
    const vix = () => asked.filter(a => a === '^VIX3M daily').length;
    ggLoadEvents(fed, 50); await wait(50); ggLoadEvents(fed, 50); await wait(50);
    out.vix = [vix(), !!ggVix3mTry.timer, ggVix3mFor];
    clearTimeout(ggVix3mTry.timer); ggVix3mTry.timer = 0; ggLoadEvents(fed, 50); await wait(50);
    out.vixAgain = vix();
    clearTimeout(ggVix3mTry.timer);
    window.fetch = real; DESK.mode = 'demo';
    return out;
  });
  expect(got.loaded).toEqual([1, 101]);
  expect(got.soon, 'not asked again within five minutes').toEqual([1, 101]);
  expect(got.later, 'then the unfinished day moves on').toEqual([2, 109]);
  expect(got.failed, 'a failure is not asked again on every render, and the bars stay').toEqual([3, 109]);
  expect(got.oneDay, 'the price alone').toBe('100.00');
  expect(got.daily).toContain('+0.10 (+0.10%)');
  expect(got.mapNew).toEqual(['LIVE', false]);
  expect(got.mapOld).toEqual(['STALE', true]);
  expect(got.vix).toEqual([1, true, '']);
  expect(got.vixAgain).toBe(2);
});
