# CI — claude.trading

Full record: `docs/ci-local-deviations.md`. Upstream: the callers in `.github/workflows/` call
claude.directives' `shared-*.yml` at `@v1`.

## Local deviations from the upstream templates
Each is marked `LOCAL ADDITION` in its file; keep them on every refresh.
- `qa.yml` `notify` job: a PR-scoped, stale-SHA-guarded "QA green" wake comment; fires for drafts too;
  a failed comment is a `::warning::`. It is the only wake signal (the watcher workflows are retired).
  Its `needs` accept a `qa`, `news-checks` or `news-client-mutants` skipped by `ui-changes`' decision,
  never one skipped by a failure.
- `grep-invert: live only` on the `qa` caller; `grepInvert` in `playwright.config.js` reads `GREP_INVERT`.
- `workers: 1` on every project in `playwright.config.js`: two projects run side by side, never two files of
  one project (a WebKit file beside a WebKit file runs up to three times slower). `tools/unit/ui-specs.test.mjs` holds it.
- The two WebKit projects (tablet, iphone) take turns: `tests/lib/turn.js`, taken by the `webkitTurn` worker fixture in
  `tests/lib/desk.js` (owner 2026-12-25). On a slow runner iphone used to start beside tablet, where a scenario takes
  up to twice as long. It does not shorten a run: a 31-34 minute run is a slow runner (WebKit 1.3-1.4x, PR #435).
  `tools/unit/ui-specs.test.mjs` holds it.
- The build (`.main/PROJECT.md` → Build): `qa.yml`'s `BUILD_CMD`, its `qa` caller's `build-cmd` and
  `pages-deploy.yml`'s `build-cmd` are ONE command, `node tools/stamp-version.mjs`; `BUILD_PATHS` names it.
  `tools/unit/stamp-version.test.mjs` holds them in step.
- `pages-deploy.yml`'s `source` job: the deploy runs only when Settings → Pages reads "GitHub Actions"; on the
  branch source the run warns and publishes nothing. `qa-live.yml` watches both `pages-build-deployment` and
  `Pages Deploy`.
- `qa.yml`'s symlink step also runs with this build (the browser job here runs for page paths only).
- The `html-validate` step, pinned through the ui-tests lockfile.
- The extended secret scan in the `project-checks` job: `git grep` over every tracked file for Anthropic /
  Supabase-secret / GitHub-token / JWT / private-key shapes, plus every shape of the composite's own
  pattern (`qa` can be skipped; `project-checks` runs on every PR).
- The `concurrency` block (supersede in-flight runs).
- The `ui-changes` job with its tailored `UI_PATHS` regex; its outputs decide what a PR runs:
  - `qa` (Static Checks + the browser suite, all four projects): only when a `UI_PATHS` path or a
    `package.json` / lockfile changed.
  - `harness` (the mutant harnesses, `news-checks`): `supabase/`, `tools/`, `scripts/data.js`,
    `scripts/config.js`, `config/econ-indicators.json`, `qa.yml`.
  - `news_client` (`news-client-mutants`: S75 under the 42 page mutants, two shards): `scripts/core/`, `panels/`, `shell/`, `data.js`, `config.js`,
    `index.html`, `styles/`, the kit, its runner, `qa.yml`.
  - A manual dispatch runs everything.
- No `push` trigger on `qa.yml` (accepted risk: `main` moving between the PR run and the squash merge).
- `playwright.config.js` sets `grep: /live only/i` for a `workflow_run` event, so the deploy-triggered
  `qa-live.yml` run is only S10, S11, S14 (S15–S19 skip); a manual dispatch of `qa-live.yml` runs all.
- The iPad and iPhone (WebKit) projects run on every PR that changes the page (its only WebKit run).
- `news-checks` (on a `postgres:16` service container, gated by `harness`): the News helper's server checks
  and `desk_023`, `tools/pin-lockout-check.py` (`desk_026`), `tools/pin-change-check.py` (`desk_027`).
- `server-checks`: `node --test 'tools/unit/*.test.mjs'` and `ask-model-parity.mjs` on every PR; plus
  `econ-check.mjs --mutants`, `ask-gate-check.mjs --mutants` and the morning scan's selftest and mutants
  when `harness` is true. In `notify`'s `needs`, like `news-checks` and `news-client-mutants`.
- The suite's own fixtures and shared helpers are in `tests/lib/desk.js`, and its scenarios are filed by panel
  ([TESTING.md](TESTING.md)); the template's `tests/lib/auth.js` and `fixtures.js` are not installed (revisit if the
  desk gate gains an identifier step).
- `.github/scripts/package.json` (no lockfile) is the template's CommonJS manifest; its `nodemailer`
  dependency serves only the absent `cron-notify.yml`.
- `"Artifact"` in `.claude/settings.json`'s allowlist.

## Deliberately absent
- `cron-notify.yml` (its task is the bootstrap stub; the real scheduled work runs as `pg_cron` in Supabase).
- The retired watcher workflows: `ci-monitor.yml`, `ci-notify.yml`, `codex-monitor.yml`,
  `pages-monitor.yml`, `pages-retry.yml`.

## pg_cron exception (GLOBAL_INDEX.md → *Exceptions*)
- `desk-ibkr-sync` (`desk_005`, 22:35 / 09:35 UTC) and `desk-cron-ask` (`desk_018`, every 5 minutes; paused)
  stay on `pg_cron`: both use the cron-secret door, whose secret lives only in the function env and Vault;
  `desk-cron-ask` needs a reliable 5-minute tick on Pacific wall-clock time; `cron.job_run_details` is
  their record. The morning scan is a Routine, not either of these.
