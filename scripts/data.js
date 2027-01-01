'use strict';
/* ── data.js — mode resolution, demo generation, public loaders, staleness ──
   Depends on config.js (DESK_ACCOUNTS, DESK_DB). No DOM access here. */

/* ── formatters ────────────────────────────────────────────────────────── */
/* An unknown value is an em dash, never a number: `null >= 0` is true, so
   fmtPct(null) used to print "+0.00%" (a flat day for a symbol nobody could
   price) and fmtUsd(undefined) printed "$NaN". A numeric string still formats,
   as it always did; null/undefined/''/NaN/±Infinity do not. */
const fmtToNum = v => (v == null || v === '' ? NaN : Number(v));
const fmtUsd = v => { const n = fmtToNum(v); return Number.isFinite(n) ? (n < 0 ? '−$' : '$') + Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '—'; };
const fmtUsd0 = v => { const n = fmtToNum(v); return Number.isFinite(n) ? (n < 0 ? '−$' : '$') + Math.abs(n).toLocaleString('en-US', { maximumFractionDigits: 0 }) : '—'; };
const fmtSigned = v => { const n = fmtToNum(v); return Number.isFinite(n) ? (n >= 0 ? '+' : '−') + '$' + Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '—'; };
const fmtPct = v => { const n = fmtToNum(v); return Number.isFinite(n) ? (n >= 0 ? '+' : '−') + Math.abs(n).toFixed(2) + '%' : '—'; };

