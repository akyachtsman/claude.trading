'use strict';
/* scripts/panels/economy-feeds.js — Economy: live yields, intraday bars, futures rows, the poller.
   One of the page's scripts: index.html loads them in order and they share one scope. */

/* ── the live yields: parse, trust, paint, poll ────────────────────────────────────────────────────────────── */
/* ── CNBC: parse. A quote is {symbol, code, last: "4.787%", last_time: "2026-10-01T11:49:47.000-0400", change: "-0.10", …}:
   numbers arrive as strings, often with a trailing %, and the time carries its UTC offset WITHOUT a colon (-0400) — not the
   standard ISO form, and engines differ on whether they accept it (current Chromium and WebKit do) — so the offset is
   rewritten to the standard form before Date.parse rather than relying on that. `change` is in
   percentage points, so the previous close is last − change (it agrees with Treasury's own close to the cent). The
   quote's `change_pct` is NEVER used: it read +0.19% beside a −0.10 change on the 2Y. Anything malformed is skipped,
   never repaired (a quote is a number or it is nothing); a quote from the future is a clock fault, not a quote. Returns
   { rowId: { price, ts, date, prevClose, prevDate: null, symbol } } for the rows it could read. */
function econCnbcNum(v) {
  const m = /^\s*([+-]?\d+(?:\.\d+)?)\s*%?\s*$/.exec(String(v == null ? '' : v));
  return m ? Number(m[1]) : null;
}
function econCnbcTime(s) {
  const m = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.\d+)?([+-])(\d\d):?(\d\d)$/.exec(String(s == null ? '' : s));
  if (!m || Number(m[3]) > 14 || Number(m[4]) > 59) return NaN;
  /* Date.parse REPAIRS a calendar-impossible stamp (Feb 30 → Mar 2, 24:00 → the next day) rather than refusing it, and a
     quote is a number or it is nothing: read the captured fields back as UTC and refuse any that moved. */
  const wall = new Date(m[1] + 'Z');
  if (isNaN(wall) || wall.toISOString().slice(0, 19) !== m[1]) return NaN;
  return Date.parse(m[1] + m[2] + m[3] + ':' + m[4]);
}
function econLiveParseCnbc(body, now) {
  const out = {};
  const list = body && body.FormattedQuoteResult ? body.FormattedQuoteResult.FormattedQuote : null;
  for (const it of Array.isArray(list) ? list : list && typeof list === 'object' ? [list] : []) {
    if (!it || typeof it !== 'object') continue;
    const id = Object.keys(ECON_LIVE).find(k => ECON_LIVE[k] === it.symbol);
    if (!id || (it.code !== undefined && Number(it.code) !== 0)) continue;
    const price = econCnbcNum(it.last), ts = econCnbcTime(it.last_time);
    if (!Number.isFinite(price) || price <= -5 || price >= 30 || !Number.isFinite(ts) || ts > now + 5 * 60000) continue;
    const chg = econCnbcNum(it.change);
    out[id] = {
      price, ts, date: etClock(new Date(ts)).date,
      prevClose: Number.isFinite(chg) && Math.abs(chg) < 2 ? Number((price - chg).toFixed(3)) : null,
      prevDate: null, symbol: it.symbol,
    };
  }
  return out;
}
/* The request itself: ONE call for every live row, made by this browser. NEVER throws and never reads a non-200: null means
   "CNBC did not answer" (blocked, offline, timed out, changed) — and the rows then say NOT LIVE, there is no second source.
   Default fetch semantics only — it is exactly the call that was measured from the owner's browser, with no extra headers
   that could turn it into a CORS preflight. */
async function econLiveCnbc() {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), ECON_CNBC_TIMEOUT_MS);
  try {
    const r = await fetch(ECON_CNBC_URL, { signal: ctl.signal });
    return r.ok ? await r.json() : null;
  } catch { return null; } finally { clearTimeout(t); }
}
/* The row as drawn: a live print stands in for the official reading ONLY when all of these hold, else the row is
   returned UNCHANGED (same object) — never alone: the official row must be healthy (a live print is checked against
   it); the print's NEW YORK date must be STRICTLY newer than the official reading's — except that while the bond
   session is open a FRESH quote also replaces today's own official reading (Treasury's 3:30 pm snapshot is posted
   mid-afternoon, and from then until the close it is older than the live quote beside it); an official reading that has
   caught up and a quote that is no longer fresh leave the official number standing; it must sit within ECON_LIVE_TOL
   of the official reading (a misread symbol or scale is not a move); and the fetch it came from must be younger than
   ECON_LIVE_KEEP_MS. The change is measured from the previous session's close as CNBC reports it (null when it does
   not — never 0), the chart gets the print as its last point. */
function econLiveRow(r, now) {
  const q = Object.hasOwn(ECON_LIVE, r.id) ? econLive.q[r.id] : null;
  if (!q || DESK.mode === 'demo' || now - q.fetchedAt > (q.keepMs || ECON_LIVE_KEEP_MS)) return r;
  const official = fmtToNum(r.value);
  if (r.status !== 'ok' || !r.asOf || !Number.isFinite(official)) return r;
  const fresh = now - q.ts <= ECON_LIVE_FRESH_MS;
  if (!(q.date > r.asOf || (q.date === r.asOf && fresh && econBondOpen(now))) || Math.abs(q.price - official) > ECON_LIVE_TOL) return r;
  const pts = Array.isArray(r.points) ? r.points : [];
  const lastPt = pts[pts.length - 1];
  /* a short span that fell back to its N latest readings (`pointsNote`: "daily - 6 latest") keeps N — the print replaces the
     OLDEST point — so the caption and the chart's accessible name stay true (Codex, PR #297) */
  const points = pts.length >= 2 && Array.isArray(lastPt) && String(lastPt[0]) < q.date
    ? (r.pointsNote ? pts.slice(1) : pts).concat([[q.date, q.price]]) : pts;
  return {
    ...r, value: q.price, delta: Number.isFinite(q.prevClose) ? Number((q.price - q.prevClose).toFixed(econDec(r))) : null,
    prev: q.prevClose, asOf: q.date, prevAsOf: q.prevDate, points, source: 'live', changed: false,
    live: { symbol: q.symbol, ts: q.ts, fresh, official: { asOf: r.asOf, value: r.value, source: r.source } },
  };
}
/* the date cell of a live row: the Pacific CLOCK of its bar when the bar is from today (Pacific), else the date it is for */
function econLiveWhen(r) {
  const d = new Date(r.live.ts);
  return ptDateKey(d) === ptDateKey(new Date()) ? fmtClockBare(d.toISOString()) : econDateLabel(r.asOf, 'daily');
}
/* Is the bond cash session open at `now`: a bond-market trading day (NYSE's days minus Columbus and Veterans Day), 07:55–17:05 ET. */
function econBondOpen(now) {
  const c = etTradingClock(new Date(now));
  return !!c && !BOND_ONLY_HOLIDAYS.has(c.date) && c.minutes >= ECON_OPEN_MIN && c.minutes < ECON_CLOSE_MIN;
}
/* What a yield row says about its own liveness (owner, 2026-10-01: "if CNBC doesn't give me real time, I want to be aware"):
     'live'    a CNBC quote whose own time is within ECON_LIVE_FRESH_MS            → LIVE
     'last'    a quote that has stopped moving while the bond session is CLOSED    → LAST (normal: after the bell, a weekend)
     'notlive' the session is OPEN and there is no fresh quote: CNBC is blocked, down, left the row out, was refused as a
               misread, or its quote has stopped ticking                           → NOT LIVE, the official reading under it
     ''        everything else: a row that is not a yield, demo, CNBC never asked yet (no tag before the first reply, so a
               page load does not flash NOT LIVE), or a closed session with nothing live on the row. */
