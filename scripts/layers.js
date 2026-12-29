/* Layers Heat Map — the SCORER (owner rulings A–H, 2026-11-13). The rules were written in INVEST and live in ONE file,
   specs/layers-heat-map/LAYERS_HEAT_MAP.md (section 4); this file only carries them out. Every point value, cut-off,
   verdict line, horizon weight, tier cut and colour divisor is in LAYERS_RULES below, so a new issue of the rules is an
   edit to that table and its tests (tools/unit/layers.test.mjs), nothing else. Never change a rule here on your own: a
   rule change comes from the owner (section 7; INVEST, which first wrote the rules, was closed on 2026-11-18) and is
   logged in the master file's section 12.
   v21 (owner rulings I to L, 2026-12-09): the timing hold-back is gone, and every stock also carries a score and a tier
   for four horizons (1 week, 1 month, 3 months, 6 months) built from the same letters with weights of their own
   (layersHorizons), measured against the S&P 500 by layersTierMeasure.
   v22 (owner ruling M, 2026-12-09, "Shadow first, then count"): the options lean — three rows read off the options feed,
   Flow, Unusual and Skew (layersOptionsRows) — is computed and SHOWN with the points it would add, in SHADOW: its weight
   stays spread over the other layers (horizons.options.shadow) until a 30-session record is measured and the owner rules it on.
   v23 (owner ruling N, 2026-12-24): the weather light — the day named Fear, Ordinary or Greed from the VIX close and the
   breadth (layersWeatherLight), with the S&P 500's measured record after such days (LAYERS_LIGHT_RECORD). A reading with
   no points: no score changed.
   v24 (owner ruling O, 2026-12-24): wording only. The down tiers read "Likely to lag" and "Lean to lag" (their record
   is against the S&P 500, and such stocks still rose more often than they fell), and the 1-week horizon carries a
   "no edge shown" note (LAYERS_HZ_NOTES, layersHzNote). No score, rank or tier changed.
   v25 (owner ruling P, 2026-12-24, "Build it, funds and stocks"): the options strategy, for paper trading. The Options
   side lists the two index funds and the stocks that pass (LAYERS_RULES.optionsPlan, layersOptionsList): which call,
   what one costs, the line as two prices and the last day to hold (layersOptionsPlan, layersOptionsCheck). It
   replaces ruling L's Options-mode line (an expiry 7 to 14 sessions out). No score, rank or tier changed.
   v26 (owner ruling Q, 2026-12-24): on the Trading signals panel the SELL rules read "Don't buy this now", a warning and
   never a cue to short (layersSignalHistory's side WARN). No rule, score, rank or tier changed.
   v27 (owner ruling R, 2026-12-25): the options strategy's profit target. When the option is up about 100% or the stock
   about 10%, whichever comes first, a quarter is sold; selling more or holding is the owner's call each time, and the
   rest stays on the line and the clock (LAYERS_RULES.optionsPlan.target; layersOptionsPlan's stockTarget, optTarget and
   riseGain; sim.js simLineFor / simLineStatus). It replaces step 8, "No fixed profit target". No score changed.
   v28 (2026-12-25, decided on the owner's standing go-ahead of that day; ruling R's note in the rules file): once a part
   has been sold at the target, the rest is sold if the option falls back to the price paid
   (LAYERS_RULES.optionsPlan.target.rest; sim.js simLineFor's `f`, simLineStatus's `floor`). No score changed.
   v29 (owner ruling S, 2026-12-25): the account limits. The owner chose a worst account drop of about 15%, which sets a
   limit for each of the three strategies and a ceiling on the total invested (LAYERS_RULES.limits; layersLimits;
   LAYERS_LIMITS_RECORD is the replay behind them), shown in the panel's head with each strategy's exit. With them, on
   his "go ahead and make a decision as you recommend": a stock's call needs a bid/ask gap under `spreadMaxStock`, and
   a fund whose call was sold at its line takes no new call for `wait` sessions (layersOptionsCheck). No score changed.
   v30 (2026-12-25, the owner's ask for alerts on his positions): `limits.watch` says how a held position is read
   against the limits (sim.js simLimitCheck, simLimitAccount; the Trades panel). No score changed.
   v31 (2026-12-27, the owner's gauges, ruling U): LAYERS_GAUGES turns thirteen market readings into needles on one
   scale and sums them into one big needle (layersGauges; LAYERS_GAUGES_RECORD is what the S&P 500 did at each shade);
   the Gauges panel draws them. The weights and scales are code.TRADE's PROPOSAL, not ruled. No score changed.
   v32 (2026-12-27, the owner's "a little brief phrase ... For what reason are you tilting towards the left or the right?"):
   every gauge in LAYERS_GAUGES carries a `why` for each side and its unit names its symbol (SPY, HYG, ACWX ...);
   layersGauges gives each tile the phrase for the side its needle stands on. Same day, his rulings on which gauges
   belong: the Macro group is gone (10-year yield, dollar, oil, world stocks: "If it's not affecting me, it has to be
   somewhere else, like the economy panel"), so the panel has nine gauges; and Cyclicals leans his way (cyclicals
   leading staples is the buy side, "money moving into the cyclicals ... would be a buy"; it was drawn contrarian).
   Both weigh 0: the big needle, its shades and its record are unchanged.
   v33 (2026-12-27, the owner's "when I click on the gauge, I need details ... Line by line list"): layersGaugeDetail
   gives every gauge's readings, arithmetic, own record and source as a numbered list. No needle changed.
   v34 (2026-12-27, the owner: "pricing is not a good indicator ... It has to be associated with volume. You need to
   see money flows. Money flows equals pricing and volume"): Cyclicals reads MONEY FLOW, XLY's minus XLP's over 21
   sessions (lyMoneyFlow), no longer the two funds' price change. It still weighs 0: the big needle is unchanged.
   v35 (2026-12-27, the owner on the detail: "This is too technical", then "I just need an explanation of what it is,
   what's the science behind it, and what the numbers mean, and which sources did you use to obtain which numbers"):
   layersGaugeDetail says, in plain words, what each gauge is, the idea behind it, what its numbers mean and where
   each number comes from (LAYERS_GAUGE_ABOUT, LAYERS_GAUGE_SRC by number). The measured record is no longer in the
   list ("I don't need any of that stuff"); LAYERS_GAUGES_RECORD keeps it. No needle changed.
   v36 (2026-12-27, the owner: "even though the fear will lead you to buy a stock, the fear is actually real ...
   anticipating geopolitical events around the world. Can you incorporate that as a major gauge?"): the EVENT ALARM,
   the VIX over its 3-month version (layersEventAlarm, LAYERS_GAUGES.events). While it says Alarm the big needle is
   held at the top of Lean buy (layersGauges: sum, held). The market half only; the news watch is not connected yet.
   v37 (2026-12-28, the owner: "look to the news and anticipate something that might be happening ... that's imminent";
   "I have a global, national, sector ... before I pull the trigger on any trade"): the NEWS WATCH (LAYERS_NEWS,
   layersNewsWatch, layersNewsDetail): desk-news's list of events under way or dated within 7 days, at his three
   levels. It warns and holds nothing; no needle of the gauges changed. Off in live until its deploy is approved
   (on since 2026-12-28, the owner's "yes").
   v38 (2026-12-28, the owner: "You must have a uniform label for that particular variable"; "you should mention how
   much it counts towards the big needle. How much it is, I can tell from the gauge. You can display that inside the
   gauge"; "When I click, can you also show me the gauge in more detail?"): ONE label on every gauge, how much it
   counts toward the big needle (layersGaugeCounts), and every detail carries its `dial`, the same gauge drawn large
   with its own values at the scale's marks. No number, weight, scale or shade changed. Same day, before it shipped
   (the owner: "The VIX's gauge is leaning towards red, and yet it's 50% buy. Very bad design"; "Why did my threats
   panel disappear?"): the label names no side and follows the needle (layersGaugeCounts gives { text, tone, why }),
   and layersNewsWatch gives a `line` for the panel to show whenever it has no list (reading now, failed, too old).
   v39 (2026-12-28, the owner on the gauges: "So now you have only one gauge contributing to the big needle, 25%", then
   "proceed and finish off" to testing the others): each gauge that weighed 0 was tried as an addition to the big
   needle, alone, on each side and at several shares, against the record since 1993. ONE earned a share: Cyclicals
   (money flow) on the SHORT side, at 30% beside the 50-day vs 200-day's 70% (LAYERS_GAUGES.short). Money leaving
   cyclicals for staples made the needle more accurate in both halves of the record; nothing helped the buy side, and
   Stochastic, S&P vs 200-day, 12-month return and Junk bonds did not earn a share. With no Cyclicals reading the
   trend carries the short side alone (as on the record before 1999); with no trend reading there is still no big
   needle (LAYERS_GAUGES.need). LAYERS_GAUGES_RECORD is re-measured whole for the new needle.
   The share is code.TRADE's PROPOSAL, not ruled, like every other weight.

   Plain functions, no DOM: scripts/panels/strategies.js draws the panel (renderLayers) from what layersScore() returns. The stochastics are
   the dashboard's OWN stochSeries with WSTOCH (92-15-15, the "13-week" line) and STOCH (14-3-3) from data.js — never a
   second copy of the maths, and never stochPartial (a picture, never a signal).

   Input (layersDecode builds it from the daily feed, desk-layers; ?demo=1 builds it with buildDemoLayersInput):
     { asOf: 'YYYY-MM-DD', source,
       market: { brent, dxy, acwx, tnx, vix, hyg, ief, spy, gspc }   each { t, c, a? } (a = adjusted close)
       funds:  { XLK: { t, c, a }, … }                                 the eleven sector funds
       fred:   { core: [{ d, v }], unrate: [{ d, v }], payems: [{ d, v }] }   monthly, oldest first
       fearGreed: [{ d, v }]                                          daily, oldest first
       stocks: [{ sym, name, sector, sub, sp, bars: { t, o, h, l, c, a, v } }]
       excluded: [{ sym, name, why }] }                                left out before scoring (funds, indexes, …) */

const LAYERS_RULES = Object.freeze({
  version: 'v40',                 /* the rules file version these numbers come from */
  lookback: 21,                   /* "21 sessions ago" */
  minSessions: 120,               /* a stock with fewer sessions is left out */
  max: { A: 5, B: 5, C: 8, D: 7, E: 5, F: 10, G: 20, H: 10, I: 10, J: 10, K: 10 },
  A: { oil: 3, dollar: 2 },                                    /* lower → BUY, higher → SELL */
  B: { above200Buy: 5, above50Sell: 5 },
  C: {
    yieldSmallUp: 0.25,                                        /* points of yield */
    yieldBuy: { down: 4, smallUp: 2 },                         /* up more → 0 */
    yieldSell: { bigUp: 6, smallUp: 2 },                       /* not up → 0 */
    coreCoolingBuy: 2,
    jobs: { higherBuy: 2, flatEach: 1, lowerSell: 2 },         /* OPEN QUESTION 1: scored the test's way */
  },
  D: {
    vix: { buyFear: 22, buyFearPts: 3, calm: 17, buyCalmPts: 2, sellCalmPts: 2, sellMidMax: 25, sellMidPts: 1 },
    breadth: { buyLow: 40, buyLowPts: 2, buyMidMax: 70, buyMidPts: 1, sellHigh: 60, sellHighPts: 3, sellMidMin: 40, sellMidPts: 2 },
    fearGreed: { buyFear: 25, buyFearPts: 2, buyMidMax: 45, buyMidPts: 1, sellMin: 45, sellPts: 2 },
  },
  E: {
    driver: 5, flat: 2,
    drivers: {
      'Energy': ['oil rising', 'oil', 1],
      'Real Estate': ['the 10-year yield falling', 'yield', -1],
      'Utilities': ['the 10-year yield falling', 'yield', -1],
      'Consumer Discretionary': ['oil falling', 'oil', -1],
      'Materials': ['the dollar falling', 'dollar', -1],
      'Information Technology': ['junk bonds beating Treasuries', 'credit', 1],
    },
  },
  F: {
    breadthBuy: { low: 40, lowPts: 6, midMax: 60, midPts: 4, highPts: 2 },
    breadthSell: { high: 60, highPts: 6, midMin: 40, midPts: 3 },
    rsSessions: 5, aheadBuy: 4, above50Sell: 4,
  },
  G: { recent: 5, avgs: [[200, 10, 5], [50, 6, 3], [25, 4, 2]] },   /* [days, crossed, above/below] */
  H: {
    avgSessions: 50, today: [[2, 4], [1.5, 3], [1.2, 2], [1, 1]],
    ratioSessions: 20, ratioStrong: 1.2, ratioStrongPts: 3, ratioAbovePts: 1,  /* an exact 1.0 tie gives neither side a point */
    buildRecent: 5, buildBase: 50, build: [[1.5, 3], [1.2, 2], [1, 1]],
  },
  I: { pts: { 1: 3, 2: 6, 3: 10, 4: 10, 5: 7 }, longPts: 3 },     /* 6 or more → longPts */
  J: {
    long: { low: 30, high: 80, fastDrop: 10, fastSessions: 5, lowRising: 7, lowFalling: 3, lowFast: 0, midWith: 4, midAgainst: 1, highFalling: 7, highRising: 3 },
    daily: { high: 80, low: 20, extremeWith: 3, extremeAgainst: 2, mid: 1 },
  },
  K: { parts: [['its sector', 'sector', 63, 3], ['its sector', 'sector', 5, 2], ['the S&P 500', 'sp500', 63, 3], ['the S&P 500', 'sp500', 5, 2]] },
  verdict: { strong: 25, leans: 10 },          /* the daily verdict; the hold-back that capped it was dropped (ruling I, 2026-12-09) */
  /* Horizon scores and tiers (owner rulings J and K, 2026-12-09; the rules file's section 4). Each horizon's score is a
     weighted sum of three leans in −1…+1 (macro A–D, sector E+F, the stock's own letters plus the week's rule 3 signal),
     the layer weights in `layers` (the `options` share is RESERVED for the options feed and, until it serves, is spread
     over the other three in proportion by lyHzWeights) and the stock's letter split in `stock` (G, H and K are ZERO at
     1 week and 1 month: the backtest found them negative there; `signal` is rule 3's share). A tier is a RANK across the
     scored stocks: Likely = the top (or bottom) `tiers.likely` share, Lean = the next `tiers.lean`, only on the score's
     own side of zero. `measure` is the honesty floor for a tier's hit rate: under `minCases` cases it is "not enough
     history", under `minBeat` percent "no measured edge"; `stride` is how the measurement cuts the past (every 5th
     session: weekly cuts, so overlapping cases do not inflate the count). */
  horizons: {
    order: ['w1', 'm1', 'm3', 'm6'],
    names: { w1: '1 week', m1: '1 month', m3: '3 months', m6: '6 months' },
    short: { w1: '1W', m1: '1M', m3: '3M', m6: '6M' },
    sessions: { w1: 5, m1: 21, m3: 63, m6: 126 },
    layers: {
      w1: { stock: 45, options: 30, sector: 20, macro: 5 },
      m1: { stock: 45, options: 20, sector: 25, macro: 10 },
      m3: { stock: 45, options: 10, sector: 30, macro: 15 },
      m6: { stock: 40, options: 5, sector: 35, macro: 20 },
    },
    stock: {
      w1: { G: 0, H: 0, I: 10, J: 70, K: 0, signal: 20 },
      m1: { G: 0, H: 0, I: 10, J: 60, K: 0, signal: 30 },
      m3: { G: 17, H: 8, I: 5, J: 42, K: 8, signal: 20 },
      m6: { G: 17, H: 8, I: 7, J: 45, K: 8, signal: 15 },
    },
    tiers: { likely: 0.02, lean: 0.05 },
    measure: { minCases: 500, minBeat: 52, stride: 5 },
    /* The options lean (ruling M, 2026-12-09): three rows read off the options feed, each BUY or SELL points up to its
       max, the lean Σ split/100 × (BUY − SELL)/max like the stock lean. `shadow` true = the rows are shown with the points
       they WOULD add and the layer's weight stays spread over the others (lyHzWeights); the owner rules it on after the
       30-session record. flow: today's put/call over its own 10-session average (ratio cut-offs BUY 4 / BUY 2 / 0 /
       SELL 2 / SELL 4; a day under `thin` × its usual volume reads 0; before the average exists the level alone, under
       level[0] BUY 2, level[1] or over SELL 2). unusual: the day's unusual call premium against its put premium, one side
       at least `times` the other → 3 points when a strike on that side traded at or above the mid, else 2. skew: the
       stock's skew minus the day's median across every stock read, `near` / `far` points away → 1 / 3 points. */
    options: {
      shadow: true,
      split: { w1: { flow: 40, unusual: 35, skew: 25 }, m1: { flow: 30, unusual: 20, skew: 50 }, m3: { flow: 0, unusual: 0, skew: 100 }, m6: { flow: 0, unusual: 0, skew: 100 } },
      max: { flow: 4, unusual: 3, skew: 3 },
      flow: { ratio: [0.6, 0.8, 1.25, 1.65], thin: 0.5, level: [0.5, 2.0], minDays: 5 },
      unusual: { times: 2 },
      skew: { near: 4, far: 8 },
    },
  },
  colour: { lean: 42, pointsBase: 15, pointsSpan: 60, sectorMax: 15 },
  flags: { thinDollars: 10e6, thinSessions: 20, panicVix: 30 },
  /* The weather light (owner ruling N, 2026-12-24; rules v23): a reading of the day with no points. Fear = the VIX at
     or over `fearVix`, or under `fearBreadth` % of the S&P 500 stocks above their 50-day; greed = not fear, and
     `greedBreadth` % or more above it; ordinary otherwise. Its measured record is LAYERS_LIGHT_RECORD below. */
  light: { fearVix: 25, fearBreadth: 25, greedBreadth: 80 },
  /* The options strategy (owner ruling P, 2026-12-24; the rules file's section 4, "The options strategy"). `funds` are
     listed whatever the stocks do; a stock is on the list only when it is `gate.tier` at `gate.h` or its 13-week %K is
     `gate.kMax` or less, no earnings report falls on or before the last day to hold, and the contract's bid/ask gap is
     under `spreadMax` % of its price. The contract: the call nearest `below` under the price on the expiry the feed
     reads (`expiry` days out, the latest of them), stepped down a strike at a time, no lower than `floor` under the
     price, while a `fall` in the stock costs it more than `cost[1]` %. The line: the option `optLine` under the price
     paid or the stock `fall` under its price at purchase, whichever comes first; the clock: `clock` sessions. In greed
     weather no new call. `stake`: the money put in is that many times the loss accepted. The target (owner ruling R,
     2026-12-25): the option `target.opt` above the price paid or the stock `target.stock` above its price at purchase,
     whichever comes first; there a `target.part` of the position is sold and the rest stays on the line and the clock,
     sold or held by the owner's own call. Once a part has been sold there, the rest is also sold if the option falls
     back to `target.rest` times the price paid (1 = the price paid itself; v28). Since ruling S (2026-12-25) a STOCK's contract needs a gap under
     `spreadMaxStock` (a fund's stays `spreadMax`), and after a fund's call is sold at its line no new call is bought on
     that fund for `wait` sessions. */
  optionsPlan: {
    funds: [['SPY', 'S&P 500 fund'], ['QQQ', 'Nasdaq 100 fund']],
    gate: { h: 'm1', tier: 2, kMax: 10 },
    expiry: { min: 60, max: 90 },
    below: 0.05, floor: 0.15, fall: 0.05, optLine: 0.5, cost: [35, 45],
    spreadMax: 5, spreadMaxStock: 3, clock: 21, wait: 21, stake: 2,
    target: { opt: 1, stock: 0.10, part: 0.25, rest: 1 },
  },
  /* The account limits (owner ruling S, 2026-12-25; the rules file's section 4, "The account limits"). Every figure is
     a percent of the account's value. `drop` is the worst account drop the owner accepted, which picked the rest.
     `index`: the most held in the S&P 500 fund — all of it in fear weather, `indexHalf` of it on an ordinary day,
     nothing new in greed; what fear bought goes back to the ordinary size `indexKeep` sessions after the last fear
     day; each part bought carries a stop `indexStop` under its own price, and after a stop no new part until the
     index closes above its `indexBack`-day average. `stocks`: `n` positions of `each`, one buy from the tier
     optionsPlan.gate names (Likely up at 1 month), a stop `stop` under the purchase price, sold after `clock`
     sessions, never added to. `call`: the stake of one call, one on each of optionsPlan.funds; a call is bought with
     account money only when one contract costs no more than that, and a single stock's call never is (paper only).
     `cap`: the most invested across the three; nothing is borrowed. The dashboard knows no account's size: these
     are words on the page, and nothing here sizes or places a trade. */
  limits: { drop: 15, index: 30, indexHalf: 0.5, indexKeep: 21, indexStop: 7, indexBack: 10, stocks: { n: 3, each: 5, stop: 5, clock: 21 }, call: 0.5, cap: 50,
    /* How a held position is read against the limits (owner's ask of 2026-12-25 for alerts on his positions; rules
       v30; sim.js simLimitCheck / simLimitAccount). `near`: a position within this many points of its stop is said
       to be near it; `nearLine`: the same for a call and its line; `most`: the dip the owner accepts at most on a
       position (his words of 2026-12-24: 5%, 7% at most); `indexFunds`: the holdings counted as the index. */
    watch: { near: 2, nearLine: 10, most: 7, indexFunds: ['SPY', 'VOO', 'IVV'] } },
  rules: {
    r3: { low: 30, high: 80 },
    run: { move: 0.015, window: 60, lowAge: 10, near: 0.08, kBuyMax: 30, kSellMin: 70 },
  },
});

/* What the S&P 500 (SPY, adjusted close) did after each weather state: the 2026-12-24 deep dive's measurement on ten
   years of Yahoo daily bars, the breadth read on the index's members AS THEY STOOD on each day (today's list would
   count stocks before they joined). Entry sessions `from` to `to`; `days` = sessions in the state with a 21-session
   outcome; up = % of them followed by a higher index and avg = the average move in %, 5 (w1) and 21 (m1) sessions on;
   episodes = spells of the state more than 21 sessions apart; first / spread = episodes up 21 sessions after their
   first day / on the average over their days. Overlapping daily windows: the episodes are the honest count. A
   re-measurement replaces this table whole, with its date; no rule reads it and nothing here scores. */
const LAYERS_LIGHT_RECORD = Object.freeze({
  measured: '2026-12-24', from: '2017-12-27', to: '2026-11-23',
  all:      Object.freeze({ days: 2239, w1: Object.freeze({ up: 60, avg: 0.3 }), m1: Object.freeze({ up: 67, avg: 1.2 }) }),
  fear:     Object.freeze({ days: 439, episodes: 24, first: 14, spread: 21, w1: Object.freeze({ up: 62, avg: 0.7 }), m1: Object.freeze({ up: 76, avg: 3.4 }) }),
  ordinary: Object.freeze({ days: 1574, w1: Object.freeze({ up: 60, avg: 0.2 }), m1: Object.freeze({ up: 66, avg: 0.7 }) }),
  greed:    Object.freeze({ days: 226, episodes: 16, first: 12, spread: 9, w1: Object.freeze({ up: 58, avg: 0.1 }), m1: Object.freeze({ up: 63, avg: 0.3 }) }),
});
/* The three states in words, and the size the deep dive's recipe reads off the record (a reading, never an order). */
const LAYERS_LIGHT_WORDS = Object.freeze({
  fear: Object.freeze(['Fear', 'full size, bought in parts over several days']),
  ordinary: Object.freeze(['Ordinary', 'half size']),
  greed: Object.freeze(['Greed', 'add nothing new']),
});
/* What the account limits did when the three strategies were replayed together as ONE account (code.TRADE's study of
   2026-12-25, sessions `from` to `to`; S&P 500 members as they stood on each date; past option prices MODELLED, their
   level fitted to one day's real quotes; ten runs with different stock draws). `growth` a year and the worst `drop`
   in percent, `dropWorst` on the worst of the ten runs, `crisis` the drop in a fall like 2008 (a stand-in replay back
   to 1994 that counts the stock money as more index); `cash` and `spx` (the S&P 500 held in full) for comparison.
   A re-measurement replaces this table whole, with its date; no rule reads it. */
const LAYERS_LIMITS_RECORD = Object.freeze({
  measured: '2026-12-25', from: '2018-01-10', to: '2026-11-23', runs: 10,
  growth: 7.1, drop: 11.5, dropWorst: 13.1, crisis: 22, cash: 2.3,
  spx: Object.freeze({ growth: 13.2, drop: 33.7, crisis: 55 }),
});

/* The eleven GICS sectors in the panel's order, and the fund each one is measured by. */
const LAYERS_SECTORS = [
  ['Information Technology', 'XLK'], ['Financials', 'XLF'], ['Health Care', 'XLV'], ['Consumer Discretionary', 'XLY'],
  ['Communication Services', 'XLC'], ['Industrials', 'XLI'], ['Consumer Staples', 'XLP'], ['Energy', 'XLE'],
  ['Utilities', 'XLU'], ['Real Estate', 'XLRE'], ['Materials', 'XLB'],
];
const LAYERS_LETTERS = 'ABCDEFGHIJK'.split('');
const LAYERS_NAMES = {
  A: 'Global trend', B: 'Global sentiment', C: 'National trend', D: 'National sentiment', E: 'Sector trend', F: 'Sector sentiment',
  G: 'Moving averages', H: 'Volume', I: 'Days in a row', J: 'Stochastic', K: 'Strength',
};
/* What the tests showed, per letter (INVEST's words, from the rules file and its simulation). */
const LAYERS_EVIDENCE = {
  A: 'Oil and the dollar falling help a BUY; rising, a SELL. In five years of rule 3 signals a BUY gained 2.3% over 20 sessions with oil falling and 0.4% with oil rising. The SELL side is a mirror the test did not confirm.',
  B: 'A BUY did better with world stocks above their 200-day (+1.9% against +0.5%). A SELL held up only with world stocks above their 50-day, a stretched world: the stock rose 0.1% after the signal, against 2.2% otherwise.',
  C: 'A 10-year yield up more than 0.25 in 21 sessions is the one firm SELL reading. Cooling core inflation is a lean for BUYs. Jobs score the way six years of prices point, which is backwards from instinct: with unemployment higher than three months earlier the market gained 1.9% over the next 20 sessions, against 1.1% with it lower. That rests on about 70 monthly reports, so it is a thin test.',
  D: 'Scored against the crowd. A BUY did best after fear and worst with the VIX between 17 and 22. A SELL broke even only in a broad market. Fear & Greed under 25 was followed by +2.9% over 20 sessions, 25 to 45 by +1.6%, 45 to 75 by +0.3% to +1.0%, against +1.3% on an average day. No reading was followed by a fall.',
  E: 'Each sector answers to its own driver. Over five years the direction matched in 6 of 7 sector tests, on small samples. Sectors with no clear driver earn a flat 2.',
  F: 'Scored against the crowd. A BUY did best in a washed-out sector with money starting to return. A SELL held up only in a broad sector.',
  G: 'Crossing an average within five sessions earns the most, the 200-day above all. Carried over from the first indicator draft and scaled to 20.',
  H: 'A stock that rose over five sessions on volume 1.5 times normal or more gained 1.6% over the next 20 sessions, against 1.0% when it rose on below-normal volume. Heavy volume on falling prices was also followed by a gain (1.8%), so the SELL side of this letter is not supported by the test.',
  I: 'Three or four closes in a row in the trade\'s direction earn the most. Six or more is stretched and earns less.',
  J: 'The 13-week stochastic (92-15-15), the line rule 3 watches, earns up to 7. The Short stochastic (14-3-3) earns up to 3 and is about timing: after a reading over 80 the stock gained 0.2% over five sessions, against 0.3% on an average day and 0.45% after a reading under 20.',
  K: 'Beating its sector and the S&P 500 favours a BUY, lagging them a SELL. In the test, BUY signals with more strength readings did better: +0.6% with none, +2.5% with all three.',
};

/* ── small numeric helpers (NaN, never 0, for anything unknown) ───────────── */
const lyNum = v => (v == null || v === '' ? NaN : Number(v));
function lyAt(arr, i) { return arr && i >= 0 && i < arr.length ? lyNum(arr[i]) : NaN; }
function lyBack(arr, n) { return arr ? lyAt(arr, arr.length - 1 - n) : NaN; }
const lyPct = (a, b) => (Number.isFinite(a) && Number.isFinite(b) && b !== 0 ? (a / b - 1) * 100 : NaN);
function lySmaAt(arr, len, i) {
  if (!arr || i < len - 1 || i >= arr.length) return NaN;
  let s = 0;
  for (let j = i - len + 1; j <= i; j++) { const v = lyNum(arr[j]); if (!Number.isFinite(v)) return NaN; s += v; }
  return s / len;
}
function lyMean(arr, from, to) {   /* inclusive indices */
  if (!arr || from < 0 || to >= arr.length || to < from) return NaN;
  let s = 0;
  for (let j = from; j <= to; j++) { const v = lyNum(arr[j]); if (!Number.isFinite(v)) return NaN; s += v; }
  return s / (to - from + 1);
}
const lyF2 = v => (Number.isFinite(v) ? v.toFixed(2) : '—');
const lyPts = v => (Number.isFinite(v) ? (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(2) + ' points' : '—');
const lyMonthName = d => ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][Number(String(d).slice(5, 7)) - 1] || '';
function lyLetter(comps) { return { L: comps.reduce((s, c) => s + c[2], 0), S: comps.reduce((s, c) => s + c[3], 0), comps }; }
const lyNA = (label) => [label, 'not available', 0, 0];

