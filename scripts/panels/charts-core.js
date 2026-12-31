'use strict';
/* scripts/panels/charts-core.js — Stochastic charts: settings, sticky symbols and slots, loading, levels and marks, the fundamentals strip.
   One of the page's scripts: index.html loads them in order and they share one scope. */

/* ── watchlist charts (candles + volume + daily/weekly-scale stochastics) ──
   The desk's chart workbench, in the dashboard's own idiom: EOD candlesticks
   for a fixed public watchlist, classic floor-trader pivots from the prior
   calendar month, and the reference terminal's slow stochastics — STOCH
   (14-3-3 daily) and WSTOCH (92-15-15 weekly-scale, both on daily bars; see
   data.js for how they were fitted). Candle green/red is price-direction
   semantics (like the heatmap), not decoration. */
/* %K red / %D yellow mirror the reference terminal's stochastic indicator colors
   (owner request 2026-07-22, "identical to theirs"). These are dedicated
   indicator-palette hexes, NOT the P&L --color-loss/gain tokens — the red here is
   a chart-series color, not a P&L signal; red-vs-yellow stays CVD-distinguishable
   by lightness. */
/* res/sup/piv are chart-native hexes, NOT page tokens, for the same reason
   kLine/dLine are: the page palette is tuned for dark ink on cream, and this
   pane's canvas is black, so --color-accent (#96610F) and --color-gain
   (#177C4B) render muddy on it. They are also deliberately not the gain/loss
   tokens — support/resistance is a charting semantic, not P&L. */
const WB = { up: 'var(--color-gain)', down: 'var(--color-loss)', kLine: '#e23b3b', dLine: '#f5c518', grid: 'var(--color-border)', label: 'var(--color-text-secondary)', canvas: 'var(--color-bg)', band: 'var(--color-loss)', res: '#FF9F0A', sup: '#32D74B' };
/* Strip captions derived from the live STOCH/WSTOCH/ISTOCH settings so the
   label can never disagree with the math (e.g. "STOCH 14-3-3"). All are
   defined in data.js, which loads first; these run at render time. */
const stochTagOf = c => `STOCH ${c.k}-${c.kSmooth}-${c.d}`;
function stochTag() { return stochTagOf(STOCH); }
function stochWTag() { return stochTagOf(WSTOCH); }
const WB_ZOOMS = [['1M', 21], ['3M', 63], ['6M', 126], ['YTD', 'ytd'], ['1Y', 252], ['All', 9999]];
const WB2_ZOOMS = [['1M', 21], ['3M', 63], ['6M', 126], ['YTD', 'ytd'], ['1Y', 252], ['All', 9999]];  /* the Long pane's window, in daily bars */

/* per-pane configuration (their settings menu, in our idiom) — persisted */
const WB_CFG_KEY = 'wb_cfg_v4';   /* v4: panes keyed long / short / daily (owner 2026-12-29) */
const WB_CFG_KEY_V3 = 'wb_cfg_v3';   /* the same settings under p2 / p1 / p3; read once by loadWbCfg, never written */
/* stochW = the higher-timeframe stochastic overlay. Owner ruling 2026-07-17
   dropped multi-year cycles to mirror the reference terminal exactly:
   Short = 14-3-3 ONLY, Long = daily candles with 14-3-3 + WEEKLY stoch,
   Daily = intraday stoch ONLY. The overlay now lives on Long alone (weekly);
   Short/Daily render no overlay regardless of this flag. */
const WB_CFG_DEFAULT = () => ({
  short: { type: 'candle', bb: false, vol: true, stoch: true, stochW: true, smas: { 1: false, 25: true, 50: true, 100: false, 200: false }, sr: { 1: true, 2: false, 3: true }, srSwing: false, scrollLock: false },
  /* stochSteady: confine candle-colour changes to STEADY_BAND — a crossover
     inside 30–80 turns the colour, one out in the extremes does not (owner
     ruling 2026-08-05). Off by default — see the gear popover and the drawPane
     comment, which also records why a separation threshold was rejected. */
  long: { type: 'candle', bb: false, vol: true, stoch: true, stochW: true, stochSteady: false, smas: { 1: false, 25: false, 50: false, 100: false, 200: false }, sr: { 1: false, 2: false, 3: false }, srSwing: false, scrollLock: false },
  /* Daily = day trading: Bollinger Bands on by default, slim settings (owner ruling).
     ext = show the 4:00am-8:00pm ET extended session (owner request 2026-07-29).
     OFF by default since 2026-08-20 — owner: "remove the off market candles, I
     just wanna see open sessions candles in pro three". The toggle stays in the
     Session group, so this is a change of default rather than a removal; off is
     also the bar set the ISTOCH 10-3-3 fit was established against, so terminal
     parity and the owner's preference now agree. */
  daily: { type: 'candle', bb: true, vol: true, stoch: true, stochW: true, ext: false, smas: { 1: false, 25: false, 50: false, 100: false, 200: false }, sr: { 1: false, 2: false, 3: false }, srSwing: false, scrollLock: false },
  /* The one-time ext migration in loadWbCfg() has ALREADY been "applied" to a config born from
     these defaults, so the marker belongs here: a browser with nothing stored saved its first
     `daily.ext: true` UNMARKED, and the next load's migration cleared it again — the Extended-hours
     toggle only worked until the next reload (audit 2026-10-06; S12 reloads with it on). */
  extDefaultOff2026_08_20: true,
});
/* The settings saved before the panes were named (owner 2026-12-29): p1 was Short, p2 Long, p3 Daily. The v3
   entry is left as it is, so a page put back to the older version still finds it. */
function readWbCfgV3() {
  const v3 = JSON.parse(localStorage.getItem(WB_CFG_KEY_V3));
  if (!v3 || !v3.p1 || !v3.p2) return null;
  const { p1, p2, p3, ...rest } = v3;
  return { ...rest, short: p1, long: p2, daily: p3 };
}
function loadWbCfg() {
  try {
    const raw = JSON.parse(localStorage.getItem(WB_CFG_KEY)) || readWbCfgV3();
    if (raw && raw.short && raw.long) {
      /* older stored shapes lack newer keys — deep-merge over defaults */
      const def = WB_CFG_DEFAULT();
      for (const k of ['short', 'long', 'daily']) {
        const d = def[k], r = raw[k] || {};
        raw[k] = {
          ...d, ...r,
          smas: { ...d.smas, ...(r.smas || {}) },
          sr: { ...d.sr, ...(r.sr || {}) },
        };
      }
      /* ONE-TIME: clear a stored `daily.ext: true` from before the default flipped
         (2026-08-20). A default change alone does not reach anyone who already
         has a saved config — which is everyone who has ever opened the gear —
         so without this the owner would be told extended hours were off while
         still looking at pre-market candles.
         Done with a marker rather than by bumping WB_CFG_KEY, which is how this
         file has changed defaults before: that discards the WHOLE stored config,
         and the owner has SMAs, S/R levels and chart styles tuned per pane. One
         wrong flag is not worth resetting all of it. The marker is set even when
         ext was already false, so this runs exactly once either way, and the
         toggle works normally afterwards. */
      if (!raw.extDefaultOff2026_08_20) {
        raw.daily.ext = false;
        raw.extDefaultOff2026_08_20 = true;
      }
      return raw;
    }
  } catch { /* fall through */ }
  return WB_CFG_DEFAULT();
}
function saveWbCfg() {
  try { localStorage.setItem(WB_CFG_KEY, JSON.stringify(wbState.cfg)); } catch { /* storage unavailable — session-only */ }
}

