'use strict';
/* scripts/panels/charts-rail.js — Stochastic charts: the symbol rail (POSITIONS, SYMBOL, ROSTER columns).
   One of the page's scripts: index.html loads them in order and they share one scope. */

/* ── the symbol rail: two columns (owner request 2026-08-17) ─────────────────
   It was one flat list that mixed the fixed 25-name charts roster with every
   ad-hoc ticker the owner had typed, so there was no way to see "the names I
   pulled up myself" apart from "the roster somebody configured".

   SYMBOL (left) is 100 permanent slots the owner types into directly, edited in
   place and persisted per browser (owner ruling 2026-08-26 — it was a stack the
   Load box pushed into until then). ROSTER (right) is headed by a picker
   listing the owner's watchlists plus the charts roster, so a whole list can be
   clicked down one name at a time — which is the workflow this rail exists for
   and previously required reading a ticker off the Watchlists panel and
   retyping it. */

/* THE TICKER TIER (owner 2026-10-12, when the rail grew a third column and every column went from 68–78px to 54): the ticker still NEVER abbreviates, and the
   way it is kept is the watchlist tiles' device — the TYPE steps down by length instead of the box growing. Up to eight characters keep the 10px row font
   (8 × 6.02 = 48.2px of the 52px a 54px column leaves); nine and ten, which only an index or a crypto pair reaches, drop to 8px (10 × 4.82 = 48.2px, the same
   width). S40 budgets against the validator's ten characters off the font the live element computes. */
const WB_SYM_LONG = 9;
const wbSymTier = (sym) => (String(sym || '').length >= WB_SYM_LONG ? ' is-long' : '');

/* NO day-% on a rail row (owner request 2026-08-25). The rail is a navigation
   list — its job is "which ticker am I looking at", and the width it was
   spending on a percentage now goes to the Pro panes instead.
   This also RETIRES a whole class of fault rather than fixing it again. The row
   sat directly under the charts header, which prints the same symbol's move, so
   the two were permanently comparable and twice reported as contradicting each
   other: first two different VINTAGES (PR #277), then two different
   MEASUREMENTS — the header renders changePct while the rail preferred extPct,
   so every symbol with an after-hours print disagreed by exactly that move.
   One number cannot contradict itself. wbRailPct, the preMarketOpen gate it
   needed, its hoisted NY_PARTS formatter and scenario S44 all went with it. */
function wbRailBtn(sym) {
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'wb-side-btn';
  b.setAttribute('aria-current', String(sym === wbState.sym));
  b.dataset.load = sym; wbMarkPending(b);
  b.appendChild(el('span', 'wb-side-sym' + wbSymTier(sym), sym));
  /* A roster name the charts sweep never fetched loads on demand through the
     same path the Load box uses. It writes nothing into the SYMBOL column —
     that column is edited by hand and only by hand. */
  b.addEventListener('click', () => {
    /* Any OTHER navigation breaks a pending slot pair. Without this, clicking
       slot A, then a roster name, then slot A again within the window reads the
       last click as the second half of a double-click: it opens A's editor and
       does NOT chart A, leaving the pane on the roster symbol instead of the
       newest thing the owner asked for (Codex P2). */
    wbSlotClick = { i: -1, at: 0 };
    wbLoadSymbol(sym);
  });
  return b;
}

/* ── the POSITIONS column (owner 2026-10-12: "add one more column, the leftmost column … my current positions, whether options or stocks") ────────────────
   A READ-ONLY list of what the accounts hold, to chart in one click. It is built from `DESK.data.accounts` — the PIN-gated payload — and ONLY while the desk
   is unlocked (or in demo): a locked desk draws a note, never a ticker, because held names are private (the same rule that keeps balances out of the assistant's
   context). It is never written anywhere — not to `wb_sticky_v1`, not to the SYMBOL column — and it carries NO money and no day-%, the rail's rule.
   An OPTION is listed as its underlying with the contract under it (`12/18 195C`) and charts the UNDERLYING: a contract has too few bars for the stochastic the
   panes read, and the stock is what the owner trades the doctrine on. A stock and its option are two rows; the same holding in two accounts is one. */
const WB_OCC_RE = /^([A-Z][A-Z.-]{0,5})\s*(\d{2})(\d{2})(\d{2})([CP])(\d{8})$/;
function wbParsePosition(raw) {
  const s = String(raw == null ? '' : raw).trim().toUpperCase();
  const m = WB_OCC_RE.exec(s);
  const mo = m ? +m[3] : 0, dy = m ? +m[4] : 0;
  /* a contract whose date cannot exist is not read as one: it stays a plain (unchartable) name rather than a repaired guess */
  if (m && mo >= 1 && mo <= 12 && dy >= 1 && dy <= 31) {
    const strike = String(+(Number(m[6]) / 1000).toFixed(3));   /* 195, 5.5, 12.25 */
    return {
      key: m[1] + m[2] + m[3] + m[4] + m[5] + m[6],
      chart: m[1], label: m[1], opt: true,
      sub: mo + '/' + dy + ' ' + strike + m[5],
      tip: m[1] + ' ' + MONTHS[mo - 1] + ' ' + dy + ' 20' + m[2] + ' ' + strike + (m[5] === 'C' ? ' Call' : ' Put') + ' (option)',
    };
  }
  return { key: s, chart: s, label: s, opt: false, sub: '', tip: s };
}
/* Set by renderLockedPanels: the lock gate is on screen. Distinct from "not authed yet" — a remembered PIN is being validated at boot and that is a moment
   for an empty column, not a note telling the owner to unlock a desk that is about to unlock itself. */
