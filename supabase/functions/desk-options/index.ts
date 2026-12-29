// ── desk-options — the Strategies Chart's options-market readings (redesign step 2b) ──
// specs/layers-heat-map/LAYERS_HEAT_MAP.md, section 3 (the options row), section 4 (the
// options layer, RESERVED until its rule is ruled) and ruling L (owner 2026-12-09, "Yes to
// all": the options-market layer in principle, through a new daily feed on the allowed Yahoo
// host; its deploy, like every deploy, gets its own OK — ruling H).
//
// It GATHERS and SERVES readings. It scores nothing: how a reading becomes points is a
// scoring rule (INVEST's file, the owner's ruling), and until that is ruled the page prints
// the readings in a stock's write-up and the options layer's weight stays spread over the
// other three (lyHzWeights).
//
// What it gathers, once a day after the close (16:15 ET; "today" is the last completed
// session), for every single stock the Strategies Chart scores — read off desk-layers' OWN
// rows (`layers:y:<SYM>` whose quote is an EQUITY in USD), so the two feeds can never cover
// different stocks — plus SPY and QQQ for the market gauges:
//   - up to THREE expiries a stock from Yahoo's option chains (query1, with the crumb the
//     profile call already uses): the nearest (it comes with the list of expiries), the
//     one nearest 14 calendar days out and the one nearest 30 days out (≥ 21), and from
//     them: call and put volume and open interest (cv, pv, co, po), the premium traded a
//     side (cp, pp: volume × last × 100), the ATM implied volatility on the ~14-day expiry
//     (iv: the call and the put nearest the money, averaged) and on the ~30-day one (ivM),
//     the skew (the ~5%-out put's IV minus the ~5%-out call's, in points), the expected
//     move (the ATM straddle's mid as a percent of spot, to the ~14-day expiry) and the
//     UNUSUAL strikes (volume ≥ 500, ≥ 3× open interest, premium ≥ $250k, not deep in the
//     money — XOM's stock-replacement rows measured 2026-12-08 — with whether the last
//     trade printed at or above the mid, the only buyer-side clue a free chain gives);
//   - a 60-session ring per stock of [session, put/call, ATM IV, volume, skew, unusual call
//     premium, unusual put premium, calls at or above the mid, puts at or above the mid] (the
//     last five since v2, 2026-12-09, for the options lean's 30-session record; an older ring's
//     rows have four), so the page reads today against the stock's OWN past (its 10-day
//     average, its IV percentile) and the record's tool rebuilds every past session's rows;
//   - the volatility indexes ^VIX9D, ^VVIX and ^SKEW, three months of daily closes;
//   - since v3 (owner ruling P, 2026-12-24, the options strategy; rules file sections 4 and 7): ONE more chain a
//     stock, the expiry the options plan reads — the latest one 60 to 90 calendar days out, else the first one
//     after that up to 135 days — kept APART from the readings above (its contracts are in no volume, premium
//     or unusual figure, so every ring stays comparable with its past): the calls from 16% under the spot to 3%
//     over it, each [strike, bid, ask, last, open interest] (`plan`), and the NEXT earnings date the chain's own
//     quote names (`er`: [first day, last day, estimate?], null when Yahoo names none still ahead).
//     Rows and bodies carry a generation (`GEN`): an older generation's are gathered again for their session, once.
//
// How (the desk-layers pattern, same table, same time-boxed sweep): every request ADVANCES
// a sweep by a small, AWAITED step and persists what it fetched to desk_feed_cache
// (desk_006, RLS deny-all, service key only), one row per stock (`options:y:<SYM>`);
// progress is read from the rows' `at` (fetched after the target session settled), so
// concurrent requests converge. Once every stock is in, ONE request assembles the body,
// gzips it and stores it as `options:body`; every request serves the newest body it has.
// A chain read after the NEXT session has opened carries that day's partial volume under
// yesterday's label, so a row whose quote is not dated the target session is stored as
// MISSED (no reading for that session, said so), never as a reading. No migration.
//
// Behind the desk PIN since 2026-12-29 (POST only): its stocks include the watchlists' own, which are PIN-only.
// The data is public market data. The caller sends nothing else, and nothing that reaches an upstream
// URL; the stocks come from desk-layers' rows (themselves regex-validated), ~3 Yahoo
// requests a stock a day.

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
  'Access-Control-Expose-Headers': 'x-options-asof, x-options-target, x-options-done, x-options-total, x-options-failed',
};
const reply = (status: number, body: unknown, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'content-type': 'application/json', 'cache-control': 'no-store', ...extra } });

/* For OUTBOUND Yahoo calls only (never on this project's own REST calls: the gateway refuses
   the secret key from anything that looks like a browser — CLAUDE.md, 2026-07-29). The
   desk's own honest name, as desk-layers sends on these same hosts. */
const UA = { 'user-agent': 'Mozilla/5.0 (desk options; +https://akyachtsman.github.io/claude.trading/)' };

