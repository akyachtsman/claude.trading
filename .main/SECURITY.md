# Security — claude.trading

Outline. The full record (audit results, measurements, history): `docs/security-constraints.md`.
The dedicated-project and approval rulings are in [RULINGS.md](RULINGS.md).

## Boundary
- The Supabase anon key is public by design; RLS default-deny + SECURITY DEFINER PIN RPCs are the boundary.
- Every PIN is checked in ONE place, `desk_pin_who` (`desk_026`); never write a door that hashes for itself
  (`desk-ask-and-cron.md` → *Load-bearing rules*).
- Server keys (`SUPABASE_SERVICE_ROLE_KEY`, `ANTHROPIC_API_KEY`, IBKR token and query id, `CRON_SECRET`)
  live only in edge-function secrets; `cron_secret` / `anon_key` also in Vault for pg_cron. Never
  client-side, never committed. GitHub keeps only `TEST_AUTH_CREDENTIAL`
  and `RULES_TEST_API_KEY` (a separate key for the AI answer check; never the app's own).
- `ai-answers.yml` is the only workflow that names `RULES_TEST_API_KEY`: `workflow_dispatch` only, run by the
  repository's owner from `main`, results sealed (its logs and artifacts are public). Never add a trigger to it, delete one
  of its runs (their titles carry the spending total) or print an answer, a mark or a cost in its log.
- `CRON_SECRET` also unlocks `desk-ask` as the user (scheduled runs): treat it like the PIN.
- Never send a browser-shaped `user-agent` on an edge function's own Supabase REST call: the `sb_secret_…`
  key is then refused (`401 Forbidden use of secret API key in browser`), and a `.catch(() => null)`
  hides it. The `UA` const is for outbound third-party fetches (Yahoo, Stooq, FRED) only.

## Accepted residuals (live)
- PIN guessing through the RPC (RLS cannot rate-limit): bounded by the `desk_026` lockout and the
  user's 16+ character passphrase (`desk_027`, ~240 guesses a day); the lock is desk-wide, so 10 wrong
  PINs an hour keep the user out too (`desk-ask-and-cron.md` → *The PIN lockout*).
- The PIN sits in `sessionStorage` for the tab only; boot wipes the retired `localStorage` copy.
- `desk-ask`'s open path is OFF (`OPEN_ASK_DAILY_CAP=0`, set by the user; a no-PIN question answers 400).
  If it is turned back on: up to the cap a Pacific day (unset = 25; atomic in `desk_020`; fail closed;
  `0` = off), no saved conversation, no accounts, no Verify, the public `DEFAULT_SYSTEM`, never the
  user's live prompt (switching that is the user's call, knowing the prompt becomes retrievable).
  The ⚙ editor, ⏱ schedules, Clear and history stay behind the PIN.
- Held-name tickers remain in git history (settled, RULINGS.md).
- The five public feed functions are anon-callable (public market data; rosters fixed server-side or in
  committed config; not open proxies); quota burn is bounded by session-aware caches + single-flight.
- `quote-proxy` takes any ticker: its guard is an Origin allowlist (site origin) + an in-memory cache —
  a speed bump; a non-browser client can forge the Origin.
- Service-key holders and what leaves them: `desk-news` (its AI counter only; it reads no account and marks only the
  tickers the caller sent), `desk-heatmap` (the `desk_feed_cache` table only), `desk-econ` (the
  `desk_feed_cache` row `econ:treasury` only), `desk-layers` (tickers from `desk_watchlists`, regex-validated, ≤300,
  no titles; `desk_feed_cache`; a name that is only on a watchlist leaves with the desk PIN alone), `desk-options` (PIN only).
- Never mark, rank or list anything by the user's holdings or watchlists on a reply that needs no PIN.
- A feed that refuses the tab's PIN locks the tab (`deskPinRefused`): never keep polling with a refused PIN.
- `desk-layers`: a ~2 MB reply; while a day's sweep is behind, each request spends up to ~3.5 s of Yahoo
  fetches (bounded by the roster, ~600 symbols a day).
- The News topic box: a visitor (or a forged Origin) can make `desk-news` call Haiku 5.5, up to
  `NEWS_TOPIC_AI_DAILY_CAP` a Pacific day (default 300; atomic in `desk_023`; `0` = off, no deploy).
  The model gets only the cleaned typed topic; its reply can only become a validated short phrase; the
  key and its error text never leave the function. The counter table has no policy and no browser-role
  privilege (service_role gets EXECUTE on the function only).