/* ── deterministic demo series ─────────────────────────────────────────── */
const DEMO_DAYS = 260; /* > 252 so the account cards' 1-year sparkline fills in demo */
function lcg(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
function walk(seed, start, drift, vol, n, end) {
  const rnd = lcg(seed), out = [start]; let v = start;
  for (let i = 1; i < n; i++) { v *= 1 + drift + (rnd() - 0.5) * vol; out.push(v); }
  if (end === undefined) return out;
  const scale = end / out[n - 1];
  return out.map((x, i) => x * Math.pow(scale, i / (n - 1)));
}

const MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
/* THE one NYSE calendar (extend yearly; the Deno copies in supabase/functions/
   desk-* keep their own). Full-day closures, observed dates — a Saturday holiday
   closes the Friday before it (2027-06-18, 2027-12-24), a Sunday one the Monday
   after (2027-07-05). It used to be two tables (`US_HOLIDAYS` for the demo
   calendar, `NYSE_HOLIDAYS` for the session gate) that had already drifted. */
const NYSE_HOLIDAYS = new Set([
  '2025-07-04', '2025-09-01', '2025-11-27', '2025-12-25',
  '2026-01-01', '2026-01-19', '2026-02-16', '2026-04-03', '2026-05-25',
  '2026-06-19', '2026-07-03', '2026-09-07', '2026-11-26', '2026-12-25',
  '2027-01-01', '2027-01-18', '2027-02-15', '2027-03-26', '2027-05-31',
  '2027-06-18', '2027-07-05', '2027-09-06', '2027-11-25', '2027-12-24',
]);
/* Early closes: the regular session ends 13:00 ET instead of 16:00, and the
   post-market runs 13:00-17:00. By rule — the day after Thanksgiving; Dec 24
   when it is a weekday and not itself the observed Christmas holiday; Jul 3
   when it is a weekday and not the observed Independence Day (Jul 4 on a
   Saturday closes Fri Jul 3 outright, on a Sunday leaves Fri Jul 2 a full day).
   2026-07-02 and 2027-07-02 are therefore full days, and Dec 24 2027 is a
   holiday, not an early close. */
const NYSE_EARLY_CLOSES = new Set([
  '2025-07-03', '2025-11-28', '2025-12-24',
  '2026-11-27', '2026-12-24',
  '2027-11-26',
]);
/* Days the BOND market is shut but the NYSE is open: Columbus Day (2nd Monday of October) and Veterans Day. Only the
   live 10Y's poll cadence reads this (econLiveDelaySec) — every stock-session gate keeps NYSE_HOLIDAYS. Extend it
   yearly with the table above (ends 2027). */
const BOND_ONLY_HOLIDAYS = new Set(['2026-10-12', '2026-11-11', '2027-10-11', '2027-11-11']);
const isoDate = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const isTradingDay = d => d.getDay() !== 0 && d.getDay() !== 6 && !NYSE_HOLIDAYS.has(isoDate(d));
/* The trading calendar keys off the DESK's calendar day — Pacific, like every
   clock on this desk — never the viewer's locale: `from.getDate()` on a viewer
   ten hours ahead of Pacific is already tomorrow, and the demo/lamp "last
   trading day" then reads a day early or late. The result is a local-midnight
   Date for that calendar day, so isoDate()/getDay() above keep working. */
let ptDayFmt = null;
function ptCalendarDay(from) {
  ptDayFmt = ptDayFmt || new Intl.DateTimeFormat('en-CA', { timeZone: DESK_TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
  const [y, m, d] = ptDayFmt.format(from).split('-').map(Number);
  return new Date(y, m - 1, d);
}
/* `cal` is already a calendar day (a local-midnight Date); `from` in
   lastTradingDay() is an INSTANT — do not feed one to the other. */
function tradingDayOnOrBefore(cal) {
  const d = new Date(cal.getFullYear(), cal.getMonth(), cal.getDate());
  while (!isTradingDay(d)) d.setDate(d.getDate() - 1);
  return d;
}
function lastTradingDay(from) { return tradingDayOnOrBefore(ptCalendarDay(from)); }
/* The session before an ISO calendar day ('2026-12-28' -> '2026-12-24': a holiday and a weekend lie between). */
function prevSessionDay(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
  return m ? isoDate(tradingDayOnOrBefore(new Date(+m[1], +m[2] - 1, +m[3] - 1))) : null;
}
function tradingDayLabels(n, endDate) {
  const out = []; const d = new Date(endDate.getFullYear(), endDate.getMonth(), endDate.getDate());
  while (out.length < n) {
    if (isTradingDay(d)) out.unshift(MONTHS[d.getMonth()] + ' ' + d.getDate());
    d.setDate(d.getDate() - 1);
  }
  return out;
}

/* ── demo dataset (2 accounts, mirrors the real roster size) ───────────── */
const DEMO_POSITIONS = {
  1: [
    ['NVDA', 340, 58282.80, 1.84, 21140.20],
    ['MSFT', 120, 61452.00, 0.92, 9822.00],
    ['AAPL', 260, 60491.60, -0.34, 6410.40],
    ['AMZN', 180, 44289.00, 1.12, 5230.80],
    ['SPY',  220, 138688.00, 0.54, 12904.00],
    /* One OPTION, in IBKR's padded OCC form (root padded to six, then yymmdd, C/P, strike x 1000) — the POSITIONS column of the charts rail lists
       options too and charts their underlying. A generic name, never a held one. */
    ['AMD   261218C00195000', 2, 1840.00, -3.20, -410.00],
  ],
  2: [
    ['VTI',  480, 150024.00, 0.48, 28110.00],
    ['SCHD', 620, 18500.80, 0.21, 2205.60],
    ['TLT',  310, 27472.20, -0.65, -1830.40],
    ['BRK.B', 240, 59496.00, 0.35, 12523.00],
  ],
};
const DEMO_FINANCIALS = {
  1: { nav: 412386.54, day: 3241.12, total: 58212.40, cash: 31200.00 },
  2: { nav: 268930.77, day: 1102.36, total: 41008.19, cash: 12400.00 },
};

function buildDemoData() {
  const asOfDate = lastTradingDay(new Date());
  const labels = tradingDayLabels(DEMO_DAYS, asOfDate);
  const accounts = DESK_ACCOUNTS.map(a => {
    const fin = DEMO_FINANCIALS[a.key] || DEMO_FINANCIALS[1];
    return {
      key: a.key, label: a.label, code: a.code,
      nav: fin.nav, day: fin.day, total: fin.total, cash: fin.cash,
      positions: (DEMO_POSITIONS[a.key] || DEMO_POSITIONS[1]).map(p => ({ sym: p[0], qty: p[1], mkt: p[2], dayPct: p[3], unrl: p[4] })),
      equity: walk(a.seed, fin.nav - fin.total * 0.6, a.drift, a.vol, DEMO_DAYS, fin.nav),
    };
  });
  const market = [
    { name: 'S&P 500',      last: '6,318.42',  chg: 0.54,  seed: 11 },
    { name: 'Nasdaq Composite', last: '23,104.88', chg: 0.81, seed: 23 },
    { name: 'Dow Jones',    last: '44,912.30', chg: 0.12,  seed: 37 },
    { name: 'IWM (R2K proxy)', last: '228.12', chg: -0.33, seed: 41 },
    { name: 'VIX',          last: '14.82',     chg: -4.20, seed: 53 },
    { name: 'US 10Y',       last: '4.31%',     chg: 0.05,  seed: 67 },
    /* extras folded in from the old ticker tape (owner request 2026-07-16) —
       best-effort tiles live; deterministic here */
    { name: 'Bitcoin',      last: '64,216.00', chg: -0.77, seed: 71 },
    { name: 'Gold',         last: '2,634.50',  chg: 0.31,  seed: 83 },
    { name: 'US Dollar',    last: '104.28',    chg: -0.12, seed: 89 },
    /* Watchlist ETFs + all 11 SPDR sectors (SPY/QQQ/DIA/IWM/VXX skipped — already
       shown as indices above). Only the sectors are DRAWN now that the market
       strip is gone (2026-07-29); the rest are kept because this array mirrors
       the live desk-market payload, which still carries them for the Markets
       panel and for the assistant's market context. Trimming the mirror would
       make demo and live diverge in shape for no gain. */
    ...[
      ['XLK', 258.40, 0.72], ['XLF', 52.18, 0.31], ['XLE', 91.40, -0.44],
      ['XLI', 148.90, 0.28], ['XLB', 92.10, -0.12], ['XLV', 146.30, 0.19],
      ['XLY', 224.60, 0.83], ['XLP', 82.40, -0.06], ['XLU', 81.20, 0.41],
      ['XLRE', 41.30, 0.24], ['XLC', 108.70, 0.55], ['SMH', 284.90, -0.97],
      ['KRE', 62.80, 0.66], ['GLD', 311.20, 0.30], ['SLV', 30.15, 0.88],
      ['TLT', 86.40, -0.21], ['TLH', 108.90, -0.15], ['SHY', 82.60, 0.02],
      ['UUP', 27.85, -0.12], ['EEM', 46.20, 0.35], ['FXI', 33.10, 1.02],
      ['INDA', 54.70, 0.26], ['JPXN', 72.40, 0.44], ['SPYD', 43.90, 0.21],
    ].map(([name, price, chg], i) => ({ name, last: price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }), chg, seed: 101 + i * 6 })),
  ].map(m => ({ ...m, spark: walk(m.seed, 100, m.chg >= 0 ? 0.001 : -0.001, 0.02, 30, m.chg >= 0 ? 102 : 98) }))
    /* Extended-hours prints, mirroring the live payload's shape so the renderer
       is shared (owner request 2026-07-30). Two rules the live feed obeys and
       the demo therefore has to:
         - INDICES carry no extended session of their own, so S&P/Nasdaq/Dow get
           an `extProxy` naming SPY/QQQ/DIA instead of an `ext`. VIX gets
           neither — no ETF tracks spot VIX.
         - Everything that genuinely trades (the sector ETFs, the R2K tile which
           IS IWM) carries its own `ext`.
       The extended % is seeded off the regular one so the demo drifts a little
       past the close rather than repeating it, which is what makes the second
       line worth drawing at all. */
    .map(m => {
      /* Mirrors desk-market's EXT_PROXY, including the R2K tile: its data IS
         IWM, but the tile reads "Russell 2000", so the line names IWM rather
         than showing a second unattributed percentage. */
      const proxy = {
        'S&P 500': 'SPY', 'Nasdaq Composite': 'QQQ', 'Dow Jones': 'DIA',
        'IWM (R2K proxy)': 'IWM',
      }[m.name];
      const noExt = m.name === 'VIX' || m.name === 'US 10Y';
      if (noExt) return m;
      const r = lcg(m.seed ^ 0x7a1d);
      /* Wide enough that the extended figure is visibly a DIFFERENT number.
         A tighter drift landed within 0.01 of the regular %, which reads as a
         rendering bug rather than a second measurement. */
      const drift = Number(((r() - 0.45) * 1.4).toFixed(2));
      const chg = Number((m.chg + drift).toFixed(2));
      const last = m.last;   /* price text is not what this line is read for */
      const at = null;
      return proxy
        ? { ...m, extProxy: { sym: proxy, kind: 'post', last, chg, at } }
        : { ...m, ext: { kind: 'post', last, chg, at } };
    });
  const news = [
    { t: '15:58', src: 'Reuters',   h: 'S&P 500 ends higher as megacap tech extends rally', chips: [['SPY', 0.54]] },
    { t: '15:41', src: 'Bloomberg', h: 'Nvidia supplier checks point to firm data-center demand', chips: [['NVDA', 1.84]] },
    { t: '14:55', src: 'CNBC',      h: 'Microsoft to detail AI capex plans at next earnings call', chips: [['MSFT', 0.92]] },
    { t: '14:02', src: 'Reuters',   h: 'Treasury yields edge up ahead of CPI report', chips: [['TLT', -0.65]] },
    { t: '13:20', src: 'Bloomberg', h: 'Apple services growth seen slowing this quarter, analysts say', chips: [['AAPL', -0.34]] },
    { t: '11:47', src: 'Reuters',   h: 'Small caps lag as rate-cut bets get pushed out', chips: [['IWM', -0.41]] },
    /* The last two rows carry an explicit `d` so DEMO SHOWS BOTH STATES — an
       undated row (today) and a dated one (older). Without them nothing in demo
       exercises the date path and no scenario could guard it, which is how the
       fault reached the owner in the first place: every demo row was same-day,
       so a bare clock always looked correct here while misdating live rows.
       They are literal rather than computed because demo is deterministic; the
       live path builds these through newsWhen() from the feed's `ts`. */
    { t: '10:15', src: 'CNBC',      h: 'Amazon Prime Day sales tracking ahead of last year', chips: [['AMZN', 1.12]] },
    { t: '16:22', d: 'Aug 21', full: '2026-08-21 16:22 PT', src: 'Bloomberg', h: 'Volatility drifts lower; VIX under 15 for third session', chips: [['VIX', -4.20]] },
    { t: '14:19', d: 'Jun 29', full: '2026-06-29 14:19 PT', src: 'Stocktwits', h: 'Defense drone maker jumps after Q4 earnings beat estimates', chips: [['DRNX', 2.31]] },
  ];
  return { accounts, market, news, labels, asOfDate, markets: buildDemoMarkets() };
}

/* Demo heatmap — deterministic (seeded pct), rough caps; same shape as the
   desk-heatmap feed payload so the renderer is shared. */
const DEMO_HEAT_SECTORS = [
  ['Information Technology', [['NVDA', 4200, 'Semiconductors'], ['MSFT', 3700, 'Software - Infrastructure'], ['AAPL', 3300, 'Consumer Electronics'], ['AVGO', 1200, 'Semiconductors'], ['ORCL', 620, 'Software - Infrastructure'], ['AMD', 340, 'Semiconductors'], ['CRM', 250, 'Software - Application'], ['INTC', 130, 'Semiconductors']]],
  ['Communication Services', [['GOOGL', 2400, 'Internet Content'], ['META', 1700, 'Internet Content'], ['NFLX', 540, 'Entertainment'], ['DIS', 210, 'Entertainment'], ['T', 150, 'Telecom Services']]],
  ['Consumer Discretionary', [['AMZN', 2300, 'Internet Retail'], ['TSLA', 1100, 'Auto Manufacturers'], ['HD', 380, 'Home Improvement'], ['MCD', 220, 'Restaurants'], ['NKE', 110, 'Apparel']]],
  ['Financials', [['BRK.B', 1000, 'Insurance - Diversified'], ['JPM', 700, 'Banks - Diversified'], ['V', 620, 'Credit Services'], ['MA', 500, 'Credit Services'], ['BAC', 330, 'Banks - Diversified'], ['WFC', 240, 'Banks - Diversified']]],
  ['Health Care', [['LLY', 800, 'Drug Manufacturers'], ['UNH', 480, 'Healthcare Plans'], ['JNJ', 420, 'Drug Manufacturers'], ['ABBV', 340, 'Drug Manufacturers'], ['MRK', 260, 'Drug Manufacturers']]],
  ['Industrials', [['GE', 260, 'Aerospace & Defense'], ['CAT', 200, 'Farm & Heavy Machinery'], ['RTX', 190, 'Aerospace & Defense'], ['UPS', 110, 'Integrated Freight'], ['BA', 130, 'Aerospace & Defense']]],
  ['Consumer Staples', [['WMT', 800, 'Discount Stores'], ['COST', 430, 'Discount Stores'], ['PG', 400, 'Household Products'], ['KO', 300, 'Beverages'], ['PEP', 230, 'Beverages']]],
  ['Energy', [['XOM', 520, 'Oil & Gas Integrated'], ['CVX', 280, 'Oil & Gas Integrated'], ['COP', 130, 'Oil & Gas E&P']]],
  ['Utilities', [['NEE', 170, 'Utilities - Regulated'], ['SO', 100, 'Utilities - Regulated'], ['DUK', 90, 'Utilities - Regulated']]],
  ['Real Estate', [['PLD', 110, 'REIT - Industrial'], ['AMT', 95, 'REIT - Specialty'], ['EQIX', 85, 'REIT - Specialty']]],
  ['Materials', [['LIN', 220, 'Specialty Chemicals'], ['SHW', 90, 'Specialty Chemicals'], ['APD', 65, 'Specialty Chemicals']]],
];
function buildDemoHeatmap() {
  const rnd = lcg(97);
  const sectors = DEMO_HEAT_SECTORS.map(([name, list]) => {
    const tiles = list.map(([sym, capB, ind]) => {
      const pct = Number(((rnd() - 0.47) * 3.4).toFixed(2));
      const last = Number((30 + rnd() * 500).toFixed(2));
      /* Post-market print on ~2 in 3 names, mirroring the live feed: plenty of
         listed stocks simply don't trade after the bell, and the client must
         distinguish "no after-hours trade" (absent) from "flat after hours"
         (present and 0). A demo where every tile had one would hide that. */
      const traded = rnd() > 0.34;
      const extPct = traded ? Number((pct + (rnd() - 0.45) * 1.8).toFixed(2)) : null;
      return {
        sym, name: sym, cap: capB * 1e9, ind, pct, last,
        ...(extPct == null ? {} : {
          extPct,
          extLast: Number((last * (1 + (extPct - pct) / 100)).toFixed(2)),
        }),
      };
    });
    return { name, cap: tiles.reduce((s, t) => s + t.cap, 0), tiles };
  }).sort((a, b) => b.cap - a.cap);
  return { asOf: isoDate(lastTradingDay(new Date())), source: 'demo', sectors };
}

/* ETF map demo. Built from the REAL etfCats roster rather than a private demo
   list, so ?demo=1 exercises the same 40 names and 5 bands the live cut renders
   — a demo with its own shorter roster would hide exactly the "tiles missing
   from a band" fault this cut was just fixed for. Periods are generated so the
   1W/1M/YTD dropdown unlocks in demo like it does live; the gate reads
   pctW off the tiles and would otherwise stay locked. */
function buildDemoEtfMap(cats) {
  const entries = Object.entries(cats || {});
  if (!entries.length) return null;
  const rnd = lcg(313);
  const byBand = new Map();
  for (const [sym, band] of entries) {
    const pct = Number(((rnd() - 0.47) * 2.6).toFixed(2));
    const last = Number((20 + rnd() * 420).toFixed(2));
    /* Weight spread over three orders of magnitude, like real dollar volume —
       a flat weighting would make the treemap a uniform grid and hide whether
       tiles are being sized at all. */
    const dv = last * (2e5 + rnd() * 4e7);
    if (!byBand.has(band)) byBand.set(band, []);
    byBand.get(band).push({
      sym, name: sym, cap: Math.max(dv, 1), ind: band, pct, last,
      pctW: Number((pct + (rnd() - 0.5) * 4).toFixed(2)),
      pctM: Number((pct + (rnd() - 0.5) * 9).toFixed(2)),
      pctYtd: Number((pct + (rnd() - 0.5) * 26).toFixed(2)),
    });
  }
  const sectors = [...byBand.entries()]
    .map(([name, tiles]) => ({
      name,
      cap: tiles.reduce((s, t) => s + t.cap, 0),
      tiles: tiles.sort((a, b) => b.cap - a.cap),
    }))
    .sort((a, b) => b.cap - a.cap);
  return { asOf: isoDate(lastTradingDay(new Date())), source: 'demo', universe: 'etf', sectors };
}

/* Markets window demo — normalized %-change series per index for each
   timeframe. A detrended random walk pinned to 0 at the start and to the index's
   end-% at the right edge, so the shape is organic but the endpoints are stable.
   Tiles + sector cells are read from the shared market feed (renderMarkets), so
   only the chart series are generated here. */
function pctWalk(seed, n, endPct, vol) {
  const rnd = lcg(seed), noise = [0]; let v = 0;
  for (let i = 1; i < n; i++) { v += (rnd() - 0.5) * vol; noise.push(v); }
  const a = noise[0], b = noise[n - 1] || 0;
  /* subtract the endpoint line (→ both ends 0), then add a ramp to endPct */
  return noise.map((x, i) => Number((x - (a + (b - a) * i / (n - 1)) + endPct * i / (n - 1)).toFixed(3)));
}
const MKT_TF_META = [
  ['today', 78, 0.16], ['5d', 130, 0.30], ['1m', 22, 0.55], ['1y', 120, 1.6], ['2y', 120, 2.6],
];
const MKT_DEMO_ENDS = {   /* today-% matches the demo index tiles (S&P/Nasdaq/Dow/IWM chg) */
  sp: { today: 0.54, '5d': 1.1, '1m': 2.3, '1y': 14.2, '2y': 31.0 },
  nq: { today: 0.81, '5d': 1.6, '1m': 3.1, '1y': 19.5, '2y': 42.0 },
  ru: { today: -0.33, '5d': 0.4, '1m': -1.2, '1y': 6.8, '2y': 11.0 },
  dj: { today: 0.12, '5d': 0.6, '1m': 1.4, '1y': 9.5, '2y': 18.0 },
};
function buildDemoMarkets() {
  const series = {};
  let seed = 311;
  for (const [tf, n, vol] of MKT_TF_META) {
    series[tf] = {};
    for (const key of ['sp', 'nq', 'ru', 'dj']) series[tf][key] = pctWalk(seed += 7, n, MKT_DEMO_ENDS[key][tf], vol);
  }
  return { asOf: isoDate(lastTradingDay(new Date())), source: 'demo', series };
}

/* ── charts panel: demo OHLCV, weekly aggregation, stochastics ─────────── */
const CHART_BARS = 800; /* matches the feeds' KEEP_BARS: ~3y view + warmup */
/* Stochastic settings — REVERSE-ENGINEERED from the owner's reference terminal
   by fitting its hover readouts on live INTC data (2026-07-22, three independent
   anchors: Jan 12, Jan 28, Apr 15 2026 — all 12 values reproduced to ±0.02):
   - Daily  = 14-3-3 slow on daily bars. (Earlier 13-vs-14 confusion: 13 matched
     one saturated ~96 readout by coincidence; 14 matches all three anchors.)
   - Weekly = 92-15-15 slow on DAILY bars — the terminal's "weekly" is a
     scaled-period daily stochastic, not one computed on weekly bars. That's
     also why its weekly line is smooth and still updates daily. */
const STOCH = { k: 14, kSmooth: 3, d: 3 };
const WSTOCH = { k: 92, kSmooth: 15, d: 15 };
/* Intraday (the Daily stochastic pane) — fitted 2026-07-22 from the terminal's day-trading pane hover readout
   (INTC, bar Jul 21 10:00 ET): the terminal's day-trading pane runs 15-MINUTE bars (its
   hover OHLC matched our 5-min feed aggregated to 15-min exactly, ±0.02), and
   the readout %K 79.21/%D 59.86 fits 10-3-3 slow (err 0.078). Single-anchor
   fit — %K alone was lookback-degenerate, %D picked 10 — but corroborated
   independently: the source course deck documents "slow smooth K-10 D-3"
   (strategies/stochastic-investing.md). So the terminal's tiers are
   10-3-3 intraday / 14-3-3 daily / 92-15-15 weekly-scale. */
const ISTOCH = { k: 10, kSmooth: 3, d: 3 };

function tradingISODates(n, endDate) {
  const out = []; const d = new Date(endDate.getFullYear(), endDate.getMonth(), endDate.getDate());
  while (out.length < n) {
    if (isTradingDay(d)) out.unshift(isoDate(d));
    d.setDate(d.getDate() - 1);
  }
  return out;
}

const DEMO_CHART_SYMBOLS = [
  ['SPY', 5, 630, 0.00035, 0.010, 60], ['QQQ', 7, 560, 0.00045, 0.014, 45],
  ['DIA', 11, 449, 0.00025, 0.008, 4], ['IWM', 13, 228, 0.0001, 0.014, 30],
  ['SMH', 17, 285, 0.0006, 0.019, 8], ['XLF', 19, 52, 0.0002, 0.009, 40],
  ['XLE', 23, 92, -0.0001, 0.013, 18], ['GLD', 29, 312, 0.0004, 0.008, 7],
  ['TLT', 31, 87, -0.0002, 0.007, 25], ['VXX', 37, 44, -0.0009, 0.035, 6],
];
function buildDemoCharts() {
  const t = tradingISODates(CHART_BARS, lastTradingDay(new Date()));
  const symbols = {};
  for (const [sym, seed, end, drift, vol, mVol] of DEMO_CHART_SYMBOLS) {
    const rnd = lcg(seed * 1013);
    const s = { t, o: [], h: [], l: [], c: [], v: [] };
    let close = end / Math.exp(drift * CHART_BARS); /* walk forward toward `end` */
    for (let i = 0; i < CHART_BARS; i++) {
      const prev = close;
      close = prev * (1 + drift + (rnd() - 0.5) * 2 * vol);
      const open = prev * (1 + (rnd() - 0.5) * vol * 0.6);
      const hi = Math.max(open, close) * (1 + rnd() * vol * 0.7);
      const lo = Math.min(open, close) * (1 - rnd() * vol * 0.7);
      s.o.push(+open.toFixed(2)); s.h.push(+hi.toFixed(2));
      s.l.push(+lo.toFixed(2)); s.c.push(+close.toFixed(2));
      s.v.push(Math.round(mVol * 1e6 * (0.55 + rnd() * 0.9)));
    }
    symbols[sym] = s;
  }
  return { asOf: t[t.length - 1], source: 'demo', count: DEMO_CHART_SYMBOLS.length, symbols };
}

/* (The standalone weekly/monthly bar resamplers were removed 2026-07-19: the
   weekly stochastic now resamples daily bars into ISO-week bars inline and runs
   the same STOCH periods on them, interpolating across days so it updates daily —
   see weeklyStochOnDaily in scripts/panels/charts-core.js — and nothing else consumed the old ones.) */

/* Slow stochastic on packed bars: raw %K over `k` bars → SMA(kSmooth) → %D =
   SMA(d). Warmup slots are null. Flat ranges read 50 (no signal, not a spike). */
function stochSeries(s, { k, kSmooth, d } = STOCH) {
  const n = s.c.length;
  const raw = new Array(n).fill(null);
  for (let i = k - 1; i < n; i++) {
    let hi = -Infinity, lo = Infinity;
    for (let j = i - k + 1; j <= i; j++) { if (s.h[j] > hi) hi = s.h[j]; if (s.l[j] < lo) lo = s.l[j]; }
    raw[i] = hi === lo ? 50 : (s.c[i] - lo) / (hi - lo) * 100;
  }
  const sma = (arr, len) => arr.map((_, i) => {
    if (i < len - 1) return null;
    let sum = 0;
    for (let j = i - len + 1; j <= i; j++) { if (arr[j] == null) return null; sum += arr[j]; }
    return sum / len;
  });
  const kLine = sma(raw, kSmooth);
  return { k: kLine, d: sma(kLine, d) };
}

/* PARTIAL slow stochastic — what a strip draws, DASHED, while a short history cannot yet carry the full setting (owner 2026-10-16, after a recent listing's
   92-15-15 strip read "INSUFFICIENT HISTORY — NEEDS ~120 BARS": "can it just do a partial display?"). It is the SAME formula as stochSeries with every window
   clipped to the bars that exist: raw %K over min(k, bars so far), the two smoothings over min(len, values so far). It starts at PARTIAL_MIN_BARS — a handful of
   bars always sits at the edge of its own range, so %K would only flip between 0 and 100 — and from `kFrom` / `dFrom` on it IS stochSeries, value for value (those
   are the first indices where the full setting has a line). NOTHING that decides anything reads it: the doctrine marks, the candle colour (the weekly
   stochastic crossover) and tools/watchlist-scan.mjs keep the real series, so a partial number is a picture and never a signal. */
const PARTIAL_MIN_BARS = 10;
function stochPartial(s, { k, kSmooth, d } = STOCH) {
  const n = s.c.length;
  const from = Math.min(k, PARTIAL_MIN_BARS) - 1;
  const raw = new Array(n).fill(null);
  for (let i = from; i < n; i++) {
    const w = Math.min(k, i + 1);
    let hi = -Infinity, lo = Infinity;
    for (let j = i - w + 1; j <= i; j++) { if (s.h[j] > hi) hi = s.h[j]; if (s.l[j] < lo) lo = s.l[j]; }
    raw[i] = hi === lo ? 50 : (s.c[i] - lo) / (hi - lo) * 100;
  }
  /* expanding mean: the last `len` values, or fewer while fewer exist; a null ends the run, so the warm-up slots stay null */
  const sma = (arr, len) => arr.map((_, i) => {
    let sum = 0, cnt = 0;
    for (let j = i; j >= 0 && cnt < len && arr[j] != null; j--) { sum += arr[j]; cnt++; }
    return cnt ? sum / cnt : null;
  });
  const kLine = sma(raw, kSmooth);
  return { k: kLine, d: sma(kLine, d), kFrom: k + kSmooth - 2, dFrom: k + kSmooth + d - 3 };
}

/* RSI, Wilder's smoothing (standard formula) — a full series aligned to `bars`,
   same recurrence as the desk-ask edge function's get_technicals tool (owner
   request 2026-07-25: show it in the charts workbench crosshair too, per pane,
   at that pane's own bar timeframe, same as %K/%D already do). */
/* No movement at all (no gain AND no loss) is NEUTRAL, 50 — never the 100 the
   bare `avgLoss === 0` test gave, which read a flat series as overbought.
   Only gains and no losses is 100. Same rule in desk-ask's get_technicals and
   desk-cron-ask's rsiLatest (owner 2026-11-05: "fix it"). */
function rsiOf(avgGain, avgLoss) {
  if (avgLoss === 0) return avgGain === 0 ? 50 : 100;
  return 100 - 100 / (1 + avgGain / avgLoss);
}

function rsiSeries(bars, len = 14) {
  const c = bars.c, n = c.length;
  const out = new Array(n).fill(null);
  if (n <= len) return out;
  let avgGain = 0, avgLoss = 0;
  for (let i = 1; i <= len; i++) {
    const diff = c[i] - c[i - 1];
    if (diff >= 0) avgGain += diff; else avgLoss -= diff;
  }
  avgGain /= len; avgLoss /= len;
  out[len] = rsiOf(avgGain, avgLoss);
  for (let i = len + 1; i < n; i++) {
    const diff = c[i] - c[i - 1];
    avgGain = (avgGain * (len - 1) + Math.max(diff, 0)) / len;
    avgLoss = (avgLoss * (len - 1) + Math.max(-diff, 0)) / len;
    out[i] = rsiOf(avgGain, avgLoss);
  }
  return out;
}

/* ── mode resolution + public loaders (live mode) ──────────────────────── */
function resolveMode() {
  const q = new URLSearchParams(location.search);
  if (q.get('demo') === '1') return 'demo';
  return DESK_DB.url ? 'live' : 'demo';
}

async function fetchPublic(path) {
  return deskWithin('file', fetch(path + '?v=' + Date.now(), { cache: 'no-store' }).then(res => {
    if (!res.ok) throw new Error(path + ' → HTTP ' + res.status);
    return res.json();
  }));
}

/* Panel lamp state from a domain's own embedded as-of date (EOD-class data:
   private snapshots). Live feeds use liveLampFor instead. */
function lampFor(asOfIso, now) {
  const ltd = isoDate(lastTradingDay(now || new Date()));
  if (!asOfIso) return { cls: 'lamp--stale', text: 'NO DATA', stamp: '—' };
  const fresh = asOfIso >= ltd;
  return fresh
    ? { cls: 'lamp--eod', text: 'EOD', stamp: fmtUpdated(null, asOfIso) }
    : { cls: 'lamp--stale', text: 'STALE', stamp: fmtUpdated(null, asOfIso) + ' — refresh overdue' };
}

/* Accounts/equity are IBKR END-OF-DAY statements: a session's statement only
   finalizes after that session closes and rolls overnight, so "yesterday's
   close during today's session" is the freshest data that EXISTS — not stale
   (owner ruling 2026-07-15). Fresh if the statement is within the normal
   one-trading-day roll lag; STALE only if it falls further behind (the sync
   genuinely stopped). The stamp shows the REAL sync time (created_at, local
   zone) and which session the figures run through — the account snapshot has no
   intraday clock, so this replaces the misleading bare "STALE". */
function accountsLampFor(asOfIso, syncedAtIso, now) {
  if (!asOfIso) return { cls: 'lamp--stale', text: 'NO DATA', stamp: '—' };
  const n = now || new Date();
  const ltd = lastTradingDay(n);
  const prevTd = tradingDayOnOrBefore(new Date(ltd.getFullYear(), ltd.getMonth(), ltd.getDate() - 1));
  const fresh = asOfIso >= isoDate(prevTd);   /* allow the overnight-roll lag */
  /* "Accounts synced" (not "Last updated" — owner request 2026-07-22): this
     stamp sits directly under the MARKETS-labeled masthead cluster, which now
     ALSO reads "Last updated" — identical wording on two different things
     reads as one duplicated stamp. Same sync clock · statement-day content,
     distinct label. */
  /* Same comma grammar + bare Pacific clock as the panel stamps (owner format
     2026-07-28), minus any delay clause: this is a daily IBKR statement, not a
     ticking price, so "delayed by N minutes" would be meaningless here. */
  const parts = [syncedAtIso ? fmtClockBare(syncedAtIso) : '', fmtShortDate(asOfIso)].filter(Boolean);
  const stamp = parts.length ? 'Accounts synced ' + parts.join(', ') : '';
  const token = ibkrTokenNote(n, fresh);
  return fresh
    ? { cls: 'lamp--eod', text: 'EOD', stamp: stamp + (token ? ' — ' + token : ''), alert: !!token }
    : { cls: 'lamp--stale', text: 'STALE', stamp: stamp + ' — ' + (token || 'sync overdue'), alert: !!token };
}

/* What the Accounts stamp says about the IBKR access token (owner 2026-12-25): '' until IBKR_TOKEN_WARN_DAYS before
   its day, then "expires"; "expired" only once the day has come AND the balances have really stopped, because the date
   is typed by hand and balances still arriving prove the token works. */
function ibkrTokenNote(now, fresh) {
  const days = Math.round((Date.parse(IBKR_TOKEN_EXPIRES) - Date.parse(isoDate(ptCalendarDay(now)))) / 86400000);
  if (!(days <= IBKR_TOKEN_WARN_DAYS)) return '';   /* also an unreadable date (NaN): no warning rather than a false one */
  return days <= 0 && !fresh
    ? 'IBKR access expired, renew the token'
    : 'IBKR access expires ' + fmtShortDate(IBKR_TOKEN_EXPIRES) + ', renew the token';
}

/* How long a request may take before the page says no answer came (design.md → "Every press answers at once"): ONE limit
   for the whole app, and a longer one only for slow work, by the last part of the address. A question to Ask is an AI run
   the server gives 350 s. Milliseconds. */
const DESK_WAIT = { usual: 30_000, 'desk-ask': 400_000 };
/* What to do when the answer to a call that had been given up lands after all: name (as above) → (answer, body) => …,
   filled by shell/poller.js. An act that must do more than read its panel again does it itself (deskLate, core/busy.js). */
const DESK_LATE = {};
const deskLateRan = {};
/* A late answer to a read, kept a moment for the panel that reads again (DESK_LATE): it gets this one instead of asking a slow server
   once more. Never one asked for before the last thing that changes what the desk holds (`deskWrote`). Key: the call and its body, less `force`. */
const deskKept = new Map(), deskNewest = new Map();   /* deskNewest: when the newest answer drawn to each read was asked for; an older one that comes late is left alone */
let deskWrote = 0;
const DESK_READS = /^rpc:desk_(get_|sim_list|chat_history|login)|^(?!rpc:|desk-ask)/;
const deskKeptKey = (key, body) => key + ' ' + JSON.stringify({ ...body, force: undefined, pin: body.pin ? 1 : undefined });
const deskOwed = new Set();   /* { key, at } for each call past its limit whose answer has still not come */
/* `work` within its limit. Past it this rejects with `noAnswer: true` and `late`, the promise of the answer. The request
   itself is NOT aborted: the server may be doing what it was asked, and the answer is still wanted. */
function deskWithin(key, work, body) {
  const name = key.split(':')[0], asked = Date.now(), read = body && DESK_READS.test(key) ? deskKeptKey(key, body) : '';
  return new Promise((resolve, reject) => {
    let over = null;
    const settled = () => { deskOwed.delete(over); if (DESK_LATE['*']) DESK_LATE['*'](); };
    const timer = setTimeout(() => {
      over = { key, at: Date.now() };
      deskOwed.add(over);
      reject(Object.assign(new Error(key + ': no answer'), { noAnswer: true, late: work }));
    }, DESK_WAIT[key] || DESK_WAIT[name] || DESK_WAIT.usual);
    work.then(out => {
      clearTimeout(timer);
      if (over) settled();
      const good = !!out && out.ok !== false, old = asked < (deskNewest.get(read) || 0);
      if (read && good && !old) deskNewest.set(read, asked);
      if (!over) { resolve(out); return; }
      if (!good || old) return;
      const land = DESK_LATE[key] || DESK_LATE[name];
      if (!land) return;
      if (read && asked > deskWrote) {
        /* drawn from `deskKept`. Only the charts' bars can go round: a symbol's window reads two kinds at once, each late one asking for both */
        if (name === 'quote-proxy' && Date.now() - (deskLateRan[read] || 0) < 120_000) return;
        deskLateRan[read] = Date.now();
        deskKept.set(read, out);
        setTimeout(() => { if (deskKept.get(read) === out) deskKept.delete(read); }, 10_000);
      }
      Promise.resolve().then(() => land(out, body || {})).catch(e => console.warn('Late answer: ' + key, e && e.message));
    }, e => { clearTimeout(timer); if (over) settled(); else reject(e); });
  });
}
/* One backend call, answer and all, within its limit: `read` turns the response into the answer. */
function deskCall(path, body, read, extra) {
  const name = path.split('/').pop(), sub = body.action || body.universe;
  const key = path.includes('/rpc/') ? 'rpc:' + name : name + (sub ? ':' + sub : '');
  const kept = body.force ? null : deskKept.get(deskKeptKey(key, body));
  if (kept) return Promise.resolve(kept);
  const work = deskPost(path, body, extra).then(read), wrote = () => { deskWrote = Date.now(); deskKept.clear(); };   /* a read still out may have been answered before it */
  if (!DESK_READS.test(key)) { wrote(); work.then(wrote, wrote); }
  return deskWithin(key, work, body);
}
/* The one request every desk backend call shares (RPC and edge function alike):
   POST JSON with the public anon key as apikey and bearer; only deskCall uses it. `body` is the object to serialise (an
   `undefined` member is dropped by JSON.stringify, which is why S30's
   expected_version is sent as an explicit null); `extra` adds fetch options
   (deskAsk's abort `signal`). */
function deskPost(path, body, extra) {
  return fetch(DESK_DB.url + path, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      apikey: DESK_DB.anonKey,
      authorization: 'Bearer ' + DESK_DB.anonKey,
    },
    body: JSON.stringify(body),
    ...extra,
  });
}

