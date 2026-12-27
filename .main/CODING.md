# Coding — claude.trading

Full record: `docs/coding-standards.md`. Also read [RULINGS.md](RULINGS.md) (live mode is real data or nothing, and the rest). Before editing a
symbol, read the topic file [ARCHITECTURE.md](ARCHITECTURE.md) names for it; each topic file ends with
its load-bearing rules.

- Where code goes (owner, 2026-12-25: a structured codebase, no patchwork):
  - Rules with no screen code: `scripts/config.js`, `data.js`, `layers.js`, `sim.js`.
  - `scripts/core/`: helpers that know no panel. `scripts/panels/`: a panel's code lives in that panel's file.
    `scripts/shell/`: the lock, the pollers, the panel strip, start-up.
  - A helper two panels need moves to `core/`. A new file gets its `<script>` tag in `index.html`, in layer order.
  - The scripts are plain scripts sharing one scope: a name is declared at the top of one file only, and a
    statement that runs at load uses only what an earlier file, or its own, has defined.
  - A core, panel or shell script stays under 100 KB: split it by seam before it passes.
    `tools/unit/page-scripts.test.mjs` holds all of this.
- All dynamic DOM text via `textContent`, never `innerHTML`.
- Price-change percentages: 2 decimals; allocation-style percentages: whole numbers.
- Every number formatter answers an em dash for null/undefined/NaN/±Infinity (`fmtPct(null)` never `+0.00%`).
- Every clock is Pacific (`DESK_TZ`), never the viewer's locale, never raw UTC.
- Every panel carries a data-state lamp and an as-of stamp; new panels too.
- All dialogs open through `openModal()` / `closeModal()` in `scripts/core/modal.js` (focus trap, Escape through the
  dialog's own close so a veto still applies, backdrop click on the backdrop element, focus back to the
  opener). Never a per-dialog Escape or backdrop listener. The page behind the top dialog is really
  `inert` (`syncModalInert()`: every sibling along the chain from the top backdrop up to `<body>`, never
  the chain itself; tracked in `modalInerted`; an `inert` set by something else is never stripped).
  Lift `inert` BEFORE `opener.focus()`.
- Series colours and order are CVD-validated (`--color-series-1..3`): never reorder.
- Gain/loss colours are P&L only, never decorative. The one exception: the digits after the arrow in the
  Economy panel's change figure (`economy-panel.md`). The Strategies Chart and the Gauges panel carry their own
  BUY / SELL and buy / short inks inside their scopes (`.ly-scope`, `.gg-scope`; rules file, rulings A and U): never
  the P&L tokens, never outside those scopes. Errors and status use `--color-danger` /
  `--color-status-live`; dark-context loss TEXT uses `--color-loss-text` (`--color-loss` #e11d1d is 3.87:1 on surface-2,
  so it stays for candles and bands only).
- Never `overscroll-behavior: contain` or any `-y` form on this page: it eats the wheel when the
  container has nothing to scroll. Chromium chains regardless, so it never shows in a Chromium harness;
  a scan must check both axes and every mode (S42 scans every rule and inline style).
- All render-blocking assets share ONE `?v=` cache-bust token in `index.html`; bump them together on
  every asset change.
- A helper copied into two or more edge functions has ONE text in all of them. A name whose copies differ today is
  recorded in `tools/unit/server-copies.json`; that record only shrinks (`tools/unit/server-copies.test.mjs`).
  Bring a copy in line when its function is next deployed.
- An edge function's own Supabase REST call never carries a browser-shaped `user-agent`
  ([SECURITY.md](SECURITY.md)).