const FETCH_TIMEOUT_MS = 6000;
const CRUMB_TIMEOUT_MS = 4000;
const STORE_TIMEOUT_MS = 8000;
const STEP_BUDGET_MS = 3500;     // ~6 lanes × ~4 chains × ~0.2 s ≈ 25–30 stocks a step (four chains a stock since v3)
const LANES = 6;
const LATE_RETRY_MS = 2 * 3600_000;
const CRUMB_KEEP_MS = 20 * 60_000;
const SETTLE_MIN = 16 * 60 + 15;
const HIST_KEEP = 60;            // sessions of [date, put/call, ATM IV, volume, skew, uc, up, uca, upa] a stock keeps (v2; four fields before)
export type HistRow = [string, number | null, number | null, number, number | null, number, number, number, number];
/* The day's unusual strikes summed a side, for the ring: call and put premium, and how many of each printed at or above the mid. */
export function unusualSums(un: Unusual[]): { uc: number; up: number; uca: number; upa: number } {
  const o = { uc: 0, up: 0, uca: 0, upa: 0 };
  for (const u of un) { if (u.t === 'C') { o.uc += u.pm; if (u.ask === true) o.uca++; } else { o.up += u.pm; if (u.ask === true) o.upa++; } }
  return o;
}
const INDEX_KEEP = 63;           // ~3 months of daily closes an index keeps
export const EXPIRY = { near: 14, month: 30, monthMin: 21, max: 45 };   // calendar days from the session
/* The options plan's chain (ruling P): the LATEST expiry `min`..`max` days out (a later expiry loses less to a fall),
   else the first one after `max` up to `late`; the calls kept are those from `lo` to `hi` × the spot, at most `keep`
   of them (a fund's dollar-wide strikes are thinned evenly). */
export const PLAN = { min: 60, max: 90, late: 135, lo: 0.84, hi: 1.03, keep: 30 };
export const UNUSUAL = { minVol: 500, volToOi: 3, minPremium: 250_000, itm: 0.05, otm: 0.25, keep: 8 };

const LAYERS_PREFIX = 'layers:y:';
const ROW_PREFIX = 'options:y:';
const IDX_KEY = 'options:idx';
const BODY_KEY = 'options:body';
/* The generation of what a row and a body hold. A row or a body written by an older generation is gathered again for
   its session, once, so that a deploy in the middle of a session's sweep (or after it) never serves a body whose
   stocks lack what the new generation gathers — v3: the plan chain and the earnings date — as if they had none.
   Raise it whenever every row of a body must carry something new. */
export const GEN = 3;
export const EXTRA_SYMS = ['SPY', 'QQQ'];
export const INDEXES = ['^VIX9D', '^VVIX', '^SKEW'];
export const SYM_RE = /^[A-Z0-9.^=-]{1,10}$/;
const ISO_RE = /^\d{4}-\d{2}-\d{2}$/;
export const yahooTicker = (sym: string) => sym.trim().toUpperCase().replace(/\.([A-Z])$/, '-$1');

// ── the trading calendar (New York) — the same as desk-layers' ───────────────
const NY_DATE = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' });
const ET_CLOCK = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/New_York', weekday: 'short', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
// HOLIDAY LIST — the same as every other function's; extend it with NYSE_HOLIDAYS in data.js before 2028.
export const NYSE_HOLIDAYS = new Set([
  '2026-01-01', '2026-01-19', '2026-02-16', '2026-04-03', '2026-05-25',
  '2026-06-19', '2026-07-03', '2026-09-07', '2026-11-26', '2026-12-25',
  '2027-01-01', '2027-01-18', '2027-02-15', '2027-03-26', '2027-05-31',
  '2027-06-18', '2027-07-05', '2027-09-06', '2027-11-25', '2027-12-24',
]);
function shiftDays(iso: string, k: number): string {
  const t = Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10))) + k * 86_400_000;
  return new Date(t).toISOString().slice(0, 10);
}
export function isTradingDay(iso: string): boolean {
  const dow = new Date(iso + 'T12:00:00Z').getUTCDay();
  return dow !== 0 && dow !== 6 && !NYSE_HOLIDAYS.has(iso);
}
export function nyWallMs(iso: string, hh: number, mm: number): number {
  const want = Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)), hh, mm);
  let t = want + 5 * 3600_000;
  for (let i = 0; i < 2; i++) {
    const p = ET_CLOCK.formatToParts(new Date(t));
    const g = (k: string) => Number(p.find((x) => x.type === k)?.value);
    const seen = Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute'));
    t += want - seen;
  }
  return t;
}
export function targetSession(now: Date): string {
  let d = NY_DATE.format(now);
  const p = ET_CLOCK.formatToParts(now);
  const min = Number(p.find((x) => x.type === 'hour')?.value) * 60 + Number(p.find((x) => x.type === 'minute')?.value);
  if (!(isTradingDay(d) && min >= SETTLE_MIN)) d = shiftDays(d, -1);
  while (!isTradingDay(d)) d = shiftDays(d, -1);
  return d;
}
export const settleMs = (iso: string) => nyWallMs(iso, 16, 15);
/* Calendar days from session `iso` to the ISO date `exp`. */
export const daysBetween = (iso: string, exp: string) => Math.round((Date.UTC(Number(exp.slice(0, 4)), Number(exp.slice(5, 7)) - 1, Number(exp.slice(8, 10)))
  - Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)))) / 86_400_000);
/* Yahoo's expiration epoch is midnight UTC of the expiry date. */
export const expiryDate = (epochSec: number) => new Date(epochSec * 1000).toISOString().slice(0, 10);

// ── parsing a chain ──────────────────────────────────────────────────────────
export type Contract = { k: number; last: number; bid: number; ask: number; v: number; oi: number; iv: number; itm: boolean };
export type Chain = { exp: string; days: number; calls: Contract[]; puts: Contract[] };
export type Earn = [string, string, boolean];   // the next report: first day, last day (the same when one is named), an estimate?
export type Parsed = { spot: number; at: string; expiries: number[]; chain: Chain | null; er: Earn | null };
export type PlanRow = [number, number, number, number, number];   // strike, bid, ask, last, open interest
export type Plan = { e: string; d: number; c: PlanRow[] };
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : NaN);
const nz = (v: unknown): number => { const n = num(v); return Number.isFinite(n) && n >= 0 ? n : 0; };
function contract(c: unknown): Contract | null {
  if (!c || typeof c !== 'object') return null;
  // deno-lint-ignore no-explicit-any
  const o = c as any;
  const k = num(o.strike);
  if (!(k > 0)) return null;
  const iv = num(o.impliedVolatility);
  return { k, last: nz(o.lastPrice), bid: nz(o.bid), ask: nz(o.ask), v: Math.floor(nz(o.volume)), oi: Math.floor(nz(o.openInterest)),
    iv: iv >= 0.01 && iv < 10 ? iv : NaN, itm: o.inTheMoney === true };   /* under 1% or over 1000% is not a quote */
}
/* Yahoo's `v7/finance/options` body → the spot, the quote's New York date, every expiry it
   lists and the one chain it carries. null when the body is not a chain; a listed stock
   with no options answers an empty `expiries`. */
