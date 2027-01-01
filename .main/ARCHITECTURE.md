# Architecture map — claude.trading

Map only. Before editing anything below, read its topic file (all under `docs/architecture/` unless a
path is given); each one ends with the summary and the load-bearing rules that used to sit here.
Symbol → file table: `docs/architecture/README.md`. When behaviour changes, update the topic file in the same PR.

## Page shell
| Part | Topic file |
|---|---|
| `index.html` — markup (one `<main>`), the IBM Plex link, the tab icons (`icons/`), 4 stylesheets (`tokens.css`, house `components.css`, `legacy.css`, `layout.css`) and the scripts in layer order (below); one `?v=` token | `page-and-config.md` |
| `scripts/config.js` — `DESK_ACCOUNTS`, `DESK_DB` (empty url ⇒ demo), the live switches `DESK_LAYERS_LIVE`, `DESK_OPTIONS_LIVE`, `DESK_SIM_LIVE` | `page-and-config.md` |
| `scripts/data.js` — formatters, demo generator, trading-day calendar, mode, `deskFeed()`, lamps, stamps, `DESK_TZ`, `NYSE_HOLIDAYS` | `data-and-clocks.md` |
| `scripts/core/` — helpers that know no panel: `dom.js` (`el`, `svgEl`, `sparkline`), `busy.js` (`deskBusy`, the busy look of a pressed control), `modal.js` (`openModal` / `closeModal`), `live.js` (`liveJoin`, a screen left open updates itself), `state.js` (`DESK`), `tables.js` (`makeSortable`), `stamps.js` (`applyStamp`) | `page-and-config.md` |
| `scripts/panels/` — one panel per file, the largest in two or more; the files are named in the Panels table | the panel's file |
| `scripts/shell/` — what ties the panels together: `masthead.js`, `lock.js`, `poller.js`, `strip.js`, `boot.js` | the rows below |
| The feed poller and lamps (`shell/poller.js`: `renderAfterFetch`, `CLOSE_SETTLE_GRACE_MIN`) | `data-and-clocks.md` |
| The desk lock (`shell/lock.js`: `#deskLockScreen`, `#deskLockBtn`, `deskLockNow`, `DESK_UNLOCK_MS`) | `desk-lock.md` |
| The panel strip (`shell/strip.js`: `#panelStrip`, `wirePanelStrip`, `STRIP_PANELS`) | `panel-strip.md` |
| Desk row and page layout (`styles/layout.css`) | `desk-row-layout.md` |

## Panels
Files are under `scripts/panels/` unless a folder is given.

| Panel | Topic file |
|---|---|
| Accounts and positions (`accounts.js`); PIN unlock, passphrase change (`shell/lock.js`) | `desk-row-layout.md`, `desk-ask-and-cron.md` |
| Markets window (`markets.js`: `renderMarkets()`) and "Refresh now" (`shell/poller.js`: `#refreshNowBtn`) | `markets-window.md` |
| News, and the topic box's AI cleanup (`news.js`: `wireNewsTopic`, `ensureNewsInterp`, `paintNewsNote`) | `edge-feeds-and-heatmap.md` |
| Ask the desk (`ask.js`: `renderAsk`, `askTier*`, model switch, sources, timestamps) | `desk-ask-and-cron.md` |
| Economy (`economy.js`: `renderEcon`, axes; `economy-big-chart.js`: `econBig`; `economy-feeds.js`: `refreshEcon`, live yields, futures rows, 1D/1W; `deskEcon()` is in `data.js`) | `economy-panel.md` |
| Strategies Chart (ex-Layers Heat Map; code keeps `layers` / `ly-`): the rules `scripts/layers.js`, `scripts/layers-worker.js`; the panel `strategies.js`, `strategies-feed.js`, `strategies-card.js`; `#layersPanel` | `strategies-and-signals.md`; rules: `specs/layers-heat-map/LAYERS_HEAT_MAP.md` |
| Trading signals (`signals.js`: `#sigPanel`, `sg*`, `layersSignalHistory`) | `strategies-and-signals.md` |
| Gauges (`gauges.js`: `#gaugesPanel`, `gg*`; the sums `layersGauges`, `LAYERS_GAUGES` in `scripts/layers.js`) | `strategies-and-signals.md` |
| Evidence cards on hover (`strategies-evidence.js`: `#layersTip`, `layersPic*`, `lyPicSvg`, `lyHoverOn`) | `strategies-and-signals.md`; `specs/strategies-evidence-card/` |
| Trades: simulated trades, and the real positions read against the account limits (the sums and checks `scripts/sim.js`; the panel `sim-trades.js`, `#simPanel`) | `sim-trades.md` |
| Stochastic charts — symbol rail (`charts-rail.js`: `renderWbSidebar()`, the POSITIONS / SYMBOL / ROSTER columns) | `charts-rail-and-slots.md` |
| Stochastic charts — panes (`charts-panes.js`: `renderCharts`, `drawPane`; `charts-core.js`: settings, slots, loading; `charts-controls.js`: wiring) | `charts-panes-and-stochastics.md` |
| Extended hours and day-% (`cfg.daily.ext`, `graftTodayBar()`) | `extended-hours-and-day-pct.md` |
| Watchlists — rendering, placement, `#wlTf` (`watchlists.js`) | `watchlists-panel.md` |
| Watchlists — roster storage and writes (`watchlist-edit.js`: `wlMutate()`; `desk_watchlists`, `desk_014`; split is in `watchlists.js`) | `watchlist-roster-and-writes.md` |
| Watchlists — quick add, remove (`watchlist-edit.js`), detail window (`symbol-detail.js`) | `watchlist-detail-and-quick-edit.md` |
| Heatmap (`heatmap.js`; `desk-heatmap`, three universes) | `edge-feeds-and-heatmap.md` |

## Server, data and tools
| Part | Topic file |
|---|---|
| Public feeds `desk-market`, `desk-heatmap`, `desk-charts`, `desk-news`, `desk-maps`, `quote-proxy`; `desk-probe` (deleted) | `edge-feeds-and-heatmap.md` |
| `desk-ask`, `desk-ibkr-sync`, `desk-cron-ask`, the PIN functions | `desk-ask-and-cron.md` |
| `desk-econ` | `economy-panel.md` |
| `desk-layers`, `desk-options` | `layers-and-options-feeds.md`; the `desk-layers` load-bearing rule is in `strategies-and-signals.md` |
| Deploying an edge function (approval, `verify_jwt` flags, every deploy record and rollback target) | `deploy-records.md` |
| `supabase/migrations/` (which were applied how, revert lines, probes) | `migrations.md` |
| `config/*.json` rosters; the third-party embeds (removed) | `config-and-widgets.md` |
| `tools/` (gate checks, probes, mutant harnesses, `tools/unit/`) and `specs/` | `tools-and-specs.md` |
| The morning scan (`tools/watchlist-scan.mjs`; paused) | `morning-scan.md` |
| The stochastic investing doctrine | `strategies/` |
| One-page orientation | `README.md` |