/* Verdict words for the bias (BUY score minus SELL score; `lean` in the code). "Mild" was "Leans" until the owner's
   2026-11-17 ruling ("I don't like the word lean"); the thresholds did not move. */
function layersVerdict(lean, R = LAYERS_RULES) {
  const v = R.verdict;
  return lean >= v.strong ? 'Strong BUY' : lean >= v.leans ? 'Mild BUY' : lean > -v.leans ? 'No edge today' : lean > -v.strong ? 'Mild SELL' : 'Strong SELL';
}
function layersBand(lean, R = LAYERS_RULES) {
  const v = R.verdict;
  return lean >= v.strong ? 2 : lean >= v.leans ? 1 : lean > -v.leans ? 0 : lean > -v.strong ? -1 : -2;
}
/* The timing hold-back (a Strong BUY shown as Mild while the daily stochastic was over 80, the mirror for a SELL) was
   DROPPED by the owner on 2026-12-09 (ruling I): the backtest found it counterproductive. `eff` now equals `lean` and
   `held` is always false; both names stay because the page and the saved simulated trades read them. */

/* ── the outer letters A to D, the same for every stock ──────────────────── */
function layersOuter(input, breadth, R = LAYERS_RULES) {
  const m = input.market || {}, lb = R.lookback;
  const c = k => (m[k] && m[k].c) || null;
  const out = {};

  const b0 = lyBack(c('brent'), 0), b21 = lyBack(c('brent'), lb);
  const d0 = lyBack(c('dxy'), 0), d21 = lyBack(c('dxy'), lb);
  out.A = lyLetter([
    Number.isFinite(b0) && Number.isFinite(b21)
      ? ['Brent oil against 21 sessions ago', '$' + lyF2(b0) + ' against $' + lyF2(b21) + ' (' + fmtPct(lyPct(b0, b21)) + ')', b0 < b21 ? R.A.oil : 0, b0 > b21 ? R.A.oil : 0]
      : lyNA('Brent oil against 21 sessions ago'),
    Number.isFinite(d0) && Number.isFinite(d21)
      ? ['Dollar index against 21 sessions ago', lyF2(d0) + ' against ' + lyF2(d21) + ' (' + fmtPct(lyPct(d0, d21)) + ')', d0 < d21 ? R.A.dollar : 0, d0 > d21 ? R.A.dollar : 0]
      : lyNA('Dollar index against 21 sessions ago'),
  ]);

  const ac = c('acwx'), a0 = lyBack(ac, 0), aN = ac ? ac.length - 1 : -1;
  const a200 = lySmaAt(ac, 200, aN), a50 = lySmaAt(ac, 50, aN);
  out.B = lyLetter([
    Number.isFinite(a0) && Number.isFinite(a200)
      ? ['World stocks outside the US against their 200-day', fmtPct(lyPct(a0, a200)) + ' (' + (a0 > a200 ? 'above' : 'below') + ')', a0 > a200 ? R.B.above200Buy : 0, 0]
      : lyNA('World stocks outside the US against their 200-day'),
    Number.isFinite(a0) && Number.isFinite(a50)
      ? ['World stocks outside the US against their 50-day', fmtPct(lyPct(a0, a50)) + ' (' + (a0 > a50 ? 'above' : 'below') + ')', 0, a0 > a50 ? R.B.above50Sell : 0]
      : lyNA('World stocks outside the US against their 50-day'),
  ]);

  const t0 = lyBack(c('tnx'), 0), t21 = lyBack(c('tnx'), lb), tchg = t0 - t21, C = R.C;
  const f = input.fred || {};
  const cv = (f.core || []).map(r => lyNum(r.v));
  const nowP = lyPct(lyBack(cv, 0), lyBack(cv, 3)), thenP = lyPct(lyBack(cv, 3), lyBack(cv, 6));
  const cooling = nowP < thenP;
  const un = (f.unrate || []), u0 = lyNum(un.length ? un[un.length - 1].v : NaN), u3 = lyNum(un.length > 3 ? un[un.length - 4].v : NaN);
  const pay = (f.payems || []), p1 = pay.length > 1 ? lyNum(pay[pay.length - 1].v) - lyNum(pay[pay.length - 2].v) : NaN;
  const jobsWord = u0 > u3 ? 'higher' : u0 < u3 ? 'lower' : 'flat';
  out.C = lyLetter([
    Number.isFinite(tchg)
      ? ['10-year yield against 21 sessions ago', lyF2(t0) + '% against ' + lyF2(t21) + '% (' + (tchg >= 0 ? '+' : '−') + Math.abs(tchg).toFixed(2) + ')',
        t0 < t21 ? C.yieldBuy.down : tchg <= C.yieldSmallUp ? C.yieldBuy.smallUp : 0,
        tchg > C.yieldSmallUp ? C.yieldSell.bigUp : tchg > 0 ? C.yieldSell.smallUp : 0]
      : lyNA('10-year yield against 21 sessions ago'),
    Number.isFinite(nowP) && Number.isFinite(thenP)
      ? ['Core inflation, three-month pace against the three months before', lyF2(nowP) + '% against ' + lyF2(thenP) + '% (' + (cooling ? 'cooling' : 'not cooling') + '; through ' + lyMonthName(f.core[f.core.length - 1].d) + ')', cooling ? C.coreCoolingBuy : 0, 0]
      : lyNA('Core inflation, three-month pace against the three months before'),
    Number.isFinite(u0) && Number.isFinite(u3)
      ? ['Jobs: unemployment against three months earlier', u0.toFixed(1) + '% against ' + u3.toFixed(1) + '% (' + jobsWord + ')' +
          (Number.isFinite(p1) ? '; payrolls ' + (p1 >= 0 ? '+' : '−') + Math.abs(Math.round(p1)).toLocaleString('en-US') + ',000 in ' + lyMonthName(pay[pay.length - 1].d) : ''),
        u0 > u3 ? C.jobs.higherBuy : u0 === u3 ? C.jobs.flatEach : 0, u0 < u3 ? C.jobs.lowerSell : u0 === u3 ? C.jobs.flatEach : 0]
      : lyNA('Jobs: unemployment against three months earlier'),
  ]);

  const D = R.D, vc = c('vix'), v0 = lyBack(vc, 0), v5 = lyBack(vc, 5);
  const fg = input.fearGreed || [], fg0 = lyNum(fg.length ? fg[fg.length - 1].v : NaN), fg5 = lyNum(fg.length > 5 ? fg[fg.length - 6].v : NaN);
  const fgWord = fg0 < 25 ? 'Extreme fear' : fg0 < 45 ? 'Fear' : fg0 <= 55 ? 'Neutral' : fg0 <= 75 ? 'Greed' : 'Extreme greed';
  const V = D.vix, Bd = D.breadth, G = D.fearGreed;
  out.D = lyLetter([
    Number.isFinite(v0)
      ? ['Fear gauge (VIX)', lyF2(v0) + (Number.isFinite(v5) ? ' (' + lyF2(v5) + ' five sessions ago)' : ''),
        v0 >= V.buyFear ? V.buyFearPts : v0 < V.calm ? V.buyCalmPts : 0,
        v0 < V.calm ? V.sellCalmPts : v0 <= V.sellMidMax ? V.sellMidPts : 0]
      : lyNA('Fear gauge (VIX)'),
    Number.isFinite(breadth)
      ? ['S&P 500 stocks above their 50-day', Math.round(breadth) + '%',
        breadth < Bd.buyLow ? Bd.buyLowPts : breadth <= Bd.buyMidMax ? Bd.buyMidPts : 0,
        breadth > Bd.sellHigh ? Bd.sellHighPts : breadth >= Bd.sellMidMin ? Bd.sellMidPts : 0]
      : lyNA('S&P 500 stocks above their 50-day'),
    Number.isFinite(fg0)
      ? ['CNN Fear & Greed', Math.round(fg0) + ' (' + fgWord + (Number.isFinite(fg5) ? '; ' + Math.round(fg5) + ' five sessions ago' : '') + ')',
        fg0 < G.buyFear ? G.buyFearPts : fg0 < G.buyMidMax ? G.buyMidPts : 0, fg0 >= G.sellMin ? G.sellPts : 0]
      : lyNA('CNN Fear & Greed'),
  ]);
  for (const k of ['A', 'B', 'C', 'D']) { out[k].name = LAYERS_NAMES[k]; out[k].max = R.max[k]; }

  /* Context only, no points: the S&P 500 level (the Fed and AAII labels stay out until each has a real source). */
  const g = c('gspc'), gN = g ? g.length - 1 : -1, g0 = lyBack(g, 0);
  const vsAvg = n => fmtPct(lyPct(g0, lySmaAt(g, n, gN)));
  out.labels = Number.isFinite(g0)
    ? [['S&P 500', g0.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '; ' + vsAvg(200) + ' against its 200-day, ' + vsAvg(50) + ' its 50-day, ' + vsAvg(25) + ' its 25-day']]
    : [['S&P 500', 'not available']];
  out.vix = v0;
  out.panic = Number.isFinite(v0) && v0 >= R.flags.panicVix;
  out.moves = { oil: b0 - b21, yield: tchg, dollar: d0 - d21 };
  const hy = m.hyg && (m.hyg.a || m.hyg.c), ie = m.ief && (m.ief.a || m.ief.c);
  const cr0 = lyBack(hy, 0) / lyBack(ie, 0), cr21 = lyBack(hy, lb) / lyBack(ie, lb);
  out.moves.credit = cr0 - cr21;
  out.movesText = {
    oil: 'Brent ' + fmtPct(lyPct(b0, b21)) + ' over 21 sessions',
    yield: '10-year ' + (Number.isFinite(tchg) ? (tchg >= 0 ? '+' : '−') + Math.abs(tchg).toFixed(2) : '—') + ' over 21 sessions',
    dollar: 'dollar ' + fmtPct(lyPct(d0, d21)) + ' over 21 sessions',
    credit: 'junk bonds against Treasuries ' + fmtPct(lyPct(cr0, cr21)) + ' over 21 sessions',
  };
  return out;
}

/* ── the sector letters E and F, the same for every stock in a sector ────── */
function layersSector(name, fundSym, input, outer, members, R = LAYERS_RULES) {
  const fund = (input.funds || {})[fundSym], spy = (input.market || {}).spy;
  const fa = fund && (fund.a || fund.c), sa = spy && (spy.a || spy.c), n5 = R.F.rsSessions;
  const drv = R.E.drivers[name];
  let E;
  if (drv) {
    const mv = outer.moves[drv[1]] * drv[2];
    E = Number.isFinite(mv)
      ? [['Sector driver: ' + drv[0], outer.movesText[drv[1]] + ' (' + (mv > 0 ? 'its way' : mv < 0 ? 'against it' : 'unchanged') + ')', mv > 0 ? R.E.driver : 0, mv < 0 ? R.E.driver : 0]]
      : [lyNA('Sector driver: ' + drv[0])];
  } else {
    E = [['Sector driver', 'No single driver stood out for this sector; it earns a flat ' + R.E.flat, R.E.flat, R.E.flat]];
  }
  const above = members.filter(s => s.above50 != null);
  const sb = above.length ? above.filter(s => s.above50).length / above.length * 100 : NaN;
  const r5 = lyPct(lyBack(fa, 0), lyBack(fa, n5)), s5 = lyPct(lyBack(sa, 0), lyBack(sa, n5)), rs5 = r5 - s5;
  const f50 = lyPct(lyBack(fa, 0), lySmaAt(fa, 50, fa ? fa.length - 1 : -1));
  const BB = R.F.breadthBuy, BS = R.F.breadthSell;
  const F = [
    Number.isFinite(sb)
      ? ["Sector's S&P 500 stocks above their 50-day", Math.round(sb) + '% of ' + above.length,
        sb < BB.low ? BB.lowPts : sb <= BB.midMax ? BB.midPts : BB.highPts,
        sb > BS.high ? BS.highPts : sb >= BS.midMin ? BS.midPts : 0]
      : lyNA("Sector's S&P 500 stocks above their 50-day"),
    Number.isFinite(rs5)
      ? ['Sector fund against the S&P 500, last 5 sessions', lyPts(rs5) + ' (' + fundSym + ' ' + fmtPct(r5) + ', S&P 500 ' + fmtPct(s5) + ')', rs5 > 0 ? R.F.aheadBuy : 0, 0]
      : lyNA('Sector fund against the S&P 500, last 5 sessions'),
    Number.isFinite(f50)
      ? ['Sector fund against its own 50-day', fmtPct(f50) + ' (' + (f50 > 0 ? 'above' : 'below') + ')', 0, f50 > 0 ? R.F.above50Sell : 0]
      : lyNA('Sector fund against its own 50-day'),
  ];
  return { name, fund: fundSym, n: above.length, breadth: sb, rs5, E: lyLetter(E), F: lyLetter(F) };
}

/* ── the stock letters G to K ─────────────────────────────────────────────── */
function layersMaSide(c, days, crossPts, sidePts, R = LAYERS_RULES) {
  const n = c.length, i = n - 1, label = days + '-day average';
  const ma = lySmaAt(c, days, i), px = lyNum(c[i]);
  if (!Number.isFinite(ma) || !Number.isFinite(px)) return [label, 'not enough history', 0, 0];
  // Section 4.G scores ABOVE and BELOW; a close exactly ON its average is
  // neither, so it earns nothing, and a cross needs a strictly-other-side day
  // (a touch is not a cross) — Codex P2, PR #370; logged in section 12.
  const ab = px > ma, be = px < ma;
  let beforeAbove = 0, beforeBelow = 0;
  for (let j = i - R.G.recent; j < i; j++) {
    const m = lySmaAt(c, days, j), v = lyNum(c[j]);
    if (!Number.isFinite(m) || !Number.isFinite(v)) continue;
    if (v > m) beforeAbove++; else if (v < m) beforeBelow++;
  }
  const d = fmtPct(lyPct(px, ma));
  if (!ab && !be) return [label, 'on the average (' + d + ')', 0, 0];
  if (ab && beforeBelow > 0) return [label, 'crossed above within ' + R.G.recent + ' sessions (' + d + ')', crossPts, 0];
  if (be && beforeAbove > 0) return [label, 'crossed below within ' + R.G.recent + ' sessions (' + d + ')', 0, crossPts];
  return [label, (ab ? 'above' : 'below') + ' (' + d + ')', ab ? sidePts : 0, ab ? 0 : sidePts];
}
function layersStreak(c) {
  let up = 0, dn = 0;
  for (let i = c.length - 1; i > 0 && c[i] > c[i - 1]; i--) up++;
  for (let i = c.length - 1; i > 0 && c[i] < c[i - 1]; i--) dn++;
  return { up, dn };
}
const layersStreakPts = (n, R = LAYERS_RULES) => (n <= 0 ? 0 : n >= 6 ? R.I.longPts : R.I.pts[n]);
const lyStep = (x, steps) => { for (const [min, pts] of steps) if (x >= min) return pts; return 0; };

function layersLetterH(b, R = LAYERS_RULES) {
  const H = R.H, c = b.c, v = b.v, i = c.length - 1;
  const comps = [];
  const vavg = lyMean(v, i - H.avgSessions, i - 1), vx = lyNum(v[i]) / vavg;
  const isUp = c[i] > c[i - 1], isDn = c[i] < c[i - 1], r1 = lyPct(lyNum(c[i]), lyNum(c[i - 1]));
  const vp = lyStep(vx, H.today);
  comps.push(Number.isFinite(vx) && vavg > 0
    ? ["Today's volume against its 50-day average", lyF2(vx) + ' times normal on ' + (isUp ? 'an up day' : isDn ? 'a down day' : 'a flat day') + ' (' + fmtPct(r1) + ')', isUp ? vp : 0, isDn ? vp : 0]
    : lyNA("Today's volume against its 50-day average"));
  let u = 0, d = 0;
  for (let j = i - H.ratioSessions + 1; j <= i; j++) {
    if (j < 1) continue;
    if (c[j] > c[j - 1]) u += lyNum(v[j]) || 0; else if (c[j] < c[j - 1]) d += lyNum(v[j]) || 0;
  }
  const label2 = 'Volume on up days against down days, ' + H.ratioSessions + ' sessions';
  if (u > 0 && d > 0) {
    const ratio = u / d, inv = d / u;
    comps.push([label2, ratio >= 1 ? lyF2(ratio) + ' to 1 (' + (ratio > 1 ? 'buying heavier' : 'even') + ')' : '1 to ' + lyF2(inv) + ' (selling heavier)',
      ratio >= H.ratioStrong ? H.ratioStrongPts : ratio > 1 ? H.ratioAbovePts : 0,
      inv >= H.ratioStrong ? H.ratioStrongPts : inv > 1 ? H.ratioAbovePts : 0]);
  } else if (u > 0 || d > 0) {
    comps.push([label2, u > 0 ? 'one-sided (buying only)' : 'one-sided (selling only)', u > 0 ? H.ratioStrongPts : 0, d > 0 ? H.ratioStrongPts : 0]);
  } else comps.push(lyNA(label2));
  const recent = lyMean(v, i - H.buildRecent + 1, i), base = lyMean(v, i - H.buildRecent - H.buildBase + 1, i - H.buildRecent);
  const vt = recent / base, p5 = lyPct(lyNum(c[i]), lyNum(c[i - H.buildRecent]));
  const tp = lyStep(vt, H.build);
  comps.push(Number.isFinite(vt) && base > 0 && Number.isFinite(p5)
    ? ['Volume building: last five sessions against the 50 before', lyF2(vt) + ' times normal, price ' + (p5 > 0 ? 'up ' : p5 < 0 ? 'down ' : 'flat ') + Math.abs(p5).toFixed(2) + '% over the five', p5 > 0 ? tp : 0, p5 < 0 ? tp : 0]
    : lyNA('Volume building: last five sessions against the 50 before'));
  return lyLetter(comps);
}

function layersLetterJ(wk, dl, R = LAYERS_RULES) {
  const J = R.J, n = wk.k.length, i = n - 1;
  const comps = [];
  const k0 = lyNum(wk.k[i]), k1 = lyNum(wk.k[i - 1]), k5 = lyNum(wk.k[i - J.long.fastSessions]);
  if (!Number.isFinite(k0) || !Number.isFinite(k1)) comps.push(['13-week stochastic (92-15-15)', 'not enough history', 0, 0]);
  else {
    const L = J.long, rising = k0 > k1, fast = Number.isFinite(k5) && k0 - k5 <= -L.fastDrop;
    let b, s, zone;
    if (k0 < L.low) { zone = 'under ' + L.low; b = rising ? L.lowRising : fast ? L.lowFast : L.lowFalling; s = 0; }
    else if (k0 > L.high) { zone = 'over ' + L.high; b = 0; s = rising ? L.highRising : L.highFalling; }
    else { zone = 'between ' + L.low + ' and ' + L.high; b = rising ? L.midWith : L.midAgainst; s = rising ? L.midAgainst : L.midWith; }
    const txt = k0 < L.low && fast && !rising
      ? Math.round(k0) + ', under ' + L.low + ' and falling fast (' + Math.round(k5) + ' five sessions ago)'
      : Math.round(k0) + ', ' + zone + ' and ' + (rising ? 'rising' : 'falling') + ' (' + Math.round(k1) + ' yesterday' + (Number.isFinite(k5) ? ', ' + Math.round(k5) + ' five sessions ago' : '') + ')';
    comps.push(['13-week stochastic (92-15-15)', txt, b, s]);
  }
  const dk = lyNum(dl.k[i]), dd = lyNum(dl.d[i]), D = J.daily;
  let tm = null;
  if (!Number.isFinite(dk) || !Number.isFinite(dd)) comps.push(['Short stochastic (14-3-3)', 'not enough history', 0, 0]);
  else {
    const above = dk > dd, below = dk < dd;
    let b, s, zone;
    if (dk > D.high) { b = 0; s = below ? D.extremeWith : D.extremeAgainst; zone = 'over ' + D.high + ', peaking'; tm = 'peak'; }
    else if (dk < D.low) { b = above ? D.extremeWith : D.extremeAgainst; s = 0; zone = 'under ' + D.low + ', bottoming'; tm = 'trough'; }
    else { b = above ? D.mid : 0; s = below ? D.mid : 0; zone = 'between ' + D.low + ' and ' + D.high; }
    comps.push(['Short stochastic (14-3-3)', Math.round(dk) + ', ' + zone + ', ' + (above ? 'above' : below ? 'below' : 'on') + ' its signal line (' + Math.round(dd) + ')', b, s]);
  }
  const out = lyLetter(comps);
  out.tm = tm; out.dk = dk; out.k = k0;
  return out;
}

function layersLetterK(b, fund, spy, R = LAYERS_RULES) {
  const a = b.a || b.c, fa = fund && (fund.a || fund.c), sa = spy && (spy.a || spy.c);
  return lyLetter(R.K.parts.map(([lab, ref, n, pts]) => {
    const ra = ref === 'sector' ? fa : sa;
    const x = lyPct(lyBack(a, 0), lyBack(a, n)) - lyPct(lyBack(ra, 0), lyBack(ra, n));
    const label = 'Against ' + lab + ' over ' + (n === 63 ? '3 months' : n + ' sessions');
    return Number.isFinite(x) ? [label, lyPts(x) + ' (' + (x > 0 ? 'beat' : x < 0 ? 'lagged' : 'level') + ')', x > 0 ? pts : 0, x < 0 ? pts : 0] : [label, 'not enough history', 0, 0];
  }));
}

/* ── rule signals this week (owner's definitions, 2026-11-13; the long-term 92-15-15 lines) ── */
function layersRuleAt(b, wk, i, R = LAYERS_RULES) {
  /* rule 3 is the plain cross of %K, no %D test (INVEST, 9:10 AM PT 2026-11-13): under 30 the session before and at or
     over 30 now; over 80 the session before and at or under 80 now. A touch (sitting exactly on the line) does not count. */
  const out = [], k = wk.k, r3 = R.rules.r3;
  const kp = lyNum(k[i - 1]), kn = lyNum(k[i]);
  if (Number.isFinite(kp) && Number.isFinite(kn)) {
    if (kp < r3.low && kn >= r3.low) out.push('Rule 3 BUY');
    if (kp > r3.high && kn <= r3.high) out.push('Rule 3 SELL');
  }
  const run = R.rules.run, c = b.c, o = b.o;
  if (i < 4 || i - run.window + 1 < 0) return out;
  const strong = (j, dir) => dir > 0 ? c[j] >= c[j - 1] * (1 + run.move) && c[j] > o[j] : c[j] <= c[j - 1] * (1 - run.move) && c[j] < o[j];
  const kRun = dir => [i - 2, i - 1, i].every(j => { const a = lyNum(k[j]), p = lyNum(k[j - 1]); return Number.isFinite(a) && Number.isFinite(p) && (dir > 0 ? a > p : a < p); });
  for (const dir of [1, -1]) {
    if (![i - 2, i - 1, i].every(j => strong(j, dir)) || strong(i - 3, dir)) continue;
    /* the extreme of the 60 sessions ending on day 3, and when it was first set */
    const src = dir > 0 ? b.l : b.h;
    let at = i - run.window + 1;
    for (let j = at; j <= i; j++) if (dir > 0 ? src[j] < src[at] : src[j] > src[at]) at = j;
    if (at < i - 2 - run.lowAge) continue;
    const ext = src[at], c0 = c[i - 3];
    if (dir > 0 ? c0 > ext * (1 + run.near) : c0 < ext * (1 - run.near)) continue;
    if (!kRun(dir)) continue;
    const ki = lyNum(k[i]);
    if (dir > 0 && ki <= run.kBuyMax) out.push('Rule 1 BUY');
    if (dir < 0 && ki >= run.kSellMin) out.push('Rule 2 SELL');
  }
  return out;
}
/* Monday of the as-of date's week, as an ISO date. */
function layersWeekStart(asOf) {
  const d = new Date(asOf + 'T00:00:00Z');
  const back = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - back);
  return d.toISOString().slice(0, 10);
}
function layersSignals(b, wk, asOf, R = LAYERS_RULES) {
  const mon = layersWeekStart(asOf), sig = [];
  for (let i = b.t.length - 1; i >= 1 && b.t[i] >= mon; i--) {
    for (const name of layersRuleAt(b, wk, i, R)) sig.unshift([name, b.t[i]]);
  }
  return sig;
}

/* ── Trading signals, day by day (owner 2026-11-17: "can we create a new panel in code.trade and list these on a daily basis
   ... keep a history of 1 year" — INVEST's 10 AM email as a panel). Rules 1 to 3 are layersRuleAt, the SAME function the
   Strategies Chart marks its dots with, run on every session of the last year; nothing here is a second copy of a rule.
   Scope: every stock in the input plus the watchlist ETFs (`etfs`), each ticker once, no index symbol (a `^`). A past day
   uses its final close (the bars hold finished sessions only). Side: a BUY rule is LONG; a SELL rule is WARN, "don't buy
   this now", never a cue to short (owner ruling Q, 2026-12-24: no single-stock short tested made money overall). The history reaches back as far as the 13-week stochastic
   has a line for most of them (`since`), never further than a year, and the panel says which. Pure: the unit test and
   the page call it alike. */
const SIGNALS_DAYS = 365;
function layersIsoBack(iso, days) {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}
function layersSignalHistory(input, R = LAYERS_RULES, days = SIGNALS_DAYS) {
  const asOf = input && input.asOf;
  if (!LY_ISO.test(String(asOf))) return { asOf: null, since: null, from: null, rows: [], symbols: 0 };
  const from = layersIsoBack(asOf, days), seen = new Set(), rows = [], firsts = [];
  const list = [...((input.stocks || []).map(s => [s, false])), ...((input.etfs || []).map(s => [s, true]))];
  for (const [s, etf] of list) {
    if (!s || typeof s.sym !== 'string' || !s.sym || s.sym.charAt(0) === '^' || seen.has(s.sym)) continue;
    const b = s.bars;
    if (!b || !Array.isArray(b.c) || !Array.isArray(b.t) || b.c.length < 2) continue;
    seen.add(s.sym);
    const wk = stochSeries(b, WSTOCH);
    /* the first session a cross can be read on: %K on it AND on the session before */
    let first = -1;
    for (let i = 1; i < b.c.length; i++) if (Number.isFinite(lyNum(wk.k[i - 1])) && Number.isFinite(lyNum(wk.k[i]))) { first = i; break; }
    if (first < 0) continue;
    firsts.push(b.t[first]);
    for (let i = first; i < b.c.length; i++) {
      const d = b.t[i];
      if (d < from || d > asOf) continue;
      for (const name of layersRuleAt(b, wk, i, R)) {
        rows.push({ d, sym: s.sym, name: String(s.name || s.sym), etf, side: / BUY$/.test(name) ? 'LONG' : 'WARN', rule: Number(name.charAt(5)), px: lyNum(b.c[i]), k: lyNum(wk.k[i]) });
      }
    }
  }
  /* since = the day by which half the tickers can be read (a few recent listings start later; they are not the panel's
     start), clamped to a year back */
  firsts.sort();
  const mid = firsts.length ? firsts[Math.floor((firsts.length - 1) / 2)] : null;
  const since = mid ? (mid > from ? mid : from) : null;
  const kept = since ? rows.filter(r => r.d >= since) : [];
  kept.sort((a, b) => (a.d < b.d ? 1 : a.d > b.d ? -1 : a.side !== b.side ? (a.side === 'LONG' ? -1 : 1) : a.sym < b.sym ? -1 : a.sym > b.sym ? 1 : a.rule - b.rule));
  return { asOf, since, from, rows: kept, symbols: seen.size };
}
/* The rows above, a week at a time (Monday to Friday, newest week first). Every week from `since` to the as-of day is
   listed, an empty one too, so "Jump to week" can land on any week. */
function layersSignalWeeks(hist) {
  if (!hist || !hist.asOf || !hist.since) return [];
  const by = new Map();
  for (const r of hist.rows) { const w = layersWeekStart(r.d); if (!by.has(w)) by.set(w, []); by.get(w).push(r); }
  const out = [];
  for (let w = layersWeekStart(hist.asOf), stop = layersWeekStart(hist.since); w >= stop; w = layersIsoBack(w, 7)) {
    const rows = by.get(w) || [];
    out.push({ week: w, long: rows.filter(r => r.side === 'LONG'), warn: rows.filter(r => r.side === 'WARN') });
  }
  return out;
}