function econLiveState(r, now) {
  if (DESK.mode === 'demo' || !Object.hasOwn(ECON_LIVE, r.id) || !econLive.landedAt) return '';
  const open = econBondOpen(now);
  if (r.live) return r.live.fresh ? 'live' : open ? 'notlive' : 'last';
  return open ? 'notlive' : '';
}
/* A live print stands in for an official reading: record that reading as seen (never announce it as NEW — the chip is
   for readings the viewer was not shown, and a live row is not a place to hang one). */
function econLiveSeen(r) {
  const set = {}, del = [];
  if (econSeen[r.id] !== econSig(r)) econSeen[r.id] = set[r.id] = econSig(r);
  if (Object.hasOwn(econPending, r.id)) { delete econPending[r.id]; del.push(r.id); }
  if (Object.keys(set).length) econPersist(ECON_SEEN_KEY, set);
  if (del.length) econPersist(ECON_PENDING_KEY, {}, del);
}
/* Redraw ONLY the live rows in place — a quote ticks every minute and a whole-panel rebuild would restart the NEW
   watch of every other row. A row that had a live print and no longer does (aged out, or the official reading
   caught up) goes back to the official one. */
function econLiveRepaint() {
  const shown = econState.shown;
  if (!shown || !Array.isArray(shown.rows)) return;
  const chartsMatch = !shown.range || shown.range === econRange, now = Date.now();
  let rebuilt = false;
  for (const li of document.querySelectorAll('#econList .econ-row')) {
    if (!Object.hasOwn(ECON_LIVE, li.dataset.id)) continue;
    const r = shown.rows.find(x => x.id === li.dataset.id);
    if (!r) continue;
    const live = econLiveRow(r, now);
    if (live !== r) econLiveSeen(r);
    const next = econRow(live, chartsMatch);
    /* the 30s ticker calls this too (the date cell, LIVE→NOT LIVE→LAST and the session's open and close depend on the CLOCK, not
       only on a new quote — Codex, PR #297): rebuild only when something a viewer could see differs, so a hover on the row
       (its tooltip) is not torn down every half minute, and a row with nothing live on it keeps its NEW watch */
    const nc = next.querySelector('.econ-chart'), oc = li.querySelector('.econ-chart');   /* the 1D bars land without changing any text */
    if (next.textContent === li.textContent && next.title === li.title && nc && oc && nc.innerHTML === oc.innerHTML) continue;
    const held = econHeldRow() === li.dataset.id;
    li.replaceWith(next);
    if (held) econFocusOpen(li.dataset.id);
    if (next.classList.contains('is-new')) econWatch(next);
    rebuilt = true;
  }
  if (rebuilt) econArmNew();
  econBigSync();
}
/* How soon to ask again: every minute while the bond cash session runs, every ten minutes around it on a trading day,
   hourly at weekends and holidays — NYSE holidays plus Columbus Day and Veterans Day (BOND_ONLY_HOLIDAYS). */
function econLiveDelaySec(now) {
  const c = etTradingClock(new Date(now));
  if (!c || BOND_ONLY_HOLIDAYS.has(c.date)) return ECON_LIVE_OFF_S;   /* the bond market shuts on two days the NYSE does not (Codex, PR #297) */
  return econBondOpen(now) ? ECON_LIVE_FAST_S : ECON_LIVE_IDLE_S;
}
function econLiveArm(sec) {
  clearTimeout(econLive.timer);
  econLive.timer = 0;
  econLive.dueAt = Date.now() + sec * 1000;
  if (document.hidden) return;   /* visibilitychange rearms */
  econLive.timer = setTimeout(() => { econLive.timer = 0; econLiveFetch(false); }, sec * 1000);
}
/* One CNBC request for every live row. NEVER throws (the caller may sit inside a Promise.all with the forced refresh). There is NO
   second source: a request that fails, or a row CNBC leaves out, keeps the last good quote — which ages out after ECON_LIVE_KEEP_MS
   and, once older than ECON_LIVE_FRESH_MS, makes the row say NOT LIVE while the session is open (econLiveState). The repaint and the
   re-arm sit OUTSIDE the fetch's try (renderAfterFetch). `force` only claims the request slot (the masthead's "Refresh now" waits for
   it): CNBC is asked fresh every time, there is no cache in front of it. */
async function econLiveFetch(force) {
  if (DESK.mode === 'demo' || !DESK_DB.url) return;
  const forced = force === true;
  /* A FORCED quote owns the slot until it lands (Codex, PR #297): a timer coming due meanwhile — or an unforced call from
     boot / a tab coming back — would take the newer generation and get the forced reply thrown away, leaving the row on the
     last quote under a "Refresh now" that said it had refreshed. Every fetch clears the timer; the one that lands re-arms. */
  if (!forced && econLive.forcing) return;
  clearTimeout(econLive.timer); econLive.timer = 0; econLive.dueAt = 0;
  const gen = ++econLive.gen;
  if (forced) econLive.forcing = true;
  /* the day's bars ride the same cadence while 1D is showing — fetched CONCURRENTLY with the quote and awaited below, so a forced
     "Refresh now" stays pending until they have landed too (Codex, PR #301); econBarsFetch never throws, the catch is belt and braces */
  const barsP = econBarsView() ? econBarsFetch(forced).catch(() => {}) : null;
  if (econBig.id && econBig.tf !== econTf) econBarsFetch(false, econBig.tf).catch(() => {});   /* the big chart keeps its own span */
  /* ...and a batch launched WHILE the quote was out (1D picked mid-refresh: econPickSpan starts it) is waited for too — whoever started
     it, `econBars.p` is the one in flight (Codex, PR #301) */
  const barsWait = () => { const p = barsP || econBars.p || econBarsWk.p; return p ? p.catch(() => {}) : null; };
  let body = null, cnbc = {};
  try { body = await econLiveCnbc(); } catch { body = null; }
  try { cnbc = econLiveParseCnbc(body, Date.now()); } catch { cnbc = {}; }
  if (gen !== econLive.gen) { await barsWait(); return; }   /* a newer request owns the state now */
  econLive.forcing = false;
  const landed = Date.now();
  econLive.landedAt = landed;
  econLive.answered = body != null;
  const ids = Object.keys(cnbc);
  for (const id of ids) econLive.q[id] = { ...cnbc[id], fetchedAt: landed, keepMs: Math.max(ECON_LIVE_KEEP_MS, 2 * econLiveDelaySec(landed) * 1000) };
  renderAfterFetch(econLiveRepaint);
  econLiveArm(ids.length ? econLiveDelaySec(Date.now()) : ECON_RETRY_S);
  await barsWait();
}

/* ── 1D: the yields' intraday bars (owner request 2026-10-01: "add the one day chart" → "build it blind") ──────────────────
   The 2Y, 10Y and 20Y draw the day's price bars from CNBC's own chart feed — the same provider as the live numbers, fetched
   by the visitor's BROWSER (CNBC refuses servers). BUILT BLIND: the feed's URL and shape are from memory and were NOT
   measured (the build sandbox gets 403 from every CNBC host), so the parser accepts the plausible shapes and — the point of
   the design — every way it can fail is named on the row: no chart is ever drawn from anything but real bars, never a
   substitute source (owner: "no fallbacks"), and the reason (HTTP status, no answer, not JSON, unknown format with the
   reply's keys, no usable bars, a last bar that disagrees with the quote) is in the caption and the row's tooltip. The
   monthly rows have no intraday series and say so. desk-econ is never involved. */