- The news watch (`desk-news`, `{action:'watch'}`; deployed 2026-12-28 with the owner's "yes"): a visitor (or a
  forged Origin) can make it read the watch feeds and call the same model, at most once per 30 minutes per function
  instance (one answer is kept), each reading one unit of the SAME daily cap. The model gets only public headlines; its
  answer can only pick headline numbers and fill checked fields (level, sector, day, a short line with no link); the
  headline, source, link and time shown are the feed's own, and the page writes them as text and links only https.
- CNBC (browser-side data calls to `quote.cnbc.com` and, for 1D/1W, `ts-api.cnbc.com`; not vendor JS): sees each viewer's IP, user-agent and origin; no desk
  data crosses; replies parsed field by field as untrusted; an unofficial endpoint (failure = NOT LIVE).
  The S1/S3 console allowlist is widened by exactly `OPTIONAL_FEED` and `OPTIONAL_FEED_CHARTS`.

## Watchlists (`desk_029`)
- The open reader/writer are closed to `anon` and `authenticated` (service_role keeps them); two PIN doors
  call them once `desk_pin_who` accepts: `desk_get_watchlists_pin(pin)` (any desk PIN, the CI test
  credential included) and `desk_set_watchlists_pin(pin, new_lists, expected_version)` (the user only).
- `desk-watchlist` asks `desk_pin_who` too: POST only; no PIN → 401 without asking the database; wrong →
  401 and a counted miss; locked → 429. The page sends the tab's PIN (`deskTabPin()`).
