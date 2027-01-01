'use strict';
/* scripts/panels/watchlists.js — Watchlists: bands, tiles, sorting, timeframe, drag to arrange, split, load.
   One of the page's scripts: index.html loads them in order and they share one scope. */

/* ── news ──────────────────────────────────────────────────────────────── */
/* ── Watchlists (owner request 2026-07-29) ─────────────────────────────────
   Multiple named lists, unbounded symbols each; one tab per list. Rows come
   from desk-watchlist already grouped, so this only lays them out.
   The Last column shows the extended-hours price where one exists. It used to mark
   which session it came from — EXT for a pre/post print, CLOSE for an index, which
   has no extended session at all (owner ruling 2026-07-29); both badges were removed
   2026-10-06 (the tile's tooltip and accessible name say it instead). Change % is
   always measured from the prior close, so it keeps one meaning all day. */
/* no `active` index any more — every list renders as its own band, so there is
   no selected tab to track */
/* `range` records which timeframe the RENDERED payload actually covers. It is
   not the same thing as wlTf, which is what the owner has selected: between a
   click and its reply those two disagree, and drawing the old series under the
   new label is precisely the mislabelling to avoid (Codex review, PR #195). */
let wlState = { payload: null, lamp: null, range: null };

/* wl-prefixed: the desk already has a fmtVol for the strip tiles, which assumes
   a positive number and never renders an em dash. A watchlist cell must cope
   with a missing volume (indices report none), so it gets its own. */
const wlVol = v => {
  if (v == null || !Number.isFinite(v) || v <= 0) return '—';
  if (v >= 1e9) return (v / 1e9).toFixed(2) + 'B';
  if (v >= 1e6) return (v / 1e6).toFixed(2) + 'M';
  if (v >= 1e3) return (v / 1e3).toFixed(2) + 'K';
  return String(v);
};
const wlPx = v => (v == null || !Number.isFinite(v) ? '—' : v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));

/* One watchlist row as a strip tile: ticker, last, day-% pill — the same three
   facts the market strip shows, in the same components, so the two surfaces
   read as one system. Bid/ask/volume no longer have a column, so they move to
   the tile's tooltip rather than being dropped. */
/* One watchlist row as a tile (owner request 2026-07-29, revised same day):
     ticker
     price   ╱╲╱  ← today's movement, where the % pill used to sit
     +0.46%
   The sparkline replaced the pill's slot and the pill dropped beneath the
   price, which costs one text row. A third row cannot fit inside the owner's
   +10% budget on the 120×48 tile, so the padding and pill were tightened to
   land at 132×52 — +10% wide, +8% tall. */
/* 10% larger than the original 44×16 (owner request 2026-07-30, revised from 5%
   the same day — 5% came to ~2px and read as no change at all). The DISPLAYED
   size is the CSS rule on .wl-strip .wl-spark svg, which was bumped in step;
   these drive the viewBox, so the two have to move together or the line
   stretches. */
const WL_SPARK_W = 48, WL_SPARK_H = 18;

/* Reordering (owner request 2026-07-29). Only offered when unlocked, because
   the new order is written straight back through the PIN-gated RPC — a drag we
   could not persist would silently revert on the next poll.

   Order is moved on the list's `symbols` array, NOT on `rows`: rows hold only
   the symbols that quoted, so writing back from rows would delete every
   unresolved ticker the owner had saved. */
/* ── sorting (owner request 2026-07-29) ────────────────────────────────────
   A VIEW over the saved order, never a rewrite of it. "Saved" is the order the
   roster is stored in — set in the editor — so switching away to A–Z or Price
   and back returns to it exactly. Nothing here calls the write RPC.

   Sorting REPLACED drag-to-reorder (owner ruling, same day): with these keys
   available, arranging symbols by hand earned nothing and cost a great deal —
   a replace-all write per drag, serialization to stop two moves committing out
   of order, handlers that had to be torn down on lock, and focus restore that
   had to reconcile the saved-symbols index against the rendered-tile index.
   All of that is gone; the roster's order is now only ever set in the editor.

   The choice is a per-browser display preference, so it lives in localStorage
   rather than in the roster table: it is how one screen is being read, not
   what the desk's roster IS. */
/* ── watchlist chart timeframe (owner request 2026-07-30) ──────────────────
   Picks the window each tile's sparkline draws. Panel-wide rather than
   per-list: the bands are one surface, and a per-list setting would mean
   comparing two tiles whose lines silently cover different spans.

   The Change % pill is deliberately NOT retimed with it. That number is the
   prior-close move by owner ruling (2026-07-29) so it means the same thing all
   day and all evening; making it follow the chart would give "+0.46%" two
   different meanings depending on a control elsewhere in the header. The chart
   answers "what shape", the pill answers "what today did". */
const WL_TF_KEY = 'wl_tf_v1';
const WL_TFS = [
  ['1d', '1D'], ['1mo', '1M'], ['3mo', '3M'], ['6mo', '6M'],
  ['1y', '1Y'], ['2y', '2Y'], ['5y', '5Y'],
];
let wlTf = '1d';
try {
  const saved = localStorage.getItem(WL_TF_KEY);
  if (WL_TFS.some(t => t[0] === saved)) wlTf = saved;
} catch { /* private mode — default */ }
const saveWlTf = () => { try { localStorage.setItem(WL_TF_KEY, wlTf); } catch { /* private mode */ } };

function renderWlTf() {
  const host = document.getElementById('wlTf');
  if (!host) return;
  host.textContent = '';
  for (const [key, label] of WL_TFS) {
    const b = el('button', '', label);
    b.type = 'button';
    b.dataset.tf = key;
    b.setAttribute('aria-pressed', String(wlTf === key));
    b.title = 'Tile charts show ' + (key === '1d' ? 'today' : 'the last ' + label.toLowerCase());
    b.addEventListener('click', () => {
      if (wlTf === key) return;
      wlTf = key;
      saveWlTf();
      renderWlTf();
      /* Each range is a separate fetch — the quotes are shared but the series
         is not — so switching reloads rather than redrawing what's in hand.
         Lamp goes to the fetching state so a slow 5Y sweep doesn't leave the
         previous window's line sitting under the new label unexplained. */
      loadWatchlist(false);
      const again = document.querySelector('#wlTf button[data-tf="' + key + '"]');
      if (again) again.focus();
    });
    host.appendChild(b);
  }
}

const WL_SORT_KEY = 'wl_sort_v1';
const WL_SORTS = [
  ['manual', 'Saved', 'the order your lists are saved in'],
  ['sym', 'A–Z', 'alphabetical by ticker'],
  ['price', 'Price', 'by last price'],
  ['pct', '% Change', 'by day change % — biggest gainers first'],
];
let wlSort = { key: 'manual', dir: 1 };
try {
  const raw = JSON.parse(localStorage.getItem(WL_SORT_KEY));
  if (raw && WL_SORTS.some(s => s[0] === raw.key)) wlSort = { key: raw.key, dir: raw.dir === -1 ? -1 : 1 };
} catch { /* default */ }
const saveWlSort = () => { try { localStorage.setItem(WL_SORT_KEY, JSON.stringify(wlSort)); } catch { /* private mode */ } };

/* Sorting returns a NEW array — the caller's list order is the saved one and
   must survive untouched. A row missing the sort field sinks to the bottom in
   BOTH directions rather than flipping to the top on a descending sort, which
   would read as "the most expensive thing I own has no price". */
function wlSortRows(rows) {
  if (wlSort.key === 'manual') return rows;
  const val = r => (wlSort.key === 'sym' ? r.sym : wlSort.key === 'price' ? r.last : r.pct);
  const missing = r => { const v = val(r); return v == null || (typeof v === 'number' && !Number.isFinite(v)); };
  return rows.slice().sort((a, b) => {
    const am = missing(a), bm = missing(b);
    if (am || bm) return am && bm ? 0 : (am ? 1 : -1);
    const av = val(a), bv = val(b);
    const c = typeof av === 'string' ? av.localeCompare(bv) : av - bv;
    return c * wlSort.dir;
  });
}

