#!/usr/bin/env node
/* The options lean's RECORD (rules v22, owner ruling M of 2026-12-09, "Shadow first, then count"): how the three shadow rows —
   Flow, Unusual, Skew — would have done, measured on saved feed bodies, so the owner can rule the lean on (or not) with
   numbers in hand. Nothing here is a second copy of a rule: the rows and the lean are `layersOptionsReadAt`,
   `layersOptionsRows` and `layersOptionsLean` loaded out of scripts/layers.js, the very functions the stock card shows.

     node tools/options-lean-measure.mjs --layers=layers-body.gz --options=options-body.gz [--options=older-body.gz ...] [--json]

   `--layers` is a saved `desk-layers` body (gzip or JSON: the prices and the session calendar), `--options` one or more
   saved `desk-options` bodies (gzip or JSON: each stock's 60-session ring; several bodies saved on different days are
   merged, the newest entry for a session winning, so a record longer than one ring is a matter of saving a body now and
   then). For every session the rings cover, every stock's reading is rebuilt from its ring alone (today against the ten
   sessions before it), the day's median skew is taken across the stocks read that session, the rows and the lean at each
   horizon follow, and the stock's excess return over SPY (adjusted closes, `desk-layers`' own) is read 5, 21, 63 and 126
   sessions later. A case is a (stock, session) with a non-zero lean; a HIT is an up-lean that beat SPY or a down-lean that
   lagged it; the floors are the tiers' own (`LAYERS_RULES.horizons.measure`: at least 500 cases and 52% before a record
   reads as an edge). Every row is measured on its own as well (its BUY and SELL cases), and the "strong" leans
   (|lean| at or over 0.5) apart.

   A ring entry written before `desk-options` v2 (four fields: no skew, no unusual sums) is counted under `ringOld`: on such a
   session only Flow can be read, and the lean is Flow's share alone — the output says how many of the cases that is.

   A ring is capped (`RING`, desk-options' HIST_KEEP): once full, its first entries have LOST the sessions before them that
   the live reader used, so rebuilding them would read a put/call with no average (the level alone) where the card read it
   against ten sessions — a lean that never showed; and two saved rings with a gap between them would hand the reader the
   older ring's entries as the window of the first sessions after the gap. A session is therefore counted only where some
   SAVED ring holds it with its window intact (`ringOk`: every session of a ring short of the cap, and of a full ring those
   with ten entries before them in that ring) and skipped otherwise (`truncated`, said in the output; Codex P2 ×2, PR #395),
   though its skew that day still enters the day's median, as it did live. A stock the scorer left out on a session (`layersEligibleAt`:
   under 120 priced sessions yet, no price that day) had no reading on the card and is left out here too (`unscored`). Saving a
   body within the first 60 sessions of the feed, and then one every few weeks, keeps every session countable.

   Output: the record as text (one table per horizon) or, with --json, the whole object. Exit 0; 1 on bad arguments or a
   body that will not decode. No network, no key, nothing written. */
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/* ── the dashboard's own rules ─────────────────────────────────────────────── */
export function loadRules() {
  const stub = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
  const ctx = { console, Intl, Date, Math, JSON, window: {}, document: {}, location: { search: '' }, navigator: {}, localStorage: stub, sessionStorage: stub };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'scripts/config.js'), 'utf8'), ctx, { filename: 'config.js' });
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'scripts/data.js'), 'utf8'), ctx, { filename: 'data.js' });
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'scripts/layers.js'), 'utf8') +
    '\n;globalThis.__rules = { LAYERS_RULES, LAYERS_SECTORS, LY_OPT_WINDOW, lyPcX, layersEligibleAt, layersDecode, layersOptionsDecode, layersOptionsReadAt, layersOptionsRows, layersOptionsLean, lyMedian, lyPct, layersScore, buildDemoLayersInput, buildDemoOptions };',
    ctx, { filename: 'layers.js' });
  return ctx.__rules;
}

/* A saved body: gzip bytes or JSON text, either way the payload the page would have inflated. */
export function readBody(file) {
  const raw = fs.readFileSync(file);
  const text = raw.length > 2 && raw[0] === 0x1f && raw[1] === 0x8b ? gunzipSync(raw).toString('utf8') : raw.toString('utf8');
  return JSON.parse(text);
}

/* The ring's cap: desk-options keeps this many sessions a stock (its HIST_KEEP; the unit test holds the two equal). A
   ring with this many entries may have lost the sessions before its first one — and so may one with ONE FEWER: v1 trims
   a MISSED stock's full ring to HIST_KEEP − 1 and appends nothing (v2 keeps it whole), so a 59-entry ring can be a full
   ring that lost its head. A ring under 59 entries has never lost one: the only trim is to 59 (Codex P2, PR #395). */
export const RING = 60;

/* The sessions of ONE saved ring whose window the live reader had: every session of a ring short of RING − 1 (the feed
   held nothing before its first entry — a new stock's ring, or the feed's own start), and of a ring at or over that only
   those with `LY_OPT_WINDOW` entries before them in THAT ring (its first entries may have lost the sessions they were
   read against). A session is countable only through a saved ring that holds it this way: merged rings may put older
   entries before a gap, and the reader would take them for the window (Codex P2 ×3, PR #395). */
