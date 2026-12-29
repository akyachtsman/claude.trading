'use strict';
/* scripts/panels/markets.js — the Markets window.
   One of the page's scripts: index.html loads them in order and they share one scope. */

/* ── Markets window (owner request 2026-07-20) ─────────────────────────────
   A compact markets tab: region tabs, three index tiles, a normalized
   multi-index %-change chart with timeframe toggles, and a sector grid. Tiles
   and sector cells read from the shared market feed; the chart series are
   demo-generated or fetched live (SPY/QQQ/IWM via deskQuote). */
const MKT_INDEX = [
  { key: 'sp', label: 'S&P 500', tile: 'S&P 500', proxy: 'SPY', color: '#2f6df0' },
  { key: 'nq', label: 'NASDAQ', tile: 'Nasdaq Composite', proxy: 'QQQ', color: '#7c3aed' },
  { key: 'ru', label: 'Russell 2000', tile: 'IWM (R2K proxy)', proxy: 'IWM', color: '#ea6a1e' },
  { key: 'dj', label: 'Dow Jones', tile: 'Dow Jones', proxy: 'DIA', color: '#0d9488' },
];
const MKT_SECTORS = [
  ['Technology', 'XLK'], ['Financials', 'XLF'], ['Health Care', 'XLV'], ['Cons. Disc.', 'XLY'],
  /* "Comm. Svcs", not "Communication": the stacked strip gives the label 67px
     and the full word needs 83, and it is the one name here that is a single
     unbreakable word. Abbreviating matches the panel's own convention for the
     other two long sectors rather than adding a font hack for one row. */
  ['Comm. Svcs', 'XLC'], ['Cons. Staples', 'XLP'], ['Energy', 'XLE'], ['Industrials', 'XLI'],
  ['Materials', 'XLB'], ['Utilities', 'XLU'], ['Real Estate', 'XLRE'],
];
const MKT_TFS = [['today', 'Today'], ['5d', '5D'], ['1m', '1M'], ['1y', '1Y'], ['2y', '2Y']];
const MKT_REGIONS = [['us', 'U.S.', true], ['eu', 'Europe', false], ['as', 'Asia', false], ['fx', 'FX', false]];
let mktState = { tf: 'today', region: 'us', series: null, lamp: { cls: 'lamp--demo', text: 'Demo' } };
const mktTileByName = (market, name) => (market || []).find(m => m.name === name) || null;

