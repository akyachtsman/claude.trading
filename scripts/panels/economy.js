'use strict';
/* scripts/panels/economy.js — Economy: settings, formatters, charts and axes, lamp, NEW marks, the rows.
   One of the page's scripts: index.html loads them in order and they share one scope. */

/* ── Economy panel (owner request 2026-09-30) ──────────────────────────────
   The desk row's 4th column (`.area-econ`): 2Y/10Y/20Y Treasury yields,
   unemployment, CPI, PCE and core PCE, each row a value, a change, the date
   the reading is FOR and its own chart to the right, over a span the owner
   picks (1W 1M 3M 6M 1Y 5Y — there is NO 1D: the finest data that exists is
   one reading per business day, or per month, so a day view would be a dot).
   Everything for this panel lives in this ONE block; the contract it reads is
   specs/economy-indicators/spec.md §5 and the rules are in
   docs/architecture/economy-panel.md.

   Colour: a yield or an inflation rate rising is not a "gain" — green and red
   are P&L-only on this desk — so every change here is NEUTRAL ink with an arrow,
   and the chart line is the brass accent.
   Live is REAL DATA OR NOTHING: a failed poll keeps the last good rows under a
   STALE lamp, or (none yet) an honest empty state — demo rows exist only under
   ?demo=1, and ?demo=1 never calls the network for this panel. */
const ECON_TF_KEY = 'econ_tf_v1', ECON_SEEN_KEY = 'econ_seen_v1', ECON_PENDING_KEY = 'econ_pending_v1';
const ECON_TFS = [['1d', '1D', '1 day'], ['1w', '1W', '1 week'], ['1m', '1M', '1 month'], ['3m', '3M', '3 months'],
  ['6m', '6M', '6 months'], ['1y', '1Y', '1 year'], ['5y', '5Y', '5 years']];
const ECON_DEFAULT_TF = '3m';
/* what 1D covers is said from the configured futures contracts (econFuturesNames), so a contract added to ECON_CRUDE is named here too (Codex, PR #314) */
const econTfTitle = () => 'Chart span. 1D is the intraday chart of the three yields (CNBC) and the last 24 hours of ' + econFuturesNames() + '; the monthly indicators have no 1-day data.';
const ECON_MIN_S = 30, ECON_MAX_S = 3600;   /* clamp on the server's refreshInSec */
const ECON_RETRY_S = 60;                    /* fast retry after a failed poll */
const ECON_STALE_X = 3;                     /* STALE once the last success is older than 3 × refreshInSec */
const ECON_NEW_MS = 60000;                  /* a NEW chip clears once its row has been IN VIEW this long */
const ECON_NEW_SEEN = 0.5;                  /* ...half of it counts as in view */
const ECON_SPARK_W = 100, ECON_SPARK_H = 32;

/* ── the live yields (owner request 2026-10-01; "no fallbacks", same day) ────────────────────────────────────
   FRED and Treasury publish a yield once a day, so by the afternoon a yield row is a business day old. The live print
   comes from ONE place, a CLIENT-side overlay on the row — no edge function, no deploy: CNBC's quote service
   (quote.cnbc.com restQuote), ONE request for all three yields (US2Y|US10Y|US20Y), made by THIS browser. CNBC's bot
   protection refuses every server (Supabase and the build sandbox both get 403), but it answers a page on this site
   with CORS — measured from the owner's Chromebook 2026-10-01 11:49 ET: 2Y 4.787, 10Y 5.253 (Tradeweb quotes,
   last_time seconds old). It is an unofficial endpoint, so it can change or be blocked (an extension, a work network).
   THERE IS NO FALLBACK (owner, 2026-10-01: "no fallbacks. If CNBC doesn't give me real time, I want to be aware"): a
   second source — Yahoo's ^TNX was one, measured ~15 minutes behind — would put a delayed number under a live-looking
   row without saying so. Instead a yield row that has no fresh CNBC quote while the bond session is open says NOT LIVE
   in plain sight (econLiveState), and keeps showing its latest OFFICIAL reading under its own date and source.
   The overlay is applied only when it can be trusted (econLiveRow) and the row is otherwise exactly what the server
   sent: real data or nothing. */
const ECON_LIVE = { ust2y: 'US2Y', ust10y: 'US10Y', ust20y: 'US20Y' };   /* row id → CNBC symbol */
const ECON_CNBC_URL = 'https://quote.cnbc.com/quote-html-webservice/restQuote/symbolType/symbol?symbols=US2Y%7CUS10Y%7CUS20Y&requestMethod=itv&noform=1&partnerId=2&fund=1&exthrs=1&output=json&events=1';
const ECON_CNBC_TIMEOUT_MS = 8000;          /* it answers in well under a second: a request silent this long is a failed one, and the poll chain must not wait on it */
const ECON_LIVE_TOL = 0.75;                 /* percentage points: a print further than this from the row's own newest official reading is a misread (×10 scaling, a wrong symbol), never a move */
const ECON_LIVE_FRESH_MS = 5 * 60000;       /* LIVE while the quote's OWN time is within this; older, the row says NOT LIVE (session open) or LAST (closed) */
const ECON_LIVE_KEEP_MS = 30 * 60000;       /* a reading whose last successful fetch is older than this is dropped: the row is the official one again (and says NOT LIVE while the session is open) — or older than TWO poll intervals when polling is slower than that (weekends, holidays: an hourly poll must not flicker the row off halfway through its own interval; Codex, PR #297) */
const ECON_LIVE_FAST_S = 60, ECON_LIVE_IDLE_S = 600, ECON_LIVE_OFF_S = 3600;
/* The bond cash session, 08:00–17:00 ET, padded five minutes either side: while it is open a yield is EXPECTED to be live (the poll
   runs every minute and a row without a fresh quote says NOT LIVE); outside it a stopped quote is simply the last print (LAST). Early
   closes (14:00 before some holidays) are not modelled — the quote sits at its last print and the row says NOT LIVE until 17:05. */
const ECON_OPEN_MIN = 7 * 60 + 55, ECON_CLOSE_MIN = 17 * 60 + 5;
const econLive = { q: {}, timer: 0, dueAt: 0, gen: 0, forcing: false, landedAt: 0, answered: null };   /* q: row id → { price, ts, date, prevClose, prevDate, symbol, fetchedAt, keepMs }; landedAt: when the first reply landed (0 = none yet, so a row is not called NOT LIVE before CNBC was ever asked); answered: did the LAST request get a usable body (null = not yet) */

let econTf = ECON_DEFAULT_TF;
try {
  const saved = localStorage.getItem(ECON_TF_KEY);
  if (ECON_TFS.some(t => t[0] === saved)) econTf = saved;
} catch { /* private mode — default */ }
const saveEconTf = () => { try { localStorage.setItem(ECON_TF_KEY, econTf); } catch { /* private mode */ } };
/* The span desk-econ is ASKED for: the last REAL span. 1D is a VIEW of the payload already on screen (the yields' charts come from
   CNBC's intraday bars, the monthly rows have none), never a range — desk-econ would answer an unknown range with 3m, which a poll
   treats as a failed reply. So a saved '1d' starts the poller on the default span. */