let wbPosLocked = false;
function wbPositionsState() {
  if (DESK.mode !== 'demo' && !DESK.authed) return { list: [], note: wbPosLocked ? 'Unlock the desk to list your positions.' : '' };
  const accts = (DESK.data && DESK.data.accounts) || [];
  if (!accts.length) return { list: [], note: 'Positions not loaded.' };
  const seen = new Map();
  for (const a of accts) for (const p of (a.positions || [])) {
    if (Number(p.qty) === 0) continue;                       /* closed out */
    const d = wbParsePosition(p.sym);
    if (d.key && !seen.has(d.key)) seen.set(d.key, d);
  }
  const list = [...seen.values()].sort((a, b) =>
    (a.chart < b.chart ? -1 : a.chart > b.chart ? 1 : 0) || (a.opt - b.opt) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  return { list, note: list.length ? '' : 'No open positions.' };
}
function wbPosBtn(d) {
  const chartable = WL_SYM_RE.test(d.chart);
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'wb-side-btn wb-pos-btn' + (d.opt ? ' is-opt' : '');
  b.setAttribute('aria-current', String(chartable && d.chart === wbState.sym));
  b.appendChild(el('span', 'wb-side-sym' + wbSymTier(d.label), d.label));
  if (d.sub) b.appendChild(el('span', 'wb-pos-sub' + (d.sub.length > 10 ? ' is-long' : ''), d.sub));
  b.title = chartable ? d.tip + ' — click to chart ' + d.chart : d.tip + ' — no chart for this instrument';
  b.setAttribute('aria-label', d.opt ? d.tip + ' — chart ' + d.chart : d.label);
  if (!chartable) { b.disabled = true; return b; }
  b.dataset.load = d.chart; wbMarkPending(b);
  b.dataset.pkey = d.key;                 /* a stable name for the focus restore in renderWbSidebar */
  b.addEventListener('click', () => {
    wbSlotClick = { i: -1, at: 0 };       /* any other navigation breaks a pending slot pair — see wbRailBtn */
    const had = !!wbState.data.symbols[d.chart];
    /* A holding is charted, never remembered — see wbLoadSymbol. And a holding the charts feed did not carry is fetched into `wbState.data.symbols`, which the
       ROSTER column lists and a poll deliberately keeps: it is noted here so Lock can take it back out (Codex P1, PR #325). */
    Promise.resolve(wbLoadSymbol(d.chart, true)).then((ok) => {
      /* `had` was read BEFORE the lookup; a feed poll can have delivered the symbol while it was out, so feed ownership is rechecked NOW (Codex P2, PR #325) */
      if (ok !== true || had || wbFeedRoster.has(d.chart) || !wbState.data.symbols[d.chart]) return;
      wbPosLoaded.add(d.chart);
      if (DESK.mode !== 'demo' && !DESK.authed) wbPurgePositionLoads();   /* Lock landed while the lookup was in flight */
    });
  });
  return b;
}
/* Symbols that exist in `wbState.data.symbols` ONLY because a click in the POSITIONS column fetched them (the charts feed does not carry them). Lock takes them
   back out — series, quote cache, the roster column that lists every key — and, if one is the symbol on screen, restores a public selection, so no held ticker
   outlives the unlock on the rail or in the panes. A symbol the owner later picks by any remembered route leaves the set (`wbPick`). */
const wbPosLoaded = new Set();
function wbPurgePositionLoads() {
  if (!wbPosLoaded.size) return;
  const gone = [...wbPosLoaded];
  wbPosLoaded.clear();
  if (!wbState) return;
  let onScreen = false;
  for (const sym of gone) {
    delete wbState.data.symbols[sym];
    wbRealSyms.delete(sym);
    delete wbInfoCache[sym];
    if (wbState.sym === sym) onScreen = true;
  }
  /* A pane may pin its own ticker (`cfg.sym`, saved in wb_cfg_v4): one pinned to a purged symbol is already drawn with it, so it counts as on screen too and the
     repaint puts it back on the desk symbol (`effSym`). The pin itself is the owner's earlier choice and is left alone (Codex P1, PR #325). */
  const pinned = ['short', 'long', 'daily'].some(k => wbState.cfg && wbState.cfg[k] && gone.includes(wbState.cfg[k].sym));
  if (onScreen) {
    const saved = readWbSticky().sel;
    wbLoadGen++; wbSetPending('');     /* a lookup still running for a holding must not chart it later */
    wbState.sym = (saved && wbState.data.symbols[saved]) ? saved : Object.keys(wbState.data.symbols)[0];
    wbState.off = wbState.woff = wbState.off3 = wbState.off3d = 0;
  }
  if (onScreen || pinned) renderCharts(wbState.data, wbState.lamp);
  else wbRepaintRail();
}

/* ONE SLOT of the SYMBOL column (owner ruling 2026-08-26). The column is 100
   permanent rows, and the row itself is the editor — there is no add box, no ×,
   and nothing reflows: emptying a slot leaves a hole exactly where it was.

   A slot renders as a cheap BUTTON until the owner double-clicks it, and only
   then becomes an <input>. That is a performance decision, not a cosmetic one:
   renderCharts rebuilds this rail on every animation frame of a chart drag, and
   a hundred live inputs per frame is work the rail cannot afford. At most one
   slot is an input at a time.

   The gestures collide by nature — a single click charts, a double-click edits,
   and a double-click delivers a `click` FIRST. This is deliberately NOT the
   watchlist tiles' device (defer the single action, cancel it from `dblclick`),
   and three Codex P2 findings on PR #282 are all the same reason why. Deferring
   makes the platform's double-click threshold and OUR wait two INDEPENDENT
   numbers, and every one of those findings is them disagreeing:
     · a threshold longer than the wait — the owner is on macOS, where it is
       user-configurable well past 250ms — charts on the first click, so opening
       a slot to edit it also retimes the pane;
     · a pending timer outlives any newer navigation. A roster click inside the
       window charts, then the older timer fires and pulls the chart BACK.
       wbLoadGen cannot see it: the stale load does not exist yet when the newer
       one runs, so it is created holding the newest generation;
     · `dblclick` needs BOTH clicks on the SAME node, and an editor committing on
       blur between them rebuilds the rail, so the second click lands on a
       replacement and the pair is never recognised.
   So nothing is deferred. The first click charts IMMEDIATELY, and a second click
   on the SAME SLOT within OUR OWN window opens the editor — one number governing
   both halves, which is what makes them unable to disagree. Tracked in module
   state keyed by slot INDEX rather than by node, so a rebuild between the two
   clicks is irrelevant. The `dblclick` event is not used at all.
   The trade is stated plainly: a double-click charts that slot before opening
   it, so the pane briefly shows the symbol being edited. That is coherent — it
   is the slot's own symbol — and it buys back the 250ms lag the deferral put on
   the primary action, which is charting. */
/* Run something that touches focus or selection WITHOUT letting the page move.
   `focus({preventScroll:true})` is the PROVEN guard here and does the real work:
   falsified on this rail, a plain focus() during the 60s repaint jumped the page
   1684px while the owner was reading another panel.
   This wrapper is a CROSS-ENGINE BELT for the other half, and is honestly
   UNFALSIFIABLE in this sandbox — setSelectionRange/select take no preventScroll
   option and are specified as able to scroll a selection into view, but measured
   here Chromium does not, so removing this changes nothing that can be observed.
   Kept for the same reason as the overscroll-behavior ban and the scrollbar-width
   budget: a Chromium-only harness cannot reproduce the case, so it is reasoned
   about rather than tested. Do NOT record a measured fault for it — there isn't
   one. */
function keepPageStill(fn) {
  const x = window.scrollX, y = window.scrollY;
  fn();
  if (window.scrollX !== x || window.scrollY !== y) window.scrollTo(x, y);
}
const WB_SLOT_DBL_MS = 500;       /* OUR pairing window — the only one that governs this row */
let wbSlotClick = { i: -1, at: 0 };
/* Which slot currently carries the column's single tab stop. See wbSlotRow. */
let wbSlotTab = 0;
/* Move the tab stop, updating the LIVE buttons as well as the module state.
   Assigning wbSlotTab alone is only correct when a repaint follows, and one does
   NOT always follow: wbLoadSymbol never repaints when the lookup fails — a
   persisted unresolvable symbol, demo mode, an unreachable proxy — so the
   clicked row kept tabIndex -1 and Tab went back to the row before it, not the
   one last worked on (Codex P2). */
function setWbSlotTab(n) {
  if (!(n >= 0 && n < WB_SLOTS)) return;
  const prev = document.querySelector('.wb-rail-manual [data-slot="' + wbSlotTab + '"] .wb-slot');
  wbSlotTab = n;
  const next = document.querySelector('.wb-rail-manual [data-slot="' + n + '"] .wb-slot');
  if (prev && prev !== next) prev.tabIndex = -1;
  if (next) next.tabIndex = 0;
}

/* ── move a stock up or down the SYMBOL column, and open a slot to push one in ──
   (owner request 2026-10-07, for the STOCHASTIC rail — NOT the watchlist tiles, which
   have their own drag: "make the stocks movable up/down by pressing the mouse button and
   can we have an open slot so I can push in more stocks".)

   The column stays POSITIONAL and exactly WB_SLOTS long, so a move is a splice of the whole
   100-entry array — one remove, one insert, the length unchanged — and an OPEN slot is made
   by consuming an EMPTY one (the nearest below, else above): rows between the two shift by
   one place and nothing is ever dropped. Nothing here filters, compacts or grows the array.
   Built on POINTER events like the watchlist drag (a mouse drags at once past a few pixels,
   a finger must rest first so an ordinary swipe still scrolls the list); the ghost is a
   child of `.area-charts` so it keeps the dark scope, and the marker is an ABSOLUTE child of
   `.wb-slots` so it never takes a flex row. */
const WB_SLOT_DRAG_SLOP = 6;
const WB_SLOT_TOUCH_ARM_MS = 300;
const WB_SLOT_EDGE_PX = 22, WB_SLOT_EDGE_MAX_STEP = 14;   /* the list scrolls itself while a drag holds at its top/bottom edge */
const WB_SLOT_DRAG_CLICK_MS = 250;
const wbSlotDrag = { on: false, armed: 0, from: -1, sym: '', btn: null, ghost: null, marker: null, raf: 0, x: 0, y: 0, gap: -1 };
/* The release that ends a drag is delivered as a `click` to the slot BUTTON the press began on. The
   guard that swallows it is tied to THAT NODE and is one-shot: a click on any other slot, or on a
   replacement button after a repaint, is a real click and is never eaten (Codex P2). */
let wbSlotDragClickAt = 0;
let wbSlotDragClickBtn = null;
/* A one-line message under the entry box — "every slot is filled" is the only one. Module state, since
   renderWbSidebar rebuilds the rail; cleared by its own timer. */
let wbRailMsg = '', wbRailMsgT = 0;
/* The ROW last TAPPED or clicked, as `{ i, sym }` (null = none). Where nothing hovers (a phone) that row carries the delete × (`.is-touched`), whether or not
   its stock ever charts — an unresolvable or delisted ticker is exactly the one to remove, and it never becomes the charted symbol, so keying the × to the
   charted row left it without one (Codex P2, PR #320). Index AND symbol: the symbol alone marks every copy of a duplicate (a slot keeps whatever was typed,
   so twins can exist) and the index alone drifts when rows move, so the mark is dropped by everything that re-indexes the column (`wbMoveSlot`, `wbInsertSlot`,
   the lift in `wbPushSymbol`, `wbDeleteSlot`) and a row only carries it while BOTH still match (Codex P2, PR #320). */
let wbSlotTouched = null;
/* A tap raises the × under the finger, so for the length of the EDIT double-tap window the × must not be tappable: the second tap of a double-tap that lands in
   its 18px would delete the stock instead of editing it (Codex P2, PR #320). `armed` is set by a timer once the window (WB_SLOT_DBL_MS) has passed; until then
   the × is `pointer-events: none` where nothing hovers, so the tap goes through to the slot button underneath. */
const WB_SLOT_DEL_ARM_MS = 600;
const wbSlotsEl = () => document.querySelector('.wb-rail-manual .wb-slots');
function wbRepaintRail() {
  if (wbState && document.getElementById('wbSidebar')) renderWbSidebar(wbState.data);
}
function wbRailNote(msg) {
  wbRailMsg = msg;
  clearTimeout(wbRailMsgT);
  wbRailMsgT = setTimeout(() => { wbRailMsg = ''; wbRepaintRail(); }, 4000);
  wbRepaintRail();
}
/* Drop a pending note WITHOUT repainting — for a path that repaints anyway. A push that works must not go on announcing the refusal of the one before
   it ("Every slot is filled" stays up for 4 s, and a listed symbol still lifts on a full column — Codex P2, PR #319). */
function wbRailNoteClear() {
  wbRailMsg = '';
  clearTimeout(wbRailMsgT);
}
/* Focus the open editor of slot i without moving the page, caret-selecting its text. `reveal`
   also brings the row into view INSIDE the list (a slot opened off-screen); the page is put
   back by keepPageStill either way. */
function wbFocusSlotEditor(i, reveal) {
  const live = document.querySelector('.wb-rail-manual [data-slot="' + i + '"] .wb-slot-input');
  if (!live) return;
  keepPageStill(() => {
    live.focus({ preventScroll: true });
    live.setSelectionRange(0, live.value.length);
    if (reveal) live.scrollIntoView({ block: 'nearest' });
  });
}
/* Save the draft of an open editor and close it, BEFORE the column is re-indexed (Codex P2, PR #313).
   Without it: type in a slot, then tap the `+` — the click reaches wbInsertAndEdit before the input's
   deferred blur has saved anything, the slot that still reads empty "is already open", the editor is
   rebuilt blank, and the old blur then mistakes the rebuild for a background repaint and returns without
   saving: the typed symbol is silently lost. A finger dragging a stock while an editor is open on another
   slot is the same hazard (no blur ever fires), and would shift rows under a draft that belongs to one. */
function wbSettleEditor() {
  const f = wbEditorSettle;
  wbEditorSettle = null;
  if (f && wbEditSlot >= 0) f();
}
/* Move the stock in slot `from` to slot `to` — the index it ends up at. A splice of the whole
   array, so the rows between the two shift by one and the length stays WB_SLOTS. */
function wbMoveSlot(from, to) {
  if (!(from >= 0 && from < WB_SLOTS && to >= 0 && to < WB_SLOTS) || from === to) return false;
  const syms = readWbSticky().syms.slice();
  const moved = syms.splice(from, 1)[0];
  syms.splice(to, 0, moved);
  writeWbSticky({ syms });
  wbSlotTouched = null;
  return true;
}
/* Open an EMPTY slot at `at`, pushing the stocks from there down one place into the nearest empty
   slot beneath. When nothing beneath is empty it pulls the rows ABOVE up into the nearest empty one
   instead, so the open slot lands just above `at`. Returns the index of the open slot, or -1 when
   every one of the 100 is filled. A slot that is already empty is already open: nothing moves. */
function wbInsertSlot(at) {
  if (!(at >= 0 && at < WB_SLOTS)) return -1;
  const syms = readWbSticky().syms.slice();
  if (!syms[at]) return at;
  let k = at + 1;
  while (k < WB_SLOTS && syms[k]) k++;
  if (k < WB_SLOTS) {
    syms.splice(k, 1);          /* the empty slot that gets used up */
    syms.splice(at, 0, '');     /* the open slot appears here */
    writeWbSticky({ syms });
    wbSlotTouched = null;
    return at;
  }
  let j = at - 1;
  while (j >= 0 && syms[j]) j--;
  if (j < 0) return -1;
  syms.splice(j, 1);
  syms.splice(at - 1, 0, '');
  writeWbSticky({ syms });
  wbSlotTouched = null;
  return at - 1;
}
/* Open a slot at `at` and put the owner in it, ready to type — the same editor a click on an empty
   slot opens. A pending double-click pair is broken (an editor opening is navigation, see
   wbSlotClick), and the tab stop goes to the new slot. */
function wbInsertAndEdit(at) {
  wbSettleEditor();
  const open = wbInsertSlot(at);
  if (open < 0) { wbRailNote('Every slot is filled — empty one first'); return; }
  wbSlotClick = { i: -1, at: 0 };
  wbSlotTab = open;
  wbEditSlot = open;
  wbEditDraft = '';
  wbRepaintRail();
  wbFocusSlotEditor(open, true);
}
/* DELETE the stock in slot `i` (owner 2026-10-10: "in addition to pushing, I also want to be able to delete symbols from that list"). ONE splice, like every other
   change to this column: the stock goes out and an EMPTY slot is added at the END, so the rows below move up one place, the list closes over the gap and the
   array stays exactly WB_SLOTS long (never a `filter()` and never a hole left where the stock was — that is what emptying a slot's TEXT still does, an
   editing gesture with its own ruling). It settles an open editor first (it re-indexes; the draft is saved in ITS slot before the rows move), writes no
   chart and opens no editor — deleting is not navigation to the stock — and says nothing in the rail's note: a note would push the list down under the
   pointer and the next click on the same × would land on the wrong stock. It does NOTHING while a drag or press on a slot is in progress (the gesture holds a source index; Codex P2, PR #320). It CANCELS a quote lookup still running for that stock (`wbCancelLoad`: the slot
   was clicked a moment ago, and when the quote landed it would chart the stock just removed) and drops a stale "every slot is filled" note (a delete makes
   room) — both Codex P2, PR #320. Reached by the hover × (`wbSlotDelClick`) and the Delete / Backspace keys on a
   focused slot. The tab stop stays at this index, which now holds the next stock. Returns whether anything was removed. */
function wbDeleteSlot(i) {
  /* Not while a drag or a press on a slot is in progress: it holds a SOURCE INDEX, and a delete under it compacts the array, so the release would move the
     successor of the deleted stock — a second stock changed by one keypress (Delete or Backspace pressed while still holding the mouse down; Codex P2,
     PR #320). The key is ignored until the gesture ends. */
  if (wbSlotDrag.on || wbSlotPress) return false;
  if (!(i >= 0 && i < WB_SLOTS)) return false;
  /* What the slot held BEFORE an open editor saves its draft. The × on an editor's row removes the stock whose editor is open, and settling saves the draft into
     that very slot — an EMPTIED draft would clear it and leave nothing to delete, so the row stayed as a hole under a stale input (Codex P2, PR #320). The stock to
     remove is the one that was stored, and the row goes whatever the draft says. */
  const before = readWbSticky().syms[i];
  wbSettleEditor();
  const syms = readWbSticky().syms.slice();
  if (!before && !syms[i]) return false;
  const gone = before || syms[i];
  syms.splice(i, 1);
  syms.push('');
  writeWbSticky({ syms });
  wbSlotTouched = null;                /* rows moved: nothing is "the row last tapped" any more */
  wbCancelLoad(gone);                  /* a lookup still running for THIS stock must not chart it after it is gone (Codex P2, PR #320) */
  wbRailNoteClear();                   /* a delete makes room: an "every slot is filled" note still up from a refused push is now false (Codex P2, PR #320) */
  wbSlotClick = { i: -1, at: 0 };
  wbSlotTab = i;
  wbRepaintRail();
  return true;
}
/* ONE delegated listener for every row's ×, not one per button — the same reason the drag is a single `pointerdown` on the rail (per-button listeners cost
   milliseconds apiece in WebKit on a rail that repaints often). The × is a SIBLING of the slot button, never inside it, so a press on it can neither start a
   drag (`wbSlotPointerDown` looks for `.wb-slot`) nor chart or edit the stock it removes. */
function wbSlotDelClick(ev) {
  const x = ev.target && ev.target.closest ? ev.target.closest('.wb-slot-del') : null;
  if (!x) return;
  const row = x.closest('.wb-rail-row');
  /* the ROSTER column's × (a watchlist, owner 2026-11-15) shares the look and this one listener; its row names the stock, not a slot */
  if (x.classList.contains('wb-roster-del')) { if (row && row.dataset.sym) wbRosterRemove(row.dataset.sym); return; }
  const i = row ? Number(row.dataset.slot) : -1;
  if (i >= 0) wbDeleteSlot(i);
}
/* PUSH a symbol into the list at the TOP (owner 2026-10-09, with a screenshot: "put a blank empty space on top of the left column and I will type in a
   symbol and it will just get pushed into the list"). ONE door leads here, the entry box on top of the SYMBOL column (the header Load box was a second
   from 2026-10-08 until the owner took it back on 2026-10-16: it only charts): the new symbol takes slot 0 and everything above the first empty slot
   moves down one place (a slot 0 that is already empty is simply filled). It is `wbInsertSlot(0)`, so the column stays exactly WB_SLOTS long and nothing is dropped; with all 100 filled it
   says so out loud and charts anyway. One ALREADY in the column is LIFTED to the top and its older copy goes (owner 2026-10-09: "if there are duplicates, I
   would just remove the existing or the older one from the list"): the rows above it shift down one place, so nothing is dropped, nothing is left as a hole
   and the column is still exactly WB_SLOTS long; it works on a full column too, since it uses up no empty slot. Any further copy of it lower down (a twin
   an older build could leave) is emptied in place. The save happens BEFORE charting and whether or not the lookup
   succeeds, exactly like a slot commit ("a slot keeps whatever was typed"): a slow or failed quote can neither lose it nor reorder two typed in a row, and
   there is no async step to race. It settles an open editor first (the shift reads what is STORED), ALWAYS repaints (settling closes the editor LOGICALLY
   only, and a failed lookup repaints nothing, so a stale input would stay on screen — Codex P2, PR #317) and scrolls the list back to the top, where the
   symbol is; a push that works also drops a pending note (`wbRailNoteClear`), so the refusal of the symbol before it is not announced over it. The loader
   (`wbLoadSymbol`) and a roster click still write nothing. Returns the slot (always 0 for a symbol already listed), or -1 when every
   slot is filled and the symbol is new. */
function wbPushSymbol(sym) {
  wbSettleEditor();
  const syms = readWbSticky().syms;
  const have = syms.indexOf(sym);
  let open;
  if (have >= 0) {
    const next = syms.slice();
    next.splice(have, 1);
    next.splice(0, 0, sym);
    for (let i = 1; i < next.length; i++) if (next[i] === sym) next[i] = '';
    if (next.some((s, i) => s !== syms[i])) { writeWbSticky({ syms: next }); wbSlotTouched = null; }
    open = 0;
  } else {
    open = wbInsertSlot(0);
    if (open < 0) { wbRailNote('Every slot is filled — charted, not added'); return -1; }
    setWbSlot(open, sym);
  }
  wbRailNoteClear();
  wbSlotClick = { i: -1, at: 0 };
  wbSlotTab = open;
  wbRepaintRail();
  const slots = wbSlotsEl();
  if (slots) slots.scrollTop = 0;
  return open;
}
/* The entry box on top of the SYMBOL column. ONE node for the page's life, re-seated by every renderWbSidebar (the rail is rebuilt from scratch on every
   chart repaint and 60 s poll, and a box that was rebuilt with it would lose what the owner was typing, and their focus). Enter pushes the symbol in and
   charts it, then empties the box and KEEPS focus so the next one can be typed at once; Escape empties it; text that is not a ticker is refused out loud
   and left in the box to correct. The shared WL_SYM_RE decides what a ticker is, here as in every other box. */
let wbEntryNode = null;
function wbEntryInput() {
  if (wbEntryNode) return wbEntryNode;
  const inp = document.createElement('input');
  inp.type = 'text';
  inp.className = 'wb-entry-input';
  inp.maxLength = 24;
  inp.autocomplete = 'off';
  inp.spellcheck = false;
  inp.placeholder = 'Symbol';   /* 'Add symbol' was cut at the 54px column of 2026-10-12; the tooltip and the accessible name say what Enter does */
  inp.setAttribute('aria-label', 'Add a symbol — it is pushed in at the top of the list');
  inp.title = 'Type a symbol and press Enter: it is added at the top of the list, and the rest move down';
  inp.addEventListener('keydown', ev => {
    if (ev.key === 'Escape') { inp.value = ''; ev.preventDefault(); return; }
    if (ev.key !== 'Enter') return;
    ev.preventDefault();
    const sym = inp.value.trim().toUpperCase();
    if (!sym) return;
    if (!wbState) return;
    if (!WL_SYM_RE.test(sym)) { wbRailNote('Not a ticker: ' + sym.slice(0, 12)); return; }
    inp.value = '';
    wbPushSymbol(sym);
    wbLoadSymbol(sym);
    /* the repaint inside wbPushSymbol re-seated this node and dropped its focus: take it back, without moving the page */
    keepPageStill(() => inp.focus({ preventScroll: true }));
  });
  wbEntryNode = inp;
  return inp;
}
/* ── the ROSTER column edits the watchlist it shows (owner 2026-11-15: "Can the watch list also be editable in the stochastic, basically affecting the same
   list, but editing in two places?" … "add and a remove feature, just like the column next to it. specifically for watch lists.") ─────────────────────────
   When the picker shows a WATCHLIST (never the Charts roster, which is a settings file, and never in demo — `wlCanEdit`, the Watchlists panel's own rule),
   the column carries what the SYMBOL column beside it carries: a box under the picker that pushes a ticker in at the TOP of that list (one already on it is
   LIFTED to the top, its older place gone — the SYMBOL column's rule) and charts it, and a × on hover (on a phone, on the row last tapped, armed after
   WB_SLOT_DEL_ARM_MS) or Delete / Backspace on a focused name that takes it OFF the list at once, with no confirm, as there. It is the SAME saved list the
   Watchlists panel draws: every edit is one `wlMutate` (the authoritative read, the change, one version-guarded replace-all), whose repaint redraws both
   places. One roster write at a time (`wlWriting`, the panel's guard); a refusal is said in a note under the picker. */
let wbRosterMsg = '', wbRosterMsgT = 0, wbRosterSaving = 0;
let wbRosterTouched = null;          /* { title, sym, armed } — the row last tapped, for a phone's × (see wbSlotTouched) */
function wbRosterNote(msg) {
  wbRosterMsg = msg;
  clearTimeout(wbRosterMsgT);
  wbRosterMsgT = setTimeout(() => { wbRosterMsg = ''; wbRepaintRail(); }, 4000);
  wbRepaintRail();
}
/* The watchlist the column shows, or null when it shows the Charts roster (read-only) or the page cannot write (demo). */
function wbRosterEditTitle() {
  if (!wlCanEdit()) return null;
  const t = readWbSticky().roster;
  const lists = (wlState.payload && wlState.payload.lists) || [];
  return t !== WB_ROSTER_CHARTS && lists.some(l => l.title === t) ? t : null;
}
async function wbRosterWrite(change, noopMsg, key, done) {   /* `key`, `done(symbols)`: see wlMutate */
  const title = wbRosterEditTitle();
  if (!title) return false;
  if (wlWriting()) { wbRosterNote(WL_SAVING); return false; }
  const lists = (wlState.payload && wlState.payload.lists) || [];
  const idx = lists.findIndex(l => l.title === title);
  let found = true, had = 0;
  const held = ls => ls.filter(l => l.title === title && done(l.symbols)).length;   /* two lists can have one name */
  wbRosterSaving++;
  wbRepaintRail();
  let res;
  try {
    /* by index AND title, inside the authoritative read (wlPick): a list renamed or moved meanwhile is refused, never written into another */
    res = await wlMutate(ls => {
      had = held(ls);
      const l = wlPick(ls, idx, title);
      if (!l) { found = false; return false; }
      return change(l);
    }, 'rail ' + [idx, title, key], ls => held(ls) > had);
  } finally { wbRosterSaving--; }
  if (res.ok) { if (res.done) wbRosterNote(WL_DONE); else wbRepaintRail(); return true; }
  const msg = res.err || (!found ? 'That list moved or was renamed — reload and try again.' : noopMsg);
  if (msg) wbRosterNote(msg); else wbRepaintRail();
  return false;
}
/* Push in at the top; a ticker already on the list is lifted there (its older place goes). Already first and only once: nothing to write. */
function wbRosterAdd(sym) {
  return wbRosterWrite(l => {
    if (l.symbols[0] === sym && l.symbols.indexOf(sym, 1) < 0) return false;
    l.symbols = [sym].concat(l.symbols.filter(s => s !== sym));
    return true;
  }, '', 'add ' + sym, syms => syms[0] === sym);
}
function wbRosterRemove(sym) {
  if (wbSlotDrag.on || wbSlotPress) return;   /* never mid-gesture, the SYMBOL column's rule */
  const title = wbRosterEditTitle();
  if (!title) return;
  if (wbRosterTouched && wbRosterTouched.sym === sym) wbRosterTouched = null;
  wbRosterWrite(l => {
    const i = l.symbols.indexOf(sym);
    if (i < 0) return false;
    l.symbols.splice(i, 1);
    return true;
  }, sym + ' was already gone from ' + title + '.', 'remove ' + sym, syms => !syms.includes(sym));
}
/* The box under the picker: ONE node for the page's life, like the SYMBOL column's (the rail is rebuilt on every chart repaint and poll). Enter charts the
   ticker and pushes it in at the top of the list; Escape empties it; text that is not a ticker is refused out loud and left in the box. */
let wbRosterEntryNode = null;
function wbRosterEntryInput() {
  if (wbRosterEntryNode) return wbRosterEntryNode;
  const inp = document.createElement('input');
  inp.type = 'text';
  inp.className = 'wb-entry-input wb-roster-entry';
  inp.maxLength = 24;
  inp.autocomplete = 'off';
  inp.spellcheck = false;
  inp.placeholder = 'Symbol';
  inp.addEventListener('keydown', ev => {
    if (ev.key === 'Escape') { inp.value = ''; ev.preventDefault(); return; }
    if (ev.key !== 'Enter') return;
    ev.preventDefault();
    const sym = inp.value.trim().toUpperCase();
    if (!sym || !wbState) return;
    if (!WL_SYM_RE.test(sym)) { wbRosterNote('Not a ticker: ' + sym.slice(0, 12)); return; }
    if (!wbRosterEditTitle()) return;
    if (wlWriting()) { wbRosterNote(WL_SAVING); return; }   /* the text stays in the box to send again */
    inp.value = '';
    wbRosterAdd(sym);
    wbLoadSymbol(sym);
    keepPageStill(() => inp.focus({ preventScroll: true }));
  });
  wbRosterEntryNode = inp;
  return inp;
}
/* One roster name, as a row with its × when the column can edit (`title`), else the bare button it always was. */
function wbRosterRow(sym, title) {
  const b = wbRailBtn(sym);
  if (!title) return b;
  const row = el('div', 'wb-rail-row wb-roster-row');
  row.dataset.sym = sym;
  b.addEventListener('click', () => {
    const mark = wbRosterTouched = { title, sym, armed: false };
    for (const r of document.querySelectorAll('.wb-rail-roster .wb-rail-row.is-touched')) r.classList.remove('is-touched', 'is-armed');
    const live = [...document.querySelectorAll('.wb-rail-roster .wb-roster-row')].find(r => r.dataset.sym === sym);
    if (live) live.classList.add('is-touched');
    setTimeout(() => {
      if (wbRosterTouched !== mark) return;
      mark.armed = true;
      const r = [...document.querySelectorAll('.wb-rail-roster .wb-roster-row')].find(n => n.dataset.sym === sym);
      if (r) r.classList.add('is-touched', 'is-armed');
    }, WB_SLOT_DEL_ARM_MS);
  });
  b.addEventListener('keydown', ev => {
    if (ev.key !== 'Delete' && ev.key !== 'Backspace') return;
    ev.preventDefault();                 /* Backspace never navigates back */
    if (ev.repeat) return;               /* a held key removes ONE name (the SYMBOL column's Codex P1, PR #320) */
    wbRosterRemove(sym);
  });
  row.appendChild(b);
  const x = el('button', 'wb-slot-del wb-roster-del', '×');
  x.type = 'button';
  x.tabIndex = -1;
  x.title = 'Remove ' + sym + ' from ' + title;
  x.setAttribute('aria-label', 'Remove ' + sym + ' from ' + title);
  row.appendChild(x);
  if (wbRosterTouched && wbRosterTouched.title === title && wbRosterTouched.sym === sym) {
    row.classList.add('is-touched');
    if (wbRosterTouched.armed) row.classList.add('is-armed');
  }
  return row;
}
/* Commit a move and repaint. Focus FOLLOWS the stock when the slot that moved held it (a mouse press
   focuses the button, and the keyboard path is entirely about focus): renderWbSidebar's own restore
   would otherwise put it back on the old INDEX, which now holds a different stock. */
function wbCommitMove(from, to) {
  wbSettleEditor();
  const f = document.activeElement;
  const row = f && f.classList && f.classList.contains('wb-slot') ? f.closest('.wb-rail-row') : null;
  const hadFocus = !!row && Number(row.dataset.slot) === from;
  if (!wbMoveSlot(from, to)) return false;
  wbSlotClick = { i: -1, at: 0 };
  wbSlotTab = to;                      /* Tab comes back to the stock just moved */
  wbRepaintRail();
  if (hadFocus) {
    const nb = document.querySelector('.wb-rail-manual [data-slot="' + to + '"] .wb-slot');
    if (nb) keepPageStill(() => { nb.focus({ preventScroll: true }); nb.scrollIntoView({ block: 'nearest' }); });
  }
  return true;
}
/* The GAP under a pointer: 0..WB_SLOTS, the number of rows whose vertical middle it has passed —
   a drop there inserts BEFORE the row now at that index. Rows are read live, so the list's own
   scroll needs no correction. */
function wbDropGap(y) {
  const slots = wbSlotsEl();
  if (!slots) return -1;
  let gap = 0;
  for (const r of slots.children) {
    if (!r.classList.contains('wb-rail-row')) continue;
    const b = r.getBoundingClientRect();
    if (y > b.top + b.height / 2) gap++; else break;
  }
  return gap;
}
/* The slot a drop at `gap` would leave the dragged stock in: the gap is counted BEFORE the stock
   is lifted out, so a gap below its own row lands one place higher. */
const wbGapToSlot = (from, gap) => (gap > from ? gap - 1 : gap);
/* Paint the drop feedback for the pointer's last position: the insertion marker, and the dimmed
   source row. Recomputes `wbSlotDrag.gap` — -1 when the pointer is outside the list (a drop there
   is a cancel). Safe to call after any repaint of the rail, which is why renderWbSidebar ends
   by calling it. */
function wbSlotDragPaint() {
  const d = wbSlotDrag;
  if (d.marker) { d.marker.remove(); d.marker = null; }
  d.gap = -1;
  const slots = wbSlotsEl();
  if (!d.on || !slots) return;
  const src = slots.querySelector('.wb-rail-row[data-slot="' + d.from + '"]');
  if (src) src.classList.add('wb-dragging');
  const s = slots.getBoundingClientRect();
  if (d.x < s.left - 40 || d.x > s.right + 40 || d.y < s.top - 24 || d.y > s.bottom + 24) return;
  const gap = wbDropGap(d.y);
  d.gap = gap;
  const rows = slots.querySelectorAll('.wb-rail-row');
  const ref = rows[Math.min(gap, rows.length - 1)];
  if (!ref) return;
  const rb = ref.getBoundingClientRect();
  const marker = el('div', 'wb-drop-marker');
  marker.style.top = ((gap >= rows.length ? rb.bottom : rb.top) - s.top + slots.scrollTop - 1) + 'px';
  slots.appendChild(marker);
  d.marker = marker;
}
/* Hold the pointer at the list's top or bottom edge and the LIST scrolls, faster the closer to the
   edge, until it runs out — a stock dragged from slot 3 to slot 60 must be possible in ONE gesture. One rAF loop, running
   only while the pointer sits in an edge zone that can still scroll; every move re-arms it and the
   end of the drag cancels it. */
function wbSlotDragScroll() {
  const d = wbSlotDrag;
  d.raf = 0;
  const slots = wbSlotsEl();
  if (!d.on || !slots) return;
  const s = slots.getBoundingClientRect();
  const up = 1 - Math.min(1, Math.max(0, d.y - s.top) / WB_SLOT_EDGE_PX);
  const down = 1 - Math.min(1, Math.max(0, s.bottom - d.y) / WB_SLOT_EDGE_PX);
  const push = down - up;
  if (!push) return;
  const before = slots.scrollTop;
  const max = Math.max(0, slots.scrollHeight - slots.clientHeight);
  const to = Math.min(max, Math.max(0, before + Math.sign(push) * Math.max(1, Math.round(Math.abs(push) * WB_SLOT_EDGE_MAX_STEP))));
  if (Math.abs(to - before) < 1) return;   /* at the end: stop until the pointer moves again */
  slots.scrollTop = to;
  wbSlotDragPaint();
  d.raf = requestAnimationFrame(wbSlotDragScroll);
}
function wbSlotDragStart(ev, from, sym, btn) {
  const d = wbSlotDrag;
  d.on = true; d.from = from; d.sym = sym; d.btn = btn; d.x = ev.clientX; d.y = ev.clientY; d.gap = -1;
  wbSlotClick = { i: -1, at: 0 };      /* a drag is navigation: it breaks a pending click pair */
  document.body.classList.add('wb-drag-active');
  const ghost = el('div', 'wb-slot-ghost', sym);
  ghost.style.transform = 'translate(' + (ev.clientX + 8) + 'px, ' + (ev.clientY + 8) + 'px)';
  (document.querySelector('.area-charts') || document.body).appendChild(ghost);
  d.ghost = ghost;
}
function wbSlotDragMove(ev) {
  const d = wbSlotDrag;
  if (!d.on) return;
  d.x = ev.clientX; d.y = ev.clientY;
  d.ghost.style.transform = 'translate(' + (ev.clientX + 8) + 'px, ' + (ev.clientY + 8) + 'px)';
  wbSlotDragPaint();
  if (!d.raf) d.raf = requestAnimationFrame(wbSlotDragScroll);
}
function wbSlotDragEnd(ev, cancelled) {
  const d = wbSlotDrag;
  clearTimeout(d.armed);
  cancelAnimationFrame(d.raf); d.raf = 0;
  if (!d.on) return null;
  if (!cancelled) { d.x = ev.clientX; d.y = ev.clientY; }
  wbSlotDragPaint();                      /* the gap under the RELEASE point */
  const from = d.from, gap = cancelled ? -1 : d.gap;
  if (d.marker) d.marker.remove();
  if (d.ghost) d.ghost.remove();
  const src = document.querySelector('.wb-rail-manual .wb-dragging');
  if (src) src.classList.remove('wb-dragging');
  document.body.classList.remove('wb-drag-active');
  const srcBtn = d.btn;
  d.on = false; d.marker = null; d.ghost = null; d.from = -1; d.sym = ''; d.btn = null; d.gap = -1;
  const to = gap < 0 ? -1 : wbGapToSlot(from, gap);
  if (to >= 0 && to !== from) wbCommitMove(from, to);
  /* A release is still delivered as a `click` on the slot BUTTON the press began on, which would CHART
     it. Returned to the caller, which ARMS the guard (wbSlotArmClickGuard) at the moment of the RELEASE:
     Escape cancels the drag at once but the owner may keep holding the mouse for as long as they like,
     and a guard stamped at Escape had expired by the time they let go (Codex P2). Null for a release back
     where it started — a click that wandered a few pixels still charts. */
  return to === from ? null : srcBtn;
}
/* Swallow the ONE click the release of a drag delivers to its source button. The guard names the source
   NODE and is consumed by the first click it meets (see the click handler), so a click on any other slot
   is never eaten; a committed move usually detaches the source button, so no click arrives and the guard
   simply lapses after WB_SLOT_DRAG_CLICK_MS. Stamped AFTER the commit's repaint (the caller runs this
   once wbSlotDragEnd has returned), so a slow repaint does not eat the window. */
function wbSlotArmClickGuard(btn) {
  if (!btn) return;
  wbSlotDragClickBtn = btn;
  wbSlotDragClickAt = Date.now();
}
/* Pointer wiring for the filled slots — ONE delegated listener on the rail, not one per button.
   Kept off the slot's click handler entirely: a drag only begins after WB_SLOT_DRAG_SLOP of movement
   (or a rested finger), so click-to-chart and the double-click-to-edit pair are untouched.
   DELEGATED ON PURPOSE, and measured: a `pointerdown` listener added to each filled button cost
   ~5ms apiece in WebKit (8 filled slots took a rail repaint from 8ms to 50ms), and this rail repaints
   on every animation frame of a chart drag and on every poll — it also pushed the double-click's
   second click past WB_SLOT_DBL_MS on a slow machine. The rail element itself is never rebuilt, only
   its contents, so a single listener on it survives every repaint. */
/* The press in progress, or null: { pid, btn, from, sym, startX, startY, touch }. Module state
   with PERMANENT window listeners (below) instead of four listeners added and removed on every press: in
   WebKit each listener add cost ~5ms, which put ~20ms on every plain click and tipped S45's slow
   double-click over its pairing window on a slow machine. */
let wbSlotPress = null;
function wbSlotPressEnd() {
  clearTimeout(wbSlotDrag.armed);
  const p = wbSlotPress;
  wbSlotPress = null;
  if (!p) return;
  p.btn.classList.remove('wb-armed');
}
function wbSlotPointerDown(ev) {
  if (ev.button != null && ev.button !== 0) return;
  const btn = ev.target && ev.target.closest ? ev.target.closest('.wb-slot') : null;
  if (!btn || wbSlotDrag.on) return;
  const row = btn.closest('.wb-rail-row');
  const symEl = btn.querySelector('.wb-side-sym');
  const from = row ? Number(row.dataset.slot) : -1;
  const sym = symEl ? symEl.textContent : '';
  /* An EMPTY slot has nothing to pick up. Anything else — even text that is not a ticker — can be
     moved, since the owner may want to put it somewhere before correcting it. */
  if (!(from >= 0) || !sym) return;
  wbSlotPressEnd();                                  /* a stale press (its pointerup was lost) is replaced, never joined */
  const touch = ev.pointerType === 'touch';
  /* The gesture belongs to THIS pointer (`pid`). A hybrid device also fires hover moves from a mouse (and
     the browser fakes one after a layout change), and one landing mid-hold read as a far-away move that
     cancelled a resting finger before it armed — found by S64's touch step on iPhone's WebKit. */
  wbSlotPress = { pid: ev.pointerId, btn, from, sym, startX: ev.clientX, startY: ev.clientY, touch };
  /* A finger must rest WB_SLOT_TOUCH_ARM_MS before it can drag, so a swipe over the list scrolls it. */
  if (touch) wbSlotDrag.armed = setTimeout(() => btn.classList.add('wb-armed'), WB_SLOT_TOUCH_ARM_MS);
  /* NOTHING cancels the browser's pan any more (owner 2026-10-25, design.md → iPhone and iPad: never cancel touchmove, never `touch-action: none`). Until then a
     non-passive window `touchmove` called preventDefault while the slot was armed (touch-action is fixed
     when the finger goes down, so `.wb-armed` alone cannot stop a pan already allowed). Without it a real
     phone pans on the first move after the rest and ends the press with a pointercancel, which changes
     nothing: on a phone a stock is moved with the entry box, Insert and the ×, not by dragging. */
}
function wbSlotPointerMove(e) {
  const p = wbSlotPress;
  if (!p || e.pointerId !== p.pid) return;
  /* Cancelled by Escape: the press stays alive only to see the physical RELEASE, so its click can still be
     swallowed however long the owner holds on. It must not start another drag, and a mouse that was
     released outside the window ends it. */
  if (p.dead) { if (!p.touch && e.buttons === 0) wbSlotPressEnd(); return; }
  /* A mouse button released OUTSIDE the window never delivers its pointerup, so the press would outlive
     it and a later plain mouse move would start a drag with nothing held. A mouse (or pen) move with no
     button down ends the gesture. */
  if (!p.touch && e.buttons === 0) { wbSlotDragEnd(e, true); wbSlotPressEnd(); return; }
  if (wbSlotDrag.on) { wbSlotDragMove(e); return; }
  if (Math.hypot(e.clientX - p.startX, e.clientY - p.startY) <= WB_SLOT_DRAG_SLOP) return;
  if (p.touch && !p.btn.classList.contains('wb-armed')) { wbSlotPressEnd(); return; }
  try { p.btn.setPointerCapture(p.pid); } catch { /* the drag runs on window listeners; capture is a courtesy */ }
  wbSlotDragStart(e, p.from, p.sym, p.btn);
  wbSlotDragMove(e);
}
function wbSlotPointerUp(e) {
  const p = wbSlotPress;
  if (!p || e.pointerId !== p.pid) return;
  const guard = wbSlotDragEnd(e, false) || p.pendingGuard;
  wbSlotPressEnd();
  wbSlotArmClickGuard(guard);
}
function wbSlotPointerCancel(e) {
  const p = wbSlotPress;
  if (!p || e.pointerId !== p.pid) return;
  wbSlotDragEnd(e, true);
  wbSlotPressEnd();
}
function wbSlotPressKey(e) {
  const p = wbSlotPress;
  if (!p || p.dead || e.key !== 'Escape') return;
  if (!wbSlotDrag.on) { wbSlotPressEnd(); return; }       /* a press that never became a drag: nothing to keep */
  p.pendingGuard = wbSlotDragEnd(e, true);                /* the drag ends NOW; its click is swallowed when the button comes up */
  p.dead = true;
}
{
  const rail = document.getElementById('wbSidebar');
  if (rail) rail.addEventListener('pointerdown', wbSlotPointerDown);
  if (rail) rail.addEventListener('click', wbSlotDelClick);
  window.addEventListener('pointermove', wbSlotPointerMove);
  window.addEventListener('pointerup', wbSlotPointerUp);
  window.addEventListener('pointercancel', wbSlotPointerCancel);
  window.addEventListener('keydown', wbSlotPressKey);
}

/* wbSlotRow builds one row of the symbol column: the editor when this slot is being edited (wbSlotEditor),
   else the slot's button with its click and key rules (wbSlotButton) and its × (wbSlotDel). */
function wbSlotRow(i, sym, data) {
  const row = el('div', 'wb-rail-row');
  row.dataset.slot = String(i);

  if (i === wbEditSlot) { wbSlotEditor({ data, i, row, sym }); return row; }
  wbSlotButton({ data, i, row, sym });
  wbSlotDel({ i, row, sym });
  return row;
}

function wbSlotButton({ data, i, row, sym }) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'wb-side-btn wb-slot' + (sym ? '' : ' wb-slot--empty');
  /* ROVING TAB STOP: the column is ONE tab stop, not a hundred (Codex P2).
     Native buttons are all tabbable by default, and this column precedes the
     roster in DOM order, so a keyboard user faced up to 100 Tab presses just to
     reach the ROSTER — and reaching a deep slot was no better, which made F2
     largely theoretical. Only `wbSlotTab` is reachable by Tab; Arrow keys, Home
     and End move within the list, and each move carries the tab stop with it.
     This is the standard listbox/toolbar pattern and the same reasoning the
     project already applies to keyboard parity: a slot only a mouse can reach is
     not a slot everyone has. */
  b.tabIndex = i === wbSlotTab ? 0 : -1;
  b.setAttribute('aria-current', String(!!sym && sym === wbState.sym));
  b.setAttribute('aria-label', sym ? sym + ' — slot ' + (i + 1) : 'Empty slot ' + (i + 1));
  /* Where the edit gesture is stated. It belongs in `title` rather than the
     aria-label: a screen reader would otherwise read the same hint on all 100
     rows, and the label's job is to say WHICH slot this is. */
  /* A slot holding an unresolvable draft says so, and says the gesture that
     reaches it — which is a SINGLE click there, not a double, since there is
     nothing to chart. */
  const chartable = !!sym && WL_SYM_RE.test(sym);
  if (chartable) { b.dataset.load = sym; wbMarkPending(b); }
  b.title = !sym ? 'Empty slot — click to fill'
    : chartable ? sym + ' — double-click or F2 to edit; drag or Alt+↑/↓ to move; Delete to remove'
    : sym + ' — not a ticker; click to correct; drag or Alt+↑/↓ to move; Delete to remove';
  b.appendChild(el('span', 'wb-side-sym' + wbSymTier(sym), sym || ''));

  const openEditor = () => {
    /* An edit ENDS any pending pair. Otherwise: click an empty slot (which
       records this click), type a ticker, commit it — and the very next click on
       the now-filled row is read as the second half of that original pair, so it
       reopens the editor instead of charting (Codex P2). The editor lifecycle is
       navigation too. */
    wbSlotClick = { i: -1, at: 0 };
    setWbSlotTab(i);                    /* editing a slot IS working it, whatever route got here: F2 on the untouched initial stop never passes the click handler's setWbSlotTab, and the + would not know (Codex P2, PR #316) */
    wbEditSlot = i;
    wbEditDraft = sym || '';
    renderWbSidebar(data);
    /* preventScroll: the rail repaints on the 60s poll and a plain focus()
       would yank an owner who had scrolled elsewhere back to the charts —
       1684px, measured on falsification. setSelectionRange rather than
       select() because it selects the same text under a narrower contract;
       neither takes a preventScroll option, which is what keepPageStill is
       for. (Shared with the "open a slot" path: wbFocusSlotEditor.) */
    wbFocusSlotEditor(i);
  };

  b.addEventListener('click', ev => wbSlotClicked(ev, { b, chartable, i, openEditor, row, sym }));
  /* F2 is the KEYBOARD path to the editor, and it is not a nicety: a
     double-click is pointer-only, and Enter/Space on a focused button fires
     `click`, which CHARTS a filled slot rather than editing it — so without
     this a filled slot could only ever be changed with a mouse. Same rule the
     watchlist tiles follow with Delete/Backspace: an edit only a mouse can
     reach is not an edit everyone has. F2 because that is the conventional
     edit-in-place key (spreadsheets, file managers), and because every other
     plausible key already means something here. An EMPTY slot needs no
     shortcut — its plain click opens the editor already. */
  b.addEventListener('keydown', ev => wbSlotKeyed(ev, { i, openEditor, sym }));
  row.appendChild(b);
}

