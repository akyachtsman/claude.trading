# Plan — evidence cards on hover

**STATUS: DONE 2026-12-08.**

1. `scripts/layers.js`: pure picture builders (data only), after the signal history. No change to `LAYERS_RULES` or
   `layersScore`.
2. `scripts/app.js`: `lyPicSvg` draws a picture; the existing card builders (`lyTipStock`, `lyTipOuter`, `lyTipSector`)
   append pictures; new `lyTipSignal` and `lyTipSim`; the Trading signals and Simulated trades panels get the same
   pointermove / pointerleave / focus wiring as the Strategies Chart (`lyHoverWire`); the scored input is kept
   (`lyInput`) so a signal row can draw an ETF's bars.
3. `index.html`: the card moves out of `#layersPanel` (hidden in live until its feed answers) into its own `.ly-scope`
   wrapper after the row, so the other two panels can show it. `?v=` bumped.
4. `styles/layout.css`: the picture's classes under `.ly-scope`; two new series inks (`--ly-dd`, `--ly-s1`, `--ly-s2`).
5. Tests: unit tests for every builder; S82 / S85 / S86 extended.
6. Records: the rules file's sections 6, 12 and 13; `CLAUDE.md`; `specs/README.md`.
