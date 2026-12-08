# Brief — evidence cards on hover (Strategies Chart, Trading signals, Simulated trades)

**STATUS: BUILT 2026-12-08 (page only; no scoring change, no migration, no deploy).** `CLAUDE.md` and `specs/layers-heat-map/LAYERS_HEAT_MAP.md` are authoritative where they differ.

## The ask (owner, 2026-12-08)
After the forty readings that decide a stock's BUY or SELL were listed: "Can the above be displayed as a hover over to
support the rating in each of the pertinent display boxes?" — then "proceed".

## What it is
Every box that shows a rating already has, or now gets, a hover card that shows the readings the rating was built from,
with their points, **and a small picture of the series the rule looked at** (the 13-week %K against its 30 and 80 lines,
the price against its averages, the volume bars against their average, the closes of the streak, the stock against its
sector fund and the S&P 500, oil and the dollar, the 10-year yield, the VIX, the sector fund against the S&P 500).

Boxes: the Strategies Chart's tiles, its table cells (Bias, BUY, SELL, Sector, G to K), its ledger boxes A to D and
Labels, its Tiles headings (sector); the Trading signals rows (the %K cross and the price around the signal); the
Simulated trade rows (the readings when the trade was opened against today's, and the price and %K since).

## What it is not
- Not a scoring change. Every number on a card is the one `layersScore` already produced (rules v20); the pictures are
  drawn from the same bars. INVEST owns the rules; nothing here touches `LAYERS_RULES`.
- Not the redesign (specs under discussion, 2026-12-08). The cards live in the panel as it stands today.
- Not for touch. Ruling 15 (the rules file, section 7) stands: a tap opens the write-up or the trade's detail window,
  which carry the same readings; hover shows on a pointer that hovers, and on keyboard focus for a tile, a signal ticker
  and a trade row.