function renderWlSort() {
  const host = document.getElementById('wlSort');
  if (!host) return;
  host.textContent = '';
  for (const [key, label, why] of WL_SORTS) {
    const b = el('button', '', label);
    b.type = 'button';
    b.dataset.key = key;
    const on = wlSort.key === key;
    b.setAttribute('aria-pressed', String(on));
    /* The % Change key reads in MOVES, not in numbers (owner 2026-10-05: "sorted by
       percent gain and percent loss"; the first cut read ↑ as "ascending", and a
       trader reads ↑ as "up"): ↑ = the biggest gainers first, ↓ = the biggest losers
       first, and the FIRST click is gainers first. Price and A–Z keep the numeric
       reading — ↑ is ascending, cheapest/A first. Internally `dir` is still the sign
       of the comparison, so % Change's first click is dir -1 (the largest value first). */
    const up = key === 'pct' ? wlSort.dir === -1 : wlSort.dir === 1;
    /* the active key doubles as the direction toggle — clicking it again flips */
    b.title = on && key === 'pct'
      ? (up ? 'Biggest gainers first — click for biggest losers first' : 'Biggest losers first — click for biggest gainers first')
      : on && key !== 'manual'
        ? (wlSort.dir === 1 ? 'Ascending — click to reverse' : 'Descending — click to reverse')
        : 'Sort ' + why;
    if (on && key !== 'manual') b.appendChild(el('span', 'wl-dir', up ? '↑' : '↓'));
    b.addEventListener('click', () => {
      if (wlSort.key === key && key !== 'manual') wlSort.dir = -wlSort.dir;
      else wlSort = { key, dir: key === 'pct' ? -1 : 1 };
      saveWlSort();
      renderWatchlist();
      /* Re-render REPLACES these buttons, so the one just activated leaves the
         DOM and focus falls back to <body> — a keyboard user could not press
         Enter again to reverse the same sort without tabbing the whole page
         (Codex review, PR #191). Put focus on its replacement. */
      const again = document.querySelector('#wlSort button[data-key="' + key + '"]');
      if (again) again.focus();
    });
    host.appendChild(b);
  }
}

/* The three things a tile shows, top to bottom. wlTile below puts them together. */
function wlTileName(r) {
  const name = el('span', 'mkt-name', r.sym);
  /* Length-driven, not global (owner ruling 2026-07-31, half-width tiles). CSS
     cannot branch on text length, and at 66px a 9-character price like
     "23,104.88" overflows its box at the base size — a CLIPPED PRICE IS A WRONG
     PRICE, which is the one thing this desk must never render. Widening the tile
     does not fix it (measured: 23,104.88 / 44,912.30 / 64,216.00 still clip at
     76px); the base font size is the constraint, so long values step down one
     size and everything else is untouched. */
  /* The TICKER is the biggest thing on the tile (owner 2026-10-06: "remove all the ext
     in the symbols and just make their fonts bigger"): 12px up to 5 characters, `is-long`
     10px for 6-7 (BTC-USD), `is-xlong` 8px from 8 — a size per length, like the price,
     because CSS cannot branch on text length. Where even that does not fit, the name wraps
     (see legacy.css) rather than clipping. */
  if (r.sym && r.sym.length > 5) name.classList.add('is-long');
  if (r.sym && r.sym.length > 7) name.classList.add('is-xlong');
  /* There is NO session badge on the ticker any more — neither EXT nor CLOSE (owner
     2026-10-06: "remove all the ext in the symbols and just make their fonts bigger",
     then "remove close just as you have removed ext in the same places"). Both are
     still said, in words, in the tile's tooltip and accessible name (`detail` below). */
  return name;
}

function wlTileVals(r, pending) {
  const row = el('div', 'mkt-vals wl-vals');
  const px = wlPx(r.last);
  const last = el('span', 'mkt-last', px);
  if (px && px.length > 7) last.classList.add('is-long'); /* see the note above */
  if (px && px.length > 8) last.classList.add('is-xlong');
  if (px && px.length > 9) last.classList.add('is-xxlong');
  if (px && px.length > 11) last.classList.add('is-xxxlong');
  row.appendChild(last);
  /* The line is coloured by the DAY's direction so it agrees with the pill
     below it; a green line over a red pill would be two answers to one
     question. Gain/loss colour on a price path is P&L, not decoration. */
  if (!pending && Array.isArray(r.spark) && r.spark.length >= 2) {
    const wrap = el('span', 'wl-spark');
    wrap.appendChild(sparkline(r.spark, WL_SPARK_W, WL_SPARK_H,
      (r.pct ?? 0) >= 0 ? 'var(--color-gain)' : 'var(--color-loss)'));
    row.appendChild(wrap);
  }
  return row;
}

function wlTilePill(r) {
  /* The same length tiers as the price (60px grid column, 2026-10-04): the pill is
     11px for the usual "+0.54%" (6 characters), 10px from 7 ("-24.21%"), 9px from 8
     ("+100.50%"), 8px from 9 ("+1234.56%") and 7px from 10. The pill carries 4px of
     its own padding, which the first cut of PR #306 left out of the sum: a 7-character
     pill at 11px filled the 50px a worst-case tile leaves with nothing to spare, and
     CI's Chromium drew it wider than this sandbox's. A figure never clips and the box
     never grows to hold it. */
  const pt = fmtPct(r.pct);
  const pill = el('span', (r.pct >= 0 ? 'legacy-pill legacy-pill--gain' : 'legacy-pill legacy-pill--loss') + ' wl-pct', pt);
  if (pt.length > 6) pill.classList.add('is-long');
  if (pt.length > 7) pill.classList.add('is-xlong');
  if (pt.length > 8) pill.classList.add('is-xxlong');
  if (pt.length > 9) pill.classList.add('is-xxxlong');
  return pill;
}

/* `pending` = the payload in hand covers a DIFFERENT window than the one now
   selected (a switch is in flight, or the backend refused the range). Only the
   sparkline is timeframe-specific — the price and Change % are true at any
   span — so the line alone is withheld rather than blanking the whole panel. */
function wlTile(r, pending) {
  const tile = el('div', 'mkt-tile wl-tile');
  tile.appendChild(wlTileName(r));
  tile.appendChild(wlTileVals(r, pending));
  if (r.pct != null) tile.appendChild(wlTilePill(r));

  /* Bid/ask/volume/name lost their columns in the tile layout. They stay
     reachable rather than dropped: `title` for a mouse, and an aria-label on a
     focusable tile so keyboard and screen-reader users get the same facts
     (Codex review, PR #189 — a title on a non-focusable div is mouse-only). */
  const detail = [
    r.name || null,
    r.ext && !r.index ? 'Extended-hours price' : null,
    /* "Closing price" means "this session has ended", not "this is an index": during
       regular hours ^VIX carries a live, moving price, and calling that a close would
       misstate an intraday quote as a settled one. Indices have no extended session, so
       once the bell rings their value genuinely IS the close. */
    r.index && !marketSessionOpen() ? 'Closing price' : null,
    r.bid != null || r.ask != null ? 'Bid ' + wlPx(r.bid) + ', ask ' + wlPx(r.ask) : null,
    r.vol ? 'Volume ' + wlVol(r.vol) : null,
  ].filter(Boolean).join(' — ');
  if (detail) {
    tile.title = detail;
    tile.setAttribute('aria-label', r.sym + ' ' + wlPx(r.last) +
      (r.pct != null ? ' ' + fmtPct(r.pct) : '') + ' — ' + detail);
  }
  /* Still focusable: the aria-label above carries bid/ask/volume, and a
     screen-reader or keyboard user needs to be able to land on the tile to
     hear it — that was never about dragging. */
  tile.tabIndex = 0;
  tile.dataset.sym = r.sym;
  return tile;
}