function wbSlotKeyed(ev, { i, openEditor, sym }) {
  if (ev.key === 'F2') { ev.preventDefault(); openEditor(); return; }
  /* Keyboard parity for the drag (an arrangement only a mouse can make is not one everyone can):
     Alt+Up / Alt+Down move this stock one place; Insert opens a slot above this row and puts the
     caret in it — the only way to push one in BETWEEN stocks; the entry box on top of the column pushes one in at the TOP, wbPushSymbol). */
  if (ev.altKey && (ev.key === 'ArrowUp' || ev.key === 'ArrowDown')) {
    ev.preventDefault();
    if (sym) wbCommitMove(i, ev.key === 'ArrowUp' ? i - 1 : i + 1);
    return;
  }
  if (ev.key === 'Insert') { ev.preventDefault(); wbInsertAndEdit(i); return; }
  /* Delete / Backspace remove this stock (owner 2026-10-10) — the keyboard path to the hover ×, and the same keys the watchlist tiles use. preventDefault so
     Backspace never navigates back. An EMPTY slot has nothing to remove: the key is simply left alone there. */
  if (ev.key === 'Delete' || ev.key === 'Backspace') {
    /* Prevented BEFORE the empty-slot check: a browser that maps Backspace on a non-editable control to history navigation would otherwise leave the dashboard
       on an empty slot, where the key is a no-op (Codex P2, PR #320). */
    ev.preventDefault();
    if (!sym) return;
    /* ONE physical keypress deletes AT MOST ONE stock. A held key auto-repeats `keydown`, the delete repaints the rail and puts focus back on the same index, so
       every repeat would land on the successor and erase the list stock by stock, with no confirmation and no Undo (Codex P1, PR #320). Same rule the dialogs
       apply to Escape. */
    if (!ev.repeat) wbDeleteSlot(i);
    return;
  }
  /* Arrow/Home/End move the roving stop. Focus is applied WITHOUT scrolling
     the page, the same rule everything else in this rail follows; the slot is
     brought into view inside its own scroller instead. */
  const to = ev.key === 'ArrowDown' ? i + 1
    : ev.key === 'ArrowUp' ? i - 1
    : ev.key === 'Home' ? 0
    : ev.key === 'End' ? WB_SLOTS - 1
    : -1;
  if (to < 0 || to >= WB_SLOTS) return;
  ev.preventDefault();
  setWbSlotTab(to);
  const next = document.querySelector('.wb-rail-manual [data-slot="' + to + '"] .wb-slot');
  if (!next) return;
  keepPageStill(() => {
    next.focus({ preventScroll: true });
    next.scrollIntoView({ block: 'nearest' });
  });
}

