# Spec — evidence cards on hover

**STATUS: BUILT 2026-12-08.** See `brief.md`.

## FR1 — one card, every box
The one hover card (`#layersTip`) serves the Strategies Chart, the Trading signals panel and the Simulated trades panel.
It follows the Strategies Chart's Hover switch (off = no card anywhere), never shows on a touch pointer, closes when the
pointer leaves the panel or Escape is pressed, and is `pointer-events: none` so it never takes a click.

## FR2 — what a card shows
- A stock tile: today's verdict, timing, BUY and SELL scores, the bias, the outer and own subtotals, then each stock
  letter in words with its points ("Moving averages · B 8 · S 0 of 20"), the 13-week %K strip, and the week's signals.
- A letter cell (G to K): the letter's readings with their points, as before, plus its picture(s).
- A Sector cell or Tiles heading: E and F's readings plus the driver's series where the sector has one and the sector
  fund against the S&P 500 (last 21 sessions, the five the rule scores shaded).
- A ledger box A to D: the readings plus the series (oil and the dollar each rebased on its OWN 21 sessions back by position, as the rule reads them — a series whose calendar differs keeps the baseline the rule scored against and has a gap on a date it had no session; the K and F pictures do the same, Codex P2; world stocks with their 50 and 200-day;
  the 10-year yield; the VIX with the rule's 17 / 22 / 25 lines and Fear & Greed with its 25 / 45 lines). Labels: the
  S&P 500 with its averages.
- A Trading signals row: the rule in words, the close that day and now, the 13-week %K then and now, today's verdict if
  the stock is on the chart, and two pictures: the %K strip and the closes from 30 sessions before the signal to 10
  after (or today), the signal day marked.
- A Simulated trade row: the readings when the trade was opened against today's (verdict, BUY, SELL, bias, 13-week %K,
  each letter), and the price and the %K since the trade opened, the opening day marked. A stock not on the chart says so.

## FR3 — pictures
A picture is built by a pure function in `scripts/layers.js` (`layersPicLetter`, `layersPicOuter`, `layersPicSector`,
`layersPicSignal`, `layersPicSince`): the series over the window the rule looks at (60 sessions for averages and
stochastics, 30 for volume, 12 for the streak, 63 for strength, 22 for the 21-session rules), the levels the rule
tests, the marks and the shaded window it scores. `app.js` draws it as an SVG inside the card (`lyPicSvg`), 320 units
wide, with a legend in words. Unknown values leave a gap, never a 0. Colours: the panel's own series inks; green and red
stay BUY and SELL (ruling A) — the volume bars use them because the rule itself scores up-day volume to BUY and down-day
volume to SELL.

## FR4 — keyboard
Focus on a tile, a signal ticker or a trade row shows its card under the element while the Hover switch is on; leaving
hides it. Only a focus the KEYBOARD brought: a tap focuses a row too, and a dialog hands focus back to the row that
opened it, so the page remembers its last input (a key arms, a pointer disarms) and a focus after a pointer press draws
nothing. Touch is unchanged (ruling 15).

## FR5 — a card never clips in silence
The card is capped at the window's height. In a window too short for the readings and the pictures, the pictures are
left out, last first, and a line in the card says so; the readings always stay. (Codex P2 on PR #387: the cap's
`overflow: hidden` alone cut the lower evidence off with no way to reach it.)

## Non-goals
No change to `LAYERS_RULES`, the scorer, the feed, the write-up or the detail window. No new network request.

## Tests
`tools/unit/layers.test.mjs` (the picture builders: windows, rebasing, levels, marks, gaps); S82 (a cell's and a box's
card carries a picture), S85 (a trade row's card: then and now), S86 (a signal row's card).