/* ── drag to arrange (owner request 2026-07-31) ─────────────────────────────
   Built on POINTER events, not the HTML5 drag-and-drop API: mobile browsers
   never fire dragstart, so an HTML5 implementation would work on a desktop and
   be silently dead on the owner's phone — the same trap as the double-tap zoom
   that `touch-action: manipulation` exists to dodge.

   The saved order was already the display order: `symbols` is an ordered text[]
   and wlSortRows() returns rows untouched under Manual. So this adds no storage
   and no migration — it only gives the owner a way to SET what the desk could
   already hold. */
/* Movement past this many px is a drag; anything less stays a click, which is
   what keeps the double-click removal working unchanged. */
const WL_DRAG_SLOP = 6;
/* Touch has no hover state to telegraph a pick-up, and a tile that grabbed the
   gesture immediately would make the panel unscrollable. So a finger must rest
   before the drag arms; a mouse drags at once. This is a hold to PICK UP, not
   the hold-to-delete the owner rejected — the confirm-free destructive gesture
   is what they objected to, and removal still goes through a dialog. */
const WL_TOUCH_ARM_MS = 300;

const wlDrag = { on: false, armed: 0, sym: null, from: null, ghost: null, tile: null, marker: null, raf: 0, x: 0, y: 0, zone: null };

/* Transient feedback for a drag that could not be committed. The staging row
   that used to carry this is gone (owner ruling 2026-07-31), so it borrows the
   panel's own sort note — the only always-present line in the header area. */
/* `how`: 'error' draws it as one; 'hold' keeps it until the next note, for work that is still on the way. */
function wlNote(msg, how) {
  const hint = document.getElementById('wlNote');
  if (!hint) return;
  hint.textContent = msg;
  hint.hidden = !msg;
  hint.classList.toggle('is-error', how === 'error');
  hint.setAttribute('role', how === 'error' ? 'alert' : 'status');
  clearTimeout(wlNote.t);
  if (how === 'hold') return hint;
  wlNote.t = setTimeout(() => { hint.textContent = ''; hint.hidden = true; }, 4000);
  return hint;
}

/* A hand-made order can only survive under Manual — any other key re-sorts on
   the next repaint and the arrangement is gone. Rather than disable dragging
   under a sort (a dead control reads as a bug), the first drag SNAPS the sort
   to Manual and says so. The gesture is spent on the switch because the tiles
   are about to be redrawn in a different order underneath the finger. */
function wlEnsureManual() {
  if (wlSort.key === 'manual') return true;
  wlSort = { key: 'manual', dir: 1 };
  saveWlSort();
  renderWatchlist();
  wlNote('Switched to Manual so your order can stick — drag again');
  return false;
}

const wlDropZones = () => [...document.querySelectorAll('.mkt-group-tiles[data-band], #wlTrash')];

/* Which slot the pointer is over, in READING ORDER over a band that wraps (owner
   request 2026-10-04: a band is a grid of rows now, no longer ONE row scrolled
   sideways — the old comment that this was decided on X alone, and why, is
   retired with the row it was true of). A tile counts as "already passed" when
   the pointer is below its row, or level with its row and past its horizontal
   middle; the first tile that is not passed ends the count, so the slot is the
   number of leading tiles passed. Y is therefore decisive between rows and X
   within one — a pointer in the gap or the padding below the last row has
   passed every tile and drops at the END. Rects and the pointer are both in
   viewport coordinates; nothing in a band scrolls, so no correction is needed. */
function wlDropIndex(zone, x, y) {
  const tiles = [...zone.querySelectorAll('.wl-tile')].filter(t => t !== wlDrag.tile);
  let i = 0;
  for (const t of tiles) {
    const r = t.getBoundingClientRect();
    if (y >= r.bottom || (y >= r.top && x > r.left + r.width / 2)) i++;
    else break;
  }
  return i;
}

function wlClearMarker() {
  if (wlDrag.marker) wlDrag.marker.remove();
  wlDrag.marker = null;
  for (const z of wlDropZones()) z.classList.remove('wl-drop-over');
}

/* Paint the drop feedback for a pointer at (x, y): the band under it lights up and the
   insertion marker goes where a drop there would land — on the LEFT edge of the tile the
   dragged one would take the place of, or, past the last tile of a row, on that tile's
   right edge. The marker is positioned absolutely inside the tile area, so it never takes
   a grid cell and can never push a tile onto another row. */
function wlDragPaint(x, y) {
  wlClearMarker();
  const under = document.elementFromPoint(x, y);
  const zone = under && under.closest('.mkt-group-tiles[data-band], #wlTrash');
  wlDrag.zone = zone || null;
  if (!zone) return;
  zone.classList.add('wl-drop-over');
  if (zone.id === 'wlTrash') return;
  const at = wlDropIndex(zone, x, y);
  const tiles = [...zone.querySelectorAll('.wl-tile')].filter(t => t !== wlDrag.tile);
  const mark = el('div', 'wl-drop-marker');
  const zr = zone.getBoundingClientRect();
  const next = tiles[at], prev = tiles[at - 1];
  /* Slot `at` is "before `next`" — which, where `next` opens a new row, is also "after
     `prev`" at the end of the row above. The two draw in different places, so the
     POINTER decides: level with (or below) `next`'s row it is the left edge of `next`;
     still up in `prev`'s row it is the right edge of `prev`; past the last tile it is
     always the right edge of the last one. */
  let ref = next, edge = 'left';
  if (prev && (!next || (next.getBoundingClientRect().top > prev.getBoundingClientRect().top + 1
      && y < next.getBoundingClientRect().top))) { ref = prev; edge = 'right'; }
  if (ref) {
    const rr = ref.getBoundingClientRect();
    mark.style.left = (Math.round((edge === 'left' ? rr.left : rr.right) - zr.left - 1) - zone.clientLeft) + 'px';
    mark.style.top = (Math.round(rr.top - zr.top) - zone.clientTop) + 'px';
    mark.style.height = Math.round(rr.height) + 'px';
  } else {
    mark.style.left = '0px'; mark.style.top = '0px'; mark.style.height = '56px';   /* an empty band */
  }
  zone.appendChild(mark);
  wlDrag.marker = mark;
}

/* A wrapped band can be taller than the screen (a 40-tile list is eleven rows at phone
   width, the roster allows 2,000 symbols a list), and the pointer owns the drag, and a mouse
   wheel is not always to hand. Without help a slot on a row that is off screen — or in a
   band far below the grabbed tile — is unreachable inside one gesture (Codex review, PR
   #306). Holding the pointer within WL_PAGE_EDGE_PX of the viewport's top or bottom edge
   scrolls the PAGE, faster the closer to the edge, until it runs out; `wlDragPaint` is
   redone after every step because the tiles move under a STILL pointer. One rAF loop,
   running only while the pointer sits in an edge zone that can still scroll; every pointer
   move re-arms it and `wlDragEnd` cancels it. (This replaces the SIDEWAYS auto-scroll of
   the single-row band, `wlAutoScroll`/`WL_EDGE_PX`, which is gone with that row.) */
const WL_PAGE_EDGE_PX = 64, WL_PAGE_MAX_STEP = 22;
function wlPageScroll() {
  const d = wlDrag;
  d.raf = 0;
  if (!d.on) return;
  const h = window.innerHeight;
  const up = 1 - Math.min(1, Math.max(0, d.y) / WL_PAGE_EDGE_PX);        /* 0 outside the top edge zone, →1 at the edge */
  const down = 1 - Math.min(1, Math.max(0, h - d.y) / WL_PAGE_EDGE_PX);
  const push = down - up;
  if (!push) return;
  const before = window.scrollY;
  const max = Math.max(0, document.documentElement.scrollHeight - h);
  const to = Math.min(max, Math.max(0, before + Math.sign(push) * Math.max(1, Math.round(Math.abs(push) * WL_PAGE_MAX_STEP))));
  if (Math.abs(to - before) < 1) return;   /* at the end: stop until the pointer moves again */
  window.scrollTo({ top: to, behavior: 'instant' });
  wlDragPaint(d.x, d.y);
  d.raf = requestAnimationFrame(wlPageScroll);
}