- Rollback = redeploy `desk-watchlist` as of `cbf8166` (md5 `0a26ca389373d6b436819c34d63dd9ff`,
  `verify_jwt` ON) AND re-grant the two open doors (the migration's `-- revert:` line) — only together.
- The paused morning scan reads the roster with the anon key and is now refused (exits 2).
- Roster text reaching the assistant: only regex-validated tickers under positional `List N` labels
  (titles and free text withheld), ≤300 symbols, the block emitted last, wrapped as untrusted data.
  Headlines and ticker chips are third-party text, delimited only.

## Supabase Defaults (data.md)
- On every security audit run `tools/supabase-defaults-check.sql` (read-only, every row `ok`) beside
  `tools/secret-columns-audit.sql`.
- Check 1: fixed by `desk_025` (TRUNCATE, REFERENCES, TRIGGER, MAINTAIN revoked from the browser roles on
  every `public` table and in `postgres`'s defaults). `supabase_admin`'s own defaults are not reachable;
  row `1c` confirms it owns nothing in `public`; a false `1c` is raised with the user, never fixed in a migration.
- Check 2 (pg_net): the PUBLIC grant is the kept deferral below; `net`, `extensions`, `cron`, `vault` answer
  `PGRST106`; `pg_graphql` is not installed; no `public` function reads `net.*`.
- Check 3 (leaked-password protection): N/A while `auth.users` is empty; its row turns false the day one appears.

## Secret columns (data.md)
- Re-run `tools/secret-columns-audit.sql` (read-only, every row `ok`) on every security audit and after any
  migration that adds a secret column; add the column to its inventory.
- Inventory: `desk_users.salt` / `pin_hash`, Vault's `cron_secret` / `anon_key`, `cron.job.command`,
  `net.http_request_queue.headers`. No account number is stored; no Storage bucket; API keys and the IBKR
  token are function secrets.
- The lock: no browser-role privilege on `desk_users`, RLS on with no policy, SECURITY DEFINER PIN RPCs as
  the only door; no browser-role USAGE on Vault or `cron`; the cron jobs read Vault at run time.
- The CI test PIN (`is_test`) is shut out of the user-only doors (`desk_024`: prompt, schedule, legacy
  roster; `desk_login` is unchanged so CI still unlocks); `blockRosterWrites` refuses `desk_set_system_prompt` / `desk_set_ask_schedule` in every sweep.
- Kept deferral — pg_net grants PUBLIC on `net.http_request_queue` / `net._http_response` (platform
  default; `postgres` cannot revoke). NEVER add `net` (or `extensions`, `cron`, `vault`) to the API's
  exposed schemas, enable `pg_graphql` without re-running the audit, or write a `public` function that
  reads `net.*`. Revisit when Supabase changes the default or the user asks.

## Applying a migration through the Supabase connector (data.md → *MCP Configuration*)
- The connector pauses `execute_sql` / `apply_migration` with a form (which a project thread cannot draw)
  when a statement STARTS with `DROP`, `DELETE` or `TRUNCATE`, is an `ALTER TABLE … DROP COLUMN`, an
  `UPDATE` with no `WHERE`, or an `EXECUTE` of such a string. It splits on `;`, so function and `DO`
  bodies count; a comment, a `REVOKE`/`GRANT`, or a non-`EXECUTE`d string does not.
1. Without such a statement: apply through the connector from the thread; do not offer the SQL Editor.
2. With one: never from a project thread. Finish the file, its header, its `-- revert:` line and the
   scratch-Postgres proof, then hand the user ONE line for a claude.ai chat with the Supabase connector:
   `Apply migration <path> from akyachtsman/claude.trading at <commit> to Supabase project "trading dashboard" with apply_migration (name <migration_name>), answer the confirmation, then report the result and run <the header's check>.`
   The SQL Editor (SQL unchanged) is the fallback; an Editor-applied migration has no `list_migrations`
   row, so the committed file is the record. The thread then verifies with a read-only query.
3. Ask for each such migration one at a time, naming the file, this project and the destructive
   statements; a standing go-ahead or another answer is not it. Post Supabase's result verbatim: the
   tool's response, the `list_migrations` row and the header's check output.
4. `execute_sql` is never the route for destructive SQL; never reword or split SQL to slip past the
   detector. The rolled-back `tools/*-verify.sql` probes whose denials begin with `delete` or `truncate`
   fall under 2 and 4 when run live.

## Working-credential reach
- Run at session start, before touching any database:
  `select current_user, session_user, (select rolsuper from pg_roles where rolname = session_user), (select rolbypassrls from pg_roles where rolname = session_user), (select application_name from pg_stat_activity where pid = pg_backend_pid());`
  — expected `postgres | postgres | false | true | mgmt-api` — plus `mcp__Supabase__list_projects`
  (expected: four projects). Anything wider is a finding.
- Only `trading dashboard` (`kwugzhyfjevzwgplhtsd`) may be touched; knowing the reach is not permission.
- `service_role` holds SELECT, INSERT and TRUNCATE on every `desk_*` table by project default: a new
  table's privileges are revoked and MEASURED, never assumed (`tools/ask-model-tier-verify.sql`).

## Third-party embeds (retired and removed; the contract if one returns)
- No vendor JS, zero iframes. The loader (`loadWidgets()`), its markup and `config/widgets.json` were removed
  2026-12-25, so no config edit can bring an embed back; git history has them (last in `scripts/app.js`).
- A re-added embed must be a direct cross-origin iframe (never `srcdoc`), sandboxed
  (`allow-scripts allow-same-origin allow-popups …`, same-origin meaning the vendor's), with
  `allow="accelerometer; gyroscope; magnetometer"` only, loaded on the first user interaction. Never widen
  the S1 allowlist for a widget origin; the S3 accelerometer exact-string allowlist stays dormant and is
  never widened. TradingView (`tradingview-widget.com`) and FRED (`fred-glance`, `research.stlouisfed.org`) were the
  providers; the roster is user-controlled. Residual: each vendor sees the viewer's IP/UA and sets its own
  cookies in its own frame; no desk data crosses.

## Outage runbook (STALE lamps and/or login fails)
- The org is on the Pro plan (no inactivity pause). Check in order: the project's status in the Supabase
  dashboard; `function_edge_logs` (5xx or `WORKER_RESOURCE_LIMIT` per function); upstream Yahoo/Nasdaq.
- Early warnings: S14 failing in `qa-live.yml`; gaps in `cron.job_run_details`.
- The IBKR Flex token expires about 2027-12-24 (renewed 2026-12-24 for 1 year; Client Portal → update `IBKR_FLEX_TOKEN`, then `IBKR_TOKEN_EXPIRES` in `scripts/config.js`, which drives the Accounts stamp's 14-day warning).