function wbSlotClicked(ev, { b, chartable, i, openEditor, row, sym }) {
  /* The release that ends a DRAG is still delivered as a click on the slot the press began on; it is
     not one (see wbDragEnd). A wandering click that came back to its own place is let through. */
  if (b === wbSlotDragClickBtn) {
    const fresh = Date.now() - wbSlotDragClickAt < WB_SLOT_DRAG_CLICK_MS;
    wbSlotDragClickBtn = null;            /* one-shot: the next click on this slot is a real one */
    if (fresh) return;
  }
  const now = Date.now();
  /* POINTER clicks pair; keyboard ones never do. Enter/Space on a focused
     button fires a synthetic click with detail 0, so two activations inside
     the window — or Enter simply auto-repeating while held — were read as a
     double-click and opened the editor. That contradicts F2 being THE keyboard
     edit gesture, and makes an ordinary repeated activation silently editable
     (Codex P2). */
  const byPointer = ev.detail > 0;
  /* Keyed by slot INDEX, not by this node: charting rebuilds the rail, so the
     second click of a pair usually lands on a REPLACEMENT button. That is
     exactly the case a `dblclick` listener cannot see.
     Running this on `click` and not on `pointerdown` is deliberate. A
     pointerdown version was built while chasing the CI failure above and is
     REJECTED: it could not be falsified in any case once `closeRow` stopped
     the blur from rebuilding the rail, and unlike an inert guard it changes
     real behaviour — acting on press rather than release removes the
     press-drag-away-to-cancel affordance every button has, and its
     preventDefault suppresses focus. Unproven complexity that alters
     interaction is worse than none. */
  const again = byPointer && wbSlotClick.i === i && now - wbSlotClick.at <= WB_SLOT_DBL_MS;
  /* BOTH halves must be pointer clicks, so a keyboard activation neither
     starts a pair nor continues one. Gating only the check above was half a
     fix (Codex P2, round 5): the synthetic keyboard click still RECORDED
     itself, so pressing Enter on a filled slot and then clicking it within the
     window opened the editor instead of charting. A keyboard activation is
     navigation like any other, so it also breaks a pair already pending. */
  wbSlotClick = byPointer ? { i, at: now } : { i: -1, at: 0 };
  setWbSlotTab(i);                    /* Tab comes back to the slot last worked on */
  /* Mark the row as the one last tapped — IN PLACE, because tapping a stock that cannot be charted repaints nothing, so the class has to be moved by hand. The
     state (`wbSlotTouched`) rebuilds it on every later repaint. */
  if (sym) {
    const mark = wbSlotTouched = { i, sym, armed: false };
    for (const r of document.querySelectorAll('.wb-rail-manual .wb-rail-row.is-touched')) r.classList.remove('is-touched', 'is-armed');
    row.classList.add('is-touched');
    /* Armed only if this is STILL the touched row when the edit window is over: a re-index (push, delete, move) nulls the state, and another tap replaces it. */
    setTimeout(() => {
      if (wbSlotTouched !== mark) return;
      mark.armed = true;
      const r = document.querySelector('.wb-rail-manual .wb-rail-row.is-touched');
      if (r) r.classList.add('is-armed');
    }, WB_SLOT_DEL_ARM_MS);
  }
  /* NOTHING CHARTABLE ⇒ open the editor. An empty slot has nothing to chart,
     and neither does one holding a draft that fails WL_SYM_RE — a slot keeps
     whatever was typed even when it does not resolve (owner ruling), so `!!`
     is a state the owner can reach and then click. Charting it anyway sent
     quote-proxy a value the client already knew was not a ticker, while the
     Enter path and the restore queue both declined it (Codex P2, round 6).
     Opening the editor is also the useful answer rather than merely the cheap
     one: it puts the bad text in front of them, selected, to correct. */
  if (again || !chartable) { openEditor(); return; }
  wbLoadSymbol(sym);
}