function wlDragMove(ev) {
  if (!wlDrag.on) return;
  wlDrag.x = ev.clientX; wlDrag.y = ev.clientY;
  wlDrag.ghost.style.transform = `translate(${ev.clientX + 8}px, ${ev.clientY + 8}px)`;
  wlDragPaint(ev.clientX, ev.clientY);
  if (!wlDrag.raf) wlDrag.raf = requestAnimationFrame(wlPageScroll);
}

function wlDragEnd(ev, cancelled) {
  const d = wlDrag;
  clearTimeout(d.armed);
  cancelAnimationFrame(d.raf); d.raf = 0; d.zone = null;
  if (!d.on) { d.sym = null; d.tile = null; return; }
  /* A drop still delivers a `click` to the tile it started from. Without this
     stamp, arranging the panel would open a detail window on every drop. */
  wlDragClickAt = Date.now();
  const under = cancelled ? null : document.elementFromPoint(ev.clientX, ev.clientY);
  const zone = under && under.closest('.mkt-group-tiles[data-band], #wlTrash');
  const at = zone && zone.id !== 'wlTrash' ? wlDropIndex(zone, ev.clientX, ev.clientY) : 0;
  wlClearMarker();
  if (d.ghost) d.ghost.remove();
  if (d.tile) d.tile.classList.remove('wl-dragging');
  document.body.classList.remove('wl-drag-active');
  d.on = false;
  const from = d.from, sym = d.sym;
  d.ghost = null; d.tile = null; d.from = null; d.sym = null;
  wlSyncWriteControls();
  if (!zone || cancelled) return;
  const to = zone.id === 'wlTrash' ? { band: 'trash' }
    : { band: Number(zone.dataset.band), title: zone.dataset.title, idx: at };
  wlCommitMove(from, to, sym);
}

function wlDragStart(ev, tile, from, sym) {
  const d = wlDrag;
  d.on = true; d.tile = tile; d.from = from; d.sym = sym;
  tile.classList.add('wl-dragging');
  document.body.classList.add('wl-drag-active');
  /* Reveal the staging row for the duration of the drag. It is hidden while
     empty now that it no longer carries the + and 🗑 (owner ruling
     2026-07-31), and a hidden drop zone is not a drop zone — without this the
     first tile could never be staged. */
  wlSyncWriteControls();
  const ghost = tile.cloneNode(true);
  ghost.className = 'mkt-tile wl-tile wl-ghost';
  ghost.style.transform = `translate(${ev.clientX + 8}px, ${ev.clientY + 8}px)`;
  document.body.appendChild(ghost);
  d.ghost = ghost;
}

/* One move = one atomic replace-all through wlMutate, never a patch of the
   rendered payload (the desk_009 / PR #188 hazard). A cross-band move touches
   TWO lists, which is precisely why it has to be one write. */
/* ARRANGEMENT LOCK (owner request 2026-07-31). Freezes POSITION, not content:
   row order, tile order within a row, and tile moves between rows. Adding and
   removing stay available — the owner is protecting a layout they tuned, not
   freezing the roster.
   The trash is deliberately still live: dragging a tile to 🗑 is a removal, not
   a rearrangement, and removal is explicitly allowed. */
const WL_LOCK_KEY = 'wl_locked_v1';
let wlLocked = false;
try { wlLocked = localStorage.getItem(WL_LOCK_KEY) === '1'; } catch { /* private mode */ }
const saveWlLock = () => {
  try { localStorage.setItem(WL_LOCK_KEY, wlLocked ? '1' : '0'); } catch { /* private mode */ }
};

/* A band move and a drop are roster writes like any other, so they take the same turn (Codex, PR #307, fourth round: the editor's save can be
   dismissed with Escape while its RPC is still pending, leaving the panel interactive with a write in flight that `wlSplitting` knows nothing
   about). `wlWriting()` covers a split, a dialog's write, the editor's save and another move; a split keeps its own wording. */
function wlMoveRefused() {
  if (wlSplitting) { wlNote('A split is being saved — try again in a moment'); return true; }
  if (wlWriting()) { wlNote(WL_SAVING); return true; }
  return false;
}

/* Move a whole list one place. Splices inside wlMutate's callback, so the read
   and the write are ONE atomic replace-all against the authoritative roster —
   never a patch of the rendered payload, which omits unresolved symbols and can
   be an hour stale (the desk_009 / PR #188 hazard). Matched by TITLE as well as
   index so a roster that shifted under us aborts instead of moving the wrong
   row. */
async function wlMoveBand(idx, delta, btn) {
  if (wlLocked) { wlNote('Arrangement is locked'); return; }
  if (wlMoveRefused()) return;
  const cur = (wlState.payload && wlState.payload.lists) || [];
  const title = cur[idx] && cur[idx].title;
  if (title == null) return;
  const free = deskBusy(btn, 'Moving ' + title + '…');
  wlFail(null);
  const res = await wlMutate(lists => {
    const at = lists.findIndex(l => l.title === title);
    const to = at + delta;
    if (at < 0 || to < 0 || to >= lists.length) return false;
    const [moved] = lists.splice(at, 1);
    lists.splice(to, 0, moved);
    return true;
  }, 'move ' + [idx, title, delta]);
  free();
  if (!res.ok) wlFail(title, res.err || WL_CHANGED, res); else wlSaid(title, res);
}

/* A refused edit of a list says so IN that list's band, beside the control that was pressed: the panel is taller than the
   screen and its header can be far above. It is drawn into the band rather than kept, so the next repaint of the panel
   takes it away, and so does the next edit (`wlFail(null)`). With no answer (`res.again`) the panel is being read again
   meanwhile: the line is put back once after that repaint, and goes when the late answer has the panel read once more. */
const WL_CHANGED = 'That list changed — try again';
let wlFailSeq = 0;
function wlFail(title, msg, res) {
  const seq = ++wlFailSeq;
  if (res && res.again) res.again.then(shown => { if (seq === wlFailSeq) wlFailDraw(title, shown ? WL_SHOWN : msg, shown); }).catch(() => {});
  deskLate(res, null, '', (v, ok) => {
    if (seq !== wlFailSeq) return;
    if (ok) wlFailSeq++; else wlFail(title, 'The answer came late: it was refused, and nothing was changed. Try again.');
  });
  wlFailDraw(title, msg);
}
const WL_SHOWN = 'It went through after all: the list shows it.';
/* An act pressed again whose first press had done it: said in that list's band (or the panel's note, when the list has none). */
function wlSaid(title, res) { if (res.done) { wlFailSeq++; wlFailDraw(title, WL_DONE, true, true); } }
function wlFailDraw(title, msg, done, show) {   /* `show`: bring it into view wherever the page stands (he pressed in a window over it) */
  for (const n of document.querySelectorAll('#wlStrip .wl-band-err')) n.remove();
  if (title == null) return;
  const groups = [...document.querySelectorAll('#wlStrip .mkt-group')], name = g => g.getAttribute('aria-label') || '';
  const group = groups.find(g => name(g) === title) || groups.find(g => name(g).toLowerCase() === title.toLowerCase());   /* the panel's + writes "Radar" to a list called "radar" too */
  const box = group && group.querySelector('.mkt-group-tiles');
  if (!box) { const n = wlNote(msg, done ? '' : 'error'); if (show && n) n.scrollIntoView({ block: 'nearest' }); return; }
  const p = el('p', 'wl-band-err');
  p.setAttribute('role', 'alert');
  box.prepend(p);
  deskErr(p, msg, show ? null : group, done);   /* a long list: its top can be off the screen when a tile further down is moved */
}

