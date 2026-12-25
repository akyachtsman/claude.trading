# Watchlists panel

The Watchlists panel's tile / band rendering, placement, display rules and chart timeframe (`renderWatchlist`, `wlTile`, `#wlTf`; scenarios S20, S26, S27, S41, S42).

- **Watchlists panel** (`renderWatchlist()` + `wlTile()` + the editor, owner
  request 2026-07-29) — multiple named lists, unbounded symbols each.
  **Rendered as TILES, not a table** (owner request the same day, after seeing
  the table). The band/tile chrome is the shared `.mkt-group`/`.mkt-tile` CSS in
  `styles/layout.css`; `.wl-strip` widens it for a full-page panel.
  **EACH LIST IS A BAND, AND A BAND NEVER SCROLLS SIDEWAYS** (owner requests
  2026-09-30, "I need each of the watch list to go back to displaying horizontal.
  I don't like the vertical anymore.", and 2026-10-04, "shrink the watch list as
  much as possible, but keep all the data still intact. I want to cap the number
  of stocks to this widescreen to fit it so I don't have to scroll back and forth.
  And if there's any excess, just create another watch list below it so I can see
  what I need to get rid of."). Bands stack top to bottom, ONE per list, each the
  full width of the panel; inside a band the head (list name + its controls) is a
  fixed 84px block on the LEFT and the tiles fill a GRID to its right whose rows
  wrap: the tiles that fit the width make row one, **the excess is the next row
  BELOW it** — the "other watch list underneath" — so a long list is seen,
  counted and pruned in full. **This WITHDRAWS three earlier rulings**:
  2026-08-17 ("each category is a COLUMN"), 2026-08-20 ("the columns are PAGED,
  not scrolled") and 2026-07-29 (one row per list, scrolled sideways under an
  always-visible bar; its 76px tile and the edge auto-scroll that serviced it).
  The **markup never changed** through any of it — `.mkt-group` >
  `.wl-band-head` + `.mkt-group-tiles` — because drag-to-arrange, quick add,
  double-click removal, the detail window and create/delete all hang off it; only
  the CSS display of the tile area changes.
  The excess is NOT a second list in the roster: no write happens and
  `desk_watchlists` is untouched; it is the same list drawn on further rows.
  Load-bearing, each with the failure it prevents:
  - **The tile area is a GRID, not a scroller**: `.wl-strip .mkt-group-tiles` is
    `display: grid; grid-template-columns: repeat(auto-fill, minmax(var(--wl-tile-w),
    1fr)); overflow: visible; position: relative; padding: 0 1px 1px 0`, with
    `--wl-tile-w: 60px` on `.wl-strip`. `auto-fill` packs as many columns as the
    band's width holds and `1fr` shares the few leftover pixels evenly, so every
    band has the SAME column width and its right edge is flush; a flex wrap would
    stretch or ragged-end its last line. **There is no `overflow-x: scroll`, no
    `::-webkit-scrollbar` rule and no `overscroll-behavior-x`** — nothing in a band
    scrolls (S42), so the old 8px always-visible bar, the `scrollbar-width`
    trap that disabled it from Chrome 121, and the back-navigation guard all went
    with the row. (Do NOT write the max as a definite `minmax(60px, 80px)`:
    `auto-fill` counts columns by the MAX when it is definite, so it would pack
    fewer, wider columns.) `overflow: visible` and the 1px right/bottom padding pay
    for the seam overlap below. The empty-list placeholder (`.wl-band-empty`)
    spans every column (`grid-column: 1 / -1`) and keeps a tile's height so an empty
    band is still a drop target.
  - **`.wl-tile` is a grid item, 60px at its narrowest** (it was `flex: 0 0 76px`,
    64px tall; it is ~62–66px wide and 57px tall now). Its `margin: 0 -1px -1px 0`
    overlaps neighbouring borders so a seam is one line, not two; it is written at
    THREE classes of specificity (`.wl-strip .mkt-group-tiles .wl-tile`) because the
    shared `.mkt-tile + .mkt-tile { margin-left: -1px }` would otherwise pull only
    the second tile of each row left. Padding is 3px, so a tile has 52px of usable
    width.
  - **The size is held by the TYPE, never by clipping.** `wlTile()` sets a length
    tier from the formatted string, because CSS cannot branch on text length: the
    price is 11px, `is-long` (8 chars, `1,234.56`) 10px, `is-xlong` (9) 9px,
    `is-xxlong` (10, `123,456.78`) 8px and `is-xxxlong` (12, `1,234,567.89`) 7px
    (an 11- or 13-character price cannot occur: two decimals, a comma every three
    digits); the change pill is 11px (6 chars, `+0.54%`), `is-long` (7, `-24.21%`)
    10px, `is-xlong` (8, `+100.50%`) 9px, `is-xxlong` (9, `+1234.56%`) 8px and
    `is-xxxlong` (10, `+12345.67%`) 7px; **the TICKER is the biggest thing on the tile**
    (owner 2026-10-06: "remove all the ext in the symbols and just make their fonts
    bigger" — it was 8px beside an 11px price): 12px up to 5 characters, `is-long` 10px for
    6-7 (`BTC-USD`), `is-xlong` 8px from 8, set by `wlTile()` from the symbol's length, and
    below that it wraps (`overflow-wrap: anywhere`) rather than shrinking further (Plex Sans
    capitals advance ~0.66em: 5 characters at 12px ~41px of the 52px a tile leaves, 7 at
    10px ~46px, 10 at 8px ~53px, which is the one that wraps; S27 asserts the three sizes
    and that a ticker of up to 7 characters stays on one line in the narrowest column). Plex Mono and
    the usual fallbacks advance ~0.6em a character (0.62 taken for safety), a tile
    leaves 52px, and every PRICE tier stays under ~49px at 0.62em (48 / 48 / 46 / 49).
    **A pill carries 4px of padding of its own** (`padding: 0 2px`), so its TEXT is
    held to ~45px (the pill tiers land at 42 / 42.5 / 42.5 / 41 at 0.62em): PR #306's
    first cut counted the text alone, a 7-character pill at 11px filled the 50px of a
    worst-case tile with 0.6px to spare, and **CI's Chromium drew it wider than the
    sandbox's** (desktop and mobile-chrome failed, with WebKit passing) — the second
    CI failure of the PR, after the 12-character price. S27 therefore asserts
    **headroom** (`pillSlack` ≥ 2px in the narrowest column), not only containment,
    because containment passed locally on the very build CI rejected.
    **The first cut of PR #306 got this wrong and CI caught it**: the 12-character
    price was put at 8px on "12 at 8px = 54px, against 52" — arithmetic that
    already said it overflowed — and clipped by ~2px against the real font, while
    the sandbox run passed (it reads whatever font has loaded, and the web fonts
    arrive lazily). S27 now waits for the fonts, builds ten worst cases through
    `wlTile` itself, pins them in a scratch band **two pixels narrower than the
    narrowest column the grid draws**, and compares `scrollWidth` to `clientWidth`
    with ZERO tolerance — scroll and client widths are whole pixels, so the old
    "+ 1" hid a price clipped by up to a pixel. A tier that fits by a hair now fails
    in the sandbox rather than on CI. **There is no EXT badge any more** (owner 2026-10-06): a row flagged `ext` draws
    nothing beside its ticker, and the print is said in words instead — `Extended-hours
    price` leads the tile's tooltip and accessible name. **The CLOSE badge is gone too**
    (owner 2026-10-06: "remove close just as you have removed ext in the same places"): an
    index once the bell has rung draws nothing beside its ticker and says `Closing price` in
    the same tooltip and accessible name (never during the session — `^VIX` moves live). The
    `.wl-mark` class and both of its CSS rules were deleted, so a ticker of up to 7 characters,
    an index included, stays on one line and the ~8px of extra row height the badge cost
    (`^GSPC CLOSE` dropped it under the 12px ticker) is gone.
  - **The empty cells of a part-filled last row are part of the drop zone** (the
    zone is the whole grid box); a pointer there, level with the last row, is
    past every tile in it and drops at the END.
  - **Under 640px the band stacks**: head above the tiles, the tile grid the full
    width of the band and wrapping there too (four columns at 390px). The shared
    `.mkt-group` goes to `flex-direction: column` there, where `flex: 1 1 0` on the
    tile area would set a ZERO HEIGHT basis and collapse the band to its padding
    (Codex review, PR #190), so the stacked block resets it to `flex: 0 0 auto`, and
    the head's fixed 84px resets to its content height.
  - **"Split off N" turns the wrapped excess into a REAL list** (owner request
    2026-10-05: "make the excess a real second list", after the first cut drew the
    excess as rows of the same list). A band that wraps carries a labelled button
    on its own line under the name; it moves the N tiles DRAWN below the first row
    into a new saved list directly after it. Full rules in
    `watchlist-roster-and-writes.md` (*Split the excess into a real list*). Here:
    the button is born `hidden` and `wlSyncSplit()` reveals it after layout (it
    reads `offsetTop`, so it cannot be known at build time) and again whenever the
    strip's WIDTH changes (a `ResizeObserver`, width only, 60ms debounce) — a band
    that fits one row on a widescreen wraps on a laptop, and the count follows.
    It is offered only where a row holds `WL_SPLIT_MIN_ROW` (12) or more tiles.
  - **Sort keys** (`#wlSort`: Saved · A–Z · Price · % Change; `wlSort`, persisted in
    `wl_sort_v1`). A sort orders the tiles WITHIN each list, never across lists.
    Price and A–Z read numerically — ↑ is ascending, cheapest / A first. **% Change
    reads in MOVES** (owner 2026-10-05: "sorted by percent gain and percent loss",
    after a correct Price sort looked "not working" because the green and red pills
    mixed under it — day change is not price): its FIRST click is the biggest
    GAINERS first, ↑ means up-movers first and ↓ down-movers first, so internally its
    `dir` is -1 on the first click (the comparison sign still orders the largest value
    first) while the arrow is flipped for display. A row with no figure sinks to the
    bottom in both directions. A drag snaps the sort to Manual (`wlEnsureManual`).
    S62 reads the DRAWN tiles per list.
  - **Drag: the slot is read in READING ORDER** (`wlDropIndex(zone, x, y)`): a tile
    is "passed" when the pointer is below its row, or level with its row and past its
    horizontal middle, and the slot is the number of LEADING tiles passed — so Y
    picks the row and X the place along it, and a pointer below every row or past the
    last tile is the end. (The single-row design decided the slot on X ALONE, because
    a Y comparison counted every tile as passed once the pointer sat on the row's own
    scrollbar; a wrapping band has no scrollbar and several rows, and X alone would
    always answer with the first row.) Y still picks WHICH band, via the drop zone
    under the pointer. S26 drops onto the third tile of a row, onto the first tile of
    the SECOND row, and past the last tile.
  - **Drag: the browser's own two drags are refused on a tile** (`wlWireDrag`, 2026-12-25). Safari
    selects text under a pressed mouse as it travels, whatever `user-select` says, so a tile drag
    left a selection over the tiles; and a press inside a selection starts the browser's drag of
    that text (Chrome: `pointercancel`, the tile never lifts; Safari: no cancel and no more moves,
    the tile's drag stays on). A tile cancels `dragstart`, and `selectstart` for as long as a
    press is being followed. S26 forces the case (a selection over the panel, a 400 ms rest).
  - **Drag: the insertion marker is ABSOLUTE**, positioned by `wlDragPaint` with
    `left/top/height` inside the tile area (`position: relative`): on the left edge
    of the tile the drop would precede, or — past the last tile, or where the pointer
    is still in the row above a tile that opens a new row — on the right edge of the
    previous one. As a grid cell it would take a column and push the last tile of a
    full row onto the next row at every pointer move; the old 3px flex child could
    also nudge the row's scroll width, which is what made the edge auto-scroll loop
    (now moot).
  - **Gone with the row: the SIDEWAYS edge auto-scroll** (`wlAutoScroll`, `WL_EDGE_PX`
    56, `WL_EDGE_MAX_STEP` 24, added after Codex's review of PR #294). It existed
    because the pointer owns a drag and a row's scrollbar cannot be used at the same
    time; a wrapping band has every slot of a row on screen. S26 asserts
    `typeof wlAutoScroll`/`WL_EDGE_PX` are `undefined`.
  - **A drag within `WL_PAGE_EDGE_PX` (64) of the viewport's top or bottom edge
    scrolls the PAGE** (`wlPageScroll`, `WL_PAGE_MAX_STEP` 22; Codex review of
    PR #306). A wrapped band can be taller than the screen — a 40-tile list is eleven
    rows at phone width and the roster allows 2,000 symbols a list — and the pointer
    owns the drag (an armed tile kept `touch-action: none` until 2026-10-25, when the
    owner's iPhone rule removed it), and without this a slot on an off-screen row,
    or in a band far from the grabbed tile, could not be reached inside one gesture.
    Faster the nearer the edge; `wlDragPaint` is redone after every step because the
    tiles move under a STILL pointer; one rAF loop (`wlDrag.raf`) that runs only while
    the pointer sits in an edge zone that can still scroll, is re-armed by every pointer
    move and cancelled in `wlDragEnd`. `window.scrollTo({ behavior: 'instant' })`, so a
    smooth-scroll setting cannot fight the per-frame step. The consequence for tests: a
    drag aimed within 64px of an edge scrolls the page, so S26 aims every drag at
    least `SAFE` (84px) inside the viewport and says why.
  - **Removed for good, not dormant**: `wlSyncPaging`, `attachPaging`, the ▲/▼
    `.wl-page-bar`/`.wl-page` footer and its CSS, the drag-rests-on-▼ stepping
    (`WL_DRAG_STEP_MS`, `wlDragStepAt`, `_wlStep`), the resize listener that
    re-measured overflow, the `max-height` caps on the column, and (2026-10-04) the
    sideways auto-scroll. S42 asserts no pager markup and
    `typeof wlSyncPaging === 'undefined'`.
  The reorder controls are **`↑`/`↓`, NOT a bare `←`/`→`/`‹`**. The bands stack top
  to bottom, so up/down names the direction a list actually moves. (They were
  `«`/`»` from 2026-08-17 to 2026-09-30, when the lists sat side by side; before
  that `↑`/`↓`.) A bare `←` on a button is read as BACK by people and machines
  alike on any axis: the UI crawler's back-control selector is literally
  `button:text-is("←")`, and it grabbed the control the moment that shipped,
  failing the NAV scenario on a disabled first-list arrow. `‹` is in that selector
  too; `↑`/`↓` are in none. The aria-labels are "Move X earlier/later", which
  describes a position in the order and stays true however the lists are laid
  out. S41 asserts every control is `↑`/`↓` and none is a back arrow.
  **The panel sits FULL-WIDTH DIRECTLY BELOW the Stochastic charts panel, above the
  heatmap** (owner request 2026-10-06: "move the stochastic chart up above the
  watchlists"). It sat directly ABOVE the charts from 2026-08-17 — before that it was
  a column inside `.top-band`. The markup was MOVED (the `.wl-area` block now follows the
  `.area-charts` section in `index.html`), not reordered with CSS `order`, so the reading
  order matches the page, as the accounts section's move did. Nothing in the CSS changed:
  the 0.5in seams still collapse into one (`.area-charts` ends in a 0.5in margin that meets
  `.wl-area`'s 0.5in top margin; `.wl-area`'s bottom margin is 0 because `.heat-panel`'s
  0.5in top margin is the seam below it). It full-bleeds like `.area-charts` and joins the
  shell cap's opt-out list, since a capped, centred panel sitting beside a full-bleed one
  reads as a misalignment rather than a margin. S41 asserts the order (the panel's top is at
  or below the charts panel's bottom) and the shared left edge. That move also **deleted** the top band's
  out-of-flow arrangement (see below) rather than porting it.
  Every list renders at once, so **the bands ARE the navigation** and there are
  no tabs. A tile shows ticker / last / day-% pill; bid, ask, volume and the long
  name move to its `title` tooltip rather than being dropped. A long price steps down a
  size tier (it never wraps and never clips).
  **This panel replaced the market strip** (owner ruling 2026-07-29). The strip
  was a left-column stack of the same labelled bands — Global & income, Macro,
  US sectors, Industry & metals, Treasuries — fed by `desk-market`. Once
  Watchlists carried those same categories with live prices and a per-tile
  sparkline, the strip was the same information twice, so it was removed
  (markup, `MKT_BANDS`/`renderStrip`/`mktTile` in `app.js`, and its `.market-strip`
  layout rules; the shared tile chrome stays because this panel uses it, and the
  4-tile row cap went with the strip that needed it). `desk-market` itself is
  untouched — the Markets window's index tiles and sector grid still read from
  it, as does the assistant's market context. With the strip's column freed,
  `.top-band > .col-markets` went 420 → 860px so Markets and Ask-the-desk split
  the row about evenly instead of leaving Ask stretched across dead space.
  **The watchlist change pill reads at the PRICE's size** (`.wl-pct`, owner
  request 2026-08-21: "bigger, but try to not resize the boxes"). It was the
  smallest thing on a tile whose whole job is to show a move. It was 12px on the
  76px tile; at the 60px grid column of 2026-10-04 it is 11px beside the price's
  11px, and a longer figure steps down a tier (`is-long` … `is-xxxlong`, above) so
  the widest real value still sits inside the 52px of usable width with nothing
  clipped (S27 guards exactly this, against worst cases built by `wlTile`).
  **`Radar` is the inbox list** (owner request 2026-07-30): the panel-header `+`
  routes every new symbol there rather than asking which list, and it is dragged
  onward from there. It is an ordinary row in `desk_watchlists` — nothing in the
  code creates or protects it — so it can be renamed or deleted like any other.
  **An empty list still renders as a full band**: a placeholder sized to one
  tile, so it keeps its shape and stays a drop target instead of collapsing to a
  bare label that reads as a rendering fault. The copy comes from the SAVED
  symbols and the lock state, never from the drawn rows — a list whose every
  ticker is unresolved has rows `[]` but symbols, and calling that "Empty" would
  contradict the `#wlMissing` warning naming those very tickers; and the drag
  invitation is withheld under the lock, since `wlCommitMove` refuses every
  non-trash move there.
  **A drop commits at the index the insertion marker showed** (audit 2026-09-29): a
  forward same-band drop landed one slot short (a one-slot drop did nothing)
  because the code shifted an index that was already post-removal; the marker math,
  `wlCommitMove` and Alt+Arrow now share one computation, which also counts
  unresolved symbols.
  **Two display rules, both from the 2026-07-29 extended-hours ruling** (the first
  amended 2026-10-06): a tile SAYS its price's session, in its tooltip and accessible
  name and no longer with a badge — `Closing price` for an index whose session has ENDED
  (indices have no extended session; during regular hours their price is live and the
  tile says nothing), `Extended-hours price` for a pre/post print. Both badges were
  REMOVED 2026-10-06 (owner: "remove all the ext in the symbols and just make their fonts
  bigger", then "remove close just as you have removed ext in the same places"), so
  nothing sits beside a ticker (see the tile-shape notes above). And Change %
  always measures from the
  PRIOR CLOSE including extended hours, so one number means the same thing all
  day and all evening. The wording is plain text (gain/loss colour is
  P&L-only). Unresolved tickers render in `#wlMissing` rather than vanishing:
  splitting a pasted table on whitespace turns "BRK B" into BRK + B, both of
  which *look* like tickers, so naming what didn't resolve is the only honest
  signal. A tile whose post print arrives with no post-% shows NO percentage rather
  than the regular move beside an after-hours price (audit 2026-09-29).
    **Chart timeframe** (`#wlTf` / `renderWlTf()`, owner request 2026-07-30) — a
  segmented 1D/1M/3M/6M/1Y/2Y/5Y control beside the sort, panel-wide (per-list
  spans would make two tiles incomparable) and persisted in `localStorage`
  (`wl_tf_v1`). It sets the window each tile's SPARKLINE draws and nothing else:
  the Change % pill stays the prior-close move per the 07-29 ruling, so one
  number keeps one meaning regardless of a control elsewhere in the header. The
  token is validated server-side against `WL_RANGES` and never interpolated into
  the upstream URL — `desk-watchlist` is anon-callable, so a query param must not
  reach Yahoo. Each range is a separate cache slot + single-flight (two ranges
  are two different bodies), the payload echoes `range` so a slow 5Y reply can't
  repaint tiles after the owner has switched away, and `buildSpark`'s pre/post
  special-casing is gated to intraday (on a multi-day series the pre-market
  rewrite would discard a year of history to draw a two-point line).

## From `CLAUDE.md` (moved verbatim 2026-12-13)

The map summary and load-bearing rules that `CLAUDE.md` carried for this topic until the one-layout move (claude.directives #529).

### Map summary

- **Watchlists panel** (`renderWatchlist()` + `wlTile()` + the editor) — named lists rendered
  as TILES, each list a BAND (name and controls on the left, a grid of tiles that WRAPS onto
  rows below — nothing scrolls sideways; a wrapped band's "Split off N" button makes the excess a
  REAL saved list directly below it), full-width directly BELOW the Stochastic charts panel (owner 2026-10-06:
  "move the stochastic chart up above the watchlists" — it sat above the charts from 2026-08-17 to then) and above the heatmap.
  The roster lives in `desk_watchlists`, NOT in this repo.
  - Rendering, placement, display rules, chart timeframe (`#wlTf`):
    → details: `docs/architecture/watchlists-panel.md`
  - Roster storage and writes — replace-all is version-guarded (`desk_014`); `wlMutate()` =
    authoritative read → mutate → replace-all; delete is gated on `wlLocked`, create is not;
    "Split off N" (`wlSplitBand`) is an owner-triggered write, never automatic:
    → details: `docs/architecture/watchlist-roster-and-writes.md`
  - Quick add, double-click remove, single-click detail window — `.wl-tile` keeps
    `touch-action: manipulation`; the detail open is deferred by `WL_CLICK_MS` and cancelled
    by `dblclick`:
    → details: `docs/architecture/watchlist-detail-and-quick-edit.md`

### Load-bearing rules

- Each watchlist is a BAND with the markup unchanged (`.mkt-group` > `.wl-band-head` + `.mkt-group-tiles`) and a band NEVER scrolls sideways (owner 2026-10-04: "cap the number of stocks to this widescreen to fit it … if there's any excess, just create another watch list below it so I can see what I need to get rid of", which WITHDREW the 2026-07-29 one-scrolling-row rule): `.mkt-group-tiles` is a GRID, `repeat(auto-fill, minmax(var(--wl-tile-w), 1fr))` with `--wl-tile-w: 60px` on `.wl-strip`, `overflow: visible`, `position: relative` — NO `overflow-x: scroll`, NO `::-webkit-scrollbar` rules, NO `overscroll-behavior-x`, and the excess wraps onto rows BELOW; the head is a fixed 84px block on the left; `.wl-tile` is a grid item (60px column, stretched a few px), NOT `flex: 0 0 76px`, with a `margin: 0 -1px -1px 0` seam overlap at three-class specificity (`.mkt-tile + .mkt-tile` would pull only the second tile of each row), and what holds the size is that the TYPE steps down by string length instead of the box growing (price `is-long`/`is-xlong`/`is-xxlong`/`is-xxxlong` for 8/9/10/12 characters, pill `is-long`/`is-xlong`/`is-xxlong`/`is-xxxlong` for 7/8/9/10 characters, the TICKER 12px up to 5 characters / `is-long` 10px for 6-7 / `is-xlong` 8px from 8 (owner 2026-10-06: "remove all the ext in the symbols and just make their fonts bigger" — it was 8px; a ticker of up to 7 characters stays on ONE line); every price tier under ~49px of the 52px a tile leaves, taken at 0.62em, and every pill tier's TEXT under ~45px because the pill carries 4px of padding of its own (S27 asserts 2px of HEADROOM, not just containment); there is NO session badge on a ticker any more, neither EXT nor CLOSE (owner 2026-10-06: "remove all the ext in the symbols", then "remove close just as you have removed ext in the same places"; the extended-hours print is said in the tile's tooltip and accessible name, `Extended-hours price`, and an index after the bell says `Closing price` the same way — never during the session, when its price is live), so the `.wl-mark` class and its CSS are gone and a ticker of up to 7 characters, an index included, stays on ONE line); the drop marker is ABSOLUTE (a grid cell would reflow the tiles) and a drop's slot is read in READING ORDER (`wlDropIndex(zone, x, y)`: Y picks the row, X the place along it, a pointer below every row or past the last tile is the END); the SIDEWAYS auto-scroll (`wlAutoScroll`, `WL_EDGE_PX`) is deleted, not dormant — a wrapped band can be taller than the screen and the pointer owns the drag (an armed tile no longer sets `touch-action: none`, 2026-10-25), so a drag within `WL_PAGE_EDGE_PX` (64) of the viewport's top/bottom edge scrolls the PAGE instead (`wlPageScroll`, one rAF loop re-armed by every pointer move, cancelled in `wlDragEnd`, `wlDragPaint` redone per step; Codex review, PR #306); reorder controls are `↑`/`↓`, NEVER a bare `←`/`‹` (the UI crawler's back selector grabs them); there is no paging. → `watchlists-panel.md`
