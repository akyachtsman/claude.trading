# claude.trading index

This is a code project: the shared index's "Code work" table applies in full.

## Every start

1. [PROJECT.md](PROJECT.md).
2. [RULINGS.md](RULINGS.md).

## Read before the work

| Work | Read |
| --- | --- |
| Any change to the page, a script, an edge function, a migration or a tool | [ARCHITECTURE.md](ARCHITECTURE.md), then the `docs/architecture/` topic file it names |
| Writing code in this repo | [CODING.md](CODING.md) |
| The look, the palette, the house-style move | [DESIGN.md](DESIGN.md) |
| Security, keys, Supabase, any database work, a migration, a deploy | [SECURITY.md](SECURITY.md) |
| Tests, QA, the UI kit, the scenario list | [TESTING.md](TESTING.md) |
| CI workflows, a directives refresh, the local CI deviations | [CI.md](CI.md) |
| The Strategies Chart's scoring rules | `specs/layers-heat-map/LAYERS_HEAT_MAP.md` (the master; the owner rules on it) |
| A feature's spec chain | `specs/README.md` (where a spec and `.main/` disagree, `.main/` wins) |

## Exceptions

- **Palette** (`design.md`, house palette): this project keeps its own colours and fonts — the light
  "Daylight desk ledger" palette, IBM Plex Sans and Mono, and the dark charts scope on `.area-charts`;
  `tokens.css` declares every house token name in this palette (owner, 2026-10-29). → [DESIGN.md](DESIGN.md)
- **Edge functions** (`CODE_REUSE.md` section 1, one definition): each edge function stays one self-contained
  file, with no shared `_shared/` module; `tools/unit/server-copies.test.mjs` keeps the copied helpers in step
  (settled by the owner). Revisit when a bug is traced to copies drifting apart. → [CODING.md](CODING.md)
- **Overscroll** (`design.md` → *iPhone and iPad*, which allows `overscroll-behavior: contain` on pop-overs and
  dialog bodies): stricter here, no shorthand and no `-y` form anywhere on the page, dialogs and pop-overs
  included (owner, ruling D of the Strategies rules file; S42 scans every rule and inline style). → [DESIGN.md](DESIGN.md)
- **Scheduled jobs** (`global.md` → *Automations*, no database scheduler): `desk-ibkr-sync` and
  `desk-cron-ask` stay on `pg_cron`, so the cron secret never gets a copy in GitHub (owner, 2026-11-04).
  Revisit when a job fails because of `pg_cron` itself, or the user asks. → [CI.md](CI.md)
- **Shared CI templates**: the `LOCAL ADDITION`s listed in [CI.md](CI.md) are kept on every refresh;
  `cron-notify.yml` is deliberately absent (declined 2026-08-26); the kit's `tests/lib/auth.js` and
  `fixtures.js` are not installed (`.claude/directive-sync.json` → `refresh_kept`); the suite's own are in `tests/lib/desk.js`.
- **Settings allowlist** (`test.md`: `.claude/settings.json` copied verbatim): `"Artifact"` is added to
  the allowlist (owner-approved local addition).
- **Percentages**: a price change shows 2 decimals (finance convention); allocation-style percentages
  stay whole. → [CODING.md](CODING.md)
- **Gain/loss colours**: P&L only, except the digits of the Economy panel's change figure (owner,
  2026-10-02); green and red also mean buy and short on the Gauges panel's dials, in its own inks (owner,
  2026-12-26, ruling U), and long and short on the browser tab icon (owner, 2026-12-28). → [CODING.md](CODING.md)