const ECON_CHART_URL = (sym, range) => 'https://ts-api.cnbc.com/harmony/app/charts/' + (range || '1D') + '.json?symbol=' + encodeURIComponent(sym);
const ECON_BARS_MAX = 150;                  /* thinned with the panel's own min/max bucketing: every kept point is a real bar */
const ECON_BARS_MISMATCH = 1.5;             /* points: a last bar further than this from the quote is another instrument or a scale fault */
const ECON_BARS_KEEP_MS = 30 * 60000;       /* a failed refresh keeps the last good bars this long, then the row says why there are none */
const econBars = { m: {}, p: null, at: 0 };  /* m: row id → { pts: [[ms, price]…], fetchedAt, why, detail }; p: the batch in flight */
/* 1W (owner 2026-10-08: "is there a reason why the weekly chart is so smooth? … more granular, if possible"): the yields' week is drawn from the SAME
   feed's 5-day bars (`5D.json`, built BLIND exactly like 1D — the URL pattern is from memory, the build sandbox cannot reach CNBC), kept in a store of its
   own (the 1D bars and the 5D bars are different series) and refreshed at most every ECON_BARS_WK_MS — a week of bars does not move by the minute, and CNBC
   is an unofficial endpoint. When CNBC does not answer the yield keeps its official daily line and SAYS so (a `daily closes` note, the reason in the tooltip). */
const econBarsWk = { m: {}, p: null, at: 0 };
const ECON_BARS_WK_MS = 5 * 60000;
/* which bars the span showing draws, if any: { store, range, multi } — 1D is one session, 1W is five */
function econBarsView(tf = econTf) {
  return tf === '1d' ? { store: econBars, range: '1D', multi: false } : tf === '1w' ? { store: econBarsWk, range: '5D', multi: true } : null;
}

/* The request: a plain GET from this browser, 8 s, NEVER throws — { ok, body } or { ok: false, why, detail }. */
async function econLiveBars(sym, range) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), ECON_CNBC_TIMEOUT_MS);
  try {
    const r = await fetch(ECON_CHART_URL(sym, range), { signal: ctl.signal });
    if (!r.ok) return { ok: false, why: 'http', detail: 'HTTP ' + r.status };
    try { return { ok: true, body: await r.json() }; } catch {
      return ctl.signal.aborted ? { ok: false, why: 'noanswer', detail: 'no answer (too slow)' } : { ok: false, why: 'json', detail: 'the reply was not JSON' };
    }
  } catch { return { ok: false, why: 'noanswer', detail: 'no answer (blocked by CNBC, an extension or the network, or too slow)' }; } finally { clearTimeout(t); }
}
/* One bar's instant: epoch ms when the bar carries them (`tradeTimeinMills`), else CNBC's `tradeTime` 'YYYYMMDDhhmmss' — New York wall
   time with no offset — else an ISO stamp with its offset. NaN when it has none, or when the date does not exist. */
function econBarMs(b) {
  const ms = Number(b.tradeTimeinMills != null ? b.tradeTimeinMills : b.tradeTimeInMills);
  if (Number.isFinite(ms) && ms > 1e11) return ms;
  const w = /^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)?$/.exec(String(b.tradeTime == null ? '' : b.tradeTime));
  if (w) {
    if (+w[4] > 23 || +w[5] > 59 || +(w[6] || 0) > 59) return NaN;   /* minute 70 would read back as a valid 09:10 */
    const day = w[1] + '-' + w[2] + '-' + w[3], min = +w[4] * 60 + +w[5], t = etWallToMs(day, min, +(w[6] || 0));
    const c = etClock(new Date(t));   /* read it back: a stamp whose date moved (Feb 30) is refused, not repaired */
    return c.date === day && c.minutes === min ? t : NaN;
  }
  return econCnbcTime(b.tradeTime != null ? b.tradeTime : b.time);
}
/* A reply → the day's bars, or the reason there are none. The list is looked for in the plausible places; a bar's price is
   `close` (or `last` / `price`); only the NEWEST session's bars (New York date) are kept — it is a 1-day chart. */
function econBarsParse(body, now, multi) {
  const obj = body && typeof body === 'object';
  const arr = !obj ? null : Array.isArray(body) ? body
    : [body.barData && body.barData.priceBars, body.priceBars, body.bars, body.data && body.data.priceBars, body.chart && body.chart.priceBars, body.result && body.result.priceBars].find(Array.isArray);
  if (!arr) {
    const inner = obj && body.barData && typeof body.barData === 'object' ? ' / barData: ' + Object.keys(body.barData).slice(0, 8).join(',') : '';
    return { pts: [], why: 'format', detail: 'unrecognised reply format (keys: ' + (obj ? Object.keys(body).slice(0, 8).join(',') || 'none' : typeof body) + inner + ')' };
  }
  const out = [];
  for (const b of arr) {
    if (!b || typeof b !== 'object') continue;
    const ms = econBarMs(b), price = econCnbcNum(b.close != null ? b.close : b.last != null ? b.last : b.price);
    if (Number.isFinite(ms) && ms <= now + 5 * 60000 && Number.isFinite(price) && price > -5 && price < 30) out.push([ms, price]);
  }
  out.sort((a, c) => a[0] - c[0]);
  /* the newest session FIRST, then the minimum: a reply holding yesterday plus the first bar of today has ONE usable bar, which must
     read as "no bars yet" (and keep the last good chart), not slip through as a one-point result with no reason (Codex, PR #301) */
  /* a 1-WEEK chart keeps every session of the last 7 days instead of the newest alone */
  const day = out.length ? etClock(new Date(out[out.length - 1][0])).date : '';
  const today = multi ? out.filter(p => p[0] >= out[out.length - 1][0] - 7 * 86400000) : out.filter(p => etClock(new Date(p[0])).date === day);
  if (today.length < 2) {
    return { pts: [], why: 'empty', detail: arr.length + ' bars in the reply, ' + today.length + ' usable' + (out.length > today.length ? (multi ? ' in the last 7 days' : ' on the newest session') : '') + (arr[0] && typeof arr[0] === 'object' ? ' (a bar\'s keys: ' + Object.keys(arr[0]).slice(0, 8).join(',') + ')' : '') };
  }
  return { pts: econDownsample(today, ECON_BARS_MAX), why: '', detail: '' };
}
/* what the bars must agree with: the number the row itself DRAWS — the live quote only when econLiveRow trusts it (same date,
   tolerance and age rules), else the official reading. A raw quote that the row refused as a misread must not vouch for bars
   near the same misread (Codex, PR #301). */
function econBarsRef(id) {
  const row = econState.shown && Array.isArray(econState.shown.rows) ? econState.shown.rows.find(r => r.id === id) : null;
  return row ? fmtToNum(econLiveRow(row, Date.now()).value) : NaN;
}
/* One row's store entry from one reply. A bad reply keeps the last GOOD bars for ECON_BARS_KEEP_MS (a one-minute blip must not
   blank the chart) — with the failure still recorded beside them — and after that there are no bars, only the reason. */
