/* scripts/layers-worker.js — the Strategies Chart's measurement worker (ruling K, 2026-12-09).

   The server gathers and the browser scores: the scoring rules live only in scripts/layers.js, so the hit rate behind
   each horizon tier is measured HERE, in the browser, off the page's main thread. The page starts this worker under its
   own ?v token and posts the day's decoded payload once; this worker loads the very same config.js, data.js and
   layers.js (never a copy of a rule) and runs layersTierMeasure over the payload's own past sessions, replying with the
   summary. It touches no network and no storage, and a failure is reported, never swallowed.
   In:  { id, input, stride }        Out: { id, ok: true, measure } or { id, ok: false, error }. */
const LYW_Q = self.location && self.location.search ? self.location.search : '';
importScripts('config.js' + LYW_Q, 'data.js' + LYW_Q, 'layers.js' + LYW_Q);
self.onmessage = (ev) => {
  const d = ev.data || {};
  try {
    const measure = layersTierMeasure(d.input, LAYERS_RULES, { stride: d.stride });
    self.postMessage({ id: d.id, ok: true, measure });
  } catch (e) {
    self.postMessage({ id: d.id, ok: false, error: (e && e.message) || String(e) });
  }
};
