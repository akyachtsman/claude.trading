# Rulings — claude.trading

The user's standing rulings, the rule alone. Panel-specific rulings live with their rules in the
`docs/architecture/` topic files and the Strategies rules file (section 7); the Exceptions are in
[GLOBAL_INDEX.md](GLOBAL_INDEX.md).

## Backend and data
- Dedicated Supabase project only ("trading dashboard"): never put desk tables, RPCs or functions in
  another project. If no slot exists, stop and ask. Any resource decision outside this repo needs the
  user's approval first.
- Every deploy, migration, data reset or destructive command needs the user's explicit approval, each time.
- Live mode is real data or nothing: no panel renders demo or made-up data outside `?demo=1`; a failed
  feed shows an empty state with a STALE lamp and a fast, visibility-aware retry, or keeps the last good live render.
- Real balances never enter this repo or the served files; held-name tickers neither (tests use invented
  names). The watchlist is never derived from holdings. Never copy the user's questions, answers or
  holdings into this repo.
- One PIN locks the whole live page (1 hour, then it locks itself); the lock is page-only — the public
  feed functions stay anon-callable. The PIN is kept for the tab only: never a device copy, cookie or
  other stored copy. Never put the PIN, or a way to derive it, in the repo.
- The watchlists are PIN-only on the server (`desk_029`).
- Ask the desk's open (no-PIN) path is off (`OPEN_ASK_DAILY_CAP=0`).
- The user picks the model that answers Ask the desk; the database row is the gate.
- The live yields have no fallback source: CNBC or NOT LIVE.
- The desk runs no vendor JS and no iframes (the embed loader and `config/widgets.json` were removed 2026-12-25).
- The Strategies Chart's rules file (`specs/layers-heat-map/LAYERS_HEAT_MAP.md`) is the only master;
  the owner rules on the scoring (INVEST, which wrote it, was closed 2026-11-18); code.TRADE writes a
  change only on his ruling.
- Dropped and paused: the morning emails (all three, 2026-11-12; the task is kept paused — never
  re-enable without asking), the 10 AM trading-signal push (2026-11-17), `desk-cron-ask`'s pg_cron job
  (2026-12-09; resume with `active := true` once a schedule is saved).
- Merge your own PRs per `git.md` → *Conditional Auto-Merge on Green*; never wait for the user to merge.

## Page
- Never `overscroll-behavior: contain` (the shorthand) or any `-y` form on this page.
- Gain/loss colours are P&L only (the one exception is in GLOBAL_INDEX.md → *Exceptions*).
- The three charts are the **Long, Short and Daily stochastic** (owner, 2026-12-29; Pro 1, 2, 3 before). Daily is the
  15-minute day-trading chart; the 14-3-3 on daily bars is Short, wherever it is named. Say "Long stochastic" / "Short
  stochastic" in full where the bare word could read as a trade. → `docs/architecture/charts-panes-and-stochastics.md`
- Never silently shrink an expected scope: build the full thing or ask first (a caption is not consent).

## Settled — do not re-raise as findings
Report one of these as SETTLED; reopen only when its trigger fires or the user asks.

| Item | Ruling | Revisit when |
|---|---|---|
| Git-history position tickers | Leave; no history rewrite. | The user decides the held names must not be discoverable. |
| `desk_018` cron timeout | Skip; no migration to raise the `pg_net` timeout. | Timed-out scheduled asks are seen and matter. |
| Shared `_shared/` edge module | Skip; each edge function stays one self-contained file. `tools/unit/server-copies.test.mjs` keeps the copies in step. | A bug traced to the copies drifting apart. |
| Version token stamped at deploy | Skip (owner 2026-12-25: "this is how we've been doing it so let's keep it"). Pages stays on the branch deploy, no build; the one `?v=` token is set by hand with every change to a page asset. Built in #436 and taken out the same day. | The user asks for it, or a forgotten token leaves visitors on old files. |
| LIVE lamp colour | Stays green: `--color-status-live` (`#177C4B` light, `#2ecb57` dark charts scope), its own token, never `--color-gain`. | The user asks for another colour: change the token only. |