/* Sticky manual entries: the ad-hoc tickers a user types (loaded via
   quote-proxy) plus their last-viewed symbol persist across reloads, so the
   workbench reopens on the same chart. syms is re-fetched on boot and merged
   into the watchlist feed; sel restores the selection. */
const WB_STICKY_KEY = 'wb_sticky_v1';
/* FIXED SLOTS, not a cap (owner ruling 2026-08-26: "the 100 entries, filled or
   empty is permanent"). The column is no longer a stack that things are pushed
   into and removed from — it is 100 addressable rows the owner edits in place,
   and slot 5 stays slot 5. Nothing reflows, so there is no delete: a slot is
   cleared by emptying its text. */
const WB_SLOTS = 100;
/* How many slot re-fetches are in flight at once on a live boot. Bounded rather
   than serial (100 slots serially is the SUM of every proxy round-trip) and
   bounded rather than unbounded (100 parallel requests to one origin just move
   the stall into the browser's own connection queue). */
const WB_RESTORE_LANES = 4;
/* WHICH SLOT is being edited, and its in-progress text. Module state for the
   same reason the old add box needed it: renderWbSidebar wipes the whole rail
   and renderCharts rebuilds it on every animation frame of a chart drag and on
   every feed poll, so an editor holding its value only in the DOM is blanked
   mid-keystroke by a repaint the owner did not cause. -1 means nothing is being
   edited, which is the normal state — at most ONE slot is an <input> at a time.
   That matters at 100 rows: rebuilding a hundred live inputs every animation
   frame is work the rail cannot afford, so the other 99 stay cheap buttons. */
let wbEditSlot = -1;
let wbEditDraft = '';
/* The OPEN editor's own "save what is typed and close, quietly" (set by the editor that is on screen,
   null otherwise). Code that re-indexes or rebuilds the column — opening a slot, moving a stock —
   calls wbSettleEditor() first: the editor's blur save is DEFERRED a tick, and a tap (or a drag with a
   finger, which never blurs the input at all) can reach that code before it runs. */
let wbEditorSettle = null;
/* Sentinel for "the 25-name desk-charts roster" in the rail's roster picker —
   deliberately not a plausible watchlist title, since the picker's values are
   otherwise list titles the owner types. */
const WB_ROSTER_CHARTS = '\u0000charts';
const wbFeedRoster = new Set();  /* symbols served by the desk-charts feed; anything else is a manual entry */
let wbStickyRestored = false;    /* one-shot: restore runs on the first LIVE feed, even after a demo-fallback reload */
let wbUserPicked = false;        /* the user has chosen a symbol → a slow background restore must not override it */
const wbZoomOrNull = (v, zooms) => (zooms.some(([, spec]) => spec === v) ? v : null);
function readWbSticky() {
  try {
    const raw = JSON.parse(localStorage.getItem(WB_STICKY_KEY) || 'null');
    if (raw && typeof raw === 'object') {
      return {
        /* ALWAYS exactly WB_SLOTS long, holes included. The stored value is
           positional now (owner ruling 2026-08-26) — index IS the slot — so a
           filter() would renumber every row below a hole and silently move the
           owner's symbols. Anything shorter is padded, anything longer is cut,
           and a pre-2026-08-26 stack migrates by landing in slots 0..n-1 in the
           order it was already displayed. */
        syms: wbSlotArray(raw.syms),
        /* validated like every slot: this is localStorage, and restoreStickySymbols
           posts it to quote-proxy on every live boot */
        sel: typeof raw.sel === 'string' && WL_SYM_RE.test(raw.sel) ? raw.sel : '',
        /* Which roster the rail's second column is showing. A watchlist TITLE
           or the WB_ROSTER_CHARTS sentinel; validated at render against the
           lists that actually exist, since a saved name can be renamed or
           deleted from the Watchlists panel between sessions. */
        roster: typeof raw.roster === 'string' ? raw.roster : '',
        /* Per-pane SPAN, sticky across reloads (owner request 2026-08-09: the
           panes reset to 3M/6M on every refresh). Validated against the pane's
           own preset list rather than trusted: this is localStorage, and an
           arbitrary number here would size a window the seg has no button for,
           leaving every preset unpressed and the pane at a width nothing in the
           UI can explain. An unrecognised value simply falls back to the
           built-in default. */
        z1: wbZoomOrNull(raw.z1, WB_ZOOMS),
        z2: wbZoomOrNull(raw.z2, WB2_ZOOMS),
      };
    }
  } catch { /* corrupt or absent */ }
  return { syms: wbSlotArray(null), sel: '', roster: '' };
}
function writeWbSticky(patch) {
  const next = { ...readWbSticky(), ...patch };
  try { localStorage.setItem(WB_STICKY_KEY, JSON.stringify(next)); } catch { /* storage unavailable — session-only */ }
}
/* Normalise anything to exactly WB_SLOTS entries. Non-strings and junk become
   '' (an empty slot) rather than being dropped, because dropping shifts every
   slot below it. */
function wbSlotArray(raw) {
  const out = new Array(WB_SLOTS).fill('');
  if (Array.isArray(raw)) {
    for (let i = 0; i < WB_SLOTS && i < raw.length; i++) {
      out[i] = typeof raw[i] === 'string' ? raw[i] : '';
    }
  }
  return out;
}
/* Write ONE slot. Positional by definition: this never reorders, never
   compacts, and never changes the length — emptying a slot leaves a hole where
   it was, which is what "filled or empty is permanent" means. */
function setWbSlot(i, sym) {
  if (!(i >= 0 && i < WB_SLOTS)) return;
  const syms = readWbSticky().syms.slice();
  syms[i] = sym || '';
  writeWbSticky({ syms });
  /* Writing a slot ends "the row last tapped" for it: an edit A → B → A would otherwise bring back the old `{ i, A, armed: true }` and show an immediately tappable
     delete × on what is now a fresh row, under the second tap of the protected double-tap (Codex P2, PR #320). */
  if (wbSlotTouched && wbSlotTouched.i === i) wbSlotTouched = null;
}
/* Chart a symbol, fetching its bars first if the desk-charts feed doesn't carry
   it. Extracted from the Load box's submit handler (2026-08-17) so the rail's
   roster column can chart a watchlist name through the SAME path — a watchlist
   is full of tickers the 25-name charts sweep never fetched, and a second copy
   of this call is a second place for the demo gate and the failure notes to
   drift. It takes a symbol and nothing else: the `pin` option it used to carry
   went with the stack the SYMBOL column used to be (owner ruling 2026-08-26). */