/* ── Evidence pictures (owner 2026-12-08: "Can the above be displayed as a hover over to support the rating in each
   of the pertinent display boxes?" → "proceed"). Pure DATA for the small chart a hover card draws: the series a reading
   was scored on, over the window its rule looks at, the levels the rule tests, the marks and the shaded window it
   scores. Nothing here changes a score; scripts/panels/strategies-evidence.js (lyPicSvg) draws it.
     { kind: 'lines' | 'strip' | 'bars', label, t: [dates], series: [{ key, label, v: [number|null], side?, dots? }],
       levels: [{ v, label }], marks: [{ i, label }], from: index | null, fromLabel, pct: bool }
   A value that cannot be read is null (a gap in the line), never 0. Every builder returns a LIST of pictures (a letter
   can need two), empty when the series it needs is not in the input. */
const lyPicN = v => (Number.isFinite(lyNum(v)) ? lyNum(v) : null);
function lyPicTail(arr, n, upto) {   /* the last n values ending at index `upto` (inclusive; the end by default), numbers or null */
  const out = [];
  if (!arr) return out;
  const end = upto == null ? arr.length - 1 : upto;
  for (let i = end - n + 1; i <= end; i++) out.push(i >= 0 && i < arr.length ? lyPicN(arr[i]) : null);
  return out;
}
function lyPicDates(t, n, upto) {
  const out = [], end = upto == null ? t.length - 1 : upto;
  for (let i = end - n + 1; i <= end; i++) out.push(i >= 0 && i < t.length ? String(t[i]) : '');
  return out;
}
function lyPicSma(arr, len, n, upto) {
  const out = [], end = upto == null ? arr.length - 1 : upto;
  for (let i = end - n + 1; i <= end; i++) { const m = lySmaAt(arr, len, i); out.push(Number.isFinite(m) ? m : null); }
  return out;
}
/* percent from the first readable value (that point reads 0) */
function lyPicRebase(v) {
  const base = v.find(x => x != null);
  return v.map(x => (x == null || base == null || base === 0 ? null : (x / base - 1) * 100));
}
/* a series' values on the given dates (null where it has none); `adj` reads the adjusted close where there is one,
   as the rule that compares two series does */
function lyPicOn(src, dates, adj) {
  if (!src || !Array.isArray(src.t)) return dates.map(() => null);
  const vals = (adj && src.a) || src.c, by = new Map();
  src.t.forEach((d, i) => by.set(d, lyPicN(vals[i])));
  return dates.map(d => (by.has(d) ? by.get(d) : null));
}
/* several series drawn together, each rebased on ITS OWN last `n` values by POSITION, the way lyBack reads them in the
   rules (A, F and K compare two series by position, never by date): a series whose calendar differs keeps the baseline
   the rule scored against, the axis is the union of their dates, and a series has a gap on a date it had no session
   (Codex P2, PR #387: aligned to one series' dates first, the other's baseline moved and the picture could contradict
   the points). `own` keeps each series' own dates so a caller can place a `from` index on the axis. */
function lyPicTogether(list, n) {
  const own = list.filter(s => s.src && Array.isArray(s.src.t) && s.src.t.length).map(s => {
    const vals = (s.adj && s.src.a) || s.src.c, m = Math.min(n, s.src.t.length);
    const t = lyPicDates(s.src.t, m), v = lyPicRebase(lyPicTail(vals, m)), by = new Map();
    t.forEach((d, i) => by.set(d, v[i]));
    return { key: s.key, label: s.label, by, t };
  });
  const t = [...new Set(own.flatMap(s => s.t))].sort();
  return { t, series: own.map(s => ({ key: s.key, label: s.label, v: t.map(d => (s.by.has(d) ? s.by.get(d) : null)) })), own: own.map(s => s.t) };
}
function lyPic(kind, label, t, series, extra) {
  return Object.assign({ kind, label, t, series, levels: [], marks: [], from: null, fromLabel: '', pct: false }, extra || {});
}
const lyPicLevels = (...xs) => xs.map(v => ({ v, label: String(v) }));

/* the stock letters: the series layersScore read for `k` on this stock */
function layersPicLetter(st, k, input, R = LAYERS_RULES) {
  const b = st.bars, c = b.c, n0 = c.length, inp = input || {};
  if (k === 'G') {
    const n = Math.min(60, n0);
    return [lyPic('lines', 'Close with the 25, 50 and 200-day averages, last ' + n + ' sessions', lyPicDates(b.t, n),
      [{ key: 'px', label: 'Close', v: lyPicTail(c, n) }, { key: 'ma25', label: '25-day', v: lyPicSma(c, 25, n) },
        { key: 'ma50', label: '50-day', v: lyPicSma(c, 50, n) }, { key: 'ma200', label: '200-day', v: lyPicSma(c, 200, n) }],
      { from: n - 1 - R.G.recent, fromLabel: 'the ' + R.G.recent + ' sessions a cross counts in' })];
  }
  if (k === 'H') {
    const H = R.H, n = Math.min(30, n0), i = n0 - 1, side = [];
    for (let j = i - n + 1; j <= i; j++) side.push(j < 1 ? 0 : c[j] > c[j - 1] ? 1 : c[j] < c[j - 1] ? -1 : 0);
    const avg = lyMean(b.v, i - H.avgSessions, i - 1);
    return [lyPic('bars', 'Volume, last ' + n + ' sessions (an up day counts to BUY, a down day to SELL)', lyPicDates(b.t, n),
      [{ key: 'vol', label: 'Volume', v: lyPicTail(b.v, n), side }],
      { levels: Number.isFinite(avg) ? [{ v: avg, label: '50-day avg' }] : [], from: n - H.buildRecent, fromLabel: 'the last ' + H.buildRecent + ' (volume building)' })];
  }
  if (k === 'I') {
    const n = Math.min(12, n0), s = layersStreak(c), run = s.up || s.dn;
    return [lyPic('lines', 'Closes, last ' + n + ' sessions', lyPicDates(b.t, n), [{ key: 'px', label: 'Close', v: lyPicTail(c, n), dots: true }],
      { from: run ? Math.max(0, n - 1 - run) : null, fromLabel: run ? (s.up ? s.up + ' up in a row' : s.dn + ' down in a row') : '' })];
  }
  if (k === 'J') {
    const n = Math.min(60, n0), J = R.J, L = J.long, D = J.daily;
    return [
      lyPic('strip', '13-week stochastic (92-15-15), last ' + n + ' sessions, with the ' + L.low + ' and ' + L.high + ' lines', lyPicDates(b.t, n),
        [{ key: 'wk', label: '13-week %K', v: lyPicTail(st.wk.k, n) }],
        { levels: lyPicLevels(L.low, L.high), marks: n - 1 - L.fastSessions >= 0 ? [{ i: n - 1 - L.fastSessions, label: L.fastSessions + ' sessions ago' }] : [] }),
      lyPic('strip', 'Short stochastic (14-3-3), last ' + n + ' sessions, with the ' + D.low + ' and ' + D.high + ' lines', lyPicDates(b.t, n),
        [{ key: 'dk', label: 'daily %K', v: lyPicTail(st.dl.k, n) }, { key: 'dd', label: '%D, its signal line', v: lyPicTail(st.dl.d, n) }],
        { levels: lyPicLevels(D.low, D.high) }),
    ];
  }
  if (k === 'K') {
    const n = Math.min(64, n0);   /* 63 sessions back and today, each series on its own positions as layersLetterK reads them */
    const sec = LAYERS_SECTORS[st.sec] || [], fund = (inp.funds || {})[sec[1]], spy = (inp.market || {}).spy;
    const g = lyPicTogether([{ key: 'px', label: st.sym, src: b, adj: true }, { key: 's1', label: sec[1] + ' (its sector)', src: fund, adj: true },
      { key: 's2', label: 'SPY (the S&P 500)', src: spy, adj: true }], n);
    const mine = g.own[0], from = g.t.indexOf(mine[Math.max(0, mine.length - 1 - 5)]);
    return [lyPic('lines', 'Change since ' + (n - 1) + ' sessions ago, in percent', g.t, g.series, { pct: true, from, fromLabel: 'the last 5 sessions' })];
  }
  return [];
}
/* the outer letters A to D and the Labels box: the market series layersOuter read */
function layersPicOuter(k, input, R = LAYERS_RULES) {
  const m = (input || {}).market || {}, n = R.lookback + 1;
  const dates = (src, len) => (src && Array.isArray(src.t) && src.t.length ? lyPicDates(src.t, Math.min(len, src.t.length)) : null);
  if (k === 'A') {
    const g = lyPicTogether([{ key: 's1', label: 'Brent oil', src: m.brent }, { key: 's2', label: 'Dollar index', src: m.dxy }], n);
    if (!g.t.length) return [];
    return [lyPic('lines', 'Brent oil and the dollar index, change over ' + R.lookback + ' sessions in percent', g.t, g.series, { pct: true })];
  }
  if (k === 'B' || k === 'labels') {
    const src = k === 'B' ? m.acwx : m.gspc, t = dates(src, 60);
    if (!t) return [];
    const ser = [{ key: 'px', label: k === 'B' ? 'World stocks outside the US (ACWX)' : 'S&P 500', v: lyPicOn(src, t) }];
    if (k === 'labels') ser.push({ key: 'ma25', label: '25-day', v: lyPicSma(src.c, 25, t.length) });
    ser.push({ key: 'ma50', label: '50-day', v: lyPicSma(src.c, 50, t.length) }, { key: 'ma200', label: '200-day', v: lyPicSma(src.c, 200, t.length) });
    return [lyPic('lines', ser[0].label + ' with its averages, last ' + t.length + ' sessions', t, ser)];
  }
  if (k === 'C') {
    const t = dates(m.tnx, n);
    return t ? [lyPic('lines', '10-year Treasury yield, last ' + R.lookback + ' sessions (percent)', t, [{ key: 'px', label: '10-year yield', v: lyPicOn(m.tnx, t) }])] : [];
  }
  if (k === 'D') {
    const out = [], V = R.D.vix, G = R.D.fearGreed, t = dates(m.vix, n);
    if (t) out.push(lyPic('lines', 'Fear gauge (VIX), last ' + R.lookback + ' sessions, with the rule\'s ' + V.calm + ', ' + V.buyFear + ' and ' + V.sellMidMax + ' lines', t,
      [{ key: 'px', label: 'VIX', v: lyPicOn(m.vix, t) }], { levels: lyPicLevels(V.calm, V.buyFear, V.sellMidMax) }));
    const fg = (input || {}).fearGreed || [];
    if (fg.length) {
      const g = fg.slice(-n);
      out.push(lyPic('strip', 'CNN Fear & Greed, last ' + g.length + ' readings, with the rule\'s ' + G.buyFear + ' and ' + G.sellMin + ' lines', g.map(r => String(r.d)),
        [{ key: 's1', label: 'Fear & Greed', v: g.map(r => lyPicN(r.v)) }], { levels: lyPicLevels(G.buyFear, G.sellMin) }));
    }
    return out;
  }
  return [];
}
/* the sector letters E and F: the driver's series and the sector fund against the S&P 500 (the fund's own 50-day stays a
   line of text: a third picture made the card taller than a laptop screen) */
function layersPicSector(sec, input, R = LAYERS_RULES) {
  const inp = input || {}, m = inp.market || {}, n = R.lookback + 1, fund = (inp.funds || {})[sec.fund], spy = m.spy, out = [];
  const drv = R.E.drivers[sec.name];
  if (drv) {
    const key = drv[1];
    if (key === 'credit') {
      if (m.hyg && m.ief && Array.isArray(m.hyg.t)) {
        /* paired by position, as the rule pairs them (lyBack on each), on HYG's dates */
        const n1 = Math.min(n, m.hyg.t.length), t = lyPicDates(m.hyg.t, n1), hy = lyPicTail(m.hyg.a || m.hyg.c, n1), ie = lyPicTail(m.ief.a || m.ief.c, n1);
        out.push(lyPic('lines', 'Junk bonds against Treasuries (HYG over IEF), last ' + R.lookback + ' sessions', t,
          [{ key: 's1', label: 'HYG / IEF', v: hy.map((h, i) => (h == null || ie[i] == null || ie[i] === 0 ? null : h / ie[i])) }]));
      }
    } else {
      const src = { oil: m.brent, yield: m.tnx, dollar: m.dxy }[key], name = { oil: 'Brent oil', yield: '10-year yield', dollar: 'Dollar index' }[key];
      if (src && Array.isArray(src.t)) {
        const t = lyPicDates(src.t, Math.min(n, src.t.length));
        out.push(lyPic('lines', name + ', last ' + R.lookback + ' sessions (the sector\'s driver: ' + drv[0] + ')', t, [{ key: 's1', label: name, v: lyPicOn(src, t) }]));
      }
    }
  }
  if (fund && Array.isArray(fund.t) && fund.t.length) {
    const g = lyPicTogether([{ key: 's1', label: sec.fund + ' (the sector fund)', src: fund, adj: true }, { key: 's2', label: 'SPY (the S&P 500)', src: spy, adj: true }], n);
    const mine = g.own[0], from = g.t.indexOf(mine[Math.max(0, mine.length - 1 - R.F.rsSessions)]);
    out.push(lyPic('lines', sec.fund + ' against the S&P 500, change over ' + R.lookback + ' sessions in percent', g.t, g.series,
      { pct: true, from, fromLabel: 'the ' + R.F.rsSessions + ' sessions the rule scores' }));
  }
  return out;
}
/* a Trading signals row: the 13-week %K and the closes from 30 sessions before the signal to 10 after (or today) */
function layersPicSignal(b, wk, i, R = LAYERS_RULES) {
  const n0 = b && b.c ? b.c.length : 0;
  if (!(i >= 0 && i < n0)) return [];
  const end = Math.min(n0 - 1, i + 10), start = Math.max(0, i - 30), n = end - start + 1, t = lyPicDates(b.t, n, end);
  const marks = [{ i: i - start, label: 'signal' }], r3 = R.rules.r3;
  return [
    lyPic('strip', '13-week stochastic (92-15-15) around the signal, with the ' + r3.low + ' and ' + r3.high + ' lines', t,
      [{ key: 'wk', label: '13-week %K', v: lyPicTail(wk.k, n, end) }], { levels: lyPicLevels(r3.low, r3.high), marks }),
    lyPic('lines', 'Closes around the signal', t, [{ key: 'px', label: 'Close', v: lyPicTail(b.c, n, end) }], { marks }),
  ];
}
/* a Simulated trade row: the closes and the 13-week %K from 10 sessions before the trade opened to today */
function layersPicSince(b, wk, i, R = LAYERS_RULES) {
  const n0 = b && b.c ? b.c.length : 0;
  if (!(i >= 0 && i < n0)) return [];
  const start = Math.max(0, i - 10), n = n0 - start, t = lyPicDates(b.t, n), marks = [{ i: i - start, label: 'opened' }], r3 = R.rules.r3;
  return [
    lyPic('lines', 'Closes since the trade opened', t, [{ key: 'px', label: 'Close', v: lyPicTail(b.c, n) }], { marks }),
    lyPic('strip', '13-week stochastic (92-15-15) since, with the ' + r3.low + ' and ' + r3.high + ' lines', t,
      [{ key: 'wk', label: '13-week %K', v: lyPicTail(wk.k, n) }], { levels: lyPicLevels(r3.low, r3.high), marks }),
  ];
}
/* the index of the last session on or before an ISO day (−1 when the day is before the first bar) */
function layersIndexOn(b, iso) {
  if (!b || !Array.isArray(b.t) || !LY_ISO.test(String(iso))) return -1;
  let at = -1;
  for (let i = 0; i < b.t.length; i++) { if (b.t[i] <= iso) at = i; else break; }
  return at;
}
/* a rule in words (section 4, Rule signals), for a signal's card */
function layersRuleWords(rule, side, R = LAYERS_RULES) {
  const r3 = R.rules.r3, run = R.rules.run, mv = (run.move * 100).toFixed(1) + '%', nr = Math.round(run.near * 100) + '%';
  if (rule === 3) {
    return side === 'LONG'
      ? 'The 13-week %K crossed up through ' + r3.low + ': under ' + r3.low + ' the session before, at or over ' + r3.low + ' on this day.'
      : 'The 13-week %K crossed down through ' + r3.high + ': over ' + r3.high + ' the session before, at or under ' + r3.high + ' on this day.';
  }
  if (rule === 1) return 'Three strong up closes in a row (each at least ' + mv + ' over the close before and above its open), day 0\'s close within ' + nr + ' of a ' + run.window + '-session low set in the ' + run.lowAge + ' sessions before or during the run, the 13-week %K rising on all three days and at or under ' + run.kBuyMax + ' on day 3.';
  if (rule === 2) return 'Three strong down closes in a row (each at least ' + mv + ' under the close before and below its open), day 0\'s close within ' + nr + ' of a ' + run.window + '-session high set in the ' + run.lowAge + ' sessions before or during the run, the 13-week %K falling on all three days and at or over ' + run.kSellMin + ' on day 3.';
  return '';
}

/* ── the live feed's payload → the input above (step 2; desk-layers encodes, this decodes) ──
   desk-layers sends whole cents: the close as a running difference from the bar before, open/high/low as a difference
   from their own close, the adjusted close as the close times a factor sent in runs [first index, factor], and the
   dates as positions in one shared calendar `cal` (a series names its first position `t0` and the positions it skips
   `sk`, or sends its own dates `t`). A series that does not decode is dropped, never half-built: the scorer then says
   "not available" (outer letters) or leaves the stock out. Pure, so tools/unit/desk-layers.test.mjs round-trips it
   against the function's encoder. */
const LY_ISO = /^\d{4}-\d{2}-\d{2}$/;
function layersDecodeBars(e, cal) {
  if (!e || !Array.isArray(e.c) || !e.c.length) return null;
  const n = e.c.length;
  if (![e.o, e.h, e.l, e.v].every(a => Array.isArray(a) && a.length === n)) return null;
  let t;
  if (Array.isArray(e.t)) t = e.t.slice();
  else {
    if (!Array.isArray(cal) || !Number.isInteger(e.t0)) return null;
    const skip = new Set(Array.isArray(e.sk) ? e.sk : []);
    t = [];
    for (let i = e.t0; t.length < n && i < cal.length; i++) if (!skip.has(i)) t.push(cal[i]);
  }
  if (t.length !== n || !t.every(d => LY_ISO.test(d))) return null;
  const c = [], o = [], h = [], l = [], v = [];
  let run = 0;
  for (let i = 0; i < n; i++) {
    run = i ? run + e.c[i] : e.c[i];
    if (![run, e.o[i], e.h[i], e.l[i], e.v[i]].every(Number.isFinite)) return null;
    c.push(run / 100); o.push((run + e.o[i]) / 100); h.push((run + e.h[i]) / 100); l.push((run + e.l[i]) / 100); v.push(e.v[i]);
  }
  const out = { t, o, h, l, c, v };
  if (Array.isArray(e.af) && e.af.length) {
    const a = new Array(n);
    let k = 0, f = 1;
    for (let i = 0; i < n; i++) {
      while (k < e.af.length && e.af[k][0] <= i) { f = Number(e.af[k][1]); k++; }
      a[i] = Math.round(c[i] * f * 100) / 100;
    }
    if (a.every(Number.isFinite)) out.a = a;
  }
  return out;
}
function layersDecode(p) {
  if (!p || typeof p !== 'object' || !LY_ISO.test(String(p.asOf)) || !Array.isArray(p.cal)) throw new Error('not a Layers payload');
  const cal = p.cal, obj = x => (x && typeof x === 'object' ? x : {});
  const series = src => { const out = {}; for (const [k, e] of Object.entries(obj(src))) { const b = layersDecodeBars(e, cal); if (b) out[k] = b; } return out; };
  const pairs = arr => (Array.isArray(arr) ? arr : []).filter(r => Array.isArray(r) && LY_ISO.test(String(r[0])) && Number.isFinite(Number(r[1]))).map(r => ({ d: r[0], v: Number(r[1]) }));
  const f = obj(p.fred);
  const stocks = [];
  for (const s of Array.isArray(p.stocks) ? p.stocks : []) {
    const bars = layersDecodeBars(s && s.b, cal);
    if (!bars || typeof s.s !== 'string') continue;
    stocks.push({ sym: s.s, name: String(s.n || s.s), sector: String(s.sec || ''), sub: String(s.sub || ''), sp: s.sp === 1 || s.sp === true, bars });
  }
  /* watchlist ETFs (desk-layers v2): for the Trading signals panel only — the scorer never sees them (its letters are
     built for single stocks), so they stay in `excluded` as "a fund" too */
  const etfs = [];
  for (const s of Array.isArray(p.etfs) ? p.etfs : []) {
    const bars = layersDecodeBars(s && s.b, cal);
    if (!bars || typeof s.s !== 'string') continue;
    etfs.push({ sym: s.s, name: String(s.n || s.s), bars });
  }
  const excluded = (Array.isArray(p.excluded) ? p.excluded : []).filter(x => x && typeof x.sym === 'string').map(x => ({ sym: x.sym, name: String(x.name || x.sym), why: String(x.why || '') }));
  return {
    asOf: p.asOf, source: 'live', built: p.built || null, fgLast: LY_ISO.test(String(p.fgLast)) ? p.fgLast : null,
    market: series(p.market), funds: series(p.funds),
    fred: { core: pairs(f.core), unrate: pairs(f.unrate), payems: pairs(f.payems) },
    fearGreed: pairs(p.fg), stocks, etfs, excluded,
  };
}

/* ── the options-market readings (redesign step 2b, ruling L): what desk-options serves, read by the page ──
   The feed GATHERS (one row a stock: the day's readings and a ring of its last 60 sessions) and the page READS today
   against the stock's own past here. Nothing in this block is a scoring rule: the options lean stays RESERVED until
   its rule is ruled (rules file, section 4), so these are readings only, printed in a stock's write-up. */
const lyFin = v => (Number.isFinite(lyNum(v)) ? lyNum(v) : null);
function layersOptionsDecode(p) {
  if (!p || typeof p !== 'object' || p.ok !== true || !LY_ISO.test(String(p.asOf))) throw new Error('not an options payload');
  const hist = a => (Array.isArray(a) ? a : []).filter(h => Array.isArray(h) && LY_ISO.test(String(h[0])))
    .map(h => ({ d: h[0], pc: lyFin(h[1]), iv: lyFin(h[2]), vol: lyFin(h[3]), skew: lyFin(h[4]), uc: lyFin(h[5]), up: lyFin(h[6]), uca: lyFin(h[7]), upa: lyFin(h[8]) }));
  const stocks = new Map();
  for (const s of Array.isArray(p.stocks) ? p.stocks : []) {
    if (!s || typeof s.s !== 'string') continue;
    if (s.missed) { stocks.set(s.s, { sym: s.s, missed: true, hist: hist(s.hist) }); continue; }
    const r = s.read && typeof s.read === 'object' ? s.read : null;
    if (!r) continue;
    /* ruling P (desk-options v3): the plan chain's calls, lowest strike first, and the next earnings report */
    const plan = s.plan && typeof s.plan === 'object' && LY_ISO.test(String(s.plan.e)) && Array.isArray(s.plan.c)
      ? { e: s.plan.e, d: lyFin(s.plan.d), c: s.plan.c.filter(c => Array.isArray(c) && lyNum(c[0]) > 0)
        .map(c => ({ k: lyNum(c[0]), b: lyFin(c[1]) || 0, a: lyFin(c[2]) || 0, l: lyFin(c[3]) || 0, oi: lyFin(c[4]) || 0 })).sort((x, y) => x.k - y.k) } : null;
    const er = Array.isArray(s.er) && LY_ISO.test(String(s.er[0])) && LY_ISO.test(String(s.er[1])) ? { d0: s.er[0], d1: s.er[1], est: s.er[2] === true } : null;
    const un = (Array.isArray(r.un) ? r.un : []).filter(u => u && (u.t === 'C' || u.t === 'P') && lyNum(u.k) > 0 && LY_ISO.test(String(u.e)))
      .map(u => ({ t: u.t, k: lyNum(u.k), e: u.e, d: lyFin(u.d), v: lyFin(u.v) || 0, oi: lyFin(u.oi) || 0, pm: lyFin(u.pm) || 0, ask: u.ask === true ? true : u.ask === false ? false : null }));
    const read = { cv: lyFin(r.cv) || 0, pv: lyFin(r.pv) || 0, co: lyFin(r.co) || 0, po: lyFin(r.po) || 0, cp: lyFin(r.cp) || 0, pp: lyFin(r.pp) || 0,
      iv: lyFin(r.iv), ivM: lyFin(r.ivM), skew: lyFin(r.skew), move: lyFin(r.move), moveExp: LY_ISO.test(String(r.moveExp)) ? r.moveExp : null,
      moveDays: lyFin(r.moveDays), n: lyFin(r.n) || 0, exps: (Array.isArray(r.exps) ? r.exps : []).filter(e => LY_ISO.test(String(e))), un };
    stocks.set(s.s, { sym: s.s, spot: lyFin(s.spot), read, hist: hist(s.hist), plan, er });
  }
  const idx = {};
  for (const [k, arr] of Object.entries(p.idx && typeof p.idx === 'object' ? p.idx : {})) {
    idx[k] = (Array.isArray(arr) ? arr : []).filter(r => Array.isArray(r) && LY_ISO.test(String(r[0])) && Number.isFinite(lyNum(r[1]))).map(r => ({ d: r[0], v: lyNum(r[1]) }));
  }
  /* `plans`: the body comes from a feed that gathers the plan chain and the earnings dates (v3 says `v: 2`); an
     older body has neither, which is "not gathered", never "no chain listed" or "no date named" */
  return { asOf: p.asOf, source: 'live', built: p.built || null, n: lyFin(p.n) || 0, missed: lyFin(p.missed) || 0, stocks, idx, plans: lyNum(p.v) >= 2 };
}
/* Today's readings against the stock's own past: the put/call and the volume against the average of its last ten
   sessions — of the sessions in that window that HAVE the reading (a session with no call volume stores no ratio), at
   least five of them, and `pcN` / `volN` say how many the average is of — the ATM IV's percentile over its ring (at
   least twenty). Pure; null for anything unknown. `LY_OPT_WINDOW` is the window, read by the ring reader below and by the
   record's tool (a ring whose start is not the feed's own cannot rebuild its first window; Codex P2, PR #395). */
const LY_OPT_WINDOW = 10;
/* Today's put/call against its average: null only where one of the two is UNKNOWN. An average of exactly zero is an
   established fact (ten sessions with calls and not one put), not missing history: any puts today are then more than usual
   (Infinity, Flow's far SELL), none again is about usual (1) (Codex P2, PR #395). */
const lyPcX = (pc, pc10) => pc == null || pc10 == null ? null : pc10 > 0 ? Math.round(pc / pc10 * 100) / 100 : pc > 0 ? Infinity : 1;
function layersOptionsRead(row, asOf) {
  if (!row || row.missed || !row.read) return null;
  const r = row.read, past = (row.hist || []).filter(h => h.d < asOf), last10 = past.slice(-LY_OPT_WINDOW);
  const have = k => last10.map(h => h[k]).filter(Number.isFinite);
  const avg = xs => xs.length >= 5 ? xs.reduce((s, v) => s + v, 0) / xs.length : null;
  const r2 = x => Math.round(x * 100) / 100;
  const pcs = have('pc'), vols = have('vol');
  const pc = r.cv > 0 ? r2(r.pv / r.cv) : null, pc10 = avg(pcs);
  const vol = r.cv + r.pv, vol10 = avg(vols);
  const ivs = past.map(h => h.iv).filter(Number.isFinite);
  const ivPct = r.iv != null && ivs.length >= 20 ? Math.round(ivs.filter(v => v <= r.iv).length / ivs.length * 100) : null;
  const u = layersUnusualSums(r.un);
  return { pc, pc10: pc10 == null ? null : r2(pc10), pcN: pcs.length, pcX: lyPcX(pc, pc10), cv: r.cv, pv: r.pv, vol, vol10: vol10 == null ? null : Math.round(vol10),
    volN: vols.length, volX: vol10 ? r2(vol / vol10) : null, iv: r.iv, ivPct, ivM: r.ivM, skew: r.skew, move: r.move, moveExp: r.moveExp, moveDays: r.moveDays,
    cp: r.cp, pp: r.pp, un: r.un, exps: r.exps, n: r.n, days: past.length, uc: u.uc, up: u.up, uca: u.uca, upa: u.upa };
}
/* The day's unusual strikes summed a side: call and put premium, and how many of each traded at or above the mid. */
function layersUnusualSums(un) {
  const o = { uc: 0, up: 0, uca: 0, upa: 0 };
  for (const u of un || []) { if (u.t === 'C') { o.uc += u.pm || 0; if (u.ask === true) o.uca++; } else { o.up += u.pm || 0; if (u.ask === true) o.upa++; } }
  return o;
}
/* The same reading rebuilt from the ring alone at a past session `d` (the record's tool and the measurement): the ring
   entry of that session against the entries before it. Null when the ring has no entry for `d`. */