function wbSlotDel({ i, row, sym }) {
  /* The × that removes this stock (owner 2026-10-10). A SIBLING of the slot button, after it, shown only on hover / focus (and, where there is no hover, on
     the row last tapped — `wbSlotTouched`, see .wb-slot-del), out of the tab order (the column is ONE tab stop; the keyboard path is Delete / Backspace on the slot) and without
     a listener of its own (`wbSlotDelClick` is delegated on the rail). An EMPTY slot has nothing to remove and gets none. */
  if (sym) {
    const x = el('button', 'wb-slot-del', '×');
    x.type = 'button';
    x.tabIndex = -1;
    x.title = 'Remove ' + sym;
    x.setAttribute('aria-label', 'Remove ' + sym + ' from the list');
    row.appendChild(x);
    if (wbSlotTouched && wbSlotTouched.i === i && wbSlotTouched.sym === sym) {
      row.classList.add('is-touched');
      if (wbSlotTouched.armed) row.classList.add('is-armed');
    }
  }
}

/* The slot being edited: its input, the three ways an edit ends (Enter, Escape, a blur), and the × beside it. */
function wbSlotEditor({ data, i, row, sym }) {
  const inp = document.createElement('input');
  inp.type = 'text';
  inp.className = 'wb-slot-input';
  /* NOT the validator's 10: maxLength caps the RAW value before any handler
     runs, so a 10-cap truncates a pasted " ABCDEFGHIJ " to nine characters —
     which can be a real but DIFFERENT instrument. WL_SYM_RE stays the
     authority after trimming. */
  inp.maxLength = 24;
  inp.autocomplete = 'off';
  inp.spellcheck = false;
  inp.setAttribute('aria-label', 'Symbol slot ' + (i + 1));
  inp.value = wbEditDraft;
  inp.addEventListener('input', () => { wbEditDraft = inp.value; });
  /* This input's outcome, once the owner has decided it. Enter saved, Escape
     abandoned — either way the deferred blur below must not act a second time,
     or Escape's abandon would be undone by a blur that saves. */
  let settled = false;
  const save = () => { const next = inp.value.trim().toUpperCase(); setWbSlot(i, next); return next; };
  /* Close THIS ROW ONLY, swapping its input back for a button, instead of
     rebuilding the whole rail. That is not a micro-optimisation, it is the fix
     for a failure that only appears on a slower machine (CI, all three
     viewports): a blur commit is deferred a tick, and if that tick lands
     BEFORE the pending click is delivered, a full rebuild detaches the button
     the owner is mid-click on and the click event is never dispatched at all.
     The result was no editor anywhere — clicking from one slot's editor to
     another simply did nothing. Replacing one row leaves every other node,
     including the one being clicked, exactly where it was. */
  const closeRow = () => {
    const row = document.querySelector('.wb-rail-manual [data-slot="' + i + '"]');
    if (!row || !row.parentNode) return;
    /* Carry FOCUS onto the button that replaces the input. A keyboard user
       pressing Enter here would otherwise be dropped to the document the
       moment their edit succeeded — and this column is a single tab stop, so
       Arrow and F2 stay dead until they tab all the way back in (Codex P2).
       renderWbSidebar's own restore cannot cover this: it snapshots a focused
       `.wb-slot` BUTTON, and what is focused at this instant is the INPUT. */
    const hadIt = row.contains(document.activeElement);
    row.parentNode.replaceChild(wbSlotRow(i, readWbSticky().syms[i] || '', data), row);
    if (!hadIt) return;
    const btn = document.querySelector('.wb-rail-manual [data-slot="' + i + '"] .wb-slot');
    if (btn) keepPageStill(() => btn.focus({ preventScroll: true }));
  };
  /* ENTER: save, close, and chart. Charting is a SEPARATE act from saving, and
     the save happens either way — the owner chose that a slot keeps whatever
     they typed even when it does not resolve, so a bad entry is never
     discarded or rewritten. Blur does NOT chart (see below): the owner who
     clicked away has moved on, and charting behind them fights the click. */
  wbEditorSettle = () => {
    if (settled || wbEditSlot !== i) return;
    settled = true;                       /* the deferred blur below now does nothing */
    save();                               /* the same save Enter and blur make; no charting — attention has moved */
    wbEditSlot = -1; wbEditDraft = '';
  };
  const commit = () => {
    if (settled || wbEditSlot !== i) return;
    settled = true;
    const next = save();
    wbEditSlot = -1; wbEditDraft = '';
    /* Close the row BEFORE charting, always, and never depend on the lookup to
       repaint. wbLoadSymbol is async and only repaints VIA wbPick on success,
       so leaving the input up while it runs left a logically-settled editor on
       screen whose handlers reject every later Enter, Escape and blur — inert
       until something else happened to repaint. Demo mode, a no-data reply and
       an unreachable proxy all take that path, so this was reachable simply by
       typing a ticker under `?demo=1` (Codex P2). */
    closeRow();
    if (next && WL_SYM_RE.test(next)) wbLoadSymbol(next);
  };
  inp.addEventListener('keydown', ev => {
    if (ev.key === 'Enter') { ev.preventDefault(); commit(); }
    else if (ev.key === 'Escape') {              /* abandon, keep what was stored */
      ev.preventDefault();
      settled = true;
      wbEditSlot = -1; wbEditDraft = '';
      renderWbSidebar(data);
      /* Same reason as closeRow above: the render finds no input to restore
         focus to, because Escape just removed the only one. Put the owner back
         on the slot they were editing rather than on the document. */
      const btn = document.querySelector('.wb-rail-manual [data-slot="' + i + '"] .wb-slot');
      if (btn) keepPageStill(() => btn.focus({ preventScroll: true }));
    }
  });
  /* Blur keeps what was typed — clicking away from a half-typed slot must not
     silently drop it. Deferred a tick, because the interesting cases all
     resolve in the task AFTER the blur, and there are THREE of them. Telling
     them apart is the whole job here; treating any two alike loses data or
     fights the owner, and both mistakes were measured on the way to this.

     1. The input is STILL CONNECTED — an ordinary blur. The owner clicked the
        chart, or tabbed away. Commit normally.
     2. DETACHED and this slot is STILL the one being edited — a repaint the
        owner did not cause. renderWbSidebar tears the input out, which FIRES
        BLUR, so renderCharts (every animation frame of a chart drag, every 60s
        poll) would otherwise save half a ticker, chart it and close the editor
        mid-word. A newer input already holds the draft and the focus, so this
        stale closure must do NOTHING. The wbEditSlot guard inside commit
        cannot see this case — the slot is still open and this closure still
        names it, so the guard passes.
     3. DETACHED and ANOTHER slot is now being edited — the owner clicked
        straight from this slot to that one, and that slot's openEditor
        re-rendered before this timer ran. Save what was typed, but do NOT
        chart it: their attention has moved, and charting an abandoned slot
        would fight the click they just made. Case 3 is why the isConnected
        check alone is not enough — it reads like case 2 and is the opposite,
        and clicking slot to slot is ordinary use, not an edge case. */
  inp.addEventListener('blur', () => {
    setTimeout(() => {
      if (settled) return;
      if (inp.isConnected) {          /* case 1 — an ordinary blur */
        settled = true;
        save();
        wbEditSlot = -1; wbEditDraft = '';
        closeRow();
        return;
      }
      if (wbEditSlot === i) {
        /* Case 2 — this slot is still the one being edited, so a repaint tore
           the input out. But a repaint that PRESERVED focus and one caused by
           navigation that TOOK focus look identical from here, and they are
           opposites (Codex P2). renderWbSidebar only restores focus when the
           dying input had it, so the live input for this slot holding focus is
           exactly the "background repaint" case: leave it alone. If focus went
           elsewhere — the owner clicked an already-loaded roster name, which
           repaints synchronously — this is a real blur, and treating it as a
           repaint left the draft unwritten and lost on the next reload. */
        const live = document.querySelector('.wb-rail-manual [data-slot="' + i + '"] .wb-slot-input');
        if (live && document.activeElement === live) return;
        settled = true;
        save();
        wbEditSlot = -1; wbEditDraft = '';
        closeRow();
        return;
      }
      settled = true;                 /* case 3 — another slot took over */
      save();
      closeRow();
    }, 0);
  });
  row.appendChild(inp);
  /* A stored stock can be removed from its own EDITOR too (Codex P2, PR #320). A stored value that fails WL_SYM_RE (`!!`, a typo a slot keeps) opens its editor on
     the FIRST tap — there is nothing to chart — and that replaces the row the touched-row × lived on, so on a phone the only way out was to empty the text, which
     leaves a hole. Same overlay, same delegated click handler (`wbSlotDelClick`), and the same arming: not tappable for WB_SLOT_DEL_ARM_MS, because the second tap
     of a double-tap lands exactly here. `mousedown` is cancelled so the press cannot blur the input — a blur closes and REPLACES this row before the click lands, and
     the click would never be delivered. An empty slot has nothing to remove. */
  if (sym) {
    const x = el('button', 'wb-slot-del wb-slot-del--edit', '×');
    x.type = 'button';
    x.tabIndex = -1;
    x.title = 'Remove ' + sym;
    x.setAttribute('aria-label', 'Remove ' + sym + ' from the list');
    x.addEventListener('mousedown', ev => ev.preventDefault());
    setTimeout(() => x.classList.add('is-armed'), WB_SLOT_DEL_ARM_MS);
    row.appendChild(x);
    inp.classList.add('has-del');
  }
}