/* Ordering for the SHARED loader, so a superseded lookup cannot chart itself.
   Every caller bumps it — a slot commit, the header Load box and a roster click —
   so the newest request always wins. Checked in the SHARED loader rather than at
   any one caller, and on BOTH the fulfilled and rejected paths: an `await` that
   throws jumps straight to `catch`, skipping a guard placed above it. Without
   this a slow lookup A landing after a newer B still switched the chart to A,
   and a caller-local guard could not see the header box or a roster click at
   all. Ordering belongs in the one place every path goes through. */
let wbLoadGen = 0;
/* Cancellation is its OWN outcome, distinct from failure. Both used to be
   `false`, so a load cancelled by a newer one was reported to the owner as
   "No data for AAAA" — a request they replaced presented as a request that
   failed (Codex P2, round 3). Kept as a distinct value now that the rail no
   longer reads it, because the loader's own callers still must be able to tell
   "you replaced this" from "this does not exist" without inspecting a flag. */
const WB_SUPERSEDED = 'superseded';
/* The symbol whose quote lookup is IN FLIGHT right now ('' when none), so deleting that stock from the SYMBOL column can cancel exactly that lookup and no other
   (`wbCancelLoad`). Set when the request goes out; cleared when it lands unsuperseded and by `wbPick` (which invalidates every in-flight load anyway). */
let wbLoadPending = '', wbLoadPendingKeep = false;   /* …and whether it is one to remember (see `noStore`) */
/* The controls that asked for it say so while it is out (the busy look, design.md → "Every press answers at once"): the
   Load button while the box still names that symbol, and every name in the rail that charts it. A rail name is marked and
   not switched off: the one pressed must still take a double-click, an arrow key or a Delete. */
let wbLoadFree = null;
function wbMarkPending(b) {
  if (wbLoadPending && b.dataset.load === wbLoadPending) b.setAttribute('aria-busy', 'true'); else b.removeAttribute('aria-busy');
}
function wbPaintPending() {
  for (const b of document.querySelectorAll('#wbSidebar [data-load]')) wbMarkPending(b);
  const box = document.getElementById('wbSymInput'), btn = document.querySelector('#wbSymForm button[type="submit"]');
  const on = !!wbLoadPending && !!box && box.value.trim().toUpperCase() === wbLoadPending;
  if (on && !wbLoadFree) wbLoadFree = deskBusy(btn, 'Loading…');
  else if (!on && wbLoadFree) { wbLoadFree(); wbLoadFree = null; }
}
function wbSetPending(sym) { wbLoadPending = sym; wbPaintPending(); }
/* Deleting a stock must not leave its lookup running: a slot clicked a moment before has `wbLoadSymbol` awaiting `deskQuote`, and when it lands its success path
   calls `wbPick` — switching the chart to the stock the owner just removed (Codex P2, PR #320). Bumping `wbLoadGen` is what every other cancellation does. ONLY
   the lookup for THIS symbol is cancelled: another stock clicked just before, and still loading, is the newest request and must still win. The "Loading X…"
   note it left in `#wbInfo` goes with it. */
function wbCancelLoad(sym) {
  if (!sym || wbLoadPending !== sym) return false;
  wbLoadGen++;
  wbSetPending('');
  const note = document.getElementById('wbInfo');
  if (note && note.textContent === 'Loading ' + sym + '…') note.textContent = '';
  return true;
}
/* `noStore` (a click in the POSITIONS column only): chart it WITHOUT remembering it. `wbPick` otherwise writes the pick to `wb_sticky_v1.sel`, which a reload
   restores while only the public feeds have loaded — before any PIN — so a held ticker would sit in the browser and come back on a locked visit (Codex P1, PR #325). */
async function wbLoadSymbol(sym, noStore) {
  if (!wbState) return false;
  if (sym === wbLoadPending && wbLoadPendingKeep === !noStore) return WB_SUPERSEDED;   /* pressed again: the request that is out answers both */
  const gen = ++wbLoadGen;
  const note = document.getElementById('wbInfo');
  const say = msg => { if (note) note.textContent = msg; };
  const fail = msg => deskErr(note, msg, document.getElementById('wbSymForm'));   /* the line is under the Load box: it can be just off the screen */
  /* THIS LOADER PINS NOTHING (owner ruling 2026-08-26: "I didn't want a field to
     push into the list"). The SYMBOL column is 100 permanent slots the owner
     edits in place, so charting a symbol — a slot commit, a roster click —
     writes no slot. The one exception is the entry box on top of the SYMBOL column
     (owner 2026-10-09; the header Load box was a second one from 2026-10-08 until
     the owner took it back on 2026-10-16): it calls wbPushSymbol ITSELF before it
     calls this, so the add is a separate, synchronous act and never a side effect
     of a lookup. Loading a symbol charts it and nothing else. */
  if (wbState.data.symbols[sym]) { say(''); wbPick(sym, noStore); return true; }
  if (DESK.mode === 'demo' || !DESK_DB.url) {
    say('Live ticker lookups are off in demo mode');
    return false;
  }
  say('Loading ' + sym + '…');
  wbLoadPendingKeep = !noStore;
  wbSetPending(sym);
  let out;
  try {
    out = await deskQuote(sym, 'daily');
  } catch (e) {
    /* The same guard, on the exception path. A rejected await jumps straight
       here, skipping the check below, so a superseded load that fails to reach
       the network would still have painted its connectivity error over a newer
       request's status (Codex P2, round 3). */
    if (gen !== wbLoadGen) return WB_SUPERSEDED;
    wbSetPending('');
    fail(deskWhy(e, 'Quote service unreachable', 'No answer came for ' + sym) + ' — try again');
    deskLate(e, null, '', v => { if (gen === wbLoadGen) wbLand(sym, v, noStore, fail); });   /* nothing else asked for since: it is charted after all */
    return false;
  }
  /* Superseded while this was in flight — return WITHOUT charting, pinning or
     saying anything, so a slower earlier request cannot pull the chart back off
     the symbol the owner asked for last, and cannot repaint its status over a
     newer one. Silent on purpose: this is not a failure the owner should read
     about, it is a request they replaced. */
  if (gen !== wbLoadGen) return WB_SUPERSEDED;
  wbSetPending('');
  return wbLand(sym, out, noStore, fail);
}
function wbLand(sym, out, noStore, fail) {
  if (!out.ok || !out.series || out.series.c.length < 30) {
    fail(out.error || 'No data found for ' + sym);
    return false;
  }
  wbState.data.symbols[sym] = out.series;
  wbDailyAt.set(sym, Date.now());
  wbRealSyms.add(sym);          /* real quote-proxy data → eligible for fundamentals */
  /* OUTSIDE the try above: a render fault used to land in its catch, where
     wbPick's own generation bump made it read as "superseded" — swallowed with
     no message and no log, the note stuck on "Loading…". */
  wbPick(sym, noStore);         /* renderCharts → renderWbInfo repaints the strip with stats */
  return true;
}
/* single choke point for switching the active symbol: resets pan, remembers
   the selection so it sticks across reloads, and repaints */