/* Auth: PIN-validated Supabase RPCs (SECURITY DEFINER, anon-only EXECUTE).
   Plain POSTs via deskPost — no client library needed for /rest/v1/rpc. `extra`
   merges additional named args into the RPC body (e.g. desk_save_system_prompt's
   new_content) alongside pin. */
function deskRpc(fn, pin, extra) {
  return deskCall('/rest/v1/rpc/' + fn, { pin, ...(extra || {}) }, res => {
    if (!res.ok) throw new Error(fn + ' → HTTP ' + res.status);
    return res.json();
  });
}
/* The PIN this TAB holds (sessionStorage 'desk_pin', written by the unlock), or null. The watchlist calls read it
   themselves (2026-11-16, desk_029): every caller of theirs predates the PIN and passes null. */
function deskTabPin() {
  try { return sessionStorage.getItem('desk_pin') || null; } catch { return null; }
}
/* The PIN RPCs whose panel only needs "did it work": anything but an `ok:true`
   reply — a refusal, a non-OK status, bad JSON, a rejected fetch — is
   `{ok:false}`; one that ran past its limit also says so (`noAnswer`, `late`: the act may have been done). */
async function deskRpcOk(fn, pin, extra) {
  try { const out = await deskRpc(fn, pin, extra); return out && out.ok ? out : { ok: false }; }
  catch (e) { return deskFailed(e); }
}
/* A save the server refuses when what the window read is no longer what is stored (desk_031): `changed` is then its answer,
   what is stored now included; false on any other failure. */