async function wlCommitMove(from, to, sym) {
  if (!from || !sym) return;
  /* Enforced HERE, at the write boundary, not only on the controls. Every
     rearrangement — band reorder, in-band reorder, cross-band move — funnels
     through this one function, so one check covers all three however the move
     was started. Disabling buttons alone would leave the drag path open. Same
     lesson as the scheduled-ask floor, which only held once it moved out of the
     input handler and into the save. */
  if (wlLocked && to.band !== 'trash') { wlNote('Arrangement is locked'); return; }
  if (wlMoveRefused()) return;
  if (from.band === to.band && to.band !== 'trash' && from.idx === to.idx) return;   /* dropped where it started */

  /* the tile itself says it is being saved, and so does the panel's note: a drop has no button to carry it */
  const group = document.querySelectorAll('#wlStrip .mkt-group')[from.band];
  const tile = group && [...group.querySelectorAll('.wl-tile')].find(t => t.dataset.sym === sym);
  if (tile) tile.setAttribute('aria-busy', 'true');
  wlFail(null);
  wlNote('Saving…', 'hold');
  const res = await wlMutate(lists => {
    const src = wlPick(lists, from.band, from.title);
    if (!src) return false;
    const dst = to.band === 'trash' ? null : wlPick(lists, to.band, to.title);
    if (to.band !== 'trash' && !dst) return false;

    if (src) {
      const at = src.symbols.indexOf(sym);
      if (at < 0) return false;                 /* moved out from under us */
      src.symbols.splice(at, 1);
    }
    if (dst) {
      /* `to.idx` is where the insertion marker sat among the DRAWN tiles with
         the dragged one lifted out — the removal above is already accounted
         for, so it must NOT be shifted again (a forward drag landed one slot
         short, and a one-slot forward drop did nothing at all). Saved `symbols`
         also holds tickers that resolved to nothing and were never drawn, so
         count only the drawn ones to find the slot in the saved order. */
      const pl = ((wlState.payload && wlState.payload.lists) || [])[to.band];
      const drawn = pl && pl.title === to.title ? new Set((pl.rows || []).map(r => r.sym)) : null;
      const want = Math.max(0, to.idx);
      let pos = dst.symbols.length;
      for (let i = 0, n = 0; i < dst.symbols.length; i++) {
        if (drawn && !drawn.has(dst.symbols[i])) continue;
        if (n++ === want) { pos = i; break; }
      }
      dst.symbols.splice(pos, 0, sym);
    }
    return true;
  }, ['tile', from.band, from.title, sym, to.band === 'trash' ? '' : to.title, to.band, to.idx].join(' '));
  if (tile) tile.removeAttribute('aria-busy');
  wlNote('');
  if (!res.ok) wlFail(from.title, res.err || WL_CHANGED, res); else wlSaid(from.title, res);
}

/* ── split the excess into a real list (owner request 2026-10-05) ──────────────
   A band wraps onto rows below when it holds more than one row of tiles (owner
   request 2026-10-04); this makes that excess a LIST of its own — saved, named,
   draggable and deletable like any other — so "what I need to get rid of" can be
   looked at, pruned or kept apart. It is an ACTION, never automatic: how many
   tiles fit a row depends on the screen being used (26 at 1822px, 5 on a phone),
   and a split that ran at render time would let a phone carve the owner's
   roster into five-tile pieces. The count is read off the layout THIS tab is
   showing, at the moment of the click — "this widescreen", as asked.

   What moves is the tiles DRAWN below the first row, by symbol, in drawn order;
   saved symbols that drew nothing (a typo, no quote) stay where they are. The new
   list goes directly after its source, named "<name> 2" (a trailing number on a
   list whose base exists is replaced, so "Radar 2" splits into "Radar 3", never
   "Radar 2 2"), and the whole thing is ONE wlMutate replace-all. */
const WL_MAX_LISTS = 50;   /* desk_014: 'too many lists (max 50)'; titles are cut at 60 */
/* Offered only where a row holds at least this many tiles. The cut is read off the
   screen in use, so on a phone (4 a row) one tap of "Split off 56" would carve the
   owner's roster into slivers they never asked for; a widescreen is what the
   request was about, and a laptop or a tablet held sideways still clears it. */
const WL_SPLIT_MIN_ROW = 12;
/* The quote feed (desk-watchlist `MAX_SYMBOLS`) prices only the first 1,000 UNIQUE symbols across the whole roster, in roster order — keep
   this in step with it. Above that a split cannot do what it promises (Codex, PR #307, fifth round): the symbols that drew nothing stay in
   the source, ahead of the new list, so on a roster the feed cannot cover they push the moved symbols past the cap and the new list draws no
   quotes while the source draws a different set. At or below the cap everything is priced whatever the order, so nothing is at risk. */
const WL_FEED_CAP = 1000;
let wlSplitting = false;

function wlRowCapacity(box) {
  const tiles = box.querySelectorAll('.wl-tile');
  if (!tiles.length) return { cap: 0, total: 0 };
  /* offsetTop, not a bounding rect: whole pixels, relative to the band (it is
     `position: relative`), and every tile of a row shares one. */
  const top0 = tiles[0].offsetTop;
  let cap = 0;
  while (cap < tiles.length && tiles[cap].offsetTop === top0) cap++;
  return { cap, total: tiles.length };
}

function wlSplitTitle(titles, title) {
  const norm = x => String(x || '').trim().toLowerCase();
  const have = new Set(titles.map(norm));
  let base = String(title).trim();
  const m = /^(.*\S)\s+\d+$/.exec(base);
  if (m && have.has(norm(m[1]))) base = m[1];
  for (let n = 2; ; n++) {
    const suffix = ' ' + n;
    const t = base.slice(0, 60 - suffix.length).trimEnd() + suffix;
    if (!have.has(norm(t))) return t;
  }
}

/* Reveal the button on every band that wraps, with its count, and keep the
   label, the tooltip and the lock in step. Reads layout, so it runs after the
   strip is built and again when the strip's WIDTH changes (a ResizeObserver,
   below) — a band that fits one row on a widescreen wraps on a laptop. */
function wlSyncSplit() {
  const titles = (((wlState.payload && wlState.payload.lists) || []).map(l => l.title));
  document.querySelectorAll('#wlStrip .mkt-group').forEach(group => {
    const btn = group.querySelector('.wl-split');
    const box = group.querySelector('.mkt-group-tiles');
    if (!btn || !box) return;
    const { cap, total } = wlRowCapacity(box);
    const excess = total - cap;
    btn.hidden = !(cap >= WL_SPLIT_MIN_ROW && excess > 0);
    if (btn.hidden) { btn.dataset.excess = ''; return; }
    const title = group.getAttribute('aria-label') || '';
    const next = wlSplitTitle(titles, title);
    btn.dataset.excess = String(excess);
    if (btn.getAttribute('aria-busy') === 'true') return;   /* its own split is being saved: it keeps saying so */
    btn.textContent = 'Split off ' + excess;
    btn.disabled = wlLocked || wlSplitting;
    btn.setAttribute('aria-label', 'Move the ' + excess + ' stocks that do not fit on the first row of ' + title + ' into a new list, ' + next);
    btn.title = wlLocked
      ? 'Unlock the arrangement to split “' + title + '”'
      : 'Move the ' + excess + ' that do not fit this row into a new list, “' + next + '”';
  });
}

