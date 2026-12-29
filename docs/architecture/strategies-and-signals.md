# Strategies Chart, Trading signals and evidence cards

Moved verbatim from `CLAUDE.md` on 2026-12-13 (the one-layout move, claude.directives #529). Routed from `.main/ARCHITECTURE.md`.

## Map summary

- **Strategies Chart — the Layers Heat Map's NAME since 2026-11-15 (owner: "That's the new name for our layers heat map"); code, ids, files and the rules file keep `layers` / `ly-`** (`scripts/layers.js` + the `.ly-*` block in `scripts/app.js` and `styles/layout.css`; `#layersPanel`, right
  ABOVE the Stochastic charts panel; built 2026-11-13, owner: "Start step 1 now") — a BUY and a SELL score (0–100, letters A–K)
  for every S&P 500 and watchlist stock. **The rules live in ONE file, `specs/layers-heat-map/LAYERS_HEAT_MAP.md`, the only
  master** (owner 2026-11-13): the OWNER rules on the scoring (project INVEST, which wrote the rules, was closed 2026-11-18; nothing goes to its mailbox any more); code.TRADE writes his rulings into that
  file (logged in its section 12) and into `LAYERS_RULES`, never changing a rule on its own. Owner rulings A–H are that file's
  section 7 and carry this file's authority. **Step 1 (made-up data, `?demo=1` only) is built; the panel stays `hidden` in live**
  (real data or nothing). **Step 2, the daily feed `desk-layers`, was built 2026-11-14 (owner: "Build it now"); step 3 DEPLOYED it
  the same day (owner: "Deploy it now", ruling H) and, the first day's sweep checked, turned `DESK_LAYERS_LIVE`
  (`scripts/config.js`) ON**: the live panel shows real scores once a real payload is scored, and stays hidden otherwise.
  Setting the switch back to false takes it out of live with no deploy. **Rules v21 (owner 2026-12-09, "Yes to all" on the redesign's
  recommendations; rulings I–L in the rules file's section 7): the timing hold-back is DROPPED (`eff` equals `lean`, `held` is always false,
  no ring; the names stay for the page and the saved simulated trades), and every scored stock carries a HORIZON score and tier for 1 week,
  1 month, 3 months and 6 months (`layersHorizons`, called last by `layersScore`: the same letters under per-horizon layer weights and letter
  splits, G/H/K ZERO at 1 week and 1 month; a tier is a RANK, Likely = top/bottom 2%, Lean = next 5%), shown in the write-up's Horizons
  block, the hover card and a trade's snapshot (`hz`). The tier measurement against SPY (`layersInputAt`, `layersTierMeasure`,
  `layersTierWord`: at least 500 cases and 52% before a hit rate is printed) RUNS IN THE BROWSER, in a background worker
  (`scripts/layers-worker.js`: the same config.js, data.js and layers.js under the page's `?v` token, read off the layers.js tag by
  `lyAssetQuery`; once per day's payload, every 5th session (`measure.stride`), the live result kept in `localStorage` `ly_measure_v1`
  under its session and rules version; the server never scores; the DEMO measures its made-up numbers only when a write-up is first
  opened, `lyMeasureWanted`, so a demo load starts no worker — at every load it cost the UI suite's slower WebKit scenarios their budgets), and the write-up's Horizons block prints each tier's record under its
  row. **The options-market READINGS (step 2b, 2026-12-09): `desk-options`, a second anon-callable feed built like `desk-layers`
  (one row a stock in `desk_feed_cache`, `options:y:<SYM>`, the gzipped body `options:body`), gathers each scored stock's Yahoo options
  chain once a session (put/call, volume and open interest, premium, ATM implied volatility near and a month out, 5%-OTM skew, the ATM
  straddle's expected move, unusual strikes, a 60-session ring — nine fields a session from v2 on) plus the ^VIX9D / ^VVIX / ^SKEW closes; the page decodes it
  (`layersOptionsDecode`), reads today against the stock's own ring (`layersOptionsRead`) and prints an "Options market" block in
  the write-up right after the Horizons (`lyOptionsBlock`; demo: `buildDemoOptions`, one stock MISSED), polled on its own clock
  (`lyOptPoll`) behind its own switch `DESK_OPTIONS_LIVE` (`scripts/config.js`, ON since 2026-12-09: the function was deployed on the owner's
  card tap, ruling H, and its first sweep checked — the record under `desk-options` below; false takes the readings out of live with no deploy). **The options lean runs in SHADOW (rules v22, owner's "Shadow first, then count" 2026-12-09 = ruling M):** three rows per stock —
  Flow (put/call against its own ten-session average), Unusual (one side's unusual premium at twice the other), Skew (the stock's
  5%-out skew against the day's median across stocks), split 40/35/25 at 1 week, 30/20/50 at 1 month, Skew alone at 3 and 6 months
  (`layersOptionsRows`, `layersOptionsLean`, `layersOptionsApply`, run on the scored result after every score and every fresh options
  body) — SHOWN in the card's Why block with the points they would add at the ruled weight, counted in NOTHING: `lyHzWeights` still
  spreads the options weight over the other layers until a 30-session record (`tools/options-lean-measure.mjs` on saved bodies; ~2027-01-22;
  500 cases and 52% a side) and a second ruling turn `LAYERS_RULES.horizons.options.shadow` off. The record needs `desk-options` v2's
  nine-field ring entry (v2 DEPLOYED 2026-12-10, the record under `desk-options` below; its first nine-field session is 2026-12-10).** **The THREE DECKS (redesign step 3, owner "Yes to all" 2026-12-09; rules
  file section 6): the panel is Picks / Weather / stock card.** The head carries a HORIZON switch (`#layersHz`, 1 week to 6 months, kept
  in `ly_prefs_v1`), Stocks / Options (`#layersKind`; Options only while the options feed has readings), the watchlist picker and a search
  box (Enter opens the first match's card). **The options strategy** (rules v25, owner ruling P, 2026-12-24; paper trading; rules file section 4): the Options side is ONE list (`renderLayersOptionsList`, `layersOptionsList`) — a weather line, SPY and QQQ, the stocks that pass every step, the held-back ones with their reasons — each row (`lyOplRow`, `button.ly-tile.ly-opl[data-sym|data-fund][data-pass]`) the contract, one contract's cost, the line as two prices and what a 5% fall costs; every stock's card carries the **Options plan** block (`lyPlanBlock`, `.ly-plan`) between Why and Options market, and a fund has a card of its own (`openLayersFund`). `layersOptionsPlan` names the contract off the feed's plan chain and `layersOptionsCheck` runs the steps (weather, the 1-month gate, earnings after the last day to hold, the bid/ask gap); numbers in `LAYERS_RULES.optionsPlan`. **Its target** (rules v27, owner ruling R, 2026-12-25): the option up 100% or the stock up 10%, whichever comes first, a quarter sold there and the rest the owner's call; once a part is sold the rest is sold if the option falls back to the price paid (rules v28, `target.rest`; decided on his standing go-ahead, not ruled) (`optionsPlan.target`); every row carries a `Target $… or option $…` chip and the plan block the rows "The target" and "A 10% rise pays" (`layersOptionsPlan`'s `stockTarget`, `optTarget`, `riseGain`, `riseEst`: read off the chain, or an estimate shown as "about" where the chain has no strike low enough). It needs `desk-options` v3's body (`v: 2`: `plan`, `er`); on an older body it names no contract and says the chain is not gathered yet. **The tier words** (rules v24, owner ruling O, 2026-12-24): the down side reads Likely to lag / Lean to lag (`LAYERS_TIER_WORDS`; its record is a lag against the S&P 500, not a fall), and the 1-week horizon carries "No edge shown at 1 week" in the weights line and under each card's ladder (`layersHzNote`, `LAYERS_HZ_NOTES`); words only, no score or tier changed. **The weather light** (rules v23, owner ruling N, 2026-12-24; `#layersLight`, `renderLayersLight`, `layersWeatherLight`): one line in the head naming the day Fear (VIX close at 25 or more, or under 25% of S&P 500 members above their 50-day), Greed (80% or more, no fear) or Ordinary, the two readings it read off the scored result (`outer.vix`, `breadth`), what the S&P 500 did after such days (`LAYERS_LIGHT_RECORD`: measured once on 2026-12-24 over ten years on the index's members as they stood on each date, in days AND separate episodes) and the recipe line, with a "The record" note; a reading with NO points, "not read" when a reading is missing and the other shows no fear; Fear wears the BUY ink, Greed the accent, never the SELL ink. **The account limits** (rules v29, owner ruling S, 2026-12-25; `#layersLimits`, `renderLayersLimits`, `layersLimits`; rules file section 4): one row under the weather light naming how much of one account each of the three strategies may hold (`LAYERS_RULES.limits`: index up to 30% with today's size by the light, 0.5% a call on SPY and QQQ, three stocks of 5%, never more than 50% invested), and a "Limits and exits" note with a heading for each strategy, its rule, its exit and the replay's record (`LAYERS_LIMITS_RECORD`); words only, neutral ink, nothing sizes or places a trade. With it the options checks gained two numbers: a stock's bid/ask gap under 3% (`optionsPlan.spreadMaxStock`) and no new call on a fund for 21 sessions after its call is sold at its line (`optionsPlan.wait`; `lyLineSales` reads the closed simulated trades through `simLineSales`, so it is checked only where they are loaded, and `renderSim` calls `lyLineSalesCheck` to draw the Options side again when what they say changes). **Picks** (`renderLayersPicks`, `layersPicks`): two columns, Likely up and Likely down, each its
  Likely then Lean tier best first, every tier headed by its measured record (`lyTierHead`, `.ly-hzrec`, repainted when the worker lands),
  six rows then "N more"; a pick (`lyPickRow`, `button.ly-tile[data-sym]`) is ticker, name, price, change
  and CHIPS — the readings pulling the score the tier's way in words (`layersPickChips`, `layersShortReading`, a rule that fired first), NO
  LETTERS (owner 2026-12-08); the toss-up is unlisted but found by search under "Other matches". **Weather** (`renderLayersWeather`): the
  market's ten readings as tiles with their points (`layersHzBreakdown`'s macro rows) and a net bar, the eleven sectors ranked by E + F
  (`layersSectorRank`; a click filters the picks), the options market across every stock read (`layersOptionsMarket`; readings only, ruling
  L), each block headed by its weight at the horizon. **The stock card** (`openLayersDetail`): the Horizons LADDER (`lyLadder`, `.ly-lad[data-h]`,
  pressing a rung rewrites Why in place) and **WHY** (`lyWhyBlock`, `layersHzBreakdown`): the score split into Stock / Options / Sector / Macro
  with their shares and points, each into rows (`button.ly-ln[data-k]`: one-word label `LAYERS_WORDS`, the reading, its points on the
  −100…+100 scale; rows sum to the layer, layers to the score; the Options layer's rows are the shadow rows above, muted and italic, headed `30% in shadow` and `would add …`), hover a row for the evidence
  card; then the Options market block, Today (BUY/SELL scores and verdict), flags and charts. **The panel's height never moves on a click**
  (owner 2026-11-15): side by side from a 900px panel the Weather column's measured height is the picks' box (`--ly-wx-h`, `lyMatchWeather`,
  a ResizeObserver on the weather box ONLY), below it ONE 70svh box holds the picks or, on "Market weather ▸", the weather in their place;
  every weather header note is one line at every horizon. The ledger, the tiles-by-sector view, the letter table, the colour-by switch, the
  sector dropdown and "Signals this week only" are GONE. Guarded by `tools/unit/layers.test.mjs` (the decks' helpers) and S82.
  → details: `specs/layers-heat-map/LAYERS_HEAT_MAP.md` (sections 4, 6, 7 and 13)
- **Trading signals** (owner 2026-11-17: INVEST's 10 AM "Trading this week" email as a panel, "keep a history of 1 year", no toggle to flip
  through days; `layersSignalHistory` / `layersSignalWeeks` in `scripts/layers.js`, the `sg*` block in `scripts/app.js`, `.sig-*` in
  `styles/layout.css`; `#sigPanel`, full width between the Strategies Chart row and the Stochastic charts) — ONE list, newest week first, a
  week headed like the email (`This week: 8 LONG, 5 DON'T BUY`) with its LONG and "Don't buy this now" lists side by side, each row `APP · $399.32 · rule 3 ·
  Tue 11/17 · %K 31`; "Jump to week", LONG / DON'T BUY and rule filters; a ticker charts the stock. **The rows are the Strategies Chart's own
  `layersRuleAt` run on every session of the last year — never a second copy of a rule** — over the same input (demo:
  `buildDemoLayersInput`; live: the `desk-layers` payload, the panel hidden until it has served one, its lamp and stamp the Strategies
  Chart's). **The body starts COLLAPSED behind a Show / Hide switch in the head (`#sigToggle`, `#sigBody`; owner 2026-12-09:
  "Can you make it close? The switch off and on."), remembered per browser (`sig_open_v1`) like the heatmap's; the title, lamp
  and stamp stay, and the rows are still rendered while closed (the input is already in memory), so Show costs no work.** Scope: the scored stocks plus the watchlist ETFs (`etfs`), each ticker once, no `^` index; a past day is its final close
  (finished sessions only, so today's rows appear after 16:15 ET — INVEST's 10 AM live check is NOT in it). The history starts where the
  13-week %K can be read for half the tickers, at most a year back (`since`, named on the panel). Green is LONG, the
  Strategies Chart's own BUY ink (ruling A's scope); amber (`--ly-warn-ink`) is the warning. **The SELL rules (rule 2, rule 3 SELL) are a warning
  not to buy, never a cue to short (owner ruling Q, 2026-12-24; side `WARN`): never bring back SHORT.** **For a full year `desk-layers` v2 keeps 370 sessions (was 300) and sends the watchlist
  ETFs' bars** — **v2 DEPLOYED 2026-11-17** (owner: "Deploy it now"; record under `desk-layers` below). It serves the body it already
  holds until the next session's sweep, so the full year and the ETFs first show after the 2026-11-18 close.
  Guarded by `tools/unit/layers.test.mjs` (the history equals `layersRuleAt` everywhere and the week's dots), `desk-layers.test.mjs` (the
  `etfs` list) and S86 (S83 for its live feed).
- **Gauges** (owner ruling U, 2026-12-26 and 2026-12-27: "a panel that has these gauge indicators, like the oil level gauge in the
  car"; "smaller gages for all the indicators below, and then one big gauge, which would be a weighted sum"; rules file section 4,
  "The gauges"; rules v31). `#gaugesPanel` sits right above `#layersRow`. The sums are pure and in `scripts/layers.js`:
  `LAYERS_GAUGES` (nine gauges in Mood, Momentum and Sentiment since rules v32; the Macro group was removed at the owner's word, 2026-12-27; each a `scale` of [raw value, needle] pairs; `buy` and `short` weights; `zones`, `words`),
  `layersGaugeReadings` (the raw readings off the Strategies input and the scored day's breadth; SPY and the bond funds on adjusted
  closes; Cyclicals is `lyMoneyFlow` of XLY minus XLP, price with volume, rules v34, the owner 2026-12-27: "Money flows equals pricing and volume"), `layersGaugeStale` (a Fear & Greed reading over 7 days older than the close is left out and named), `layersGaugeNeedle`, `layersGaugeZone`, `layersGauges` (every tile, the two sides, the big needle, its shade and that
  shade's row of `LAYERS_GAUGES_RECORD`). `scripts/panels/gauges.js` draws them: `ggSetInput(input, breadth)` is called beside
  `sgSetInput` on every NEW scored input (demo once in `startLayers`, live in `lyLivePoll`), `ggPaintLamp` copies the Strategies
  Chart's lamp and stamp (called by `lyPaintLiveLamp`), `renderGauges` rebuilds the panel, `ggFan` builds one dial as SVG with
  `svgEl` (text by `textContent`; the gradients and the needle's shadow are the static `<defs>` in `.gg-defs`). The finish is the
  owner's pick, black and cream; its inks are `--gg-*` in `.gg-scope`. The strip links to it (`gauges`). Tested by
  `tools/unit/gauges.test.mjs` and S90 (S83 for its live feed). Compact since rules v32 (owner 2026-12-27, "way too big. Let's
  shrink it"): `.gg-main` holds the big gauge beside `#ggRows` above 1180px and above it below; the groups flow side by side
  (`.gg-grp` flex, 140px a gauge), `#ggSide` is one strip under them, and S90 holds a height ceiling for each width. Each tile is
  name, `.gg-why` (the gauge's own phrase for the side its needle stands on, `layersGaugeWhy`), `.gg-dial` (dial, reading,
  weight) and `.gg-unit` (the symbol). Each dial is a `button.gg-open` (rules v33, owner 2026-12-27: "when I click on the gauge,
  I need details ... Line by line list"): `openGaugeDetail` fills `#ggDetailBackdrop` from `layersGaugeDetail` (pure, in
  `scripts/layers.js`; rules v35, in plain words at his "I just need an explanation of what it is, what's the science behind
  it, and what the numbers mean, and which sources did you use to obtain which numbers": `LAYERS_GAUGE_ABOUT`'s sentences as
  `note` lines, the readings with dates, the dial and its share, `LAYERS_GAUGE_SRC` a source per number; no measured record,
  which stays in `LAYERS_GAUGES_RECORD` and the rules file) through `openModal`; a click anywhere on a tile or on the big gauge
  presses its button, and a new close redraws an open list. Every small gauge with a reading is painted with both colour
  bands (his ask, the same evening); the options tile keeps its grey arc. **The event alarm** (rules v36, his "the fear is
  actually real ... Can you incorporate that as a major gauge?"): `layersEventAlarm` reads the VIX over ^VIX3M of the same day;
  the daily feed lacks ^VIX3M, so `ggLoadEvents` asks `quote-proxy` once per scored close (live only: `ggSetInput(input,
  breadth, true)`) and `ggWithEvents` attaches it as `market.vix3m`; the demo input has its own. `ggEventTile` leads row 2
  in the group World events beside `ggNewsTile`. While it says Alarm, `layersGauges` holds
  `big` at `LAYERS_GAUGES.events.hold` and returns `sum` and `held`; the panel prints `#ggHeld` and a `.gg-alarm` line.
  **One label and the large gauge** (rules v38): `layersGaugeCounts(t, part)` is the one label of every tile, as `{ text, tone, why }` (`ggCountsChip`;
  `{ cap: held }` is the event alarm). It names no side and follows the printed needle: `counts N%` in the needle's colour only while the gauge
  leans the way that feeds, `counts 0% now` otherwise. `layersGauges` puts it on every list item (`counts`) and on `cap`.
  **The news line never goes blank** (2026-12-28): `layersNewsWatch(...).line` is what `#ggAlert` says with no list to show (`wait` while a
  reading is under way, `none` for a failed or stale one); `ggWatchKept` / `ggWatchKeep` hold the last good list in `localStorage`
  (`desk_gg_watch_v1`) so a reload shows it at once; `ggTakeWatch` keeps the newer of two readings. `ggFan(S, v, kind, label, ends, { read, marks, face, id })` draws the reading in a window inside the dial; with
  `marks` (big size only) it prints a gauge's own values in two rows. `ggDetailFig` puts that large dial at the top of `#ggDetailBody`
  from the detail's `dial`; its clip id is `ggClipDetail`, apart from the panel's `ggClipN`. `.gg-dfig` carries the gauges' palette
  outside `.gg-scope`.
  **The news watch** (rules v37, his "look to the news ... that's imminent" and "global, national, sector ... before I pull the
  trigger"): the one part of the panel with a feed of its own. `ggLoadWatch` asks `desk-news` `{action:'watch'}` about every 30
  minutes while the tab is seen (each answer sets the next request a minute after the server's kept reading runs out, `layersNewsNext`) (live only, and only while `DESK_WATCH_LIVE` in `scripts/config.js` is true: on since
  2026-12-28, after the owner's "yes" to the `desk-news` deploy and a first live list); `ggTakeWatch` keeps the last list across a failed reading (`ggWatchGood`, `ggWatchFail`);
  `layersNewsWatch` (pure, in `scripts/layers.js`) turns them into the tile's model and drops any entry it cannot trust;
  `ggNewsTile` draws the three-position dial, `ggPaintAlert` the alert line `#ggAlert` above `.gg-main` (a ticker since
  2026-12-28: every event on one line in `.gg-alert-track`, two copies of `.gg-alert-run` so the loop has no seam,
  `ggAlertFit` sets `data-scroll` and the duration from `GG_TICK_PX_S`; same events = no rebuild, so a redraw never restarts it; since 2026-12-28 `ggHeadlines` adds the News panel's rows dated today, six at most, after the events behind a `Today's headlines` mark, `renderNews` and `retickNewsDate` calling `ggNewsLanded` when they change or the Pacific date turns; a change of headlines alone waits for the pass on the line to end (`ggAlertLate`, `ggAlertTurn` on `animationiteration`) and goes on at the start of the next, in the same button; `ggNewsLanded` paints the line alone, and draws the whole panel again (`ggRedraw`, which carries a dial's focus) only when the reading has passed its two hours since the dials were drawn (`ggWatchDrawn`); `ggOpenLine` remembers that a list was opened from the line), and `ggDetailFill('news')`
  the News watch dial's write-up from `layersNewsDetail` (a row with `link` gets its headline under it, an anchor only for an https address,
  written as text); a click on the LINE opens the news as a list instead (`ggNewsList`, owner 2026-12-28: "can you just list all the news?"): the events in the line's order, then every
  row of the News panel dated today, numbered one after another, with no dial and no write-up (`ggOpenList`; a line that only says `see why` keeps the write-up). It warns only: nothing in `layersGauges` reads it. The demo draws `layersDemoWatch`.
- **Evidence cards on hover (owner 2026-12-08: the readings behind a rating "as a hover over to support the rating in each of the
  pertinent display boxes" → "proceed")** — the ONE card `#layersTip` (now in its own `.ly-scope` wrapper after `.ly-row`, outside the
  Strategies Chart's section, which stays hidden in live until its feed answers) serves the Strategies Chart (tiles, cells, ledger boxes,
  Tiles headings), the Trading signals rows and the Simulated trade rows: the readings with their points, each stock letter in words,
  and a small SVG picture of the series the rule read (`layersPic*` in `scripts/layers.js` = pure data over the rule's own window with
  its levels and marks, unit-tested; `lyPicSvg` in `scripts/app.js` draws it; `lyHoverOn` gives the other two panels the Strategies
  Chart's hover rules — the Hover switch, never a touch pointer, Escape; KEYBOARD focus on a tile, a signal ticker or a trade row shows it too, never a tap's focus or focus a dialog hands back after one — `lyKeyInput`, Codex P2). The card is capped at the window's height and never clips in silence: in a window too short for the readings and the pictures, the pictures go, last first, and a line says so (`lyFitTip`, Codex P2); a Simulated trade's card is headed by the trade's own opening time, the snapshot's session named in its footer (Codex P2).
  Nothing in a card is a second computation and no rule or number changed (INVEST's rules stay the master). Green and red in a picture
  are BUY and SELL only (ruling A): the volume bars wear them because letter H scores up-day volume to BUY and down-day volume to SELL.
  → details: `specs/strategies-evidence-card/`, `specs/layers-heat-map/LAYERS_HEAT_MAP.md` (sections 6, 12, 13)

## Load-bearing rules

- **The gauges are a reading with proposed weights, never a rule and never an order.** `layersGauges` is pure, reads only the input `layersScore` already had and scores nothing; `LAYERS_GAUGES.status` stays `'proposed'` until the owner rules on the weights, the tables and the shades (rules file, ruling U), and a change to any of them is an edit to that table with the rules file in the same PR. `LAYERS_GAUGES_RECORD` is a measured table, replaced whole by a re-measurement: changing a weight or a table makes it stale, so re-measure with it (`/mnt/project-files/gauge-panel/`). The panel adds no feed: it is hidden in live until `desk-layers` has served a payload, keeps its last render under the chart's STALE lamp, and draws no big needle when the trend gauge (`LAYERS_GAUGES.need`) or every buy reading is missing; a missing Cyclicals reading leaves the short side on the trend alone. Green and red on its dials are its own inks (`--gg-*`), never the P&L tokens.
- **The options strategy scores nothing and invents nothing.** `layersOptionsPlan`, `layersOptionsCheck` and `layersOptionsList` are pure and read only the scored result and the decoded options body; a contract is named only from a chain the feed read (both sides quoted), what a 5% fall costs is read off that chain, never a model, and a missing chain, date or weather reading is SAID, never guessed. An unknown earnings date holds a stock back, and options quotes of another close than the scores' approve nothing (the contract is shown for reference, held as stale). What a 10% rise pays is read off the chain too; where the chain does not reach, it is an estimate and says "about", never a bare number. Its numbers change only on the owner's ruling (rules file, rulings P and R). The Options list lives in the Picks deck's fixed-height box: a row, a banner or the held list must never move the panel.
- **The account limits are words, never a sum over an account.** The dashboard's panels know no account's size here: `layersLimits` returns sentences built from `LAYERS_RULES.limits` and the light's state, and `LAYERS_LIMITS_RECORD` is a measured table that changes only with a new replay recorded in the rules file. Never wire a balance, a holding or a real trade into them (the repo is public), never colour the row as a signal, and change a limit only in the rules file and the table together: the drop of about 15% and its split are the owner's ruling S; the ceiling, the index stop, the wait and the stock gap were decided on his go-ahead and are his to undo.
- **The weather light is a reading, never a rule, and its record is a measured table, never a live sum.** `layersWeatherLight` reads only what `layersScore` already returned and changes no score; `LAYERS_LIGHT_RECORD` changes only with a re-measurement on the index's members AS THEY STOOD on each date and a new rules version (the 2026-12-24 study's first figures, run on today's member list, were look-ahead and withdrawn: rules file section 10). Its line follows the day and never a button, so it cannot move the panel's height on a click.
- **Layers Heat Map: every number is in `LAYERS_RULES` (`scripts/layers.js`), one frozen table stamped with the rules file's version, and the rules file is the master** — change a number only on the owner's ruling (INVEST is closed), in that file and the table together, with its unit test (`tools/unit/layers.test.mjs`). The scorer reads the dashboard's OWN `stochSeries` (92-15-15 and 14-3-3), never `stochPartial` and never a copy. **Rule 3 is the PLAIN cross of the long-term %K, with no %D test** (INVEST 2026-11-13 9:10 AM PT: under 30 → at or over 30; over 80 → at or under 80; a touch does not count) — it differs from the morning scan's `up30`/`down80` ON PURPOSE. Green and red mean BUY and SELL in this panel only (ruling A, its own `.ly-scope`). "Today" is the last COMPLETED session (16:15 ET). Live shows the panel only once real data is served; until step 3 `startLayers()` keeps it `hidden` outside demo. → `specs/layers-heat-map/LAYERS_HEAT_MAP.md`
- **Layers feed (`desk-layers`, LIVE since 2026-11-14): the server GATHERS, the browser SCORES.** Never move a rule into the function; never let a sweep with fewer than 400 stocks or no SPY replace `layers:body`; the encoding (cents, running close, factor runs for the adjusted close, positions in one calendar) must decode EXACTLY (`tools/unit/desk-layers.test.mjs` round-trips real-shaped bars and scores the demo both ways); store calls carry NO user-agent. The page never calls it while `DESK_LAYERS_LIVE` is false (S83 step 1), and no UI scenario but the live-only ones reaches the real one (the `layersFeedStub` fixture in `app.spec.js`: every live page load would fetch its ~2 MB body). → `specs/layers-heat-map/LAYERS_HEAT_MAP.md`