async function deskSaved(fn, pin, extra) {
  try { const out = await deskRpc(fn, pin, extra); return out && out.ok ? out : { ok: false, changed: out && out.error === 'changed' ? out : false }; }
  catch (e) { return { ...deskFailed(e), changed: false }; }
}
/* A failed call as an answer. `lost`: nothing the server said, so the act may have been done; pressed again, the page looks
   first (design.md → "Pressing again after the act did go through says it is done"), or the server knows the press (desk_031). */
function deskFailed(e) { return e && e.noAnswer ? { ok: false, lost: true, noAnswer: true, late: e.late } : { ok: false, lost: true }; }
async function deskLogin(pin) { return deskLoginRead(await deskRpc('desk_login', pin)); }
function deskLoginRead(out) {
  if (out && out.ok) return out;
  /* desk_026: 10 wrong PINs in an hour lock EVERY PIN door, the right PIN included, for an hour. A lock is not a
     verdict on this PIN — `locked` tells the boot path not to forget a stored one for it. */
  if (out && typeof out.locked_until === 'string') return { ok: false, locked: true, lockedUntil: out.locked_until, error: deskLockedText(out.locked_until) };
  return { ok: false, error: 'PIN not recognized — try again.' };
}
/* desk_027 (owner 2026-11-11, PIN hardening fix 2): the owner changes the desk PIN to a passphrase of 16 to 200
   characters. The server decides everything (a wrong current PIN is a counted miss, a lock refuses it, only the owner
   may, the length and the rest); this only turns its answer into {ok:true} or {ok:false, error}. A failed CALL (no
   answer, a non-OK status) is `unknown`, never "not changed": the database may have committed the change and the reply
   been lost on the way back (Codex P2, PR #366) — the caller finds out which (submitPinChange). */
async function deskChangePin(pin, newPin) {
  let out;
  try { out = await deskRpc('desk_change_pin', pin, { new_pin: newPin }); }
  catch (e) { return { ...deskFailed(e), unknown: true }; }
  if (out && out.ok === true) return { ok: true };
  if (out && typeof out.locked_until === 'string') return { ok: false, locked: true, error: deskLockedText(out.locked_until) };
  if (out && typeof out.error === 'string' && out.error) return { ok: false, error: out.error };
  return { ok: false, error: 'The current PIN or passphrase is not right.' };
}
function deskLockedText(iso) {
  const t = fmtClock(iso);
  return 'Too many wrong PINs — the desk is locked' + (t ? ' until ' + t : ' for an hour') + '. Try again then.';
}

/* The desk PIN is kept for THIS TAB only (owner 2026-11-11, PIN hardening fix 3: "stop keeping
   the PIN in localStorage"). sessionStorage 'desk_pin' is the working copy every reader in the page's scripts
   uses; it survives a reload of the tab and dies with it. The device copy that 2026-10-04 added
   ('desk_pin_device_v1' in localStorage, shared by every page on akyachtsman.github.io) is RETIRED:
   nothing writes it, and boot wipes any copy an earlier version left behind (deskPinDeviceWipe).
   Never bring it back without the owner. */
const DESK_PIN_DEVICE_KEY = 'desk_pin_device_v1';   /* retired 2026-11-11 — only ever removed */
function deskPinDeviceWipe() {
  try { localStorage.removeItem(DESK_PIN_DEVICE_KEY); } catch { /* storage blocked: nothing to wipe */ }
}
function deskPinForget() {
  try { sessionStorage.removeItem('desk_pin'); sessionStorage.removeItem('desk_pin_at'); } catch { /* private mode */ }
  deskPinDeviceWipe();
}
/* Simulated trades (desk_028, owner 2026-11-15). PIN RPCs, owner only; a server row is snake_case and becomes the
   client shape here. Anything but an `ok:true` reply is {ok:false, error}. Nothing here is money the owner holds. */
function deskSimRow(r) {
  if (!r || typeof r !== 'object') return null;
  const n = v => (v == null || v === '' ? null : Number(v));
  return { id: String(r.id), sym: String(r.sym || ''), side: r.side === 'sell' ? 'sell' : 'buy', qty: n(r.qty), mult: n(r.mult) || 1,
    entry: n(r.entry), note: typeof r.note === 'string' ? r.note : '', openedAt: r.opened_at || null, snap: r.snap || null,
    closedAt: r.closed_at || null, exit: n(r.exit), exitSnap: r.exit_snap || null,
    partOf: r.part_of == null || r.part_of === '' ? null : String(r.part_of) };   /* a part sold out of that trade (desk_030) */
}
async function deskSimList(pin) {
  const out = await deskRpcOk('desk_sim_list', pin);
  if (!out.ok) return { ok: false, error: 'Could not read the simulated trades.' };
  return { ok: true, trades: (Array.isArray(out.trades) ? out.trades : []).map(deskSimRow).filter(t => t && t.sym) };
}
/* A write that failed, in words. Its answer lost, it may have been done: `again` = what pressing again does about that. */
const SIM_CHECKS = 'press again and the page checks first.', SIM_ONCE = 'pressing again does no harm.';
function deskSimFailed(out, error, again) {
  return out.lost ? { ...out, error: (out.noAnswer ? 'No answer came.' : 'Could not reach the desk.') + ' It may have gone through all the same: ' + again } : { ok: false, error };
}
/* `press`: the id of the press (desk_031). One the server has seen before is answered as done, and nothing is written twice. */
async function deskSimOpen(pin, press, t) {
  const out = await deskRpcOk('desk_sim_open_once', pin, { p_press: press, p_sym: t.sym, p_side: t.side, p_qty: t.qty, p_mult: t.mult, p_entry: t.entry,
    p_note: t.note || '', p_snap: t.snap || null });
  return out.ok ? { ok: true, id: out.id } : deskSimFailed(out, 'The trade was not saved.', SIM_ONCE);
}
async function deskSimClose(pin, id, exit, exitSnap) {
  const out = await deskRpcOk('desk_sim_close', pin, { p_id: Number(id), p_exit: exit, p_exit_snap: exitSnap || null });
  return out.ok ? { ok: true } : deskSimFailed(out, 'The trade was not closed.', SIM_CHECKS);
}
/* Sell `qty` of an open trade (desk_030, owner 2026-12-25): the part becomes its own closed row, the rest stays open.
   `seen` = what the trade held on this screen: refused as `changed` when that is no longer so (desk_031). */
async function deskSimClosePart(pin, press, id, seen, qty, exit, exitSnap) {
  const out = await deskSaved('desk_sim_part_once', pin, { p_press: press, p_id: Number(id), p_seen_qty: seen, p_qty: qty, p_exit: exit, p_exit_snap: exitSnap || null });
  return out.ok ? { ok: true, id: out.id == null ? null : String(out.id) } : { ...deskSimFailed(out, 'The part was not sold.', SIM_ONCE), changed: out.changed };
}
async function deskSimRemove(pin, id) {
  const out = await deskRpcOk('desk_sim_remove', pin, { p_id: Number(id) });
  return out.ok ? { ok: true } : deskSimFailed(out, 'The trade was not removed.', SIM_CHECKS);
}
/* Unlocking keeps the PIN for THIS TAB and the moment it was unlocked: the desk locks itself an hour later (owner
   2026-11-15, "time out after an hour"). A PIN stored without a time (an earlier version) counts as expired. */
function deskPinKeep(pin) {
  try { sessionStorage.setItem('desk_pin', pin); sessionStorage.setItem('desk_pin_at', String(Date.now())); return true; }
  catch { return false; }
}
async function deskGetDashboard(pin) {
  const out = await deskRpc('desk_get_dashboard', pin);
  return out && out.ok ? out : null;
}

/* Ask-the-desk conversation memory (desk_008): PIN-gated SECURITY DEFINER RPCs.
   History returns a jsonb array of prior exchanges (oldest→newest); clear wipes
   all stored history for the desk. Both fail soft — memory is best-effort — but
   a failed read is `null`, NOT `[]`: an empty array means "no history" and the
   thread would read that way for a fault (the caller says so out loud). */
async function deskChatHistory(pin) {
  try { const out = await deskRpc('desk_chat_history', pin); return Array.isArray(out) ? out : null; }
  catch { return null; }
}
async function deskChatClear(pin) {
  try { return await deskRpc('desk_chat_clear', pin); }
  catch (e) { return deskFailed(e); }
}

/* Ask-the-desk system prompt (desk_009): PIN-gated read/write of the full
   text desk-ask sends the model as `system` on every call — the owner's
   self-service alternative to asking Claude Code to edit and redeploy
   supabase/functions/desk-ask/index.ts. */
function deskGetSystemPrompt(pin) { return deskRpcOk('desk_get_system_prompt', pin); }
function deskSetSystemPrompt(pin, seen, content) { return deskSaved('desk_save_system_prompt', pin, { seen_content: seen, new_content: content }); }

/* The model that answers Ask-the-desk (desk_021; owner request 2026-10-14). ASK_MODELS is the list the
   panel offers, cheapest first. It is the SAME list, in the SAME ORDER, as the CHECK in
   supabase/migrations/desk_021_ask_model_tier.sql and TIER_IDS in supabase/functions/desk-ask/index.ts
   — tools/ask-model-parity.mjs (run by S69) fails if any of the three drifts. A switch that offers a
   model the server refuses, or hides one it accepts, is the bug that check exists for.
   The read answers `{ok:true, model:'…'}`, `{ok:true, model:null}` (readable, nothing stored) or
   `{ok:false}` (refused, or the call failed — the owner's PIN is the only one that reads it); the three
   are different facts and the panel must never show one as another. The write answers `{ok:true,
   model}` with the model the SERVER stored, or `{ok:false, error?}`. */
const ASK_MODELS = [
  { id: 'claude-haiku-5-5', label: 'Haiku 5.5' },
  { id: 'claude-sonnet-5-5', label: 'Sonnet 5.5' },
  { id: 'claude-opus-5-5', label: 'Opus 5.5' },
];
/* The provider reports what ANSWERED, which can carry a date suffix the allow-list does not
   ('claude-haiku-5-5-20260301'), so a label is found by exact id first, then by id-plus-dash prefix;
   anything else is shown as the raw id rather than guessed at. */
function askModelLabel(id) {
  const s = typeof id === 'string' ? id : '';
  if (!s) return '';
  const hit = ASK_MODELS.find(m => s === m.id) || ASK_MODELS.find(m => s.startsWith(m.id + '-'));
  return hit ? hit.label : s;
}
async function deskGetAskModel(pin) { const { lost, ...out } = await deskRpcOk('desk_get_ask_model', pin); return out; }   /* a read: there is no act to look for */
function deskSetAskModel(pin, model) { return deskRpcOk('desk_set_ask_model', pin, { new_model: model }); }

/* desk_017: the scheduled-ask roster. It lives in the DATABASE, not
   localStorage, because pg_cron — not this page — is what fires it: the desk
   has to wake ITSELF at 8am, which a setInterval in a closed tab cannot do.
   The write is an upsert-by-id, so each row's `lastRunAt` timer survives an
   unrelated edit; `id` is therefore load-bearing and must be sent back
   unchanged for every row that already exists. */
function deskGetAskSchedule(pin) { return deskRpcOk('desk_get_ask_schedule', pin); }
function deskSetAskSchedule(pin, seen, rows) { return deskSaved('desk_save_ask_schedule', pin, { seen_rows: seen, new_rows: rows }); }

/* An edge function's reply as its object, whatever the status; no object at all is a failure. */
function deskJson(name) {
  return async res => {
    const out = await res.json().catch(() => null);
    if (!out) throw new Error(name + ' → HTTP ' + res.status);
    return out;
  };
}
/* Ask-the-desk: PIN-gated agentic Claude assistant (memory replay + web research
   + live get_quote). The Anthropic key lives only in the edge function's
   secrets (FR-D1); the answer carries a sources[] array of web citations. */
/* `signal` (owner request 2026-08-01) lets the caller abort a question in
   flight. It severs THIS BROWSER's wait only — desk-ask runs to completion on
   the server regardless, so the Claude quota for the run is spent either way
   and the exchange still reaches desk_chat_memory. runAsk() says so in the
   thread rather than letting a cancelled question reappear unexplained on the
   next reload. Stopping the server run needs a desk-ask change and a deploy. */
/* `verify` arms the server's grounding check for THIS question only (owner
   request 2026-08-05). It is a flag rather than text appended to the question,
   so nothing about the request plumbing ends up inside the question the model
   reads or the history it replays.
   `pin` may be absent: the OPEN question (owner ruling 2026-10-04). Then NO pin key is
   sent at all — the body says what the call is — and the server answers an
   anonymous visitor: counted against a daily cap, nothing saved, no accounts, no verify. */
async function deskAsk(pin, question, context, signal, verify) {
  /* {ok:true, answer, sources, …} | {ok:false, error, …}. The body is returned WHOLE: for the owner it also carries
     `model` and `tierSource` (desk_021 — the proof under an answer), which this function must never rebuild away. */
  return deskCall('/functions/v1/desk-ask', { ...(pin ? { pin } : {}), question, context, verify: verify === true }, deskJson('desk-ask'), { signal });
}

/* Quote-proxy: OHLC for ANY ticker, fetched server-side through the pipeline's
   free-source chain (Stooq → Yahoo; Yahoo for intraday). No PIN — the function
   is origin-guarded instead (owner ruling 2026-07-14); anyone on the site can
   chart any symbol. Free-tier quotes — near-real-time US, delayed elsewhere. */
/* prepost (intraday only) widens the fetch to the 4:00am–8:00pm ET extended
   session; every bar then carries series.x — 0 regular, 1 pre/post. */
/* `opts.force` bypasses quote-proxy's warm-instance cache, mirroring the `force`
   the desk-* feeds already take — the masthead "Refresh now" button has to reach
   every cache on the path, or the one it misses is the number the owner is
   staring at. */
async function deskQuote(symbol, kind, prepost, opts) {
  return deskCall('/functions/v1/quote-proxy', {
    symbol, kind: kind || 'daily', prepost: prepost === true,
    ...(opts && opts.force ? { force: true } : {}),
  }, deskJson('quote-proxy')); /* {ok:true, symbol, kind, prepost, asOf, series:{t,o,h,l,c,v,x}} | {ok:false, error} */
}

