// Playwright configuration template for static HTML apps.
// Copy to .github/scripts/ui-tests/playwright.config.js and customize.
// Replace all REPLACE_* placeholders before use.

import { join } from 'node:path';
import { defineConfig, devices } from '@playwright/test';

// Failure screenshots land where the ui-suite composite's upload step looks for
// them: `.agent-reports/screenshots/` at the WORKSPACE root. Derived from
// GITHUB_WORKSPACE when it is set (every CI job), never from this file's depth:
// a hard-coded `../../../` is right only when the kit sits exactly at
// .github/scripts/ui-tests/, and a moved UI_TESTS_DIR (cicd-setup.md Step 2
// allows it) wrote the screenshots outside the workspace, where upload-artifact
// only warns and the artifact silently omits them (audit 2026-10-11, M-10). The
// relative form remains the local fallback, for a hand run from the shipped path.
const SCREENSHOT_DIR = process.env.GITHUB_WORKSPACE
  ? join(process.env.GITHUB_WORKSPACE, '.agent-reports', 'screenshots')
  : '../../../.agent-reports/screenshots';

export default defineConfig({
  testDir: './tests',
  timeout: 30_000,
  retries: 1,
  // LOCAL ADDITION: scenario-title exclusion, set by the `grep-invert: live only`
  // input on qa.yml's `qa` caller, which shared-qa.yml exports to its UI job as
  // GREP_INVERT — the ui-suite composite has no such input. Unset = run everything. 'i' matches the CLI's
  // --grep-invert, which is what qa.yml used to pass through the composite.
  grepInvert: process.env.GREP_INVERT ? new RegExp(process.env.GREP_INVERT, 'i') : undefined,
  // LOCAL ADDITION (owner 2026-11-13, Actions minutes): the run qa-live.yml
  // starts after a Pages deploy runs ONLY the scenarios that need the live
  // backend — the ones titled `live only` (S10, S11, S14; S15–S19 still skip
  // without RUN_ASSISTANT_TESTS). Everything else ran on the pull request,
  // against the same files, minutes earlier; repeating all ~300 against the
  // deployed copy cost ~50 runner minutes per merge. A called workflow sees its
  // CALLER's event, and only qa-live.yml is started by `workflow_run`, so a
  // manual dispatch of qa-live.yml (and every local run) still runs everything.
  // S10 and S14 run on all four projects, so every viewport class still
  // reports a result for the ui-suite's viewport gate.
  grep: process.env.GITHUB_EVENT_NAME === 'workflow_run' ? /live only/i : undefined,
  reporter: [['list'], ['json', { outputFile: '../../../.agent-reports/playwright-results.json' }]],
  use: {
    baseURL: (process.env.APP_URL || 'https://akyachtsman.github.io/claude.trading/').replace(/\/?$/, '/'),
    /* Bounded actions: the default (0 = unlimited) lets one hung click run to
       the test timeout — an S3 sweep attempt burned 8 minutes that way on
       WebKit once the vendor widget frames hydrate mid-sweep and keep the
       network busy (qa-live run 113). 10s is generous for any real action. */
    actionTimeout: 10_000,
    /* The OTHER half of the same guard, and it was missing here while
       actionTimeout was not. Navigation defaults to 0 = NO timeout, so a hung
       goto() runs to the test timeout exactly as the hung click above did —
       which makes every per-scenario budget arithmetic over an unbounded term.
       A guard that fails open is indistinguishable from one that passes. */
    navigationTimeout: 30_000,
    headless: true,
    screenshot: 'only-on-failure',
    video: 'off',
    trace: 'on-first-retry',
  },
  outputDir: SCREENSHOT_DIR,
  // LOCAL ADDITION (2026-12-25): `workers: 1` on every project below. The suite is filed by panel (16 spec files), and
  // without the limit the runner's two workers take two files of the SAME project, so a WebKit file runs beside another
  // WebKit file. Measured on the PR runner: S69 on the iPhone project went from 15-20 s to 25-51 s, and scenarios that had
  // passed for weeks ran out of time or lost a race. With one worker a project, two PROJECTS run side by side, each in
  // file order: what the single spec file gave before the split. The workers are as busy as before, so the run is no longer.
  // tools/unit/ui-specs.test.mjs fails if a project loses the limit.
  projects: [
    // Desktop first. global.md requires laptop + tablet + phone coverage, and a
    // device-emulated project has a FIXED viewport, so neither 1440x900 nor any
    // explicit resize is reachable from one. Until 2026-08-22 this matrix was
    // Pixel 5 + iPhone 12 — both PHONES — so two of the three required classes
    // had no project at all. A viewport that is never instantiated produces no
    // failing test, which is why the suite stayed green while telling us nothing
    // about them.
    //
    // 1440 matters specifically here: this project's widest tier is gated at
    // min-width 1400 (the three-across desk row) and the desk row itself at
    // 1120. Neither had ever been rendered by a test.
    {
      name: 'desktop',
      workers: 1,
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
    },
    {
      // Tablet is its own class, not an interpolation between the other two.
      //
      // PORTRAIT, and the orientation is the whole point: this entry is 810
      // wide, while the landscape variant is 1080. Checked against THIS
      // project's breakpoints rather than the template's assumed 1023 band —
      // ours are 1120 (desk row stacks) and 1400 (three-across), with mid-tier
      // rules at 860/900/1119. So 810 lands in a genuine tablet band, distinct
      // from the 390-wide phones and from 1440 desktop, and cannot masquerade
      // as either. Do not switch this to landscape without re-checking those
      // numbers.
      name: 'tablet',
      workers: 1,
      use: { ...devices['iPad (gen 7)'] },
    },
    {
      name: 'mobile-chrome',
      workers: 1,
      use: { ...devices['Pixel 5'] },
    },
    {
      // WebKit, the engine of every iPhone browser, and the only WebKit project
      // here: keep it (test.md → UI coverage gates, *Overlays fit and scroll*).
      // A Chromium phone profile does not stand in for it.
      name: 'iphone',
      workers: 1,
      use: { ...devices['iPhone 12'] },
    },
  ],
});