/* renderWbSidebar rebuilds the rail in this order: note what the old rail held (focus, selection, scroll:
   wbRailRemember), empty it, draw the three columns (wbRailPositions, wbRailManual, wbRailRoster), then put
   back what was noted (wbRailRestore). */
function renderWbSidebar(data) {
  const nav = document.getElementById('wbSidebar');
  const held = wbRailRemember({ nav });
  while (nav.firstChild) nav.removeChild(nav.firstChild);

  /* `lists` stays — the ROSTER picker below is built from it. What went is the
     by-symbol Map of every watchlist ROW that used to sit beside it: it existed
     solely to source a day-% for names the charts sweep does not carry, and the
     day-% is gone. renderCharts rebuilds this rail on every animation frame of a
     chart drag, so leaving it would have scanned every row of every list and
     allocated a Map per frame for a feature that no longer renders (Codex P3). */
  const lists = (wlState.payload && wlState.payload.lists) || [];
  /* THREE columns since 2026-10-12 (POSITIONS | SYMBOL | ROSTER), each with ONE head row of the same height, so the positions label, the entry box and the roster picker sit on the same line. Two columns until then: the entry box (left) and the roster picker (right) sit on the same line (owner
     2026-10-09, with a screenshot: "align everything nicely so that the radar will line up with the second column and not expand the two
     columns"). The picker used to be a FULL-WIDTH header over both columns (Codex P2, 2026-08-25: inside a 68px column its collapsed label had ~45px
     of text room, so the longer list names truncated); it is the roster column's head again and a name that does not fit is cut with an ellipsis,
     the whole name staying in its tooltip and in the open menu. No SYMBOL / ROSTER title rows: the entry box says what the left column takes and the
     picker names the list in the right one. */
  const cols = el('div', 'wb-rail-cols');
  const column = (cls) => { const c = el('div', 'wb-rail-col ' + cls); cols.appendChild(c); return c; };
  nav.appendChild(cols);
  wbRailPositions({ column });
  wbRailManual({ column, data });
  wbRailRoster({ column, data, lists });
  wbRailRestore({ held, nav });
}