function wbPick(sym, noStore) {
  /* Invalidate every in-flight load HERE, not only in wbLoadSymbol. This is the
     one place the active symbol changes, and some paths reach it WITHOUT the
     loader — the header box's `change` handler charts an already-loaded ticker
     by calling wbPick directly. Bumping only in the loader left those paths
     invisible, so a pending lookup could still pin itself and pull the chart
     back off what the owner had just selected (Codex P2, round 3). */
  wbLoadGen++;
  wbSetPending('');
  wbUserPicked = true;
  wbState.sym = sym;
  wbState.off = wbState.woff = wbState.off3 = wbState.off3d = 0;
  /* Writes NO slot. Nothing anywhere pins into the SYMBOL column any more
     (owner ruling 2026-08-26) — its 100 slots hold exactly what the owner typed
     into them. Re-fetch on boot does not depend on this, because
     restoreStickySymbols also re-hydrates `sel` — see the note there. */
  if (!noStore) { writeWbSticky({ sel: sym }); wbPosLoaded.delete(sym); }   /* a pick that is remembered is a public one: Lock no longer owes it a purge */
  renderCharts(wbState.data, wbState.lamp);
}
/* Typeahead roster (owner request 2026-07-16): a curated set of popular
   tickers + names the symbol box suggests as you type, merged at match time
   with the live watchlist. Ticker OR name substring both match ("apple" → AAPL,
   "XL" → the sectors). Any ticker is still loadable by typing it in full. */
const WB_TICKERS = [
  ['AAPL', 'Apple'], ['MSFT', 'Microsoft'], ['NVDA', 'Nvidia'], ['GOOGL', 'Alphabet'],
  ['AMZN', 'Amazon'], ['META', 'Meta Platforms'], ['TSLA', 'Tesla'], ['AVGO', 'Broadcom'],
  ['BRK.B', 'Berkshire Hathaway'], ['JPM', 'JPMorgan Chase'], ['V', 'Visa'], ['MA', 'Mastercard'],
  ['UNH', 'UnitedHealth'], ['XOM', 'Exxon Mobil'], ['JNJ', 'Johnson & Johnson'], ['WMT', 'Walmart'],
  ['LLY', 'Eli Lilly'], ['HD', 'Home Depot'], ['PG', 'Procter & Gamble'], ['COST', 'Costco'],
  ['NFLX', 'Netflix'], ['AMD', 'AMD'], ['INTC', 'Intel'], ['CRM', 'Salesforce'],
  ['BAC', 'Bank of America'], ['KO', 'Coca-Cola'], ['PEP', 'PepsiCo'], ['DIS', 'Disney'],
  ['MCD', "McDonald's"], ['CVX', 'Chevron'], ['ORCL', 'Oracle'], ['ADBE', 'Adobe'],
  ['QCOM', 'Qualcomm'], ['TXN', 'Texas Instruments'], ['BA', 'Boeing'], ['GS', 'Goldman Sachs'],
  ['PFE', 'Pfizer'], ['NKE', 'Nike'], ['C', 'Citigroup'], ['F', 'Ford'],
  ['SPY', 'S&P 500 ETF'], ['QQQ', 'Nasdaq 100 ETF'], ['DIA', 'Dow Jones ETF'], ['IWM', 'Russell 2000 ETF'],
  ['VOO', 'Vanguard S&P 500'], ['VTI', 'Total Market'], ['SMH', 'Semiconductors'], ['GLD', 'Gold'],
  ['SLV', 'Silver'], ['TLT', '20+ Yr Treasury'], ['HYG', 'High-Yield Bonds'],
  ['XLK', 'Technology'], ['XLF', 'Financials'], ['XLE', 'Energy'], ['XLI', 'Industrials'],
  ['XLB', 'Materials'], ['XLV', 'Health Care'], ['XLY', 'Consumer Disc.'], ['XLP', 'Consumer Staples'],
  ['XLU', 'Utilities'], ['XLRE', 'Real Estate'], ['XLC', 'Communication'],
];
const SMA_COLORS = { 1: 'var(--color-text-primary)', 25: 'var(--color-series-3)', 50: 'var(--color-accent-bright)', 100: 'var(--color-sma-100)', 200: 'var(--color-text-secondary)' };
const ytdBars = bars => { const y = bars.t[bars.t.length - 1].slice(0, 4); let n = 0; for (let i = bars.t.length - 1; i >= 0 && bars.t[i].slice(0, 4) === y; i--) n++; return Math.max(n, 5); };
const paneWindow = (spec, bars) => spec === 'ytd' ? ytdBars(bars) : spec;
let wbState = null;   /* { data, lamp, sym, days, wdays, off, woff, layout, cfg } */

/* drag-to-pan lives at window level so the SVG rebuild mid-drag (each pan
   frame re-renders) can't drop the pointer stream */
let wbDrag = null, wbPanRaf = 0;
const wbIntradayPending = new Set();   /* Daily intraday fetches in flight */
const INTRADAY_TTL_MS = 60_000;        /* max age of a cached 5-min snapshot before the forming-candle graft refetches it */
const WB_DAILY_TTL_MS = 300_000;       /* max age of a hand-loaded symbol's daily bars: desk-charts' own poll cadence */
const wbDailyAt = new Map();           /* symbol → when its daily bars were last asked of quote-proxy */
/* symbol → { at, info } — info is null for a known miss. The TIMESTAMP is
   load-bearing (owner report 2026-07-31): this used to be a bare symbol→info
   map keyed only on presence, so the first fetch of a symbol was the LAST one
   for the life of the tab. A desk left open overnight kept showing the previous
   session's quote — SMH read "538.90 +34.68 (+6.88%)", which was Jul 30's close
   and Jul 30's move, while the tape had it at 544.91 +6.01 (+1.12%) — and the
   panel stamp said "delayed by 1 minute", because that stamp tracks the BAR
   feed, not this quote. A stale price under a fresh stamp is the worst of both. */
const wbInfoCache = {};
const wbInfoPending = new Set();       /* per-symbol info fetches in flight */
/* This is a live price line, not just fundamentals, so it expires on the same
   cadence the market tiles do: 1 min while prints are arriving (open session,
   settle grace, or post-market), 15 min once the tape is frozen. */
const wbInfoTtlMs = () =>
  (marketSessionOpen() || withinCloseSettleGrace() || postMarketOpen()) ? 60_000 : 900_000;
const wbRealSyms = new Set();          /* symbols backed by REAL data (live desk-charts feed or an
                                          ad-hoc quote-proxy load) — fundamentals show only for these,
                                          never for the synthetic demo-fallback watchlist */
