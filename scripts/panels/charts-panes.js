'use strict';
/* scripts/panels/charts-panes.js — Stochastic charts: the three panes (renderCharts), extended hours.
   One of the page's scripts: index.html loads them in order and they share one scope. */

/* Graft TODAY's still-forming daily candle onto the EOD daily series so Pro 1
   (daily stoch) and Pro 2 (weekly overlay) show today's action live during the
   session (owner request 2026-07-17). The daily feed (Stooq/Yahoo) only carries
   COMPLETED sessions, so the newest daily bar is the prior close; here we roll
   today's 5-minute intraday bars (already fetched for Pro 3) into one provisional
   OHLC bar and append it. Only appends when the intraday session date is AHEAD of
   the last completed daily bar — once the official EOD close lands we trust it and
   stop overwriting. Returns {bars, at} (at = latest 5-min bar time, UTC to the
   minute) or null when there is nothing current to add. The bar repaints until the
   close and inherits the intraday feed's ~15-min delay. */
/* Aggregate the 5-minute intraday feed into 15-MINUTE bars for Pro 3's
   display — the terminal's Pro 3 runs 15-min bars (established by matching
   its hover OHLC against this exact aggregation; see ISTOCH in data.js).
   The raw 5-min series stays untouched for the daily forming-candle graft. */
/* Pro 3 plots 15-MINUTE bars, so a session's bar count depends on whether
   extended hours are showing: 9:30–16:00 is 26 bars, 4:00–20:00 is 64. The
   default window is two sessions either way. */
const WB_P3_BARS_REG = 26;
const WB_P3_BARS_EXT = 64;
const p3Window = ext => 2 * (ext ? WB_P3_BARS_EXT : WB_P3_BARS_REG);

/* A UTC 'YYYY-MM-DD HH:mm' intraday bar stamp as PACIFIC 'MM-DD HH:mm' — every
   clock on the desk is Pacific, and fmtBarT already does this for the crosshair
   readout; the Pro 3 axis labels were slicing the raw UTC string instead (a 6:30
   open read 13:30, and a winter post-market bar past 00:00 UTC was dated the
   next day). One hoisted formatter plus a memo, never a formatter per call: that
   per-bar construction is what cost this project the 546s. */