function econBarsEntry(id, res, prev, now, multi) {
  let pts = [], why = '', detail = '';
  if (!res || !res.ok) { why = (res && res.why) || 'noanswer'; detail = (res && res.detail) || 'no answer'; }
  else {
    const p = econBarsParse(res.body, now, multi);
    pts = p.pts; why = p.why; detail = p.detail;
    const bad = pts.length ? econBarsMismatch(id, pts) : '';
    if (bad) { pts = []; why = 'mismatch'; detail = bad; }
  }
  if (pts.length) return { pts, fetchedAt: now, why: '', detail: '' };
  if (prev && prev.pts.length && now - prev.fetchedAt <= ECON_BARS_KEEP_MS) return { pts: prev.pts, fetchedAt: prev.fetchedAt, why, detail };
  return { pts: [], fetchedAt: 0, why, detail };
}
/* Fetch all three rows' bars (only while 1D is the view; never in demo, which draws seeded bars). Newest request wins. */
function econBarsFetch(force, tf) {
  const view = econBarsView(tf);
  if (DESK.mode === 'demo' || !DESK_DB.url || !view) return Promise.resolve();
  const st = view.store;
  /* ONE batch at a time: a second caller (a tab coming back starts the quote poll AND asks for fresh bars) gets the batch already in
     flight, so a visibility return is three requests, not six at an unofficial endpoint (Codex, PR #301) */
  if (st.p) return st.p;
  /* a week of bars is not worth asking for every minute: younger than ECON_BARS_WK_MS it stands, unless "Refresh now" forces it */
  if (view.multi && force !== true && st.at && Date.now() - st.at < ECON_BARS_WK_MS) return Promise.resolve();
  st.p = (async () => {
    try {
      const res = await Promise.all(Object.keys(ECON_LIVE).map(async (id) => {
        let r;
        try { r = await econLiveBars(ECON_LIVE[id], view.range); } catch { r = { ok: false, why: 'noanswer', detail: 'no answer' }; }
        return [id, r];
      }));
      const now = Date.now();
      for (const [id, r] of res) st.m[id] = econBarsEntry(id, r, st.m[id], now, view.multi);
      st.at = now;
      renderAfterFetch(econLiveRepaint);
    } catch (e) {   /* reading a reply must not leave an unhandled rejection or a silent blank: name it on every row */
      const now = Date.now();
      for (const id of Object.keys(ECON_LIVE)) st.m[id] = econBarsEntry(id, { ok: false, why: 'format', detail: 'could not read the reply (' + ((e && e.message) || e) + ')' }, st.m[id], now, view.multi);
      renderAfterFetch(econLiveRepaint);
    } finally { st.p = null; }
  })();
  return st.p;
}
/* What the bars must agree with, checked AGAIN at every render: the fetch-time check in econBarsEntry has no reference when the page
   boots on a saved 1D and a bar reply beats the quote and the desk-econ rows, so a plausible but wrong instrument or scale would be
   stored unchecked (Codex, PR #301). A row is only ever drawn once desk-econ has landed, so a reference exists by then. */
function econBarsMismatch(id, pts) {
  const ref = econBarsRef(id), last = pts.length ? pts[pts.length - 1][1] : NaN;
  if (!Number.isFinite(ref) || !Number.isFinite(last) || Math.abs(last - ref) <= ECON_BARS_MISMATCH) return '';
  return 'the last bar (' + last.toFixed(3) + ') is ' + Math.abs(last - ref).toFixed(2) + ' points from the quote (' + ref.toFixed(3) + ')';
}
function econBarsFor(id, tf) {
  const wk = tf === '1w';
  if (DESK.mode === 'demo') return { pts: buildDemoBars(id, null, wk ? 5 : 1), why: '', detail: '' };
  const e = (wk ? econBarsWk : econBars).m[id];
  if (!e) return null;
  const bad = e.pts.length ? econBarsMismatch(id, e.pts) : '';
  return bad ? { pts: [], fetchedAt: 0, why: 'mismatch', detail: bad } : e;
}
/* the caption under a 1D chart: its first and last bar on the Pacific clock, dated when they are not from today */
function econIntradayCaption(pts) {
  const a = new Date(pts[0][0]), b = new Date(pts[pts.length - 1][0]), day = ptDateKey(b);
  return (day === ptDateKey(new Date()) ? '' : fmtShortDate(day) + ' ') + fmtClockBare(a.toISOString()) + ' – ' + fmtClockBare(b.toISOString());
}
const econBarsShort = e => e.why === 'http' ? e.detail : ({ noanswer: 'no answer', json: 'not JSON', format: 'unknown format', empty: 'no bars', mismatch: 'bars ≠ quote' })[e.why] || 'unavailable';
/* The 1D chart column of one row; returns the sentence that joins the row's tooltip. */
function econIntradayChart(chart, r, missing) {
  const none = (cap, tip) => { chart.appendChild(el('span', 'econ-noline')); if (cap) chart.appendChild(el('span', 'econ-cap', cap)); return tip; };
  if (Object.hasOwn(ECON_CRUDE, r.id)) return econCrudeIntradayChart(chart, r, missing);   /* oil trades round the clock: its 1D is the last 24 hours */
  /* the lack of an intraday series does not depend on whether the official reading is available (Codex, PR #301) */
  if (!Object.hasOwn(ECON_LIVE, r.id)) return none('no 1-day data', 'no 1-day data: a ' + (r.cadence || 'monthly') + ' indicator has no intraday series');
  if (missing) return none('', '');
  const e = econBarsFor(r.id);
  if (!e) return none('loading…', '1-day chart loading');
  if (e.pts.length >= 2) {
    const cap = econIntradayCaption(e.pts);
    const desc = econPlot(chart, e.pts, (r.label || r.id) + ', ' + e.pts.length + ' prices ' + cap + ' Pacific', r, econXTicksIntraday(e.pts), cap + ' Pacific');
    chart.dataset.span = cap;   /* first and last bar on the Pacific clock: the accessible name, the tooltip and this — no longer a printed caption */
    return (DESK.mode === 'demo' ? '1-day chart: generated demo prices'
      : '1-day chart: ' + e.pts.length + ' CNBC ' + ECON_LIVE[r.id] + ' prices, ' + cap + (e.why ? ' — the last refresh failed (' + e.detail + '), these are the last good prices' : '')) + ' · ' + desc;
  }
  return none('1D ' + econBarsShort(e), '1-day chart unavailable: ' + e.detail);
}

/* the caption of a 1-week chart: its first and last bar on the Pacific clock, BOTH dated (a week ends on the clock time it could begin) */
function econWeekCaption(pts) {
  const a = new Date(pts[0][0]), b = new Date(pts[pts.length - 1][0]);
  return fmtShortDate(ptDateKey(a)) + ' ' + fmtClockBare(a.toISOString()) + ' – ' + fmtShortDate(ptDateKey(b)) + ' ' + fmtClockBare(b.toISOString());
}
/* The 1W chart column of a yield or a futures row, drawn from intraday bars (the owner's "more granular, if possible"): the futures' are the 5-minute
   bars of the last five sessions that the price poll already fetches (no extra request), the yields' are CNBC's 5-day bars. Returns null for a row that
   has none (a monthly indicator keeps its daily chart), { drawn: true, tip } once it has drawn the chart, and { drawn: false, why, detail } when it could
   not — the caller then draws the row's official DAILY line and says so (a yield is never left without a chart, and never shown one that is not real). */
