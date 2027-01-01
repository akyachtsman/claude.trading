# Testing — claude.trading

The full scenario table (what each verifies, its failure indicators, its mutants):
`docs/testing/scenarios.md`. Read a scenario's row there before changing it or what it guards.

## UI Test Configuration
Read by `ui-tester` and the Playwright kit at runtime.
| Key | Value |
|---|---|
| App URL | `https://akyachtsman.github.io/claude.trading/` (demo state: append `?demo=1` for deterministic data) |
| Valid test credential | repo secret `TEST_AUTH_CREDENTIAL`, read from the ENVIRONMENT only (name only — never commit the value; never scraped from a file); when unset S2/S10/S15–19 SKIP |
| Invalid test credential | `000000` |
| `grep-invert` input on the `qa` caller | Regex of scenario titles to exclude. `qa.yml` passes `live only` for the PR run (S10/S11/S14 need the live backend and run in `qa-live.yml`); `shared-qa.yml` exports it to its UI job as `GREP_INVERT`, and `playwright.config.js` turns that into `grepInvert` |
| Primary nav button | `Load` (charts-workbench symbol loader) |
| Primary content selector | `.account .hero-number` |
| Nav cards | n/a — single-page dashboard (panels: Accounts, Markets, Heatmap, Stochastic charts, Ask the desk, News, Economy) |
| Playwright test directory | `.github/scripts/ui-tests` |
| Key selectors | lock form: `#accountGrid .panel-lock .lock-form input.legacy-input` + button `Unlock` (scope it: the Ask composer is also a `.lock-form`) · error: `.panel-lock .lock-error` (always scope it: `.lock-error` is shared by every modal) · lamps: `#newsLamp #askLamp #mktLamp #econLamp` · chart: `#wbChart` · Markets chart: `#mktChart` · news rows: `.news-row` |

## How the suite runs
- One scenario per row, numbered from S5, beyond the generic S1–S4 and NAV / CTRL / ENTRY / DISMISS.
- Where a scenario lives (`.github/scripts/ui-tests/tests/`): the generic ones in `app.spec.js`; every other in the
  spec file of its panel (`accounts`, `ask`, `charts`, `charts-rail`, `charts-symbols`, `economy`, `economy-yields`,
  `gauges`, `heatmap`, `markets`, `news`, `shell`, `signals`, `sim-trades`, `strategies`, `watchlists`), or in `busy`
  (the pressed and the busy look, which every panel shares). A new scenario goes in
  its panel's file and takes the next free number. Fixtures and the helpers two files share are in `lib/desk.js`; a
  helper one file uses stays in that file. Every spec file imports `test` from `lib/desk.js`, never from
  `@playwright/test`. `tools/unit/ui-specs.test.mjs` holds this (ids unique, the import, 150 KB a file).
- Live-gated rows skip while `DESK_DB` is empty. S10/S11/S14 run for real only in `qa-live.yml`; the
  deploy-triggered `qa-live.yml` run is only the `live only` scenarios (`grep` in `playwright.config.js`);
  a manual dispatch runs everything against the deployed site.
- S11 runs on the `desktop` project only: every wrong PIN counts toward the desk-wide lockout.
- The worker fixture `webkitTurn` in `tests/lib/desk.js` makes a WebKit worker wait until no other WebKit worker of the
  run is alive (`tests/lib/turn.js`): the tablet and iphone projects never run side by side. Keep it worker-scoped.
- The auto fixture `pinGuard` in `tests/lib/desk.js` answers every live-backend request carrying a PIN other than
  `TEST_AUTH_CREDENTIAL`, lets only S11's one miss through, and fails a scenario whose fake PIN reaches a
  real server. Never remove it or widen its exception. It answers a feed's fake PIN with a 503, because a 401 locks the page. The `layersFeedStub` fixture keeps every other
  scenario off the real `desk-layers`.
- DISMISS sweeps the first 30 buttons and runs `fitProblems()` on each overlay (a check over its 2 s cap is
  a `fit-budget` note); it skips on the PIN-gated desk without a credential, so S48 carries the fit check
  over all nine dialogs unconditionally. S48 and S77 retry a fit check once, warm (`fitChecked()`).
- S15–S19 are OPT-IN (`RUN_ASSISTANT_TESTS=1` plus the live and auth gates): each spends a real
  `desk-ask` call; 180 s timeout; never in normal CI.
- `blockRosterWrites` keeps every live sweep (S3, NAV, CTRL) from writing the roster, the model tier,
  the system prompt or the schedules.
- The S1/S3 console allowlist is ONE shared block at the top of `tests/lib/desk.js` (`FEED_ORIGIN`,
  `FEED_CORS`, `BENIGN_CONSOLE`, `benignCors`); every listener calls `benignCors`; never restate it,
  never widen it beyond the feed origin, `OPTIONAL_FEED` and `OPTIONAL_FEED_CHARTS`.

