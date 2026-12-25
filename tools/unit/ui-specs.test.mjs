/* The layout of the browser suite (run: `node --test tools/unit/`).

   The scenarios are filed by panel in .github/scripts/ui-tests/tests/<panel>.spec.js; the generic ones (S1-S4, NAV,
   CTRL, DISMISS) stay in app.spec.js; the fixtures and the helpers two files share are in tests/lib/desk.js. With
   more than one file, two things no longer fail by themselves and are held here:
     - a scenario number is used ONCE across all the files (two changes can each add "S89" without a git conflict);
     - every spec file takes `test` from lib/desk.js, never from @playwright/test: that `test` carries the PIN guard,
       and a scenario without it can send fake PINs to the live backend and lock the desk (.main/TESTING.md). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { ROOT } from './lib.mjs';

const DIR = path.join(ROOT, '.github/scripts/ui-tests/tests');
const specs = readdirSync(DIR).filter((f) => f.endsWith('.spec.js')).sort();
const read = (f) => readFileSync(path.join(DIR, f), 'utf8');
const titles = (src) => [...src.matchAll(/^test(?:\.\w+)?\(\s*(['"`])((?:\\.|(?!\1).)*)\1/gm)].map((m) => m[2]);

test('the suite is read (a changed layout would read nothing)', () => {
  assert.ok(specs.length >= 10, `${specs.length} spec files`);
  assert.ok(specs.flatMap((f) => titles(read(f))).length >= 86);
});

test('every scenario has an id, and no id is used twice across the spec files', () => {
  const seen = new Map();
  for (const f of specs) for (const t of titles(read(f))) {
    const id = /^([A-Z]+\d*):/.exec(t)?.[1];
    assert.ok(id, `${f}: a scenario title starts with its id and a colon ("S89: ..."), not "${t.slice(0, 40)}"`);
    assert.ok(!seen.has(id), `${id} is in ${seen.get(id)} and in ${f}: take the next free number`);
    seen.set(id, f);
  }
});

test('every spec file takes `test` from lib/desk.js (the PIN guard), never from @playwright/test', () => {
  for (const f of specs) {
    const src = read(f);
    assert.ok(!/from\s+['"]@playwright\/test['"]/.test(src), `${f} imports @playwright/test directly`);
    assert.match(src, /^import \{ test\b[^}]*\} from '\.\/lib\/desk\.js';$/m, `${f} does not import test from ./lib/desk.js`);
  }
  assert.match(read('lib/desk.js'), /pinGuard: \[async/, 'lib/desk.js defines the pinGuard fixture');
});

test('a spec file stays under 150 KB: split it by subject before it passes', () => {
  for (const f of specs) assert.ok(readFileSync(path.join(DIR, f)).length <= 150_000, `${f} is ${readFileSync(path.join(DIR, f)).length} bytes`);
});

test('every project in playwright.config.js runs on one worker: two files of one project never run side by side', () => {
  const cfg = readFileSync(path.join(DIR, '../playwright.config.js'), 'utf8');
  const projects = cfg.slice(cfg.indexOf('  projects: ['));
  const names = [...projects.matchAll(/^ {6}name: '([\w-]+)',$/gm)].map((m) => m[1]);
  assert.deepEqual(names, ['desktop', 'tablet', 'mobile-chrome', 'iphone']);
  for (const n of names) assert.match(projects, new RegExp(`^ {6}name: '${n}',\\n {6}workers: 1,$`, 'm'), `the ${n} project has no \`workers: 1\``);
});