export function parseChain(json: unknown, target: string): Parsed | null {
  // deno-lint-ignore no-explicit-any
  const o = (json as any)?.optionChain?.result?.[0];
  if (!o || typeof o !== 'object') return null;
  const q = o.quote || {};
  const spot = num(q.regularMarketPrice), tsec = num(q.regularMarketTime);
  const at = Number.isFinite(tsec) && tsec > 0 ? NY_DATE.format(new Date(tsec * 1000)) : '';
  const expiries = (Array.isArray(o.expirationDates) ? o.expirationDates : []).map(num).filter((e: number) => Number.isFinite(e) && e > 0);
  const first = Array.isArray(o.options) ? o.options[0] : null;
  let chain: Chain | null = null;
  if (first && typeof first === 'object') {
    const e = num(first.expirationDate);
    if (Number.isFinite(e) && e > 0) {
      const exp = expiryDate(e);
      chain = { exp, days: daysBetween(target, exp),
        calls: (Array.isArray(first.calls) ? first.calls : []).map(contract).filter((x: Contract | null): x is Contract => !!x),
        puts: (Array.isArray(first.puts) ? first.puts : []).map(contract).filter((x: Contract | null): x is Contract => !!x) };
    }
  }
  return { spot: spot > 0 ? spot : NaN, at, expiries, chain, er: earnFrom(q, target) };
}
/* The next earnings report the chain's quote names, as New York dates: `earningsTimestampStart`..`End` (Yahoo gives a
   window while the date is an estimate, one moment once the company has set it; measured 2026-12-24) or, without them,
   `earningsTimestamp`. null when none is named or the last day is before `target`: a report already made says nothing
   about the next one. A fund's quote carries none. */
// deno-lint-ignore no-explicit-any
export function earnFrom(q: any, target: string): Earn | null {
  if (!q || typeof q !== 'object') return null;
  const one = num(q.earningsTimestamp), s0 = num(q.earningsTimestampStart), e0 = num(q.earningsTimestampEnd);
  const a = s0 > 0 ? s0 : one, b = e0 > 0 ? e0 : a;
  if (!(a > 0) || !(b > 0)) return null;
  const d0 = NY_DATE.format(new Date(Math.min(a, b) * 1000)), d1 = NY_DATE.format(new Date(Math.max(a, b) * 1000));
  if (d1 < target) return null;
  return [d0, d1, q.isEarningsDateEstimate === true];
}
/* Which expiries to fetch BESIDES the first: the one nearest EXPIRY.near days out and the
   one nearest EXPIRY.month (at least monthMin), both within EXPIRY.max; never the first again. */
export function pickExpiries(expiries: number[], first: number | null, target: string): number[] {
  const cands = expiries.map((e) => ({ e, d: daysBetween(target, expiryDate(e)) })).filter((x) => x.d >= 1 && x.d <= EXPIRY.max);
  const nearest = (want: number, min = 1) => {
    let best: { e: number; d: number } | null = null;
    for (const x of cands) if (x.d >= min && (!best || Math.abs(x.d - want) < Math.abs(best.d - want))) best = x;
    return best ? best.e : null;
  };
  const out: number[] = [];
  for (const e of [nearest(EXPIRY.near), nearest(EXPIRY.month, EXPIRY.monthMin)]) if (e !== null && e !== first && !out.includes(e)) out.push(e);
  return out;
}
/* The plan's expiry (ruling P): the latest listed PLAN.min..PLAN.max days out, else the first one after, up to
   PLAN.late; null when the stock lists neither. */
export function pickPlanExpiry(expiries: number[], target: string): number | null {
  const cands = expiries.map((e) => ({ e, d: daysBetween(target, expiryDate(e)) })).sort((x, y) => x.d - y.d);
  const inWin = cands.filter((x) => x.d >= PLAN.min && x.d <= PLAN.max);
  if (inWin.length) return inWin[inWin.length - 1].e;
  const after = cands.find((x) => x.d > PLAN.max && x.d <= PLAN.late);
  return after ? after.e : null;
}
/* The plan chain's calls the page prices a contract from: strikes PLAN.lo..PLAN.hi × the spot that carry any price,
   lowest first, thinned evenly to PLAN.keep. null when the chain has none or the spot is unknown. Pure. */
export function planFrom(ch: Chain | null, spot: number): Plan | null {
  if (!ch || !(spot > 0)) return null;
  const all = ch.calls.filter((c) => c.k >= spot * PLAN.lo && c.k <= spot * PLAN.hi && (c.bid > 0 || c.ask > 0 || c.last > 0)).sort((x, y) => x.k - y.k);
  if (!all.length) return null;
  const step = Math.ceil(all.length / PLAN.keep);
  const kept = step > 1 ? all.filter((_, i) => i % step === 0) : all;
  return { e: ch.exp, d: ch.days, c: kept.map((c): PlanRow => [c.k, c.bid, c.ask, c.last, c.oi]) };
}

