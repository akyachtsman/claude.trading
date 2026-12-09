/* scripts/layers-worker.js — the Strategies Chart's measurement worker: it loads the page's own three scripts under
   the page's ?v token and answers a measurement message with layersTierMeasure's summary, or a named failure. */
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { ROOT, loadData } from './lib.mjs';

function worker(search) {
  const loaded = [], sent = [];
  const ctx = { console, Intl, Math, JSON, Date, setTimeout, clearTimeout, URL, URLSearchParams,
    location: { search },
    importScripts: (...files) => { for (const f of files) { loaded.push(f); vm.runInContext(readFileSync(path.join(ROOT, 'scripts', f.split('?')[0]), 'utf8'), ctx, { filename: f }); } },
    postMessage: m => sent.push(m) };
  ctx.self = ctx;
  vm.createContext(ctx);
  vm.runInContext(readFileSync(path.join(ROOT, 'scripts/layers-worker.js'), 'utf8'), ctx, { filename: 'layers-worker.js' });
  return { ctx, loaded, sent };
}

test('the worker loads config.js, data.js and layers.js under its own ?v token, in order', () => {
  const w = worker('?v=test1');
  assert.deepEqual(w.loaded, ['config.js?v=test1', 'data.js?v=test1', 'layers.js?v=test1']);
  assert.equal(typeof w.ctx.onmessage, 'function');
  assert.deepEqual(worker('').loaded, ['config.js', 'data.js', 'layers.js']);
});

test('a measurement message is answered with layersTierMeasure\'s own summary, by id', () => {
  const w = worker('?v=x');
  const d = loadData({ also: ['scripts/layers.js'] });
  const input = d.buildDemoLayersInput(new Date(Date.parse('2026-10-14T17:00:00Z')));
  const plain = JSON.parse(JSON.stringify(input));   // what structured cloning hands the worker
  w.ctx.onmessage({ data: { id: 7, input: plain, stride: 60 } });
  assert.equal(w.sent.length, 1);
  const r = w.sent[0];
  assert.equal(r.id, 7);
  assert.equal(r.ok, true);
  assert.equal(r.measure.asOf, input.asOf);
  assert.equal(r.measure.stride, 60);
  assert.ok(r.measure.cuts > 0);
  assert.deepEqual(Object.keys(r.measure.per), ['w1', 'm1', 'm3', 'm6']);
  const own = d.layersTierMeasure(input, d.LAYERS_RULES, { stride: 60 });
  assert.deepEqual(JSON.parse(JSON.stringify(r.measure)), JSON.parse(JSON.stringify(own)));
  // no stride named: the rule's own (weekly)
  w.ctx.onmessage({ data: { id: 8, input: plain } });
  assert.equal(w.sent[1].id, 8);
  assert.equal(w.sent[1].measure.stride, d.LAYERS_RULES.horizons.measure.stride);
});

test('a bad message is a named failure, never a throw or silence', () => {
  const w = worker('?v=x');
  w.ctx.onmessage({ data: { id: 9, input: null, stride: 5 } });
  assert.equal(w.sent.length, 1);
  assert.equal(w.sent[0].id, 9);
  assert.equal(w.sent[0].ok, false);
  assert.ok(w.sent[0].error && typeof w.sent[0].error === 'string');
  w.ctx.onmessage({});
  assert.equal(w.sent[1].ok, false);
});
