# Page shell and config (`index.html`, `scripts/config.js`, the script layers)

Moved verbatim from `CLAUDE.md` on 2026-12-13 (the one-layout move, claude.directives #529). Routed from `.main/ARCHITECTURE.md`.

## Map summary

- `index.html` — markup only (one `<main>` landmark) + the IBM Plex font link, 4
  stylesheet links in this order — `tokens.css`, the house `components.css`,
  `legacy.css`, `layout.css` — and the script tags in layer order: the rules files (`config.js`, `data.js`, `layers.js`, `sim.js`), then every file of `scripts/core/`, `scripts/panels/` and `scripts/shell/`, `shell/boot.js` last; all render-blocking assets share
  ONE `?v=` cache-bust token (stamped by the deploy, `tools/stamp-version.mjs`; bumped by hand on every asset change until Pages is on the Actions source).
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