function layersOptionsReadAt(hist, d) {
  const rows = (hist || []).filter(h => h && h.d), at = rows.find(h => h.d === d);
  if (!at) return null;
  const past = rows.filter(h => h.d < d), last10 = past.slice(-LY_OPT_WINDOW);
  const have = k => last10.map(h => h[k]).filter(Number.isFinite);
  const avg = xs => xs.length >= 5 ? xs.reduce((s, v) => s + v, 0) / xs.length : null;
  const r2 = x => Math.round(x * 100) / 100;
  const pcs = have('pc'), vols = have('vol'), pc10 = avg(pcs), vol10 = avg(vols);
  /* the ring holds the day's put/call to four decimals; the live reader rounds today's to two BEFORE the ratio to its
     average, so the same here, or a ratio near a Flow cut-off reads a different row than the card showed (Codex P2,
     PR #395; a four-decimal value within 0.00005 of a half-cent can still round the other way, accepted) */
  const pc = Number.isFinite(at.pc) ? r2(at.pc) : null, vol = Number.isFinite(at.vol) ? at.vol : null;
  return { d, pc, pc10: pc10 == null ? null : r2(pc10), pcN: pcs.length, pcX: lyPcX(pc, pc10), vol, vol10: vol10 == null ? null : Math.round(vol10),
    volN: vols.length, volX: vol != null && vol10 ? r2(vol / vol10) : null, skew: Number.isFinite(at.skew) ? at.skew : null, days: past.length,
    uc: at.uc || 0, up: at.up || 0, uca: at.uca || 0, upa: at.upa || 0, ringOld: !Number.isFinite(at.skew) && at.uc == null };
}
const lyMoney = x => x >= 1e6 ? '$' + (Math.round(x / 1e5) / 10).toFixed(1) + 'M' : x >= 1e3 ? '$' + Math.round(x / 1e3) + 'k' : '$' + Math.round(x);
const lySignedPts = x => (x > 0 ? '+' : x < 0 ? '−' : '') + Math.abs(x).toFixed(1);
/* The three rows of the options lean (ruling M) for one stock's reading `x` (layersOptionsRead or layersOptionsReadAt),
   `medSkew` the day's median skew across every stock read: each { k, word, label, value, b, s, max } with BUY and SELL
   points, in words with no letter. Pure. */
function layersOptionsRows(x, medSkew, R = LAYERS_RULES) {
  const O = R.horizons.options, F = O.flow, r2 = v => (Math.round(v * 100) / 100).toFixed(2);
  const row = (k, word, label, value, b, s) => ({ k, i: 0, word, label, value, text: label + ': ' + value, b, s, max: O.max[k] });
  let fb = 0, fs = 0, fv;
  if (x.pc == null) fv = 'no call volume traded: not read';
  else if (x.volX != null && x.volX < F.thin) fv = 'put/call ' + r2(x.pc) + ' on a thin day (' + r2(x.volX) + '× its usual volume): not read';
  else if (x.pcX == null) {
    if (x.pc < F.level[0]) fb = 2; else if (x.pc >= F.level[1]) fs = 2;
    fv = 'put/call ' + r2(x.pc) + ', no 10-session average yet (' + x.pcN + ' of ' + F.minDays + ' sessions): the level alone';
  } else {
    const q = x.pcX;
    if (q <= F.ratio[0]) fb = 4; else if (q <= F.ratio[1]) fb = 2; else if (q < F.ratio[2]) { /* about usual */ } else if (q < F.ratio[3]) fs = 2; else fs = 4;
    fv = Number.isFinite(q)
      ? 'put/call ' + r2(x.pc) + ', ' + r2(q) + '× its 10-session average of ' + r2(x.pc10) + (q <= F.ratio[1] ? ' (far fewer puts than usual)' : q >= F.ratio[2] ? ' (more puts than usual)' : ' (about usual)')
      : 'put/call ' + r2(x.pc) + ' against a 10-session average of 0.00 (no puts traded in those sessions): more puts than usual';
  }
  const rows = [row('flow', 'Flow', 'Put/call against its own average', fv, fb, fs)];
  const uc = x.uc || 0, up = x.up || 0, un = (x.un || []).length || (uc || up ? '' : 0);
  let ub = 0, us = 0, uv;
  const cnt = un === '' ? '' : ' on ' + un + ' unusual strike' + (un === 1 ? '' : 's');
  if (!uc && !up) uv = 'no unusual strike today';
  else if (uc >= O.unusual.times * up) { ub = x.uca > 0 ? 3 : 2; uv = 'calls ' + lyMoney(uc) + ' vs puts ' + lyMoney(up) + cnt + (x.uca > 0 ? ', ' + x.uca + ' call' + (x.uca === 1 ? '' : 's') + ' bought at or above the mid' : ', none at the mid or above'); }
  else if (up >= O.unusual.times * uc) { us = x.upa > 0 ? 3 : 2; uv = 'puts ' + lyMoney(up) + ' vs calls ' + lyMoney(uc) + cnt + (x.upa > 0 ? ', ' + x.upa + ' put' + (x.upa === 1 ? '' : 's') + ' bought at or above the mid' : ', none at the mid or above'); }
  else uv = 'mixed: calls ' + lyMoney(uc) + ', puts ' + lyMoney(up) + cnt;
  rows.push(row('unusual', 'Unusual', 'Unusual strikes, calls against puts', uv, ub, us));
  let sb = 0, ss = 0, sv;
  if (x.skew == null || !Number.isFinite(medSkew)) sv = x.skew == null ? 'no 5%-out strike quoted: not read' : lySignedPts(x.skew) + ' pts, no median across stocks to read it against';
  else {
    const dlt = x.skew - medSkew, a = Math.abs(dlt);
    if (dlt <= -O.skew.far) sb = 3; else if (dlt <= -O.skew.near) sb = 1; else if (dlt < O.skew.near) { /* in line */ } else if (dlt < O.skew.far) ss = 1; else ss = 3;
    sv = lySignedPts(x.skew) + ' pts, ' + (a < O.skew.near ? 'within ' + O.skew.near + ' of' : (Math.round(a * 10) / 10).toFixed(1) + (dlt > 0 ? ' steeper than' : ' flatter than')) + ' the day\'s median (' + lySignedPts(medSkew) + ')';
  }
  rows.push(row('skew', 'Skew', '5%-out puts over calls, against the market', sv, sb, ss));
  return rows;
}
/* The options lean at horizon `h`, −1…+1, from the three rows: Σ split/100 × (BUY − SELL)/max. */
function layersOptionsLean(rows, h, R = LAYERS_RULES) {
  const O = R.horizons.options, sp = O.split[h];
  return rows.reduce((s, r) => s + (sp[r.k] || 0) / 100 * (r.b - r.s) / O.max[r.k], 0);
}
const lyMedian = xs => { const a = xs.filter(Number.isFinite).sort((p, q) => p - q); return a.length ? a[Math.floor((a.length - 1) / 2)] : null; };
/* Reads the options feed's body `opt` onto a scored result: every scored stock gets `opt` = { state, rows, lean } (state
   'read', 'missed' — the feed read the chain for another date — or 'none'), its rows read against the day's median skew,
   and `scored.horizons.optionsShadow` says what was read and how many stocks lean each way at every horizon. In shadow
   (horizons.options.shadow) nothing here touches a score or a tier; a rescore (layersScore) drops it, so it is applied
   again after one. Pure arithmetic, mutates `scored` like layersHorizons. */
