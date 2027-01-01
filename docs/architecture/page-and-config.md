# Page shell and config (`index.html`, `scripts/config.js`, the script layers)

Moved verbatim from `CLAUDE.md` on 2026-12-13 (the one-layout move, claude.directives #529). Routed from `.main/ARCHITECTURE.md`.

## Map summary

- `index.html` — markup only (one `<main>` landmark) + the IBM Plex font link, 4
  stylesheet links in this order — `tokens.css`, the house `components.css`,
  `legacy.css`, `layout.css` — and the script tags in layer order: the rules files (`config.js`, `data.js`, `layers.js`, `sim.js`), then every file of `scripts/core/`, `scripts/panels/` and `scripts/shell/`, `shell/boot.js` last; all render-blocking assets share
  ONE `?v=` cache-bust token (bump them together on every asset change).
- `scripts/config.js` — account roster (`DESK_ACCOUNTS`) + backend endpoints
  (`DESK_DB`). **Empty `DESK_DB.url` ⇒ the whole site runs in DEMO mode.**
  Current state: **LIVE** on the dedicated Supabase project ("trading
  dashboard", `kwugzhyfjevzwgplhtsd`, wired in PR #19) — RLS tables +
  SECURITY DEFINER PIN RPCs + the edge-function data layer below.
  Demo remains reachable via `?demo=1`.
- `scripts/core/`, `scripts/panels/`, `scripts/shell/` — all rendering + interactions (accounts, news, ask-the-desk, Markets
  window, charts workbench, watchlists, PIN lock/unlock flow, the feed poller), split out of the former
  `scripts/app.js` on 2026-12-25 with every statement moved whole. They are plain scripts sharing one scope:
  which file holds what is in `.main/ARCHITECTURE.md`, and `tools/unit/page-scripts.test.mjs` holds the layout
  (each file loaded once, layer order, one `?v=` token, a 100 KB budget a file, no name declared twice). By topic:

## The pressed look and the busy look (2026-12-30)

The rule is the shared one (design.md → "Every press answers at once"); this is how the page does it.

- **Pressed:** one CSS rule in `styles/legacy.css` ("pressed and busy") for every button, link, summary, sortable heading and clickable tile:
  an inner shadow and a tint, never transitioned, no change of size. The colours are `--color-press` / `--color-press-tint`; `.area-charts` and
  `.ly-scope` set light ones. A shadow only: `transform`,
  `translate`, `scale` and `filter` move the press area and can lose the press (design.md section 4).
- **Busy:** `deskBusy(button, label, held)` in `scripts/core/busy.js` is the FIRST step of a handler whose act waits; the function it returns
  gives the button back (label, name, `disabled`, focus). `held` = the fields and the Cancel that wait with it. A repaint may replace the
  button meanwhile: giving back a detached one does nothing.
- **Not a button, or a button that must stay live:** a moved watchlist tile is `aria-busy` and `#wlNote` holds "Saving…"; the rail names that
  chart the symbol being fetched are `aria-busy` but not `disabled` (`wbMarkPending`: they still take a double-click, arrows, Delete), and the
  Load button is busy only while its box names that symbol (`wbPaintPending`), so another ticker can be sent at once; a news search is a line
  on top of the list (`searchNews`, `paintNewsSearch`).
- **Errors:** beside the control, `role="alert"`, `--color-danger`, by `deskErr(line, words, near)`, which also brings the line onto
  the screen (a long dialog or list scrolls), unless the owner has scrolled away from `near`, the control that was pressed. A refused move or split of a list is said in that list's band (`wlFail`),
  because the panel's header can be off the screen. **Refresh now** has no single reason to give: each panel's
  own lamp turns Stale beside its data, and the button comes back.
- **Nothing jumps:** Safari does not hold the view when something above it changes height, so a panel that empties itself to be drawn again
  keeps its height meanwhile (`renderAsk`: `min-height` until the conversation is back). S102 runs with `overflow-anchor: none` to see it anywhere.
- **Two things out at once:** an answer never closes, frees or fails what a newer press started (`wlEditGen`, `sysPromptGen`, `newsSearchSeq`,
  `wbLoadGen`; S105).
- **A success that is followed by a reload or a second read keeps the button busy** (both Unlock buttons, Lock) until the new page or panel is there.
