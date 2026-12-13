# Sandboxed local runs — full record

Moved verbatim from `CLAUDE.md` on 2026-12-13 (the one-layout move, claude.directives #529). The outline that sessions read is `.main/TESTING.md` → *Sandboxed local runs*; this file keeps the full text, measurements and history.

What a local Playwright run in this sandbox **cannot** tell you — record per
`test.md` → *Sandboxed local runs*, so a green local run is never read as
broader than it is:
- **Re-measured 2026-10-25: Chromium build 1243 is now under `/opt/pw-browsers`, so `desktop` and `mobile-chrome` launch with the kit's own config; WebKit (`tablet`, `iphone`) does NOT** — `browser-ladder.js webkit` ended CEILING after all three rungs, the proxy refusing `cdn.playwright.dev` and `playwright.download.prss.microsoft.com` (`connect_rejected`). WebKit results, the iPhone fit check among them, come from CI. Wrong once either host is reachable or the image carries WebKit.
- **Re-measured 2026-10-13: the ladder did NOT launch a browser in that sandbox.**
  Every rung ended `Failed to download Chrome for Testing 153.0.8010.12 (playwright
  chromium v1243) … Download failure, code=1` from `cdn.playwright.dev`, with the
  committed and the refreshed `browser-ladder.js` alike (so the cause is the
  environment, not the 2026-10-13 refresh), and only the preinstalled build 1194
  exists under `/opt/pw-browsers`. A local run there needs a scratch wrapper config
  that imports the kit's `playwright.config.js` and sets
  `launchOptions.executablePath` to `/opt/pw-browsers/chromium` (S5, S20 and S55
  passed that way on `desktop`); delete the wrapper afterwards. This is wrong again
  once `cdn.playwright.dev` is reachable or the sandbox image carries build 1243.
  The bullet below describes 2026-09-29:
- **All four projects run locally now** (verified 2026-09-29):
  `.github/scripts/browser-ladder.js` installs the kit's Chromium build (1243) and
  WebKit into `/opt/pw-browsers`, so `desktop`, `mobile-chrome`, `tablet` and
  `iphone` launch with the kit's own `playwright.config.js` and no `executablePath`
  override (set `APP_URL` to a local `http-server`). Local WebKit is slower and
  shows failures the CI runners do not (S26 on iphone and S42/S45 on tablet failed
  identically on the untouched base here), so a red local WebKit run is a question
  for CI, not a verdict.
- **Keep run output out of the tree**: set `PLAYWRIGHT_JSON_OUTPUT_FILE` and pass
  `--output` to a scratch path, or a run wipes and rewrites `.agent-reports/`.
- **`pw.local.config.mjs` stays in `.git/info/exclude`** (it reads `PW_CHROMIUM`, which the composite does not set), so it is never committed or scanned. The env-parity guard that once had to skip it (`check-ui-suite-env.py`) was retired upstream in 2026-10.
- **Overlay scrollbars reserve no layout width here**, so the S40 roster-column
  residual (a 9–10 character symbol clipping where a bar takes width) cannot be
  reproduced in this sandbox at all.
- S1/S3 fail locally on the agent proxy's MITM CA, and S2/S10/S14 on Supabase
  being unreachable. Falsified: S1 passes with `--ignore-certificate-errors`.
