# claude.trading

## Project Overview
- **Project:** claude.trading — the user's private multi-account trading dashboard.
- **Live URL:** https://akyachtsman.github.io/claude.trading/ (`?demo=1` = made-up data, never locked; the tests run on it)
- **Stack:** static tier — plain HTML + CSS + vanilla JS on GitHub Pages.
- **Build:** none.
- **Data:** public market data from anon-callable Supabase edge functions (session-aware cached);
  private data behind PIN-checked Supabase RPCs. Backend: the dedicated Supabase project
  "trading dashboard" (`kwugzhyfjevzwgplhtsd`). Empty `DESK_DB.url` in `scripts/config.js` ⇒ the
  whole site runs in demo. State: LIVE.
- **Branch policy:** develop on a `claude/<name>` branch; PRs target `main`.
- **Map of the code:** [ARCHITECTURE.md](ARCHITECTURE.md).

## Required Commands
| Purpose | Command |
|---|---|
| Validate HTML | `npx html-validate index.html` |
| Validate workflow YAML | `python3 -c "import yaml, sys; yaml.safe_load(open('.github/workflows/qa.yml'))"` |
| Ask model list parity (by hand for a PR that touches only `supabase/` or `tools/`) | `node tools/ask-model-parity.mjs` |

## Before any database work
Measure what this session's database credentials reach and report anything wider than recorded:
[SECURITY.md](SECURITY.md) → *Working-credential reach*.

## Opus-Start List (owner ruling, 2026-11-16)
Per `global.md` → *Token Cost and Session Models*: every thread starts on Sonnet 5.5
unless its job is on this list, and whoever starts the thread picks its model then.
- PIN, security and Supabase privilege changes
- Trade sizing
- Option math
- Scoring

Everything else (refresh PRs, UI moves, docs, config, PR upkeep) stays on Sonnet.

## Accepted security residuals
Full list and the rules around each: [SECURITY.md](SECURITY.md).
- The anon key is public; RLS default-deny + SECURITY DEFINER PIN RPCs are the boundary.
- The PIN can be guessed through the RPCs: bounded by the `desk_026` lockout (10 misses an hour lock
  every door for an hour, the user included) and a 16+ character passphrase.
- The PIN sits in `sessionStorage` for the tab only.
- Held-name tickers remain in git history (no rewrite; see RULINGS.md).
- Public feeds are anon-callable: they can burn function and egress quota (bounded by caches and
  single-flight). `quote-proxy` takes any ticker behind an Origin allowlist (a speed bump, not auth).
  `desk-layers` replies ~2 MB.
- The News topic box can spend a Haiku call per typing, up to `NEWS_TOPIC_AI_DAILY_CAP` a Pacific day.
- CNBC sees each viewer's IP, user-agent and origin (the live yields are fetched by the browser).
- pg_net's PUBLIC grant on `net.http_request_queue` (platform default, unreachable today).
- `supabase_admin`'s own default privileges in `public` (it owns nothing there).

## Open items
- The account limits (ruling S, rules v29, 2026-12-25) are words on the Strategies Chart: index up to 30%, three stocks
  of 5%, 0.5% a call on SPY and QQQ, never more than 50% invested, each with its exit. The owner ruled the worst
  drop (about 15%) and its split; the ceiling, the 7% index stop, the 21-session wait after a call sold at its line
  and the 3% gap for a stock's call were decided on his go-ahead and KEPT by him on 2026-12-25 ("yes, proceed";
  rules file, ruling S).
- The Trades panel reads the real positions of IBKR's import against those limits (ruling T, rules v30, 2026-12-25).
  Decided to build it and waiting on his review: every account read together, SPY/VOO/IVV as the index and every
  other holding as a single stock, "near" at 2 points from a stop. Not read, for want of data in the import: purchase
  dates (the 21-session clocks) and closed real trades; adding them changes `desk-ibkr-sync` and its table, which
  needs his approval.