function renderMarkets(market, lamp) {
  if (lamp) mktState.lamp = lamp;
  const lampEl = document.getElementById('mktLamp');
  if (!lampEl) return;   /* panel not in the DOM */
  lampEl.className = 'lamp ' + mktState.lamp.cls; lampEl.textContent = mktState.lamp.text;
  const stampEl = document.getElementById('mktStamp');
  /* uniform stamp from the feed lamp; demo shows the date only */
  /* live: the real feed stamp or an honest '—' (never a demo-derived date —
     lastLabel() reads the demo label calendar; Codex #150). Demo keeps it. */
  if (stampEl) {
    if (DESK.mode !== 'demo') applyLampStamp(stampEl, mktState.lamp);
    else applyStamp(stampEl, '', lastLabel(), '');
  }

  /* region tabs — U.S. is live; the others are placeholders until sourced */
  const reg = document.getElementById('mktRegions');
  if (reg && !reg.childElementCount) {
    for (const [key, label, on] of MKT_REGIONS) {
      const b = el('button', 'mk-region', label);
      b.type = 'button'; b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', String(key === mktState.region));
      if (!on) b.disabled = true;
      else b.addEventListener('click', () => { mktState.region = key; renderMarkets(DESK.data.market); });
      reg.appendChild(b);
    }
  }

  /* index tiles */
  const tilesBox = document.getElementById('mktTiles');
  while (tilesBox.firstChild) tilesBox.removeChild(tilesBox.firstChild);
  for (const ix of MKT_INDEX) {
    const t = mktTileByName(market, ix.tile), pct = t ? t.chg : null;
    const cell = el('div', 'mk-tile');
    cell.style.setProperty('--mk-c', ix.color);
    cell.appendChild(el('div', 'mk-name', ix.label));
    cell.appendChild(el('div', 'mk-pct ' + (pct == null ? '' : pct >= 0 ? 'up' : 'down'), pct == null ? '—' : fmtPct(pct)));
    cell.appendChild(el('div', 'mk-last', t ? t.last : '—'));
    /* Extended-hours line (owner request 2026-07-30). POST only: the owner
       reads after-hours, not pre-market, so the feed computes a pre print but
       nothing draws it here — enabling it is a one-line change.

       An index tile shows its PROXY and names it, because SPY's after-hours
       move is not the S&P 500's value and an unlabelled number would claim it
       was.

       extProxy is preferred over ext (Codex review, PR #199): in LIVE data the
       R2K tile receives BOTH, because its symbol IS IWM and IWM is also in the
       proxy map. Taking `ext` first dropped the "IWM" label and printed a bare
       second percentage on a tile captioned "Russell 2000" — losing exactly the
       attribution this line exists to carry. Demo only ever sends extProxy, so
       S23 could not have caught it. */
    const xt = t && (t.extProxy && t.extProxy.kind === 'post' ? t.extProxy
      : t.ext && t.ext.kind === 'post' ? t.ext : null);
    if (xt && xt.chg != null) {
      const line = el('div', 'mk-ext');
      const num = el('span', 'mk-ext-pct ' + (xt.chg >= 0 ? 'up' : 'down'),
        (xt.sym ? xt.sym + ' ' : '') + fmtPct(xt.chg));
      line.appendChild(num);
      line.appendChild(el('span', 'mk-ext-tag', 'after hrs'));
      /* Both numbers measure from the SAME prior close, so the tooltip can say
         so plainly — otherwise a reader could take the smaller one for a move
         off the closing print. */
      line.title = (xt.sym ? xt.sym + ' ' : ix.label + ' ') + xt.last +
        ' after hours, ' + fmtPct(xt.chg) + ' from the prior close' +
        (xt.at ? ' · last print ' + fmtClock(new Date(xt.at * 1000)) : '');
      cell.appendChild(line);
    }
    /* This tile's OWN quote clock. The panel stamp is a floor across all four,
       so a tile quoted later than the floor would otherwise look staler than it
       is; the tooltip is where an exact broker-vs-desk comparison gets made. */
    if (t && t.quoteTs) cell.title = ix.label + ' quoted ' + fmtClock(new Date(t.quoteTs * 1000));
    tilesBox.appendChild(cell);
  }

  /* timeframe seg */
  const tfBox = document.getElementById('mktTf');
  if (!tfBox.childElementCount) {
    for (const [key, label] of MKT_TFS) {
      const b = el('button', '', label);
      b.type = 'button'; b.setAttribute('aria-pressed', String(key === mktState.tf));
      b.addEventListener('click', () => { mktState.tf = key; renderMarkets(DESK.data.market); });
      tfBox.appendChild(b);
    }
  } else {
    [...tfBox.children].forEach((b, i) => b.setAttribute('aria-pressed', String(MKT_TFS[i][0] === mktState.tf)));
  }

  drawMktChart();

  /* Sector strip — the WATCHLIST tile idiom, stacked (owner request
     2026-08-07: "I like the watchlist icons better"). Each sector is one wide,
     short row rather than a cell in a tinted grid, which buys two things the
     grid could not give at 258px: the sector NAME is spelled out beside its
     ticker instead of being squeezed to 9px, and price + sparkline fit on the
     same line as the move.
     The heat TINT is deliberately gone with the grid. It encoded the same
     number the pill now states outright, and reading a tint against a pill on
     one row is reading one fact twice; the pill is also the watchlist's own
     idiom, which is what was asked for. */
  const secBox = document.getElementById('mktSectors');
  while (secBox.firstChild) secBox.removeChild(secBox.firstChild);
  for (const [name, sym] of MKT_SECTORS) {
    const t = mktTileByName(market, sym), pct = t ? t.chg : null;
    const row = el('div', 'mkt-tile mk-sec');

    const lab = el('span', 'mk-sec-label');
    lab.appendChild(el('span', 'mk-sec-name', name));
    lab.appendChild(el('span', 'mkt-name', sym));
    row.appendChild(lab);

    /* `last` arrives PRE-FORMATTED as a string from the feed (demo mirrors it),
       which is why this uses it verbatim like the index tiles above rather than
       the watchlist's `wlPx` — that takes a number and renders any string as an
       em dash, which is what every sector row showed on the first cut. */
    row.appendChild(el('span', 'mkt-last', t && t.last ? t.last : '—'));

    /* Coloured by the DAY's direction so the line agrees with the pill beside
       it — a green line against a red pill is two answers to one question. */
    if (t && Array.isArray(t.spark) && t.spark.length >= 2) {
      const wrap = el('span', 'wl-spark');
      wrap.appendChild(sparkline(t.spark, WL_SPARK_W, WL_SPARK_H,
        (pct ?? 0) >= 0 ? 'var(--color-gain)' : 'var(--color-loss)'));
      row.appendChild(wrap);
    }

    if (pct != null) {
      row.appendChild(el('span', (pct >= 0 ? 'legacy-pill legacy-pill--gain' : 'legacy-pill legacy-pill--loss') + ' mk-sec-pct', fmtPct(pct)));
    } else {
      row.appendChild(el('span', 'mk-sec-pct mk-sec-pct--none', '—'));
    }

    /* Sector ETFs genuinely trade after the bell, so this is their OWN
       post-market move and needs no proxy label. It was briefly tooltip-only,
       when the column was 258px and a sixth item on the row crushed the label
       to 8px; the column was widened to 311px instead (owner request
       2026-08-07) precisely so this can be read at a glance rather than hunted
       for one row at a time. The tooltip stays as well, because it carries the
       after-hours PRICE, which the row has no space to state. */
    if (t && t.ext && t.ext.kind === 'post' && t.ext.chg != null) {
      const x = el('span', 'mk-sec-ext ' + (t.ext.chg >= 0 ? 'up' : 'down'), fmtPct(t.ext.chg));
      x.title = name + ' (' + sym + ') ' + t.ext.last + ' after hours, '
        + fmtPct(t.ext.chg) + ' from the prior close';
      row.appendChild(x);
    }
    secBox.appendChild(row);
  }
}

