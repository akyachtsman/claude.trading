# `specs/` and `tools/`

Moved verbatim from `CLAUDE.md` on 2026-12-13 (the one-layout move, claude.directives #529). Routed from `.main/ARCHITECTURE.md`.

## Map summary

- `specs/` — one SDD artifact chain per feature (brief/spec/plan/tasks/design/analysis;
  index in `specs/README.md`). Each doc carries a STATUS banner; where a spec and
  this file disagree, this file is authoritative.
- `tools/` — re-runnable measurement scripts (`heatmap-quote-check.mjs`,
  `sr-level-backtest.mjs`, `sr-swing-variants.mjs`) and the edge-function gate checks
  (**`pin-lockout-check.py`** + **`pin-lockout-verify.sql`**: `desk_026`'s lockout on a scratch replay of the migrations — 80 probe steps, a 30-way burst, 19 mutants — run by CI's `news-checks` job; **`pin-change-check.py`** + **`pin-change-verify.sql`**: `desk_027`'s passphrase change on the same replay — 37 probe steps, 17 mutants — run beside it; **`older-saves-check.py`**: `desk_031` and `desk_032` on the same replay, with two sessions that really overlap — 16 mutants — in the same job; `fixtures/desk_026_revert.sql` holds the eleven previous PIN function bodies;
  `ask-gate-check.mjs [--mutants]`: desk-ask's three doors and the open cap, against the
  committed source with the pinned esbuild — `npm ci --prefix tools` once; it also holds the model-tier checks),
  **`ask-model-parity.mjs`** (the model list is ONE list in the `desk_021` CHECK, `desk-ask`'s `TIER_IDS` and `scripts/data.js`'s `ASK_MODELS`; `--selftest`),
  **`chat-history-model-verify.sql`** (the `desk_022` probe: one rolled-back DO block, run after applying it — 12 steps through the real RPC as `anon`), **`ask-model-tier-verify.sql`** (the `desk_021` privilege/denial/stamp probe: one DO block that always rolls back — run it after applying the migration; `ask-model-tier-sql-mutants.py` with `ask-model-tier-sql-stub.sql` proves it by failing it on 31 single- or two-edit mutants of the migration against a scratch Postgres (30 by the probe — one of them because the migration then fails to apply — and one, a Haiku seed, by the harness's own check that a fresh row holds the decided Opus 5.5 seed), and `ask-model-tier-client-mutants.py` does the same for the panel's guards against S69 and, with `--sources`, for the collapsed sources footer against S70 — 13 mutants), and
  **`watchlist-scan.mjs`** (the morning scan: Long stochastic crossings across the whole roster and red-day runs, run by a
  weekday Routine that emails the owner; `--selftest`, and `watchlist-scan-mutants.mjs` changes the tool one thing at a time and demands the selftest fail; → `docs/architecture/morning-scan.md`),
  **`ai-answers/`** (the AI answer check, `ai-answers.yml`: the committed AI code asked with the real models; `.main/TESTING.md` → *AI answer check*),
  and the News topic AI helper's checks (**run by CI since 2026-10-19**, owner: "yes" — `qa.yml`'s `news-checks` job when `supabase/` or `tools/` changed, the page mutants in `news-client-mutants`, two shards, when the files they anchor on or the runner change): **`news-topic-check.mjs [--mutants]`** (desk-news's `interpret` and search paths against the committed source with esbuild and stubbed collaborators: 23 checks, 51 mutants), **`news-ai-quota-verify.sql`** + **`news-ai-quota-check.py`** (the `desk_023` probe, 32 steps, run on a scratch Postgres with a 20-way burst proving the counter atomic, Ask's counter independent, and 12 migration mutants) and **`news-topic-client-mutants.py`** (42 mutants of the panel's guards against S75, on desktop and mobile-chrome); **`tools/unit/`** (2026-10-25: `node --test 'tools/unit/*.test.mjs'`, run by CI's `server-checks` job — node:test unit tests of `scripts/data.js` and the internal helpers of desk-cron-ask, desk-ibkr-sync, quote-proxy, desk-charts, desk-market, desk-heatmap, desk-watchlist and desk-maps, loaded by `tools/unit/lib.mjs` with the pinned esbuild and a stubbed `fetch`; a known bug is a `todo` test, reported and not failing; the holiday-table checks start FAILING on December 1 of the last year `NYSE_HOLIDAYS` covers, on purpose); `strategies/` — the stochastic
  investing doctrine the panes and the assistant follow; `README.md` — the
  one-page orientation.