export function ringOk(hist, W) {
  const ds = (hist || []).filter(h => h && h.d).map(h => h.d).sort();
  return new Set(ds.length < RING - 1 ? ds : ds.slice(W));
}

/* Several options bodies into one: each stock's ring is the union of its rings, the newest body's entry winning a
   session; a stock MISSED on one body keeps the other bodies' rings; `ok` is the set of sessions some saved ring holds with
   its window intact (ringOk). Takes decoded bodies (layersOptionsDecode's shape). */
export function mergeOptions(bodies, W = 10) {
  const sorted = bodies.filter(Boolean).slice().sort((a, b) => String(a.asOf).localeCompare(String(b.asOf)));
  if (!sorted.length) return null;
  const stocks = new Map();
  for (const b of sorted) for (const [sym, row] of b.stocks) {
    const cur = stocks.get(sym) || { sym, hist: new Map(), ok: new Set() };
    for (const h of (row.hist || []).filter(h => h && h.d)) cur.hist.set(h.d, h);
    for (const d of ringOk(row.hist, W)) cur.ok.add(d);
    stocks.set(sym, cur);
  }
  const out = new Map();
  for (const [sym, s] of stocks) out.set(sym, { sym, hist: [...s.hist.values()].sort((a, b) => a.d.localeCompare(b.d)), ok: s.ok });
  return { asOf: sorted[sorted.length - 1].asOf, stocks: out, bodies: sorted.map(b => b.asOf) };
}

const cell = () => ({ n: 0, hits: 0, sum: 0 });
const take = (c, ex, up) => { c.n++; c.sum += ex; if (up ? ex > 0 : ex < 0) c.hits++; };

/* The record. `input` is the layers payload decoded (prices: stocks[].bars with t / c / a, market.spy), `opt` the
   options body decoded (or merged), `rules` the loaded rules. Pure. */
export function measureOptionsLean(input, opt, rules, opts = {}) {
  const R = rules.LAYERS_RULES, H = R.horizons, strong = opts.strong == null ? 0.5 : opts.strong;
  const spy = (input.market || {}).spy, dates = spy && Array.isArray(spy.t) ? spy.t : [];
  if (!dates.length) throw new Error('the layers body has no SPY calendar');
  const idx = new Map(dates.map((d, i) => [d, i]));
  const by = new Map();
  const priceAt = (sym, s, d) => {
    let m = by.get(sym);
    if (!m) { m = new Map(); const a = (s && (s.a || s.c)) || []; ((s && s.t) || []).forEach((t, i) => m.set(t, Number(a[i]))); by.set(sym, m); }
    const v = m.get(d);
    return v == null ? NaN : v;
  };
  const src = new Map((input.stocks || []).map(s => [s.sym, s.bars])), stock = new Map((input.stocks || []).map(s => [s.sym, s]));
  const per = {};
  for (const h of H.order) {
    per[h] = { up: cell(), down: cell(), strongUp: cell(), strongDown: cell(), flat: cell(), rows: {} };
    for (const k of Object.keys(H.options.max)) per[h].rows[k] = { buy: cell(), sell: cell() };
  }
  // the sessions the rings cover, oldest first
  const sessions = new Set();
  for (const row of opt.stocks.values()) for (const h of row.hist || []) if (h && h.d && idx.has(h.d) && (!opt.asOf || h.d <= opt.asOf)) sessions.add(h.d);
  const days = [...sessions].sort();
  const W = rules.LY_OPT_WINDOW, okAt = new Map();   // the sessions each stock can be read on with its window intact (an unmerged body: its one ring)
  for (const [sym, row] of opt.stocks) okAt.set(sym, row.ok instanceof Set ? row.ok : ringOk(row.hist, W));
  let cases = 0, ringOld = 0, truncated = 0, unscored = 0, stocksRead = 0, first = null, last = null;
  for (const d of days) {
    const i = idx.get(d), reads = [];
    for (const [sym, row] of opt.stocks) {
      if (!src.has(sym)) continue;                         // SPY and QQQ ride along in the feed; only scored stocks are measured
      // the scorer's own gate for THAT session (too little history yet, no price that day): a stock the card did not score
      // that day had no reading on it and was not in the day's median (Codex P2, PR #395)
      if (rules.layersEligibleAt(stock.get(sym), d, R)) { if (row.hist.some(h => h && h.d === d)) unscored++; continue; }
      const x = rules.layersOptionsReadAt(row.hist, d);
      if (x) reads.push([sym, x]);
    }
    if (!reads.length) continue;
    // the day's median skew is over EVERY stock read that session, as the live layersOptionsApply took it — a stock at the
    // head of a truncated ring has its skew that day even though its Flow window is gone (Codex P2, PR #395)
    const med = rules.lyMedian(reads.map(([, x]) => x.skew));
    const kept = reads.filter(([sym]) => { if (!okAt.get(sym).has(d)) { truncated++; return false; } return true; });   // the head of a truncated ring, or the first sessions after a gap between saved rings: a window the live reader had and this one has not
    if (!kept.length) continue;
    let any = false;
    for (const [sym, x] of kept) {
      const rows = rules.layersOptionsRows(x, med, R);
      for (const h of H.order) {
        const j = i + H.sessions[h];
        if (j >= dates.length) continue;
        const d1 = dates[j], spyRet = rules.lyPct(priceAt('SPY', spy, d1), priceAt('SPY', spy, d));
        const ex = rules.lyPct(priceAt(sym, src.get(sym), d1), priceAt(sym, src.get(sym), d)) - spyRet;
        if (!Number.isFinite(ex)) continue;
        any = true;
        const lean = rules.layersOptionsLean(rows, h, R), P = per[h];
        if (lean > 0) { take(P.up, ex, true); if (lean >= strong) take(P.strongUp, ex, true); }
        else if (lean < 0) { take(P.down, ex, false); if (-lean >= strong) take(P.strongDown, ex, false); }
        else take(P.flat, ex, true);
        if (lean !== 0) { cases++; if (x.ringOld) ringOld++; }
        for (const r of rows) { if (r.b > r.s) take(P.rows[r.k].buy, ex, true); else if (r.s > r.b) take(P.rows[r.k].sell, ex, false); }
      }
    }
    if (any) { stocksRead = Math.max(stocksRead, kept.length); if (!first) first = d; last = d; }
  }
  return { asOf: opt.asOf, version: R.version, bodies: opt.bodies || [opt.asOf], from: first, to: last, sessions: days.length, stocksRead, cases, ringOld, truncated, unscored, floors: { minCases: H.measure.minCases, minBeat: H.measure.minBeat }, per };
}