function layersOptionsApply(scored, opt, R = LAYERS_RULES) {
  const H = R.horizons, hz = scored.horizons;
  const reads = new Map(), skews = [];
  if (opt && opt.stocks) for (const st of scored.stocks) {
    const x = layersOptionsRead(opt.stocks.get(st.sym), opt.asOf);
    if (x) { reads.set(st.sym, x); if (Number.isFinite(x.skew)) skews.push(x.skew); }
  }
  const med = lyMedian(skews), counts = {};
  for (const h of H.order) counts[h] = { up: 0, down: 0 };
  for (const st of scored.stocks) {
    const x = reads.get(st.sym);
    if (!x) { st.opt = { state: opt && opt.stocks && opt.stocks.has(st.sym) ? 'missed' : 'none', rows: [], lean: Object.fromEntries(H.order.map(h => [h, 0])) }; continue; }
    const rows = layersOptionsRows(x, med, R), lean = {};
    for (const h of H.order) { lean[h] = layersOptionsLean(rows, h, R); if (lean[h] > 0) counts[h].up++; else if (lean[h] < 0) counts[h].down++; }
    st.opt = { state: 'read', rows, lean };
  }
  const out = opt ? { asOf: opt.asOf, n: reads.size, medSkew: med, counts, shadow: !!H.options.shadow } : null;
  if (hz) hz.optionsShadow = out;
  return out;
}
const lyAddDays = (iso, n) => new Date(Date.parse(iso + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
/* A call's price by Black-Scholes with no interest, for the DEMO's made-up plan chain only (never a live number). */
function lyDemoCall(S, K, T, iv) {
  const cdf = x => { const t = 1 / (1 + 0.2316419 * Math.abs(x)), d = 0.3989423 * Math.exp(-x * x / 2);
    const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return x > 0 ? 1 - p : p; };
  const sd = iv * Math.sqrt(T), d1 = (Math.log(S / K) + sd * sd / 2) / sd;
  return S * cdf(d1) - K * cdf(d1 - sd);
}
/* The demo's plan chain for a spot and an implied volatility: calls 77 days out, strikes a round step apart from 16%
   under to 3% over, each [strike, bid, ask, last, open interest] as the feed's v3 rows; `wide` = a 9% bid/ask gap. */
function lyDemoPlan(asOf, spot, iv, wide) {
  const step = spot < 25 ? 1 : spot < 100 ? 2.5 : spot < 250 ? 5 : 10, r2 = x => Math.round(x * 100) / 100, c = [];
  for (let k = Math.ceil(spot * 0.84 / step) * step; k <= spot * 1.03; k += step) {
    const px = lyDemoCall(spot, k, 77 / 365, iv), half = wide ? 0.045 : 0.012;
    c.push({ k, b: r2(px * (1 - half)), a: r2(px * (1 + half)), l: r2(px), oi: 400 + Math.round(k) % 900 });
  }
  return { e: lyAddDays(asOf, 77), d: 77, c };
}
/* ?demo=1: made-up readings on the demo stocks (deterministic), one stock MISSED, a few unusual strikes; and, for the
   options strategy (ruling P), a plan chain and a next earnings date a stock (every 7th with a wide bid/ask gap, every
   5th reporting inside the month, one in eleven with no date named) plus the two funds, made up the same way. */
function buildDemoOptions(input) {
  const asOf = input.asOf, dates = ((input.market || {}).spy || {}).t || [], days = dates.slice(-61);
  const r2 = x => Math.round(x * 100) / 100, r4 = x => Math.round(x * 10000) / 10000;
  const stocks = new Map();
  const spy = ((input.market || {}).spy || {}).c || [], spySpot = Number(spy[spy.length - 1]);
  const all = (input.stocks || []).map(s => ({ sym: s.sym, spot: s.bars.c[s.bars.c.length - 1] }));
  if (spySpot > 0) for (const [k, [sym]] of LAYERS_RULES.optionsPlan.funds.entries()) all.push({ sym, spot: r2(spySpot * (k ? 0.87 : 1)), fund: true });
  all.forEach((s, i) => {
    const rnd = lcg(4242 + i * 17 + s.sym.length), spot = s.spot;
    if (i === 5) { stocks.set(s.sym, { sym: s.sym, missed: true, hist: days.slice(0, -1).map(d => ({ d, pc: r2(0.7 + rnd() * 0.6), iv: r4(0.25 + rnd() * 0.2), vol: Math.round(8000 + rnd() * 20000) })) }); return; }
    const hist = days.map(d => ({ d, pc: r2(0.5 + rnd() * 0.9), iv: r4(0.18 + rnd() * 0.35), vol: Math.round(4000 + rnd() * 60000), skew: r2((rnd() - 0.3) * 9), uc: 0, up: 0, uca: 0, upa: 0 }));
    const h = hist[hist.length - 1], cv = Math.round(h.vol / (1 + h.pc)), pv = h.vol - cv;
    const near = lyAddDays(asOf, 10), exps = [lyAddDays(asOf, 3), near, lyAddDays(asOf, 31)];
    const un = [];
    if (i % 4 === 0) un.push({ t: rnd() < 0.6 ? 'C' : 'P', k: Math.round(spot * 1.05), e: near, d: 10, v: 2500 + Math.round(rnd() * 6000), oi: 300 + Math.round(rnd() * 500), pm: 0, ask: rnd() < 0.7 });
    if (i % 9 === 0) un.push({ t: 'P', k: Math.round(spot * 0.95), e: exps[2], d: 31, v: 1800 + Math.round(rnd() * 2000), oi: 120, pm: 0, ask: false });
    un.forEach(u => { u.pm = Math.round(u.v * spot * 0.025 * 100); });
    Object.assign(h, layersUnusualSums(un));   /* the ring's last entry is today's, as the feed writes it */
    const read = { cv, pv, co: cv * 7, po: pv * 6, cp: Math.round(cv * spot * 0.02 * 100), pp: Math.round(pv * spot * 0.018 * 100), iv: h.iv, ivM: r4(h.iv * 0.96),
      skew: h.skew, move: r2(h.iv * Math.sqrt(7 / 252) * 100), moveExp: near, moveDays: 10, n: 3 * 2 * 40, exps, un: un.sort((a, b) => b.pm - a.pm) };
    const plan = lyDemoPlan(asOf, spot, s.fund ? 0.17 : h.iv, !s.fund && i % 7 === 3);
    const er = s.fund || i % 11 === 4 ? null : i % 5 === 0 ? { d0: lyAddDays(asOf, 12), d1: lyAddDays(asOf, 12), est: false } : { d0: lyAddDays(asOf, 40 + (i * 7) % 50), d1: lyAddDays(asOf, 40 + (i * 7) % 50), est: i % 2 === 0 };
    stocks.set(s.sym, { sym: s.sym, spot, read, hist, plan, er });
  });
  const rnd = lcg(99);
  const idx = {};
  [['^VIX9D', 14, 6], ['^VVIX', 88, 20], ['^SKEW', 135, 15]].forEach(([k, base, span]) => { idx[k] = days.map(d => ({ d, v: r2(base + rnd() * span) })); });
  return { asOf, source: 'demo', built: null, n: stocks.size - 1, missed: 1, stocks, idx, plans: true };
}

/* ── the options strategy (owner ruling P, 2026-12-24; rules v25): who is on the list, which call, the line ──
   Pure, like everything here. The numbers are LAYERS_RULES.optionsPlan; the words are the rules file's section 4. */
/* The n-th trading session after `iso` (n ≥ 1), on the page's own holiday calendar (data.js NYSE_HOLIDAYS). */
function lyAddSessions(iso, n) {
  const hol = typeof NYSE_HOLIDAYS !== 'undefined' ? NYSE_HOLIDAYS : new Set();
  let t = Date.parse(iso + 'T12:00:00Z'), left = n;
  if (!Number.isFinite(t) || !(n >= 1)) return null;
  while (left > 0) {
    t += 86400000;
    const d = new Date(t), dow = d.getUTCDay();
    if (dow !== 0 && dow !== 6 && !hol.has(d.toISOString().slice(0, 10))) left--;
  }
  return new Date(t).toISOString().slice(0, 10);
}
/* How many trading sessions fall after `a` up to and including `b` (0 when b is not after a). */
function lySessionsBetween(a, b) {
  const hol = typeof NYSE_HOLIDAYS !== 'undefined' ? NYSE_HOLIDAYS : new Set();
  let t = Date.parse(a + 'T12:00:00Z'), n = 0;
  const end = Date.parse(b + 'T12:00:00Z');
  if (!Number.isFinite(t) || !Number.isFinite(end)) return null;
  while (t < end) {
    t += 86400000;
    const d = new Date(t), dow = d.getUTCDay();
    if (dow !== 0 && dow !== 6 && !hol.has(d.toISOString().slice(0, 10))) n++;
  }
  return n;
}
/* The contract the plan names for one stock or fund, from its feed row (`spot` and the plan chain's calls).
   { ok: false, why } when there is nothing to name: 'none' (no chain 60 days out or more is listed), 'unquoted' (no
   call in it carries both a bid and an ask). Otherwise the call: its expiry `exp` and `days`, whether that is inside
   the ruled window (`inWindow`; a later one is the rule's own fallback), `strike`, `bid`, `ask`, `mid`, what one
   contract costs (`cost`, the mid × 100), the bid/ask gap as a percent of the mid (`spread`), open interest, how many
   strikes it was stepped down (`steps`), what a `fall` in the stock costs it in percent (`fallCost`: read off the SAME
   chain — a call struck K with the stock 5% lower is worth 0.95 × the call struck K / 0.95 today, the neighbours'
   mids joined by a straight line — null when no strike reaches that far), and the line as two prices: `stockLine`
   and `optLine`. The target (ruling R) the same way: `stockTarget` and `optTarget`, and what a `target.stock` rise in
   the stock pays the call in percent (`riseGain`: a call struck K with the stock 10% higher is worth 1.10 × the call
   struck K / 1.10 today). Where the chain has no strike that low the figure is an ESTIMATE (`riseEst`): that deeper
   call is worth what it would pay if exercised plus some time value, and its time value is no more than the lowest
   quoted strike's, so half of that one's is taken — the truth lies within half of it either way. Prices are the
   feed's closing quotes. */
function layersOptionsPlan(row, R = LAYERS_RULES) {
  const P = R.optionsPlan;
  if (!row || row.missed || !(row.spot > 0)) return { ok: false, why: 'unread' };
  const pl = row.plan, S = row.spot;
  if (!pl || !pl.c || !pl.c.length) return { ok: false, why: 'none' };
  const base = { exp: pl.e, days: pl.d, inWindow: pl.d >= P.expiry.min && pl.d <= P.expiry.max, spot: S };
  const q = pl.c.filter(c => c.b > 0 && c.a >= c.b).map(c => ({ k: c.k, b: c.b, a: c.a, oi: c.oi, m: (c.b + c.a) / 2 }));
  if (!q.length) return Object.assign({ ok: false, why: 'unquoted' }, base);
  const at = K => {   /* the mid at strike K, between the two quoted strikes around it */
    if (K < q[0].k || K > q[q.length - 1].k) return null;
    for (let i = 1; i < q.length; i++) if (K <= q[i].k) { const lo = q[i - 1], hi = q[i]; return lo.m + (hi.m - lo.m) * (K - lo.k) / (hi.k - lo.k); }
    return q[0].m;
  };
  const fallOf = c => { const up = at(c.k / (1 - P.fall)); return up == null || !(c.m > 0) ? null : Math.round((1 - (1 - P.fall) * up / c.m) * 1000) / 10; };
  const riseOf = c => {
    if (!(c.m > 0)) return { v: null, est: false };
    const up = 1 + P.target.stock, K = c.k / up, read = at(K), est = read == null && K < q[0].k;
    const dn = est ? (S - K) + Math.max(0, q[0].m - Math.max(0, S - q[0].k)) / 2 : read;
    return dn == null ? { v: null, est: false } : { v: Math.round((up * dn / c.m - 1) * 1000) / 10, est };
  };
  const want = S * (1 - P.below);
  let i = 0;
  for (let j = 1; j < q.length; j++) if (Math.abs(q[j].k - want) < Math.abs(q[i].k - want)) i = j;
  let steps = 0, fall = fallOf(q[i]);
  while (fall != null && fall > P.cost[1] && i > 0 && q[i - 1].k >= S * (1 - P.floor)) {
    const f = fallOf(q[i - 1]);
    if (f == null) break;
    i--; steps++; fall = f;
  }
  const c = q[i], r2 = x => Math.round(x * 100) / 100, rise = riseOf(c);
  return Object.assign({ ok: true, strike: c.k, bid: c.b, ask: c.a, mid: r2(c.m), cost: Math.round(c.m * 100), spread: Math.round((c.a - c.b) / c.m * 1000) / 10, oi: c.oi,
    steps, fallCost: fall, stockLine: r2(S * (1 - P.fall)), optLine: r2(c.m * (1 - P.optLine)),
    riseGain: rise.v, riseEst: rise.est, stockTarget: r2(S * (1 + P.target.stock)), optTarget: r2(r2(c.m) * (1 + P.target.opt)) }, base);   /* of the mid as shown, which is the price a paper trade opens at */
}
/* Whether a NEW call may be bought on a stock (`st`, a scored stock) or a fund (`st` null) today, step by step. Each
   check is { ok, text }; `pass` is all of them. `buyDay` is the session after the close the readings are of and
   `lastDay` the `clock`-th session after it: the report check asks for no earnings on or before `lastDay`.
   `feed` is what is known of the body that served `row`: `gathered` false = it does not gather the plan chain or the
   dates yet (said, never guessed); `asOf` = the close its quotes are of. A body of ANOTHER close than the scores'
   (its next sweep still running, or the scores a session behind) approves nothing: its prices and its days to expiry
   belong to that day, so the contract is shown for reference and held back as stale (Codex P2, PR #405). `feed` may
   be a plain boolean, read as `gathered` with no date to compare. */
function layersOptionsCheck(st, row, plan, light, asOf, feed, R = LAYERS_RULES) {
  const P = R.optionsPlan, fund = !st;
  const gathered = feed === true || !!(feed && feed.gathered), optAsOf = (feed && feed.asOf) || null, stale = !!optAsOf && optAsOf !== asOf;
  const buyDay = lyAddSessions(asOf, 1), lastDay = lyAddSessions(buyDay, P.clock);
  const out = { fund, buyDay, lastDay, stale, checks: {} };
  const state = light ? light.state : null;
  out.checks.weather = state === 'greed' ? { ok: false, text: 'greed weather: no new call' }
    : { ok: true, text: state === 'fear' ? 'fear weather: buy in two or three parts over several days, each part its own trade and line' : state === 'ordinary' ? 'ordinary weather' : 'the weather could not be read (' + ((light && light.why) || 'no reading') + '), so the greed rule is not checked' };
  if (!fund) {
    const x = st.hz && st.hz[P.gate.h], likely = !!x && x.tier === P.gate.tier, low = Number.isFinite(st.k) && st.k <= P.gate.kMax;
    const kTxt = Number.isFinite(st.k) ? '13-week %K ' + (Math.round(st.k * 10) / 10) : 'no 13-week %K';
    out.checks.gate = { ok: likely || low, likely, low,
      text: likely && low ? 'Likely up at 1 month and ' + kTxt : likely ? 'Likely up at 1 month' : low ? kTxt + ', ' + P.gate.kMax + ' or less' : 'not Likely up at 1 month, and ' + kTxt + ' is over ' + P.gate.kMax };
    const er = row ? row.er : null;
    out.checks.earn = !gathered ? { ok: false, text: 'earnings date not gathered yet' }
      : !row || row.missed ? { ok: false, text: 'no chain read for the session' }
      : !er ? { ok: false, text: 'no earnings date named' }
      : er.d0 <= lastDay ? { ok: false, text: 'reports ' + (er.d0 === er.d1 ? er.d0 : er.d0 + ' to ' + er.d1) + (er.est ? ' (estimate)' : '') + ', inside the hold', er }
      : { ok: true, text: 'next report ' + er.d0 + (er.est ? ' (estimate)' : '') + ', after the last day to hold', er };
  }
  out.checks.contract = gathered && stale ? { ok: false, text: 'the options quotes are of ' + optAsOf + ', not of the close the scores are of (' + asOf + ')' }
    : plan && plan.ok ? { ok: true, text: 'a call ' + plan.days + ' days out' + (plan.inWindow ? '' : ', later than ' + P.expiry.max + ' (none listed inside ' + P.expiry.min + ' to ' + P.expiry.max + ')') }
    : { ok: false, text: !gathered ? 'the 2 to 3 month chain is not gathered yet' : !plan || plan.why === 'unread' ? 'no chain read for the session' : plan.why === 'none' ? 'no expiry ' + P.expiry.min + ' days out or more is listed' : 'no call in the chain is quoted on both sides' };
  const gapMax = fund ? P.spreadMax : P.spreadMaxStock;   /* ruling S: a stock's call needs the tighter gap */
  if (plan && plan.ok) out.checks.spread = plan.spread < gapMax ? { ok: true, max: gapMax, text: 'bid/ask gap ' + plan.spread.toFixed(1) + '%' } : { ok: false, max: gapMax, text: 'bid/ask gap ' + plan.spread.toFixed(1) + '%, ' + gapMax + '% or more' };
  /* ruling S: a fund whose call was sold at its line takes no new call for `wait` sessions. `feed.sold` is the day
     the latest such call was sold, read off the simulated trades (absent = none known, which holds nothing back). */
  const sold = fund && feed && typeof feed.sold === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(feed.sold) ? feed.sold : null;
  if (sold && sold <= buyDay) {
    const from = lyAddSessions(sold, P.wait);
    if (buyDay < from) out.checks.wait = { ok: false, text: 'its last call was sold at its line on ' + sold + ': no new call before ' + from, sold, from };
  }
  out.pass = Object.values(out.checks).every(c => c.ok);
  /* one line a reason: a stock whose chain was not read fails two checks in the same words */
  out.fails = Object.entries(out.checks).filter(([, c]) => !c.ok).map(([k, c]) => ({ k, text: c.text })).filter((f, i, all) => all.findIndex(g => g.text === f.text) === i);
  return out;
}
/* One stock's (or, with `st` null, one fund's) feed row, contract and checks: what its card prints. */
function layersOptionsOne(scored, opt, st, sym, R = LAYERS_RULES, sales = null) {
  const row = (opt && opt.stocks ? opt.stocks.get(st ? st.sym : sym) : null) || null, plan = layersOptionsPlan(row, R);
  return { row, plan, check: layersOptionsCheck(st || null, row, plan, layersWeatherLight(scored, R), scored.asOf, { gathered: !!(opt && opt.plans), asOf: opt ? opt.asOf : null, sold: !st && sales ? sales[sym] : null }, R) };
}
/* The Options side's list (ruling P): the weather light, the funds, the stocks that pass (Likely up first, best
   score first; then the deeply oversold, lowest %K first) and the ones the gate lets through that another step holds
   back, counted by the step. `opt` is the decoded options body (null = no feed). `sales` (ruling S) names, per fund,
   the day its latest call was sold at its line ({ SPY: 'YYYY-MM-DD' }; null = none known). Pure. */
function layersOptionsList(scored, opt, R = LAYERS_RULES, sales = null) {
  const P = R.optionsPlan, light = layersWeatherLight(scored, R), asOf = scored.asOf, gathered = !!(opt && opt.plans);
  const feed = { gathered, asOf: opt ? opt.asOf : null }, stale = !!feed.asOf && feed.asOf !== asOf;
  const rowOf = sym => (opt && opt.stocks ? opt.stocks.get(sym) : null) || null;
  const one = (st, sym) => { const row = rowOf(sym), plan = layersOptionsPlan(row, R); return { row, plan, check: layersOptionsCheck(st, row, plan, light, asOf, st || !sales ? feed : Object.assign({ sold: sales[sym] }, feed), R) }; };
  const funds = P.funds.map(([sym, name]) => Object.assign({ sym, name }, one(null, sym)));
  const pass = [], held = [], heldBy = {};
  const h = P.gate.h;
  const rank = st => (st.hz && st.hz[h] && st.hz[h].tier === P.gate.tier ? 0 : 1);
  const cands = scored.stocks.map(st => Object.assign({ st }, one(st, st.sym))).filter(x => x.check.checks.gate.ok)
    .sort((a, b) => rank(a.st) - rank(b.st) || (rank(a.st) === 0 ? b.st.hz[h].score - a.st.hz[h].score : a.st.k - b.st.k) || (a.st.sym < b.st.sym ? -1 : 1));
  for (const x of cands) {
    if (x.check.pass) { pass.push(x); continue; }
    held.push(x);
    const first = x.check.fails[0].k;
    heldBy[first] = (heldBy[first] || 0) + 1;
  }
  return { asOf, light, gathered, stale, optAsOf: feed.asOf, funds, pass, held, heldBy, buyDay: lyAddSessions(asOf, 1), lastDay: lyAddSessions(lyAddSessions(asOf, 1), P.clock) };
}

/* ── everything ───────────────────────────────────────────────────────────── */
/* Whether a stock is scored on session `d` — null, or the reason it is left out (the write-up's `excluded` words): its
   sector maps to one of the eleven, it has `minSessions` priced bars up to `d`, and a bar for `d` itself. ONE predicate:
   layersScore asks it for the as-of day and the record's tool (tools/options-lean-measure.mjs) for each past session, so a
   stock the card never scored is never measured (Codex P2, PR #395). Pure. */
function layersEligibleAt(s, d, R = LAYERS_RULES) {
  const b = s && s.bars;
  if (LAYERS_SECTORS.findIndex(x => x[0] === s.sector) < 0) return 'its sector does not map to one of the eleven';
  let n = 0, has = false;
  if (b && Array.isArray(b.t) && Array.isArray(b.c)) for (let i = 0; i < b.t.length; i++) {
    if (b.t[i] > d) break;
    if (b.t[i] === d) has = true;
    if (Number.isFinite(lyNum(b.c[i]))) n++;
  }
  if (n < R.minSessions) return 'under ' + R.minSessions + ' sessions of history';
  if (!has) return 'no price for the as-of day';
  return null;
}
function layersScore(input, R = LAYERS_RULES) {
  const asOf = input.asOf;
  const excluded = (input.excluded || []).slice();
  const ready = [];
  for (const s of input.stocks || []) {
    const b = s.bars, why = layersEligibleAt(s, asOf, R);
    if (why) { excluded.push({ sym: s.sym, name: s.name, why }); continue; }
    const secIdx = LAYERS_SECTORS.findIndex(x => x[0] === s.sector);
    const a = b.a || b.c, i = a.length - 1, ma = lySmaAt(a, 50, i);
    ready.push({ src: s, b, sec: secIdx, above50: Number.isFinite(ma) ? lyNum(a[i]) > ma : null });
  }
  const spMembers = ready.filter(r => r.src.sp && r.above50 != null);
  const breadth = spMembers.length ? spMembers.filter(r => r.above50).length / spMembers.length * 100 : NaN;
  const outer = layersOuter(input, breadth, R);
  const sectors = LAYERS_SECTORS.map(([name, fund], i) => layersSector(name, fund, input, outer, ready.filter(r => r.sec === i && r.src.sp), R));
  const outL = ['A', 'B', 'C', 'D'].reduce((s, k) => s + outer[k].L, 0), outS = ['A', 'B', 'C', 'D'].reduce((s, k) => s + outer[k].S, 0);
  const spy = (input.market || {}).spy;
  const stocks = ready.map(r => {
    const s = r.src, b = r.b, c = b.c, i = c.length - 1, sec = sectors[r.sec];
    const wk = stochSeries(b, WSTOCH), dl = stochSeries(b, STOCH);
    const G = lyLetter(R.G.avgs.map(([days, x, y]) => layersMaSide(c, days, x, y, R)));
    const H = layersLetterH(b, R);
    const st = layersStreak(c);
    const I = lyLetter([['Closes in a row, counting today', st.up ? st.up + ' up' : st.dn ? st.dn + ' down' : 'flat today', layersStreakPts(st.up, R), layersStreakPts(st.dn, R)]]);
    const J = layersLetterJ(wk, dl, R);
    const K = layersLetterK(b, (input.funds || {})[sec.fund], spy, R);
    const g = { G, H, I, J, K };
    const sl = G.L + H.L + I.L + J.L + K.L, ss = G.S + H.S + I.S + J.S + K.S;
    const L = outL + sec.E.L + sec.F.L + sl, S = outS + sec.E.S + sec.F.S + ss, lean = L - S;
    const eff = lean;                                            /* no hold-back since v21 (ruling I) */
    let dv = 0, dvn = 0;
    for (let j = Math.max(0, i - R.flags.thinSessions + 1); j <= i; j++) { const x = lyNum(c[j]) * lyNum(b.v[j]); if (Number.isFinite(x)) { dv += x; dvn++; } }
    dv = dvn ? dv / dvn : NaN;
    return {
      sym: s.sym, name: s.name || s.sym, sec: r.sec, sub: s.sub || '', sp: !!s.sp,
      px: lyNum(c[i]), chg: lyPct(lyNum(c[i]), lyNum(c[i - 1])),
      L, S, sl, ss, lean, eff, held: false, tm: J.tm, dk: J.dk, k: J.k,
      g, sig: layersSignals(b, wk, asOf, R), dv, thin: Number.isFinite(dv) && dv < R.flags.thinDollars,
      bars: b, wk, dl,
    };
  });
  return layersHorizons({ asOf, source: input.source || '', version: R.version, outer, sectors, stocks, excluded, breadth }, R);
}

/* ── horizon scores and tiers (owner rulings J and K, 2026-12-09) ─────────── */
/* The down tiers are named for what their record measures (owner ruling O, 2026-12-24; rules v24): a stock in them
   trailed the S&P 500 more often than not over ten years and still ROSE more often than it fell, so "down" promised
   a fall the record does not show. The tier numbers, the ranks and the up side's words are unchanged. */
const LAYERS_TIER_WORDS = { 2: 'Likely up', 1: 'Lean up', 0: 'Toss-up', '-1': 'Lean to lag', '-2': 'Likely to lag' };
/* A horizon whose tiers have shown no edge says so beside its scores (ruling O). The 1-week figures are the 2026-12-24
   study's: the panel's own scorer replayed over ten years on the index's members as they stood on each date, each
   stock against the S&P 500 over the next 5 sessions. `up` = % of Likely-up stocks that beat it, `lag` = % of
   Likely-to-lag stocks that trailed it. A re-measurement is a new issue of the rules. */
const LAYERS_HZ_NOTES = Object.freeze({
  w1: Object.freeze({ measured: '2026-12-24', up: 51, lag: 50 }),
});
function layersHzNote(h, NOTES = LAYERS_HZ_NOTES) {
  const n = NOTES[h];
  if (!n) return null;
  return { short: 'No edge shown at 1 week: over ten years its tiers were a coin flip against the S&P 500.',
    long: 'No edge shown at 1 week: over ten years of history, on the index\'s members as they stood on each date, Likely up beat the S&P 500 over the next week '
      + n.up + '% of the time and Likely to lag trailed it ' + n.lag + '%, a coin flip. The 1-week score ranks the stocks; it has not shown that it predicts them.',
    up: n.up, lag: n.lag, measured: n.measured };
}
/* The layer weights of a horizon in percent. Until the options feed serves (`haveOptions`), its share is spread over
   stock, sector and macro in proportion, so the three still sum to 100 and no layer is quietly over-weighted. */

/* The weather light (ruling N): which of the three states the scored day is in, read off the two readings letter D
   already has — the VIX close (`outer.vix`) and the share of S&P 500 stocks above their 50-day (`breadth`) — with that
   state's measured record. Fear is decided by either reading alone; ordinary and greed need both, so a day missing one
   of them (and not in fear on the other) has no state: `state` null, `why` the reading that is missing. */
function layersWeatherLight(result, R = LAYERS_RULES, REC = LAYERS_LIGHT_RECORD) {
  const L = R.light, vix = result && result.outer ? result.outer.vix : NaN, breadth = result ? result.breadth : NaN;
  const hasV = Number.isFinite(vix), hasB = Number.isFinite(breadth);
  const fearV = hasV && vix >= L.fearVix, fearB = hasB && breadth < L.fearBreadth;
  const state = fearV || fearB ? 'fear' : !(hasV && hasB) ? null : breadth >= L.greedBreadth ? 'greed' : 'ordinary';
  const why = state === 'fear' ? (fearV && fearB ? 'both' : fearV ? 'vix' : 'breadth') : state ? null : !hasV && !hasB ? 'no VIX close and no breadth' : !hasV ? 'no VIX close' : 'no breadth';
  return { state, why, vix: hasV ? vix : null, breadth: hasB ? breadth : null, word: state ? LAYERS_LIGHT_WORDS[state][0] : null,
    size: state ? LAYERS_LIGHT_WORDS[state][1] : null, record: state ? REC[state] : null, all: REC.all, measured: REC.measured, from: REC.from, to: REC.to };
}
/* The account limits in words (owner ruling S, 2026-12-25): one entry for each strategy and one for the whole
   account, each { k, head, short (the head's line), rule and exit (the note's sentences) }, and `index.size`, the
   share of the account the index stands at under today's weather (`light`, layersWeatherLight's answer; null in
   greed, where nothing new is added, and when the weather could not be read). Every number is read off
   R.limits and R.optionsPlan, so a re-ruling is an edit to those tables. Pure; it sizes and places nothing. */
function layersLimits(light, R = LAYERS_RULES, REC = LAYERS_LIMITS_RECORD) {
  const M = R.limits, P = R.optionsPlan, S = M.stocks, state = light ? light.state : null;
  const pc = v => (Math.round(v * 10) / 10) + '%', times = v => Math.round(v * 100) + '%';
  const part = P.target.part === 0.25 ? 'a quarter' : P.target.part === 0.5 ? 'half' : times(P.target.part);
  const funds = P.funds.map(f => f[0]).join(' and '), half = M.index * M.indexHalf;
  const size = state === 'fear' ? M.index : state === 'ordinary' ? half : null;
  const today = state === 'fear' ? 'today the full ' + pc(M.index) + ', bought in parts over several days'
    : state === 'ordinary' ? 'today ' + pc(half) + ', half of it'
    : state === 'greed' ? 'today add nothing new' : 'today\'s size not read: no weather';
  const index = { k: 'index', head: 'Index', size, today,
    short: 'up to ' + pc(M.index) + ' · ' + today + ' · stop ' + pc(M.indexStop) + ' under each part',
    rule: 'Up to ' + pc(M.index) + ' of the account in the S&P 500 fund, sized by the weather light: all of it in fear weather, bought in parts over several days; ' + pc(half)
      + ' on an ordinary day; nothing new in greed. What fear bought goes back to ' + pc(half) + ' ' + M.indexKeep + ' sessions after the last fear day.',
    exit: 'Each part carries a stop ' + pc(M.indexStop) + ' under its own price, placed with the order and never lowered. After a stop, no new part until the S&P 500 closes above its ' + M.indexBack + '-day average.' };
  const options = { k: 'options', head: 'Options',
    short: pc(M.call) + ' a call on ' + funds + ' · out at the option down ' + times(P.optLine) + ' or the stock down ' + times(P.fall) + ', by the ' + P.clock + 'st session',
    rule: pc(M.call) + ' of the account for one call, one each on ' + funds + '. A call is bought with account money only when one contract costs no more than that; otherwise it stays a paper trade. After a call is sold at its line, no new call on that fund for '
      + P.wait + ' sessions. No new call in greed weather. A call on a single stock is a paper trade only.',
    exit: 'Sell at whichever comes first: the option down ' + times(P.optLine) + ' or the stock down ' + times(P.fall) + ', and by the ' + P.clock + 'st session. At the option up ' + times(P.target.opt) + ' or the stock up ' + times(P.target.stock)
      + ', sell ' + part + ', then more or hold by your own call.' + (P.target.rest ? ' Once a part is sold, the rest is sold if the option falls back to the price paid.' : '') };
  const stocks = { k: 'stocks', head: 'Single stocks',
    short: S.n + ' positions of ' + pc(S.each) + ' · stop ' + pc(S.stop) + ' under the price, out after ' + S.clock + ' sessions',
    rule: 'At most ' + S.n + ' positions of ' + pc(S.each) + ' of the account each, one buy from Likely up at 1 month, never added to.',
    exit: 'A stop ' + pc(S.stop) + ' under the purchase price, placed with the order and never lowered; a stock that opens under its stop is sold at the open. Sold after ' + S.clock + ' sessions whatever it did.' };
  const account = { k: 'account', head: 'Whole account',
    short: 'never more than ' + pc(M.cap) + ' invested',
    rule: 'Never more than ' + pc(M.cap) + ' of the account invested across the three, and nothing borrowed. A new position that would pass it waits.',
    exit: null };
  return { drop: M.drop, state, index, options, stocks, account, all: [index, options, stocks, account], record: REC };
}
/* ── the gauges (owner ruling U, 2026-12-26 and 2026-12-27; rules v31; the rules file's section 4, "The gauges") ─────
   Thirteen market readings, each turned into a NEEDLE on one scale: 0 straight up is neutral, +100 is all the way to
   B (buy), −100 all the way to S (short). `scale` is a reading's own fixed table, [raw value, needle] pairs oldest
   rule first by raw value; between two pairs the needle moves in a straight line and past the ends it stops. The big
   needle is a weighted sum: the BUY side is the `buy` readings, each counted only while it leans buy (a needle above
   0) and weighted by its share; the SHORT side is the `short` reading, counted only while it leans short; the big
   needle is buy side minus short side. Every other reading is drawn and weighs 0. `zones` are the seven shades' edges
   and `words` their names, deep red first.
   RULED by the owner: the panel, the scale's direction and colours, a small gauge for every indicator and one big
   weighted gauge. PROPOSED by code.TRADE and NOT ruled, each his to change by an edit to this table: the weights,
   every `scale`, the zone edges and the zone words. A reading, never an order: nothing here sizes or places a trade. */
const lyGgSym = half => Object.freeze([...half, [0, 0], ...half.slice().reverse().map(([x, n]) => [-x, -n])]);
const LAYERS_GAUGES = Object.freeze({
  status: 'proposed',
  zones: Object.freeze([-100, -73, -47, -20, 20, 47, 73, 100]),
  words: Object.freeze(['Short', 'Lean short', 'Caution', 'Neutral', 'Lean buy', 'Buy', 'Strong buy']),
  buy: Object.freeze({ vix: 50, breadth: 25, fearGreed: 25 }),   /* shares of the buy side, in percent */
  short: Object.freeze({ cross: 70, cyclicals: 30 }),             /* shares of the short side: the trend, and money leaving cyclicals (v39) */
  need: Object.freeze(['cross']),                                /* without these there is no big needle: the record never read the short side on money flow alone */
  sessions: 21,                                                  /* "one month" in the readings below */
  year: 252,                                                     /* the 12-month return's sessions */
  /* The event alarm (owner 2026-12-27: "even though the fear will lead you to buy a stock, the fear is actually real,
     and the potential for the stock to go down further is real"): the VIX over its 3-month version, read on the scale
     below (it only runs from calm, straight up, to alarm, far left: it never leans buy). Past `watch` it says Watch,
     past `alarm` Alarm, and while it says Alarm the big needle is HELD at `hold` (the top of Lean buy) however much
     fear adds. PROPOSED by code.TRADE, not ruled: the reading, every number here and the hold itself. */
  events: Object.freeze({ scale: Object.freeze([[0.9, 0], [0.95, -20], [1, -47], [1.1, -73], [1.2, -100]].map(Object.freeze)), watch: 0.95, alarm: 1, hold: 47,
    words: Object.freeze(['Calm', 'Watch', 'Alarm']),
    why: Object.freeze(['Calm: the market prices no trouble ahead.', 'Near-term fear is nearing the 3-month level.', 'Trouble is priced in now: fear may be real.']) }),
  fgStaleDays: 7,                                                /* a Fear & Greed reading older than this, in calendar days before the scored close, is left out (the Strategies Chart's own test for STALE) */
  groups: Object.freeze([['Mood', 4], ['Momentum', 3], ['Sentiment', 2]]),   /* the list below, in order */
  list: Object.freeze([
    { k: 'vix', name: 'VIX', unit: 'VIX index', why: Object.freeze({ short: 'Fear is low: the market is complacent.', flat: 'Fear is ordinary.', buy: 'Fear is high: sellers may be nearly done.' }), scale: Object.freeze([[10, -100], [12, -73], [14, -47], [16, -20], [18, 0], [20, 20], [25, 47], [30, 73], [40, 100]]) },
    { k: 'breadth', name: 'Breadth', unit: 'S&P stocks above 50-day', why: Object.freeze({ short: 'Most stocks hold their 50-day: stretched.', flat: 'About half of stocks hold their 50-day.', buy: 'Few stocks hold their 50-day: washed out.' }), scale: Object.freeze([[5, 100], [15, 73], [25, 47], [45, 20], [55, 0], [65, -20], [75, -47], [85, -73], [95, -100]]) },
    { k: 'fearGreed', name: 'Fear & Greed', unit: 'CNN index, 0 to 100', why: Object.freeze({ short: 'The crowd is greedy: often a poor time to buy.', flat: 'The crowd is neither fearful nor greedy.', buy: 'The crowd is fearful: often a good time to buy.' }), scale: Object.freeze([[5, 100], [15, 73], [25, 47], [45, 20], [50, 0], [60, -20], [75, -47], [85, -73], [95, -100]]) },
    { k: 'stoch', name: 'Stochastic', unit: 'SPY, 13-week %K', why: Object.freeze({ short: 'SPY is overbought on its weekly chart.', flat: 'SPY is mid-range on its weekly chart.', buy: 'SPY is oversold on its weekly chart.' }), scale: Object.freeze([[0, 100], [10, 73], [20, 47], [30, 20], [50, 0], [70, -20], [80, -47], [90, -73], [100, -100]]) },
    { k: 'spx200', name: 'S&P vs 200-day', unit: 'SPY vs its 200-day', why: Object.freeze({ short: 'The S&P is below its 200-day: downtrend.', flat: 'The S&P is close to its 200-day average.', buy: 'The S&P is above its 200-day: uptrend.' }), scale: Object.freeze([[-15, -100], [-9, -73], [-5, -47], [-2, -20], [0, 0], [3, 20], [7, 47], [11, 73], [15, 100]]) },
    { k: 'cross', name: '50-day vs 200-day', unit: 'SPY, the two averages', why: Object.freeze({ short: 'The 50-day is below the 200-day: downtrend.', flat: 'The two averages are close together.', buy: 'The 50-day is above the 200-day: uptrend.' }), scale: Object.freeze([[-8, -100], [-4, -73], [-2, -47], [-1, -20], [0, 0], [2, 20], [4, 47], [7, 73], [10, 100]]) },
    { k: 'year', name: '12-month return', unit: 'SPY over 12 months', why: Object.freeze({ short: 'Down over 12 months: weakness tends to last.', flat: 'An ordinary 12 months: no lean.', buy: 'Up over 12 months: strength tends to last.' }), scale: Object.freeze([[-30, -100], [-18, -73], [-10, -47], [-3, -20], [0, 0], [10, 20], [20, 47], [30, 73], [40, 100]]) },
    { k: 'junk', name: 'Junk bonds', unit: 'HYG vs IEF, 1 month', why: Object.freeze({ short: 'Credit is complacent: junk bonds beat Treasuries.', flat: 'Junk bonds and Treasuries moved together.', buy: 'Credit is fearful: junk bonds lag Treasuries.' }), scale: lyGgSym([[-6, 100], [-4, 73], [-2.5, 47], [-1, 20]]) },
    { k: 'cyclicals', name: 'Cyclicals', unit: 'XLY vs XLP money flow', why: Object.freeze({ short: 'Money is leaving cyclicals for staples.', flat: 'Money flow is even between the two.', buy: 'Money is moving into cyclicals over staples.' }), scale: lyGgSym([[-40, -100], [-30, -73], [-20, -47], [-10, -20]]) },
  ].map(Object.freeze)),
});
/* What the S&P 500 (SPY, bought at the next open, held 21 sessions) did on the days the big needle stood in each
   shade: code.TRADE's measurement of 2026-12-28 on SPY's daily bars from `from` to `to` (8,314 days with an outcome;
   breadth from 2018, Fear & Greed from 2011 and Cyclicals' money flow from 1999, each side read on what existed, as
   layersGauges does), the needle summed and rounded exactly as layersGauges does it and the shade read by
   layersGaugeZone. Deep red first, as LAYERS_GAUGES.words. days / spells (runs of the shade more than 21 sessions
   apart: the honest count); up = % of the days followed by a higher index, avg = the average move in %; `trade` =
   [winners %, average %, stopped %] of a BUY with a 7% stop on the green and neutral shades and of a SHORT with a 5%
   stop on the red ones (the owner's own limits); `since` = the same up and avg on 2010 to 2026 alone, with
   `sinceTrade` the short's [winners %, average %] there on the red shades. `all` is every day. A re-measurement
   replaces this table whole, with its date; no rule reads it and nothing here scores.
   Before v39 (the 50-day vs 200-day alone on the short side) Lean short held 310 days of which the S&P 500 rose on
   77% since 2010: a red shade that was no warning. With Cyclicals at 30% it holds 127 days, worse than any day in
   both halves (rose 16% before 2010, 49% since); the deepest red is now all but out of reach (2 days, August 2022). */
const LAYERS_GAUGES_RECORD = Object.freeze({
  measured: '2026-12-28', from: '1993-01-29', to: '2026-12-24',
  all: Object.freeze({ days: 8314, up: 65, avg: 0.9 }),
  zones: Object.freeze([
    { days: 2, spells: 1, up: 0, avg: -7.9, trade: [100, 7.9, 0], since: [0, -7.9], sinceTrade: [100, 7.9] },
    { days: 127, spells: 9, up: 35, avg: -2.0, trade: [60, 1.5, 12], since: [49, -1.1], sinceTrade: [44, 0.5] },
    { days: 517, spells: 37, up: 54, avg: -0.3, trade: [46, 0.3, 22], since: [69, 1.8], sinceTrade: [30, -1.6] },
    { days: 5615, spells: 31, up: 66, avg: 0.8, trade: [65, 0.7, 10], since: [68, 0.8], sinceTrade: null },
    { days: 1579, spells: 65, up: 67, avg: 1.4, trade: [64, 1.0, 20], since: [72, 1.7], sinceTrade: null },
    { days: 341, spells: 42, up: 74, avg: 3.3, trade: [74, 3.0, 11], since: [76, 3.4], sinceTrade: null },
    { days: 133, spells: 13, up: 71, avg: 3.6, trade: [55, 0.9, 34], since: [69, 4.2], sinceTrade: null },
  ].map(Object.freeze)),
  /* Each gauge ON ITS OWN (measured 2026-12-27, the same days and the same next-open, 21-session outcome): the S&P 500
     with the gauge's printed needle past +20 (its buy side) and past −20 (its short side), against any day the gauge
     had a reading. Three spans each: the whole record, before 2010, 2010 on (null where the reading did not exist yet).
     any = [rose %, average %]; a side = [days, spells, rose %, average %]. Cyclicals as the owner reads it. */
  each: Object.freeze({
    vix: { from: '1993-01-29', any: [[65, 0.9], [62, 0.7], [68, 1.1]], buy: [[3149, 46, 64, 1.2], [1946, 12, 59, 0.6], [1203, 35, 71, 2.2]], short: [[3355, 23, 67, 0.7], [1539, 4, 68, 0.9], [1816, 19, 66, 0.6]] },
    breadth: { from: '2017-12-27', any: [[67, 1.1], null, [67, 1.1]], buy: [[574, 23, 69, 2.2], null, [574, 23, 69, 2.2]], short: [[894, 20, 65, 0.6], null, [894, 20, 65, 0.6]] },
    fearGreed: { from: '2011-01-03', any: [[68, 1.1], null, [68, 1.1]], buy: [[1666, 38, 69, 1.5], null, [1666, 38, 69, 1.5]], short: [[1316, 40, 68, 1.0], null, [1316, 40, 68, 1.0]] },
    stoch: { from: '1993-06-30', any: [[65, 0.9], [62, 0.7], [68, 1.1]], buy: [[933, 32, 64, 1.4], [617, 17, 58, 0.0], [316, 15, 77, 4.2]], short: [[5143, 40, 66, 0.9], [2246, 24, 65, 0.9], [2897, 17, 67, 0.8]] },
    spx200: { from: '1993-11-11', any: [[65, 0.9], [62, 0.7], [68, 1.1]], buy: [[5452, 22, 68, 1.0], [2314, 12, 67, 1.1], [3138, 11, 69, 0.9]], short: [[1386, 23, 58, 0.7], [930, 11, 51, -0.6], [456, 12, 74, 3.4]] },
    cross: { from: '1993-11-11', any: [[65, 0.9], [62, 0.7], [68, 1.1]], buy: [[5673, 20, 67, 1.0], [2376, 12, 65, 1.1], [3297, 9, 68, 0.9]], short: [[1611, 13, 57, 0.4], [1008, 5, 49, -0.7], [603, 8, 71, 2.1]] },
    year: { from: '1994-01-27', any: [[65, 0.9], [62, 0.7], [68, 1.1]], buy: [[5107, 22, 67, 1.0], [2113, 10, 66, 1.1], [2994, 13, 68, 0.8]], short: [[1314, 7, 56, 0.3], [1013, 2, 52, -0.4], [301, 5, 69, 2.8]] },
    junk: { from: '2007-05-10', any: [[66, 0.9], [53, -0.5], [68, 1.1]], buy: [[1277, 66, 62, 0.7], [298, 7, 47, -1.3], [979, 59, 67, 1.3]], short: [[1858, 59, 67, 0.9], [267, 8, 59, 0.6], [1591, 52, 68, 1.0]] },
    cyclicals: { from: '1999-01-22', any: [[64, 0.8], [58, 0.2], [68, 1.1]], buy: [[2136, 87, 65, 0.8], [943, 35, 58, 0.0], [1193, 53, 71, 1.3]], short: [[1440, 95, 55, 0.0], [729, 38, 53, -0.2], [711, 57, 57, 0.1]] },
  }),
  /* The event alarm (measured 2026-12-27 on the days the 3-month VIX exists, `from` to the record's end; the same
     next-open, 21-session outcome; the two buy-day rows re-measured 2026-12-28 for the v39 needle): every day with
     the alarm on (VIX above its 3-month version) and off, then the days the big needle's sum stood past +47 (Buy and
     Strong buy) with it on and off. days, spells, up = rose %,
     avg %, fell7 / fell10 = % of the days on which the S&P 500 stood 7% / 10% or more under the entry at some low
     inside the 21 sessions, worst = the deepest such low in %. The alarm marks deeper falls, not a lower average. */
  events: Object.freeze({ measured: '2026-12-27', from: '2006-07-17',
    on: { days: 560, spells: 51, up: 67, avg: 1.7, fell7: 27, fell10: 19, worst: -33.3 }, off: { days: 4562, up: 67, avg: 0.9, fell7: 12, fell10: 6, worst: -34.2 },
    buyOn: { days: 166, spells: 25, up: 73, avg: 3.7, fell7: 20, fell10: 13, worst: -29.8 }, buyOff: { days: 113, spells: 15, up: 85, avg: 4.3, fell7: 10, fell10: 2, worst: -10.1 } }),
  /* the honest sentence under each shade's numbers, deep red first */
  notes: Object.freeze([
    'Reached on only 2 days in 33 years (August 2022): far too few to judge. Read it as Lean short.',
    'The S&P 500 rose on about a third of these days, less often than on any day in both halves of the record. A short with a 5% stop paid before 2010 (80%) and about broke even since (44%). A firm "do not buy now", resting on nine spells (2001, 2008, 2016, 2019, 2022, 2025); not a tested short.',
    'The S&P 500 rose less often here before 2010 (40%) and as often as on any day since (69%); a short has lost since 2010. A caution, not a short.',
    'No lean either way: the S&P 500 rose about as often as on any day.',
    'A light lean: a little better than any day, mostly since 2010.',
    'Held in both halves of the record. Fear deepens before it turns: buy in parts over several days.',
    'Rose further than on any day in both halves, but a 7% stop was hit on a third of these days. Fear deepens before it turns: buy in parts over several days.',
  ]),
});
/* A reading on its scale: the needle, −100 to +100, unrounded; null when the reading is missing. */
function layersGaugeNeedle(scale, raw) {
  if (!Number.isFinite(raw)) return null;
  if (raw <= scale[0][0]) return scale[0][1];
  for (let i = 1; i < scale.length; i++) {
    const [x0, n0] = scale[i - 1], [x1, n1] = scale[i];
    if (raw <= x1) return n0 + (raw - x0) / (x1 - x0) * (n1 - n0);
  }
  return scale[scale.length - 1][1];
}
/* The shade a needle stands in, 0 (deep red) to 6 (deep green): a shade starts PAST its inner edge, so the middle
   one holds both of its edges (−20 and +20 are neutral) and +47 is still the light green. */
function layersGaugeZone(v, G = LAYERS_GAUGES) {
  const z = G.zones;
  return v > z[6] ? 6 : v > z[5] ? 5 : v > z[4] ? 4 : v >= z[3] ? 3 : v >= z[2] ? 2 : v >= z[1] ? 1 : 0;
}
/* The nine raw readings off the daily feed's input (the Strategies Chart's own; nothing new is fetched) and the
   scored day's breadth. The S&P 500 is SPY on its ADJUSTED close, as in the measurement, and so are the two bond
   funds. Cyclicals is the money flow of XLY minus that of XLP (lyMoneyFlow) on the day's own high, low, close and
   volume. NaN where the feed lacks the series or the history. A Fear & Greed reading that `layersGaugeStale` names is
   NaN too: an old reading is not today's, and it carries a quarter of the buy side. */
/* The readings too old to stand under the scored close's date: { k: the reading's own date }. Only Fear & Greed can
   be: its history is a community file that can stop while the daily feed goes on (ruling H), and every other reading
   is cut from series that end on the scored close. A reading with no date, or a feed with no close date, is not
   called stale: nothing here is guessed. */
function layersGaugeStale(input, G = LAYERS_GAUGES) {
  const fg = (input && input.fearGreed) || [], at = fg.length ? fg[fg.length - 1].d : null;
  const days = (Date.parse(input && input.asOf) - Date.parse(at)) / 86400000;
  return days > G.fgStaleDays ? { fearGreed: at } : {};
}
/* A fund's money flow over its last `n` sessions, in points from −100 to +100 (Chaikin's money flow): each session's
   close within its own range (+1 at the high, −1 at the low, 0 in the middle or with no range) times that session's
   volume, summed, over the volume summed. Price WITH volume (the owner, 2026-12-27: "Money flows equals pricing and
   volume"): a close near the high on heavy volume counts for more than one on a quiet day. It reads the trading in the
   fund, not the net dollars put into it (the feed has no shares outstanding). NaN without `n` whole bars. */
function lyMoneyFlow(s, n) {
  if (!s || ![s.h, s.l, s.c, s.v].every(Array.isArray) || s.c.length < n) return NaN;
  let flow = 0, vol = 0;
  for (let i = s.c.length - n; i < s.c.length; i++) {
    const h = lyNum(s.h[i]), l = lyNum(s.l[i]), c = lyNum(s.c[i]), v = lyNum(s.v[i]);
    if (![h, l, c, v].every(Number.isFinite)) return NaN;
    flow += h > l ? ((c - l) - (h - c)) / (h - l) * v : 0;
    vol += v;
  }
  return vol > 0 ? flow / vol * 100 : NaN;
}
/* Points to one decimal with their sign, read on the figure as printed: a hair under zero is 0.0, never −0.0. */
function lyFlowPts(v) {
  if (!Number.isFinite(v)) return '—';
  const p = Math.round(v * 10) / 10;
  return (p > 0 ? '+' : p < 0 ? '−' : '') + Math.abs(p).toFixed(1);
}
function layersGaugeReadings(input, breadth, G = LAYERS_GAUGES) {
  const m = (input && input.market) || {}, f = (input && input.funds) || {}, n = G.sessions;
  const cl = s => (s && s.c) || null, adj = s => (s && (s.a || s.c)) || null;
  const last = a => lyBack(a, 0), sma = (a, len) => lySmaAt(a, len, a ? a.length - 1 : -1);
  const rel = (a, b) => lyPct(last(a) / last(b), lyBack(a, n) / lyBack(b, n));
  const spy = adj(m.spy), fg = (input && input.fearGreed) || [];
  const hasBars = m.spy && [m.spy.h, m.spy.l, m.spy.c].every(Array.isArray);
  const wk = hasBars ? stochSeries(m.spy, WSTOCH).k : [];
  return {
    vix: last(cl(m.vix)),
    breadth: lyNum(breadth),
    fearGreed: lyNum(fg.length && !layersGaugeStale(input, G).fearGreed ? fg[fg.length - 1].v : NaN),
    stoch: wk.length ? lyNum(wk[wk.length - 1]) : NaN,
    spx200: lyPct(last(spy), sma(spy, 200)),
    cross: lyPct(sma(spy, 50), sma(spy, 200)),
    year: lyPct(last(spy), lyBack(spy, G.year)),
    junk: rel(adj(m.hyg), adj(m.ief)),
    cyclicals: lyMoneyFlow(f.XLY, n) - lyMoneyFlow(f.XLP, n),
  };
}
/* Where each number comes from, as the detail list names it: [the number, its source] in the order a reader meets
   them (the owner, 2026-12-27: "which sources did you use to obtain which numbers"). */
const LY_GG_OURS = 'Worked out by this dashboard from those prices';
/* What a large dial says on its own face (rules v40; the owner, 2026-12-28, with a picture of the large Fear & Greed
   dial and its bare 95, 85, 75 ... 5: "Put some more info on the gauge itself. Tell me what these numbers mean." and,
   offered "Extreme greed" and "Extreme fear" at the ends: "You could just use one word, say greed on one side, and
   then say fear on the other side. And then the highest number, just say max next to that number.").
   `short` and `buy` are the ONE word for each side, written round the top of the dial over that half; `max` puts the
   word "max" beside the HIGHEST number on the dial and "min" beside the LOWEST (the owner: "the fear factor goes
   down, opposite of greed. So therefore you have to put a min."), each where that number is an end of the scale (the
   needle stops there: Fear & Greed's dial runs 95 to 5 though CNN's index runs 100 to 0); `note` is one sentence under the dial saying what the
   numbers ARE. The big gauge prints points and has no end number; the news dial's positions are words already. No
   track record in any of it. The words other than Greed and Fear, and the sentences, are PROPOSED, not ruled. */
const LAYERS_GAUGE_SAY = Object.freeze({
  vix: { short: 'Calm', buy: 'Fear', max: true, note: 'The numbers are levels of the VIX index: the higher it is, the more fear in the market.' },
  breadth: { short: 'Strong', buy: 'Weak', max: true, note: 'The numbers are the percent of S&P 500 stocks standing above their own 50-day average.' },
  fearGreed: { short: 'Greed', buy: 'Fear', max: true, note: 'The numbers are CNN\'s Fear & Greed index: 0 is extreme fear, 50 is neutral, 100 is extreme greed.' },
  stoch: { short: 'Overbought', buy: 'Oversold', max: true, note: 'The numbers are where SPY stands in its range of the last 13 weeks: 0 is the bottom, 100 is the top.' },
  spx200: { short: 'Below', buy: 'Above', max: true, note: 'The numbers are how far SPY stands above (+) or below (−) its 200-day average, in percent.' },
  cross: { short: 'Below', buy: 'Above', max: true, note: 'The numbers are how far SPY\'s 50-day average stands above (+) or below (−) its 200-day average, in percent.' },
  year: { short: 'Loss', buy: 'Gain', max: true, note: 'The numbers are SPY\'s return over the last 12 months, in percent.' },
  junk: { short: 'Leading', buy: 'Lagging', max: true, note: 'The numbers are the junk-bond fund\'s (HYG) return over a month minus the Treasury fund\'s (IEF), in points.' },
  cyclicals: { short: 'Outflow', buy: 'Inflow', max: true, note: 'The numbers are XLY\'s money flow minus XLP\'s over the last month, in points: minus means money favours staples.' },
  events: { short: 'Alarm', buy: null, max: true, note: 'The numbers are the VIX divided by its 3-month version: above 1.00, trouble is priced in right now.' },
  news: { short: null, buy: null, max: false, note: 'The dial has three positions, named on its face. The number in the window is how many events are listed.' },
  big: { short: 'Short', buy: 'Buy', max: false, note: 'The numbers are points, from 0 in the middle to 100 at either end. They are not a percent chance.' },
});
const LAYERS_GAUGE_SAY_MAX = 'Max marks the highest number on the dial: the needle stops there.';
const LAYERS_GAUGE_SAY_ENDS = 'Max marks the highest number on the dial and min the lowest: the needle stops at each.';
/* A dial's words ([needle, word]: each over the middle of its half); the needle positions of its highest number
   (`max`) and its lowest (`min`) where that number is an end of the scale (−100 or +100; null for none: the event
   alarm's lowest number stands in the middle, so it says max only); and its note. */
function layersGaugeSay(k) {
  const S = LAYERS_GAUGE_SAY[k], G = LAYERS_GAUGES;
  if (!S) return { words: [], max: null, min: null, note: null };
  const sc = S.max ? (k === 'events' ? G.events.scale : G.list.find(g => g.k === k).scale) : null;
  const end = p => (Math.abs(p[1]) === 100 ? p[1] : null);
  const max = sc ? end(sc.reduce((a, p) => (p[0] > a[0] ? p : a))) : null, min = sc ? end(sc.reduce((a, p) => (p[0] < a[0] ? p : a))) : null;
  return { words: [[-50, S.short], [50, S.buy]].filter(w => w[1]), max, min, note: S.note + (max != null && min != null ? ' ' + LAYERS_GAUGE_SAY_ENDS : max != null ? ' ' + LAYERS_GAUGE_SAY_MAX : '') };
}
const LAYERS_GAUGE_SRC = Object.freeze({
  vix: [['The VIX close', 'Yahoo Finance, ^VIX, daily close (the index itself is published by Cboe)']],
  breadth: [['Each S&P 500 stock\'s daily closes', 'Yahoo Finance'], ['The share standing above their 50-day average', 'Counted by this dashboard over the S&P 500\'s members']],
  fearGreed: [['The index', 'CNN Fear & Greed index, from the public history file github.com/whit3rabbit/fear-greed-data']],
  stoch: [['SPY daily high, low and close', 'Yahoo Finance'], ['The 13-week %K', LY_GG_OURS]],
  spx200: [['SPY daily close, adjusted for payouts', 'Yahoo Finance'], ['The 200-day average and the gap to it', LY_GG_OURS]],
  cross: [['SPY daily close, adjusted for payouts', 'Yahoo Finance'], ['The two averages and the gap between them', LY_GG_OURS]],
  year: [['SPY daily close, adjusted for payouts', 'Yahoo Finance'], ['The 12-month change', LY_GG_OURS]],
  junk: [['HYG and IEF daily closes, adjusted for payouts', 'Yahoo Finance'], ['The month\'s gap between the two', LY_GG_OURS]],
  cyclicals: [['XLY and XLP daily high, low, close and volume', 'Yahoo Finance'], ['Each fund\'s money flow and the gap between them', 'Worked out by this dashboard from those prices and volumes']],
  events: [['The VIX close', 'Yahoo Finance, ^VIX, daily close (the index itself is published by Cboe)'], ['The 3-month VIX close', 'Yahoo Finance, ^VIX3M, daily close (published by Cboe)'], ['The VIX over its 3-month version', 'Worked out by this dashboard from those two closes']],
});
/* Each gauge in plain words, for its detail (the owner, 2026-12-27: "I just need an explanation of what it is, what's
   the science behind it, and what the numbers mean"): `what` it is, the `idea` behind reading it, and how to `read`
   its number. `big` is the big needle's. Explanation only, no measured record: he asked for the history out. */
const LAYERS_GAUGE_ABOUT = Object.freeze({
  big: { what: 'One needle that sums up the small gauges: how strongly conditions lean toward buying or toward shorting US stocks (the S&P 500) over the coming month.',
    idea: 'Three ideas are combined. Stocks have tended to be a better buy while investors are afraid, so fear pushes the needle toward buy. A market whose trend has turned down tends to stay weak, so a falling trend pushes it toward short. So does money leaving cyclical stocks for staples: investors are turning defensive.',
    read: 'The needle runs from −100 (full short) through 0 (neutral) to +100 (full buy). These are points, not a percent chance. Between −20 and +20 it leans neither way.' },
  events: { what: 'An alarm for events the market is bracing for right now. It compares the VIX (the swings option prices expect over the next 30 days) with the 3-month VIX (the same over the next 3 months).',
    idea: 'Normally the far future is priced as more uncertain than the next month, so the VIX sits below its 3-month version. When traders fear something close at hand (a war, a default, a crash under way) they pay up for near-term protection and the VIX jumps above it. Fear on such days is often justified.',
    read: 'It is the VIX divided by the 3-month VIX. Under 0.95 is calm, 0.95 to 1.00 is a watch, and above 1.00 the alarm is on. It reacts once traders price an event: it cannot see one the market has not noticed.' },
  vix: { what: 'The VIX is the market\'s "fear index": the size of the swings in the S&P 500 that option prices are bracing for over the next 30 days, as a yearly percent.',
    idea: 'When investors are scared they pay more for protection and the VIX jumps. Panics have tended to be better moments to buy than calm markets, so this gauge is read against the crowd: high fear leans buy, a very calm market leans short.',
    read: 'About 18 is ordinary. Under 14 is very calm, 25 and up is fear, 40 and up is panic.' },
  breadth: { what: 'The share of the S&P 500\'s stocks that trade above their own average price of the last 50 trading days.',
    idea: 'It shows how many stocks take part in a move. When very few stand above their average, the selling has been broad and is often close to spent, so a low figure leans buy. When nearly all stand above it, the market is stretched.',
    read: 'Around 50% is an even split. Under 25% is a washout, over 75% is stretched.' },
  fearGreed: { what: 'CNN\'s Fear & Greed index: one number from 0 to 100 that blends seven market measures (momentum, new highs against new lows, breadth, put and call options, junk bond demand, volatility and safe-haven demand).',
    idea: 'It measures the crowd\'s mood. Extreme fear has tended to come near lows and extreme greed near highs, so it is read against the crowd: fear leans buy, greed leans short.',
    read: '0 to 24 is extreme fear, 25 to 44 fear, 45 to 55 neutral, 56 to 75 greed, above 75 extreme greed.' },
  stoch: { what: 'A stochastic oscillator on SPY (the S&P 500 fund) over 13 weeks: where the price stands between its lowest and highest of the last 92 trading days, smoothed over 15 days.',
    idea: 'Prices swing between stretches of buying and selling. Near the bottom of its 13-week range the market is "oversold" and a bounce is more likely; near the top it is "overbought".',
    read: '0 is the bottom of the 13-week range and 100 the top. Under 20 is oversold, over 80 is overbought.' },
  spx200: { what: 'How far SPY (the S&P 500 fund) stands above or below its average price of the last 200 trading days, in percent.',
    idea: 'The 200-day average is the most widely watched line between an uptrend and a downtrend. Above it the long-term trend is up and dips tend to be bought; below it the trend is down.',
    read: '0% is a price right on its average. A plus is above it, a minus below.' },
  cross: { what: 'SPY\'s average price of the last 50 trading days compared with its average of the last 200, in percent.',
    idea: 'When the faster average falls under the slower one (a "death cross") a downtrend has taken hold; when it rises above (a "golden cross") an uptrend has. It turns later than the price does, and gives fewer false alarms.',
    read: 'A plus means the 50-day average is above the 200-day (uptrend), a minus means below it (downtrend).' },
  year: { what: 'How much SPY (the S&P 500 fund) gained or lost over the last 12 months, payouts included.',
    idea: 'Momentum: a market that rose over the past year has tended to keep rising, and one that fell to keep falling.',
    read: 'A plus is a gain over the year, a minus a loss. The S&P 500\'s long-run average is about +10% a year.' },
  junk: { what: 'How junk bonds (the HYG fund: loans to the weakest companies) did against safe 7 to 10 year Treasuries (the IEF fund) over the last month.',
    idea: 'Lenders to weak companies are quick to sense trouble. When junk bonds lag Treasuries, lenders are afraid; when they beat them, lenders are relaxed. Like the Mood gauges it is read against the crowd: credit fear leans buy.',
    read: 'A plus means junk bonds beat Treasuries over the month, a minus means they lagged.' },
  cyclicals: { what: 'Money flow into cyclical stocks (the XLY fund: retailers, cars, travel) compared with staples (the XLP fund: food and household goods) over the last month.',
    idea: 'Investors buy cyclicals when they expect good times and shelter in staples when they expect bad ones. Money flow joins price and volume: a close near the day\'s high on heavy volume counts as money coming in, near the low as money going out. Money moving in leans buy, money leaving leans short.',
    read: 'Each fund\'s money flow runs from −100 (every day closed at its low) to +100 (every day closed at its high). The reading is XLY\'s minus XLP\'s: a plus means money favours cyclicals, a minus staples. Only a minus moves the big needle.' },
});
/* The numbers ONE gauge's reading is cut from, line by line (owner 2026-12-27: "details of where all the indicators
   and the sources ... Line by line list"): each { k: what, d: its date or null, v: the figure as printed }, the last
   one the reading itself (`reading: true`), the very figure layersGaugeReadings gives. */
function layersGaugeInputs(k, input, breadth, G = LAYERS_GAUGES) {
  const m = (input && input.market) || {}, f = (input && input.funds) || {}, n = G.sessions;
  const raw = layersGaugeReadings(input, breadth, G)[k], asOf = (input && input.asOf) || null;
  const arr = (s, adj) => (s && ((adj && s.a) || s.c)) || null;
  const at = (s, back, adj) => { const a = arr(s, adj), i = a ? a.length - 1 - back : -1; return { v: lyAt(a, i), d: s && Array.isArray(s.t) && i >= 0 ? s.t[i] || null : null }; };
  const row = (what, p, text) => ({ k: what, d: p.d || null, v: text == null ? lyF2(p.v) : text });
  const avg = (s, len) => { const a = arr(s, true); return { v: lySmaAt(a, len, a ? a.length - 1 : -1), d: at(s, 0, true).d }; };
  const reading = (what, d) => ({ k: what, d: d || null, v: layersGaugeText(k, raw), reading: true });
  const pair = (A, a, B, b) => [row(A + ' close (adjusted for payouts)', at(a, 0, true)), row(A + ' one month earlier (' + n + ' trading days)', at(a, n, true)),
    row(B + ' close (adjusted for payouts)', at(b, 0, true)), row(B + ' one month earlier (' + n + ' trading days)', at(b, n, true)),
    reading('How much ' + A + ' gained on ' + B + ' over that month')];
  if (k === 'vix') return [reading('VIX close', at(m.vix, 0).d)];
  if (k === 'breadth') return [reading('S&P 500 stocks above their own 50-day average', asOf)];
  if (k === 'fearGreed') {
    const fg = (input && input.fearGreed) || [], last = fg[fg.length - 1], old = layersGaugeStale(input, G).fearGreed;
    if (!last) return [reading('CNN Fear & Greed index', null)];
    return old ? [{ k: 'CNN Fear & Greed index, its last reading', d: last.d || null, v: String(Math.round(lyNum(last.v))) },
      { k: 'More than ' + G.fgStaleDays + ' days before this close: left out', d: null, v: '—', reading: true }]
      : [reading('CNN Fear & Greed index', last.d)];
  }
  if (k === 'stoch') {
    const s = m.spy, ok = s && [s.h, s.l, s.c].every(Array.isArray) && s.c.length >= WSTOCH.k;
    if (!ok) return [reading('SPY 13-week %K', null)];
    const hi = Math.max(...s.h.slice(-WSTOCH.k)), lo = Math.min(...s.l.slice(-WSTOCH.k)), c = at(s, 0);
    return [row('SPY close', c), { k: 'SPY highest price of the last ' + WSTOCH.k + ' trading days', d: null, v: lyF2(hi) }, { k: 'SPY lowest price of the last ' + WSTOCH.k + ' trading days', d: null, v: lyF2(lo) },
      { k: 'Where the close stands in that range (0 the low, 100 the high)', d: null, v: hi === lo ? '50' : String(Math.round((c.v - lo) / (hi - lo) * 100)) },
      reading('That figure averaged over ' + WSTOCH.kSmooth + ' trading days: the 13-week %K', c.d)];
  }
  if (k === 'spx200') return [row('SPY close (adjusted for payouts)', at(m.spy, 0, true)), row('SPY average of the last 200 trading days', avg(m.spy, 200)), reading('How far the close stands above or below that average')];
  if (k === 'cross') return [row('SPY average of the last 50 trading days', avg(m.spy, 50)), row('SPY average of the last 200 trading days', avg(m.spy, 200)), reading('How far the 50-day average stands above or below the 200-day')];
  if (k === 'year') return [row('SPY close (adjusted for payouts)', at(m.spy, 0, true)), row('SPY 12 months earlier (' + G.year + ' trading days)', at(m.spy, G.year, true)), reading('The change over those 12 months')];
  if (k === 'junk') return pair('HYG', m.hyg, 'IEF', m.ief);
  if (k === 'cyclicals') {
    const traded = s => { const a = s && Array.isArray(s.v) && s.v.length >= n ? s.v.slice(-n).map(lyNum) : null, sum = a && a.every(Number.isFinite) ? a.reduce((x, y) => x + y, 0) : NaN; return Number.isFinite(sum) ? (sum / 1e6).toFixed(1) + ' million' : '—'; };
    const fund = (A, s) => [row(A + ' close', at(s, 0)), { k: A + ' shares traded over the last month (' + n + ' trading days)', d: null, v: traded(s) },
      { k: A + ' money flow over that month (−100 to +100)', d: null, v: lyFlowPts(lyMoneyFlow(s, n)) }];
    return [...fund('XLY', f.XLY), ...fund('XLP', f.XLP), reading('XLY money flow minus XLP money flow', at(f.XLY, 0).d)];
  }
  return [];
}
/* How much a gauge counts toward the big needle RIGHT NOW, in ONE wording for every tile (the owner, 2026-12-27:
   "Some say weight zero, some say 25%, some say calm. It's all confusing. You must have a uniform label for that
   particular variable", and "you should mention how much it counts towards the big needle"; then, 2026-12-28, on a
   label that named its side: "The VIX's gauge is leaning towards red, and yet it's 50% buy. Very bad design").
   So the label never names a side, and it follows the needle: a gauge that feeds the big needle says "counts N%"
   (that share of its lean is in the big needle today; N is today's share, re-based when another reading is missing)
   only while its printed needle leans the way that feeds, in that way's colour; leaning the other way, standing at 0
   or with no reading it says "counts 0% now", in grey. A gauge that never feeds says "counts 0%". The event alarm
   adds nothing: it says "counts as a cap" while it holds the big needle and "counts 0% now" otherwise.
   `why` is the same thing as a sentence, for the gauge's list. */
const layersGaugeMark = t => String(t).replace(/(\.\d*?)0+(?=%?$)/, '$1').replace(/\.(?=%?$)/, '').replace(/^[+−-](?=0%?$)/, '');
function layersGaugeCounts(t, part, G = LAYERS_GAUGES) {
  const hold = (G.events.hold > 0 ? '+' : '') + G.events.hold;
  if (t && t.cap != null) return t.cap ? { text: 'counts as a cap', tone: 'cap', why: 'It adds nothing itself. Its alarm is on, so it holds the big needle at ' + hold + '.' }
    : { text: 'counts 0% now', tone: 'zero', why: 'It adds nothing itself. Only while its alarm is on does it hold the big needle at ' + hold + '.' };
  if (!t || (t.side !== 'buy' && t.side !== 'short') || !(t.weight > 0)) return { text: 'counts 0%', tone: 'zero', why: 'Shown for you to read. It never moves the big needle.' };
  const way = t.side === 'buy' ? 'buy' : 'short', on = part != null && t.needle != null && (t.side === 'buy' ? t.needle > 0 : t.needle < 0);
  const share = part ? Math.round(part.share) : t.weight, pts = part ? (Math.round(part.adds * 100) / 100).toFixed(2) : null;
  if (on) return { text: 'counts ' + share + '%', tone: t.side, why: share + '% of its lean ' + (t.side === 'buy' ? 'goes into the big needle: +' + pts : 'comes off the big needle: −' + pts) + ' points today.' };
  return { text: 'counts 0% now', tone: 'zero', why: t.needle == null ? 'No reading today, so it is left out. It counts ' + t.weight + '% of its lean while it leans ' + way + '.'
    : 'It counts only while it leans ' + way + ' (' + share + '% of its lean). It does not lean ' + way + ' today, so it adds nothing.' };
}
/* The whole detail of one gauge, or of the big needle (k 'big'), as sections of lines for the panel's dialog:
   { k, v, d?, reading?, sum?, words? }, or { k, note: true } for a sentence that stands alone. Every figure is this
   file's own, so the list can never say something the gauge does not read. The owner, 2026-12-27: "I just need an
   explanation of what it is, what's the science behind it, and what the numbers mean, and which sources did you use
   to obtain which numbers" (and of the measured record, "I don't need any of that stuff"): four parts in plain words
   and no history. The record stays in LAYERS_GAUGES_RECORD and the rules file. "One month" is 21 trading days.
   A mark on the large dial prints a value without its idle zeros ("−10%", "18", "+2.5%"), so nine fit the face.
   `dial` is the same gauge for a LARGE drawing at the top of the list (the owner, 2026-12-27: "When I click, can you
   also show me the gauge in more detail?"): { v: the needle, kind: which side of the arc is painted, marks: [needle,
   the gauge's own value there] for every step of its scale (null on the big gauge, whose marks are points), text:
   the reading, word: where it stands, why: its phrase, counts: its one label, face: the name on the face }. */
function layersGaugeDetail(k, input, breadth, G = LAYERS_GAUGES, REC = LAYERS_GAUGES_RECORD) {
  const g = layersGauges(input, breadth, G, REC), sign = v => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v);
  const two = v => (Math.round(v * 100) / 100).toFixed(2), nameOf = key => G.list.find(d => d.k === key).name;
  const adds = v => (v >= 0.005 ? 'adds ' + two(v) : 'adds nothing');
  const A = LAYERS_GAUGE_ABOUT[k], note = text => ({ k: text, note: true });
  const OURS = { k: 'The needle and its lean', v: 'This dashboard\'s own scale, shown above' };
  if (k === 'big') {
    const sideRows = (W, parts, word) => Object.keys(W).map(key => {
      const t = g.list.find(x => x.k === key), p = parts.find(x => x.k === key);
      if (!p) return { k: t.name + ': no reading today, left out', v: '—' };
      return { k: t.name + (p.lean >= 0.005 ? ' leans ' + word + ' by ' + two(p.lean) + ' points, times its ' + Math.round(p.share) + '% share of this side' : ' does not lean ' + word + ' today (its share of this side is ' + Math.round(p.share) + '%)'), v: adds(p.adds) };
    });
    const zero = g.list.filter(t => !t.side).map(t => t.name), has = g.big != null, z = G.zones;
    const sections = [
      { h: 'What it is', rows: [note(A.what)] },
      { h: 'The idea behind it', rows: [note(A.idea)] },
      { h: 'What the numbers mean', rows: [note(A.read), has ? { k: 'The big needle today', v: sign(g.big) + ': ' + g.word, reading: true }
        : { k: 'The big needle cannot be read today' + (g.missing.length ? ': ' + g.missing.join(', ') + ' missing' : ''), v: '—' },
        ...(has && g.held ? [{ k: 'Held by the event alarm: fear alone would read ' + sign(g.sum) + ', ' + g.sumWord, v: 'held' }] : [])] },
      { h: 'The buy side: fear in the market', rows: [...sideRows(G.buy, g.parts.buy, 'buy'), { k: 'The buy side, added up', v: g.buy == null ? '—' : two(g.parts.buyV), sum: true }] },
      { h: 'The short side: the trend and money flow', rows: [...sideRows(G.short, g.parts.short, 'short'), { k: 'The short side, added up', v: g.short == null ? '—' : two(g.parts.shortV), sum: true }] },
    ];
    if (has) sections.push({ h: 'The big needle', rows: [{ k: 'Buy side ' + two(g.parts.buyV) + ' minus short side ' + two(g.parts.shortV) + ', rounded to a whole point', v: sign(g.sum), sum: true },
      ...(g.held ? [{ k: 'The event alarm is on (the VIX is ' + g.events.text + ' times its 3-month version), so the needle is held at the top of Lean buy', v: sign(g.big), sum: true }] : []),
      { k: 'That falls in the shade ' + (g.zone === 3 ? 'from −20 to +20' : g.zone > 3 ? 'above ' + sign(z[g.zone]) + (g.zone < 6 ? ', up to ' + sign(z[g.zone + 1]) : '') : 'below ' + sign(z[g.zone + 1]) + (g.zone > 0 ? ', down to ' + sign(z[g.zone]) : '')), v: g.word }] });
    sections.push({ h: 'Shown for you to read, not counted', rows: [{ k: zero.join(', '), v: 'add nothing' }] });
    sections.push({ h: 'Where each number comes from', src: true, rows: [...[...Object.keys(G.buy), ...Object.keys(G.short)].flatMap(key => LAYERS_GAUGE_SRC[key].map(([what, from]) => ({ k: nameOf(key) + ': ' + (/^[A-Z][a-z]/.test(what) ? what.charAt(0).toLowerCase() + what.slice(1) : what), v: from }))),
      ...LAYERS_GAUGE_SRC.events.slice(1).map(([what, from]) => ({ k: 'Event alarm: ' + what.charAt(0).toLowerCase() + what.slice(1), v: from })),
      { k: 'Each small needle, the two sides and the big needle', v: 'Worked out by this dashboard, as the lines above show' }] });
    return { k, name: 'Buy or short', asOf: g.asOf, sections,
      dial: { v: g.big, kind: 'both', marks: null, text: has ? sign(g.big) : '—', word: has ? g.word : 'No reading', why: has ? 'Buy side ' + g.buy + ' minus short side ' + g.short + (g.held ? ', held by the event alarm.' : '.') : null, counts: null, face: 'S&P 500', say: layersGaugeSay('big') } };
  }
  if (k === 'events') {
    const ev = g.events, E = G.events, sc = E.scale, f2 = v => v.toFixed(2);
    let where;
    if (ev.ratio == null) where = { k: 'No reading today, so no needle', v: '—' };
    else if (ev.ratio <= sc[0][0] || ev.ratio >= sc[sc.length - 1][0]) where = { k: 'Today\'s ' + ev.text + ' is at or past the end of the dial (' + f2(ev.ratio <= sc[0][0] ? sc[0][0] : sc[sc.length - 1][0]) + ')', v: 'needle at ' + sign(ev.needle) };
    else { const i = sc.findIndex(p => ev.ratio <= p[0]); where = { k: 'Today\'s ' + ev.text + ' falls between ' + f2(sc[i - 1][0]) + ' (marked ' + sign(sc[i - 1][1]) + ' on the dial) and ' + f2(sc[i][0]) + ' (marked ' + sign(sc[i][1]) + ')', v: 'needle at ' + sign(ev.needle) }; }
    const hold = g.held ? 'holding: ' + sign(g.sum) + ' shown as ' + sign(g.big) : ev.level === 2 ? 'on, nothing to hold' : ev.level == null ? '—' : 'not holding today';
    return { k, name: 'Event alarm', asOf: g.asOf,
      dial: { v: ev.needle, kind: 'warn', marks: sc.map(p => [p[1], f2(p[0])]), text: ev.text, word: ev.word || 'No reading', why: ev.why || null, counts: g.cap, face: 'VIX / 3-month VIX', say: layersGaugeSay('events') },
      sections: [
      { h: 'What it is', rows: [note(A.what)] },
      { h: 'The idea behind it', rows: [note(A.idea)] },
      { h: 'What the numbers mean', rows: [note(A.read),
        { k: 'VIX close', d: ev.vix == null ? null : ev.at, v: ev.vix == null ? '—' : ev.vix.toFixed(2) },
        { k: ev.vix3m == null ? '3-month VIX close: none for this close' : '3-month VIX close', d: ev.vix3m == null ? null : ev.at, v: ev.vix3m == null ? '—' : ev.vix3m.toFixed(2) },
        { k: 'The VIX divided by its 3-month version', d: ev.ratio == null ? null : ev.at, v: ev.text, reading: true },
        { k: 'In plain words', v: ev.why || 'No reading today.', words: true }] },
      { h: 'On the dial', rows: [{ k: 'Straight up is ' + f2(sc[0][0]) + ' or lower (calm), far left (!) is ' + f2(sc[sc.length - 1][0]) + ' or higher. Green in the middle means no trouble; it never leans buy', v: '0 to −100' }, where,
        { k: 'Up to ' + f2(E.watch) + ' is Calm, above it Watch, and above ' + f2(E.alarm) + ' the Alarm is on', v: ev.word || '—' },
        { k: 'While it says Alarm, the big needle is held at ' + sign(E.hold) + ', the top of Lean buy, however much fear adds', v: hold }] },
      { h: 'The news watch', rows: [note('This gauge reads the market only, so it cannot see what the market has not noticed yet. The News watch beside it reads world, US and sector headlines for events under way or dated in the next 7 days.')] },
      { h: 'Where each number comes from', src: true, rows: [...LAYERS_GAUGE_SRC.events.map(([what, from]) => ({ k: what, v: from })), OURS] },
    ] };
  }
  const d = G.list.find(x => x.k === k), t = g.list.find(x => x.k === k);
  if (!d) return null;
  const sc = d.scale, txt = v => layersGaugeText(k, v), raw = t.raw;
  let where;
  if (raw == null) where = { k: 'No reading today, so no needle', v: '—' };
  else if (raw <= sc[0][0] || raw >= sc[sc.length - 1][0]) where = { k: 'Today\'s ' + txt(raw) + ' is at or past the end of the dial (' + txt(raw <= sc[0][0] ? sc[0][0] : sc[sc.length - 1][0]) + ')', v: 'needle at ' + sign(t.needle) };
  else { const i = sc.findIndex(p => raw <= p[0]); where = { k: 'Today\'s ' + txt(raw) + ' falls between ' + txt(sc[i - 1][0]) + ' (marked ' + sign(sc[i - 1][1]) + ' on the dial) and ' + txt(sc[i][0]) + ' (marked ' + sign(sc[i][1]) + ')', v: 'needle at ' + sign(t.needle) }; }
  const end = n => txt(sc.find(p => p[1] === n)[0]);
  const part = t.side ? g.parts[t.side].find(p => p.k === k) : null;
  const lean = t.needle == null ? null : t.needle > G.zones[4] ? 'buy' : t.needle < G.zones[3] ? 'short' : 'flat';
  return { k, name: d.name, asOf: g.asOf,
    dial: { v: t.needle, kind: 'both', marks: sc.map(p => [p[1], layersGaugeMark(txt(p[0]))]), text: t.text, word: lean == null ? 'No reading' : lean === 'buy' ? 'Leans buy' : lean === 'short' ? 'Leans short' : 'No lean', why: t.why || null, counts: t.counts, face: d.unit, say: layersGaugeSay(k) },
    sections: [
    { h: 'What it is', rows: [note(A.what)] },
    { h: 'The idea behind it', rows: [note(A.idea)] },
    { h: 'What the numbers mean', rows: [note(A.read), ...layersGaugeInputs(k, input, breadth, G), { k: 'In plain words', v: t.why || 'No reading today.', words: true }] },
    { h: 'On the dial', rows: [{ k: 'Far left (S) is ' + end(-100) + ', straight up is ' + end(0) + ', far right (B) is ' + end(100), v: '−100 to +100' }, where,
      { k: 'Past +20 a gauge leans buy, past −20 it leans short, in between it leans neither way', v: lean == null ? '—' : lean === 'buy' ? 'Leans buy' : lean === 'short' ? 'Leans short' : 'No lean' },
      t.side ? { k: 'In the big needle it makes up ' + G[t.side][k] + '% of the ' + t.side + ' side' + (part && Math.round(part.share) !== G[t.side][k] ? ' (' + Math.round(part.share) + '% today: ' + g.list.filter(x => x.side === t.side && x.needle == null).map(x => x.name).join(', ') + ' missing)' : '') + ', and counts only while it leans ' + t.side, v: part ? adds(part.adds) + ' today' : 'left out today' }
        : { k: 'It is shown for you to read and is not counted in the big needle', v: 'adds nothing' }] },
    { h: 'Where each number comes from', src: true, rows: [...LAYERS_GAUGE_SRC[k].map(([what, from]) => ({ k: what, v: from })), OURS] },
  ] };
}
/* Why a small gauge leans the way it does, in a few words: the gauge's own phrase for the short side, for the buy
   side, or for neither while its printed needle stands inside the neutral shade (−20 to +20, the big gauge's own
   edges). The usual reasoning behind the lean, never a measured promise: no gauge held its lean alone (section 4). */
function layersGaugeWhy(d, needle, G = LAYERS_GAUGES) {
  return needle > G.zones[4] ? d.why.buy : needle < G.zones[3] ? d.why.short : d.why.flat;
}
/* A reading as the tile prints it. */
function layersGaugeText(k, raw) {
  if (!Number.isFinite(raw)) return '—';
  if (k === 'vix') return raw.toFixed(1);
  if (k === 'breadth') return Math.round(raw) + '%';
  if (k === 'fearGreed' || k === 'stoch') return String(Math.round(raw));
  if (k === 'cyclicals') return lyFlowPts(raw);   /* points of money flow, not a percent */
  return fmtPct(raw);
}
/* The event alarm's reading: the VIX close over the 3-month VIX close OF THE SAME DAY (`market.vix3m`, { t, c }; the
   daily feed does not carry it, so the Gauges panel attaches it, and the demo input has its own). The level and the
   needle are read on the ratio as printed, to two decimals, so a figure shown at an edge stands on the edge's own
   rule: past `watch` is Watch, past `alarm` is Alarm. No 3-month close for the scored day means no reading (level
   null), never the nearest other day's. */
function layersEventAlarm(input, G = LAYERS_GAUGES) {
  const E = G.events, m = (input && input.market) || {}, at = input && LY_ISO.test(String(input.asOf)) ? input.asOf : null;
  /* Both closes must be the SCORED close's own (input.asOf), because the alarm holds that close's needle: a series that
     ends a day early (the feed keeps one that missed its session) gives no reading, never the day before's. */
  const on = s => { const i = at && s && Array.isArray(s.t) && Array.isArray(s.c) ? s.t.lastIndexOf(at) : -1; return i >= 0 ? lyNum(s.c[i]) : NaN; };
  const vix = on(m.vix), far = on(m.vix3m);
  const ok = vix > 0 && far > 0, ratio = ok ? Math.round(vix / far * 100) / 100 : null;
  const level = !ok ? null : ratio > E.alarm ? 2 : ratio > E.watch ? 1 : 0;
  return { at, vix: Number.isFinite(vix) ? vix : null, vix3m: Number.isFinite(far) ? far : null, ratio, text: ok ? ratio.toFixed(2) : '—',
    needle: ok ? Math.round(layersGaugeNeedle(E.scale, ratio)) + 0 : null, level, word: ok ? E.words[level] : null, why: ok ? E.why[level] : null };
}
/* ── The news watch (owner 2026-12-27: "look to the news and anticipate something that might be happening ... Not like
   something that you think is likely to happen, but that's imminent"; and "that's what I want the dashboard to alert me
   of everything that's going on. That's why I have a global, national, sector ... before I pull the trigger on any
   trade"). The server (desk-news, action "watch") has an AI model screen the headlines of world, US and market feeds
   for events under way or dated within 7 days and answers a list; each entry points at the real headline it came
   from. Nothing here scores: the watch WARNS and holds no needle, because a reading of the news has no record to
   measure. Its dial has three positions (Quiet, Events ahead, Threat), not a measurement. Every figure and word is the
   dashboard's proposal, not a ruling; the three levels (world, US, sector) are his. */
const LAYERS_NEWS = Object.freeze({
  levels: Object.freeze([['world', 'World'], ['us', 'United States'], ['sector', 'Sectors']].map(Object.freeze)),
  words: Object.freeze(['Quiet', 'Events ahead', 'Threat']),
  needle: Object.freeze([0, -50, -100]),
  why: Object.freeze(['No imminent event in the headlines read.', 'Scheduled events in the next 7 days.', 'A threat to stocks is under way or due.']),   /* brief: two lines above the dial on the narrowest tile (S90) */
  pollMin: 30, pollSlackSec: 60,   /* the server keeps one reading 30 minutes; the page asks again a minute after that runs out (layersNewsNext) */
  staleMin: 120,      /* a list older than this is shown with its time and no needle: an old "Quiet" must never read as today's */
  max: 12, whatMax: 120, headMax: 240,
  off: 'World, US and sector news: not connected.',
  fail: Object.freeze({ limit: 'Today\'s news reading limit is used up.', feeds: 'No headline could be read just now.',
    off: 'The news watch is off on the server.', unconfigured: 'The news watch is off on the server.', origin: 'Answers only the dashboard\'s own address.',
    old: 'The news watch is not on the server yet.', loading: 'Reading the news now.' }),   /* `loading`: the page has asked and holds no list yet */
  failAny: 'The last reading of the news failed.',
  notClear: 'This is not an all-clear.',   /* the line above the gauges never goes blank for want of a reading: blank reads as "no threats" */
});
const LY_PT_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' });
const LY_PT_HM = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const LY_DOW = Object.freeze(['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']);
const LY_MON = Object.freeze(['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']);
const lyDayPlus = (iso, n) => { const [y, m, d] = iso.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };
/* "now" → "Under way now"; a day → "Today", "Tomorrow" or "Wed, Dec 30", against the list's own Pacific day. */
/* How long the page waits before it asks the server again, in ms. The server keeps one reading for 30 minutes
   counted from the moment the reading was MADE, so a request any sooner only gets the same list back: the wait runs
   from the reading's own time (`at`) plus a minute's slack, never from when the page happened to ask (a fixed
   half-hour timer lands seconds before the kept reading runs out, and the list is then an hour old before it is
   replaced). At least a minute, at most the full span. A failure, an answer with no usable time, or the same reading
   as last time (`prevAt`: the two clocks disagree) waits the full span. */
function layersNewsNext(watch, prevAt, nowMs) {
  const N = LAYERS_NEWS, full = N.pollMin * 60000 + N.pollSlackSec * 1000;
  const at = watch && watch.state === 'ok' && typeof watch.at === 'string' && watch.at !== prevAt ? Date.parse(watch.at) : NaN;
  return Number.isFinite(at) && Number.isFinite(nowMs) ? Math.min(full, Math.max(60000, at + full - nowMs)) : full;
}
function layersNewsWhen(when, today) {
  if (when === 'now') return 'Under way now';
  if (!LY_ISO.test(String(when))) return '';
  if (LY_ISO.test(String(today)) && when === today) return 'Today';
  if (LY_ISO.test(String(today)) && when === lyDayPlus(today, 1)) return 'Tomorrow';
  const [y, m, d] = when.split('-').map(Number);
  return LY_DOW[new Date(Date.UTC(y, m - 1, d)).getUTCDay()] + ', ' + LY_MON[m - 1] + ' ' + d;
}
const lyAgo = min => min < 1 ? 'just now' : min < 60 ? Math.round(min) + ' min ago' : min < 1440 ? Math.round(min / 60) + ' h ago' : Math.round(min / 1440) + ' d ago';
/* The watch as the panel shows it. `good` is the last list the server answered ({ state: 'ok', at, today, days, read,
   feeds, alerts }), kept by the page across a failed reading; `fail` is the state of the latest reading when it was
   not a list (null when it was). The page trusts nothing in a list: an entry with an unknown level, no wording or no
   headline is dropped, and a link is kept only when it is https. No list at all means no needle and no count. */
function layersNewsWatch(good, fail, nowMs, N = LAYERS_NEWS) {
  const str = (v, max) => typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '';
  const known = new Set(N.levels.map(l => l[0])), counts = Object.fromEntries(N.levels.map(l => [l[0], 0]));
  const failWords = fail ? (N.fail[fail] || N.failAny) : null;
  const atMs = good ? Date.parse(good.at) : NaN, ok = !!good && good.state === 'ok' && Array.isArray(good.alerts) && Number.isFinite(atMs);
  /* `line`: what the line above the gauges says when there is no list to show (null = nothing to say: the watch is
     off, or the list is fresh and the line shows its events, or none). The owner, 2026-12-28, on a line that went
     blank for the 7 seconds of a fresh reading: "Why did my threats panel disappear?" */
  if (!ok) return { on: false, state: fail || 'off', level: null, word: null, needle: null, text: fail ? '—' : 'off', why: failWords || N.off, counts, threats: 0, alerts: [], feeds: [], read: null, at: null, ageMin: null, stale: false, today: null, days: null, note: failWords,
    line: !fail ? null : fail === 'loading' ? { kind: 'wait', text: failWords } : { kind: 'none', text: failWords + ' ' + N.notClear } };
  const today = LY_ISO.test(String(good.today)) ? good.today : LY_PT_DAY.format(new Date(atMs));
  const alerts = [];
  for (const a of good.alerts) {
    if (alerts.length >= N.max || !a || !known.has(a.level)) continue;
    const what = str(a.what, N.whatMax), h = str(a.h, N.headMax), when = a.when === 'now' || LY_ISO.test(String(a.when)) ? a.when : null;
    if (!what || !h || !when) continue;
    const ts = Date.parse(a.ts);
    alerts.push({ level: a.level, sector: str(a.sector, 40) || null, when, whenWord: layersNewsWhen(when, today), threat: a.threat === true, what, h, src: str(a.src, 40) || 'source not named',
      url: typeof a.url === 'string' && /^https:\/\/[^\s]+$/.test(a.url) ? a.url : null, ago: Number.isFinite(ts) && Number.isFinite(nowMs) ? lyAgo(Math.max(0, (nowMs - ts) / 60000)) : null });
    counts[a.level]++;
  }
  const threats = alerts.filter(a => a.threat).length, ageMin = Number.isFinite(nowMs) ? Math.max(0, (nowMs - atMs) / 60000) : 0, stale = ageMin > N.staleMin;
  const level = stale ? null : threats ? 2 : alerts.length ? 1 : 0, at = LY_PT_HM.format(new Date(atMs)) + ' PT';
  const feeds = (Array.isArray(good.feeds) ? good.feeds : []).filter(f => f && typeof f.src === 'string').slice(0, 12).map(f => ({ group: str(f.group, 12), src: str(f.src, 40), n: Number.isInteger(f.n) && f.n >= 0 ? f.n : null }));
  return { on: true, state: stale ? 'stale' : 'ok', level, word: stale ? null : N.words[level], needle: stale ? null : N.needle[level], text: String(alerts.length),
    why: stale ? 'Last read ' + lyAgo(ageMin) + ': too old to count.' : N.why[level], counts, threats, alerts, feeds,
    read: Number.isInteger(good.read) ? good.read : null, at, ageMin, stale, today, days: Number.isInteger(good.days) ? good.days : 7, note: failWords,
    line: stale ? { kind: 'none', text: 'The news was last read ' + lyAgo(ageMin) + ': too old to count. ' + N.notClear } : null };
}
/* The watch's click-through, in the gauges' own shape ({ name, sections: [{ h, rows }] }): what it is, the idea, what
   the numbers mean, the events by level (each with its real headline, `link`), and where each thing comes from. */
function layersNewsDetail(w, N = LAYERS_NEWS) {
  const note = t => ({ k: t, note: true }), plural = (n, one, many) => n + ' ' + (n === 1 ? one : many);
  const sections = [
    { h: 'What it is', rows: [note('A watch on the news for events that could move US stocks in the next 7 days: events under way right now, and events with a date. It is here so that no trade is placed without seeing them.')] },
    { h: 'The idea behind it', rows: [note('Fear in the market is usually a chance to buy, but not when the fear is about something real that is still unfolding. About every half hour an AI model reads the newest headlines from world, US and market news feeds and keeps only what is happening now or has a date within 7 days. Forecasts, opinion and "could" or "may" stories are left out.')] },
  ];
  const read = [note('The number on the tile is how many events are listed. The dial has three positions, not a measurement: straight up is Quiet (nothing listed), halfway is Events ahead (scheduled events only, such as a rate decision or a jobs report), and far left is Threat (at least one danger to stocks, such as a war, an attack, sanctions or a shutdown). The green in the middle means nothing is listed: no trouble, not a reason to buy. It warns only: it never moves the big needle.')];
  if (w.on) {
    read.push({ k: 'Events listed', v: String(w.alerts.length), reading: true }, ...N.levels.map(([k, name]) => ({ k: name, v: String(w.counts[k]) })), { k: 'Of them, threats to stocks', v: String(w.threats) },
      { k: 'Read at', v: w.at + (w.read == null ? '' : ', ' + plural(w.read, 'headline', 'headlines')) }, { k: 'In plain words', v: w.why, words: true });
  } else read.push({ k: 'In plain words', v: w.why, words: true });
  if (w.on && w.note) read.push(note(w.note + ' The list below is the last one read, at ' + w.at + '.'));
  sections.push({ h: 'What the numbers mean', rows: read });
  if (w.on) {
    for (const [k, name] of N.levels) {
      const rows = w.alerts.filter(a => a.level === k).map(a => ({ k: a.what, v: a.whenWord, tag: a.threat ? 'Threat' : 'Scheduled', threat: a.threat, sector: k === 'sector' ? a.sector : null,
        link: { h: a.h, url: a.url, by: a.src + (a.ago ? ', ' + a.ago : '') } }));
      sections.push({ h: name, rows: rows.length ? rows : [note(k === 'sector' ? 'Nothing listed for a single sector.' : 'Nothing listed.')] });
    }
  }
  const src = [];
  for (const f of w.feeds) src.push({ k: f.src + (f.group ? ' (' + (f.group === 'us' ? 'US' : f.group) + ' news)' : ''), v: f.n == null ? 'could not be read' : plural(f.n, 'headline', 'headlines') });
  src.push({ k: 'Each headline, its source and its time', v: 'The news feed\'s own; the link opens the story' }, { k: 'Which events are listed, and the one line that names each', v: 'An AI model (Claude) reading those headlines. It can miss an event or misjudge one, so open the headline before acting on it' });
  sections.push({ h: 'Where each thing comes from', src: true, rows: src });
  return { k: 'news', name: 'News watch', asOf: null, sections,
    dial: { v: w.needle, kind: w.level == null ? 'none' : 'warn', marks: N.needle.map((n, i) => [n, N.words[i].split(' ')[0]]), text: w.text, word: w.level == null ? 'No reading' : w.word, why: w.why || null, counts: { text: 'counts 0%', tone: 'zero', why: 'It warns only. It never moves the big needle.' }, face: 'Events listed', say: layersGaugeSay('news') } };
}
/* The demo's watch: made-up events on a made-up wire (no links), dated from the demo's own day. */
function layersDemoWatch(nowMs) {
  const at = new Date(nowMs), today = LY_PT_DAY.format(at), ts = h => new Date(nowMs - h * 3600000).toISOString();
  return { state: 'ok', at: at.toISOString(), today, days: 7, read: 42, dropped: 0,
    feeds: [{ group: 'world', src: 'Demo world wire', n: 15 }, { group: 'us', src: 'Demo US wire', n: 15 }, { group: 'market', src: 'Demo market wire', n: 12 }],
    alerts: [
      { level: 'world', sector: 'Energy', when: 'now', threat: true, what: 'Demo: strikes reported near a major oil shipping lane', h: 'Demo headline: strikes reported near a major oil shipping lane, tankers rerouted', src: 'Demo world wire', url: null, ts: ts(1) },
      { level: 'us', sector: null, when: lyDayPlus(today, 2), threat: false, what: 'Demo: central bank rate decision due', h: 'Demo headline: central bank meets this week, rate decision due', src: 'Demo US wire', url: null, ts: ts(3) },
      { level: 'sector', sector: 'Health Care', when: lyDayPlus(today, 3), threat: false, what: 'Demo: ruling due on a drug-pricing rule', h: 'Demo headline: court to rule on a drug-pricing rule', src: 'Demo market wire', url: null, ts: ts(7) },
      { level: 'us', sector: null, when: lyDayPlus(today, 4), threat: false, what: 'Demo: monthly jobs report due', h: 'Demo headline: monthly jobs report due at the end of the week', src: 'Demo US wire', url: null, ts: ts(5) },
    ] };
}
/* The whole panel's numbers: every small gauge ({ k, name, unit, raw, text, needle (whole points, null when the
   reading is missing), side 'buy' | 'short' | null, weight (its share of its side, 0 when it weighs nothing) }), the
   two sides, the big needle and its shade. The buy side is read on the buy readings that exist (their shares
   re-based to 100) and `missing` names the ones that do not; with no buy reading at all, or without the short
   side's reading, there is no big needle (`big` null): the panel says so and draws nothing in its place. `stale`
   lists the missing readings that are missing because they are too old ([{ k, name, d: the reading's date }]).
   `events` is the event alarm (layersEventAlarm). While it says Alarm and the sum stands past the hold, `big` is the
   hold itself, `held` is true and `sum` keeps the needle as summed; the shade's record and note stay the sum's own
   shade's (those are the days measured), and `zone` and `word` are the needle's as shown. */
function layersGauges(input, breadth, G = LAYERS_GAUGES, REC = LAYERS_GAUGES_RECORD) {
  const raw = layersGaugeReadings(input, breadth, G), exact = {}, old = layersGaugeStale(input, G);
  const list = G.list.map(d => {
    const e = layersGaugeNeedle(d.scale, raw[d.k]);
    exact[d.k] = e;
    const side = d.k in G.buy ? 'buy' : d.k in G.short ? 'short' : null;
    return { k: d.k, name: d.name, unit: d.unit, raw: Number.isFinite(raw[d.k]) ? raw[d.k] : null, text: layersGaugeText(d.k, raw[d.k]),
      needle: e == null ? null : Math.round(e) + 0, side, weight: side === 'buy' ? G.buy[d.k] : side === 'short' ? G.short[d.k] : 0,
      why: e == null ? null : layersGaugeWhy(d, Math.round(e), G) };
  });
  const sideOf = (W, sign) => {
    let w = 0, s = 0; const missing = [], have = [];
    for (const k of Object.keys(W)) { if (exact[k] == null) { missing.push(k); continue; } w += W[k]; s += W[k] * Math.max(sign * exact[k], 0); have.push(k); }
    /* each counted gauge's part: its share of the readings that exist, the points it leans this way, and what it adds */
    const parts = have.map(k => ({ k, share: W[k] / w * 100, lean: Math.max(sign * exact[k], 0), adds: W[k] * Math.max(sign * exact[k], 0) / w }));
    return { v: w ? s / w : null, missing, parts };
  };
  const b = sideOf(G.buy, 1), s = sideOf(G.short, -1);
  for (const t of list) t.counts = layersGaugeCounts(t, t.side ? (t.side === 'buy' ? b : s).parts.find(p => p.k === t.k) || null : null, G);
  /* each side is read on the readings that exist, but never without the ones in G.need (the trend gauge) */
  const have = b.v != null && s.v != null && !G.need.some(k => exact[k] == null);
  /* the shade is read on the whole number the panel prints, so a needle shown at an edge stands on the edge's own rule */
  const sum = have ? Math.round(Math.max(-100, Math.min(100, b.v - s.v))) : null, ev = layersEventAlarm(input, G);
  const held = have && ev.level === 2 && sum > G.events.hold, e = held ? G.events.hold : sum;
  const zone = have ? layersGaugeZone(e, G) : null, sumZone = have ? layersGaugeZone(sum, G) : null;
  const names = ks => ks.map(k => G.list.find(d => d.k === k).name);
  return { asOf: (input && input.asOf) || null, status: G.status, list,
    buy: b.v == null ? null : Math.round(b.v), short: s.v == null ? null : Math.round(s.v),
    big: e, zone, word: have ? G.words[zone] : null, sum, sumWord: have ? G.words[sumZone] : null, held, events: ev,
    missing: names([...b.missing, ...s.missing]),
    parts: { buy: b.parts, short: s.parts, buyV: b.v, shortV: s.v },   /* the sides as summed, before rounding */
    cap: layersGaugeCounts({ cap: held }, null, G),   /* the event alarm's label (layersGaugeCounts) */
    stale: Object.keys(old).map(k => ({ k, name: G.list.find(d => d.k === k).name, d: old[k] })),
    record: have ? REC.zones[sumZone] : null, note: have ? REC.notes[sumZone] : null, recordZone: sumZone, all: REC.all, measured: REC.measured, from: REC.from, to: REC.to };
}
function lyHzWeights(h, R = LAYERS_RULES, haveOptions = false) {
  const w = R.horizons.layers[h];
  if (haveOptions) return { stock: w.stock, options: w.options, sector: w.sector, macro: w.macro };
  const rest = 100 - w.options;
  return { stock: w.stock * 100 / rest, options: 0, sector: w.sector * 100 / rest, macro: w.macro * 100 / rest };
}
/* The week's rule 3 reading of a stock as a sign: +1 for a BUY, −1 for a SELL, 0 for neither or both. Rules 1 and 2
   are left out (too few cases to measure). */
function lyHzSignal(sig) {
  let s = 0;
  for (const g of sig || []) { if (g[0] === 'Rule 3 BUY') s += 1; else if (g[0] === 'Rule 3 SELL') s -= 1; }
  return Math.sign(s);
}
/* Adds `hz[h] = { score, tier, layers }` to every scored stock and `horizons` to the result. score is −100…+100 (one
   decimal): Σ layer weight × that layer's lean in −1…+1. The macro lean is (A+B+C+D BUY − SELL) / 25, the sector lean
   (E+F BUY − SELL) / 15, the stock lean Σ split[k]/100 × (BUY − SELL)/max[k] over G–K plus split.signal/100 × the rule 3
   sign. Tiers are ranks: the top ceil(likely × n) scores with score > 0 are 2 (Likely up), the next ceil(lean × n) are 1
   (Lean up); the mirror below zero gives −2 and −1; everything else 0. Ties break by ticker so the ranking is stable. */
function layersHorizons(scored, R = LAYERS_RULES, haveOptions = false) {
  const H = R.horizons, outer = scored.outer, stocks = scored.stocks, n = stocks.length;
  const macroMax = ['A', 'B', 'C', 'D'].reduce((s, k) => s + R.max[k], 0), secMax = R.max.E + R.max.F;
  const macroLean = ['A', 'B', 'C', 'D'].reduce((s, k) => s + outer[k].L - outer[k].S, 0) / macroMax;
  const nLikely = Math.ceil(n * H.tiers.likely), nLean = Math.ceil(n * H.tiers.lean);
  for (const h of H.order) {
    const w = lyHzWeights(h, R, haveOptions), sw = H.stock[h];
    for (const st of stocks) {
      const sec = scored.sectors[st.sec];
      const sectorLean = (sec.E.L + sec.F.L - sec.E.S - sec.F.S) / secMax;
      let stockLean = sw.signal / 100 * lyHzSignal(st.sig);
      for (const k of ['G', 'H', 'I', 'J', 'K']) stockLean += sw[k] / 100 * (st.g[k].L - st.g[k].S) / R.max[k];
      const layers = { stock: w.stock * stockLean, sector: w.sector * sectorLean, macro: w.macro * macroLean, options: haveOptions ? 0 : null };
      const score = Math.round((layers.stock + layers.sector + layers.macro) * 10) / 10;
      if (!st.hz) st.hz = {};
      st.hz[h] = { score, tier: 0, layers };
    }
    const order = stocks.slice().sort((a, b) => b.hz[h].score - a.hz[h].score || (a.sym < b.sym ? -1 : a.sym > b.sym ? 1 : 0));
    order.forEach((st, i) => { const s = st.hz[h].score; if (s > 0) st.hz[h].tier = i < nLikely ? 2 : i < nLikely + nLean ? 1 : 0; });
    order.reverse().forEach((st, i) => { const s = st.hz[h].score; if (s < 0) st.hz[h].tier = i < nLikely ? -2 : i < nLikely + nLean ? -1 : 0; });
  }
  scored.horizons = { order: H.order.slice(), names: Object.assign({}, H.names), short: Object.assign({}, H.short), sessions: Object.assign({}, H.sessions), n, likely: nLikely, lean: nLean, options: haveOptions };
  return scored;
}

/* ── the three decks (redesign step 3, 2026-12-09): what the page draws, as pure data ─────────────────────────────
   One short label for every reading a letter carries (owner 2026-12-08: "one-word label per Why row"; the letters
   themselves are not shown — "I don't need the lettering back"), in the order of each letter's comps. */
const LAYERS_WORDS = {
  A: ['Oil', 'Dollar'], B: ['World', 'World'], C: ['Rates', 'Inflation', 'Jobs'], D: ['Fear', 'Breadth', 'Mood'],
  E: ['Driver'], F: ['Breadth', 'Relative', 'Trend'], G: ['200-day', '50-day', '25-day'], H: ['Volume', 'Pressure', 'Build'],
  I: ['Streak'], J: ['Stochastic', 'Daily'], K: ['Sector 3M', 'Sector 1W', 'S&P 3M', 'S&P 1W'],
};
const LAYERS_LAYER_NAMES = { stock: 'Stock', options: 'Options', sector: 'Sector', macro: 'Macro' };
const layersWord = (k, i) => (LAYERS_WORDS[k] && LAYERS_WORDS[k][i]) || LAYERS_NAMES[k] || k;
/* Why a stock scores what it scores at horizon `h`: the score split into its layers (weight, lean, points) and each
   layer into rows, one per reading — label, the reading in words, its points toward the horizon score (−100…+100 scale,
   one decimal) and the letter it came from (for the hover card). The rows of a layer sum to its points and the layers
   to the score (to rounding). The options layer (ruling M, in SHADOW): its three rows carry the points they WOULD add at
   the ruled weight (`wRuled`), flagged `shadow`, its `pts` in the score is 0 and `would` their sum; `w` is 0 while the
   weight is spread. Rows whose split at the horizon is 0 (Flow and Unusual at 3 and 6 months) are left out like G, H, K. */
function layersHzBreakdown(st, scored, h, R = LAYERS_RULES) {
  const H = R.horizons, hz = scored.horizons, haveOptions = !!(hz && hz.options);
  const w = lyHzWeights(h, R, haveOptions), sw = H.stock[h], outer = scored.outer, sec = scored.sectors[st.sec];
  const r1 = x => Math.round(x * 10) / 10;
  const macroMax = ['A', 'B', 'C', 'D'].reduce((s, k) => s + R.max[k], 0), secMax = R.max.E + R.max.F;
  const rows = (ks, scale, get) => {
    const out = [];
    for (const k of ks) {
      const g = get(k);
      (g.comps || []).forEach((c, i) => out.push({ k, i, word: layersWord(k, i), label: c[0], value: c[1], text: c[0] + ': ' + c[1], b: c[2], s: c[3], pts: r1(scale(k) * (c[2] - c[3])) }));
    }
    return out;
  };
  const stockRows = rows(['G', 'H', 'I', 'J', 'K'].filter(k => sw[k] > 0), k => w.stock * sw[k] / 100 / R.max[k], k => st.g[k]);
  const sign = lyHzSignal(st.sig), sigPts = r1(w.stock * sw.signal / 100 * sign);
  const fired = (st.sig || []).filter(g => g[0].startsWith('Rule 3'));
  const ruleText = fired.length ? fired.map(g => g[0] + ' fired ' + g[1]).join('; ') : 'No rule 3 signal this week';
  stockRows.push({ k: 'rule', i: 0, word: 'Rule 3', label: 'Rule 3 this week', value: ruleText, text: 'Rule 3 this week: ' + ruleText, b: sign > 0 ? 1 : 0, s: sign < 0 ? 1 : 0, pts: sigPts });
  const O = H.options, wo = H.layers[h].options, so = O.split[h], shadow = !haveOptions;
  const optRows = ((st.opt && st.opt.rows) || []).filter(r => so[r.k] > 0)
    .map(r => Object.assign({}, r, { pts: r1(wo * so[r.k] / 100 * (r.b - r.s) / O.max[r.k]), shadow }));
  const layers = {
    stock: { w: w.stock, rows: stockRows },
    options: { w: w.options, wRuled: wo, rows: optRows, shadow, state: st.opt ? st.opt.state : 'none' },
    sector: { w: w.sector, rows: rows(['E', 'F'], () => w.sector / secMax, k => sec[k]) },
    macro: { w: w.macro, rows: rows(['A', 'B', 'C', 'D'], () => w.macro / macroMax, k => outer[k]) },
  };
  for (const [name, L] of Object.entries(layers)) {
    const sum = r1(L.rows.reduce((s, r) => s + r.pts, 0));
    if (name === 'options' && shadow) { L.pts = 0; L.would = sum; } else L.pts = sum;
  }
  const x = st.hz && st.hz[h];
  const rank = x ? scored.stocks.filter(o => o.hz[h].score > x.score || (o.hz[h].score === x.score && o.sym < st.sym)).length + 1 : null;
  return { h, score: x ? x.score : null, tier: x ? x.tier : 0, rank, n: scored.stocks.length, layers, haveOptions };
}
/* The Picks deck at horizon `h`: the Likely and Lean stocks on each side, best first (the toss-up is not listed). */
function layersPicks(scored, h) {
  const by = t => scored.stocks.filter(s => s.hz && s.hz[h] && s.hz[h].tier === t)
    .sort((a, b) => (t > 0 ? b.hz[h].score - a.hz[h].score : a.hz[h].score - b.hz[h].score) || (a.sym < b.sym ? -1 : 1));
  return { up: { likely: by(2), lean: by(1) }, down: { likely: by(-2), lean: by(-1) } };
}
/* The strongest readings behind a pick, for its chips: the rows pulling the score the tier's way, largest first,
   each in a few words (label and the reading's short form), at most `max`. */
function layersPickChips(st, scored, h, max = 3, R = LAYERS_RULES) {
  const bd = layersHzBreakdown(st, scored, h, R), dir = bd.score >= 0 ? 1 : -1;
  const all = [];
  for (const [name, L] of Object.entries(bd.layers)) for (const r of L.rows) all.push(Object.assign({ layer: name }, r));
  return all.filter(r => !r.shadow && r.pts * dir > 0).sort((a, b) => Math.abs(b.pts) - Math.abs(a.pts)).slice(0, max)
    .map(r => ({ word: r.word, k: r.k, pts: r.pts, short: layersShortReading(r) }));
}
/* A reading's short form for a pick's chip, by letter (the row's full words stay in the card and the hover card). */
function layersShortReading(r) {
  const v = r.value || '', paren = /\(([^)]*)\)/.exec(v), inP = paren ? paren[1] : '', noP = v.replace(/\s*\([^)]*\)/g, '').trim();
  const num = /^[−+-]?[\d.,]+%?/.exec(noP), first = noP.split(/[;,]/)[0].trim();
  switch (r.k) {
    case 'rule': return v.replace(/ fired \d{4}-\d{2}-\d{2}/g, '').replace(/^No rule 3 signal.*/, 'no rule 3 signal');
    case 'J': { const m = /^(\d+), (.*)$/.exec(noP); if (!m) return first; const dir = /rising|above/.test(m[2]) ? ' ↑' : /falling|below/.test(m[2]) ? ' ↓' : ''; return '%K ' + m[1] + dir; }
    case 'G': return first.replace(/ within \d+ sessions/, '') + (inP ? ' ' + inP.split(/[;,]/)[0] : '');
    case 'H': return r.i === 0 ? (num ? num[0] + '× normal' : first) : r.i === 1 ? (inP || first) : (num ? num[0] + '× normal' : first);
    case 'I': return first === 'flat today' ? first : first + ' in a row';
    case 'K': return (num ? num[0].replace(' points', '') + ' pts' : first) + (inP ? ', ' + inP : '');
    case 'E': return /No single driver/.test(v) ? 'no single driver' : (r.label || '').replace(/^Sector driver: /, '') + (inP ? ', ' + inP.split(';')[0] : '');
    case 'F': return r.i === 0 ? first.replace(/ of \d+$/, '') + ' above 50-day' : r.i === 1 ? (num ? num[0] + ' pts vs S&P' : first) : (num ? num[0] + ' vs 50-day' : first);
    case 'A': { const pct = /\(([−+-][\d.]+%)\)/.exec(v); return pct ? pct[1] + ' in 21 sessions' : first; }
    case 'B': return (num ? num[0] : first) + (r.i === 0 ? ' vs 200-day' : ' vs 50-day');
    case 'C': return r.i === 0 ? (/\(([−+-][\d.]+)\)/.exec(v) || [, first])[1] + ' in 21 sessions' : r.i === 1 ? (inP.split(';')[0] || first) : (inP.split(';')[0] || first);
    case 'D': return r.i === 0 ? 'VIX ' + first : r.i === 1 ? first + ' above 50-day' : first + (inP ? ' (' + inP.split(';')[0] + ')' : '');
    default: return first;
  }
}
/* The Weather deck's sector ranking at `h`: every sector by its E + F lean, best first, with its weight-scaled points. */
function layersSectorRank(scored, h, R = LAYERS_RULES) {
  const hz = scored.horizons, w = lyHzWeights(h, R, !!(hz && hz.options)), secMax = R.max.E + R.max.F;
  return scored.sectors.map((s, i) => {
    const lean = s.E.L + s.F.L - s.E.S - s.F.S;
    return { i, name: s.name, fund: s.fund, lean, pts: Math.round(w.sector * lean / secMax * 10) / 10, n: scored.stocks.filter(x => x.sec === i).length };
  }).sort((a, b) => b.lean - a.lean || (a.name < b.name ? -1 : 1));
}
/* The options market across every stock the options feed read (step 2b readings, no points): the day's put/call by
   volume over every stock read (`pc`, `n`), and — on a MATCHED universe, the stocks whose rings carry every one of the
   last ten sessions any ring carries (`nM`) — the same day's ratio (`pcM`) against those sessions' average (`pc10`,
   `pcDays` of them, at least five), so a stock new to the feed is read today but never compared with a past it has no
   part in (Codex P2, PR #392); how many names are call-heavy or put-heavy on their unusual strikes, and the volatility
   indexes' last closes. Pure; null fields where nothing was read. */