const MIN_NAV_WIN = 20;   /* smallest window the navigator can shrink to (bars) */
window.addEventListener('pointermove', ev => {
  if (!wbDrag || !wbState) return;
  if (wbDrag.resize === 'stochSplit') {
    /* the divider BETWEEN the daily and weekly strips: dragging down grows the
       daily strip and shrinks the weekly by the same amount (total constant,
       price pane untouched), clamped so neither strip drops below min. */
    const dy = (ev.clientY - wbDrag.startY) * wbDrag.scaleY;
    const d = Math.round(Math.max(-(wbDrag.startH - wbDrag.min), Math.min(wbDrag.startWH - wbDrag.min, dy)));
    if (wbDrag.cfg.stochH !== wbDrag.startH + d || wbDrag.cfg.stochWH !== wbDrag.startWH - d) {
      wbDrag.cfg.stochH = wbDrag.startH + d;
      wbDrag.cfg.stochWH = wbDrag.startWH - d;
      cancelAnimationFrame(wbPanRaf);
      wbPanRaf = requestAnimationFrame(() => renderCharts(wbState.data, wbState.lamp));
    }
    return;
  }
  if (wbDrag.resize) {   /* vertical drag: resize the volume / stochastic pane */
    const dy = (ev.clientY - wbDrag.startY) * wbDrag.scaleY;
    const nv = Math.round(Math.max(wbDrag.min, Math.min(wbDrag.max, wbDrag.startH - dy)));
    const key = { vol: 'volH', stoch: 'stochH', stochW: 'stochWH' }[wbDrag.resize];
    if (wbDrag.cfg[key] !== nv) {
      wbDrag.cfg[key] = nv;
      cancelAnimationFrame(wbPanRaf);
      wbPanRaf = requestAnimationFrame(() => renderCharts(wbState.data, wbState.lamp));
    }
    return;
  }
  if (wbDrag.mode) {   /* range-navigator drag (resize handles or pan the window) */
    const d = wbDrag;
    const delta = Math.round((ev.clientX - d.x0) / d.pxPerBar);
    let i0 = d.i0Start, end = d.endStart;
    if (d.mode === 'navLeft') i0 = Math.max(0, Math.min(d.endStart - MIN_NAV_WIN, d.i0Start + delta));
    else if (d.mode === 'navRight') end = Math.min(d.len, Math.max(d.i0Start + MIN_NAV_WIN, d.endStart + delta));
    else { i0 = Math.max(0, Math.min(d.len - d.nStart, d.i0Start + delta)); end = i0 + d.nStart; }
    const win = end - i0, off = d.len - end;
    if (wbState[d.daysKey] !== win || wbState[d.navKey] !== off) {
      wbState[d.daysKey] = win; wbState[d.navKey] = off;
      cancelAnimationFrame(wbPanRaf);
      wbPanRaf = requestAnimationFrame(() => renderCharts(wbState.data, wbState.lamp));
    }
    return;
  }
  const next = Math.min(wbDrag.max, Math.max(0, wbDrag.off0 + Math.round((ev.clientX - wbDrag.x0) / wbDrag.slotPx)));
  if (next !== wbState[wbDrag.key]) {
    wbState[wbDrag.key] = next;
    cancelAnimationFrame(wbPanRaf);
    wbPanRaf = requestAnimationFrame(() => renderCharts(wbState.data, wbState.lamp));
  }
});
/* pointercancel (e.g. a touch drag the browser reclaims for scroll) must end the
   drag exactly like pointerup, or the workbench sticks in resize mode and the new
   height is never persisted (Codex #114). The hit rects carry NO touch-action: none
   any more (owner 2026-10-25, design.md → iPhone and iPad: never cancel touchmove, never `touch-action: none`), so on a phone a vertical finger drag on a grip
   is the browser's to scroll the page, and it ends here as a pointercancel. */
const endWbDrag = () => { if (wbDrag && wbDrag.resize) saveWbCfg(); wbDrag = null; };
window.addEventListener('pointerup', endWbDrag);
window.addEventListener('pointercancel', endWbDrag);

/* mouse-wheel zoom: scroll over a pane to expand/contract its range-navigator
   window (owner request 2026-07-17). Wheel up = zoom IN (contract the window),
   wheel down = zoom OUT (expand), anchored on the right (latest) edge. Reads the
   per-pane geometry renderCharts stashes on wbState.paneGeom. */
window.addEventListener('wheel', ev => {
  if (wbDrag || !wbState || !wbState.paneGeom) return;
  const svg = document.getElementById('wbChart');
  if (!svg || !svg.contains(ev.target)) return;
  const box = svg.getBoundingClientRect();
  if (!box.width) return;
  const vx = (ev.clientX - box.left) * (wbState.viewW / box.width);
  const g = wbState.paneGeom.find(p => vx >= p.x0 && vx <= p.x1);
  if (!g || !g.bars || !g.bars.c) return;
  if (g.cfg && g.cfg.scrollLock) return;   /* locked: let the wheel scroll the page instead */
  /* a sideways swipe is not a zoom: deltaY 0 used to read as zoom OUT on every
     event, and preventDefault also killed the trackpad's back-swipe (audit I8) */
  if (!ev.deltaY || Math.abs(ev.deltaX) > Math.abs(ev.deltaY)) return;
  ev.preventDefault();
  const len = g.bars.c.length;
  const curN = Math.min(paneWindow(wbState[g.daysKey], g.bars), len);
  const nw = Math.max(MIN_NAV_WIN, Math.min(len, Math.round(curN * (ev.deltaY < 0 ? 0.82 : 1.22))));
  if (nw !== curN) {
    wbState[g.daysKey] = nw;
    cancelAnimationFrame(wbPanRaf);
    wbPanRaf = requestAnimationFrame(() => renderCharts(wbState.data, wbState.lamp));
  }
}, { passive: false });

/* reflect the live window in the preset segs — a navigator-set custom range
   matches no preset, so all three clear; a preset value lights its button */
function syncZoomPressed() {
  if (!wbState) return;
  for (const [id, zooms, val] of [['chartZoom', WB_ZOOMS, wbState.days], ['chartZoom2', WB2_ZOOMS, wbState.wdays]]) {
    const seg = document.getElementById(id);
    if (!seg || !seg.children.length) continue;
    [...seg.children].forEach((b, i) => b.setAttribute('aria-pressed', String(zooms[i] && zooms[i][1] === val)));
  }
}

/* scroll-zoom lock button per pane (owner request 2026-07-23): pressed =
   mouse-wheel over that pane scrolls the page instead of resizing its
   range-navigator window (see the window 'wheel' handler). */
function syncLockPressed() {
  if (!wbState) return;
  for (const k of ['short', 'long', 'daily']) {
    const b = document.getElementById('wbLock-' + k);
    if (!b) continue;
    const locked = !!wbState.cfg[k].scrollLock;
    b.setAttribute('aria-pressed', String(locked));
    b.textContent = locked ? '🔒' : '🔓';
  }
}

const fmtVol = v => v >= 1e9 ? (v / 1e9).toFixed(1) + 'B' : v >= 1e6 ? (v / 1e6).toFixed(1) + 'M' : Math.round(v / 1e3) + 'K';

