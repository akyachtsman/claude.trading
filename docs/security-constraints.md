# Project-Specific Security Constraints — full record

Moved verbatim from `CLAUDE.md` on 2026-12-13 (the one-layout move, claude.directives #529). The outline that sessions read is `.main/SECURITY.md`; this file keeps the full text, measurements and history.

- **Dedicated Supabase project ONLY** (owner ruling, 2026-07-10; see
  `learnings.jsonl`): never place desk tables/RPCs/functions in any existing
  project. If no slot exists, stop and ask the owner. Any resource decision
  outside this repo needs explicit owner approval first.
- The Supabase **anon key is public by design**; RLS default-deny + SECURITY
  DEFINER PIN RPCs are the enforcement boundary (data.md pattern).
- **Accepted residuals (live mode):** the PIN space is brute-forceable through
  the RPC (RLS cannot rate-limit) — bounded by the `desk_026` lockout, live since 2026-11-11, and by the owner's
  passphrase of 16+ characters once it is set through `desk_027` (about 240 guesses a
  day; the lock is desk-wide, so 10 wrong PINs an hour also keep the OWNER locked out: the accepted cost, see
  `docs/architecture/desk-ask-and-cron.md` → *The PIN lockout*); the PIN sits in sessionStorage for the tab
  session only (since 2026-11-11 it is no longer kept in `localStorage`, where any page on
  `akyachtsman.github.io` could read it; boot wipes the retired copy). **`desk-ask`'s open path is OFF since 2026-11-16** (owner: "yes" to closing it once the whole desk was locked; the
  owner set the function secret `OPEN_ASK_DAILY_CAP=0` in the Supabase dashboard — the connector's secret form cannot be
  drawn in a thread — and a no-PIN question then answered 400 `pin and question are required`). While it was open (2026-10-04 to
  2026-11-16): anyone with the
  public anon key and the site's Origin header (forgeable outside a browser) can run the
  assistant on the owner's Anthropic account, up to `OPEN_ASK_DAILY_CAP` questions per Pacific
  day (default 25, atomic in `desk_020`, fail closed, `0` = off); an open question reads and
  writes NO saved conversation, sees NO accounts, and cannot arm Verify, and is answered under the public
  `DEFAULT_SYSTEM`, not the owner's live-edited prompt (which stays PIN-only — so a visitor gets the
  day-one assistant, not the owner's current doctrine; switching that is a one-line change the owner
  would have to ask for, knowing the prompt text then becomes retrievable by a visitor). The ⚙ editor,
  ⏱ schedules, Clear and history stay behind the PIN. Real balances never enter this repo or the served files. Position TICKERS are
  held-name information too: they were scrubbed from the tree on 2026-09-29
  (comments, tests, demo data), but git history still contains them — the owner
  declined a rewrite (2026-09-30; see Settled owner rulings). The five
  public feed functions are anon-callable by design (public market data,
  rosters fixed server-side / in committed config — not open proxies);
  unauthenticated invocations can burn function/egress quota, bounded by
  session-aware caches + single-flight. `quote-proxy` (owner ruling
  2026-07-14) takes an **arbitrary** ticker, so it is not roster-bounded like
  the five feeds; its guard is an **Origin allowlist** (site origin only) plus
  an in-memory cache — browser-enforced and unspoofable from page JS, but a
  non-browser client can forge the Origin header, so this is an abuse
  speed-bump on the paid plan's egress IP, not a hard auth wall. `desk-news`
  holds the service key for its daily AI counter only: since 2026-12-29 it reads no
  account, and marks only the tickers the caller sent. `desk-heatmap` holds it too, solely for the
  `desk_feed_cache` table (`desk_006`, RLS deny-all) that persists its daily
  multi-period sweep — public market percentages only. `desk-econ` v3 (deployed
  2026-10-01, owner-approved) holds it too, solely for that
  table's `econ:treasury` row — public Treasury yield observations only.