function layersOptionsMarket(opt) {
  if (!opt || !opt.stocks) return null;
  let cv = 0, pv = 0, n = 0, callHeavy = 0, putHeavy = 0;
  const rows = [], dates = new Set();
  for (const row of opt.stocks.values()) {
    if (row.missed || !row.read) continue;
    n++; cv += row.read.cv || 0; pv += row.read.pv || 0;
    let c = 0, p = 0;
    for (const u of row.read.un || []) { if (u.t === 'C') c += u.pm || 0; else p += u.pm || 0; }
    if (c > p && c > 0) callHeavy++; else if (p > c && p > 0) putHeavy++;
    const hist = new Map();
    for (const hd of row.hist || []) {
      if (!(hd.d < opt.asOf) || !Number.isFinite(hd.pc) || !Number.isFinite(hd.vol) || hd.vol <= 0) continue;
      const dc = hd.vol / (1 + hd.pc);
      hist.set(hd.d, { cv: dc, pv: hd.vol - dc });
      dates.add(hd.d);
    }
    rows.push({ cv: row.read.cv || 0, pv: row.read.pv || 0, hist });
  }
  const days = [...dates].sort().slice(-10);
  const matched = days.length ? rows.filter(r => days.every(d => r.hist.has(d))) : [];
  const byDay = days.map(d => matched.reduce((a, r) => { const h = r.hist.get(d); a.cv += h.cv; a.pv += h.pv; return a; }, { cv: 0, pv: 0 }));
  const avgs = byDay.filter(d => d.cv > 0).map(d => d.pv / d.cv);
  const mcv = matched.reduce((s, r) => s + r.cv, 0), mpv = matched.reduce((s, r) => s + r.pv, 0);
  const last = k => { const a = (opt.idx || {})[k] || []; return a.length ? a[a.length - 1].v : null; };
  const r2 = x => Math.round(x * 100) / 100;
  const pc10 = matched.length && avgs.length >= 5 ? r2(avgs.reduce((s, v) => s + v, 0) / avgs.length) : null;
  return { n, pc: cv > 0 ? r2(pv / cv) : null, nM: matched.length, pcM: pc10 != null && mcv > 0 ? r2(mpv / mcv) : null, pc10, pcDays: days.length,
    callHeavy, putHeavy, vix9d: last('^VIX9D'), vvix: last('^VVIX'), skew: last('^SKEW') };
}