/* Split a series to REGULAR-session bars only (x===1 marks pre/post). Older
   cached payloads predate the x flag — treat a missing flag as regular so a
   warm cache never silently drops bars. */
function regularOnly(s) {
  if (!s || !s.x || !s.x.some(v => v)) return s;
  const out = { t: [], o: [], h: [], l: [], c: [], v: [], x: [] };
  for (let i = 0; i < s.c.length; i++) {
    if (s.x[i]) continue;
    out.t.push(s.t[i]); out.o.push(s.o[i]); out.h.push(s.h[i]);
    out.l.push(s.l[i]); out.c.push(s.c[i]); out.v.push(s.v ? s.v[i] || 0 : 0); out.x.push(0);
  }
  return out;
}

/* A door refused the PIN this tab holds (401: the passphrase was changed elsewhere). The polls would ask with it again
   and again, each a counted miss, and ten in an hour lock the desk for everyone: so the tab forgets it and locks. */
function deskPinRefused() {
  if (deskTabPin() && typeof deskLockNow === 'function') deskLockNow('The PIN this tab held is no longer right — enter it again.');
}

/* Watchlists (owner request 2026-07-29): batched quotes for the owner's
   rosters. The roster itself lives in desk_watchlists and is edited through
   the PIN RPCs; this feed resolves it server-side and returns rows already
   grouped by list, so the panel never fans out per symbol. */
async function deskWatchlist(force, range) {
  /* `range` picks the tile sparkline's window (owner request 2026-07-30).
     The function validates it against its own allowlist, so an unknown token
     degrades to 1d rather than failing the panel. */
  /* The PIN rides along since 2026-11-16: the reply carries the owner's list names and symbols, so desk-watchlist
     refuses a request without it (401, or 429 while the desk is locked). */
  return deskCall('/functions/v1/desk-watchlist', { pin: deskTabPin(), force: force === true, range: range || '1d' }, res => {
    if (res.status === 401) deskPinRefused();
    return deskJson('desk-watchlist')(res);
  }); /* {ok, source, asOf, missing, lists:[{title, rows:[…]}]} */
}

/* PIN-gated roster read/write (desk_010). The panel's edit mode uses these;
   the quote feed above reads the same table server-side. */
/* PIN ONLY on the server since 2026-11-16 (owner: "yes, everything PIN only"; desk_029). From 2026-07-30 to then the
   roster was read and written through anon-callable `_open` RPCs with no PIN at all, so anyone holding the public anon
   key could rewrite it; those two doors are now closed to the browser roles. The PIN doors call the same functions
   once desk_pin_who has accepted the PIN (a wrong one is a counted miss; a locked desk answers {ok:false,
   locked_until}), so the symbol grammar, the 50-list / 2000-symbol caps and the version guard are unchanged. Reading
   takes any desk PIN; WRITING takes the owner's only (the CI test credential is refused with an error).
   `pin` falls back to the tab's PIN: every caller passes null, from the days these doors were open. */
async function deskGetWatchlists(pin) { return deskRpc('desk_get_watchlists_pin', pin || deskTabPin()); }
/* `version` is the roster version read alongside the lists (desk_014). The
   write is a REPLACE-ALL, so naming the version it is replacing is what stops a
   save built from a stale snapshot from deleting a list created since. Always
   pass it: omitting it makes the RPC fall back to last-write-wins, which is how
   the Radar list was silently lost on 2026-08-01. A refusal comes back as
   {ok:false, error:'conflict', version:<current>} — not an exception. */
async function deskSetWatchlists(pin, lists, version) {
  return deskRpc('desk_set_watchlists_pin', pin || deskTabPin(), { new_lists: lists, expected_version: version ?? null });
}

/* ── demo watchlist ────────────────────────────────────────────────────────
   ?demo=1 ONLY (live is real-data-or-nothing). Rows are seeded off the symbol
   itself, so the same ticker always shows the same figures, and are shaped
   exactly like the live payload so renderWatchlist() is shared. */
function symSeed(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return h;
}
/* Approximate trading days behind each timeframe token. Used only to shape the
   demo walk — the live feed gets a genuinely longer series from Yahoo, and the
   demo has to move like it or the new control reads as broken under ?demo=1. */
const DEMO_WL_SPAN = { '1d': 1, '1mo': 21, '3mo': 63, '6mo': 126, '1y': 252, '2y': 504, '5y': 1260 };

function buildDemoWatchlist(lists, tf) {
  /* A random walk's spread grows with √t, so a 1Y line should wander ~16× a
     single day's range — not 252×. Scaling the per-step volatility by √days
     keeps a 5Y demo tile dramatic without going to noise. */
  const span = DEMO_WL_SPAN[tf] || 1;
  const scale = Math.sqrt(span);
  return {
    ok: true,
    source: 'demo',
    asOf: isoDate(lastTradingDay(new Date())),
    /* Mirrors the live payload's echo so the renderer's "is this the window I
       asked for?" check works identically in demo. */
    range: tf || '1d',
    missing: [],
    lists: (lists || []).map(l => ({
      title: l.title,
      /* mirrors the live payload: the complete saved order, so the renderer's
         position maths is the same in demo as it is live */
      symbols: (l.symbols || []).slice(),
      rows: (l.symbols || []).map(sym => {
        const r = lcg(symSeed(sym));
        const known = DEMO_WL[sym];
        /* A symbol the demo table doesn't know still renders — seeded off its
           own name — so a newly added ticker never blanks the demo panel. */
        const last = known ? known[1] : Number((20 + r() * 300).toFixed(2));
        const pct = known ? known[2] : Number(((r() - 0.48) * 3).toFixed(2));
        const index = sym.startsWith('^');
        const spread = Math.max(0.01, Number((last * 0.0006).toFixed(2)));
        return {
          sym,
          name: known ? known[0] : sym,
          last, pct,
          /* mirrors the live split: indices carry no extended print */
          ext: !index && r() > 0.5,
          index,
          bid: index ? null : Number((last - spread).toFixed(2)),
          ask: index ? null : Number((last + spread).toFixed(2)),
          vol: index ? Math.round(r() * 5_000) : Math.round(r() * 4_000_000),
          at: null,
          /* The window's shape — a seeded walk landing exactly on `last`.
             At 1D it opens at the implied prior close so the line agrees with
             the pill's direction, exactly as the live one does. Over a longer
             window that anchor is meaningless (the pill still measures ONE
             day), so the line opens at a seeded distance instead — far enough
             back to look like a year, still ending where the price is. */
          spark: walk(
            symSeed(sym) ^ 0x5f5f,
            span === 1 ? last / (1 + pct / 100) : last / (1 + (r() - 0.42) * 0.05 * scale),
            0, 0.006 * scale, 24, last,
          ).map(v => Number(v.toFixed(4))),
        };
      }),
    })),
  };
}

/* The demo tile's own price, derived exactly as buildDemoWatchlist derives it.
   Shared rather than duplicated because the detail window has to LAND ON the
   number the tile shows — a chart whose last candle disagrees with the tile
   that opened it reads as two different quotes for one symbol. */
function demoWlQuote(sym) {
  const r = lcg(symSeed(sym));
  const known = DEMO_WL[sym];
  const last = known ? known[1] : Number((20 + r() * 300).toFixed(2));
  const pct = known ? known[2] : Number(((r() - 0.48) * 3).toFixed(2));
  return { name: known ? known[0] : sym, last, pct, index: sym.startsWith('^') };
}

/* ?demo=1 OHLC bars for the detail window (owner request 2026-08-06). Live is
   real-data-or-nothing and fetches quote-proxy; this exists so the demo suite
   can exercise the window on ANY watchlist ticker, not just the ten in
   DEMO_CHART_SYMBOLS — the panel's rosters are far wider than that, and a
   detail window that opened blank on most tiles would hide exactly the faults
   the demo mode is there to surface.

   Seeded off the symbol, so a ticker always draws the same chart, and walked
   BACKWARD from the tile's own `last` so the final candle closes on it. At 1D
   the series opens at the implied prior close, matching the tile's pill; over a
   longer window that anchor is meaningless (the pill still measures one day),
   so it opens a seeded distance away instead. */
function buildDemoDetailBars(sym, tf) {
  const span = DEMO_WL_SPAN[tf] || 1;
  const scale = Math.sqrt(span);
  const { last, pct } = demoWlQuote(sym);
  /* 1D is an intraday session: ~78 five-minute bars, not one daily candle. */
  const n = span === 1 ? 78 : Math.min(span, 260);
  const start = span === 1 ? last / (1 + pct / 100) : last / (1 + (lcg(symSeed(sym) ^ 0x9e3d)() - 0.42) * 0.05 * scale);
  const vol = span === 1 ? 0.0016 : 0.006 * Math.sqrt(span / n);
  const closes = walk(symSeed(sym) ^ 0x5f5f, start, 0, vol, n, last);
  const rnd = lcg(symSeed(sym) ^ 0x2b7f);
  const t = span === 1
    ? closes.map((_, i) => 'T' + i)                    /* intraday slots — labelled by the caller */
    : tradingISODates(n, lastTradingDay(new Date()));
  const s = { t, o: [], h: [], l: [], c: [], v: [] };
  for (let i = 0; i < n; i++) {
    const close = closes[i];
    const prev = i === 0 ? start : closes[i - 1];
    const open = prev * (1 + (rnd() - 0.5) * vol * 0.6);
    const hi = Math.max(open, close) * (1 + rnd() * vol * 0.7);
    const lo = Math.min(open, close) * (1 - rnd() * vol * 0.7);
    s.o.push(+open.toFixed(2)); s.h.push(+hi.toFixed(2));
    s.l.push(+lo.toFixed(2)); s.c.push(+close.toFixed(2));
    s.v.push(Math.round((0.4 + rnd()) * (span === 1 ? 120_000 : 3_000_000)));
  }
  /* The walk lands on `last` by construction; force the final close so rounding
     cannot leave the chart a cent off the tile that opened it. */
  s.c[n - 1] = last;
  s.h[n - 1] = Math.max(s.h[n - 1], last);
  s.l[n - 1] = Math.min(s.l[n - 1], last);
  return s;
}
/* [name, last, day%] per symbol — demo only. Seeded from a real session so the
   demo panel reads like a plausible desk instead of noise; live rows carry
   Yahoo's own name and price. Public market data, no holdings implied. */
const DEMO_WL = {
  '^VIX': ['CBOE Volatility Index', 18.21, -2.46], UUP: ['Invesco DB USD Index Bullish', 28.57, -0.03],
  TLT: ['iShares 20+ Year Treasury Bond', 84.17, -0.08], SPY: ['SPDR S&P 500 ETF Trust', 743.62, 0.37],
  SPYD: ['SPDR Portfolio S&P 500 High Div', 50.52, -0.04], SPYG: ['SPDR Portfolio S&P 500 Growth', 114.64, 0.38],
  DDM: ['ProShares Ultra Dow30', 66.22, -0.24], DIA: ['SPDR Dow Jones Industrial Avg', 527.57, 0.13],
  QQQ: ['Invesco QQQ Trust Series 1', 679.39, 0.58], IWM: ['iShares Russell 2000 ETF', 294.43, 0.36],
  EEM: ['iShares MSCI Emerging Markets', 62.99, 1.01], FXI: ['iShares China Large-Cap ETF', 35.70, 0.14],
  'BRK.B': ['Berkshire Hathaway Inc Cl B', 512.25, -0.02], INDA: ['iShares MSCI India ETF', 49.35, -0.06],
  JPXN: ['iShares JPX-Nikkei 400 ETF', 96.45, -0.22], FLCH: ['Franklin FTSE China ETF', 21.64, 0.09],
  GLD: ['SPDR Gold Shares', 369.18, -0.05], SPYV: ['SPDR Portfolio S&P 500 Value', 62.76, -0.02],
  SOXL: ['Direxion Daily Semi Bull 3X', 112.23, 2.46], BX: ['Blackstone Inc', 133.97, 0.05],
  IEF: ['iShares 7-10 Year Treasury Bond', 93.54, -0.02], BN: ['Brookfield Corp', 42.31, -0.14],
  VIG: ['Vanguard Dividend Apprec ETF', 241.67, -0.03], AGG: ['iShares Core US Aggregate Bond', 98.08, 0.16],
  SHY: ['iShares 1-3 Year Treasury Bond', 81.93, -0.01], VTI: ['Vanguard Total Stock Mkt ETF', 367.19, 0.33],
  BLK: ['BlackRock Inc', 1097.86, 0.03], ARKQ: ['ARK Autonomous Tech & Robotics', 113.59, 0.00],
  TLH: ['iShares 10-20 Year Treasury', 98.30, 0.02], CMF: ['iShares California Muni Bond', 56.73, -0.02],
  JOET: ['Virtus Terranova US Qual Mom', 45.53, 0.00], ARKK: ['ARK Innovation ETF', 72.70, 0.35],
  IGV: ['iShares Expanded Tech-Software', 91.80, 0.02], BUG: ['Global X Cybersecurity ETF', 37.39, -0.29],
  XLK: ['Technology Select Sector SPDR', 172.79, 0.99], XLV: ['Health Care Select Sector SPDR', 167.44, 0.11],
  XLB: ['Materials Select Sector SPDR', 52.34, 0.00], XLE: ['Energy Select Sector SPDR', 58.10, 0.92],
  XLI: ['Industrial Select Sector SPDR', 182.52, 0.02], XLF: ['Financial Select Sector SPDR', 57.55, -0.09],
  SMH: ['VanEck Semiconductor ETF', 534.34, 0.90],
  /* the strip's own categories, seeded 2026-07-29 with the same lists. Without
     an entry here a symbol falls back to a name-seeded price, which reads fine
     for an ETF but absurd for an index (^GSPC at 80). Each row the demo market
     strip also carries takes the STRIP's figure verbatim, so the two adjacent
     surfaces never contradict each other on the same ticker. The rows above are
     a separate, older seed — the owner's own pasted session — and differ from
     the strip on 17 shared tickers; left alone rather than rewriting figures
     that came from a real broker table. So the agreement claimed here holds for
     the rows added below, not for DEMO_WL as a whole. */
  '^GSPC': ['S&P 500', 6318.42, 0.54], '^IXIC': ['Nasdaq Composite', 23104.88, 0.81],
  '^RUT': ['Russell 2000', 2438.60, -0.33], '^DJI': ['Dow Jones Industrial Average', 44912.30, 0.12],
  '^TNX': ['CBOE 10-Year Treasury Yield', 4.31, 1.18],
  'DX-Y.NYB': ['US Dollar Index', 104.28, -0.12],
  'BTC-USD': ['Bitcoin USD', 64216.00, -0.77], 'GC=F': ['Gold Feb 26', 2634.50, 0.31],
  XLC: ['Communication Svcs Sel SPDR', 108.70, 0.55], XLY: ['Consumer Discret Sel SPDR', 224.60, 0.83],
  XLP: ['Consumer Staples Sel SPDR', 82.40, -0.06], XLU: ['Utilities Select Sector SPDR', 81.20, 0.41],
  XLRE: ['Real Estate Select Sector SPDR', 41.30, 0.24],
  KRE: ['SPDR S&P Regional Banking ETF', 62.80, 0.66], SLV: ['iShares Silver Trust', 30.15, 0.88],
};