/* Pin the Ask-the-desk panel's BOTTOM to the Markets panel's bottom (owner
   request 2026-07-22: "the bottom of ask-the-desk should line up with
   Markets"). Flex alone can't cap one sibling by another sibling's height —
   with long answers the Ask panel outgrew the row. Measure the rendered
   Markets column (getBoundingClientRect is post-`zoom`, and the rail is
   unzoomed so viewport px == its CSS px) and pin the rail panel to exactly
   that height; the thread scrolls inside. Cleared when the top band stacks
   (≤1280px), where the thread's own 320px cap rules instead. */
/* `syncAskHeight()` lived here until 2026-08-07. It measured the Markets column
   and wrote that height onto the Ask panel, because flex cannot cap one sibling
   by another's height and long answers used to outgrow the row. Both reasons
   are gone: Ask swapped out of the top band into `.top-boxes`, and the top
   band's columns are stretch-sized, so the row equalises itself. Left in place
   it was worse than useless — its `.top-band > .col-rail > .panel` query no
   longer matches anything, so it silently returned and read as live code.
   `mktSecTint()` went with the tinted sector grid it existed to colour. */

function drawMktChart() {
  const svg = document.getElementById('mktChart');
  if (!svg) return;
  while (svg.firstChild) svg.removeChild(svg.firstChild);
  const W = Math.max(320, Math.round(svg.parentElement.clientWidth || 600)), H = 150;
  svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
  const set = mktState.series && mktState.series[mktState.tf];
  const isToday = mktState.tf === 'today';
  const lines = set ? MKT_INDEX.map(ix => {
    let vals = set[ix.key];
    /* Today: land the line exactly on the tile's live day-% (owner ruling
       2026-07-22). Re-pinned here (not baked in) so it tracks the ticking tile. */
    if (isToday && vals && vals.length) {
      const t = mktTileByName(DESK.data.market, ix.tile);
      if (t) vals = pinEnd(vals, t.chg);
    }
    return { color: ix.color, vals };
  }).filter(l => l.vals && l.vals.length) : [];
  const padR = 46, plotW = W - padR - 6, plotH = H - 14;
  if (!lines.length) {
    const tx = svgEl('text', { x: W / 2, y: H / 2, 'text-anchor': 'middle', 'font-family': 'var(--font-sans)', 'font-size': 11, fill: 'var(--color-text-secondary)' });
    /* failure is tracked PER LEG: Today/5D read the intraday leg, 1M/1Y/2Y the daily
       one, so a partial outage must not leave the dead leg's timeframes on "Loading…" */
    const leg = (mktState.tf === 'today' || mktState.tf === '5d') ? 'intra' : 'daily';
    tx.textContent = mktState.legFailed && mktState.legFailed[leg] ? 'Index series unavailable — retrying with the next refresh' : 'Loading index series…';
    svg.appendChild(tx); return;
  }
  const all = lines.flatMap(l => l.vals);
  let lo = Math.min(0, ...all), hi = Math.max(0, ...all);
  const span = (hi - lo) || 1; lo -= span * 0.08; hi += span * 0.08;
  const sy = v => 6 + (hi - v) / (hi - lo) * plotH;
  const sx = (i, n) => 4 + (n > 1 ? i / (n - 1) : 0.5) * plotW;
  /* nice %-labelled gridlines, zero line emphasised */
  const rawStep = (hi - lo) / 4, mag = Math.pow(10, Math.floor(Math.log10(rawStep))), norm = rawStep / mag;
  let nice = 1; for (const c of [1, 2, 2.5, 5, 10]) if (Math.abs(c - norm) < Math.abs(nice - norm)) nice = c;
  const step = nice * mag;
  for (let v = Math.ceil(lo / step) * step; v < hi; v += step) {
    const y = sy(v), zero = Math.abs(v) < 1e-9;
    svg.appendChild(svgEl('line', { x1: 4, y1: y, x2: 4 + plotW, y2: y, stroke: zero ? 'var(--color-border-hover)' : 'var(--color-border)', 'stroke-width': 1, 'stroke-dasharray': zero ? '' : '3 3', 'shape-rendering': 'crispEdges' }));
    const tx = svgEl('text', { x: 4 + plotW + 4, y: y + 3, 'font-family': 'var(--font-mono)', 'font-size': 9, fill: 'var(--color-text-secondary)' });
    tx.textContent = (v >= 0 ? '' : '−') + Math.abs(v).toFixed(2) + '%';
    svg.appendChild(tx);
  }
  for (const l of lines) {
    const n = l.vals.length;
    const d = l.vals.map((v, i) => (i ? 'L' : 'M') + sx(i, n).toFixed(1) + ' ' + sy(v).toFixed(1)).join('');
    svg.appendChild(svgEl('path', { d, fill: 'none', stroke: l.color, 'stroke-width': 1.6 }));
  }
}

