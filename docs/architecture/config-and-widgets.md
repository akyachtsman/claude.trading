# Owner-editable config and retired widgets

`config/news-feeds.json`, `config/chart-watchlist.json`, `config/map-filters.json` and the third-party embeds (retired 2026-08-07; their loader, markup and `config/widgets.json` removed 2026-12-25 — what follows about them is history).

- `config/news-feeds.json` / `config/chart-watchlist.json` /
  `config/map-filters.json` — owner-editable rosters read by the edge
  functions at runtime (watchlist NEVER derived from holdings — public repo).
  **`chart-watchlist.json` did not exist until 2026-08-06** — it 404'd from the
  day `desk-charts` shipped, so the documented owner-editable roster was inert
  and every sweep silently used the code's `DEFAULT_WATCHLIST`. It was created
  holding EXACTLY those 25 defaults, so publishing it changed no behaviour; it
  is now the live roster and editing it takes effect. Four things bound an
  edit: it must be a **bare JSON array of strings** (the loader's own
  predicate — an object wrapper is rejected and falls back to the defaults,
  which is also why the file carries no `_note` like its neighbours); symbols
  are trimmed/upper-cased/**deduped** then **capped at 40** (the cap is what
  bounds upstream fan-out, and answers the old security-review finding that the
  roster length was unbounded); `rosterCache` holds it for **1 hour**, so an
  edit is not immediate; and `MIN_COVERAGE` 0.6 means a roster padded with
  tickers that don't resolve can fail the whole panel to `ok:false`.
  **The heatmap's ETF cut no longer reads this roster at all** (2026-08-06) —
  it is its own `desk-heatmap` universe; see that entry below. Until then the
  cut was built client-side out of the `desk-charts` payload, so an ETF got a
  tile only if the charts workbench happened to carry its 800-bar series, and
  the two rosters were coupled for no reason other than that.
- **News: CNBC is read from `search.cnbc.com`, not `www.cnbc.com` (owner 2026-10-11: "if you go to CNBC, today's news, that's what's most important").**
  The roster's first feed had been `https://www.cnbc.com/id/100003114/device/rss/rss.html`, which answers a server `403 Access Denied`
  (the same bot protection that refuses the live yields' quote API to servers), so `desk-news` dropped it without a word —
  a failed feed is skipped, the others still fill the panel — and the News panel ran on MarketWatch's top stories (which include
  evergreen personal-finance columns) and the St. Louis Fed blog alone. The same "US Top News and Analysis" feed on
  `https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=100003114` answers 200 with today's headlines (verified
  2026-10-11 with `desk-news`'s own user-agent). Merging the roster edit IS the change (the function re-reads `config/news-feeds.json`
  from Pages, cached up to an hour); no deploy. `desk-news`'s built-in `DEFAULT_FEED_CONFIG` still names the old address; it applies only
  when the roster cannot be read at all, and fixing it needs a `desk-news` deploy (owner approval). If CNBC ever refuses the search host
  to Supabase too, the panel is back to its two other sources, with no error: check a live `desk-news` reply for `src: "CNBC"` rows.
  **That happened: found 2026-12-28** (a live reply carried no CNBC row, and the news watch's five `search.cnbc.com` feeds gave nothing).
  The roster's four CNBC entries are now Google News searches of the site (`site:cnbc.com`, the endpoint the topic box uses, which
  answers the server): top, finance, investing, earnings. Their `src` is `Google News`, and `parseFeed` gives each row its publisher's
  name from the title, so the rows still read `CNBC`. A search returns its rows by relevance, not by time, and the first 15 are taken:
  the newest CNBC story is not guaranteed to be among them. The share and the item ids below describe the roster as it was until then.
  **Majority CNBC (owner 2026-10-11: "Can we do majority CNBC?")**: the roster carries FOUR CNBC sections (Top News `100003114`, Finance
  `10000664`, Investing `15839069`, Earnings `15839135`, each probed 200 with 30 items, all labelled `CNBC`) and `maxItems` is 30. The panel is
  newest-first across every feed (each feed contributes the first 15 items in ITS OWN order, titles deduped, `dedupeRank`), so CNBC's share is
  whatever it publishes more of. Simulated against a live reply on a Sunday, the slowest day: 20 of the top 30 (66%) were CNBC, MarketWatch the
  other 10; at 20 items it was only half, which is why the list grew. Weekdays should run higher. It is NOT a guarantee, for two reasons.
  (1) Rows for HELD STOCK tickers (`perTicker`, up to 3 per symbol from Yahoo/Google News) sort AHEAD of every general feed (`heldFirst`) and take
  slots before `maxItems` applies, so an account holding six to eight stocks would leave only 6-12 of 30 slots to the general feeds (Codex, PR #322).
  (Since 2026-12-29 those tickers are the ones the unlocked page sends, not read by the function.) On 2026-10-11 there were none: a forced live sweep returned 20 rows with no chip, because the held names are options and the held-ticker
  pattern (`/^[A-Z.]{1,6}$/`) skips an OCC symbol. (2) The mix follows what each source publishes. A hard share needs a per-source cap or a reserved
  slot count in `desk-news` (a function change and deploy, owner approval); setting `perTicker.enabled` to `false` would also do it, at the cost
  of the held-name news. `desk-news` keeps at most 8 general feeds (7 are used).
- `config/widgets.json` — **EMPTY as of 2026-08-07 (owner ruling): both embeds
  are retired and the desk now runs NO third-party vendor JS at all** — the page
  carries zero iframes. The FRED "Economy at a glance" widget was replaced by
  FRED + St. Louis Fed RSS in `config/news-feeds.json`, which puts the same macro
  material in the News panel's own row idiom; the TradingView **economic
  calendar** went with it and has no replacement — upcoming-release visibility
  is simply gone, which the owner chose knowingly. Two things matter for anyone
  re-adding a widget. **An empty roster now means "none", not "use the
  defaults"**: the loader tested `Array.isArray(cfg) && cfg.length`, so `[]` was
  indistinguishable from a missing file and silently restored the built-in pair —
  there was NO way to turn the embeds off from config. It now tests
  `Array.isArray(cfg)` alone, so a valid array is authoritative whatever its
  length and only a fetch/parse failure falls back to `WIDGET_DEFAULTS`. And the
  file is a **bare JSON array**, so like `chart-watchlist.json` it can carry no
  `_note` — there is nowhere to put one without a loader change. The machinery
  below was removed 2026-12-25 (git history has it, last in `scripts/app.js`).
  Historical, and still the contract if one returns: a roster of embedded
  third-party
  widgets from TWO providers — **TradingView** (economic calendar) and **FRED**
  (`fred-glance` = the St. Louis Fed "Economy at a glance" widget). Each is
  rendered by `loadWidgets()` as a bare sandboxed **cross-origin** iframe
  (`widgetFrameSrc` builds a `tradingview-widget.com` URL for TV widgets, or the
  provider URL for `fred-glance` — `spec.src` overrides for a configure-generated
  FRED set). (The TradingView **ticker tape** — the former `slot:'strip'` widget
  — was removed 2026-07-16; its symbols became half-size market-strip tiles fed
  by `desk-market`, owner ruling. That strip is gone too as of 2026-07-29 — see
  the Watchlists panel below.) Widgets render — panel-less, captionless — in
  the compact left-packed **`#acctWidgets` row inside the Accounts section**,
  directly under the account cards, sized by per-spec `width`/`height`
  (both 245×305 — matched to the half-width account cards they stack under,
  owner ruling 2026-07-16; the two former widget panels were removed the same
  day). Everything third-party is above the fold now, so
  ALL frames hydrate on **first user interaction** (a scroll-observer would
  run vendor JS on paint and trip the S1 gate). One shared static stamp under
  the row ("TradingView + FRED · live · sandboxed from the desk") replaces the
  former per-panel lamps; CSS hides row + stamp when nothing renders. Read
  CLIENT-side (`fetchPublic`), not by an edge function. Mode-independent (live
  external data in demo + live).

## From `CLAUDE.md` (moved verbatim 2026-12-13)

The map summary and load-bearing rules that `CLAUDE.md` carried for this topic until the one-layout move (claude.directives #529).

### Map summary

- `config/news-feeds.json` / `config/chart-watchlist.json` / `config/map-filters.json` —
  owner-editable rosters read by the edge functions at runtime (watchlist NEVER derived from
  holdings — public repo). `chart-watchlist.json` is a bare JSON array, deduped, capped at
  40, cached 1 hour.
  → details: `docs/architecture/config-and-widgets.md`
- `config/widgets.json` — **EMPTY as of 2026-08-07 (owner ruling)**: the desk runs NO
  third-party vendor JS and carries zero iframes. The embed machinery (`loadWidgets()`), its markup and
  the file itself were removed 2026-12-25.
  → details: `docs/architecture/config-and-widgets.md`

### Load-bearing rules

- `config/chart-watchlist.json` is a bare JSON array (no `_note`), deduped, capped at 40, cached 1 hour. → `config-and-widgets.md`