/* Extra map universes (Crypto/Futures/World): delayed quotes fetched on
   demand through the desk-maps edge function (fixed server-side roster, no
   PIN — public data; owner ruling 2026-07-13 replaced the nightly batch). */
async function deskMaps() {
  return deskCall('/functions/v1/desk-maps', {}, deskJson('desk-maps')); /* {ok:true, asOf, generatedAt, cuts:{crypto|futures|world}} | {ok:false, error} */
}

/* Public live feeds (retire-nightly-pipeline Group A): each desk-* edge
   function replaces one committed data/*.json snapshot with the same shape
   plus {ok, generatedAt}. Anon-callable, fixed upstreams server-side. */
async function deskFeed(name, params) {
  return deskCall('/functions/v1/' + name, params || {}, async res => {
    const out = await res.json().catch(() => null);
    if (!out || !out.ok) throw new Error(name + ' → ' + (out && out.error ? out.error : 'HTTP ' + res.status));
    return out;
  });
}

/* ── Layers Heat Map feed (step 2; specs/layers-heat-map/LAYERS_HEAT_MAP.md section 13) ─────────
   desk-layers answers either the newest complete payload as GZIP BYTES (content-type application/octet-stream,
   ~1.6 MB; the page inflates it itself, so nothing depends on a gateway passing a content-encoding through) or, before
   the first daily sweep has finished, a small JSON `{ok, ready:false, done, total}`. Either way the headers say which
   session is wanted (`x-layers-target`) and how far today's sweep has got (`x-layers-done` / `x-layers-total`), and a
   request ADVANCES that sweep, so the page asks again while it is behind. Throws on any failure: the caller keeps its
   last good render (real data or nothing). */
async function deskLayers() { return deskGzFeed('desk-layers', 'x-layers-'); }
/* desk-options (the Strategies Chart's options-market readings, redesign step 2b, 2026-12-09): the same protocol —
   a gzip body once a day's sweep is done, `{ok, ready:false, …}` before, the headers `x-options-target/done/total/
   failed` — and the same promise: it throws on any failure, the caller keeps its last good render. */
async function deskOptions() { return deskGzFeed('desk-options', 'x-options-'); }
/* The two daily sweep feeds share one reader: `name` is the function, `hdr` its header prefix. */
async function deskGzFeed(name, hdr) {
  /* The tab's PIN rides along (2026-12-29): both replies name stocks that are only on the owner's watchlists. Without
     it desk-layers answers the S&P 500 alone and desk-options refuses. */
  const pin = deskTabPin();
  return deskCall('/functions/v1/' + name, pin ? { pin } : {}, res => deskGzRead(name, hdr, pin, res));
}
async function deskGzRead(name, hdr, pin, res) {
  if (pin && res.status === 401) deskPinRefused();
  if (!res.ok) throw new Error(name + ' → HTTP ' + res.status);
  const num = k => { const v = Number(res.headers.get(hdr + k)); return Number.isFinite(v) ? v : null; };
  // `failed`: the server could not move its sweep and served its LAST body anyway — shown, but STALE.
  const out = { target: res.headers.get(hdr + 'target'), done: num('done'), total: num('total'),
    failed: res.headers.get(hdr + 'failed') === '1', payload: null };
  if (/octet-stream/.test(res.headers.get('content-type') || '')) {
    if (typeof DecompressionStream !== 'function') throw new Error(name + ': this browser cannot inflate the feed');
    const text = await new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).text();
    out.payload = JSON.parse(text);
    if (!out.payload || out.payload.ok !== true) throw new Error(name + ': not a payload');
    return out;
  }
  const j = await res.json().catch(() => null);
  if (!j || j.ok !== true) throw new Error(name + ' → ' + (j && j.error ? j.error : 'unreadable reply'));
  return out;
}

/* ── Economy panel feed + demo rows (owner request 2026-09-30) ───────────────
   deskEcon() is the ONE live call: desk-econ answers {ok, generatedAt,
   refreshInSec, range, stale, rows:[…]} (specs/economy-indicators/spec.md §5).
   It goes through deskFeed so the failure mapping is identical — a 502 body
   `{ok:false}`, an unparseable reply and a network error all THROW, and the
   caller keeps its last good render. `range` is one of 1w 1m 3m 6m 1y 5y (the
   function has NO 1D: the finest data that exists is one reading per business
   day or per month). `force` is sent only when true.

   buildDemoEcon() is exclusively for ?demo=1 (live is REAL DATA OR NOTHING) and
   is shaped exactly like the live payload, slicing and thinning included, so
   renderEcon() is one code path. Dates hang off `now` — daily rows end on the
   last trading day, monthly rows on the newest month a release would have
   covered — and the numbers are a seeded walk, so a run is repeatable. */
function deskEcon(range, force) {
  const body = { range };
  if (force === true) body.force = true;
  return deskFeed('desk-econ', body);
}

const ECON_RANGES = ['1w', '1m', '3m', '6m', '1y', '5y'];
const ECON_MAX_POINTS = 120, ECON_MIN_POINTS = 6;   /* mirror desk-econ's MAX_POINTS / MIN_POINTS */
const econShiftMonths = (iso, k) => {
  const y = +iso.slice(0, 4), m = +iso.slice(5, 7) - 1, d = +iso.slice(8, 10);
  const t = y * 12 + m + k, ny = Math.floor(t / 12), nm = t - ny * 12;
  const dim = new Date(Date.UTC(ny, nm + 1, 0)).getUTCDate();
  return ny + '-' + String(nm + 1).padStart(2, '0') + '-' + String(Math.min(d, dim)).padStart(2, '0');
};
const econShiftDays = (iso, k) =>
  new Date(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) + k * 86400000).toISOString().slice(0, 10);

/* The server's thinning rule (first + last + min/max of 59 buckets): every
   point stays a REAL observation and a spike survives. */
function econDownsample(pts, max) {
  const n = pts.length;
  if (n <= max) return pts.slice();
  const keep = new Set([0, n - 1]);
  const buckets = Math.floor((max - 2) / 2), inner = n - 2;
  for (let b = 0; b < buckets; b++) {
    const lo = 1 + Math.floor(b * inner / buckets), hi = 1 + Math.floor((b + 1) * inner / buckets);
    if (hi <= lo) continue;
    let mn = lo, mx = lo;
    for (let i = lo; i < hi; i++) { if (pts[i][1] < pts[mn][1]) mn = i; if (pts[i][1] > pts[mx][1]) mx = i; }
    keep.add(mn); keep.add(mx);
  }
  return [...keep].sort((a, b) => a - b).map(i => pts[i]);
}

/* A series cut to a span the way desk-econ cuts it (and the demo always did): from `last − span` (a week is 7 days, the rest
   are calendar months), and a span holding fewer than ECON_MIN_POINTS readings falls back to the N latest with a note that
   SAYS so (`pointsNote`) — the axis alone would let it read as the span asked for. Shared by the demo rows and the crude-oil
   rows, whose history comes from the quote feed rather than FRED. `series` is [[YYYY-MM-DD, value], …], oldest first. */
function econSpanSlice(series, rk, cadence) {
  const last = series[series.length - 1];
  const start = rk === '1w' ? econShiftDays(last[0], -7) : econShiftMonths(last[0], -{ '1m': 1, '3m': 3, '6m': 6, '1y': 12, '5y': 60 }[rk]);
  let slice = series.filter(([d]) => d >= start), note = null;
  if (slice.length < ECON_MIN_POINTS) { slice = series.slice(-ECON_MIN_POINTS); note = cadence + ' - ' + slice.length + ' latest'; }
  return { start, slice, note };
}

/* [id, label, decimals, cadence, seed, latest value, walk step, mean-reversion].
   Levels sit near the repo's own FRED captures (tools/fixtures/econ) so the demo
   reads like the real desk. Yields walk in whole basis points (2 decimals, as
   Treasury publishes them); the monthly rows are percent. */
const DEMO_ECON_ROWS = [
  ['ust2y',   '2Y Treasury',  2, 'daily',   7211, 4.90, 0.055, 0.004],
  ['ust10y',  '10Y Treasury', 2, 'daily',   7212, 5.22, 0.050, 0.004],
  ['ust20y',  '20Y Treasury', 2, 'daily',   7213, 5.58, 0.048, 0.004],
  ['unrate',  'Unemployment', 1, 'monthly', 7214, 4.1,  0.07,  0.12],
  ['cpi',     'CPI YoY',      1, 'monthly', 7215, 3.4,  0.22,  0.10],
  ['pce',     'PCE YoY',      1, 'monthly', 7216, 3.0,  0.16,  0.10],
  ['corepce', 'Core PCE YoY', 1, 'monthly', 7217, 3.2,  0.13,  0.10],
];
/* [id, label, symbol, seed, latest price, daily volatility, decimals] — the futures rows: crude oil (owner request 2026-10-05) and natural
   gas (2026-10-08; priced to a tenth of a cent, hence 3 decimals). Levels sit near the live futures on the day they were added so the demo
   reads like the real desk. Keep each row's id, symbol and decimals in step with ECON_CRUDE in scripts/panels/economy-feeds.js. */
const DEMO_CRUDE_ROWS = [
  ['wti',   'WTI crude',   'CL=F', 7311, 90.25,  0.018, 2],
  ['ng',    'Natural gas', 'NG=F', 7312, 3.252,  0.030, 3],
];
/* rows whose newest print is "new" in the demo (exercises the NEW chip path) */
const DEMO_ECON_CHANGED = new Set(['ust10y', 'unrate']);

function buildDemoEcon(range, now) {
  const rk = ECON_RANGES.indexOf(range) >= 0 ? range : '3m';
  const at = now || new Date();
  const today = lastTradingDay(at);
  const dailyDates = tradingISODates(1330, today);   /* ~5y of business days */
  /* the newest month a release has covered: CPI/PCE/jobs for month M land in M+1
     (mid-month), so before the 15th the newest reading is two months back */
  const cal = ptCalendarDay(at);
  const back = cal.getDate() >= 15 ? 1 : 2;
  const newestMonth = isoDate(new Date(cal.getFullYear(), cal.getMonth() - back, 1));
  const monthDates = Array.from({ length: 76 }, (_, i) => econShiftMonths(newestMonth, i - 75));
  const rows = DEMO_ECON_ROWS.map(([id, label, dec, cadence, seed, end, step, pull]) => {
    const monthly = cadence === 'monthly';
    /* The demo depicts the FRED path — what live shows whenever Treasury's daily rate has not
       posted or fails its FRED cross-check. FRED posts a daily yield a business day late, so every daily
       row here ends on the trading day BEFORE the last one and every row's source is "fred". (Live, the
       three yields read source "treasury" once Treasury posts the day's rate — the tail went ON
       2026-09-30, owner request.) The as-of date is the honest signal either way. */
    const dates = monthly ? monthDates : dailyDates.slice(0, -1);
    /* a mean-reverting walk, shifted so the newest reading IS `end` (the same trick
       walk() uses multiplicatively; additive here — a yield is a level, not a price) */
    const rnd = lcg(seed), n = dates.length, mean = end;
    const vals = [mean + (rnd() - 0.5) * step * (monthly ? 8 : 40)];
    for (let i = 1; i < n; i++) vals.push(vals[i - 1] + (rnd() - 0.5) * step * 2 + (mean - vals[i - 1]) * (monthly ? pull : pull / 6));
    const shift = end - vals[n - 1];
    /* a published level keeps its publication precision (yields 2dp, unemployment 1dp); a YoY is
       computed, so its points carry 4dp exactly as the function's do and only `value` rounds */
    const level = !monthly || id === 'unrate';
    const series = dates.map((d, i) => [d, Number((vals[i] + shift).toFixed(level ? dec : 4))]);
    const last = series[series.length - 1], prev = series[series.length - 2];
    const { slice, note } = econSpanSlice(series, rk, cadence);
    const row = {
      id, label, unit: '%', decimals: dec, transform: level ? 'level' : 'yoy', cadence,
      value: Number(last[1].toFixed(dec)), prev: Number(prev[1].toFixed(dec)),
      delta: Number((Number(last[1].toFixed(dec)) - Number(prev[1].toFixed(dec))).toFixed(dec)),
      asOf: last[0], prevAsOf: prev[0],
      source: 'fred',
      status: 'ok', changed: DEMO_ECON_CHANGED.has(id), staleSec: null,
      points: econDownsample(slice, ECON_MAX_POINTS),
    };
    if (note) row.pointsNote = note;
    return row;
  });
  /* The futures rows (WTI from 2026-10-05, natural gas from 2026-10-08; Brent was dropped 2026-10-06) sit right after the three yields. Futures
     trade through today, so unlike the FRED-shaped rows these end on the last trading day itself; their source is the quote feed, not FRED. */
  const oil = DEMO_CRUDE_ROWS.map(([id, label, symbol, seed, end, vol, dec]) => {
    const rnd = lcg(seed), n = dailyDates.length, vals = [end * (1 + (rnd() - 0.5) * 0.3)];
    for (let i = 1; i < n; i++) vals.push(vals[i - 1] * (1 + (rnd() - 0.5) * 2 * vol + (end - vals[i - 1]) / end * 0.004));
    const k = end / vals[n - 1];
    const series = dailyDates.map((d, i) => [d, Number((vals[i] * k).toFixed(dec))]);
    const last = series[n - 1], prev = series[n - 2];
    const { slice, note } = econSpanSlice(series, rk, 'daily');
    const row = {
      id, label, unit: '', pre: '$', decimals: dec, transform: 'level', cadence: 'daily', symbol,
      value: last[1], prev: prev[1], delta: Number((last[1] - prev[1]).toFixed(dec)),
      asOf: last[0], prevAsOf: prev[0], source: 'yahoo', status: 'ok', changed: false, staleSec: null,
      points: econDownsample(slice, ECON_MAX_POINTS),
    };
    if (note) row.pointsNote = note;
    return row;
  });
  rows.splice(3, 0, ...oil);
  const iso = at.toISOString();
  return {
    ok: true, generatedAt: iso, fetchedAt: iso, range: rk, refreshInSec: 900, phase: 'quiet',
    stale: false, staleSec: null, roster: { source: 'demo', count: rows.length, dropped: 0 }, rows,
  };
}

