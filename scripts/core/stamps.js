'use strict';
/* scripts/core/stamps.js — a panel's as-of stamp, kept as raw inputs so its age can be re-ticked.
   One of the page's scripts: index.html loads them in order and they share one scope. */

/* ── panel stamps ───────────────────────────────────────────────────────────
   The "delayed by N minutes" clause (owner format 2026-07-28) ages in real
   time, so a stamp rendered once at fetch would keep claiming "delayed by 1
   minute" an hour later — stating the exact opposite of the truth on the one
   line the owner reads to decide whether to trust the number. Each stamp
   therefore stores its raw inputs in data-* attributes and a 30s ticker
   recomputes the text in place; no re-fetch, no network. Only 'age' stamps
   need re-ticking — 'at close' and date-only stamps are static. */
const STAMP_TICK_MS = 30000;
function applyStamp(el, atIso, asOfDate, tail, suffix) {
  if (!el) return;
  const set = (k, v) => { if (v) el.dataset[k] = v; else delete el.dataset[k]; };
  set('stampAt', atIso); set('stampAsof', asOfDate);
  set('stampTail', tail); set('stampSuffix', suffix);
  el.textContent = fmtUpdated(atIso, asOfDate, tail) + (suffix || '');
}
/* Convenience: render a panel stamp straight from a lamp object. */
function applyLampStamp(el, lamp, fallback) {
  if (!el) return;
  if (!lamp || !(lamp.atIso || lamp.asOf)) { applyStamp(el, '', '', ''); el.textContent = fallback || '—'; return; }
  applyStamp(el, lamp.atIso, lamp.asOf, lamp.tail, lamp.stampSuffix);
}