/* ── the same scorer on an earlier day: the tier measurement (ruling K) ───── */
/* Cuts one series ({ t, c, a?, … } or a bars object) to the sessions at or before `asOf`: every array as long as `t` is
   sliced with it, anything else is kept. */
function lyCutSeries(s, asOf) {
  if (!s || !Array.isArray(s.t)) return s;
  let n = s.t.length;
  while (n > 0 && s.t[n - 1] > asOf) n--;
  if (n === s.t.length) return s;
  const out = {};
  for (const [k, v] of Object.entries(s)) out[k] = Array.isArray(v) && v.length === s.t.length ? v.slice(0, n) : v;
  return out;
}
/* The input as it stood at the close of `asOf`: every price series cut to that session, the monthly FRED rows and the
   Fear & Greed readings to that date. A FRED row is dated by the MONTH it describes, not the day it was published, so
   a cut sees a month's reading a few weeks before the market did: the same look-ahead the 2026-12-08 backtest carried,
   small (letter C is 8 of 100) and stated here rather than hidden. */
function layersInputAt(input, asOf) {
  const cutMap = m => { const out = {}; for (const [k, v] of Object.entries(m || {})) out[k] = lyCutSeries(v, asOf); return out; };
  const rows = a => (Array.isArray(a) ? a.filter(r => r && String(r.d) <= asOf) : a);
  const f = input.fred || {};
  return Object.assign({}, input, {
    asOf, market: cutMap(input.market), funds: cutMap(input.funds),
    fred: { core: rows(f.core), unrate: rows(f.unrate), payems: rows(f.payems) }, fearGreed: rows(input.fearGreed),
    stocks: (input.stocks || []).map(s => Object.assign({}, s, { bars: lyCutSeries(s.bars, asOf) })),
    etfs: (input.etfs || []).map(s => Object.assign({}, s, { bars: lyCutSeries(s.bars, asOf) })),
  });
}
/* Scores the input at past sessions (SPY's calendar, from the `minSessions`th session, every `stride`th one) and, for
   each horizon and tier, counts the cases, the hits and the summed excess return (adjusted close, in points over SPY
   across the horizon's sessions). A hit is beating SPY for an up tier or the toss-up, lagging it for a down tier. The
   stride is `measure.stride` unless `opts.stride` says otherwise. The whole history of a live payload is heavy (about
   12 s in Node at the weekly stride), so the page runs it once per payload in a background worker
   (scripts/layers-worker.js), never on its main thread. */