const PT_BAR_FMT = new Intl.DateTimeFormat('en-CA', { timeZone: DESK_TZ, month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const ptBarMemo = new Map();
function ptBarStamp(t) {
  let out = ptBarMemo.get(t);
  if (out === undefined) {
    const d = /^\d{4}-\d\d-\d\d \d\d:\d\d$/.test(t) ? new Date(t.replace(' ', 'T') + ':00Z') : null;
    if (!d || isNaN(d.getTime())) out = String(t).slice(5);
    else {
      const p = {};
      for (const x of PT_BAR_FMT.formatToParts(d)) p[x.type] = x.value;
      out = p.month + '-' + p.day + ' ' + p.hour + ':' + p.minute;
    }
    if (ptBarMemo.size > 5000) ptBarMemo.clear();
    ptBarMemo.set(t, out);
  }
  return out;
}

/* Session boundaries land on exact 15-minute marks (9:30 = minute 570, 4:00pm =
   960), so a bucket never straddles the regular/extended line — the first bar's
   x flag describes the whole bucket. */
function intraTo15(s) {
  const out = { t: [], o: [], h: [], l: [], c: [], v: [], x: [] };
  let key = null;
  for (let i = 0; i < s.c.length; i++) {
    const [d, hm] = s.t[i].split(' ');
    const [H, M] = hm.split(':').map(Number);
    const bucket = d + ' ' + Math.floor((H * 60 + M) / 15);
    if (bucket !== key) {
      key = bucket;
      out.t.push(s.t[i]); out.o.push(s.o[i]); out.h.push(s.h[i]); out.l.push(s.l[i]); out.c.push(s.c[i]); out.v.push(s.v ? s.v[i] || 0 : 0); out.x.push(s.x ? s.x[i] || 0 : 0);
    } else {
      const j = out.c.length - 1;
      out.h[j] = Math.max(out.h[j], s.h[i]);
      out.l[j] = Math.min(out.l[j], s.l[i]);
      out.c[j] = s.c[i];
      out.v[j] += s.v ? s.v[i] || 0 : 0;
    }
  }
  return out;
}

/* REGULAR-SESSION ONLY, deliberately (owner request 2026-07-29 added extended
   hours to the intraday feed): a daily candle's OHLC has one canonical meaning
   — the 9:30–4:00 session — and every other source states it that way. Folding
   pre/post prints into today's high/low would quietly shift the Pro 1 SWING and
   Pro 2 LONG-TERM stochastics off the terminal-fitted values they match today.
   Extended hours show up on Pro 3, where they read as what they are. */
function graftTodayBar(bars, intraRaw) {
  const intra = regularOnly(intraRaw);
  const n = intra && intra.t ? intra.t.length : 0;
  if (!n || !bars.t.length) return null;
  const day = intra.t[n - 1].slice(0, 10);
  if (day <= bars.t[bars.t.length - 1]) return null;   /* today's EOD bar already present, or intraday not ahead */
  let o = null, h = -Infinity, l = Infinity, c = null, v = 0;
  for (let i = 0; i < n; i++) {
    if (intra.t[i].slice(0, 10) !== day) continue;
    if (o === null) o = intra.o[i];
    if (intra.h[i] > h) h = intra.h[i];
    if (intra.l[i] < l) l = intra.l[i];
    c = intra.c[i]; v += intra.v[i] || 0;
  }
  if (o === null) return null;
  const vol = bars.v ? bars.v.slice() : bars.c.map(() => 0);
  return {
    bars: {
      t: [...bars.t, day], o: [...bars.o, o], h: [...bars.h, h],
      l: [...bars.l, l], c: [...bars.c, c], v: [...vol, v],
    },
    at: intra.t[n - 1],
  };
}

/* ── the two-tier workbench: Pro 1 (daily, short-term) · Pro 2 (weekly,
   long-term) side by side in one SVG, per the three-tier doctrine. Pro 3
   (intraday) awaits the quote-proxy backend. ─────────────────────────── */
/* the next 1 / 2 / 2.5 / 5 × 10ⁿ step above `t` — how an axis ladder thins itself when its labels would touch */
function wbNextNice(t) {
  const mag = Math.pow(10, Math.floor(Math.log10(t) + 1e-9));
  const n = t / mag;
  for (const c of [2, 2.5, 5, 10]) if (c > n + 1e-9) return c * mag;
  return 20 * mag;
}
/* ONE current price for all three price flags (owner request 2026-08-17: the
   white arrow on Pro 1 and Pro 2 should update as often as Pro 3's).

   The live quote was already shared, so whenever it is present the three
   panes agreed. The divergence lived in the FALLBACK: with no quote each
   pane used its own newest close, and Pro 3's series is 15-minute intraday
   while Pro 1 and Pro 2 are daily — so Pro 3's flag walked the tape all
   session while the other two sat on the prior close. That is one price
   wearing three different values on one screen, and the flag is the number
   the eye goes to first.

   The fallback is now the newest INTRADAY close, which is the same tape Pro 3
   draws, so all three move together whenever anything is moving. It is
   resolved here rather than inside drawPane precisely because "the current
   price" is a property of the symbol, not of a pane.

   regularOnly() unconditionally, NOT Pro 3's `ext` bar set: that toggle is a
   per-pane display choice, and letting it decide what Pro 1 and Pro 2 call
   the current price would make a control in one pane silently change a
   number in two others. It also keeps the flag on the same session basis as
   the daily panes' own scale.

   Null falls through to the pane's own newest close — real data in every
   branch, never a fabricated price. */
/* Per SYMBOL, not one number for the desk: a pane can be pinned to another
   ticker (cfg.sym → effSym), and the desk symbol's price on that pane's own
   scale is a wrong number wearing a plausible flag. The quote is read from
   `.price` — the field quote-proxy's info payload carries; `.last` never
   existed, so this fell through to the intraday close every time and the
   flag was not the live quote it documents. It is trusted for the DESK symbol
   only, because that is the one symbol whose quote is kept fresh (a pinned
   ticker's cache entry can be arbitrarily old). */
function wbCurPx(sym) {
  const q = sym === wbState.sym && wbSymLive(sym)
    ? ((wbInfoCache[sym] && wbInfoCache[sym].info) || {}).price : null;
  if (Number.isFinite(q)) return q;
  const intra = wbState.intraday && wbState.intraday[sym];
  if (intra && intra.c && intra.c.length) {
    const reg = regularOnly(intra);
    const c = reg.c[reg.c.length - 1];
    if (Number.isFinite(c)) return c;
  }
  return null;
}

/* Pro 3 upgrades itself to real 5-minute bars via the quote-proxy in live
   mode (no unlock needed — the feed is origin-guarded); EOD is the fallback. */
function maybeFetchIntraday(sym) {
  /* only real, live symbols — never fetch/graft for a demo-fallback series
     (desk-charts outage renders demo while DESK.mode stays live; Codex #120) */
  if (!wbSymLive(sym)) return;
  wbState.intraday = wbState.intraday || {};
  wbState.intradayAt = wbState.intradayAt || {};
  /* refetch at most once a minute (matches quote-proxy's intraday cache) so
     the forming candle keeps updating through the session instead of freezing
     on the first snapshot when the 5-min poller refreshes bars in place
     (Codex #120). The stale snapshot stays visible until the refetch lands. */
  const fresh = wbState.intradayAt[sym] && Date.now() - wbState.intradayAt[sym] < INTRADAY_TTL_MS;
  /* A FAILED or empty fetch is stamped too. It used to leave no trace, so every
     render — one per animation frame of a drag — fired a new request at an
     endpoint that had just refused, one in flight at a time. Same minute as a
     success; the stale snapshot (or EOD) stays on screen meanwhile. */
  wbState.intradayFailAt = wbState.intradayFailAt || {};
  const failedRecently = wbState.intradayFailAt[sym] && Date.now() - wbState.intradayFailAt[sym] < INTRADAY_TTL_MS;
  if (wbIntradayPending.has(sym) || (wbState.intraday[sym] && fresh) || failedRecently) return;
  wbIntradayPending.add(sym);
  deskQuote(sym, 'intraday', true)
    .then(out => (out.ok && out.series && out.series.c.length >= 30 ? out.series : null), () => null)
    .then(series => {
      if (!series) { wbState.intradayFailAt[sym] = Date.now(); return; }   /* keep EOD */
      wbState.intraday[sym] = series;
      wbState.intradayAt[sym] = Date.now();
      renderCharts(wbState.data, wbState.lamp);   /* a render fault surfaces; it is not a fetch failure */
    })
    .finally(() => wbIntradayPending.delete(sym));
}

/* A symbol the desk-charts feed does not carry (the Load box, a slot, a clicked position) has its daily bars from
   quote-proxy, and nothing refreshed them: they already hold today's unfinished day, so graftTodayBar leaves that candle
   alone and it stayed as it was when the symbol was loaded, for the life of the tab. So ask again while it is on
   screen, at the feed's own pace. A failed try waits as long as a good one; the bars on screen stay meanwhile. */
function maybeRefreshDaily(sym) {
  if (!wbSymLive(sym) || wbFeedRoster.has(sym) || Date.now() - (wbDailyAt.get(sym) || 0) < WB_DAILY_TTL_MS) return;
  wbDailyAt.set(sym, Date.now());
  deskQuote(sym, 'daily')
    .then(out => (out.ok && out.series && out.series.c.length >= 30 ? out.series : null), () => null)
    .then(series => {
      /* taken off the desk (Lock) or taken over by the feed while this was out: leave it */
      if (!series || !wbSymLive(sym) || wbFeedRoster.has(sym) || !wbState.data.symbols[sym]) return;
      wbState.data.symbols[sym] = series;
      renderCharts(wbState.data, wbState.lamp);
    });
}

/* renderCharts draws the workbench in this order: the header, the rail and the info strip (wbChartsBegin), the
   empty canvas and its measures (wbChartCanvas), what each visible pane is to show (wbChartPanes), then the panes
   and the stamp (wbChartsFinish, which hands each pane to wbDrawPane). */
function renderCharts(data, lamp) {
  wbChartsBegin(data, lamp);

  const svg = document.getElementById('wbChart');
  while (svg.firstChild) svg.removeChild(svg.firstChild);
  const tip = document.getElementById('wbTip');
  const s = data.symbols[wbState.sym];
  if (!s || s.c.length < 30) return;

  const chart = { svg, tip, ...wbChartCanvas(svg, tip) };
  const { panes, dailyCache } = wbChartPanes(data);
  wbChartsFinish(chart, panes, dailyCache);
}

function wbChartsBegin(data, lamp) {
  /* days3 = Pro 3's INTRADAY window in its own bars: 52 × 15-min = 2 sessions
     (was 156 × 5-min before the terminal-fitted 15-min switch — same span).
     days3d = the EOD-fallback branch's window in DAILY bars (Codex #149: the
     two branches display different bar sizes, so they carry separate
     window/pan state instead of sharing one number). */
  if (!(wbState && wbState.data === data)) {
    /* days3 is a BAR count, and an extended session holds 64 fifteen-minute
       bars against a regular session's 26 — so a fixed 52 stops meaning "two
       sessions" the moment extended hours are on (Codex review, PR #187). Size
       the default from the toggle instead, and rescale on flip (below) so the
       view keeps its span rather than collapsing to under one day. */
    const cfg = loadWbCfg();
    /* the saved spans win over the built-in 3M/6M when present */
    const sticky = readWbSticky();
    wbState = { data, lamp, sym: Object.keys(data.symbols)[0], days: sticky.z1 ?? 63, wdays: sticky.z2 ?? 126, days3: p3Window(cfg.p3.ext), days3d: 156, off: 0, woff: 0, off3: 0, off3d: 0, layout: 'split', cfg };
  }
  wbState.lamp = lamp;
  const lampEl = document.getElementById('chartsLamp');
  lampEl.className = 'lamp ' + lamp.cls; lampEl.textContent = lamp.text;
  /* uniform "Updated {time} · {date}" from the feed lamp; demo shows the date */
  if (DESK.mode !== 'demo' && lamp && (lamp.atIso || lamp.asOf)) {
    applyLampStamp(document.getElementById('chartsStamp'), lamp);
  } else {
    applyStamp(document.getElementById('chartsStamp'), '', data ? data.asOf : '', '');
    if (!data) document.getElementById('chartsStamp').textContent = '—';
  }

  /* the symbol box is free-entry: type any ticker → the quote-proxy (wireCharts
     submit handler); the roster is picked from the sidebar list. No datalist —
     it duplicated the current symbol in a native popup (owner ruling 2026-07-16). */
  const symBox = document.getElementById('wbSymInput');
  if (document.activeElement !== symBox) symBox.value = wbState.sym;
  renderWbSidebar(data);
  renderWbInfo();
  maybeFetchWbInfo(wbState.sym);
}

function wbChartCanvas(svg, tip) {
  /* Apply pane-bar visibility BEFORE measuring the chrome — switching to/from
     the Pro-3-only layout changes the pane-bar row height, and measuring the
     stale layout would size the canvas off by a header row (Codex #131). */
  const paneVisible = p => wbState.layout === 'split' || wbState.layout === p;
  for (const k of ['p1', 'p2', 'p3']) document.getElementById('wbBar-' + k).hidden = !paneVisible(k);

  /* Collapse the symbol rail BEFORE measuring the chrome — otherwise a long
     watchlist stretches the grid row taller than the chart, that extra height is
     counted as `below` chrome, and H comes out too short (leaving the panes
     shy of the frame bottom until a second render — Codex #132). It's restored
     to the chart column's height right after H is known. */
  const paneBars = document.getElementById('wbPaneBars');
  const rail = document.getElementById('wbSidebar');
  if (rail) rail.style.maxHeight = '0px';

  const W = Math.max(480, Math.round(svg.parentElement.clientWidth || 900));
  /* Viewport-fit base + 2in (owner 2026-07-19: run the chart taller than one
     screen). The price pane still dominates (~64%) above volume + the two
     stochastic strips — the ratios are proportional to H, so growing keeps the
     layout. The rail cap below uses this taller H, so it scrolls to match. */
  const H = deskChartHeight(svg) + DESK_CHART_BOOST;
  svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
  svg.style.height = H + 'px';
  svg.appendChild(svgEl('rect', { x: 0, y: 0, width: W, height: H, fill: WB.canvas }));  /* dark terminal canvas */
  /* Now cap the rail to the chart column (pane-bars + canvas) so a long
     watchlist scrolls internally and the chart — not the rail — defines the grid
     row, so the panes fill to the frame bottom (owner 2026-07-19). Published as
     a custom property, NOT an inline max-height: inline would beat the stacked
     rail's 220px cap in layout.css, and below 861px the rail is ABOVE the chart,
     so the chart's height is the wrong cap there. The 0px collapse above is
     cleared here so the stylesheet decides. */
  if (rail) {
    rail.style.maxHeight = '';
    rail.style.setProperty('--wb-rail-h', ((paneBars ? paneBars.offsetHeight : 0) + H) + 'px');
  }

  const GAP = 16;
  /* crispEdges snaps every axis-aligned mark to the device-pixel grid, killing
     the soft grey anti-alias fuzz on 1px wicks/gridlines that read blurry next
     to a real terminal. Diagonal curves (stoch/SMA/BB paths) stay on the
     default smooth renderer so they don't stair-step. */
  const line = (x1, y1, x2, y2, attrs) => svg.appendChild(svgEl('line', { x1, y1, x2, y2, 'shape-rendering': 'crispEdges', ...attrs }));
  const text = (str, tx, ty, attrs) => { const t = svgEl('text', { x: tx, y: ty, 'font-family': 'var(--font-mono)', 'font-size': 10, fill: WB.label, ...attrs }); t.textContent = str; svg.appendChild(t); };
  /* visibility (not display): the dock below the chart keeps its reserved
     height when empty, so hover on/off never shifts the layout */
  const hideTip = () => { tip.style.visibility = 'hidden'; while (tip.firstChild) tip.removeChild(tip.firstChild); for (const c of svg.querySelectorAll('[data-cross]')) c.setAttribute('visibility', 'hidden'); };
  return { GAP, H, W, hideTip, line, text };
}

function wbChartPanes(data) {
  const smaList = cfg => Object.entries(cfg.smas).filter(([, on]) => on).map(([len]) => [Number(len), SMA_COLORS[len]]);
  const show = p => wbState.layout === 'split' || wbState.layout === p;
  /* each pane may pin its own ticker (cfg.sym); empty = follow the desk
     symbol. Guarded against symbols missing from the loaded roster. */
  const effSym = cfg => (cfg.sym && data.symbols[cfg.sym] && data.symbols[cfg.sym].c.length >= 30) ? cfg.sym : wbState.sym;
  const dailyCache = {};
  const daily = sym => dailyCache[sym] || (dailyCache[sym] = (() => {
    /* graft today's forming candle from the intraday feed so the daily +
       weekly stochastics move through the session (owner request 2026-07-17).
       Gated on wbSymLive so a demo-fallback series (a live desk-charts outage)
       never mixes real intraday onto synthetic daily bars (Codex #120). */
    const intra = wbSymLive(sym) && wbState.intraday ? wbState.intraday[sym] : null;
    const g = intra ? graftTodayBar(data.symbols[sym], intra) : null;
    const bars = g ? g.bars : data.symbols[sym];
    /* All three periods computed once here; each pane picks its own below.
       Cheap (one pass each over the same daily series) and keeps the pane code
       a straight lookup rather than three call sites re-deriving bars. */
    const piv = { day: periodPivots(bars, 'day'), week: periodPivots(bars, 'week'), month: periodPivots(bars, 'month'), swing: swingLevels(bars) };
    return { bars, st: stochSeries(bars), rsi: rsiSeries(bars), piv, live: g ? g.at : null };
  })());
  /* the daily panes need today's intraday bars too (not just Pro 3), so pull
     intraday for every visible pane's symbol — the graft above then lands on
     the next render once each fetch resolves */
  for (const p of ['p1', 'p2', 'p3']) if (show(p)) { const s = effSym(wbState.cfg[p]); maybeFetchIntraday(s); maybeRefreshDaily(s); }
  const panes = [];
  /* DISPLAY ORDER: LONG-TERM, then SWING, then DAY TRADING (owner request
     2026-08-25) — "if Pro 2 came first, then Pro 1, then Pro 3 ... rename them
     to one, two, three from left to right".
     So the on-screen NUMBER is POSITIONAL and the DOCTRINE NAME is the identity.
     The config keys deliberately did NOT move: `cfg.p1` is still the SWING pane
     and `cfg.p2` still the LONG-TERM one, they just render second and first.
     That is what makes this change safe to ship — those keys are what the
     owner's SAVED per-pane settings hang off (SMAs, S/R levels, chart style, the
     Steady toggle, the extended-hours toggle), so renumbering them would have
     silently moved the long-term pane's settings onto the swing pane. Keeping
     them means no storage migration and nothing to lose.
     Read the doctrine name, never the number: `cfg.p1` = SWING = displayed
     "PRO 2". Everything that needs to follow the number is remapped at the edge
     instead — the pane seg (wireCharts) and the settings popover title.
     Reordering is otherwise free: nothing indexes `panes[]` for identity. Each
     entry carries its own window/offset/cfg in its opts (`panKey`, `daysKey`,
     `cfg`), and `idx` is used only to place the pane on the X axis and to draw
     the dividers between them. */
  if (show('p2')) {
    /* Pro 2 = the LONG-TERM tier (owner naming 2026-07-22): daily candles
       carrying the daily stoch (native) + the WEEKLY stoch overlay (owner
       ruling 2026-07-17, weekly-scale per the terminal fit). The doctrine
       circles here live on the WEEKLY strip — the long-term signal — keyed to
       its own 30/80 bands; the daily strip stays clean (owner ruling
       2026-07-22: daily circles are Pro 1's swing signal). */
    const sym = effSym(wbState.cfg.p2);
    const d = daily(sym);
    /* The weekly stochastic is computed unconditionally because it drives the
       CANDLE COLOUR below; the overlay toggle only decides whether its strip is
       also drawn. Tying the two would make turning the strip off silently
       change what every candle means. */
    const wk2 = weeklyStochOnDaily(d.bars);
    const stW2 = wbState.cfg.p2.stochW ? wk2 : null;
    panes.push([d.bars, d.st, stochMarks(d.st), 'PRO 1 · LONG-TERM · ' + sym, {
      window: paneWindow(wbState.wdays, d.bars), offset: wbState.woff, panKey: 'woff', daysKey: 'wdays', nav: true,
      tier: 'Pro 1', sym, cfg: wbState.cfg.p2,
      /* Candles by the WEEKLY stochastic crossover — Pro 2 ONLY (owner ruling
         2026-07-30). Pro 1 and Pro 3 keep open/close, where a day's direction
         is the point. */
      /* Same 30–80 the weekly strip below draws its band at (stochMarks(stW2,
         30, 80)) — the colour rule and the visible band must not disagree
         about where overbought starts. Measured on SPY and IYT, a 20 floor
         gives identical results to 30 over the last year: no bullish cross
         landed between them, so the lower bound is chosen for consistency
         with the drawn band, not for effect. */
      colorSt: wbState.cfg.p2.stochSteady ? { ...wk2, band: STEADY_BAND } : wk2,
      pivots: wbState.cfg.p2.srSwing ? d.piv.swing : d.piv.month, smas: smaList(wbState.cfg.p2), rsi: d.rsi,
      stW: stW2,
      hideNativeMarks: true,
      marksW: stW2 ? stochMarks(stW2, 30, 80) : null,
      stochCaption: stochTag() + ' · DAILY',
      /* names the strip the candles take their colour from — in this pane a
         green candle can be a down day, so leaving that unstated would read
         as a rendering bug rather than the intended signal.
         STEADY earns its own word for the same reason: with it armed the two
         lines can be visibly crossed here while the candles still show the old
         regime, which is the deliberate lag and not a stale render. */
      stochWCaption: stochWTag() + ' · WEEKLY SCALE · CANDLE COLOUR'
        + (wbState.cfg.p2.stochSteady ? ' (STEADY)' : ''),
    }]);
  }
  if (show('p1')) {
    const sym = effSym(wbState.cfg.p1);
    const d = daily(sym);
    /* Pro 1 = the SWING tier (owner naming 2026-07-22): daily bars, and the
       doctrine circles live on ITS daily strip — that's the swing signal. */
    panes.push([d.bars, d.st, stochMarks(d.st), 'PRO 2 · SWING · ' + sym, {
      window: paneWindow(wbState.days, d.bars), offset: wbState.off, panKey: 'off', daysKey: 'days', nav: true,
      tier: 'Pro 2', sym, cfg: wbState.cfg.p1,
      pivots: wbState.cfg.p1.srSwing ? d.piv.swing : d.piv.week, smas: smaList(wbState.cfg.p1), rsi: d.rsi,
      stW: null,   /* Pro 1 = daily stoch only (owner ruling 2026-07-17, no weekly overlay) */
      stochCaption: stochTag() + ' · DAILY',
    }]);
  }
  /* Pro 3 = the day-trading tier: real 5-min intraday when the desk is live,
     an EOD daily fallback otherwise. Both carry the range navigator. */
  if (show('p3')) {
    const sym = effSym(wbState.cfg.p3);
    const d = daily(sym);
    const intra = wbState.intraday && wbState.intraday[sym];
    if (intra) {
      /* Terminal-fitted intraday (2026-07-22): Pro 3 displays 15-MINUTE bars
         (the 5-min feed aggregated via intraTo15) with the ISTOCH 10-3-3 slow
         stochastic — both established from the terminal's own Pro 3 hover
         readout; see the ISTOCH comment in data.js for the fit evidence. */
      /* EXT off → regular session only, the bar set ISTOCH was fitted against.
         EXT on → pre/post bars join the series, shaded in the chart body so a
         thin 4am print is never mistaken for regular-hours conviction. */
      const intra15 = intraTo15(wbState.cfg.p3.ext ? intra : regularOnly(intra));
      const ist = stochSeries(intra15, ISTOCH);
      const extOn = wbState.cfg.p3.ext && intra15.x && intra15.x.some(v => v);
      panes.push([intra15, ist, stochMarks(ist), 'PRO 3 · DAY TRADING · ' + sym + ' · 15-MIN' + (extOn ? ' · EXT' : ''), {
        /* no presets: the range navigator sets the window (in 15-min bars)
           anywhere within the ~5-day intraday feed */
        window: paneWindow(wbState.days3, intra15), offset: wbState.off3, panKey: 'off3', daysKey: 'days3', nav: true,
        tier: 'Pro 3', sym, cfg: wbState.cfg.p3, intraday: true,
        pivots: wbState.cfg.p3.srSwing ? d.piv.swing : d.piv.day, smas: smaList(wbState.cfg.p3), rsi: rsiSeries(intra15),
        stW: null,   /* Pro 3 = intraday stoch only (owner ruling 2026-07-17, no daily overlay) */
        stochCfgNative: ISTOCH,
        stochCaption: stochTagOf(ISTOCH) + ' · 15-MIN',
      }]);
    } else {
      maybeFetchIntraday(sym);
      panes.push([d.bars, d.st, stochMarks(d.st), 'PRO 3 · DAY TRADING · ' + sym + ' EOD', {
        window: paneWindow(wbState.days3d, d.bars), offset: wbState.off3d, panKey: 'off3d', daysKey: 'days3d', nav: true,
        tier: 'Pro 3', sym, cfg: wbState.cfg.p3,
        pivots: wbState.cfg.p3.srSwing ? d.piv.swing : d.piv.day, smas: smaList(wbState.cfg.p3), rsi: d.rsi,
        stW: null,   /* Pro 3 = intraday stoch only (owner ruling 2026-07-17, no daily overlay) */
        stochCaption: stochTag() + ' · DAILY (INTRADAY PENDING)',
      }]);
    }
  }
  return { panes, dailyCache };
}

function wbChartsFinish(chart, panes, dailyCache) {
  const { GAP, H, W, line } = chart;
  const drawPane = (x0, w, bars, st, marks, caption, opts) => wbDrawPane(chart, x0, w, bars, st, marks, caption, opts);
  /* pane-bar visibility already applied up-front, before the height measure */
  const pw = (W - GAP * (panes.length - 1)) / panes.length;
  panes.forEach((p, idx) => drawPane(idx * (pw + GAP), pw, ...p));
  /* geometry for wheel-zoom hit-testing: which pane the cursor is over + its
     window key and bar series (see the window 'wheel' handler) */
  wbState.viewW = W;
  wbState.paneGeom = panes.map((p, idx) => ({ x0: idx * (pw + GAP), x1: idx * (pw + GAP) + pw, daysKey: p[4].daysKey, bars: p[0], cfg: p[4].cfg }));
  for (let idx = 1; idx < panes.length; idx++) {
    line(idx * (pw + GAP) - GAP / 2, 8, idx * (pw + GAP) - GAP / 2, H - 8, { stroke: WB.grid, 'stroke-width': 1 });
  }
  /* when a pane grafted today's forming candle, the stamp reads today + the
     latest intraday bar time (local) instead of the EOD "As of" date, with the
     ~15-min-delay caveat so the live bar is never mistaken for real-time */
  let liveAt = null;
  for (const k in dailyCache) { const L = dailyCache[k].live; if (L && (!liveAt || L > liveAt)) liveAt = L; }
  if (liveAt) {
    /* Intraday graft: same stamp grammar as every other panel, with the delay
       now MEASURED off the latest bar rather than the old hardcoded
       "~15-min delayed" guess (owner format 2026-07-28). */
    const liveIso = liveAt.replace(' ', 'T') + ':00Z';
    applyStamp(document.getElementById('chartsStamp'), liveIso, liveAt.slice(0, 10), 'age');
  }
  captureWbReadings(panes);
  syncZoomPressed();
  syncLockPressed();
}

/* one pane = caption · price (+SMA/pivots) · volume · stochastic strip */
/* `chart` is what every pane draws with: the canvas and its size, the line and text helpers, the hover card. `pane`
   is this pane's own: what it was asked to draw and, from wbPaneLayout on, where everything sits. Each part takes
   what it uses from the two and hands on what later parts need; the order below is the paint order. */
function wbDrawPane(chart, x0, w, bars, st, marks, caption, opts) {
  const pane = { x0, w, bars, st, marks, caption, opts };
  Object.assign(pane, wbPaneLayout(chart, pane));  /* gutters, the bars in view, how the height is shared out */
  wbPaneBackdrop(chart, pane);                     /* the caption and the extended-hours tint */
  Object.assign(pane, wbPaneScale(pane));          /* the price range: the bars, Bollinger, the pivots */
  wbPaneAxis(chart, pane);                         /* the price ladder and the pivot lines */
  wbPaneOverlays(chart, pane);                     /* Bollinger and the moving averages */
  Object.assign(pane, wbPaneCandles(chart, pane)); /* the candles or the close line, with the volume bars */
  wbPaneVolume(chart, pane);                       /* volume and its average */
  wbPaneStrips(chart, pane);                       /* the stochastic strips and their markers */
  wbPaneTimeAxis(chart, pane);                     /* the time labels */
  wbPaneLastPrice(chart, pane);                    /* the last-price flag */
  wbPanePointer(chart, pane);                      /* the crosshair, the readout, dragging and the resize grips */
  wbPaneNavigator(chart, pane);                    /* the range navigator */
}

function wbPaneLayout(chart, pane) {
  const { H, line, text } = chart;
  const { bars, marks, opts, st, w, x0 } = pane;
  /* Right gutter widened 46 → 64 to carry the larger ladder below. It is the
     ladder that sets this number: tick + gap is 11px, leaving ~53px, which
     fits "1,280.00" at 11px IBM Plex Mono (~6.6px/char). A five-figure price
     would still clip — as it did at 46 — but nothing in this workbench's
     roster reaches one, and buying for it would cost every pane real plot
     width every day to cover a case that does not occur. */
  /* 64 → 70 (owner request 2026-08-17). The extra 6px buys two things that
     both live in this gutter: the AX.pad hairline that lifts the axis off the
     candles, and the rail line the ticks now hang from. Without widening,
     both would be paid for out of the label column, and "1,280.00" needs
     every pixel of the ~53px it already has. 70 → 73 when the flag's point
     was sharpened: the longer notch comes out of the flag's own body, so
     without the extra 3px sharpening the arrow would have quietly shortened
     how long a price can be before it clips. */
  const padR = 73;
  const plotW = w - padR - 6;

  /* ── axis ladders ───────────────────────────────────────────────────────
     Owner request 2026-08-13, against a reference-terminal screenshot: "a
     line scale of the pricing, bright, nice, great font". The three ladders
     had drifted to 8px, 9px and 9px in --color-text-secondary, which reads
     as a faint annotation rather than the ruler the eye actually navigates
     by — and the stochastic ladder carried no tick at all, so its numbers
     floated free of the column the other two formed.
     ONE spec now drives all three, because the thing being copied is not a
     font size but a single continuous edge running the height of the pane;
     three independently-tuned sizes cannot produce that however carefully
     each is chosen. Volume stays deliberately subordinate in secondary ink:
     it is a supporting histogram, and giving it the same weight as price
     would flatten the hierarchy the brightness exists to create.
     tabular-nums is stated even though IBM Plex Mono is already
     fixed-advance — it costs nothing and keeps the column true if the stack
     ever falls back to a proportional face. */
  /* AX.pad — the hairline between the plot and the axis (owner request
     2026-08-17: "put a hairline distance between the candle and the price
     arrow… ours is, like, touching the candle right now", explicitly MUCH
     less than the reference screenshot's gap). It was zero: ticks began
     exactly at the plot edge and the price flag's notch tip actually crossed
     2px INTO the plot, so on a bar sitting at the right edge the flag and the
     candle were one shape. Everything in the gutter now measures from railX,
     so the gap is set once and the ladder, the rail and both price flags move
     together — three separate offsets is how the notch came to overlap in the
     first place. */
  const AX = { tick: 7, gap: 4, pad: 4, big: 11, small: 9 };
  const railX = x0 + 6 + plotW + AX.pad;
  const axisRow = (str, ty, size, fill) => {
    line(railX, ty, railX + AX.tick, ty, { stroke: 'var(--color-text-secondary)', 'stroke-width': 1 });
    text(str, railX + AX.tick + AX.gap, ty + size / 3, {
      'font-size': size, fill, 'font-variant-numeric': 'tabular-nums', 'font-weight': 500,
    });
  };
  /* The bar the ticks hang from (owner request 2026-08-17, same reference
     terminal). Drawn PER LADDER rather than as one line down the pane: the
     reference breaks it at each scale boundary, and that break is what says
     the 0–100 below is a different scale from the prices above rather than a
     continuation of them. Same secondary ink as the ticks — it is the ruler's
     spine, not a mark, and giving it label weight would pull the eye off the
     numbers it exists to organise. */
  const axisRail = (y1, y2) =>
    line(railX, y1, railX, y2, { stroke: 'var(--color-text-secondary)', 'stroke-width': 1 });
  const n = Math.min(opts.window, bars.c.length);
  /* pan offset = bars hidden off the right edge (0 = latest bar visible) */
  const off = Math.max(0, Math.min(opts.offset || 0, bars.c.length - n));
  const end = bars.c.length - off;
  const i0 = end - n;
  const x = i => x0 + 6 + (i - i0 + 0.5) / n * plotW;
  const slotW = plotW / n;
  const bodyW = Math.max(1, Math.min(9, slotW * 0.66));
  /* vertical layout flexes with the toggles: price takes whatever the
     volume strip and 1–2 stochastic strips (native + weekly) leave over */
  /* Each strip carries ITS OWN doctrine marks (owner ruling 2026-07-22:
     Pro 1 = swing → circles on the DAILY strip; Pro 2 = long-term → circles
     on the WEEKLY strip): 4th tuple slot = the marks object to draw, or null. */
  const strips = [];
  if (opts.cfg.stoch) strips.push(['native', st, opts.stochCaption, opts.hideNativeMarks ? null : marks]);
  if (opts.cfg.stochW && opts.stW) strips.push(['weekly', opts.stW, opts.stochWCaption || (stochWTag() + ' · WEEKLY SCALE'), opts.marksW || null]);
  /* strip identity → its stochPartial, filled only for a strip whose real %D does not exist yet (see the warm-up block); the crosshair reads it */
  const partials = {};
  /* Volume + stochastic pane heights are user-draggable (the resize bars
     below) and persisted per pane; the PRICE pane absorbs the change
     (owner request 2026-07-16). The weekly strip has its OWN height
     (stochWH) so the divider between daily and weekly is movable too
     (owner request 2026-07-22). Defaults match the prior fixed sizes. */
  let vH = opts.cfg.vol ? (opts.cfg.volH ?? 50) : 0;
  /* heights keyed by strip IDENTITY, not array position (Codex #147): with the
     native stoch toggled off but weekly on, the lone weekly strip must still
     read/write ITS height (stochWH), not the hidden daily strip's stochH */
  const hasN = strips.some(([w]) => w === 'native');
  const hasW = strips.some(([w]) => w === 'weekly');
  let sH = hasN ? (opts.cfg.stochH ?? (hasW ? 68 : 88)) : 0;
  let sWH = hasW ? (opts.cfg.stochWH ?? (hasN ? sH : 88)) : 0;
  const pY = 22;
  /* bottom reserve holds the x-axis month labels + the range navigator
     strip (opts.nav); fixed so chartBot lines up across panes */
  const navReserve = opts.nav ? 58 : 30;
  /* Re-clamp restored/toggled heights so the price pane can never be squeezed
     below MIN_PH: a persisted volH/stochH plus a later indicator toggle (e.g.
     turning the weekly stochastic back on → the stoch block doubles) could
     otherwise overflow and push panes off-canvas. The pointerdown clamp only
     bounds future drags, not stored/invalidated values (Codex #114). Scale
     volume + stochastic down together to fit. */
  const MIN_PH = 140;
  /* The band above each strip holds the caption (8px type, its glyphs reach
     ~10px above the strip) AND the white resize-grip pill. They shared the
     14px band until 2026-10-19 (owner: "fix the resize grip pills") — the
     pill is centred and the caption starts at the left, so any caption wider
     than about half the plot ran underneath it ("STOCH 14-3-3 · DAILY" lost
     its "· DAILY") and on a phone every strip caption did. 20px gives the
     pill a row of its own ABOVE the caption: pill centre GRIP_UP (16) above
     the strip top, i.e. 18.5..13.5, clear of the caption's glyph tops (~10.3)
     and of the block above (20). Never narrower: three sites read it. */
  const STRIP_GAP = 20, GRIP_UP = 16;
  const gaps = (vH ? 8 : 0) + strips.length * STRIP_GAP;
  const hBudget = H - pY - navReserve - MIN_PH - gaps;
  const hNeed = vH + sH + sWH;
  if (hNeed > hBudget && hNeed > 0) {
    const scale = Math.max(0, hBudget) / hNeed;
    vH = vH ? Math.max(16, Math.round(vH * scale)) : 0;
    sH = sH ? Math.max(24, Math.round(sH * scale)) : 0;
    sWH = sWH ? Math.max(24, Math.round(sWH * scale)) : 0;
  }
  const stripHs = strips.map(([which]) => (which === 'weekly' ? sWH : sH));
  const pH = H - pY - navReserve - (vH ? vH + 8 : 0) - strips.length * STRIP_GAP - stripHs.reduce((a, b) => a + b, 0);
  const vY = pY + pH + (vH ? 8 : 0);
  let stripCursor = vY + vH;
  const stripTops = strips.map((_, i) => { stripCursor += STRIP_GAP; const y = stripCursor; stripCursor += stripHs[i]; return y; });
  const chartBot = strips.length ? stripCursor : vY + vH;
  return { AX, GRIP_UP, STRIP_GAP, axisRail, axisRow, bodyW, chartBot, end, hasN, hasW, i0, n, off, pH, pY, padR,
    partials, plotW, railX, sH, sWH, slotW, stripHs, stripTops, strips, vH, vY, x };
}

function wbPaneBackdrop(chart, pane) {
  const { svg, text } = chart;
  const { bars, caption, chartBot, end, i0, opts, pY, slotW, x, x0 } = pane;
  text(caption, x0 + 6, 13, { 'font-size': 9, 'font-weight': 600, 'letter-spacing': '.08em', 'font-family': 'var(--font-sans)' });

  /* Extended-hours backdrop (owner request 2026-07-29). Drawn first so every
     candle, band and gridline lands on top of it. Pre/post bars are thin —
     a 5-lot print moves them — so they get a tinted regime band rather than
     being passed off as regular-session conviction. Contiguous runs merge
     into one rect: two per day at most, not one per bar. */
  if (opts.intraday && bars.x) {
    for (let i = i0; i < end; i++) {
      if (!bars.x[i]) continue;
      let j = i;
      while (j + 1 < end && bars.x[j + 1]) j++;
      const left = x(i) - slotW / 2;
      svg.appendChild(svgEl('rect', {
        x: left, y: pY, width: Math.max(1, x(j) + slotW / 2 - left), height: Math.max(0, chartBot - pY),
        fill: 'var(--color-border)', 'fill-opacity': 0.35, 'pointer-events': 'none',
      }));
      i = j;
    }
  }
}

function wbPaneScale(pane) {
  const { bars, end, i0, opts, pH, pY } = pane;
  let hi = -Infinity, lo = Infinity;
  for (let i = i0; i < end; i++) { hi = Math.max(hi, bars.h[i]); lo = Math.min(lo, bars.l[i]); }
  /* Bollinger Bands (20, 2) — the day-trading envelope; bands join the
     price range so they never clip */
  let bb = null;
  if (opts.cfg.bb) {
    bb = { u: [], m: [], l: [] };
    for (let i = i0; i < end; i++) {
      if (i < 19) { bb.u.push(null); bb.m.push(null); bb.l.push(null); continue; }
      let sum = 0, sum2 = 0;
      for (let j = i - 19; j <= i; j++) { sum += bars.c[j]; sum2 += bars.c[j] * bars.c[j]; }
      const m = sum / 20;
      const sd = Math.sqrt(Math.max(0, sum2 / 20 - m * m));
      bb.u.push(m + 2 * sd); bb.m.push(m); bb.l.push(m - 2 * sd);
      hi = Math.max(hi, m + 2 * sd); lo = Math.min(lo, m - 2 * sd);
    }
  }
  const srOn = opts.cfg.sr;
  const pivots = (opts.pivots || [])
    .filter(([name]) => srOn[Number(name.slice(1))])
    .filter(([, v]) => v > lo * 0.95 && v < hi * 1.05);
  for (const [, v] of pivots) { hi = Math.max(hi, v); lo = Math.min(lo, v); }
  const pad = (hi - lo) * 0.05 || 1;
  hi += pad; lo -= pad;
  const py = v => pY + (hi - v) / (hi - lo) * pH;
  return { bb, hi, lo, pivots, py };
}

function wbPaneAxis(chart, pane) {
  const { line, text } = chart;
  const { AX, axisRail, axisRow, hi, lo, pH, pY, pivots, plotW, py, x0 } = pane;
  /* Dense, evenly-spaced price ladder NUMBERS like the reference terminal
     (owner request 2026-07-20): ~12-15 nice-numbered levels. The horizontal
     gridlines were removed 2026-07-22 to match the terminal's clean panels —
     the axis numbers stay, no lines cross the chart. rawStep is snapped to the
     NEAREST 1/2/2.5/5/10 × 10ⁿ "nice" value so labels stay round. */
  /* ~13 levels where the pane is tall enough, but never closer than AX.big + 4 px apart: on a phone the price
     pane is a few hundred px tall and 13 levels stacked 17 labels on top of one another (browser test 2026-10-24) */
  const rawStep = (hi - lo) / Math.max(2, Math.min(13, Math.floor(pH / (AX.big + 5))));
  const mag = Math.pow(10, Math.floor(Math.log10(rawStep)));
  const norm = rawStep / mag;
  let nice = 1;
  for (const c of [1, 2, 2.5, 5, 10]) if (Math.abs(c - norm) < Math.abs(nice - norm)) nice = c;
  let tick = nice * mag;
  while (tick / (hi - lo) * pH < AX.big + 4) tick = wbNextNice(tick);
  axisRail(pY, pY + pH);
  for (let v = Math.ceil(lo / tick) * tick; v < hi; v += tick) {
    /* a ruler notch at the axis edge, NOT a gridline crossing the chart */
    axisRow(fmtPrice(v), py(v), AX.big, 'var(--color-text-primary)');
  }
  for (const [name, v] of pivots) {
    /* SOLID, at full strength, in chart-native colour (owner request
       2026-08-13 with a reference screenshot: "displayed as such. Solid and
       look at the color").
       These were dashed at 0.7 opacity in --color-accent / --color-gain, and
       the colour was the real fault: those tokens are the page's LIGHT-theme
       values, picked to be text-safe on cream (#96610F, #177C4B). Painted on
       this pane's black canvas they go muddy — the amber reads brown and the
       green reads bottle. The workbench already solves this for %K/%D with
       chart-native hexes rather than page tokens, and pivots now do the same.
       A second benefit: support no longer borrows --color-gain, so the
       P&L-only colour rule is not bent to mean "support" here. */
    const pcol = name[0] === 'R' ? WB.res : WB.sup;
    line(x0 + 6, py(v), x0 + 6 + plotW, py(v), { stroke: pcol, 'stroke-width': 1 });
    text(name + ': ' + fmtPrice(v), x0 + 8, py(v) - 4, { fill: pcol, 'font-size': 10, 'font-weight': 600 });
  }
}

function wbPaneOverlays(chart, pane) {
  const { svg } = chart;
  const { bars, bb, end, hi, i0, lo, opts, py, x } = pane;
  /* Bollinger envelope — dashed, neutral, like the reference Pro 3 */
  if (bb) {
    const mk = arr => {
      let d = '';
      for (let rel = 0; rel < arr.length; rel++) {
        if (arr[rel] == null) continue;
        d += (d ? 'L' : 'M') + x(i0 + rel).toFixed(1) + ' ' + py(arr[rel]).toFixed(1);
      }
      return d;
    };
    for (const [key, dash, op] of [['u', '5 4', 0.75], ['l', '5 4', 0.75], ['m', '2 4', 0.45]]) {
      const d = mk(bb[key]);
      if (d) svg.appendChild(svgEl('path', { d, fill: 'none', stroke: 'var(--color-text-secondary)', 'stroke-width': 1, 'stroke-dasharray': dash, 'stroke-opacity': op }));
    }
  }

  /* SMA stack (doctrine: layered dynamic S/R) */
  for (const [len, color] of opts.smas || []) {
    let d = '';
    for (let i = Math.max(i0, len - 1); i < end; i++) {
      let sum = 0;
      for (let j = i - len + 1; j <= i; j++) sum += bars.c[j];
      const v = sum / len;
      if (v > lo && v < hi) d += (d ? 'L' : 'M') + x(i).toFixed(1) + ' ' + py(v).toFixed(1);
      else d = d && d + 'M' + x(i).toFixed(1) + ' ' + py(Math.min(hi, Math.max(lo, v))).toFixed(1);
    }
    /* 2px at FULL opacity (owner report 2026-08-17: "I can barely see the
       ave. lines"). They were a 1px hairline at 0.8 — thin enough that a
       dense candle field simply swallowed them, and the 20% wash took the
       rest. The colours themselves are already the dark sub-theme's bright
       purple/yellow/white, so weight and opacity are what was missing, not
       hue. Deliberately still THINNER than the S/R rules and the crosshair:
       an average is a trailing reference, not a level, and matching their
       weight would flatten the pane's hierarchy. */
    if (d) svg.appendChild(svgEl('path', { d, fill: 'none', stroke: color, 'stroke-width': 2, 'data-sma': String(len) }));
  }

  /* The SMA price display — a right-edge price tag at each enabled SMA — was
     removed from all three panes on 2026-08-08 (owner request). The SMA lines
     themselves are untouched; only the numeric tags are gone. */
}

function wbPaneCandles(chart, pane) {
  const { line, svg } = chart;
  const { bars, bodyW, end, i0, opts, py, vH, vY, x } = pane;
  let vMax = 0;
  if (opts.cfg.vol) for (let i = i0; i < end; i++) vMax = Math.max(vMax, bars.v[i]);
  const isLine = opts.cfg.type === 'line';
  /* `opts.colorSt` (Pro 2 only) colours the candles by a STOCHASTIC CROSSOVER
     instead of the day's open/close — %K (red) above %D (yellow) = green,
     below = red. The owner reads that pane for long-term entries, where "is
     momentum with me" is the decision and a single day's direction is noise.

     The series passed in is the WEEKLY-SCALE 92-15-15, not the fast daily
     (owner ruling 2026-07-30): on a long-term pane the regime that matters is
     the long-term one. It is computed independently of the weekly OVERLAY
     toggle, so turning that strip off changes what is drawn, never what the
     candles mean.

     CONSEQUENCE, deliberately accepted: in this pane a green candle can be a
     DOWN day. The body still shows direction — open vs close positions it —
     but the fill now means momentum regime, not today's result. */
  const cst = opts.colorSt;
  const byStoch = !!(cst && cst.k && cst.d);
  /* STEADY COLOUR (owner request 2026-08-05, from a reference platform whose
     Pro 2 equivalent flips a handful of times in two years where ours flips
     every few weeks).
     The rule is a BAND, and the owner's ruling on it is explicit: a
     crossover INSIDE 30–80 must change the colour; a crossover out in the
     extremes must not. It matches the doctrine the pane already follows —
     "a cross that's still stuck up near the top hasn't confirmed the turn
     yet, you want to see it actually breaking down into the band" — so the
     colour turns bearish only once %K has dropped BELOW 80, and bullish only
     once it has climbed ABOVE 30. Until then the previous regime holds.
     An alternative rule requiring %K and %D to SEPARATE by a few points was
     built and measured (it flickers less: 305 colour changes against the
     band's 413 over ~2y across the 25 charted symbols, and 2 runs of <=5
     bars against 56). It is REJECTED, and the reason is not the numbers: a
     separation threshold silently skips a real mid-band crossover whenever
     the two lines cross and stay close, which is precisely the event this
     pane exists to show. Fewer repaints is worth nothing if the one that
     matters is the one dropped.
     Deliberate consequence: with the band armed the strip can show the two
     lines visibly crossed while the candles still read the old regime —
     that is a cross out in an extreme being ignored on purpose, not a stale
     render, which is why the caption names the mode.
     Computed across the WHOLE series, never the visible window. The state
     carries forward from bar to bar, so seeding it at i0 would make a
     candle's colour depend on where the viewport happens to start — the same
     bar would change colour as you zoom, which is the kind of bug that
     destroys trust in the pane. */
  let hystUp = null;
  if (byStoch && cst.band) {
    const [lo, hi] = cst.band;
    hystUp = new Array(bars.c.length).fill(null);
    let state = null;
    for (let i = 0; i < bars.c.length; i++) {
      const k = cst.k[i], d = cst.d[i];
      if (k == null || d == null) continue;      // still warming up
      if (state === null) state = k > d;         // seed on the first usable bar
      else if (state && k < d && k < hi) state = false;
      else if (!state && k > d && k > lo) state = true;
      hystUp[i] = state;
    }
  }
  const barUp = i => {
    if (hystUp && hystUp[i] != null) return hystUp[i];
    if (byStoch) {
      const k = cst.k[i], d = cst.d[i];
      /* Before the stochastic warms up (the leading bars are null) there is
         no regime to show, so those fall back to price direction rather than
         defaulting everything to one colour. */
      if (k != null && d != null) return k > d;
    }
    return bars.c[i] >= bars.o[i];
  };
  let closeD = '';
  for (let i = i0; i < end; i++) {
    const up = barUp(i);
    const col = up ? WB.up : WB.down;
    const cx = x(i);
    if (isLine) {
      closeD += (closeD ? 'L' : 'M') + cx.toFixed(1) + ' ' + py(bars.c[i]).toFixed(1);
    } else {
      line(cx, py(bars.h[i]), cx, py(bars.l[i]), { stroke: col, 'stroke-width': 1 });
      svg.appendChild(svgEl('rect', { x: cx - bodyW / 2, y: py(Math.max(bars.o[i], bars.c[i])), width: bodyW, height: Math.max(1, Math.abs(py(bars.o[i]) - py(bars.c[i]))), fill: col, 'shape-rendering': 'crispEdges' }));
    }
    /* VOLUME keeps price direction even in the stochastic-coloured pane: a
       volume bar is a fact about that one day, and tinting it by a momentum
       regime would make the histogram claim something it does not measure. */
    if (vMax) {
      const vcol = bars.c[i] >= bars.o[i] ? WB.up : WB.down;
      svg.appendChild(svgEl('rect', { x: cx - bodyW / 2, y: vY + vH - (bars.v[i] / vMax) * vH, width: bodyW, height: (bars.v[i] / vMax) * vH, fill: vcol, 'shape-rendering': 'crispEdges' }));
    }
  }
  /* line style draws closes in gain-green, like the reference platform */
  if (closeD) svg.appendChild(svgEl('path', { d: closeD, fill: 'none', stroke: WB.up, 'stroke-width': 1.5 }));
  return { vMax };
}

function wbPaneVolume(chart, pane) {
  const { svg, text } = chart;
  const { AX, axisRail, axisRow, bars, end, i0, opts, vH, vMax, vY, x, x0 } = pane;
  /* VOLUME AVERAGE — the reference platform's yellow line over the histogram
     (owner request 2026-08-12). 20-period, the standard: it is what makes a
     bar readable as heavy or light, since "big volume" only means anything
     against the recent norm.

     Three things are deliberate. It is drawn from the WHOLE series, not the
     visible window, so the leading visible bars carry a real average instead
     of the line starting 20 bars into the pane — the same rule the Pro 2
     colour state machine follows, and for the same reason: a line that
     changes as you zoom is not trustworthy. It uses a ROLLING sum rather than
     re-summing 20 bars per point, because the 'All' span is ~9,000 bars
     across three panes and the per-bar form is the shape of work that cost
     this project a 2.6s render once already. And it CLAMPS to the strip top:
     vMax is the max of the VISIBLE window while the average reaches back
     before it, so an average above everything on screen would otherwise draw
     up into the price pane. */
  const VOL_MA = 20;
  if (vMax && bars.v && bars.v.length >= VOL_MA) {
    let vd = '', run = 0;
    const first = Math.max(i0, VOL_MA - 1);
    for (let j = first - VOL_MA + 1; j <= first; j++) run += bars.v[j];
    for (let i = first; i < end; i++) {
      if (i > first) run += bars.v[i] - bars.v[i - VOL_MA];
      const yv = Math.max(vY, vY + vH - (run / VOL_MA / vMax) * vH);
      vd += (vd ? 'L' : 'M') + x(i).toFixed(1) + ' ' + yv.toFixed(1);
    }
    /* data-volma marks it apart from the stochastic %D lines, which share
       this yellow — otherwise neither a test nor a reader can tell which
       yellow path is which. */
    if (vd) svg.appendChild(svgEl('path', { d: vd, fill: 'none', stroke: WB.dLine, 'stroke-width': 1.2, 'stroke-linejoin': 'round', 'data-volma': '1' }));
  }
  if (opts.cfg.vol) text('VOL', x0 + 6, vY + 8, { 'font-size': 8, 'letter-spacing': '.08em' });
  /* volume numbering ruler (owner request 2026-07-23) — 2-3 nice-rounded
     levels (1.2M/800K-style via fmtVol) with the same tick-mark style as
     the price axis; scales to the visible window's own max each render. */
  if (vMax) {
    const vRaw = vMax / 3;
    const vMag = Math.pow(10, Math.floor(Math.log10(vRaw)));
    const vNorm = vRaw / vMag;
    let vNice = 1;
    for (const c of [1, 2, 2.5, 5, 10]) if (Math.abs(c - vNorm) < Math.abs(vNice - vNorm)) vNice = c;
    let vTick = vNice * vMag;
    /* labels at least AX.small + 3 px apart (a short phone strip overprinted 75.0M / 50.0M / 25.0M); one always stays */
    while (vTick / vMax * vH < AX.small + 3 && vTick * 2 <= vMax) vTick = wbNextNice(vTick);
    axisRail(vY, vY + vH);
    for (let v = vTick; v <= vMax; v += vTick) {
      const yv = vY + vH - (v / vMax) * vH;
      axisRow(fmtVol(v), yv, AX.small, 'var(--color-text-secondary)');
    }
  }
}

function wbPaneStrips(chart, pane) {
  const { line, svg, text } = chart;
  const { AX, axisRail, axisRow, bars, end, i0, opts, partials, plotW, railX, st, stripHs, stripTops, strips, x, x0 } = pane;
  /* stochastic strips (native + optional weekly) + doctrine markers */
  strips.forEach(([which, series, capText, strMarks], si) => {
    const yTop = stripTops[si];
    const hS = stripHs[si];
    const sy = v => yTop + hS - v / 100 * hS;
    /* Full 0-100 axis ladder every 20 (owner request 2026-07-20: show these
       numbers on the stochastic strips like the reference). The faint gridlines
       were removed 2026-07-22 to match the terminal's clean panels — number
       label only at each level, no line across the strip. */
    axisRail(yTop, yTop + hS);
    /* every 20 where the strip has room, else every 40 (a short phone strip overprinted all five) */
    const ladder = hS * 0.2 >= AX.small + 3 ? [0, 20, 40, 60, 80] : hS * 0.4 >= AX.small + 3 ? [0, 40, 80] : [0, 80];
    for (const g of ladder) {
      axisRow(String(g), sy(g), AX.small, 'var(--color-text-primary)');
    }
    /* Oversold/overbought bands in red on top of the ladder: the WEEKLY strip
       uses 30/80 to match the reference terminal (owner request 2026-07-20);
       daily/intraday keep the classic 20/80 the doctrine ◯ markers key off.
       The 20/40/60/80 levels are already labelled by the ladder above; the
       weekly 30 line is intentionally an unlabelled red band. */
    for (const g of (which === 'weekly' ? [30, 80] : [20, 80])) {
      line(x0 + 6, sy(g), x0 + 6 + plotW, sy(g), { stroke: WB.band, 'stroke-width': 1, 'stroke-opacity': 0.55 });
    }
    /* white dash-dot trigger line at 65 on the WEEKLY strip only — duplicates
       the reference terminal's weekly level (owner request 2026-07-20). */
    if (which === 'weekly') {
      line(x0 + 6, sy(65), x0 + 6 + plotW, sy(65), { stroke: '#eef2f7', 'stroke-width': 1, 'stroke-opacity': 0.75, 'stroke-dasharray': '5 3 1 3', 'stroke-linecap': 'round' });
      text('65', railX + AX.tick + AX.gap, sy(65) + 3, { 'font-size': 9, fill: '#eef2f7' });
    }
    for (const [key, col] of [['k', WB.kLine], ['d', WB.dLine]]) {
      let d = '';
      for (let i = i0; i < end; i++) {
        if (series[key][i] == null) continue;
        d += (d ? 'L' : 'M') + x(i).toFixed(1) + ' ' + sy(series[key][i]).toFixed(1);
      }
      if (d) svg.appendChild(svgEl('path', { d, fill: 'none', stroke: col, 'stroke-width': 1.5 }));
    }
    if (strMarks && SHOW_DOCTRINE_MARKS) {
      for (const i of strMarks.buys) if (i >= i0 && i < end) svg.appendChild(svgEl('circle', { cx: x(i), cy: sy(series.k[i]), r: 4, fill: 'none', stroke: WB.up, 'stroke-width': 1.8 }));
      for (const i of strMarks.sells) if (i >= i0 && i < end) svg.appendChild(svgEl('circle', { cx: x(i), cy: sy(series.k[i]), r: 4, fill: 'none', stroke: WB.down, 'stroke-width': 1.8 }));
    }
    text(capText, x0 + 6, yTop - 4, { 'font-size': 8, 'letter-spacing': '.08em' });
    /* Warm-up gate (Codex #147): a short daily series can be long enough for
       the 14-3-3 daily stoch yet far short of the 92-15-15 weekly scale
       (needs ~120 bars before %D exists) — and a strip left silently empty
       would not say why. Since 2026-10-16 (owner: "can it just do a partial
       display?", after a recent listing's weekly strip read INSUFFICIENT
       HISTORY) such a strip draws stochPartial instead: the same formula over
       the bars that exist, DASHED and dim so it cannot be read as the real
       setting, from the first bar it can say anything about up to the bar
       where the real line begins (the dashed path ends ON that first real
       point, so the two read as one line), with a note INSIDE the strip — the
       caption line above it is already full. Only the DRAWING reads it: the
       doctrine marks, the candle colour and the crosshair's plain readout stay
       on the real series, which is why a partial strip's candles are
       coloured by price and the note says so. The gate is "the series has no
       %D at all": a long series' own leading warm-up slots stay empty, as they
       always did. */
    {
      const cfgS = which === 'weekly' ? WSTOCH : (opts.stochCfgNative || STOCH);
      const warm = cfgS.k + cfgS.kSmooth + cfgS.d - 2;
      const hasD = series.d.some(v => v != null);
      const part = hasD ? null : stochPartial(bars, cfgS);
      const partOk = !!part && part.k.some(v => v != null);
      if (partOk) {
        partials[which] = part;
        for (const [key, col] of [['k', WB.kLine], ['d', WB.dLine]]) {
          let d = '', bridged = false;
          for (let i = i0; i < end; i++) {
            const real = series[key][i];
            if (real == null) {
              if (part[key][i] != null) d += (d ? 'L' : 'M') + x(i).toFixed(1) + ' ' + sy(part[key][i]).toFixed(1);
            } else if (d && !bridged) { d += 'L' + x(i).toFixed(1) + ' ' + sy(real).toFixed(1); bridged = true; }
          }
          if (d) svg.appendChild(svgEl('path', { d, fill: 'none', stroke: col, 'stroke-width': 1.5, 'stroke-opacity': 0.6, 'stroke-dasharray': '3 3', 'data-partial': key }));
        }
        const nBars = bars.c.length;
        const note = plotW >= 230
          ? 'PARTIAL — ' + nBars + ' OF ' + warm + ' BARS' + (which === 'weekly' && opts.colorSt ? ' · CANDLES BY PRICE' : '')
          : 'PARTIAL ' + nBars + '/' + warm;
        text(note, x0 + 6 + plotW - 4, yTop + 9, { 'font-size': 7, 'letter-spacing': '.04em', 'text-anchor': 'end', stroke: WB.canvas, 'stroke-width': 3, 'paint-order': 'stroke', 'data-partial-note': which });
      } else if (!hasD) {
        text('INSUFFICIENT HISTORY — NEEDS ~' + warm + ' BARS', x0 + 6 + plotW / 2 - 90, yTop + hS / 2 + 3, { 'font-size': 8, 'letter-spacing': '.06em' });
      }
    }
    if (which === 'native') {
      const pinned = stochPinned(st);
      if (pinned) {
        const bx = x0 + plotW - 104;
        svg.appendChild(svgEl('rect', { x: bx, y: yTop - 12, width: 112, height: 12, rx: 2, fill: 'var(--color-accent)', 'fill-opacity': 0.15 }));
        text(pinned + ' — TREND', bx + 4, yTop - 3, { 'font-size': 7, fill: 'var(--color-accent)', 'letter-spacing': '.04em' });
      }
    }
  });
}

function wbPaneTimeAxis(chart, pane) {
  const { H, line, text } = chart;
  const { bars, chartBot, end, i0, opts, pY, slotW, x } = pane;
  /* time axis LABELS: month boundaries on daily/weekly panes, session (day)
     boundaries on intraday ones. Labels only where they have ≥48px. The
     vertical gridlines were removed 2026-07-22 to match the terminal's clean
     panels — the date labels stay, no line crosses the chart. Intraday
     panes (Pro 3) get ONE exception (owner request 2026-07-24): a subtle
     full-height line at each day boundary, so a multi-day intraday window
     still shows where each trading day started — drawn at every boundary
     regardless of label spacing, since it's a sparse marker (one per day),
     not a dense grid. */
  /* intraday: the PACIFIC trading date (ptBarStamp), not the UTC slice of the raw stamp */
  const gridKey = opts.intraday ? (t => ptBarStamp(t).slice(0, 5)) : (t => t.slice(0, 7));
  const gridLabel = opts.intraday ? (t => ptBarStamp(t).slice(0, 5)) : (t => t.slice(0, 7));
  let lastLabelX = -Infinity;
  for (let i = i0 + 1; i < end; i++) {
    if (gridKey(bars.t[i]) !== gridKey(bars.t[i - 1])) {
      const gx = x(i) - slotW / 2;
      if (opts.intraday) line(gx, pY, gx, chartBot, { stroke: 'var(--color-border-hover)', 'stroke-width': 1, 'stroke-opacity': 0.6 });
      if (gx - lastLabelX >= 48) {
        text(gridLabel(bars.t[i]), gx + 2, opts.nav ? chartBot + 12 : H - 4, { 'font-size': 8 });
        lastLabelX = gx;
      }
    }
  }
}

function wbPaneLastPrice(chart, pane) {
  const { svg, text } = chart;
  const { AX, bars, hi, lo, opts, padR, py, railX } = pane;
  /* LAST-PRICE TAB — the reference terminal's white flag pinned to the price
     axis (owner request 2026-08-12). Painted BEFORE the crosshair so that
     when the pointer's own tag lands on the same row the crosshair wins:
     both live in the same 36px gutter, and the one tracking the pointer is
     the one being read at that moment.

     The price is the LIVE QUOTE, not the last bar's close, which is what
     makes it move on the tape's cadence rather than the chart's: the market
     poller refreshes the quote every 60s while prints are arriving and
     re-renders the workbench, so this tab follows it with no clock of its
     own. It falls back to the newest close when there is no quote — demo
     (no backend to quote from) and a live pane whose quote fetch failed.
     That fallback is real data either way, never a fabricated price.

     `bars.c.length - 1`, NOT `end - 1`: `end` is the last VISIBLE bar, so
     panning back through history would otherwise pin the tab to whatever
     old bar happened to be at the right edge and label a 2024 close as the
     current price. Price now is price now regardless of where the window
     sits, so the tab is clamped into the pane instead of scrolling out of
     it — matching the reference, which keeps the flag against the top or
     bottom edge once the tape leaves the drawn range. */
  const curPx = wbCurPx(opts.sym);
  const lastPx = Number.isFinite(curPx) ? curPx : bars.c[bars.c.length - 1];
  if (Number.isFinite(lastPx)) {
    const lpY = py(Math.min(hi, Math.max(lo, lastPx)));
    /* tagH/font raised with the ladder (2026-08-13). The tag was 8px beside a
       9px ladder — near-equal, so the flag still read as the dominant mark.
       Once the ladder went to 11px that inverted: the CURRENT price, the one
       number the eye should find first, became the smallest thing on the
       axis. Sized to sit above the ladder again rather than merely match it. */
    /* Body starts AT the rail, so the notch tip lands on the rail rather than
       in the plot — the reference does exactly this, letting the flag cover
       the ladder numbers it sits across while never touching the tape. */
    /* Sharper point (owner request 2026-08-17). It was a 4px notch on a 16px
       body — a ~127° wedge, which reads as a bevelled corner rather than an
       arrow. 7 on 14 is 90°: an unmistakable point, still blunt enough that
       the 1px tip doesn't disappear into the rail at this size. The body is
       SHORTENED to sharpen rather than the tip lengthened leftward, because
       lengthening it is what put the old tip inside the plot. */
    const notch = 7;
    const tagX = railX + notch, tagW = padR - AX.pad - notch - 8, tagH = 7;
    /* Pentagon, not a rect: the notch points at the axis so the flag reads as
       marking a level rather than floating beside one. */
    svg.appendChild(svgEl('path', {
      d: `M${tagX - notch} ${lpY}L${tagX} ${lpY - tagH}H${tagX + tagW}V${lpY + tagH}H${tagX}Z`,
      fill: 'var(--color-text-primary)',
      'pointer-events': 'none',
    }));
    /* Neutral white/dark, never gain-red or loss-green: those colours are
       P&L-only on this desk, and a price level is not a P&L. */
    text(fmtPrice(lastPx), tagX + 3, lpY + 3.5, {
      fill: 'var(--color-bg)', 'font-size': 11, 'font-weight': 700,
      'font-variant-numeric': 'tabular-nums',
    });
  }
}

function wbPanePointer(chart, pane) {
  const { H, W, hideTip, svg, tip } = chart;
  const { AX, GRIP_UP, STRIP_GAP, bars, chartBot, end, hasN, hasW, hi, i0, lo, n, off, opts, pH, pY, padR,
    partials, plotW, railX, sH, sWH, slotW, st, stripHs, stripTops, strips, vH, vY, x, x0 } = pane;
  /* per-pane crosshair + readout — full cross like the reference: the
     horizontal line tracks the pointer through the price area with a
     live price tag pinned to the axis */
  /* SOLID and in primary ink, matched to the reference terminal (owner
     request 2026-08-13, "copy pixel to pixel"). They were dotted 2-3 in
     --color-text-secondary, which on this black canvas reads as a faint
     suggestion; the reference draws a clean unbroken rule you can sight
     along. Honest limit: line weight and colour are matched by eye from a
     screenshot crop — the geometry (solid, 1px, full span) is exact, the
     exact grey value is not measurable from a lossy image. */
  const cross = svgEl('line', { y1: pY, y2: chartBot, stroke: 'var(--color-text-primary)', 'stroke-width': 1, visibility: 'hidden', 'pointer-events': 'none', 'data-cross': '1' });
  svg.appendChild(cross);
  const crossH = svgEl('line', { x1: x0 + 6, x2: x0 + 6 + plotW, stroke: 'var(--color-text-primary)', 'stroke-width': 1, visibility: 'hidden', 'pointer-events': 'none', 'data-cross': '1' });
  svg.appendChild(crossH);
  /* Pentagon notched at the axis, identical in shape to the last-price flag
     above — the reference uses one tag idiom for both, and inventing a second
     here would imply a distinction the chart does not make. They never read
     as ambiguous because this one only exists while the pointer is down the
     chart, and it is appended AFTER the price flag so it wins the row when
     both land together. */
  const crossTagBg = svgEl('path', { fill: 'var(--color-text-primary)', visibility: 'hidden', 'pointer-events': 'none', 'data-cross': '1' });
  svg.appendChild(crossTagBg);
  /* railX + notch + 3 — the body starts at the notch's base, and the 3px is
     the same left inset the last-price flag's own text uses. */
  const crossTag = svgEl('text', { x: railX + 10, 'font-size': 11, 'font-weight': 700, fill: 'var(--color-bg)', 'font-family': 'var(--font-mono)', 'font-variant-numeric': 'tabular-nums', visibility: 'hidden', 'pointer-events': 'none', 'data-cross': '1' });
  svg.appendChild(crossTag);
  const overlay = svgEl('rect', { x: x0 + 6, y: pY, width: plotW, height: chartBot - pY, fill: 'transparent', style: 'cursor: grab' });
  svg.appendChild(overlay);

  /* Draggable resize bars — one above the VOLUME pane, one above the
     STOCHASTIC strips (owner request 2026-07-16), and — when the weekly
     strip is on — one BETWEEN the daily and weekly strips (owner request
     2026-07-22): that middle bar trades height between the two strips
     (total constant, price pane untouched); the other two resize their
     pane with the price pane absorbing. All persist per pane. Painted
     AFTER the overlay so they grab the pointer first. */
  const resizeBar = (barY, kind, startH, startH2) => {
    svg.appendChild(svgEl('line', { x1: x0 + 6, y1: barY, x2: x0 + 6 + plotW, y2: barY, stroke: WB.label, 'stroke-width': 1, 'stroke-opacity': 0.4, 'shape-rendering': 'crispEdges', 'pointer-events': 'none' }));
    /* grab-handle pill widened + fully opaque (owner report 2026-07-23: too
       subtle to spot between volume and stochastic) — reads unmistakably as
       a draggable white bar now, same across every pane. data-grip names the
       bar it belongs to (S76 selects by it, never by the white fill). */
    const gw = 56;
    svg.appendChild(svgEl('rect', { x: x0 + 6 + plotW / 2 - gw / 2, y: barY - 2.5, width: gw, height: 5, rx: 2.5, fill: '#FFFFFF', 'pointer-events': 'none', 'data-grip': kind }));
    const hit = svgEl('rect', { x: x0 + 6, y: barY - 5, width: plotW, height: 10, fill: 'transparent', style: 'cursor: row-resize', 'data-grip-hit': kind });
    svg.appendChild(hit);
    hit.addEventListener('pointerdown', ev => {
      ev.preventDefault(); ev.stopPropagation();
      const box = svg.getBoundingClientRect();
      if (kind === 'stochSplit') {
        /* boundary drag: down grows the daily strip, shrinks the weekly */
        wbDrag = { resize: kind, cfg: opts.cfg, startH, startWH: startH2, startY: ev.clientY, scaleY: H / box.height, min: 30 };
        hideTip();
        return;
      }
      const navR = opts.nav ? 58 : 30;
      const budget = H - pY - navR - ((vH ? 8 : 0) + strips.length * STRIP_GAP) - 140; /* keep price ≥ 140px */
      const minH = kind === 'vol' ? 24 : 40;
      /* max for each bar = the budget minus everything it does NOT resize */
      const rawMax = kind === 'vol' ? budget - sH - sWH : kind === 'stoch' ? budget - vH - sWH : budget - vH - sH;
      wbDrag = { resize: kind, cfg: opts.cfg, startH, startY: ev.clientY, scaleY: H / box.height, min: minH, max: Math.max(minH, rawMax) };
      hideTip();
    });
  };
  if (vH) resizeBar(vY - 4, 'vol', vH);
  /* top bar resizes the FIRST strip by its identity — 'stochW' when the
     weekly strip stands alone (Codex #147: it must write stochWH, not the
     hidden daily strip's stochH) */
  if (strips.length) resizeBar(stripTops[0] - GRIP_UP, strips[0][0] === 'weekly' ? 'stochW' : 'stoch', stripHs[0]);
  if (hasN && hasW) resizeBar(stripTops[1] - GRIP_UP, 'stochSplit', sH, sWH);

  overlay.addEventListener('pointerdown', ev => {
    ev.preventDefault();
    const box = svg.getBoundingClientRect();
    wbDrag = { key: opts.panKey, x0: ev.clientX, off0: off, slotPx: slotW * (box.width / W), max: bars.c.length - n };
    hideTip();
  });
  overlay.addEventListener('pointermove', ev => {
    if (wbDrag) return;
    const box = svg.getBoundingClientRect();
    const mx = (ev.clientX - box.left) * (W / box.width);
    const i = Math.min(end - 1, Math.max(i0, i0 + Math.floor((mx - x0 - 6) / slotW)));
    hideTip();
    cross.setAttribute('x1', x(i)); cross.setAttribute('x2', x(i));
    cross.setAttribute('visibility', 'visible');
    const my = (ev.clientY - box.top) * (H / box.height);
    if (my >= pY && my <= pY + pH) {
      crossH.setAttribute('y1', my); crossH.setAttribute('y2', my);
      crossH.setAttribute('visibility', 'visible');
      /* Same pentagon geometry as the last-price flag, recomputed at the
         pointer's row rather than a rect's y, so the notch keeps pointing at
         the axis wherever it sits. */
      const cn = 7, cx = railX + cn, cw = padR - AX.pad - cn - 8, ch = 7;
      crossTagBg.setAttribute('d', `M${cx - cn} ${my}L${cx} ${my - ch}H${cx + cw}V${my + ch}H${cx}Z`);
      crossTagBg.setAttribute('visibility', 'visible');
      crossTag.setAttribute('y', my + 3.5);
      crossTag.textContent = fmtPrice(hi - (my - pY) / pH * (hi - lo));
      crossTag.setAttribute('visibility', 'visible');
    }
    /* ONE-line readout docked in a fixed box BELOW the chart (owner request
       2026-07-22): tier · sym · bar time · OHLC ±% · Vol · stoch (· SMAs).
       Constant position — it never covers the canvas; visibility (not
       display) toggling keeps the dock's height reserved, so no jumps. */
    const chg = i > 0 ? (bars.c[i] / bars.c[i - 1] - 1) * 100 : 0;
    const row = el('div', 'tip-row');
    row.appendChild(el('span', 'tip-date', (opts.tier ? opts.tier.toUpperCase() + ' · ' : '') + (opts.sym || wbState.sym) + ' · ' + fmtBarT(bars.t[i]) + ' · '));
    row.appendChild(document.createTextNode('O ' + fmtPrice(bars.o[i]) + ' H ' + fmtPrice(bars.h[i]) + ' L ' + fmtPrice(bars.l[i]) + ' C ' + fmtPrice(bars.c[i]) + ' '));
    row.appendChild(el('span', chg > 0 ? 'up' : chg < 0 ? 'down' : '', fmtPct(chg)));
    const bits = ['Vol ' + fmtVol(bars.v[i])];
    /* Pro 2's weekly-scale overlay IS its read (owner ruling 2026-07-26):
       when it's on, the crosshair line shows the weekly %K/%D only, not the
       daily native pair too — Pro 1 stays the daily/SWING read, Pro 2 is the
       LONG-TERM read. The daily strip still draws on the chart either way;
       only this text summary changes. Falls back to the daily reading ONLY
       when the weekly overlay is toggled off — "enabled" and "warmed up for
       this bar" are different things (Codex review, PR #183): scrolled into
       the ~120-bar warmup window (e.g. the All range) the weekly series is
       legitimately still null while the toggle is on, and that must omit
       the stochastic reading for this bar, not silently show daily. */
    const weeklyOn = opts.cfg.stochW && !!opts.stW;
    const weeklyReady = weeklyOn && opts.stW.k[i] != null;
    if (!weeklyOn && st.k[i] != null) bits.push('%K ' + st.k[i].toFixed(0) + ' %D ' + (st.d[i] == null ? '—' : st.d[i].toFixed(0)));
    if (opts.rsi && opts.rsi[i] != null) bits.push('RSI ' + opts.rsi[i].toFixed(0));
    if (weeklyReady) bits.push('W ' + opts.stW.k[i].toFixed(0) + '/' + (opts.stW.d[i] == null ? '—' : opts.stW.d[i].toFixed(0)));
    /* a bar the DASHED partial line covers reads out too, marked `~` — a line you can hover with no number beside it would invite a guess, and a bare
       number would pass for the real setting. Only where the real %K does not exist; everywhere else the plain readout above stands. */
    const pnum = v => (v == null ? '—' : v.toFixed(0));
    if (!weeklyOn && st.k[i] == null && partials.native && partials.native.k[i] != null) bits.push('%K~ ' + pnum(partials.native.k[i]) + ' %D~ ' + pnum(partials.native.d[i]));
    if (weeklyOn && !weeklyReady && partials.weekly && partials.weekly.k[i] != null) bits.push('W~ ' + pnum(partials.weekly.k[i]) + '/' + pnum(partials.weekly.d[i]));
    const smaParts = [];
    for (const [len] of opts.smas || []) {
      if (i < len - 1) continue;
      let sum = 0;
      for (let j = i - len + 1; j <= i; j++) sum += bars.c[j];
      smaParts.push('SMA' + len + ' ' + fmtPrice(sum / len));
    }
    row.appendChild(document.createTextNode(' · ' + bits.concat(smaParts).join(' · ')));
    tip.appendChild(row);
    tip.style.visibility = 'visible';
  });
  overlay.addEventListener('pointerleave', hideTip);
}

function wbPaneNavigator(chart, pane) {
  const { H, W, hideTip, line, svg, text } = chart;
  const { bars, end, i0, n, opts, plotW, x0 } = pane;
  /* ── range navigator: a scrollbar over the FULL available history. The lit
     window marks the visible bars; drag a handle to resize (zoom), the body
     to pan. Writes the same window/offset state as the preset buttons and
     drag-pan, so all stay in sync. Every pane carries it — Pro 3 too, since
     its window is now a plain bar count over the ~5-day intraday feed. */
  if (opts.nav) {
    const len = bars.c.length;
    const navX = x0 + 6, navW = plotW, navTop = H - 30, navH = 13;
    const pxPerBar = navW / len;
    const winX = navX + i0 * pxPerBar;
    const winW = Math.max(6, n * pxPerBar);

    svg.appendChild(svgEl('rect', { x: navX, y: navTop, width: navW, height: navH, rx: 3, fill: 'var(--color-surface-2)', stroke: 'var(--color-border)', 'stroke-width': 1 }));
    /* The track stays EMPTY. It used to carry a faint downsampled close
       sparkline "for context"; owner ruling 2026-08-13, against the
       reference terminal: "Do not draw any graphs there. It's just blank."
       Do not re-add it. The navigator's job is to say which slice of history
       is on screen and let you move it — a second, squashed rendering of the
       same prices answers a question the panes above already answer at full
       size, and at 13px tall it can only misrepresent them. The lit window,
       its grip and the end handles are the whole content. */

    const winRect = svgEl('rect', { x: winX, y: navTop, width: winW, height: navH, rx: 3, fill: '#FFFFFF', 'fill-opacity': 0.22, stroke: '#FFFFFF', 'stroke-width': 1, style: 'cursor: grab' });
    svg.appendChild(winRect);
    const midX = winX + winW / 2;
    for (const gx of [-3, 0, 3]) line(midX + gx, navTop + 3, midX + gx, navTop + navH - 3, { stroke: '#FFFFFF', 'stroke-width': 1, 'stroke-opacity': 0.7, 'pointer-events': 'none' });

    const startNavDrag = (ev, mode) => {
      ev.preventDefault();
      const box = svg.getBoundingClientRect();
      wbDrag = { mode, daysKey: opts.daysKey, navKey: opts.panKey, x0: ev.clientX, pxPerBar: pxPerBar * (box.width / W), len, i0Start: i0, endStart: end, nStart: n };
      hideTip();
    };
    winRect.addEventListener('pointerdown', ev => startNavDrag(ev, 'navPan'));
    const hw = 7;
    for (const [hx, mode] of [[winX, 'navLeft'], [winX + winW, 'navRight']]) {
      const handle = svgEl('rect', { x: hx - hw / 2, y: navTop - 1, width: hw, height: navH + 2, rx: 2, fill: '#FFFFFF', stroke: 'var(--color-bg)', 'stroke-width': 1, style: 'cursor: ew-resize' });
      svg.appendChild(handle);
      handle.addEventListener('pointerdown', ev => { ev.stopPropagation(); startNavDrag(ev, mode); });
    }

    /* window start/end dates under each handle */
    const dLabel = t => opts.intraday ? ptBarStamp(t) + ' PT' : t;
    text(dLabel(bars.t[i0]), navX, H - 4, { 'font-size': 8, fill: 'var(--color-text-secondary)' });
    const endLbl = dLabel(bars.t[end - 1]);
    text(endLbl, navX + navW, H - 4, { 'font-size': 8, fill: 'var(--color-text-secondary)', 'text-anchor': 'end' });
  }
}
