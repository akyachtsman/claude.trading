/* The helpers the edge functions copy from each other (run: `node --test tools/unit/`).

   Each function in supabase/functions/ is one self-contained file (.main/RULINGS.md), so a helper two functions need is
   written in both. These tests keep the copies from drifting apart unseen:
     - a name declared at the top of two or more functions has ONE text in all of them, unless server-copies.json
       records how many different texts it has today (`differs`);
     - that record only shrinks: a name with fewer texts than recorded, or no longer shared, must be corrected there;
     - every function's NYSE holiday calendar agrees with the page's (scripts/data.js) for the years it carries.
   A name in `differs` is either drift to bring in line, or one name used for two jobs to rename; which, is decided when
   that function is next deployed. Texts are compared after esbuild has stripped types, comments and layout. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { ROOT, transpile, loadEdge, loadData } from './lib.mjs';

const FUNCTIONS = readdirSync(path.join(ROOT, 'supabase/functions')).sort();
const RECORD = JSON.parse(readFileSync(path.join(ROOT, 'tools/unit/server-copies.json'), 'utf8')).differs;

/* esbuild prints every top-level declaration from column 0 and indents what is inside it. */
function topLevel(code) {
  const out = new Map(); let name = null, buf = [];
  const flush = () => { if (name) out.set(name, buf.join('\n').trim()); name = null; buf = []; };
  for (const line of code.split('\n')) {
    const m = /^(?:async\s+)?(?:function\*?|const|let|var|class)\s+([A-Za-z_$][\w$]*)/.exec(line);
    if (m) { flush(); name = m[1]; buf = [line]; continue; }
    if (name && line !== '' && !/^[\s})\]]/.test(line)) { flush(); continue; }
    if (name) buf.push(line);
  }
  flush(); return out;
}
const texts = new Map();   /* name -> [[function, text], ...] */
for (const f of FUNCTIONS) {
  for (const [n, t] of topLevel(transpile(path.join(ROOT, 'supabase/functions', f, 'index.ts')))) {
    if (!texts.has(n)) texts.set(n, []);
    texts.get(n).push([f, t]);
  }
}
const shared = [...texts].filter(([, v]) => v.length >= 2);
const variants = (v) => new Set(v.map((x) => x[1])).size;

test('the scan reads the functions (a changed esbuild layout would read nothing)', () => {
  assert.ok(FUNCTIONS.length >= 14 && shared.length > 80, `${FUNCTIONS.length} functions, ${shared.length} shared names`);
  assert.ok(texts.get('NYSE_HOLIDAYS').length >= 8);
});

test('a helper copied into two or more functions has one text in all of them, or is recorded as differing', () => {
  for (const [name, v] of shared) {
    const allowed = RECORD[name] || 1;
    assert.ok(variants(v) <= allowed, `${name} now has ${variants(v)} different texts (${allowed} recorded) across ${v.map((x) => x[0]).join(', ')}: make the copies the same, or rename the one that does a different job`);
  }
});

test('the record of differing copies only shrinks, and stays true', () => {
  for (const [name, n] of Object.entries(RECORD)) {
    const v = texts.get(name) || [];
    assert.ok(v.length >= 2, `${name} is no longer in two functions: remove it from server-copies.json`);
    assert.equal(variants(v), n, `${name} has ${variants(v)} different texts, not the ${n} recorded: correct server-copies.json`);
    assert.ok(n > 1, `${name} is recorded with ${n}: remove it`);
  }
});

test('every function\'s NYSE holiday calendar agrees with the page\'s for the years it carries', () => {
  const page = [...loadData().NYSE_HOLIDAYS];
  for (const [f, text] of texts.get('NYSE_HOLIDAYS')) {
    const mine = Array.from(vm.runInNewContext(`${text}\n;[...NYSE_HOLIDAYS]`)).sort();   /* the table alone: no need to start the function */
    assert.ok(mine.length > 15, `${f}: ${mine.length} dates read`);
    const years = new Set(mine.map((s) => s.slice(0, 4)));
    assert.deepEqual(mine, page.filter((s) => years.has(s.slice(0, 4))).sort(), f);
  }
});

/* Known difference, found 2026-12-25: the page ends the session at 1 PM ET on an early-close day (NYSE_EARLY_CLOSES);
   these functions' own copies of the check use 4 PM every day, so on those afternoons they keep the short open-market
   cache for three more hours. A deploy needs the user's approval each time, so each copy is brought in line when its
   function is next deployed; this test turns real then. */
test('a function that knows the early closes carries the page\'s own, for the years its holiday calendar carries', () => {
  const page = [...loadData().NYSE_EARLY_CLOSES];
  let seen = 0;
  for (const f of FUNCTIONS) {
    const src = readFileSync(path.join(ROOT, 'supabase/functions', f, 'index.ts'), 'utf8'), m = /const NYSE_EARLY_CLOSES = new Set\(\[([^\]]*)\]\)/.exec(src);
    if (!m) continue;
    seen++;
    const mine = m[1].match(/\d{4}-\d{2}-\d{2}/g).sort(), years = new Set(/const NYSE_HOLIDAYS = new Set\(\[([^\]]*)\]\)/.exec(src)[1].match(/\d{4}(?=-)/g));
    assert.deepEqual(mine, page.filter((s) => years.has(s.slice(0, 4))).sort(), f);
  }
  assert.ok(seen >= 1, 'desk-news carries them');
});
const EARLY_PENDING = new Set(['desk-market', 'desk-heatmap']);   /* desk-news was brought in line with the news watch (2026-12-28) */
for (const f of ['desk-market', 'desk-heatmap', 'desk-news']) {
  test(`${f}: the market is shut after 1 PM ET on an early-close day, as on the page`, EARLY_PENDING.has(f) ? { todo: 'brought in line at the function\'s next approved deploy' } : {}, () => {
    const at = new Date('2026-12-24T19:00:00Z');   /* 2 PM ET on Christmas Eve, an hour after the early close */
    assert.equal(loadData().marketSessionOpen(at), false, 'the page');
    const edge = loadEdge(f, ['marketSessionOpen'], { require: { 'npm:fast-xml-parser@4': { XMLParser: class {} } } }).marketSessionOpen;
    assert.equal(edge(at), false, f);
    /* and the rest of that day and an ordinary day stand as before: open at noon ET, open at 2 PM ET the day before */
    assert.equal(edge(new Date('2026-12-24T17:00:00Z')), true, f + ' before the early close');
    assert.equal(edge(new Date('2026-12-23T19:00:00Z')), true, f + ' on a full day');
  });
}