/* Classic (floor-trader) pivots from a PRIOR PERIOD's H/L/C of the daily
   series. Period is per pane (owner ruling 2026-08-13): a pane's levels should
   be drawn over the horizon that pane trades. Every pane used to get the
   prior-CALENDAR-MONTH set, which on a fast mover strands them far from price —
   One symbol on 2026-08-12 put R3 at 212.80 with the stock at 146.15, because July
   contained a 171 -> 107 collapse. The day-trading pane in particular was
   reading month-old levels.

   NOT the reference terminal's model. That was investigated at length the same
   day against four of its symbols (XXXX/SPY/EEM/GLD): its levels are EVENLY
   spaced about the prior day's CLOSE — P +/- n*D — whereas classic pivot gaps
   alternate (P-L, H-P) and coincide only when the close sits exactly at the
   range midpoint. Its step D could not be reproduced by ATR (any length or
   smoothing), realised volatility, Camarilla on any fixed lookback, or a
   constant times any prior day/week/month range; and D does not sit on past
   swing highs/lows either (levels miss the nearest peak/trough by 1.31% on
   average against 1.46% for randomly drawn prices — i.e. no better than
   chance). The method is proprietary to Phil's Gang / Team Traders Pro and is
   not published. This function is therefore our OWN standard model, chosen
   deliberately, not an approximation of theirs. If the real method ever
   surfaces, only the level maths below changes — the drawing code is agnostic.

   THESE LEVELS BEAT CHANCE, AND SWING HIGHS/LOWS DO NOT — measured rather than
   argued (2026-08-15, 10 symbols, ~3 years of daily bars). A level is "touched"
   when the day's range contains it, and "held" when price never closes THROUGH
   IT IN THE DIRECTION THAT WOULD FALSIFY IT — resistance breaks upward, support
   downward. The null draws one random level per real touch, inside that same
   day's range and carrying the same role, so it shares the day, the volatility,
   the direction and the sample count. Edge over that null, across 9
   horizon/tolerance combinations (1/3/5 sessions x 0.10/0.25/0.50 ATR):

     pivots daily    +2.5 to +3.7 pts   positive in all 9
     pivots weekly   +2.0 to +3.4 pts   positive in all 9
     pivots monthly  -0.3 to +3.1 pts   noisier — a fifth of the touches
     swing hi/lo     -0.3 to +1.4 pts   indistinguishable from chance

   So do NOT rebuild this around swing highs and lows, which is the obvious
   alternative and reportedly what the reference terminal describes: measured,
   it is the one construction here with no edge at all, and it would trade a
   deterministic function for one carrying a fractal-detection parameter to
   tune. It also tempers the case for chasing any other S/R formula — a few
   points of edge is worth drawing as a frame, and is not worth trading off
   alone whoever built it.

   An earlier version of this note claimed ~1 point for everything and a near
   tie between the two models. That measurement was WRONG in two ways Codex
   caught on PR #246: it assigned each level's role from the touch day's close
   rather than preserving it, so breakouts scored as holds; and its null always
   touched, comparing a selected subset of days against all of them. Both are
   fixed in tools/sr-level-backtest.mjs, which fetches its own bars
   and reproduces the whole table — re-run it rather than trusting these
   numbers.

   `period`: 'day' | 'week' | 'month'. Week is Mon-Sun by ISO date so a holiday
   or a half week still resolves to one calendar week rather than "5 bars", and
   month is calendar, both matching how the levels are quoted. */
function priorPeriodKey(iso, period) {
  if (period === 'day') return iso;
  if (period === 'month') return iso.slice(0, 7);
  const d = new Date(iso + 'T00:00:00Z');          /* ISO week: shift to its Monday */
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}
function periodPivots(s, period) {
  const n = s.t.length;
  if (!n) return [];
  const current = priorPeriodKey(s.t[n - 1], period);
  let hi = -Infinity, lo = Infinity, close = null, key = null;
  for (let i = n - 1; i >= 0; i--) {
    const k = priorPeriodKey(s.t[i], period);
    if (k === current) continue;                    /* still inside the in-progress period */
    if (key === null) { key = k; close = s.c[i]; }  /* first bar of the prior one = its close */
    else if (k !== key) break;                      /* walked off the front of it */
    hi = Math.max(hi, s.h[i]); lo = Math.min(lo, s.l[i]);
  }
  if (key === null || !Number.isFinite(hi)) return [];
  const p = (hi + lo + close) / 3;
  return [
    ['R3', hi + 2 * (p - lo)], ['R2', p + (hi - lo)], ['R1', 2 * p - lo],
    /* P is NOT returned (owner request 2026-08-14: "remove P"). It remains the
       anchor every level above and below is measured from — `p` is used in all
       six expressions here — it simply is not drawn. Dropped at the source
       rather than filtered at draw time so there is one place it can come
       back from, and no dead branch downstream implying it still might. */
    ['S1', 2 * p - hi], ['S2', p - (hi - lo)], ['S3', lo - 2 * (hi - p)],
  ];
}

/* Support and resistance drawn at PRIOR PEAKS AND TROUGHS — the owner's
   preferred framing (2026-08-15), and what the reference terminal says its own
   levels are "based on". Opt-in per pane; pivots remain the default because
   they measure better (+3.09 pts vs +0.70 against a matched null — see the
   note on periodPivots, and tools/sr-level-backtest.mjs to re-run it).

   These parameters come from a 20-variant sweep against the same matched null
   (tools/sr-swing-variants.mjs): swing depth k=3, cluster within
   0.25 ATR, and require TWO separate turns to confirm a level. A price the
   market turned at once is an accident of one session; a price it turned at
   twice is the thing traders mean by a level.

   Measured like-for-like — BOTH models side-filtered, since this one only ever
   draws levels still ahead of the market and the pivots draw all six — the
   ranking is: pivots daily +8.34, best swing (k=8, 2 touches) +7.80, pivots
   monthly +6.69, this construction +6.58. k=8 scores higher but on 2232
   touches against 9633, and needs 17 clear bars around every turn, so it draws
   a far sparser chart; k=3 is the better trade of edge against how much it
   actually puts on screen.

   An earlier note here claimed +0.70 for this family. That number came from a
   sweep that picked the six clusters nearest price REGARDLESS OF SIDE — a set
   this function never draws — so it scored levels already behind the market
   that break on contact by definition. Codex caught it on PR #247. Corrected,
   the family is far stronger than that figure suggested, and still second to
   the pivots.

   Labelled R1..R3 / S1..S3 by DISTANCE FROM PRICE rather than by age, so the
   numbering means the same thing it does on the pivot model: R1 is the first
   resistance above you. Levels the price has already passed are dropped —
   naming a resistance that sits below the market would be worse than drawing
   nothing. Fewer than six is normal and honest: a quiet range simply has not
   produced six confirmed turns. */