/* A cell in words, under the tiers' own floors. */
export function leanWord(c, rules) {
  const m = rules.LAYERS_RULES.horizons.measure;
  if (!c || !c.n) return 'no cases';
  const rate = c.hits / c.n * 100, avg = c.sum / c.n, s = `${c.n.toLocaleString('en-US')} cases, ${rate.toFixed(1)}% hit, ${avg >= 0 ? '+' : ''}${avg.toFixed(2)} pts avg excess`;
  if (c.n < m.minCases) return s + ' (under the ' + m.minCases + '-case floor)';
  return s + (rate >= m.minBeat ? ' — an edge' : ' — no measured edge');
}

export function report(rec, rules) {
  const H = rules.LAYERS_RULES.horizons, names = { w1: '1 week', m1: '1 month', m3: '3 months', m6: '6 months' };
  const out = [`Options lean record (rules ${rec.version}): sessions ${rec.from || '—'} to ${rec.to || '—'} (${rec.sessions} with ring entries, up to ${rec.stocksRead} stocks read), bodies ${rec.bodies.join(', ')}; ${rec.cases.toLocaleString('en-US')} cases with a lean, ${rec.ringOld} of them on a pre-v2 ring entry (Flow alone); ${rec.truncated.toLocaleString('en-US')} stock-session${rec.truncated === 1 ? '' : 's'} at the head of a truncated ring not counted, ${rec.unscored.toLocaleString('en-US')} where the stock was not scored that day (too little history, no price).`];
  for (const h of H.order) {
    const P = rec.per[h];
    out.push('', `${names[h] || h} (${H.sessions[h]} sessions; split flow ${H.options.split[h].flow} / unusual ${H.options.split[h].unusual} / skew ${H.options.split[h].skew}):`);
    out.push(`  lean up:     ${leanWord(P.up, rules)}`, `  lean down:   ${leanWord(P.down, rules)}`, `  strong up:   ${leanWord(P.strongUp, rules)}`, `  strong down: ${leanWord(P.strongDown, rules)}`, `  no lean:     ${leanWord(P.flat, rules)} (excess over SPY, up counted as the hit)`);
    for (const [k, r] of Object.entries(P.rows)) out.push(`  ${k.padEnd(8)} BUY: ${leanWord(r.buy, rules)}`, `  ${' '.repeat(8)} SELL: ${leanWord(r.sell, rules)}`);
  }
  return out.join('\n');
}

export function parseArgs(argv) {
  const o = { options: [], layers: null, json: false };
  for (const a of argv) {
    if (a.startsWith('--options=')) o.options.push(a.slice(10));
    else if (a.startsWith('--layers=')) o.layers = a.slice(9);
    else if (a === '--json') o.json = true;
    else throw new Error('unknown argument ' + a);
  }
  if (!o.layers || !o.options.length) throw new Error('need --layers=FILE and at least one --options=FILE');
  return o;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = parseArgs(process.argv.slice(2)), rules = loadRules();
    const input = rules.layersDecode(readBody(args.layers));
    const opt = mergeOptions(args.options.map(f => rules.layersOptionsDecode(readBody(f))));
    const rec = measureOptionsLean(input, opt, rules);
    process.stdout.write((args.json ? JSON.stringify(rec, null, 2) : report(rec, rules)) + '\n');
  } catch (e) {
    process.stderr.write(String(e && e.message || e) + '\n');
    process.exit(1);
  }
}