let econRange = econTf === '1d' ? ECON_DEFAULT_TF : econTf;

/* "Seen" = the newest reading this browser has already looked at: { id: 'asOf|value' }.
   Kept in memory as well, so a blocked localStorage still clears a chip for the session. */
function econSeenRead() {
  try {
    const raw = JSON.parse(localStorage.getItem(ECON_SEEN_KEY));
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  } catch { return {}; }
}
let econSeen = econSeenRead();
/* "Pending" = a row flagged NEW by the SERVER's `changed` hint in a browser that had no record of it. The hint is
   per-isolate and transient (the next refresh says `changed:false` for the very same reading), so without this the
   next poll would see "no record, not changed" = first look, seed the record silently, and a NEW chip the user
   never saw would vanish (Codex review, PR #294). It stays pending until the row is acknowledged. */
function econPendingRead() {
  try {
    const raw = JSON.parse(localStorage.getItem(ECON_PENDING_KEY));
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  } catch { return {}; }
}
let econPending = econPendingRead();
/* Persist only what THIS tab changed, merged into a FRESH read of the stored map: two tabs that acknowledge different
   rows would otherwise overwrite each other with their stale whole-object copies and an acknowledged row would come back
   as NEW on reload (Codex review, PR #294). The `storage` event below keeps the other tab's memory in step. Demo state is
   NEVER persisted: its synthetic readings would make a real first visit read every row as NEW. */
function econPersist(key, set, del) {
  if (DESK.mode === 'demo') return;
  try {
    const cur = JSON.parse(localStorage.getItem(key));
    const base = cur && typeof cur === 'object' && !Array.isArray(cur) ? cur : {};
    Object.assign(base, set);
    for (const id of del || []) delete base[id];
    localStorage.setItem(key, JSON.stringify(base));
  } catch { /* private mode */ }
}
window.addEventListener('storage', (e) => {
  if (DESK.mode === 'demo' || (e.key !== null && e.key !== ECON_SEEN_KEY && e.key !== ECON_PENDING_KEY)) return;
  econSeen = econSeenRead(); econPending = econPendingRead();
  if (econState.shown) renderEcon(econState.shown);   /* an acknowledgement made in another tab clears the chip here too */
});
const econSig = r => r.asOf + '|' + r.value;

const econState = {
  payload: null,     /* the last GOOD payload — what is drawn */
  shown: null,       /* what renderEcon last painted (demo has no `payload`) */
  landedAt: 0,       /* Date.now() when it landed */
  refreshSec: 900,   /* its refreshInSec, clamped */
  failed: false,     /* the most recent poll failed */
  pending: false,    /* a span change's reply is in flight */
  forcing: false,    /* a FORCED refresh ("Refresh now") is in flight: it owns the request slot */
  gen: 0,            /* each request takes one; only the newest may land */
  timer: 0, dueAt: 0,
  newTimers: new Map(),   /* row id → timer: a NEW chip clears once ITS ROW has been in view this long */
  vis: new WeakSet(),     /* the row elements currently in view (IntersectionObserver) */
  known: new WeakSet(),   /* the row elements the observer has reported on at least once */
};
const econClamp = s => { const n = Number(s); return Math.min(ECON_MAX_S, Math.max(ECON_MIN_S, Number.isFinite(n) && n > 0 ? n : 900)); };

/* ── formatters — null is an em dash, NEVER 0 (the shared rule) ── */
const econDec = r => (Number.isInteger(r.decimals) && r.decimals >= 0 && r.decimals <= 4 ? r.decimals : 2);
function econNum(v, dec) {
  const n = fmtToNum(v);
  return Number.isFinite(n) ? (n < 0 ? '−' : '') + Math.abs(n).toFixed(dec) : '—';
}
function econValueText(r) {
  const s = econNum(r.value, econDec(r));
  return s === '—' ? s : (r.pre || '') + s + (r.unit || '');   /* `pre`: a currency sign before the number ("$90.25"), never after */
}
/* an arrow and the size of the move, in the row's own unit (percentage points). Neutral ink. */
function econDeltaText(r) {
  const n = fmtToNum(r.delta);
  if (!Number.isFinite(n)) return '—';
  return (n > 0 ? '▲ ' : n < 0 ? '▼ ' : '= ') + Math.abs(n).toFixed(econDec(r));
}
/* The date a reading is FOR, by string slicing — never `new Date('2026-08-01')`, which is UTC
   midnight and renders as Jul 31 on the Pacific clock. A monthly reading names its MONTH
   ("Aug", with the year only when it is not this one), never "Aug 1", which would read as a
   stale daily print; a daily one is "Sep 29". */
function econDateLabel(iso, cadence) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
  if (!m) return '—';
  const yr = ptDateKey(new Date()).slice(0, 4);
  if (cadence === 'monthly') return MONTHS[+m[2] - 1] + (m[1] === yr ? '' : ' ' + m[1]);
  if (cadence === 'quarterly') return 'Q' + Math.ceil(+m[2] / 3) + ' ' + m[1];
  return fmtShortDate(iso);
}
/* The compact form for the chart caption's ends. Month readings always keep the year so "Aug '25 – Aug '26"
   is unambiguous; a daily series keeps it only when the span is long (`withYear`): on 1Y/5Y "Sep 28 – Sep 28"
   would read as a single day, where "Sep '21 – Sep '26" names what the chart covers. */
function econEndLabel(iso, cadence, withYear) {
  const m = /^(\d{4})-(\d{2})/.exec(String(iso || ''));
  if (!m) return '';
  return cadence === 'monthly' || cadence === 'quarterly' || withYear ? MONTHS[+m[2] - 1] + " '" + m[1].slice(2) : fmtShortDate(iso);
}
/* the caption under a chart: its first and last date; the year joins a daily caption once the ends are ~a year apart */
function econSpanCaption(pts, cadence) {
  const a = pts[0][0], b = pts[pts.length - 1][0];
  const day = iso => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
  const long = day(b) - day(a) >= 300 * 86400000;
  return econEndLabel(a, cadence, long) + ' – ' + econEndLabel(b, cadence, long);
}

/* ── the chart: the watchlist sparkline idiom (an inline SVG path, no axes), drawn from the row's
   own `points` ([date, value] pairs, oldest first). x is index order; y is the row's own min/max
   with a little room. A flat series is a level line through the middle, not a line glued to the
   floor; fewer than two real values is NOT drawn — the caller shows a dashed placeholder. */
const ECON_SPARK_PAD = 3;
/* the height (in the chart's own 100 x 32 units) a value is drawn at — shared by the line and by the value axis, so a label
   can never sit anywhere but on the height it names */