async function wlSplitBand(idx, title, btn) {
  /* Enforced HERE as well as on the button: a disabled control is a hint, the
     keyboard path and a stale render reach this function directly (the same
     reason wlCommitMove and wlMoveBand carry their own check). */
  if (wlLocked) { wlNote('Arrangement is locked'); return; }
  if (wlSplitting || wlBusy) return;
  if (wlInFlight) { wlNote(WL_SAVING); return; }
  const group = btn ? btn.closest('.mkt-group') : document.querySelectorAll('#wlStrip .mkt-group')[idx];
  const box = group && group.querySelector('.mkt-group-tiles');
  if (!box) return;
  const { cap } = wlRowCapacity(box);
  const syms = [...box.querySelectorAll('.wl-tile')].slice(cap).map(t => t.dataset.sym);
  if (!cap || !syms.length) { wlNote('Everything fits on one row'); return; }
  if (cap < WL_SPLIT_MIN_ROW) { wlNote('Open this on a wider screen to split — a row here holds only ' + cap); return; }

  /* Holds the SHARED write guard for the whole split, not only `wlSplitting`: the quick-add, remove, create and delete dialogs all
     read-modify-write the roster behind `wlBusy`, and one that started while the split's read was in flight would read the same
     version — the guard (desk_014) would then refuse whichever write finished second and a valid action would fail (Codex, PR #307).
     A drag-drop or a band move meanwhile is refused for the same reason (wlCommitMove, wlMoveBand). */
  wlSplitting = true; wlBusy = true;
  const free = deskBusy(btn, 'Splitting…');
  wlFail(null);
  let made = '', moved = 0, why = '';
  try {
    const res = await wlMutate(lists => {
      const src = wlPick(lists, idx, title);
      if (!src) { why = WL_CHANGED; return false; }
      if (lists.length >= WL_MAX_LISTS) { why = 'The desk keeps at most ' + WL_MAX_LISTS + ' lists — delete one first'; return false; }
      /* Counted on the AUTHORITATIVE roster this write is built from (never the rendered payload, which omits what drew nothing). */
      const saved = new Set(lists.flatMap(l => l.symbols)).size;
      if (saved > WL_FEED_CAP) {
        why = 'Your lists hold ' + saved.toLocaleString('en-US') + ' symbols and the quote feed prices only the first ' + WL_FEED_CAP.toLocaleString('en-US')
          + ' — remove ' + (saved - WL_FEED_CAP).toLocaleString('en-US') + ' before splitting, or the new list would show no quotes';
        return false;
      }
      const held = new Set(src.symbols);
      const mv = syms.filter(sym => held.has(sym));
      if (!mv.length) { why = WL_CHANGED; return false; }
      const gone = new Set(mv);
      src.symbols = src.symbols.filter(sym => !gone.has(sym));
      made = wlSplitTitle(lists.map(l => l.title), src.title);
      lists.splice(lists.indexOf(src) + 1, 0, { title: made, symbols: mv });
      moved = mv.length;
      return true;
    }, 'split ' + [idx, title]);
    if (res.done) wlSaid(title, res);
    else if (res.ok) wlNote('Moved ' + moved + ' to “' + made + '”');
    else wlFail(title, res.err || why || WL_CHANGED, res);
  } finally {
    free();
    /* The repaint inside wlMutate ran while this was still true, so every button
       it drew came up disabled; one more sync now that the write is over. */
    wlSplitting = false; wlBusy = false;
    wlSyncSplit();
  }
}

/* A band's wrap depends on the strip's width, so the buttons follow it. Only a
   WIDTH change matters (the strip's height changes with every repaint), which
   also keeps this from re-triggering itself. */
(function wlWatchSplit() {
  const strip = document.getElementById('wlStrip');
  if (!strip || typeof ResizeObserver !== 'function') return;
  let w = strip.clientWidth, t = 0;
  new ResizeObserver(() => {
    if (strip.clientWidth === w) return;
    w = strip.clientWidth;
    clearTimeout(t);
    t = setTimeout(wlSyncSplit, 60);
  }).observe(strip);
})();

/* Pointer wiring. Kept off the tile's own click/dblclick handlers entirely:
   a drag only begins after WL_DRAG_SLOP of movement (or a rested finger), so
   the double-click removal path is untouched. */
function wlWireDrag(tile, from, sym) {
  /* A tile's drag is the page's own, so the BROWSER's two drags are refused for it (found on iPad's Safari, S26):
     - Safari selects text under a pressed mouse as it travels, `user-select: none` on the tile or not, so one tile drag left
       a selection lying over the tiles (the per-press `selectstart` refusal below);
     - a press that lands INSIDE a selection is the start of the browser's drag of that text. Chrome cancels the pointer and
       the tile never lifts; Safari sends no cancel and no more moves, so the tile's drag stayed on with nothing reaching it. */
  tile.addEventListener('dragstart', ev => ev.preventDefault());
  tile.addEventListener('pointerdown', ev => {
    if (ev.button != null && ev.button !== 0) return;
    if (wlDrag.on) return;
    const startX = ev.clientX, startY = ev.clientY;
    wlDrag.sym = sym; wlDrag.from = from; wlDrag.tile = tile;
    const touch = ev.pointerType === 'touch';
    /* A finger must rest WL_TOUCH_ARM_MS before it can drag, so an ordinary swipe
       over the panel still scrolls the page. Arming no longer sets touch-action:
       none (owner 2026-10-25, design.md → iPhone and iPad) — it could not stop a
       pan already under way anyway, since touch-action is fixed at finger-down. */
    if (touch) wlDrag.armed = setTimeout(() => { tile.classList.add('wl-armed'); }, WL_TOUCH_ARM_MS);
    const move = e => {
      if (wlDrag.on) { wlDragMove(e); return; }
      const far = Math.hypot(e.clientX - startX, e.clientY - startY) > WL_DRAG_SLOP;
      if (!far) return;
      if (touch && !tile.classList.contains('wl-armed')) { clearTimeout(wlDrag.armed); cleanup(); return; }
      /* Snap to Manual BEFORE capturing: the snap re-renders the panel, which
         detaches this tile, and setPointerCapture on a detached node throws
         InvalidStateError. The gesture is spent either way. */
      if (!wlEnsureManual()) { cleanup(); return; }
      /* Best-effort: the drag is driven by window listeners, so a refused
         capture (pointer already released, node replaced) costs nothing. */
      try { tile.setPointerCapture(ev.pointerId); } catch { /* not fatal */ }
      wlDragStart(e, tile, from, sym);
      if (wlDrag.on) wlDragMove(e);
    };
    const up = e => { wlDragEnd(e, false); cleanup(); };
    const cancel = e => { wlDragEnd(e, true); cleanup(); };
    const key = e => { if (e.key === 'Escape') { wlDragEnd(e, true); cleanup(); } };
    const noSelect = e => e.preventDefault();
    function cleanup() {
      clearTimeout(wlDrag.armed);
      tile.classList.remove('wl-armed');
      window.removeEventListener('selectstart', noSelect);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      window.removeEventListener('keydown', key);
    }
    window.addEventListener('selectstart', noSelect);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    window.addEventListener('keydown', key);
  });

  /* Keyboard parity. A drag is pointer-only, and this desk has a keyboard path
     for every mouse gesture — Alt+←/→ moves within the band, Alt+↑/↓ moves to
     the band above or below. Removal already has one (Delete opens the dialog). */
  tile.addEventListener('keydown', ev => {
    if (!ev.altKey) return;
    const d = { ArrowLeft: -1, ArrowRight: 1 }[ev.key];
    const band = { ArrowUp: -1, ArrowDown: 1 }[ev.key];
    if (d == null && band == null) return;
    ev.preventDefault();
    if (!wlEnsureManual()) return;
    if (d != null) wlCommitMove(from, { ...from, idx: from.idx + d }, sym);
    else {
      const lists = (wlState.payload && wlState.payload.lists) || [];
      const t = from.band + band;
      if (t < 0 || t >= lists.length) return;
      wlCommitMove(from, { band: t, title: lists[t].title, idx: (lists[t].rows || []).length }, sym);
    }
  });
}

/* Show the write controls only when there is somewhere to write. They live in
   the panel header now, so nothing else gates them: `#wlTray` used to, and when
   the + and the trash moved out of it they rendered in demo against a roster
   that cannot be written — caught by S21. Both the `hidden` attribute AND a
   `[hidden] { display: none }` rule are needed, because a class selector
   setting `display` outranks the UA's default. */
