# Simulated trades

Moved verbatim from `CLAUDE.md` on 2026-12-13 (the one-layout move, claude.directives #529). Routed from `.main/ARCHITECTURE.md`.

## Map summary

- **Simulated trades** (owner 2026-11-15: "a non-funded testing of our strategies, both options and stock purchases"; `scripts/sim.js`, the PURE
  helpers, + the `.sim-*` block in `scripts/app.js` and `styles/layout.css`; `#simPanel`, in `.ly-row` to the RIGHT of the Strategies Chart from
  1120px up, filling its height, below it on a narrower screen) — made-up BUY/SELL trades in a stock or an OCC option (one contract = 100
  shares), each with the moment it was opened, its entry price and EVERY Strategies Chart reading for that stock at that moment (`snap`:
  verdict, BUY/SELL scores, lean, price, 13-week %K, letters A–K, the week's signals), and how it has done since — $ and %, today, week,
  month, YTD and since start, per trade and for the whole simulation (`simTradeNumbers`, `simTotals`; unknown is null, never 0; a SELL that
  gains reads positive) — the panel shows ONE period at a time, picked from a selector (owner 2026-11-16; `simPeriod`, `sim_period_v1`), the detail window all five. "Simulate trade" in a stock's Strategies Chart write-up opens the form on that stock. **An option trade's line and clock (owner ruling P, 2026-12-24; rules file section 4):** a BOUGHT CALL stores `snap.line = { v, o, u, s, last, n }` beside the chart's readings (`simLineFor`: the option line at half the price paid, the underlying's price, the stock line 5% under it, the last day to hold = the 21st session, all from `LAYERS_RULES.optionsPlan`; the snap is free JSON, so no migration) — the form says it before the trade exists (`#simLineNote`, `simFormLine`; a put or a sold option says no line is kept), and "Simulate this call" in a card's Options plan block opens the form on the plan's contract. `simLineStatus` reads the option's and the underlying's prices and daily bars on every render (the underlying of a trade with a line is quoted too) and gives holds / line / clock with the earliest crossing (a stock that opens under its line is "sold at the open"; the opening day counts only by its close); the row prints it (`.sim-linel[data-state]`) and the write-up a "The line and the clock" box (`.sim-linebox`). A crossed line or a run-out clock wears the panel's accent, never the loss ink: it is a rule to act on, not P&L. Nothing closes a trade by itself. **A new trade sizes itself (owner 2026-11-16): about $100,000 of stock or about $10,000 of options at the entry price, the whole number of shares or contracts closest to it, never fewer than one and never more than 1,000,000 (`SIM_QTY_MAX`, the form's and `desk_028`'s limit)** (`simSizeQty`, `SIM_BUDGET` in `sim.js`; `simFormSize` and the `#simSize` line say what it is worth); a quantity the owner types is theirs and stays through a price change until stock/option is switched (pressing the kind already chosen is not a switch) or the form reopens. Private: owner only ("Only me,
  when unlocked"). Demo draws made-up trades; live reads its table — migration `desk_028_sim_trades.sql` (one table, no API privilege, four
  PIN doors through `desk_pin_who`, soft delete; proven by `tools/sim-trades-verify.sql` + `tools/sim-trades-check.py`, 16 mutants) was
  APPLIED 2026-11-15 (owner: "ok") through the connector as version `20261115212353`, the file's statements without its own `begin`/`commit`;
  its six function bodies read back md5-identical to the file, RLS on with no policy and no API-role table privilege, the anon key refused on
  the table and on `desk_sim_who` (`42501`). The probe was NOT run live: one of its test values (`'msft; drop'`) trips the connector's
  destructive-SQL detector, so a live run goes through a claude.ai chat (*Applying a migration* below); it passed on the scratch replay. The
  switch `DESK_SIM_LIVE` (`scripts/config.js`) is ON since; false takes the panel out of live with no deploy. Option prices come from
  `quote-proxy`, which takes an OCC contract since v21 (2026-11-16, below). A trade's DAILY bars (only the closes before a week,
  month or year began) are read once per New York day, its price (`info`) on every poll (dashboard review E5, 2026-12-09:
  `simQuote`'s `seriesDay`; a forced or failed read asks again; S85). Nothing in it is money the owner holds; never put a real holding in a fixture.