const econSparkY = (v, lo, span) => span > 0 ? ECON_SPARK_H - ECON_SPARK_PAD - (v - lo) / span * (ECON_SPARK_H - 2 * ECON_SPARK_PAD) : ECON_SPARK_H / 2;
function econSpark(points, label, grid, dp = 1) {   /* dp: decimals of the path — the big chart (econBig) stretches these 100 units over ~900px */
  const vals = (Array.isArray(points) ? points : []).map(p => fmtToNum(p[1]));
  if (vals.length < 2) return null;
  const w = ECON_SPARK_W, h = ECON_SPARK_H;
  const lo = Math.min(...vals), hi = Math.max(...vals), span = hi - lo;
  const pts = vals.map((v, i) => [i / (vals.length - 1) * (w - 2) + 1, econSparkY(v, lo, span)]);
  /* preserveAspectRatio none lets the chart take whatever width the column gives it;
     non-scaling-stroke keeps the line 1.5px however it is stretched */
  const svg = svgEl('svg', { viewBox: '0 0 ' + w + ' ' + h, preserveAspectRatio: 'none', role: 'img', 'aria-label': label, focusable: 'false' });
  /* a faint dashed line across the chart at each labelled value (behind the area and the line) */
  for (const g of Array.isArray(grid) ? grid : []) {
    const y = econSparkY(g, lo, span).toFixed(2);
    svg.appendChild(svgEl('line', { class: 'econ-grid', x1: 0, x2: w, y1: y, y2: y, 'vector-effect': 'non-scaling-stroke' }));
  }
  const line = pathFrom(pts, dp);
  svg.appendChild(svgEl('path', { class: 'econ-area', d: line + 'L' + pts[pts.length - 1][0].toFixed(1) + ' ' + h + 'L' + pts[0][0].toFixed(1) + ' ' + h + 'Z' }));
  svg.appendChild(svgEl('path', { class: 'econ-line', d: line, fill: 'none', 'vector-effect': 'non-scaling-stroke' }));
  return svg;
}

/* ── the axes (owner 2026-10-01, from the 1D chart and then "every single range option": "I want numbers across vertical and
   horizontal lines"). Every chart carries a VALUE axis on its right (up to three round values, each on the height it is drawn at,
   with a faint dashed line across the chart) and a TIME axis under it (up to three round dates or clock times, each where it falls
   along the drawn line). The two ends of the span are therefore on the chart itself; the old "Sep 24 – Oct 1" caption is only a
   tooltip / data-span now. Both axes are computed from the SAME points the line is drawn from (`econSparkY`, `econIdxFrac`), so a label
   cannot name a place the line is not. */

/* up to `max` round values (three on a row, more in the big chart) inside the data's range, never finer than the row's own decimals; when no
   round step gives two to `max` of them, the min and max themselves; a flat series (or one narrower than a unit of its last decimal) gets its one value */
function econYTicks(vals, dec, max = 3) {
  const lo = Math.min(...vals), hi = Math.max(...vals), range = hi - lo, unit = Math.pow(10, -dec);
  if (!(range > 0)) return [lo];
  const base = Math.pow(10, Math.floor(Math.log10(range / max)));
  for (const m of [1, 2, 5, 10, 20, 50]) {
    const step = base * m;
    if (step < unit - 1e-12) continue;
    const first = Math.ceil(lo / step - 1e-9), last = Math.floor(hi / step + 1e-9), n = last - first + 1;
    if (n >= 2 && n <= max) return Array.from({ length: n }, (_, i) => Number(((first + i) * step).toFixed(6)));
  }
  return Number(lo.toFixed(dec)) === Number(hi.toFixed(dec)) ? [(lo + hi) / 2] : [lo, hi];
}
/* the value axis: the labels, each at the height `econSparkY` draws its value at. Returns the element and the values (the chart
   draws a dashed line at each). aria-hidden: the chart's own accessible name and the row's tooltip carry the numbers. */
function econYAxis(vals, dec, px, max) {
  const lo = Math.min(...vals), hi = Math.max(...vals), span = hi - lo, ticks = econYTicks(vals, dec, max);
  /* A currency row (the crude-oil prices, `px`) has a wider axis (38px against 26) and prints its labels at the FEWEST decimals that
     show every value EXACTLY — "90", "91" for a dollar step, "90.5" for a half — so a label is as short as it can be without ever
     naming a different number (100.5 must not read "101"). A yield keeps its own decimals ("4.90"). */
  let d = dec;
  if (px) for (let k = 0; k <= dec; k++) if (ticks.every(v => Math.abs(Number(v.toFixed(k)) - v) < 1e-6)) { d = k; break; }
  const box = el('div', 'econ-yaxis');
  box.setAttribute('aria-hidden', 'true');
  const labels = [];
  for (const v of ticks) {
    const label = econNum(v, d);
    labels.push(label);
    const t = el('span', 'econ-ytick', label);
    t.style.top = (econSparkY(v, lo, span) / ECON_SPARK_H * 100).toFixed(2) + '%';
    box.appendChild(t);
  }
  return { box, ticks, labels };
}
/* where an instant falls along the DRAWN x (0..1): the line is drawn in index order, so an instant between two points sits
   proportionally between their positions — whatever the spacing of the points (gaps, a thinned day, weekends) */
function econIdxFrac(ts, T) {
  const n = ts.length;
  if (n < 2 || T <= ts[0]) return 0;
  if (T >= ts[n - 1]) return 1;
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (ts[mid] <= T) lo = mid; else hi = mid; }
  return (lo + (ts[hi] > ts[lo] ? (T - ts[lo]) / (ts[hi] - ts[lo]) : 0)) / (n - 1);
}
const econPad2 = n => String(n).padStart(2, '0');
/* the Pacific minute of the day at an instant (the desk's clocks are Pacific); `% 24` because some engines print midnight as 24:00 */
function econPtMinutes(ms) {
  const m = /^(\d{1,2}):(\d{2})/.exec(fmtClockBare(new Date(ms).toISOString()));
  return m ? (+m[1] % 24) * 60 + +m[2] : -1;
}
const ECON_X_MINUTES = [15, 30, 60, 120, 180, 240, 360, 720];
/* the time axis of a 1D chart: the smallest round clock step (Pacific) that leaves at most three labelled marks, each a clock time
   (midnight is "00:00", never a date — owner 2026-10-06) — plus a small unlabelled mark at every other hour when the labels are further
   apart than that. A span too short for a mark is labelled at its two ends. */
function econXTicksIntraday(pts, max = 3) {
  const ts = pts.map(p => p[0]), t0 = ts[0], t1 = ts[ts.length - 1], grid = [];
  for (let t = Math.ceil(t0 / 900000) * 900000; t <= t1; t += 900000) { const m = econPtMinutes(t); if (m >= 0) grid.push([t, m]); }
  /* TIMES ONLY (owner 2026-10-06: "daily should only show the time in the graph not the date"): Pacific midnight is "00:00" like any other
     round mark, not the date it used to print there. The dates still ride in the chart's data-span, accessible name and tooltip. */
  const clock = (t, m) => econPad2(Math.floor(m / 60)) + ':' + econPad2(m % 60);
  let step = 0, major = [];
  for (const s of ECON_X_MINUTES) { const hit = grid.filter(g => g[1] % s === 0); if (hit.length <= max) { step = s; major = hit; break; } }
  if (!major.length) return [{ f: 0, label: fmtClockBare(new Date(t0).toISOString()) }, { f: 1, label: fmtClockBare(new Date(t1).toISOString()) }];
  const out = major.map(([t, m]) => ({ f: econIdxFrac(ts, t), label: clock(t, m) }));
  if (step > 60) for (const [t, m] of grid) if (m % 60 === 0 && m % step !== 0) out.push({ f: econIdxFrac(ts, t), label: '', minor: true });
  return out;
}
/* the time axis of a 1-WEEK chart drawn from intraday bars (owner 2026-10-08): a mark where each Pacific day BEGINS (the first bar of that date — the
   line is drawn in index order, so a weekend or an overnight gap is compressed and the mark sits where the line actually turns the page), labelled
   with the date ("Oct 6") for at most three of them — all of them when there are three or fewer, else the first, the middle and the last — and the rest
   left as small unlabelled marks. A series that never crosses a Pacific midnight (less than a day) falls back to its two clock ends. */