// ── the readings ─────────────────────────────────────────────────────────────
export type Unusual = { t: 'C' | 'P'; k: number; e: string; d: number; v: number; oi: number; pm: number; ask: boolean | null };
export type Read = { cv: number; pv: number; co: number; po: number; cp: number; pp: number; iv: number | null; ivM: number | null; skew: number | null;
  move: number | null; moveExp: string | null; moveDays: number | null; n: number; exps: string[]; un: Unusual[] };
const mid = (c: Contract) => (c.bid > 0 && c.ask > 0 ? (c.bid + c.ask) / 2 : c.last);
const r2 = (x: number) => Math.round(x * 100) / 100;
const r4 = (x: number) => Math.round(x * 10_000) / 10_000;
function nearestStrike(list: Contract[], want: number, side: 'le' | 'ge' | 'any'): Contract | null {
  let best: Contract | null = null;
  for (const c of list) {
    if (side === 'le' && c.k > want) continue;
    if (side === 'ge' && c.k < want) continue;
    if (!best || Math.abs(c.k - want) < Math.abs(best.k - want)) best = c;
  }
  return best;
}
/* The call and the put at the SAME strike nearest the spot, or null when the expiry has no strike with both legs.
   Picking each leg on its own could pair a 95 call with a 100 put and call their cost the ATM straddle. */
export function atmPair(ch: Chain, spot: number): { c: Contract; p: Contract } | null {
  const puts = new Map<number, Contract>();
  for (const p of ch.puts) puts.set(p.k, p);
  let best: { c: Contract; p: Contract } | null = null;
  for (const c of ch.calls) {
    const p = puts.get(c.k);
    if (p && (!best || Math.abs(c.k - spot) < Math.abs(best.c.k - spot))) best = { c, p };
  }
  return best;
}
const meanIv = (a: Contract | null, b: Contract | null) => {
  const xs = [a, b].map((c) => (c ? c.iv : NaN)).filter((v) => Number.isFinite(v));
  return xs.length ? xs.reduce((s, v) => s + v, 0) / xs.length : null;
};
/* Everything the page prints, from the fetched chains and the spot. Pure. */
export function readings(chains: Chain[], spot: number): Read {
  const out: Read = { cv: 0, pv: 0, co: 0, po: 0, cp: 0, pp: 0, iv: null, ivM: null, skew: null, move: null, moveExp: null, moveDays: null, n: 0, exps: [], un: [] };
  const un: Unusual[] = [];
  for (const ch of chains) {
    out.exps.push(ch.exp);
    for (const [t, list] of [['C', ch.calls], ['P', ch.puts]] as ['C' | 'P', Contract[]][]) {
      for (const c of list) {
        out.n++;
        const pm = c.v * c.last * 100;
        if (t === 'C') { out.cv += c.v; out.co += c.oi; out.cp += pm; } else { out.pv += c.v; out.po += c.oi; out.pp += pm; }
        if (!(spot > 0) || c.v < UNUSUAL.minVol || c.v < UNUSUAL.volToOi * Math.max(c.oi, 1) || pm < UNUSUAL.minPremium) continue;
        const deepItm = t === 'C' ? c.k < spot * (1 - UNUSUAL.itm) : c.k > spot * (1 + UNUSUAL.itm);
        const farOtm = t === 'C' ? c.k > spot * (1 + UNUSUAL.otm) : c.k < spot * (1 - UNUSUAL.otm);
        if (deepItm || farOtm) continue;
        un.push({ t, k: c.k, e: ch.exp, d: ch.days, v: c.v, oi: c.oi, pm: Math.round(pm), ask: c.bid > 0 && c.ask > 0 ? c.last >= (c.bid + c.ask) / 2 : null });
      }
    }
  }
  out.cp = Math.round(out.cp); out.pp = Math.round(out.pp);
  out.un = un.sort((a, b) => b.pm - a.pm).slice(0, UNUSUAL.keep);
  if (!(spot > 0) || !chains.length) return out;
  const byWant = (want: number, min = 1) => {
    let best: Chain | null = null;
    for (const ch of chains) if (ch.days >= min && (!best || Math.abs(ch.days - want) < Math.abs(best.days - want))) best = ch;
    return best;
  };
  const near = byWant(EXPIRY.near) || chains[0], month = byWant(EXPIRY.month, EXPIRY.monthMin);
  const atm = atmPair(near, spot);
  const iv = atm ? meanIv(atm.c, atm.p) : meanIv(nearestStrike(near.calls, spot, 'any'), nearestStrike(near.puts, spot, 'any'));
  out.iv = iv === null ? null : r4(iv);
  if (atm && near.days >= 1) {   // a straddle is one strike: no matching pair, no reading (Codex P2, PR #391)
    const straddle = mid(atm.c) + mid(atm.p);
    if (straddle > 0) { out.move = r2(straddle / spot * 100); out.moveExp = near.exp; out.moveDays = near.days; }
  }
  if (month && month !== near) {
    const pair = atmPair(month, spot);
    const m = pair ? meanIv(pair.c, pair.p) : meanIv(nearestStrike(month.calls, spot, 'any'), nearestStrike(month.puts, spot, 'any'));
    out.ivM = m === null ? null : r4(m);
  }
  const p95 = nearestStrike(near.puts, spot * 0.95, 'le'), c105 = nearestStrike(near.calls, spot * 1.05, 'ge');
  if (p95 && c105 && Number.isFinite(p95.iv) && Number.isFinite(c105.iv)) out.skew = r2((p95.iv - c105.iv) * 100);
  return out;
}
/* The stock's stored row for `target`: the readings, or MISSED when the chain's quote is
   not dated the session (read too late, after the next open, or a stock that did not trade),
   over the ring of past sessions the previous row kept. A MISSED session keeps the ring WHOLE (up to HIST_KEEP): the ring
   only ever loses an entry to make room for one, so a ring short of HIST_KEEP has never lost one and its first entry is
   the first session the feed read the stock — what the options lean's record (tools/options-lean-measure.mjs) relies on
   to count a short ring's head (Codex P2, PR #395; v1 trimmed a missed stock's ring to HIST_KEEP − 1). */
