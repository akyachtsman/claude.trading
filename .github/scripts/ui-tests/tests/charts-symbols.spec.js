// Scenarios for the Charts rail's SYMBOL column: 100 slots edited in place, drag, type-in, delete (the table of all scenarios: docs/testing/scenarios.md).
// Shared fixtures and helpers: lib/desk.js. Scenario numbers never change, whichever file holds them.

import { test, expect, gotoDemo, storedSyms } from './lib/desk.js';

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