function econWeekChart(chart, r) {
  const fut = Object.hasOwn(ECON_CRUDE, r.id);
  if (!fut && !Object.hasOwn(ECON_LIVE, r.id)) return null;
  let pts, src, why = '', detail = '';
  if (fut) {
    pts = DESK.mode === 'demo' ? buildDemoCrudeBars(r.id, Date.now(), true) : ((econCrude.m[r.id] || {}).week || []);
    src = ECON_CRUDE[r.id].symbol;
    if (pts.length < 2) return { drawn: false, why: 'none', detail: 'the quote feed sent fewer than two intraday prices' };
  } else {
    const e = econBarsFor(r.id, '1w');
    pts = e ? e.pts : [];
    src = 'CNBC ' + ECON_LIVE[r.id];
    if (!e) return { drawn: false, why: 'loading', detail: 'the 5-day bars are still loading' };
    if (e.pts.length < 2) return { drawn: false, why: 'failed', detail: e.detail };
    if (e.why) { why = 'stale'; detail = e.detail; }
  }
  const cap = econWeekCaption(pts);
  const desc = econPlot(chart, pts, (r.label || r.id) + ', ' + pts.length + ' prices ' + cap + ' Pacific', r, econXTicksWeek(pts), cap + ' Pacific');
  chart.dataset.span = cap;
  return { drawn: true, tip: (DESK.mode === 'demo' ? '1-week chart: generated demo prices'
    : '1-week chart: ' + pts.length + ' ' + src + ' prices from the last five sessions, ' + cap + (why ? ' — the last refresh failed (' + detail + '), these are the last good prices' : '')) + ' · ' + desc };
}

/* ── crude oil: WTI futures (owner request 2026-10-05: "add price of crude oil to the economy table"; the owner chose the
   LIVE futures price over FRED's EIA daily spot, which lagged a week on the day this was built) ──────────────────────────────────
   One row right after the yields (it was two, WTI and Brent, until the owner dropped Brent 2026-10-06). It is neither a FRED row nor a CNBC row: the price is the FRONT-MONTH FUTURES (CL=F) from
   the quote feed the watchlists and charts already use (quote-proxy → Yahoo), fetched by the browser like the live yields, with its
   own clock and its own honesty:
     – Yahoo's futures run about TEN MINUTES behind (measured 2026-10-05: the newest bar was 10 min old at the poll), so a flowing
       quote is tagged DELAYED, never LIVE. Older than ECON_CRUDE_FRESH_MS while the futures market is open it says NOT LIVE (the
       feed has stalled); with the market shut it says LAST. There is no second source.
     – the price AND its time are the newest 5-minute bar of the intraday series (one consistent pair; `info` is cached up to 15 min
       outside the NYSE day and would lag the tape), the day's change is that price less the previous close (`info.price − info.change`,
       constant for the whole session), and an unknown previous close is a null change — an em dash, never 0.
     – the charts: 1D is the last 24 HOURS of 5-minute bars (futures trade round the clock, so a 1D view is a rolling day, not a
       session), 1W–5Y are the daily closes sliced exactly like every other daily row (`econSpanSlice`); the feed holds ~3 years, so a
       5Y chart says "since Aug '23" rather than pass for five.
     – never NEW (a price ticking by the minute is not a release), never in demo from the network (demo draws seeded rows).
   Failure: a row keeps its last good quote for ECON_CRUDE_KEEP_MS, then says NO DATA with the reason in its tooltip. */
/* `dec` is the contract's own price precision: WTI quotes to the cent, Henry Hub natural gas to a TENTH of a cent (3.252) — rounding it to two places would
   print 3.25 for 3.252 and turn a 0.049 move into 0.05. Natural gas (NG=F) joined 2026-10-08 (owner request: "add natural gas to the economy panel"), as one
   more entry here and in DEMO_CRUDE_ROWS (data.js); the `econCrude*` names say "futures row", not "oil". Brent (BZ=F) was a row until the owner dropped it 2026-10-06. */
const ECON_CRUDE = { wti: { symbol: 'CL=F', label: 'WTI crude', dec: 2 }, ng: { symbol: 'NG=F', label: 'Natural gas', dec: 3 } };
const ECON_CRUDE_IDS = Object.keys(ECON_CRUDE);
/* the contracts' names for a sentence: "WTI crude and natural gas" (a label keeps its own case unless it is an ordinary capitalised word) */
function econFuturesNames() {
  const n = Object.values(ECON_CRUDE).map(c => c.label.replace(/^[A-Z][a-z]/, m => m.toLowerCase()));
  return n.length > 1 ? n.slice(0, -1).join(', ') + ' and ' + n[n.length - 1] : n[0];
}
const ECON_CRUDE_FRESH_MS = 20 * 60000;    /* DELAYED while the newest bar is within this: Yahoo's ~10 min plus a 5-minute bar and slack */
const ECON_CRUDE_KEEP_MS = 30 * 60000;     /* a reading whose last successful fetch is older than this is dropped (or 2 poll intervals when slower) */
const ECON_CRUDE_DAILY_MS = 5 * 60000;     /* the daily bars are re-asked this often (quote-proxy caches them 5 min) */
const ECON_CRUDE_FAST_S = 60, ECON_CRUDE_IDLE_S = 600;
const econCrude = { m: {}, timer: 0, dueAt: 0, gen: 0, forcing: false, landedAt: 0 };   /* m: row id → { price, ts, pts, prevClose, daily, dailyAt, fetchedAt, why, detail } */

/* The intraday series (quote-proxy: t = 'YYYY-MM-DD HH:mm' UTC, c = closes) → { pts: [[ms, price]…] thinned, ts, price } for the
   newest 24 hours, or null. A time that does not exist (Feb 30, minute 70), a non-positive price and a bar from the future are
   skipped, never repaired. */
function econCrudeIntra(series, now) {
  if (!series || !Array.isArray(series.t) || !Array.isArray(series.c)) return null;
  const out = [];
  for (let i = 0; i < series.t.length; i++) {
    const t = String(series.t[i]), m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})$/.exec(t), px = series.c[i] == null ? NaN : Number(series.c[i]);
    if (!m || !Number.isFinite(px) || !(px > 0)) continue;
    const ms = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
    if (new Date(ms).toISOString().slice(0, 16).replace('T', ' ') !== t || ms > now + 120000) continue;
    out.push([ms, px]);
  }
  out.sort((a, b) => a[0] - b[0]);
  if (out.length < 2) return null;
  const last = out[out.length - 1], day = out.filter(p => p[0] >= last[0] - 86400000);
  if (day.length < 2) return null;
  /* `week`: the same bars over the last 7 days (the feed holds five sessions) for the 1W chart — the very request that gives the price, so no extra call */
  const week = out.filter(p => p[0] >= last[0] - 7 * 86400000);
  return { pts: econDownsample(day, ECON_BARS_MAX), week: econDownsample(week, ECON_BARS_MAX), ts: last[0], price: last[1] };
}
/* The daily series → [[YYYY-MM-DD, close]…] oldest first, or null. */
function econCrudeDaily(series) {
  if (!series || !Array.isArray(series.t) || !Array.isArray(series.c)) return null;
  const out = [];
  for (let i = 0; i < series.t.length; i++) {
    const t = String(series.t[i]), px = series.c[i] == null ? NaN : Number(series.c[i]);
    if (/^\d{4}-\d{2}-\d{2}$/.test(t) && Number.isFinite(px) && px > 0) out.push([t, px]);
  }
  return out.length >= 2 ? out : null;
}
/* The previous close from the `info` reply: its price less its change — the same pair Yahoo computed the change from, so it holds
   for the whole session whatever the price has done since. Anything missing is null (never 0). */
function econCrudePrev(info) {
  const i = info && info.ok && info.info;
  if (!i || i.price == null || i.change == null) return null;
  const prev = Number(i.price) - Number(i.change);
  return Number.isFinite(prev) && prev > 0 ? prev : null;
}
/* Which futures trading day an instant belongs to, so a cached previous close can be told from one that has since rolled over (Codex,
   PR #308). Yahoo moves the previous close somewhere inside the 17:00–18:00 ET halt (at the settlement or at the next open), so the
   halt is a session of its own and a baseline read before or during it is never carried across it: Sunday 18:30 and Monday 16:59 are
   one session, the halt after it another, and Monday 18:01 the next. */
