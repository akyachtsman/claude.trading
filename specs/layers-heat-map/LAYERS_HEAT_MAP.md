# Layers Heat Map: the rules in one file

Status: layout and design rulings approved for the build on 2026-11-13. The scoring is still a DRAFT (section 8). Live on real data since 2026-11-14 (steps 1–3, section 13); the made-up data is the demo page only. Rules v21 since 2026-12-09: the timing hold-back is dropped and every stock carries a horizon score and tier for 1 week, 1 month, 3 months and 6 months (owner rulings I to L, section 7; the redesign's step 1). Rules v22 since 2026-12-09 (later that day): the options lean is DEFINED — three rows, Flow, Unusual and Skew — and runs in SHADOW (ruling M): each stock's card shows the points the rows would add, nothing counts and the layer's weight stays spread until a 30-session record is measured and the owner rules it on. Rules v23 since 2026-12-24: the **weather light** (ruling N) names the day one of Fear, Ordinary or Greed from the VIX close and the breadth, with what the S&P 500 did after such days over ten years; it is a reading with no points and no score changed. Last change: 2026-12-24 (section 12).
The master copy is this file, `specs/layers-heat-map/LAYERS_HEAT_MAP.md` in claude.trading. The rules were written in project INVEST; the panel is built and kept by project code.TRADE.

## 0. How this file is used

- This file is the ONE file for the Layers Heat Map panel: what it answers, the data it needs, every scoring rule, the layout, the owner's rulings, the open questions and the change log. Nothing about the panel lives anywhere else (owner, 2026-11-13: "I want this panel to be contained in one single MD file").
- This copy, in claude.trading's repository, is the only master (owner, 2026-11-13: "push everything over to code.trade"). The dated copies in the shared Drive folder are history, not the source.
- Who looks after what: INVEST owns the scoring rules and tries each change in its simulation. code.TRADE owns this file, the panel's code, its daily data feed, its tests and keeping it running.
- How a rule change gets in: INVEST sends it to code.TRADE's mailbox with the changed lines. code.TRADE writes it into this file and logs it in section 12. code.TRADE does not change a scoring rule on its own; anything that does not fit goes back to INVEST's mailbox.
- Look and button changes the owner asks code.TRADE for are written into this file too (section 6, or section 7 for a ruling), and logged in section 12.
- Each change is logged in section 12, newest first, with its date and who asked for it.
- The simulation is the owner's private artifact; INVEST holds the link. It is not kept here because this repository is public.
- Nothing in this file is a secret. It holds no account numbers, balances, holdings or keys, and must never do so.
- INVEST builds nothing in the trading app or its database. Building is code.TRADE's.

## 1. What the panel answers

"Is today the right time to buy this stock, or not?" Greener means better for a BUY today, redder means better for a SELL today. It is a ranking aid for the watch list. A score is never an order.

It is its own panel. It is not the existing Heatmap panel (the finviz-style map coloured by the day's price change), and it does not show performance.

Words (fixed): BUY and SELL, never LONG and SHORT. Verdicts: Strong BUY, Mild BUY, No edge today, Mild SELL, Strong SELL. The BUY score minus the SELL score is called the **bias** (owner, 2026-11-17: "I don't like the word lean", then "call it BIAS"; it was "lean", and the verdicts "Leans BUY" and "Leans SELL"). The rest of this file still says "lean" where it means the bias; the code keeps `lean` as the field's name.

## 2. Stocks covered

- Every S&P 500 member (500 in the simulation).
- Every single stock on the dashboard's own watchlists (table `desk_watchlists`) that is not in the S&P 500: 57 in the simulation. Each is scored against the S&P 500 sector it belongs to. In the simulation that sector was matched by hand. The app takes it from Yahoo's company profile, mapped from Yahoo's sector names to the eleven GICS sectors by a fixed table (agreed 2026-11-13). A stock whose sector does not map is left out and named under "Not in yet". The same profile says when a symbol is a fund, an index or not priced in dollars.
- Left out, and said so on the panel: funds and indexes (67 on the watchlists; the letters are built for single stocks), stocks not priced in dollars, and stocks with under 120 sessions of history.
- Later, by the owner's word ("not now, but later"): every Nasdaq and Dow stock.

## 3. Data needed

All of it is public market data. No AI is used to score, so the panel has no AI cost. Refresh once a day after the close. In the app that means the first time the page is opened after 16:15 ET; on a day nobody opens it, the next visit catches up. "Today" always means the last completed session, and the as-of date says which (agreed 2026-11-13).

| Input | Series in the simulation | Used by |
|---|---|---|
| Daily bars per stock: open, high, low, close, adjusted close, volume; about 400 sessions | Yahoo daily bars | G, H, I, J, K, flags, rules |
| S&P 500 fund and index | SPY (adjusted), ^GSPC | K, F, label |
| 11 sector funds | XLK, XLF, XLV, XLY, XLP, XLE, XLI, XLB, XLU, XLRE, XLC | E, F, K |
| Brent oil | BZ=F | A, E |
| Dollar index | DX-Y.NYB | A, E |
| World stocks outside the US | ACWX | B |
| 10-year yield | ^TNX | C, E |
| Junk bonds against Treasuries | HYG / IEF (adjusted) | E |
| Fear gauge | ^VIX | D, flag P |
| Core inflation, monthly | FRED CPILFESL | C |
| Jobs, monthly | FRED UNRATE, PAYEMS | C |
| CNN Fear & Greed, daily | community history file (github.com/whit3rabbit/fear-greed-data, fear-greed.csv); matched CNN's own reading on 2026-11-12 | D |
| S&P 500 membership, sector, sub-industry | S&P 500 constituents list | sectors, breadth |
| Options chains, per scored stock plus SPY and QQQ: each contract's volume, open interest, implied volatility, bid, ask and last on the nearest expiry, the one about two weeks out and the one about a month out; the ^VIX9D, ^VVIX and ^SKEW closes | Yahoo options (the feed `desk-options`, step 2b, written and deployed 2026-12-09) | the options-market layer: READINGS in the write-up (put/call against its own 10-session average, volume, premium, ATM implied volatility and its percentile, skew, the straddle's expected move, unusual strikes); the options lean's three rows (Flow, Unusual, Skew) in SHADOW until its record is ruled on (ruling M) |
| Earnings dates | NOT connected yet (two dates typed by hand) | flag L |
| Economic release dates | from an earlier calendar, not confirmed | flag N |

"21 sessions ago" means the close 21 trading sessions before the latest one. Use completed sessions only.

Stochastics must come from the dashboard's own stochastic code, never a second copy of the maths, so the numbers on this panel match the charts. Long-term is the 13-week stochastic (92 sessions, smoothed 15). Timing is the daily stochastic (14-3-3). Where the simulation's maths and the dashboard's differ, the dashboard's wins, and the difference is reported back to INVEST. Known differences (reported 2026-11-13, no objection): a stock with no movement at all over the range reads 50 on the dashboard (the simulation gives no number and no points); the dashboard uses each stock's own bars, not SPY's calendar; and the dashboard's bars are rounded to 2 decimals. The dashed "partial" line the charts draw for a short history is never used to score.

Adjusted or plain close (agreed 2026-11-13): strength (K), breadth (D and F) and the funds' moves use the adjusted close; the moving averages (G), streaks (I) and stochastics (J) use the plain close.

## 4. Scoring

Every stock gets TWO scores from 0 to 100: one for a BUY and one for a SELL. They are scored separately because the tests showed they are not mirror images.

- Outer letters A to F: 40 points. The same for every stock (A to D) or for every stock in a sector (E, F).
- Stock letters G to K: 60 points. The stock itself.

| Letter | Name | Max |
|---|---|---|
| A | Global trend | 5 |
| B | Global sentiment | 5 |
| C | National trend | 8 |
| D | National sentiment | 7 |
| E | Sector trend (driver) | 5 |
| F | Sector sentiment | 10 |
| G | Moving averages | 20 |
| H | Volume | 10 |
| I | Days in a row | 10 |
| J | Stochastic | 10 |
| K | Strength | 10 |

### A. Global trend (5)
- Brent oil against 21 sessions ago: lower gives BUY 3, higher gives SELL 3.
- Dollar index against 21 sessions ago: lower gives BUY 2, higher gives SELL 2.

### B. Global sentiment (5)
- World stocks outside the US above their 200-day average: BUY 5.
- World stocks outside the US above their 50-day average: SELL 5 (a stretched world).

### C. National trend (8)
- 10-year yield against 21 sessions ago. BUY: 4 if lower, 2 if up by 0.25 or less, 0 if up more. SELL: 6 if up more than 0.25, 2 if up by less, 0 if not up.
- Core inflation: the last three months' pace against the three months before. Cooling gives BUY 2. No SELL points.
- Jobs: unemployment rate against three months earlier. Higher gives BUY 2, flat gives 1 to each side, lower gives SELL 2. This is scored the way the test points ("bad news is good news"). OPEN QUESTION 1.

### D. National sentiment (7), scored against the crowd
- VIX. BUY: 3 at 22 or more, 2 under 17, 0 between. SELL: 2 under 17, 1 from 17 to 25, 0 above 25.
- S&P 500 stocks above their 50-day average. BUY: 2 under 40%, 1 from 40% to 70%, 0 above. SELL: 3 over 60%, 2 from 40% to 60%, 0 under 40%.
- CNN Fear & Greed. BUY: 2 under 25, 1 from 25 to under 45. SELL: 2 at 45 or more.

### E. Sector trend (5)
One driver per sector, measured over 21 sessions. Going the sector's way gives BUY 5; against it gives SELL 5.

| Sector | Driver that helps it |
|---|---|
| Energy | oil rising |
| Real Estate | the 10-year yield falling |
| Utilities | the 10-year yield falling |
| Consumer Discretionary | oil falling |
| Materials | the dollar falling |
| Information Technology | junk bonds beating Treasuries |
| The other five sectors | no single driver stood out: a flat 2 to each side |

### F. Sector sentiment (10)
- Share of the sector's S&P 500 stocks above their 50-day average. BUY: 6 under 40%, 4 from 40% to 60%, 2 above 60%. SELL: 6 over 60%, 3 from 40% to 60%, 0 under 40%.
- Sector fund against the S&P 500 over the last 5 sessions: ahead gives BUY 4.
- Sector fund above its own 50-day average: SELL 4.

Sector breadth counts S&P 500 members only, even when watchlist stocks outside the index are scored.

### G. Moving averages (20)
For each of the 200-day, 50-day and 25-day averages of the close:
- Crossed above within the last 5 sessions: BUY 10 / 6 / 4.
- Above, no recent cross: BUY 5 / 3 / 2.
- Crossed below within the last 5 sessions: SELL 10 / 6 / 4.
- Below, no recent cross: SELL 5 / 3 / 2.

### H. Volume (10)
- Today's volume against its 50-day average (the 50 sessions before today): 4 points at 2 times or more, 3 at 1.5, 2 at 1.2, 1 at 1.0, else 0. To BUY on an up day, to SELL on a down day.
- Volume on up days against down days over 20 sessions: 3 points at a ratio of 1.2 or more, 1 above 1.0. To BUY when buying is heavier, to SELL when selling is heavier. On an exact tie (1.0) neither side gets a point; the simulation's scorer gave BUY 1 there, which was wrong (INVEST, 2026-11-13).
- Volume building: average of the last 5 sessions against the 50 sessions before them: 3 points at 1.5 times, 2 at 1.2, 1 at 1.0. To BUY if the price rose over those 5 sessions, to SELL if it fell.

### I. Days in a row (10)
Closes in a row counting today: 3 or 4 gives 10, 5 gives 7, 2 gives 6, 1 gives 3, 6 or more gives 3. An up streak scores for BUY, a down streak for SELL.

### J. Stochastic (10)
13-week stochastic, 7 points:
- Under 30 and rising: BUY 7. Under 30 and falling: BUY 3. Under 30 and down 10 points or more in 5 sessions: BUY 0.
- Between 30 and 80: rising gives BUY 4 and SELL 1; falling gives BUY 1 and SELL 4.
- Over 80: falling gives SELL 7, rising gives SELL 3.

Daily stochastic (14-3-3), 3 points:
- Over 80 ("peaking"): SELL 3 if below its signal line, else SELL 2.
- Under 20 ("bottoming"): BUY 3 if above its signal line, else BUY 2.
- Between: 1 point to BUY if above its signal line, 1 to SELL if below.

### K. Strength (10)
Change in the stock (adjusted close) minus the change in the benchmark: against its sector fund over 63 sessions (3 points) and 5 sessions (2), and against the S&P 500 over 63 sessions (3) and 5 sessions (2). Ahead scores for BUY, behind for SELL.

### Lean and verdict (the timing hold-back is DROPPED, ruling I)
- Lean = BUY score minus SELL score (called the **bias** on the panel). Lean sets the colour and the verdict.
- Strong BUY at +25 or more. Mild BUY from +10. No edge today between. Mild SELL from -10. Strong SELL at -25 or less. These cut-offs are a first guess and are not tested.
- The timing hold-back (while the daily stochastic was over 80 a Strong BUY was shown as Mild BUY, under 20 a Strong SELL as Mild SELL, with a ring on the stock) was dropped by the owner on 2026-12-09 (ruling I): the 2026-12-08 backtest found the held-back Strong BUYs did BETTER than the shown ones (21 sessions: +1.28 points over the S&P 500 held, −0.14 shown). The daily stochastic is still read (letter J's 3 timing points, the Timing line of the write-up and the flag beside the ticker); it no longer changes a verdict. Open question 2 is closed by it.
- Sorting by verdict lists Strong BUY first, then by lean within each verdict.

### Horizon scores and tiers (owner rulings J and K, 2026-12-09; rules v21)
The daily BUY and SELL scores answer "is today the right time?". The horizons answer "where does this stock rank for the weeks ahead?" with the SAME letters, weighed differently for each horizon, and a tier that is a rank, not a promise. Nothing here changes a letter's reading or the daily scores.

Four horizons: **1 week** (5 sessions), **1 month** (21), **3 months** (63), **6 months** (126).

Each horizon's score is −100 to +100 (one decimal) = Σ layer weight × that layer's lean, where every lean is −1 to +1:
- Macro lean = (A + B + C + D BUY points − SELL points) / 25.
- Sector lean = (E + F BUY − SELL) / 15.
- Stock lean = Σ over G to K of split[letter] / 100 × (BUY − SELL) / max[letter], plus split[signal] / 100 × the week's rule 3 sign (+1 a rule 3 BUY, −1 a rule 3 SELL, 0 neither or both; rules 1 and 2 are left out, too few cases to measure).
- Options lean (**rules v22, ruling M, 2026-12-09: defined, and in SHADOW**) = Σ over three rows of split[row] / 100 × (BUY − SELL) / max[row], each read from the stock's own options chain as `desk-options` serves it (section 3), in words with no letter:
  - **Flow** (max 4): today's put/call (put volume over call volume) against the average of the stock's own last ten sessions that have one (at least five). At or under 0.60× the average BUY 4, at or under 0.80× BUY 2, under 1.25× nothing, under 1.65× SELL 2, else SELL 4. A thin day (under half the stock's usual volume) is not read. While the stock has no average yet, the level alone: under 0.50 BUY 2, at or over 2.00 SELL 2, between nothing. An average of exactly zero (ten sessions with calls and not one put) is a fact, not a missing average: any puts today are more than usual (SELL 4), none again is about usual. No call volume: not read.
  - **Unusual** (max 3): the day's unusual strikes (volume at least three times the open interest, at least 500 contracts and $250,000 of premium, out of or near the money) summed a side. One side's premium at least twice the other's leans that way: 3 points when a strike on that side traded at or above the mid (bought, not sold), else 2. Mixed, or none, nothing.
  - **Skew** (max 3): the stock's 5%-out put IV minus its 5%-out call IV, in points, against the MEDIAN skew across every stock read that day — the market's own skew is taken out, so the row reads the stock, not the day. At least 8 points flatter than the median BUY 3, at least 4 flatter BUY 1, within 4 nothing, at least 4 steeper SELL 1, at least 8 steeper SELL 3. No 5%-out strike quoted, or no median: not read.
  - The split by horizon (percent, sums to 100): **1 week** Flow 40 / Unusual 35 / Skew 25; **1 month** 30 / 20 / 50; **3 months** and **6 months** 0 / 0 / 100 (flow and a day's unusual strikes say nothing about a quarter; a skew does). The layer weights below are unchanged.
  - **SHADOW (ruling M, "Shadow first, then count").** The rows are computed on every scored stock and SHOWN in its card's Why block with the points they would add at the layer's ruled weight (`wRuled`; e.g. a full Unusual at 1 week = 30 × 35% × 3/3 = 10.5), flagged, in muted ink; the Weather deck says how many stocks lean each way; a pick's chips never carry them; **the layer's points in the score are 0 and its weight stays spread over stock, sector and macro in proportion** (`lyHzWeights`, as before), so no score, tier, pick or simulated trade moves. It comes out of shadow by a SECOND ruling, once a repo tool (`tools/options-lean-measure.mjs`) has measured 30 sessions of rows (about 2027-01-22) against the S&P 500 at 5 and 21 sessions — at least 500 cases and a 52% hit rate per lean side, the same floors as the tiers — and INVEST has had its say by mailbox. The rows of past sessions are rebuilt from each stock's ring, which carries the skew and the unusual sums a side from `desk-options` v2 on (section 13); sessions before that have only Flow.

Layer weights, in percent (stock / options / sector / macro):

| Horizon | Stock | Options | Sector | Macro |
|---|---|---|---|---|
| 1 week | 45 | 30 | 20 | 5 |
| 1 month | 45 | 20 | 25 | 10 |
| 3 months | 45 | 10 | 30 | 15 |
| 6 months | 40 | 5 | 35 | 20 |

The stock layer's split, in percent (sums to 100 a row). **G, H and K are ZERO at 1 week and 1 month** (ruling J): the backtest found moving averages, volume and strength NEGATIVE at every horizon; they keep half their daily share at 3 and 6 months, where the owner wants the trend read to count, under review once the measurement is in.

| Horizon | G averages | H volume | I streak | J stochastic | K strength | Rule 3 signal |
|---|---|---|---|---|---|---|
| 1 week | 0 | 0 | 10 | 70 | 0 | 20 |
| 1 month | 0 | 0 | 10 | 60 | 0 | 30 |
| 3 months | 17 | 8 | 5 | 42 | 8 | 20 |
| 6 months | 17 | 8 | 7 | 45 | 8 | 15 |

Tiers (ruling K) are RANKS across the scored stocks at each horizon, and only on the score's own side of zero: **Likely up** = the top 2% of scores (rounded up to a whole stock) with a positive score; **Lean up** = the next 5%; the mirror below zero gives **Lean down** and **Likely down**; every other stock is a **Toss-up**. Ties break by ticker. With 560 stocks that is 12 Likely and 28 Lean a side.

The measurement (ruling K, honesty): the same scorer is run on past sessions (`layersTierMeasure`: every price series cut to the session, the monthly rows to that month) and, per horizon and tier, counts the cases, the hits (beating the S&P 500 for an up tier or a toss-up, lagging it for a down tier, on the adjusted close) and the average excess in points. A tier's record is printed beside it ONLY once it rests on at least 500 cases, and reads "no measured edge" under a 52% hit rate; before that it says "not enough history". Known look-ahead, stated not hidden: a monthly FRED row is dated by the month it describes, so a past cut sees it a few weeks before the market did (letter C is 8 of 100). The measurement runs where the rules live, in the page's own BACKGROUND WORKER (`scripts/layers-worker.js`, 2026-12-09, later the same day): it loads the same config.js, data.js and layers.js under the page's `?v` token and runs `layersTierMeasure` once per day's payload, off the main thread, cutting the past `measure.stride` = every 5th session (weekly cuts, so overlapping cases do not inflate the count; about 12 s in Node on the live feed's 370 sessions, a second on the demo); a live result is kept in the browser (`localStorage` `ly_measure_v1`) under its session and rules version, the demo keeps nothing and measures only when a stock's write-up is first opened (its numbers are made up; a run at every demo load cost the UI suite's WebKit scenarios their time budgets), and the server never scores (section 13). The write-up prints each tier's record under its row; while the run is going, or in a browser without workers, it says so and a tier is a rank only. First live reading (the 2026-12-08 payload, 49 cuts): the DOWN tiers carry the edge (Likely down at 1 month 58% lagged over 552 cases; Lean down at 6 months 65%, −7.1 points over 700), the up tiers show none, and the 6-month Likely tiers rest on 300 cases, under the floor, until a deeper history is pulled. Weights and splits are the owner's starting values (ruling J) to be revisited by ruling, each quarter at most, with the measurement in hand; a change is a new issue of this file.

### Weather light (no points; owner ruling N, 2026-12-24; rules v23)
One reading of the whole market for the day, shown in the panel's head. It scores nothing: no letter, lean, verdict, horizon score or tier reads it.
- **Fear**: the VIX closed at 25 or more, OR fewer than 25% of the panel's S&P 500 members closed above their 50-day average. Either reading alone is enough.
- **Greed**: not fear, and 80% or more of the members closed above their 50-day average.
- **Ordinary**: every other day.
- Fear needs one reading; Greed and Ordinary need both. With a reading missing and no fear on the other, the light says "not read" and names what is missing. It is never guessed.
- The breadth is the one the scorer already works for letter B's label (adjusted closes, the members with 50 sessions behind them); the VIX is letter D's close.

Beside the state the head prints what the S&P 500 itself (SPY, adjusted) did after such days, measured once on 2026-12-24 over entries from 2017-12-27 to 2026-11-23 (2,239 sessions with a 21-session outcome; breadth from the index's members **as they stood on each date**, section 10). The table is `LAYERS_LIGHT_RECORD`; a re-measurement is a new issue of the rules.

| Day | Days | Separate episodes | Rose over 21 sessions | Average | Rose over 5 sessions | Average |
|---|---|---|---|---|---|---|
| Fear | 439 | 24 | 76% | +3.4% | 62% | +0.7% |
| Ordinary | 1,574 | n/a | 66% | +0.7% | 60% | +0.2% |
| Greed | 226 | 16 | 63% | +0.3% | 58% | +0.1% |
| Every day | 2,239 | n/a | 67% | +1.2% | 60% | +0.3% |

An episode is a run of such days with no gap longer than 21 sessions, so the 439 fear days are 24 separate events, not 439. Buying on an episode's FIRST day was followed by a rise in 14 of the 24; averaged over each episode's days, in 21 of 24: fear deepens before it turns, which is why the recipe line for a fear day reads "full size, bought in parts over several days". The three lines above and the recipe lines ("half size" on an ordinary day, "add nothing new" on a greed day) are code.TRADE's, from the study; the owner has not ruled on them (ruling N), and they are a reading, never an order. Greed's 63% is not below the every-day rate by more than its 16 episodes can carry (71% in 2018 to 2021, 51% since), so the light says no more of it than that nothing was gained by adding there.

### Flags (no points; shown beside the ticker and in the write-up)
- L Earnings: the stock reports soon. Not connected yet.
- M Thin trading: under $10 million traded a day on average over 20 sessions.
- N Economic release: a major release within two sessions.
- O Sector leader: a leader reports within five sessions (today: Nvidia for chip stocks).
- P Panic: VIX at 30 or more.
- Daily peaking / Daily bottoming: the daily stochastic is over 80 / under 20, with its value.

### Rule signals (a dot beside the ticker; the week's signals, since Monday)
The panel marks a stock where rule 1 (BUY), rule 2 (SELL) or rule 3 fired this week, with the date. Whether a score should also need a rule to have fired is OPEN QUESTION 3. The definitions below are the owner's (2026-11-13); where the simulation's code differs, these win. Every stochastic here is the long-term 92-15-15 %K line, from the dashboard's own code.

Rule 3 (the plain cross of the long-term %K, with no %D test; owner, 2026-11-13, via INVEST at 9:10 AM PT, matching his daily phone alert):
- BUY: %K under 30 on the session before, and at or over 30 now.
- SELL: %K over 80 on the session before, and at or under 80 now.
- A touch does not count: %K sitting exactly on the line the session before is not a cross.

Rules 1 and 2. Days 1 to 3 are the run, day 3 is the session tested, and day 0 is the session before day 1.
- Rule 1 BUY needs all of:
  - on each of days 1 to 3, the close is at least 1.5% above the prior close and above that day's open;
  - the lowest low of the 60 sessions ending on day 3 was set no more than 10 sessions before day 1, or during the run;
  - day 0's close is no more than 8% above that low;
  - %K rises on each of days 1 to 3 and is at or under 30 on day 3;
  - it fires on day 3 only (day 0 is not itself a strong up day).
- Rule 2 SELL is the mirror:
  - on each of days 1 to 3, the close is at least 1.5% below the prior close and below that day's open;
  - the highest high of the 60 sessions ending on day 3 was set no more than 10 sessions before day 1, or during the run;
  - day 0's close is no more than 8% below that high;
  - %K falls on each of days 1 to 3 and is at or over 70 on day 3;
  - it fires on day 3 only (day 0 is not itself a strong down day).

## 5. Colours and type

- The dashboard's own heat scale, seven stops: #F63538, #BF4045, #8B444E, #414554 (zero), #35764E, #2F9E4F, #30CC5A. Canvas #262931. Labels white with a dark halo, as on the existing Heatmap.
- Lean view: colour = shown lean / 42, limited to -1 to +1, spread over the seven stops. BUY points view: (BUY - 15) / 60. SELL points view: (SELL - 15) / 60 on the red side.
- A ledger box A to D is coloured by (BUY - SELL) / its maximum. A sector's reading (the Sector column, a Tiles heading) by the colour view showing, over 15 points: the bias / 15, or BUY / 15, or SELL / 15.
- IBM Plex Sans for words, IBM Plex Mono for numbers.

## 6. Layout (the three decks, owner's "Yes to all" of 2026-12-09 on code.TRADE's redesign; the earlier decisions of 2026-11-12 to 2026-11-17 that still hold are kept below)

One self-contained dark panel with a thin outline (owner, 2026-11-12). It starts on the Stochastic charts' left edge and, on a screen 1120 pixels or wider, ends on the right edge of the Ask the desk panel (owner, 2026-11-13: "shrink its width so that it lines up with the ask desk"); narrower, it is as wide as the charts; on a phone it is full width with no sideways swipe. **No button in the panel changes its size, in any layout** (owner, 2026-11-15: "I don't want the panel to resize when clicking buttons. Keep it the same length in the smallest configuration"): a horizon, a mode, a sector filter, a search or the weather swap all redraw inside boxes whose height is fixed, and "Clear filters" keeps its place while off.

**The head.** Title, draft mark, lamp and the "as of" line; the controls on the right: the **horizon** switch (1 week, 1 month, 3 months, 6 months; remembered on the device), **Stocks / Options** (Options is offered only while the options feed has readings), the watchlist picker (all stocks, S&P 500 only, any watchlist, or one named list) and the search box (ticker or name; Enter opens the first match's card). Under them the Hover on/off switch and the three note buttons (How to read it, Cautions, Not in yet), the **weather light** on a line of its own (ruling N: `Weather: Fear | Ordinary | Greed`, the VIX close and the breadth it read, what the S&P 500 did after such days, the recipe line, and a "The record" note with the counts behind it; Fear wears the BUY ink, Greed the accent and never the SELL ink, since no state is a call to sell; its words follow the day and never a button, so the panel's height holds), and the coverage line ("51 S&P 500 + 3 watchlist stocks · close of … · rules v21 · 54 ranked"). One line saying what the horizon weighs and what its Likely tiers have done ("At 1 week the score weighs the stock 64%, its sector 29% and the market 7%; the options market's 30% is in shadow, spread over them until its record is in. Likely up: … Likely down: …") is the Picks deck's footer, inside the fixed-height box: its length changes with the horizon and the records, and a line it gains on a phone must take room from the scrolling picks, never move the panel.

**Deck 1, the Picks.** Two columns, **Likely up** and **Likely down**. Each column lists its Likely tier (the top or bottom 2%) and then its Lean tier (the next 5%), best first, each tier headed by its name, its cut and its count ("Likely up · top 2% · 11 stocks") and, under that, its **measured record** (ruling K: "58% beat the S&P 500 · +2.1 pts · 552 cases", or the floors' words). A column shows six picks and then "N more ▸". The toss-up (the other 86%) is not listed; the search finds any of them, under "Other matches · toss-up at 1 week". A pick is one row: ticker and name; the price and the day's change (in Options mode: the price and the **expected move** by the nearest expiry past a week, "±8.6% by 12/18"); and its **chips** — the readings pulling the score the tier's way, strongest first, up to three, each a one-word label and the reading in a few words ("Stochastic · %K 12 ↑", "Breadth · 0% above 50-day", "Relative · +0.11 pts vs S&P"), a rule that fired this week first ("Rule 1 BUY · 12/8"); in Options mode two chips plus the day's options flow (puts against calls, unusual strikes, the ATM implied volatility with "dear" or "cheap"). No letters anywhere (owner, 2026-12-08: "I don't need the lettering back"). Green favours a BUY and red a SELL, in this panel only (ruling A). The count line reads "39 picks · 560 stocks" (or "n of 39 picks" under a filter). A click opens the stock card.

**Deck 2, the Weather** (the layers every stock shares). Side by side with the picks from a panel 900 pixels wide (a 320-pixel column on the right, which sets the height of the picks' box; the picks scroll inside it); stacked on a narrower panel, where one box of 70% of the screen's height holds the picks or, on the "Market weather ▸" button, the weather in its place (a swap, never a second box). Three blocks, each headed by what it weighs at the horizon:
- **Market** ("counts 7% at 1 week"): the ten readings of letters A to D as tiles — Oil, Dollar, World (200-day), World (50-day), Rates, Inflation, Jobs, Fear, Breadth, Mood — each the reading in a few words and its points toward the horizon score, then "Market, net" with a centred bar and the net points of the layer's maximum. Hover a tile for the full reading and the series the rule read.
- **Sectors** ("count 29% at 1 week · click one to filter the picks"): the eleven sectors ranked by their own E + F lean, best first, each its rank, short name (Tech, Comm, Disc, Staples, Health, Fin, Ind, Energy, Util, RE, Mat), a bar on the heat scale and the lean of ±15. A click filters the picks to that sector; a second click clears it. Hover for the driver and the fund against the S&P 500.
- **Options market** ("30% at 1 week, in shadow" while the lean runs in shadow, ruling M; "counts 30%" once it is ruled on): the feed's readings across every stock it read — the day's put/call over every stock read, and "about usual · 10-day 0.93" judged on a MATCHED universe: the stocks whose rings carry every one of the last ten sessions, today against those sessions' average, so a stock new to the feed is read today but never compared with a past it had no part in, VIX9D over VIX, SKEW and VVIX each with a word, "Unusual strikes today: 9 call-heavy · 10 put-heavy · 54 stocks read", and a line with the readings' date. Readings, never a BUY or SELL ink — the call-heavy and put-heavy counts included; a last line says how many stocks lean up and how many down on their options rows at the horizon, and that nothing counts yet (ruling M). Without the feed: "No options readings: …".

**Deck 3, the stock card** (opens through the dashboard's own dialog, ruling E, on a click, on Enter in the search box, or from a simulated trade's "Simulate trade" link). Top to bottom: sector, membership and price; the **Horizons ladder** — four rungs, 1 week to 6 months, each the tier in words on the heat scale, the signed score and its measured record, the panel's horizon pressed; pressing another rung rewrites the Why block in place, the panel's own horizon untouched; then **Why, at 1 week** ("score +64.9 · 1st of 54 · Likely up"): the score split into its four layers — Stock, Options, Sector (named), Macro — each with its share of the score ("64% of the score", a bar) and its points, and each layer into its rows, one per reading: a one-word label, the reading in words and its points on the horizon score's scale (the rows add up to the layer, the layers to the score; G, H and K have no rows at 1 week and 1 month, ruling J; the last stock row is Rule 3 this week). The Options layer (ruling M, in SHADOW) is headed "30% in shadow" and "would add +10.5": its rows — Flow, Unusual, Skew at 1 week and 1 month, Skew alone at 3 and 6 months — are drawn in muted italics with the points they would add at the ruled weight, each hoverable for the reading behind it, and a note says the weight stays spread until the record is in; they add to no score. A stock whose chain the feed missed says so and has no row. Hover a row for the evidence card with the series it was read on. Then the **Options market** block for the stock (section 13), **Today** (the BUY and SELL scores every letter adds up to, the verdict and bias — what a simulated trade records), the flags L to P, and the price with its averages and the two stochastics over the last 180 sessions.

**Hover.** The Hover switch (on by default, remembered on the device) turns every hover-over display on or off. The ONE evidence card (since 2026-12-08, owner: the readings "as a hover over to support the rating in each of the pertinent display boxes") serves a pick (each stock letter in words with its points and the 13-week %K strip with the 30 and 80 lines), a market tile (oil and the dollar for A, world stocks with their averages for B, the 10-year yield for C, the VIX with the rule's 17, 22 and 25 lines and Fear & Greed with its 25 and 45 lines for D), a sector (the driver's series and the fund against SPY with the five scored sessions shaded), a Why row (the price with its averages for G, the volume bars against their 50-day average for H, the closes of the streak for I, the two stochastic strips for J, the stock against its sector fund and SPY rebased over 63 sessions for K; the market series for a macro row), the Trading signals rows and the Simulated trade rows. Keyboard focus shows it too (only a focus the keyboard brought); a touch opens the card or the window instead. The card is capped at the window's height; in a window too short for the readings and the pictures, the pictures go, last first, and a line says so. Nothing in a card is a second computation: the numbers are `layersScore`'s and `layersHzBreakdown`'s, the pictures `layersPic*`'s (pure, unit-tested).

Gone with the redesign (2026-12-09): the ledger of A to D boxes with their detail cards, the tiles-by-sector view, the table of letters, the colour-by switch, the sector dropdown and the "Signals this week only" box. What they showed is in the Weather deck, the chips and the card.

## 7. What the trading app's own rules require

Checked on 2026-11-12 against claude.trading's CLAUDE.md, the house design standard it imports (design.md), DESIGN-GAPS.md and the "Daylight desk ledger" design record. Nothing was changed. The simulation was built to be judged, not to those rules, so the app version must be rebuilt to them.

Already in line:
- Plain HTML, CSS and JavaScript, no build step.
- IBM Plex Sans and Mono, and the dashboard's own seven-stop heat scale with white haloed labels.
- Sector and watchlist pickers are native dropdowns. The search box is a real search field with a spoken label.
- Sortable headers are real buttons and the header cell says which way it is sorted. The table scrolls inside its own box with the header in view, and the page never scrolls sideways.
- No `overscroll-behavior`, no `touch-action: none`, no native confirm or alert boxes.
- A verdict is always words and a number, never colour alone. Reduced-motion is honoured. Zooming is never blocked.
- No AI cost: the scores are arithmetic.

Not in line, to fix when it is built:

| # | Rule in the trading app | The simulation today |
|---|---|---|
| 1 | Green and red are for profit and loss only, never decoration | Green and red mean BUY and SELL. Needs the owner's ruling recorded in the app. |
| 2 | Every panel carries a data-state lamp and an as-of stamp | An as-of line only, no lamp. |
| 3 | Live mode shows real data or nothing; made-up data only under ?demo=1 | One snapshot baked into a file. Typed by hand: the Fed and AAII labels, two earnings dates, the economic dates, Nvidia's date, and the sector of the 57 watchlist stocks. |
| 4 | All page text is written with textContent, never innerHTML | Built with innerHTML throughout. |
| 5 | Every colour and size comes from tokens.css | About 75 colours and many sizes are written straight into the styles. The dark panel needs its own token scope, as the charts panel has. |
| 6 | Use the house components; a screen never adds its own button, pill, card or dialog | Its own segmented buttons, pills, chips, cards, tooltip and side drawer. |
| 7 | All dialogs open through openModal() and closeModal(); a long detail view is its own page with one Back | The stock write-up is its own slide-in drawer. |
| 8 | A table row opens through a button on its name, never a clickable row | The whole row is the button. |
| 9 | Targets at least 44 by 44 pixels; inputs at least 48 high with 16-pixel text | Filters 36 high with 14-pixel text; note buttons 28 high; table rows 34 to 43 high. The owner asked for this tight size, so it needs his ruling or a line in DESIGN-GAPS.md. |
| 10 | Never cut a label with "…": wrap it | Company names in the table, and sector names in a narrow ledger, are cut with "…". |
| 11 | Sort arrows are ▲ and ▼; one shared comparator sorts every table | Arrows are ↑ and ↓ with its own sorting. |
| 12 | Filters have a visible label and a "Clear filters" link; the search box shows a magnifying glass and "Search stocks…" | No visible labels, no clear link, placeholder "Ticker or name". |
| 13 | Price changes show 2 decimals | 1 decimal. |
| 14 | Heights tied to the screen use dvh after a vh fallback | One 80vh without dvh. |
| 15 | Hover is always paired with focus or tap | Cell readings show on mouse hover; since 2026-12-08 keyboard focus (and only a keyboard's) on a tile, a signal ticker or a trade row shows the card too. Touch reaches the same readings through the write-up and the trade's window. |
| 16 | Empty state wording: "No stocks match your search." with Clear search | "No stock matches these filters." |
| 17 | Loading shows "Loading…" where the content will appear | Not needed for a baked snapshot; needed in the app. |
| 18 | Each new panel gets its own test scenarios, demo data and a contrast check of its token pairs | None. |

Owner's rulings for the build (answered 2026-11-13 7:28 AM PT: "Let's proceed with your suggestions", and he placed the panel himself). code.TRADE records each one in the app's CLAUDE.md as an owner ruling, or as a line in DESIGN-GAPS.md, the way that file already does.
- A. Colour: this panel may use green and red for BUY and SELL. This panel only.
- B. Size: the tight sizes stay on a computer (they are under the 44 and 48 pixel floors). A phone gets the full sizes.
- C. Names and labels: company names may be cut with "…", and the filters carry no visible labels, as in the simulation. An exception to the house rule, for this panel.
- D. Scrolling: the dashboard's ban on `overscroll-behavior: contain` stays. This panel's table is built without it.
- E. The write-up opens as a dialog, like the dashboard's symbol window, through the app's shared dialog opener.
- F. Name and place: "Layers Heat Map". It sits RIGHT ABOVE the Stochastic charts panel (the owner's words: "right above the stochastic panel in the trading window").
- G. Scope: funds, indexes and non-S&P Nasdaq and Dow stocks are left out for now, and the panel says so.
- H. Data: a new daily feed is accepted in principle. code.TRADE shows the owner its plan and gets his approval before any deploy or database change. The Fear & Greed history may come from the community file, marked stale if it stops updating.

Owner's rulings on the redesign (answered 2026-12-09, "Yes to all" to code.TRADE's three recommendations after the 2026-12-08 deep analysis and backtest; the proposal doc and the backtest findings are in that thread's record):
- I. The timing hold-back is DROPPED. The verdict is the lean itself. The daily stochastic stays as a reading (letter J, the Timing line, the flag).
- J. Horizon scores for 1 week, 1 month, 3 months and 6 months are built from the same letters with the layer weights and letter splits of section 4 (stock / options / sector / macro: 1W 45/30/20/5, 1M 45/20/25/10, 3M 45/10/30/15, 6M 40/5/35/20; G, H and K zero at 1 week and 1 month). These are starting values, revisited by ruling with the measurement in hand.
- K. Tiers are ranks (Likely = top or bottom 2%, Lean = the next 5%, the rest a toss-up), each with its measured hit rate against the S&P 500 printed beside it once it rests on 500 cases and clears 52%; "not enough history" or "no measured edge" otherwise. Never a likelihood without a measurement behind it.
- L. The redesign's shape: one panel with three decks (Picks, Weather, Stock card), a horizon switch and a Stocks / Options mode. The options-market layer is accepted in principle through a new nightly feed on the allowed Yahoo host (per-contract volume, open interest, implied volatility: put/call against its own 10-day average, unusual strikes, ATM IV and skew, the straddle's expected move); its deploy, like every deploy (ruling H), gets its own OK when it is ready. Options mode: an expiry 7 to 14 sessions out, the target half the expected move. The Trading signals panel stays as it is. A deeper history pull (10 years, for the measurement) is accepted once step 2 is live. Steps: 0 these rulings, 1 the scorer and the measurement (this issue), 2 the measurement's run (it went to the page's background worker, not a server row: the server holds no rule; section 12, 2026-12-09) and the options feed, 3 the decks on the demo page then live, 4 tests.
- M. The options lean (2026-12-09, late, on code.TRADE's proposal of the same day after the first live sweep): **"Shadow first, then count."** The three rows (Flow, Unusual, Skew, section 4) are built and SHOWN with the points they would add, and count in nothing — the layer's weight stays spread — until a 30-session record is measured (5 and 21 sessions against the S&P 500, at least 500 cases and 52% a lean side) and the owner rules it on by a second ruling; INVEST may amend the rows by mailbox meanwhile. Every deploy the record needs (the ring extension, `desk-options` v2) gets its own OK (ruling H).
- N. The weather light (2026-12-24). The owner's only word on it is one press on code.TRADE's card after the deep dive of that day (section 10): the option "Weather light + basket button", described on the card as "a Fear/Ordinary/Greed light with measured odds in the panel head, and a 'basket of 12' button that opens 12 equal simulated trades with a 21-session close". He pressed it while the study's first figures stood; the basket's figure was withdrawn the same day (it rested on today's member list, section 10), so the button is NOT built and waits on his word, and the light is built on the corrected record. The ruling covers the light being there, in the head, with measured odds, and nothing more: the three lines (VIX 25, breadth 25% and 80%), the record's table and the recipe words in section 4 are code.TRADE's, taken from the study, and the owner has ruled on none of them. A reading with no points.
- Hand-over to INVEST: INVEST owns the scoring and tries each change in its simulation; code.TRADE sends it these rulings by mailbox and writes INVEST's counter-proposals, if any, into this file as a new issue (section 0). A ruling of the owner's stands until he changes it.

With these rulings, rows 1, 9, 10 and 12 of the table above (the visible-label part of 12) are settled as exceptions. Every other row is still to be fixed in the build.

How the build meets ruling D (agreed 2026-11-13): the house table and dialog styles carry `overscroll-behavior`, which the dashboard bans, so this panel uses the dashboard's own table and its shared dialog opener. Nothing visible changes; it is noted in DESIGN-GAPS.md.

Hand-typed inputs (agreed 2026-11-13): the app shows real data or nothing, so the Fed and AAII labels, the earnings dates (flag L), the economic release dates (flag N) and a leader's report date (flag O) stay out until each has a real source, and the panel lists them under "Not in yet". Until then the Labels box shows the S&P 500 level only.

## 8. Open questions (INVEST, for the owner)

1. Jobs: scored the test's way (weak jobs help a BUY) or the usual way?
2. CLOSED 2026-12-09 (ruling I): the timing hold-back is dropped, so neither the hard lines nor a gradual rule applies.
3. Should "the right time" also need rule 1, 2 or 3 to have fired? Today several energy stocks show Strong BUY in the week a rule 3 SELL fired.
4. Keep the Labels box or drop it?

Questions 5 to 7 (rule 3 crossings, written rules 1 and 2, the phone ledger) were answered by the owner on 2026-11-13 and are written into sections 4 and 6.

## 9. Not in yet

- Earnings dates (the calendar is not connected; Yahoo publishes them, one more request per stock).
- Confirmed economic release dates, a leader's report date (flag O), and the Fed and AAII labels.
- Real data: the daily feed is written (step 2, section 13) but not deployed. Until the owner approves its deploy and it is switched on (step 3), the panel runs on made-up data under `?demo=1` only and stays hidden on the live site.
- Funds and indexes; every Nasdaq and Dow stock.
- The options lean counting in the score: its three rows are defined (rules v22) and run in SHADOW (ruling M) — shown, measured, counted in nothing — until the 30-session record is in (about 2027-01-22) and the owner rules it on. Sessions before `desk-options` v2's ring carry only Flow in the record.

## 10. What the tests showed (6 years of daily bars, today's S&P 500 members, so winners are over-counted)

- 13-week stochastic under 30: +2.1% over the next 20 sessions against +1.2% on all days, rising or falling. Only +1.4% when it had dropped 10 points or more in 5 sessions.
- Daily stochastic over 80: +0.2% over the next 5 sessions against +0.3% on average (a small drag, not a reversal). Under 20: +0.45%.
- Price up over 5 sessions on 1.5 times normal volume: +1.6% over 20 sessions against +1.0% on quiet volume. Heavy volume on falling prices was also followed by gains (+1.8%), so the SELL side of letter H is not supported.
- Fear & Greed under 25: +2.9% over 20 sessions, positive in every year. 25 to 45: +1.6%. 45 to 75: +0.3% to +1.0%. Average day: +1.3%. No reading was followed by a fall.
- Unemployment higher than three months earlier: +1.9% over 20 sessions against +1.1% when lower (about 70 monthly reports, a thin test).
- The scores were tested only on days a rule fired. For a stock with no signal the score is an untested ranking. The best SELL settings were about a coin flip.

What rests on the owner's judgement, not on a test: the verdict cut-offs, the points given to each letter, and the horizon weights and splits (starting values, ruling J).

The 2026-12-08 backtest (code.TRADE, the live `desk-layers` payload replayed through `layersScore` over 235 start dates, Dec 2025 to Nov 2026, 130,480 stock-days, excess over SPY): the daily verdict tiers had NO edge at 1 week or 1 month (Strong BUY 5 sessions −0.38 points, 46% beat); at 6 months Strong BUY averaged +6.27 but only 46% beat; sector E+F was the strongest reading at every horizon (information coefficient ×100: +6.9 at 21 sessions, +16.9 at 126); a low 13-week %K helped (0–20 bucket +1.1 at 21, +3.3 at 126; 80–100 −2.3 at 126); letter J positive; letters G, H and K negative at every horizon; the hold-back was counterproductive (held Strong BUY 21 sessions +1.28 against −0.14 shown); rule 3 BUY (953 cases) best at 21 sessions +1.06 (55%). One year of data, so the measurement of section 4's tiers replaces it as history builds.

The 2026-12-24 study of the odds at one week to one month (code.TRADE, at the owner's ask; ten years of Yahoo daily bars, 203 indicators at 5 and 21 sessions, twelve-name baskets held 21 sessions, the panel's own tiers replayed; working files kept outside this repository):
- **A caution that rules every test in this section.** Run on TODAY's member list through history, a basket of the twelve strongest 12-month-momentum stocks beat the S&P 500 in 66% of 21-session windows. Run on the index's members AS THEY STOOD on each date (755 members since 2016, renames followed; 85% of a day's members priced in 2018, 99% in 2026), it beat it in 53%, rose in 61% and trailed the index's own 67%. The 66% was look-ahead: 44% of the basket's slots were stocks that had not yet joined the index, picked because they later did. A test of stock selection on today's list measures the list.
- On members of the day, no indicator of the 203 picks stocks at these horizons: the best top-7% hit rate against the index was 50.5%; 8 of 406 tests cleared |t| 2 and none 3; only short-term reversal kept its sign in both halves.
- The panel's tiers on members of the day: at 1 month Likely up beat the index 52% of the time (+0.8 points) and Likely down lagged it 55% (−0.7), yet a Likely-down stock still ROSE 54% of the time, so a short on it lost more often than it won; at 1 week both sides were a coin flip. A 13-week %K of 10 or less beat the index 55% of the time.
- Shorts: no setup tested made money in more than 47% of baskets (31 to 37% on fear days); what looks like an edge against the index is mostly the equal-weighted list lagging the weighted index (it beat it in only 44% of windows).
- What did hold is the index's own record by the day's weather, counted in separate episodes as well as days: the table under "Weather light" in section 4. Fear's rate held in both halves (83% to 2021, 69% since) and was 60% or more in every year. A 3% profit target lifts the share of winning 21-session holds from 67% to 72% (85% on fear days) and lowers the average; a stop lowers both.
- Implied volatility stood above the volatility that followed 75 to 82% of the time (unchanged by the membership correction).
Proposed from it and NOT ruled: the 1-week horizon's weights and the down tiers' wording. Neither has been sent to INVEST; that waits on the owner's word.

## 11. Cautions shown on the panel

- The scoring is a draft and has not been approved.
- Red marks the least bad setting for a SELL.
- A score is a ranking aid. A signal is a watch alert, never an order.

## 12. Changes

- 2026-12-24, code.TRADE, the owner's press of "Weather light + basket button" on code.TRADE's card after the deep dive of the day (ruling N, section 7, which says how far that press goes; the study and its correction, section 10): **rules v23**, the **weather light**. Section 4 "Weather light" is new: Fear (VIX at 25 or more, or under 25% of members above their 50-day), Greed (80% or more, no fear), Ordinary (the rest), a reading with NO points; `LAYERS_RULES.light` holds the three lines, `LAYERS_LIGHT_RECORD` the S&P 500's measured record after such days (members as they stood on each date; days and separate episodes), `layersWeatherLight` reads the scored day's own VIX close and breadth, and the head prints the state, the two readings, the record and the recipe line, with a "The record" note (section 6). No letter, lean, verdict, horizon score or tier changed: the v22 scores are the v23 scores. The basket button offered on the same card is not built (its figure was withdrawn, section 10).
- 2026-12-10, code.TRADE, the options feed's ring for the record: `desk-options` v2 deployed on the owner's "Deploy desk-options v2 now" (ruling H; section 13), so from the 2026-12-10 session every stock's ring entry carries the nine fields the options lean's record (ruling M) rebuilds a past session from, and a missed session no longer trims a ring. No rule or number changed.
- 2026-12-09 (late), code.TRADE, the owner's "Shadow first, then count" on code.TRADE's options-lean proposal (ruling M, section 7; the proposal and its Dec 9 counts went to INVEST's mailbox the same afternoon): **rules v22**. Section 4 "Options lean" is now a rule — Flow (put/call against the stock's own ten-session average, max 4), Unusual (one side's unusual premium at twice the other, max 3), Skew (the stock's 5%-out skew against the day's median across stocks, max 3), split 40/35/25 at 1 week, 30/20/50 at 1 month, Skew alone at 3 and 6 months — running in SHADOW: `layersOptionsRows`, `layersOptionsLean` and `layersOptionsApply` in `scripts/layers.js` compute the rows and leans on every scored stock after each score, `layersHzBreakdown` carries them as the options layer's rows with the points they would add at the ruled weight (`wRuled`, `would`), flagged `shadow`, its `pts` 0; the card's Why block draws them muted and italic under "30% in shadow", the Weather deck counts the stocks leaning each way, the weights line and the not-yet note say so; chips never carry them. **No score, tier, pick or trade changed** (`lyHzWeights` still spreads the weight; `LAYERS_RULES.horizons.options.shadow` is the switch, a ruling away). For the record: `desk-options` v2 (written, NOT deployed, its own OK) extends each stock's ring entry from four fields to nine (skew and the unusual premium and at-the-mid counts a side), `layersOptionsReadAt` rebuilds a past session's reading from the ring, and `tools/options-lean-measure.mjs` measures saved bodies (5/21-session excess against SPY by lean side, the 500 / 52% floors). Unit-tested; S82 checks the rows. Page and rules only: no migration, no deploy. Codex's P2s on the record, fixed in the same PR: the ring reader rounds the stored four-decimal put/call to two before the ratio, as the live reader rounds today's (a ratio near a Flow cut-off read a different row in the record than on the card); a session is counted only where a SAVED ring holds it with its ten-session window intact — a full ring (60 entries, `desk-options`' cap) has lost the sessions its first entries were read against, and two saved rings with a gap between them would hand the reader the older ring as the window after the gap — otherwise `truncated` in the output, though such a stock's skew that day still enters the day's median, as it did live; the day's median is over every stock read before any is dropped; only stocks the scorer scored that day are measured (`layersEligibleAt`, now the scorer's own gate too); and an average put/call of exactly zero reads as a fact (section 4), not as a missing average. Two more: a ring ONE short of the cap (59) is not proof of the feed's start either — v1 trims a MISSED stock's full ring to 59 and appends nothing — so the record skips the head of a 59-entry ring too (a ring under 59 has never lost an entry), and `desk-options` v2 keeps a missed stock's ring whole; and a stock's card left open across a new session now moves to that session's object (`lyCardRefresh`, every block rebuilt in place), so the Why block a later options body repaints reads the object the readings were applied to — a stock the new session left out keeps its card whole until reopened.
- 2026-12-09 (step 3 of the redesign), code.TRADE, the owner's "Yes to all" on the three-deck shape proposed on 2026-12-08: the panel is rebuilt as **Picks / Weather / stock card** (section 6 rewritten): a horizon switch (1 week to 6 months) and a Stocks / Options mode in the head; the picks are the Likely and Lean stocks of each side, best first, each tier headed by its measured record, each pick with the readings pulling its score the tier's way as chips in words (no letters); the weather ranks the market's ten readings, the eleven sectors (a click filters) and the options market across every stock read, each block with its weight at the horizon; the card carries a horizon ladder and a Why block that splits the score into its four layers and their rows, in words with their points, the rows summing to the layer and the layers to the score. The ledger, the tiles-by-sector view, the letter table, the colour-by switch and the signals-only box are gone. Pure helpers in `scripts/layers.js` (`LAYERS_WORDS`, `layersHzBreakdown`, `layersPicks`, `layersPickChips`, `layersShortReading`, `layersSectorRank`, `layersOptionsMarket`), unit-tested; S82 rewritten. No scoring rule or number changed: the breakdown is `layersHorizons`' own arithmetic shown row by row (each row's BUY points less its SELL points, scaled by its letter's split and its layer's weight), and the options layer still carries no points (ruling L).
- 2026-12-09 (later still), code.TRADE, step 2b of the redesign, the options feed: `supabase/functions/desk-options/index.ts`, a second feed built like `desk-layers` (section 13), gathers each scored stock's Yahoo options chain once a session and the three volatility indexes; the page prints the readings in an "Options market" block of the write-up, right after the Horizons (section 3, section 4 "Options lean", section 13). READINGS ONLY: the options lean is not ruled, so nothing scores and `lyHzWeights` is unchanged; the feed is NOT deployed and the page never asks while `DESK_OPTIONS_LIVE` is false. No migration (the same `desk_feed_cache` table), no rule change. Codex's review of the same PR (five findings, all taken): the straddle is read at ONE strike, the call and the put nearest the spot that share it (no pair, no expected move); a sweep step writes only the stocks whose previous rows (their 60-session rings) it has read, and a failed read fails the step instead of rewriting a stock from an empty ring; the volatility indexes keep only sessions up to the target (a sweep finishing during the next session must not store that session's partial bar as the close); and the page's 10-session put/call and volume averages count the sessions in the window that HAVE the reading (at least five) and say how many.
- 2026-12-09 (later), code.TRADE, step 2a of the redesign: the tier measurement RUNS IN THE BROWSER, not in a nightly server step. `desk-layers` gathers and never scores (section 13), so a server-side run would have needed a second copy of the rules; instead `scripts/layers-worker.js`, a background worker started by the page under its own `?v` token, loads the same three scripts and runs `layersTierMeasure` once per day's payload (section 4, Horizon scores and tiers); the demo (made-up numbers) measures only when a stock's write-up is first opened, so a demo page load starts no worker. `measure.stride` 5 (weekly cuts) added to `LAYERS_RULES`; the write-up's Horizons block prints each tier's record under the honesty floors with how it was measured, and the not-yet list says which cells are still under 500 cases. Page and rules only: no migration, no deploy; the options feed stays step 2b.
- 2026-12-09, code.TRADE, the owner's "Yes to all" on code.TRADE's three recommendations after the 2026-12-08 deep analysis (rulings I to L, section 7): **rules v21**. The timing hold-back is dropped (section 4; the lean is the verdict, the ring is gone from tiles and table, the daily stochastic stays a reading). Every stock carries a **horizon score and tier** for 1 week, 1 month, 3 months and 6 months (section 4, Horizon scores and tiers: layer weights, letter splits with G, H and K at zero for 1 week and 1 month, rank tiers), shown in the write-up's Horizons block and the hover card, recorded in a simulated trade's snapshot; the tier measurement against the S&P 500 (`layersTierMeasure`, `layersTierWord`) is written and unit-tested, its nightly run and the options feed are step 2. Open question 2 closed; section 10 carries the backtest. Sent to INVEST's mailbox the same day for its counter-proposals. Page and rules only: no migration, no deploy.
- 2026-12-09 (after the close), code.TRADE, the options feed goes LIVE: `desk-options` deployed on the owner's "Deploy desk-options now" (ruling H) and its first sweep, session 2026-12-09, checked (section 13: 561 stocks read, 2 missed, the logs clean); `DESK_OPTIONS_LIVE` turned on in the page, so a stock's write-up and the Weather deck now print real options readings. READINGS ONLY, still: the options lean is not ruled and nothing scores (section 4). No rule change.
- 2026-12-09, code.TRADE, the owner's ask ("Can you make it close? The switch off and on.", of the Trading signals panel): the panel's body (sub-line, filters, the year of rows) starts collapsed behind a Show / Hide switch in its head, remembered per browser; the head keeps the title, lamp and stamp. Page only: no rule, number, migration or deploy.
- 2026-12-08, code.TRADE, the owner's ask (after the forty readings behind a one-week BUY or SELL were listed: "Can the above be displayed as a hover over to support the rating in each of the pertinent display boxes?", then "proceed"): every rating box's hover card now carries the readings with their points AND a picture of the series the rule read (section 6); the one card also serves the Trading signals rows and the Simulated trade rows. The pictures are pure data from `layersPic*` in `scripts/layers.js`, drawn by `lyPicSvg` in `scripts/app.js`; the card moved out of the Strategies Chart's section so the other two panels can show it (it is hidden in live until the feed answers). Section 6 and ruling 15's status updated. Codex's three findings on the PR (a tap's focus or a dialog's returned focus drew the card on a touch screen; a short window clipped a card in silence; a trade card headed by the snapshot's session rather than its opening time) fixed in the same PR, section 6. Page only: no scoring rule or number changed, no migration, no deploy.
- 2026-11-17, code.TRADE, the owner's asks ("every stock has its own sector, and it's not shared with other stocks", "Shouldn't sector have a value or weight? And should it be next to G?", "I wanted to display the weight and abbreviate the name", then "yes" to the plan; and "I don't like the word lean"): the eleven sector boxes left the ledger, whose half is now a fixed 236 pixels (A to D and Labels one a row); a Sector column right before G carries each stock's sector, its short name over its E + F reading, sortable; each Tiles heading carries the same reading; the sector dropdown is the only sector filter. The BUY score minus the SELL score is now called the **bias**, and the verdicts Leans BUY / Leans SELL are Mild BUY / Mild SELL (a simulated trade saved earlier reads in the new words). Section 1, 5 and 6 updated. Layout and words only: no scoring rule or number changed.
- 2026-11-17, code.TRADE, the owner's ask (relayed by INVEST, then confirmed with a screenshot of INVEST's 10 AM email: "basically, I'm asking for this email is to be another panel"): a **Trading signals** panel under the Strategies Chart row lists rules 1 to 3 (section 4, Rule signals) for every session of the last year, newest week first, a week drawn as the email reads it. It runs the SAME `layersRuleAt` over the same feed, so it and the Strategies Chart's dots cannot disagree; it adds the watchlist ETFs, which the scorer still leaves out. For a full year the feed keeps 370 sessions instead of 300 and sends the watchlist ETFs' bars (`desk-layers` v2, section 13; built, deployed only on the owner's OK). No scoring rule changed.
- 2026-11-15, code.TRADE, the owner's ask ("That's the new name for our layers heat map. It's going to be called strategies chart"): the panel's title on the page is now **Strategies Chart**; the code, ids, files and this file keep the `layers` name. The same day the owner asked for simulated trades beside it: a panel to the right of the chart (from 1120px up) records each made-up trade with every Strategies Chart reading for that stock at the moment it was opened, and a stock's write-up gains a "Simulate trade" button. The panel only READS the scores; no scoring rule changed.
- 2026-11-15, code.TRADE, the owner's ask ("I don't want the panel to resize when clicking buttons. Keep it the same length in the smallest configuration"): the panel's height is the left half with no ledger card open, held in every layout; an opened card scrolls inside the ledger's own box, which brings its foot into view, and "Clear filters" keeps its place while off. Section 6 updated. No scoring rule changed.
- 2026-11-14, code.TRADE, the owner's "Deploy it now" on step 3: `desk-layers` is deployed on Supabase and the panel is switched on in live (`DESK_LAYERS_LIVE`). The first day's gathering (session 2026-11-13) was checked before the switch: 561 stocks in, 67 names left out with their reason, the page's own decoding and scoring gave 558 scored stocks across the 11 sectors (section 13). No scoring rule changed.
- 2026-11-14, code.TRADE, the owner's "Build it now" on step 2: the daily feed `desk-layers` is written and tested, not deployed (section 13). It gathers what section 3 lists from Yahoo, FRED, the S&P 500 constituents file and the community Fear & Greed file, and serves it; the scoring stays in the browser. The page asks it only once the switch `DESK_LAYERS_LIVE` is on (step 3). A Fear & Greed history more than a week older than the session is called STALE on the panel and letter D still uses its last reading (ruling H). No scoring rule changed.
- 2026-11-13 3:00 PM PT, code.TRADE, the owner's ask ("shorten the left side of the panel to give the right side enough space"): the right half is at least 604 pixels, so the table never scrolls sideways; the left half gives up the room, carrying the sector boxes three to a row under 340 pixels; the halves stack on a panel under 880 pixels (the panel's own width decides, no longer the window's 860). Section 6 rewritten to match. No scoring rule changed.
- 2026-11-13 1:40 PM PT, code.TRADE, the owner's asks ("the size cannot change when we go from table to tiles"; then "shrink its width so that it lines up with the ask desk"): both views now share the table's layout of two equal halves and the tiles scroll inside the right half as the table does, so switching views never changes the panel's size; under 860 pixels both sit in a box of one fixed height. From 1120 pixels up the panel ends on the Ask the desk panel's right edge (no 1356-pixel cap). Section 6 rewritten to match. No scoring rule changed.
- 2026-11-13 10:50 AM PT, code.TRADE, a reading of G (Codex review of PR #370), for INVEST to confirm: G scores ABOVE and BELOW, so a close exactly ON its average earns nothing on either side, and a cross needs a day strictly on the other side (a touch is not a cross, as in rule 3). The first build counted a close on the average as below, which gave SELL points to a flat price. No number changed.
- 2026-11-13 9:30 AM PT, code.TRADE: step 1 built (the owner's "Start step 1 now"): the panel, its scorer and its write-up on made-up data under `?demo=1`, hidden on the live site; section 13 added to say where each part lives. No scoring rule changed. The demo's "today" is the last completed session (after 16:15 ET), as section 3 says.
- 2026-11-13 9:15 AM PT, code.TRADE, INVEST's correction at 9:10 AM PT (replaces the 8:51 answer on rule 3): rule 3 is the plain cross of the long-term %K, with no %D test. BUY: under 30 the session before, at or over 30 now; SELL: over 80 the session before, at or under 80 now; a touch does not count. Reason: "%K above %D" came from the morning scan, which is now off, and the owner does not recognise it as his rule; the plain cross matches his daily phone alert. The panel's rule 3 dot now differs from the morning scan's definition on purpose.
- 2026-11-13 8:51 AM PT, code.TRADE, the owner's answers relayed by INVEST: rule 3 is the dashboard's crossing on the long-term lines (with %K above or below %D; replaced at 9:15 AM PT); rules 1 and 2 are written out (section 4, Rule signals), and these numbers win over the simulation's code; on a phone the ledger wraps into rows of two boxes, no sideways swipe (section 6). Open questions 5 to 7 closed.
- 2026-11-13 8:40 AM PT, code.TRADE: this file moved into claude.trading as the only master (owner: "push everything over to code.trade", "I want this panel to be contained in one single MD file"); section 0 rewritten to say so; the private simulation link taken out (the repository is public). INVEST's answers to code.TRADE's build plan written in: letter H gives no point on an exact 1.0 tie; the watchlist stocks' sector comes from Yahoo's profile mapped to GICS (section 2); the adjusted/plain close split and the dashboard's stochastic differences (section 3); hand-typed inputs stay out of live and ruling D is met with the dashboard's own table and dialog (section 7); "after the close" means the first visit after 16:15 ET (section 3). Open questions 5 to 7 added for the owner.
- 2026-11-13 7:35 AM PT: the owner's rulings A to H written into section 7; the panel sits right above the Stochastic charts panel; the build is code.TRADE's.
- 2026-11-13 7:25 AM PT, Version 20: a thin outline around the panel and a 10-pixel margin to the right of and below the chart, so the panel's right edge shows.
- 2026-11-13 12:03 AM PT, Version 19: a Hover on/off switch beside the note buttons.
- 2026-11-12 11:50 PM PT, Version 18: the two halves sit side by side from a window 860 pixels wide (was 1100), because the owner's window is narrower.
- 2026-11-12 11:38 PM PT, Version 17: first issue of this file. Table view is two equal halves; the filter row heads the chart; the ledger is four equal boxes and twelve equal boxes; the whole panel is the chart's width.

## 13. In the app (code.TRADE)

Where each part of this file lives in claude.trading. Changing a number here means changing it there, in the same pull request, with its test.

| Part | Where | What it holds |
|---|---|---|
| Every point value, cut-off, verdict line, horizon weight and split, tier cut, measurement floor and colour divisor | `scripts/layers.js`, `LAYERS_RULES` (stamped `v23`) | ONE frozen table; a new issue of the rules is an edit to it and its tests, nothing else |
| The scoring (A to K, the lean, the verdict, the flags, rules 1 to 3) | `scripts/layers.js`, `layersScore` | runs in the visitor's browser, on the dashboard's own `stochSeries` (92-15-15 and 14-3-3), never the charts' dashed partial line |
| The horizon scores and tiers (2026-12-09) | `scripts/layers.js` (`layersHorizons`, `lyHzWeights`, `lyHzSignal`, `LAYERS_TIER_WORDS`), `scripts/app.js` (`lyLadder`, `lyWhyBlock`, `lyHzLine`; `simSnapshot`'s `hz`) | `layersScore` calls it last; `hz[h] = { score, tier, layers }` on every stock, `horizons` on the result |
| The tier measurement (2026-12-09) | `scripts/layers.js` (`layersInputAt`, `lyCutSeries`, `layersTierMeasure`, `layersTierWord`) | the same scorer on past sessions; run by the page's background worker `scripts/layers-worker.js` once per payload (`measure.stride` 5, the live result kept in the browser; the demo measures on its first write-up), never by the server |
| The weather light (rules v23, ruling N, 2026-12-24) | `scripts/layers.js` (`LAYERS_RULES.light`, `LAYERS_LIGHT_RECORD`, `LAYERS_LIGHT_WORDS`, `layersWeatherLight`), `scripts/app.js` (`renderLayersLight`), `index.html` (`#layersLight`, `#layersNoteLight`), `styles/layout.css` (`.ly-light`, `.ly-lstate`) | pure: the state from the scored result's `outer.vix` and `breadth`, with the record of its state; the page prints it and builds the note once; tested in `tools/unit/layers.test.mjs` (every line of the rule, a missing reading, the record's sums) and S82 step 1b |
| The made-up data | `scripts/layers.js`, `buildDemoLayersInput` | generic large caps and invented tickers, never a holding; every signal kind, every tier and all five verdicts appear |
| The panel and the stock card | `index.html` (`#layersPanel`: `#layersHz`, `#layersKind`, `#layersWl`, `#layersQ`, `#layersGrid`, `#layersWeather`; `#layersDetailBackdrop`), `scripts/app.js` (`startLayers`, `renderLayers`, `renderLayersPicks`, `renderLayersWeather`, `lyLadder`, `lyWhyBlock`, `openLayersDetail`), `styles/layout.css` (`.ly-*`) | the card opens through the dashboard's `openModal` (ruling E); the dialog is the dashboard's own (ruling D); the panel's height never moves on a click (the weather's height is the picks' box from 900px, one 70svh box below it) |
| The three decks' data (2026-12-09, step 3) | `scripts/layers.js` (`LAYERS_WORDS`, `layersWord`, `layersHzBreakdown`, `layersPicks`, `layersPickChips`, `layersShortReading`, `layersSectorRank`, `layersOptionsMarket`) | pure: the score split into layers and rows (summing back to it), the picks by tier best first, a pick's strongest readings in a few words, the sectors ranked, the options market across the stocks read; unit-tested on the demo and by hand |
| Tests | `tools/unit/layers.test.mjs` (a worked example for every letter, the rules, the verdicts, the horizons, the decks' helpers, the colour pairs); the browser scenario S82 in `.github/scripts/ui-tests/tests/app.spec.js` (the decks, the card, the hover cards, the height rule, live hidden) | run by CI on every pull request |
| The hover cards' pictures (2026-12-08) | `scripts/layers.js` (`layersPicLetter`, `layersPicOuter`, `layersPicSector`, `layersPicSignal`, `layersPicSince`, `layersIndexOn`, `layersRuleWords`), `scripts/app.js` (`lyPicSvg`, `lyTipSignal`, `lyTipSim`, `lyHoverOn`), `index.html` (`#layersTip` in its own `.ly-scope` wrapper after the row), `styles/layout.css` (`.ly-pic`), `specs/strategies-evidence-card/` | pure data, drawn in the browser from the bars already scored; unit tests + S82 / S85 / S86 |
| The daily feed | `supabase/functions/desk-layers/index.ts` | gathers section 3's inputs once a day after 16:15 ET and serves them; scores nothing |
| Reading the feed | `scripts/data.js` (`deskLayers`), `scripts/layers.js` (`layersDecode`), `scripts/app.js` (`lyLivePoll`), `scripts/config.js` (`DESK_LAYERS_LIVE`) | the page asks only while the switch is on; hidden until a real payload is scored |
| Feed tests | `tools/unit/desk-layers.test.mjs`; the browser scenario S83 | the calendar, the roster, the parsers, the encoding round trip (scored the same both ways), a whole day's sweep |
| The options feed (step 2b, 2026-12-09; v1 deployed the same day; v2 — the nine-field ring entry for the options lean's record — deployed 2026-12-10) | `supabase/functions/desk-options/index.ts` | gathers each scored stock's Yahoo options chain once a session (three expiries) and the ^VIX9D / ^VVIX / ^SKEW closes into `desk_feed_cache` (`options:y:<SYM>`, `options:idx`, `options:body`); serves the newest body as gzip; scores nothing |
| The options lean in SHADOW (rules v22, ruling M, 2026-12-09) | `scripts/layers.js` (`LAYERS_RULES.horizons.options`, `layersOptionsRows`, `layersOptionsLean`, `layersOptionsApply`, `layersOptionsReadAt`, `layersUnusualSums`; `layersHzBreakdown`'s options layer), `scripts/app.js` (`lyWhyBlock`'s shadow rows, `lyTipOptions`, the Weather options block's count line, `#layersCal`), `styles/layout.css` (`.ly-ln.is-shadow`); the record's tool `tools/options-lean-measure.mjs` | the three rows and the lean per horizon on every scored stock, applied after each score (`lyOptStart`, `lyOptPoll`, `lyLivePoll`) and shown as the points they would add; counted in nothing while `options.shadow` is true. The record counts a session only where the ring can rebuild the reading the card showed: the stored put/call rounded to two decimals like today's, and the first ten sessions of a full 60-entry ring skipped unless a saved body shows the feed began there (save a body within the feed's first 60 sessions, then one every few weeks) |
| Reading the options feed | `scripts/data.js` (`deskOptions`, the shared `deskGzFeed`), `scripts/layers.js` (`layersOptionsDecode`, `layersOptionsRead`, `buildDemoOptions`), `scripts/app.js` (`lyOptPoll`, `lyOptionsBlock`), `scripts/config.js` (`DESK_OPTIONS_LIVE`, ON since 2026-12-09) | the page asks only while the switch is on; the write-up's "Options market" block prints today's readings against the stock's own last ten sessions, a MISSED chain says so, and the block points at the Why block for the points the rows would add, in shadow (ruling M) |
| Options feed tests | `tools/unit/desk-options.test.mjs`; `tools/unit/layers.test.mjs` (the read and the demo); S82 (the block, the missed stock, the unusual strikes) and S83 (never called while off; asked at boot, a feed that does not answer named, a body read, while on) | the parsers, the readings, a whole sweep against a stubbed Yahoo and store, the page's decode of the body |

Steps: all three are done. Step 1 (the panel on made-up data, the demo page only) and step 2 (the daily feed `desk-layers`, written and tested) were built on 2026-11-13 and 2026-11-14. Step 3, on 2026-11-14 with the owner's approval ("Deploy it now", ruling H): the feed was deployed (`verify_jwt` ON, like the other anon-callable feeds), its first day's gathering checked, and `DESK_LAYERS_LIVE` in `scripts/config.js` set to true. Setting it back to false hides the live panel and stops the page asking, with no deploy.

How the feed works:
- **When.** "Today" is the last session whose close has settled (16:15 ET). Every request to the feed moves that day's gathering on by one short step (about 3.5 seconds, six requests at a time), so the work is shared by the page's own visits; the page asks once a minute while the feed is behind. A day takes about 10 to 20 requests.
- **What it fetches.** Per symbol, Yahoo's daily bars for two years, of which the newest 370 sessions are kept (300 until v2, 2026-11-17: the Trading signals panel reads a year of rule signals, which needs ~110 sessions of 13-week stochastic warm-up before it): every S&P 500 member (the constituents file gives the name, GICS sector and sub-industry), the watchlists' single stocks outside the S&P 500 (only tickers are read from the watchlists, at most 300; the sector comes from Yahoo's company profile, read once and kept), the nine market series and the eleven sector funds. Since v2 the watchlists' dollar-priced ETFs are sent as well, in their own `etfs` list, for the Trading signals panel only: the scorer still leaves a fund out ("a fund"). Once a day, FRED's core CPI, unemployment and payrolls (13 months) and the Fear & Greed file (60 readings).
- **Where it keeps it.** In `desk_feed_cache`: one row per symbol (`layers:y:<SYM>`), one for FRED and Fear & Greed (`layers:macro`), and the finished payload (`layers:body`, gzipped). No new table, no migration.
- **What it serves.** The newest finished payload as gzip bytes (about 2 MB), which the page inflates; the previous session's while today's is still being gathered, with the progress in the reply's headers. Before the very first payload exists, a short "not ready" reply, and the panel stays hidden. When the gathering itself cannot move (a roster, watchlist or store read failed), the last payload is still served but marked as coming from a failing feed, and the panel lamps it STALE (`feed failing`), never EOD; a failed watchlist read never counts as an empty watchlist, and a symbol counts as gathered only once its row is stored.
- **Checked against the real hosts, before any deploy (2026-11-14).** A whole day run through the function's own code with real Yahoo, FRED, the constituents file and Fear & Greed (only the store and the watchlists stubbed): 504 stocks and the 11 sector funds and 9 market series in, three names left out with their reason, FRED's three series at 13 months, a 1.8 MB reply and a 2.4 MB stored row; the page decoded it and scored 502. The run found that Yahoo refused a copied Chrome user-agent (429) and FRED reset it, so the function sends the desk's own name, as quote-proxy, desk-charts and desk-econ do. Not checkable here: the store accepting a row that size, and the time each step takes on Supabase.
- **Checked on Supabase, after the deploy (2026-11-14).** The first day (session 2026-11-13) took three requests of 7 to 9 seconds for all 633 symbols; one had no price data. The stored payload is 2.7 MB and the reply 2.0 MB of gzip. 561 stocks are in (503 from the S&P 500, 58 from the watchlists, each with a sector) and 67 names are left out (61 funds, 5 indices, 1 with no price data); FRED's three series run to October 2026 and Fear & Greed to the session. The page's own decoding and scoring gave 558 scored stocks across the 11 sectors. A later request answered in 1.6 seconds with the same bytes, and the function logged no error or warning.
- **v2, deployed 2026-11-17 (owner: "Deploy it now").** 370 sessions kept and the watchlist ETFs in `etfs`; read back byte-identical to the repository's file (38,482 bytes, md5 `0b2af8b6cdf38fdf56aac26cedafd048`); preflight 200, no key 401, the publishable key 200. A payload already built for the target session is served unchanged, so the first payload with 370 sessions and the ETFs is the one gathered after the 2026-11-18 close. Rollback: redeploy the file as of `7352133^` (v1, md5 `cf57df8b43b6c70a9c2f5098ca61531a`), `verify_jwt` ON.
- **Left out, and said so on the panel.** A fund, an index, anything else that is not a single stock, a stock not priced in dollars, one whose Yahoo sector does not map to the eleven, and one with no price data. A sweep that ends with fewer than 400 stocks never replaces the last good payload.

How the options feed works (`desk-options`, step 2b, written and deployed 2026-12-09; v2 deployed 2026-12-10):
- **When and how.** The same time-boxed sweep as `desk-layers`: every request moves the day's gathering on by about 3.5 seconds, six stocks at a time, and the page asks once a minute while it is behind, every 30 minutes once it is current. "Today" is the last settled session (16:15 ET).
- **The roster.** The single dollar-priced stocks `desk-layers` already holds (its `layers:y:` rows whose company profile reads EQUITY and USD) plus SPY and QQQ; no second roster read, so the two feeds cover the same names.
- **What it fetches.** Three chain requests a stock from Yahoo's options endpoint (a crumb from Yahoo's cookie, kept in memory for 20 minutes): the nearest expiry, the one about two weeks out (the ATM implied volatility, the skew and the expected move are read there) and the one about a month out (the month's IV). From each contract: volume, open interest, implied volatility (accepted between 1% and 1,000%), bid, ask and last. Once a day the ^VIX9D, ^VVIX and ^SKEW closes (63 kept).
- **What it reads, per stock.** Call and put volume and open interest; premium traded (volume × last × 100) a side; ATM IV near and a month out; skew = the 5%-OTM put's IV minus the 5%-OTM call's, in points; the expected move = the ATM straddle's mid over the spot; unusual strikes = a contract with 500+ traded at 3× its open interest and $250k+ of premium, not deep in the money (5%) and not more than 25% out, flagged "at the ask" when its last is at or above the mid (the top eight by premium). A ring of the stock's last 60 sessions (date, put/call, ATM IV, volume; from v2 — deployed 2026-12-10 — also the skew and the unusual premium and at-the-mid counts a side, so the options lean's record can rebuild a past session's rows) so the page can compare today with the stock's own past. A chain whose quote date is not the target session is MISSED (it had already rolled to the next session) and stored as such, never read as the close.
- **Where and what it serves.** `desk_feed_cache`: `options:y:<SYM>`, `options:idx`, and the finished body `options:body` (gzipped; served with `x-options-asof/target/done/total/failed`). A body is assembled for every completed sweep, however thin, with its counts (`n`, `missed`) stated; the page says so.
- **The page.** `layersOptionsDecode` reads the body as untrusted data; `layersOptionsRead` gives today's put/call and volume against the average of the stock's last ten sessions (at least five) and the IV's percentile over its ring (at least twenty); the write-up's "Options market" block prints them; the points they would add are the Why block's shadow rows (ruling M). `DESK_OPTIONS_LIVE` (ON since 2026-12-09) is the switch; the demo draws `buildDemoOptions`.
- **Before the deploy.** The function had run only against the repository's stubbed Yahoo and store (its unit tests); the Yahoo endpoint itself answered from the build environment with a crumb (AAPL: 23 expiries, 20–85 KB each, 0.2 s).
- **Deployed and checked on Supabase (2026-12-09).** **v1 DEPLOYED 2026-12-09** (owner: "Deploy desk-options now" on the offered card, 14:59Z; `verify_jwt` ON; Supabase version 1; from `main` at `dc0ac34`, PR #391's file; before it `list_edge_functions` showed 12 functions, none named `desk-options`; read back byte-identical to `main`'s file, 34,303 bytes, md5 `5dd50b70c5b87583c45d4b523bb0e5ef`; live checks before any sweep: preflight 200, no key 401, and no keyed request was made during the session on purpose — the target is then the prior session and every chain, having rolled on, would be MISSED). **The first sweep (session 2026-12-09) was driven after the 13:15 PT settle:** nine requests of 4–6 s each gathered 565 names in 72 s and the ninth served the body, 40,132 bytes of gzip, `x-options-asof` 2026-12-09, 561 of 561; a further request served the same bytes in 0.8 s; the function logs held no error or warning. The page's own `layersOptionsDecode` read it: 563 stocks (561 read, 2 MISSED — AES and TECH, whose chains Yahoo quoted for another date), 151 unusual strikes on 45 stocks, a median put/call of 0.79 and a median expected move of 5.3%; ^VIX9D 21.79 and ^VVIX 99.20 at the session, ^SKEW 145.27 as of 2026-12-08 (CBOE posts it a day behind). `DESK_OPTIONS_LIVE` was then turned ON in the page (this record's PR). Rollback = set `DESK_OPTIONS_LIVE` to false (the page stops asking, the write-up says the readings are not connected; no deploy); taking the function out of service means deleting it in the Supabase dashboard (the owner's call), as is deleting its `options:%` rows in `desk_feed_cache`.
- **v2 deployed (2026-12-10).** **v2 DEPLOYED 2026-12-10** (owner: "Deploy desk-options v2 now" on the offered card, 01:58Z; ruling H; `verify_jwt` ON; Supabase version 1 → 2; from `main` at `8f9e603`, PR #395's file; read back byte-identical, 35,687 bytes, md5 `289451b8a5a7a60fa3250397eccbc729`). It changes the ring only: each new entry carries nine fields (date, put/call, ATM IV, volume, skew, unusual call and put premium, calls and puts at or above the mid), and a MISSED session keeps the stock's ring whole. Live checks: preflight 200, no key 401, the page's publishable key 200 in 0.9 s serving the session-2026-12-09 body v1 had built (40,132 bytes, 561 of 561). The first nine-field entries are the 2026-12-10 sweep's; the entries v1 wrote (2026-12-09) stay four-field, so the record rebuilds the Unusual and Skew rows from 2026-12-10 on. Rollback = redeploy the file as of `dc0ac34` (v1, md5 `5dd50b70c5b87583c45d4b523bb0e5ef`) with `verify_jwt` ON.