const SWING_K = 3, SWING_LOOK = 260, SWING_CLUSTER_ATR = 0.25, SWING_MIN_TOUCH = 2;
function swingLevels(s) {
  const n = s.c.length;
  /* Derived from what the maths actually needs, not a round number: ATR(14)
     reads 14 ranges plus one prior close, and a k=3 swing needs k bars either
     side plus the k+2 the scan starts back from. Codex review, PR #247 — a
     flat 40 was STRICTER than the 30-bar floor wireCharts() and
     restoreStickySymbols() accept a manual symbol at, so a recent IPO with 30
     sessions would load, chart, and then show no S/R at all on this source
     despite having ample data for both. */
  const MIN_BARS = Math.max(15, 2 * SWING_K + 3);
  if (n < MIN_BARS) return [];
  let a = 0;                                        /* ATR(14) sets the cluster width */
  for (let j = n - 14; j < n; j++) a += Math.max(s.h[j] - s.l[j], Math.abs(s.h[j] - s.c[j - 1]), Math.abs(s.l[j] - s.c[j - 1]));
  a /= 14;
  if (!(a > 0)) return [];

  const raw = [];
  for (let j = n - SWING_K - 2; j >= Math.max(SWING_K, n - SWING_LOOK); j--) {
    let isH = true, isL = true;
    for (let d = -SWING_K; d <= SWING_K; d++) {
      if (!d) continue;
      if (s.h[j + d] >= s.h[j]) isH = false;
      if (s.l[j + d] <= s.l[j]) isL = false;
    }
    if (isH) raw.push({ v: s.h[j], role: 'R' });
    if (isL) raw.push({ v: s.l[j], role: 'S' });
  }
  const groups = [];
  for (const p of raw) {
    const hit = groups.find((g) => g.role === p.role && Math.abs(g.v - p.v) <= SWING_CLUSTER_ATR * a);
    if (hit) { hit.n++; hit.v = (hit.v * (hit.n - 1) + p.v) / hit.n; } else groups.push({ ...p, n: 1 });
  }
  const px = s.c[n - 1];
  const res = groups.filter((g) => g.n >= SWING_MIN_TOUCH && g.role === 'R' && g.v > px).sort((x, y) => x.v - y.v).slice(0, 3);
  const sup = groups.filter((g) => g.n >= SWING_MIN_TOUCH && g.role === 'S' && g.v < px).sort((x, y) => y.v - x.v).slice(0, 3);
  return [
    ...res.map((g, i) => ['R' + (i + 1), g.v]),
    ...sup.map((g, i) => ['S' + (i + 1), g.v]),
  ];
}

/* Doctrine signal markers on a stochastic series: a BUY is %K crossing up
   through %D from at/below the oversold band; a SELL is the top-roll — %K
   crossing down through %D from at/above the overbought band. (strategies/
   stochastic-investing.md — the cycle anatomy.) */
/* Weekly-timeframe stochastic — the reference terminal's "weekly" is a
   SCALED-PERIOD DAILY stochastic (92-15-15 slow on daily bars, WSTOCH in
   data.js), NOT one computed on weekly bars. Established 2026-07-22 by fitting
   the terminal's hover readouts on live INTC data: three independent anchors
   (Jan 12, Jan 28, Apr 15 2026), all 12 daily+weekly values reproduced to
   ±0.02 — and neighboring parameter sets show clear error gradients, so the
   fit is not coincidental. This supersedes the weekly-bar attempts (Codex #134
   period-scaling worry, step-holding, interpolation, week-to-date): the
   terminal IS the definition here, and the big windows also give the smooth
   daily-updating texture its weekly band shows. */
const weeklyStochOnDaily = daily => stochSeries(daily, WSTOCH);

/* The zone a crossover has to land in before the Long candle colour follows
   it, when steady mode is armed (owner ruling 2026-08-05): inside the band it
   acts, out in the extremes it is ignored. Matches the 30–80 band this pane's
   own weekly strip already draws, so the colour rule and the visible band never
   disagree about where overbought starts. See drawPane. */
const STEADY_BAND = [30, 80];

/* Doctrine circles OFF for now (owner request 2026-07-24) — flip true to
   bring them back; stochMarks() below still computes them either way. */
const SHOW_DOCTRINE_MARKS = false;

function stochMarks(st, os = 20, ob = 80) {
  const buys = [], sells = [];
  for (let i = 1; i < st.k.length; i++) {
    if (st.k[i] == null || st.d[i] == null || st.k[i - 1] == null || st.d[i - 1] == null) continue;
    /* buy: %K up through %D with BOTH at/below the oversold band; sell: the
       top-roll — down through %D AND dropping OUT of the overbought band
       (an embedded cross that stays pinned above the band is trend, not a
       sell). Bands parameterized: daily/intraday use 20/80, the weekly-scale
       strip 30/80 (its drawn oversold band). */
    /* The circle marks whichever of the two bars %K/%D actually sit closer
       together on (owner report 2026-07-23) — the discrete cross test only
       tells us the ORDER flipped between i-1 and i, not which one the lines
       visually touch at; on a steep move the flip bar can already show a
       wide gap while the true near-touch was the bar before. Numerically
       verified: on a synthetic 300-bar series the naive "always bar i"
       placement landed on the FARTHER bar in ~2/3 of detected crosses. */
    const closer = (i0, i1) => Math.abs(st.k[i0] - st.d[i0]) <= Math.abs(st.k[i1] - st.d[i1]) ? i0 : i1;
    if (st.k[i - 1] <= st.d[i - 1] && st.k[i] > st.d[i] && st.k[i - 1] <= os && st.d[i - 1] <= os) buys.push(closer(i - 1, i));
    if (st.k[i - 1] >= st.d[i - 1] && st.k[i] < st.d[i] && st.d[i - 1] >= ob && st.k[i] < ob) sells.push(closer(i - 1, i));
  }
  return { buys, sells };
}

/* Pinned/embedded read on the last bars of a stochastic (trend strength,
   not a sell — the doctrine's exception). */
function stochPinned(st, band = 80, bars = 4) {
  const k = st.k.filter(v => v != null);
  if (k.length < bars) return null;
  const tail = k.slice(-bars);
  if (tail.every(v => v >= band)) return 'PINNED OVERBOUGHT';
  if (tail.every(v => v <= 100 - band)) return 'PINNED OVERSOLD';
  return null;
}

/* ── per-symbol fundamentals strip (earnings date + key stats) ─────────────
   Live-only: fetched on demand through quote-proxy (kind:'info' → Yahoo
   v7/quote). Cached per symbol for the tab session; demo shows a placeholder. */
const wbFmtCap = n => {
  const a = Math.abs(n);
  if (a >= 1e12) return '$' + (n / 1e12).toFixed(2) + 'T';
  if (a >= 1e9) return '$' + (n / 1e9).toFixed(1) + 'B';
  if (a >= 1e6) return '$' + (n / 1e6).toFixed(0) + 'M';
  return '$' + Math.round(n).toLocaleString();
};
const startOfDay = ms => { const x = new Date(ms); x.setHours(0, 0, 0, 0); return x.getTime(); };
function fmtEarnings(ts, estimate) {
  if (!ts) return null;
  const d = new Date(ts * 1000);
  const label = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  const days = Math.round((startOfDay(d.getTime()) - startOfDay(Date.now())) / 86400000);
  let rel, warn = false;
  if (days > 1) { rel = 'in ' + days + 'd'; warn = days <= 7; }
  else if (days === 1) { rel = 'tomorrow'; warn = true; }
  else if (days === 0) { rel = 'today'; warn = true; }
  else { rel = 'reported'; }
  return { text: label + ' · ' + rel + (estimate ? ' · est.' : ''), warn };
}
/* Fundamentals show only for a symbol whose CHART DATA is real — the live
   desk-charts feed or an ad-hoc quote-proxy load. This gates per symbol, not
   on the panel lamp: during a desk-charts outage the watchlist falls back to
   synthetic demo bars (Demo lamp), but a ticker the user loads by hand is still
   real and must show its stats (never mix real stats over synthetic bars). */