function wlSyncWriteControls() {
  const canEdit = wlCanEdit();
  const lock = document.getElementById('wlLock');
  if (lock) {
    lock.hidden = !canEdit;
    lock.textContent = wlLocked ? '🔒' : '🔓';
    lock.setAttribute('aria-pressed', wlLocked ? 'true' : 'false');
    lock.title = wlLocked ? 'Arrangement locked — click to unlock' : 'Lock the arrangement';
    if (!lock.dataset.wired) {
      lock.dataset.wired = '1';
      lock.addEventListener('click', () => {
        wlLocked = !wlLocked;
        saveWlLock();
        wlSyncWriteControls();
        renderWatchlist();   /* redraw so the ↑/↓ pick up their disabled state */
      });
    }
  }
  for (const id of ['wlTrayAdd', 'wlTrash', 'wlNewListBtn']) {
    const el = document.getElementById(id);
    if (el) el.hidden = !canEdit;
  }
}

/* renderWatchlist draws the panel top to bottom: the lamp and stamp, the sort and span controls, one band per
   list (wlBand: its heading with the list controls, then its tiles), the empty and missing-symbol notes, and
   last the charts rail, whose picker lists these lists. */
function renderWatchlist(payload, lamp) {
  const lampEl = document.getElementById('wlLamp');
  const stripEl = document.getElementById('wlStrip');
  const emptyEl = document.getElementById('wlEmpty');
  const editBtn = document.getElementById('wlEditBtn');
  if (!lampEl || !stripEl) return;

  if (payload) {
    wlState.payload = payload;
    /* Demo builds for whatever is selected; live echoes what it drew. */
    wlState.range = payload.range || (DESK.mode === 'demo' ? wlTf : null);
  }
  if (lamp) wlState.lamp = lamp;
  const data = wlState.payload;
  wlLampAndStamp(lampEl);
  renderWlSort();   /* reflects the active key + direction on every render */
  renderWlTf();     /* and the active chart timeframe */

  const lists = (data && data.lists) || [];
  /* Withhold the lines whenever what we hold isn't the window now selected. */
  const pending = !!data && wlState.range !== wlTf;
  /* ONE predicate behind every write control — the ✎, the per-band +, and the
     double-click removal. They were split across two conditions, and only the
     first two followed the owner's ruling, so list create/rename/reorder/delete
     still demanded an unlock (Codex review, PR #202). */
  const canEdit = wlCanEdit();
  if (editBtn) editBtn.hidden = !canEdit;

  /* One labelled band per list, in the market strip's idiom (owner request
     2026-07-29). Every list is on screen at once — the bands ARE the
     navigation, so there are no tabs to click through. */
  stripEl.textContent = '';
  let total = 0;
  lists.forEach((l, li) => {
    total += (l.rows || []).length;
    stripEl.appendChild(wlBand(l, li, lists.length, canEdit, pending));
  });
  if (emptyEl) emptyEl.hidden = total > 0;
  wlSyncWriteControls();
  wlSyncSplit();

  wlMissingNote(data);

  /* Repaint the charts rail: its roster picker lists these lists, and the two
     feeds land independently — desk-charts usually first, so the rail's first
     render sees no watchlists at all and offers "Charts roster" alone. Without
     this the picker stayed a one-entry dropdown for the whole session unless
     something else happened to redraw the workbench. Guarded on wbState because
     the watchlist feed can also arrive before the charts one. */
  if (wbState && document.getElementById('wbSidebar')) renderWbSidebar(wbState.data);
}

function wlLampAndStamp(lampEl) {
  const lp = wlState.lamp || { cls: 'lamp--stale', text: 'Stale' };
  lampEl.className = 'lamp ' + lp.cls;
  lampEl.textContent = lp.text;
  const stampEl = document.getElementById('wlStamp');
  if (stampEl) {
    if (DESK.mode === 'demo') stampEl.textContent = 'Demo data';
    else applyLampStamp(stampEl, lp);
  }
}

function wlBand(l, li, count, canEdit, pending) {
  const group = el('div', 'mkt-group');
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', l.title);
  group.appendChild(wlBandHead(l, li, count));
  group.appendChild(wlBandTiles(l, li, canEdit, pending));
  return group;
}

function wlBandHead(l, li, count) {
  /* The list name and its + share the gutter, so they stay together when the
     band stacks on a narrow screen instead of the button drifting to the
     tiles' row. */
  /* The per-band + is gone (owner request 2026-07-31): one + in the panel
     header mints a tile into the tray, and it is dragged to whichever band it
     belongs in. Fifteen bands meant fifteen buttons doing the same job. */
  const head = el('div', 'wl-band-head');
  head.appendChild(el('span', 'mkt-group-label', l.title));
  /* ↑/↓ move the WHOLE list (owner request 2026-07-31). Buttons rather than a
     row drag: tile drag already owns the pointer inside a band, so a row drag
     would have to disambiguate "move this tile" from "move this list", and
     the tile gesture is the one used constantly. Arrows also work on touch
     with no arm-and-hold delay.
     DISABLED at the ends and when locked, never hidden — a control that
     vanishes reads as a bug, one that greys out reads as unavailable. */
  if (wlCanEdit()) {
    /* ↑/↓, NOT a bare ←/→ (and not the «/» of the column era, 2026-08-17 to
       2026-09-30). The bands stack top to bottom again, so "up" and "down" name
       the direction a list actually moves. A bare ← would still be wrong on
       any axis: it is universally read as BACK, by people and by machines
       alike — the UI crawler's back-control selector is literally
       `button:text-is("←")`, and it grabbed the control the moment that shipped
       — and ↑/↓ are in no such selector. The labels keep
       "earlier"/"later": they describe a position in the order without
       committing to a direction, and stay true however the lists are laid out.
       `wlMoveBand` itself has never changed. */
    const mk = (glyph, delta, off) => {
      const b = el('button', 'wl-move', glyph);
      b.type = 'button';
      b.setAttribute('aria-label', 'Move ' + l.title + (delta < 0 ? ' earlier' : ' later'));
      b.disabled = off || wlLocked;
      b.addEventListener('click', () => wlMoveBand(li, delta, b));
      return b;
    };
    head.appendChild(mk('↑', -1, li === 0));
    head.appendChild(mk('↓', 1, li === count - 1));
    /* Delete the WHOLE list (owner request 2026-08-01), GATED ON THE LOCK
       (owner ruling the same day, revising the first cut). The lock had been
       read as position-only — "adding and removing stay available" — and
       delete was left ungated behind its confirm dialog. The owner's ruling
       draws the line differently, and by the more defensible reading: losing
       a whole list is not the same kind of act as removing one tile, so the
       lock now covers it. Adding a list stays available; only destruction is
       behind the lock.
       DISABLED rather than hidden, like the ↑/↓ beside it — a control that
       vanishes reads as a bug, one that greys out reads as unavailable. */
    const del = el('button', 'wl-del', '×');
    del.type = 'button';
    del.setAttribute('aria-label', 'Delete the list ' + l.title);
    del.disabled = wlLocked;
    del.title = wlLocked
      ? 'Unlock the arrangement to delete “' + l.title + '”'
      : 'Delete “' + l.title + '”';
    del.addEventListener('click', () => openWlDelList(li, l.title, del));
    head.appendChild(del);
    /* "Split off N": move what does not fit on the first row into a REAL list
       below this one (owner request 2026-10-05: "make the excess a real second
       list"). Born hidden — whether a band wraps is a question about layout,
       so `wlSyncSplit()` reveals it once the band is on screen and found to
       have a second row, and again whenever the strip's width changes. */
    const split = el('button', 'wl-split', 'Split off');
    split.type = 'button';
    split.hidden = true;
    split.addEventListener('click', () => wlSplitBand(li, l.title, split));
    head.appendChild(split);
  }
  return head;
}