function econCrudeSession(ms) {
  const c = etClock(new Date(ms));
  if (c.minutes >= 18 * 60) return econShiftDays(c.date, 1) + ' trade';
  return c.date + (c.minutes >= 17 * 60 ? ' halt' : ' trade');
}
/* Could quote-proxy's `info` cache still hold a close from BEFORE this session's turnover? It keeps `info` up to 15 minutes outside the NYSE
   day, Yahoo moves the previous close somewhere inside the 17:00–18:00 ET halt, and an entry cached just before the move lives 15 minutes past
   it: so from 17:00 until 18:15 ET a read that is not forced may be stale. Used where there is no stored baseline to compare with (a cold page
   load, or every earlier `info` read failed) — Codex, PR #308. */
function econCrudeNearTurnover(ms) {
  const m = etClock(new Date(ms)).minutes;
  return m >= 17 * 60 && m < 18 * 60 + 15;
}
/* Is the futures market (CME Globex energy) open by its WEEKLY schedule: Sunday 18:00 ET to Friday 17:00 ET, shut 17:00–18:00 ET Mon–Thu.
   Holidays are NOT applied here (Codex, PR #308): CME's own holiday calendar differs from the NYSE's — shortened sessions, reopened evenings
   (Thanksgiving evening) — and this file carries no CME calendar, so a holiday is a separate question (econCrudeHoliday). A quote that is still
   arriving reads DELAYED whatever this says; it decides the polling cadence and whether a STOPPED quote is NOT LIVE (open) or LAST (shut). */
function econCrudeOpen(now) {
  const c = etClock(new Date(now));
  const dow = new Date(c.date + 'T12:00:00Z').getUTCDay();
  if (dow === 6) return false;
  if (dow === 0) return c.minutes >= 18 * 60;
  if (dow === 5) return c.minutes < 17 * 60;
  return !(c.minutes >= 17 * 60 && c.minutes < 18 * 60);
}
/* A weekday on which the NYSE is shut: CME energy may trade a shortened or reopened session, may be shut all day — the code cannot tell which,
   so it neither claims the market is closed (it keeps polling at the open cadence) nor claims a stopped price is a stall (LAST, saying why). */
function econCrudeHoliday(now) { return NYSE_HOLIDAYS.has(etClock(new Date(now)).date); }
/* What a crude row says about its own liveness: 'delayed' (a price within ECON_CRUDE_FRESH_MS), 'notlive' (older while the market is
   open: the feed has stalled), 'last' (older with the market shut — normal overnight, at weekends), '' for anything else. */
function econCrudeState(r, now) {
  if (DESK.mode === 'demo' || !r.crude) return '';
  if (now - r.crude.ts <= ECON_CRUDE_FRESH_MS) return 'delayed';
  return econCrudeOpen(now) && !econCrudeHoliday(now) ? 'notlive' : 'last';
}
function econCrudeDelaySec(now) { return econCrudeOpen(now) ? ECON_CRUDE_FAST_S : ECON_CRUDE_IDLE_S; }
/* the date cell: the Pacific CLOCK of the newest price when it is from today (Pacific), else the date it is for */
function econCrudeWhen(r) {
  const d = new Date(r.crude.ts);
  return ptDateKey(d) === ptDateKey(new Date()) ? fmtClockBare(d.toISOString()) : econDateLabel(r.asOf, 'daily');
}

/* The rows for what is held. Before the first reply has landed there are none (the rows appear a moment after the yields); after
   it, a row with nothing usable is a NO DATA row with the reason, never an invented number. */
function econCrudeRows(now, range = econRange) {
  if (DESK.mode === 'demo' || !econCrude.landedAt) return [];
  const keep = Math.max(ECON_CRUDE_KEEP_MS, 2 * econCrudeDelaySec(econCrude.landedAt) * 1000);
  return ECON_CRUDE_IDS.map(id => {
    const { symbol, label, dec } = ECON_CRUDE[id], m = econCrude.m[id];
    const base = { id, label, unit: '', pre: '$', decimals: dec, transform: 'level', cadence: 'daily', symbol, changed: false, staleSec: null, source: 'yahoo' };
    if (!m || !Number.isFinite(m.price) || now - m.fetchedAt > keep) {
      return { ...base, status: 'missing', value: null, prev: null, delta: null, asOf: null, prevAsOf: null, points: [], why: (m && m.detail) || 'no answer from the quote feed' };
    }
    let points = [], note = null, histWhy = '';
    /* the history leg follows the same rule as the price: a failed refresh keeps the last good series for `keep` with the failure named,
       then the chart is dropped and only the reason is left — never an ageing chart that looks current */
    const histAge = now - (m.dailyAt || 0), histDropped = !!m.dailyWhy && histAge > keep;
    if (Array.isArray(m.daily) && m.daily.length >= 2 && !histDropped) {
      const sl = econSpanSlice(m.daily, range, 'daily');
      points = econDownsample(sl.slice, ECON_MAX_POINTS);
      note = sl.note;
      /* the feed holds ~3 years: a 5Y chart must say what it covers, not pass for five */
      if (!note && sl.start < econShiftDays(m.daily[0][0], -10)) note = 'since ' + econEndLabel(m.daily[0][0], 'monthly');
    }
    /* the change's own note: why it is a dash, or that it rests on a close read earlier in this session */
    const chgWhy = !m.infoWhy ? '' : m.prevClose == null ? 'no change shown: ' + m.infoWhy
      : 'the last refresh of the previous close failed (' + m.infoWhy + '); the change uses the close read earlier in this session';
    if (m.dailyWhy) histWhy = points.length
      ? 'the last refresh of the 1W–5Y history failed (' + m.dailyWhy + '); the charts show the history read ' + Math.round(histAge / 60000) + ' min ago'
      : 'no 1W–5Y chart: ' + m.dailyWhy;
    const price = Number(m.price.toFixed(dec));
    return {
      ...base, status: 'ok', value: price, prev: m.prevClose == null ? null : Number(m.prevClose.toFixed(dec)),
      delta: m.prevClose == null ? null : Number((price - m.prevClose).toFixed(dec)),
      asOf: ptDateKey(new Date(m.ts)), prevAsOf: null, points,
      ...(note ? { pointsNote: note } : {}),
      crude: { symbol, ts: m.ts, why: m.why ? m.detail : '', histWhy, chgWhy, fetchedAt: m.fetchedAt },
    };
  });
}
/* The base rows with the crude rows slotted in after the last yield (or first, with no yields yet). Demo rows already carry theirs. */
function econWithCrude(base, crude) {
  /* live never draws a generated crude row (real data or nothing): a payload that carries one (only a test's demo-built payload does) loses it */
  const rest = DESK.mode === 'demo' ? base : base.filter(r => !Object.hasOwn(ECON_CRUDE, r.id));
  if (!crude.length) return rest;
  /* nothing from desk-econ and nothing usable from the quote feed: the panel's own empty state ("unavailable — retrying") says it once,
     rather than a lonely NO DATA row under it */
  if (!rest.length && crude.every(r => r.status === 'missing')) return rest;
  let at = 0;
  rest.forEach((r, i) => { if (Object.hasOwn(ECON_LIVE, r.id)) at = i + 1; });
  return rest.slice(0, at).concat(crude, rest.slice(at));
}
/* Redraw ONLY the crude rows in place (a price ticks every minute; a whole-panel rebuild would restart every NEW watch), and only
   when something a viewer could see differs — the 30 s ticker calls this too, since DELAYED → NOT LIVE → LAST depends on the clock. */