const wbSymLive = sym => DESK.mode !== 'demo' && !!DESK_DB.url && wbRealSyms.has(sym);
function maybeFetchWbInfo(sym, force) {
  if (!wbSymLive(sym)) return;
  if (wbInfoPending.has(sym)) return;
  const hit = wbInfoCache[sym];
  /* Age, not presence. `force` is the masthead "Refresh now" button, which must
     bypass this cache for the same reason it bypasses the feeds' — it is the
     escape hatch for exactly the state where the owner does not trust what is
     on screen. */
  if (!force && hit && Date.now() - hit.at < wbInfoTtlMs()) return;
  wbInfoPending.add(sym);
  deskQuote(sym, 'info', false, force ? { force: true } : undefined)
    /* An ok:false REPLY (a Yahoo hiccup, a 404) is a failed refresh exactly as a
       thrown one is — it used to overwrite the entry with null, blanking a
       populated strip and dropping the price back to the bars' close. */
    .then(out => { wbInfoCache[sym] = { at: Date.now(), info: (out && out.ok && out.info) ? out.info : (hit ? hit.info : null) }; })
    /* Keep the last good reading on a failed refresh rather than blanking a
       populated strip, but stamp it so the next tick retries instead of
       treating the failure as a fresh answer. */
    .catch(() => { wbInfoCache[sym] = { at: Date.now(), info: hit ? hit.info : null }; })
    .finally(() => {
      wbInfoPending.delete(sym);
      /* Re-render (not just renderWbInfo) so the chart height re-fits: the
         fundamentals strip can wrap onto extra rows on a narrow viewport,
         changing the toolbar chrome after the canvas was sized (Codex #131).
         Recursion-safe — sym is now cached, so maybeFetchWbInfo early-returns. */
      if (wbState && wbState.sym === sym) renderCharts(wbState.data, wbState.lamp);
    });
}
function renderWbInfo() {
  const box = document.getElementById('wbInfo');
  if (!box || !wbState) return;
  while (box.firstChild) box.removeChild(box.firstChild);
  const muted = text => { const s = el('span', 'wb-info-muted', text); box.appendChild(s); };
  const item = (label, value, cls) => {
    const span = el('span', 'wb-info-item' + (cls ? ' ' + cls : ''));
    span.appendChild(el('b', '', label));
    span.appendChild(document.createTextNode(value));
    box.appendChild(span);
  };
  const sym = wbState.sym;
  const live = wbSymLive(sym);
  const info = live && wbInfoCache[sym] ? wbInfoCache[sym].info : undefined;

  /* Quote readout — the terminal top line (owner request 2026-07-16): last ·
     change (change%) · Bid · Ask · Diff, before the earnings/stats. Last +
     change come from the live quote when we have it, else the chart's own last
     two bars so demo (and the pre-fetch instant) still shows a price. Bid/Ask/
     Diff are live- AND market-hours-only — Yahoo returns 0 when closed, so they
     appear only when real. */
  const bars = wbState.data.symbols[sym];
  let last = null, chg = null, chgPct = null, bid = null, ask = null;
  if (info && info.price != null) {
    last = info.price; chg = info.change; chgPct = info.changePct; bid = info.bid; ask = info.ask;
  } else if (bars && bars.c.length > 1) {
    const n = bars.c.length;
    last = bars.c[n - 1];
    chg = bars.c[n - 1] - bars.c[n - 2];
    chgPct = (bars.c[n - 1] / bars.c[n - 2] - 1) * 100;
  }
  if (last != null) {
    const dir = chg > 0 ? 'up' : chg < 0 ? 'down' : '';
    /* symbol ahead of price (owner request 2026-07-23) — the readout otherwise
       opened on a bare number with no ticker to anchor it */
    box.appendChild(el('span', 'wb-info-item wb-quote-sym', sym));
    /* Full name beside the ticker (owner request 2026-08-05). The name has
       always been in the quote payload and was simply never drawn, so this
       costs no extra fetch. It sits AFTER the symbol and BEFORE the price so
       the ticker still anchors the line — the reason the symbol was put first
       in the first place — and it is muted so it reads as a label rather than
       competing with the numbers.
       It renders only when the name differs from the ticker: for a symbol the
       feed has no name for, Yahoo echoes the ticker back, and printing "IYT
       IYT 86.71" would look like a bug. */
    if (info && info.name && info.name.toUpperCase() !== sym.toUpperCase()) {
      box.appendChild(el('span', 'wb-info-item wb-quote-name', info.name));
    }
    box.appendChild(el('span', 'wb-info-item wb-quote-last', fmtPrice(last)));
    if (chg != null) {
      const sign = chg > 0 ? '+' : '';
      box.appendChild(el('span', 'wb-info-item wb-quote-chg ' + dir,
        sign + fmtPrice(chg) + ' (' + sign + (chgPct == null ? '0.00' : chgPct.toFixed(2)) + '%)'));
    }
    if (bid != null && bid > 0) item('Bid', fmtPrice(bid));
    if (ask != null && ask > 0) item('Ask', fmtPrice(ask));
    if (bid != null && bid > 0 && ask != null && ask > 0) item('Diff', fmtPrice(ask - bid));
    /* After-hours print, on its own marked line rather than replacing the last
       (Codex review, PR #199): the regular close and the extended price are two
       different facts, and overwriting one with the other is how a tile ends up
       showing an unattributed number. Absent means "did not trade after hours",
       never 0. The % is already prior-close based server-side, so it is
       directly comparable with the change above it. */
    if (info && info.extPrice != null) {
      const ep = info.extPct;
      const esign = ep > 0 ? '+' : '';
      box.appendChild(el('span', 'wb-info-item wb-quote-ext',
        'AFTER HRS ' + fmtPrice(info.extPrice) +
        (ep == null ? '' : ' (' + esign + ep.toFixed(2) + '%)')));
    }
  }

  if (!live) { muted('Earnings & key stats show in live mode'); return; }
  if (info === undefined) { muted('Loading fundamentals…'); return; }
  if (info === null) { muted('Fundamentals unavailable for ' + sym); return; }
  const e = fmtEarnings(info.earningsTs, info.earningsEstimate);
  if (e) item('Earnings', e.text, e.warn ? 'wb-info-warn' : '');
  if (info.marketCap != null) item('Mkt cap', wbFmtCap(info.marketCap));
  /* Forward P/E is the desk convention; the edge function falls back to
     trailing only when a ticker has no forward estimate, flagged via peFwd so
     the fallback is marked 'ttm' rather than mislabeled as forward. */
  if (info.pe != null) item(info.peFwd ? 'Fwd P/E' : 'P/E', info.pe.toFixed(1) + (info.peFwd ? '' : ' ttm'));
  if (info.wkLow != null && info.wkHigh != null) item('52w', '$' + info.wkLow.toFixed(2) + '–$' + info.wkHigh.toFixed(2));
  if (info.divYield != null && info.divYield > 0) item('Yield', info.divYield.toFixed(2) + '%');
  if (!box.childNodes.length) muted('Fundamentals unavailable for ' + sym);
}