/* ── 1D for the yields: an intraday series ───────────────────────────────────────────────────────────────────
   etWallToMs turns a NEW YORK wall-clock instant ('YYYY-MM-DD' + minutes after midnight [+ seconds]) into epoch ms —
   the inverse of etClock(), which is what CNBC's `tradeTime` strings need (they are New York local time with no
   offset). Two refinements settle it across a DST change. buildDemoBars is the demo's twin of the live CNBC bars: a
   seeded 5-minute walk over the last bond session day, 00:00–17:00 ET, ending on the demo row's own level,
   so `?demo=1` draws a 1D chart with no network. Demo only — live never calls it (real data or nothing). */
function etWallToMs(iso, minutes, seconds) {
  const want = Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) + minutes * 60000;
  let t = want;
  for (let i = 0; i < 2; i++) {
    const c = etClock(new Date(t));
    t += want - (Date.parse(c.date + 'T00:00:00Z') + c.minutes * 60000);
  }
  return t + (seconds || 0) * 1000;
}
function buildDemoBars(id, now, sessions) {
  const row = DEMO_ECON_ROWS.find(r => r[0] === id);
  if (!row) return [];
  /* the last day the BOND session ran: NYSE's trading days minus Columbus Day and Veterans Day (BOND_ONLY_HOLIDAYS) — the demo must
     not draw a full session, captioned as one, on a day the yields do not trade (Codex, PR #301) */
  let d = lastTradingDay(now || new Date());
  while (BOND_ONLY_HOLIDAYS.has(isoDate(d))) d = tradingDayOnOrBefore(new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1));
  const day = isoDate(d);
  /* 00:00 → 17:00 ET: CNBC's real chart carries the OVERNIGHT bond session (the owner's screenshot: bars from 00:02 ET = 21:02 PT the evening before, to
     17:05 ET = 14:05 PT), so the demo does too — the same labels (the date at Pacific midnight, 06:00, 12:00) the live panel shows.
     `sessions` > 1 (the 1W view, 2026-10-08) strings that many bond sessions together, oldest first, each 00:00–17:00 ET, into one walk that ends on the
     row's own level — thinned like the live 5-day bars to at most 150 real points. */
  const per = 17 * 12 + 1, count = Math.max(1, sessions | 0);
  const days = [day];
  while (days.length < count) {
    let p = tradingDayOnOrBefore(new Date(+days[0].slice(0, 4), +days[0].slice(5, 7) - 1, +days[0].slice(8, 10) - 1));
    while (BOND_ONLY_HOLIDAYS.has(isoDate(p))) p = tradingDayOnOrBefore(new Date(p.getFullYear(), p.getMonth(), p.getDate() - 1));
    days.unshift(isoDate(p));
  }
  const rnd = lcg(row[4] * 31 + 5), end = row[5], step = row[6] / 14, n = per * count - 1;
  const vals = [end + (rnd() - 0.5) * step * 6];
  for (let i = 1; i <= n; i++) vals.push(vals[i - 1] + (rnd() - 0.5) * step * 2 + (end - vals[i - 1]) * (count > 1 ? 0.004 : 0.02));
  const shift = end - vals[n];
  const pts = [];
  days.forEach((dd, k) => { const open = etWallToMs(dd, 0); for (let j = 0; j < per; j++) pts.push([open + j * 300000, Number((vals[k * per + j] + shift).toFixed(3))]); });
  return count > 1 ? econDownsample(pts, 150) : pts;
}

/* The demo's twin of the live crude-oil 1D chart: a seeded 5-minute walk over the LAST 24 HOURS ending at `now` (futures trade
   round the clock, so a 1D view is a rolling day, not a session), ending on the demo row's own level. Demo only — live never
   calls it (real data or nothing). Returns [[ms, price], …] like econBarsParse. */
function buildDemoCrudeBars(id, now, week) {
  const row = DEMO_CRUDE_ROWS.find(r => r[0] === id);
  if (!row) return [];
  const end = Math.floor((now || Date.now()) / 300000) * 300000, n = week ? 288 * 5 : 288;   /* `week`: five days of the same bars (the 1W view) */
  const rnd = lcg(row[3] * 17 + 3), top = row[4], step = top * row[5] / 9;
  const vals = [top + (rnd() - 0.5) * step * 8];
  for (let i = 1; i <= n; i++) vals.push(vals[i - 1] + (rnd() - 0.5) * step * 2 + (top - vals[i - 1]) * (week ? 0.004 : 0.02));
  const shift = top - vals[n];
  return econDownsample(vals.map((v, i) => [end - (n - i) * 300000, Number((v + shift).toFixed(row[6]))]), 150);
}

/* US equities session gate for the feed poller cadence (spec Clarification
   6). Mirrors the Deno copies in supabase/functions/desk-* — keep the
   holiday list in sync there when refreshing it annually (2026–2027). The
   holiday and early-close tables live at the top of this file. */
let etClockFmt = null;
/* The NYSE wall clock at an instant: { date: 'YYYY-MM-DD', weekend, minutes }.
   One hoisted formatter — marketSessionOpen() runs per index tile on every
   watchlist paint, and building an Intl.DateTimeFormat each call was the cost. */
function etClock(now) {
  etClockFmt = etClockFmt || new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/New_York', weekday: 'short',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  });
  const parts = etClockFmt.formatToParts(now || new Date());
  const get = t => { const p = parts.find(x => x.type === t); return p ? p.value : ''; };
  const dow = get('weekday');
  return {
    date: get('year') + '-' + get('month') + '-' + get('day'),
    weekend: dow === 'Sat' || dow === 'Sun',
    minutes: Number(get('hour')) * 60 + Number(get('minute')),
  };
}
/* Regular-session close in ET minutes for an ET date: 13:00 on an early-close
   day, 16:00 otherwise. Everything below — open/closed, the post-market and
   extended windows, the settle grace, marketCloseInstant — hangs off this, so a
   half-day (the Friday after Thanksgiving, Dec 24) reads closed at 13:00 rather
   than three hours late. */
const nyseCloseMin = iso => (NYSE_EARLY_CLOSES.has(iso) ? 13 * 60 : 16 * 60);
/* The clock on a trading weekday; null on a weekend or a full-day holiday. */
function etTradingClock(now) {
  const c = etClock(now);
  return c.weekend || NYSE_HOLIDAYS.has(c.date) ? null : c;
}
function marketSessionOpen(now) {
  const c = etTradingClock(now);
  return !!c && c.minutes >= 9 * 60 + 30 && c.minutes < nyseCloseMin(c.date);
}
/* Extended US session — 4:00am–8:00pm ET on a trading weekday (to 5:00pm on an
   early-close day: the post-market is the 4h after the close either way).
   The 2026-07-22 lamp ruling (docs/architecture/data-and-clocks.md) anticipated this: "a future extended-hours
   quote feed would widen the LIVE window". The watchlist IS that feed, so while
   pre/post prints are actually flowing its lamp may read LIVE rather than EOD.
   Panels without an extended feed keep the regular-session rule. */
/* POST-market only, 16:00–20:00 ET (Codex review, PR #199). Distinct from
   extendedSessionOpen() below, which spans the whole 4am–8pm extended day: the
   desk shows post-market prints but deliberately not pre-market ones, so the
   poller has to wake for the second half of that window and not the first. */
function postMarketOpen(now) {
  const c = etTradingClock(now);
  if (!c) return false;
  const close = nyseCloseMin(c.date);
  return c.minutes >= close && c.minutes < close + 4 * 60;
}

function extendedSessionOpen(now) {
  const c = etTradingClock(now);
  return !!c && c.minutes >= 4 * 60 && c.minutes < nyseCloseMin(c.date) + 4 * 60;
}
/* Owner report 2026-07-27: both the client poll cadence and every session-aware
   edge-function cache jump from 5-min to 60-min the INSTANT the session is
   marked closed. If Stooq/Yahoo's final settle print lands a few minutes after
   4:00pm ET (common — it's not always posted at the exact closing bell), that
   near-final number can get locked in as "EOD" for up to an hour with no
   staleness flag (liveLampFor intentionally skips the freshness check once
   priceBound && !marketSessionOpen()). Keep the 5-min cadence for a short grace
   window right after the close so the real settle print gets picked up quickly.
   Measured from THAT DAY's close (13:00 on an early-close day) and never on a
   holiday, when there is no close to settle. */
const CLOSE_SETTLE_GRACE_MIN = 15;
function withinCloseSettleGrace(now) {
  const c = etTradingClock(now);
  if (!c) return false;
  const close = nyseCloseMin(c.date);
  return c.minutes >= close && c.minutes < close + CLOSE_SETTLE_GRACE_MIN;
}

/* Display clocks in the VIEWER'S local timezone (owner ruling 2026-07-15):
   server timestamps are UTC ISO strings — parse and render them in the
   browser's own zone. Absolute trading-day dates (asOf) and the market-session
   logic above stay UTC/ET; only these wall-clock display stamps localize. */
/* Every clock on the desk reads PACIFIC (owner ruling 2026-07-22) — pinned to
   America/Los_Angeles rather than the viewer's locale, so stamps, bar times,
   and news times agree with the owner's clock everywhere. */
const DESK_TZ = 'America/Los_Angeles';
function fmtClock(iso) {         /* "HH:mm PDT/PST"; '' if unparseable. `hourCycle: 'h23'` by name, NOT `hour12: false`:
                                    some engines read a bare hour12:false as the h24 cycle and print the midnight hour
                                    as "24:03" (under a date that then reads a day late, as the answer time line does) */
  const d = new Date(iso);
  return isNaN(d.getTime()) ? ''
    : d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZoneName: 'short', timeZone: DESK_TZ });
}
/* Bare Pacific "HH:mm" of a Date — every zone-less clock goes through here, with `hourCycle: 'h23'` by name for the
   reason fmtClock gives (a bare hour12:false prints the midnight hour as "24:03" on some engines) */
function ptHm(d) { return d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: DESK_TZ }); }
/* intraday bar stamp: feed times are UTC 'YYYY-MM-DD HH:mm' → Pacific display;
   date-only daily bars pass through untouched */
function fmtBarT(t) {
  if (!t || t.length <= 10) return t;
  const d = new Date(t.replace(' ', 'T') + ':00Z');
  if (isNaN(d.getTime())) return t;
  return d.toLocaleDateString('en-CA', { timeZone: DESK_TZ }) + ' ' +
    ptHm(d) + ' PT';
}
/* news row clock, FALLBACK ONLY: the feed's bare UTC 'HH:mm' → Pacific 'HH:mm'.
   Its old comment claimed "headlines are all recent, so today's date is a safe
   DST context". That was never checked and is false — the sweep applies no
   maximum age, so a quiet topic fills its 20 slots with whatever exists and a
   Jun 29 story can sit in an August feed. Pinning the bare HH:mm onto TODAY
   then converts it in the wrong DST context as well, so the hour itself can be
   off by an hour. Kept only for a payload predating `ts`; prefer newsWhen(). */
function utcHmToPt(hm) {
  if (!/^\d\d:\d\d$/.test(hm || '')) return hm;
  const d = new Date(new Date().toISOString().slice(0, 10) + 'T' + hm + ':00Z');
  return isNaN(d.getTime()) ? hm
    : ptHm(d);
}
function ptDateKey(x) { return x.toLocaleDateString('en-CA', { timeZone: DESK_TZ }); }
/* The date half, ON ITS OWN, because it is the one part that GOES STALE WHILE
   THE TAB SITS THERE. `t` and `full` describe the item and never change; `d` is
   a comparison against *now*, so a row mapped at 23:30 keeps saying "today"
   after Pacific midnight until something recomputes it. The off-hours poller is
   on a 60-minute cadence and midnight is always off-hours, so that window is up
   to an hour of exactly the ambiguity this whole change removes (Codex P2 on
   PR #276). renderNews() therefore calls THIS per row on every paint, and the
   30s stamp reticker re-renders the panel when the Pacific date rolls over. */
function newsDateLabel(ts) {
  const d = ts ? new Date(ts) : null;
  if (!d || isNaN(d.getTime())) return '';
  const key = ptDateKey(d);
  return key === ptDateKey(new Date()) ? '' : fmtShortDate(key);
}
/* A news row's when, in Pacific like every other clock on the desk (DESK_TZ).
   Returns { t, d, full }: `t` is always the HH:mm, `d` is a "Mon D" date that
   is EMPTY for today and set for anything older, and `full` is the exact
   instant for the row's tooltip.

   `d` is empty rather than always-present on purpose — dating every row would
   put "Aug 24" on twenty identical lines and the one old row would stop
   standing out, which is the whole point. Absence means today; presence means
   it is not, and that is the signal.

   The comparison is made on the PACIFIC calendar date of both the item and now,
   never on elapsed hours: "is this today" is a question about the owner's own
   clock, and an item from 23:30 last night is yesterday's news at 00:30 even
   though it is an hour old. A year older than the current one is not spelled
   out here — 52px of column cannot carry it — so the tooltip holds the full
   instant and the "Mon D" alone still answers the question being asked, which
   is "is this from today". */