- The Gauges panel (ruling U, rules v31 to v40, 2026-12-27) is built on the owner's "build it", then made compact with a phrase on each gauge at his ask. PROPOSED by code.TRADE and
  waiting on his ruling, each an edit to `LAYERS_GAUGES`: the weights (buy side VIX 50, Breadth 25, Fear & Greed 25;
  short side the 50-day against the 200-day 70 and Cyclicals' money flow 30, rules v39, tested 2026-12-28), each gauge's table, the shades' edges and words. RULED 2026-12-27: a gauge belongs only if it bears on buying or selling stocks (Macro group removed, nine stay), cyclicals
  leading is the buy side, Cyclicals reads money flow (price with volume), never price alone, every small gauge shows both colour bands, and a gauge's click-through says in plain words what it is, the idea behind it, what its numbers mean and where each number comes from, with no track record in it; and ONE uniform label on every gauge saying how much it counts toward the big needle, the reading inside the dial, slightly bigger gauges and the gauge drawn large in its click-through (the wordings, "counts 0% now" and "counts as a cap" above all, are code.TRADE's; RULED 2026-12-28: the label must not say buy under a needle that leans red, so it names no side and follows the needle, and the news line never goes blank for want of a reading). RULED 2026-12-28 ("proceed and finish off.", as the coordinator read it): test the gauges that do not count and give a share only to what makes the needle more accurate (only Cyclicals' money flow did, on the short side; nothing on the buy side), and paint the calm middle green on the two warning dials (green there means no trouble, never a buy). RULED 2026-12-28 too ("Put some more info on the gauge itself. Tell me what these numbers mean."): and "You could just use one word, say greed on one side, and then say fear on the other side. And then the highest number, just say max next to that number.": the gauge drawn large says on itself what its numbers mean, with ONE word for each side, "max" next to the highest number and ("So therefore you have to put a min.") "min" next to the lowest, on every gauge, and the two words over the small dials on the panel too ("It should show up even on the smaller gauges on the panel.") (the other dials' pairs of words and the sentence under each dial are code.TRADE's); and the news line always scrolls, a short list too ("I'm not seeing the top news for today scrolling, which you should"); today's headlines from the News panel (six at most) follow the events on it behind a `Today's headlines` mark, in plain ink (the COORDINATOR's reading of "the top news for today", PROPOSED, his to change or drop). RULED 2026-12-28: a click on the news line opens the news as a plain list, events then every headline of today ("can you just list all the news?", "a list of news paragraphs"); the News watch's write-up stays behind its dial. RULED 2026-12-27 too: a major world-events gauge that says when fear may be real. Built so far, PROPOSED: the event alarm (VIX over its 3-month version), which holds the big needle at Lean buy while on (the coordinator's pick, his to change). Built and PROPOSED too (rules v37, 2026-12-28): the news watch at his three levels (world, US, sector), which lists events under way or dated within 7 days from the headlines and warns only. It is ON in live since 2026-12-28 (`DESK_WATCH_LIVE` true): he said "yes" to the `desk-news` deploy, the first live answer read 40 headlines and found 3 events, and its feeds are the `watch` list of `config/news-feeds.json` (CNBC's own feed addresses answer the server nothing, so CNBC is read through a Google News search). Open with him: junk bonds still contrarian; whether the two lighter reds read Caution only (a short lost there since 2010); a
  dip-risk tile; folding the panel into the Strategies Chart later (his "we might consolidate later").
- `NYSE_HOLIDAYS` (and `BOND_ONLY_HOLIDAYS`) end in 2027: extend before 2028.
- The IBKR Flex token expires about 2027-12-24 (renewed 2026-12-24 for 1 year): renew in Client Portal, then update the `IBKR_FLEX_TOKEN` secret and `IBKR_TOKEN_EXPIRES` in `scripts/config.js`.
- The options lean runs in shadow until a 30-session record (~2027-01-22; 500 cases and 52% a side)
  and a second ruling turn `LAYERS_RULES.horizons.options.shadow` off.
- The options strategy (rulings P and R, rules v28) is for paper trading: `desk-options` v3 and its fix
  for two names Yahoo lists no chain for (`isNoChain`) were deployed 2026-12-25 (Supabase version 4), and the live
  Options side names contracts. Both feeds sweep only while a page is open, and the Options side needs the options
  quotes and the scores of the same close. Its target (ruling R, 2026-12-25): a quarter sold at
  the option up 100% or the stock up 10%, the rest the owner's call; once a part is sold the rest is sold if the option
  falls back to the price paid (v28, decided on his standing go-ahead of 2026-12-25, not ruled: his to reverse). Part sales of a simulated trade are `desk_030`
  (`desk_sim_close_part`; owner's OK 2026-12-25), applied live 2026-12-25 (version `20261225043129`, probe 48 of 48). The call spread is not built
  and not ruled.
- The Ask model tier: Haiku 5.5 still to prove on a fetch, a quote-plus-technicals question, a
  ✓Verify question and the SC1/SC2 cycle across all three models.
- The News topic AI cleanup's `cerebres` → `Cerebras` is pending live verification by the user.
- The house-style move: steps 2 (panels, one PR each, in the user's order from `DESIGN-GAPS.md`)
  and 3 (delete `styles/legacy.css`) are not authorized yet.
- `desk-cron-ask` (pg_cron jobid 5) is paused: a saved ⏱ schedule does not fire until it is resumed.
- A replay of `supabase/migrations/` has never been tested.
- `tools/sim-trades-verify.sql` (`desk_028`) was not run live: its `'msft; drop'` value trips the
  connector's detector, so a live run goes through a claude.ai chat (SECURITY.md → *Applying a migration*).

## Communication
The shared index's *Replies* apply (never shrink a scope silently, one decisive look change, mock only
on request). An explanation of how something works leads with a simple table, one row per component,
plain-language columns (what / where it comes from / when it updates / how it reaches the user), no
jargon in the cells, then at most two sentences. Measure sizes from the user's screenshots
when a local render cannot show the real thing.
