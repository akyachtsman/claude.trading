# Architecture map — claude.trading

Map only. Before editing anything below, read its topic file (all under `docs/architecture/` unless a
path is given); each one ends with the summary and the load-bearing rules that used to sit here.
Symbol → file table: `docs/architecture/README.md`. When behaviour changes, update the topic file in the same PR.

## Page shell
| Part | Topic file |
|---|---|
| `index.html` — markup (one `<main>`), the IBM Plex link, 4 stylesheets (`tokens.css`, house `components.css`, `legacy.css`, `layout.css`) and 5 scripts (`config.js`, `data.js`, `layers.js`, `sim.js`, `app.js`), in that order; one `?v=` token | `page-and-config.md` |
| `scripts/config.js` — `DESK_ACCOUNTS`, `DESK_DB` (empty url ⇒ demo), the live switches `DESK_LAYERS_LIVE`, `DESK_OPTIONS_LIVE`, `DESK_SIM_LIVE` | `page-and-config.md` |
| `scripts/data.js` — formatters, demo generator, trading-day calendar, mode, `deskFeed()`, lamps, stamps, `DESK_TZ`, `NYSE_HOLIDAYS` | `data-and-clocks.md` |
| `scripts/app.js` — all rendering and interactions; by panel below | the panel's file |
| The feed poller and lamps (`renderAfterFetch`, `CLOSE_SETTLE_GRACE_MIN`) | `data-and-clocks.md` |
| The desk lock (`#deskLockScreen`, `#deskLockBtn`, `deskLockNow`, `DESK_UNLOCK_MS`) | `desk-lock.md` |
| The panel strip (`#panelStrip`, `wirePanelStrip`, `STRIP_PANELS`) | `panel-strip.md` |
| Desk row and page layout (`styles/layout.css`) | `desk-row-layout.md` |

## Panels
| Panel | Topic file |
|---|---|
| Accounts and positions; PIN unlock, passphrase change | `desk-row-layout.md`, `desk-ask-and-cron.md` |
| Markets window and "Refresh now" (`renderMarkets()`, `#refreshNowBtn`) | `markets-window.md` |
| News, and the topic box's AI cleanup (`wireNewsTopic`, `ensureNewsInterp`, `paintNewsNote`) | `edge-feeds-and-heatmap.md` |
| Ask the desk (`renderAsk`, `askTier*`, model switch, sources, timestamps) | `desk-ask-and-cron.md` |
| Economy (`renderEcon`, `refreshEcon`, `deskEcon()`, live yields, futures rows, 1D/1W, axes, the big chart `econBig`) | `economy-panel.md` |
| Strategies Chart (ex-Layers Heat Map; code keeps `layers` / `ly-`): `scripts/layers.js`, `scripts/layers-worker.js`, `#layersPanel` | `strategies-and-signals.md`; rules: `specs/layers-heat-map/LAYERS_HEAT_MAP.md` |
| Trading signals (`#sigPanel`, `sg*`, `layersSignalHistory`) | `strategies-and-signals.md` |
| Evidence cards on hover (`#layersTip`, `layersPic*`, `lyPicSvg`, `lyHoverOn`) | `strategies-and-signals.md`; `specs/strategies-evidence-card/` |
| Simulated trades (`scripts/sim.js`, `#simPanel`) | `sim-trades.md` |
| Stochastic charts — symbol rail (`renderWbSidebar()`, the POSITIONS / SYMBOL / ROSTER columns) | `charts-rail-and-slots.md` |
| Stochastic charts — panes (`renderCharts`, `drawPane`, stochastics, price tab, grips) | `charts-panes-and-stochastics.md` |
| Extended hours and day-% (`cfg.p3.ext`, `graftTodayBar()`) | `extended-hours-and-day-pct.md` |
| Watchlists — rendering, placement, `#wlTf` | `watchlists-panel.md` |
| Watchlists — roster storage and writes (`desk_watchlists`, `wlMutate()`, `desk_014`, split) | `watchlist-roster-and-writes.md` |
| Watchlists — quick add, remove, detail window | `watchlist-detail-and-quick-edit.md` |
| Heatmap (`desk-heatmap`, three universes) | `edge-feeds-and-heatmap.md` |

## Server, data and tools
| Part | Topic file |
|---|---|
| Public feeds `desk-market`, `desk-heatmap`, `desk-charts`, `desk-news`, `desk-maps`, `quote-proxy`; `desk-probe` (deleted) | `edge-feeds-and-heatmap.md` |
| `desk-ask`, `desk-ibkr-sync`, `desk-cron-ask`, the PIN functions | `desk-ask-and-cron.md` |
| `desk-econ` | `economy-panel.md` |
| `desk-layers`, `desk-options` | `layers-and-options-feeds.md`; the `desk-layers` load-bearing rule is in `strategies-and-signals.md` |
| Deploying an edge function (approval, `verify_jwt` flags, every deploy record and rollback target) | `deploy-records.md` |
| `supabase/migrations/` (which were applied how, revert lines, probes) | `migrations.md` |
| `config/*.json` rosters; `config/widgets.json` (empty) | `config-and-widgets.md` |
| `tools/` (gate checks, probes, mutant harnesses, `tools/unit/`) and `specs/` | `tools-and-specs.md` |
| The morning scan (`tools/watchlist-scan.mjs`; paused) | `morning-scan.md` |
| The 10 AM trading-signal push (`tools/signal-alert.mjs`; dropped, unused) | `signal-alert.md` |
| The stochastic investing doctrine | `strategies/` |
| One-page orientation | `README.md` |