function newsWhen(ts, hm) {
  const d = ts ? new Date(ts) : null;
  if (!d || isNaN(d.getTime())) return { t: utcHmToPt(hm), d: '', full: '' };
  return {
    t: ptHm(d),
    d: newsDateLabel(ts),
    full: fmtStampDateTime(ts),
  };
}
function fmtStampDateTime(iso) { /* Pacific "YYYY-MM-DD HH:mm TZ"; '' if unparseable */
  const d = new Date(iso);
  return isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-CA', { timeZone: DESK_TZ }) + ' ' + fmtClock(iso);
}

/* When an Ask answer came in (owner 2026-10-15: "a timestamp on when the answers came in"), Pacific like every other
   clock: `t` is "Oct 14, 12:32 PDT", `full` the exact instant with its year for the tooltip. The date is ALWAYS drawn —
   a thread runs across days, and an omitted "today" would go stale across Pacific midnight with the tab still open (the
   news rows' lesson). Postgres hands back microseconds ("…:56.487577+00:00"); not every engine's Date parses more than
   milliseconds, so the fraction is cut to three digits first. null when it is not a parseable string (a missing or junk
   created_at) — the caller then draws NO line, never "Invalid Date". */
function askWhen(iso) {
  const s = typeof iso === 'string' ? iso.replace(/(\.\d{3})\d+/, '$1') : '';
  /* an ISO date-time or nothing: `new Date('2026')` and `new Date('March 7')` are both valid dates, and a stamp
     built from one would be a confident wrong time */
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(s)) return null;
  const d = new Date(s);
  if (isNaN(d.getTime())) return null;
  return { t: fmtShortDate(ptDateKey(d)) + ', ' + fmtClock(s), full: fmtStampDateTime(s) };
}

/* "Mon D" short date from an ISO date/datetime; passes a value already in that
   form through (demo labels). '' if empty. */
function fmtShortDate(d) {
  if (!d) return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(d));
  return m ? MONTHS[+m[2] - 1] + ' ' + (+m[3]) : String(d);
}
/* Bare Pacific "HH:mm" — no zone label. The panel stamps use this rather than
   fmtClock (owner format 2026-07-28 specifies plain hh:mm); everything else on
   the desk still shows the PDT/PST suffix via fmtClock. Every clock here is
   still pinned to Pacific (owner ruling 2026-07-22), the label is just dropped
   to keep the longer stamp line readable. */
function fmtClockBare(iso) {
  const d = new Date(iso);
  return isNaN(d.getTime()) ? ''
    : ptHm(d);
}

/* How far behind the displayed figure is, in whole minutes. Sub-minute reads
   say so in words rather than "0 minutes", which would look like a rounding
   bug on a number the owner is checking precisely because they distrust it. */
function fmtDelay(atIso) {
  const t = new Date(atIso).getTime();
  if (!Number.isFinite(t)) return '';
  const mins = Math.max(0, Math.round((Date.now() - t) / 60000));
  if (mins < 1) return 'delayed by under a minute';
  return 'delayed by ' + mins + (mins === 1 ? ' minute' : ' minutes');
}

/* Uniform terse freshness stamp used on EVERY panel (owner format 2026-07-28):
   "Last updated 08:11, Jul 28, delayed by 3 minutes" while a price feed is
   live, and "Last updated 13:00, Jul 28, at close" once the session has shut
   (owner ruling 2026-07-28 — after the bell the print is FINAL, not lagging, so
   an ever-growing delay figure would read as a fault when nothing is wrong).
   Drops to "Last updated Jul 21" when only a trading-day as-of exists (no
   clock). The clock is the time the DATA is as-of — not when we polled (owner
   ruling 2026-07-22). '' if empty.
   `tail`: 'age' → compute the live delay | 'close' → "at close" | falsy → none.
   NOTE the 'age' tail is time-sensitive: it is recomputed by retickStamps() in
   scripts/shell/poller.js on a 30s timer, since a delay figure frozen at fetch time would state
   the opposite of the truth as it ages. */
function fmtUpdated(atIso, asOfDate, tail) {
  const parts = [atIso ? fmtClockBare(atIso) : '', fmtShortDate(asOfDate)].filter(Boolean);
  if (!parts.length) return '';
  const suffix = tail === 'close' ? 'at close'
    : (tail === 'age' && atIso) ? fmtDelay(atIso) : '';
  return 'Last updated ' + parts.concat(suffix ? [suffix] : []).join(', ');
}

/* UTC instant of the regular-session close (16:00 America/New_York = 1:00pm PT,
   or 13:00 ET = 10:00am PT on an early-close day) on a given trading day.
   Robust across DST via the standard wall-clock→instant correction. Null if the
   date can't be parsed. */
function marketCloseInstant(asOfDate) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(asOfDate || ''));
  if (!m) return null;
  const closeMin = nyseCloseMin(m[0]);
  const guess = Date.UTC(+m[1], +m[2] - 1, +m[3], Math.floor(closeMin / 60), closeMin % 60, 0);   /* close as if UTC */
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York', hourCycle: 'h23',
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(new Date(guess)).map(x => [x.type, x.value]));
  const seen = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  return new Date(guess - (seen - guess)).toISOString();
}

/* Lamp for live feeds. Price feeds (priceBound) only stream real-time WHILE THE
   MARKET IS OPEN — once it shuts (4:00pm ET / 1:00pm PT) the number is frozen at
   the close, so the lamp reads EOD (never "LIVE" off-hours, owner ruling
   2026-07-22) and the stamp names that close. While the session is open the lamp
   is LIVE when the fetch is fresh (≤ 6 min) and STALE if the poller stalled.
   Non-price feeds (news — headlines arrive around the clock) keep the LIVE/STALE
   fetch logic year-round. Future: an extended-hours quote feed would widen the
   LIVE window through pre/after-market and keep the stamp ticking then. */
/* Lamps carry the RAW stamp inputs (atIso/asOf/tail/stampSuffix) alongside the
   rendered `stamp` string so applyStamp() in scripts/core/stamps.js can re-render the
   time-sensitive "delayed by" clause later without another fetch. */
function liveLampFor(generatedAt, dataAsOf, priceBound, quoteAt, extAt) {
  /* Two different clocks, and conflating them is what made the desk
     unfalsifiable against a broker screen (owner report 2026-07-29):
       generatedAt — when WE fetched. Answers "is our poller alive?", so the
                     staleness threshold below is measured against it.
       quoteAt     — when the MARKET last printed this price. That is the
                     number's real age, so it is what gets DISPLAYED.
     They differ whenever an upstream serves a delayed tick: a 15:10 quote
     fetched at 15:31 is a live fetch of old data, and only quoteAt says so.
     Absent (Stooq/FRED, which carry no quote clock) the fetch clock stands in,
     exactly as before. */
  const shownAt = quoteAt || generatedAt;
  let closeDay = dataAsOf, closeIso = marketCloseInstant(dataAsOf);
  const stale = {
    cls: 'lamp--stale', text: 'STALE', stamp: fmtUpdated(shownAt, dataAsOf, 'age') + ' — refresh overdue',
    atIso: shownAt, asOf: dataAsOf, tail: 'age', stampSuffix: ' — refresh overdue',
  };
  if (priceBound && !marketSessionOpen()) {
    /* BEFORE THE OPEN the feed's date can already be today's, and today's close has not happened. desk-market's
       as-of is the newest core tile's date, and the VIX prints from 3:15 ET: seen live 2026-12-28 08:44Z, as-of
       Dec 28 over an oldest core quote of the Dec 24 close, which the test below measured against a close still
       twelve hours ahead and called STALE (S14 red on all four browsers, a healthy feed; the run an hour earlier,
       before the VIX's first print, was green). A close in the future is no close to measure a snapshot against:
       the one that counts is the last session's, which is also the number on screen. Once today's session has
       shut, its own close is in the past and counts again, so nothing below changes after the bell. */
    if (closeIso && new Date(closeIso).getTime() > Date.now()) {
      const prev = prevSessionDay(dataAsOf);
      if (prev) { closeDay = prev; closeIso = marketCloseInstant(prev); }
    }
    /* EOD is a CLAIM — "this number is the closing print" — and the stamp then
       names the 4pm instant rather than the fetch clock. That claim is only
       true if the snapshot was actually taken at or after the bell. A snapshot
       from mid-session relabels itself as the close the moment the market shuts
       (Codex review, PR #193): the tab sits hidden across 4pm, or a poll fails,
       or desk-market serves a body it cached at 15:59 — and a 15:30 price
       appears under "at close". Neither lamp fits that state, so it takes the
       honest one: not LIVE (the session is shut) and not EOD (this is not the
       close). The settle grace keeps the window short — desk-market drops to a
       1-minute TTL for 15 minutes after the bell — and "Refresh now" clears it
       immediately. The test is on the DATA's clock, not the fetch clock — a
       15:59 quote pulled at 16:05 is still a mid-session price. */
    if (shownAt && closeIso && new Date(shownAt) < new Date(closeIso)) return stale;
    /* An after-hours print outranks the close as the thing on screen. Stamping
       4pm while the panel shows a 5:12pm price states the wrong time for the
       number the owner is looking at (Codex review, PR #199).

       The LAMP stays EOD deliberately: the regular session really is over, and
       EOD/LIVE is the contract S14 canaries the whole feed layer against —
       inventing a third state would break that for a wording problem. What
       changes is the CLAIM: the stamp names the extended print's own time and
       says which session it came from. */
    /* Bounded to the POST window — 16:00–20:00 ET, i.e. within 4h of the close.
       Two bugs this closes (Codex-equivalent review, PR #207):

       - `extAt > closeIso` alone also matches the NEXT morning's pre-market
         print, which is ~17.5h past the prior close. The desk shows nothing
         pre-market by ruling, so the stamp would have labelled a 06:00 print
         "after hrs" beside a panel displaying yesterday's close.
       - The tail was 'age', and fmtDelay renders uncapped MINUTES off a
         timestamp Yahoo keeps serving all weekend. A healthy feed read
         "delayed by 2580 minutes" by Sunday, re-rendered every 30s — the exact
         growing-tail failure the 2026-07-28 ruling removed everywhere else.

       So the stamp now NAMES the extended print's instant and its session, with
       no delay tail: "Last updated 17:12, Jul 30 — after hrs". */
    const POST_WINDOW_MS = 4 * 60 * 60 * 1000;
    const extMs = extAt ? new Date(extAt).getTime() : NaN;
    const closeMs = closeIso ? new Date(closeIso).getTime() : NaN;
    if (Number.isFinite(extMs) && Number.isFinite(closeMs) &&
        extMs > closeMs && extMs - closeMs <= POST_WINDOW_MS) {
      return {
        cls: 'lamp--eod', text: 'EOD', stamp: fmtUpdated(extAt, closeDay, '') + ' — after hrs',
        atIso: extAt, asOf: closeDay, tail: '', stampSuffix: ' — after hrs',
      };
    }
    const atIso = closeIso || generatedAt;
    return {
      cls: 'lamp--eod', text: 'EOD', stamp: fmtUpdated(atIso, closeDay, 'close'),
      atIso, asOf: closeDay, tail: 'close',
    };
  }
  const ageMs = Date.now() - new Date(generatedAt).getTime();
  const fresh = Number.isFinite(ageMs) && ageMs <= 6 * 60000;
  return fresh
    ? {
      cls: 'lamp--live', text: 'LIVE', stamp: fmtUpdated(shownAt, dataAsOf, 'age'),
      atIso: shownAt, asOf: dataAsOf, tail: 'age',
    }
    : stale;
}

/* Map the RPC payload into the render model the panels use (same shape demo
   mode builds). Equity series are aligned on dates present for EVERY
   account so the consolidated sum is well-defined. */
const numOrNull = v => (v == null || v === '' ? null : Number(v));
/* IBKR writes a share class with a space (BRK B); every quote source on this desk is asked for BRK.B. The one place a
   real position's symbol enters the page, so every panel lists, charts and prices the same spelling. */
function deskClassShare(sym) {
  const m = /^\s*([A-Z]{1,5})\s+([A-Z])\s*$/i.exec(String(sym == null ? '' : sym));
  return m ? (m[1] + '.' + m[2]).toUpperCase() : sym;
}
function mapDashboardPayload(payload) {
  const byDate = new Map();
  for (const row of payload.equity) {
    if (!byDate.has(row.as_of)) byDate.set(row.as_of, {});
    byDate.get(row.as_of)[row.account_key] = Number(row.nav);
  }
  const acctKeys = payload.accounts.map(a => a.account_key);
  const dates = [...byDate.keys()].sort().filter(d => acctKeys.every(k => byDate.get(d)[k] !== undefined));
  const labels = dates.map(d => {
    const [y, m, day] = d.split('-').map(Number);
    return MONTHS[m - 1] + ' ' + day;
  });
  const cfgByKey = Object.fromEntries(DESK_ACCOUNTS.map(a => [a.key, a]));
  const accounts = payload.accounts.map(a => ({
    key: a.account_key,
    label: a.label || (cfgByKey[a.account_key] || {}).label || 'Account ' + a.account_key,
    code: (cfgByKey[a.account_key] || {}).code || '',
    nav: Number(a.nav), day: Number(a.day_pnl), total: Number(a.total_unrl), cash: Number(a.cash),
    /* null stays null: Number(null) is 0, which turned the sync's "could not
       price this" day-% into a flat +0.00% before the renderer could dash it
       (and buildAskContext hands the assistant dayPct — a fabricated flat 0
       there reads as a real move of nothing). */
    positions: (a.positions || []).map(p => ({ sym: deskClassShare(p.sym), qty: p.qty, mkt: numOrNull(p.mkt), dayPct: numOrNull(p.dayPct), unrl: numOrNull(p.unrl) })),
    equity: dates.map(d => byDate.get(d)[a.account_key]),
    asOf: a.as_of,
    syncedAt: a.created_at || null,   /* when the sync wrote this snapshot (desk_007) */
  }));
  return {
    accounts, labels,
    asOf: accounts.length ? accounts[0].asOf : null,
    syncedAt: accounts.length ? accounts[0].syncedAt : null,
  };
}