/* Live chart series: fetch each index proxy's daily (covers 1M/1Y/2Y) and
   intraday (covers Today/5D) once. Multi-day windows normalise to %-change from
   the window's first bar (0 at the left edge). "Today" is special (owner ruling
   2026-07-22): the line must open at 0% on the prior close, trace the real
   intraday %-change bar by bar, and finish EXACTLY on the headline day-% the
   tile shows (e.g. −0.64%). buildMktSeries stores the raw prior-close path;
   drawMktChart re-pins its right edge to the live tile each render (below), so
   the line always agrees with the tile even as the tile ticks through the day.
   Runs after the first live market render; tiles + sectors already show, so a
   failure just leaves the chart in its loading state. */
let mktSeriesPending = false, mktSeriesDone = false, mktPer = null;
function normPct(closes, start) {
  const base = closes[start];
  if (!base) return [];
  return closes.slice(start).map(c => Number(((c / base - 1) * 100).toFixed(3)));
}
/* Today's raw path: 0% at the prior session close, then real %-change per bar.
   Isolates TODAY's bars (by date) so early-session windows don't bleed into the
   prior day, and anchors to the prior session's last close so the opening gap
   shows honestly. Endpoint pinning to the exact tile day-% happens at draw. */
function todayLine(intra) {
  const c = (intra && intra.c) || [], t = (intra && intra.t) || [];
  if (c.length < 2 || t.length !== c.length) return [];
  const day = (t[t.length - 1] || '').slice(0, 10);            /* latest bar's date */
  let first = 0; while (first < t.length && t[first].slice(0, 10) !== day) first++;
  const base = first > 0 ? c[first - 1] : c[0];                /* prior session close */
  const todays = c.slice(first);
  if (!base || todays.length < 1) return [];
  return [0, ...todays.map(x => Number(((x / base - 1) * 100).toFixed(3)))];   /* lead 0 = prior close */
}
function buildMktSeries(per) {
  const out = { today: {}, '5d': {}, '1m': {}, '1y': {}, '2y': {} };
  for (const p of per) {
    const d = (p.daily && p.daily.c) || [], i = (p.intra && p.intra.c) || [];
    out.today[p.key] = todayLine(p.intra);
    out['5d'][p.key] = i.length ? normPct(i, 0) : [];
    out['1m'][p.key] = d.length ? normPct(d, Math.max(0, d.length - 22)) : [];
    out['1y'][p.key] = d.length ? normPct(d, Math.max(0, d.length - 252)) : [];
    out['2y'][p.key] = d.length ? normPct(d, Math.max(0, d.length - 504)) : [];
  }
  return out;
}
/* Pin a raw %-change path's right edge to `target` while keeping its shape: a
   hairline linear tilt so the line still opens at 0 and now closes exactly on
   the index tile's day-%. Reconciles the ETF proxy's close with the index's. */