function wlBandTiles(l, li, canEdit, pending) {
  const rows = l.rows || [];
  const box = el('div', 'mkt-group-tiles');
  /* Drop target identity. The title rides along so wlPick() can still refuse
     a write when the roster moved under us — position alone was the PR #196
     bug, and a drop is just another read-modify-write. */
  if (canEdit) {
    box.dataset.band = String(li);
    box.dataset.title = l.title;
  }
  /* Sorting only changes the DRAW order. `rows` arrives in the saved order,
     so Manual needs no work and switching back to it is just this loop
     without a comparator. */
  /* Under Manual the draw order IS the saved order, so a tile's position in
     this loop is its index in `symbols` — which is what makes a drop
     addressable. Under any other key it is not, which is why a drag snaps the
     sort to Manual before it will move anything. */
  /* An empty list would otherwise draw as a bare label over a zero-height
     box — it reads as a rendering fault rather than as a list with nothing
     in it yet, and it gives a drag no target to aim at. The hint reserves a
     tile's worth of height and says what the band is for. */
  /* SAVED symbols, not drawn rows, decide what this says. A list whose every
     ticker is a typo (or past the fetch cap) keeps them in `symbols` and has
     no `rows` at all — calling that "Empty" would contradict the missing-
     symbol warning directly below, which is naming the very tickers it holds.
     And the drag invitation is only offered when a drag would actually be
     accepted: wlCommitMove refuses every non-trash move while the
     arrangement is locked, so under a lock this stays plain (Codex review). */
  if (!rows.length) {
    const saved = (l.symbols || []).length;
    box.appendChild(el('span', 'wl-band-empty',
      saved ? 'No quotes for its ' + saved + ' symbol' + (saved === 1 ? '' : 's')
        : (canEdit && !wlLocked ? 'Empty — drag a tile here' : 'Empty')));
  }
  wlSortRows(rows).forEach((r, ri) => {
    const tile = wlTile(r, pending);
    if (canEdit) {
      wlWireRemove(tile, r.sym, li, l.title);
      wlWireDrag(tile, { band: li, title: l.title, idx: ri }, r.sym);
    }
    /* Outside the canEdit gate on purpose: opening a detail window READS a
       symbol, so it is not an edit and must not depend on one being possible.
       canEdit is passed only to decide whether the open waits for a possible
       double-click — see wlWireOpen. */
    wlWireOpen(tile, r.sym, canEdit);
    box.appendChild(tile);
  });
  return box;
}

function wlMissingNote(data) {
  /* Unknown tickers, named. A pasted broker table split on whitespace can turn
     "BRK B" into BRK + B — both look like real symbols, so the only honest
     signal the owner gets is which ones the feed couldn't resolve. */
  const missEl = document.getElementById('wlMissing');
  if (missEl) {
    const miss = (data && data.missing) || [];
    /* the owner's lists could not be read, so the feed fell back to the ones committed with the site */
    const builtIn = !!data && data.source === 'config' ? 'Your saved lists could not be read: these are the built-in ones. ' : '';
    missEl.textContent = builtIn + (miss.length
      ? (miss.length === 1 ? 'No quote found for ' : 'No quotes found for ') + miss.join(', ') + ' — check the spelling in Edit.'
      : '');
    missEl.hidden = !miss.length && !builtIn;
  }
}

/* Watchlists loader. Demo seeds from the committed bootstrap roster (read
   client-side, same as the widget config); live pulls the batched quote feed.
   A failure lamps the panel Stale and keeps the last good render — never
   fabricated rows (live is real-data-or-nothing). */
async function loadWatchlist(force) {
  if (DESK.mode === 'demo') {
    try {
      const cfg = await fetchPublic('config/watchlists.json');
      renderWatchlist(buildDemoWatchlist(cfg.lists || [], wlTf), { cls: 'lamp--demo', text: 'Demo' });
      if (lyData) renderLayers();   /* the Strategies Chart's watchlist picker reads these lists */
    } catch {
      renderWatchlist({ ok: true, lists: [] }, { cls: 'lamp--demo', text: 'Demo' });
    }
    return;
  }
  if (!DESK_DB.url) return;
  const asked = wlTf;
  let out;
  try {
    out = await deskWatchlist(force, asked);
  } catch {
    renderWatchlist(null, { cls: 'lamp--stale', text: 'Stale' });
    return;
  }
  /* Two switches in quick succession race: a 5Y sweep is slower than a 1D
     cache hit, so the older reply can land last and repaint every tile with
     the wrong window under the right label. The feed echoes what it drew, so
     drop anything that isn't the range still selected. */
  if (wlTf !== asked) return;
  wlShow(out, asked);
}
function wlShow(out, asked) {
  if (out && out.range && out.range !== asked) return;
  /* Version skew (Codex review, PR #195). Pages publishes automatically but
     the edge function is deployed by hand, so between a merge and that deploy
     the PREVIOUS desk-watchlist is live — and it ignores `range` entirely,
     answering a 5Y request with a perfectly successful 1D payload that has no
     `range` field. Rendering that would put today's line under a 5Y label,
     which is exactly the class of quiet mislabelling this panel keeps getting
     bitten by. A missing `range` on a non-1D ask means the backend predates
     the control, so refuse it. */
  if (out && out.ok && !out.range && asked !== '1d') {
    renderWatchlist(null, { cls: 'lamp--stale', text: 'Stale' });
    return;
  }
  if (out && out.ok) {
    wlSeen(out.lists || []);
    /* Price-bound lamps read EOD + "at close" the moment the regular session
       ends — correct for every other panel, wrong here: this feed keeps
       quoting through pre/post, so an EXT price would sit beside an "at
       close" stamp (Codex review, PR #188). Only relax it when BOTH hold —
       we're inside the 4am–8pm window AND rows really carry extended prints.
       Yahoo still returns last night's postMarketPrice at 2am, so the clock
       alone would lie. */
    const anyExt = (out.lists || []).some(l => (l.rows || []).some(r => r.ext));
    const streaming = anyExt && extendedSessionOpen();
    renderAfterFetch(() => renderWatchlist(out, liveLampFor(out.generatedAt, out.asOf, !streaming)));
  } else renderWatchlist(null, { cls: 'lamp--stale', text: 'Stale' });
}
/* The lists as another device left them (core/live.js): the first question of every round has just read them, and the tiles
   are asked for again only when they are not the lists on the screen. The charts' ROSTER column is drawn with them. */
const wlAsked = { lists: '', got: '', at: 0 };   /* what the feed made of the lists it was last asked for: should it differ (it falls back to its own list when its read fails), it is asked again only after WL_DIFFER_MS */
const WL_DIFFER_MS = 300_000;
const wlNamed = lists => JSON.stringify((lists || []).map(l => [l.title, l.symbols || []]));
liveJoin({
  data: ['watchlists'], area: '.area-watchlist', held: () => wlWriting() || livePressIn('#wbSidebar'), now: () => wlState.payload,
  read: async first => {
    const lists = wlNamed(first.lists), shown = wlNamed(wlState.payload && wlState.payload.lists), range = wlTf;
    if (lists === shown || (wlAsked.lists === lists && wlAsked.got === shown && Date.now() - wlAsked.at < WL_DIFFER_MS)) return {};
    const out = await deskWatchlist(true, range);
    if (!out || !out.ok) return null;
    Object.assign(wlAsked, { lists, got: wlNamed(out.lists), at: Date.now() });
    return { out, range };
  },
  show: ({ out, range }) => {
    if (!out || range !== wlTf) return;
    const key = n => [(n.closest('.mkt-group') || { getAttribute: () => '' }).getAttribute('aria-label'), n.dataset.sym || n.className].join(' ');
    liveKeepFocus(document.getElementById('wlStrip'), key, () => wlShow(out, range));
  },
});