function econXTicksWeek(pts, max = 3) {
  const ts = pts.map(p => p[0]), n = ts.length, starts = [];
  let prev = ptDateKey(new Date(ts[0]));
  for (let i = 1; i < n; i++) { const d = ptDateKey(new Date(ts[i])); if (d !== prev) { starts.push([i, d]); prev = d; } }
  if (!starts.length) return [{ f: 0, label: fmtClockBare(new Date(ts[0]).toISOString()) }, { f: 1, label: fmtClockBare(new Date(ts[n - 1]).toISOString()) }];
  const named = new Set(starts.length <= max ? [...starts.keys()] : [0, Math.floor((starts.length - 1) / 2), starts.length - 1]);
  return starts.map(([i, d], k) => ({ f: i / (n - 1), label: named.has(k) ? fmtShortDate(d) : '', minor: !named.has(k) }));
}
/* the time axis of a daily or monthly chart: calendar marks (Mondays, month starts, quarter starts, half-years, years, every second year)
   — the smallest kind that leaves two or three of them inside the span — else the first, middle and last READING. Labels name the day
   ("Sep 24"), the month with its year for monthly series or a span of about a year ("Jan '26"), or just the year. */
const ECON_X_CAL = [
  ['week', (y, mo, d, dow) => dow === 1], ['month', (y, mo, d) => d === 1], ['quarter', (y, mo, d) => d === 1 && mo % 3 === 0],
  ['half', (y, mo, d) => d === 1 && (mo === 0 || mo === 6)], ['year', (y, mo, d) => d === 1 && mo === 0],
  ['2y', (y, mo, d) => d === 1 && mo === 0 && y % 2 === 0], ['5y', (y, mo, d) => d === 1 && mo === 0 && y % 5 === 0],
];
function econXTicksDates(pts, cadence, max = 3) {
  const ts = pts.map(p => { const s = String(p[0]); return Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)); });
  const t0 = ts[0], t1 = ts[ts.length - 1], long = t1 - t0 >= 300 * 86400000;
  const iso = t => new Date(t).toISOString().slice(0, 10);
  /* compact: a month is its name, with the year only at January ("Jan '26", "Jul"); a plain day is "Sep 24"; the long marks are the year */
  const name = (t, kind) => {
    const s = iso(t);
    if (kind === 'year' || kind === '2y' || kind === '5y') return s.slice(0, 4);
    if (cadence === 'monthly' || cadence === 'quarterly' || long) return MONTHS[+s.slice(5, 7) - 1] + (s.slice(5, 7) === '01' ? " '" + s.slice(2, 4) : '');
    return fmtShortDate(s);
  };
  const days = [];
  for (let t = t0; t <= t1; t += 86400000) days.push(t);
  for (const [kind, test] of ECON_X_CAL) {
    const hit = days.filter(t => { const d = new Date(t); return test(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), d.getUTCDay()); });
    if (hit.length >= 2 && hit.length <= max) return hit.map(t => ({ f: econIdxFrac(ts, t), label: name(t, kind) }));
  }
  const n = pts.length, idx = [...new Set([0, Math.round((n - 1) / 2), n - 1])];
  return idx.map(i => ({ f: n > 1 ? i / (n - 1) : 0, label: econEndLabel(iso(ts[i]), cadence, long) }));
}
/* the time axis element: a baseline the width of the chart, a small mark per tick, a label under each major one. Marks and labels sit
   at the same x the line is drawn at (the svg's own 1..99 of 100 units), and a label near either end hangs inward, not off the chart. */
function econXAxis(ticks) {
  const ax = el('div', 'econ-axis');
  ax.setAttribute('aria-hidden', 'true');
  for (const t of ticks) {
    const left = 1 + 98 * t.f;
    const mark = el('i', 'econ-tickmark' + (t.minor ? ' is-minor' : ''));
    mark.style.left = left.toFixed(2) + '%';
    ax.appendChild(mark);
    if (!t.label) continue;
    const lab = el('span', 'econ-xtick' + (left < 16 ? ' is-start' : left > 84 ? ' is-end' : ''), t.label);
    lab.style.left = left.toFixed(2) + '%';
    ax.appendChild(lab);
  }
  return ax;
}
/* How many of an axis's labels fit is a question about pixels, which only the browser can answer — the panel is 232px wide at its
   narrowest and the plot only ~68px of that. So after layout each time axis keeps its outermost labels first (the leftmost and the
   rightmost), then the others left to right, and HIDES any label that would touch one already kept (4px apart) or leave the axis.
   Hidden labels keep their tick marks. Re-run whenever the list's markup changes (a MutationObserver — every update path rebuilds a
   row's chart: render, the in-place live repaint, the ticker), whenever the panel is resized, and once the web fonts are in (text
   width changes with them). No rAF: observer callbacks run after layout is forced, and a paused test clock must not stall it. */
function econFitAxis(ax) {
  const labels = [...ax.querySelectorAll('.econ-xtick')], W = ax.clientWidth;
  for (const l of labels) l.classList.remove('is-hide');
  if (!W || !labels.length) return;
  const box = ax.getBoundingClientRect(), kept = [];
  const order = [...new Set([0, labels.length - 1, ...labels.keys()])];
  for (const i of order) {
    const r = labels[i].getBoundingClientRect();
    const inside = r.left >= box.left - 0.5 && r.right <= box.right + 0.5;
    if (inside && kept.every(k => r.right + 4 <= k.left || r.left >= k.right + 4)) kept.push(r);
    else labels[i].classList.add('is-hide');
  }
}
/* The same for the value axis, vertically: a short row (a phone, a tablet) can put two round values closer than a label is tall. The highest
   and the lowest label are kept first, then the others; a hidden label takes its dashed gridline with it (no unlabelled line). */