function layersTierMeasure(input, R = LAYERS_RULES, opts = {}) {
  const H = R.horizons, spy = (input.market || {}).spy, dates = spy && Array.isArray(spy.t) ? spy.t : [];
  const stride = Math.max(1, Math.floor(opts.stride || H.measure.stride || 1)), from = Math.max(R.minSessions, Math.floor(opts.from || 0));
  const minH = Math.min(...H.order.map(h => H.sessions[h]));
  const per = {};
  for (const h of H.order) { per[h] = {}; for (const t of [-2, -1, 0, 1, 2]) per[h][t] = { n: 0, hits: 0, sum: 0 }; }
  const by = new Map();
  const priceAt = (sym, s, d) => {
    let m = by.get(sym);
    if (!m) { m = new Map(); const a = s.a || s.c; (s.t || []).forEach((t, i) => m.set(t, lyNum(a[i]))); by.set(sym, m); }
    const v = m.get(d);
    return v == null ? NaN : v;
  };
  const src = new Map((input.stocks || []).map(s => [s.sym, s.bars]));
  let cuts = 0, last = null;
  for (let i = from; i < dates.length - minH; i += stride) {
    const asOf = dates[i], scored = layersScore(layersInputAt(input, asOf), R);
    cuts++; last = asOf;
    for (const h of H.order) {
      const j = i + H.sessions[h];
      if (j >= dates.length) continue;
      const d1 = dates[j], spyRet = lyPct(priceAt('SPY', spy, d1), priceAt('SPY', spy, asOf));
      if (!Number.isFinite(spyRet)) continue;
      for (const st of scored.stocks) {
        const b = src.get(st.sym);
        const ex = lyPct(priceAt(st.sym, b, d1), priceAt(st.sym, b, asOf)) - spyRet;
        if (!Number.isFinite(ex)) continue;
        const t = st.hz[h].tier, cell = per[h][t];
        cell.n++; cell.sum += ex;
        if (t < 0 ? ex < 0 : ex > 0) cell.hits++;
      }
    }
  }
  return { asOf: input.asOf, version: R.version, cuts, stride, from: cuts ? dates[from] : null, to: last, per };
}
/* A tier's measured record in words, with the honesty floors of `measure`. */
function layersTierWord(cell, tier, R = LAYERS_RULES) {
  const m = R.horizons.measure;
  const cases = n => n.toLocaleString('en-US') + ' cases';
  if (!cell || !cell.n || cell.n < m.minCases) return 'not enough history' + (cell && cell.n ? ' (' + cases(cell.n) + ')' : '');
  const rate = cell.hits / cell.n * 100, avg = cell.sum / cell.n;
  const base = Math.round(rate) + '% ' + (tier < 0 ? 'lagged' : 'beat') + ' the S&P 500 · ' + (avg >= 0 ? '+' : '−') + Math.abs(avg).toFixed(1) + ' pts · ' + cases(cell.n);
  return rate < m.minBeat ? 'no measured edge (' + base + ')' : base;
}

/* Colour value in −1…+1 for a stock in the chosen view (the panel maps it onto the dashboard's seven heat stops). */
function layersTone(st, mode, R = LAYERS_RULES) {
  const C = R.colour;
  if (mode === 'buy') return Math.max(0, st.L - C.pointsBase) / C.pointsSpan;
  if (mode === 'sell') return -Math.max(0, st.S - C.pointsBase) / C.pointsSpan;
  return st.eff / C.lean;
}
/* A stock letter's cell: the number shown and its tone, by view. */
function layersCell(L, S, max, mode) {
  if (mode === 'buy') return [L, L / max];
  if (mode === 'sell') return [S, -S / max];
  return [L - S, (L - S) / max];
}

/* ── ?demo=1 input: made-up numbers on generic large caps (no holdings), deterministic ── */
const LAYERS_DEMO_NAMES = {
  NVDA: 'NVIDIA', MSFT: 'Microsoft', AAPL: 'Apple', AVGO: 'Broadcom', ORCL: 'Oracle', AMD: 'Advanced Micro Devices', CRM: 'Salesforce', INTC: 'Intel',
  GOOGL: 'Alphabet', META: 'Meta Platforms', NFLX: 'Netflix', DIS: 'Walt Disney', T: 'AT&T', AMZN: 'Amazon', TSLA: 'Tesla', HD: 'Home Depot',
  MCD: "McDonald's", NKE: 'Nike', 'BRK.B': 'Berkshire Hathaway', JPM: 'JPMorgan Chase', V: 'Visa', MA: 'Mastercard', BAC: 'Bank of America',
  WFC: 'Wells Fargo', LLY: 'Eli Lilly', UNH: 'UnitedHealth Group', JNJ: 'Johnson & Johnson', ABBV: 'AbbVie', MRK: 'Merck', GE: 'GE Aerospace',
  CAT: 'Caterpillar', RTX: 'RTX', UPS: 'United Parcel Service', BA: 'Boeing', WMT: 'Walmart', COST: 'Costco', PG: 'Procter & Gamble',
  KO: 'Coca-Cola', PEP: 'PepsiCo', XOM: 'Exxon Mobil', CVX: 'Chevron', COP: 'ConocoPhillips', NEE: 'NextEra Energy', SO: 'Southern Company',
  DUK: 'Duke Energy', PLD: 'Prologis', AMT: 'American Tower', EQIX: 'Equinix', LIN: 'Linde', SHW: 'Sherwin-Williams', APD: 'Air Products',
};
/* Invented tickers standing in for watchlist stocks outside the S&P 500 (never a real holding). */
const LAYERS_DEMO_EXTRA = [
  ['QBTX', 'Qubitex Systems (demo)', 'Information Technology', 'Semiconductors'],
  ['RVLN', 'Rivlon Motors (demo)', 'Consumer Discretionary', 'Automobile Manufacturers'],
  ['NOVX', 'Novexa Bio (demo)', 'Health Care', 'Biotechnology'],
];
const LAYERS_DEMO_SESSIONS = 400;

/* One made-up daily series. `shape` forces the path's tail: 'r1' (a three-day thrust off a 60-day low), 'r2' (its
   mirror), 'r3buy' / 'r3sell' (a long-term %K cross on the last session), 'run' (a strong climb), 'slump' (a slide, a
   bounce and a sell-off with long lower wicks, so the daily stochastic stays over 20 and its SELL is not held back). */
function layersDemoBars(t, seed, start, drift, vol, mVol, shape) {
  const n = t.length, rnd = lcg(seed);
  const extra = shape === 'r3buy' || shape === 'r3sell' ? 260 : 0, len = n + extra;
  const rets = [];
  for (let i = 0; i < len; i++) {
    let r = drift + (rnd() - 0.5) * 2 * vol;
    if (shape === 'r1' && i >= len - 103 && i < len - 3) r = -0.004 + (rnd() - 0.5) * vol * 0.4;
    if (shape === 'r2' && i >= len - 103 && i < len - 3) r = 0.004 + (rnd() - 0.5) * vol * 0.4;
    if (shape === 'r1' && i >= len - 3) r = 0.022;
    if (shape === 'r2' && i >= len - 3) r = -0.022;
    if (shape === 'run' && i >= len - 40) r = 0.006 + (rnd() - 0.4) * vol * 0.5;
    if (shape === 'slump' && i >= len - 90) r = (i >= len - 4 ? -0.012 : i >= len - 30 ? 0.004 : -0.003) + (rnd() - 0.5) * vol * 0.3;
    if (shape === 'r3buy') r = (i % 220 < 120 ? -0.003 : 0.0035) + (rnd() - 0.5) * vol;
    if (shape === 'r3sell') r = (i % 220 < 120 ? 0.003 : -0.0035) + (rnd() - 0.5) * vol;
    rets.push(r);
  }
  const s = { t: [], o: [], h: [], l: [], c: [], a: [], v: [] };
  let close = start;
  for (let i = 0; i < len; i++) {
    const prev = close;
    close = prev * (1 + rets[i]);
    const forced = (shape === 'r1' || shape === 'r2') && i >= len - 3;
    const open = forced ? prev * (1 + rets[i] * 0.3) : prev * (1 + (rnd() - 0.5) * vol * 0.6);
    const sold = shape === 'slump' && i >= len - 4;   /* the last four sessions sold off, with buyers under each low */
    const hi = Math.max(open, close) * (1 + rnd() * vol * 0.5), lo = Math.min(open, close) * (sold ? 0.95 : 1 - rnd() * vol * 0.5);
    s.o.push(+open.toFixed(2)); s.h.push(+hi.toFixed(2)); s.l.push(+lo.toFixed(2)); s.c.push(+close.toFixed(2));
    s.v.push(Math.round(mVol * 1e6 * (0.6 + rnd() * 0.8) * (forced ? 2.2 : sold ? 1.8 : 1)));
  }
  let end = len;
  if (extra) {
    /* the latest session where the long-term %K crosses the way asked; the series is cut so it ends there */
    const wk = stochSeries(s, WSTOCH);
    for (let i = len - 1; i > n; i--) {
      const ok = shape === 'r3buy' ? wk.k[i - 1] < 30 && wk.k[i] >= 30 : wk.k[i - 1] > 80 && wk.k[i] <= 80;
      if (ok) { end = i + 1; break; }
    }
  }
  for (const k of ['o', 'h', 'l', 'c', 'v']) s[k] = s[k].slice(end - n, end);
  s.t = t.slice();
  s.a = s.c.map((v, i) => +(v * (1 - 0.00004 * (n - 1 - i))).toFixed(2)); /* dividends: older adjusted closes a little lower */
  return s;
}

/* The last COMPLETED session: a trading day counts once its close plus the
   settle grace has passed (16:15 ET; 13:15 on an early close), the same line
   the morning scan draws. Before that, today is still running and the panel
   speaks of the session before. */
function layersLastSession(now = new Date()) {
  const d = lastTradingDay(now);
  const close = marketCloseInstant(isoDate(d));
  if (close && now.getTime() < Date.parse(close) + CLOSE_SETTLE_GRACE_MIN * 60000) {
    d.setDate(d.getDate() - 1);
    return tradingDayOnOrBefore(d);
  }
  return d;
}

function buildDemoLayersInput(now = new Date()) {
  const t = tradingISODates(LAYERS_DEMO_SESSIONS, layersLastSession(now));
  const asOf = t[t.length - 1];
  const ser = (seed, start, drift, vol) => layersDemoBars(t, seed, start, drift, vol, 5);
  const market = {
    brent: ser(301, 84, -0.0006, 0.018), dxy: ser(303, 101, -0.0002, 0.004), acwx: ser(305, 52, 0.0005, 0.009),
    tnx: ser(307, 4.4, -0.0004, 0.012), vix: ser(309, 21, 0, 0.05), hyg: ser(311, 78, 0.0002, 0.003),
    ief: ser(313, 95, 0, 0.003), spy: ser(315, 560, 0.0005, 0.009), gspc: null,
  };
  market.gspc = { t: market.spy.t, c: market.spy.c.map(v => +(v * 10.02).toFixed(2)) };
  market.vix3m = { t: market.vix.t, c: market.vix.c.map(v => +(v * 1.12).toFixed(2)) };   /* the event alarm's 3-month VIX: an ordinary day, the VIX below it */
  const funds = {};
  LAYERS_SECTORS.forEach(([, f], i) => { funds[f] = ser(401 + i * 7, 60 + i * 9, 0.0002 + (i % 4) * 0.0002, 0.011); });
  const months = n => { const out = []; const d = new Date(asOf + 'T00:00:00Z'); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - 2); for (let i = 0; i < n; i++) { out.unshift(d.toISOString().slice(0, 10)); d.setUTCMonth(d.getUTCMonth() - 1); } return out; };
  const md = months(12);
  const fred = {
    core: md.map((d, i) => ({ d, v: +(320 * (1 + 0.0026 * i - (i > 8 ? 0.0009 * (i - 8) : 0))).toFixed(3) })),
    unrate: md.map((d, i) => ({ d, v: [4.1, 4.1, 4.2, 4.1, 4.2, 4.2, 4.3, 4.2, 4.3, 4.3, 4.4, 4.4][i] })),
    payems: md.map((d, i) => ({ d, v: 159000 + i * 95 + (i % 3) * 20 })),
  };
  const fgr = lcg(331);
  const fearGreed = t.slice(-60).map((d, i) => ({ d, v: Math.round(38 + Math.sin(i / 7) * 14 + (fgr() - 0.5) * 8) }));
  const SHAPES = { AMD: 'r1', CVX: 'r2', NKE: 'r3buy', COST: 'r3sell', NVDA: 'run', LLY: 'run', JPM: 'run', MRK: 'slump', DIS: 'slump' };
  const stocks = [];
  DEMO_HEAT_SECTORS.forEach(([sector, list]) => list.forEach(([sym, capB, sub]) => {
    const seed = symSeed(sym);
    const r = lcg(seed);
    stocks.push({
      sym, name: LAYERS_DEMO_NAMES[sym] || sym, sector, sub, sp: true,
      bars: layersDemoBars(t, seed, 40 + r() * 400, (r() - 0.42) * 0.002, 0.012 + r() * 0.012, Math.max(2, capB / 60), SHAPES[sym]),
    });
  }));
  LAYERS_DEMO_EXTRA.forEach(([sym, name, sector, sub], i) => {
    stocks.push({ sym, name, sector, sub, sp: false, bars: layersDemoBars(t, 700 + i, 12 + i * 9, 0.001, 0.03, 0.4) });
  });
  /* a listing too young to score (scored by the panel's own rule, not dropped here) */
  const young = layersDemoBars(t, 760, 18, 0.002, 0.04, 3);
  for (const k of Object.keys(young)) young[k] = young[k].slice(-80);
  stocks.push({ sym: 'NWCO', name: 'Newco Holdings (demo)', sector: 'Industrials', sub: 'Aerospace & Defense', sp: false, bars: young });
  /* a watchlist ETF: the scorer leaves it out ("a fund"), the Trading signals panel lists its signals */
  const etfs = [{ sym: 'QQQ', name: 'Invesco QQQ Trust', bars: layersDemoBars(t, 777, 380, 0.0006, 0.011, 40) }];
  return {
    asOf, source: 'demo', market, funds, fred, fearGreed, stocks, etfs,
    excluded: [{ sym: 'QQQ', name: 'Invesco QQQ Trust', why: 'a fund' }, { sym: '^VIX', name: 'CBOE Volatility Index', why: 'an index' }],
  };
}