function wbRailRemember({ nav }) {
  /* Focus and caret belong to the live node, so unlike the draft text they
     cannot be held in module state — they are read off the OUTGOING input here
     and reapplied to the incoming one at the end. Without this, typing in the
     rail is interrupted by any repaint the owner did not cause: a chart drag
     rebuilds this rail every animation frame, and the feed poll every 60s. */
  const dying = nav.querySelector('.wb-slot-input');
  const hadFocus = !!dying && document.activeElement === dying;
  /* The ENTRY box is one node that outlives every rebuild (see wbEntryInput), so what is lost on a repaint is its FOCUS and caret, not its text. */
  const entryHadFocus = !!wbEntryNode && document.activeElement === wbEntryNode;
  const entrySel = entryHadFocus ? { start: wbEntryNode.selectionStart, end: wbEntryNode.selectionEnd } : null;
  const rEntryHadFocus = !!wbRosterEntryNode && document.activeElement === wbRosterEntryNode;
  const rEntrySel = rEntryHadFocus ? { start: wbRosterEntryNode.selectionStart, end: wbRosterEntryNode.selectionEnd } : null;
  /* The ROSTER column scrolls too and is rebuilt here: removing a name low in a long list must not throw it back to the top. A focused name is kept by its
     ticker, or — when that name was just removed — by its place, so Delete pressed again takes the next one. */
  const dyingRoster = nav.querySelector('.wb-rail-roster');
  const rosterScroll = dyingRoster ? dyingRoster.scrollTop : 0;
  const ae = document.activeElement;
  const dyingRosterBtn = ae && ae.classList && ae.classList.contains('wb-side-btn') && dyingRoster && dyingRoster.contains(ae)
    ? { sym: ae.closest('.wb-roster-row') ? ae.closest('.wb-roster-row').dataset.sym : null,
        at: [...dyingRoster.querySelectorAll('.wb-side-btn')].indexOf(ae) }
    : null;
  /* The SLOT LIST'S SCROLL POSITION, for the same reason and with the same
     force as the caret above. `.wb-slots` is rebuilt from scratch here, so its
     scrollTop resets to 0 — and this rail repaints on every animation frame of
     a chart drag and every 60s feed poll, so an owner who scrolled down to slot
     60 is yanked back to slot 1 by a repaint they did not cause. It also breaks
     the gesture outright: a double-click's first click opens the editor, which
     re-renders and scrolls the list away underneath the second click, so the
     editor lands on a DIFFERENT slot than the one that was clicked (measured:
     clicking slot 30 opened slot 28). Same class as focus({preventScroll}) —
     preserving editing state must not move what the owner is looking at. */
  const dyingSlots = nav.querySelector('.wb-slots');
  const slotScroll = dyingSlots ? dyingSlots.scrollTop : 0;
  /* The POSITIONS column scrolls too (a long portfolio, or the 220px stacked rail), and it is rebuilt here like everything else: clicking a holding low in the
     list repaints through wbPick and would otherwise throw it back to the first row (Codex P2, PR #325). */
  const dyingPos = nav.querySelector('.wb-rail-pos');
  const posScroll = dyingPos ? dyingPos.scrollTop : 0;
  /* A focused holding is preserved like a focused slot: Enter or Space on it charts it, wbPick rebuilds the rail, and the button that held focus is gone (Codex P2,
     PR #325). Keyed by the holding's own name, not its index — rows are re-sorted from the accounts on every paint. */
  const dyingPosKey = document.activeElement && document.activeElement.classList
    && document.activeElement.classList.contains('wb-pos-btn') && nav.contains(document.activeElement)
    ? document.activeElement.dataset.pkey : null;
  /* A focused slot BUTTON is preserved the same way the input is, and for a
     sharper reason: charting from the keyboard (Enter/Space on a filled slot)
     runs synchronously into wbPick, whose render removes the very button that
     was focused. Nothing then held focus, so it fell to the document and the
     roving Arrow keys and F2 stopped responding until the owner tabbed all the
     way back into the rail — which is the column's only tab stop, so that is a
     long way back (Codex P2). Charting a slot must not cost you your place. */
  const dyingBtn = document.activeElement && document.activeElement.classList
    && document.activeElement.classList.contains('wb-slot')
    && nav.contains(document.activeElement)
    ? document.activeElement.closest('.wb-rail-row').dataset.slot : null;
  /* The WHOLE selection, not just its start. Restoring a collapsed caret would
     silently drop a range the owner had selected, so their next keystroke would
     INSERT where it should REPLACE (Codex P2) — a repaint they did not cause
     quietly changing what typing does. */
  const selRange = dying
    ? { start: dying.selectionStart, end: dying.selectionEnd, dir: dying.selectionDirection }
    : null;
  return { dyingBtn, dyingPosKey, dyingRosterBtn, entryHadFocus, entrySel, hadFocus, posScroll, rEntryHadFocus,
    rEntrySel, rosterScroll, selRange, slotScroll };
}