function econFitValueAxis(ya) {
  const labels = [...ya.querySelectorAll('.econ-ytick')], grid = [...ya.parentNode.querySelectorAll('.econ-grid')];
  labels.forEach((l, i) => { l.classList.remove('is-hide'); if (grid[i]) grid[i].classList.remove('is-hide'); });
  if (!ya.clientHeight || labels.length < 2) return;
  const rects = labels.map(l => l.getBoundingClientRect());
  const byTop = [...rects.keys()].sort((a, b) => rects[a].top - rects[b].top);
  const kept = [];
  for (const i of new Set([byTop[0], byTop[byTop.length - 1], ...byTop])) {
    const r = rects[i];
    if (kept.every(k => r.bottom + 1 <= k.top || r.top >= k.bottom + 1)) kept.push(r);
    else { labels[i].classList.add('is-hide'); if (grid[i]) grid[i].classList.add('is-hide'); }
  }
}
function econWatchAxes(list) {
  const fit = () => {
    for (const ax of list.querySelectorAll('.econ-axis')) econFitAxis(ax);
    for (const ya of list.querySelectorAll('.econ-yaxis')) econFitValueAxis(ya);
  };
  new MutationObserver(fit).observe(list, { childList: true, subtree: true });
  if (typeof ResizeObserver === 'function') new ResizeObserver(fit).observe(list);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(fit);
}
/* the chart with both axes, appended to the row's chart column: the plot (the svg and the value axis side by side) over the time axis */
function econPlot(chart, pts, label, r, ticks, span, big) {
  const dec = econDec(r), ya = econYAxis(pts.map(p => fmtToNum(p[1])), dec, !!r.pre, big ? big.yMax : undefined);
  if (r.pre) chart.classList.add('is-px');   /* the wider value axis of a currency row */
  const plot = el('div', 'econ-plot');
  const svg = econSpark(pts, label, ya.ticks, big ? 3 : 1);
  plot.appendChild(svg);
  plot.appendChild(ya.box);
  chart.appendChild(plot);
  chart.appendChild(econXAxis(ticks));
  /* Both axes are aria-hidden (a screen reader walking 20 loose numbers is noise), so everything they say is also said ONCE, in words: the span
     (what the printed caption used to carry), the values on the value axis and the labels on the time axis. It is the svg's accessible
     DESCRIPTION (aria-describedby, on a visually hidden node — the accessible NAME stays what it was) and it is returned for the row's tooltip
     (Codex, PR #302). */
  const desc = 'Chart spans ' + span + '. Value axis ' + ya.labels.map(t => t + (r.unit || '')).join(', ') + '. Time axis '
    + (ticks.filter(t => t.label).map(t => t.label).join(', ') || 'none') + '.';
  const sr = el('span', 'econ-sr', desc);
  sr.id = (big ? 'econ-big-desc-' : 'econ-desc-') + r.id;
  chart.appendChild(sr);
  svg.setAttribute('aria-describedby', sr.id);
  return desc;
}

/* ── chrome: the span control and the list are built here (the header's stamp too),
   once, so index.html keeps the bare placeholder it shipped with. */
function econChrome() {
  const body = document.getElementById('econBody');
  if (!body) return null;
  if (!document.getElementById('econList')) {
    const head = document.querySelector('.area-econ .panel-header');
    if (head && !document.getElementById('econStamp')) {
      const stamp = el('span', 'stamp ml-auto', '—');
      stamp.id = 'econStamp';
      head.appendChild(stamp);
    }
    const bar = el('div', 'econ-bar');
    const tf = el('div', 'seg econ-tf');
    tf.id = 'econTf';
    tf.setAttribute('role', 'group');
    tf.setAttribute('aria-label', 'Chart span');
    tf.title = econTfTitle();
    for (const [key, label, words] of ECON_TFS) {
      const b = el('button', '', label);
      b.type = 'button';
      b.dataset.tf = key;
      b.title = key === '1d' ? 'Intraday chart of the three yields (CNBC) and the last 24 hours of ' + econFuturesNames() + '; the monthly indicators have no 1-day data' : 'Charts show the last ' + words;
      b.addEventListener('click', () => econPickSpan(key));
      tf.appendChild(b);
    }
    bar.appendChild(tf);
    const list = el('ul', 'econ-list');
    list.id = 'econList';
    /* no footer note (owner, 2026-10-01: "I want a per index source"): every row names its own source in its tiny
       `.econ-src` line (econSourceLabel) and the row's tooltip says the rest. */
    body.append(bar, list);
    list.addEventListener('click', ev => {   /* one listener: every update rebuilds the rows */
      const b = ev.target.closest('.econ-open');
      if (b) openEconBig(b.closest('.econ-row').dataset.id, b);
    });
    econWatchAxes(list);
    syncEconTf();
  }
  return { list: document.getElementById('econList') };
}
function syncEconTf() {
  for (const b of document.querySelectorAll('#econTf button')) b.setAttribute('aria-pressed', String(b.dataset.tf === econTf));
}
function econPickSpan(key) {
  if (key === econTf) return;
  const before = econRange;
  econTf = key;
  if (key !== '1d') econRange = key;
  saveEconTf();
  syncEconTf();
  if (DESK.mode === 'demo') { renderEcon(buildDemoEcon(econRange)); return; }
  econCrudeRepaint();   /* the oil's daily history is already here: its charts follow the pick without waiting for desk-econ */
  /* 1D and 1W draw finer bars (the yields' from CNBC: the day's, or the last five sessions'): asked for at once on the pick, whichever way
     desk-econ's own request goes — the bars do not depend on it, and a reference to check them against is looked for again at every render */
  if (key === '1d' || key === '1w') econBarsFetch();
  /* 1D — or back from 1D to the span that is still showing — changes the VIEW, not the range: nothing is asked of desk-econ, so
     the poll clock, a forced refresh in flight and the generation counter are all left alone. Only the intraday bars are fetched. */
  if (econRange === before) {
    if (econState.shown) renderEcon(econState.shown);
    return;
  }
  /* A forced refresh is in flight: a request of our own would take the newer generation and get
     the forced reply thrown away (or, served by another isolate's cache, show pre-refresh data).
     So the span is only RECORDED; refreshEcon asks for it the moment the forced reply lands
     (Codex review, PR #294). */
  if (econState.forcing) {
    econState.pending = true;
    const l = document.getElementById('econList');
    if (l) l.classList.add('is-pending');
    return;
  }
  /* live: ask for the new span (a slice server-side — no upstream cost). The rows on screen stay,
     their charts dimmed, until it lands; the poll clock is only ever pulled EARLIER, never reset */
  refreshEcon(false, { span: true });
}

/* ── lamp + stamp. Demo: Demo. Live: LIVE when the last poll succeeded, the body is not stale and
   the success is younger than 3 × refreshInSec; STALE otherwise (and "Loading" until the first
   reply). No EOD state — these are not prices. */
function econLamp() {
  if (DESK.mode === 'demo') return { cls: 'lamp--demo', text: 'Demo' };
  const s = econState;
  if (!s.payload) return s.failed ? { cls: 'lamp--stale', text: 'STALE' } : { cls: 'lamp--stale', text: 'Loading' };
  if (s.failed || s.payload.stale || Date.now() - s.landedAt > ECON_STALE_X * s.refreshSec * 1000) return { cls: 'lamp--stale', text: 'STALE' };
  return { cls: 'lamp--live', text: 'LIVE' };
}
function paintEconLamp() {
  const lamp = econLamp();
  const lampEl = document.getElementById('econLamp');
  if (lampEl) { lampEl.className = 'lamp ' + lamp.cls; lampEl.textContent = lamp.text; }
}
/* "Last updated 08:11, Sep 30" — the Pacific clock of the desk's last successful check. The rows
   carry the dates the DATA is for. Demo has no fetch, so it names the newest reading's date. */