- `.agent-reports/playwright-results.json` and `screenshots/` are gitignored and regenerated per run; never commit them.

## Sandboxed local runs
Every sandbox's facts, the browser ladder and the wrapper config: the shared `.main/CLOUD_FACTS.md` and
`.main/testing/SANDBOX_RUNS.md`. This project's own (measured 2026-10-25):
- S1/S3 fail locally on the proxy's MITM CA (S1 passes with `--ignore-certificate-errors`); S2/S10/S14 on
  Supabase being unreachable.
- Overlay scrollbars reserve no width here, so S40's classic-scrollbar residual cannot be reproduced.
- Where WebKit does launch it is slow, and S26 (iphone), S42 and S45 (tablet) have failed on an untouched base: a red
  local WebKit run is a question for CI, not a verdict.
- Keep run output out of the tree: set `PLAYWRIGHT_JSON_OUTPUT_FILE` and `--output` to a scratch path.

## Scenarios (one line each)
| # | Guards |
|---|---|
| S5 | Demo lamps: every panel lamp reads Demo; none LIVE, LOCKED or STALE |
| S6 | Positions sort: a header sorts the whole column both ways and flips `aria-sort` |
| S10 | Locked → PIN → unlocked desk renders accounts (live only) |
| S11 | Wrong PIN: error shown, desk stays locked, nothing stored or leaked (live only, desktop only) |
| S12 | Charts workbench: three panes, header bars paired with their panes, controls, extended hours on the Daily one only |
| S13 | Heatmap: collapsed start, map filter cuts, live universes disabled in demo, every banded ETF a tile |
| S14 | Live-feed canary: desk lamp LIVE or EOD (STALE only inside the close-settle grace with a live poller) (live only) |
| S15–S19 | Assistant memory, research, live data, advice posture, Clear (opt-in, live) |
| S20 | Watchlist chart timeframe: 7 spans, redraw, persisted |
| S21 | Watchlist quick add and double-click remove; no write control in demo; junk refused |
| S22 | Quick edits resolve the right band (`wlPick`) |
| S23 | Extended hours: named ETF proxy lines, sector after-hours, heatmap `extPct` sometimes absent |
| S24 | A failed accounts load keeps the desk authenticated |
| S25 | Long-term candles colour by the weekly stochastic crossover |
| S26 | Watchlist drag to arrange: one write per drop, reading-order slots, page-edge scroll |
| S27 | Watchlist tile shape: size, order, length tiers, no clipping, no session badge |
| S28 | Charts quote expires by age |
| S29 | Scheduled asks: ids kept on save, cadence controls, 10-row cap, dirty warning |
| S30 | Watchlist writes carry the read version through the PIN doors |
| S31 | Create and delete a whole list; delete gated on the lock |
| S32 | Interrupt a question: Stop, composer enabled, stopped note |
| S33 | Verify toggle: sent on the wire, disarms after an answer, kept on failure |
| S34 | Long-term steady candle colour |
| S35 | Symbol detail window; double-click reaches removal; drag opens nothing |
| S36 | Sticky Long and Short spans; settings saved under the old pane numbers carry over |
| S37 | Last-price tab: all three panes, one price, unchanged on pan |
| S39 | Volume average over the full window |
| S40 | Charts rail: three 54px columns, head controls, ticker tiers, roster picker |
| S41 | Each watchlist is one band, its tiles wrapping below |
| S42 | Watchlist bands never scroll sideways; no overscroll-behavior; no paging |
| S43 | News row dating |
| S45 | Symbol column: 100 permanent slots, edit gestures, keyboard |
| S46 | Heatmap label halo painted (rendered check) |
| S47 | Heatmap labels reach the screen (advisory pixel check) |
| S48 | Dialogs trap focus, close on Escape, return focus, fit the screen |
| S49 | Unknown day-% renders a dash and sorts last |
| S50 | Heatmap follows its period |
| S51 | Markets chart follows the poll and names the leg that is down |
| S52 | News topic cleaned, matched and shown honestly |
| S53 | Rail height follows its layout |
| S54 | Accounts at the bottom, side by side; Economy column width |
| S55 | Economy panel: rows, colours, axes, spans, poller |
| S56 | Live yield rules and NOT LIVE |
| S57 | Live yields from CNBC, NOT LIVE when not real time |
| S58 | Economy 1D: the yields' intraday bars |
| S59 | Ask the desk open to visitors (the client side) |
| S60 | One PIN locks the whole desk, tab only, an hour (live only) |
| S61 | Split a wrapped list's excess into a real list |
| S62 | Watchlist sort keys |
| S63 | Futures rows: WTI crude oil and natural gas |
| S64 | Stochastic rail: drag a stock, open a slot |
| S65 | Economy 1W: bars, not six dots |
| S66 | Entry box pushes in at the top; the header Load box only charts |
| S67 | Delete a symbol from the SYMBOL column |
| S68 | The POSITIONS column |
| S69 | The Ask panel's model switch |
| S70 | Sources under an answer are collapsed |
| S71 | Every SMA line in its own colour |
| S72 | A replayed answer names its model |
| S73 | Every answer says when it came in |
| S74 | A short-history strip draws a PARTIAL dashed line |
| S75 | News topic AI cleanup (the panel's side) |
| S76 | The resize-grip pills sit on a row of their own |
| S77 | The Load box ticker list fits the screen; no touch-action lock |
| S78 | The 1-minute Markets poll starts at the bell |
| S79 | Low-risk UI fixes (titles, after-hours line, presets, axis labels) |
| S80 | Audit fixes I8/I9/I10 (sideways wheel, detail loading, thrown save) |
| S81 | Change the desk PIN to a passphrase (live only) |
| S82 | The Strategies Chart's three decks |
| S83 | The Layers and options feeds (live) |
| S84 | The ROSTER column edits its watchlist |
| S85 | Simulated trades |
| S86 | Trading signals |
| S87 | The panel strip; panels start beside Markets and News; heatmap read only when open |
| S88 | An Economy chart opens big: crosshair, zoom, its own span; closing leaves the panel as it was |
| S89 | Real positions and simulated trades on one Real / Sim switch: REAL or SIM, boxed and flagged past a limit, re-read on the poll |
| S90 | Gauges: one big buy-or-short gauge over a small gauge for every reading |
| S91 | The desk lamp before the open: a feed already carrying today's date reads EOD on the last close, never STALE |
| S92 | The news line above the gauges scrolls slowly through every event, a short list too |
| S93 | Today's headlines run after the events on the news line, marked as headlines and never as threats |
| S94 | The browser tab icon: every icon the page names loads and shows its green and red arrows at its own size |
| S95 | The news line and an open list keep the keyboard's place, and a watch with no list says so on the line |
| S96 | A click on the news line lists all the news, one short paragraph an item; the News watch dial keeps its write-up |
| S97 | The news is asked for with the tickers held, the sweeps with the PIN; a refused PIN locks the tab and is not sent again |
| S98 | A hand-loaded chart follows the day; a 5-minute move is never the day's change; round-the-clock maps lamped by age |
| S99 | An expired simulated option closes at its value on the expiry day; a split adjusts the shares and the entry price |
| S100 | Watchlists: every button that waits is busy from the press while its request is held, sends once, comes back with the error beside it |
| S101 | The same for the simulated trades: open, sell a part, close, remove |
| S102 | The same for Ask, its two settings windows, the lock and passphrase forms, and Refresh now |
| S103 | A chart lookup, a news search and the heatmap's first opening say they are loading on the press; a failure says so |
| S104 | Every kind of control sinks in while it is held, on light and dark panels, and nothing beside it moves |
| S105 | An answer never closes, frees or fails what a newer press started |
| S106 | With no answer until the time limit every button comes back and says so, and a late answer is still shown |
| S107 | An act that went through with its answer lost is said to be done when pressed again, and is never done twice |
| S108 | A trade opened, part sold, closed or removed on another device shows by itself, in its open window too; one sale is taken once |
| S109 | The broker's import shows on Accounts, the charts' column and the limits by itself, and the panel stays as it was left |
| S110 | Watchlists, the Ask conversation, its model and an open symbol window follow another device by themselves |
| S111 | The scheduled questions and the assistant's instructions refuse a save from an older window, and know their own lost one |
| S112 | An update waits for the hands on the screen, gives way to the person's own request, survives failures, and locks when access ends |
| S113 | A lost act is still known after another one, and a late answer never undoes or repeats anything |

## AI answer check
`tools/ai-answers/` asks the app's own committed AI code (desk-ask, desk-news) a fixed set of questions with the real models,
marks the answers by program and by a second model, and reports. Change nothing on its word alone: read the answers.
- Costs money, so it is no part of QA and no routine: run it only when the user asks.
- Inputs are made up or public; accounts, saved questions and the stored prompt are never read. It uses the committed prompt
  (`config/prompts/system-prompt-2026-08-05-proposed.md`), which can lag the stored one.
- Run: `node tools/ai-answers/seal.mjs keygen <dir outside the repo>`, dispatch `ai-answers.yml` on `main` with the printed key as
  `seal_to` and plan `check` (free), then `small`, then `full` (or `fixes`: only what the last change touched, listed in `run.mjs` → `PLANS`); results are the run's neutral check runs on its commit, joined in
  order and opened with `seal.mjs open`.
- Stops: each run at its `cap`; all runs ever at `TOTAL_LIMIT_USD` (`budget.mjs`), every run counted at its full cap, or at its lower figure in `COUNTED_AT`.
- Its own checks: `tools/unit/ai-answers.test.mjs`. A new question goes in `cases.mjs`; a new model needs its price in `budget.mjs`.