function wbRailPositions({ column }) {
  /* ── column 0 — positions (read-only; see wbPositionsState) ────────────── */
  const posState = wbPositionsState();
  const pos = column('wb-rail-pos');
  pos.setAttribute('role', 'group');
  pos.setAttribute('aria-label', 'Open positions');
  const pHead = el('div', 'wb-rail-head');
  const pName = el('div', 'wb-rail-posname', 'Positions');
  pName.title = 'Open positions — click one to chart it; an option charts its underlying';
  pHead.appendChild(pName);
  pos.appendChild(pHead);
  if (posState.note) pos.appendChild(el('p', 'wb-rail-empty', posState.note));
  for (const d of posState.list) pos.appendChild(wbPosBtn(d));
}

function wbRailManual({ column, data }) {
  /* ── column A — symbol ─────────────────────────────────────────────────── */
  /* The entry box, then 100
     PERMANENT SLOTS the owner edits in place (owner ruling 2026-08-26: "I want
     every item in the list to be editable... the 100 entries, filled or empty is
     permanent"). A slot is still filled by typing into it and cleared by
     emptying it, and nothing ever reflows; the entry box on top (owner
     2026-10-09) is a blank space the owner types a NEW symbol into, which is
     pushed into the list at the top — see wbPushSymbol. Only this LEFT column
     changed; the roster column beside it mirrors the watchlists. */
  const manual = column('wb-rail-manual');
  const mHead = el('div', 'wb-rail-head');
  mHead.appendChild(wbEntryInput());
  manual.appendChild(mHead);

  /* NO ACTIVE row any more (owner 2026-10-09, with a screenshot of HOOD drawn twice under the entry box: "now I'm seeing double entries. We remove one"):
     it stated the charted symbol (owner 2026-08-26), but every push puts that symbol in slot 0, so the row repeated the first slot on every push. The
     charted symbol is still marked where it stands — `aria-current` and a background on its slot and on its roster name — and the pane header names it. */
  if (wbRailMsg) {
    const note = el('p', 'wb-rail-empty', wbRailMsg);
    note.setAttribute('role', 'status');
    manual.appendChild(note);
  }

  /* The 100 slots scroll on their OWN, beneath a fixed entry-box head —
     "the list has 100 slots accessible via scroll just for the list". Putting
     the scroller on the column instead would carry the header away with it. */
  const slots = el('div', 'wb-slots');
  const stored = readWbSticky().syms;
  for (let i = 0; i < WB_SLOTS; i++) slots.appendChild(wbSlotRow(i, stored[i] || '', data));
  manual.appendChild(slots);
}

function wbRailRoster({ column, data, lists }) {
  /* ── column B — roster ─────────────────────────────────────────────────── */
  const roster = column('wb-rail-roster');
  const rHead = el('div', 'wb-rail-head');
  const sel = document.createElement('select');
  sel.className = 'wb-rail-pick';
  sel.setAttribute('aria-label', 'Symbol list to show');
  const opt = (value, label) => { const o = document.createElement('option'); o.value = value; o.textContent = label; sel.appendChild(o); };
  opt(WB_ROSTER_CHARTS, 'Charts roster');
  for (const l of lists) opt(l.title, l.title);
  /* Validated against the lists that EXIST, not trusted: a saved title can be
     renamed or deleted from the Watchlists panel between sessions, and an
     unmatched value would leave the picker showing nothing selected above an
     empty column with no way to tell why. */
  const savedRoster = readWbSticky().roster;
  const valid = savedRoster === WB_ROSTER_CHARTS || lists.some(l => l.title === savedRoster);
  sel.value = valid ? savedRoster : WB_ROSTER_CHARTS;
  /* The picker sits in the roster column's own head, so a long list name is cut
     (see .wb-rail-pick) and this tooltip is how it is read in full without
     opening the menu; a list the OWNER creates has no length limit either.
     Set from the SELECTED OPTION's text, never from `sel.value`, because the
     charts entry's value is the WB_ROSTER_CHARTS sentinel (a NUL-prefixed
     token) and would show the owner an internal string instead of a list
     name — verified in the browser, where it renders "Charts roster". */
  sel.title = (sel.selectedOptions[0] && sel.selectedOptions[0].textContent) || '';
  sel.addEventListener('change', () => {
    writeWbSticky({ roster: sel.value });
    renderWbSidebar(data);
  });
  rHead.appendChild(sel);
  /* a watchlist the page can write gets the SYMBOL column's two edits (owner 2026-11-15); see wbRosterEditTitle */
  const editTitle = wbRosterEditTitle();
  if (editTitle) {
    const box = wbRosterEntryInput();
    box.setAttribute('aria-label', 'Add a symbol to ' + editTitle + ' — it is pushed in at the top of that watchlist');
    box.title = 'Type a symbol and press Enter: it is added at the top of ' + editTitle + ' (the same list as in the Watchlists panel)';
    rHead.appendChild(box);
  }
  roster.appendChild(rHead);
  if (editTitle && (wbRosterMsg || wbRosterSaving)) {
    const note = el('p', 'wb-rail-empty', wbRosterMsg || 'Saving…');
    note.setAttribute('role', 'status');
    roster.appendChild(note);
  }

  let syms;
  if (sel.value === WB_ROSTER_CHARTS) {
    /* the desk-charts payload itself — these have 800 bars already loaded, so
       they chart instantly, which is why this roster was kept (owner ruling) */
    syms = Object.keys(data.symbols);
  } else {
    const list = lists.find(l => l.title === sel.value);
    /* SAVED symbols, not drawn rows: a list holds tickers the quote feed could
       not resolve, and hiding them here would silently disagree with the
       Watchlists panel, which names them in its own warning line. */
    syms = (list && (list.symbols || (list.rows || []).map(r => r.sym))) || [];
  }
  if (!syms.length) roster.appendChild(el('p', 'wb-rail-empty', 'This list has no symbols.'));
  for (const sym of syms) roster.appendChild(wbRosterRow(sym, editTitle));
}

function wbRailRestore({ held, nav }) {
  const { dyingBtn, dyingPosKey, dyingRosterBtn, entryHadFocus, entrySel, hadFocus, posScroll, rEntryHadFocus,
    rEntrySel, rosterScroll, selRange, slotScroll } = held;
  /* Restored before the focus block below, so a focus() that does scroll the
     list finds it already where the owner left it. Clamped by the browser to
     the new scrollHeight, which is what we want if the list got shorter. */
  const bornSlots = nav.querySelector('.wb-slots');
  if (bornSlots && slotScroll) bornSlots.scrollTop = slotScroll;
  const bornPos = nav.querySelector('.wb-rail-pos');
  if (bornPos && posScroll) bornPos.scrollTop = posScroll;
  const bornRoster = nav.querySelector('.wb-rail-roster');
  if (bornRoster && rosterScroll) bornRoster.scrollTop = rosterScroll;

  /* A repaint the owner did not cause (the 60s poll, a chart landing) can arrive MID-DRAG and
     replaces the rows and the marker; the ghost is outside the rail and the drag state is module
     state, so only the feedback needs putting back. */
  if (wbSlotDrag.on) wbSlotDragPaint();

  if (dyingBtn !== null) {
    const bornBtn = nav.querySelector('.wb-rail-manual [data-slot="' + dyingBtn + '"] .wb-slot');
    if (bornBtn) keepPageStill(() => bornBtn.focus({ preventScroll: true }));
  }
  if (dyingPosKey !== null) {
    const bornPosBtn = [...nav.querySelectorAll('.wb-pos-btn')].find(b => b.dataset.pkey === dyingPosKey);
    if (bornPosBtn) keepPageStill(() => bornPosBtn.focus({ preventScroll: true }));
  }

  if (hadFocus) {
    const born = nav.querySelector('.wb-slot-input');
    if (born) {
      /* preventScroll is load-bearing, not a nicety: this rail repaints on a
         60s feed poll, so an owner who focused the box and then scrolled away to
         another panel would be YANKED back to the charts by a refocus they never
         asked for (Codex P2). Preserving editing state must not move the page. */
      keepPageStill(() => {
        born.focus({ preventScroll: true });
        /* Clamped: the draft can be SHORTER than it was (a submit clears it),
           and an offset past the end throws in some engines and lands at 0 in
           others. */
        const cap = born.value.length;
        const a = Math.min(selRange && selRange.start != null ? selRange.start : cap, cap);
        const b = Math.min(selRange && selRange.end != null ? selRange.end : a, cap);
        try { born.setSelectionRange(a, Math.max(a, b), (selRange && selRange.dir) || 'none'); }
        catch (_e) { /* not every input type allows a selection range */ }
      });
    }
  }

  if (dyingRosterBtn && bornRoster) {
    const btns = [...bornRoster.querySelectorAll('.wb-side-btn')];
    const byName = dyingRosterBtn.sym && [...bornRoster.querySelectorAll('.wb-roster-row')].find(r => r.dataset.sym === dyingRosterBtn.sym);
    const nb = byName ? byName.querySelector('.wb-side-btn') : btns[Math.min(dyingRosterBtn.at, btns.length - 1)];
    if (nb) keepPageStill(() => nb.focus({ preventScroll: true }));
  }
  if (rEntryHadFocus && wbRosterEntryNode.isConnected) {
    keepPageStill(() => {
      wbRosterEntryNode.focus({ preventScroll: true });
      try { wbRosterEntryNode.setSelectionRange(rEntrySel.start, rEntrySel.end); } catch (_e) { /* ignore */ }
    });
  }
  if (entryHadFocus && wbEntryNode.isConnected) {
    keepPageStill(() => {
      wbEntryNode.focus({ preventScroll: true });
      try { wbEntryNode.setSelectionRange(entrySel.start, entrySel.end); } catch (_e) { /* ignore */ }
    });
  }
}
