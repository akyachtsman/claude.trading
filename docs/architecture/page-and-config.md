# Page shell and config (`index.html`, `scripts/config.js`, `scripts/app.js`)

Moved verbatim from `CLAUDE.md` on 2026-12-13 (the one-layout move, claude.directives #529). Routed from `.main/ARCHITECTURE.md`.

## Map summary

- `index.html` — markup only (one `<main>` landmark) + the IBM Plex font link, 4
  stylesheet links in this order — `tokens.css`, the house `components.css`,
  `legacy.css`, `layout.css` — and 5 script tags (`config.js`, `data.js`, `layers.js`, `sim.js`, `app.js`, in that order); all render-blocking assets share
  ONE `?v=` cache-bust token (bump them together on every asset change).
- `scripts/config.js` — account roster (`DESK_ACCOUNTS`) + backend endpoints
  (`DESK_DB`). **Empty `DESK_DB.url` ⇒ the whole site runs in DEMO mode.**
  Current state: **LIVE** on the dedicated Supabase project ("trading
  dashboard", `kwugzhyfjevzwgplhtsd`, wired in PR #19) — RLS tables +
  SECURITY DEFINER PIN RPCs + the edge-function data layer below.
  Demo remains reachable via `?demo=1`.
- `scripts/app.js` — all rendering + interactions (accounts, news, ask-the-desk, Markets
  window, charts workbench, watchlists, PIN lock/unlock flow, the feed poller). By topic:
