# Project-Specific Coding Standards — full record

Moved verbatim from `CLAUDE.md` on 2026-12-13 (the one-layout move, claude.directives #529). The outline that sessions read is `.main/CODING.md`; this file keeps the full text, measurements and history.

- **Live mode is REAL DATA OR NOTHING (owner ruling 2026-07-22):** no panel
  may ever render demo/fabricated data while `DESK.mode !== 'demo'` — a feed
  failure shows a blank/empty state with a STALE lamp and a fast retry
  (visibility-aware), or keeps the last good LIVE render. The demo generator
  is exclusively for `?demo=1`.
- Price-change percentages use **2 decimals** (finance convention) — a
  deliberate exception to the editorial whole-number rule; allocation-style
  percentages stay whole.
- All dynamic DOM text via `textContent` — never `innerHTML`.
- **All dialogs open through `openModal()`/`closeModal()` in `scripts/core/modal.js`** (focus trap, Escape via the dialog's own close so a veto such as the dirty scheduled-ask warning still applies, backdrop click on the backdrop element, focus returned to the opener). Never add a per-dialog Escape or backdrop listener. `openModal()`/`closeModal()` also make the page behind the top dialog REALLY `inert` (`syncModalInert()`: every sibling along the chain from the top backdrop up to `<body>`, never the chain itself; tracked in `modalInerted`, and an `inert` that something else set is never stripped). `inert` must be lifted BEFORE `opener.focus()` — `focus()` on an inert node silently does nothing.
- Series colors/order are CVD-validated (`--color-series-1..3`): do not reorder.
- Gain/loss colors are P&L-only, never decorative — the ONE owner-ruled exception is the digits of the Economy panel's change figure (see its colour rule above). Errors and status use
  `--color-danger` / `--color-status-live`; dark-context loss TEXT uses
  `--color-loss-text` (`--color-loss` #e11d1d is 3.87:1 on surface-2 — candles and
  bands keep `--color-loss`).
- Every panel carries a data-state lamp + as-of stamp (the design signature);
  new panels must too.
- **NEVER use `overscroll-behavior: contain` (the shorthand) on this page.**
  The owner reported the same fault three times across 2026-08-07: the mouse
  wheel dies over a panel and the page only scrolls from the far edges of the
  screen. `contain` stops a scroll chaining to the page — right at the END of a
  long list, but it applies just as hard when the container has NOTHING to
  scroll, and then it simply eats the wheel. **Chromium chains regardless, so
  this never reproduces in a Chromium harness** (the sandbox's WebKit —
  installable through `.github/scripts/browser-ladder.js`, see Sandboxed local runs —
  has not been used to exercise wheel chaining), which is why two rounds of "verified fixed" were wrong. The last
  holdout was `.ask-thread`, empty before the first question and therefore
  invisible to every scan — it needs a live AUTHED session to exist at all.
  A scan is only meaningful if it checks both axes and every mode: an earlier
  one tested `overflowY` alone and reported zero traps while `overflow-x`
  scrollers went unexamined. Since 2026-10-04 there is NO `overscroll-behavior` on
  the page at all: the watchlist bands, which carried the axis-scoped
  `overscroll-behavior-x: contain` (a sideways swipe off a band's end must not
  trigger browser back-navigation), no longer scroll sideways — they wrap. S42
  still scans every rule and inline style for the shorthand and any `-y` form.
  Only those were ever banned.