/* A stock gathered again for a session it was already READ for (an older generation's row) whose chain can no longer
   be read for that session: it has rolled on, or Yahoo now lists none. The readings it has are kept, and its ring with
   them, stamped with this generation and marked `kept` — a re-gather never turns a read session into a miss or drops
   it from the body (Codex P2, PR #406). Null when there is no such reading to keep. */
// deno-lint-ignore no-explicit-any
export function keptRead(prev: any, target: string): Record<string, unknown> | null {
  return prev && prev.last === target && !prev.missed && prev.read && typeof prev.read === 'object' ? { ...prev, g: GEN, kept: true } : null;
}
// deno-lint-ignore no-explicit-any
export function rowFor(target: string, parsed: Parsed, chains: Chain[], prev: any, planChain: Chain | null = null): Record<string, unknown> {
  const kept: HistRow[] = (Array.isArray(prev?.hist) ? prev.hist : [])
    .filter((h: unknown) => Array.isArray(h) && ISO_RE.test(String(h[0])) && String(h[0]) !== target);
  if (parsed.at !== target) {
    const keep = keptRead(prev, target);
    if (keep) return keep;
    return { last: target, missed: true, at: parsed.at, hist: kept.slice(-HIST_KEEP), g: GEN };
  }
  const hist = kept.slice(-(HIST_KEEP - 1));
  const read = readings(chains, parsed.spot);
  const vol = read.cv + read.pv;
  const u = unusualSums(read.un);
  hist.push([target, read.cv > 0 ? r4(read.pv / read.cv) : null, read.iv, vol, read.skew, u.uc, u.up, u.uca, u.upa]);
  /* v3: the plan's calls and the next earnings date ride beside the readings, never inside them */
  const plan = planFrom(planChain, parsed.spot);
  return { last: target, spot: parsed.spot, at: parsed.at, read, hist, ...(plan ? { plan } : {}), ...(parsed.er ? { er: parsed.er } : {}), g: GEN };
}
/* Only the sessions up to `target`: a chart asked for during the next session carries that session's partial bar, and the
   body says its readings are the close of `target` (Codex P2, PR #391). */
export function upTo(series: unknown, target: string): [string, number][] {
  return (Array.isArray(series) ? series : []).filter((r): r is [string, number] => Array.isArray(r) && ISO_RE.test(String(r[0])) && String(r[0]) <= target && Number.isFinite(Number(r[1])));
}
/* Yahoo's chart body → [date, close] pairs, newest INDEX_KEEP. */
export function parseIndex(json: unknown): [string, number][] {
  // deno-lint-ignore no-explicit-any
  const r = (json as any)?.chart?.result?.[0];
  const ts: unknown[] = Array.isArray(r?.timestamp) ? r.timestamp : [];
  const cl: unknown[] = Array.isArray(r?.indicators?.quote?.[0]?.close) ? r.indicators.quote[0].close : [];
  const out: [string, number][] = [];
  ts.forEach((t, i) => { const c = num(cl[i]), s = num(t); if (Number.isFinite(c) && c > 0 && Number.isFinite(s) && s > 0) out.push([NY_DATE.format(new Date(s * 1000)), r2(c)]); });
  const seen = new Map<string, number>();
  for (const [d, c] of out) seen.set(d, c);
  return [...seen.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).slice(-INDEX_KEEP);
}

// ── the store (desk_feed_cache, service key, never a browser user-agent) ─────
function storeHeaders(): Record<string, string> {
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  return { apikey: key, authorization: `Bearer ${key}`, 'content-type': 'application/json' };
}
const storeUrl = () => Deno.env.get('SUPABASE_URL')!;
function scrubbed(s: unknown): string {
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const t = String(s);
  return key ? t.split(key).join('[key]') : t;
}
/* The stocks the Strategies Chart scores: desk-layers' rows whose quote is an EQUITY in
   dollars, plus SPY and QQQ. THROWS when there are none (desk-layers has never swept) or the
   read fails — "could not read" is never an empty roster. */