function paintEconStamp() {
  const st = document.getElementById('econStamp');
  if (!st) return;
  const p = econState.payload;
  if (DESK.mode === 'demo') {
    const rows = (econState.shown && econState.shown.rows) || [];
    applyStamp(st, '', rows.map(r => r.asOf || '').sort().pop() || '', '');
  } else if (p && fmtClockBare(p.generatedAt)) {
    applyStamp(st, p.generatedAt, ptDateKey(new Date(p.generatedAt)), '');
  } else { applyStamp(st, '', '', ''); st.textContent = '—'; }
}
/* a lamp AGES even when its poll fails: re-read it against Date.now() with nothing fetched */
function relampEcon() { paintEconLamp(); renderAfterFetch(econLiveRepaint); renderAfterFetch(econCrudeRepaint); }
setInterval(relampEcon, STAMP_TICK_MS);

/* ── NEW: a reading this browser has not looked at yet. A row is NEW when its newest reading differs
   from the one recorded in econ_seen_v1, or — with nothing recorded — when the server says it
   `changed` (per-isolate best effort, so never the ONLY source: a cold isolate says false). The very
   first look seeds the record silently, so a fresh browser is not greeted by a wall of NEW chips.
   A chip clears on hover/click of its row, or once ITS ROW has been in view ~60s with the tab visible. */
function econRowIsNew(r) {
  if (Object.hasOwn(ECON_CRUDE, r.id)) return false;   /* a futures price is not a release */
  if (r.live) return false;   /* a live print ticks by the minute: the chip is for official readings (econLiveSeen records the one it stands in for) */
  if (r.status === 'missing' || !Number.isFinite(fmtToNum(r.value)) || !r.asOf) return false;   /* no reading, nothing to be new */
  if (!Object.hasOwn(econSeen, r.id)) return r.changed === true || Object.hasOwn(econPending, r.id);
  return econSeen[r.id] !== econSig(r);
}
function econAck(ids) {
  const rows = (econState.shown && econState.shown.rows) || [];
  const seenSet = {}, pendDel = [];
  for (const r of rows) {
    if (!ids.includes(r.id) || !econRowIsNew(r)) continue;
    econSeen[r.id] = seenSet[r.id] = econSig(r);
    if (Object.hasOwn(econPending, r.id)) { delete econPending[r.id]; pendDel.push(r.id); }
  }
  if (Object.keys(seenSet).length) econPersist(ECON_SEEN_KEY, seenSet);
  if (pendDel.length) econPersist(ECON_PENDING_KEY, {}, pendDel);
  for (const li of document.querySelectorAll('#econList .econ-row')) {
    if (!ids.includes(li.dataset.id)) continue;
    const chip = li.querySelector('.econ-new');
    if (chip) chip.remove();
    li.classList.remove('is-new');
  }
  for (const id of ids) { clearTimeout(econState.newTimers.get(id)); econState.newTimers.delete(id); }
  econArmNew();
}
/* Acknowledgement is per ROW and only while that row is actually IN VIEW (an IntersectionObserver —
   it accounts for the page scroll AND the panel's own scrollport) with the tab visible: a chip on a
   row nobody has scrolled to would otherwise be cleared unseen and the change never noticed
   (Codex review, PR #294). Timers are keyed by row id so a poll's re-render does not restart them;
   a row that leaves view drops its timer. Without IntersectionObserver every row counts as in view. */
let econIO = null;
function econWatch(li) {
  if (!('IntersectionObserver' in window)) { econState.vis.add(li); econState.known.add(li); return; }
  if (!econIO) {
    econIO = new IntersectionObserver((entries) => {
      for (const e of entries) {
        econState.known.add(e.target);
        if (e.intersectionRatio >= ECON_NEW_SEEN - 0.01) econState.vis.add(e.target); else econState.vis.delete(e.target);
      }
      econArmNew();
    }, { threshold: [0, ECON_NEW_SEEN, 1] });
  }
  econIO.observe(li);
}
function econArmNew() {
  const timers = econState.newTimers, due = new Set(), rows = new Map();
  for (const li of document.querySelectorAll('#econList .econ-row.is-new')) rows.set(li.dataset.id, li);
  if (!document.hidden) for (const [id, li] of rows) if (econState.vis.has(li)) due.add(id);
  for (const [id, h] of timers) {
    const li = rows.get(id);
    /* keep a running timer for a row that was just REBUILT by a poll and has not been observed yet:
       its state is unknown, and restarting the minute on every render would mean a chip never clears */
    const keep = !document.hidden && li && (due.has(id) || !econState.known.has(li));
    if (!keep) { clearTimeout(h); timers.delete(id); }
  }
  for (const id of due) {
    if (!timers.has(id)) timers.set(id, setTimeout(() => { timers.delete(id); econAck([id]); }, ECON_NEW_MS));
  }
}

/* ── render ── */
function renderEcon(payload) {
  const chrome = econChrome();
  if (!chrome) return;
  const list = chrome.list, held = econHeldRow();
  econState.shown = payload || null;
  list.textContent = '';
  list.classList.toggle('is-pending', econState.pending);
  const rows = econWithCrude(payload && Array.isArray(payload.rows) ? payload.rows : [], econCrudeRows(Date.now()));

  if (!rows.length) {
    const live = DESK.mode !== 'demo';
    list.appendChild(el('li', 'econ-empty', !live ? 'No indicators configured.'
      : econState.failed ? 'Economic data is unavailable right now — retrying.'
      : payload ? 'No indicators configured.' : 'Loading economic data…'));
  }

  /* the charts belong to the span they were fetched for: after a span change whose reply never came,
     the old rows keep their values but NOT a chart labelled with the wrong window */
  const chartsMatch = !payload || !payload.range || payload.range === econRange;
  const seededSet = {}, pendSet = {}, now = Date.now();
  for (const r of rows) {
    /* a price, never NEW: no seen/pending bookkeeping. Its charts are sliced from the quote feed's OWN history for the span showing (econCrudeRows), so
       they never depend on which span desk-econ's retained payload belongs to (Codex, PR #308): a failed span change must not blank a healthy oil chart */
    if (Object.hasOwn(ECON_CRUDE, r.id)) { list.appendChild(econRow(r, true)); continue; }
    const live = econLiveRow(r, now);   /* a live print standing in for the official reading, or the row itself */
    if (live !== r) econLiveSeen(r);
    else if (r.status === 'ok' && Number.isFinite(fmtToNum(r.value)) && r.asOf && !Object.hasOwn(econSeen, r.id)) {
      if (r.changed === true) {
        /* the server says it changed and this browser has no record: NEW until acknowledged, even after the hint goes quiet */
        if (!Object.hasOwn(econPending, r.id)) econPending[r.id] = pendSet[r.id] = econSig(r);
      } else if (!Object.hasOwn(econPending, r.id)) {
        econSeen[r.id] = seededSet[r.id] = econSig(r);   /* first look: record it, do not announce it */
      }
    }
    list.appendChild(econRow(live, chartsMatch));
  }
  if (Object.keys(seededSet).length) econPersist(ECON_SEEN_KEY, seededSet);
  if (Object.keys(pendSet).length) econPersist(ECON_PENDING_KEY, pendSet);

  paintEconLamp();
  paintEconStamp();
  /* the rows were rebuilt: watch the NEW ones afresh (their first observation reports whether they are in
     view and starts their timer; a timer already running for a row that is still in view is left alone) */
  if (econIO) econIO.disconnect();
  for (const li of list.querySelectorAll('.econ-row.is-new')) econWatch(li);
  if (!econIO) econArmNew();
  if (held) econFocusOpen(held);
  econBigSync();
}
/* A row is rebuilt under the viewer every time its number ticks: the keyboard's place on a chart button moves to the new row. */
function econHeldRow() {
  const a = document.activeElement, li = a && a.matches('.econ-open') ? a.closest('.econ-row') : null;
  return li ? li.dataset.id : '';
}
function econFocusOpen(id) {
  const b = document.querySelector('#econList .econ-row[data-id="' + id + '"] .econ-open');
  if (b) b.focus({ preventScroll: true });
}

