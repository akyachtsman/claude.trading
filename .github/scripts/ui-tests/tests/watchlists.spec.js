// Scenarios for the Watchlists panel and the symbol detail window (the table of all scenarios: docs/testing/scenarios.md).
// Shared fixtures and helpers: lib/desk.js. Scenario numbers never change, whichever file holds them.

import { test, expect, benignPageError, blockRosterWrites, gotoDemo, installFakeRoster, rosterWrites } from './lib/desk.js';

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
    /* the four steps sent together, as tile.dblclick() waits for an answer to each. It did not make WebKit's runs quicker: the retry still does the work there */
    await tile.hover();
    const m = page.mouse;
    await Promise.all([m.down(), m.up(), m.down({ clickCount: 2 }), m.up({ clickCount: 2 })]);
    await expect(page.locator('#wlRmBackdrop'), msg).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 15000, intervals: [250, 500, 1000] });
}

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
  // Safari selects text under a pressed mouse as it travels, `user-select: none` on the tile or not: one drag used to leave a
  // selection lying over the tiles, which is what the step "a press inside a text selection" below then tripped on.
  expect(await page.evaluate(() => document.getSelection().type), 'a tile drag selects no text on the way').not.toBe('Range');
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

  // ── a press inside a text selection still lifts the tile ────────────────
  // With text selected over the tiles (Select All does it; before the fix so did Safari's own selecting during a tile drag),
  // a press on a tile is also the start of the BROWSER's drag of that text. Chrome then cancels the pointer, so the tile
  // never lifts; Safari sends no cancel and no further moves, so the tile's drag stayed on at its first step with nothing
  // reaching it: S26 [tablet] missed its in-band marker in 6 of 12 runs on 2026-12-25 for exactly that (the selection came
  // from the two drags above; Safari starts a selection drag once the first move comes 150 ms or more after the press, which
  // a loaded runner sometimes did and sometimes did not). The rest below is that wait made certain.
  // The seam between the first two bands is put back at mid-screen and the panel left to settle first, as before the first drag:
  // that drag's roster read-back can repaint the panel this late on a loaded runner, and a point read mid-repaint finds no tile.
  await page.evaluate(() => {
    const r = document.querySelectorAll('.mkt-group-tiles[data-band]')[1].getBoundingClientRect();
    window.scrollBy(0, r.top - window.innerHeight / 2);
  });
  await settleLayout();
  const held = await findPts();
  expect(held, 'a tile and a different band are still on screen for the press inside a selection' + (held ? '' : ': ' + await page.evaluate(() => JSON.stringify({
    view: [window.innerWidth, window.innerHeight, Math.round(window.scrollY)],
    bands: [...document.querySelectorAll('.mkt-group-tiles[data-band]')].map((z) => { const b = z.getBoundingClientRect(); return [Math.round(b.top), Math.round(b.bottom), z.querySelectorAll('.wl-tile').length]; }),
    over: [...document.querySelectorAll('.wl-tile')].slice(0, 3).map((t) => { const b = t.getBoundingClientRect(); const h = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); return h ? h.tagName + '.' + String(h.className).split(' ')[0] + (h.id ? '#' + h.id : '') : null; }),
    open: [...document.querySelectorAll('.modal-backdrop:not([hidden]), dialog[open]')].map((m) => m.id),
  })))).not.toBeNull();
  expect(await page.evaluate(() => {
    const r = document.createRange();
    r.selectNodeContents(document.querySelector('.area-watchlist'));
    const s = document.getSelection(); s.removeAllRanges(); s.addRange(r);
    return s.type;
  }), 'the panel\'s text is selected, tiles included').toBe('Range');
  await page.mouse.move(held.from.x, held.from.y);
  await page.mouse.down();
  await page.waitForTimeout(400);
  await page.mouse.move(held.from.x + 40, held.from.y + 20, { steps: 5 });
  await page.mouse.move(held.to.x, held.to.y, { steps: 8 });
  expect(await page.locator('.wl-ghost').count(), 'the tile lifts: the browser\'s drag of the selected text did not take the press').toBe(1);
  // within a pixel: the point is read off the page in fractions of a pixel, and Safari hands the page whole ones, rounded down
  expect(await page.evaluate((to) => Math.abs(wlDrag.x - to.x) <= 1 && Math.abs(wlDrag.y - to.y) <= 1 ? 'there' : 'page has ' + wlDrag.x + ',' + wlDrag.y + ', sent ' + to.x + ',' + to.y, held.to),
    'the moves keep reaching the tile\'s drag, to where the pointer was sent').toBe('there');
  expect(await page.locator('.mkt-group-tiles.wl-drop-over').count(), 'the target band lights up under it').toBe(1);
  await page.keyboard.press('Escape');
  expect(await page.locator('.wl-ghost').count(), 'Escape cancels it like any other drag').toBe(0);
  await page.mouse.up();
  await page.waitForTimeout(400);
  expect(await rosterWrites(page), 'the cancelled drag writes nothing').toBe(writesAtEscape);
  await page.evaluate(() => document.getSelection().removeAllRanges());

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
  // A log of what the BROWSER hands the page during this drag, for a miss's report (see `dragSeen` below). The first
  // report with the page's own state (PR #426's CI run, tablet) showed the drag ON, its tile still in place, and the
  // pointer the page last saw at the FIRST step after the press: about twenty later moves never reached the page's
  // `pointermove` listener. Which events did arrive says why: mouse moves with no pointer moves (the browser
  // cancelled the pointer), a `dragstart` (a native drag took the gesture), a lost capture, or nothing at all.
  // Capture phase on `window`, passive, a run of one type (or of two alternating) kept as its count and last position.
  await page.evaluate(() => {
    if (window.__s26ev) return;
    const log = window.__s26ev = [];
    const sel = () => { const s = document.getSelection(); return s ? s.type + ':' + String(s).length : 'none'; };
    const where = (e) => (e.clientX == null ? '' : '@' + Math.round(e.clientX) + ',' + Math.round(e.clientY));
    const who = (e) => { const t = e.target; return !t || !t.tagName ? '' : '>' + t.tagName.toLowerCase() + (t.isConnected === false ? '(detached)' : ''); };
    for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'gotpointercapture', 'lostpointercapture',
      'mousedown', 'mousemove', 'mouseup', 'dragstart', 'dragend', 'selectstart', 'touchstart', 'touchcancel', 'contextmenu', 'blur']) {
      window.addEventListener(type, (e) => {
        // a move is counted on its type's entry when that is one of the last two (pointer and mouse moves alternate)
        const last = log.slice(-2).reverse().find(x => x.type === type);
        const extra = type === 'mousedown' || type === 'dragstart' ? ' sel ' + sel() : '';
        if (last) { last.n++; last.at = where(e) + who(e); return; }
        log.push({ type, n: 1, at: where(e) + who(e) + extra });
        if (log.length > 60) log.shift();
      }, { capture: true, passive: true });
    }
  });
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
  // What the PAGE holds for this drag, for a miss's report. Tablet has needed its retry here several times with the
  // marker one tile to the left for the whole 8 s (2026-12-25: three of about ten CI runs), and "marker" and "pointer"
  // alone do not say why: the pointer the page last saw, the slot it works out from it, which tile it holds as the
  // dragged one, where the first four tiles are, the visual viewport (a zoomed or offset one would put the
  // pointer the page sees somewhere else than the one sent), whether the document holds focus, and the last
  // sixteen entries of the event log above.
  const dragSeen = (title) => page.evaluate((title) => {
    const zone = [...document.querySelectorAll('.mkt-group-tiles[data-band]')].find(z => z.dataset.title === title);
    const tiles = zone ? [...zone.querySelectorAll('.wl-tile')] : [];
    const vv = window.visualViewport;
    return {
      on: wlDrag.on, x: Math.round(wlDrag.x), y: Math.round(wlDrag.y),
      slot: zone ? wlDropIndex(zone, wlDrag.x, wlDrag.y) : null, dragged: tiles.indexOf(wlDrag.tile),
      tiles: tiles.slice(0, 4).map(t => { const r = t.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width)]; }),
      view: [window.innerWidth, document.documentElement.scrollWidth, Math.round(window.scrollX)],
      visual: vv ? [Math.round(vv.scale * 100) / 100, Math.round(vv.offsetLeft), Math.round(vv.pageLeft)] : null,
      focus: document.hasFocus(),
      events: (window.__s26ev || []).slice(-16).map(e => e.type + (e.n > 1 ? 'x' + e.n : '') + e.at).join(' | '),
    };
  }, title);
  let nudge = 0;
  await expect.poll(async () => {
    const to = (await liveAim(2, aim.title, 0.75)) || aim.to;
    await page.mouse.move(to.x + (nudge++ % 2), to.y);
    const v = await markerVs(3, aim.title);
    return markerOk(v) ? 'ok'
      : 'marker ' + JSON.stringify(v) + ' pointer ' + JSON.stringify(to) + ' page ' + JSON.stringify(await dragSeen(aim.title));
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
  await expect(page.locator('#wlStrip .wl-band-err')).toContainText('at most 50 lists');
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
  await expect(page.locator('#wlStrip .wl-band-err')).toContainText('1,001 symbols');
  await expect(page.locator('#wlStrip .wl-band-err')).toContainText('first 1,000');
  await expect(page.locator('#wlStrip .wl-band-err')).toContainText('remove 1 before splitting');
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
