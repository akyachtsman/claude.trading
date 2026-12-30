# Edge feeds, heatmap universes and quote-proxy

The anon-callable feed functions (`desk-market`, `desk-news`, `desk-heatmap`, `desk-charts`, `desk-maps`) and `quote-proxy`, including the hoisted-formatter fix for the 546s (`supabase/functions/`; scenarios S13, S14).

- `supabase/functions/` — versioned sources of the edge-function data layer
  (deployed only to the dedicated project). Anon-callable public feeds:
  `desk-market` (Stooq→Yahoo tiles + FRED 10Y for the core 6, plus
  Bitcoin/Gold/US Dollar as **best-effort** extras — a flaky extra drops only
  its tile, never gating the core; owner request 2026-07-16), `desk-heatmap` (Nasdaq
  screener→Yahoo; the small-cap cut Yahoo's screener only), `desk-charts` (watchlist OHLC), `desk-news`
  (holdings-first RSS), `desk-maps` (Crypto/Futures/World cuts) — all
  session-aware cached + single-flight.
  **`desk-news` takes an owner-typed `topic`** (the box above the News panel,
  owner request 2026-08-14), and **a topic REPLACES THE WHOLE SWEEP** — general
  wire AND the per-ticker holdings lookups — rather than only the general feeds.
  The first cut kept the holdings lookups running, reasoning that dropping news
  about a position was the worse surprise; the owner's report (2026-08-17,
  typed one held ticker and saw three headlines for another above it) settled it the other way,
  because those rows are ranked holdings-first and so land at the TOP, leaving
  the panel not showing what its own box says it shows. The tickers held are
  still marked, but only to CHIP a row that names one — `dedupeRank`'s `heldFirst` is
  false under a topic, so ordering is pure recency. Two things follow. A topic
  that matches nothing is a **successful empty result**, not a thrown error:
  throwing lamps the panel STALE and keeps the last good render, which would
  leave the PREVIOUS topic's headlines sitting under the new topic's name. And
  the empty state names the topic, read from the payload's echoed `topic`
  (`DESK.data.newsTopic`) rather than the input box, which holds what is being
  typed now. The topic is sanitised server-side (`cleanTopic`, 60 chars,
  bounded character set) before it reaches an upstream URL, and cache +
  single-flight are keyed by it, capped at 8 slots.
  **The held tickers come from the caller (2026-12-29).** `desk-news` reads no account: a public reply
  is never shaped by private data. The unlocked page sends its own
  largest eight stocks as `tickers` (`newsHeldTickers`, only once the PIN door has answered with the accounts;
  `newsHeldChanged` asks again then), honoured from the site's Origin only, never logged, and part of the cache key. A
  request without them gets the general wires and no chip.
  **`quote-proxy` tells a refusal from an unknown symbol (2026-12-29).** Yahoo's 404 or an empty answer is a 404 ("check
  the ticker", kept 30 s); a 429, 401/403, 5xx or no crumb is a 502 ("try again", never kept).
  **`desk-heatmap` serves THREE universes** — `sp500` (default), `r2k`, and
  **`etf`** (added 2026-08-06). The ETF cut used to be assembled CLIENT-side by
  `buildEtfHeatmap()` out of the `desk-charts` payload, which meant an ETF got a
  tile only if the charts workbench happened to carry its 800-bar OHLCV series.
  It did not for 15 of the banded names, so the map drew **25 of 40** for its
  whole life — 20 in their proper bands plus 5 (KRE TLH UUP FXI INDA) swept into
  a catch-all `'ETFs'` bucket by `cats[sym] || 'ETFs'`, which is what kept the
  mismatch invisible. Re-sourcing it is a ~**800× data reduction**: the panel
  needs about six numbers per tile, which cost ~36 KB/name off the charts
  payload and ~46 bytes/name off the period sweep. Four things are load-bearing:
  the roster IS its grouping (`map-filters.json` → `etfCats`, read by BOTH
  sides), so a symbol can never be charted without a band or banded without
  being charted — the drift that caused this; tiles are sized by **dollar
  volume** (`last × averageDailyVolume3Month`, added to the shared `quoteBatch`
  fields) because an ETF has no market cap, and a missing volume falls to an
  area floor rather than dropping the tile; the five orphans were **added to
  `etfCats`** rather than let vanish (a strict rebuild would have shown 35 and
  silently lost 5 the owner could see — `UUP` in *Commodities* is the one
  judgement call, the rest are unambiguous); and the cut **lost its free pass on
  the period dropdown** — it used to compute 1W/1M/YTD from chart bars so could
  always answer, and now reads them off the shared sweep like every other cut,
  so it must be gated on `datasetHasPeriods` or picking 1M paints an empty map.
  40 names is one quote batch and one sweep nudge (160), so unlike the stock
  universes this one converges on its first call. The screener is NOT a fallback
  here (it lists common stocks, not funds); a crumb failure degrades to the 5-day
  spark, losing only the weighting, so every tile hits the floor together and the
  map stays readable.
  **r2k is built from Yahoo's screener alone (2026-12-29).** Nasdaq's stock list, its
  source until then, refuses requests from programs, and nothing stood behind it, so the
  map had no data. `yahooScreener` reads 18 pages of 250, biggest cap first (US region,
  exchanges NMS NYQ NGM NCM ASE), each starting 200 after the last: Yahoo's order moves a few
  places between pages, and pages laid end to end lost about 30 companies a read; in the 4 bounded lanes under one 15s deadline; roster,
  cap, sector, industry, day-% and after-hours come in the same rows, so nothing is
  overlaid. **Every page or none**: a missing or short page would move every company below
  it up 200 ranks, so a page is asked twice and then the read fails and the last good map
  stays. `screenerCompanies` keeps ONE row per company (share classes carry one `longName`;
  the most traded stands; a row with no `longName` is its own company) and drops
  preferreds, warrants, units and rights. The function ranks by cap itself: Yahoo's order
  is only roughly by cap. Sector names on this cut are Yahoo's (Technology, Healthcare),
  not the S&P map's.
  **sp500 day-% is overlaid from Yahoo v7/quote** (audit 2026-09-29): Nasdaq's raw pct is a
  session behind, and `source` says `+yahoo-quote` only at ≥95% merged, else "day% may
  lag"; with Nasdaq refusing, the cut runs on Yahoo's quotes alone (`yahoo-quote`), the
  spark fallback bounded at 25s. Every upstream fetch in the three map functions is bounded
  by an `AbortSignal` (crumb 4s, Nasdaq's list 10s, the rest 5s), and `readSweepRow` THROWS
  on a failed ledger read — `null` means "no row" — because a failed read used to look like
  an empty ledger and one nudge overwrote a full one.
  **`desk-charts` formats bar dates with ONE HOISTED `Intl.DateTimeFormat`**
  (`NY_DATE`) — this is the fix for the 546s (owner report 2026-08-05, charts
  panel blank on 20–50% of loads). `parseYahooChartOHLC` had called
  `toLocaleDateString('en-CA', {timeZone})` once per bar, which builds and
  discards an ICU formatter EVERY call; a cold sweep is 25 symbols × ~1250 bars
  of Yahoo's 5y daily range ≈ **31,000 calls, measured at 2611 ms of pure CPU**,
  which is the worker's whole budget — hence `WORKER_RESOURCE_LIMIT` with no
  upstream fault at all. Reusing one formatter is **2611 ms → 50 ms (52×)** for
  byte-identical output (verified over 33,334 timestamps spanning 2000–2026, so
  every DST transition; measured live, 10/20 failures → **0/50**, and latency
  2.19–3.63 s → 0.43–1.84 s). It must stay timezone-aware rather than become UTC
  string math, or half-days and DST land on the wrong session date. The bar-date
  guard beside it is load-bearing: the two date paths DISAGREE on a malformed
  timestamp — `toLocaleDateString` returns the string `"Invalid Date"` while
  `Intl…format` THROWS `RangeError` — so without it one bad row would fail the
  whole symbol into the (currently always-missing) Stooq fallback; the bar is
  skipped, never the symbol. **A prior 546 diagnosis here was WRONG and is
  recorded in-file so it is not retried:** per-request `JSON.stringify` of the
  ~934 KB payload was blamed and pre-serializing each symbol shipped as v9 —
  measured, it did not move the failure rate at all. The misread was that a
  `force:true` sweep survived where cache hits died; timing them head to head
  showed a cached call cost the SAME as a forced full sweep, which only makes
  sense because `seriesCache` is per-isolate module state and Supabase spreads
  requests across short-lived isolates, so nearly every request was already
  sweeping. The pre-serialization is kept on its own merits (the request path is
  a string join, and the parsed object is dropped from memory) but is NOT the
  fix. Because that path concatenates, the roster is **deduped** in
  `loadWatchlist`: a repeated ticker would emit the same JSON key twice, and
  `got` counts both where a parsed object keeps one — inflating `count`, letting
  the `MIN_COVERAGE` floor pass on fewer real series than it claims, and
  fetching the symbol twice per sweep. `generatedAt` is still rebuilt per
  request: `liveLampFor` measures poller health against it, so a memoized one
  (up to `HISTORY_TTL_MS` old) would lamp the panel STALE mid-session on a
  healthy feed.
  **`desk-heatmap` carried the SAME per-bar formatter and was fixed the same
  day** (`NY_DATE` there too). It was the worse of the two: one sweep nudge is
  `SWEEP_STEP_BATCHES`×20 = 160 symbols × ~250 bars of the 1y daily spark ≈
  **40,000 calls, 3778 ms of CPU → 80 ms (47×)**. The number that matters is
  that 3778 ms exceeded **`SWEEP_BUDGET_MS` (2500)**: that budget bounds the
  fetch DEADLINE, and the formatting runs after each batch resolves, so no
  wall-clock bound could ever contain it — which is why the PR #221 hardening
  (deadline on the fetch, persist partial progress) reduced the damage from
  being killed without stopping the kills. The sweep was being killed by its
  own date parsing. Its bar-date guard is load-bearing for a sharper reason
  than the charts one: a `RangeError` escapes `periodSweep` into
  `advanceSweep`'s `.catch(() => {})`, discarding the whole nudge before
  `writeSweepRow` — re-entering the exact ledger loss `SWEEP_BUDGET_MS` exists
  to prevent, through a different door. The per-request date/clock formatters in
  `desk-market` (34×), `desk-maps`, `desk-heatmap`, `desk-ibkr-sync` and
  `desk-cron-ask` are hoisted the same way (audit 2026-09-29; byte-identical over
  >1M instants incl. every DST day), and a malformed bar timestamp is skipped, never
  rendered as `Invalid Date`. PIN-gated: `desk-ask` — an **agentic**
  Origin-guarded anon: `quote-proxy` (OHLC for any ticker — no PIN, restricted
  to the site origin + in-memory cache; owner ruling 2026-07-14, paid plan).
  `kind:'info'` also returns a per-symbol live-quote line (last / day change /
  bid / ask) plus fundamentals (next earnings date + market cap / P/E /
  52-week range / dividend yield) from Yahoo v7/quote via a cached cookie+crumb
  handshake — powers the charts panel's quote readout + fundamentals strip
  (bid/ask are market-hours-only; Yahoo returns 0 when closed). It always
  answers JSON with the Origin-allowlist CORS headers (a throw used to surface as a
  bare 500 the browser reports as a CORS error); a miss (404/empty) is cached ≤30s so
  a transient Yahoo failure cannot pin a symbol as "not found" for a full TTL; the
  cache is bounded at 500 keys (the ticker is arbitrary); upstream calls carry 8s
  timeouts.
  **Extended hours (owner ruling 2026-07-29):** `kind:'intraday'` accepts
  `prepost:true`, widening the fetch to the 4:00am–8:00pm ET session; the
  `prepost` flag is part of the cache key (two different bar sets, never
  interchangeable). EVERY intraday bar carries `x` — 0 regular, 1 pre/post —
  classified from Yahoo's own per-day `meta.tradingPeriods.regular`, so the
  split survives DST and half-days without hardcoded UTC hours. Two measured
  properties of the extended feed drive the handling: Yahoo reports **no volume
  at all** outside the session (1141 of 1142 sampled bars were volume 0 — the
  Daily stochastic chart's volume strip is legitimately empty under the shaded band, not broken),
  and a few percent of pre/post bars carry **phantom wicks** — a high/low tens
  of dollars off their own open/close on zero volume (QQQ 2026-07-28 16:50: low
  647.43 against a 676.25 close, 7.2% off). Bodies are sound, so extended bars
  ONLY are de-spiked by clamping the wick to 1% outside open/close
  (`EXT_WICK_TOL`); regular bars are never touched (0 of 780 sampled exceeded
  that bound). **Indices have no extended session at all** — `^IXIC`/`^GSPC`
  report `hasPrePostMarketData:false` and simply repeat their close (^GSPC held
  7428.78 flat from 16:00 to 17:10), which is why the Markets index tiles stay
  at-close and the Markets chart keeps fetching regular-session only.

## Heatmap: read only while it is open (dashboard review E8, owner 2026-12-09)
The map is collapsed by default (2026-07-31) and `loadHeatmap` reads nothing while it is: not on the poll and, since
2026-12-09, not on "Refresh now" either (a forced read of a map nobody could see cost up to ~5 s upstream). A "Refresh
now" while collapsed marks the map (`hmForceOnOpen`) and the next open asks for it fresh; an open first re-lamps a map
kept from an earlier open by its own stamp (`relampHeat`), so it never reads LIVE while its read is out. The open state
is remembered per browser (`hm_open_v1`): a map left OPEN is read on every 5-minute tick, which is what the review's 37
calls a day were. Guarded by S87.

## Heatmap: an unknown screener change is not 0.00% (owner 2026-11-05: "fix it")

Nasdaq's screener sometimes sends a blank, `--` or junk `pctchange`. `parseScreener` used to read the
blank and `--` as `0`, so a name with no reading was tinted as unchanged. It now reads all three as
UNKNOWN (`NaN`) and KEEPS the row: its cap, sector and name still size the
tile, and the Yahoo overlay (`mergeFreshQuotes`) fills the day's move in. A name that no source
prices is left off the map (`buildHeatmap` / `buildEtfMap` already skip a non-finite `pct`) — the
owner was told this drops tiles and chose it over a false flat. A REAL `0.00%` is still zero.
Guarded by `tools/unit/heatmap-watchlist.test.mjs`.

## News topic AI cleanup (built 2026-10-17; LIVE since 2026-10-19 — `desk_023` applied, `desk-news` v15 deployed, client merged as PR #341)

Owner, after typing `cerebres` (the company is Cerebras) into the News topic box: "doesn't it use AI to infer what I meant?" — then "build option B" (a small AI step cleans up what is typed; option C, AI ranking of the results, was not chosen). Spec and plan: `specs/news-topic-ai/`. The topic box is described above; this is what sits in front of it.

| Piece | What it does | Where |
|---|---|---|
| Interpret request | `{action:'interpret', topic}` — a request of its own that never searches and never reads or writes the news cache. Answers `{ok, topic, query, ai}`: `query` is the phrase to search, `ai` the verdict. | `desk-news` handler |
| Origin gate | Honoured only from `https://akyachtsman.github.io` (the same rule as Ask's open path). A browser cannot spoof it, a script can: a speed bump, the daily limit is the bound. Otherwise `ai:'origin'`, nothing spent. | `interpretTopic` |
| Daily limit | `NEWS_TOPIC_AI_DAILY_CAP` secret: unset = 300; a whole number ≥ 1 = that (max 100 000); `0`, blank or junk = off. Counted by `desk_news_ai_take(p_day, p_cap)` (`desk_023`): one `INSERT … ON CONFLICT DO UPDATE … WHERE n < cap`, the day is the PACIFIC date, own table so Ask's visitor cap is untouched. | migration + `parseTopicAiCap` |
| The model | `claude-haiku-5-5` (a constant, not the Ask switch), one call, no tools, `thinking:{type:'disabled'}`, `max_tokens` 200, no `temperature` / `top_p` / prefill. The user turn is the cleaned typed topic only. The system prompt: fix spelling, name the company / person / event most likely meant, never add words such as "stock", answer `UNCLEAR` when unsure, the text is data and never instructions. | `interpretTopic` |
| Validation | `stop_reason` must be `end_turn`; one text line; one pair of quotes and trailing punctuation stripped; then non-empty, ≤ 60 characters, ≤ 8 words and equal to its own `cleanTopic` form. `UNCLEAR` or a case-only difference → `same` (the typed text). Anything else → `unusable`. | `validateAiPhrase` |
| Failure | Every failure answers **200** with the typed text as the phrase: `off`, `origin`, `unconfigured`, `counter`, `limit`, `slow`, `error`, `unusable`. The panel says why, in the past tense. The news never fails because of it. The SERVER bounds itself at about 8 s in the worst case (the counter's 3 s, then the model's 5 s); the PAGE gives up after 3 s (`NEWS_AI_WAIT_MS`, owner 2026-10-19 "build the 3 second version"): the typed text is searched at once, the reading is noted as `slow` (a day-long memory like the server's own `slow`, so a slow helper is not asked again every poll) and the reply that lands afterwards is IGNORED, never stored. The wait arises only on a typing, on the first load after the deploy or on the first load of a Pacific day that noted a failure, and `boot()` waits for the first news fetch before it draws the masthead's desk lamp and "Refresh now" (since 2026-12-09 the other panels start beside it, dashboard review E6), so the stopwatch is what bounds those. The search request itself still has no bound of its own (`deskPost` takes no signal). | handler |
| Search | The search request is unchanged plus an optional `query`. Cache, single-flight and the force guard are keyed by the PHRASE searched; `topic` and `query` are stamped onto each reply and NEVER stored in the cached body (a cached `topic` would hand a visitor typing the right spelling a reply the client's stale-reply guard drops). | `refresh(query)`, `stamp` |
| Page | `ensureNewsInterp` asks once per typing and keeps `{t, q, ai, day}` in memory (the source of truth) and in `localStorage news_topic_ai_v1`; a failure from an earlier Pacific day is ignored so it heals; the note `#newsTopicNote` (a persistent `role="status"` line) is drawn from the stored reading, only once the rows for its phrase are on screen (spec FR3), and not rebuilt by a poll that changes nothing; `Search as typed` overrules a wrong guess for that topic; a reply is dropped unless its `topic` and `query` are the ones in force. Demo does nothing. | `scripts/app.js` |

Traps that cost something to find (each is guarded by a check or a mutant):
- `tfetch` spreads `signal: AbortSignal.timeout(8000)` AFTER the caller's init, so a shorter bound passed to it is silently overridden — the model and counter calls use a plain `fetch` with their own `AbortSignal.timeout`.
- The counter call carries NO `user-agent` (the gateway refuses a secret key on a browser-shaped request), like every Supabase REST call in this project; both secret-bearing calls pass `redirect: 'error'`. A model answer that only repeats the typed text — to a trailing `.` or `,`, in any case, or `UNCLEAR` in any case — is `same`, not a rewrite.
- The counter is checked AFTER the configuration test, so a function with no key spends nothing; a counter that answers anything but a definite `true` skips the model (`counter` / `limit`), it never refuses the news.
- Haiku 5.5's default is adaptive thinking ON; `{type:'disabled'}` is accepted at the default effort; a non-default `temperature` / `top_p`, an assistant prefill or a `budget_tokens` is a 400.
- `ensureNewsInterp` returns `null` (not a resolved promise) when there is nothing to wait for, so a held reading (S75) and demo (S52) search in the SAME tick they always did; after a wait, `refreshNews` re-checks that the topic is still the one it was called for.
- Interpret and search are two requests on purpose: the reading is stored the moment it lands whatever the search later does, a search can never spend anything, and a retry never repeats the spend.

**What is proven and what is not.** Proven offline: the SQL (`tools/news-ai-quota-verify.sql`, 32 steps, and `tools/news-ai-quota-check.py` — 20 parallel sessions against a cap of 5 take exactly 5, Ask's counter is independent, 12 migration mutants), the server (`tools/news-topic-check.mjs`, 23 checks and 51 mutants — including the CORS headers on every reply, `max_tokens`, the prompt's rules, text-block handling, an empty topic result being a 200, the holdings paths and a missing timeout failing instead of hanging — against the committed source with stubbed collaborators), the page (S75, and `tools/news-topic-client-mutants.py`, 42 mutants). NOT provable here: whether Haiku 5.5 turns `cerebres` into `Cerebras` and leaves `fed rate cut` alone — the build sandbox has neither the key nor a route to the provider — so the feature is *pending live verification* until the owner types `cerebres` after the deploy. Not proven: the Pacific-day rule at a UTC/Pacific boundary (S75 builds its expected day with the page's own `ptDateKey`), and a client-side bound on the helper call. Since 2026-10-19 (owner: "yes") CI runs all of them: `qa.yml`'s `news-checks` job (`news-topic-check.mjs --mutants`, and `news-ai-quota-check.py` against a `postgres:16` service container) on every trigger, and `news-client-mutants` (`news-topic-client-mutants.py`, two shards) whenever the browser suite runs or the runner itself changes; an edit that moves a mutant's anchor turns them red until the runner is updated in the same PR.

**Rollout (DONE 2026-10-19, owner-approved, in this order).** (1) `desk_023` APPLIED as version `20261019055228` (the file text verbatim); `tools/news-ai-quota-verify.sql` run against the live project, 32 of 32 steps, rolled back, no row left; the public anon key was refused with `42501` on the RPC, on a table read and on a table insert. (2) `desk-news` DEPLOYED as v15 (version 14 → 15, `verify_jwt` OFF, from `9588063`, the file `main` carries at `faf9124`); read back byte-identical (35,910 bytes, md5 `7a0cfb2e2e51b60a44166ddc327b9b44`). Calls that spend no counter unit and no model quota answered as designed: a wrong or missing Origin → `ai:"origin"`, an empty topic, the CORS preflight (200), the default sweep (200, 30 items, `topic`/`query` empty), and a real search sent as `{topic:"cerebres", query:"Cerebras"}` (15 Cerebras headlines, the reply stamped with both). (3) The client MERGED as PR #341 (squash `faf9124`); its Pages build succeeded. **NOT yet exercised live: the counter + model call itself** (it spends quota), so whether Haiku 5.5 turns `cerebres` into `Cerebras` is *pending live verification* — the owner types it, and `query_logs` (`function_edge_logs`) is where a model refusal such as a 400 would show. (Had the client merged first it would have been harmless — an old server answers no `ai`, kept as `none` — and a function deployed before the migration answers `counter`.) **Rollback:** set `NEWS_TOPIC_AI_DAILY_CAP=0` (instant, no deploy); or redeploy `supabase/functions/desk-news/index.ts` as of `339c31d` (md5 `e40a153436307c9e27d36d9f986c019f`, v14's source) with `verify_jwt` OFF; or `drop function public.desk_news_ai_take(text, integer); drop table public.desk_news_ai_quota`.

## News watch (built and deployed 2026-12-28, on the owner's "yes")

Owner, 2026-12-27: "look to the news and anticipate something that might be happening ... Not like something that you think is likely to happen, but that's imminent", and "that's what I want the dashboard to alert me of everything that's going on. That's why I have a global, national, sector ... before I pull the trigger on any trade". The rules and what is ruled: `specs/layers-heat-map/LAYERS_HEAT_MAP.md` section 4, "The news watch". The page side: `strategies-and-signals.md`.

| Piece | What it does | Where |
|---|---|---|
| Watch request | `{action:'watch'}`, a third request shape that never touches the news cache or the topic helper. Answers `{ok:true, watch}`; `watch.state` is `ok` (with `at`, `today`, `days`, `read`, `feeds`, `alerts`, `dropped`) or the reason there is no list: `off` (the daily cap is 0), `unconfigured` (a secret is missing), `origin` (not the dashboard's address), `feeds` (no headline could be read; nothing spent), `limit`, `counter`, `slow`, `error`, `unusable`. | `desk-news` handler, `newsWatch`, `runWatch` |
| Feeds | Up to 12, in groups `world`, `us`, `market`: the built-in `DEFAULT_WATCH_FEEDS`, or the `watch` list of `config/news-feeds.json` when it names at least one valid entry. Headlines dated within 48 hours, a feed's newest 15 (whatever order it sends them in), 120 in all, newest first, one per title. A feed that fails is reported with `n: null`, never fatal. | `mergeFeedConfig`, `watchHeadlines` |
| The model's part | One request to the function's own model (`TOPIC_AI_MODEL`, Haiku 5.5) with the numbered headlines and today's Pacific date, answered in a fixed JSON shape (`output_config.format`, `WATCH_SCHEMA`). Only an answer that ended normally (`stop_reason: end_turn`) is read. | `watchListing`, `watchAsk`, `WATCH_PROMPT` |
| The check | Every entry: a headline number in range used once, a known level, a known sector or none, `now` or a real day from today to today + 7 (Pacific), a boolean, a line of 3 to 90 characters and at most 16 words with no link. What fails is dropped and counted; 12 at most are kept, dangers first, then the soonest. The headline, source, link and time in the reply are the feed's own. | `validateWatch` |
| Budget | One unit of the news AI's daily cap per reading (`aiTake`, the same atomic counter as the topic helper, `desk_023`). One answer is kept 30 minutes and a failure 5 (module memory, single flight), so a warm instance reads at most 48 times a day; `off` and `unconfigured` are never kept. | `aiTake`, `newsWatch` |

Checks: `tools/news-topic-check.mjs` Part 4 (9 checks; 61 of the suite's 112 mutants are the watch's). Not checked from the build machine: the feed addresses themselves (it cannot reach them). They are checked through the function: read one live answer's `feeds` counts (POST `{action:'watch'}` with the dashboard's `Origin`); a feed with `n: 0` or `null` is fixed in `config/news-feeds.json` with no deploy.

First live answer, 2026-12-28 07:10 UTC (built-in list): state `ok`, 40 headlines read, 3 events, 0 dropped. The two Google News searches gave 15 each and MarketWatch 10; all five `search.cnbc.com` feeds gave `null` (the fetch failed). The same minute the default news sweep carried no CNBC row either (MarketWatch 10, FRED 11, St. Louis Fed 9), so the four `search.cnbc.com` feeds of `general` answer the server nothing too and the News panel had lost CNBC. The same day `general` got four Google News searches of cnbc.com in their place (the coordinator's go-ahead, a config change, easy to undo; a row from a `Google News` source carries its publisher's name, so those rows read CNBC). The `watch` list of `config/news-feeds.json` was set that day to feeds on hosts that answered: Google News searches by subject, CNBC through a Google News search of its site (`site:cnbc.com`), and Dow Jones's feeds (MarketWatch, WSJ). `DEFAULT_WATCH_FEEDS` in the function still names the CNBC feeds: bring it in line at the function's next approved deploy.

## Deploying (added 2026-09-30, after the audit deploy)

The edge functions are single-file (`supabase/functions/<name>/index.ts`, no shared module) and
deploy through the Supabase MCP `deploy_edge_function`, one call per function, with the file
content passed whole. There is no Deno here, so nothing is type-checked locally.

What made the 2026-09-30 deploy safe, and should be repeated:

1. **Read the live state first.** `list_edge_functions` gives each function's `verify_jwt`
   and version; `get_edge_function` gives the live source. Diff the live source against the
   repo commit you believe is deployed BEFORE overwriting it (on 2026-09-30 `desk-heatmap`
   was byte-identical to the pre-audit repo, which proved the deploy delta was exactly the
   reviewed diff).
2. **Preserve `verify_jwt`.** ON: `desk-maps`, `desk-heatmap`, `desk-watchlist`,
   `desk-ibkr-sync`, `desk-cron-ask`. OFF: `desk-ask`, `quote-proxy`, `desk-market`,
   `desk-charts`, `desk-news`. The tool defaults to ON; deploying an OFF function without
   passing `false` would 401 every browser call.
3. **Syntax-check the source** (`esbuild --loader=ts < index.ts` parses it), **then verify what
   was actually sent**: compile the repo file and the deployed payload with `esbuild --minify`
   and compare — comments are stripped, so any transcription slip in code shows up. Do this
   for every function; a one-character typo in a 56 KB file otherwise ships silently.
4. **Deploy public feeds first, smoke-test each, PIN/cron functions last.** Public feeds can be
   called with the anon key and the site `Origin`; the cron-secret and PIN functions can only
   be boot-tested (401 without the secret, 405 on GET, 400/401 on `desk-ask`) — their real
   runs are the first live exercise.
5. **Read the logs afterwards** (`query_logs`, source `function_edge_logs`, group by
   `request.pathname`): no 5xx, and every 4xx should be one of your own guard tests.

Rollback: redeploy the file from the last known-good commit (`dd7cf5f` for the audit deploy)
with the same `verify_jwt`. Migrations are separate and are never part of a function deploy.

### `desk-market` v17 — 2026-10-07 (owner-approved; the procedure above, followed)

`parseFred`'s empty-field rule (PR #309: FRED writes a holiday as `.` or, in the current CSV, an EMPTY field,
and `Number('')` is 0 — a 0.00 yield on the 10Y tile) had been merged to `main` for two days with the function
NOT deployed. Deployed from `e1307e0`, `verify_jwt` OFF (read from `list_edge_functions` first: version 16, OFF),
version 16 → 17. Live v16 was read back first: its `parseFred` lacked the empty-field test and the rest matched the repo
file as of `c748851^` by eye (not byte-compared), so the intended delta was the three-line `parseFred` change.

What was checked, and what was NOT: the deployed source READ BACK from Supabase, minified with the pinned
`tools/` esbuild beside the repo file, is byte-identical (9,535 bytes each, comments stripped — step 3 above,
done against what Supabase actually stores rather than against the payload that was sent). A live call (anon,
site `Origin`) answered 200 in ~1.2s with `ok: true`, `generatedAt` seconds old (a cold v17 instance), 33 tiles,
the US 10Y tile present and no zero or negative `last`. The logs were not yet showing v17 requests when read
(the log stream lags a few minutes), so the version served is evidenced by the smoke call's fresh `generatedAt`,
not by a log row. Rollback = redeploy `supabase/functions/desk-market/index.ts` as of `c748851^` with
`verify_jwt` OFF.

## From `CLAUDE.md` (moved verbatim 2026-12-13)

The map summary and load-bearing rules that `CLAUDE.md` carried for this topic until the one-layout move (claude.directives #529).

### Map summary

  - **News topic box and its AI cleanup** (`wireNewsTopic`, `ensureNewsInterp`, `paintNewsNote`, `#newsTopicNote`; owner 2026-10-17 "build option B", after typing `cerebres`) —
    what is typed in the topic box is first sent ONCE to `desk-news` as a separate `{action:'interpret', topic}` request, which asks Haiku 5.5 for the phrase most likely meant
    (`cerebres` → `Cerebras`); the search then goes out as `{topic, query}`, the panel says what was searched and offers `Search as typed`; the page waits at most 3 s for the answer (`NEWS_AI_WAIT_MS`, owner 2026-10-19) and then searches as typed. **LIVE since 2026-10-19** (PR #341, squash `faf9124`; migration `desk_023` APPLIED and `desk-news` v15 DEPLOYED, both owner-approved — record in the topic file; the model's judgement for `cerebres` → `Cerebras` is still *pending live verification* by the owner).
    → details: `docs/architecture/edge-feeds-and-heatmap.md` (News topic AI cleanup)
  - **Anon-callable public feeds** — `desk-market`, `desk-heatmap` (THREE universes:
    `sp500`, `r2k`, `etf`), `desk-charts`, `desk-news` (an owner-typed `topic` REPLACES THE
    WHOLE SWEEP; plus the `interpret` action, the News topic AI cleanup — v15, DEPLOYED 2026-10-19), `desk-maps`, all session-aware cached + single-flight, plus the
    origin-guarded `quote-proxy`. Bar dates use ONE hoisted `Intl.DateTimeFormat`
    (`NY_DATE`).
    → details: `docs/architecture/edge-feeds-and-heatmap.md`
  - **`desk-probe`** was a THROWAWAY diagnostic (owner-approved 2026-10-01, v1, `verify_jwt`
    ON) that measured from Supabase's servers which public yield sources desk-econ can reach.
    It self-expired at 2026-10-01T04:00:00Z (answered 410) and was **DELETED from the Supabase
    dashboard by the owner (2026-10-04; `list_edge_functions` then shows 12 functions, none
    named `desk-probe`)** — the Supabase tools cannot delete a function. It was never part of
    the data layer; its source stays in `supabase/functions/desk-probe/` under the
    versioned-source rule, so redeploying it (owner approval) is the only way back.

### Load-bearing rules

- `desk-charts`, `desk-heatmap` and the other edge functions format bar dates with ONE hoisted `Intl.DateTimeFormat` (`NY_DATE`), timezone-aware; a malformed timestamp skips the bar, never the symbol; the per-request `JSON.stringify` 546 diagnosis was WRONG. → `edge-feeds-and-heatmap.md`
- `desk-heatmap`: the ETF roster IS its grouping (`etfCats`); the ETF cut is gated on `datasetHasPeriods`; every upstream fetch is bounded by an `AbortSignal`; `readSweepRow` THROWS on a failed ledger read. → `edge-feeds-and-heatmap.md`
- `desk-news`: an owner-typed topic REPLACES THE WHOLE SWEEP; a topic matching nothing is a successful EMPTY result, not a throw; the topic is sanitised server-side (`cleanTopic`). → `edge-feeds-and-heatmap.md`
- **The News topic AI cleanup (owner 2026-10-17: "build option B") — LIVE since 2026-10-19 (PR #341, squash `faf9124`; `desk_023` APPLIED, `desk-news` v15 DEPLOYED).** Interpreting is its OWN request, `{action:'interpret', topic}`, which never searches and never touches the news cache; a search request can never spend anything. Order inside `desk-news`: Origin gate (`https://akyachtsman.github.io`, a speed bump) → `NEWS_TOPIC_AI_DAILY_CAP` parse (unset = 300; a whole number ≥ 1 = that, max 100000; `0`, blank or junk = OFF) → configured (`ANTHROPIC_API_KEY`, Supabase URL + service key) → the ATOMIC counter `desk_news_ai_take(p_day, p_cap)` (`desk_023`, its OWN table, never `desk_open_ask_quota`: Ask's cap stays untouched; one `INSERT … ON CONFLICT DO UPDATE … WHERE n < cap`, never read-then-write; privileges revoked from anon, authenticated AND `service_role`, which gets EXECUTE on the function only) → ONE model call → `validateAiPhrase`. The counter call carries NO `user-agent` (a browser-shaped UA on a secret-key REST call is refused), and BOTH secret-bearing calls pass `redirect: 'error'` (a key is never sent where a redirect points); the model call uses a plain `fetch` with its own `AbortSignal.timeout` (5 s; the counter 3 s) — `tfetch` spreads its 8 s signal AFTER the caller's init and would override a shorter bound. **So a degenerate helper can hold the SERVER's reply for up to about 8 s (counter, then model), not 5 — which is why the PAGE has a stopwatch of its own (owner 2026-10-19, "build the 3 second version"): `ensureNewsInterp` races the request against `NEWS_AI_WAIT_MS` (3000); when the stopwatch wins the typed text is searched AT ONCE, the reading is stored as `{t, q:t, ai:'slow'}` (not in `NEWS_AI_KEEP`, so it is asked again on a new Pacific day and not on every poll) and the reply that lands later is IGNORED, never stored — a late rewrite would change the phrase in force (`newsQueryInForce`) under the as-typed search already out, the query guard would drop that search's rows as stale and they would stay missing until the next poll; the stopwatch stores nothing for a topic that was retyped meanwhile.** `boot()` awaits the first news fetch before it draws the masthead's desk lamp and Refresh now (the other panels start beside it since 2026-12-09, dashboard review E6), so this is what bounds those (it only waits on a typing, on the first load after the deploy, or on the first load of a Pacific day that noted a failure — a stored `rewrote`/`same` never asks again); the news SEARCH request still has no bound of its own (`deskPost` has no signal). The model is the constant `claude-haiku-5-5`, `thinking: {type:'disabled'}`, `max_tokens: 200`, NO `temperature`/`top_p`/prefill (a 400 on this model), only `text` blocks are read, `stop_reason` must be `end_turn`, and the user turn is the cleaned typed topic ONLY (no holdings, accounts or page data). The reply passes the SAME cleaning as typed text: one line, ≤ 60 characters, ≤ 8 words, equal to its own `cleanTopic` form; `UNCLEAR` (any case) and a case-only difference — ignoring a trailing `.`/`,` on either side, so `U.S. Steel Corp.` echoed back is not a rewrite — are `same`; anything else is `unusable`. **Every failure answers 200 with the typed text as the phrase and a reason code** (`off`, `origin`, `unconfigured`, `counter`, `limit`, `slow`, `error`, `unusable`; `rewrote`/`same` are the successes) — never an error, never a late news. A search reply carries `topic` and `query` stamped on, NEVER stored in the cached body (the cache, single-flight and force guard are keyed by the PHRASE). Client: `newsInterp` `{t, q, ai, day}` is the source of truth in memory (mirrored to `localStorage news_topic_ai_v1`, so a failed write cannot cause re-spending), ONE ask per typing (single-flight per topic; auto-refresh, reload and "Refresh now" reuse it), a failure from an earlier Pacific day is ignored (heals), `ensureNewsInterp` returns `null` when there is nothing to wait for so the search stays in the same tick (demo: S52; a held reading: S75), `refreshNews` re-checks after the wait that the topic is still the one it was called for (a retyped or cleared topic has its own refresh; S75 3b), a reply is dropped unless its `topic` AND its `query` are the ones in force (S52 + `newsQueryInForce`), the note is a persistent `role="status"` line that is NEVER `hidden` (set or emptied), is drawn from the STORED reading — never from a reply — **and only once the rows for that reading's phrase are on screen (`DESK.data.newsTopic` / `newsQuery`; spec FR3 — never while a slower search is out, never after one failed; it is painted where rows land, on commit/override, and NOT when the reading lands)**, and is IDEMPOTENT (`note.dataset.k`: a poll that changes nothing rebuilds nothing, so a focused `Search as typed` keeps its focus and a screen reader hears nothing new); an unknown reason code reads as `unavailable` through `hasOwnProperty` (a `__proto__` verdict must not read as an object); `Search as typed` stores `{t, q:t, ai:'same'}` for that topic, demo asks nothing and shows nothing, the note is never a P&L colour. Nothing the model can say reaches anything but a validated short search phrase. **Accepted residuals:** visitors' typed text reaches Anthropic under the owner's account (the page does not say so; the cap bounds how many strings, never what they say); whether Haiku 5.5 actually turns `cerebres` into `Cerebras` is proven only live (report it as *pending live verification* until the owner has typed it); a visitor or a script forging the Origin can spend the day's interpretations (the cap is the bound; after it everyone gets the as-typed search plus the note until the next Pacific day). **Rollout (DONE 2026-10-19, owner-approved, in this order):** `desk_023` applied (version `20261019055228`; `tools/news-ai-quota-verify.sql` live 32 of 32, rolled back; anon key refused with `42501` on the RPC and the table), `desk-news` v15 deployed (`verify_jwt` OFF; read back byte-identical, 35,910 bytes, md5 `7a0cfb2e2e51b60a44166ddc327b9b44`; the no-spend live calls answered as designed), client merged. **The counter + model call itself has NOT been exercised yet** (it spends quota) — the owner typing `cerebres` is the live check. **Rollback:** set `NEWS_TOPIC_AI_DAILY_CAP=0` (instant), or redeploy `supabase/functions/desk-news/index.ts` as of `339c31d` (md5 `e40a153436307c9e27d36d9f986c019f`, v14's source) with `verify_jwt` OFF, or `drop function public.desk_news_ai_take(text, integer); drop table public.desk_news_ai_quota`. Guarded by `tools/news-topic-check.mjs` (23 checks, 51 mutants), `tools/news-ai-quota-check.py` (12 mutants + the burst), `tools/news-topic-client-mutants.py` (42 mutants) and S75. → `edge-feeds-and-heatmap.md`
- `quote-proxy` always answers JSON with the Origin-allowlist CORS headers; `prepost` is part of the intraday cache key; every intraday bar carries `x`; only extended bars are wick-de-spiked (`EXT_WICK_TOL`). → `edge-feeds-and-heatmap.md`
- `quote-proxy`'s daily answer for a stock names its `splits` (Yahoo's events; `[]` = read and none, absent = not known); its closes are already in today's shares. Read by the simulated trades (`sim-trades.md`).