function econCrudeRepaint() {
  const list = document.getElementById('econList');
  if (!list || DESK.mode === 'demo') return;
  const rows = econCrudeRows(Date.now());
  if (!rows.length) return;
  /* Does the COMPOSED panel carry the oil rows at all? With nothing from desk-econ and the quote gone, econWithCrude drops the row so the panel's
     own empty state speaks once (Codex, PR #308): a row already in the page must not turn into a lonely NO DATA row, so whenever what should be
     drawn differs from what is, the whole panel is composed again */
  const base = econState.shown && Array.isArray(econState.shown.rows) ? econState.shown.rows : [];
  const wanted = econWithCrude(base, rows).some(r => Object.hasOwn(ECON_CRUDE, r.id));
  const inPage = ECON_CRUDE_IDS.filter(id => list.querySelector('.econ-row[data-id="' + id + '"]')).length;
  if (wanted ? inPage !== ECON_CRUDE_IDS.length : inPage > 0) { renderEcon(econState.shown); return; }
  if (!wanted) return;
  for (const r of rows) {
    const li = list.querySelector('.econ-row[data-id="' + r.id + '"]'), next = econRow(r, true);
    const nc = next.querySelector('.econ-chart'), oc = li.querySelector('.econ-chart');
    if (next.textContent === li.textContent && next.title === li.title && nc && oc && nc.innerHTML === oc.innerHTML) continue;
    const held = econHeldRow() === r.id;
    li.replaceWith(next);
    if (held) econFocusOpen(r.id);
  }
  econBigSync();
}
/* One request set per contract (one contract since Brent was dropped): the intraday bars (the price, its time, the 1D chart), `info` (the previous close) and — every
   ECON_CRUDE_DAILY_MS, or at once when forced — the daily bars (the 1W–5Y charts). NEVER throws. A failed piece keeps the last good
   one and records WHY. `force` bypasses quote-proxy's caches (the masthead's "Refresh now") and claims the slot, as econLiveFetch does. */
async function econCrudeFetch(force) {
  if (DESK.mode === 'demo' || !DESK_DB.url) return;
  const forced = force === true;
  if (!forced && econCrude.forcing) return;
  clearTimeout(econCrude.timer); econCrude.timer = 0; econCrude.dueAt = 0;
  const gen = ++econCrude.gen;
  if (forced) econCrude.forcing = true;
  const t0 = Date.now(), opts = forced ? { force: true } : undefined;
  const fail = (r) => r && r.ok === false ? String(r.error || 'the quote feed refused the request') : 'no answer from the quote feed';
  let results = [];
  try {
    results = await Promise.all(ECON_CRUDE_IDS.map(async id => {
      const sym = ECON_CRUDE[id].symbol, m = econCrude.m[id];
      const needDaily = forced || !m || !m.daily || t0 - (m.dailyAt || 0) >= ECON_CRUDE_DAILY_MS;
      /* `info` is cached by quote-proxy for up to 15 minutes outside the NYSE day, so across a session turnover it can still hold the old
         session's previous close: while the stored baseline is from a session that has ended — or there is none yet and the turnover is
         recent enough to be cached — ask for it fresh (one extra uncached call per contract per poll until a baseline from the current
         session lands) */
      /* with a baseline stored: has its session ended? with none (cold load, or no `info` has ever answered): is a cached read still possibly the old session's? */
      const rolled = !m || m.prevKey == null ? econCrudeNearTurnover(t0) : m.prevKey !== econCrudeSession(t0);
      const call = (kind, o) => deskQuote(sym, kind, false, o).catch(() => null);
      const [intra, info, daily] = await Promise.all([call('intraday', opts), call('info', rolled ? { force: true } : opts), needDaily ? call('daily', opts) : Promise.resolve(undefined)]);
      return { id, intra, info, daily };
    }));
  } catch { results = []; }
  if (gen !== econCrude.gen) return;   /* a newer request owns the state now */
  econCrude.forcing = false;
  const landed = Date.now(), startSession = econCrudeSession(t0);
  econCrude.landedAt = landed;
  let any = false;
  for (const x of results) {
    const m = econCrude.m[x.id] || (econCrude.m[x.id] = {});
    const it = x.intra && x.intra.ok ? econCrudeIntra(x.intra.series, landed) : null;
    if (it) { Object.assign(m, { price: it.price, ts: it.ts, pts: it.pts, week: it.week, fetchedAt: landed, why: '', detail: '' }); any = true; }
    else { m.why = 'intraday'; m.detail = x.intra && x.intra.ok ? 'the quote feed sent no usable prices' : fail(x.intra); }
    /* The previous close belongs to the futures session it was read in: a failed `info` leg keeps it only inside that session. Across a
       turnover it is dropped (the change reads as an em dash) — a price from the new session must never be measured against the old
       session's close, which would show a multi-day move as today's. `prevKey` stays the OLD session while the baseline is missing, so
       the next poll asks fresh again. */
    const pv = econCrudePrev(x.info), endSession = econCrudeSession(landed);
    if (pv != null && startSession === endSession) { m.prevClose = pv; m.prevKey = endSession; m.infoWhy = ''; }
    else if (pv != null) { m.prevClose = null; m.prevKey = startSession; m.infoWhy = 'the reply crossed a session turnover, so it may be the old close; asking again'; }   /* the request straddled a turnover (Codex, PR #308): the `force` decision was made for the session it STARTED in, so the reply may still be the old session's cached close — never stored under the new one; ask again fresh */
    else {
      /* the previous-close leg failed: its reason is kept for the tooltip (a dash or a retained change must say why) */
      m.infoWhy = x.info && x.info.ok ? 'the quote feed sent no previous close' : fail(x.info);
      if (m.prevKey !== endSession) m.prevClose = null;
    }
    if (x.daily !== undefined) {
      const d = x.daily && x.daily.ok ? econCrudeDaily(x.daily.series) : null;
      /* A failed daily leg keeps the last good history but SAYS so (Codex, PR #308): the 1W–5Y charts would otherwise age in silence while the
         intraday price keeps the row `ok`. econCrudeRows names it in the tooltip and, past the keep window, stops drawing the chart. */
      if (d) { m.daily = d; m.dailyAt = landed; m.dailyWhy = ''; }
      else m.dailyWhy = x.daily && x.daily.ok ? 'the quote feed sent no usable daily prices' : fail(x.daily);
    }
  }
  renderAfterFetch(econCrudeRepaint);
  econCrudeArm(any ? econCrudeDelaySec(Date.now()) : ECON_RETRY_S);
}
function econCrudeArm(sec) {
  clearTimeout(econCrude.timer);
  econCrude.timer = 0;
  econCrude.dueAt = Date.now() + sec * 1000;
  if (document.hidden) return;   /* visibilitychange rearms */
  econCrude.timer = setTimeout(() => { econCrude.timer = 0; econCrudeFetch(false); }, sec * 1000);
}
/* The 1D chart column of a crude row: the last 24 hours of bars (live) or the seeded demo bars. Returns the sentence for the tooltip. */
function econCrudeIntradayChart(chart, r, missing) {
  const none = (cap, tip) => { chart.appendChild(el('span', 'econ-noline')); if (cap) chart.appendChild(el('span', 'econ-cap', cap)); return tip; };
  if (missing) return none('', '');
  const demo = DESK.mode === 'demo', pts = demo ? buildDemoCrudeBars(r.id, Date.now()) : ((econCrude.m[r.id] || {}).pts || []);
  if (pts.length < 2) return none('1D no bars', '1-day chart unavailable: the quote feed sent no intraday prices for ' + ECON_CRUDE[r.id].symbol);
  /* a rolling 24 hours ends on the clock time it began, so "09:55 – 09:55" would read as one instant: the caption carries both dates */
  const a = new Date(pts[0][0]), b = new Date(pts[pts.length - 1][0]);
  const cap = fmtShortDate(ptDateKey(a)) + ' ' + fmtClockBare(a.toISOString()) + ' – ' + (ptDateKey(a) === ptDateKey(b) ? '' : fmtShortDate(ptDateKey(b)) + ' ') + fmtClockBare(b.toISOString());
  const desc = econPlot(chart, pts, (r.label || r.id) + ', ' + pts.length + ' prices ' + cap + ' Pacific', r, econXTicksIntraday(pts), cap + ' Pacific');
  chart.dataset.span = cap;
  return (demo ? '1-day chart: generated demo prices' : '1-day chart: the last 24 hours, ' + pts.length + ' ' + ECON_CRUDE[r.id].symbol + ' prices, ' + cap) + ' · ' + desc;
}