export function rosterFrom(rows: unknown): string[] {
  const out = new Set<string>(EXTRA_SYMS);
  for (const r of Array.isArray(rows) ? rows : []) {
    // deno-lint-ignore no-explicit-any
    const x = r as any;
    const sym = String(x?.key || '').slice(LAYERS_PREFIX.length);
    if (x?.type === 'EQUITY' && x?.cur === 'USD' && SYM_RE.test(sym)) out.add(sym);
  }
  return [...out].sort();
}
async function readRoster(): Promise<string[]> {
  const res = await fetch(
    `${storeUrl()}/rest/v1/desk_feed_cache?select=key,type:payload->meta->>type,cur:payload->meta->>currency&key=like.${encodeURIComponent(LAYERS_PREFIX)}*`,
    { headers: storeHeaders(), signal: AbortSignal.timeout(STORE_TIMEOUT_MS) },
  );
  if (!res.ok) throw new Error(`roster read HTTP ${res.status}`);
  const rows = await res.json();
  if (!Array.isArray(rows)) throw new Error('roster read: unexpected body');
  const syms = rosterFrom(rows);
  if (syms.length <= EXTRA_SYMS.length) throw new Error('no Strategies Chart roster yet');
  return syms;
}
type Progress = Map<string, { at: number; last: string | null; g: number }>;
export async function readProgress(): Promise<Progress> {
  const res = await fetch(
    `${storeUrl()}/rest/v1/desk_feed_cache?select=key,at,last:payload->>last,g:payload->>g&key=like.${encodeURIComponent(ROW_PREFIX)}*`,
    { headers: storeHeaders(), signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) },
  );
  if (!res.ok) throw new Error(`progress read HTTP ${res.status}`);
  const rows = await res.json();
  if (!Array.isArray(rows)) throw new Error('progress read: unexpected body');
  const out: Progress = new Map();
  for (const r of rows) {
    const sym = String(r.key || '').slice(ROW_PREFIX.length);
    if (sym) out.set(sym, { at: Date.parse(r.at) || 0, last: r.last ?? null, g: Number(r.g) || 0 });
  }
  return out;
}
async function readRows(keys: string[]): Promise<Map<string, unknown>> {
  const out = new Map<string, unknown>();
  for (let i = 0; i < keys.length; i += 150) {
    const list = keys.slice(i, i + 150).map((k) => '"' + k.replace(/"/g, '') + '"').join(',');
    const res = await fetch(`${storeUrl()}/rest/v1/desk_feed_cache?select=key,payload&key=in.(${encodeURIComponent(list)})`,
      { headers: storeHeaders(), signal: AbortSignal.timeout(STORE_TIMEOUT_MS) });
    if (!res.ok) throw new Error(`rows read HTTP ${res.status}`);
    const rows = await res.json();
    if (!Array.isArray(rows)) throw new Error('rows read: unexpected body');
    for (const r of rows) out.set(String(r.key), r.payload);
  }
  return out;
}
async function writeRows(rows: { key: string; payload: unknown }[]): Promise<boolean> {
  if (!rows.length) return true;
  try {
    const at = new Date().toISOString();
    const res = await fetch(`${storeUrl()}/rest/v1/desk_feed_cache?on_conflict=key`, {
      method: 'POST',
      headers: { ...storeHeaders(), prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify(rows.map((r) => ({ key: r.key, at, payload: r.payload }))),
      signal: AbortSignal.timeout(STORE_TIMEOUT_MS),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      console.error(`desk-options: write of ${rows.length} rows failed HTTP ${res.status} ${scrubbed(detail).slice(0, 200)}`);
      return false;
    }
    return true;
  } catch (e) {
    console.error(`desk-options: write of ${rows.length} rows failed ${scrubbed((e as Error)?.name || e)}`);
    return false;
  }
}

// ── upstream (Yahoo) ─────────────────────────────────────────────────────────
type Auth = { cookie: string; crumb: string };
let crumbCache: { auth: Auth; at: number } | null = null;
async function getCrumb(): Promise<Auth> {
  if (crumbCache && Date.now() - crumbCache.at < CRUMB_KEEP_MS) return crumbCache.auth;
  const signal = AbortSignal.timeout(CRUMB_TIMEOUT_MS);
  const init = await fetch('https://fc.yahoo.com/', { headers: UA, redirect: 'manual', signal });
  const cookie = (init.headers.get('set-cookie') || '').split(';')[0];
  if (!cookie) throw new Error('no Yahoo session cookie issued');
  const res = await fetch('https://query1.finance.yahoo.com/v1/test/getcrumb', { headers: { ...UA, cookie }, signal });
  if (!res.ok) throw new Error(`getcrumb HTTP ${res.status}`);
  const crumb = (await res.text()).trim();
  if (!crumb || crumb.length > 32 || crumb.includes('<')) throw new Error('no Yahoo crumb issued');
  crumbCache = { auth: { cookie, crumb }, at: Date.now() };
  return crumbCache.auth;
}
const chainUrl = (sym: string, auth: Auth, date?: number) =>
  `https://query1.finance.yahoo.com/v7/finance/options/${encodeURIComponent(yahooTicker(sym))}?${date ? `date=${date}&` : ''}crumb=${encodeURIComponent(auth.crumb)}`;
/* Yahoo's answer for a symbol it lists NO option chain for: a 200 whose `result` is empty and whose `error` is null
   (AES and TECH, measured 2026-12-24; an unknown symbol is a 404). That is an answer — "no options" — and not a
   failure to ask: taken for one, the stock was asked again on every request, never counted in, and the session's body
   was never assembled (the live body stood at 2026-12-11 for it). An empty result WITH an error is still a failure. */
export function isNoChain(json: unknown): boolean {
  // deno-lint-ignore no-explicit-any
  const oc = (json as any)?.optionChain;
  return !!oc && typeof oc === 'object' && Array.isArray(oc.result) && oc.result.length === 0 && (oc.error === null || oc.error === undefined);
}
/* One chain request: the parsed body, 'none' for a 404 or an empty answer (no such symbol or no options), null
   when Yahoo could not be asked (retried next step). A 401 drops the crumb for the next try. */
async function getChain(sym: string, target: string, auth: Auth, date?: number): Promise<Parsed | 'none' | null> {
  const res = await fetch(chainUrl(sym, auth, date), { headers: { ...UA, cookie: auth.cookie }, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) }).catch(() => null);
  if (!res) return null;
  if (res.status === 404) return 'none';
  if (res.status === 401 || res.status === 403) { crumbCache = null; return null; }
  if (!res.ok) return null;
  const json = await res.json().catch(() => null);
  if (!json) return null;
  if (isNoChain(json)) return 'none';
  const parsed = parseChain(json, target);
  return parsed || null;
}
/* The stock's row for `target`, or null to ask again next step. */
// deno-lint-ignore no-explicit-any
async function fetchOne(sym: string, target: string, auth: () => Promise<Auth | null>, prev: any): Promise<{ key: string; payload: unknown } | null> {
  const a = await auth();
  if (!a) return null;
  const first = await getChain(sym, target, a);
  if (first === null) return null;
  if (first === 'none' || !first.expiries.length || !first.chain) return { key: ROW_PREFIX + sym, payload: keptRead(prev, target) || { last: '', err: 'no options', hist: Array.isArray(prev?.hist) ? prev.hist : [], g: GEN } };
  const chains: Chain[] = [first.chain];
  let planChain: Chain | null = null;
  if (first.at === target) {   // a chain that has rolled to the next session is MISSED whatever its other expiries say
    const firstEpoch = first.expiries.find((e) => expiryDate(e) === first.chain!.exp) ?? null;
    for (const e of pickExpiries(first.expiries, firstEpoch, target)) {
      const more = await getChain(sym, target, a, e);
      if (more === null) return null;                       // every chosen expiry is part of the answer: ask again
      if (more !== 'none' && more.chain) chains.push(more.chain);
    }
    /* the plan's expiry (v3): one more request, unless the stock's nearest expiry is already that far out */
    const pe = pickPlanExpiry(first.expiries, target);
    if (pe !== null && pe === firstEpoch) planChain = first.chain;
    else if (pe !== null) {
      const far = await getChain(sym, target, a, pe);
      if (far === null) return null;
      if (far !== 'none' && far.chain) planChain = far.chain;
    }
  }
  return { key: ROW_PREFIX + sym, payload: rowFor(target, first, chains, prev, planChain) };
}
export function isIn(p: { at: number; last: string | null; g?: number } | undefined, target: string): boolean {
  if (!p) return false;
  if ((p.g || 0) < GEN) return false;   // an older generation's row: gathered again, once
  const s = settleMs(target);
  if (p.at < s) return false;
  return p.last === target || (p.last !== null && p.last > target) || p.at >= s + LATE_RETRY_MS || p.last === '';
}
async function sweepStep(target: string, syms: string[], progress: Progress): Promise<number> {
  const todo = syms.filter((s) => !isIn(progress.get(s), target));
  if (!todo.length) return 0;
  const deadline = Date.now() + STEP_BUDGET_MS;
  let crumb: Promise<Auth | null> | null = null;
  const auth = () => (crumb ??= getCrumb().catch((e) => { console.warn('desk-options: crumb', (e as Error)?.message); return null; }));
  /* The step works ONLY on the stocks whose previous rows (their rings) it has read, and a read that fails fails the
     step: a row written without its ring would wipe the stock's history (Codex P2 ×2, PR #391). The rest wait a request. */
  const batch = todo.slice(0, LANES * 12);
  const prevRows = await readRows(batch.map((s) => ROW_PREFIX + s));
  const out: { key: string; payload: unknown }[] = [];
  let next = 0;
  const lane = async () => {
    while (next < batch.length && Date.now() < deadline) {
      const sym = batch[next++];
      const row = await fetchOne(sym, target, auth, prevRows.get(ROW_PREFIX + sym)).catch(() => null);
      if (row) out.push(row);
    }
  };
  await Promise.all(Array.from({ length: Math.min(LANES, batch.length) }, lane));
  if (!(await writeRows(out))) return 0;
  for (const r of out) {
    // deno-lint-ignore no-explicit-any
    const p = r.payload as any;
    progress.set(r.key.slice(ROW_PREFIX.length), { at: Date.now(), last: p.last ?? null, g: Number(p.g) || 0 });
  }
  return out.length;
}
/* The three volatility indexes for `target`, fetched once a session (a failed index keeps its last series). */
async function indexesFor(target: string): Promise<Record<string, [string, number][]>> {
  const rows = await readRows([IDX_KEY]);
  // deno-lint-ignore no-explicit-any
  const cur = rows.get(IDX_KEY) as any;
  if (cur && cur.for === target && cur.series) return cur.series;
  const series: Record<string, [string, number][]> = {};
  for (const sym of INDEXES) {
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?range=3mo&interval=1d`;
    const got = await fetch(url, { headers: UA, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) }).then((r) => (r.ok ? r.json() : null)).then((j) => (j ? upTo(parseIndex(j), target) : [])).catch(() => []);
    series[sym] = got.length ? got : upTo(cur?.series?.[sym], target);
  }
  await writeRows([{ key: IDX_KEY, payload: { for: target, series } }]);
  return series;
}

// ── assembling the body ──────────────────────────────────────────────────────
/* Everything stored for `target` → the payload the page decodes. Pure. */
// deno-lint-ignore no-explicit-any
export function buildPayload(target: string, syms: string[], rows: Map<string, any>, idx: Record<string, [string, number][]>, built: string) {
  const stocks: unknown[] = [];
  let n = 0, missed = 0, whole = true;
  for (const s of syms) {
    const p = rows.get(s);
    if (!p || p.last !== target) continue;
    const hist = Array.isArray(p.hist) ? p.hist : [];
    if (p.missed) { missed++; stocks.push({ s, missed: true, hist }); continue; }
    if (!p.read || typeof p.read !== 'object') continue;
    n++;
    /* `plan` and `er` are v3's (ruling P). The body says `v: 2` — "the plan chain and the dates were gathered" — only
       when EVERY stock read was gathered by this generation for this session: one row an older generation read (kept
       because its chain had rolled on before it could be gathered again) makes the whole body `v: 1`, which the page
       reads as "not gathered yet" rather than as stocks with no such chain. */
    if ((Number(p.g) || 0) < GEN || p.kept) whole = false;
    stocks.push({ s, spot: p.spot, read: p.read, hist, ...(p.plan ? { plan: p.plan } : {}), ...(Array.isArray(p.er) ? { er: p.er } : {}) });
  }
  return { ok: true, v: whole ? 2 : 1, asOf: target, built, n, missed, stocks, idx: idx || {} };
}
async function gzip(text: string): Promise<Uint8Array> {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
function toB64(u: Uint8Array): string {
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
}
function fromB64(b: string): Uint8Array {
  const s = atob(b);
  const u = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
  return u;
}
type Body = { asOf: string; gz: Uint8Array; n: number; g: number };
let bodyCache: { body: Body; at: number } | null = null;
async function readBody(): Promise<Body | null> {
  if (bodyCache && Date.now() - bodyCache.at < 600_000) return bodyCache.body;
  const rows = await readRows([BODY_KEY]);
  // deno-lint-ignore no-explicit-any
  const p = rows.get(BODY_KEY) as any;
  if (!p || typeof p.gz !== 'string' || !ISO_RE.test(String(p.asOf))) return null;
  const body = { asOf: p.asOf, gz: fromB64(p.gz), n: Number(p.n) || 0, g: Number(p.g) || 0 };
  bodyCache = { body, at: Date.now() };
  return body;
}
/* A body is assembled for every completed sweep, however thin: a session on which Yahoo
   answered few chains is SAID so (n, missed, the stocks absent), never papered over with the
   previous session's readings under today's date. */
async function assemble(target: string, syms: string[]): Promise<Body | null> {
  const idx = await indexesFor(target).catch((e) => { console.warn('desk-options: indexes', scrubbed((e as Error)?.message)); return {}; });
  const rows = await readRows(syms.map((s) => ROW_PREFIX + s));
  const bySym = new Map<string, unknown>();
  for (const [k, v] of rows) bySym.set(k.slice(ROW_PREFIX.length), v);
  const payload = buildPayload(target, syms, bySym, idx, new Date().toISOString());
  if (!payload.n) console.error(`desk-options: a session with no reading at all (${payload.missed} missed of ${syms.length})`);
  const gz = await gzip(JSON.stringify(payload));
  const body = { asOf: target, gz, n: payload.n, g: GEN };
  if (await writeRows([{ key: BODY_KEY, payload: { asOf: target, n: body.n, built: payload.built, gz: toB64(gz), g: GEN } }])) bodyCache = { body, at: Date.now() };
  return body;
}

// ── the request ──────────────────────────────────────────────────────────────
let inflight: Promise<{ done: number; total: number; body: Body | null }> | null = null;
async function advance(target: string): Promise<{ done: number; total: number; body: Body | null }> {
  let body = await readBody().catch((e) => { console.error('desk-options: body read', scrubbed((e as Error)?.message)); return null; });
  /* a body of this session from an older generation is served while its stocks are gathered again, then replaced */
  if (body && body.asOf === target && body.g >= GEN) return { done: body.n, total: body.n, body };
  const syms = await readRoster();
  const progress = await readProgress();
  await sweepStep(target, syms, progress);
  const done = syms.filter((s) => isIn(progress.get(s), target)).length;
  if (done === syms.length) {
    const fresh = await assemble(target, syms);
    if (fresh) body = fresh;
  }
  return { done, total: syms.length, body };
}

/* THE PIN GATE (2026-12-29), desk-watchlist's text: no PIN or a wrong one is a 401, a locked desk a 429. */
const PIN_TIMEOUT_MS = 5000;
async function pinGate(pin: unknown): Promise<Response | null> {
  if (typeof pin !== 'string' || !pin) return reply(401, { ok: false, error: 'The desk PIN is required.' });
  const url = Deno.env.get('SUPABASE_URL');
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !key) return reply(502, { ok: false, error: 'auth backend unavailable' });
  const res = await fetch(`${url}/rest/v1/rpc/desk_pin_who`, {
    method: 'POST', headers: { apikey: key, Authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: JSON.stringify({ pin }), signal: AbortSignal.timeout(PIN_TIMEOUT_MS),
  }).catch(() => null);
  if (!res || !res.ok) return reply(502, { ok: false, error: 'auth backend unavailable' });
  const who: { ok?: unknown; id?: unknown; locked_until?: unknown } | null = await res.json().catch(() => null);
  if (who && who.ok === true && typeof who.id === 'string' && who.id) return null;
  if (who && typeof who.locked_until === 'string') {
    return reply(429, { ok: false, error: 'Too many wrong PINs — the desk is locked for now.', lockedUntil: who.locked_until });
  }
  if (!who || who.ok !== false) return reply(502, { ok: false, error: 'auth backend unavailable' });
  return reply(401, { ok: false, error: 'PIN not recognized.' });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  if (req.method !== 'POST') return reply(405, { ok: false, error: 'POST with the desk PIN' });
  const refused = await pinGate((await req.json().catch(() => null))?.pin);
  if (refused) return refused;
  const target = targetSession(new Date());
  let state: { done: number; total: number; body: Body | null };
  let failed = false;
  try {
    inflight ??= advance(target).finally(() => { inflight = null; });
    state = await inflight;
  } catch (e) {
    console.error('desk-options: step failed', scrubbed((e as Error)?.message || e));
    failed = true;
    const body = await readBody().catch(() => null);
    state = { done: 0, total: 0, body };
  }
  const head: Record<string, string> = { 'x-options-target': target, 'x-options-done': String(state.done), 'x-options-total': String(state.total) };
  if (failed) head['x-options-failed'] = '1';
  if (!state.body) return failed ? reply(503, { ok: false, error: 'the sweep failed' }, head) : reply(200, { ok: true, ready: false, target, done: state.done, total: state.total }, head);
  return new Response(state.body.gz, {
    status: 200,
    headers: { ...CORS, ...head, 'x-options-asof': state.body.asOf, 'content-type': 'application/octet-stream', 'cache-control': 'no-store' },
  });
});