- **The watchlists need the PIN on the server (owner 2026-11-16: "yes, everything PIN only"; `desk_029`).** From
  2026-07-30 to then (audit 2026-09-29, C1, an accepted residual) `desk_get_watchlists_open` / `desk_set_watchlists_open`
  (`desk_012`/`desk_014`) were granted to ANON, so anyone holding the public anon key could read and rewrite the roster.
  `desk_029` takes EXECUTE on both from `anon` and `authenticated` (service_role keeps it) and adds two PIN doors that
  call them once `desk_pin_who` accepts the PIN: `desk_get_watchlists_pin(pin)` (any desk PIN — the CI test credential
  reads) and `desk_set_watchlists_pin(pin, new_lists, expected_version)` (the OWNER only). `desk-watchlist`, whose reply
  carries the list names and symbols, asks `desk_pin_who` too (POST only; no PIN → 401 without asking the database, a
  wrong one → 401 and a counted miss, a lock → 429). The page sends the tab's PIN (`deskTabPin()` in `data.js`). The
  morning scan (`tools/watchlist-scan.mjs`, paused) read the roster with the anon key and is now refused (it exits 2).
  **LIVE since 2026-11-16**: `desk_029` applied (above) and `desk-watchlist` v12 deployed from `main` at `50a4c13` (`verify_jwt` ON as
  before; Supabase version 11 → 12). Live checks with the page's publishable key: no PIN and an empty PIN 401 `The desk PIN is
  required.`, GET 405, preflight 200 with `POST, OPTIONS`; no wrong PIN was sent (it would count). Rollback: redeploy
  `supabase/functions/desk-watchlist/index.ts` as of `cbf8166` (md5 `0a26ca389373d6b436819c34d63dd9ff`, v11's source) with
  `verify_jwt` ON AND re-grant the two open doors (the migration's `-- revert:` line) — the old function serves anyone, so it
  goes back only together with the open doors; the page keeps working either way (it sends a PIN the old function ignores and
  calls the `_pin` doors, which stay).
  Kept from before, and still enforced: **roster text never reaches the assistant unfiltered**: `desk-cron-ask` and `desk-ask` send only
  regex-validated tickers under positional `List N` labels (titles and free text
  are withheld, so the assistant can no longer refer to a list by name), capped at
  300 symbols with the block emitted last, and wrap the snapshot as untrusted data.
  Headlines and ticker chips remain third-party text, delimited only.
- **Accepted residual — `desk-layers` (deployed 2026-11-14, owner: "Deploy it now").** It is anon-callable like the other public feeds, but its reply is ~2 MB and, while a day's sweep is behind, each request spends up to ~3.5 s of Yahoo fetches; a script calling it in a loop costs egress and Yahoo requests until the day's sweep is done (bounded by the roster, ~600 symbols a day). It reads `desk_watchlists` with the service key for TICKERS only (regex-validated, ≤300, no titles) and holds the key for `desk_feed_cache`. Since 2026-12-29 the names that are only on a watchlist leave it with the desk PIN alone; `desk-options` answers only with the PIN.
- **Accepted residual — the News topic box can spend a model call (2026-10-17, LIVE since 2026-10-19).** Since `desk_023` was applied and `desk-news` v15 deployed, an anonymous visitor (or a script that forges the Origin header) can make `desk-news` call Haiku 5.5 on the owner's Anthropic account, up to `NEWS_TOPIC_AI_DAILY_CAP` interpretations per Pacific day (default 300 ≈ a cent; atomic in `desk_023`; `0` = off, no deploy). `desk-news` already held the service key (held-ticker ranking); it now also holds `ANTHROPIC_API_KEY` and reaches the counter RPC. The model is handed ONLY the cleaned typed topic — never holdings, accounts, a PIN or page data — and its reply can only become a validated short search phrase; its own error text and the key never leave the function (a status or an error name is all that is logged). The counter table has no policy and no browser-role privilege (service_role gets EXECUTE on the function only).
- **Supabase Defaults — AUDITED 2026-10-29 (data.md → *Supabase Defaults*); re-run `tools/supabase-defaults-check.sql` (read-only, every row `ok`) on every security audit, beside `tools/secret-columns-audit.sql`.** **Check 1 (default grants) — FOUND and FIXED by `desk_025`:** five tables (`desk_ask_schedule`, `desk_chat_memory`, `desk_feed_cache`, `desk_system_prompt`, `desk_watchlists`) still gave `anon` and `authenticated` TRUNCATE, REFERENCES, TRIGGER and MAINTAIN (Postgres 17.6), and `postgres`'s default privileges in `public` hand all four to both roles on every future table; TRUNCATE skips RLS. `supabase/migrations/desk_025_revoke_browser_table_extras.sql` revokes the four on every `public` table and in those defaults, and refuses to commit unless both of data.md's check queries come back empty; **APPLIED 2026-10-30** (owner: "paste it in the SQL yourself") through the Supabase MCP `apply_migration` as version `20261030194853` — the body without its own `begin`/`commit` (the tool wraps one), so the DO check ran inside it; the connector raised no question, as expected: its destructive-SQL detector looks at how each statement STARTS, and a `revoke` / `alter default privileges` statement is never one it stops, whatever privileges it names (see *Applying a migration* below). Verified live: both of data.md's check queries return 0 rows, `anon` keeps SELECT on `desk_watchlists`, `service_role` is untouched, the anon-key `desk_get_watchlists_open` call still answers 200, and `postgres`'s defaults now give the browser roles only SELECT/INSERT/UPDATE/DELETE. Not reachable and accepted: `supabase_admin`'s own default privileges in `public` grant the same, and `postgres` is not a member of it — they touch only a table `supabase_admin` creates there, and every desk table is created by `postgres`; the script's row `1c` (data.md's third query, added 2026-11-05) confirms `supabase_admin` owns no table, view or foreign table in `public` — run live 2026-11-05: all seven rows `ok`, and the same query aimed at `postgres` finds the 12 desk relations, so the check can fire. A false `1c` is raised with the owner, never fixed in a migration. **Check 2 (pg_net)** — installed; the PUBLIC grant on `net.http_request_queue` and its three rules are the *Secret columns* kept deferral (PR #351, merged); confirmed 2026-10-29: `net`, `extensions`, `cron`, `vault` each answer the anon key `PGRST106` (only `public`, `graphql_public` exposed), `pg_graphql` is not installed (`/graphql/v1` answers "not enabled"), and no `public` function reads `net.*`. **Check 3 (leaked-password protection) — N/A:** the desk uses PIN login and Supabase Auth holds no user (`auth.users` is empty); the check's row turns false the day one appears.
- **Third-party widget embeds — RETIRED 2026-08-07 (owner ruling), machinery REMOVED 2026-12-25.**
  **The desk runs no vendor JS and carries zero iframes.** The loader (`loadWidgets()`),
  the `#acctWidgets` row and `config/widgets.json` left the repo in the codebase overhaul, so
  a config edit can no longer bring a widget back; git history has them (last in `scripts/app.js`).
  The rules below stay as the contract any re-added embed must meet,
  NOT a description of what the page does today.
  (owner request 2026-07-15; panels removed in
  favour of the accounts-row layout 2026-07-16): the desk embeds TradingView
  widgets — the one place it runs vendor JS. Each widget is a **direct cross-origin iframe** on
  `tradingview-widget.com` (NOT a `srcdoc` doc — a srcdoc frame inherits the
  PARENT origin, so `allow-same-origin` there would put the vendor script
  same-origin with the desk and expose `sessionStorage`/the PIN; this was
  caught in PR #72 review and fixed). A real cross-origin `src` gives the frame
  TradingView's own origin, so the browser same-origin policy walls it off from
  the desk — it cannot read the page DOM, the PIN, or account data. The
  `sandbox` (`allow-scripts allow-same-origin allow-popups ...`) is
  defence-in-depth; `allow-same-origin` there refers to TradingView's origin,
  not the desk's. The frame also carries a tight Permissions-Policy
  `allow="accelerometer; gyroscope; magnetometer"` — motion sensors ONLY (the
  set TradingView's own official embed grants), deliberately NOT camera/
  microphone/geolocation/clipboard/payment, and scoped to the frame's own vendor
  origin. Historical note: the grant reaches only the DIRECT vendor frame — the
  now-removed **ticker tape**'s accelerometer probe fired inside a TradingView
  **nested sub-frame** the outer `allow` couldn't propagate into, so hydrate
  logged one benign `accelerometer is not allowed` violation (PR #78). With the
  ticker gone (2026-07-16) that warning no longer fires; the tightly-scoped
  **S3** accelerometer allowlist (exact-string match only; every other console
  error still fails) is now dormant but retained in case a future TV widget
  probes the same sensor — NOT to be widened, and never widen S1. **FRED (`fred-glance`, owner request 2026-07-15) is a SECOND
  embed provider on the same footing** — a direct cross-origin iframe on
  `research.stlouisfed.org` (self-contained, no parent-page vendor script),
  sandboxed identically; `allow-same-origin` there refers to FRED's origin.
  Every widget frame (the accounts-row calendar/FRED) sits
  **above the fold**, so all loads defer to the **first user interaction**
  (pointer/scroll/key/touch, PR #76 pattern) — S1's load-time check never
  interacts, so nothing third-party runs on initial paint and the S1 console
  gate stays clean (do NOT widen the S1 allowlist for widget origins; the
  deferred hydration is the containment). Residual:
  each vendor sees the viewer's IP/UA and sets its own cookies in its own frame;
  no desk data crosses the boundary. Roster is owner-controlled
  (`config/widgets.json`).
- **A browser-side third-party DATA call — CNBC (owner request 2026-10-01).** The live 2Y/10Y/20Y are fetched by each viewer's browser from `quote.cnbc.com` (CNBC refuses servers). This is a plain data `fetch`, NOT vendor JS or an iframe, so the "the desk runs no vendor JS and zero iframes" ruling above stands untouched. Residual: CNBC sees each viewer's IP, user-agent and the page origin (`https://akyachtsman.github.io/`, the default referrer) on every poll; **no desk data crosses** — the request carries only a fixed public URL — and the reply is parsed field by field as untrusted data (`econLiveParseCnbc`: numbers and times only, a non-matching shape is dropped). It is an unofficial endpoint: CNBC can change or block it at any time and the rows then say NOT LIVE and show their official Treasury/FRED reading. The 1D span adds a second browser call of the same kind to `ts-api.cnbc.com` (CNBC's chart feed, `ECON_CHART_URL`; one request per yield, only while 1D is showing) on the same footing. The S1/S3 console allowlist is widened by exactly these two URL prefixes (`OPTIONAL_FEED`, `OPTIONAL_FEED_CHARTS`) and nothing else.
- **Applying a migration through the Supabase connector (data.md → *MCP Configuration*, owner ruling 2026-10-30; read it before any `apply_migration`).** The question that stopped `desk_024` comes from Supabase's hosted MCP server, not from Claude: it pauses `execute_sql` and `apply_migration` with a form whenever its detector fires — a statement that STARTS with `DROP`, `DELETE` or `TRUNCATE`, an `ALTER TABLE … DROP COLUMN`, an `UPDATE` with no `WHERE`, or an `EXECUTE` of a string that starts that way. It splits the text on `;`, so a statement inside a function or `DO` body counts; a comment, the word inside a `REVOKE`/`GRANT`, or a string that is not `EXECUTE`d, does not. A project thread runs Claude Code remotely and cannot draw the form, so the call ends at the 60-second tool timeout. Therefore: (1) a migration WITHOUT one of those shapes — a `revoke`-only one such as `desk_025` included — goes through the connector from the thread, and the SQL Editor is NOT offered for it; (2) a migration WITH one is never applied from a project thread: the thread finishes the committed file, its header, its `-- revert:` line and the scratch-Postgres proof, then hands the owner ONE line to paste into a claude.ai chat that has the Supabase connector — `Apply migration <path> from akyachtsman/claude.trading at <commit> to Supabase project "trading dashboard" with apply_migration (name <migration_name>), answer the confirmation, then report the result and run <the header's check>.` — where the form appears and the owner answers it; the SQL Editor (the SQL unchanged) is the fallback behind that, and an Editor-applied migration has no `list_migrations` row, so the committed file stays the record; the thread then verifies with a read-only query; (3) every such migration is asked for ONE AT A TIME, naming the file, this project and the statements that make it destructive — a standing "go ahead", the PR's approval or another migration's answer is not it — and the session that applies it posts Supabase's result verbatim the moment the call returns: the tool's response, the `list_migrations` row and the header's check output; (4) `execute_sql` is never the route for destructive SQL, and SQL is NEVER reworded or split to slip past the detector (a `DROP` assembled from pieces, a prune dropped to keep a word out) — that is a knowing deviation (`global.md`). The rolled-back verify probes (`tools/*-verify.sql`) whose denials begin with `delete` or `truncate` fall under (2) and (4) when run live: hand them to the same chat rather than reword them.
- **Working-credential reach — MEASURED 2026-10-14; anything WIDER than this later is a finding** (owner request: "measure what YOUR OWN credentials reach before touching the database"). With the Supabase MCP the session connects as `postgres`, **not a superuser, `BYPASSRLS` true**, `application_name` `mgmt-api`, and `list_projects` shows **FOUR projects** in the one organisation — `trading dashboard` (`kwugzhyfjevzwgplhtsd`, the ONLY one this repo may touch) and three belonging to the owner's other repositories (not named in this public file). That is wider than this file used to imply; **knowing the reach is not permission to use it** (the dedicated-project ruling above stands: stay in this project, and ask the owner for anything outside it). `service_role` holds SELECT, INSERT and the privilege to empty the table on every `desk_*` table by project default, so a new table's privileges are revoked and MEASURED, never assumed (`tools/ask-model-tier-verify.sql`). The check, run at session start:
  `select current_user, session_user, (select rolsuper from pg_roles where rolname = session_user), (select rolbypassrls from pg_roles where rolname = session_user), (select application_name from pg_stat_activity where pid = pg_backend_pid());` — expected `postgres | postgres | false | true | mgmt-api` — plus `mcp__Supabase__list_projects` (expected: four).
- **Secret columns — AUDITED 2026-10-27 (data.md → *Secret Columns*); none is readable by a low role.** Re-run `tools/secret-columns-audit.sql` (read-only, every row `ok`) on every security audit and after any migration that adds a secret column; extend its inventory with the column. Inventory: `desk_users.salt` / `pin_hash` (the PIN, salted SHA-256), Vault's `cron_secret` / `anon_key`, `cron.job.command`, and pg_net's `net.http_request_queue.headers` (the decrypted cron headers, held for the seconds a request is queued); no account number is stored (labels are short names; position rows carry `sym`/`qty`/`mkt`/`unrl`/`dayPct`), no Storage bucket exists, and API keys and the IBKR token are function secrets, not columns. Lowest roles tested: `anon` (a visitor) and `authenticated` (no Auth user exists), by grants AND over the API with the anon key — `desk_users` answers `42501`, any non-public schema `PGRST106` (only `public`, `graphql_public` are exposed), and `pg_graphql` is not enabled; the CI test PIN reaches data only through the PIN RPCs, none of which returns `salt` or `pin_hash` (they appear only inside the hash comparison) or any account number. The lock is a NAMED permission, not a row policy: no browser-role privilege on `desk_users` at all (stronger than a column grant), RLS on with no policy, and SECURITY DEFINER PIN RPCs as the only door; Vault and `cron` give the browser roles no schema USAGE, and the cron jobs read Vault at run time (no literal secret in `cron.job`). **Kept deferral — pg_net grants PUBLIC (accepted 2026-10-27, platform default):** `net.http_request_queue` and `net._http_response` are owned by `supabase_admin`, have no RLS and carry a PUBLIC grant (`=arwdDxtm`), with USAGE on `net` for `anon`/`authenticated` — and `anon` can EXECUTE `net.http_post`. This project's `postgres` role is not their owner and cannot revoke it. It is unreachable today only because `net` is not an exposed API schema and no `public` function reads it. **NEVER add `net` (or `extensions`, `cron`, `vault`) to the API's exposed schemas, enable `pg_graphql` without re-running the audit, or write a `public` function that reads `net.*`** — any of those would hand a visitor the cron secret. Revisit when Supabase changes the default or the owner asks. **Finding FIXED 2026-10-27 (not a secret column):** the CI test PIN (`is_test`) used to pass `desk_get/set_system_prompt`, `desk_get/set_ask_schedule` and the legacy `desk_set_watchlists(pin)` (2026-10-25 security review, HIGH; repo audit I1). `supabase/migrations/desk_024_test_pin_owner_only.sql` adds ONE `and not u.is_test` to each PIN lookup, as `desk_021` does; `desk_login` is unchanged so CI still unlocks. It was proven on a scratch Postgres first by `tools/test-pin-owner-only-verify.sql` (15 steps; fails on the pre-desk_024 bodies, passes after, and catches 9 of 9 mutants: the clause dropped from each function, `anon` EXECUTE revoked, `security invoker`, an unpinned `search_path`, and `desk_login` refusing the test user). **APPLIED 2026-10-27, owner-approved, by the owner pasting the file's five functions into the Supabase SQL Editor**, because their bodies hold statements that start with `delete`: the hosted Supabase MCP server's destructive-SQL detector paused the call with a form a project thread has nowhere to draw, and it timed out (see *Applying a migration* above; today that migration would go through a claude.ai chat first). As a result it has no `list_migrations` row. Read back: all five bodies equal the file's once the Editor's CRLF line ends are stripped; still SECURITY DEFINER with `search_path=public`; ACLs unchanged (`anon`, `authenticated`, `service_role` EXECUTE, no PUBLIC). The probe was then run live through `execute_sql`: `all_pass: true`, 15 of 15, rolled back, with no probe row left behind. `blockRosterWrites` also refuses `desk_set_system_prompt` / `desk_set_ask_schedule` in every sweep (`ownerWrites`, asserted in S69). Rollback: re-create the five functions without the clause (the file's `-- revert:` line).
- **NEVER send a browser-shaped `user-agent` on an edge function's own
  Supabase REST call** (learned the hard way, 2026-07-29). This project's
  service key is the newer `sb_secret_…` format, and the API gateway refuses a
  secret key whenever the request looks like it came from a browser — a
  `Mozilla/5.0` UA is enough. The reply is `401 Forbidden use of secret API key
  in browser`, which a `.catch(() => null)` will happily swallow into a silent
  empty result (this cost a full debugging round on `desk-watchlist`: the
  function 502'd with no clue, and the table read only worked once the UA was
  dropped). The `UA` const belongs on OUTBOUND third-party fetches (Yahoo,
  Stooq, FRED) and nowhere else.
- Server-side keys (`SUPABASE_SERVICE_ROLE_KEY`, `ANTHROPIC_API_KEY`, IBKR
  token/query-id, `CRON_SECRET`) live only in edge-function secrets;
  `cron_secret`/`anon_key` also sit in Vault for pg_cron header assembly —
  never client-side, never committed. GitHub keeps only
  `RULES_TEST_API_KEY` (the AI answer check's own key, 2026-12-29; `.main/SECURITY.md`) and
  `TEST_AUTH_CREDENTIAL` (`KEEPALIVE_PAT` and its consumer `keepalive.yml`
  were both retired 2026-08-22; secret deletion owner-confirmed, so this is
  the enumeration, not a pending state). **`CRON_SECRET` became an ALTERNATIVE AUTH for
  `desk-ask` on 2026-08-11** (`desk-cron-ask` — see the functions map): a
  scheduled run has nobody present to type the PIN, and the PIN cannot be
  replayed server-side because only its salted hash is stored. The secret is
  function-env + Vault only, so nothing the browser can reach gained a second
  door; but it does mean `CRON_SECRET` now unlocks the assistant as the owner,
  not just the sync jobs — treat it as a credential of the same weight as the
  PIN, and never expose it to a client or a repo.
- **Outage runbook (live panels lamp STALE and/or login fails):** the org is on the
  **Pro plan** (verified 2026-09-30 via the Supabase MCP `get_organization`), and Pro
  projects are not auto-paused for inactivity — the old "free-tier auto-pause" theory
  does not apply. Check in order: the project's status in the Supabase dashboard
  (a paused or unhealthy project is a billing/restore action), the edge-function logs
  (`function_edge_logs`: 5xx or `WORKER_RESOURCE_LIMIT` per function), then upstream
  Yahoo/Nasdaq reachability. Early-warning signals: the S14 canary failing in
  `qa-live.yml` and `cron.job_run_details` gaps. The IBKR Flex token expires
  about **2027-12-24** (renewed 2026-12-24 for 1 year, the longest IBKR allows; renew in
  Client Portal → update the `IBKR_FLEX_TOKEN` function secret). Sign of an expired token: the
  Accounts panel reads STALE and the `desk-ibkr-sync` log says `Flex SendRequest 1012: Token has
  expired`, while `cron.job_run_details` still says succeeded (it records only the request).
  The Accounts stamp warns 14 days ahead from `IBKR_TOKEN_EXPIRES` in `scripts/config.js`, a date set
  by hand: at every renewal update that constant and the dates in `.main/`.