/* ── poller: the response's refreshInSec (clamped 30s..3600s) schedules the next fetch. The function
   tightens it inside the 08:25–09:15 and 15:25–18:30 ET release windows and relaxes it at weekends,
   so the panel updates about as soon as a release lands without hammering it the rest of the day.
   Paused while the tab is hidden, resumed (immediately if it came due meanwhile) on return. A failed
   poll retries in 60s under a STALE lamp. `keepClock` (a span change) only ever pulls the next fetch
   EARLIER — changing the span must not push a due poll out. */
function econArm(sec, keepClock) {
  const due = Date.now() + sec * 1000;
  if (keepClock && econState.dueAt > Date.now() && econState.dueAt <= due) return;   /* a due-soon poll stays where it is */
  clearTimeout(econState.timer);
  econState.timer = 0;
  econState.dueAt = due;
  if (document.hidden) return;   /* visibilitychange rearms */
  econState.timer = setTimeout(() => { econState.timer = 0; refreshEcon(false); }, sec * 1000);
}
/* A FORCED refresh ("Refresh now") owns the request slot until it — and the span showing — has
   landed. While it does (`econState.forcing`) econPickSpan only RECORDS a span change, so a
   request of its own can never take the newer generation and throw the forced reply away (or
   show pre-refresh data from another isolate's cache); the timer is out of play too (dueAt 0,
   so a visibility return does not refetch either). After the forced reply, `econFetch` keeps
   asking for the span NOW showing — unforced, the forced sweep has just warmed the server —
   until the one it asked for is the one showing, so "Refresh now" (refreshNowClicked's
   Promise.all) stays pending through repeated span changes (Codex review, PR #294, three rounds). */
async function refreshEcon(force, opts) {
  if (DESK.mode === 'demo' || !DESK_DB.url) return;
  const forced = force === true;
  if (forced) { clearTimeout(econState.timer); econState.timer = 0; econState.dueAt = 0; econState.forcing = true; }
  try {
    let again = await econFetch(forced, forced, !!(opts && opts.span));
    while (again) again = await econFetch(false, true, true);
  } finally {
    if (forced) econState.forcing = false;
  }
}
/* One request for the span showing. `force` asks the function to bypass its caches; `owned` means a
   forced refresh holds the request slot, so a span change meanwhile was only recorded and is asked
   for by the caller (the return value: true = "the span moved, ask again"). */
async function econFetch(force, owned, keepClock) {
  const asked = econRange, gen = ++econState.gen;
  if (keepClock) { econState.pending = true; const l = document.getElementById('econList'); if (l) l.classList.add('is-pending'); }
  let out = null;
  try {
    out = await deskEcon(asked, force);
  } catch { out = null; }   /* a failed poll: handled below, OUTSIDE the try (renderAfterFetch) */
  if (gen !== econState.gen) return false;   /* a newer request owns the state now */
  econState.pending = false;
  /* the span changed while a forced refresh held the slot: not a failed poll, ask again for the one showing */
  if (owned && econRange !== asked) return true;
  /* drop a reply for a span nobody is asking about any more, or one that says it drew another window
     (version skew: an older deploy would answer a range it does not know with 3m) */
  if (out && (econRange !== asked || (out.range && out.range !== asked) || !Array.isArray(out.rows))) out = null;
  if (out) {
    econState.payload = out;
    econState.landedAt = Date.now();
    econState.refreshSec = econClamp(out.refreshInSec);
    econState.failed = false;
    renderAfterFetch(() => renderEcon(out));
    econArm(econState.refreshSec, keepClock);
  } else {
    econState.failed = true;
    /* keep the last good rows (real data or nothing), under an aged lamp — or the honest empty state */
    renderAfterFetch(() => renderEcon(econState.payload));
    econArm(ECON_RETRY_S, keepClock);
  }
  return false;
}
function econVisibility() {
  if (document.hidden) {
    clearTimeout(econState.timer); econState.timer = 0;
    clearTimeout(econLive.timer); econLive.timer = 0;
    clearTimeout(econCrude.timer); econCrude.timer = 0;
    for (const h of econState.newTimers.values()) clearTimeout(h);
    econState.newTimers.clear();
    return;
  }
  if (DESK.mode !== 'demo' && DESK_DB.url && econLive.dueAt) {
    /* a tab that sat hidden must not come back showing a half-hour-old live print as live: drop what has aged out
       BEFORE the refetch (the same rule as the lamp), then ask at once if the next quote came due meanwhile */
    renderAfterFetch(econLiveRepaint);
    const left = econLive.dueAt - Date.now();
    if (left <= 0) econLiveFetch(false);
    else econLiveArm(left / 1000);
  }
  if (DESK.mode !== 'demo' && DESK_DB.url && econCrude.dueAt) {
    /* the same for the oil: a tab that sat hidden must not come back showing an hour-old price as flowing */
    renderAfterFetch(econCrudeRepaint);
    const left = econCrude.dueAt - Date.now();
    if (left <= 0) econCrudeFetch(false);
    else econCrudeArm(left / 1000);
  }
  const bv = econBarsView();
  if (bv && DESK.mode !== 'demo' && DESK_DB.url && Date.now() - bv.store.at > 60000) econBarsFetch();   /* the bars are old */
  if (DESK.mode !== 'demo' && DESK_DB.url && econState.dueAt) {
    relampEcon();   /* BEFORE the refetch: a tab that sat hidden must not come back claiming LIVE */
    const left = econState.dueAt - Date.now();
    if (left <= 0) refreshEcon(false);
    else econArm(left / 1000);
  }
  econArmNew();
}
document.addEventListener('visibilitychange', econVisibility);

/* boot: demo paints the seeded rows once (no network); live paints the loading state and starts polling */
function startEcon() {
  /* demo's acknowledgement state is session-only and starts empty; live reads what this browser has stored */
  econSeen = DESK.mode === 'demo' ? {} : econSeenRead();
  econPending = DESK.mode === 'demo' ? {} : econPendingRead();
  if (DESK.mode === 'demo') { renderEcon(buildDemoEcon(econRange)); return; }
  if (!DESK_DB.url) return;
  renderEcon(null);
  refreshEcon(false);
  econLiveFetch(false);
  econCrudeFetch(false);
}