function pinEnd(raw, target) {
  const m = raw.length - 1;
  if (m < 1 || typeof target !== 'number' || !Number.isFinite(target)) return raw;
  const drift = target - raw[m];
  return raw.map((v, i) => Number((v + drift * (i / m)).toFixed(3)));
}
/* Hydrates the index chart series, and KEEPS the intraday leg fresh. It used to be a
   true one-shot (mktSeriesDone never reset), so the Today line was frozen at whatever
   the page loaded with while pinEnd() re-tilted that frozen path onto the ticking tile
   — by afternoon the drawn shape was fabricated. Now: while the session is open (or in
   the close-settle grace), or while a leg is still missing, each market poll re-pulls
   the INTRADAY leg, and the daily one when it is half an hour old (its last bar is today's); a failed leg
   keeps its last good series rather than blanking. */
const MKT_DAILY_TTL_MS = 30 * 60_000;
async function fetchMktSeries() {
  if (mktSeriesPending || DESK.mode === 'demo' || !DESK_DB.url) return;
  const live = marketSessionOpen() || withinCloseSettleGrace();
  const incomplete = !!mktPer && mktPer.some(p => !p.intra || !p.daily);
  if (mktSeriesDone && !live && !incomplete) return;
  mktSeriesPending = true;
  try {
    const per = await Promise.all(MKT_INDEX.map(async ix => {
      const prev = (mktPer || []).find(p => p.key === ix.key);
      const [daily, intra] = await Promise.all([
        prev && prev.daily && Date.now() - prev.dailyAt < MKT_DAILY_TTL_MS ? null : deskQuote(ix.proxy, 'daily').catch(() => null),
        deskQuote(ix.proxy, 'intraday').catch(() => null),
      ]);
      return {
        key: ix.key,
        daily: daily && daily.ok ? daily.series : (prev ? prev.daily : null),
        dailyAt: daily && daily.ok ? Date.now() : (prev ? prev.dailyAt : 0),
        intra: intra && intra.ok ? intra.series : (prev ? prev.intra : null),
      };
    }));
    if (per.some(p => p.daily || p.intra)) {
      mktPer = per; mktState.series = buildMktSeries(per);
      mktState.legFailed = { intra: per.every(p => !p.intra), daily: per.every(p => !p.daily) };
      const first = !mktSeriesDone; mktSeriesDone = true;
      if (first) renderMarkets(DESK.data.market); else drawMktChart();
    } else if (!mktSeriesDone) { mktState.legFailed = { intra: true, daily: true }; drawMktChart(); }
  } catch { if (!mktSeriesDone) { mktState.legFailed = { intra: true, daily: true }; drawMktChart(); } }
  finally { mktSeriesPending = false; }
}

/* redraw the markets chart on resize (viewBox width tracks the panel) */
let mktResizeTimer = 0;
window.addEventListener('resize', () => { clearTimeout(mktResizeTimer); mktResizeTimer = setTimeout(drawMktChart, 150); });
