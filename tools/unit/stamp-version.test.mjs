/* The build: the version token a deploy stamps into index.html (run: `node --test tools/unit/`).

   tools/stamp-version.mjs is the whole build (.main/PROJECT.md -> Build). Two things are held here:
     - the stamp itself: every reference gets the new token, and a page it cannot stamp completely is refused;
     - the three places that name the build say the same command, and the live check watches both deploys. Nothing
       fails by itself when they drift: the suite would test a page the deploy does not publish, or a deploy would
       go unwatched (claude.directives .main/HOSTING.md). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { ROOT } from './lib.mjs';
import { stamp } from '../stamp-version.mjs';

const html = readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const wf = (f) => readFileSync(path.join(ROOT, '.github/workflows', f), 'utf8');

test('every ?v= reference of the page gets the new token, and nothing else changes', () => {
  const out = stamp(html, '0a1b2c3d4e');
  assert.ok(out.count >= 30, `only ${out.count} references`);
  assert.equal((out.html.match(/\?v=0a1b2c3d4e"/g) || []).length, out.count);
  assert.equal((out.html.match(/\?v=/g) || []).length, out.count);
  assert.equal(out.html.replaceAll('?v=0a1b2c3d4e"', `?v=${out.was}"`), html, 'the page differs outside its tokens');
  assert.equal(stamp(out.html, out.was).html, html, 'stamping back does not give the page back');
});

test('a page that cannot be stamped completely is refused', () => {
  assert.throws(() => stamp(html.replace(/\?v=[0-9a-z]+"/, '?v=other1"'), 'abc'), /different tokens/);
  assert.throws(() => stamp(html + '<script src="x.js?v="></script>', 'abc'), /not of the form/);
  assert.throws(() => stamp('<!doctype html><title>x</title>', 'abc'), /no \?v= reference/);
  for (const bad of ['', 'A1', 'a-1', 'a b', 'a"b']) assert.throws(() => stamp(html, bad), /must be \[0-9a-z\]\+/, `token "${bad}"`);
});

test('run with no token and no GITHUB_SHA, the tool stops and writes nothing', () => {
  const env = { ...process.env }; delete env.GITHUB_SHA;
  assert.throws(() => execFileSync(process.execPath, [path.join(ROOT, 'tools/stamp-version.mjs')], { env, stdio: 'pipe' }), /no token/);
  assert.equal(readFileSync(path.join(ROOT, 'index.html'), 'utf8'), html);
});

test('the deploy, the pull-request suite and its path filter name one build', () => {
  const CMD = 'node tools/stamp-version.mjs';
  const deploy = wf('pages-deploy.yml'), qa = wf('qa.yml');
  assert.deepEqual([...deploy.matchAll(/^ {6}build-cmd: (.*)$/gm)].map((m) => m[1]), [CMD], 'pages-deploy.yml');
  assert.deepEqual([...qa.matchAll(/^ {6}build-cmd: (.*)$/gm)].map((m) => m[1]), [CMD], "qa.yml's qa caller");
  assert.deepEqual([...qa.matchAll(/^ {2}BUILD_CMD: (.*)$/gm)].map((m) => m[1]), [CMD], "qa.yml's env");
  for (const f of [deploy, qa]) assert.deepEqual([...f.matchAll(/^ {6}site-dir: (.*)$/gm)].map((m) => m[1]), ["'.'"]);
  const paths = /^ {2}BUILD_PATHS: '(.*)'$/m.exec(qa);
  assert.ok(paths && new RegExp(paths[1]).test('tools/stamp-version.mjs'), 'BUILD_PATHS does not name the build');
});

test('the deploy publishes only on the Actions source, and the live check watches both deploys', () => {
  const deploy = wf('pages-deploy.yml');
  assert.match(deploy, /^name: Pages Deploy$/m);
  assert.match(deploy, /^ {2}deploy:\n {4}needs: source\n {4}if: needs\.source\.outputs\.actions == 'true'\n {4}uses: akyachtsman\/claude\.directives\/\.github\/workflows\/shared-pages-deploy\.yml@v1$/m);
  assert.match(wf('qa-live.yml'), /^ {4}workflows: \['pages-build-deployment', 'Pages Deploy'\]$/m);
});
