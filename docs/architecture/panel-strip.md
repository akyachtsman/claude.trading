# The panel strip

Moved verbatim from `CLAUDE.md` on 2026-12-13 (the one-layout move, claude.directives #529). Routed from `.main/ARCHITECTURE.md`.

## Map summary

- **The panel strip** (dashboard review U3, owner 2026-12-09 "Yes to all"; `wirePanelStrip` / `stripUpdate` in `scripts/app.js`,
  `.panel-strip` / `.strip-*` in `styles/layout.css`; `#panelStrip`, the FIRST child of `<main>`, `position: sticky`) — one link per
  panel in page order (`STRIP_PANELS`), each with a dot mirroring that panel's own lamp, read by a MutationObserver on the lamps and
  on each panel's `hidden` (no render path calls it); a hidden panel has no link; STALE / NO DATA / UNAVAILABLE say their word in
  the status red, every other state is the dot alone with the word, its meaning (`STRIP_MEANS`, one wording for all eleven) and the
  next refresh (`stripDue`, from the poll timers' `…DueAt`) in the tooltip. A click scrolls the panel up under the strip and focuses
  its title, never changing the address. The dots are NOT `.lamp` elements (S5 counts every lamp). `html`'s `scroll-padding-top`
  follows the strip's height (`--strip-h`), so a jump, a focused control or a test runner's click lands below it. Guarded by S87.
