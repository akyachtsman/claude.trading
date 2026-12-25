'use strict';
/* scripts/core/state.js — DESK, the page's shared state.
   One of the page's scripts: index.html loads them in order and they share one scope. */

/* ── shared state ──────────────────────────────────────────────────────── */
const DESK = {
  mode: 'demo',        /* 'demo' | 'live' */
  authed: false,
  data: null,          /* {accounts, market, news, labels, asOfDate} */
  liveStamp: null,     /* freshest market-feed {generatedAt, asOf} — masthead lamp */
};