/* Where THIS number came from, for the tiny line under each row (owner request 2026-10-01) — the visible twin of the
   tooltip's `source` clause. Demo rows say so: they are generated, whatever their payload `source` field reads, and
   "FRED" under a made-up number would be a lie. A live print names CNBC and its symbol; an official reading (a
   NOT LIVE yield row included) names whoever supplied its newest observation. An unknown source prints NOTHING —
   never a guess. */
function econSourceLabel(r) {
  if (DESK.mode === 'demo') return 'Demo data';
  if (r.crude) return 'Yahoo ' + r.crude.symbol;
  if (r.live) return 'CNBC ' + r.live.symbol;
  return r.source === 'treasury' ? 'U.S. Treasury' : r.source === 'fred' ? 'FRED' : '';
}

/* Why a yield row is NOT LIVE, for its tooltip: the three honest causes. */
function econNotLiveWhy(r, now) {
  if (r.live) {
    const age = Math.max(0, now - r.live.ts);
    return 'CNBC\'s last quote for this row is ' + (age < 90 * 60000 ? Math.round(age / 60000) + ' min' : Math.round(age / 3600000) + ' h') + ' old, so it is not real time';
  }
  return (econLive.answered === false ? 'CNBC did not answer (blocked, offline or refused), so there is no real-time yield'
    : 'CNBC sent no usable real-time quote for this row') + '; this is the latest official reading';
}

/* One row of the panel. What its parts share is worked out once (`s`): whether there is a reading at all, whether it is
   stale or NEW, and — against one reading of the clock — the state of its live print or futures price. */
function econRow(r, chartsMatch) {
  const missing = r.status === 'missing' || !Number.isFinite(fmtToNum(r.value));
  const now = Date.now();
  const s = {
    missing, now, stale: r.status === 'stale', isNew: econRowIsNew(r),
    liveState: missing ? '' : econLiveState(r, now), crudeState: missing ? '' : econCrudeState(r, now),
  };
  const li = el('li', 'econ-row' + (missing ? ' is-missing' : '') + (s.stale ? ' is-stale' : '') + (s.isNew ? ' is-new' : ''));
  li.dataset.id = String(r.id);
  li.dataset.status = String(r.status || 'ok');
  li.dataset.cadence = String(r.cadence || '');
  li.appendChild(econRowInfo(li, r, s));
  const chart = el('div', 'econ-chart'), chartTip = econRowChart(chart, r, s, chartsMatch);
  li.appendChild(chart);
  li.title = econRowWhy(r, s, chartTip);
  if (s.isNew) {
    const ack = () => econAck([String(r.id)]);
    li.addEventListener('pointerenter', ack);
    li.addEventListener('click', ack);
  }
  return li;
}

/* The value block: label, value and change, the date line with its tags, and the source line. */
function econRowInfo(li, r, s) {
  const info = el('div', 'econ-info');
  /* the label gets the whole line to itself — a tag beside "Unemployment" truncated it */
  info.appendChild(el('div', 'econ-label', String(r.label || r.id)));

  const figs = el('div', 'econ-figs');
  figs.appendChild(el('span', 'econ-val', econValueText(r)));
  figs.appendChild(econRowDelta(r, s.missing));
  info.appendChild(figs);
  info.appendChild(econRowSub(li, r, s));
  const srcText = s.missing ? '' : econSourceLabel(r);   /* no reading, no source to credit */
  if (srcText) info.appendChild(el('div', 'econ-src', 'Source: ' + srcText));
  return info;
}

/* the change: its arrow in the usual muted ink and ONLY the digits after it green (up) or red (down) — owner 2026-10-02: "only the digit
   after the up pointer and the digit after the down pointer", never the value; a real zero or an unknown change stays neutral. The text
   is still "▼ 0.10" end to end (textContent), the arrow is still there for anyone who cannot tell the colours apart. */
function econRowDelta(r, missing) {
  const dText = missing ? '—' : econDeltaText(r), dEl = el('span', 'econ-delta'), dm = /^([▲▼=]) (.+)$/.exec(dText);
  if (dm) {
    const dn = fmtToNum(r.delta);
    dEl.append(dm[1] + ' ', el('span', 'econ-delta-n' + (dm[1] === '▲' && dn > 0 ? ' up' : dm[1] === '▼' && dn < 0 ? ' down' : ''), dm[2]));
  } else dEl.textContent = dText;
  return dEl;
}

/* the date the reading is FOR — the honest signal: a yield is a daily RATE (Treasury's 3:30 pm ET snapshot, posted late in the
   afternoon, or FRED's a business day later), never intraday — with the row's tag (NEW / STALE / NO DATA) beside it.
   Marks the row itself too (`data-live`, `data-crude`, `data-notlive`). */
function econRowSub(li, r, s) {
  const { missing, liveState, crudeState } = s;
  const sub = el('div', 'econ-sub');
  /* a LIVE row (the yields, 2026-10-01) names the Pacific CLOCK of its quote when that is today, the date otherwise, and says
     LIVE while the quote is fresh, LAST once it has stopped moving with the bond session CLOSED (after the bell, a weekend) —
     and NOT LIVE, in a solid chip, whenever the session is OPEN and there is no fresh quote: the owner wants to KNOW when CNBC
     is not giving real time (no fallback stands in; the row keeps its official reading, its date and its own source) */
  sub.appendChild(el('span', 'econ-date', missing ? '—' : r.crude ? econCrudeWhen(r) : r.live ? econLiveWhen(r) : econDateLabel(r.asOf, r.cadence)));
  if (r.live) li.dataset.live = '1';
  if (r.crude) li.dataset.crude = crudeState;
  if (liveState === 'live' || liveState === 'last') sub.appendChild(el('span', 'econ-tag', liveState === 'live' ? 'LIVE' : 'LAST'));
  else if (liveState === 'notlive') { sub.appendChild(el('span', 'econ-tag econ-nolive', 'NOT LIVE')); li.dataset.notlive = '1'; }
  /* a futures price: DELAYED while it is arriving (Yahoo runs ~10 minutes behind, so it is never called LIVE), LAST once the market is
     shut, and the solid NOT LIVE chip when the market is open and no new price has come */
  if (crudeState === 'delayed' || crudeState === 'last') sub.appendChild(el('span', 'econ-tag', crudeState === 'delayed' ? 'DELAYED' : 'LAST'));
  else if (crudeState === 'notlive') { sub.appendChild(el('span', 'econ-tag econ-nolive', 'NOT LIVE')); li.dataset.notlive = '1'; }
  if (s.isNew) sub.appendChild(el('span', 'econ-new', 'NEW'));
  if (s.stale) sub.appendChild(el('span', 'econ-tag', 'STALE'));
  else if (missing) sub.appendChild(el('span', 'econ-tag', 'NO DATA'));
  return sub;
}

