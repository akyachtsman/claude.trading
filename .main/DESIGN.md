# Design — claude.trading

- One house style binds every project (`directives/design.md`, sections 1–19): its components, words,
  icons and patterns apply here as they are.
- Palette: this project keeps its own (GLOBAL_INDEX.md → *Exceptions*): "Daylight desk ledger" — warm
  paper, warm ink, brass accent, green/red for P&L only; IBM Plex Sans and Mono, so design.md's palette import
  (1b) applies: `tokens.css` keeps its values and declares every house token name in this palette, never
  the house blue. The status pairs are STATUS, never P&L. Green/red are P&L only.
- The move onto the house style is `/design-intake` step 1c, *Move an existing project*, in three PRs:
  1. Make room, no visible change — DONE (2026-10-29).
  2. Move the panels one PR at a time, in the order the user picks from `DESIGN-GAPS.md` — not authorized yet.
  3. Delete `styles/legacy.css` once no `legacy-` class is used.
- Open ruling to make (`DESIGN-GAPS.md`): the house `.dialog-body`, `.table-wrap` and pop-overs carry
  `overscroll-behavior: contain`, which this page bans.

## Where the look lives
- `styles/tokens.css` — brand primitives (colour, type, spacing, radius, shadow); every house token name declared.
- `styles/components.css` — the HOUSE components, verbatim; never edited here (`/refresh-repo` keeps it current).
- `styles/components.js` — the HOUSE page script (`House.*`), verbatim; loaded by no page yet — a panel
  loads it when it moves (step 2).
- `styles/legacy.css` — the desk's own components. The four names shared with the house set are renamed
  with their families: `.legacy-btn`, `.legacy-btn-secondary`, `.legacy-input`, `.legacy-pill`
  (`--gain` / `--loss` / `--flat`). The house page base is held back under `.legacy-screen` (on `.shell`,
  and the body-level `.wl-ghost`): `overflow-wrap` stays `normal`, form controls keep their own font, a
  link keeps the browser's focus ring. A change here is proved by before/after screenshots of every
  panel, pop-over and dialog at 390 and 1440 px on `?demo=1`, pixel-identical.
- `styles/layout.css` — page layout and panel rules.
- `DESIGN-GAPS.md` — where each panel still breaks the house standard, one line per panel and group.
- Reference page: `index.html` on demo data (`specs/multi-account-trading-dashboard/design.md`, "Daylight desk ledger").
- The dark Stochastic charts panel has its own token scope on `.area-charts`.
- The browser tab icon (`icons/`): a green arrow rising across a red one falling, for long and short, on the one
  black (owner, 2026-12-28; its green and red are not P&L). `icon.svg` is the master; a change to it re-renders `icon-32.png` and
  `apple-touch-icon.png` (full square: iOS rounds it) and raises the `?v=` number on the three links, or browsers keep the old one.
- One black (owner, 2026-12-28): every dark panel and its pop-ups (`.ly-scope`, `.gg-scope`, the Heatmap's mosaic) uses
  the charts' canvas `#020305`, raised surface `#0d141d` and border `#1e2c3b`. A change to one changes all;
  `tools/unit/layers.test.mjs` holds it.
