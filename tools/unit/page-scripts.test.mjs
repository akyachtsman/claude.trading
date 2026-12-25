/* The page's scripts as index.html loads them (run: `node --test tools/unit/`).

   The page is plain scripts that share one scope: scripts/config.js, data.js, layers.js and sim.js (rules, no screen
   code), then scripts/core/ (helpers that know no panel), scripts/panels/ (one panel per file, the largest in two or
   more) and scripts/shell/ (the lock, the pollers, the panel strip, start-up). These tests hold that filing: every
   file is loaded once and in layer order, under one ?v token; none grows past its budget; and no name is declared at
   the top of two files, which the browser would either refuse (const / let) or silently let the later file win
   (function). The name check reads declarations that start a line, which is how every page script is written. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { ROOT } from './lib.mjs';

const html = readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const tags = [...html.matchAll(/<script src="(scripts\/[^"?]+)(\?v=[^"]*)?"><\/script>/g)].map((m) => ({ file: m[1], v: m[2] || '' }));
const loaded = tags.map((t) => t.file);
const RULES = ['scripts/config.js', 'scripts/data.js', 'scripts/layers.js', 'scripts/sim.js'];
const LAYERS = ['core', 'panels', 'shell'];
const NOT_A_PAGE_SCRIPT = ['scripts/layers-worker.js'];   /* started by the page as a Worker, never by a script tag */
const BUDGET = 100000;                                    /* bytes, for a core, panel or shell script */

function walk(dir) {
  return readdirSync(path.join(ROOT, dir)).flatMap((n) => {
    const rel = dir + '/' + n;
    return statSync(path.join(ROOT, rel)).isDirectory() ? walk(rel) : rel.endsWith('.js') ? [rel] : [];
  });
}
const layerOf = (f) => { const m = /^scripts\/([^/]+)\/[^/]+\.js$/.exec(f); return m ? LAYERS.indexOf(m[1]) : -1; };

test('index.html loads every script under scripts/ exactly once, and none that is not there', () => {
  const onDisk = walk('scripts').filter((f) => !NOT_A_PAGE_SCRIPT.includes(f)).sort();
  assert.deepEqual([...loaded].sort(), onDisk);
  assert.equal(new Set(loaded).size, loaded.length, 'a script is loaded twice');
});

test('the layers load in order: the rules files, then core, panels and shell, with start-up last', () => {
  assert.deepEqual(loaded.slice(0, RULES.length), RULES);
  const rest = loaded.slice(RULES.length);
  assert.ok(rest.length > 0, 'no core, panel or shell script is loaded');
  for (const f of rest) assert.notEqual(layerOf(f), -1, `${f} is in no layer folder (${LAYERS.join(', ')})`);
  for (let i = 1; i < rest.length; i++) {
    assert.ok(layerOf(rest[i - 1]) <= layerOf(rest[i]), `${rest[i]} loads after ${rest[i - 1]}, which is in a later layer`);
  }
  assert.equal(rest[rest.length - 1], 'scripts/shell/boot.js');
});

test('every stylesheet and script of the page carries the same ?v token', () => {
  const styles = [...html.matchAll(/<link rel="stylesheet" href="styles\/[^"?]+(\?v=[^"]*)?">/g)].map((m) => m[1] || '');
  assert.ok(styles.length > 0 && tags.length > 0);
  const tokens = new Set([...styles, ...tags.map((t) => t.v)]);
  assert.equal(tokens.size, 1, `more than one token: ${[...tokens].join(' ')}`);
  assert.match([...tokens][0], /^\?v=[0-9a-z]+$/);
});

test('a core, panel or shell script is strict and stays under its size budget', () => {
  for (const f of loaded.slice(RULES.length)) {
    const src = readFileSync(path.join(ROOT, f), 'utf8');
    assert.ok(src.startsWith("'use strict';\n"), `${f} does not open with 'use strict'`);
    assert.ok(Buffer.byteLength(src) <= BUDGET, `${f} is ${Buffer.byteLength(src)} bytes, over the ${BUDGET} budget: split it`);
  }
});

test('no name is declared at the top of two page scripts', () => {
  const seen = new Map();
  for (const f of loaded) {
    const src = readFileSync(path.join(ROOT, f), 'utf8');
    for (const m of src.matchAll(/^(?:async\s+)?(?:function\*?|const|let|var|class)\s+([A-Za-z_$][\w$]*)/gm)) {
      assert.ok(!seen.has(m[1]) || seen.get(m[1]) === f, `${m[1]} is declared in ${seen.get(m[1])} and in ${f}`);
      if (seen.has(m[1])) assert.fail(`${m[1]} is declared twice in ${f}`);
      seen.set(m[1], f);
    }
  }
  assert.ok(seen.size > 1000, `only ${seen.size} names read: the pattern no longer matches how the scripts are written`);
});