/* the chart, to the RIGHT of the value block. On 1D the yields draw CNBC's intraday bars and every other row says it has none.
   Fills `chart` and returns the chart's clause for the row's tooltip. */
function econRowChart(chart, r, s, chartsMatch) {
  const { missing } = s;
  let chartTip = '';
  if (econTf === '1d') chartTip = econIntradayChart(chart, r, missing);
  else {
    /* 1W draws bars where the row has them (the futures' own 5-minute bars, the yields' CNBC 5-day bars); a row they cannot be had for falls through to
       its daily chart below, with the reason in the tooltip and — when CNBC answered badly — a visible `daily closes` note */
    const wk = econTf === '1w' && !missing ? econWeekChart(chart, r) : null;   /* the bars do not depend on desk-econ's span */
    const pts = (Array.isArray(r.points) ? r.points : []).filter(p => Array.isArray(p) && Number.isFinite(fmtToNum(p[1])));
    const drawn = !missing && chartsMatch && pts.length >= 2;
    if (wk && wk.drawn) chartTip = wk.tip;
    else if (drawn) {
      /* both axes carry the span now; the first and last date stay on the chart column as `data-span` (and in the tooltip) */
      const span = econSpanCaption(pts, r.cadence);
      chartTip = econPlot(chart, pts, (r.label || r.id) + ', ' + pts.length + ' readings ' + (r.pointsNote ? '(' + r.pointsNote + ')' : 'over ' + econRange.toUpperCase()), r, econXTicksDates(pts, r.cadence), span);
      chart.dataset.span = span;
      /* the one caption left: a short span that fell back to the N latest readings says so (the axis alone would let it read as the span asked for) */
      const failed = !!wk && wk.why === 'failed', few = r.pointsNote ? String(r.pointsNote) : '';
      const cap = failed && few ? few.replace(/^daily/, 'daily closes') : few || (failed ? 'daily closes' : '');   /* a holiday week whose bars failed says both */
      if (cap) chart.appendChild(el('span', 'econ-cap econ-note', cap));
      if (wk) chartTip += ' · 5-day chart ' + (wk.why === 'loading' ? 'loading' : 'unavailable (' + wk.detail + ')') + ': showing the daily closes';
    } else {
      chart.appendChild(el('span', 'econ-noline'));
      if (!missing) chart.appendChild(el('span', 'econ-cap', chartsMatch ? 'no chart' : 'span unavailable'));
    }
  }
  /* the whole chart opens the big one (econBig, owner 2026-12-24). A row with no reading has nothing to open. */
  if (!missing) {
    const open = el('button', 'econ-open');
    open.type = 'button';
    open.setAttribute('aria-label', 'Open the ' + (r.label || r.id) + ' chart');
    open.setAttribute('aria-haspopup', 'dialog');
    chart.appendChild(open);
  }
  return chartTip;
}

/* every fact in the tooltip too, including what is not on the row: where the number came from */
function econRowWhy(r, s, chartTip) {
  const { missing, stale, now, liveState, crudeState } = s, dec = econDec(r);
  return [
    (r.label || r.id) + ' ' + (missing ? 'unavailable' : econValueText(r)),
    liveState === 'notlive' ? 'NOT LIVE — ' + econNotLiveWhy(r, now) : '',
    crudeState === 'notlive' ? 'NOT LIVE — no new price for ' + Math.round((now - r.crude.ts) / 60000) + ' min while the futures market is open; this is the last price the quote feed sent' : '',
    crudeState === 'last' ? (econCrudeHoliday(now) && econCrudeOpen(now)
      ? 'LAST — an NYSE holiday, when CME\'s own hours differ: this price has stopped, and a stalled feed cannot be told from a closed market'
      : 'LAST — the futures market is shut; this is its last price') : '',
    /* a retained price says its latest refresh failed (Codex, PR #308): the quote is kept for the keep window, and without this line it would read as current */
    r.crude && r.crude.why ? 'the last refresh of the price failed (' + r.crude.why + '); this is the price read ' + Math.round((now - r.crude.fetchedAt) / 60000) + ' min ago' : '',
    r.crude && r.crude.chgWhy ? r.crude.chgWhy : '',
    r.crude && r.crude.histWhy ? r.crude.histWhy : '',
    missing && r.why ? 'no price: ' + r.why : '',
    missing ? '' : r.crude ? 'as of ' + fmtStampDateTime(new Date(r.crude.ts).toISOString()) + ' (time of the newest price)'
      : r.live ? 'as of ' + fmtStampDateTime(new Date(r.live.ts).toISOString()) + ' (time of the last quote)'
      : 'as of ' + econDateLabel(r.asOf, r.cadence) + (r.prevAsOf ? ' (previous ' + econDateLabel(r.prevAsOf, r.cadence) + ')' : ''),
    missing || !Number.isFinite(fmtToNum(r.delta)) ? '' : 'change ' + econDeltaText(r) + (r.pre === '$' ? ' dollars from the previous close' : ' percentage points') + (r.live ? ' from the previous close CNBC reports' : ''),
    DESK.mode === 'demo' ? 'source demo data (generated, not real)'
      : r.crude ? 'source Yahoo Finance ' + r.crude.symbol + ' front-month futures, about 10 minutes behind'
      : r.live ? 'source CNBC ' + r.live.symbol + ' live quote, may be delayed'
      : r.source === 'treasury' ? 'source U.S. Treasury daily rate (a ~3:30 pm ET snapshot of bid-side quotes)' : r.source === 'fred' ? 'source FRED' : '',
    r.live ? 'latest official reading ' + econNum(r.live.official.value, dec) + (r.unit || '') + ' on ' + econDateLabel(r.live.official.asOf, 'daily')
      + ' (' + (r.live.official.source === 'treasury' ? 'U.S. Treasury' : 'FRED') + ')' : '',
    r.pointsNote && econTf !== '1d' ? String(r.pointsNote) : '',
    chartTip,
    stale ? 'STALE' + (Number.isFinite(fmtToNum(r.staleSec)) ? ' — last good reading ' + Math.round(r.staleSec / 60) + ' min ago' : '') : '',
  ].filter(Boolean).join(' · ');
}
