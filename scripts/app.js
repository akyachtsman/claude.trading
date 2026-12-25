'use strict';
/* ── app.js — rendering + interactions ───────────────────────────────────
   Depends on config.js + data.js. All dynamic text via textContent. */

/* ── DOM + SVG helpers ─────────────────────────────────────────────────── */
function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}
const SVG_NS = 'http://www.w3.org/2000/svg';
function svgEl(tag, attrs) {
  const n = document.createElementNS(SVG_NS, tag);
  for (const k in attrs) n.setAttribute(k, attrs[k]);
  return n;
}
function pathFrom(points, dp = 1) { return points.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(dp) + ' ' + p[1].toFixed(dp)).join(''); }

function sparkline(values, w, h, stroke) {
  const svg = svgEl('svg', { viewBox: '0 0 ' + w + ' ' + h, 'aria-hidden': 'true', focusable: 'false' });
  const min = Math.min(...values), max = Math.max(...values), span = (max - min) || 1;
  const pts = values.map((v, i) => [i / (values.length - 1) * (w - 2) + 1, h - 2 - (v - min) / span * (h - 4)]);
  const area = pathFrom(pts) + 'L' + pts[pts.length - 1][0].toFixed(1) + ' ' + (h - 1) + 'L' + pts[0][0].toFixed(1) + ' ' + (h - 1) + 'Z';
  svg.appendChild(svgEl('path', { d: area, fill: stroke, opacity: '0.12' }));
  svg.appendChild(svgEl('path', { d: pathFrom(pts), fill: 'none', stroke: stroke, 'stroke-width': '1.5' }));
  return svg;
}

const seriesColor = key => 'var(--color-series-' + key + ')';

/* ── shared modal helper ───────────────────────────────────────────────────
   EVERY dialog on the desk opens through openModal() and closes through
   closeModal(), so initial focus, Escape, backdrop click, focus RETURNED to the
   opener and the Tab/Shift+Tab TRAP live once. aria-modal only DECLARES the page
   behind inert and enforces nothing, so syncModalInert() makes it REAL: everything
   outside the top dialog's ancestor chain is `inert` (screen-reader browsing,
   pointer, find-in-page), and the trap keeps Tab from walking out of the dialog.
   opts: initialFocus (element, else the first control), restoreFocusTo (the
   opener, else whatever held focus), dismissOnBackdrop (default true) and
   onDismiss — what Escape/backdrop DO. Pass the modal's own close function so
   its veto still applies (`wlBusy`, the dirty scheduled-ask warning). */
const modalStack = [];   /* open dialogs, topmost last — only the top one answers keys */
const modalWired = new WeakSet();   /* backdrops that already carry their pointer listeners */
const modalInerted = new Set();   /* the nodes WE made inert — the only ones we ever un-inert */
const MODAL_NOT_RENDERED = /^(SCRIPT|STYLE|LINK|TEMPLATE|NOSCRIPT)$/;
const MODAL_TABBABLE = 'a[href], button, input, select, textarea, [tabindex]';
const modalTop = () => modalStack[modalStack.length - 1];
function modalTabbables(panel) {
  return [...panel.querySelectorAll(MODAL_TABBABLE)].filter(n =>
    !n.matches(':disabled') && n.tabIndex >= 0 && n.getClientRects().length && getComputedStyle(n).visibility !== 'hidden');
}
/* Inert every SIBLING on the way from the top dialog's backdrop up to <body>: the
   dialog and each ancestor stay live (a backdrop sits inside <main>, so inerting
   <main> would inert the dialog itself). Recomputed from the stack on every open and
   close, so a nested dialog leaves the ones under it inert and closing it restores
   exactly the previous state. An `inert` already on a node is never claimed, so a
   close cannot strip one that something else set. */
function syncModalInert() {
  const want = new Set();
  const top = modalTop();
  if (top && top.back.isConnected) {
    for (let n = top.back; n.parentElement && n !== document.body; n = n.parentElement) {
      for (const sib of n.parentElement.children) {
        if (sib !== n && !MODAL_NOT_RENDERED.test(sib.tagName)) want.add(sib);
      }
    }
  }
  for (const n of [...modalInerted]) {
    if (!want.has(n)) { n.removeAttribute('inert'); modalInerted.delete(n); }
  }
  for (const n of want) {
    if (n.hasAttribute('inert')) continue;   /* ours already, or someone else's — leave both alone */
    n.setAttribute('inert', '');
    modalInerted.add(n);
  }
}
function openModal(back, opts = {}) {
  const panel = back.querySelector('[role="dialog"], [role="alertdialog"]') || back;
  const at = modalStack.findIndex(m => m.back === back);
  const prior = at >= 0 ? modalStack.splice(at, 1)[0].opener : null;   /* re-opened while open */
  const held = document.activeElement;
  modalStack.push({
    back, panel, backdrop: opts.dismissOnBackdrop !== false,
    dismiss: opts.onDismiss || (() => closeModal(back)),
    opener: opts.restoreFocusTo || prior || (held && held !== document.body && !back.contains(held) ? held : null),
  });
  if (!modalWired.has(back)) { modalWired.add(back); wireBackdrop(back); }
  back.hidden = false;
  syncModalInert();
  const want = opts.initialFocus && !opts.initialFocus.matches(':disabled') ? opts.initialFocus : modalTabbables(panel)[0];
  if (want) want.focus();
  if (!panel.contains(document.activeElement)) { panel.tabIndex = -1; panel.focus(); }
}
function closeModal(back) {
  if (!back) return;
  back.hidden = true;
  const at = modalStack.findIndex(m => m.back === back);
  if (at < 0) return;
  const { opener } = modalStack.splice(at, 1)[0];
  syncModalInert();   /* BEFORE focus(): the opener was inert until this line, and focus() on an inert node silently does nothing */
  /* the opener may have been re-rendered away while the dialog was up, which replaces the node */
  if (opener && opener.isConnected && typeof opener.focus === 'function') opener.focus();
}
/* On the backdrop itself, not delegated from document: iOS Safari sends no click to
   a document listener for a tap on a non-clickable div. A press that STARTED inside
   the panel never dismisses, even if released over the backdrop — dragging a text
   selection out of a textarea must not close the editor. */
function wireBackdrop(back) {
  let downInPanel = false;
  back.addEventListener('mousedown', ev => { downInPanel = ev.target !== back; });
  back.addEventListener('click', ev => {
    const m = modalStack.find(x => x.back === back);
    if (m && m.backdrop && ev.target === back && !downInPanel) m.dismiss();
    downInPanel = false;
  });
}
document.addEventListener('keydown', ev => {
  const m = modalTop();
  if (!m) return;
  /* Held Escape auto-repeats: one physical press must be ONE dismissal, or the dirty
     scheduled-ask warning (first press warns, second closes) is bypassed by a single
     long press — and a held key would walk down a stack of nested dialogs. */
  if (ev.key === 'Escape') { if (!ev.repeat) m.dismiss(); return; }
  if (ev.key !== 'Tab') return;
  const tabs = modalTabbables(m.panel), last = tabs.length - 1;
  const i = tabs.indexOf(document.activeElement);
  const stray = !m.panel.contains(document.activeElement);
  /* wrap at either end, and pull a stray focus back in; anywhere else the browser's own order is right */
  const to = !tabs.length ? m.panel
    : ev.shiftKey ? (i <= 0 ? tabs[last] : null)
    : (i === last || stray ? tabs[0] : null);
  if (to) { ev.preventDefault(); to.focus(); }
});

/* ── shared state ──────────────────────────────────────────────────────── */
const DESK = {
  mode: 'demo',        /* 'demo' | 'live' */
  authed: false,
  data: null,          /* {accounts, market, news, labels, asOfDate} */
  liveStamp: null,     /* freshest market-feed {generatedAt, asOf} — masthead lamp */
};

/* ── masthead ──────────────────────────────────────────────────────────── */
function renderMasthead() {
  renderDeskLockBtn();
  const wrap = document.getElementById('mastheadState');
  while (wrap.firstChild) wrap.removeChild(wrap.firstChild);
  /* "MARKETS" label (owner report 2026-07-22): this cluster is the market-feed
     lamp, not an Accounts indicator — sitting in the Accounts header without a
     name reads as ambiguous. Label it, matching the Markets panel's own
     "Markets ● Live" convention. */
  wrap.appendChild(el('span', 'masthead-label', 'MARKETS'));
  if (DESK.mode === 'demo') {
    wrap.appendChild(el('span', 'lamp lamp--demo', 'Demo data'));
    wrap.appendChild(el('span', 'lamp lamp--eod', 'EOD snapshot'));
  } else {
    /* live-derived: the market feed's stamp stands for the public layer —
       no committed meta.json anymore (retire-nightly-pipeline Group C).
       The "Last updated" text stamp here was removed (owner report
       2026-07-24: no purpose floating next to Lock) — the lamp text
       (LIVE/EOD/STALE) is the signal; the Markets panel's own stamp
       already carries the full as-of time for anyone who wants it. */
    const lamp = DESK.liveStamp
      ? liveLampFor(DESK.liveStamp.generatedAt, DESK.liveStamp.asOf, true, DESK.liveStamp.quoteAt, DESK.liveStamp.extAt)
      : { cls: 'lamp--stale', text: 'Stale', stamp: 'Live feed unreachable' };
    wrap.appendChild(el('span', 'lamp ' + lamp.cls, lamp.text));
    /* manual force-refresh (owner request 2026-07-27): market/news/heatmap/
       charts are public feeds, so this shows regardless of PIN-auth state. */
    if (DESK_DB.url) {
      /* a rebuild while a forced refresh is still in flight (feedPollTick lands before the
         slower Economy request) must keep the pending state, not re-enable a button whose
         clicks would be ignored until the whole refresh finishes (Codex review, PR #294) */
      const refreshBtn = el('button', 'legacy-btn legacy-btn-secondary', refreshNowPending ? 'Refreshing…' : 'Refresh now');
      refreshBtn.disabled = refreshNowPending;
      refreshBtn.type = 'button';
      refreshBtn.id = 'refreshNowBtn';
      refreshBtn.addEventListener('click', refreshNowClicked);
      wrap.appendChild(refreshBtn);
    }
    if (DESK.authed) {
      const lock = el('button', 'legacy-btn legacy-btn-secondary', 'Lock');
      lock.type = 'button';
      /* renderWatchlist too: its ✎ and its draggable tiles are auth-gated, and
         leaving them live after a lock would let a drag change the order and
         then silently revert (Codex review, PR #190) */
      /* deskPinForget: the tab's copy (and any retired device copy) — otherwise Lock
         would lock until the next reload and then quietly unlock itself again */
      lock.addEventListener('click', deskLockNow);   /* the whole desk (owner 2026-11-15) */
      /* desk_027 (owner 2026-11-11, PIN hardening fix 2): change the PIN to a passphrase — only while unlocked */
      const pass = el('button', 'legacy-btn legacy-btn-secondary', 'Passphrase');
      pass.type = 'button';
      pass.id = 'pinChangeBtn';
      pass.title = 'Change the desk PIN to a passphrase';
      pass.setAttribute('aria-label', 'Change the desk passphrase');
      pass.addEventListener('click', () => openPinChange(pass));
      wrap.appendChild(pass);
      wrap.appendChild(lock);
    }
  }
}
function lastLabel() {
  return DESK.data && DESK.data.labels.length ? DESK.data.labels[DESK.data.labels.length - 1] : '—';
}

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
   the INTRADAY leg only; the daily leg is fetched once and reused, and a failed leg
   keeps its last good series rather than blanking. */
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
        prev && prev.daily ? null : deskQuote(ix.proxy, 'daily').catch(() => null),
        deskQuote(ix.proxy, 'intraday').catch(() => null),
      ]);
      return {
        key: ix.key,
        daily: daily && daily.ok ? daily.series : (prev ? prev.daily : null),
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

/* ── sortable tables (design.md standard) ──────────────────────────────── */
/* The ONE comparator every sortable table uses (design.md): a blank sorts last, numbers as numbers, text A–Z with
   numeric runs read as numbers. Returns the ascending order; a caller multiplies by its direction. */
const sortBlank = v => v === '' || v === '—' || v == null;
function sortCompare(x, y, num) {
  if (sortBlank(x) && sortBlank(y)) return 0;
  if (sortBlank(x)) return 1;
  if (sortBlank(y)) return -1;
  return num ? x - y : ('' + x).localeCompare(y, undefined, { sensitivity: 'base', numeric: true });
}
function makeSortable(table) {
  const heads = [...table.tHead.rows[0].cells], body = table.tBodies[0];
  const go = th => {
    const i = th.cellIndex, num = th.dataset.type === 'number';
    const dir = th.getAttribute('aria-sort') === 'ascending' ? 'descending' : 'ascending';
    const s = dir === 'ascending' ? 1 : -1;
    heads.forEach(h => h.setAttribute('aria-sort', 'none'));
    th.setAttribute('aria-sort', dir);
    const val = tr => { const c = tr.cells[i]; return c.dataset.sort ?? c.textContent.trim(); };
    [...body.rows].sort((a, b) => {
      const x = val(a), y = val(b);
      /* a blank stays last in both directions */
      return sortBlank(x) || sortBlank(y) ? sortCompare(x, y, num) : sortCompare(x, y, num) * s;
    }).forEach(tr => body.appendChild(tr));
  };
  heads.forEach(th => {
    th.onclick = () => go(th);
    th.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(th); } };
  });
}

/* ── account windows ───────────────────────────────────────────────────── */
function renderAccounts(accounts, lamp) {
  const grid = document.getElementById('accountGrid');
  while (grid.firstChild) grid.removeChild(grid.firstChild);
  if (!accounts.length) {
    /* authed but pre-first-refresh: say so plainly instead of a blank grid */
    grid.appendChild(el('p', 'stamp',
      'No account data yet — the first IBKR snapshot lands after the next market close (retried each morning).'));
    return;
  }
  for (const a of accounts) {
    const panel = el('section', 'panel account');
    panel.setAttribute('aria-label', a.label + ' account');

    const head = el('div', 'panel-header');
    head.appendChild(el('span', 'key-dot key-dot--' + a.key));
    head.appendChild(el('h3', 'panel-title', a.label));
    head.appendChild(el('span', 'acct-code', a.code));
    head.appendChild(el('span', 'lamp ml-auto ' + lamp.cls, lamp.text));
    panel.appendChild(head);

    const navWrap = el('div', 'acct-nav');
    navWrap.appendChild(el('div', 'stat-label', 'Net liquidation'));
    navWrap.appendChild(el('div', 'hero-number', fmtUsd(a.nav)));
    panel.appendChild(navWrap);

    const stats = el('div', 'acct-stats');
    const dayPct = a.day / (a.nav - a.day) * 100;
    const statDefs = [
      ['Day P&L', fmtSigned(a.day) + ' (' + fmtPct(dayPct) + ')', a.day],
      ['Total unrealized', fmtSigned(a.total), a.total],
      ['Cash', fmtUsd0(a.cash), 0],
      ['Positions', String(a.positions.length), 0],
    ];
    for (const [label, value, sign] of statDefs) {
      const s = el('div', 'stat');
      s.appendChild(el('div', 'stat-label', label));
      s.appendChild(el('div', 'stat-value' + (sign > 0 ? ' up' : sign < 0 ? ' down' : ''), value));
      stats.appendChild(s);
    }
    panel.appendChild(stats);

    if (a.equity && a.equity.length > 1) {
      /* one-year trend window (252 trading days; fewer early on → renders
         what's accumulated). Owner ruling 2026-07-16. */
      const spark = sparkline(a.equity.slice(-252), 360, 56, seriesColor(a.key));
      spark.setAttribute('preserveAspectRatio', 'none');
      spark.classList.add('acct-spark');
      spark.setAttribute('role', 'img');
      spark.removeAttribute('aria-hidden');
      spark.setAttribute('aria-label', a.label + ' equity, recent history');
      panel.appendChild(spark);
    }

    const tblWrap = el('div', 'acct-positions');
    const table = el('table', 'data-table data-table--compact');
    const thead = document.createElement('thead');
    const hr = document.createElement('tr');
    for (const [name, type] of [['Symbol', 'text'], ['Mkt val', 'number'], ['Day %', 'number'], ['Unrl P&L', 'number']]) {
      const th = document.createElement('th');
      th.textContent = name; th.dataset.type = type;
      th.setAttribute('tabindex', '0'); th.setAttribute('aria-sort', 'none');
      th.setAttribute('scope', 'col');
      hr.appendChild(th);
    }
    thead.appendChild(hr); table.appendChild(thead);
    const tbody = document.createElement('tbody');
    const sortKey = v => { const n = fmtToNum(v); return Number.isFinite(n) ? n : ''; };
    for (const p of a.positions) {
      const tr = document.createElement('tr');
      const cells = [
        [p.sym + ' × ' + p.qty, p.sym, ''],
        [fmtUsd0(p.mkt), sortKey(p.mkt), ''],
        /* A missing day-% renders as an em dash, NEVER as 0.00% (fmtPct used to
           answer "+0.00%" for null — null >= 0 — so an unresolved symbol claimed
           the position finished flat: four option positions read 0.00% while one
           was down 38%). Sorted to the bottom rather than treated as zero, so an
           unknown never ranks between a loser and a winner. The sort key is
           BLANK, not -Infinity: makeSortable parks a blank last in BOTH
           directions (-Infinity led the column on an ascending click and printed
           "-Infinity" into data-sort). */
        [fmtPct(p.dayPct), sortKey(p.dayPct),
         p.dayPct > 0 ? 'up' : p.dayPct < 0 ? 'down' : ''],
        [fmtSigned(p.unrl), sortKey(p.unrl), p.unrl > 0 ? 'up' : p.unrl < 0 ? 'down' : ''],
      ];
      for (const [text, sort, cls] of cells) {
        const td = document.createElement('td');
        td.textContent = text; td.dataset.sort = sort;
        if (cls) td.className = cls;
        tr.appendChild(td);
      }
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    tblWrap.appendChild(table);

    /* Positions COLLAPSE, closed by default (owner request 2026-08-07: cut the
       accounts area by ~70%). The table is 176px of a 513px card, the single
       largest block, so the cut is not reachable while it is always open.
       It is a disclosure rather than a deletion: holdings are the account's
       actual contents, and a layout change must not be the thing that puts
       them out of reach. `hidden` (not display:none in CSS) so the state is
       readable from the DOM, and the button owns `aria-expanded`. */
    const posOpenKey = 'acct_pos_' + a.key;
    let posOpen = false;
    try { posOpen = localStorage.getItem(posOpenKey) === '1'; } catch { /* private mode */ }
    const posBtn = el('button', 'acct-pos-toggle');
    posBtn.type = 'button';
    const paintPos = () => {
      posBtn.textContent = (posOpen ? 'Hide' : 'Show') + ' positions (' + a.positions.length + ')';
      posBtn.setAttribute('aria-expanded', posOpen ? 'true' : 'false');
      tblWrap.hidden = !posOpen;
    };
    posBtn.addEventListener('click', () => {
      posOpen = !posOpen;
      try { localStorage.setItem(posOpenKey, posOpen ? '1' : '0'); } catch { /* private mode */ }
      paintPos();
    });
    paintPos();
    panel.appendChild(posBtn);
    panel.appendChild(tblWrap);
    makeSortable(table);
    grid.appendChild(panel);
  }
}

/* ── news ──────────────────────────────────────────────────────────────── */
/* ── Watchlists (owner request 2026-07-29) ─────────────────────────────────
   Multiple named lists, unbounded symbols each; one tab per list. Rows come
   from desk-watchlist already grouped, so this only lays them out.
   The Last column shows the extended-hours price where one exists. It used to mark
   which session it came from — EXT for a pre/post print, CLOSE for an index, which
   has no extended session at all (owner ruling 2026-07-29); both badges were removed
   2026-10-06 (the tile's tooltip and accessible name say it instead). Change % is
   always measured from the prior close, so it keeps one meaning all day. */
/* no `active` index any more — every list renders as its own band, so there is
   no selected tab to track */
/* `range` records which timeframe the RENDERED payload actually covers. It is
   not the same thing as wlTf, which is what the owner has selected: between a
   click and its reply those two disagree, and drawing the old series under the
   new label is precisely the mislabelling to avoid (Codex review, PR #195). */
let wlState = { payload: null, lamp: null, range: null };

/* wl-prefixed: the desk already has a fmtVol for the strip tiles, which assumes
   a positive number and never renders an em dash. A watchlist cell must cope
   with a missing volume (indices report none), so it gets its own. */
const wlVol = v => {
  if (v == null || !Number.isFinite(v) || v <= 0) return '—';
  if (v >= 1e9) return (v / 1e9).toFixed(2) + 'B';
  if (v >= 1e6) return (v / 1e6).toFixed(2) + 'M';
  if (v >= 1e3) return (v / 1e3).toFixed(2) + 'K';
  return String(v);
};
const wlPx = v => (v == null || !Number.isFinite(v) ? '—' : v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));

/* One watchlist row as a strip tile: ticker, last, day-% pill — the same three
   facts the market strip shows, in the same components, so the two surfaces
   read as one system. Bid/ask/volume no longer have a column, so they move to
   the tile's tooltip rather than being dropped. */
/* One watchlist row as a tile (owner request 2026-07-29, revised same day):
     ticker
     price   ╱╲╱  ← today's movement, where the % pill used to sit
     +0.46%
   The sparkline replaced the pill's slot and the pill dropped beneath the
   price, which costs one text row. A third row cannot fit inside the owner's
   +10% budget on the 120×48 tile, so the padding and pill were tightened to
   land at 132×52 — +10% wide, +8% tall. */
/* 10% larger than the original 44×16 (owner request 2026-07-30, revised from 5%
   the same day — 5% came to ~2px and read as no change at all). The DISPLAYED
   size is the CSS rule on .wl-strip .wl-spark svg, which was bumped in step;
   these drive the viewBox, so the two have to move together or the line
   stretches. */
const WL_SPARK_W = 48, WL_SPARK_H = 18;

/* Reordering (owner request 2026-07-29). Only offered when unlocked, because
   the new order is written straight back through the PIN-gated RPC — a drag we
   could not persist would silently revert on the next poll.

   Order is moved on the list's `symbols` array, NOT on `rows`: rows hold only
   the symbols that quoted, so writing back from rows would delete every
   unresolved ticker the owner had saved. */
/* ── sorting (owner request 2026-07-29) ────────────────────────────────────
   A VIEW over the saved order, never a rewrite of it. "Saved" is the order the
   roster is stored in — set in the editor — so switching away to A–Z or Price
   and back returns to it exactly. Nothing here calls the write RPC.

   Sorting REPLACED drag-to-reorder (owner ruling, same day): with these keys
   available, arranging symbols by hand earned nothing and cost a great deal —
   a replace-all write per drag, serialization to stop two moves committing out
   of order, handlers that had to be torn down on lock, and focus restore that
   had to reconcile the saved-symbols index against the rendered-tile index.
   All of that is gone; the roster's order is now only ever set in the editor.

   The choice is a per-browser display preference, so it lives in localStorage
   rather than in the roster table: it is how one screen is being read, not
   what the desk's roster IS. */
/* ── watchlist chart timeframe (owner request 2026-07-30) ──────────────────
   Picks the window each tile's sparkline draws. Panel-wide rather than
   per-list: the bands are one surface, and a per-list setting would mean
   comparing two tiles whose lines silently cover different spans.

   The Change % pill is deliberately NOT retimed with it. That number is the
   prior-close move by owner ruling (2026-07-29) so it means the same thing all
   day and all evening; making it follow the chart would give "+0.46%" two
   different meanings depending on a control elsewhere in the header. The chart
   answers "what shape", the pill answers "what today did". */
const WL_TF_KEY = 'wl_tf_v1';
const WL_TFS = [
  ['1d', '1D'], ['1mo', '1M'], ['3mo', '3M'], ['6mo', '6M'],
  ['1y', '1Y'], ['2y', '2Y'], ['5y', '5Y'],
];
let wlTf = '1d';
try {
  const saved = localStorage.getItem(WL_TF_KEY);
  if (WL_TFS.some(t => t[0] === saved)) wlTf = saved;
} catch { /* private mode — default */ }
const saveWlTf = () => { try { localStorage.setItem(WL_TF_KEY, wlTf); } catch { /* private mode */ } };

function renderWlTf() {
  const host = document.getElementById('wlTf');
  if (!host) return;
  host.textContent = '';
  for (const [key, label] of WL_TFS) {
    const b = el('button', '', label);
    b.type = 'button';
    b.dataset.tf = key;
    b.setAttribute('aria-pressed', String(wlTf === key));
    b.title = 'Tile charts show ' + (key === '1d' ? 'today' : 'the last ' + label.toLowerCase());
    b.addEventListener('click', () => {
      if (wlTf === key) return;
      wlTf = key;
      saveWlTf();
      renderWlTf();
      /* Each range is a separate fetch — the quotes are shared but the series
         is not — so switching reloads rather than redrawing what's in hand.
         Lamp goes to the fetching state so a slow 5Y sweep doesn't leave the
         previous window's line sitting under the new label unexplained. */
      loadWatchlist(false);
      const again = document.querySelector('#wlTf button[data-tf="' + key + '"]');
      if (again) again.focus();
    });
    host.appendChild(b);
  }
}

const WL_SORT_KEY = 'wl_sort_v1';
const WL_SORTS = [
  ['manual', 'Saved', 'the order your lists are saved in'],
  ['sym', 'A–Z', 'alphabetical by ticker'],
  ['price', 'Price', 'by last price'],
  ['pct', '% Change', 'by day change % — biggest gainers first'],
];
let wlSort = { key: 'manual', dir: 1 };
try {
  const raw = JSON.parse(localStorage.getItem(WL_SORT_KEY));
  if (raw && WL_SORTS.some(s => s[0] === raw.key)) wlSort = { key: raw.key, dir: raw.dir === -1 ? -1 : 1 };
} catch { /* default */ }
const saveWlSort = () => { try { localStorage.setItem(WL_SORT_KEY, JSON.stringify(wlSort)); } catch { /* private mode */ } };

/* Sorting returns a NEW array — the caller's list order is the saved one and
   must survive untouched. A row missing the sort field sinks to the bottom in
   BOTH directions rather than flipping to the top on a descending sort, which
   would read as "the most expensive thing I own has no price". */
function wlSortRows(rows) {
  if (wlSort.key === 'manual') return rows;
  const val = r => (wlSort.key === 'sym' ? r.sym : wlSort.key === 'price' ? r.last : r.pct);
  const missing = r => { const v = val(r); return v == null || (typeof v === 'number' && !Number.isFinite(v)); };
  return rows.slice().sort((a, b) => {
    const am = missing(a), bm = missing(b);
    if (am || bm) return am && bm ? 0 : (am ? 1 : -1);
    const av = val(a), bv = val(b);
    const c = typeof av === 'string' ? av.localeCompare(bv) : av - bv;
    return c * wlSort.dir;
  });
}

function renderWlSort() {
  const host = document.getElementById('wlSort');
  if (!host) return;
  host.textContent = '';
  for (const [key, label, why] of WL_SORTS) {
    const b = el('button', '', label);
    b.type = 'button';
    b.dataset.key = key;
    const on = wlSort.key === key;
    b.setAttribute('aria-pressed', String(on));
    /* The % Change key reads in MOVES, not in numbers (owner 2026-10-05: "sorted by
       percent gain and percent loss"; the first cut read ↑ as "ascending", and a
       trader reads ↑ as "up"): ↑ = the biggest gainers first, ↓ = the biggest losers
       first, and the FIRST click is gainers first. Price and A–Z keep the numeric
       reading — ↑ is ascending, cheapest/A first. Internally `dir` is still the sign
       of the comparison, so % Change's first click is dir -1 (the largest value first). */
    const up = key === 'pct' ? wlSort.dir === -1 : wlSort.dir === 1;
    /* the active key doubles as the direction toggle — clicking it again flips */
    b.title = on && key === 'pct'
      ? (up ? 'Biggest gainers first — click for biggest losers first' : 'Biggest losers first — click for biggest gainers first')
      : on && key !== 'manual'
        ? (wlSort.dir === 1 ? 'Ascending — click to reverse' : 'Descending — click to reverse')
        : 'Sort ' + why;
    if (on && key !== 'manual') b.appendChild(el('span', 'wl-dir', up ? '↑' : '↓'));
    b.addEventListener('click', () => {
      if (wlSort.key === key && key !== 'manual') wlSort.dir = -wlSort.dir;
      else wlSort = { key, dir: key === 'pct' ? -1 : 1 };
      saveWlSort();
      renderWatchlist();
      /* Re-render REPLACES these buttons, so the one just activated leaves the
         DOM and focus falls back to <body> — a keyboard user could not press
         Enter again to reverse the same sort without tabbing the whole page
         (Codex review, PR #191). Put focus on its replacement. */
      const again = document.querySelector('#wlSort button[data-key="' + key + '"]');
      if (again) again.focus();
    });
    host.appendChild(b);
  }
}

/* `pending` = the payload in hand covers a DIFFERENT window than the one now
   selected (a switch is in flight, or the backend refused the range). Only the
   sparkline is timeframe-specific — the price and Change % are true at any
   span — so the line alone is withheld rather than blanking the whole panel. */
function wlTile(r, pending) {
  const tile = el('div', 'mkt-tile wl-tile');
  const name = el('span', 'mkt-name', r.sym);
  /* Length-driven, not global (owner ruling 2026-07-31, half-width tiles). CSS
     cannot branch on text length, and at 66px a 9-character price like
     "23,104.88" overflows its box at the base size — a CLIPPED PRICE IS A WRONG
     PRICE, which is the one thing this desk must never render. Widening the tile
     does not fix it (measured: 23,104.88 / 44,912.30 / 64,216.00 still clip at
     76px); the base font size is the constraint, so long values step down one
     size and everything else is untouched. */
  /* The TICKER is the biggest thing on the tile (owner 2026-10-06: "remove all the ext
     in the symbols and just make their fonts bigger"): 12px up to 5 characters, `is-long`
     10px for 6-7 (BTC-USD), `is-xlong` 8px from 8 — a size per length, like the price,
     because CSS cannot branch on text length. Where even that does not fit, the name wraps
     (see legacy.css) rather than clipping. */
  if (r.sym && r.sym.length > 5) name.classList.add('is-long');
  if (r.sym && r.sym.length > 7) name.classList.add('is-xlong');
  /* There is NO session badge on the ticker any more — neither EXT nor CLOSE (owner
     2026-10-06: "remove all the ext in the symbols and just make their fonts bigger",
     then "remove close just as you have removed ext in the same places"). Both are
     still said, in words, in the tile's tooltip and accessible name (`detail` below). */
  tile.appendChild(name);

  const row = el('div', 'mkt-vals wl-vals');
  const px = wlPx(r.last);
  const last = el('span', 'mkt-last', px);
  if (px && px.length > 7) last.classList.add('is-long'); /* see the note above */
  if (px && px.length > 8) last.classList.add('is-xlong');
  if (px && px.length > 9) last.classList.add('is-xxlong');
  if (px && px.length > 11) last.classList.add('is-xxxlong');
  row.appendChild(last);
  /* The line is coloured by the DAY's direction so it agrees with the pill
     below it; a green line over a red pill would be two answers to one
     question. Gain/loss colour on a price path is P&L, not decoration. */
  if (!pending && Array.isArray(r.spark) && r.spark.length >= 2) {
    const wrap = el('span', 'wl-spark');
    wrap.appendChild(sparkline(r.spark, WL_SPARK_W, WL_SPARK_H,
      (r.pct ?? 0) >= 0 ? 'var(--color-gain)' : 'var(--color-loss)'));
    row.appendChild(wrap);
  }
  tile.appendChild(row);

  if (r.pct != null) {
    /* The same length tiers as the price (60px grid column, 2026-10-04): the pill is
       11px for the usual "+0.54%" (6 characters), 10px from 7 ("-24.21%"), 9px from 8
       ("+100.50%"), 8px from 9 ("+1234.56%") and 7px from 10. The pill carries 4px of
       its own padding, which the first cut of PR #306 left out of the sum: a 7-character
       pill at 11px filled the 50px a worst-case tile leaves with nothing to spare, and
       CI's Chromium drew it wider than this sandbox's. A figure never clips and the box
       never grows to hold it. */
    const pt = fmtPct(r.pct);
    const pill = el('span', (r.pct >= 0 ? 'legacy-pill legacy-pill--gain' : 'legacy-pill legacy-pill--loss') + ' wl-pct', pt);
    if (pt.length > 6) pill.classList.add('is-long');
    if (pt.length > 7) pill.classList.add('is-xlong');
    if (pt.length > 8) pill.classList.add('is-xxlong');
    if (pt.length > 9) pill.classList.add('is-xxxlong');
    tile.appendChild(pill);
  }

  /* Bid/ask/volume/name lost their columns in the tile layout. They stay
     reachable rather than dropped: `title` for a mouse, and an aria-label on a
     focusable tile so keyboard and screen-reader users get the same facts
     (Codex review, PR #189 — a title on a non-focusable div is mouse-only). */
  const detail = [
    r.name || null,
    r.ext && !r.index ? 'Extended-hours price' : null,
    /* "Closing price" means "this session has ended", not "this is an index": during
       regular hours ^VIX carries a live, moving price, and calling that a close would
       misstate an intraday quote as a settled one. Indices have no extended session, so
       once the bell rings their value genuinely IS the close. */
    r.index && !marketSessionOpen() ? 'Closing price' : null,
    r.bid != null || r.ask != null ? 'Bid ' + wlPx(r.bid) + ', ask ' + wlPx(r.ask) : null,
    r.vol ? 'Volume ' + wlVol(r.vol) : null,
  ].filter(Boolean).join(' — ');
  if (detail) {
    tile.title = detail;
    tile.setAttribute('aria-label', r.sym + ' ' + wlPx(r.last) +
      (r.pct != null ? ' ' + fmtPct(r.pct) : '') + ' — ' + detail);
  }
  /* Still focusable: the aria-label above carries bid/ask/volume, and a
     screen-reader or keyboard user needs to be able to land on the tile to
     hear it — that was never about dragging. */
  tile.tabIndex = 0;
  tile.dataset.sym = r.sym;
  return tile;
}

/* ── drag to arrange (owner request 2026-07-31) ─────────────────────────────
   Built on POINTER events, not the HTML5 drag-and-drop API: mobile browsers
   never fire dragstart, so an HTML5 implementation would work on a desktop and
   be silently dead on the owner's phone — the same trap as the double-tap zoom
   that `touch-action: manipulation` exists to dodge.

   The saved order was already the display order: `symbols` is an ordered text[]
   and wlSortRows() returns rows untouched under Manual. So this adds no storage
   and no migration — it only gives the owner a way to SET what the desk could
   already hold. */
/* Movement past this many px is a drag; anything less stays a click, which is
   what keeps the double-click removal working unchanged. */
const WL_DRAG_SLOP = 6;
/* Touch has no hover state to telegraph a pick-up, and a tile that grabbed the
   gesture immediately would make the panel unscrollable. So a finger must rest
   before the drag arms; a mouse drags at once. This is a hold to PICK UP, not
   the hold-to-delete the owner rejected — the confirm-free destructive gesture
   is what they objected to, and removal still goes through a dialog. */
const WL_TOUCH_ARM_MS = 300;

const wlDrag = { on: false, armed: 0, sym: null, from: null, ghost: null, tile: null, marker: null, raf: 0, x: 0, y: 0, zone: null };

/* Transient feedback for a drag that could not be committed. The staging row
   that used to carry this is gone (owner ruling 2026-07-31), so it borrows the
   panel's own sort note — the only always-present line in the header area. */
function wlNote(msg) {
  const hint = document.getElementById('wlNote');
  if (!hint) return;
  hint.textContent = msg;
  hint.hidden = false;
  clearTimeout(wlNote.t);
  wlNote.t = setTimeout(() => { hint.textContent = ''; hint.hidden = true; }, 4000);
}

/* A hand-made order can only survive under Manual — any other key re-sorts on
   the next repaint and the arrangement is gone. Rather than disable dragging
   under a sort (a dead control reads as a bug), the first drag SNAPS the sort
   to Manual and says so. The gesture is spent on the switch because the tiles
   are about to be redrawn in a different order underneath the finger. */
function wlEnsureManual() {
  if (wlSort.key === 'manual') return true;
  wlSort = { key: 'manual', dir: 1 };
  saveWlSort();
  renderWatchlist();
  wlNote('Switched to Manual so your order can stick — drag again');
  return false;
}

const wlDropZones = () => [...document.querySelectorAll('.mkt-group-tiles[data-band], #wlTrash')];

/* Which slot the pointer is over, in READING ORDER over a band that wraps (owner
   request 2026-10-04: a band is a grid of rows now, no longer ONE row scrolled
   sideways — the old comment that this was decided on X alone, and why, is
   retired with the row it was true of). A tile counts as "already passed" when
   the pointer is below its row, or level with its row and past its horizontal
   middle; the first tile that is not passed ends the count, so the slot is the
   number of leading tiles passed. Y is therefore decisive between rows and X
   within one — a pointer in the gap or the padding below the last row has
   passed every tile and drops at the END. Rects and the pointer are both in
   viewport coordinates; nothing in a band scrolls, so no correction is needed. */
function wlDropIndex(zone, x, y) {
  const tiles = [...zone.querySelectorAll('.wl-tile')].filter(t => t !== wlDrag.tile);
  let i = 0;
  for (const t of tiles) {
    const r = t.getBoundingClientRect();
    if (y >= r.bottom || (y >= r.top && x > r.left + r.width / 2)) i++;
    else break;
  }
  return i;
}

function wlClearMarker() {
  if (wlDrag.marker) wlDrag.marker.remove();
  wlDrag.marker = null;
  for (const z of wlDropZones()) z.classList.remove('wl-drop-over');
}

/* Paint the drop feedback for a pointer at (x, y): the band under it lights up and the
   insertion marker goes where a drop there would land — on the LEFT edge of the tile the
   dragged one would take the place of, or, past the last tile of a row, on that tile's
   right edge. The marker is positioned absolutely inside the tile area, so it never takes
   a grid cell and can never push a tile onto another row. */
function wlDragPaint(x, y) {
  wlClearMarker();
  const under = document.elementFromPoint(x, y);
  const zone = under && under.closest('.mkt-group-tiles[data-band], #wlTrash');
  wlDrag.zone = zone || null;
  if (!zone) return;
  zone.classList.add('wl-drop-over');
  if (zone.id === 'wlTrash') return;
  const at = wlDropIndex(zone, x, y);
  const tiles = [...zone.querySelectorAll('.wl-tile')].filter(t => t !== wlDrag.tile);
  const mark = el('div', 'wl-drop-marker');
  const zr = zone.getBoundingClientRect();
  const next = tiles[at], prev = tiles[at - 1];
  /* Slot `at` is "before `next`" — which, where `next` opens a new row, is also "after
     `prev`" at the end of the row above. The two draw in different places, so the
     POINTER decides: level with (or below) `next`'s row it is the left edge of `next`;
     still up in `prev`'s row it is the right edge of `prev`; past the last tile it is
     always the right edge of the last one. */
  let ref = next, edge = 'left';
  if (prev && (!next || (next.getBoundingClientRect().top > prev.getBoundingClientRect().top + 1
      && y < next.getBoundingClientRect().top))) { ref = prev; edge = 'right'; }
  if (ref) {
    const rr = ref.getBoundingClientRect();
    mark.style.left = (Math.round((edge === 'left' ? rr.left : rr.right) - zr.left - 1) - zone.clientLeft) + 'px';
    mark.style.top = (Math.round(rr.top - zr.top) - zone.clientTop) + 'px';
    mark.style.height = Math.round(rr.height) + 'px';
  } else {
    mark.style.left = '0px'; mark.style.top = '0px'; mark.style.height = '56px';   /* an empty band */
  }
  zone.appendChild(mark);
  wlDrag.marker = mark;
}

/* A wrapped band can be taller than the screen (a 40-tile list is eleven rows at phone
   width, the roster allows 2,000 symbols a list), and the pointer owns the drag, and a mouse
   wheel is not always to hand. Without help a slot on a row that is off screen — or in a
   band far below the grabbed tile — is unreachable inside one gesture (Codex review, PR
   #306). Holding the pointer within WL_PAGE_EDGE_PX of the viewport's top or bottom edge
   scrolls the PAGE, faster the closer to the edge, until it runs out; `wlDragPaint` is
   redone after every step because the tiles move under a STILL pointer. One rAF loop,
   running only while the pointer sits in an edge zone that can still scroll; every pointer
   move re-arms it and `wlDragEnd` cancels it. (This replaces the SIDEWAYS auto-scroll of
   the single-row band, `wlAutoScroll`/`WL_EDGE_PX`, which is gone with that row.) */
const WL_PAGE_EDGE_PX = 64, WL_PAGE_MAX_STEP = 22;
function wlPageScroll() {
  const d = wlDrag;
  d.raf = 0;
  if (!d.on) return;
  const h = window.innerHeight;
  const up = 1 - Math.min(1, Math.max(0, d.y) / WL_PAGE_EDGE_PX);        /* 0 outside the top edge zone, →1 at the edge */
  const down = 1 - Math.min(1, Math.max(0, h - d.y) / WL_PAGE_EDGE_PX);
  const push = down - up;
  if (!push) return;
  const before = window.scrollY;
  const max = Math.max(0, document.documentElement.scrollHeight - h);
  const to = Math.min(max, Math.max(0, before + Math.sign(push) * Math.max(1, Math.round(Math.abs(push) * WL_PAGE_MAX_STEP))));
  if (Math.abs(to - before) < 1) return;   /* at the end: stop until the pointer moves again */
  window.scrollTo({ top: to, behavior: 'instant' });
  wlDragPaint(d.x, d.y);
  d.raf = requestAnimationFrame(wlPageScroll);
}

function wlDragMove(ev) {
  if (!wlDrag.on) return;
  wlDrag.x = ev.clientX; wlDrag.y = ev.clientY;
  wlDrag.ghost.style.transform = `translate(${ev.clientX + 8}px, ${ev.clientY + 8}px)`;
  wlDragPaint(ev.clientX, ev.clientY);
  if (!wlDrag.raf) wlDrag.raf = requestAnimationFrame(wlPageScroll);
}

function wlDragEnd(ev, cancelled) {
  const d = wlDrag;
  clearTimeout(d.armed);
  cancelAnimationFrame(d.raf); d.raf = 0; d.zone = null;
  if (!d.on) { d.sym = null; d.tile = null; return; }
  /* A drop still delivers a `click` to the tile it started from. Without this
     stamp, arranging the panel would open a detail window on every drop. */
  wlDragClickAt = Date.now();
  const under = cancelled ? null : document.elementFromPoint(ev.clientX, ev.clientY);
  const zone = under && under.closest('.mkt-group-tiles[data-band], #wlTrash');
  const at = zone && zone.id !== 'wlTrash' ? wlDropIndex(zone, ev.clientX, ev.clientY) : 0;
  wlClearMarker();
  if (d.ghost) d.ghost.remove();
  if (d.tile) d.tile.classList.remove('wl-dragging');
  document.body.classList.remove('wl-drag-active');
  d.on = false;
  const from = d.from, sym = d.sym;
  d.ghost = null; d.tile = null; d.from = null; d.sym = null;
  wlSyncWriteControls();
  if (!zone || cancelled) return;
  const to = zone.id === 'wlTrash' ? { band: 'trash' }
    : { band: Number(zone.dataset.band), title: zone.dataset.title, idx: at };
  wlCommitMove(from, to, sym);
}

function wlDragStart(ev, tile, from, sym) {
  const d = wlDrag;
  d.on = true; d.tile = tile; d.from = from; d.sym = sym;
  tile.classList.add('wl-dragging');
  document.body.classList.add('wl-drag-active');
  /* Reveal the staging row for the duration of the drag. It is hidden while
     empty now that it no longer carries the + and 🗑 (owner ruling
     2026-07-31), and a hidden drop zone is not a drop zone — without this the
     first tile could never be staged. */
  wlSyncWriteControls();
  const ghost = tile.cloneNode(true);
  ghost.className = 'mkt-tile wl-tile wl-ghost';
  ghost.style.transform = `translate(${ev.clientX + 8}px, ${ev.clientY + 8}px)`;
  document.body.appendChild(ghost);
  d.ghost = ghost;
}

/* One move = one atomic replace-all through wlMutate, never a patch of the
   rendered payload (the desk_009 / PR #188 hazard). A cross-band move touches
   TWO lists, which is precisely why it has to be one write. */
/* ARRANGEMENT LOCK (owner request 2026-07-31). Freezes POSITION, not content:
   row order, tile order within a row, and tile moves between rows. Adding and
   removing stay available — the owner is protecting a layout they tuned, not
   freezing the roster.
   The trash is deliberately still live: dragging a tile to 🗑 is a removal, not
   a rearrangement, and removal is explicitly allowed. */
const WL_LOCK_KEY = 'wl_locked_v1';
let wlLocked = false;
try { wlLocked = localStorage.getItem(WL_LOCK_KEY) === '1'; } catch { /* private mode */ }
const saveWlLock = () => {
  try { localStorage.setItem(WL_LOCK_KEY, wlLocked ? '1' : '0'); } catch { /* private mode */ }
};

/* A band move and a drop are roster writes like any other, so they take the same turn (Codex, PR #307, fourth round: the editor's save can be
   dismissed with Escape while its RPC is still pending, leaving the panel interactive with a write in flight that `wlSplitting` knows nothing
   about). `wlWriting()` covers a split, a dialog's write, the editor's save and another move; a split keeps its own wording. */
function wlMoveRefused() {
  if (wlSplitting) { wlNote('A split is being saved — try again in a moment'); return true; }
  if (wlWriting()) { wlNote(WL_SAVING); return true; }
  return false;
}

/* Move a whole list one place. Splices inside wlMutate's callback, so the read
   and the write are ONE atomic replace-all against the authoritative roster —
   never a patch of the rendered payload, which omits unresolved symbols and can
   be an hour stale (the desk_009 / PR #188 hazard). Matched by TITLE as well as
   index so a roster that shifted under us aborts instead of moving the wrong
   row. */
async function wlMoveBand(idx, delta) {
  if (wlLocked) { wlNote('Arrangement is locked'); return; }
  if (wlMoveRefused()) return;
  const cur = (wlState.payload && wlState.payload.lists) || [];
  const title = cur[idx] && cur[idx].title;
  if (title == null) return;
  const res = await wlMutate(lists => {
    const at = lists.findIndex(l => l.title === title);
    const to = at + delta;
    if (at < 0 || to < 0 || to >= lists.length) return false;
    const [moved] = lists.splice(at, 1);
    lists.splice(to, 0, moved);
    return true;
  });
  if (!res.ok && res.err) wlNote(res.err);
}

async function wlCommitMove(from, to, sym) {
  if (!from || !sym) return;
  /* Enforced HERE, at the write boundary, not only on the controls. Every
     rearrangement — band reorder, in-band reorder, cross-band move — funnels
     through this one function, so one check covers all three however the move
     was started. Disabling buttons alone would leave the drag path open. Same
     lesson as the scheduled-ask floor, which only held once it moved out of the
     input handler and into the save. */
  if (wlLocked && to.band !== 'trash') { wlNote('Arrangement is locked'); return; }
  if (wlMoveRefused()) return;
  if (from.band === to.band && to.band !== 'trash' && from.idx === to.idx) return;   /* dropped where it started */

  const res = await wlMutate(lists => {
    const src = wlPick(lists, from.band, from.title);
    if (!src) return false;
    const dst = to.band === 'trash' ? null : wlPick(lists, to.band, to.title);
    if (to.band !== 'trash' && !dst) return false;

    if (src) {
      const at = src.symbols.indexOf(sym);
      if (at < 0) return false;                 /* moved out from under us */
      src.symbols.splice(at, 1);
    }
    if (dst) {
      /* `to.idx` is where the insertion marker sat among the DRAWN tiles with
         the dragged one lifted out — the removal above is already accounted
         for, so it must NOT be shifted again (a forward drag landed one slot
         short, and a one-slot forward drop did nothing at all). Saved `symbols`
         also holds tickers that resolved to nothing and were never drawn, so
         count only the drawn ones to find the slot in the saved order. */
      const pl = ((wlState.payload && wlState.payload.lists) || [])[to.band];
      const drawn = pl && pl.title === to.title ? new Set((pl.rows || []).map(r => r.sym)) : null;
      const want = Math.max(0, to.idx);
      let pos = dst.symbols.length;
      for (let i = 0, n = 0; i < dst.symbols.length; i++) {
        if (drawn && !drawn.has(dst.symbols[i])) continue;
        if (n++ === want) { pos = i; break; }
      }
      dst.symbols.splice(pos, 0, sym);
    }
    return true;
  });
  if (!res.ok && res.err) wlNote(res.err);
}

/* ── split the excess into a real list (owner request 2026-10-05) ──────────────
   A band wraps onto rows below when it holds more than one row of tiles (owner
   request 2026-10-04); this makes that excess a LIST of its own — saved, named,
   draggable and deletable like any other — so "what I need to get rid of" can be
   looked at, pruned or kept apart. It is an ACTION, never automatic: how many
   tiles fit a row depends on the screen being used (26 at 1822px, 5 on a phone),
   and a split that ran at render time would let a phone carve the owner's
   roster into five-tile pieces. The count is read off the layout THIS tab is
   showing, at the moment of the click — "this widescreen", as asked.

   What moves is the tiles DRAWN below the first row, by symbol, in drawn order;
   saved symbols that drew nothing (a typo, no quote) stay where they are. The new
   list goes directly after its source, named "<name> 2" (a trailing number on a
   list whose base exists is replaced, so "Radar 2" splits into "Radar 3", never
   "Radar 2 2"), and the whole thing is ONE wlMutate replace-all. */
const WL_MAX_LISTS = 50;   /* desk_014: 'too many lists (max 50)'; titles are cut at 60 */
/* Offered only where a row holds at least this many tiles. The cut is read off the
   screen in use, so on a phone (4 a row) one tap of "Split off 56" would carve the
   owner's roster into slivers they never asked for; a widescreen is what the
   request was about, and a laptop or a tablet held sideways still clears it. */
const WL_SPLIT_MIN_ROW = 12;
/* The quote feed (desk-watchlist `MAX_SYMBOLS`) prices only the first 1,000 UNIQUE symbols across the whole roster, in roster order — keep
   this in step with it. Above that a split cannot do what it promises (Codex, PR #307, fifth round): the symbols that drew nothing stay in
   the source, ahead of the new list, so on a roster the feed cannot cover they push the moved symbols past the cap and the new list draws no
   quotes while the source draws a different set. At or below the cap everything is priced whatever the order, so nothing is at risk. */
const WL_FEED_CAP = 1000;
let wlSplitting = false;

function wlRowCapacity(box) {
  const tiles = box.querySelectorAll('.wl-tile');
  if (!tiles.length) return { cap: 0, total: 0 };
  /* offsetTop, not a bounding rect: whole pixels, relative to the band (it is
     `position: relative`), and every tile of a row shares one. */
  const top0 = tiles[0].offsetTop;
  let cap = 0;
  while (cap < tiles.length && tiles[cap].offsetTop === top0) cap++;
  return { cap, total: tiles.length };
}

function wlSplitTitle(titles, title) {
  const norm = x => String(x || '').trim().toLowerCase();
  const have = new Set(titles.map(norm));
  let base = String(title).trim();
  const m = /^(.*\S)\s+\d+$/.exec(base);
  if (m && have.has(norm(m[1]))) base = m[1];
  for (let n = 2; ; n++) {
    const suffix = ' ' + n;
    const t = base.slice(0, 60 - suffix.length).trimEnd() + suffix;
    if (!have.has(norm(t))) return t;
  }
}

/* Reveal the button on every band that wraps, with its count, and keep the
   label, the tooltip and the lock in step. Reads layout, so it runs after the
   strip is built and again when the strip's WIDTH changes (a ResizeObserver,
   below) — a band that fits one row on a widescreen wraps on a laptop. */
function wlSyncSplit() {
  const titles = (((wlState.payload && wlState.payload.lists) || []).map(l => l.title));
  document.querySelectorAll('#wlStrip .mkt-group').forEach(group => {
    const btn = group.querySelector('.wl-split');
    const box = group.querySelector('.mkt-group-tiles');
    if (!btn || !box) return;
    const { cap, total } = wlRowCapacity(box);
    const excess = total - cap;
    btn.hidden = !(cap >= WL_SPLIT_MIN_ROW && excess > 0);
    if (btn.hidden) { btn.dataset.excess = ''; return; }
    const title = group.getAttribute('aria-label') || '';
    const next = wlSplitTitle(titles, title);
    btn.dataset.excess = String(excess);
    btn.textContent = 'Split off ' + excess;
    btn.disabled = wlLocked || wlSplitting;
    btn.setAttribute('aria-label', 'Move the ' + excess + ' stocks that do not fit on the first row of ' + title + ' into a new list, ' + next);
    btn.title = wlLocked
      ? 'Unlock the arrangement to split “' + title + '”'
      : 'Move the ' + excess + ' that do not fit this row into a new list, “' + next + '”';
  });
}

async function wlSplitBand(idx, title, btn) {
  /* Enforced HERE as well as on the button: a disabled control is a hint, the
     keyboard path and a stale render reach this function directly (the same
     reason wlCommitMove and wlMoveBand carry their own check). */
  if (wlLocked) { wlNote('Arrangement is locked'); return; }
  if (wlSplitting || wlBusy) return;
  if (wlInFlight) { wlNote(WL_SAVING); return; }
  const group = btn ? btn.closest('.mkt-group') : document.querySelectorAll('#wlStrip .mkt-group')[idx];
  const box = group && group.querySelector('.mkt-group-tiles');
  if (!box) return;
  const { cap } = wlRowCapacity(box);
  const syms = [...box.querySelectorAll('.wl-tile')].slice(cap).map(t => t.dataset.sym);
  if (!cap || !syms.length) { wlNote('Everything fits on one row'); return; }
  if (cap < WL_SPLIT_MIN_ROW) { wlNote('Open this on a wider screen to split — a row here holds only ' + cap); return; }

  /* Holds the SHARED write guard for the whole split, not only `wlSplitting`: the quick-add, remove, create and delete dialogs all
     read-modify-write the roster behind `wlBusy`, and one that started while the split's read was in flight would read the same
     version — the guard (desk_014) would then refuse whichever write finished second and a valid action would fail (Codex, PR #307).
     A drag-drop or a band move meanwhile is refused for the same reason (wlCommitMove, wlMoveBand). */
  wlSplitting = true; wlBusy = true;
  if (btn) btn.disabled = true;
  let made = '', moved = 0, why = '';
  try {
    const res = await wlMutate(lists => {
      const src = wlPick(lists, idx, title);
      if (!src) { why = 'That list changed — try again'; return false; }
      if (lists.length >= WL_MAX_LISTS) { why = 'The desk keeps at most ' + WL_MAX_LISTS + ' lists — delete one first'; return false; }
      /* Counted on the AUTHORITATIVE roster this write is built from (never the rendered payload, which omits what drew nothing). */
      const saved = new Set(lists.flatMap(l => l.symbols)).size;
      if (saved > WL_FEED_CAP) {
        why = 'Your lists hold ' + saved.toLocaleString('en-US') + ' symbols and the quote feed prices only the first ' + WL_FEED_CAP.toLocaleString('en-US')
          + ' — remove ' + (saved - WL_FEED_CAP).toLocaleString('en-US') + ' before splitting, or the new list would show no quotes';
        return false;
      }
      const held = new Set(src.symbols);
      const mv = syms.filter(sym => held.has(sym));
      if (!mv.length) { why = 'That list changed — try again'; return false; }
      const gone = new Set(mv);
      src.symbols = src.symbols.filter(sym => !gone.has(sym));
      made = wlSplitTitle(lists.map(l => l.title), src.title);
      lists.splice(lists.indexOf(src) + 1, 0, { title: made, symbols: mv });
      moved = mv.length;
      return true;
    });
    if (res.ok) wlNote('Moved ' + moved + ' to “' + made + '”');
    else if (res.err || why) wlNote(res.err || why);
  } finally {
    /* The repaint inside wlMutate ran while this was still true, so every button
       it drew came up disabled; one more sync now that the write is over. */
    wlSplitting = false; wlBusy = false;
    wlSyncSplit();
  }
}

/* A band's wrap depends on the strip's width, so the buttons follow it. Only a
   WIDTH change matters (the strip's height changes with every repaint), which
   also keeps this from re-triggering itself. */
(function wlWatchSplit() {
  const strip = document.getElementById('wlStrip');
  if (!strip || typeof ResizeObserver !== 'function') return;
  let w = strip.clientWidth, t = 0;
  new ResizeObserver(() => {
    if (strip.clientWidth === w) return;
    w = strip.clientWidth;
    clearTimeout(t);
    t = setTimeout(wlSyncSplit, 60);
  }).observe(strip);
})();

/* Pointer wiring. Kept off the tile's own click/dblclick handlers entirely:
   a drag only begins after WL_DRAG_SLOP of movement (or a rested finger), so
   the double-click removal path is untouched. */
function wlWireDrag(tile, from, sym) {
  tile.addEventListener('pointerdown', ev => {
    if (ev.button != null && ev.button !== 0) return;
    if (wlDrag.on) return;
    const startX = ev.clientX, startY = ev.clientY;
    wlDrag.sym = sym; wlDrag.from = from; wlDrag.tile = tile;
    const touch = ev.pointerType === 'touch';
    /* A finger must rest WL_TOUCH_ARM_MS before it can drag, so an ordinary swipe
       over the panel still scrolls the page. Arming no longer sets touch-action:
       none (owner 2026-10-25, design.md → iPhone and iPad) — it could not stop a
       pan already under way anyway, since touch-action is fixed at finger-down. */
    if (touch) wlDrag.armed = setTimeout(() => { tile.classList.add('wl-armed'); }, WL_TOUCH_ARM_MS);
    const move = e => {
      if (wlDrag.on) { wlDragMove(e); return; }
      const far = Math.hypot(e.clientX - startX, e.clientY - startY) > WL_DRAG_SLOP;
      if (!far) return;
      if (touch && !tile.classList.contains('wl-armed')) { clearTimeout(wlDrag.armed); cleanup(); return; }
      /* Snap to Manual BEFORE capturing: the snap re-renders the panel, which
         detaches this tile, and setPointerCapture on a detached node throws
         InvalidStateError. The gesture is spent either way. */
      if (!wlEnsureManual()) { cleanup(); return; }
      /* Best-effort: the drag is driven by window listeners, so a refused
         capture (pointer already released, node replaced) costs nothing. */
      try { tile.setPointerCapture(ev.pointerId); } catch { /* not fatal */ }
      wlDragStart(e, tile, from, sym);
      if (wlDrag.on) wlDragMove(e);
    };
    const up = e => { wlDragEnd(e, false); cleanup(); };
    const cancel = e => { wlDragEnd(e, true); cleanup(); };
    const key = e => { if (e.key === 'Escape') { wlDragEnd(e, true); cleanup(); } };
    function cleanup() {
      clearTimeout(wlDrag.armed);
      tile.classList.remove('wl-armed');
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      window.removeEventListener('keydown', key);
    }
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    window.addEventListener('keydown', key);
  });

  /* Keyboard parity. A drag is pointer-only, and this desk has a keyboard path
     for every mouse gesture — Alt+←/→ moves within the band, Alt+↑/↓ moves to
     the band above or below. Removal already has one (Delete opens the dialog). */
  tile.addEventListener('keydown', ev => {
    if (!ev.altKey) return;
    const d = { ArrowLeft: -1, ArrowRight: 1 }[ev.key];
    const band = { ArrowUp: -1, ArrowDown: 1 }[ev.key];
    if (d == null && band == null) return;
    ev.preventDefault();
    if (!wlEnsureManual()) return;
    if (d != null) wlCommitMove(from, { ...from, idx: from.idx + d }, sym);
    else {
      const lists = (wlState.payload && wlState.payload.lists) || [];
      const t = from.band + band;
      if (t < 0 || t >= lists.length) return;
      wlCommitMove(from, { band: t, title: lists[t].title, idx: (lists[t].rows || []).length }, sym);
    }
  });
}

/* Show the write controls only when there is somewhere to write. They live in
   the panel header now, so nothing else gates them: `#wlTray` used to, and when
   the + and the trash moved out of it they rendered in demo against a roster
   that cannot be written — caught by S21. Both the `hidden` attribute AND a
   `[hidden] { display: none }` rule are needed, because a class selector
   setting `display` outranks the UA's default. */
function wlSyncWriteControls() {
  const canEdit = wlCanEdit();
  const lock = document.getElementById('wlLock');
  if (lock) {
    lock.hidden = !canEdit;
    lock.textContent = wlLocked ? '🔒' : '🔓';
    lock.setAttribute('aria-pressed', wlLocked ? 'true' : 'false');
    lock.title = wlLocked ? 'Arrangement locked — click to unlock' : 'Lock the arrangement';
    if (!lock.dataset.wired) {
      lock.dataset.wired = '1';
      lock.addEventListener('click', () => {
        wlLocked = !wlLocked;
        saveWlLock();
        wlSyncWriteControls();
        renderWatchlist();   /* redraw so the ↑/↓ pick up their disabled state */
      });
    }
  }
  for (const id of ['wlTrayAdd', 'wlTrash', 'wlNewListBtn']) {
    const el = document.getElementById(id);
    if (el) el.hidden = !canEdit;
  }
}

function renderWatchlist(payload, lamp) {
  const lampEl = document.getElementById('wlLamp');
  const stripEl = document.getElementById('wlStrip');
  const emptyEl = document.getElementById('wlEmpty');
  const editBtn = document.getElementById('wlEditBtn');
  if (!lampEl || !stripEl) return;

  if (payload) {
    wlState.payload = payload;
    /* Demo builds for whatever is selected; live echoes what it drew. */
    wlState.range = payload.range || (DESK.mode === 'demo' ? wlTf : null);
  }
  if (lamp) wlState.lamp = lamp;
  const data = wlState.payload;
  const lp = wlState.lamp || { cls: 'lamp--stale', text: 'Stale' };
  lampEl.className = 'lamp ' + lp.cls;
  lampEl.textContent = lp.text;
  const stampEl = document.getElementById('wlStamp');
  if (stampEl) {
    if (DESK.mode === 'demo') stampEl.textContent = 'Demo data';
    else applyLampStamp(stampEl, lp);
  }
  renderWlSort();   /* reflects the active key + direction on every render */
  renderWlTf();     /* and the active chart timeframe */

  const lists = (data && data.lists) || [];
  /* Withhold the lines whenever what we hold isn't the window now selected. */
  const pending = !!data && wlState.range !== wlTf;
  /* ONE predicate behind every write control — the ✎, the per-band +, and the
     double-click removal. They were split across two conditions, and only the
     first two followed the owner's ruling, so list create/rename/reorder/delete
     still demanded an unlock (Codex review, PR #202). */
  const canEdit = wlCanEdit();
  if (editBtn) editBtn.hidden = !canEdit;

  /* One labelled band per list, in the market strip's idiom (owner request
     2026-07-29). Every list is on screen at once — the bands ARE the
     navigation, so there are no tabs to click through. */
  stripEl.textContent = '';
  let total = 0;
  lists.forEach((l, li) => {
    const rows = l.rows || [];
    total += rows.length;
    const group = el('div', 'mkt-group');
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', l.title);
    /* The list name and its + share the gutter, so they stay together when the
       band stacks on a narrow screen instead of the button drifting to the
       tiles' row. */
    /* The per-band + is gone (owner request 2026-07-31): one + in the panel
       header mints a tile into the tray, and it is dragged to whichever band it
       belongs in. Fifteen bands meant fifteen buttons doing the same job. */
    const head = el('div', 'wl-band-head');
    head.appendChild(el('span', 'mkt-group-label', l.title));
    /* ↑/↓ move the WHOLE list (owner request 2026-07-31). Buttons rather than a
       row drag: tile drag already owns the pointer inside a band, so a row drag
       would have to disambiguate "move this tile" from "move this list", and
       the tile gesture is the one used constantly. Arrows also work on touch
       with no arm-and-hold delay.
       DISABLED at the ends and when locked, never hidden — a control that
       vanishes reads as a bug, one that greys out reads as unavailable. */
    if (wlCanEdit()) {
      /* ↑/↓, NOT a bare ←/→ (and not the «/» of the column era, 2026-08-17 to
         2026-09-30). The bands stack top to bottom again, so "up" and "down" name
         the direction a list actually moves. A bare ← would still be wrong on
         any axis: it is universally read as BACK, by people and by machines
         alike — the UI crawler's back-control selector is literally
         `button:text-is("←")`, and it grabbed the control the moment that shipped
         — and ↑/↓ are in no such selector. The labels keep
         "earlier"/"later": they describe a position in the order without
         committing to a direction, and stay true however the lists are laid out.
         `wlMoveBand` itself has never changed. */
      const mk = (glyph, delta, off) => {
        const b = el('button', 'wl-move', glyph);
        b.type = 'button';
        b.setAttribute('aria-label', 'Move ' + l.title + (delta < 0 ? ' earlier' : ' later'));
        b.disabled = off || wlLocked;
        b.addEventListener('click', () => wlMoveBand(li, delta));
        return b;
      };
      head.appendChild(mk('↑', -1, li === 0));
      head.appendChild(mk('↓', 1, li === lists.length - 1));
      /* Delete the WHOLE list (owner request 2026-08-01), GATED ON THE LOCK
         (owner ruling the same day, revising the first cut). The lock had been
         read as position-only — "adding and removing stay available" — and
         delete was left ungated behind its confirm dialog. The owner's ruling
         draws the line differently, and by the more defensible reading: losing
         a whole list is not the same kind of act as removing one tile, so the
         lock now covers it. Adding a list stays available; only destruction is
         behind the lock.
         DISABLED rather than hidden, like the ↑/↓ beside it — a control that
         vanishes reads as a bug, one that greys out reads as unavailable. */
      const del = el('button', 'wl-del', '×');
      del.type = 'button';
      del.setAttribute('aria-label', 'Delete the list ' + l.title);
      del.disabled = wlLocked;
      del.title = wlLocked
        ? 'Unlock the arrangement to delete “' + l.title + '”'
        : 'Delete “' + l.title + '”';
      del.addEventListener('click', () => openWlDelList(li, l.title, del));
      head.appendChild(del);
      /* "Split off N": move what does not fit on the first row into a REAL list
         below this one (owner request 2026-10-05: "make the excess a real second
         list"). Born hidden — whether a band wraps is a question about layout,
         so `wlSyncSplit()` reveals it once the band is on screen and found to
         have a second row, and again whenever the strip's width changes. */
      const split = el('button', 'wl-split', 'Split off');
      split.type = 'button';
      split.hidden = true;
      split.addEventListener('click', () => wlSplitBand(li, l.title, split));
      head.appendChild(split);
    }
    group.appendChild(head);
    const box = el('div', 'mkt-group-tiles');
    /* Drop target identity. The title rides along so wlPick() can still refuse
       a write when the roster moved under us — position alone was the PR #196
       bug, and a drop is just another read-modify-write. */
    if (canEdit) {
      box.dataset.band = String(li);
      box.dataset.title = l.title;
    }
    /* Sorting only changes the DRAW order. `rows` arrives in the saved order,
       so Manual needs no work and switching back to it is just this loop
       without a comparator. */
    /* Under Manual the draw order IS the saved order, so a tile's position in
       this loop is its index in `symbols` — which is what makes a drop
       addressable. Under any other key it is not, which is why a drag snaps the
       sort to Manual before it will move anything. */
    /* An empty list would otherwise draw as a bare label over a zero-height
       box — it reads as a rendering fault rather than as a list with nothing
       in it yet, and it gives a drag no target to aim at. The hint reserves a
       tile's worth of height and says what the band is for. */
    /* SAVED symbols, not drawn rows, decide what this says. A list whose every
       ticker is a typo (or past the fetch cap) keeps them in `symbols` and has
       no `rows` at all — calling that "Empty" would contradict the missing-
       symbol warning directly below, which is naming the very tickers it holds.
       And the drag invitation is only offered when a drag would actually be
       accepted: wlCommitMove refuses every non-trash move while the
       arrangement is locked, so under a lock this stays plain (Codex review). */
    if (!rows.length) {
      const saved = (l.symbols || []).length;
      box.appendChild(el('span', 'wl-band-empty',
        saved ? 'No quotes for its ' + saved + ' symbol' + (saved === 1 ? '' : 's')
          : (canEdit && !wlLocked ? 'Empty — drag a tile here' : 'Empty')));
    }
    wlSortRows(rows).forEach((r, ri) => {
      const tile = wlTile(r, pending);
      if (canEdit) {
        wlWireRemove(tile, r.sym, li, l.title);
        wlWireDrag(tile, { band: li, title: l.title, idx: ri }, r.sym);
      }
      /* Outside the canEdit gate on purpose: opening a detail window READS a
         symbol, so it is not an edit and must not depend on one being possible.
         canEdit is passed only to decide whether the open waits for a possible
         double-click — see wlWireOpen. */
      wlWireOpen(tile, r.sym, canEdit);
      box.appendChild(tile);
    });
    group.appendChild(box);
    stripEl.appendChild(group);
  });
  if (emptyEl) emptyEl.hidden = total > 0;
  wlSyncWriteControls();
  wlSyncSplit();

  /* Unknown tickers, named. A pasted broker table split on whitespace can turn
     "BRK B" into BRK + B — both look like real symbols, so the only honest
     signal the owner gets is which ones the feed couldn't resolve. */
  const missEl = document.getElementById('wlMissing');
  if (missEl) {
    const miss = (data && data.missing) || [];
    missEl.textContent = miss.length
      ? (miss.length === 1 ? 'No quote found for ' : 'No quotes found for ') + miss.join(', ') + ' — check the spelling in Edit.'
      : '';
    missEl.hidden = !miss.length;
  }

  /* Repaint the charts rail: its roster picker lists these lists, and the two
     feeds land independently — desk-charts usually first, so the rail's first
     render sees no watchlists at all and offers "Charts roster" alone. Without
     this the picker stayed a one-entry dropdown for the whole session unless
     something else happened to redraw the workbench. Guarded on wbState because
     the watchlist feed can also arrive before the charts one. */
  if (wbState && document.getElementById('wbSidebar')) renderWbSidebar(wbState.data);
}

/* ── watchlist editor ──────────────────────────────────────────────────────
   Reads the roster through desk_get_watchlists (PIN-gated, so the editor shows
   the owner's authoritative lists rather than whatever the quote feed last
   cached) and writes the COMPLETE desired state back through
   desk_set_watchlists — one atomic replace-all covering add/remove symbol and
   create/rename/reorder/delete list.

   Symbols are edited as free text on purpose: the owner's source is a pasted
   broker table, so any of comma / space / newline has to work. Normalisation
   happens here for the preview count and again server-side, where the RPC is
   the real authority on what a ticker may look like. */
let wlEdit = null;        /* [{title, symbols:[…]}] while the modal is open */
let wlEditLoaded = false; /* did the authoritative read succeed? gates saving */
/* The roster version this draft was loaded from (desk_014). The editor is the
   one write path where the read and the write are separated by however long the
   modal stays open, so a save is only allowed to land on the roster the draft
   was built from — otherwise anything created meanwhile is deleted by the
   replace-all, which is precisely how the Radar list vanished. */
let wlEditVersion = null;

/* Split ONLY on the documented delimiters — comma and whitespace — then keep
   whole tokens that are valid tickers (Codex review, PR #188). Splitting on
   "any invalid character" instead would shatter `BAD!!SYM` into BAD + SYM, two
   real-looking symbols that could quietly resolve to unrelated securities.
   Preserving the token means it simply fails validation and is dropped, which
   is what the editor's promise actually says happens. */
const WL_SYM_RE = /^[A-Z0-9.^=-]{1,10}$/;
const wlParseSyms = txt => [...new Set(
  String(txt || '').toUpperCase().split(/[,\s]+/).filter(t => WL_SYM_RE.test(t))
)];

/* ── per-list add / hold-to-remove (owner request 2026-07-30) ───────────────
   Quick edits without opening the full editor: a + in each band's gutter adds
   symbols to THAT list, and a brief hold on a tile asks before removing
   it. Both write the same way the editor does, and both are offered only when
   the desk is live AND unlocked — the roster lives behind the PIN RPCs, so
   there is nothing to write to otherwise. */
/* NOT gated on DESK.authed (owner ruling 2026-07-30, stated twice: the
   watchlist is not to depend on unlocking). Still excludes demo, where the
   roster is a committed bootstrap file with no backend to write to — offering
   an edit there would be a control that cannot work. */
const wlCanEdit = () => DESK.mode !== 'demo';

/* Every quick edit is a READ-MODIFY-WRITE against the authoritative RPC, never
   a patch of what the panel happens to be showing. Two reasons, both already
   paid for once in this panel's history:
     - desk_set_watchlists is a REPLACE-ALL, so writing from a failed or absent
       read would delete real lists (the PR #188 hazard).
     - the quote feed is cached up to an hour when the market is shut, so a
       roster edited on another device would be silently rolled back by an add
       built from that stale payload.
   `mutate` returns false to mean "nothing to do", which skips the write. */
/* One quick edit at a time (Codex review, PR #196). Both dialogs are
   read-modify-write against a replace-all, so two overlapping runs read the
   same roster and the second write silently discards the first one's addition.
   The button's disabled attribute alone did not cover this — Enter in the
   input, or closing and reopening the dialog for another list, reached the
   submit path while a request was still in flight. */
let wlBusy = false;
/* EVERY roster write in flight, whoever started it (Codex, PR #307: a split guarded only against the writes that began AFTER it; one that began
   BEFORE — an arrow reorder, a drag-drop — ran unseen, read the same version, and desk_014 refused whichever finished second). `wlMutate` is
   the one place a roster write happens, so it counts itself in and out; the entry points that start a write refuse while it is above zero.
   `wlBusy` stays what it was: the dialogs' own "my write is in flight" flag. */
let wlInFlight = 0;
const wlWriting = () => wlBusy || wlInFlight > 0;
const WL_SAVING = 'Another roster change is being saved — try again in a moment';

/* Resolve the band the owner acted on inside the AUTHORITATIVE roster.
   Targeting by title alone was wrong (Codex review, PR #196): the editor
   permits duplicate titles and hands out "New list" by default, so `find` on
   the title could mutate the first band while the dialog named the second.

   Position is a sound key here because both sides order identically — the edge
   function reads `order=pos.asc,id.asc` and desk_get_watchlists aggregates
   `order by w.pos, w.id` (desk_010). The title is then checked against that
   position as a guard: if they disagree the roster moved under us, and refusing
   is the only safe answer. Falls back to a title match only when it is
   UNAMBIGUOUS, which covers an ordering surprise without reintroducing the bug. */
/* The landing list for the panel-level + (owner ruling 2026-07-31). Matched and
   CREATED by name, so the owner never has to seed it by hand and a rename in the
   editor simply means the next + makes a fresh one. */
const WL_RADAR = 'Radar';

function wlPick(lists, idx, title) {
  /* idx === null is the Radar path: find it by name, or mint it. Done inside
     wlMutate's callback, so the create and the add are ONE atomic replace-all
     — never a create followed by a second write that could half-land. */
  if (idx === null) {
    const found = lists.find(l => (l.title || '').trim().toLowerCase() === WL_RADAR.toLowerCase());
    if (found) return found;
    const made = { title: WL_RADAR, symbols: [] };
    lists.push(made);
    return made;
  }
  const at = lists[idx];
  if (at && at.title === title) return at;
  const named = lists.filter(l => l.title === title);
  return named.length === 1 ? named[0] : null;
}

async function wlMutate(mutate) {
  wlInFlight++;
  /* NEVER rejects. The four roster dialogs reset `wlBusy` in straight-line code
     after this await, and their close functions refuse while it is set, so one
     throw (the mutation callback, or the repaint inside loadWatchlist) used to
     leave the dialog unclosable, the page behind it inert and every later
     write refused in silence (audit I10). The save may or may not have landed
     before the throw, so the message says to check. */
  try { return await wlMutateRun(mutate); }
  catch { return { ok: false, err: 'Something went wrong saving that — reload the page and check the list.' }; }
  finally { wlInFlight--; }
}
async function wlMutateRun(mutate) {
  /* The PIN is the tab's own (deskGetWatchlists / deskSetWatchlists read it when handed null; desk_029, 2026-11-16).
     Still a read-modify-write against the AUTHORITATIVE roster, never a patch of the rendered payload: that omits
     unresolved symbols and can be an hour stale. */
  const pin = null;
  let lists, version;
  try {
    const got = await deskGetWatchlists(pin);
    if (!got || !got.ok) return { ok: false, err: 'Could not load your watchlists — unlock again.' };
    lists = (got.lists || []).map(l => ({ title: l.title, symbols: (l.symbols || []).slice() }));
    version = got.version ?? null;
  } catch {
    return { ok: false, err: 'Could not reach the desk.' };
  }
  if (!mutate(lists)) return { ok: false, err: null };   /* no-op, not a failure */
  try {
    /* The version read a moment ago rides along, so the replace-all can only
       land on the roster it was computed from (desk_014). A conflict is
       near-impossible here — the read and the write are milliseconds apart —
       but it costs nothing and this is the ONE write path that must never lose
       an edit made elsewhere. */
    const out = await deskSetWatchlists(pin, lists.filter(l => String(l.title || '').trim()), version);
    if (!out || !out.ok) {
      if (out && out.error === 'conflict') {
        /* Repaint from the truth before telling the owner to retry, or the
           next attempt is built from the same stale render that just lost. */
        await loadWatchlist(true);
        return { ok: false, err: 'Your watchlists changed elsewhere — the panel has been refreshed. Try that again.' };
      }
      return { ok: false, err: 'The desk rejected the change.' };
    }
  } catch {
    return { ok: false, err: 'Could not reach the desk to save.' };
  }
  /* force: past the feed cache AND every timeframe's slot, since the roster
     just changed for all of them */
  await loadWatchlist(true);
  return { ok: true, err: null };
}

/* ── quick add ─────────────────────────────────────────────────────────── */
let wlQuickList = null;   /* {idx, title} — which band's + was pressed */

/* The error line every dialog carries: text in, hidden when empty. Focus goes
   back to the opener on close (Codex review, PR #196) — see openModal. */
function modalErr(id, msg) {
  const p = document.getElementById(id);
  if (!p) return;
  p.textContent = msg || '';
  p.hidden = !msg;
}
function wlQuickErr(msg) { modalErr('wlQuickErr', msg); }

function openWlQuickAdd(idx, title, invoker) {
  if (!wlCanEdit() || wlWriting()) { if (wlInFlight && !wlBusy) wlNote(WL_SAVING); return; }
  wlQuickList = { idx, title };
  const back = document.getElementById('wlQuickBackdrop');
  const head = document.getElementById('wlQuickTitle');
  const input = document.getElementById('wlQuickInput');
  if (!back || !input) return;
  /* The panel-level + always targets RADAR (owner ruling 2026-07-31). It briefly
     offered a destination dropdown; the owner replaced that with a fixed
     landing list — "just automatically add any new stock via the plus sign to
     the radar watch list". One question fewer between seeing a ticker and
     keeping it, which is the whole point of a quick add. Moving it elsewhere is
     a drag, which already exists. */
  if (head) head.textContent = 'Add to ' + (title || WL_RADAR);
  input.value = '';
  input.disabled = false;
  wlQuickErr('');
  openModal(back, { initialFocus: input, restoreFocusTo: invoker, onDismiss: closeWlQuickAdd });
}

function closeWlQuickAdd() {
  if (wlBusy) return;   /* don't abandon a write mid-flight */
  closeModal(document.getElementById('wlQuickBackdrop'));
  wlQuickList = null;
}

async function submitWlQuickAdd() {
  const input = document.getElementById('wlQuickInput');
  const btn = document.getElementById('wlQuickSaveBtn');
  if (!input || !wlQuickList || wlBusy) return;
  if (wlInFlight) { wlQuickErr(WL_SAVING); return; }
  /* Same parse the editor uses, so "BRK.B, SPY" and a pasted broker column
     behave identically here (and the RPC re-validates regardless). */
  const syms = wlParseSyms(input.value);
  if (!syms.length) { wlQuickErr('No usable ticker in that — letters, digits, . ^ = - only.'); return; }
  /* Opened from a band → that band. Opened from the panel + → RADAR, by name
     rather than by index: indexes shift when lists are reordered, and this
     lookup happens inside the authoritative read below, so a rename or a
     reorder between opening the dialog and saving cannot land the symbols in
     the wrong list. */
  const { idx, title } = wlQuickList.idx == null ? { idx: null, title: WL_RADAR } : wlQuickList;
  wlBusy = true;
  if (btn) { btn.disabled = true; btn.textContent = 'Adding…'; }
  input.disabled = true;   /* the Enter path has to be shut too, not just the button */
  let already = [], found = true;
  const res = await wlMutate(lists => {
    const l = wlPick(lists, idx, title);
    if (!l) { found = false; return false; }
    const have = new Set(l.symbols);
    already = syms.filter(s => have.has(s));
    const fresh = syms.filter(s => !have.has(s));
    if (!fresh.length) return false;
    l.symbols.push(...fresh);
    return true;
  });
  wlBusy = false;
  if (btn) { btn.disabled = false; btn.textContent = 'Add'; }
  input.disabled = false;
  if (res.ok) { closeWlQuickAdd(); return; }
  input.focus();
  /* A pure duplicate is not an error worth a scary message, but it must not
     look like a successful add either. */
  wlQuickErr(res.err || (!found
    ? 'That list moved or was renamed — reload and try again.'
    : already.length === 1 ? already[0] + ' is already in ' + title + '.'
    : 'Already in ' + title + '.'));
}

/* ── double-click to remove ────────────────────────────────────────────── */
let wlRmTarget = null;            /* {sym, idx, title} awaiting confirmation */

function wlRmErr(msg) { modalErr('wlRmErr', msg); }

function openWlRemove(sym, idx, title, invoker) {
  if (!wlCanEdit() || wlWriting()) { if (wlInFlight && !wlBusy) wlNote(WL_SAVING); return; }
  wlRmTarget = { sym, idx, title };
  const back = document.getElementById('wlRmBackdrop');
  const text = document.getElementById('wlRmText');
  if (!back) return;
  if (text) text.textContent = 'Remove ' + sym + ' from “' + title + '”?';
  wlRmErr('');
  /* destructive dialog opens on the safe choice */
  openModal(back, { initialFocus: document.getElementById('wlRmCancelBtn'), restoreFocusTo: invoker, onDismiss: closeWlRemove });
}

function closeWlRemove() {
  if (wlBusy) return;
  closeModal(document.getElementById('wlRmBackdrop'));
  wlRmTarget = null;
}

async function confirmWlRemove() {
  if (!wlRmTarget || wlBusy) return;
  if (wlInFlight) { wlRmErr(WL_SAVING); return; }
  const { sym, idx, title } = wlRmTarget;
  const btn = document.getElementById('wlRmConfirmBtn');
  wlBusy = true;
  if (btn) { btn.disabled = true; btn.textContent = 'Removing…'; }
  let found = true;
  const res = await wlMutate(lists => {
    const l = wlPick(lists, idx, title);
    if (!l) { found = false; return false; }
    const i = l.symbols.indexOf(sym);
    if (i < 0) return false;
    l.symbols.splice(i, 1);
    return true;
  });
  wlBusy = false;
  if (btn) { btn.disabled = false; btn.textContent = 'Remove'; }
  if (res.ok) { closeWlRemove(); return; }
  wlRmErr(res.err || (!found
    ? 'That list moved or was renamed — reload and try again.'
    : sym + ' was already gone from that list.'));
}

/* ── create / delete a whole list ──────────────────────────────────────────
   Both were reachable only inside the ✎ editor, which meant opening a modal
   and saving a draft to do the two commonest roster edits (owner request
   2026-08-01). Each routes through wlMutate() like every other write: an
   authoritative read, a mutation, one atomic replace-all. Never a patch of the
   rendered payload — that omits unresolved symbols and can be an hour stale
   when the market is shut. */
let wlDelTarget = null;   /* {idx, title} — which band's × was pressed */

function wlNewErr(msg) { modalErr('wlNewErr', msg); }
function wlDelErr(msg) { modalErr('wlDelErr', msg); }

/* ── Change the desk passphrase (desk_027, owner 2026-11-11, PIN hardening fix 2) ─────────────────────
   The server decides everything; the page only refuses what it can see is wrong before sending (an empty field, two
   new passphrases that differ, fewer than 16 characters) so the owner does not spend one of the lockout's ten misses
   on a typo in the NEW passphrase. On success THIS tab keeps the new one (sessionStorage — never anything that
   outlives the tab); every other tab's stored PIN stops working at once and asks again. */
const PIN_MIN = 16;
let pinChangeBusy = false;
function pinChangeErr(msg) { modalErr('pinChangeErr', msg); }
function openPinChange(invoker) {
  if (!DESK.authed || pinChangeBusy) return;
  const back = document.getElementById('pinChangeBackdrop');
  if (!back) return;
  for (const id of ['pinChangeOld', 'pinChangeNew', 'pinChangeNew2']) {
    const f = document.getElementById(id); if (f) { f.value = ''; f.disabled = false; }
  }
  const save = document.getElementById('pinChangeSaveBtn');
  if (save) { save.hidden = false; save.disabled = false; save.textContent = 'Change'; }
  const close = document.getElementById('pinChangeCloseBtn');
  if (close) close.textContent = 'Cancel';
  const ok = document.getElementById('pinChangeOk'); if (ok) ok.textContent = '';
  pinChangeErr('');
  openModal(back, { initialFocus: document.getElementById('pinChangeOld'), restoreFocusTo: invoker, onDismiss: closePinChange });
}
function closePinChange() {
  if (pinChangeBusy) return;   /* the answer decides which PIN this tab keeps: never abandon it mid-flight */
  for (const id of ['pinChangeOld', 'pinChangeNew', 'pinChangeNew2']) { const f = document.getElementById(id); if (f) f.value = ''; }
  closeModal(document.getElementById('pinChangeBackdrop'));
}
async function submitPinChange() {
  if (pinChangeBusy || !DESK.authed) return;
  const oldF = document.getElementById('pinChangeOld'), newF = document.getElementById('pinChangeNew'), againF = document.getElementById('pinChangeNew2');
  const save = document.getElementById('pinChangeSaveBtn'), close = document.getElementById('pinChangeCloseBtn'), ok = document.getElementById('pinChangeOk');
  if (!oldF || !newF || !againF) return;
  const cur = oldF.value, next = newF.value;
  pinChangeErr('');
  if (!cur) { pinChangeErr('Enter the current PIN or passphrase.'); oldF.focus(); return; }
  if (next.length < PIN_MIN) { pinChangeErr('The new passphrase must be at least ' + PIN_MIN + ' characters.'); newF.focus(); return; }
  if (next !== againF.value) { pinChangeErr('The two new passphrases do not match.'); againF.focus(); return; }
  pinChangeBusy = true;
  for (const f of [oldF, newF, againF]) f.disabled = true;
  if (save) { save.disabled = true; save.textContent = 'Changing…'; }
  if (close) close.disabled = true;
  let res = await deskChangePin(cur, next);
  if (res.unknown) {
    /* The answer was lost, not refused: the change may be in the database already. Ask the server ONCE with the new
       passphrase — a yes means it was saved; a definite no means the old one stands (that no is one counted miss, the
       price of not leaving the owner guessing which secret is now in force); anything else stays unknown. */
    const chk = await deskLogin(next).catch(() => null);
    res = chk && chk.ok ? { ok: true }
      : chk && !chk.locked ? { ok: false, error: 'The connection dropped, and the new passphrase is not in force: nothing changed. Try again in a moment.' }
      : { ok: false, error: 'The connection dropped and the desk could not be asked whether the passphrase changed. This tab keeps the old one; if the desk later refuses it, unlock with the new passphrase.' };
  }
  pinChangeBusy = false;
  if (close) close.disabled = false;
  if (res.ok) {
    try { sessionStorage.setItem('desk_pin', next); } catch { /* storage blocked: this tab asks again on reload */ }
    for (const f of [oldF, newF, againF]) f.value = '';
    if (save) save.hidden = true;
    if (close) { close.textContent = 'Close'; close.focus(); }
    if (ok) ok.textContent = 'Passphrase changed. This tab stays unlocked with it; other tabs will ask for it.';
    return;
  }
  for (const f of [oldF, newF, againF]) f.disabled = false;
  if (save) { save.disabled = false; save.textContent = 'Change'; }
  pinChangeErr(res.error || 'The passphrase was not changed.');
  const next2 = res.locked ? close : oldF;   /* locked: nothing to retype for an hour */
  if (next2) next2.focus();
}
function wirePinChange() {
  const form = document.getElementById('pinChangeForm');
  if (!form) return;
  form.addEventListener('submit', ev => { ev.preventDefault(); submitPinChange(); });
  const close = document.getElementById('pinChangeCloseBtn');
  if (close) close.addEventListener('click', closePinChange);
}

function openWlNewList(invoker) {
  if (!wlCanEdit() || wlWriting()) { if (wlInFlight && !wlBusy) wlNote(WL_SAVING); return; }
  const back = document.getElementById('wlNewBackdrop');
  const input = document.getElementById('wlNewInput');
  if (!back || !input) return;
  input.value = '';
  input.disabled = false;
  wlNewErr('');
  openModal(back, { initialFocus: input, restoreFocusTo: invoker, onDismiss: closeWlNewList });
}

function closeWlNewList() {
  if (wlBusy) return;   /* don't abandon a write mid-flight */
  closeModal(document.getElementById('wlNewBackdrop'));
}

async function submitWlNewList() {
  if (wlBusy) return;
  if (wlInFlight) { wlNewErr(WL_SAVING); return; }
  const input = document.getElementById('wlNewInput');
  const btn = document.getElementById('wlNewSaveBtn');
  const name = String((input && input.value) || '').trim().slice(0, 60);
  if (!name) { wlNewErr('Give the list a name.'); if (input) input.focus(); return; }
  wlBusy = true;
  if (btn) { btn.disabled = true; btn.textContent = 'Creating…'; }
  if (input) input.disabled = true;
  let dupe = false;
  const res = await wlMutate(lists => {
    /* A DUPLICATE NAME IS REFUSED, and not for tidiness: wlPick() falls back to
       resolving a list by title when the index has moved, and gives up unless
       exactly one matches. Two lists called the same thing would make every
       add, remove and drop into either of them unaddressable — a silent
       failure much worse than this error line. Checked against the
       authoritative roster inside the mutation, not the render. */
    if (lists.some(l => (l.title || '').trim().toLowerCase() === name.toLowerCase())) {
      dupe = true;
      return false;
    }
    lists.push({ title: name, symbols: [] });
    return true;
  });
  wlBusy = false;
  if (btn) { btn.disabled = false; btn.textContent = 'Create'; }
  if (input) input.disabled = false;
  if (res.ok) { closeWlNewList(); return; }
  wlNewErr(dupe ? 'You already have a list called “' + name + '”.' : (res.err || 'Could not create that list.'));
  if (input) input.focus();
}

function openWlDelList(idx, title, invoker) {
  if (!wlCanEdit() || wlWriting()) { if (wlInFlight && !wlBusy) wlNote(WL_SAVING); return; }
  /* Enforced HERE and not only on the button, the same way wlCommitMove and
     wlMoveBand enforce it rather than trusting their controls. A disabled
     button is a hint; the keyboard path, a stale render and a console call all
     reach this function directly. */
  if (wlLocked) { wlNote('Unlock the arrangement to delete a list'); return; }
  wlDelTarget = { idx, title };
  const back = document.getElementById('wlDelBackdrop');
  const text = document.getElementById('wlDelText');
  if (!back) return;
  if (text) {
    /* Counted from the SAVED symbols, not the drawn tiles: a list whose
       tickers did not resolve has no rows at all, and telling the owner they
       are deleting an empty list when it holds eleven symbols would be a lie
       at exactly the moment it matters. */
    const lists = (wlState.payload && wlState.payload.lists) || [];
    const l = lists[idx];
    const n = ((l && l.symbols) || []).length;
    text.textContent = 'Delete “' + title + '”' +
      (n ? ' and the ' + n + ' symbol' + (n === 1 ? '' : 's') + ' in it?' : '?') +
      ' This cannot be undone.';
  }
  wlDelErr('');
  /* destructive dialog opens on the safe choice */
  openModal(back, { initialFocus: document.getElementById('wlDelCancelBtn'), restoreFocusTo: invoker, onDismiss: closeWlDelList });
}

function closeWlDelList() {
  if (wlBusy) return;
  closeModal(document.getElementById('wlDelBackdrop'));
  wlDelTarget = null;
}

async function confirmWlDelList() {
  if (!wlDelTarget || wlBusy) return;
  if (wlInFlight) { wlDelErr(WL_SAVING); return; }
  const { idx, title } = wlDelTarget;
  const btn = document.getElementById('wlDelConfirmBtn');
  wlBusy = true;
  if (btn) { btn.disabled = true; btn.textContent = 'Deleting…'; }
  let found = true;
  const res = await wlMutate(lists => {
    /* wlPick resolves by index, falling back to a unique title — so a roster
       that shifted under an open dialog deletes the list the owner POINTED AT
       or nothing at all, never whatever now sits at that index. */
    const l = wlPick(lists, idx, title);
    if (!l) { found = false; return false; }
    const at = lists.indexOf(l);
    if (at < 0) { found = false; return false; }
    lists.splice(at, 1);
    return true;
  });
  wlBusy = false;
  if (btn) { btn.disabled = false; btn.textContent = 'Delete'; }
  if (res.ok) { closeWlDelList(); return; }
  wlDelErr(res.err || (!found
    ? 'That list moved or was renamed — reload and try again.'
    : 'Could not delete that list.'));
}

/* DOUBLE-CLICK a tile to reach the confirm dialog (owner ruling 2026-07-30,
   replacing the hold — 3s, then 1s, then this). The confirm dialog was always
   the real safety net, so the gesture only has to be more deliberate than a
   stray single click, which a double-click is.

   `dblclick` fires on touch double-taps too, but mobile browsers treat a
   double-tap as zoom by default and would swallow it — hence
   `touch-action: manipulation` on the tiles in legacy.css. Without that
   the gesture works on desktop and silently does nothing on a phone.

   Delete/Backspace on a focused tile reaches the same dialog: the tiles are
   already focusable for screen readers, and a remove that only a pointer can
   reach is not a remove everyone has. */
function wlWireRemove(tile, sym, idx, title) {
  /* Marks the tile as actually having a removal wired, so the touch-gesture
     override in legacy.css applies ONLY here (Codex review, PR #200).
     Putting it on every .wl-tile cost mobile users double-tap zoom in demo and
     locked sessions, where nothing is listening for the gesture — a real
     capability traded for nothing. */
  tile.classList.add('wl-removable');
  tile.addEventListener('dblclick', e => {
    e.preventDefault();
    openWlRemove(sym, idx, title, tile);
  });
  tile.addEventListener('keydown', e => {
    if (e.key !== 'Delete' && e.key !== 'Backspace') return;
    e.preventDefault();
    openWlRemove(sym, idx, title, tile);
  });
}

/* ── symbol detail window (owner request 2026-08-06) ───────────────────────
   A SINGLE click on a tile opens a bigger read-only view: full quote, key
   stats, and a large candle chart with its own span control.

   THE COLLISION, and why the open is deferred. Double-click already removes a
   tile (owner ruling 2026-07-30, after a 3s hold and then a 1s hold were both
   rejected), and a double-click fires a `click` FIRST — so a naive click
   handler would pop the detail window open underneath every removal, and the
   modal would then swallow the second click and break removal outright. The
   fix is the standard disambiguation: hold the open for WL_CLICK_MS and cancel
   it if a `dblclick` lands. 250ms is under the ~500ms platform double-click
   threshold, so it costs a barely perceptible pause and never eats the second
   click.

   The delay is applied ONLY where a removal is actually wired. In demo and
   anywhere else `wlCanEdit()` is false there is no dblclick listener to
   protect, and lagging the open there would be paying the cost of a conflict
   that does not exist.

   A drag also ends in a `click` on the tile it started from, so a completed
   drag arms a short suppression window — without it, arranging the panel would
   open a detail window on every drop. */
const WL_CLICK_MS = 250;
const WL_DRAG_CLICK_MS = 400;
let wlDragClickAt = 0;

function wlWireOpen(tile, sym, deferred) {
  let timer = 0;
  tile.addEventListener('click', () => {
    /* A drop is not a click on the tile, even though the browser reports one. */
    if (Date.now() - wlDragClickAt < WL_DRAG_CLICK_MS) return;
    if (!deferred) { openWlDetail(sym, tile); return; }
    clearTimeout(timer);
    timer = setTimeout(() => openWlDetail(sym, tile), WL_CLICK_MS);
  });
  /* Cancels the pending open. The removal dialog's own handler still runs — the
     two listeners are independent, this one only withdraws the detail window. */
  tile.addEventListener('dblclick', () => clearTimeout(timer));
  /* Enter/Space reach the same window: a detail view only a pointer can open is
     not a detail view everyone has. Delete/Backspace stay with removal. */
  tile.addEventListener('keydown', e => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    openWlDetail(sym, tile);
  });
}

/* Trading days behind each span token — the tail of the daily series to draw.
   1D is the odd one: it is an intraday session, so it reads a different feed
   (kind:'intraday') rather than slicing one bar off the daily one. */
const WL_DETAIL_SPAN = { '1mo': 21, '3mo': 63, '6mo': 126, '1y': 252, '2y': 504, '5y': 1260 };
/* `loading` is tracked, not inferred from (bars === null && info === undefined).
   Inferring it was wrong on a TIMEFRAME CHANGE: the new span clears `bars` but
   keeps the quote it already has, so the window claimed "no chart data" during
   an ordinary reload, and lamped the panel STALE before its first fetch had
   even settled. */
const wlDetail = { sym: null, tf: '1d', bars: null, info: undefined, seq: 0, asOf: null, at: null, loading: false , smas: null };

function openWlDetail(sym, invoker) {
  const back = document.getElementById('wlDetailBackdrop');
  if (!back || !sym) return;
  wlDetail.sym = sym;
  /* Opens on the span the PANEL is showing, so the chart is the tile's own
     line made bigger — which is what was asked for. Adjusting it here is local
     to the window: it must not repaint every tile or refetch the panel, and it
     is deliberately not persisted, so the next open again matches the panel. */
  wlDetail.tf = wlTf;
  wlDetail.bars = null;
  wlDetail.info = undefined;
  /* set BEFORE the first render below: that paint used to see loading false,
     bars null and read as STALE / "No chart data" while a healthy fetch was out
     (audit I9). loadWlDetail sets it again for its own callers. */
  wlDetail.loading = true;
  const title = document.getElementById('wlDetailTitle');
  if (title) title.textContent = sym;
  const nameEl = document.getElementById('wlDetailName');
  if (nameEl) nameEl.textContent = '';
  openModal(back, { initialFocus: document.getElementById('wlDetailCloseBtn'), restoreFocusTo: invoker, onDismiss: closeWlDetail });
  /* read the saved set once per open, not per render */
  if (!wlDetail.smas) wlDetail.smas = loadWlSmas();
  renderWlDetailTf();
  renderWlDetailSmas();
  renderWlDetail();
  loadWlDetail();
}

function closeWlDetail() {
  /* Bumping the sequence orphans any fetch still in flight, so a slow 5Y reply
     cannot repaint a window the owner has already closed — or, worse, land in
     the next symbol's window. */
  wlDetail.seq++;
  wlDetail.sym = null;
  closeModal(document.getElementById('wlDetailBackdrop'));
}

function renderWlDetailTf() {
  const host = document.getElementById('wlDetailTf');
  if (!host) return;
  host.textContent = '';
  for (const [key, label] of WL_TFS) {
    const b = el('button', '', label);
    b.type = 'button';
    b.dataset.tf = key;
    b.setAttribute('aria-pressed', String(wlDetail.tf === key));
    b.addEventListener('click', () => {
      if (wlDetail.tf === key) return;
      wlDetail.tf = key;
      wlDetail.bars = null;
      wlDetail.loading = true;   /* the render below must read as loading, not STALE */
      renderWlDetailTf();
      renderWlDetail();
      loadWlDetail();
      const again = document.querySelector('#wlDetailTf button[data-tf="' + key + '"]');
      if (again) again.focus();
    });
    host.appendChild(b);
  }
}

async function loadWlDetail() {
  const sym = wlDetail.sym;
  const tf = wlDetail.tf;
  const seq = ++wlDetail.seq;
  const stale = () => seq !== wlDetail.seq || wlDetail.sym !== sym;
  wlDetail.loading = true;

  if (DESK.mode === 'demo') {
    wlDetail.loading = false;
    wlDetail.bars = buildDemoDetailBars(sym, tf);
    const q = demoWlQuote(sym);
    wlDetail.info = { name: q.name, price: q.last, changePct: q.pct, change: q.last - q.last / (1 + q.pct / 100) };
    wlDetail.asOf = isoDate(lastTradingDay(new Date()));   /* not toISOString(): that is the UTC date of a local midnight */
    wlDetail.at = null;
    renderWlDetail();
    return;
  }

  /* LIVE IS REAL DATA OR NOTHING. A failure leaves bars null and renders the
     empty state with a STALE lamp — never a demo series, which would put a
     fabricated chart under a real ticker. */
  const wantIntraday = tf === '1d';
  const [barsRes, infoRes] = await Promise.all([
    deskQuote(sym, wantIntraday ? 'intraday' : 'daily').catch(() => null),
    deskQuote(sym, 'info').catch(() => null),
  ]);
  if (stale()) return;
  wlDetail.loading = false;

  let series = barsRes && barsRes.ok && barsRes.series ? barsRes.series : null;
  if (series && wantIntraday) series = wlDetailLastSession(series);
  else if (series) series = wlSliceTail(series, WL_DETAIL_SPAN[tf] || 252);
  wlDetail.bars = series && series.c && series.c.length >= 2 ? series : null;
  wlDetail.info = infoRes && infoRes.ok && infoRes.info ? infoRes.info : null;
  wlDetail.asOf = barsRes && barsRes.asOf ? String(barsRes.asOf).slice(0, 10) : null;
  wlDetail.at = infoRes && infoRes.asOf ? infoRes.asOf : (barsRes ? barsRes.asOf : null);
  renderWlDetail();
}

/* Keep only the newest session's bars from the 5-day intraday feed, so 1D means
   today rather than a week smeared across one axis. Regular session only: the
   daily-bar rule (extended prints never fold into a daily OHLC) does not apply
   to an intraday pane, but mixing a thin 4am print into a "1D" chart would
   still overstate the day's range. */
function wlDetailLastSession(s) {
  const reg = regularOnly(s);
  if (!reg.t || !reg.t.length) return reg;
  const dayOf = v => String(v).slice(0, 10);
  const last = dayOf(reg.t[reg.t.length - 1]);
  let i = reg.t.length - 1;
  while (i > 0 && dayOf(reg.t[i - 1]) === last) i--;
  return wlSliceTail(reg, reg.t.length - i);
}

function wlSliceTail(s, n) {
  const len = s.c.length;
  const from = Math.max(0, len - n);
  const cut = k => (Array.isArray(s[k]) ? s[k].slice(from) : []);
  return { t: cut('t'), o: cut('o'), h: cut('h'), l: cut('l'), c: cut('c'), v: cut('v') };
}

function renderWlDetail() {
  if (!wlDetail.sym) return;
  const demo = DESK.mode === 'demo';
  const info = wlDetail.info;
  const bars = wlDetail.bars;

  const nameEl = document.getElementById('wlDetailName');
  if (nameEl) {
    /* Only when it differs from the ticker: Yahoo echoes the symbol back for
       names it lacks, and "IYT — IYT" reads as a bug. */
    const n = info && info.name;
    nameEl.textContent = (n && n.toUpperCase() !== wlDetail.sym.toUpperCase()) ? n : '';
  }

  const lampEl = document.getElementById('wlDetailLamp');
  const stampEl = document.getElementById('wlDetailStamp');
  if (lampEl && stampEl) {
    if (demo) {
      lampEl.className = 'lamp lamp--demo'; lampEl.textContent = 'Demo';
      stampEl.textContent = 'Seeded demo series';
    } else if (wlDetail.loading) {
      /* Not STALE while a fetch is still out — STALE is a claim that the feed
         has stopped answering, and making it before the first reply lands
         accuses a healthy backend. */
      lampEl.className = 'lamp'; lampEl.textContent = '—';
      stampEl.textContent = 'Fetching…';
    } else if (!bars && info == null) {
      lampEl.className = 'lamp lamp--stale'; lampEl.textContent = 'STALE';
      stampEl.textContent = 'No data for ' + wlDetail.sym;
    } else {
      const lamp = liveLampFor(new Date().toISOString(), wlDetail.asOf, true, wlDetail.at);
      lampEl.className = 'lamp ' + lamp.cls; lampEl.textContent = lamp.text;
      stampEl.textContent = lamp.stamp || '';
    }
  }

  renderWlDetailQuote(info, bars);
  renderWlDetailStats(info, demo);

  const svg = document.getElementById('wlDetailChart');
  const empty = document.getElementById('wlDetailEmpty');
  const ready = !!(bars && bars.c && bars.c.length >= 2);
  if (svg) svg.hidden = !ready;
  if (empty) {
    empty.hidden = ready;
    if (!ready) {
      empty.textContent = wlDetail.loading
        ? 'Loading…'
        : 'No chart data for ' + wlDetail.sym + ' over this span.';
    }
  }
  if (ready) drawWlDetailChart(bars);
}

function renderWlDetailQuote(info, bars) {
  const box = document.getElementById('wlDetailQuote');
  if (!box) return;
  box.textContent = '';
  let last = null, chg = null, pct = null;
  if (info && info.price != null) {
    last = info.price; chg = info.change; pct = info.changePct;
  } else if (bars && bars.c.length > 1) {
    const n = bars.c.length;
    last = bars.c[n - 1]; chg = bars.c[n - 1] - bars.c[n - 2];
    pct = (bars.c[n - 1] / bars.c[n - 2] - 1) * 100;
  }
  if (last == null) return;
  box.appendChild(el('span', 'wl-detail-last', fmtPrice(last)));
  if (chg != null) {
    const sign = chg > 0 ? '+' : '';
    box.appendChild(el('span', 'wl-detail-chg ' + (chg > 0 ? 'up' : chg < 0 ? 'down' : ''),
      sign + fmtPrice(chg) + ' (' + sign + (pct == null ? '0.00' : pct.toFixed(2)) + '%)'));
  }
  /* Extended print on its own marked line, never replacing the last — the same
     rule the Markets tiles and the charts readout follow. Absent means "did not
     trade after hours", never 0. */
  if (info && info.extPrice != null) {
    const ep = info.extPct;
    box.appendChild(el('span', 'wl-detail-ext',
      'AFTER HRS ' + fmtPrice(info.extPrice) +
      (ep == null ? '' : ' (' + (ep > 0 ? '+' : '') + ep.toFixed(2) + '%)')));
  }
}

function renderWlDetailStats(info, demo) {
  const box = document.getElementById('wlDetailStats');
  if (!box) return;
  box.textContent = '';
  const item = (label, value) => {
    const span = el('span', 'wl-detail-item');
    span.appendChild(el('b', '', label));
    span.appendChild(document.createTextNode(value));
    box.appendChild(span);
  };
  if (demo) { box.appendChild(el('span', 'wl-detail-muted', 'Key stats show in live mode')); return; }
  if (info === undefined) { box.appendChild(el('span', 'wl-detail-muted', 'Loading key stats…')); return; }
  if (info === null) { box.appendChild(el('span', 'wl-detail-muted', 'Key stats unavailable for ' + wlDetail.sym)); return; }
  if (info.bid != null && info.bid > 0) item('Bid', fmtPrice(info.bid));
  if (info.ask != null && info.ask > 0) item('Ask', fmtPrice(info.ask));
  const e = fmtEarnings(info.earningsTs, info.earningsEstimate);
  if (e) item('Earnings', e.text);
  if (info.marketCap != null) item('Mkt cap', wbFmtCap(info.marketCap));
  if (info.pe != null) item(info.peFwd ? 'Fwd P/E' : 'P/E', info.pe.toFixed(1) + (info.peFwd ? '' : ' ttm'));
  if (info.wkLow != null && info.wkHigh != null) item('52w', '$' + info.wkLow.toFixed(2) + '–$' + info.wkHigh.toFixed(2));
  if (info.divYield != null && info.divYield > 0) item('Yield', info.divYield.toFixed(2) + '%');
  if (!box.childNodes.length) box.appendChild(el('span', 'wl-detail-muted', 'Key stats unavailable for ' + wlDetail.sym));
}

/* Self-contained candle renderer. Deliberately NOT drawPane from the charts
   workbench: that is a closure inside renderCharts(), tuned to the three Pro
   panes and guarded by S12/S25/S34, and prising it out to serve a modal would
   put a heavily-ruled surface at risk for a view that needs none of its
   stochastic machinery. */
/* Owner-selectable moving averages (2026-08-08). The set matches the charts
   workbench MINUS SMA (1) — a 1-period average IS the close, which the candles
   already draw, so offering it here would be a control that changes nothing
   visible. Colours come from the workbench's own `SMA_COLORS`, so a 50 here is
   the same colour as a 50 on a Pro pane; the old hard-coded 20/50 pair used the
   generic series ramp and agreed with nothing.
   The choice persists, like the panel's timeframe — it is a reading preference,
   not per-symbol state, so it should survive closing the window. */
const WL_SMA_SET = [25, 50, 100, 200];
const WL_SMA_KEY = 'wl_detail_smas_v1';
function loadWlSmas() {
  const on = { 25: true, 50: true, 100: false, 200: false };
  try {
    const raw = JSON.parse(localStorage.getItem(WL_SMA_KEY) || 'null');
    if (raw && typeof raw === 'object') {
      for (const n of WL_SMA_SET) if (typeof raw[n] === 'boolean') on[n] = raw[n];
    }
  } catch { /* private mode, or a hand-edited value — keep the defaults */ }
  return on;
}
function saveWlSmas() {
  try { localStorage.setItem(WL_SMA_KEY, JSON.stringify(wlDetail.smas)); } catch { /* private mode */ }
}
function renderWlDetailSmas() {
  const host = document.getElementById('wlDetailSmas');
  if (!host) return;
  host.textContent = '';
  for (const n of WL_SMA_SET) {
    const lab = el('label', 'wl-sma-opt');
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = !!wlDetail.smas[n];
    box.addEventListener('change', () => {
      wlDetail.smas[n] = box.checked;
      saveWlSmas();
      renderWlDetail();
    });
    const swatch = el('span', 'wl-sma-dot');
    swatch.style.background = SMA_COLORS[n];
    lab.appendChild(box);
    lab.appendChild(swatch);
    lab.appendChild(el('span', '', 'SMA ' + n));
    host.appendChild(lab);
  }
}
function wlSma(values, n) {
  const out = new Array(values.length).fill(null);
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= n) sum -= values[i - n];
    if (i >= n - 1) out[i] = sum / n;
  }
  return out;
}

function drawWlDetailChart(bars) {
  const svg = document.getElementById('wlDetailChart');
  if (!svg) return;
  svg.textContent = '';
  const box = svg.getBoundingClientRect();
  const W = Math.max(320, Math.round(box.width) || 900);
  const H = Math.max(200, Math.round(box.height) || 380);
  svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
  svg.setAttribute('preserveAspectRatio', 'none');

  const PAD_L = 8, PAD_R = 62, PAD_T = 10, PAD_B = 22;
  const VOL_H = Math.round(H * 0.18);
  const plotW = W - PAD_L - PAD_R;
  const priceH = H - PAD_T - PAD_B - VOL_H - 6;
  const n = bars.c.length;
  const hi = Math.max(...bars.h), lo = Math.min(...bars.l);
  const span = (hi - lo) || 1;
  const pad = span * 0.05;
  const yTop = hi + pad, yBot = lo - pad;
  const y = v => PAD_T + (yTop - v) / (yTop - yBot) * priceH;
  /* A GAP between the newest candle and the price scale (owner report
     2026-08-19: today's jump was "really hard to see… on the right"). The
     series used to run the full plot width, so the last bar's centre landed at
     plotW - step/2 and on a dense span that is a pixel or two — today's candle,
     which is the one being looked at, sat welded to the frame and the axis.
     The GAP is taken out of the SERIES width only, not out of plotW: the
     gridlines, the price labels and the end date all still measure the full
     box, so the frame is unchanged and only the candles step back from it. */
  const GAP_R = 18;
  const seriesW = Math.max(1, plotW - GAP_R);
  const step = seriesW / n;
  const bw = Math.max(1, Math.min(14, step * 0.66));

  /* Horizontal price grid + right-hand scale. Five lines is enough to read a
     level off without turning the plot into graph paper. */
  for (let i = 0; i <= 4; i++) {
    const v = yBot + (yTop - yBot) * (i / 4);
    const yy = y(v);
    svg.appendChild(svgEl('line', {
      x1: PAD_L, x2: PAD_L + plotW, y1: yy, y2: yy,
      stroke: 'var(--color-border)', 'stroke-width': 1, opacity: 0.5,
    }));
    const lab = svgEl('text', {
      x: PAD_L + plotW + 6, y: yy + 4, fill: 'var(--color-text-secondary)',
      'font-size': 11, 'font-variant-numeric': 'tabular-nums',
    });
    lab.textContent = fmtPrice(v);
    svg.appendChild(lab);
  }

  /* Volume under the price, price-coloured: a volume bar is a fact about one
     bar, so it takes that bar's own direction. */
  const vMax = Math.max(1, ...(bars.v || [0]));
  const volTop = PAD_T + priceH + 6;
  for (let i = 0; i < n; i++) {
    const vv = (bars.v && bars.v[i]) || 0;
    if (!vv) continue;
    const h = Math.max(1, (vv / vMax) * VOL_H);
    const up = bars.c[i] >= bars.o[i];
    svg.appendChild(svgEl('rect', {
      x: PAD_L + i * step + (step - bw) / 2, y: volTop + VOL_H - h, width: bw, height: h,
      fill: up ? 'var(--color-gain)' : 'var(--color-loss)', opacity: 0.35,
    }));
  }

  for (let i = 0; i < n; i++) {
    const up = bars.c[i] >= bars.o[i];
    const col = up ? 'var(--color-gain)' : 'var(--color-loss)';
    const cx = PAD_L + i * step + step / 2;
    svg.appendChild(svgEl('line', {
      x1: cx, x2: cx, y1: y(bars.h[i]), y2: y(bars.l[i]), stroke: col, 'stroke-width': 1,
    }));
    const yo = y(bars.o[i]), yc = y(bars.c[i]);
    svg.appendChild(svgEl('rect', {
      x: cx - bw / 2, y: Math.min(yo, yc), width: bw,
      height: Math.max(1, Math.abs(yc - yo)), fill: col,
    }));
  }

  /* SMAs only where they are fully warmed — a line that starts mid-chart is
     honest, one drawn from a partial window is not. Series colours are
     CVD-validated and must keep their order. */
  WL_SMA_SET.forEach(period => {
    if (!wlDetail.smas || !wlDetail.smas[period]) return;
    if (n <= period) return;
    const ma = wlSma(bars.c, period);
    const pts = [];
    for (let i = 0; i < n; i++) {
      if (ma[i] == null) continue;
      pts.push((PAD_L + i * step + step / 2).toFixed(1) + ',' + y(ma[i]).toFixed(1));
    }
    if (pts.length < 2) return;
    svg.appendChild(svgEl('polyline', {
      points: pts.join(' '), fill: 'none',
      stroke: SMA_COLORS[period], 'stroke-width': 1.5, opacity: 0.9,
    }));
  });

  /* First and last date, nothing between: a dense axis of dates on a 5Y chart
     is unreadable, and the two ends are what actually anchor the span. */
  const label = (v, x, anchor) => {
    const txt = svgEl('text', { x, y: H - 6, fill: 'var(--color-text-secondary)', 'font-size': 11, 'text-anchor': anchor });
    txt.textContent = String(v || '').slice(0, 10);
    svg.appendChild(txt);
  };
  if (bars.t && bars.t.length) {
    label(bars.t[0], PAD_L, 'start');
    label(bars.t[n - 1], PAD_L + plotW, 'end');
  }
}

function wireWatchlistDetail() {
  const back = document.getElementById('wlDetailBackdrop');
  const close = document.getElementById('wlDetailCloseBtn');
  if (close) close.addEventListener('click', closeWlDetail);
  /* The chart is sized from its rendered box, so a resize has to redraw it or
     the candles keep the old width's geometry. */
  window.addEventListener('resize', () => {
    if (back && !back.hidden && wlDetail.bars) drawWlDetailChart(wlDetail.bars);
  });
}

function wireWatchlistQuickEdits() {
  /* ONE + for the whole panel, and it asks WHICH LIST (owner ruling
     2026-07-31, replacing the staging tray). `null` means "no fixed target" —
     openWlQuickAdd then shows the picker. */
  const trayAdd = document.getElementById('wlTrayAdd');
  if (trayAdd) trayAdd.addEventListener('click', () => openWlQuickAdd(null, null, trayAdd));
  const trash = document.getElementById('wlTrash');
  if (trash) {
    /* A drop target is pointer-only, so the trash also answers to a click when
       a tile is focused — otherwise removal-by-trash is a control a keyboard
       cannot reach. Double-click on the tile remains the fast path either way. */
    trash.addEventListener('click', () => {
      const t = document.activeElement;
      if (!t || !t.classList || !t.classList.contains('wl-tile')) { wlNote('Focus a symbol first, then press the bin'); return; }
      t.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }));
    });
  }

  const qClose = document.getElementById('wlQuickCloseBtn');
  const qSave = document.getElementById('wlQuickSaveBtn');
  const qInput = document.getElementById('wlQuickInput');
  if (qClose) qClose.addEventListener('click', closeWlQuickAdd);
  if (qSave) qSave.addEventListener('click', submitWlQuickAdd);
  /* Enter submits, Shift+Enter breaks a line. Pasting is unaffected either way —
     a paste inserts its own newlines without going through this handler, which
     is what lets the textarea take a broker column verbatim. */
  if (qInput) qInput.addEventListener('keydown', e => {
    if (e.key !== 'Enter' || e.shiftKey) return;
    e.preventDefault();
    submitWlQuickAdd();
  });

  const nb = document.getElementById('wlNewListBtn');
  if (nb) nb.addEventListener('click', () => openWlNewList(nb));
  const nClose = document.getElementById('wlNewCloseBtn');
  const nSave = document.getElementById('wlNewSaveBtn');
  const nInput = document.getElementById('wlNewInput');
  if (nClose) nClose.addEventListener('click', closeWlNewList);
  if (nSave) nSave.addEventListener('click', submitWlNewList);
  if (nInput) nInput.addEventListener('keydown', e => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    submitWlNewList();
  });

  const dCancel = document.getElementById('wlDelCancelBtn');
  const dOk = document.getElementById('wlDelConfirmBtn');
  if (dCancel) dCancel.addEventListener('click', closeWlDelList);
  if (dOk) dOk.addEventListener('click', confirmWlDelList);

  const rCancel = document.getElementById('wlRmCancelBtn');
  const rOk = document.getElementById('wlRmConfirmBtn');
  if (rCancel) rCancel.addEventListener('click', closeWlRemove);
  if (rOk) rOk.addEventListener('click', confirmWlRemove);
}

function renderWlEditor() {
  const host = document.getElementById('wlEditLists');
  if (!host) return;
  host.textContent = '';
  wlEdit.forEach((l, i) => {
    const row = el('div', 'wl-edit-row');
    const head = el('div', 'wl-edit-head');

    const title = document.createElement('input');
    title.type = 'text';
    title.className = 'wl-edit-title';
    title.value = l.title;
    title.maxLength = 60;
    title.setAttribute('aria-label', 'List name');
    title.addEventListener('input', () => { l.title = title.value; });
    head.appendChild(title);

    const count = el('span', 'wl-edit-count', l.symbols.length + ' symbols');
    head.appendChild(count);

    const del = el('button', 'wl-edit-del', 'Delete');
    del.type = 'button';
    del.setAttribute('aria-label', 'Delete list ' + l.title);
    del.addEventListener('click', () => {
      /* deleting a whole list is the one destructive control here, and the
         save is a replace-all — confirm rather than let a stray click drop it */
      if (l.symbols.length && !confirm('Delete the list "' + l.title + '" and its ' + l.symbols.length + ' symbols?')) return;
      wlEdit.splice(i, 1);
      renderWlEditor();
    });
    head.appendChild(del);
    row.appendChild(head);

    const ta = document.createElement('textarea');
    ta.className = 'wl-edit-syms';
    ta.rows = 4;
    ta.value = l.symbols.join(', ');
    ta.setAttribute('aria-label', 'Symbols in ' + l.title);
    ta.addEventListener('input', () => {
      l.symbols = wlParseSyms(ta.value);
      count.textContent = l.symbols.length + ' symbols';
    });
    row.appendChild(ta);
    host.appendChild(row);
  });
}

function wlEditErr(msg) { modalErr('wlEditErr', msg); }

async function openWlEditor() {
  const pin = null;   /* the tab's PIN, read by deskGetWatchlists (desk_029) */
  if (!wlCanEdit()) return;
  const back = document.getElementById('wlEditBackdrop');
  wlEditErr('');
  /* A FAILED read must never become an editable empty draft (Codex review,
     PR #188). Save is a replace-all, so if the load failed and the owner then
     confirmed the empty-state prompt, a recovered connection would delete every
     real list on the strength of a draft that never reflected them. On failure
     the editor opens read-only with the reason shown, and Save is disabled. */
  let loaded = false;
  try {
    const out = await deskGetWatchlists(pin);
    if (out && out.ok) {
      wlEdit = (out.lists || []).map(l => ({ title: l.title, symbols: (l.symbols || []).slice() }));
      wlEditVersion = out.version ?? null;
      loaded = true;
    } else {
      wlEditErr('Could not load your watchlists — unlock again before editing.');
      wlEdit = []; wlEditVersion = null;
    }
  } catch {
    wlEditErr('Could not reach the desk to load your watchlists.');
    wlEdit = []; wlEditVersion = null;
  }
  const saveBtn = document.getElementById('wlSaveBtn');
  const addBtn = document.getElementById('wlAddListBtn');
  if (saveBtn) saveBtn.disabled = !loaded;
  if (addBtn) addBtn.disabled = !loaded;
  wlEditLoaded = loaded;
  renderWlEditor();
  const stamp = document.getElementById('wlEditStamp');
  if (stamp) stamp.textContent = wlEdit.length + (wlEdit.length === 1 ? ' list' : ' lists');
  openModal(back, { initialFocus: back.querySelector('.wl-edit-title'), restoreFocusTo: document.getElementById('wlEditBtn'), onDismiss: closeWlEditor });
}

/* Re-read the roster into the OPEN modal after a conflict. Shares openWlEditor's
   rule that a failed read must never become an editable draft: on failure the
   version is cleared to a sentinel no write can match, so Save stays refused
   rather than falling back to the unguarded last-write-wins path. */
async function reloadWlEditorDraft() {
  try {
    const out = await deskGetWatchlists(null);
    if (out && out.ok) {
      wlEdit = (out.lists || []).map(l => ({ title: l.title, symbols: (l.symbols || []).slice() }));
      wlEditVersion = out.version ?? null;
      wlEditLoaded = true;
      renderWlEditor();
      return true;
    }
  } catch { /* fall through to the disabled state below */ }
  wlEditLoaded = false;
  const saveBtn = document.getElementById('wlSaveBtn');
  if (saveBtn) saveBtn.disabled = true;
  return false;
}

function closeWlEditor() {
  closeModal(document.getElementById('wlEditBackdrop'));
  wlEdit = null;
  wlEditVersion = null;
}

async function saveWlEditor() {
  const pin = null;   /* the tab's PIN, read by deskSetWatchlists (desk_029) */
  /* wlEditLoaded still gates this: a replace-all built from a draft that never
     loaded would delete real lists. */
  if (!wlEdit || !wlEditLoaded) return;
  const lists = wlEdit
    .map(l => ({ title: String(l.title || '').trim(), symbols: l.symbols }))
    .filter(l => l.title);
  /* An empty submission wipes every list. That is a legitimate thing to want,
     but never something to do by accident on a replace-all. */
  if (!lists.length && !confirm('Save with no lists at all? This removes every watchlist.')) return;
  /* The editor's save is a roster write too — it goes to deskSetWatchlists directly, not through wlMutate — so it takes the same turn as every
     other write (Codex, PR #307, third round): refused while any other write is in flight, and counted in `wlInFlight` itself so that a split,
     a drop or a dialog started meanwhile is refused. Without this a save and a split could read the same version and desk_014 would refuse
     whichever finished second. (The editor's long-lived DRAFT going stale is a different, designed case: the version guard answers it with the
     in-place reload below.) */
  if (wlWriting()) { wlEditErr(WL_SAVING); return; }
  const btn = document.getElementById('wlSaveBtn');
  if (btn) { btn.disabled = true; btn.textContent = 'Saving…'; }
  wlEditErr('');
  wlInFlight++;
  try {
    const out = await deskSetWatchlists(pin, lists, wlEditVersion);
    if (out && out.error === 'conflict') {
      /* The roster moved while this modal was open, so saving would delete
         whatever changed. Reload the draft IN PLACE — closing it would throw
         away the owner's edits, and re-sending the same draft would just lose
         the race again. They see the current lists and can redo the edit. */
      /* Branch on the reload: if THAT read also failed, the draft on screen is
         still the stale one and Save is now disabled, so claiming it was
         refreshed would leave the owner staring at old data with a dead button
         and no idea why (Codex review). Say which of the two happened. */
      const fresh = await reloadWlEditorDraft();
      wlEditErr(fresh
        ? 'Your watchlists changed elsewhere while this was open. The list below has been refreshed — redo your edit and save again.'
        : 'Your watchlists changed elsewhere while this was open, and the desk could not be reached to reload them. Close this and reopen the editor — the list below is out of date and cannot be saved.');
      return;
    }
    if (!out || !out.ok) { wlEditErr('The desk rejected the save — try again.'); return; }
    closeWlEditor();
    /* force past the feed's cache so the panel shows the roster just saved */
    await loadWatchlist(true);
  } catch {
    wlEditErr('Could not reach the desk to save.');
  } finally {
    wlInFlight--;
    if (btn) { btn.disabled = !wlEditLoaded; btn.textContent = 'Save & exit'; }
  }
}

function wireWatchlistEditor() {
  const btn = document.getElementById('wlEditBtn');
  if (btn) btn.addEventListener('click', openWlEditor);
  const close = document.getElementById('wlEditCloseBtn');
  if (close) close.addEventListener('click', closeWlEditor);
  const add = document.getElementById('wlAddListBtn');
  if (add) add.addEventListener('click', () => {
    if (!wlEdit) return;
    wlEdit.push({ title: 'New list', symbols: [] });
    renderWlEditor();
    const rows = document.querySelectorAll('#wlEditLists .wl-edit-title');
    const last = rows[rows.length - 1];
    if (last) { last.focus(); last.select(); }
  });
  const save = document.getElementById('wlSaveBtn');
  if (save) save.addEventListener('click', saveWlEditor);
}

function renderNews(news, lamp) {
  const list = document.getElementById('newsList');
  while (list.firstChild) list.removeChild(list.firstChild);
  const lampEl = document.getElementById('newsLamp');
  lampEl.className = 'lamp ' + lamp.cls; lampEl.textContent = lamp.text;
  const stampEl = document.getElementById('newsStamp');
  if (stampEl) {
    if (DESK.mode === 'demo') applyStamp(stampEl, '', lastLabel(), '');
    else applyLampStamp(stampEl, lamp);
  }
  if (!news || !news.length) {
    /* An empty TOPIC search is an answer, not a fault — say which topic drew a
       blank rather than blaming the refresh, or the owner retries a sweep that
       is working. Read from the payload's echoed topic, never the input box:
       the box holds what they are typing now, the panel shows what came back. */
    const t = DESK.data.newsQuery || DESK.data.newsTopic;
    list.appendChild(el('p', 'stamp', t
      ? `No headlines for “${t}” — try a broader phrase, or clear the topic for the full sweep.`
      : 'No headlines in the latest snapshot — check back after the next refresh.'));
    return;
  }
  for (const n of news) {
    const row = el('div', 'news-row');
    /* The when-column stacks a DATE over the clock, and only when the row is
       not from today (see newsWhen). A bare clock on an old headline is what
       misled the owner: sorted by recency, a Jun 29 story sat fourth in an
       August feed reading "14:19", which is indistinguishable from this
       afternoon. The tooltip carries the exact instant either way. */
    const when = el('span', 'news-time');
    /* RECOMPUTED here, not read off the mapped row: `d` is a comparison against
       *now*, so one baked at 23:30 still says "today" after Pacific midnight.
       Demo rows carry no `ts` and keep their literal `d`. */
    const dLabel = n.ts ? newsDateLabel(n.ts) : n.d;
    if (n.ts) when.dataset.newsTs = n.ts; /* so the rollover tick can repaint it */
    if (dLabel) when.appendChild(el('span', 'news-date', dLabel));
    when.appendChild(el('span', '', n.t));
    if (n.full) when.title = n.full;
    row.appendChild(when);
    const main = el('div', 'news-main');
    /* headline links to the source article when the feed carried one; only
       http(s) — never a javascript:/data: URL from a tampered/odd feed item
       (same guard as the ask-the-desk sources footer). */
    let href = null;
    if (n.url) {
      try { const u = new URL(n.url); if (u.protocol === 'https:' || u.protocol === 'http:') href = u.href; } catch { /* not a URL */ }
    }
    if (href) {
      const link = document.createElement('a');
      link.className = 'news-headline'; link.href = href;
      link.target = '_blank'; link.rel = 'noopener noreferrer';
      link.textContent = n.h;
      main.appendChild(link);
    } else {
      main.appendChild(el('p', 'news-headline', n.h));
    }
    const meta = el('div', 'news-meta');
    meta.appendChild(el('span', '', n.src));
    for (const [sym, chg] of (n.chips || [])) {
      const chip = el('span', 'chip');
      chip.appendChild(el('span', '', sym));
      if (chg !== null && chg !== undefined) chip.appendChild(el('span', chg >= 0 ? 'up' : 'down', fmtPct(chg)));
      meta.appendChild(chip);
    }
    main.appendChild(meta);
    row.appendChild(main);
    list.appendChild(row);
  }
}

/* ── ask the desk (PIN-gated Claude Q&A over the page content) ─────────── */
function buildAskContext() {
  const d = DESK.data || {};
  return {
    mode: DESK.mode,
    asOf: DESK.mode === 'demo' ? lastLabel() : (DESK.privateAsOf || null),
    /* HOLDINGS ARE TICKERS ONLY — no money reaches the assistant (owner ruling
       2026-08-12: "I don't want this guy to be concerned about my liquidity or
       look at my account balance. Just give me cold, hard fact regarding buy or
       sell the stock"). nav, cash, dayPnl, totalUnrealized and the per-position
       qty/mkt/unrl are all withheld.

       WITHHOLDING IS THE ENFORCEMENT POINT, NOT THE SYSTEM PROMPT. A prompt rule
       asks the model not to dwell on a number it can still read; removing the
       number means there is nothing to weigh. This is why the assistant used to
       answer "your position is the largest thing in the account going in" — it
       was handed the sizes and reasoned from them, exactly as it should have.

       The SYMBOLS stay, so "should I sell my GDX" still knows GDX is held and
       judges the stock on its merits. dayPct stays with them because it is the
       ticker's own market move — public data about the stock, not a fact about
       the account. Anything derived from a balance or a share count is gone. */
    accounts: (d.accounts || []).map(a => ({
      label: a.label,
      positions: (a.positions || []).map(p => ({ sym: p.sym, dayPct: p.dayPct })),
    })),
    /* The extended print rides along when there is one (Codex review, PR #199).
       Without it the assistant answers "how did the market close" with the
       regular close while the panel beside it shows a later after-hours price —
       two different numbers for the same question. Named fields, never folded
       into `last`, so the model can tell the two sessions apart; absent means
       the instrument did not trade after hours, which is not the same as flat.
       `extProxy` names the ETF standing in for an index, so the model reports
       "SPY −1.14% after hours" rather than attributing it to the S&P itself. */
    market: (d.market || []).map(m => {
      /* Same two rules the RENDER path applies (see mk-ext at the Markets tiles
         and mk-sec-ext at the sector cells) — the context had neither, which
         put two wrong numbers in front of the model (both reviews of PR #207):

         1. POST ONLY. `desk-market` tags each print `kind: 'pre' | 'post'`, and
            the desk deliberately shows nothing pre-market (owner: "not
            premarket"). Without this filter, between 04:00 and 09:30 ET the
            model was told a PRE-market move was an after-hours one — and the
            panel beside it renders nothing, so there was no way to catch it.
         2. PROXY WINS. An index tile can carry BOTH its own `ext` (the index
            repeating its close — indices have no extended session) and
            `extProxy` (the ETF's real move). Sending both let the model
            attribute SPY's move to the S&P itself, which is the exact
            instrument-wearing-the-wrong-name trap `extProxy` exists to stop. */
      const post = x => (x && x.kind === 'post' && x.chg != null ? x : null);
      const proxy = post(m.extProxy);
      const own = proxy ? null : post(m.ext);
      return {
        name: m.name, last: m.last, dayChgPct: m.chg,
        ...(own ? { afterHoursLast: own.last, afterHoursChgPct: own.chg } : {}),
        ...(proxy ? { afterHoursProxy: proxy.sym, afterHoursProxyChgPct: proxy.chg } : {}),
      };
    }),
    /* Pre-converted to Pacific here (fmtStampDateTime) rather than sending the
       raw UTC ISO string — every other clock on the desk is pinned to Pacific
       by a formatter before it reaches a screen (owner ruling 2026-07-22); the
       model shouldn't be doing that timezone math itself either (owner report
       2026-07-23: it was echoing UTC straight from the feed). */
    marketAsOf: DESK.mode === 'demo' ? lastLabel() : (DESK.liveStamp ? fmtStampDateTime(DESK.liveStamp.generatedAt) : null),
    headlines: (d.news || []).slice(0, 10).map(n => n.h),
    /* ── the rest of the desk (owner ruling 2026-08-10) ──────────────────────
       "The desk AI has to be aware of my entire dashboard — that's the whole
       purpose, so I can control which stocks it can focus on." Until now the
       assistant saw accounts, the Markets tiles and headlines, so a question
       about "my watchlist" had nothing to answer from — it did not know what
       was on it.
       The WATCHLIST goes in FULL: it is the owner's focus list, and a summary
       would defeat the point of curating it. Names only where a quote is
       missing, so an unresolved ticker is visible as such rather than silently
       dropped.
       The HEATMAP goes in SUMMARY: the sp500 cut alone is ~500 tiles and r2k is
       2000, which would dominate the payload of every question for a panel the
       owner reads as a picture. Sector aggregates plus the strongest movers
       carry the shape of the tape; anything more specific the assistant can
       pull itself with get_quote / get_technicals, which reach any symbol and
       return the SAME stochastics the Pro panes draw. */
    watchlist: (wlState.payload && Array.isArray(wlState.payload.lists))
      ? wlState.payload.lists.map(l => ({
        title: l.title,
        symbols: (l.rows || []).map(r => ({ sym: r.sym, last: r.last, dayChgPct: r.pct })),
        ...(Array.isArray(l.missing) && l.missing.length ? { unresolved: l.missing } : {}),
      }))
      : null,
    watchlistRange: wlState.range || null,
    heatmap: buildHeatmapContext(),
    /* the Pro panes as rendered — same numbers the owner is looking at */
    charts: wbReadings,
  };
}

/* Sector aggregates + the sharpest movers from whichever cut is on screen —
   never the whole tile set (see buildAskContext). `cut` is named so the model
   says "in the S&P 500 cut" rather than implying it looked at everything. */
function buildHeatmapContext() {
  const hm = heatState && heatState.hm;
  if (!hm || !Array.isArray(hm.sectors)) return null;
  const tiles = [];
  const sectors = [];
  for (const sec of hm.sectors) {
    const list = (sec.tiles || []).filter(t => Number.isFinite(t.pct));
    if (!list.length) continue;
    const avg = list.reduce((a, t) => a + t.pct, 0) / list.length;
    sectors.push({ name: sec.name, avgChgPct: Number(avg.toFixed(2)), names: list.length });
    for (const t of list) tiles.push({ sym: t.sym, chgPct: t.pct, sector: sec.name });
  }
  if (!sectors.length) return null;
  const byMove = [...tiles].sort((a, b) => b.chgPct - a.chgPct);
  /* `pct` is NOT always a day move: recolorForPeriod() rewrites it to the
     selected period's return (pctW/pctM/pctYtd) before renderHeatmap() stores
     the dataset here, so on 1W/1M/YTD these are weekly, monthly or
     year-to-date figures. They were being labelled avgDayChgPct/dayChgPct
     regardless, which told the model a monthly move was a daily one — wrong
     analysis stated confidently, with nothing in the answer to reveal it
     (Codex review, PR #241). The fields are therefore period-NEUTRAL and the
     period is named alongside them; a period-specific key would have to be
     read correctly to be safe, whereas a neutral one cannot be misread at
     all. `periodLabel` carries the panel's own wording so the model can say
     "1-Month Performance" in the owner's terms rather than inventing a
     phrasing for the token. */
  const period = (mapView && mapView.period) || '1d';
  const label = (MAP_PERIODS.find(p => p[0] === period) || [])[1] || null;
  return {
    cut: mapView.label || mapView.key || null,
    period,
    periodLabel: label,
    measures: period === '1d'
      ? 'chgPct is each name\'s move on the day'
      : `chgPct is each name's return over ${label}, NOT a daily move`,
    asOf: hm.asOf || null,
    names: tiles.length,
    sectors: sectors.sort((a, b) => b.avgChgPct - a.avgChgPct),
    topGainers: byMove.slice(0, 10),
    topLosers: byMove.slice(-10).reverse(),
  };
}

/* ── scheduled asks (owner request 2026-07-31; moved SERVER-side 2026-08-11) ──
   Questions the desk asks ITSELF on a timer, answered into the same thread a
   typed question lands in.

   The first version was a setInterval right here, which meant it only fired
   while the dashboard was OPEN — exactly the case where the owner is already at
   the desk and could just type the question. The owner's ruling: "the only
   value a cron task has for me is to be able to wake ITSELF up at a certain
   time each day and give me a market summary. Otherwise it's of no use."

   So the roster moved into desk_ask_schedule (desk_017 — RLS deny-all + PIN
   RPCs, same shape as the system prompt and the watchlists), pg_cron ticks
   every 5 minutes, and desk-cron-ask fires whatever is due: it assembles the
   whole dashboard server-side (there is no browser to read it from) and hands
   it to desk-ask, which appends the exchange to desk_chat_memory as usual. That
   is the table this thread already replays from, so the 8am summary is simply
   sitting there when the desk is opened.

   NOTHING on this page is required for any of that to happen. What follows is
   only the editor for the roster — no timer, no firing, no local state. */
const ASK_CADENCES = [
  /* key         label              cadence          everyHours */
  ['hourly',    'Every hour',      'hourly',        null],
  ['h2',        'Every 2 hours',   'every_n_hours', 2],
  ['h3',        'Every 3 hours',   'every_n_hours', 3],
  ['h4',        'Every 4 hours',   'every_n_hours', 4],
  ['h6',        'Every 6 hours',   'every_n_hours', 6],
  ['h8',        'Every 8 hours',   'every_n_hours', 8],
  ['h12',       'Every 12 hours',  'every_n_hours', 12],
  ['daily',     'Every day at',    'daily',         null],
  ['weekdays',  'Weekdays at',     'weekdays',      null],
];
/* The two cadence families need DIFFERENT time controls, and conflating them is
   how a scheduler starts lying: an "every 4 hours" row has no meaningful hour
   (it fires at 00/04/08/12/16/20 PT), only a minute past the hour, so offering
   it a full clock would let the owner set 8:00 and watch it fire at midnight. */
const askAtTheHour = r => r.cadence === 'hourly' || r.cadence === 'every_n_hours';
const askCadenceKey = r => (r.cadence === 'every_n_hours' ? 'h' + r.everyHours : r.cadence);
const ASK_SCHED_MAX = 10;   /* each firing is a real Claude tool-loop call */

let askSched = [];          /* the server's roster, as last read */

let askBusy = false;      /* a scheduled run must never collide with a typed one */
/* The in-flight question's AbortController, or null when idle. Module-scoped
   because Stop lives in renderAsk's form while runAsk owns the request. */
let askAbort = null;
let askRun = null;        /* set by renderAsk() — the shared send path */
/* The model switch (desk_021; owner request 2026-10-14). Module-level on purpose: renderAsk() rebuilds the
   whole panel on every unlock and refresh, and a save still in flight must land THROUGH this state and the
   paint function, never through a node captured by a render that no longer exists.
   phase: unread (asked, no answer yet) | failed (refused or unreachable — also a PIN that is not the owner's)
          | empty (the read worked and nothing is stored) | stored | saving.
   Only `stored` and `saving` carry a model; every other phase selects NOTHING. */
let askTier = { phase: 'unread', stored: null, note: '' };
let askTierGen = 0;       /* bumped by every read and write: a reply that is no longer the latest lands nowhere */
let askTierPaint = null;  /* set by an authed renderAsk(): repaints the control FROM askTier — the one place the DOM is derived */


/* A row as the RPC returns it, clamped to what the table will accept. Clamping
   on the way IN as well as on the way out matters: the cron writes last_run_at
   to these same rows, and a value this editor could not represent would be
   quietly rewritten by the next Save. */
function askSchedRow(raw) {
  const cadence = ['hourly', 'every_n_hours', 'daily', 'weekdays'].includes(raw && raw.cadence)
    ? raw.cadence : 'daily';
  const every = [2, 3, 4, 6, 8, 12].includes(Number(raw && raw.everyHours)) ? Number(raw.everyHours) : 4;
  const min = Math.min(55, Math.max(0, Number(raw && raw.atMin) || 0));
  return {
    id: raw && raw.id != null ? raw.id : null,
    prompt: String((raw && raw.prompt) || '').slice(0, 500),
    cadence, everyHours: every,
    atHour: Math.min(23, Math.max(0, Number(raw && raw.atHour) || 0)),
    atMin: min - (min % 5),                       /* the cron ticks on 5s */
    marketOnly: !!(raw && raw.marketOnly),
    enabled: !(raw && raw.enabled === false),
    lastRunAt: (raw && raw.lastRunAt) || null,
    lastStatus: (raw && raw.lastStatus) || null,
  };
}

/* When a cadence actually fires, spelled out. The "every N hours" family fires
   at the hours DIVISIBLE by N in Pacific — which is not what "every 4 hours"
   reads like on its own, so it is stated rather than left for the owner to
   discover at midnight. */
/* "08:00 PDT" for a run earlier today, "Aug 12, 08:00 PDT" for anything older.
   Both compared on the PACIFIC calendar day, not the viewer's and not UTC —
   every clock on this desk is Pacific, and a UTC comparison would call this
   morning's 5pm-UTC run "yesterday" for half the day. */
function fmtSchedRun(iso) {
  const clock = fmtClock(iso);
  const day = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: DESK_TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  const t = new Date(iso);
  if (!Number.isFinite(t.getTime())) return clock;
  if (day(t) === day(new Date())) return clock;
  const md = new Intl.DateTimeFormat('en-US', { timeZone: DESK_TZ, month: 'short', day: 'numeric' }).format(t);
  return md + ', ' + clock;
}

function askSchedWhen(r) {
  const mm = String(r.atMin).padStart(2, '0');
  if (r.cadence === 'hourly') return `fires every hour at :${mm} PT`;
  if (r.cadence === 'every_n_hours') {
    const hrs = [];
    for (let h = 0; h < 24; h += r.everyHours) hrs.push(String(h).padStart(2, '0') + ':' + mm);
    return 'fires at ' + hrs.join(', ') + ' PT';
  }
  return 'fires at ' + String(r.atHour).padStart(2, '0') + ':' + mm + ' PT, ' +
    (r.cadence === 'weekdays' ? 'Mon–Fri' : 'every day');
}

/* Roster editor for scheduled asks (desk_017). Built in JS like the rest of
   this panel rather than as static markup, because the row count is data.
   The draft is local until Save: a write REPLACES the whole roster, so saving
   on every field would mean a round trip per keystroke. */
function openAskSched(pin, opener) {
  const back = document.getElementById('askSchedBackdrop');
  const list = document.getElementById('askSchedList');
  if (!back || !list) return;
  const noteEl = document.getElementById('askSchedNote');
  const errEl = document.getElementById('askSchedErr');
  let dirty = false;
  let closeArmed = false;

  const note = (msg, warn) => {
    if (!noteEl) return;
    noteEl.textContent = msg || '';
    noteEl.classList.toggle('ask-sched-note--warn', !!warn);
  };
  const fail = (msg) => {
    if (!errEl) return;
    errEl.textContent = msg || '';
    errEl.hidden = !msg;
  };
  const touch = () => { dirty = true; closeArmed = false; note('Unsaved changes', true); };

  const draw = () => {
    list.textContent = '';
    /* Says outright whether anything is going to fire. Counting the rows is not
       the same question as counting the ACTIVE ones, and a roster of two paused
       questions looks identical to a working one until you read every checkbox
       — which is how a desk goes quiet without anybody noticing.
       Updated in place by the toggles rather than by redrawing: a redraw
       rebuilds every input and would take the focus off the control that was
       just clicked. */
    let summaryEl = null;
    const syncSummary = () => {
      if (!summaryEl) return;
      const live = askSched.filter(r => r.enabled).length;
      summaryEl.className = 'ask-sched-summary' + (live ? '' : ' ask-sched-summary--off');
      summaryEl.textContent = live === 0
        ? 'All paused — the desk will not send anything.'
        : live === askSched.length
          ? (live === 1 ? '1 question is active.' : `All ${live} questions are active.`)
          : `${live} of ${askSched.length} active — the rest are paused.`;
    };
    if (!askSched.length) list.appendChild(el('p', 'lock-explain', 'Nothing scheduled yet.'));
    else {
      summaryEl = el('p', 'ask-sched-summary');
      list.appendChild(summaryEl);
      syncSummary();
    }
    askSched.forEach((r, i) => {
      const row = el('div', 'ask-sched-row');

      /* The on/off switch, LABELLED and stating which state it is in (owner
         request 2026-08-18: "provide a way for me to turn on and off the daily
         reports"). The capability was already here, but as a bare checkbox
         carrying only an aria-label — on screen it was an unmarked box at the
         head of the row, so the one control that stops the desk emailing you
         was the least findable thing in the dialog. It now says On or Paused
         beside itself, and a paused row dims so the roster shows at a glance
         which questions are actually going to fire. */
      const on = document.createElement('input');
      on.type = 'checkbox'; on.checked = r.enabled;
      on.id = 'askSchedOn' + i;
      const onLbl = el('label', 'ask-sched-lbl ask-sched-on', r.enabled ? 'On' : 'Paused');
      onLbl.htmlFor = on.id;
      onLbl.title = 'Turn this scheduled question on or off. A paused question stays in the roster and fires nothing.';
      on.addEventListener('change', () => {
        r.enabled = on.checked;
        onLbl.textContent = r.enabled ? 'On' : 'Paused';
        row.classList.toggle('ask-sched-row--off', !r.enabled);
        syncSummary();
        touch();
      });
      if (!r.enabled) row.classList.add('ask-sched-row--off');

      const q = document.createElement('input');
      q.type = 'text'; q.className = 'legacy-input ask-sched-q'; q.value = r.prompt; q.maxLength = 500;
      q.placeholder = 'e.g. Summarise the market and my watchlist, and name the best setups';
      q.setAttribute('aria-label', 'Question');
      q.addEventListener('input', () => { r.prompt = q.value.slice(0, 500); touch(); });

      const cad = document.createElement('select');
      cad.className = 'legacy-input ask-sched-cad';
      cad.setAttribute('aria-label', 'How often');
      for (const [key, label] of ASK_CADENCES) {
        const o = document.createElement('option');
        o.value = key; o.textContent = label;
        cad.appendChild(o);
      }
      cad.value = askCadenceKey(r);
      cad.addEventListener('change', () => {
        const spec = ASK_CADENCES.find(c => c[0] === cad.value);
        if (!spec) return;
        r.cadence = spec[2];
        if (spec[3]) r.everyHours = spec[3];
        touch();
        draw();          /* the time control itself changes shape — see askAtTheHour */
      });

      /* Two different controls, deliberately: an at-the-hour cadence has only a
         minute to set, and a clock face there would invite an hour it ignores. */
      let when;
      if (askAtTheHour(r)) {
        when = document.createElement('select');
        when.className = 'legacy-input ask-sched-min';
        when.setAttribute('aria-label', 'Minutes past the hour');
        for (let m = 0; m < 60; m += 5) {
          const o = document.createElement('option');
          o.value = String(m); o.textContent = ':' + String(m).padStart(2, '0');
          when.appendChild(o);
        }
        when.value = String(r.atMin);
        when.addEventListener('change', () => { r.atMin = Number(when.value) || 0; touch(); draw(); });
      } else {
        when = document.createElement('input');
        when.type = 'time'; when.step = '300'; when.className = 'legacy-input ask-sched-time';
        when.setAttribute('aria-label', 'Time (Pacific)');
        when.value = String(r.atHour).padStart(2, '0') + ':' + String(r.atMin).padStart(2, '0');
        when.addEventListener('change', () => {
          const m = /^(\d{2}):(\d{2})$/.exec(when.value || '');
          if (!m) { when.value = String(r.atHour).padStart(2, '0') + ':' + String(r.atMin).padStart(2, '0'); return; }
          r.atHour = Math.min(23, Number(m[1]));
          const mins = Math.min(55, Number(m[2]));
          r.atMin = mins - (mins % 5);            /* snap to the grid the cron ticks on */
          touch(); draw();
        });
      }

      const mkt = document.createElement('input');
      mkt.type = 'checkbox'; mkt.checked = r.marketOnly;
      mkt.id = 'askSchedMkt' + i;
      mkt.addEventListener('change', () => { r.marketOnly = mkt.checked; touch(); });
      const mktLbl = el('label', 'ask-sched-lbl', 'market hrs only');
      mktLbl.htmlFor = mkt.id;
      mktLbl.title = 'Skip the firing unless the US market is in session (pre-market through after-hours, weekdays). Exchange holidays are not excluded.';

      /* Run now uses the DRAFT prompt and does not save — it is how you find out
         what the 8am answer will look like without waiting until 8am. */
      const now = el('button', 'legacy-btn legacy-btn-secondary', 'Run now'); now.type = 'button';
      now.disabled = !r.prompt.trim() || !askRun || askBusy;
      now.title = 'Ask this question right now, in the thread. Does not save the schedule.';
      now.addEventListener('click', () => {
        if (!askRun || !r.prompt.trim()) return;
        closeModal(back);
        askRun(r.prompt.trim(), { scheduled: true });
      });

      const del = el('button', 'legacy-btn legacy-btn-secondary', '✕'); del.type = 'button';
      del.setAttribute('aria-label', 'Remove this question');
      del.addEventListener('click', () => { askSched.splice(i, 1); touch(); draw(); });

      const head = el('div', 'ask-sched-head');
      head.appendChild(on); head.appendChild(onLbl); head.appendChild(q); head.appendChild(del);
      const foot = el('div', 'ask-sched-foot');
      foot.appendChild(cad); foot.appendChild(when);
      foot.appendChild(mkt); foot.appendChild(mktLbl);
      foot.appendChild(now);
      /* The schedule in words, and whether it has actually run. A roster that
         showed only what was CONFIGURED could not tell a working row from one
         that has been failing quietly since it was written. */
      const state = [askSchedWhen(r)];
      if (r.lastRunAt) {
        /* DATE as well as clock (Codex review, PR #241). A daily row prints the
           same plausible "last run 08:00" whether it fired this morning or
           stopped a week ago, and this line is the only place the roster says
           whether cron is alive at all — a stale row that reads healthy is
           worse than one that reads blank. Today stays clock-only, so the
           common case is not made noisier to cover the rare one. */
        state.push('last run ' + fmtSchedRun(r.lastRunAt) +
          (r.lastStatus && r.lastStatus !== 'ok' ? ' — ' + r.lastStatus : ''));
      } else if (r.id != null) {
        state.push('not run yet');
      }
      foot.appendChild(el('span', 'ask-sched-when', state.join(' · ')));
      row.appendChild(head); row.appendChild(foot);
      list.appendChild(row);
    });
  };

  /* A write REPLACES the whole roster, so it is only allowed on top of a read
     that landed: after a failed load the draft is an empty list that never
     reflected the real one, and Save (or Add, then Save) would wipe every
     scheduled question — the same rule the watchlist editor follows (PR #188). */
  let loaded = false;
  let saving = false;
  const syncButtons = () => {
    if (saveBtn) saveBtn.disabled = saving || !loaded;
    if (add) add.disabled = !loaded;
  };
  const load = async () => {
    fail(''); note('Loading…');
    loaded = false; syncButtons();
    const out = await deskGetAskSchedule(pin);
    if (!out || !out.ok) {
      askSched = []; draw();
      note('');
      fail('Could not load the schedule, so Save is off. Unlock the desk, then close this and reopen it.');
      return;
    }
    askSched = (out.rows || []).map(askSchedRow);
    dirty = false; closeArmed = false;
    loaded = true; syncButtons();
    draw(); note('');
  };

  /* One save in flight at a time. A row with no id is an INSERT, so a fast
     double-click sent the same draft twice and wrote a twin of every new row —
     and each twin fires (and bills) on its own timer. Cleared in `finally`, so
     a failed or thrown save cannot leave the button dead. */
  const save = async () => {
    if (saving || !loaded) return;
    saving = true;
    syncButtons();
    try {
      fail(''); note('Saving…');
      /* Blank rows are dropped rather than rejected — the RPC skips them too, and
         failing the whole save over a row the owner has not filled in yet would
         throw away the edits they did make. `id` goes back UNCHANGED so the
         server updates in place and each row keeps its own timer. */
      const payload = askSched
        .filter(r => r.prompt.trim())
        .slice(0, ASK_SCHED_MAX)
        .map(r => ({
          id: r.id, prompt: r.prompt.trim().slice(0, 500), cadence: r.cadence,
          everyHours: r.everyHours, atHour: r.atHour, atMin: r.atMin,
          marketOnly: r.marketOnly, enabled: r.enabled,
        }));
      const out = await deskSetAskSchedule(pin, payload);
      if (!out || !out.ok) {
        note('');
        fail('Could not save the schedule — nothing was changed. Check the desk is unlocked and try again.');
        return;
      }
      await load();               /* re-read: new rows come back with their ids */
      note('Saved');
    } finally {
      saving = false;
      syncButtons();
    }
  };

  const add = document.getElementById('askSchedAdd');
  const saveBtn = document.getElementById('askSchedSave');
  const close = document.getElementById('askSchedCloseBtn');
  /* Assigned, not addEventListener'd: the modal reopens with a fresh `pin` and
     a fresh draft each time, and a second listener would run against the first
     open's closure. */
  if (add) {
    add.onclick = () => {
      if (!loaded) return;
      if (askSched.length >= ASK_SCHED_MAX) { fail(`Ten scheduled questions is the limit — each firing costs real quota.`); return; }
      fail('');
      askSched.push(askSchedRow({ cadence: 'daily', atHour: 8, atMin: 0, enabled: true }));
      touch(); draw();
      const inputs = list.querySelectorAll('.ask-sched-q');
      if (inputs.length) inputs[inputs.length - 1].focus();
    };
  }
  if (saveBtn) saveBtn.onclick = () => save();
  /* Two-stage rather than a discard-confirm dialog: the roster is small and
     the cost of losing an edit is retyping it, but losing it SILENTLY is the
     part that reads as a bug. Escape takes the same road as ✕. */
  const requestClose = () => {
    if (dirty && !closeArmed) {
      closeArmed = true;
      note('Unsaved changes — press Save, or ✕ again to discard', true);
      return;
    }
    closeModal(back);
  };
  if (close) close.onclick = requestClose;

  /* no backdrop dismissal: an off-target click must not throw away an edited roster */
  openModal(back, { restoreFocusTo: opener, dismissOnBackdrop: false, onDismiss: requestClose });
  load();
}

/* THE GUARD for the model switch. The control being drawn `disabled` is the picture of this rule and not the
   rule: paint() derives `disabled` from it, and askTierWrite() asks it again before sending anything — so
   an unread, failed, empty or saving switch is inert even if a button's attribute is removed, and the
   unread state is held BY this function, not by a stray `disabled` in the markup.
   The page is a convenience; the database is the gate (desk_021): a request made without this page is
   refused there unless it carries the owner's PIN. */
const askTierCanChoose = t => t.phase === 'stored';
/* The PIN of the session that is on screen now — the same source renderAsk() reads — or null when the desk is locked
   (or storage is blocked). A save that settles late must never speak with a PIN remembered from an earlier render. */
function askTierSessionPin() {
  try { return DESK.authed ? sessionStorage.getItem('desk_pin') : null; } catch { return null; }
}
function askTierSet(patch) {
  askTier = { ...askTier, ...patch };
  if (askTierPaint) askTierPaint();
}
function askTierReset() {
  askTierGen++;
  askTierPaint = null;
  askTier = { phase: 'unread', stored: null, note: '' };
}
/* The read has THREE outcomes and they are different facts: refused/unreachable (nobody here knows what
   the setting says), readable-and-empty (it says nothing), and a stored value. The built-in default is
   NEVER drawn as though it were stored. `refused` = this read follows a write that did not go through, so
   the screen reverts to whatever the row says NOW (the truth after a failed write is unknown). */
async function askTierRead(pin, refused) {
  const gen = ++askTierGen;
  askTierSet({ phase: 'unread', stored: null, note: refused ? 'Not saved — checking what is stored…' : '' });
  const out = await deskGetAskModel(pin);
  if (gen !== askTierGen) return;
  const lead = refused ? 'Not saved. ' : '';
  if (!out || out.ok !== true) {
    askTierSet({ phase: 'failed', stored: null, note: lead + 'Could not read the model setting — or this PIN is not the owner’s.' });
  } else if (out.model === null || out.model === undefined) {
    askTierSet({ phase: 'empty', stored: null, note: lead + 'No model setting exists in the database, so the desk is on its built-in default — it cannot be changed from here until the setting is restored.' });
  } else if (ASK_MODELS.some(m => m.id === out.model)) {
    askTierSet({ phase: 'stored', stored: out.model, note: refused ? 'Not saved — the stored model is still ' + askModelLabel(out.model) + '.' : '' });
  } else {
    askTierSet({ phase: 'failed', stored: null, note: lead + 'The stored model (' + String(out.model).slice(0, 40) + ') is not one this page offers.' });
  }
}
/* A write claims ONLY that the row moved: "Saved — applies from your next question". Not "in use" — the
   proof that the server honours it is the model named under the next answer. The selection stays on the
   stored model until the server answers, then follows the model the SERVER stored (not the one clicked). */
async function askTierWrite(pin, id) {
  if (!askTierCanChoose(askTier)) return;
  if (!ASK_MODELS.some(m => m.id === id) || id === askTier.stored) return;
  const gen = ++askTierGen;
  askTierSet({ phase: 'saving', note: 'Saving…' });
  const out = await deskSetAskModel(pin, id);
  if (gen !== askTierGen) {
    /* SUPERSEDED: the panel was rebuilt (an unlock, the Accounts "Retry") or locked while this save was out. Its reply is
       not drawn — the rebuild owns the screen — but the rebuild's own read can have been answered BEFORE this write
       committed, and would then be the last word on a row that has since moved: the switch would enable on the old model
       while the database holds the new one (Codex P2, PR #328). So once the write has settled, an UNLOCKED panel asks
       the row again, and the answer is whatever it says now. A locked or demo panel has no repaint hook and asks
       nothing: there is no panel to be wrong, and no PIN to ask with.
       It asks with the PIN of the session that is on screen NOW, and only when that is the SAME credential that made
       the write (Codex P2, round 2): the `pin` this function closed over belongs to the render that started the save, and
       if the desk was locked and a DIFFERENT credential (the CI test user) unlocked it before the save settled, reading with
       the old PIN would paint the production tier into a panel whose own, denied, read was the truth. */
    const cur = askTierSessionPin();
    if (askTierPaint && cur && cur === pin) askTierRead(cur);
    return;
  }
  if (out && out.ok === true && ASK_MODELS.some(m => m.id === out.model)) {
    askTierSet({ phase: 'stored', stored: out.model, note: 'Saved — applies from your next question.' });
  } else {
    await askTierRead(pin, true);
  }
}

function renderAsk() {
  const body = document.getElementById('askBody');
  const lampEl = document.getElementById('askLamp');
  while (body.firstChild) body.removeChild(body.firstChild);
  askTierReset();   /* an unlocked render re-reads below; a demo, open or locked one leaves nothing behind */

  if (DESK.mode === 'demo') {
    lampEl.className = 'lamp lamp--demo'; lampEl.textContent = 'Demo';
    body.appendChild(el('p', 'lock-explain',
      'Ask Claude about anything on this page — positions, moves, headlines. In live mode anyone can ask, and the desk PIN adds saved history, your positions and scheduled questions; demo data has nothing private to discuss.'));
    return;
  }

  /* OPEN to visitors (owner ruling 2026-10-04: "remove the PIN for ask the desk"). The composer is
     here whether or not the desk is unlocked; what the PIN adds is everything PRIVATE — the saved
     conversation and its Clear, the Verify pass, ⏱ schedules and the ⚙ prompt editor. An open
     question is sent with no PIN at all (deskAsk), is capped per day on the server, is saved
     nowhere and is shown no accounts. `authed` decides which of the two panels this is; `pin` is
     read only when it is true, so a blocked sessionStorage cannot take the open panel down. */
  const authed = DESK.authed;
  lampEl.className = 'lamp lamp--live'; lampEl.textContent = 'Live';
  /* The PIN is read when each control is USED, never captured once at render: the owner can change it to a passphrase
     (desk_027) while this panel stays up, and a captured copy would keep sending the old one — refused, and counted
     toward the desk-wide lockout (Codex P2, PR #366). */
  const pinNow = () => (authed ? askTierSessionPin() : null);

  const toolbar = el('div', 'ask-toolbar');
  const clearBtn = el('button', 'ask-clear', 'Clear'); clearBtn.type = 'button'; clearBtn.hidden = true;
  clearBtn.setAttribute('aria-label', 'Clear the saved conversation');
  toolbar.appendChild(clearBtn);
  const thread = el('div', 'ask-thread');
  const form = document.createElement('form');
  form.className = 'lock-form'; form.setAttribute('autocomplete', 'off');
  const input = document.createElement('input');
  input.type = 'text'; input.className = 'legacy-input'; input.maxLength = 500;
  input.placeholder = 'Ask about your desk…';
  input.setAttribute('aria-label', 'Ask the desk assistant a question');
  const btn = el('button', 'legacy-btn', 'Ask'); btn.type = 'submit';
  /* Stop (owner request 2026-08-01). A SEPARATE button rather than the Ask
     button changing role: a control that swaps what it does under the cursor is
     how a stop gets pressed as a re-send, and the desk-ask tool loop can run
     long enough (up to 12 tool calls) that the owner is reaching for it while
     the page is still settling. Hidden, not disabled, when idle — an always-on
     Stop with nothing to stop is noise. */
  const stopBtn = el('button', 'legacy-btn legacy-btn-secondary ask-stop', 'Stop'); stopBtn.type = 'button';
  stopBtn.hidden = true;
  stopBtn.setAttribute('aria-label', 'Stop waiting for the current answer');
  stopBtn.title = 'Stop waiting for this answer';
  stopBtn.addEventListener('click', () => { if (askAbort) askAbort.abort(); });
  /* Verify (owner request 2026-08-05). Arms the server's grounding check for
     the NEXT question only — it re-reads the answer against the quote and
     technicals payloads that produced it and forces a rewrite of anything
     those payloads don't support.
     It is off by default and DISARMS ITSELF after each answer, at the owner's
     request, because the check costs real Claude quota on every question it
     runs on. A toggle that stayed on would quietly bill every follow-up, and
     the owner would find out from the invoice rather than the interface.
     It resets on a delivered ANSWER only — not on an error or a Stop. Nothing
     was checked in those cases, the owner is about to re-send, and silently
     dropping the arm between the failure and the retry is how a deliberate
     choice gets lost. */
  let askVerify = false;
  const verifyBtn = el('button', 'legacy-btn legacy-btn-secondary ask-verify', '✓ Verify'); verifyBtn.type = 'button';
  verifyBtn.setAttribute('aria-pressed', 'false');
  verifyBtn.setAttribute('aria-label', 'Verify the next answer against its data');
  verifyBtn.title = 'Check the next answer against the quotes and technicals behind it. Costs extra; turns itself off afterwards.';
  const setVerify = (on) => {
    askVerify = on;
    verifyBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
  };
  verifyBtn.addEventListener('click', () => setVerify(!askVerify));
  /* ⏱ beside ⚙ — same idiom, same place. Opens the schedule roster. */
  const schedBtn = el('button', 'legacy-btn legacy-btn-secondary ask-sched-btn', '⏱'); schedBtn.type = 'button';
  schedBtn.setAttribute('aria-label', 'Scheduled questions');
  schedBtn.title = 'Questions the desk asks itself on a schedule — it runs with this page shut';
  schedBtn.addEventListener('click', () => openAskSched(pinNow(), schedBtn));
  const sysBtn = el('button', 'legacy-btn legacy-btn-secondary', '⚙'); sysBtn.type = 'button';
  sysBtn.setAttribute('aria-label', 'Edit the Ask-the-desk system prompt');
  sysBtn.addEventListener('click', () => openSysPromptModal(pinNow(), sysBtn));
  /* The model switch (desk_021) — the owner's, so only for an unlocked desk. Its OWN row, deliberately NOT
     inside .ask-toolbar: that toolbar is display:none while Clear is hidden, which is every desk with no
     saved history, and a switch nobody can see is the failure to avoid. Toggle buttons in a group
     (aria-pressed), not radios: choosing writes to the database, so arrow keys must not write on the way past. */
  const tierBox = el('div', 'ask-tier');
  tierBox.appendChild(el('span', 'ask-tier-label', 'Model'));
  const tierGroup = el('div', 'ask-tier-group');
  tierGroup.setAttribute('role', 'group'); tierGroup.setAttribute('aria-label', 'Ask-the-desk model');
  let tierRefocus = null;   /* the option the owner used: every option is disabled while a save runs, which drops keyboard focus to <body> */
  const tierBtns = ASK_MODELS.map(m => {
    const b = el('button', 'ask-tier-opt', m.label); b.type = 'button'; b.dataset.model = m.id;
    b.addEventListener('click', () => { if (askTierCanChoose(askTier) && m.id !== askTier.stored) tierRefocus = m.id; askTierWrite(pinNow(), m.id); });   /* only a click that WILL write arms the focus return */
    tierGroup.appendChild(b);
    return b;
  });
  const tierRetry = el('button', 'legacy-btn legacy-btn-secondary ask-tier-retry', 'Try again'); tierRetry.type = 'button';
  tierRetry.addEventListener('click', () => { tierRefocus = '*'; askTierRead(pinNow()); });   /* '*' = whichever option ends up selected */
  const tierNote = el('p', 'ask-tier-note', ''); tierNote.setAttribute('role', 'status');
  tierBox.appendChild(tierGroup); tierBox.appendChild(tierRetry);
  tierBox.appendChild(el('span', 'ask-tier-cap', 'Applies to every question, visitors included.'));
  tierBox.appendChild(tierNote);
  /* Everything below comes FROM askTier. `disabled` is decided here and nowhere else, from the guard. */
  const paintTier = () => {
    /* A note appearing or going changes this row's height, and on a stacked layout the thread gives that room back —
       so a thread scrolled to its newest line would slide that line (the proof line) out of view. Keep it at the end. */
    const atEnd = thread.scrollHeight - thread.scrollTop - thread.clientHeight < 4;
    const can = askTierCanChoose(askTier);
    const shown = askTier.phase === 'stored' || askTier.phase === 'saving' ? askTier.stored : null;
    tierBtns.forEach(b => {
      b.disabled = !can;
      b.setAttribute('aria-pressed', b.dataset.model === shown ? 'true' : 'false');
    });
    tierRetry.hidden = !(askTier.phase === 'failed' || askTier.phase === 'empty');   /* before the focus block below, which may land on it */
    /* give focus back to what the owner was using, once it can take it — but only if focus was LOST (WCAG 2.4.3); a move
       the owner made meanwhile is theirs. A disabled or hidden control drops focus to <body> in some engines and stays
       "active" in others, so a hidden Try again counts as lost too. */
    const a = document.activeElement;
    /* Engines differ on WHEN a focused control that has just been disabled or hidden stops being the active element: older
       Chromium drops it to <body> at once, current Chromium, WebKit and Firefox keep naming the dead control until the next
       rendering update (CI saw exactly this). So "lost" is "nowhere" OR "on a control of THIS switch that can no longer take it". */
    const lost = !a || a === document.body || (tierBox.contains(a) && (a.disabled || a.hidden));
    if (can && tierRefocus) {
      const f = tierBtns.find(x => tierRefocus === '*' ? x.getAttribute('aria-pressed') === 'true' : x.dataset.model === tierRefocus);
      tierRefocus = null;
      if (f && lost) f.focus({ preventScroll: true });
    } else if (askTier.phase === 'failed' || askTier.phase === 'empty') {
      const wanted = tierRefocus;
      tierRefocus = null;   /* a stale target must not pull focus back later */
      if (wanted && lost) tierRetry.focus({ preventScroll: true });   /* the save or the retry failed: Try again is the one control left to use */
    }
    tierNote.textContent = askTier.note;
    if (atEnd) thread.scrollTop = thread.scrollHeight;
  };
  const err = el('p', 'lock-error', ''); err.hidden = true;
  form.appendChild(input); form.appendChild(btn); form.appendChild(stopBtn);
  /* Verify costs extra and the server ignores it for an open question; ⏱ and ⚙ are PIN RPCs */
  if (authed) { form.appendChild(verifyBtn); form.appendChild(schedBtn); form.appendChild(sysBtn); }
  if (authed) body.appendChild(toolbar);   /* Clear wipes the saved conversation — a PIN RPC; an open visitor has none */
  body.appendChild(thread); if (authed) body.appendChild(tierBox); body.appendChild(form); body.appendChild(err);
  if (authed) { askTierPaint = paintTier; paintTier(); askTierRead(pinNow()); }
  body.appendChild(el('p', 'ai-disclaimer', authed
    ? 'The desk assistant researches the web and pulls live quotes, and gives directional views on your own positions. AI-generated; can make mistakes. Not financial advice.'
    : 'The desk assistant researches the web and pulls live quotes, and gives directional views. AI-generated; can make mistakes. Not financial advice.'));
  if (!authed) {
    body.appendChild(el('p', 'lock-explain ask-open-note',
      'Open to visitors — a limited number of questions a day, nothing is saved, and it knows nothing about the accounts. Unlock the desk for saved history, your positions and scheduled questions.'));
  }

  /* sources footer (FR-TR2): web citations rendered as safe links (textContent).
     COLLAPSED behind one "Sources (N)" line (owner 2026-10-14: "Collapse them" — six headline links under every
     answer crowded the thread). A native <details>, so Enter/Space and a tap open it with no script, and it is drawn
     CLOSED every time — a new answer and a replayed one alike. N counts the links actually drawn. */
  const appendSources = sources => {
    if (!sources || !sources.length) return;
    const list = el('div', 'ask-sources-list');
    sources.slice(0, 6).forEach(s => {
      if (!s || !s.url) return;
      /* only http(s) — never let a javascript:/data: URL from a web result
         (or tampered memory row) become a clickable href */
      let href = null;
      try { const u = new URL(s.url); if (u.protocol === 'https:' || u.protocol === 'http:') href = u.href; } catch { /* not a URL */ }
      if (!href) return;
      const link = document.createElement('a');
      link.href = href; link.target = '_blank'; link.rel = 'noopener noreferrer';
      link.textContent = s.title || s.url;
      list.appendChild(link);
    });
    const n = list.childElementCount;
    if (!n) return;
    const foot = el('details', 'ask-sources');
    foot.appendChild(el('summary', '', 'Sources (' + n + ')'));
    foot.appendChild(list);
    /* Opening grows the thread under the pointer; keep the links on screen INSIDE the thread (never the page),
       and never push the "Sources" line itself out of view when the list is taller than the thread. */
    foot.addEventListener('toggle', () => {
      if (!foot.open) return;
      const t = thread.getBoundingClientRect(), f = foot.getBoundingClientRect();
      const over = f.bottom - t.bottom;
      if (over > 0) thread.scrollTop += Math.min(over, Math.max(0, f.top - t.top));
    });
    thread.appendChild(foot);
  };

  /* PROOF that the switch is honoured (desk_021): under an answer, the model the PROVIDER says produced it
     and where the choice came from. Only the owner's unlocked desk ever draws it — the server tells nobody
     else, and a reply that carries a model to a visitor anyway renders nothing. Asking the model which model
     it is proves nothing; this is the server saying it. `fallback` is claimed only when the server NAMED a
     source and it was not the stored setting: an older server that sends none must not be made to look wrong. */
  const TIER_SOURCES = { row: 'the stored setting', override: 'the ASK_MODEL secret', default: 'the built-in default' };
  const appendModelProof = res => {
    if (!authed || !res || typeof res.model !== 'string' || !res.model) return;
    const named = typeof res.tierSource === 'string' && res.tierSource;
    const fallback = !!named && named !== 'row';
    const line = el('p', 'ask-model', 'Answered by ' + askModelLabel(res.model) + (fallback ? ' · fallback — the stored model was not used' : ''));
    line.title = 'Reported by the model provider: ' + res.model + (named ? '. Chosen by ' + (TIER_SOURCES[named] || named) + '.' : '.');
    thread.appendChild(line);
  };
  /* WHEN an answer came in (owner 2026-10-15), under every answer — a live one, a replayed one and a visitor's alike
     (the model line is the owner's alone; the time is not private). Pacific, date always drawn (`askWhen`); the exact
     instant with its year is the tooltip. A live answer is stamped when its reply LANDS in this tab; a replayed one
     carries the row's own `created_at` (the moment it was stored, within a second of the same). A missing or junk time
     draws no line. */
  const appendWhen = iso => {
    const w = askWhen(iso);
    if (!w) return;
    const line = el('p', 'ask-when', w.t);
    line.title = 'Answer received ' + w.full;
    thread.appendChild(line);
  };
  /* On a failed question the owner is told which model was asked for, so a provider refusing one model is
     diagnosable from the screen (the server sends it to the owner only). */
  const askedModelTag = res => (authed && res && typeof res.model === 'string' && res.model) ? ' (model: ' + askModelLabel(res.model) + ')' : '';

  /* replay the stored conversation on load (FR-MEM5). Hold input until the
     replay settles: a question submitted mid-hydration would append above the
     replayed history and land the transcript out of chronological order. */
  /* An open visitor has no saved conversation to replay (a PIN RPC), so nothing is held back. */
  if (authed) {
    input.disabled = true; btn.disabled = true;
    deskChatHistory(pinNow()).then(rows => {
      /* A failed read is not an empty history — an empty thread would tell the
         owner there is nothing saved when it may all still be there. */
      if (rows === null) {
        err.textContent = 'Could not load your saved conversation — earlier questions may exist but are not shown.';
        err.hidden = false;
      }
      (rows || []).forEach(r => {
        /* Replay the scheduled marker the live path already draws (desk_019).
           The styling and the intent predate this — what was missing is that
           REPLAYED rows had no way to know, so every brief the desk asked itself
           came back looking like a question the owner had typed and forgotten.
           Rows written before desk_019 have no origin and render unmarked, which
           is honest: nothing recorded where they came from. */
        const sched = r.origin === 'scheduled';
        const qEl = el('p', 'ask-q' + (sched ? ' ask-q--sched' : ''), r.question);
        if (sched) qEl.title = 'Asked automatically on a schedule';
        thread.appendChild(qEl);
        thread.appendChild(el('p', 'ask-a', r.answer));
        appendWhen(r.created_at);
        /* desk_022: the history now carries `model` for the owner's PIN, and only when it is a real provider id (the
           morning Routine's rows are null). The same line as a live answer, in the same place; no `tierSource` is
           stored, so a replayed line can never claim a fallback. */
        appendModelProof(r);
        appendSources(r.sources);
      });
      clearBtn.hidden = !(rows && rows.length);
      thread.scrollTop = thread.scrollHeight;
    }).catch(() => {}).finally(() => {
      input.disabled = false; btn.disabled = false;
    });
  }

  clearBtn.addEventListener('click', async () => {
    if (!confirm('Clear the entire saved conversation? This permanently deletes all stored history.')) return;
    clearBtn.disabled = true;
    const out = await deskChatClear(pinNow()).catch(() => ({ ok: false }));
    clearBtn.disabled = false;
    if (out && out.ok) {
      err.hidden = true;
      while (thread.firstChild) thread.removeChild(thread.firstChild); clearBtn.hidden = true;
    } else {
      /* Say so: nothing was deleted, and a silent no-op reads as a dead button. */
      err.textContent = 'Could not clear the saved conversation — nothing was deleted. Try again.';
      err.hidden = false;
    }
  });

  /* ONE send path for a typed question and a scheduled one. They differ only in
     where the text came from and whether the question line is marked, so
     sharing this keeps a scheduled answer identical to a typed one in the
     thread, in desk_chat_memory, and in how failures surface. */
  async function runAsk(q, { scheduled = false } = {}) {
    if (!q || askBusy) return;
    askBusy = true;
    err.hidden = true;
    /* The composer STAYS ENABLED while a question is in flight (owner request
       2026-08-01). Disabling it was the old way of saying "busy", but it also
       took away the one thing someone reaching for Stop wants next: typing the
       question they meant. askBusy still guards against a second send. */
    btn.disabled = true; btn.textContent = 'Asking…';
    askAbort = new AbortController();
    stopBtn.hidden = false;
    const qEl = el('p', 'ask-q' + (scheduled ? ' ask-q--sched' : ''), q);
    /* Marked so the owner can tell at a glance what they asked from what the
       desk asked on their behalf — otherwise a scheduled answer reads as a
       question they forgot writing. */
    if (scheduled) qEl.title = 'Asked automatically on a schedule';
    thread.appendChild(qEl);
    thread.scrollTop = thread.scrollHeight;
    /* Read once, here, so a mid-flight toggle can't change what THIS question
       was sent with — the arm the owner set when they pressed Ask is the arm
       that applies to the answer they get back. */
    const verifyThis = askVerify;
    const res = await deskAsk(pinNow(), q, buildAskContext(), askAbort.signal, verifyThis)
      .catch(e => (e && e.name === 'AbortError')
        ? { ok: false, stopped: true }
        : { ok: false, error: 'Could not reach the ask service — try again in a moment.' });
    const arrivedAt = new Date().toISOString();   // when the reply landed, read before anything is drawn
    btn.disabled = false; btn.textContent = 'Ask'; input.disabled = false;
    stopBtn.hidden = true;
    askAbort = null;
    askBusy = false;
    if (res && res.ok) {
      thread.appendChild(el('p', 'ask-a', res.answer));
      appendWhen(arrivedAt);
      appendModelProof(res);
      appendSources(res.sources);
      clearBtn.hidden = false;
      /* Disarm on a delivered answer — see the note where the button is built. */
      if (verifyThis) setVerify(false);
      if (!scheduled) input.value = '';
    } else if (res && res.stopped) {
      /* Not an error line — the owner did this on purpose, and a red error for
         a deliberate act reads as a fault. It is also NOT silent: the run keeps
         going on the server, so the answer lands in desk_chat_memory and WILL
         replay on the next reload. Saying so here is the only thing that stops
         that looking like a bug later. */
      const note = el('p', 'ask-a ask-a--stopped', authed
        ? 'Stopped. The desk finishes this one anyway — its answer will appear in the history on your next reload.'
        : 'Stopped. The desk finishes this one anyway — it still counts toward today’s open questions, and the answer is not saved.');
      note.title = 'Stopping ends the wait in this tab; it cannot call back a question already sent.';
      thread.appendChild(note);
      clearBtn.hidden = false;
    } else {
      err.textContent = ((res && res.error) || 'Something went wrong — try again.') + askedModelTag(res);
      err.hidden = false;
    }
    thread.scrollTop = thread.scrollHeight;
    return res;
  }
  askRun = runAsk;

  form.addEventListener('submit', async e => {
    e.preventDefault();
    const q = input.value.trim();
    if (!q) return;
    await runAsk(q);
    input.focus();
  });
}

/* Ask-the-desk system prompt (desk_009) — an on-demand modal (owner request
   2026-07-23) opened via the ⚙ trigger at the far right of the Ask button
   (see renderAsk()). Editable immediately on open; Save & exit saves via
   desk_set_system_prompt and closes, ✕/backdrop close without saving.
   desk-ask reads this table live on every question, so a saved edit takes
   effect on the very next question — no code change or redeploy needed. */
const SYS_PROMPT_MAX = 20000;   // matches desk_set_system_prompt's left(new_content, 20000) cap
function updateSysPromptCounter() {
  const textEl = document.getElementById('sysPromptText');
  const counter = document.getElementById('sysPromptCounter');
  const left = SYS_PROMPT_MAX - textEl.value.length;
  counter.textContent = left.toLocaleString() + ' characters left';
  counter.classList.toggle('sys-prompt-counter--low', left < 1000);
}
function closeSysPromptModal() {
  closeModal(document.getElementById('sysPromptBackdrop'));
}
let sysPromptGen = 0;   /* a slow read from an earlier open must not land on a later one */
async function openSysPromptModal(pin, opener) {
  const backdrop = document.getElementById('sysPromptBackdrop');
  const textEl = document.getElementById('sysPromptText');
  const stamp = document.getElementById('sysPromptStamp');
  const err = document.getElementById('sysPromptErr');
  const submitBtn = document.getElementById('sysPromptSubmit');
  const gen = ++sysPromptGen;
  err.hidden = true;
  openModal(backdrop, { restoreFocusTo: opener, onDismiss: closeSysPromptModal });
  /* Save stays OFF until a read has actually succeeded. This is a replace of the
     one live row, and the text in the box is only the owner's prompt if the read
     landed: mid-load it is the word "Loading…", and after a failed read it is
     whatever they type into an empty box — either way Save would overwrite the
     real prompt (which exists nowhere else) with the wrong text. */
  submitBtn.disabled = true;
  textEl.value = 'Loading…'; textEl.disabled = true;
  const out = await deskGetSystemPrompt(pin);
  if (gen !== sysPromptGen) return;
  if (!out.ok) {
    textEl.value = '';
    stamp.textContent = '—';
    err.textContent = 'Could not load the system prompt, so Save is off. Close this and reopen it to try again.'; err.hidden = false;
    updateSysPromptCounter();
    return;
  }
  textEl.disabled = false;
  submitBtn.disabled = false;
  textEl.value = out.content;
  stamp.textContent = out.updatedAt ? 'Saved ' + fmtClock(out.updatedAt) : '—';
  updateSysPromptCounter();
  textEl.focus();
}
function wireSysPromptModal() {
  const textEl = document.getElementById('sysPromptText');
  const stamp = document.getElementById('sysPromptStamp');
  const err = document.getElementById('sysPromptErr');
  const submitBtn = document.getElementById('sysPromptSubmit');

  textEl.addEventListener('input', updateSysPromptCounter);
  document.getElementById('sysPromptCloseBtn').addEventListener('click', () => closeSysPromptModal());

  submitBtn.addEventListener('click', async () => {
    const content = textEl.value.trim();
    if (!content) { err.textContent = 'System prompt can’t be empty.'; err.hidden = false; return; }
    if (!confirm('This changes how Ask-the-desk behaves for every future question. Save?')) return;
    const pin = sessionStorage.getItem('desk_pin');
    submitBtn.disabled = true;
    const out = await deskSetSystemPrompt(pin, content);
    submitBtn.disabled = false;
    if (!out.ok) { err.textContent = 'Could not save — try again.'; err.hidden = false; return; }
    if (out.updatedAt) stamp.textContent = 'Saved ' + fmtClock(out.updatedAt);
    closeSysPromptModal();
  });
}

/* ── locked state (live mode, pre-auth) ────────────────────────────────── */
/* The desk is unlocked but the accounts payload did not arrive (Codex review,
   PR #201). Deliberately NOT the lock gate: the PIN is valid, so asking for it
   again is both wrong and useless. Retry re-runs the fetch with the PIN already
   held for this session. No balances are drawn, because there are none to draw. */
function renderAccountsUnavailable() {
  const grid = document.getElementById('accountGrid');
  if (!grid) return;
  while (grid.firstChild) grid.removeChild(grid.firstChild);
  const panel = el('section', 'panel panel-lock');
  const head = el('div', 'panel-header');
  head.appendChild(el('h3', 'panel-title', 'Accounts'));
  head.appendChild(el('span', 'lamp ml-auto lamp--stale', 'Unavailable'));
  panel.appendChild(head);
  const body = el('div', 'panel-body');
  body.appendChild(el('p', 'lock-explain',
    'Your PIN worked — the desk just could not load your accounts. Everything else on the page is unaffected.'));
  const btn = el('button', 'legacy-btn', 'Retry');
  btn.type = 'button';
  btn.addEventListener('click', async () => {
    const pin = sessionStorage.getItem('desk_pin');
    if (!pin) return;
    btn.disabled = true; btn.textContent = 'Loading…';
    await loadPrivate(pin);
    /* On success loadPrivate has replaced this panel; on failure it re-rendered
       a fresh one, so this node is gone either way — nothing to restore. */
  });
  body.appendChild(btn);
  panel.appendChild(body);
  grid.appendChild(panel);
}

/* `why` (optional): shown in place of the generic explainer when the panel is
   locked for a reason other than the desk simply being locked. */
function renderLockedPanels(why) {
  const grid = document.getElementById('accountGrid');
  while (grid.firstChild) grid.removeChild(grid.firstChild);
  /* The rail's POSITIONS column lists held names, so it follows the lock: this is the one place every road to a locked desk passes (boot with no PIN, Lock). */
  wbPosLocked = true;
  wbPurgePositionLoads();   /* repaints the rail itself (renderCharts, or wbRepaintRail when nothing on screen changed) */
  wbRepaintRail();
  simRepaint();   /* the simulated trades are private: a locked desk shows none */
  const lockPanel = el('section', 'panel panel-lock');
  const head = el('div', 'panel-header');
  head.appendChild(el('h3', 'panel-title', 'Accounts'));
  head.appendChild(el('span', 'lamp ml-auto lamp--locked', 'Locked'));
  lockPanel.appendChild(head);
  const body = el('div', 'panel-body');
  body.appendChild(el('p', 'lock-explain', why ||
    'Account balances and charts are private — enter the desk PIN or passphrase to unlock. It then stays unlocked in this tab until you press Lock or close the tab.'));
  const form = document.createElement('form');
  form.className = 'lock-form'; form.setAttribute('autocomplete', 'off');
  const input = document.createElement('input');
  /* a passphrase (desk_027) is letters and spaces too: no numeric keypad */
  input.type = 'password'; input.className = 'legacy-input';
  input.placeholder = 'PIN or passphrase'; input.setAttribute('aria-label', 'Desk PIN or passphrase');
  const btn = el('button', 'legacy-btn', 'Unlock');
  btn.type = 'submit';
  const err = el('p', 'lock-error', ''); err.hidden = true;
  form.appendChild(input); form.appendChild(btn);
  body.appendChild(form); body.appendChild(err);
  lockPanel.appendChild(body);
  grid.appendChild(lockPanel);
  form.addEventListener('submit', async e => {
    e.preventDefault();
    err.hidden = true;
    btn.disabled = true; btn.textContent = 'Checking…';
    const res = await deskLogin(input.value).catch(() => ({ ok: false, error: 'Could not reach the data service — try again in a moment.' }));
    btn.disabled = false; btn.textContent = 'Unlock';
    if (res && res.ok) {
      deskPinKeep(input.value);   /* this tab only (owner 2026-11-11: never localStorage), with the unlock time (2026-11-15) */
      DESK.authed = true;
      await loadPrivate(input.value);
      renderMasthead();
      /* the watchlist's ✎ is gated on DESK.authed, and the panel already
         rendered while locked — re-render so unlocking reveals it without a
         reload (Codex review, PR #188) */
      renderWatchlist();
    } else {
      err.textContent = (res && res.error) || 'PIN not recognized — try again.';
      err.hidden = false;
    }
  });

  /* Ask-the-desk is OPEN while the accounts are locked (owner ruling 2026-10-04) — renderAsk
     draws the visitor's composer; the system-prompt modal only ever opens from an authed
     trigger, so just make sure it's not stuck open */
  renderAsk();
  closeSysPromptModal();
}

/* ── S&P 500 heatmap (squarified treemap) ──────────────────────────────────
   Size = market cap, color = day % on a diverging ramp with a NEUTRAL slate
   midpoint (dataviz rule); gain/loss hues are P&L semantics here, not
   decoration. The panel is a deliberate dark inset (finviz-parity, owner
   request 2026-07-11): saturated poles on slate, white ink ≥3:1 across the
   whole ramp. CVD/contrast relief: printed labels + movers table. */
const HEAT = {
  /* finviz's published 7-stop map scale (legend: −3…+3), interpolated
     piecewise so small moves already carry color — a straight slate→pole
     lerp leaves sub-1% movers gray, which is why the panel read muted
     next to finviz (owner screenshot comparison, 2026-07-12). */
  stops: [
    [-3, [246, 53, 56]],   /* #F63538 */
    [-2, [191, 64, 69]],   /* #BF4045 */
    [-1, [139, 68, 78]],   /* #8B444E */
    [0, [65, 69, 84]],     /* #414554 slate — 0% */
    [1, [53, 118, 78]],    /* #35764E */
    [2, [47, 158, 79]],    /* #2F9E4F */
    [3, [48, 204, 90]],    /* #30CC5A */
  ],
  cap: 3,                    /* the stop DOMAIN (±3) — legend/tiles scale to activeCap below */
  canvas: '#262931',         /* mosaic backdrop */
  label: '#CBD2DE',          /* sector/band captions on the dark canvas */
  band: '#31353F',           /* sub-industry band fill */
  focus: '#FDE047',          /* hover outline for the industry group */
  ink: '#FFFFFF',            /* tile label ink — consistently white (owner, 2026-07-12) */
  halo: '#23262D',           /* solid stroke behind every glyph; white-vs-halo is the AA pair */
};

/* Color scale cap is PER-UNIVERSE (owner ruling 2026-07-14): large caps use
   the finviz-standard ±3%; small caps (Russell 2000) move far harder — a ±3%
   cap saturates ~26% of tiles, so they use ±5% (median mover still tinted,
   only the ~11% tail clips). The 7 stops always span [−activeCap, +activeCap];
   a pct is normalized into the stops' ±3 domain before interpolation. */
let activeCap = HEAT.cap;
function heatRGB(pct) {
  const s = HEAT.stops;
  const norm = pct * HEAT.cap / activeCap;        /* map ±activeCap → the ±3 stop domain */
  const p = Math.max(s[0][0], Math.min(s[s.length - 1][0], norm));
  let i = 0;
  while (i < s.length - 2 && p > s[i + 1][0]) i++;
  const [p0, c0] = s[i], [p1, c1] = s[i + 1];
  const t = (p - p0) / (p1 - p0);
  return c0.map((c, k) => Math.round(c + (c1[k] - c) * t));
}
const heatColor = pct => 'rgb(' + heatRGB(pct).join(',') + ')';
const HEAT_CAP_FOR = key => (key === 'r2k' ? 5 : HEAT.cap);
/* Tile labels are consistently WHITE (owner directive 2026-07-12 — the earlier
   per-tile black flip on bright poles read inconsistent next to finviz). AA is
   carried by a solid dark halo painted under every glyph (paint-order:stroke),
   exactly finviz's trick: the glyph's contrast pair is ink-vs-halo (15.9:1),
   independent of tile color. check-contrast.js asserts that pair. */
const heatText = (attrs, fs) => svgEl('text', {
  ...attrs, fill: HEAT.ink, stroke: HEAT.halo, 'paint-order': 'stroke',
  /* halo stays a shadow, not an outline: ~1px at small sizes, capped so
     display-size tickers don't read as cartoon-stroked */
  'stroke-width': Math.min(1.8, Math.max(0.8, fs / 12)).toFixed(2), 'stroke-linejoin': 'round',
  /* `heat-label` is a TEST MARKER and is load-bearing (Codex P2, PR #283).
     S46 asserts these labels carry a painted halo, and it used to identify them
     by "has a stroke" — the property under test, so deleting the halo emptied the
     set and passed. A marker stamped by the renderer cannot be derived from the
     thing being checked: every element carrying it MUST have the halo, whatever
     its colours become. Do not delete it for having no styling — it is the
     selector, not a hook for CSS.
     AFTER the spread, and MERGED with any caller class, both deliberately: placed
     BEFORE `...attrs` a caller passing its own `class` silently removed that whole
     cohort from the scenario's membership while the rest still cleared its floor —
     a presentation class quietly narrowing what gets tested. Nothing passes `class`
     today; this is what keeps that true. */
  class: ['heat-label', attrs.class].filter(Boolean).join(' '),
});
const fmtCap = v => !Number.isFinite(v) ? '—' : v >= 1e12 ? '$' + (v / 1e12).toFixed(1) + 'T' : v >= 1e9 ? '$' + Math.round(v / 1e9) + 'B' : '$' + Math.round(v / 1e6) + 'M';
const fmtPrice = v => Number.isFinite(v) ? v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '';

/* Squarified treemap (Bruls et al.): items [{value}] DESC → rects. */
function squarify(items, x, y, w, h) {
  const total = items.reduce((s, it) => s + it.value, 0) || 1;
  const scale = (w * h) / total;
  const out = [];
  let row = [], rowSum = 0, i = 0;
  const worst = (sum, min, max, side) => {
    const s2 = sum * sum, side2 = side * side;
    return Math.max((side2 * max) / s2, s2 / (side2 * min));
  };
  const layoutRow = () => {
    const horiz = w < h;                       /* lay along the shorter side */
    const side = horiz ? w : h;
    const thick = (rowSum * scale) / side;
    let off = 0;
    for (const it of row) {
      const len = (it.value * scale) / thick;
      out.push(horiz
        ? { ...it, x: x + off, y, w: len, h: thick }
        : { ...it, x, y: y + off, w: thick, h: len });
      off += len;
    }
    if (horiz) { y += thick; h -= thick; } else { x += thick; w -= thick; }
  };
  while (i < items.length) {
    const it = { ...items[i], value: items[i].value * 1 };
    const side = Math.min(w, h);
    const areas = row.map(r => r.value * scale);
    const cur = row.length
      ? worst(rowSum * scale, Math.min(...areas), Math.max(...areas), side) : Infinity;
    const nextSum = rowSum + it.value;
    const nextAreas = [...areas, it.value * scale];
    const nxt = worst(nextSum * scale, Math.min(...nextAreas), Math.max(...nextAreas), side);
    if (row.length && nxt > cur) { layoutRow(); row = []; rowSum = 0; }
    else { row.push(it); rowSum = nextSum; i++; }
  }
  if (row.length) layoutRow();
  return out;
}

let heatState = null;   /* last-rendered data, so a resize can re-render */

/* Canvas height that lets a panel sit within the viewport with a half-inch gap
   all around (owner request 2026-07-18: "shorten the chart to fit my screen
   minus 1/2 inch all around, resize the heatmap to the same measurements").
   We MEASURE the panel's non-canvas chrome (everything above + below the SVG:
   header, toolbar, per-pane bars, caption, padding) rather than guess it, then
   size the canvas to fill the rest of `viewport − 1in`. Because each panel's
   total = canvas + its own chrome = (vh − 1in − chrome) + chrome = vh − 1in,
   the stochastic-charts panel and the heatmap panel end up the exact same outer
   height — and both full-width with the same 0.5in inset, so identical boxes.
   The chrome offsets are independent of the SVG's current height, so measuring
   the live (even placeholder-sized) SVG is safe. Both renderers re-run on
   resize, so this re-fits live; clamped for tiny laptops / tall monitors. */
const DESK_VMARGIN = 96;   /* 0.5in top + 0.5in bottom */
/* Owner 2026-07-19: run the panels TALLER than the viewport-fit base — the
   stochastic chart by 2in, the heatmap by 1in (96px = 1in). They no longer
   match; both now extend past one screen and scroll. */
const DESK_CHART_BOOST = 96;    /* +1in on the stochastic chart (owner request 2026-07-24, was +2in) */
const DESK_HEAT_BOOST = 96;     /* +1in on the heatmap */
const DESK_HEAT_LENGTHEN = 1.1; /* +10% heatmap length (owner request 2026-07-21) */
function deskChartHeight(svg) {
  const vh = window.innerHeight || 800;
  let chrome = 320;   /* fallback if the panel isn't laid out yet */
  const panel = svg && svg.closest('.area-charts, .heat-panel');
  if (panel) {
    const pr = panel.getBoundingClientRect(), sr = svg.getBoundingClientRect();
    const above = sr.top - pr.top;        /* header + toolbar + pane bars */
    const below = pr.bottom - sr.bottom;  /* caption + panel padding */
    if (above >= 0 && below >= 0) chrome = above + below;
  }
  /* Clamp the OUTER panel height — a viewport-only target both panels share — so
     the two boxes stay identical even at the clamp bounds (a per-canvas clamp
     would leave panels with different chrome at different outer heights). Each
     panel then subtracts its own chrome; the canvas floor only guards a
     pathologically short window. */
  const outer = Math.max(560, Math.min(vh - DESK_VMARGIN, 1000));
  return Math.max(260, outer - chrome);
}

function renderHeatmap(hm, lamp) {
  heatState = { hm, lamp };
  activeCap = (hm && hm.scaleCap) || HEAT.cap;   /* per-universe color scale */
  const svg = document.getElementById('heatmapSvg');
  while (svg.firstChild) svg.removeChild(svg.firstChild);
  const lampEl = document.getElementById('heatLamp');
  lampEl.className = 'lamp ' + lamp.cls; lampEl.textContent = lamp.text;
  /* Heatmap tiles ARE price data, so they get the same price-bound treatment as
     the Markets panel: a live delay figure while the session is open, "at close"
     once it shuts (owner ruling 2026-07-28) — otherwise the two panels would
     disagree about the same closing prices. */
  applyLampStamp(
    document.getElementById('heatStamp'),
    hm ? liveLampFor(hm.generatedAt, hm.asOf, true) : null,
  );
  if (!hm || !hm.sectors || !hm.sectors.length) {
    document.getElementById('heatSource').textContent = 'No heatmap in the latest snapshot — it fills in after the next refresh.';
    return;
  }
  /* Render at the container's true pixel size (the panel now spans the full
     width): 1 viewBox unit = 1 rendered px, so label px thresholds are honest
     and text isn't stretched by aspect mismatch. */
  /* Populate the legend BEFORE measuring the chrome — it sits below the canvas,
     and an empty legend row would under-measure the panel on the first render,
     leaving the heatmap a touch too tall to match the chart (Codex #131). */
  renderHeatLegend();
  const W = Math.max(320, Math.round(svg.parentElement.clientWidth || 1200));
  const H = Math.round((deskChartHeight(svg) + DESK_HEAT_BOOST) * DESK_HEAT_LENGTHEN);   /* viewport-fit + 1in, +10% length (owner 2026-07-21) */
  svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
  svg.style.height = H + 'px';
  const HEAD = 16, BAND = 11;
  const tip = document.getElementById('heatTip');
  svg.appendChild(svgEl('rect', { x: 0, y: 0, width: W, height: H, fill: HEAT.canvas }));

  /* shared tile bevel: a corner-weighted vignette (clear center → shaded
     rim; r=70.7% puts the full shade exactly at the corners). Text-safe on
     every tile because glyph contrast is carried by the label halo, not the
     tile fill (see heatText). */
  const defs = svgEl('defs', {});
  const gloss = svgEl('radialGradient', { id: 'heatGloss', r: '70.7%' });
  for (const [off, op] of [[0, 0], [0.72, 0], [1, 0.16]]) {
    gloss.appendChild(svgEl('stop', { offset: off, 'stop-color': '#000000', 'stop-opacity': op }));
  }
  defs.appendChild(gloss);
  svg.appendChild(defs);

  /* hover chrome (appended last so it paints above the tiles): a yellow
     outline around the hovered stock's whole industry group + a white
     outline on the tile itself — the finviz interaction. */
  const sectorGeo = new Map();   /* sector name → full rect, for the sector-wide focus frame */
  const sectorHead = new Map();  /* sector name → {rect, text} header strip, lit on hover */
  let litHead = null;
  const focusGroup = svgEl('rect', { fill: 'none', stroke: HEAT.focus, 'stroke-width': 2, rx: 2, visibility: 'hidden', 'pointer-events': 'none' });
  const focusTile = svgEl('rect', { fill: 'none', stroke: '#FFFFFF', 'stroke-width': 1.5, rx: 2, visibility: 'hidden', 'pointer-events': 'none' });
  const unlightHead = () => {
    if (!litHead) return;
    litHead.rect.setAttribute('fill', '#1E2129');
    litHead.text.setAttribute('fill', '#D9DEE8');
    litHead = null;
  };

  /* finviz-style hover card: SECTOR header, the hovered stock in bold with
     last price + full name, then EVERY stock in the sector by cap. */
  const showPeers = (t, sector, px, py) => {
    /* new sector under the pointer ⇒ scroll the peer list back to the top
       (moving between tiles of the SAME sector keeps the reading position) */
    const sectorChanged = tip._sectorShown !== sector.name;
    tip._sectorShown = sector.name;
    unlightHead();
    const head = sectorHead.get(sector.name);   /* light the whole sector's header strip */
    if (head) {
      head.rect.setAttribute('fill', HEAT.focus);
      head.text.setAttribute('fill', '#111111');
      litHead = head;
    }
    const g = sectorGeo.get(sector.name);        /* frame the WHOLE sector */
    if (g) {
      focusGroup.setAttribute('x', g.x + 1); focusGroup.setAttribute('y', g.y + 1);
      focusGroup.setAttribute('width', Math.max(g.w - 2, 1)); focusGroup.setAttribute('height', Math.max(g.h - 2, 1));
      focusGroup.setAttribute('visibility', 'visible');
    }
    focusTile.setAttribute('x', t.x + 1); focusTile.setAttribute('y', t.y + 1);
    focusTile.setAttribute('width', Math.max(t.w - 2, 1)); focusTile.setAttribute('height', Math.max(t.h - 2, 1));
    focusTile.setAttribute('visibility', 'visible');

    while (tip.firstChild) tip.removeChild(tip.firstChild);
    tip.appendChild(el('div', 'tip-head', sector.name.toUpperCase()));
    const dir = p => p > 0 ? 'up' : p < 0 ? 'down' : '';
    const cur = el('div', 'tip-main');
    cur.appendChild(el('span', 'tip-sym', t.sym));
    if (Number.isFinite(t.last)) cur.appendChild(el('span', 'tip-price ' + dir(t.pct), fmtPrice(t.last)));
    cur.appendChild(el('span', dir(t.pct), fmtPct(t.pct)));
    tip.appendChild(cur);
    /* Post-market print (owner request 2026-07-30). It goes in the TOOLTIP, not
       on the tile: ~2000 tiles means a tile is a few pixels tall at the tail and
       a second number simply will not fit. The TINT also stays keyed to the
       regular day-% — re-tinting only the names that happen to have an
       after-hours trade would make the map compare two different measurements
       side by side, which is the whole failure mode this desk keeps fixing.
       Re-tinting the WHOLE map by extended % is a separate control, not built. */
    if (t.extPct != null) {
      const x = el('div', 'tip-ext');
      x.appendChild(el('span', 'tip-ext-tag', 'After hours'));
      if (Number.isFinite(t.extLast)) x.appendChild(el('span', 'tip-price ' + dir(t.extPct), fmtPrice(t.extLast)));
      x.appendChild(el('span', dir(t.extPct), fmtPct(t.extPct)));
      tip.appendChild(x);
    }
    tip.appendChild(el('div', 'tip-name', (t.name && t.name !== t.sym ? t.name + ' · ' : '') + fmtCap(t.cap)));
    /* EVERY member of the hovered SECTOR (owner ruling 2026-07-14, extended
       to the whole sector) — the tip scrolls when the list outgrows its max
       height */
    const peers = sector.tiles.slice().sort((a, b) => b.cap - a.cap);
    for (const p of peers) {
      const row = el('div', 'tip-row' + (p.sym === t.sym ? ' tip-cur' : ''));
      row.appendChild(el('span', '', p.sym));
      row.appendChild(el('span', 'tip-price', Number.isFinite(p.last) ? fmtPrice(p.last) : ''));
      row.appendChild(el('span', dir(p.pct), fmtPct(p.pct)));
      tip.appendChild(row);
    }
    tip.style.display = 'block';
    if (sectorChanged) tip.scrollTop = 0;
    const wrap = svg.parentElement.getBoundingClientRect();
    const sx = wrap.width / W, sy = wrap.height / H;
    /* The card lists the WHOLE sector and frames the whole sector group, so it
       must sit OUTSIDE that sector's box — otherwise it buries the very tiles
       the reader is trying to pick (right-edge sectors like Energy). Anchor to
       the sector's right edge; flip to the left of its left edge when the card
       would overrun the container. Measured width beats the old fixed clamp,
       which pinned the card back over right-hand sectors. */
    const gap = 8;
    const tipW = tip.offsetWidth;
    const secRight = (g ? g.x + g.w : t.x + t.w) * sx;
    const secLeft = (g ? g.x : t.x) * sx;
    let left = secRight + gap;
    if (left + tipW > wrap.width) {
      const flipped = secLeft - gap - tipW;
      left = flipped >= 0 ? flipped : Math.max(0, wrap.width - tipW);
    }
    tip.style.left = left + 'px';
    tip.style.top = Math.min(Math.max(py * sy - 8, 0), wrap.height - 40) + 'px';
  };
  const hideHover = () => {
    tip.style.display = 'none';
    tip.scrollTop = 0;
    tip._sectorShown = null;
    unlightHead();
    focusGroup.setAttribute('visibility', 'hidden');
    focusTile.setAttribute('visibility', 'hidden');
  };
  /* leaving a tile schedules the hide instead of firing it, so the pointer
     can travel INTO the tip and wheel-scroll the full peer list. State
     lives ON the tip element: the listeners are wired once, but hideHover
     is a fresh closure every render. */
  tip._hide = hideHover;
  const scheduleHide = () => { clearTimeout(tip._hideTimer); tip._hideTimer = setTimeout(hideHover, 140); };
  if (!tip.dataset.wired) {
    tip.dataset.wired = '1';
    tip.addEventListener('pointerenter', () => clearTimeout(tip._hideTimer));
    tip.addEventListener('pointerleave', () => { if (tip._hide) tip._hide(); });
  }

  const drawTiles = (tiles, x, y, w, h, sector) => {
    for (const t of squarify(tiles.map(t => ({ ...t, value: t.cap })), x, y, w, h)) {
      if (t.w < 3 || t.h < 3) continue;
      const geo = { x: t.x + 1, y: t.y + 1, width: Math.max(t.w - 2, 1), height: Math.max(t.h - 2, 1), rx: 2 };
      const rect = svgEl('rect', { ...geo, fill: heatColor(t.pct) });
      svg.appendChild(rect);
      svg.appendChild(svgEl('rect', { ...geo, fill: 'url(#heatGloss)', 'pointer-events': 'none' }));

      /* finviz label scaling: the ticker grows to fill its tile (mega-caps read
         from across the room), tiny tiles still print at 6px. Bold sans glyphs
         run ~0.60em wide. The halo carries glyph contrast on any fill, so the
         bevel overlay is text-safe and every threshold can run tight. */
      const fs = Math.min(t.h * 0.46, (t.w - 6) / (t.sym.length * 0.64), 38);
      if (fs >= 6) {
        const pfs = Math.max(6, Math.round(fs * 0.42));
        const withPct = fs >= 8 && t.h >= fs + pfs + 7 && t.w >= 30;
        const cy = t.y + t.h / 2;
        const symY = withPct ? cy - 1 : cy + fs * 0.36;
        const sym = heatText({ x: t.x + t.w / 2, y: symY, 'text-anchor': 'middle', 'font-size': fs.toFixed(1), 'font-weight': '700', 'font-family': 'var(--font-sans)' }, fs);
        sym.textContent = t.sym;
        svg.appendChild(sym);
        if (withPct) {
          const pctEl = heatText({ x: t.x + t.w / 2, y: cy + pfs + 2, 'text-anchor': 'middle', 'font-size': pfs, 'font-family': 'var(--font-mono)' }, pfs);
          pctEl.textContent = fmtPct(t.pct);
          svg.appendChild(pctEl);
        }
      }
      rect.addEventListener('pointerenter', () => { clearTimeout(tip._hideTimer); showPeers(t, sector, t.x + t.w, t.y); });
      rect.addEventListener('pointerleave', scheduleHide);
    }
  };

  const sectorRects = squarify(hm.sectors.map(s => ({ ...s, value: s.cap })), 0, 0, W, H);
  for (const s of sectorRects) {
    if (s.w < 4 || s.h < HEAD + 6) continue;
    sectorGeo.set(s.name, { x: s.x, y: s.y, w: s.w, h: s.h });
    if (s.w > 64 && s.h > 40) {
      /* solid header strip (finviz) instead of a floating caption */
      const headRect = svgEl('rect', { x: s.x + 1, y: s.y + 1, width: Math.max(s.w - 2, 1), height: HEAD - 2, fill: '#1E2129' });
      svg.appendChild(headRect);
      const label = svgEl('text', { x: s.x + 5, y: s.y + 12, fill: '#D9DEE8', 'font-size': '10', 'font-weight': '600', 'font-family': 'var(--font-sans)', 'letter-spacing': '.05em' });
      label.textContent = s.name.toUpperCase().slice(0, Math.floor(s.w / 7));
      svg.appendChild(label);
      sectorHead.set(s.name, { rect: headRect, text: label });
    }
    const body = { x: s.x, y: s.y + HEAD, w: s.w, h: s.h - HEAD };

    /* finviz-style sub-industry nesting when the sector has room + data */
    const byInd = new Map();
    for (const t of s.tiles) {
      const k = t.ind || '';
      if (!byInd.has(k)) byInd.set(k, []);
      byInd.get(k).push(t);
    }
    const groups = [...byInd.entries()].map(([ind, tiles]) => ({
      ind, tiles, cap: tiles.reduce((c, t) => c + t.cap, 0),
    }));
    if (groups.length > 1 && groups.every(g => g.ind) && body.h > 76 && body.w > 100) {
      for (const g of squarify(groups.map(g => ({ ...g, value: g.cap })), body.x, body.y, body.w, body.h)) {
        const hasBand = g.w > 58 && g.h > 40;
        if (hasBand) {
          const bandRect = svgEl('rect', { x: g.x + 1, y: g.y + 1, width: Math.max(g.w - 2, 1), height: BAND, fill: HEAT.band });
          svg.appendChild(bandRect);
          const bl = svgEl('text', { x: g.x + 4, y: g.y + 9, fill: HEAT.label, 'font-size': '7', 'font-weight': '600', 'font-family': 'var(--font-sans)', 'letter-spacing': '.04em' });
          bl.textContent = g.ind.toUpperCase().slice(0, Math.floor(g.w / 5));
          svg.appendChild(bl);
        }
        drawTiles(g.tiles, g.x, g.y + (hasBand ? BAND + 1 : 0), g.w, g.h - (hasBand ? BAND + 1 : 0), s);
      }
    } else {
      drawTiles(s.tiles, body.x, body.y, body.w, body.h, s);
    }
  }
  svg.appendChild(focusGroup);
  svg.appendChild(focusTile);
  renderHeatTable(hm);   /* legend was rendered up-front, before the measure */
}

function renderHeatLegend() {
  const lg = document.getElementById('heatLegend');
  while (lg.firstChild) lg.removeChild(lg.firstChild);
  /* 13 swatches evenly across the active cap so the ramp reads the same
     width whether the cap is 3 or 5 (only the end labels change) */
  const STEPS = 12;
  lg.appendChild(el('span', '', '−' + activeCap + '%'));
  for (let k = 0; k <= STEPS; k++) {
    const sw = el('span', 'swatch');
    sw.style.background = heatColor(-activeCap + (2 * activeCap) * k / STEPS);
    lg.appendChild(sw);
  }
  lg.appendChild(el('span', '', '+' + activeCap + '%'));
  lg.appendChild(el('span', '', '· tile size = market cap'));
}

function renderHeatTable(hm) {
  const table = document.getElementById('heatTable');
  while (table.firstChild) table.removeChild(table.firstChild);
  const movers = hm.sectors.flatMap(s => s.tiles.map(t => ({ ...t, sector: s.name })))
    .sort((a, b) => Math.abs(b.pct) - Math.abs(a.pct)).slice(0, 12);
  const thead = document.createElement('thead');
  const hr = document.createElement('tr');
  /* recolorForPeriod() rewrites each tile's `pct` to the selected period, so the
     column must name that period — a 1M return under "Day %" reads as a daily move. */
  const pctHead = ({ '1w': '1W %', '1m': '1M %', ytd: 'YTD %' })[mapView.period] || 'Day %';
  for (const name of ['Symbol', 'Sector', 'Last', 'Mkt cap', pctHead]) {
    const th = document.createElement('th'); th.textContent = name; th.setAttribute('scope', 'col');
    hr.appendChild(th);
  }
  thead.appendChild(hr); table.appendChild(thead);
  const tbody = document.createElement('tbody');
  for (const m of movers) {
    const tr = document.createElement('tr');
    for (const [text, cls] of [[m.sym, ''], [m.sector, ''], [Number.isFinite(m.last) ? fmtPrice(m.last) : '—', ''], [fmtCap(m.cap), ''], [fmtPct(m.pct), m.pct > 0 ? 'up' : m.pct < 0 ? 'down' : '']]) {
      const td = document.createElement('td'); td.textContent = text;
      if (cls) td.className = cls;
      tr.appendChild(td);
    }
    tbody.appendChild(tr);
  }
  table.appendChild(tbody);
}

/* ── MAP FILTER bar (finviz-parity; owner request 2026-07-13) ─────────────
   Roster cuts derive from data already on hand: index rosters and theme
   baskets intersect the S&P dataset (config/map-filters.json, owner-editable).
   Russell 2000 and ETFs are each their own desk-heatmap universe — r2k the
   screener's small-cap band (owner request 2026-07-14), ETFs the etfCats
   roster (2026-08-06, replacing a client-side build off the charts payload
   that could only draw the 25 of 40 names that panel happened to carry).
   Every cut carries pctW/pctM/pctYtd from the feed's daily 1y sweep, so the
   period dropdown works wherever those fields are present. */
const MAP_CUTS = [
  ['sp500', 'S&P 500', 'live'],
  ['dj30', 'Dow Jones 30', 'roster'],
  ['ndx100', 'Nasdaq 100', 'roster'],
  ['etf', 'ETFs', 'live'],
  ['themes', 'Themes', 'roster'],
  ['world', 'World', 'extra'],
  ['crypto', 'Crypto', 'extra'],
  ['futures', 'Futures', 'extra'],
  ['r2k', 'Russell 2000', 'r2k'],
];
const MAP_PERIODS = [['1d', '1-Day Performance'], ['1w', '1-Week Performance'], ['1m', '1-Month Performance'], ['ytd', 'YTD Performance']];
let heatBase = null;                        /* raw dataset + lamp from loadHeatmap */

/* Shared live first-load fast retry (owner ruling 2026-07-22: real data or
   nothing — so an empty panel must refetch promptly, not sit blank until the
   5/60-min poller). Visibility-aware backoff 15s → 30s → 60s cap: a hidden tab
   defers the refetch to the next visibilitychange (Codex #148/#150). One state
   object per feed; `landed()` reports whether real data arrived meanwhile. */
function armLiveRetry(st, retryFn, landed) {
  st.wait = Math.min(60000, (st.wait || 7500) * 2);
  clearTimeout(st.timer);
  st.timer = setTimeout(() => {
    if (!document.hidden) { if (!landed()) retryFn(); return; }
    const once = () => {
      document.removeEventListener('visibilitychange', once);
      if (!document.hidden && !landed()) retryFn();
    };
    document.addEventListener('visibilitychange', once);
  }, st.wait);
}
const heatRetry = {}, chartsRetry = {}, marketRetry = {}, newsRetry = {};
let heatExtra = null;                       /* desk-maps payload (crypto/futures/world, delayed quotes) */
let heatExtraAt = 0;                        /* fetch timestamp — refetch on cut click when stale */
let heatR2k = null;                         /* desk-heatmap universe:r2k payload + lamp */
let heatR2kAt = 0;
let heatR2kErr = false;
let heatEtf = null;                         /* desk-heatmap universe:etf payload + lamp */
let heatEtfAt = 0;
let heatEtfErr = false;
let mapView = { key: 'sp500', period: '1d', filters: null };

/* period support: '1d' always; longer periods need pctW/pctM/pctYtd on the
   tiles (feed's daily 1y sweep — absent for a few minutes after a cold
   function boot, and always absent in demo) */
const PERIOD_FIELD = { '1w': 'pctW', '1m': 'pctM', 'ytd': 'pctYtd' };
/* Unlocks 1W/1M/YTD only if some tile actually carries a usable reading.
   Sampling one tile for `pctW !== undefined` was too weak: the feed records
   symbols it could not price with a null reading, so a single null-valued
   first tile would open the dropdown onto a period that renders nothing. */
function datasetHasPeriods(hm) {
  if (!hm || !hm.sectors) return false;
  return hm.sectors.some(s => s.tiles.some(t => Number.isFinite(t.pctW)));
}
/* re-color a cut by the selected period; tiles without that period drop out */
function recolorForPeriod(hm, period) {
  if (!hm || period === '1d') return hm;
  const field = PERIOD_FIELD[period];
  const sectors = hm.sectors.map(s => {
    const tiles = s.tiles.filter(t => Number.isFinite(t[field])).map(t => ({ ...t, pct: t[field] }));
    return { name: s.name, cap: tiles.reduce((a, t) => a + t.cap, 0), tiles };
  }).filter(s => s.tiles.length);
  return { ...hm, sectors };
}

/* The ETF cut used to be assembled HERE, out of the charts workbench payload —
   which meant a tile existed only if that panel happened to carry the symbol's
   full 800-bar OHLCV series. It did not for 15 of the banded names, so the map
   drew 25 of 40 for its whole life — 20 properly banded plus 5 swept into a
   catch-all bucket, which is what hid the mismatch. It is now its own
   desk-heatmap universe, like r2k: the roster and its bands come from the one
   committed object (map-filters.json → etfCats) read on BOTH sides, and the
   periods ride the same sweep every other cut uses. */

function applyMapView() {
  if (!heatBase) return;
  const label = (MAP_CUTS.find(([k]) => k === mapView.key) || [])[1] || 'S&P 500';
  /* gate first: a period the current cut can't express falls back to 1d
     BEFORE rendering, so a cut switch never paints an empty map */
  const cutDataset = mapView.key === 'r2k' ? (heatR2k && heatR2k.hm)
    : mapView.key === 'etf' ? (heatEtf && heatEtf.hm)
      : heatBase.hm;
  /* ETFs no longer get a free pass here. The cut used to compute its own
     periods from chart bars, so it could always answer 1W/1M/YTD; now it reads
     them off the shared sweep like every other cut, and must be gated on the
     sweep having landed — otherwise picking 1M paints an empty map. */
  const multiOk = ['sp500', 'dj30', 'ndx100', 'themes', 'r2k', 'etf'].includes(mapView.key)
    && datasetHasPeriods(cutDataset);
  if (!multiOk && mapView.period !== '1d') mapView.period = '1d';
  const periodLabel = (MAP_PERIODS.find(([k]) => k === mapView.period) || [])[1] || '';
  const colored = mapView.period === '1d' ? 'day % change' : periodLabel.toLowerCase();
  let out = heatBase.hm;
  let lamp = heatBase.lamp;
  let note = 'Sized by market cap · colored by ' + colored;
  if (mapView.key === 'dj30' || mapView.key === 'ndx100') {
    const set = new Set((mapView.filters || {})[mapView.key] || []);
    const sectors = out.sectors.map(s => {
      const tiles = s.tiles.filter(t => set.has(t.sym) || set.has(t.sym.replace('.', '-')));
      return { name: s.name, cap: tiles.reduce((a, t) => a + t.cap, 0), tiles };
    }).filter(s => s.tiles.length).sort((a, b) => b.cap - a.cap);
    out = { ...out, sectors };
    note = 'Hand-kept roster ∩ dataset (' + sectors.reduce((a, s) => a + s.tiles.length, 0) + ' names) · sized by cap · ' + colored;
  } else if (mapView.key === 'etf') {
    out = heatEtf ? heatEtf.hm : null;
    lamp = heatEtf ? heatEtf.lamp : lamp;
    note = out ? 'Sized by 3-month avg dollar volume · colored by ' + colored
      : heatEtfErr ? 'ETF quotes unavailable right now — click again in a minute'
        : 'Loading the ETF map…';
  } else if (mapView.key === 'themes') {
    /* thematic regroup of the S&P dataset — rosters in config/map-filters.json */
    const themes = (mapView.filters || {}).themes || {};
    const bySym = new Map();
    for (const s of heatBase.hm.sectors) for (const t of s.tiles) bySym.set(t.sym, t);
    const sectors = Object.entries(themes).map(([name, syms]) => {
      const tiles = syms.map(sym => bySym.get(sym)).filter(Boolean).map(t => ({ ...t, ind: '' }));
      return { name, cap: tiles.reduce((a, t) => a + t.cap, 0), tiles };
    }).filter(s => s.tiles.length).sort((a, b) => b.cap - a.cap);
    out = { ...heatBase.hm, sectors };
    note = 'Hand-kept theme baskets over the S&P dataset · sized by cap · ' + colored;
  } else if (mapView.key === 'r2k') {
    out = heatR2k ? heatR2k.hm : null;
    lamp = heatR2k ? heatR2k.lamp : lamp;
    note = out ? (heatR2k.hm.note || 'Small-cap band') + ' · screener sectors · sized by cap · ' + colored
      : heatR2kErr ? 'Small-cap quotes unavailable right now — click again in a minute'
      : 'Loading small caps…';
  } else if (mapView.key === 'crypto' || mapView.key === 'futures' || mapView.key === 'world') {
    const cut = heatExtra && heatExtra.cuts && heatExtra.cuts[mapView.key];
    /* the stamp carries the fetch time (local zone) — this cut is delayed-live, not EOD */
    out = cut ? { asOf: fmtStampDateTime(heatExtra.generatedAt), sectors: cut.sectors } : null;
    lamp = cut ? { cls: 'lamp--live', text: 'LIVE' } : lamp;
    note = cut ? 'Hand-weighted tiles (config/map-filters.json) · delayed quotes · day % change'
      : heatExtraErr ? 'Delayed quotes unavailable right now — click again in a minute'
      : 'Loading delayed quotes…';
  }
  /* every cut re-colors by period from the feed's pctW/pctM/pctYtd fields —
     the ETF cut included: desk-heatmap's etf universe carries them, and multiOk
     above already unlocks 1W/1M/YTD for it (a guard here left the map coloured by
     day-% under a "1-Month Performance" label) */
  out = recolorForPeriod(out, mapView.period);
  if (out) out.scaleCap = HEAT_CAP_FOR(mapView.key); /* small caps get the wider ±5% ramp */
  document.getElementById('heatTitle').textContent = 'Heatmap — ' + label;
  renderHeatmap(out, lamp);
  document.getElementById('heatSource').textContent = note;
  /* period choices: ETFs always (own history); stock cuts once the feed's
     period sweep has landed; extras (delayed spot quotes) stay 1-day */
  const sel = document.getElementById('heatPeriod');
  for (const opt of sel.options) opt.disabled = !multiOk && opt.value !== '1d';
  sel.value = mapView.period;
}

function wireMapFilter() {
  const nav = document.getElementById('mapFilterNav');
  for (const [key, label, kind] of MAP_CUTS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'map-filter-btn';
    b.textContent = label;
    b.setAttribute('aria-current', String(key === mapView.key));
    if (kind === 'extra' || kind === 'r2k') {
      b.disabled = true;                       /* enabled in live mode (loadHeatmap) */
      b.title = 'Loads delayed quotes when the desk is live';
      b.dataset.extra = '1';
      b.addEventListener('click', () => {
        mapView.key = key;
        for (const other of nav.children) other.setAttribute('aria-current', String(other === b));
        applyMapView();                        /* period auto-falls back if unsupported */
        if (kind === 'r2k') refreshR2kMap();
        else refreshExtraMaps();               /* re-pull if the 2-min window lapsed */
      });
    } else {
      b.addEventListener('click', () => {
        mapView.key = key;
        for (const other of nav.children) other.setAttribute('aria-current', String(other === b));
        applyMapView();
        /* Fetched on click, not on load — same reasoning as the extra cuts: a
           feed error at paint would trip the S1 console gate, and most sessions
           never open this cut. In demo the call is a no-op and the dataset is
           already seeded. */
        if (key === 'etf') refreshEtfMap();
      });
    }
    nav.appendChild(b);
  }
  const sel = document.getElementById('heatPeriod');
  for (const [val, label] of MAP_PERIODS) {
    const o = document.createElement('option');
    o.value = val; o.textContent = label;
    sel.appendChild(o);
  }
  sel.value = mapView.period;
  sel.addEventListener('change', () => {
    mapView.period = sel.value;
    applyMapView();
  });
}

/* Crypto/Futures/World: delayed quotes through the desk-maps edge function
   (fixed server-side roster, no PIN). Deliberately NEVER fired on page load —
   an unreachable endpoint would log a resource error and trip the S1
   console-error gate; the fetch is user-initiated (cut click) only, and
   re-fires once the function's 2-min cache window has lapsed. Failures keep
   the last good payload. */
let heatExtraErr = false;
async function refreshExtraMaps() {
  if (DESK.mode === 'demo' || !DESK_DB.url) return;
  if (heatExtra && Date.now() - heatExtraAt < 120000) return;
  try {
    const out = await deskMaps();
    if (!out.ok || !out.cuts) throw new Error(out.error || 'no cuts');
    heatExtra = out;
    heatExtraAt = Date.now();
    heatExtraErr = false;
  } catch { heatExtraErr = !heatExtra; /* keep last good */ }
  if (mapView.key === 'crypto' || mapView.key === 'futures' || mapView.key === 'world') applyMapView();
}

/* Russell 2000 cut — its own desk-heatmap universe (screener small-cap
   band, top 300). 5-min client window; the function's own session-aware
   cache does the real rate limiting. */
async function refreshR2kMap() {
  if (DESK.mode === 'demo' || !DESK_DB.url) return;
  if (heatR2k && Date.now() - heatR2kAt < 300000) return;
  try {
    const out = await deskFeed('desk-heatmap', { universe: 'r2k' });
    heatR2k = { hm: out, lamp: liveLampFor(out.generatedAt, out.asOf, true) };
    heatR2kAt = Date.now();
    heatR2kErr = false;
  } catch { heatR2kErr = !heatR2k; /* keep last good */ }
  if (mapView.key === 'r2k') applyMapView();
}

/* ETF cut — its own desk-heatmap universe. 40 names is one quote batch and one
   sweep nudge, so this converges on the first call rather than over hours like
   the stock universes. Demo mode is served locally: the cut must keep working
   under ?demo=1, and nothing may call the live feed there. */
async function refreshEtfMap() {
  if (DESK.mode === 'demo' || !DESK_DB.url) return;
  if (heatEtf && Date.now() - heatEtfAt < 300000) return;
  try {
    const out = await deskFeed('desk-heatmap', { universe: 'etf' });
    heatEtf = { hm: out, lamp: liveLampFor(out.generatedAt, out.asOf, true) };
    heatEtfAt = Date.now();
    heatEtfErr = false;
  } catch { heatEtfErr = !heatEtf; /* keep last good */ }
  if (mapView.key === 'etf') applyMapView();
}

/* Collapsed by default (owner request 2026-07-31). The gate is deliberately in
   loadHeatmap itself rather than only at the call site: the panel is refreshed
   from the poller too, and a collapsed panel must not quietly keep paying for
   the desk's heaviest feed on a timer. Since 2026-12-09 (dashboard review E8,
   owner "Yes to all") `force` is NOT exempt any more: "Refresh now" with the map
   collapsed fetched a map nobody could see (up to ~5 s upstream); it now only
   marks the map, and the next open asks for it fresh (`hmForceOnOpen`). An
   open is drawn first under a lamp aged from the map's own stamp (relampHeat),
   so a map kept from an earlier open never reads LIVE while its fetch is out. */
const HM_OPEN_KEY = 'hm_open_v1';
let hmOpen = false, hmForceOnOpen = false;
try { hmOpen = localStorage.getItem(HM_OPEN_KEY) === '1'; } catch { /* private mode */ }

function renderHeatToggle() {
  const btn = document.getElementById('heatToggle');
  const body = document.getElementById('heatBody');
  if (!btn || !body) return;
  btn.textContent = hmOpen ? 'Hide' : 'Show';
  btn.setAttribute('aria-expanded', hmOpen ? 'true' : 'false');
  body.hidden = !hmOpen;
}

function wireHeatToggle() {
  const btn = document.getElementById('heatToggle');
  if (!btn) return;
  btn.addEventListener('click', () => {
    hmOpen = !hmOpen;
    try { localStorage.setItem(HM_OPEN_KEY, hmOpen ? '1' : '0'); } catch { /* private mode */ }
    renderHeatToggle();
    /* First open is what triggers the fetch — nothing was loaded while closed. */
    if (hmOpen) {
      relampHeat();
      const force = hmForceOnOpen;
      hmForceOnOpen = false;
      loadHeatmap(force);
    }
  });
  renderHeatToggle();
}

async function loadHeatmap(force) {
  if (!hmOpen) { if (force) hmForceOnOpen = true; return; }   /* collapsed → costs nothing, "Refresh now" included */
  if (!mapView.filters) {
    try { mapView.filters = await fetchPublic('config/map-filters.json'); }
    catch { mapView.filters = {}; }
  }
  /* extra cuts are clickable in live mode; their data loads on first click */
  if (DESK.mode !== 'demo' && DESK_DB.url) {
    for (const b of document.querySelectorAll('.map-filter-btn[data-extra]')) {
      b.disabled = false;
      b.removeAttribute('title');
    }
  }
  if (DESK.mode !== 'demo') {
    try {
      const hm = await deskFeed('desk-heatmap', force ? { force: true } : undefined);
      clearTimeout(heatRetry.timer); heatRetry.wait = 0;
      heatBase = { hm, lamp: liveLampFor(hm.generatedAt, hm.asOf, true) };
      feedLanded.heat = Date.now();
      renderAfterFetch(applyMapView);
      return;
    } catch { /* failure paths below */ }
    if (heatBase) {   /* poller failure: keep the last good map, under a lamp that has aged with it */
      renderAfterFetch(relampHeat);
      return;
    }
    /* LIVE first-load failure: real data or NOTHING (owner ruling 2026-07-22
       — the old silent buildDemoHeatmap() fallback put FABRICATED prices on a
       live desk). Blank canvas + STALE lamp + a fast retry chain (15s → 30s →
       60s cap), instead of sitting on fake tiles until the 5/60-min poller. */
    renderHeatmap(null, { cls: 'lamp--stale', text: 'STALE' });
    document.getElementById('heatSource').textContent = 'Heatmap feed unreachable — nothing shown until real data arrives. Retrying…';
    armLiveRetry(heatRetry, loadHeatmap, () => Boolean(heatBase));
    return;
  }
  heatBase = { hm: buildDemoHeatmap(), lamp: { cls: 'lamp--demo', text: 'Demo' } };
  /* The ETF cut is a live universe now, so demo has to seed it here — there is
     no charts payload for it to fall out of any more. Built from the same
     etfCats object the live roster uses (loaded just above). */
  const demoEtf = buildDemoEtfMap((mapView.filters || {}).etfCats);
  if (demoEtf) heatEtf = { hm: demoEtf, lamp: { cls: 'lamp--demo', text: 'Demo' } };
  applyMapView();
}

/* re-render the treemap at the new container size (debounced) */
let heatResizeTimer = 0;
window.addEventListener('resize', () => {
  if (!heatState) return;
  clearTimeout(heatResizeTimer);
  heatResizeTimer = setTimeout(() => renderHeatmap(heatState.hm, heatState.lamp), 150);
});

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
const WB2_ZOOMS = [['1M', 21], ['3M', 63], ['6M', 126], ['YTD', 'ytd'], ['1Y', 252], ['All', 9999]];  /* Pro 2 window, in daily bars — Pro 2 now plots daily candles (daily+weekly stoch), not weekly */

/* per-pane configuration (their settings menu, in our idiom) — persisted */
const WB_CFG_KEY = 'wb_cfg_v3';   /* v3: dual-timeframe stochastic on by default (owner ruling 2026-07-14) */
/* stochW = the higher-timeframe stochastic overlay. Owner ruling 2026-07-17
   dropped multi-year cycles to mirror the reference terminal exactly:
   Pro 1 = daily stoch ONLY, Pro 2 = daily candles with daily+WEEKLY stoch,
   Pro 3 = intraday stoch ONLY. The overlay now lives on Pro 2 alone (weekly);
   Pro 1/Pro 3 render no overlay regardless of this flag. */
const WB_CFG_DEFAULT = () => ({
  p1: { type: 'candle', bb: false, vol: true, stoch: true, stochW: true, smas: { 1: false, 25: true, 50: true, 100: false, 200: false }, sr: { 1: true, 2: false, 3: true }, srSwing: false, scrollLock: false },
  /* stochSteady: confine candle-colour changes to STEADY_BAND — a crossover
     inside 30–80 turns the colour, one out in the extremes does not (owner
     ruling 2026-08-05). Off by default — see the gear popover and the drawPane
     comment, which also records why a separation threshold was rejected. */
  p2: { type: 'candle', bb: false, vol: true, stoch: true, stochW: true, stochSteady: false, smas: { 1: false, 25: false, 50: false, 100: false, 200: false }, sr: { 1: false, 2: false, 3: false }, srSwing: false, scrollLock: false },
  /* Pro 3 = day trading: Bollinger Bands on by default, slim settings (owner ruling).
     ext = show the 4:00am-8:00pm ET extended session (owner request 2026-07-29).
     OFF by default since 2026-08-20 — owner: "remove the off market candles, I
     just wanna see open sessions candles in pro three". The toggle stays in the
     Session group, so this is a change of default rather than a removal; off is
     also the bar set the ISTOCH 10-3-3 fit was established against, so terminal
     parity and the owner's preference now agree. */
  p3: { type: 'candle', bb: true, vol: true, stoch: true, stochW: true, ext: false, smas: { 1: false, 25: false, 50: false, 100: false, 200: false }, sr: { 1: false, 2: false, 3: false }, srSwing: false, scrollLock: false },
  /* The one-time ext migration in loadWbCfg() has ALREADY been "applied" to a config born from
     these defaults, so the marker belongs here: a browser with nothing stored saved its first
     `p3.ext: true` UNMARKED, and the next load's migration cleared it again — the Extended-hours
     toggle only worked until the next reload (audit 2026-10-06; S12 reloads with it on). */
  extDefaultOff2026_08_20: true,
});
function loadWbCfg() {
  try {
    const raw = JSON.parse(localStorage.getItem(WB_CFG_KEY));
    if (raw && raw.p1 && raw.p2) {
      /* older stored shapes lack newer keys — deep-merge over defaults */
      const def = WB_CFG_DEFAULT();
      for (const k of ['p1', 'p2', 'p3']) {
        const d = def[k], r = raw[k] || {};
        raw[k] = {
          ...d, ...r,
          smas: { ...d.smas, ...(r.smas || {}) },
          sr: { ...d.sr, ...(r.sr || {}) },
        };
      }
      /* ONE-TIME: clear a stored `p3.ext: true` from before the default flipped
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
        raw.p3.ext = false;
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
let wbLoadPending = '';
/* Deleting a stock must not leave its lookup running: a slot clicked a moment before has `wbLoadSymbol` awaiting `deskQuote`, and when it lands its success path
   calls `wbPick` — switching the chart to the stock the owner just removed (Codex P2, PR #320). Bumping `wbLoadGen` is what every other cancellation does. ONLY
   the lookup for THIS symbol is cancelled: another stock clicked just before, and still loading, is the newest request and must still win. The "Loading X…"
   note it left in `#wbInfo` goes with it. */
function wbCancelLoad(sym) {
  if (!sym || wbLoadPending !== sym) return false;
  wbLoadGen++;
  wbLoadPending = '';
  const note = document.getElementById('wbInfo');
  if (note && note.textContent === 'Loading ' + sym + '…') note.textContent = '';
  return true;
}
/* `noStore` (a click in the POSITIONS column only): chart it WITHOUT remembering it. `wbPick` otherwise writes the pick to `wb_sticky_v1.sel`, which a reload
   restores while only the public feeds have loaded — before any PIN — so a held ticker would sit in the browser and come back on a locked visit (Codex P1, PR #325). */
async function wbLoadSymbol(sym, noStore) {
  if (!wbState) return false;
  const gen = ++wbLoadGen;
  const note = document.getElementById('wbInfo');
  const say = msg => { if (note) note.textContent = msg; };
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
  wbLoadPending = sym;
  let out;
  try {
    out = await deskQuote(sym, 'daily');
  } catch {
    /* The same guard, on the exception path. A rejected await jumps straight
       here, skipping the check below, so a superseded load that fails to reach
       the network would still have painted its connectivity error over a newer
       request's status (Codex P2, round 3). */
    if (gen !== wbLoadGen) return WB_SUPERSEDED;
    wbLoadPending = '';
    say('Quote service unreachable — try again');
    return false;
  }
  /* Superseded while this was in flight — return WITHOUT charting, pinning or
     saying anything, so a slower earlier request cannot pull the chart back off
     the symbol the owner asked for last, and cannot repaint its status over a
     newer one. Silent on purpose: this is not a failure the owner should read
     about, it is a request they replaced. */
  if (gen !== wbLoadGen) return WB_SUPERSEDED;
  wbLoadPending = '';
  if (!out.ok || !out.series || out.series.c.length < 30) {
    say(out.error || 'No data found for ' + sym);
    return false;
  }
  wbState.data.symbols[sym] = out.series;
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
  wbLoadPending = '';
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
const wbIntradayPending = new Set();   /* Pro 3 intraday fetches in flight */
const INTRADAY_TTL_MS = 60_000;        /* max age of a cached 5-min snapshot before the forming-candle graft refetches it */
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
  for (const k of ['p1', 'p2', 'p3']) {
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

/* The zone a crossover has to land in before the Pro 2 candle colour follows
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

/* ── the symbol rail: two columns (owner request 2026-08-17) ─────────────────
   It was one flat list that mixed the fixed 25-name charts roster with every
   ad-hoc ticker the owner had typed, so there was no way to see "the names I
   pulled up myself" apart from "the roster somebody configured".

   SYMBOL (left) is 100 permanent slots the owner types into directly, edited in
   place and persisted per browser (owner ruling 2026-08-26 — it was a stack the
   Load box pushed into until then). ROSTER (right) is headed by a picker
   listing the owner's watchlists plus the charts roster, so a whole list can be
   clicked down one name at a time — which is the workflow this rail exists for
   and previously required reading a ticker off the Watchlists panel and
   retyping it. */

/* THE TICKER TIER (owner 2026-10-12, when the rail grew a third column and every column went from 68–78px to 54): the ticker still NEVER abbreviates, and the
   way it is kept is the watchlist tiles' device — the TYPE steps down by length instead of the box growing. Up to eight characters keep the 10px row font
   (8 × 6.02 = 48.2px of the 52px a 54px column leaves); nine and ten, which only an index or a crypto pair reaches, drop to 8px (10 × 4.82 = 48.2px, the same
   width). S40 budgets against the validator's ten characters off the font the live element computes. */
const WB_SYM_LONG = 9;
const wbSymTier = (sym) => (String(sym || '').length >= WB_SYM_LONG ? ' is-long' : '');

/* NO day-% on a rail row (owner request 2026-08-25). The rail is a navigation
   list — its job is "which ticker am I looking at", and the width it was
   spending on a percentage now goes to the Pro panes instead.
   This also RETIRES a whole class of fault rather than fixing it again. The row
   sat directly under the charts header, which prints the same symbol's move, so
   the two were permanently comparable and twice reported as contradicting each
   other: first two different VINTAGES (PR #277), then two different
   MEASUREMENTS — the header renders changePct while the rail preferred extPct,
   so every symbol with an after-hours print disagreed by exactly that move.
   One number cannot contradict itself. wbRailPct, the preMarketOpen gate it
   needed, its hoisted NY_PARTS formatter and scenario S44 all went with it. */
function wbRailBtn(sym) {
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'wb-side-btn';
  b.setAttribute('aria-current', String(sym === wbState.sym));
  b.appendChild(el('span', 'wb-side-sym' + wbSymTier(sym), sym));
  /* A roster name the charts sweep never fetched loads on demand through the
     same path the Load box uses. It writes nothing into the SYMBOL column —
     that column is edited by hand and only by hand. */
  b.addEventListener('click', () => {
    /* Any OTHER navigation breaks a pending slot pair. Without this, clicking
       slot A, then a roster name, then slot A again within the window reads the
       last click as the second half of a double-click: it opens A's editor and
       does NOT chart A, leaving the pane on the roster symbol instead of the
       newest thing the owner asked for (Codex P2). */
    wbSlotClick = { i: -1, at: 0 };
    wbLoadSymbol(sym);
  });
  return b;
}

/* ── the POSITIONS column (owner 2026-10-12: "add one more column, the leftmost column … my current positions, whether options or stocks") ────────────────
   A READ-ONLY list of what the accounts hold, to chart in one click. It is built from `DESK.data.accounts` — the PIN-gated payload — and ONLY while the desk
   is unlocked (or in demo): a locked desk draws a note, never a ticker, because held names are private (the same rule that keeps balances out of the assistant's
   context). It is never written anywhere — not to `wb_sticky_v1`, not to the SYMBOL column — and it carries NO money and no day-%, the rail's rule.
   An OPTION is listed as its underlying with the contract under it (`12/18 195C`) and charts the UNDERLYING: a contract has too few bars for the stochastic the
   panes read, and the stock is what the owner trades the doctrine on. A stock and its option are two rows; the same holding in two accounts is one. */
const WB_OCC_RE = /^([A-Z][A-Z.-]{0,5})\s*(\d{2})(\d{2})(\d{2})([CP])(\d{8})$/;
function wbParsePosition(raw) {
  const s = String(raw == null ? '' : raw).trim().toUpperCase();
  const m = WB_OCC_RE.exec(s);
  const mo = m ? +m[3] : 0, dy = m ? +m[4] : 0;
  /* a contract whose date cannot exist is not read as one: it stays a plain (unchartable) name rather than a repaired guess */
  if (m && mo >= 1 && mo <= 12 && dy >= 1 && dy <= 31) {
    const strike = String(+(Number(m[6]) / 1000).toFixed(3));   /* 195, 5.5, 12.25 */
    return {
      key: m[1] + m[2] + m[3] + m[4] + m[5] + m[6],
      chart: m[1], label: m[1], opt: true,
      sub: mo + '/' + dy + ' ' + strike + m[5],
      tip: m[1] + ' ' + MONTHS[mo - 1] + ' ' + dy + ' 20' + m[2] + ' ' + strike + (m[5] === 'C' ? ' Call' : ' Put') + ' (option)',
    };
  }
  return { key: s, chart: s, label: s, opt: false, sub: '', tip: s };
}
/* Set by renderLockedPanels: the lock gate is on screen. Distinct from "not authed yet" — a remembered PIN is being validated at boot and that is a moment
   for an empty column, not a note telling the owner to unlock a desk that is about to unlock itself. */
let wbPosLocked = false;
function wbPositionsState() {
  if (DESK.mode !== 'demo' && !DESK.authed) return { list: [], note: wbPosLocked ? 'Unlock the desk to list your positions.' : '' };
  const accts = (DESK.data && DESK.data.accounts) || [];
  if (!accts.length) return { list: [], note: 'Positions not loaded.' };
  const seen = new Map();
  for (const a of accts) for (const p of (a.positions || [])) {
    if (Number(p.qty) === 0) continue;                       /* closed out */
    const d = wbParsePosition(p.sym);
    if (d.key && !seen.has(d.key)) seen.set(d.key, d);
  }
  const list = [...seen.values()].sort((a, b) =>
    (a.chart < b.chart ? -1 : a.chart > b.chart ? 1 : 0) || (a.opt - b.opt) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  return { list, note: list.length ? '' : 'No open positions.' };
}
function wbPosBtn(d) {
  const chartable = WL_SYM_RE.test(d.chart);
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'wb-side-btn wb-pos-btn' + (d.opt ? ' is-opt' : '');
  b.setAttribute('aria-current', String(chartable && d.chart === wbState.sym));
  b.appendChild(el('span', 'wb-side-sym' + wbSymTier(d.label), d.label));
  if (d.sub) b.appendChild(el('span', 'wb-pos-sub' + (d.sub.length > 10 ? ' is-long' : ''), d.sub));
  b.title = chartable ? d.tip + ' — click to chart ' + d.chart : d.tip + ' — no chart for this instrument';
  b.setAttribute('aria-label', d.opt ? d.tip + ' — chart ' + d.chart : d.label);
  if (!chartable) { b.disabled = true; return b; }
  b.dataset.pkey = d.key;                 /* a stable name for the focus restore in renderWbSidebar */
  b.addEventListener('click', () => {
    wbSlotClick = { i: -1, at: 0 };       /* any other navigation breaks a pending slot pair — see wbRailBtn */
    const had = !!wbState.data.symbols[d.chart];
    /* A holding is charted, never remembered — see wbLoadSymbol. And a holding the charts feed did not carry is fetched into `wbState.data.symbols`, which the
       ROSTER column lists and a poll deliberately keeps: it is noted here so Lock can take it back out (Codex P1, PR #325). */
    Promise.resolve(wbLoadSymbol(d.chart, true)).then((ok) => {
      /* `had` was read BEFORE the lookup; a feed poll can have delivered the symbol while it was out, so feed ownership is rechecked NOW (Codex P2, PR #325) */
      if (ok !== true || had || wbFeedRoster.has(d.chart) || !wbState.data.symbols[d.chart]) return;
      wbPosLoaded.add(d.chart);
      if (DESK.mode !== 'demo' && !DESK.authed) wbPurgePositionLoads();   /* Lock landed while the lookup was in flight */
    });
  });
  return b;
}
/* Symbols that exist in `wbState.data.symbols` ONLY because a click in the POSITIONS column fetched them (the charts feed does not carry them). Lock takes them
   back out — series, quote cache, the roster column that lists every key — and, if one is the symbol on screen, restores a public selection, so no held ticker
   outlives the unlock on the rail or in the panes. A symbol the owner later picks by any remembered route leaves the set (`wbPick`). */
const wbPosLoaded = new Set();
function wbPurgePositionLoads() {
  if (!wbPosLoaded.size) return;
  const gone = [...wbPosLoaded];
  wbPosLoaded.clear();
  if (!wbState) return;
  let onScreen = false;
  for (const sym of gone) {
    delete wbState.data.symbols[sym];
    wbRealSyms.delete(sym);
    delete wbInfoCache[sym];
    if (wbState.sym === sym) onScreen = true;
  }
  /* A pane may pin its own ticker (`cfg.sym`, saved in wb_cfg_v3): one pinned to a purged symbol is already drawn with it, so it counts as on screen too and the
     repaint puts it back on the desk symbol (`effSym`). The pin itself is the owner's earlier choice and is left alone (Codex P1, PR #325). */
  const pinned = ['p1', 'p2', 'p3'].some(k => wbState.cfg && wbState.cfg[k] && gone.includes(wbState.cfg[k].sym));
  if (onScreen) {
    const saved = readWbSticky().sel;
    wbLoadGen++; wbLoadPending = '';     /* a lookup still running for a holding must not chart it later */
    wbState.sym = (saved && wbState.data.symbols[saved]) ? saved : Object.keys(wbState.data.symbols)[0];
    wbState.off = wbState.woff = wbState.off3 = wbState.off3d = 0;
  }
  if (onScreen || pinned) renderCharts(wbState.data, wbState.lamp);
  else wbRepaintRail();
}

/* ONE SLOT of the SYMBOL column (owner ruling 2026-08-26). The column is 100
   permanent rows, and the row itself is the editor — there is no add box, no ×,
   and nothing reflows: emptying a slot leaves a hole exactly where it was.

   A slot renders as a cheap BUTTON until the owner double-clicks it, and only
   then becomes an <input>. That is a performance decision, not a cosmetic one:
   renderCharts rebuilds this rail on every animation frame of a chart drag, and
   a hundred live inputs per frame is work the rail cannot afford. At most one
   slot is an input at a time.

   The gestures collide by nature — a single click charts, a double-click edits,
   and a double-click delivers a `click` FIRST. This is deliberately NOT the
   watchlist tiles' device (defer the single action, cancel it from `dblclick`),
   and three Codex P2 findings on PR #282 are all the same reason why. Deferring
   makes the platform's double-click threshold and OUR wait two INDEPENDENT
   numbers, and every one of those findings is them disagreeing:
     · a threshold longer than the wait — the owner is on macOS, where it is
       user-configurable well past 250ms — charts on the first click, so opening
       a slot to edit it also retimes the pane;
     · a pending timer outlives any newer navigation. A roster click inside the
       window charts, then the older timer fires and pulls the chart BACK.
       wbLoadGen cannot see it: the stale load does not exist yet when the newer
       one runs, so it is created holding the newest generation;
     · `dblclick` needs BOTH clicks on the SAME node, and an editor committing on
       blur between them rebuilds the rail, so the second click lands on a
       replacement and the pair is never recognised.
   So nothing is deferred. The first click charts IMMEDIATELY, and a second click
   on the SAME SLOT within OUR OWN window opens the editor — one number governing
   both halves, which is what makes them unable to disagree. Tracked in module
   state keyed by slot INDEX rather than by node, so a rebuild between the two
   clicks is irrelevant. The `dblclick` event is not used at all.
   The trade is stated plainly: a double-click charts that slot before opening
   it, so the pane briefly shows the symbol being edited. That is coherent — it
   is the slot's own symbol — and it buys back the 250ms lag the deferral put on
   the primary action, which is charting. */
/* Run something that touches focus or selection WITHOUT letting the page move.
   `focus({preventScroll:true})` is the PROVEN guard here and does the real work:
   falsified on this rail, a plain focus() during the 60s repaint jumped the page
   1684px while the owner was reading another panel.
   This wrapper is a CROSS-ENGINE BELT for the other half, and is honestly
   UNFALSIFIABLE in this sandbox — setSelectionRange/select take no preventScroll
   option and are specified as able to scroll a selection into view, but measured
   here Chromium does not, so removing this changes nothing that can be observed.
   Kept for the same reason as the overscroll-behavior ban and the scrollbar-width
   budget: a Chromium-only harness cannot reproduce the case, so it is reasoned
   about rather than tested. Do NOT record a measured fault for it — there isn't
   one. */
function keepPageStill(fn) {
  const x = window.scrollX, y = window.scrollY;
  fn();
  if (window.scrollX !== x || window.scrollY !== y) window.scrollTo(x, y);
}
const WB_SLOT_DBL_MS = 500;       /* OUR pairing window — the only one that governs this row */
let wbSlotClick = { i: -1, at: 0 };
/* Which slot currently carries the column's single tab stop. See wbSlotRow. */
let wbSlotTab = 0;
/* Move the tab stop, updating the LIVE buttons as well as the module state.
   Assigning wbSlotTab alone is only correct when a repaint follows, and one does
   NOT always follow: wbLoadSymbol never repaints when the lookup fails — a
   persisted unresolvable symbol, demo mode, an unreachable proxy — so the
   clicked row kept tabIndex -1 and Tab went back to the row before it, not the
   one last worked on (Codex P2). */
function setWbSlotTab(n) {
  if (!(n >= 0 && n < WB_SLOTS)) return;
  const prev = document.querySelector('.wb-rail-manual [data-slot="' + wbSlotTab + '"] .wb-slot');
  wbSlotTab = n;
  const next = document.querySelector('.wb-rail-manual [data-slot="' + n + '"] .wb-slot');
  if (prev && prev !== next) prev.tabIndex = -1;
  if (next) next.tabIndex = 0;
}

/* ── move a stock up or down the SYMBOL column, and open a slot to push one in ──
   (owner request 2026-10-07, for the STOCHASTIC rail — NOT the watchlist tiles, which
   have their own drag: "make the stocks movable up/down by pressing the mouse button and
   can we have an open slot so I can push in more stocks".)

   The column stays POSITIONAL and exactly WB_SLOTS long, so a move is a splice of the whole
   100-entry array — one remove, one insert, the length unchanged — and an OPEN slot is made
   by consuming an EMPTY one (the nearest below, else above): rows between the two shift by
   one place and nothing is ever dropped. Nothing here filters, compacts or grows the array.
   Built on POINTER events like the watchlist drag (a mouse drags at once past a few pixels,
   a finger must rest first so an ordinary swipe still scrolls the list); the ghost is a
   child of `.area-charts` so it keeps the dark scope, and the marker is an ABSOLUTE child of
   `.wb-slots` so it never takes a flex row. */
const WB_SLOT_DRAG_SLOP = 6;
const WB_SLOT_TOUCH_ARM_MS = 300;
const WB_SLOT_EDGE_PX = 22, WB_SLOT_EDGE_MAX_STEP = 14;   /* the list scrolls itself while a drag holds at its top/bottom edge */
const WB_SLOT_DRAG_CLICK_MS = 250;
const wbSlotDrag = { on: false, armed: 0, from: -1, sym: '', btn: null, ghost: null, marker: null, raf: 0, x: 0, y: 0, gap: -1 };
/* The release that ends a drag is delivered as a `click` to the slot BUTTON the press began on. The
   guard that swallows it is tied to THAT NODE and is one-shot: a click on any other slot, or on a
   replacement button after a repaint, is a real click and is never eaten (Codex P2). */
let wbSlotDragClickAt = 0;
let wbSlotDragClickBtn = null;
/* A one-line message under the entry box — "every slot is filled" is the only one. Module state, since
   renderWbSidebar rebuilds the rail; cleared by its own timer. */
let wbRailMsg = '', wbRailMsgT = 0;
/* The ROW last TAPPED or clicked, as `{ i, sym }` (null = none). Where nothing hovers (a phone) that row carries the delete × (`.is-touched`), whether or not
   its stock ever charts — an unresolvable or delisted ticker is exactly the one to remove, and it never becomes the charted symbol, so keying the × to the
   charted row left it without one (Codex P2, PR #320). Index AND symbol: the symbol alone marks every copy of a duplicate (a slot keeps whatever was typed,
   so twins can exist) and the index alone drifts when rows move, so the mark is dropped by everything that re-indexes the column (`wbMoveSlot`, `wbInsertSlot`,
   the lift in `wbPushSymbol`, `wbDeleteSlot`) and a row only carries it while BOTH still match (Codex P2, PR #320). */
let wbSlotTouched = null;
/* A tap raises the × under the finger, so for the length of the EDIT double-tap window the × must not be tappable: the second tap of a double-tap that lands in
   its 18px would delete the stock instead of editing it (Codex P2, PR #320). `armed` is set by a timer once the window (WB_SLOT_DBL_MS) has passed; until then
   the × is `pointer-events: none` where nothing hovers, so the tap goes through to the slot button underneath. */
const WB_SLOT_DEL_ARM_MS = 600;
const wbSlotsEl = () => document.querySelector('.wb-rail-manual .wb-slots');
function wbRepaintRail() {
  if (wbState && document.getElementById('wbSidebar')) renderWbSidebar(wbState.data);
}
function wbRailNote(msg) {
  wbRailMsg = msg;
  clearTimeout(wbRailMsgT);
  wbRailMsgT = setTimeout(() => { wbRailMsg = ''; wbRepaintRail(); }, 4000);
  wbRepaintRail();
}
/* Drop a pending note WITHOUT repainting — for a path that repaints anyway. A push that works must not go on announcing the refusal of the one before
   it ("Every slot is filled" stays up for 4 s, and a listed symbol still lifts on a full column — Codex P2, PR #319). */
function wbRailNoteClear() {
  wbRailMsg = '';
  clearTimeout(wbRailMsgT);
}
/* Focus the open editor of slot i without moving the page, caret-selecting its text. `reveal`
   also brings the row into view INSIDE the list (a slot opened off-screen); the page is put
   back by keepPageStill either way. */
function wbFocusSlotEditor(i, reveal) {
  const live = document.querySelector('.wb-rail-manual [data-slot="' + i + '"] .wb-slot-input');
  if (!live) return;
  keepPageStill(() => {
    live.focus({ preventScroll: true });
    live.setSelectionRange(0, live.value.length);
    if (reveal) live.scrollIntoView({ block: 'nearest' });
  });
}
/* Save the draft of an open editor and close it, BEFORE the column is re-indexed (Codex P2, PR #313).
   Without it: type in a slot, then tap the `+` — the click reaches wbInsertAndEdit before the input's
   deferred blur has saved anything, the slot that still reads empty "is already open", the editor is
   rebuilt blank, and the old blur then mistakes the rebuild for a background repaint and returns without
   saving: the typed symbol is silently lost. A finger dragging a stock while an editor is open on another
   slot is the same hazard (no blur ever fires), and would shift rows under a draft that belongs to one. */
function wbSettleEditor() {
  const f = wbEditorSettle;
  wbEditorSettle = null;
  if (f && wbEditSlot >= 0) f();
}
/* Move the stock in slot `from` to slot `to` — the index it ends up at. A splice of the whole
   array, so the rows between the two shift by one and the length stays WB_SLOTS. */
function wbMoveSlot(from, to) {
  if (!(from >= 0 && from < WB_SLOTS && to >= 0 && to < WB_SLOTS) || from === to) return false;
  const syms = readWbSticky().syms.slice();
  const moved = syms.splice(from, 1)[0];
  syms.splice(to, 0, moved);
  writeWbSticky({ syms });
  wbSlotTouched = null;
  return true;
}
/* Open an EMPTY slot at `at`, pushing the stocks from there down one place into the nearest empty
   slot beneath. When nothing beneath is empty it pulls the rows ABOVE up into the nearest empty one
   instead, so the open slot lands just above `at`. Returns the index of the open slot, or -1 when
   every one of the 100 is filled. A slot that is already empty is already open: nothing moves. */
function wbInsertSlot(at) {
  if (!(at >= 0 && at < WB_SLOTS)) return -1;
  const syms = readWbSticky().syms.slice();
  if (!syms[at]) return at;
  let k = at + 1;
  while (k < WB_SLOTS && syms[k]) k++;
  if (k < WB_SLOTS) {
    syms.splice(k, 1);          /* the empty slot that gets used up */
    syms.splice(at, 0, '');     /* the open slot appears here */
    writeWbSticky({ syms });
    wbSlotTouched = null;
    return at;
  }
  let j = at - 1;
  while (j >= 0 && syms[j]) j--;
  if (j < 0) return -1;
  syms.splice(j, 1);
  syms.splice(at - 1, 0, '');
  writeWbSticky({ syms });
  wbSlotTouched = null;
  return at - 1;
}
/* Open a slot at `at` and put the owner in it, ready to type — the same editor a click on an empty
   slot opens. A pending double-click pair is broken (an editor opening is navigation, see
   wbSlotClick), and the tab stop goes to the new slot. */
function wbInsertAndEdit(at) {
  wbSettleEditor();
  const open = wbInsertSlot(at);
  if (open < 0) { wbRailNote('Every slot is filled — empty one first'); return; }
  wbSlotClick = { i: -1, at: 0 };
  wbSlotTab = open;
  wbEditSlot = open;
  wbEditDraft = '';
  wbRepaintRail();
  wbFocusSlotEditor(open, true);
}
/* DELETE the stock in slot `i` (owner 2026-10-10: "in addition to pushing, I also want to be able to delete symbols from that list"). ONE splice, like every other
   change to this column: the stock goes out and an EMPTY slot is added at the END, so the rows below move up one place, the list closes over the gap and the
   array stays exactly WB_SLOTS long (never a `filter()` and never a hole left where the stock was — that is what emptying a slot's TEXT still does, an
   editing gesture with its own ruling). It settles an open editor first (it re-indexes; the draft is saved in ITS slot before the rows move), writes no
   chart and opens no editor — deleting is not navigation to the stock — and says nothing in the rail's note: a note would push the list down under the
   pointer and the next click on the same × would land on the wrong stock. It does NOTHING while a drag or press on a slot is in progress (the gesture holds a source index; Codex P2, PR #320). It CANCELS a quote lookup still running for that stock (`wbCancelLoad`: the slot
   was clicked a moment ago, and when the quote landed it would chart the stock just removed) and drops a stale "every slot is filled" note (a delete makes
   room) — both Codex P2, PR #320. Reached by the hover × (`wbSlotDelClick`) and the Delete / Backspace keys on a
   focused slot. The tab stop stays at this index, which now holds the next stock. Returns whether anything was removed. */
function wbDeleteSlot(i) {
  /* Not while a drag or a press on a slot is in progress: it holds a SOURCE INDEX, and a delete under it compacts the array, so the release would move the
     successor of the deleted stock — a second stock changed by one keypress (Delete or Backspace pressed while still holding the mouse down; Codex P2,
     PR #320). The key is ignored until the gesture ends. */
  if (wbSlotDrag.on || wbSlotPress) return false;
  if (!(i >= 0 && i < WB_SLOTS)) return false;
  /* What the slot held BEFORE an open editor saves its draft. The × on an editor's row removes the stock whose editor is open, and settling saves the draft into
     that very slot — an EMPTIED draft would clear it and leave nothing to delete, so the row stayed as a hole under a stale input (Codex P2, PR #320). The stock to
     remove is the one that was stored, and the row goes whatever the draft says. */
  const before = readWbSticky().syms[i];
  wbSettleEditor();
  const syms = readWbSticky().syms.slice();
  if (!before && !syms[i]) return false;
  const gone = before || syms[i];
  syms.splice(i, 1);
  syms.push('');
  writeWbSticky({ syms });
  wbSlotTouched = null;                /* rows moved: nothing is "the row last tapped" any more */
  wbCancelLoad(gone);                  /* a lookup still running for THIS stock must not chart it after it is gone (Codex P2, PR #320) */
  wbRailNoteClear();                   /* a delete makes room: an "every slot is filled" note still up from a refused push is now false (Codex P2, PR #320) */
  wbSlotClick = { i: -1, at: 0 };
  wbSlotTab = i;
  wbRepaintRail();
  return true;
}
/* ONE delegated listener for every row's ×, not one per button — the same reason the drag is a single `pointerdown` on the rail (per-button listeners cost
   milliseconds apiece in WebKit on a rail that repaints often). The × is a SIBLING of the slot button, never inside it, so a press on it can neither start a
   drag (`wbSlotPointerDown` looks for `.wb-slot`) nor chart or edit the stock it removes. */
function wbSlotDelClick(ev) {
  const x = ev.target && ev.target.closest ? ev.target.closest('.wb-slot-del') : null;
  if (!x) return;
  const row = x.closest('.wb-rail-row');
  /* the ROSTER column's × (a watchlist, owner 2026-11-15) shares the look and this one listener; its row names the stock, not a slot */
  if (x.classList.contains('wb-roster-del')) { if (row && row.dataset.sym) wbRosterRemove(row.dataset.sym); return; }
  const i = row ? Number(row.dataset.slot) : -1;
  if (i >= 0) wbDeleteSlot(i);
}
/* PUSH a symbol into the list at the TOP (owner 2026-10-09, with a screenshot: "put a blank empty space on top of the left column and I will type in a
   symbol and it will just get pushed into the list"). ONE door leads here, the entry box on top of the SYMBOL column (the header Load box was a second
   from 2026-10-08 until the owner took it back on 2026-10-16: it only charts): the new symbol takes slot 0 and everything above the first empty slot
   moves down one place (a slot 0 that is already empty is simply filled). It is `wbInsertSlot(0)`, so the column stays exactly WB_SLOTS long and nothing is dropped; with all 100 filled it
   says so out loud and charts anyway. One ALREADY in the column is LIFTED to the top and its older copy goes (owner 2026-10-09: "if there are duplicates, I
   would just remove the existing or the older one from the list"): the rows above it shift down one place, so nothing is dropped, nothing is left as a hole
   and the column is still exactly WB_SLOTS long; it works on a full column too, since it uses up no empty slot. Any further copy of it lower down (a twin
   an older build could leave) is emptied in place. The save happens BEFORE charting and whether or not the lookup
   succeeds, exactly like a slot commit ("a slot keeps whatever was typed"): a slow or failed quote can neither lose it nor reorder two typed in a row, and
   there is no async step to race. It settles an open editor first (the shift reads what is STORED), ALWAYS repaints (settling closes the editor LOGICALLY
   only, and a failed lookup repaints nothing, so a stale input would stay on screen — Codex P2, PR #317) and scrolls the list back to the top, where the
   symbol is; a push that works also drops a pending note (`wbRailNoteClear`), so the refusal of the symbol before it is not announced over it. The loader
   (`wbLoadSymbol`) and a roster click still write nothing. Returns the slot (always 0 for a symbol already listed), or -1 when every
   slot is filled and the symbol is new. */
function wbPushSymbol(sym) {
  wbSettleEditor();
  const syms = readWbSticky().syms;
  const have = syms.indexOf(sym);
  let open;
  if (have >= 0) {
    const next = syms.slice();
    next.splice(have, 1);
    next.splice(0, 0, sym);
    for (let i = 1; i < next.length; i++) if (next[i] === sym) next[i] = '';
    if (next.some((s, i) => s !== syms[i])) { writeWbSticky({ syms: next }); wbSlotTouched = null; }
    open = 0;
  } else {
    open = wbInsertSlot(0);
    if (open < 0) { wbRailNote('Every slot is filled — charted, not added'); return -1; }
    setWbSlot(open, sym);
  }
  wbRailNoteClear();
  wbSlotClick = { i: -1, at: 0 };
  wbSlotTab = open;
  wbRepaintRail();
  const slots = wbSlotsEl();
  if (slots) slots.scrollTop = 0;
  return open;
}
/* The entry box on top of the SYMBOL column. ONE node for the page's life, re-seated by every renderWbSidebar (the rail is rebuilt from scratch on every
   chart repaint and 60 s poll, and a box that was rebuilt with it would lose what the owner was typing, and their focus). Enter pushes the symbol in and
   charts it, then empties the box and KEEPS focus so the next one can be typed at once; Escape empties it; text that is not a ticker is refused out loud
   and left in the box to correct. The shared WL_SYM_RE decides what a ticker is, here as in every other box. */
let wbEntryNode = null;
function wbEntryInput() {
  if (wbEntryNode) return wbEntryNode;
  const inp = document.createElement('input');
  inp.type = 'text';
  inp.className = 'wb-entry-input';
  inp.maxLength = 24;
  inp.autocomplete = 'off';
  inp.spellcheck = false;
  inp.placeholder = 'Symbol';   /* 'Add symbol' was cut at the 54px column of 2026-10-12; the tooltip and the accessible name say what Enter does */
  inp.setAttribute('aria-label', 'Add a symbol — it is pushed in at the top of the list');
  inp.title = 'Type a symbol and press Enter: it is added at the top of the list, and the rest move down';
  inp.addEventListener('keydown', ev => {
    if (ev.key === 'Escape') { inp.value = ''; ev.preventDefault(); return; }
    if (ev.key !== 'Enter') return;
    ev.preventDefault();
    const sym = inp.value.trim().toUpperCase();
    if (!sym) return;
    if (!wbState) return;
    if (!WL_SYM_RE.test(sym)) { wbRailNote('Not a ticker: ' + sym.slice(0, 12)); return; }
    inp.value = '';
    wbPushSymbol(sym);
    wbLoadSymbol(sym);
    /* the repaint inside wbPushSymbol re-seated this node and dropped its focus: take it back, without moving the page */
    keepPageStill(() => inp.focus({ preventScroll: true }));
  });
  wbEntryNode = inp;
  return inp;
}
/* ── the ROSTER column edits the watchlist it shows (owner 2026-11-15: "Can the watch list also be editable in the stochastic, basically affecting the same
   list, but editing in two places?" … "add and a remove feature, just like the column next to it. specifically for watch lists.") ─────────────────────────
   When the picker shows a WATCHLIST (never the Charts roster, which is a settings file, and never in demo — `wlCanEdit`, the Watchlists panel's own rule),
   the column carries what the SYMBOL column beside it carries: a box under the picker that pushes a ticker in at the TOP of that list (one already on it is
   LIFTED to the top, its older place gone — the SYMBOL column's rule) and charts it, and a × on hover (on a phone, on the row last tapped, armed after
   WB_SLOT_DEL_ARM_MS) or Delete / Backspace on a focused name that takes it OFF the list at once, with no confirm, as there. It is the SAME saved list the
   Watchlists panel draws: every edit is one `wlMutate` (the authoritative read, the change, one version-guarded replace-all), whose repaint redraws both
   places. One roster write at a time (`wlWriting`, the panel's guard); a refusal is said in a note under the picker. */
let wbRosterMsg = '', wbRosterMsgT = 0, wbRosterSaving = 0;
let wbRosterTouched = null;          /* { title, sym, armed } — the row last tapped, for a phone's × (see wbSlotTouched) */
function wbRosterNote(msg) {
  wbRosterMsg = msg;
  clearTimeout(wbRosterMsgT);
  wbRosterMsgT = setTimeout(() => { wbRosterMsg = ''; wbRepaintRail(); }, 4000);
  wbRepaintRail();
}
/* The watchlist the column shows, or null when it shows the Charts roster (read-only) or the page cannot write (demo). */
function wbRosterEditTitle() {
  if (!wlCanEdit()) return null;
  const t = readWbSticky().roster;
  const lists = (wlState.payload && wlState.payload.lists) || [];
  return t !== WB_ROSTER_CHARTS && lists.some(l => l.title === t) ? t : null;
}
async function wbRosterWrite(change, noopMsg) {
  const title = wbRosterEditTitle();
  if (!title) return false;
  if (wlWriting()) { wbRosterNote(WL_SAVING); return false; }
  const lists = (wlState.payload && wlState.payload.lists) || [];
  const idx = lists.findIndex(l => l.title === title);
  let found = true;
  wbRosterSaving++;
  wbRepaintRail();
  let res;
  try {
    /* by index AND title, inside the authoritative read (wlPick): a list renamed or moved meanwhile is refused, never written into another */
    res = await wlMutate(ls => {
      const l = wlPick(ls, idx, title);
      if (!l) { found = false; return false; }
      return change(l);
    });
  } finally { wbRosterSaving--; }
  if (res.ok) { wbRepaintRail(); return true; }
  const msg = res.err || (!found ? 'That list moved or was renamed — reload and try again.' : noopMsg);
  if (msg) wbRosterNote(msg); else wbRepaintRail();
  return false;
}
/* Push in at the top; a ticker already on the list is lifted there (its older place goes). Already first and only once: nothing to write. */
function wbRosterAdd(sym) {
  return wbRosterWrite(l => {
    if (l.symbols[0] === sym && l.symbols.indexOf(sym, 1) < 0) return false;
    l.symbols = [sym].concat(l.symbols.filter(s => s !== sym));
    return true;
  }, '');
}
function wbRosterRemove(sym) {
  if (wbSlotDrag.on || wbSlotPress) return;   /* never mid-gesture, the SYMBOL column's rule */
  const title = wbRosterEditTitle();
  if (!title) return;
  if (wbRosterTouched && wbRosterTouched.sym === sym) wbRosterTouched = null;
  wbRosterWrite(l => {
    const i = l.symbols.indexOf(sym);
    if (i < 0) return false;
    l.symbols.splice(i, 1);
    return true;
  }, sym + ' was already gone from ' + title + '.');
}
/* The box under the picker: ONE node for the page's life, like the SYMBOL column's (the rail is rebuilt on every chart repaint and poll). Enter charts the
   ticker and pushes it in at the top of the list; Escape empties it; text that is not a ticker is refused out loud and left in the box. */
let wbRosterEntryNode = null;
function wbRosterEntryInput() {
  if (wbRosterEntryNode) return wbRosterEntryNode;
  const inp = document.createElement('input');
  inp.type = 'text';
  inp.className = 'wb-entry-input wb-roster-entry';
  inp.maxLength = 24;
  inp.autocomplete = 'off';
  inp.spellcheck = false;
  inp.placeholder = 'Symbol';
  inp.addEventListener('keydown', ev => {
    if (ev.key === 'Escape') { inp.value = ''; ev.preventDefault(); return; }
    if (ev.key !== 'Enter') return;
    ev.preventDefault();
    const sym = inp.value.trim().toUpperCase();
    if (!sym || !wbState) return;
    if (!WL_SYM_RE.test(sym)) { wbRosterNote('Not a ticker: ' + sym.slice(0, 12)); return; }
    if (!wbRosterEditTitle()) return;
    if (wlWriting()) { wbRosterNote(WL_SAVING); return; }   /* the text stays in the box to send again */
    inp.value = '';
    wbRosterAdd(sym);
    wbLoadSymbol(sym);
    keepPageStill(() => inp.focus({ preventScroll: true }));
  });
  wbRosterEntryNode = inp;
  return inp;
}
/* One roster name, as a row with its × when the column can edit (`title`), else the bare button it always was. */
function wbRosterRow(sym, title) {
  const b = wbRailBtn(sym);
  if (!title) return b;
  const row = el('div', 'wb-rail-row wb-roster-row');
  row.dataset.sym = sym;
  b.addEventListener('click', () => {
    const mark = wbRosterTouched = { title, sym, armed: false };
    for (const r of document.querySelectorAll('.wb-rail-roster .wb-rail-row.is-touched')) r.classList.remove('is-touched', 'is-armed');
    const live = [...document.querySelectorAll('.wb-rail-roster .wb-roster-row')].find(r => r.dataset.sym === sym);
    if (live) live.classList.add('is-touched');
    setTimeout(() => {
      if (wbRosterTouched !== mark) return;
      mark.armed = true;
      const r = [...document.querySelectorAll('.wb-rail-roster .wb-roster-row')].find(n => n.dataset.sym === sym);
      if (r) r.classList.add('is-touched', 'is-armed');
    }, WB_SLOT_DEL_ARM_MS);
  });
  b.addEventListener('keydown', ev => {
    if (ev.key !== 'Delete' && ev.key !== 'Backspace') return;
    ev.preventDefault();                 /* Backspace never navigates back */
    if (ev.repeat) return;               /* a held key removes ONE name (the SYMBOL column's Codex P1, PR #320) */
    wbRosterRemove(sym);
  });
  row.appendChild(b);
  const x = el('button', 'wb-slot-del wb-roster-del', '×');
  x.type = 'button';
  x.tabIndex = -1;
  x.title = 'Remove ' + sym + ' from ' + title;
  x.setAttribute('aria-label', 'Remove ' + sym + ' from ' + title);
  row.appendChild(x);
  if (wbRosterTouched && wbRosterTouched.title === title && wbRosterTouched.sym === sym) {
    row.classList.add('is-touched');
    if (wbRosterTouched.armed) row.classList.add('is-armed');
  }
  return row;
}
/* Commit a move and repaint. Focus FOLLOWS the stock when the slot that moved held it (a mouse press
   focuses the button, and the keyboard path is entirely about focus): renderWbSidebar's own restore
   would otherwise put it back on the old INDEX, which now holds a different stock. */
function wbCommitMove(from, to) {
  wbSettleEditor();
  const f = document.activeElement;
  const row = f && f.classList && f.classList.contains('wb-slot') ? f.closest('.wb-rail-row') : null;
  const hadFocus = !!row && Number(row.dataset.slot) === from;
  if (!wbMoveSlot(from, to)) return false;
  wbSlotClick = { i: -1, at: 0 };
  wbSlotTab = to;                      /* Tab comes back to the stock just moved */
  wbRepaintRail();
  if (hadFocus) {
    const nb = document.querySelector('.wb-rail-manual [data-slot="' + to + '"] .wb-slot');
    if (nb) keepPageStill(() => { nb.focus({ preventScroll: true }); nb.scrollIntoView({ block: 'nearest' }); });
  }
  return true;
}
/* The GAP under a pointer: 0..WB_SLOTS, the number of rows whose vertical middle it has passed —
   a drop there inserts BEFORE the row now at that index. Rows are read live, so the list's own
   scroll needs no correction. */
function wbDropGap(y) {
  const slots = wbSlotsEl();
  if (!slots) return -1;
  let gap = 0;
  for (const r of slots.children) {
    if (!r.classList.contains('wb-rail-row')) continue;
    const b = r.getBoundingClientRect();
    if (y > b.top + b.height / 2) gap++; else break;
  }
  return gap;
}
/* The slot a drop at `gap` would leave the dragged stock in: the gap is counted BEFORE the stock
   is lifted out, so a gap below its own row lands one place higher. */
const wbGapToSlot = (from, gap) => (gap > from ? gap - 1 : gap);
/* Paint the drop feedback for the pointer's last position: the insertion marker, and the dimmed
   source row. Recomputes `wbSlotDrag.gap` — -1 when the pointer is outside the list (a drop there
   is a cancel). Safe to call after any repaint of the rail, which is why renderWbSidebar ends
   by calling it. */
function wbSlotDragPaint() {
  const d = wbSlotDrag;
  if (d.marker) { d.marker.remove(); d.marker = null; }
  d.gap = -1;
  const slots = wbSlotsEl();
  if (!d.on || !slots) return;
  const src = slots.querySelector('.wb-rail-row[data-slot="' + d.from + '"]');
  if (src) src.classList.add('wb-dragging');
  const s = slots.getBoundingClientRect();
  if (d.x < s.left - 40 || d.x > s.right + 40 || d.y < s.top - 24 || d.y > s.bottom + 24) return;
  const gap = wbDropGap(d.y);
  d.gap = gap;
  const rows = slots.querySelectorAll('.wb-rail-row');
  const ref = rows[Math.min(gap, rows.length - 1)];
  if (!ref) return;
  const rb = ref.getBoundingClientRect();
  const marker = el('div', 'wb-drop-marker');
  marker.style.top = ((gap >= rows.length ? rb.bottom : rb.top) - s.top + slots.scrollTop - 1) + 'px';
  slots.appendChild(marker);
  d.marker = marker;
}
/* Hold the pointer at the list's top or bottom edge and the LIST scrolls, faster the closer to the
   edge, until it runs out — a stock dragged from slot 3 to slot 60 must be possible in ONE gesture. One rAF loop, running
   only while the pointer sits in an edge zone that can still scroll; every move re-arms it and the
   end of the drag cancels it. */
function wbSlotDragScroll() {
  const d = wbSlotDrag;
  d.raf = 0;
  const slots = wbSlotsEl();
  if (!d.on || !slots) return;
  const s = slots.getBoundingClientRect();
  const up = 1 - Math.min(1, Math.max(0, d.y - s.top) / WB_SLOT_EDGE_PX);
  const down = 1 - Math.min(1, Math.max(0, s.bottom - d.y) / WB_SLOT_EDGE_PX);
  const push = down - up;
  if (!push) return;
  const before = slots.scrollTop;
  const max = Math.max(0, slots.scrollHeight - slots.clientHeight);
  const to = Math.min(max, Math.max(0, before + Math.sign(push) * Math.max(1, Math.round(Math.abs(push) * WB_SLOT_EDGE_MAX_STEP))));
  if (Math.abs(to - before) < 1) return;   /* at the end: stop until the pointer moves again */
  slots.scrollTop = to;
  wbSlotDragPaint();
  d.raf = requestAnimationFrame(wbSlotDragScroll);
}
function wbSlotDragStart(ev, from, sym, btn) {
  const d = wbSlotDrag;
  d.on = true; d.from = from; d.sym = sym; d.btn = btn; d.x = ev.clientX; d.y = ev.clientY; d.gap = -1;
  wbSlotClick = { i: -1, at: 0 };      /* a drag is navigation: it breaks a pending click pair */
  document.body.classList.add('wb-drag-active');
  const ghost = el('div', 'wb-slot-ghost', sym);
  ghost.style.transform = 'translate(' + (ev.clientX + 8) + 'px, ' + (ev.clientY + 8) + 'px)';
  (document.querySelector('.area-charts') || document.body).appendChild(ghost);
  d.ghost = ghost;
}
function wbSlotDragMove(ev) {
  const d = wbSlotDrag;
  if (!d.on) return;
  d.x = ev.clientX; d.y = ev.clientY;
  d.ghost.style.transform = 'translate(' + (ev.clientX + 8) + 'px, ' + (ev.clientY + 8) + 'px)';
  wbSlotDragPaint();
  if (!d.raf) d.raf = requestAnimationFrame(wbSlotDragScroll);
}
function wbSlotDragEnd(ev, cancelled) {
  const d = wbSlotDrag;
  clearTimeout(d.armed);
  cancelAnimationFrame(d.raf); d.raf = 0;
  if (!d.on) return null;
  if (!cancelled) { d.x = ev.clientX; d.y = ev.clientY; }
  wbSlotDragPaint();                      /* the gap under the RELEASE point */
  const from = d.from, gap = cancelled ? -1 : d.gap;
  if (d.marker) d.marker.remove();
  if (d.ghost) d.ghost.remove();
  const src = document.querySelector('.wb-rail-manual .wb-dragging');
  if (src) src.classList.remove('wb-dragging');
  document.body.classList.remove('wb-drag-active');
  const srcBtn = d.btn;
  d.on = false; d.marker = null; d.ghost = null; d.from = -1; d.sym = ''; d.btn = null; d.gap = -1;
  const to = gap < 0 ? -1 : wbGapToSlot(from, gap);
  if (to >= 0 && to !== from) wbCommitMove(from, to);
  /* A release is still delivered as a `click` on the slot BUTTON the press began on, which would CHART
     it. Returned to the caller, which ARMS the guard (wbSlotArmClickGuard) at the moment of the RELEASE:
     Escape cancels the drag at once but the owner may keep holding the mouse for as long as they like,
     and a guard stamped at Escape had expired by the time they let go (Codex P2). Null for a release back
     where it started — a click that wandered a few pixels still charts. */
  return to === from ? null : srcBtn;
}
/* Swallow the ONE click the release of a drag delivers to its source button. The guard names the source
   NODE and is consumed by the first click it meets (see the click handler), so a click on any other slot
   is never eaten; a committed move usually detaches the source button, so no click arrives and the guard
   simply lapses after WB_SLOT_DRAG_CLICK_MS. Stamped AFTER the commit's repaint (the caller runs this
   once wbSlotDragEnd has returned), so a slow repaint does not eat the window. */
function wbSlotArmClickGuard(btn) {
  if (!btn) return;
  wbSlotDragClickBtn = btn;
  wbSlotDragClickAt = Date.now();
}
/* Pointer wiring for the filled slots — ONE delegated listener on the rail, not one per button.
   Kept off the slot's click handler entirely: a drag only begins after WB_SLOT_DRAG_SLOP of movement
   (or a rested finger), so click-to-chart and the double-click-to-edit pair are untouched.
   DELEGATED ON PURPOSE, and measured: a `pointerdown` listener added to each filled button cost
   ~5ms apiece in WebKit (8 filled slots took a rail repaint from 8ms to 50ms), and this rail repaints
   on every animation frame of a chart drag and on every poll — it also pushed the double-click's
   second click past WB_SLOT_DBL_MS on a slow machine. The rail element itself is never rebuilt, only
   its contents, so a single listener on it survives every repaint. */
/* The press in progress, or null: { pid, btn, from, sym, startX, startY, touch }. Module state
   with PERMANENT window listeners (below) instead of four listeners added and removed on every press: in
   WebKit each listener add cost ~5ms, which put ~20ms on every plain click and tipped S45's slow
   double-click over its pairing window on a slow machine. */
let wbSlotPress = null;
function wbSlotPressEnd() {
  clearTimeout(wbSlotDrag.armed);
  const p = wbSlotPress;
  wbSlotPress = null;
  if (!p) return;
  p.btn.classList.remove('wb-armed');
}
function wbSlotPointerDown(ev) {
  if (ev.button != null && ev.button !== 0) return;
  const btn = ev.target && ev.target.closest ? ev.target.closest('.wb-slot') : null;
  if (!btn || wbSlotDrag.on) return;
  const row = btn.closest('.wb-rail-row');
  const symEl = btn.querySelector('.wb-side-sym');
  const from = row ? Number(row.dataset.slot) : -1;
  const sym = symEl ? symEl.textContent : '';
  /* An EMPTY slot has nothing to pick up. Anything else — even text that is not a ticker — can be
     moved, since the owner may want to put it somewhere before correcting it. */
  if (!(from >= 0) || !sym) return;
  wbSlotPressEnd();                                  /* a stale press (its pointerup was lost) is replaced, never joined */
  const touch = ev.pointerType === 'touch';
  /* The gesture belongs to THIS pointer (`pid`). A hybrid device also fires hover moves from a mouse (and
     the browser fakes one after a layout change), and one landing mid-hold read as a far-away move that
     cancelled a resting finger before it armed — found by S64's touch step on iPhone's WebKit. */
  wbSlotPress = { pid: ev.pointerId, btn, from, sym, startX: ev.clientX, startY: ev.clientY, touch };
  /* A finger must rest WB_SLOT_TOUCH_ARM_MS before it can drag, so a swipe over the list scrolls it. */
  if (touch) wbSlotDrag.armed = setTimeout(() => btn.classList.add('wb-armed'), WB_SLOT_TOUCH_ARM_MS);
  /* NOTHING cancels the browser's pan any more (owner 2026-10-25, design.md → iPhone and iPad: never cancel touchmove, never `touch-action: none`). Until then a
     non-passive window `touchmove` called preventDefault while the slot was armed (touch-action is fixed
     when the finger goes down, so `.wb-armed` alone cannot stop a pan already allowed). Without it a real
     phone pans on the first move after the rest and ends the press with a pointercancel, which changes
     nothing: on a phone a stock is moved with the entry box, Insert and the ×, not by dragging. */
}
function wbSlotPointerMove(e) {
  const p = wbSlotPress;
  if (!p || e.pointerId !== p.pid) return;
  /* Cancelled by Escape: the press stays alive only to see the physical RELEASE, so its click can still be
     swallowed however long the owner holds on. It must not start another drag, and a mouse that was
     released outside the window ends it. */
  if (p.dead) { if (!p.touch && e.buttons === 0) wbSlotPressEnd(); return; }
  /* A mouse button released OUTSIDE the window never delivers its pointerup, so the press would outlive
     it and a later plain mouse move would start a drag with nothing held. A mouse (or pen) move with no
     button down ends the gesture. */
  if (!p.touch && e.buttons === 0) { wbSlotDragEnd(e, true); wbSlotPressEnd(); return; }
  if (wbSlotDrag.on) { wbSlotDragMove(e); return; }
  if (Math.hypot(e.clientX - p.startX, e.clientY - p.startY) <= WB_SLOT_DRAG_SLOP) return;
  if (p.touch && !p.btn.classList.contains('wb-armed')) { wbSlotPressEnd(); return; }
  try { p.btn.setPointerCapture(p.pid); } catch { /* the drag runs on window listeners; capture is a courtesy */ }
  wbSlotDragStart(e, p.from, p.sym, p.btn);
  wbSlotDragMove(e);
}
function wbSlotPointerUp(e) {
  const p = wbSlotPress;
  if (!p || e.pointerId !== p.pid) return;
  const guard = wbSlotDragEnd(e, false) || p.pendingGuard;
  wbSlotPressEnd();
  wbSlotArmClickGuard(guard);
}
function wbSlotPointerCancel(e) {
  const p = wbSlotPress;
  if (!p || e.pointerId !== p.pid) return;
  wbSlotDragEnd(e, true);
  wbSlotPressEnd();
}
function wbSlotPressKey(e) {
  const p = wbSlotPress;
  if (!p || p.dead || e.key !== 'Escape') return;
  if (!wbSlotDrag.on) { wbSlotPressEnd(); return; }       /* a press that never became a drag: nothing to keep */
  p.pendingGuard = wbSlotDragEnd(e, true);                /* the drag ends NOW; its click is swallowed when the button comes up */
  p.dead = true;
}
{
  const rail = document.getElementById('wbSidebar');
  if (rail) rail.addEventListener('pointerdown', wbSlotPointerDown);
  if (rail) rail.addEventListener('click', wbSlotDelClick);
  window.addEventListener('pointermove', wbSlotPointerMove);
  window.addEventListener('pointerup', wbSlotPointerUp);
  window.addEventListener('pointercancel', wbSlotPointerCancel);
  window.addEventListener('keydown', wbSlotPressKey);
}

function wbSlotRow(i, sym, data) {
  const row = el('div', 'wb-rail-row');
  row.dataset.slot = String(i);

  if (i === wbEditSlot) {
    const inp = document.createElement('input');
    inp.type = 'text';
    inp.className = 'wb-slot-input';
    /* NOT the validator's 10: maxLength caps the RAW value before any handler
       runs, so a 10-cap truncates a pasted " ABCDEFGHIJ " to nine characters —
       which can be a real but DIFFERENT instrument. WL_SYM_RE stays the
       authority after trimming. */
    inp.maxLength = 24;
    inp.autocomplete = 'off';
    inp.spellcheck = false;
    inp.setAttribute('aria-label', 'Symbol slot ' + (i + 1));
    inp.value = wbEditDraft;
    inp.addEventListener('input', () => { wbEditDraft = inp.value; });
    /* This input's outcome, once the owner has decided it. Enter saved, Escape
       abandoned — either way the deferred blur below must not act a second time,
       or Escape's abandon would be undone by a blur that saves. */
    let settled = false;
    const save = () => { const next = inp.value.trim().toUpperCase(); setWbSlot(i, next); return next; };
    /* Close THIS ROW ONLY, swapping its input back for a button, instead of
       rebuilding the whole rail. That is not a micro-optimisation, it is the fix
       for a failure that only appears on a slower machine (CI, all three
       viewports): a blur commit is deferred a tick, and if that tick lands
       BEFORE the pending click is delivered, a full rebuild detaches the button
       the owner is mid-click on and the click event is never dispatched at all.
       The result was no editor anywhere — clicking from one slot's editor to
       another simply did nothing. Replacing one row leaves every other node,
       including the one being clicked, exactly where it was. */
    const closeRow = () => {
      const row = document.querySelector('.wb-rail-manual [data-slot="' + i + '"]');
      if (!row || !row.parentNode) return;
      /* Carry FOCUS onto the button that replaces the input. A keyboard user
         pressing Enter here would otherwise be dropped to the document the
         moment their edit succeeded — and this column is a single tab stop, so
         Arrow and F2 stay dead until they tab all the way back in (Codex P2).
         renderWbSidebar's own restore cannot cover this: it snapshots a focused
         `.wb-slot` BUTTON, and what is focused at this instant is the INPUT. */
      const hadIt = row.contains(document.activeElement);
      row.parentNode.replaceChild(wbSlotRow(i, readWbSticky().syms[i] || '', data), row);
      if (!hadIt) return;
      const btn = document.querySelector('.wb-rail-manual [data-slot="' + i + '"] .wb-slot');
      if (btn) keepPageStill(() => btn.focus({ preventScroll: true }));
    };
    /* ENTER: save, close, and chart. Charting is a SEPARATE act from saving, and
       the save happens either way — the owner chose that a slot keeps whatever
       they typed even when it does not resolve, so a bad entry is never
       discarded or rewritten. Blur does NOT chart (see below): the owner who
       clicked away has moved on, and charting behind them fights the click. */
    wbEditorSettle = () => {
      if (settled || wbEditSlot !== i) return;
      settled = true;                       /* the deferred blur below now does nothing */
      save();                               /* the same save Enter and blur make; no charting — attention has moved */
      wbEditSlot = -1; wbEditDraft = '';
    };
    const commit = () => {
      if (settled || wbEditSlot !== i) return;
      settled = true;
      const next = save();
      wbEditSlot = -1; wbEditDraft = '';
      /* Close the row BEFORE charting, always, and never depend on the lookup to
         repaint. wbLoadSymbol is async and only repaints VIA wbPick on success,
         so leaving the input up while it runs left a logically-settled editor on
         screen whose handlers reject every later Enter, Escape and blur — inert
         until something else happened to repaint. Demo mode, a no-data reply and
         an unreachable proxy all take that path, so this was reachable simply by
         typing a ticker under `?demo=1` (Codex P2). */
      closeRow();
      if (next && WL_SYM_RE.test(next)) wbLoadSymbol(next);
    };
    inp.addEventListener('keydown', ev => {
      if (ev.key === 'Enter') { ev.preventDefault(); commit(); }
      else if (ev.key === 'Escape') {              /* abandon, keep what was stored */
        ev.preventDefault();
        settled = true;
        wbEditSlot = -1; wbEditDraft = '';
        renderWbSidebar(data);
        /* Same reason as closeRow above: the render finds no input to restore
           focus to, because Escape just removed the only one. Put the owner back
           on the slot they were editing rather than on the document. */
        const btn = document.querySelector('.wb-rail-manual [data-slot="' + i + '"] .wb-slot');
        if (btn) keepPageStill(() => btn.focus({ preventScroll: true }));
      }
    });
    /* Blur keeps what was typed — clicking away from a half-typed slot must not
       silently drop it. Deferred a tick, because the interesting cases all
       resolve in the task AFTER the blur, and there are THREE of them. Telling
       them apart is the whole job here; treating any two alike loses data or
       fights the owner, and both mistakes were measured on the way to this.

       1. The input is STILL CONNECTED — an ordinary blur. The owner clicked the
          chart, or tabbed away. Commit normally.
       2. DETACHED and this slot is STILL the one being edited — a repaint the
          owner did not cause. renderWbSidebar tears the input out, which FIRES
          BLUR, so renderCharts (every animation frame of a chart drag, every 60s
          poll) would otherwise save half a ticker, chart it and close the editor
          mid-word. A newer input already holds the draft and the focus, so this
          stale closure must do NOTHING. The wbEditSlot guard inside commit
          cannot see this case — the slot is still open and this closure still
          names it, so the guard passes.
       3. DETACHED and ANOTHER slot is now being edited — the owner clicked
          straight from this slot to that one, and that slot's openEditor
          re-rendered before this timer ran. Save what was typed, but do NOT
          chart it: their attention has moved, and charting an abandoned slot
          would fight the click they just made. Case 3 is why the isConnected
          check alone is not enough — it reads like case 2 and is the opposite,
          and clicking slot to slot is ordinary use, not an edge case. */
    inp.addEventListener('blur', () => {
      setTimeout(() => {
        if (settled) return;
        if (inp.isConnected) {          /* case 1 — an ordinary blur */
          settled = true;
          save();
          wbEditSlot = -1; wbEditDraft = '';
          closeRow();
          return;
        }
        if (wbEditSlot === i) {
          /* Case 2 — this slot is still the one being edited, so a repaint tore
             the input out. But a repaint that PRESERVED focus and one caused by
             navigation that TOOK focus look identical from here, and they are
             opposites (Codex P2). renderWbSidebar only restores focus when the
             dying input had it, so the live input for this slot holding focus is
             exactly the "background repaint" case: leave it alone. If focus went
             elsewhere — the owner clicked an already-loaded roster name, which
             repaints synchronously — this is a real blur, and treating it as a
             repaint left the draft unwritten and lost on the next reload. */
          const live = document.querySelector('.wb-rail-manual [data-slot="' + i + '"] .wb-slot-input');
          if (live && document.activeElement === live) return;
          settled = true;
          save();
          wbEditSlot = -1; wbEditDraft = '';
          closeRow();
          return;
        }
        settled = true;                 /* case 3 — another slot took over */
        save();
        closeRow();
      }, 0);
    });
    row.appendChild(inp);
    /* A stored stock can be removed from its own EDITOR too (Codex P2, PR #320). A stored value that fails WL_SYM_RE (`!!`, a typo a slot keeps) opens its editor on
       the FIRST tap — there is nothing to chart — and that replaces the row the touched-row × lived on, so on a phone the only way out was to empty the text, which
       leaves a hole. Same overlay, same delegated click handler (`wbSlotDelClick`), and the same arming: not tappable for WB_SLOT_DEL_ARM_MS, because the second tap
       of a double-tap lands exactly here. `mousedown` is cancelled so the press cannot blur the input — a blur closes and REPLACES this row before the click lands, and
       the click would never be delivered. An empty slot has nothing to remove. */
    if (sym) {
      const x = el('button', 'wb-slot-del wb-slot-del--edit', '×');
      x.type = 'button';
      x.tabIndex = -1;
      x.title = 'Remove ' + sym;
      x.setAttribute('aria-label', 'Remove ' + sym + ' from the list');
      x.addEventListener('mousedown', ev => ev.preventDefault());
      setTimeout(() => x.classList.add('is-armed'), WB_SLOT_DEL_ARM_MS);
      row.appendChild(x);
      inp.classList.add('has-del');
    }
    return row;
  }

  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'wb-side-btn wb-slot' + (sym ? '' : ' wb-slot--empty');
  /* ROVING TAB STOP: the column is ONE tab stop, not a hundred (Codex P2).
     Native buttons are all tabbable by default, and this column precedes the
     roster in DOM order, so a keyboard user faced up to 100 Tab presses just to
     reach the ROSTER — and reaching a deep slot was no better, which made F2
     largely theoretical. Only `wbSlotTab` is reachable by Tab; Arrow keys, Home
     and End move within the list, and each move carries the tab stop with it.
     This is the standard listbox/toolbar pattern and the same reasoning the
     project already applies to keyboard parity: a slot only a mouse can reach is
     not a slot everyone has. */
  b.tabIndex = i === wbSlotTab ? 0 : -1;
  b.setAttribute('aria-current', String(!!sym && sym === wbState.sym));
  b.setAttribute('aria-label', sym ? sym + ' — slot ' + (i + 1) : 'Empty slot ' + (i + 1));
  /* Where the edit gesture is stated. It belongs in `title` rather than the
     aria-label: a screen reader would otherwise read the same hint on all 100
     rows, and the label's job is to say WHICH slot this is. */
  /* A slot holding an unresolvable draft says so, and says the gesture that
     reaches it — which is a SINGLE click there, not a double, since there is
     nothing to chart. */
  const chartable = !!sym && WL_SYM_RE.test(sym);
  b.title = !sym ? 'Empty slot — click to fill'
    : chartable ? sym + ' — double-click or F2 to edit; drag or Alt+↑/↓ to move; Delete to remove'
    : sym + ' — not a ticker; click to correct; drag or Alt+↑/↓ to move; Delete to remove';
  b.appendChild(el('span', 'wb-side-sym' + wbSymTier(sym), sym || ''));

  const openEditor = () => {
    /* An edit ENDS any pending pair. Otherwise: click an empty slot (which
       records this click), type a ticker, commit it — and the very next click on
       the now-filled row is read as the second half of that original pair, so it
       reopens the editor instead of charting (Codex P2). The editor lifecycle is
       navigation too. */
    wbSlotClick = { i: -1, at: 0 };
    setWbSlotTab(i);                    /* editing a slot IS working it, whatever route got here: F2 on the untouched initial stop never passes the click handler's setWbSlotTab, and the + would not know (Codex P2, PR #316) */
    wbEditSlot = i;
    wbEditDraft = sym || '';
    renderWbSidebar(data);
    /* preventScroll: the rail repaints on the 60s poll and a plain focus()
       would yank an owner who had scrolled elsewhere back to the charts —
       1684px, measured on falsification. setSelectionRange rather than
       select() because it selects the same text under a narrower contract;
       neither takes a preventScroll option, which is what keepPageStill is
       for. (Shared with the "open a slot" path: wbFocusSlotEditor.) */
    wbFocusSlotEditor(i);
  };

  b.addEventListener('click', ev => {
    /* The release that ends a DRAG is still delivered as a click on the slot the press began on; it is
       not one (see wbDragEnd). A wandering click that came back to its own place is let through. */
    if (b === wbSlotDragClickBtn) {
      const fresh = Date.now() - wbSlotDragClickAt < WB_SLOT_DRAG_CLICK_MS;
      wbSlotDragClickBtn = null;            /* one-shot: the next click on this slot is a real one */
      if (fresh) return;
    }
    const now = Date.now();
    /* POINTER clicks pair; keyboard ones never do. Enter/Space on a focused
       button fires a synthetic click with detail 0, so two activations inside
       the window — or Enter simply auto-repeating while held — were read as a
       double-click and opened the editor. That contradicts F2 being THE keyboard
       edit gesture, and makes an ordinary repeated activation silently editable
       (Codex P2). */
    const byPointer = ev.detail > 0;
    /* Keyed by slot INDEX, not by this node: charting rebuilds the rail, so the
       second click of a pair usually lands on a REPLACEMENT button. That is
       exactly the case a `dblclick` listener cannot see.
       Running this on `click` and not on `pointerdown` is deliberate. A
       pointerdown version was built while chasing the CI failure above and is
       REJECTED: it could not be falsified in any case once `closeRow` stopped
       the blur from rebuilding the rail, and unlike an inert guard it changes
       real behaviour — acting on press rather than release removes the
       press-drag-away-to-cancel affordance every button has, and its
       preventDefault suppresses focus. Unproven complexity that alters
       interaction is worse than none. */
    const again = byPointer && wbSlotClick.i === i && now - wbSlotClick.at <= WB_SLOT_DBL_MS;
    /* BOTH halves must be pointer clicks, so a keyboard activation neither
       starts a pair nor continues one. Gating only the check above was half a
       fix (Codex P2, round 5): the synthetic keyboard click still RECORDED
       itself, so pressing Enter on a filled slot and then clicking it within the
       window opened the editor instead of charting. A keyboard activation is
       navigation like any other, so it also breaks a pair already pending. */
    wbSlotClick = byPointer ? { i, at: now } : { i: -1, at: 0 };
    setWbSlotTab(i);                    /* Tab comes back to the slot last worked on */
    /* Mark the row as the one last tapped — IN PLACE, because tapping a stock that cannot be charted repaints nothing, so the class has to be moved by hand. The
       state (`wbSlotTouched`) rebuilds it on every later repaint. */
    if (sym) {
      const mark = wbSlotTouched = { i, sym, armed: false };
      for (const r of document.querySelectorAll('.wb-rail-manual .wb-rail-row.is-touched')) r.classList.remove('is-touched', 'is-armed');
      row.classList.add('is-touched');
      /* Armed only if this is STILL the touched row when the edit window is over: a re-index (push, delete, move) nulls the state, and another tap replaces it. */
      setTimeout(() => {
        if (wbSlotTouched !== mark) return;
        mark.armed = true;
        const r = document.querySelector('.wb-rail-manual .wb-rail-row.is-touched');
        if (r) r.classList.add('is-armed');
      }, WB_SLOT_DEL_ARM_MS);
    }
    /* NOTHING CHARTABLE ⇒ open the editor. An empty slot has nothing to chart,
       and neither does one holding a draft that fails WL_SYM_RE — a slot keeps
       whatever was typed even when it does not resolve (owner ruling), so `!!`
       is a state the owner can reach and then click. Charting it anyway sent
       quote-proxy a value the client already knew was not a ticker, while the
       Enter path and the restore queue both declined it (Codex P2, round 6).
       Opening the editor is also the useful answer rather than merely the cheap
       one: it puts the bad text in front of them, selected, to correct. */
    if (again || !chartable) { openEditor(); return; }
    wbLoadSymbol(sym);
  });
  /* F2 is the KEYBOARD path to the editor, and it is not a nicety: a
     double-click is pointer-only, and Enter/Space on a focused button fires
     `click`, which CHARTS a filled slot rather than editing it — so without
     this a filled slot could only ever be changed with a mouse. Same rule the
     watchlist tiles follow with Delete/Backspace: an edit only a mouse can
     reach is not an edit everyone has. F2 because that is the conventional
     edit-in-place key (spreadsheets, file managers), and because every other
     plausible key already means something here. An EMPTY slot needs no
     shortcut — its plain click opens the editor already. */
  b.addEventListener('keydown', ev => {
    if (ev.key === 'F2') { ev.preventDefault(); openEditor(); return; }
    /* Keyboard parity for the drag (an arrangement only a mouse can make is not one everyone can):
       Alt+Up / Alt+Down move this stock one place; Insert opens a slot above this row and puts the
       caret in it — the only way to push one in BETWEEN stocks; the entry box on top of the column pushes one in at the TOP, wbPushSymbol). */
    if (ev.altKey && (ev.key === 'ArrowUp' || ev.key === 'ArrowDown')) {
      ev.preventDefault();
      if (sym) wbCommitMove(i, ev.key === 'ArrowUp' ? i - 1 : i + 1);
      return;
    }
    if (ev.key === 'Insert') { ev.preventDefault(); wbInsertAndEdit(i); return; }
    /* Delete / Backspace remove this stock (owner 2026-10-10) — the keyboard path to the hover ×, and the same keys the watchlist tiles use. preventDefault so
       Backspace never navigates back. An EMPTY slot has nothing to remove: the key is simply left alone there. */
    if (ev.key === 'Delete' || ev.key === 'Backspace') {
      /* Prevented BEFORE the empty-slot check: a browser that maps Backspace on a non-editable control to history navigation would otherwise leave the dashboard
         on an empty slot, where the key is a no-op (Codex P2, PR #320). */
      ev.preventDefault();
      if (!sym) return;
      /* ONE physical keypress deletes AT MOST ONE stock. A held key auto-repeats `keydown`, the delete repaints the rail and puts focus back on the same index, so
         every repeat would land on the successor and erase the list stock by stock, with no confirmation and no Undo (Codex P1, PR #320). Same rule the dialogs
         apply to Escape. */
      if (!ev.repeat) wbDeleteSlot(i);
      return;
    }
    /* Arrow/Home/End move the roving stop. Focus is applied WITHOUT scrolling
       the page, the same rule everything else in this rail follows; the slot is
       brought into view inside its own scroller instead. */
    const to = ev.key === 'ArrowDown' ? i + 1
      : ev.key === 'ArrowUp' ? i - 1
      : ev.key === 'Home' ? 0
      : ev.key === 'End' ? WB_SLOTS - 1
      : -1;
    if (to < 0 || to >= WB_SLOTS) return;
    ev.preventDefault();
    setWbSlotTab(to);
    const next = document.querySelector('.wb-rail-manual [data-slot="' + to + '"] .wb-slot');
    if (!next) return;
    keepPageStill(() => {
      next.focus({ preventScroll: true });
      next.scrollIntoView({ block: 'nearest' });
    });
  });
  row.appendChild(b);
  /* The × that removes this stock (owner 2026-10-10). A SIBLING of the slot button, after it, shown only on hover / focus (and, where there is no hover, on
     the row last tapped — `wbSlotTouched`, see .wb-slot-del), out of the tab order (the column is ONE tab stop; the keyboard path is Delete / Backspace on the slot) and without
     a listener of its own (`wbSlotDelClick` is delegated on the rail). An EMPTY slot has nothing to remove and gets none. */
  if (sym) {
    const x = el('button', 'wb-slot-del', '×');
    x.type = 'button';
    x.tabIndex = -1;
    x.title = 'Remove ' + sym;
    x.setAttribute('aria-label', 'Remove ' + sym + ' from the list');
    row.appendChild(x);
    if (wbSlotTouched && wbSlotTouched.i === i && wbSlotTouched.sym === sym) {
      row.classList.add('is-touched');
      if (wbSlotTouched.armed) row.classList.add('is-armed');
    }
  }
  return row;
}

function renderWbSidebar(data) {
  const nav = document.getElementById('wbSidebar');
  /* Focus and caret belong to the live node, so unlike the draft text they
     cannot be held in module state — they are read off the OUTGOING input here
     and reapplied to the incoming one at the end. Without this, typing in the
     rail is interrupted by any repaint the owner did not cause: a chart drag
     rebuilds this rail every animation frame, and the feed poll every 60s. */
  const dying = nav.querySelector('.wb-slot-input');
  const hadFocus = !!dying && document.activeElement === dying;
  /* The ENTRY box is one node that outlives every rebuild (see wbEntryInput), so what is lost on a repaint is its FOCUS and caret, not its text. */
  const entryHadFocus = !!wbEntryNode && document.activeElement === wbEntryNode;
  const entrySel = entryHadFocus ? { start: wbEntryNode.selectionStart, end: wbEntryNode.selectionEnd } : null;
  const rEntryHadFocus = !!wbRosterEntryNode && document.activeElement === wbRosterEntryNode;
  const rEntrySel = rEntryHadFocus ? { start: wbRosterEntryNode.selectionStart, end: wbRosterEntryNode.selectionEnd } : null;
  /* The ROSTER column scrolls too and is rebuilt here: removing a name low in a long list must not throw it back to the top. A focused name is kept by its
     ticker, or — when that name was just removed — by its place, so Delete pressed again takes the next one. */
  const dyingRoster = nav.querySelector('.wb-rail-roster');
  const rosterScroll = dyingRoster ? dyingRoster.scrollTop : 0;
  const ae = document.activeElement;
  const dyingRosterBtn = ae && ae.classList && ae.classList.contains('wb-side-btn') && dyingRoster && dyingRoster.contains(ae)
    ? { sym: ae.closest('.wb-roster-row') ? ae.closest('.wb-roster-row').dataset.sym : null,
        at: [...dyingRoster.querySelectorAll('.wb-side-btn')].indexOf(ae) }
    : null;
  /* The SLOT LIST'S SCROLL POSITION, for the same reason and with the same
     force as the caret above. `.wb-slots` is rebuilt from scratch here, so its
     scrollTop resets to 0 — and this rail repaints on every animation frame of
     a chart drag and every 60s feed poll, so an owner who scrolled down to slot
     60 is yanked back to slot 1 by a repaint they did not cause. It also breaks
     the gesture outright: a double-click's first click opens the editor, which
     re-renders and scrolls the list away underneath the second click, so the
     editor lands on a DIFFERENT slot than the one that was clicked (measured:
     clicking slot 30 opened slot 28). Same class as focus({preventScroll}) —
     preserving editing state must not move what the owner is looking at. */
  const dyingSlots = nav.querySelector('.wb-slots');
  const slotScroll = dyingSlots ? dyingSlots.scrollTop : 0;
  /* The POSITIONS column scrolls too (a long portfolio, or the 220px stacked rail), and it is rebuilt here like everything else: clicking a holding low in the
     list repaints through wbPick and would otherwise throw it back to the first row (Codex P2, PR #325). */
  const dyingPos = nav.querySelector('.wb-rail-pos');
  const posScroll = dyingPos ? dyingPos.scrollTop : 0;
  /* A focused holding is preserved like a focused slot: Enter or Space on it charts it, wbPick rebuilds the rail, and the button that held focus is gone (Codex P2,
     PR #325). Keyed by the holding's own name, not its index — rows are re-sorted from the accounts on every paint. */
  const dyingPosKey = document.activeElement && document.activeElement.classList
    && document.activeElement.classList.contains('wb-pos-btn') && nav.contains(document.activeElement)
    ? document.activeElement.dataset.pkey : null;
  /* A focused slot BUTTON is preserved the same way the input is, and for a
     sharper reason: charting from the keyboard (Enter/Space on a filled slot)
     runs synchronously into wbPick, whose render removes the very button that
     was focused. Nothing then held focus, so it fell to the document and the
     roving Arrow keys and F2 stopped responding until the owner tabbed all the
     way back into the rail — which is the column's only tab stop, so that is a
     long way back (Codex P2). Charting a slot must not cost you your place. */
  const dyingBtn = document.activeElement && document.activeElement.classList
    && document.activeElement.classList.contains('wb-slot')
    && nav.contains(document.activeElement)
    ? document.activeElement.closest('.wb-rail-row').dataset.slot : null;
  /* The WHOLE selection, not just its start. Restoring a collapsed caret would
     silently drop a range the owner had selected, so their next keystroke would
     INSERT where it should REPLACE (Codex P2) — a repaint they did not cause
     quietly changing what typing does. */
  const selRange = dying
    ? { start: dying.selectionStart, end: dying.selectionEnd, dir: dying.selectionDirection }
    : null;
  while (nav.firstChild) nav.removeChild(nav.firstChild);

  /* `lists` stays — the ROSTER picker below is built from it. What went is the
     by-symbol Map of every watchlist ROW that used to sit beside it: it existed
     solely to source a day-% for names the charts sweep does not carry, and the
     day-% is gone. renderCharts rebuilds this rail on every animation frame of a
     chart drag, so leaving it would have scanned every row of every list and
     allocated a Map per frame for a feature that no longer renders (Codex P3). */
  const lists = (wlState.payload && wlState.payload.lists) || [];
  /* THREE columns since 2026-10-12 (POSITIONS | SYMBOL | ROSTER), each with ONE head row of the same height, so the positions label, the entry box and the roster picker sit on the same line. Two columns until then: the entry box (left) and the roster picker (right) sit on the same line (owner
     2026-10-09, with a screenshot: "align everything nicely so that the radar will line up with the second column and not expand the two
     columns"). The picker used to be a FULL-WIDTH header over both columns (Codex P2, 2026-08-25: inside a 68px column its collapsed label had ~45px
     of text room, so the longer list names truncated); it is the roster column's head again and a name that does not fit is cut with an ellipsis,
     the whole name staying in its tooltip and in the open menu. No SYMBOL / ROSTER title rows: the entry box says what the left column takes and the
     picker names the list in the right one. */
  const cols = el('div', 'wb-rail-cols');
  const column = (cls) => { const c = el('div', 'wb-rail-col ' + cls); cols.appendChild(c); return c; };
  nav.appendChild(cols);

  /* ── column 0 — positions (read-only; see wbPositionsState) ────────────── */
  const posState = wbPositionsState();
  const pos = column('wb-rail-pos');
  pos.setAttribute('role', 'group');
  pos.setAttribute('aria-label', 'Open positions');
  const pHead = el('div', 'wb-rail-head');
  const pName = el('div', 'wb-rail-posname', 'Positions');
  pName.title = 'Open positions — click one to chart it; an option charts its underlying';
  pHead.appendChild(pName);
  pos.appendChild(pHead);
  if (posState.note) pos.appendChild(el('p', 'wb-rail-empty', posState.note));
  for (const d of posState.list) pos.appendChild(wbPosBtn(d));

  /* ── column A — symbol ─────────────────────────────────────────────────── */
  /* The entry box, then 100
     PERMANENT SLOTS the owner edits in place (owner ruling 2026-08-26: "I want
     every item in the list to be editable... the 100 entries, filled or empty is
     permanent"). A slot is still filled by typing into it and cleared by
     emptying it, and nothing ever reflows; the entry box on top (owner
     2026-10-09) is a blank space the owner types a NEW symbol into, which is
     pushed into the list at the top — see wbPushSymbol. Only this LEFT column
     changed; the roster column beside it mirrors the watchlists. */
  const manual = column('wb-rail-manual');
  const mHead = el('div', 'wb-rail-head');
  mHead.appendChild(wbEntryInput());
  manual.appendChild(mHead);

  /* NO ACTIVE row any more (owner 2026-10-09, with a screenshot of HOOD drawn twice under the entry box: "now I'm seeing double entries. We remove one"):
     it stated the charted symbol (owner 2026-08-26), but every push puts that symbol in slot 0, so the row repeated the first slot on every push. The
     charted symbol is still marked where it stands — `aria-current` and a background on its slot and on its roster name — and the pane header names it. */
  if (wbRailMsg) {
    const note = el('p', 'wb-rail-empty', wbRailMsg);
    note.setAttribute('role', 'status');
    manual.appendChild(note);
  }

  /* The 100 slots scroll on their OWN, beneath a fixed entry-box head —
     "the list has 100 slots accessible via scroll just for the list". Putting
     the scroller on the column instead would carry the header away with it. */
  const slots = el('div', 'wb-slots');
  const stored = readWbSticky().syms;
  for (let i = 0; i < WB_SLOTS; i++) slots.appendChild(wbSlotRow(i, stored[i] || '', data));
  manual.appendChild(slots);

  /* ── column B — roster ─────────────────────────────────────────────────── */
  const roster = column('wb-rail-roster');
  const rHead = el('div', 'wb-rail-head');
  const sel = document.createElement('select');
  sel.className = 'wb-rail-pick';
  sel.setAttribute('aria-label', 'Symbol list to show');
  const opt = (value, label) => { const o = document.createElement('option'); o.value = value; o.textContent = label; sel.appendChild(o); };
  opt(WB_ROSTER_CHARTS, 'Charts roster');
  for (const l of lists) opt(l.title, l.title);
  /* Validated against the lists that EXIST, not trusted: a saved title can be
     renamed or deleted from the Watchlists panel between sessions, and an
     unmatched value would leave the picker showing nothing selected above an
     empty column with no way to tell why. */
  const savedRoster = readWbSticky().roster;
  const valid = savedRoster === WB_ROSTER_CHARTS || lists.some(l => l.title === savedRoster);
  sel.value = valid ? savedRoster : WB_ROSTER_CHARTS;
  /* The picker sits in the roster column's own head, so a long list name is cut
     (see .wb-rail-pick) and this tooltip is how it is read in full without
     opening the menu; a list the OWNER creates has no length limit either.
     Set from the SELECTED OPTION's text, never from `sel.value`, because the
     charts entry's value is the WB_ROSTER_CHARTS sentinel (a NUL-prefixed
     token) and would show the owner an internal string instead of a list
     name — verified in the browser, where it renders "Charts roster". */
  sel.title = (sel.selectedOptions[0] && sel.selectedOptions[0].textContent) || '';
  sel.addEventListener('change', () => {
    writeWbSticky({ roster: sel.value });
    renderWbSidebar(data);
  });
  rHead.appendChild(sel);
  /* a watchlist the page can write gets the SYMBOL column's two edits (owner 2026-11-15); see wbRosterEditTitle */
  const editTitle = wbRosterEditTitle();
  if (editTitle) {
    const box = wbRosterEntryInput();
    box.setAttribute('aria-label', 'Add a symbol to ' + editTitle + ' — it is pushed in at the top of that watchlist');
    box.title = 'Type a symbol and press Enter: it is added at the top of ' + editTitle + ' (the same list as in the Watchlists panel)';
    rHead.appendChild(box);
  }
  roster.appendChild(rHead);
  if (editTitle && (wbRosterMsg || wbRosterSaving)) {
    const note = el('p', 'wb-rail-empty', wbRosterMsg || 'Saving…');
    note.setAttribute('role', 'status');
    roster.appendChild(note);
  }

  let syms;
  if (sel.value === WB_ROSTER_CHARTS) {
    /* the desk-charts payload itself — these have 800 bars already loaded, so
       they chart instantly, which is why this roster was kept (owner ruling) */
    syms = Object.keys(data.symbols);
  } else {
    const list = lists.find(l => l.title === sel.value);
    /* SAVED symbols, not drawn rows: a list holds tickers the quote feed could
       not resolve, and hiding them here would silently disagree with the
       Watchlists panel, which names them in its own warning line. */
    syms = (list && (list.symbols || (list.rows || []).map(r => r.sym))) || [];
  }
  if (!syms.length) roster.appendChild(el('p', 'wb-rail-empty', 'This list has no symbols.'));
  for (const sym of syms) roster.appendChild(wbRosterRow(sym, editTitle));

  /* Restored before the focus block below, so a focus() that does scroll the
     list finds it already where the owner left it. Clamped by the browser to
     the new scrollHeight, which is what we want if the list got shorter. */
  const bornSlots = nav.querySelector('.wb-slots');
  if (bornSlots && slotScroll) bornSlots.scrollTop = slotScroll;
  const bornPos = nav.querySelector('.wb-rail-pos');
  if (bornPos && posScroll) bornPos.scrollTop = posScroll;
  const bornRoster = nav.querySelector('.wb-rail-roster');
  if (bornRoster && rosterScroll) bornRoster.scrollTop = rosterScroll;

  /* A repaint the owner did not cause (the 60s poll, a chart landing) can arrive MID-DRAG and
     replaces the rows and the marker; the ghost is outside the rail and the drag state is module
     state, so only the feedback needs putting back. */
  if (wbSlotDrag.on) wbSlotDragPaint();

  if (dyingBtn !== null) {
    const bornBtn = nav.querySelector('.wb-rail-manual [data-slot="' + dyingBtn + '"] .wb-slot');
    if (bornBtn) keepPageStill(() => bornBtn.focus({ preventScroll: true }));
  }
  if (dyingPosKey !== null) {
    const bornPosBtn = [...nav.querySelectorAll('.wb-pos-btn')].find(b => b.dataset.pkey === dyingPosKey);
    if (bornPosBtn) keepPageStill(() => bornPosBtn.focus({ preventScroll: true }));
  }

  if (hadFocus) {
    const born = nav.querySelector('.wb-slot-input');
    if (born) {
      /* preventScroll is load-bearing, not a nicety: this rail repaints on a
         60s feed poll, so an owner who focused the box and then scrolled away to
         another panel would be YANKED back to the charts by a refocus they never
         asked for (Codex P2). Preserving editing state must not move the page. */
      keepPageStill(() => {
        born.focus({ preventScroll: true });
        /* Clamped: the draft can be SHORTER than it was (a submit clears it),
           and an offset past the end throws in some engines and lands at 0 in
           others. */
        const cap = born.value.length;
        const a = Math.min(selRange && selRange.start != null ? selRange.start : cap, cap);
        const b = Math.min(selRange && selRange.end != null ? selRange.end : a, cap);
        try { born.setSelectionRange(a, Math.max(a, b), (selRange && selRange.dir) || 'none'); }
        catch (_e) { /* not every input type allows a selection range */ }
      });
    }
  }

  if (dyingRosterBtn && bornRoster) {
    const btns = [...bornRoster.querySelectorAll('.wb-side-btn')];
    const byName = dyingRosterBtn.sym && [...bornRoster.querySelectorAll('.wb-roster-row')].find(r => r.dataset.sym === dyingRosterBtn.sym);
    const nb = byName ? byName.querySelector('.wb-side-btn') : btns[Math.min(dyingRosterBtn.at, btns.length - 1)];
    if (nb) keepPageStill(() => nb.focus({ preventScroll: true }));
  }
  if (rEntryHadFocus && wbRosterEntryNode.isConnected) {
    keepPageStill(() => {
      wbRosterEntryNode.focus({ preventScroll: true });
      try { wbRosterEntryNode.setSelectionRange(rEntrySel.start, rEntrySel.end); } catch (_e) { /* ignore */ }
    });
  }
  if (entryHadFocus && wbEntryNode.isConnected) {
    keepPageStill(() => {
      wbEntryNode.focus({ preventScroll: true });
      try { wbEntryNode.setSelectionRange(entrySel.start, entrySel.end); } catch (_e) { /* ignore */ }
    });
  }
}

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
function renderCharts(data, lamp) {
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
  const wbCurPx = sym => {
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
  };

  const svg = document.getElementById('wbChart');
  while (svg.firstChild) svg.removeChild(svg.firstChild);
  const tip = document.getElementById('wbTip');
  const s = data.symbols[wbState.sym];
  if (!s || s.c.length < 30) return;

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

  /* one pane = caption · price (+SMA/pivots) · volume · stochastic strip */
  const drawPane = (x0, w, bars, st, marks, caption, opts) => {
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
  };

  const smaList = cfg => Object.entries(cfg.smas).filter(([, on]) => on).map(([len]) => [Number(len), SMA_COLORS[len]]);
  const show = p => wbState.layout === 'split' || wbState.layout === p;
  /* Pro 3 upgrades itself to real 5-minute bars via the quote-proxy in live
     mode (no unlock needed — the feed is origin-guarded); EOD is the fallback. */
  const maybeFetchIntraday = sym => {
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
  };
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
  for (const p of ['p1', 'p2', 'p3']) if (show(p)) maybeFetchIntraday(effSym(wbState.cfg[p]));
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

/* ── what the CHART PANES currently show, for the assistant ──────────────────
   Owner ruling 2026-08-10: "I want to make sure the stochastic is also visible
   to the desk." The assistant already has `get_technicals`, which recomputes
   these for any symbol on demand — but that answers about a symbol it chose,
   not about the pane the owner is looking at. This captures the READ VALUES
   from the panes as rendered, so "what does my stochastic say" and what is on
   screen are the same numbers.
   Taken from the assembled pane list rather than recomputed: `daily()` is a
   closure inside renderCharts, and a second computation could drift from the
   drawn one — which is the whole failure this is meant to avoid. */
let wbReadings = null;
function captureWbReadings(panes) {
  const last = arr => {
    if (!Array.isArray(arr)) return null;
    for (let i = arr.length - 1; i >= 0; i--) if (Number.isFinite(arr[i])) return Number(arr[i].toFixed(2));
    return null;
  };
  const out = [];
  for (const [bars, st, , title, opts] of panes) {
    if (!opts || !opts.tier) continue;
    /* Pro 2's SIGNAL strip is the weekly one — it is what colours the candles —
       so report that as the pane's stochastic and label it. Pro 1 and Pro 3
       report their own native strip. */
    const signal = opts.stW || st;
    out.push({
      pane: opts.tier,
      sym: opts.sym,
      caption: title,
      lastClose: bars && bars.c ? last(bars.c) : null,
      stochK: signal ? last(signal.k) : null,
      stochD: signal ? last(signal.d) : null,
      /* the pane's OWN caption, not a guess from the tier: Pro 3 falls back to
         EOD daily bars when the intraday feed is absent, and labelling that
         "intraday 10-3-3" would name a scale the pane is not showing */
      stochScale: (opts.stW ? opts.stochWCaption : opts.stochCaption) || null,
      rsi14: opts.rsi ? last(opts.rsi.v || opts.rsi) : null,
    });
  }
  wbReadings = out.length ? out : null;
}

/* the per-pane settings popover (their platform's gear menu, in our idiom):
   indicator + SMA + S/R checkboxes for each tier, persisted via saveWbCfg */
let wbSetPane = null; /* which pane's settings popover is open */
function buildWbSettings() {
  if (!wbState || !wbSetPane) return;
  const pop = document.getElementById('wbSettings-' + wbSetPane);
  while (pop.firstChild) pop.removeChild(pop.firstChild);
  const cols = el('div', 'wb-set-cols');
  {
    const key = wbSetPane;
    const title = { p2: 'PRO 1 · LONG-TERM', p1: 'PRO 2 · SWING', p3: 'PRO 3 · DAY TRADING' }[key];
    const cfg = wbState.cfg[key];
    const col = el('div', 'wb-set-col');
    col.appendChild(el('h3', 'wb-set-title', title));
    col.appendChild(el('p', 'wb-set-group', 'Ticker'));
    const tsel = document.createElement('select');
    tsel.className = 'legacy-input wb-set-sym';
    tsel.setAttribute('aria-label', title + ' ticker');
    const follow = document.createElement('option');
    follow.value = ''; follow.textContent = 'Desk symbol';
    tsel.appendChild(follow);
    for (const sym of Object.keys(wbState.data.symbols)) {
      const o = document.createElement('option');
      o.value = sym; o.textContent = sym;
      tsel.appendChild(o);
    }
    tsel.value = cfg.sym && wbState.data.symbols[cfg.sym] ? cfg.sym : '';
    tsel.addEventListener('change', () => {
      cfg.sym = tsel.value || null; saveWbCfg();
      if (cfg.sym) wbPosLoaded.delete(cfg.sym);   /* a pinned ticker is saved in wb_cfg_v3: a remembered, public choice, so Lock no longer owes it a purge */
      renderCharts(wbState.data, wbState.lamp);
    });
    col.appendChild(tsel);
    col.appendChild(el('p', 'wb-set-group', 'Chart style'));
    for (const [name, val] of [['Candles', 'candle'], ['Line', 'line']]) {
      const lab = el('label', 'wb-set-row');
      const rb = document.createElement('input');
      rb.type = 'radio'; rb.name = 'wb-type-' + key; rb.checked = (cfg.type || 'candle') === val;
      rb.addEventListener('change', () => {
        if (!rb.checked) return;
        cfg.type = val; saveWbCfg();
        renderCharts(wbState.data, wbState.lamp);
      });
      lab.appendChild(rb);
      lab.appendChild(el('span', '', name));
      col.appendChild(lab);
    }
    const group = (label, rows) => {
      col.appendChild(el('p', 'wb-set-group', label));
      for (const [name, get, set] of rows) {
        const lab = el('label', 'wb-set-row');
        const cb = document.createElement('input');
        cb.type = 'checkbox'; cb.checked = get();
        cb.addEventListener('change', () => {
          set(cb.checked); saveWbCfg();
          renderCharts(wbState.data, wbState.lamp);
        });
        lab.appendChild(cb);
        lab.appendChild(el('span', '', name));
        col.appendChild(lab);
      }
    };
    /* Pro 3 (day trading) keeps a slim panel by owner ruling: Bollinger Bands
       / Volume / Stochastic only — no MAs or S/R. Pro 1/2 carry the full set.
       The weekly-stoch overlay now lives on Pro 2 ALONE (owner ruling
       2026-07-17); Pro 1/Pro 3 render their native stoch only, so no overlay
       toggle is offered there. */
    const full = key !== 'p3';
    const ind = [
      ['Bollinger Bands', () => cfg.bb, v => { cfg.bb = v; }],
      ['Volume', () => cfg.vol, v => { cfg.vol = v; }],
      ['Stochastic', () => cfg.stoch, v => { cfg.stoch = v; }],
      ...(key === 'p2' ? [['Stochastic (weekly)', () => cfg.stochW, v => { cfg.stochW = v; }]] : []),
    ];
    group('Indicators', ind);
    /* Pro 2 alone colours by the crossover, so it alone gets this option.
       Off by default: it recolours 21% of bars (measured over ~2y across the
       25 charted symbols), and silently changing what every candle means on a
       pane the owner reads for entries is not a default to assume.
       The label names WHERE the ignored crosses are, not how big they are —
       a cross inside the band always acts, however slight. */
    if (key === 'p2') {
      group('Candle colour', [
        ['Steady (ignore crosses in the extremes)', () => cfg.stochSteady, v => { cfg.stochSteady = v; }],
      ]);
    }
    /* Pro 3 alone trades on intraday bars, so it alone can show the extended
       session (owner request 2026-07-29). */
    if (key === 'p3') group('Session', [['Extended hours (4am–8pm ET)', () => cfg.ext, v => {
      /* Rescale the window and pan offset across the flip so the pane keeps the
         same CALENDAR span — 64 bars/day extended vs 26 regular. Without this,
         switching on would shrink the view to well under a single day. */
      const before = cfg.ext ? WB_P3_BARS_EXT : WB_P3_BARS_REG;
      const after = v ? WB_P3_BARS_EXT : WB_P3_BARS_REG;
      cfg.ext = v;
      wbState.days3 = Math.max(20, Math.round(wbState.days3 * after / before));
      wbState.off3 = Math.round(wbState.off3 * after / before);
    }]]);
    if (full) {
      group('Moving averages', [25, 50, 100, 200, 1].map(n =>
        ['SMA (' + n + ')', () => cfg.smas[n], v => { cfg.smas[n] = v; }]));
      group('Support / resistance', [1, 2, 3].map(n =>
        ['S' + n + ' / R' + n, () => cfg.sr[n], v => { cfg.sr[n] = v; }]));
      /* Where the six levels COME FROM, separate from which are shown. Off by
         default: pivots measure +3.09 pts against a matched null and the best
         swing construction +0.70 (see periodPivots), so the stronger model
         stays the default and this is an opt-in for reading the chart the way
         the reference terminal frames it. */
      group('S/R from', [
        ['Prior peaks & troughs', () => cfg.srSwing, v => { cfg.srSwing = v; }],
      ]);
    }
    cols.appendChild(col);
  }
  pop.appendChild(cols);
  const reset = document.createElement('button');
  reset.type = 'button'; reset.className = 'wb-set-reset'; reset.textContent = 'Reset this chart';
  reset.addEventListener('click', () => {
    wbState.cfg[wbSetPane] = WB_CFG_DEFAULT()[wbSetPane]; saveWbCfg();
    buildWbSettings();
    renderCharts(wbState.data, wbState.lamp);
  });
  pop.appendChild(reset);
}

function wireCharts() {
  const wireZoom = (segId, zooms, initial, apply) => {
    const seg = document.getElementById(segId);
    /* The initial pressed state is provisional: `wireCharts()` runs at load,
       before the feed has built `wbState`, so the restored span is not known
       yet. `syncZoomPressed()` at the end of every `renderCharts` sets the
       real one from `wbState.days`/`wdays`. */
    for (const [label, spec] of zooms) {
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = label;
      b.setAttribute('aria-pressed', String(spec === initial));
      b.addEventListener('click', () => {
        if (!wbState) return;
        apply(spec);
        for (const btn of seg.children) btn.setAttribute('aria-pressed', String(btn === b));
        renderCharts(wbState.data, wbState.lamp);
      });
      seg.appendChild(b);
    }
  };
  wireZoom('chartZoom', WB_ZOOMS, 63, spec => { wbState.days = spec; wbState.off = 0; writeWbSticky({ z1: spec }); });
  wireZoom('chartZoom2', WB2_ZOOMS, 126, spec => { wbState.wdays = spec; wbState.woff = 0; writeWbSticky({ z2: spec }); });
  /* Pro 3 has no window presets: its intraday feed only carries ~5 trading
     days of 5-min bars, so discrete day-presets all collapsed to one window.
     Range control is the bottom navigator instead — drag it to zoom anywhere
     within the session (owner ruling 2026-07-14). */

  const layoutSeg = document.getElementById('chartLayout');
  /* label -> CFG KEY, and the two are deliberately crossed: the number is
     positional (Pro 1 is the leftmost pane, which is LONG-TERM = cfg.p2)
     while the key still names the doctrine. See the display-order note in
     renderCharts. */
  for (const [label, mode] of [['Split', 'split'], ['Pro 1', 'p2'], ['Pro 2', 'p1'], ['Pro 3', 'p3']]) {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = label;
    b.setAttribute('aria-pressed', String(mode === 'split'));
    b.addEventListener('click', () => {
      if (!wbState) return;
      wbState.layout = mode;
      for (const btn of layoutSeg.children) btn.setAttribute('aria-pressed', String(btn === b));
      renderCharts(wbState.data, wbState.lamp);
    });
    layoutSeg.appendChild(b);
  }

  /* Symbol box: a typed roster symbol switches instantly; unknown tickers go
     through the origin-guarded quote-proxy in live mode — no unlock needed
     (demo has no backend ⇒ note). */
  const symForm = document.getElementById('wbSymForm');
  const symInput = document.getElementById('wbSymInput');
  /* transient load status shares the fundamentals strip's slot; once the chart
     loads, renderWbInfo() repaints it with the stats (owner request 2026-07-15) */
  const symNote = document.getElementById('wbInfo');
  symInput.addEventListener('change', () => {
    if (!wbState) return;
    const sym = symInput.value.trim().toUpperCase();
    if (sym !== wbState.sym && wbState.data.symbols[sym]) {
      symNote.textContent = '';
      /* This path reaches wbPick DIRECTLY, without the loader, so it needs its
         own reset — the submit handler's does not cover it (Codex P2). Every
         non-slot way of changing the chart must break a pending slot pair;
         keep this list complete: the roster button, the header submit,
         and here. */
      wbSlotClick = { i: -1, at: 0 };
      wbPick(sym);
    }
  });
  /* ── ticker typeahead (owner request 2026-07-16): a custom listbox suggesting
     matching symbols from the curated WB_TICKERS set + the live roster as you
     type. The native <datalist> was rejected (it duplicated the current symbol);
     this is keyboard-navigable and inherits the dark charts scope. */
  const sug = document.getElementById('wbSuggest');
  let sugItems = [], sugAt = -1;
  const closeSug = () => { sug.hidden = true; sugAt = -1; symInput.setAttribute('aria-expanded', 'false'); };
  const matchSug = raw => {
    const q = raw.trim().toUpperCase();
    if (!q) return [];
    const seen = new Set(), pref = [], sub = [];
    const consider = (symU, name) => {
      if (seen.has(symU)) return;
      if (symU.startsWith(q)) { seen.add(symU); pref.push([symU, name]); }
      else if (symU.includes(q) || (name || '').toUpperCase().includes(q)) { seen.add(symU); sub.push([symU, name]); }
    };
    for (const [s, n] of WB_TICKERS) consider(s.toUpperCase(), n);
    if (wbState) for (const s of Object.keys(wbState.data.symbols)) consider(s.toUpperCase(), '');
    return [...pref, ...sub].slice(0, 8);
  };
  const paintSug = () => {
    while (sug.firstChild) sug.removeChild(sug.firstChild);
    sugItems.forEach(([symU, name], i) => {
      const li = el('li'); li.setAttribute('role', 'option'); li.setAttribute('aria-selected', String(i === sugAt));
      li.appendChild(el('span', 'wb-suggest-sym', symU));
      if (name) li.appendChild(el('span', 'wb-suggest-name', name));
      li.addEventListener('mousedown', ev => { ev.preventDefault(); symInput.value = symU; closeSug(); symForm.requestSubmit(); });
      sug.appendChild(li);
    });
    sug.hidden = !sugItems.length;
    symInput.setAttribute('aria-expanded', String(!!sugItems.length));
  };
  const moveSug = d => {
    if (!sugItems.length) return;
    sugAt = (sugAt + d + sugItems.length) % sugItems.length;
    [...sug.children].forEach((li, i) => li.setAttribute('aria-selected', String(i === sugAt)));
    sug.children[sugAt]?.scrollIntoView({ block: 'nearest' });
  };
  /* select the pre-filled symbol on focus so typing REPLACES it (the box shows
     the current ticker) instead of appending to it */
  symInput.addEventListener('focus', () => symInput.select());
  symInput.addEventListener('input', () => { sugItems = matchSug(symInput.value); sugAt = -1; paintSug(); });
  symInput.addEventListener('blur', () => setTimeout(closeSug, 120)); /* let a click land first */
  /* keyboard: arrows move the highlight; Enter takes the highlighted suggestion
     else submits the typed value; Escape closes. Enter routing is kept explicit
     here (a lone input submits inconsistently across engines). */
  symInput.addEventListener('keydown', ev => {
    if (ev.key === 'ArrowDown') { ev.preventDefault(); if (sug.hidden) { sugItems = matchSug(symInput.value); paintSug(); } moveSug(1); }
    else if (ev.key === 'ArrowUp') { ev.preventDefault(); moveSug(-1); }
    else if (ev.key === 'Escape') { closeSug(); }
    else if (ev.key === 'Enter') {
      ev.preventDefault();
      if (sugAt >= 0 && sugItems[sugAt]) symInput.value = sugItems[sugAt][0];
      closeSug();
      symForm.requestSubmit();
    }
  });
  symForm.addEventListener('submit', ev => {
    ev.preventDefault();
    if (!wbState) return;
    const sym = symInput.value.trim().toUpperCase();
    /* The SHARED constant, not a third copy of the same pattern — the rail's own
       box validates with it too, and two inputs that disagree about what a
       ticker is would be a bug nobody could see from either one. */
    if (!WL_SYM_RE.test(sym)) { symNote.textContent = 'Ticker not recognized'; return; }
    /* Charts it and NOTHING ELSE: this box is a chart control, not an add control
       (owner 2026-10-16, with a screenshot of TSLA typed up here: "I only want to
       push symbols into the middle column when I'm entering it in the symbol
       area, not the upper area next to live" — that WITHDREW the 2026-10-08 ruling
       that made this box add what it charts; the entry box on top of the SYMBOL
       column is the only door into wbPushSymbol). It breaks a pending slot pair
       for the same reason a roster click does — see wbRailBtn. */
    wbSlotClick = { i: -1, at: 0 };
    wbLoadSymbol(sym);
  });

  /* one header bar per chart — its gear opens that pane's own popover,
     anchored above the pane like the reference platform */
  const gears = ['p1', 'p2', 'p3'].map(k => [k, document.getElementById('wbGear-' + k), document.getElementById('wbSettings-' + k)]);
  const closePop = () => {
    wbSetPane = null;
    for (const [, b, pop] of gears) { pop.hidden = true; b.setAttribute('aria-expanded', 'false'); }
  };
  for (const [k, b, pop] of gears) {
    b.addEventListener('click', () => {
      if (!wbState) return;
      if (!pop.hidden) { closePop(); return; }
      closePop();
      wbSetPane = k;
      buildWbSettings();
      pop.hidden = false;
      b.setAttribute('aria-expanded', 'true');
    });
  }
  document.addEventListener('pointerdown', ev => {
    if (!wbSetPane) return;
    if (gears.some(([, b, pop]) => b.contains(ev.target) || pop.contains(ev.target))) return;
    closePop();
  });

  /* scroll-zoom lock toggle — one small button per pane, next to its gear */
  for (const k of ['p1', 'p2', 'p3']) {
    const lockBtn = document.getElementById('wbLock-' + k);
    if (!lockBtn) continue;
    lockBtn.addEventListener('click', () => {
      if (!wbState) return;
      wbState.cfg[k].scrollLock = !wbState.cfg[k].scrollLock;
      saveWbCfg();
      syncLockPressed();
    });
  }
}

/* blank workbench + STALE lamp — live mode's honest empty state (owner ruling
   2026-07-22: live is REAL DATA OR NOTHING, across every panel) */
function renderChartsUnavailable() {
  const lampEl = document.getElementById('chartsLamp');
  lampEl.className = 'lamp lamp--stale'; lampEl.textContent = 'STALE';
  document.getElementById('chartsStamp').textContent = 'Charts feed unreachable — nothing shown until real data arrives. Retrying…';
  const svg = document.getElementById('wbChart');
  while (svg.firstChild) svg.removeChild(svg.firstChild);
}

async function loadCharts(force) {
  if (DESK.mode !== 'demo') {
    try {
      const data = await deskFeed('desk-charts', force ? { force: true } : undefined);
      clearTimeout(chartsRetry.timer); chartsRetry.wait = 0;
      /* A symbol the feed now carries is PUBLIC, whatever fetched it first: a holding clicked while a partial cold response omitted it must not be purged on Lock
         (its series is the feed's now). Codex P2, PR #325. */
      for (const k of Object.keys(data.symbols)) { wbFeedRoster.add(k); wbRealSyms.add(k); wbPosLoaded.delete(k); }
      chartsStamp = { generatedAt: data.generatedAt, asOf: data.asOf };
      feedLanded.charts = Date.now();
      renderAfterFetch(() => {
        if (wbState) {
          /* poller path: refresh bars in place so the user's selected symbol,
             zoom, and pan survive — renderCharts keys state on data identity.
             MERGE (not replace) so ad-hoc tickers the user loaded via
             quote-proxy aren't dropped when the watchlist feed refreshes. */
          wbState.data.symbols = { ...wbState.data.symbols, ...data.symbols };
          wbState.data.asOf = data.asOf;
          renderCharts(wbState.data, liveLampFor(data.generatedAt, data.asOf, true));
        } else {
          renderCharts(data, liveLampFor(data.generatedAt, data.asOf, true));
        }
      });
      /* re-hydrate manual entries once, on the first LIVE feed — keyed on this
         one-shot rather than wbState creation so a transient first-load outage
         (which renders the demo fallback) still restores after recovery */
      if (!wbStickyRestored) { wbStickyRestored = true; restoreStickySymbols(); }
      return;
    } catch { /* failure paths below */ }
    if (wbState) { renderAfterFetch(relampCharts); return; } /* poller failure: keep the last good workbench, under an aged lamp */
    /* LIVE first-load failure: blank + STALE + fast retry — never the demo
       generator on a live desk. */
    renderChartsUnavailable();
    armLiveRetry(chartsRetry, loadCharts, () => Boolean(wbState));
    return;
  }
  renderCharts(buildDemoCharts(), { cls: 'lamp--demo', text: 'Demo' });
}

/* Re-hydrate the sticky manual entries after the watchlist feed lands: restore
   the saved selection immediately if it's already in the roster, then re-fetch
   each persisted ad-hoc ticker via quote-proxy and merge it back in (selecting
   it once it arrives if it was the saved symbol). Runs once, on first load. */
async function restoreStickySymbols() {
  const saved = readWbSticky();
  if (!wbState) return;
  /* never override a live user choice: if they've picked a symbol since load,
     the saved selection is stale and must not snap the chart back */
  if (saved.sel && wbState.data.symbols[saved.sel] && !wbUserPicked && saved.sel !== wbState.sym) {
    wbState.sym = saved.sel;
    renderCharts(wbState.data, wbState.lamp);
  }
  /* `sel` is re-hydrated ALONGSIDE the manual column, not just from it. wbPick
     no longer pins every pick into `syms` (that column is typed-only now), so a
     watchlist symbol left selected at reload would otherwise come back with no
     bars and no way to get them — the rail would open on a blank chart. Fetched
     first so the chart the owner left is the chart they return to. */
  /* FILTER THE HOLES OUT HERE, and only here. `syms` is now 100 positional
     slots, mostly empty on any real desk — feeding them straight into this loop
     would fire ~100 serial deskQuote('') calls on every live boot. Filtering is
     right in THIS list and wrong in the store: this is a re-fetch queue, where
     neither order nor position means anything, whereas in the store an index IS
     a slot and a filter would move the owner's symbols. */
  const filled = saved.syms.filter(Boolean);

  /* One symbol's re-fetch. Kept separate so the SELECTED one can be awaited
     alone, ahead of everything else, while the rest share a bounded pool. */
  const fetchOne = async (sym, isSel) => {
    /* skip only if it's already REAL — a demo-fallback may hold SYNTHETIC bars
       for a sticky ticker that collides with the demo roster (e.g. GLD); those
       must still be re-fetched so real bars + fundamentals replace the fakes */
    if (wbRealSyms.has(sym)) return;
    let out;
    try { out = await deskQuote(sym, 'daily'); } catch { return; /* skip a ticker the proxy can't serve */ }
    if (out.ok && out.series && out.series.c.length >= 30) {
      wbState.data.symbols[sym] = out.series;
      wbRealSyms.add(sym);        /* re-hydrated ad-hoc ticker is real → eligible for fundamentals */
      if (saved.sel === sym && !wbUserPicked) wbState.sym = sym;
      /* a render fault is logged, not filed under "proxy can't serve" — and must
         not abort the rest of the restore */
      if (isSel) renderAfterFetch(() => renderCharts(wbState.data, wbState.lamp));
      else repaintSoon();
    }
  };

  /* Coalesced repaint for the pool. Rendering per response was fine at one
     request in flight; with a pool it would fire several times a frame, and at
     a full 100 slots it was ~100 full chart rebuilds either way. The SELECTED
     symbol still renders immediately — that is the chart the owner is waiting
     to see. */
  let repaintPending = false;
  const repaintSoon = () => {
    if (repaintPending || !wbState) return;
    repaintPending = true;
    requestAnimationFrame(() => { repaintPending = false; renderCharts(wbState.data, wbState.lamp); });
  };

  /* The SELECTED symbol first and ALONE, so the chart the owner left comes back
     before anything else competes for a connection. */
  if (saved.sel) await fetchOne(saved.sel, true);

  /* Then the filled slots, BOUNDED. The old manual column capped this at 40 and
     ran it strictly serially; 100 slots that way is the SUM of every proxy
     round-trip, so a fully populated column would spend most of a minute cold
     (Codex P2, PR #282). A small pool rather than an unbounded fan-out: this is
     the owner's own browser hitting one origin-guarded proxy, and 100 parallel
     requests would simply move the stall into the connection queue. */
  /* UNIQUE, because a positional column can legitimately hold the same ticker in
     several slots and this is a fetch queue, not the store. Duplicates would
     each get their own request — and an unresolvable one never lands in
     wbRealSyms, so a column repeating one bad symbol would re-request it once
     per slot on every cold start (Codex P2).
     VALIDATED too, for the same reason the Enter path does not chart an invalid
     draft: a slot deliberately KEEPS text that fails WL_SYM_RE (owner ruling),
     so without this every syntactically impossible draft was posted to
     quote-proxy on every live reload — a column of 100 junk entries meant 100
     requests the client already knew were pointless. The stored array is
     untouched: this filters the QUEUE, never the slots. */
  const queue = [...new Set(filled.filter(sym => sym !== saved.sel && WL_SYM_RE.test(sym)))];
  let next = 0;
  const worker = async () => { while (next < queue.length) await fetchOne(queue[next++], false); };
  await Promise.all(
    Array.from({ length: Math.min(WB_RESTORE_LANES, queue.length) }, worker));
}

let wbResizeTimer = 0;
window.addEventListener('resize', () => {
  if (!wbState) return;
  clearTimeout(wbResizeTimer);
  wbResizeTimer = setTimeout(() => renderCharts(wbState.data, wbState.lamp), 150);
});

/* ── render orchestration ──────────────────────────────────────────────── */
function renderPrivate() {
  if (DESK.mode === 'demo' || DESK.authed) {
    const lamp = DESK.mode === 'demo'
      ? { cls: 'lamp--demo', text: 'Demo' }
      : accountsLampFor(DESK.privateAsOf, DESK.privateSyncedAt, new Date());
    const acctStamp = document.getElementById('accountsStamp');
    if (acctStamp) acctStamp.classList.toggle('stamp--alert', !!lamp.alert);   /* the IBKR token is about to expire, or has */
    if (acctStamp) acctStamp.textContent = lamp.stamp || (DESK.mode === 'demo' ? fmtUpdated(null, lastLabel()).replace('Last updated', 'Accounts synced') : '');
    renderAccounts(DESK.data.accounts, lamp);
    renderAsk();
    wbRepaintRail();   /* the charts rail's POSITIONS column reads the same accounts */
    if (DESK.mode !== 'demo') simRepaint();   /* demo starts it from the Strategies Chart's first scoring */
    if (DESK.mode === 'demo') closeSysPromptModal(); /* demo has no live assistant to configure */
  } else {
    renderLockedPanels(); /* renders the OPEN ask panel too — only the accounts are locked */
  }
}

async function loadPrivate(pin) {
  const payload = await deskGetDashboard(pin).catch(() => null);
  if (!payload) {
    /* A failed ACCOUNTS fetch is NOT a failed PIN (owner report 2026-07-30 —
       the watchlist + went missing three times before this was traced).
       deskGetDashboard collapses every failure to null: a network blip, an
       empty IBKR table, an RPC hiccup. Clearing DESK.authed here treated all
       of those as "wrong PIN" and silently revoked the watchlist's edit
       controls immediately after a CORRECT unlock — with no error shown,
       because deskLogin itself had succeeded.

       DESK.authed means "we hold a validated PIN", which is still true. The
       watchlist writes through desk_set_watchlists(pin, ...) and needs nothing
       from this payload, so it keeps working. Only the accounts panel is
       unavailable, and it now says so instead of implying the PIN was wrong. */
    /* Accounts are UNAVAILABLE, not locked (Codex review, PR #201). Rendering
       the lock gate here contradicted itself — a PIN field labelled "Locked"
       while DESK.authed is true — and pointed at the very recovery step that
       does not help, which is the whole failure this change exists to end.
       Retry reuses the PIN already validated in this session. */
    DESK.data = { ...DESK.data, accounts: [] };   /* never hold stale/foreign balances */
    renderAccountsUnavailable();
    renderAsk();
    wbRepaintRail();   /* and the POSITIONS column says so rather than keeping the last list */
    simRepaint();      /* the simulated trades need nothing from the accounts: a failed accounts load must not hide them */
    return;
  }
  const mapped = mapDashboardPayload(payload);
  DESK.data = { ...DESK.data, accounts: mapped.accounts, labels: mapped.labels };
  DESK.privateAsOf = mapped.asOf;
  DESK.privateSyncedAt = mapped.syncedAt;
  renderPrivate();
}

/* ── live public feeds: refreshers + the session-aware poller ────────────
   Live feed (desk-* edge function) or the last good render (FR-R9) — the
   demo generator is the only other data source left. On first-load failure
   the panel lamps Stale rather than showing demo data as real. */
let marketLive = false, newsLive = false;

/* A render that throws AFTER a successful fetch is a RENDER fault, not a feed
   outage. It used to share the fetch's try, so the catch filed it under "feed
   failed": the stack was swallowed and the panel was lamped (or left) as if a
   healthy feed were down. Log it — loud, with its stack — and keep the caller
   alive: an escape would abort boot() or end the poll chain. */
function renderAfterFetch(fn) {
  try { fn(); } catch (e) { console.error(e); }
}

/* LAMP AGING for the poller feeds. A lamp is only ever computed inside a
   render, so a poll that FAILS (or never returns, or a tab that sat hidden)
   leaves it claiming whatever it last said beside a frozen number. Each feed
   keeps the inputs its lamp was built from, so relampX() can re-read
   liveLampFor against Date.now() with no fetch. It runs on a failed poll, on
   returning to a hidden tab, and — `timerOnly` — from the 30s stamp ticker,
   where a feed is judged only once it is OVERDUE (a full poll cadence plus
   slack since it last landed): liveLampFor ages a lamp 6 minutes after the
   server's generatedAt, the off-hours cadence is 60, so an unconditional timer
   would lamp a healthy hourly poller STALE five minutes into every hour. */
const feedLanded = {};                       /* key → Date.now() when that feed last landed */
let newsStamp = null, chartsStamp = null;    /* {generatedAt, asOf} the news/charts lamps were built from */
const FEED_OVERDUE_SLACK_MS = 90000;
const pollCadenceMs = () => (marketSessionOpen() || withinCloseSettleGrace() ? 5 : 60) * 60000;
const marketCadenceMs = () => (marketSessionOpen() || withinCloseSettleGrace() || postMarketOpen() ? MARKET_POLL_MS : 60 * 60000);
const feedOverdue = (key, cadenceMs) => Date.now() - (feedLanded[key] || 0) > cadenceMs + FEED_OVERDUE_SLACK_MS;

/* Re-evaluate the Markets lamp against the age of the data ALREADY on screen,
   without fetching (see LAMP AGING above). Calling this re-reads liveLampFor
   against Date.now(), so stale data starts admitting it is stale even while
   nothing new is arriving. The ticker (`timerOnly`) repaints only when the
   verdict CHANGES, so it never rebuilds the tiles every 30s. */
function relampMarket(timerOnly) {
  if (!marketLive || !DESK.liveStamp) return;
  if (timerOnly && !feedOverdue('market', marketCadenceMs())) return;
  const s = DESK.liveStamp;
  const lamp = liveLampFor(s.generatedAt, s.asOf, true, s.quoteAt, s.extAt);
  if (timerOnly && mktState.lamp.text === lamp.text) return;
  renderMarkets(DESK.data.market, lamp);
  /* the masthead lamp reads the same stamp — but never rebuild its Refresh
     button under a pending click, which is what re-enables it */
  if (timerOnly && !refreshNowPending) renderMasthead();
}
/* News is non-price, so its lamp is the plain fetch-age one. Lamp + stamp only:
   the rows themselves are still the last good ones. */
function relampNews(timerOnly) {
  if (!newsLive || !newsStamp) return;
  if (timerOnly && !feedOverdue('news', pollCadenceMs())) return;
  const lamp = liveLampFor(newsStamp.generatedAt, newsStamp.asOf);
  const lampEl = document.getElementById('newsLamp');
  if (!lampEl || lampEl.textContent === lamp.text) return;
  lampEl.className = 'lamp ' + lamp.cls; lampEl.textContent = lamp.text;
  applyLampStamp(document.getElementById('newsStamp'), lamp);
}
/* The heatmap and charts lamps ride their renders (they draw the lamp and the
   stamp together), so a verdict change re-renders once. A collapsed heatmap is
   skipped: nothing is drawn, and opening it refetches. */
function relampHeat(timerOnly) {
  if (DESK.mode === 'demo' || !heatBase || !hmOpen) return;
  if (timerOnly && !feedOverdue('heat', pollCadenceMs())) return;
  const lamp = liveLampFor(heatBase.hm.generatedAt, heatBase.hm.asOf, true);
  if (heatBase.lamp.text === lamp.text) return;
  heatBase.lamp = lamp;
  applyMapView();
}
function relampCharts(timerOnly) {
  if (DESK.mode === 'demo' || !wbState || !chartsStamp) return;
  if (timerOnly && !feedOverdue('charts', pollCadenceMs())) return;
  const lamp = liveLampFor(chartsStamp.generatedAt, chartsStamp.asOf, true);
  if (wbState.lamp && wbState.lamp.text === lamp.text) return;
  renderCharts(wbState.data, lamp);
}
function relampFeeds(timerOnly) {
  for (const f of [relampMarket, relampNews, relampHeat, relampCharts]) renderAfterFetch(() => f(timerOnly));
}

async function refreshMarket(force) {
  try {
    const market = await deskFeed('desk-market', force ? { force: true } : undefined);
    clearTimeout(marketRetry.timer); marketRetry.wait = 0;
    DESK.data.market = market.tiles || []; /* real tiles feed the ask context too */
    DESK.liveStamp = { generatedAt: market.generatedAt, asOf: market.asOf, quoteAt: market.quoteAt || null, extAt: market.extAt || null };
    feedLanded.market = Date.now();
    marketLive = true;
    renderAfterFetch(() => {
      renderMarkets(DESK.data.market, liveLampFor(market.generatedAt, market.asOf, true, market.quoteAt, market.extAt));
      fetchMktSeries();   /* hydrates the index chart series (self-guarded) */
    });
    return;
  } catch { /* keep last good — but re-lamp it below, never leave it claiming LIVE */ }
  if (marketLive) {
    /* A failed poll used to return silently here. That kept the last good
       PRICES on screen (correct — FR-R9) but also kept the last good LAMP, so
       the panel went on asserting LIVE beside a frozen number for as long as
       the feed stayed down; only the masthead aged, because renderMasthead
       recomputes from DESK.liveStamp every tick while the panel lamp only
       changes when renderMarkets runs. Re-lamping from the CURRENT age of the
       data we are still showing is what makes the lamp mean something: past
       liveLampFor's 6-minute threshold it flips to STALE on its own.
       (Owner report 2026-07-29: a NASDAQ tile read −0.95% against IBKR's
       −0.58% — the same index ~28 minutes apart, under a LIVE lamp.) */
    renderAfterFetch(relampMarket);
  } else {
    /* first-load failure: dash tiles (the live boot blanked the demo
       placeholder) — and retry fast rather than waiting out the poller */
    renderMarkets(DESK.data.market, { cls: 'lamp--stale', text: 'Stale' });
    armLiveRetry(marketRetry, refreshMarket, () => marketLive);
  }
}

/* Owner-typed topic that narrows the SWEEP, not the rendered list (owner
   request 2026-08-14). Persisted because it is a standing reading preference,
   like the watchlist timeframe — a topic that vanished on reload would have to
   be retyped every morning. */
const NEWS_TOPIC_KEY = 'news_topic_v1';
function readNewsTopic() {
  try { return (localStorage.getItem(NEWS_TOPIC_KEY) || '').slice(0, 60); } catch { return ''; }
}
/* Mirror of desk-news's cleanTopic(): the function echoes the CLEANED topic, so a
   reply can only be matched against the box after the same cleaning. Comparing the
   echo to the raw text made any topic with `$ ? : ( "`, non-ASCII or a double space
   look like a stale reply and drop silently. Keep the character class, the
   whitespace collapse and the 60 cap identical to the function's. */
function cleanNewsTopic(raw) {
  return String(raw || '').replace(/[^A-Za-z0-9 &.,'+-]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
}
function writeNewsTopic(v) {
  try { v ? localStorage.setItem(NEWS_TOPIC_KEY, v) : localStorage.removeItem(NEWS_TOPIC_KEY); } catch { /* private mode */ }
}

/* ── the AI helper's reading of the typed topic (owner request 2026-10-17, specs/news-topic-ai) ──
   Typing `cerebres` finds nothing; desk-news can turn what was typed into the phrase most likely meant
   (`Cerebras`). The page asks ONCE per typing — a request of its own, {action:'interpret', topic}, that never
   searches — keeps the answer, and every search after that sends {topic, query}. So a refresh, a reload, a retry
   or "Refresh now" never spends the helper again, and a lost search reply can neither lose nor repeat a reading.

   `newsInterp` = {t: the topic it was made for, q: the phrase searched, ai: the verdict, day: the Pacific day} is
   the SOURCE OF TRUTH; localStorage only carries it across a reload, so a failed write cannot make every poll ask
   again. Rows and note both read it, which is what keeps the note describing the search the rows came from. A
   FAILURE noted on an earlier Pacific day is ignored ("daily limit reached" must not outlive its day), and a reply
   with no `ai` (the function not yet deployed) is kept as 'none', so an old server is asked once a day, not once a
   poll. Demo never asks: it has no news search and no network. */
const NEWS_AI_KEY = 'news_topic_ai_v1';
const NEWS_AI_WAIT_MS = 3000;                /* the page's OWN stopwatch on the helper (owner 2026-10-19, "build the 3 second version"): desk-news bounds itself at about 8 s (counter 3 s, then the model 5 s) and boot() awaits the first news fetch, so a slow helper held the whole page start. Typical answer ~1 s. */
const NEWS_AI_SLOW = { slow: true };        /* what the stopwatch resolves to: never a server reply */
const NEWS_AI_KEEP = ['rewrote', 'same'];    /* verdicts that stay true across days; every other one (a failure, or 'none' from a server that does not know the action) is asked again on a new Pacific day */
const NEWS_AI_WHY = {
  off: 'the AI helper is switched off',
  unconfigured: 'the AI helper is not set up',
  origin: 'the AI helper only works on the desk page',
  limit: 'the AI helper’s daily limit was reached',
  slow: 'the AI helper was too slow',
  error: 'the AI helper had an error',
  unusable: 'the AI helper’s answer was not usable',
  unavailable: 'the AI helper was unavailable',      /* also what the counter being unreachable, and any code this page does not know, read as */
};
let newsInterp = null, newsInterpLoaded = false, newsInterpFlight = null;
function readNewsInterp() {
  try {
    const o = JSON.parse(localStorage.getItem(NEWS_AI_KEY) || 'null');
    if (o && typeof o.t === 'string' && typeof o.q === 'string' && typeof o.ai === 'string' && typeof o.day === 'string') {
      return { t: o.t, q: cleanNewsTopic(o.q), ai: o.ai, day: o.day };
    }
  } catch { /* private mode, or a corrupt value */ }
  return null;
}
function setNewsInterp(v) {
  newsInterp = v; newsInterpLoaded = true;
  try { v ? localStorage.setItem(NEWS_AI_KEY, JSON.stringify(v)) : localStorage.removeItem(NEWS_AI_KEY); } catch { /* the in-memory copy stands */ }
}
/* the stored reading, only if it is FOR this topic and still true today */
function newsInterpFor(topic) {
  if (!newsInterpLoaded) { newsInterp = readNewsInterp(); newsInterpLoaded = true; }
  const v = newsInterp;
  if (!v || !topic || v.t !== topic || !v.q) return null;
  if (!NEWS_AI_KEEP.includes(v.ai) && v.day !== ptDateKey(new Date())) return null;
  return v;
}
/* the phrase the rows on screen must have been searched for: the topic's reading when it rewrote it, else the topic */
function newsQueryInForce() {
  const t = cleanNewsTopic(readNewsTopic());
  if (!t) return '';
  const v = DESK.mode === 'demo' ? null : newsInterpFor(t);
  return v && v.ai === 'rewrote' ? v.q : t;
}
/* one request per topic at a time: a poll or "Refresh now" that arrives while it is out waits for the same answer.
   Returns null when there is NOTHING TO WAIT FOR (demo, no topic, a reading already held) so the caller does not
   await at all and the search goes out in the same tick it always did; otherwise the promise of the reading, which
   never rejects (a failed request resolves null and the search simply runs as typed). It waits at most
   NEWS_AI_WAIT_MS: after that the reading is 'slow' and the search runs as typed. */
function ensureNewsInterp(topic) {
  if (!topic || DESK.mode === 'demo') return null;
  if (newsInterpFor(topic)) return null;
  if (newsInterpFlight && newsInterpFlight.t === topic) return newsInterpFlight.p;
  const flight = { t: topic, p: null };
  flight.p = (async () => {
    try {
      /* The request races the stopwatch. When the stopwatch wins the typed text is searched AT ONCE and the reading is noted as
         'slow' (the server's own word for it, same day-long memory, so a slow helper is not asked again every poll); the reply
         that lands later is IGNORED, never stored — a late rewrite would change the phrase in force while the as-typed search
         is out, the query guard would drop that search's rows as stale, and they would stay missing until the next poll. */
      const r = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => resolve(NEWS_AI_SLOW), NEWS_AI_WAIT_MS);
        deskFeed('desk-news', { action: 'interpret', topic }).then((v) => { clearTimeout(timer); resolve(v); }, (e) => { clearTimeout(timer); reject(e); });
      });
      if (cleanNewsTopic(readNewsTopic()) !== topic) return null;     /* retyped while it was out: not this topic's reading any more */
      if (r === NEWS_AI_SLOW) {
        setNewsInterp({ t: topic, q: topic, ai: 'slow', day: ptDateKey(new Date()) });
        return newsInterp;
      }
      let ai = typeof r.ai === 'string' && r.ai ? r.ai : 'none';
      const q = ai === 'rewrote' ? cleanNewsTopic(r.query) : '';
      if (ai === 'rewrote' && !q) ai = 'unusable';                    /* a rewrite with no phrase is no rewrite */
      setNewsInterp({ t: topic, q: q || topic, ai, day: ptDateKey(new Date()) });
      return newsInterp;   /* no note yet: it is drawn when the rows for this phrase land (refreshNews), never before */
    } catch { return null; }
    finally { if (newsInterpFlight === flight) newsInterpFlight = null; }
  })();
  newsInterpFlight = flight;
  return flight.p;
}
/* The note: what was SEARCHED when that is not what was typed (with the way back), or why the typed text was searched
   as typed. Built from the stored reading, never from a reply. The <p> is a live region that stays in the DOM — its
   text is replaced or emptied, never toggled with `hidden`, so a screen reader announces each change. */
function paintNewsNote() {
  const note = document.getElementById('newsTopicNote');
  if (!note) return;
  const t = cleanNewsTopic(readNewsTopic());
  const v = t && DESK.mode !== 'demo' ? newsInterpFor(t) : null;
  /* The note describes the search the headlines ON SCREEN came from (spec FR3) — so it is drawn only once the rows
     for this reading's phrase have landed, and never while a slower search is still out or after one failed. */
  const shown = v && v.ai !== 'same' && v.ai !== 'none'
    && DESK.data.newsTopic === v.t && DESK.data.newsQuery === (v.ai === 'rewrote' ? v.q : v.t);
  /* Idempotent: a poll that changes nothing must not rebuild the live region (a screen reader would announce the same
     sentence every few minutes, and a focused "Search as typed" button would lose its focus mid-press). */
  const key = shown ? `${v.ai}|${v.t}|${v.q}` : '';
  if ((note.dataset.k || '') === key) return;
  note.dataset.k = key;
  while (note.firstChild) note.removeChild(note.firstChild);
  if (!shown) return;
  if (v.ai === 'rewrote') {
    note.appendChild(document.createTextNode(`Showing news for “${v.q}” — you typed “${v.t}”. `));
    const b = el('button', 'news-topic-raw', 'Search as typed');
    b.type = 'button';
    b.addEventListener('click', searchNewsAsTyped);
    note.appendChild(b);
    return;
  }
  note.appendChild(document.createTextNode(`Searched as typed — ${Object.prototype.hasOwnProperty.call(NEWS_AI_WHY, v.ai) ? NEWS_AI_WHY[v.ai] : NEWS_AI_WHY.unavailable}.`));
}
/* the way back from a wrong reading: search exactly what was typed, and keep it that way until the topic changes */
function searchNewsAsTyped() {
  const t = cleanNewsTopic(readNewsTopic());
  if (!t) return;
  setNewsInterp({ t, q: t, ai: 'same', day: ptDateKey(new Date()) });
  paintNewsNote();
  const list = document.getElementById('newsList');
  if (list) list.focus({ preventScroll: true });     /* the button just left the page; keep focus somewhere sensible without raising a phone keyboard */
  refreshNews(true);
}

/* Commit on ENTER or blur, never per keystroke: each submit is a live upstream
   search, so firing one on every letter of "fed rate cut" would be twelve
   sweeps to answer one question. The ✕ is a separate control rather than
   "clear the box and press enter", since emptying a field is not obviously a
   submit and the owner would be left wondering whether it took. */
function wireNewsTopic() {
  const box = document.getElementById('newsTopic');
  const clear = document.getElementById('newsTopicClear');
  if (!box || !clear) return;
  /* The box always shows the CLEANED topic — what is actually searched. A topic of
     only unsupported characters (`???`, non-ASCII) cleans to '' and the server runs
     the unfiltered sweep, so leaving the raw text in the box would present broad
     headlines as though a filter were active. Older saves are re-cleaned here too. */
  const saved = cleanNewsTopic(readNewsTopic());
  if (saved !== readNewsTopic()) writeNewsTopic(saved);
  box.value = saved;
  const paint = () => { clear.hidden = !box.value.trim(); };
  paint();

  const commit = () => {
    const next = cleanNewsTopic(box.value);
    box.value = next;
    if (next === readNewsTopic()) { paint(); return; }   /* nothing changed — don't re-sweep */
    writeNewsTopic(next);
    setNewsInterp(null);   /* a reading belongs to ONE typing; the next refresh asks for this topic's */
    paint();
    paintNewsNote();
    /* force:true so the change is answered NOW. Without it a topic typed while
       the market is shut would sit behind the 60-minute cache and look dead. */
    refreshNews(true);
  };

  box.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') { ev.preventDefault(); box.blur(); }
    if (ev.key === 'Escape') { box.value = readNewsTopic(); paint(); box.blur(); }
  });
  box.addEventListener('blur', commit);
  box.addEventListener('input', paint);
  clear.addEventListener('click', () => { box.value = ''; commit(); box.focus(); });
}

async function refreshNews(force) {
  const topic = readNewsTopic();
  try {
    /* the reading of the typed topic first (once per typing, see above), then the search for the phrase it gave */
    const reading = ensureNewsInterp(cleanNewsTopic(topic));
    if (reading) await reading;
    /* retyped (or cleared) while the reading was out: the retype has its own refresh; this one would search an abandoned topic */
    if (cleanNewsTopic(readNewsTopic()) !== cleanNewsTopic(topic)) return;
    const query = newsQueryInForce();
    const body = {};
    if (force) body.force = true;
    if (topic) body.topic = topic;
    if (topic && query && query !== cleanNewsTopic(topic)) body.query = query;
    const news = await deskFeed('desk-news', Object.keys(body).length ? body : undefined);
    /* Drop a reply whose topic is not the one currently asked for: a slow
       search can otherwise land after the owner has retyped and repaint the
       panel with the abandoned query's headlines. The server echoes `topic`
       for exactly this. Demo has no server echo, so an undefined topic is
       treated as agreeing rather than as a mismatch. Compared against the topic
       CURRENT WHEN THE REPLY LANDS, not the one captured at call time — a stale
       reply always agrees with its own request, so that comparison could never
       drop one. */
    if (news.topic !== undefined && (news.topic || '') !== cleanNewsTopic(readNewsTopic())) return;
    /* ...and the SAME for the phrase: rows for the old reading must not land under a newer one (or under "as typed") */
    if (news.query !== undefined && (news.query || '') !== newsQueryInForce()) return;
    clearTimeout(newsRetry.timer); newsRetry.wait = 0;
    /* the feed's row clocks are UTC HH:mm — display Pacific (owner ruling) */
    /* newsWhen() overwrites `t` with the Pacific clock and adds `d`/`full`.
       It reads it.ts (full instant) and falls back to the bare it.t when the
       edge function has not been redeployed yet, so the client is safe to ship
       ahead of the function — it simply keeps today's behaviour until `ts`
       starts arriving, rather than rendering blanks. */
    DESK.data.news = (news.items || []).map(it => ({ ...it, ...newsWhen(it.ts, it.t) }));
    /* the topic THESE rows came back for — what the empty state names */
    DESK.data.newsTopic = news.topic || topic;
    DESK.data.newsQuery = news.query || DESK.data.newsTopic;   /* the phrase SEARCHED — what an empty result names */
    paintNewsNote();   /* a reading restored from storage has not painted yet */
    newsStamp = { generatedAt: news.generatedAt, asOf: news.asOf };
    feedLanded.news = Date.now();
    newsLive = true;
    renderAfterFetch(() => renderNews(DESK.data.news, liveLampFor(news.generatedAt, news.asOf)));
    return;
  } catch { /* keep last good */ }
  if (newsLive) {
    renderAfterFetch(relampNews);   /* the rows stay; the lamp must not keep saying LIVE over them */
  } else {
    renderNews(DESK.data.news, { cls: 'lamp--stale', text: 'Stale' });
    armLiveRetry(newsRetry, refreshNews, () => newsLive);
  }
}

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
/* A news row's date is relative to TODAY, so every row silently becomes wrong
   at Pacific midnight — a 23:30 headline keeps rendering undated until the next
   render. Nothing else re-renders in time: the off-hours feed poll is hourly and
   midnight is always off-hours. Repainting on the date rollover bounds that to
   one tick instead of an hour. It fires ONLY when the date actually changes, so
   the normal case is a string compare every 30s and no DOM work at all. */
let lastPtDate = ptDateKey(new Date());
function retickNewsDate() {
  const today = ptDateKey(new Date());
  if (today === lastPtDate) return;
  lastPtDate = today;
  /* Patch the date spans IN PLACE rather than calling renderNews(): the lamp is
     built fresh at each of its call sites out of feed state, so re-rendering
     here would mean reconstructing it, and getting that wrong would light a
     healthy feed STALE (or worse, LIVE when it is not) to fix a date. Same
     reasoning — and the same data-attribute idiom — as retickStamps above. */
  for (const when of document.querySelectorAll('.news-time[data-news-ts]')) {
    const label = newsDateLabel(when.dataset.newsTs);
    const existing = when.querySelector('.news-date');
    if (label && existing) existing.textContent = label;
    else if (label) when.insertBefore(el('span', 'news-date', label), when.firstChild);
    else if (existing) existing.remove();
  }
}
function retickStamps() {
  for (const el of document.querySelectorAll('[data-stamp-tail="age"]')) {
    el.textContent = fmtUpdated(el.dataset.stampAt || '', el.dataset.stampAsof || '', 'age')
      + (el.dataset.stampSuffix || '');
  }
  retickNewsDate();
  relampFeeds(true);   /* a poller that stopped landing lamps STALE by age, not never */
  stripUpdate();       /* the strip's tooltips say when the next refresh is due */
}
setInterval(retickStamps, STAMP_TICK_MS);

/* 5 min while the US session is open, 60 min closed (Clarification 6) — plus a
   short post-close settle grace (withinCloseSettleGrace, data.js) that keeps the
   5-min cadence for CLOSE_SETTLE_GRACE_MIN after 4pm ET so a late-posting final
   print gets picked up quickly instead of freezing for a full hour. Paused
   while the tab is hidden, refreshed immediately on return. feedPollTick is
   also reused by the manual "Refresh now" masthead button (force:true bypasses
   every server-side cache too — see the desk-* edge functions' `force` param). */
/* Refresh the quote/fundamentals strip for the symbol currently on the charts
   workbench. One symbol, one call, and quote-proxy caches it server-side, so
   this rides the fast market cadence rather than the 5-minute all-feeds tick:
   it is a live price the owner reads against the tape, and it was the one
   number on the desk that never refreshed at all (owner report 2026-07-31). */
function refreshWbQuote(force) {
  const sym = wbState && wbState.sym;
  if (sym) maybeFetchWbInfo(sym, force);
}

let feedPollTimer = 0, feedPollDueAt = 0;   /* …DueAt: when the armed poll fires (the panel strip says it, U3) */
async function feedPollTick(force) {
  /* loadWatchlist belongs here, not just at boot (Codex review, PR #188):
     without it a page left open never refetches quotes, and the panel's lamp
     stays LIVE from the first render while the prices behind it go hours
     stale — the exact lie the lamp exists to prevent. */
  await Promise.all([refreshMarket(force), refreshNews(force), loadHeatmap(force), loadCharts(force), loadWatchlist(force)]);
  refreshWbQuote(force); /* the charts quote readout — see the note on wbInfoCache */
  renderMasthead(); /* the masthead lamp tracks the freshest market fetch */
}
function scheduleFeedPoll() {
  clearTimeout(feedPollTimer);
  if (document.hidden) return; /* visibilitychange rearms */
  const openCadence = marketSessionOpen() || withinCloseSettleGrace();
  /* finally: a throw in the tick (a render fault, a rejected feed) used to skip
     the re-arm, ending the poll chain silently for the life of the tab */
  const ms = openCadence ? 5 * 60000 : 60 * 60000;
  feedPollDueAt = Date.now() + ms;
  feedPollTimer = setTimeout(async () => { try { await feedPollTick(false); } finally { scheduleFeedPoll(); } }, ms);
}

/* Prices move far faster than headlines, sector sweeps or watchlist OHLC, so
   the MARKET feed gets its own 1-minute poll while the session is open —
   separate from the 5-minute all-feeds tick above (owner report 2026-07-28:
   the tiles read visibly behind a live IBKR quote). Splitting it matters:
   desk-market is a cheap call, while desk-heatmap's screener sweep and
   desk-charts' 25-symbol OHLC pull are the expensive ones, and dragging those
   to a 1-minute cadence would multiply quota for data that barely changes.
   Runs during the open session, the post-close settle grace, AND the
   POST-MARKET window (16:00–20:00 ET, owner request 2026-07-30 + Codex review,
   PR #199). That last one is not optional now that the tiles show after-hours
   prices: without it the poller stopped at the bell and an on-screen extended
   quote could sit nearly two hours behind the tape, which is precisely the
   window the feature exists for. Once 20:00 ET passes and prices really are
   frozen, the hourly all-feeds tick covers it again.
   Outside those windows it does NOT stop: it re-checks the clock once a minute
   (no request) and starts polling when the bell rings. It used to simply return,
   and nothing but a tab switch or "Refresh now" called it again, so a tab opened
   before 09:30 ET updated the tiles every 5 minutes all session (audit
   2026-10-25, I3). The same check moves the all-feeds tick off its hourly
   closed cadence at the open instead of up to an hour late. */
const MARKET_POLL_MS = 60000;
let marketPollTimer = 0, marketPollDueAt = 0;
let marketPollIdle = false; /* the last check found the market shut */
function scheduleMarketPoll() {
  clearTimeout(marketPollTimer);
  if (document.hidden) return; /* visibilitychange rearms */
  /* postMarketOpen(): 16:00–20:00 ET, when extended prints are still arriving */
  if (!(marketSessionOpen() || withinCloseSettleGrace() || postMarketOpen())) {
    marketPollIdle = true;
    marketPollDueAt = 0;   /* a clock check, not a fetch */
    marketPollTimer = setTimeout(scheduleMarketPoll, MARKET_POLL_MS);
    return;
  }
  if (marketPollIdle) { marketPollIdle = false; scheduleFeedPoll(); }
  marketPollDueAt = Date.now() + MARKET_POLL_MS;
  marketPollTimer = setTimeout(async () => {
    try {
      await refreshMarket(false);
      refreshWbQuote(false); /* same cadence as the tiles — it is the same kind of number */
      renderMasthead();
    } finally { scheduleMarketPoll(); }
  }, MARKET_POLL_MS);
}
function startFeedPolling() {
  if (DESK.mode === 'demo' || !DESK_DB.url) return;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { clearTimeout(feedPollTimer); clearTimeout(marketPollTimer); }
    else {
      /* Re-lamp BEFORE the refetch, not just after it. Polling is paused while
         hidden, so a tab that sat in the background for half an hour comes back
         showing half-hour-old prices under the lamp they were rendered with —
         LIVE. The refetch fixes that, but only once it lands; until then the
         first thing the owner sees is a stale number claiming to be current,
         which is exactly the moment a figure gets compared against a broker
         screen and lands wrong. Every poller feed, not just the market one. */
      relampFeeds();
      feedPollTick(false).finally(() => { scheduleFeedPoll(); scheduleMarketPoll(); });
    }
  });
  scheduleFeedPoll();
  scheduleMarketPoll();
}
/* Manual force-refresh (owner request 2026-07-27): bypasses BOTH the client
   poll cooldown and every desk-* edge function's in-memory cache, so a click
   guarantees a fresh upstream pull for market/news/heatmap/charts/economy at once
   — the "everything's guaranteed fresh" button. renderMasthead() (inside
   feedPollTick) rebuilds this very button, and while `refreshNowPending` it
   rebuilds it in the pending state; the finally below rebuilds it once BOTH
   requests are done, which is what restores the enabled label.
   Re-arms the regular poll afterward. */
let refreshNowPending = false;
async function refreshNowClicked() {
  if (refreshNowPending || DESK.mode === 'demo' || !DESK_DB.url) return;
  refreshNowPending = true;
  const btn = document.getElementById('refreshNowBtn');
  if (btn) { btn.disabled = true; btn.textContent = 'Refreshing…'; }
  clearTimeout(feedPollTimer); clearTimeout(marketPollTimer);
  try {
    await Promise.all([feedPollTick(true), refreshEcon(true), econLiveFetch(true), econCrudeFetch(true)]);
    /* 1D picked after the quote had landed but while desk-econ was still out starts its bars on its own: still part of this refresh */
    for (const p of [econBars.p, econBarsWk.p]) if (p) await p.catch(() => {});
  } finally {
    refreshNowPending = false;
    renderMasthead();
    scheduleFeedPoll(); scheduleMarketPoll();
  }
}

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

function econRow(r, chartsMatch) {
  const dec = econDec(r);
  const missing = r.status === 'missing' || !Number.isFinite(fmtToNum(r.value));
  const stale = r.status === 'stale';
  const isNew = econRowIsNew(r);
  const li = el('li', 'econ-row' + (missing ? ' is-missing' : '') + (stale ? ' is-stale' : '') + (isNew ? ' is-new' : ''));
  li.dataset.id = String(r.id);
  li.dataset.status = String(r.status || 'ok');
  li.dataset.cadence = String(r.cadence || '');

  const info = el('div', 'econ-info');
  /* the label gets the whole line to itself — a tag beside "Unemployment" truncated it */
  info.appendChild(el('div', 'econ-label', String(r.label || r.id)));

  const figs = el('div', 'econ-figs');
  figs.appendChild(el('span', 'econ-val', econValueText(r)));
  /* the change: its arrow in the usual muted ink and ONLY the digits after it green (up) or red (down) — owner 2026-10-02: "only the digit
     after the up pointer and the digit after the down pointer", never the value; a real zero or an unknown change stays neutral. The text
     is still "▼ 0.10" end to end (textContent), the arrow is still there for anyone who cannot tell the colours apart. */
  const dText = missing ? '—' : econDeltaText(r), dEl = el('span', 'econ-delta'), dm = /^([▲▼=]) (.+)$/.exec(dText);
  if (dm) {
    const dn = fmtToNum(r.delta);
    dEl.append(dm[1] + ' ', el('span', 'econ-delta-n' + (dm[1] === '▲' && dn > 0 ? ' up' : dm[1] === '▼' && dn < 0 ? ' down' : ''), dm[2]));
  } else dEl.textContent = dText;
  figs.appendChild(dEl);
  info.appendChild(figs);
  /* the date the reading is FOR — the honest signal: a yield is a daily RATE (Treasury's 3:30 pm ET snapshot, posted late in the
     afternoon, or FRED's a business day later), never intraday — with the row's tag (NEW / STALE / NO DATA) beside it */
  const sub = el('div', 'econ-sub');
  /* a LIVE row (the yields, 2026-10-01) names the Pacific CLOCK of its quote when that is today, the date otherwise, and says
     LIVE while the quote is fresh, LAST once it has stopped moving with the bond session CLOSED (after the bell, a weekend) —
     and NOT LIVE, in a solid chip, whenever the session is OPEN and there is no fresh quote: the owner wants to KNOW when CNBC
     is not giving real time (no fallback stands in; the row keeps its official reading, its date and its own source) */
  const now = Date.now(), liveState = missing ? '' : econLiveState(r, now), crudeState = missing ? '' : econCrudeState(r, now);
  sub.appendChild(el('span', 'econ-date', missing ? '—' : r.crude ? econCrudeWhen(r) : r.live ? econLiveWhen(r) : econDateLabel(r.asOf, r.cadence)));
  if (r.live) li.dataset.live = '1';
  if (r.crude) li.dataset.crude = crudeState;
  if (liveState === 'live' || liveState === 'last') sub.appendChild(el('span', 'econ-tag', liveState === 'live' ? 'LIVE' : 'LAST'));
  else if (liveState === 'notlive') { sub.appendChild(el('span', 'econ-tag econ-nolive', 'NOT LIVE')); li.dataset.notlive = '1'; }
  /* a futures price: DELAYED while it is arriving (Yahoo runs ~10 minutes behind, so it is never called LIVE), LAST once the market is
     shut, and the solid NOT LIVE chip when the market is open and no new price has come */
  if (crudeState === 'delayed' || crudeState === 'last') sub.appendChild(el('span', 'econ-tag', crudeState === 'delayed' ? 'DELAYED' : 'LAST'));
  else if (crudeState === 'notlive') { sub.appendChild(el('span', 'econ-tag econ-nolive', 'NOT LIVE')); li.dataset.notlive = '1'; }
  if (isNew) sub.appendChild(el('span', 'econ-new', 'NEW'));
  if (stale) sub.appendChild(el('span', 'econ-tag', 'STALE'));
  else if (missing) sub.appendChild(el('span', 'econ-tag', 'NO DATA'));
  info.appendChild(sub);
  const srcText = missing ? '' : econSourceLabel(r);   /* no reading, no source to credit */
  if (srcText) info.appendChild(el('div', 'econ-src', 'Source: ' + srcText));
  li.appendChild(info);

  /* the chart, to the RIGHT of the value block. On 1D the yields draw CNBC's intraday bars and every other row says it has none. */
  const chart = el('div', 'econ-chart');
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
      if (r.pointsNote) chart.appendChild(el('span', 'econ-cap econ-note', String(r.pointsNote)));
      else if (wk && wk.why === 'failed') chart.appendChild(el('span', 'econ-cap econ-note', 'daily closes'));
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
  li.appendChild(chart);

  /* every fact in the tooltip too, including what is not on the row: where the number came from */
  const why = [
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
  li.title = why;
  if (isNew) {
    const ack = () => econAck([String(r.id)]);
    li.addEventListener('pointerenter', ack);
    li.addEventListener('click', ack);
  }
  return li;
}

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

/* ── one chart, big and interactive (owner request 2026-12-24: "expand on these charts and have it be more interactive … X out of it to
   get back to the original dashboard") ─────────────────────────────────────────────────────────────────────────────────────────────
   A click on a row's chart opens it in a window: the same plot (econPlot) at full size, with a crosshair that reads every point, its own
   span buttons and a zoom (drag across it, the buttons, or + and −). The span and the zoom are the WINDOW's: nothing here touches the
   panel's span, so closing it leaves the dashboard as it was. The data is the panel's own — the rows, CNBC's bars, the futures' bars —
   and only a desk-econ span the panel is not showing is asked for (econBigLoad). Real data or nothing, as everywhere. */
const ECON_BIG_MIN = 4;   /* the fewest points a zoom may leave */
/* got: span → { at, out, okAt, failed }: the last attempt, the last GOOD reply and when it landed, and whether the last attempt failed;
   busy: the spans being asked for, a new object at each opening (econBigLoad); win: the zoom's first and last point key; cur: the key of the point being read;
   drag: the index a mouse drag began at; sig: what is drawn, so a poll that changes nothing leaves the crosshair alone */
const econBig = { id: '', tf: '', got: {}, busy: {}, win: null, cur: null, drag: null, sig: '', pts: [], row: null, bars: false };
const econBigEl = id => document.getElementById('econBig' + id);
const econHasBars = id => Object.hasOwn(ECON_LIVE, id) || Object.hasOwn(ECON_CRUDE, id);

function openEconBig(id, opener) {
  Object.assign(econBig, { id, tf: econTf === '1d' && !econHasBars(id) ? econRange : econTf, got: {}, busy: {}, win: null, cur: null, drag: null, sig: '' });
  econBigChrome();
  openModal(econBigEl('Backdrop'), { initialFocus: econBigEl('CloseBtn'), restoreFocusTo: opener, onDismiss: closeEconBig });
  econBigSync();   /* after it opens: the chart is laid out from its real box */
}
function closeEconBig() {
  const id = econBig.id;
  econBig.id = '';
  econBigEl('Chart').textContent = '';
  closeModal(econBigEl('Backdrop'));
  econFocusOpen(id);   /* the row may have been rebuilt meanwhile, and the opener with it */
}
function econBigChrome() {
  const host = econBigEl('Tf');
  host.textContent = '';
  for (const [key, label, words] of ECON_TFS) {
    const b = el('button', '', label);
    b.type = 'button';
    b.dataset.tf = key;
    b.title = 'Show the last ' + words;
    if (key === '1d' && !econHasBars(econBig.id)) { b.disabled = true; b.title = 'No 1-day data: a monthly indicator has no intraday series'; }
    b.setAttribute('aria-pressed', String(key === econBig.tf));
    b.addEventListener('click', () => {
      if (key === econBig.tf) return;
      Object.assign(econBig, { tf: key, win: null, cur: null });
      for (const x of host.children) x.setAttribute('aria-pressed', String(x === b));
      econBigSync();
    });
    host.appendChild(b);
  }
}
/* The desk-econ reply for the window's span: the panel's own when it is showing that span, else the one asked for here. */
function econBigPayload() {
  if (DESK.mode === 'demo') return buildDemoEcon(econBig.tf);
  if (econState.shown && econState.shown.range === econBig.tf) return econState.shown;
  const g = econBig.got[econBig.tf];
  return g ? g.out : null;
}
/* Ask for what the window's span needs and does not have (or has aged out). A failure is asked again after ECON_RETRY_S: econBigSync runs on
   every repaint, the 30 s ticker's included. */
function econBigLoad() {
  if (DESK.mode === 'demo' || !DESK_DB.url) return;
  const { id, tf } = econBig, view = econBarsView(tf);
  if (view && Object.hasOwn(ECON_LIVE, id) && tf !== econTf && Date.now() - view.store.at > ECON_LIVE_FAST_S * 1000) econBarsFetch(false, tf).catch(() => {});
  if (tf === '1d' || Object.hasOwn(ECON_CRUDE, id) || (econState.shown && econState.shown.range === tf)) return;
  const g = econBig.got[tf], busy = econBig.busy;
  /* one request per span at a time, however the spans are switched meanwhile */
  if (busy[tf] || (g && Date.now() - g.at < (g.failed ? ECON_RETRY_S : econState.refreshSec) * 1000)) return;
  busy[tf] = true;
  deskEcon(tf).catch(() => null).then(out => {
    if (econBig.id !== id || econBig.busy !== busy) return;   /* closed, or closed and opened again: this answers an earlier window */
    delete busy[tf];
    const now = Date.now(), ok = out && Array.isArray(out.rows) && (!out.range || out.range === tf);
    econBig.got[tf] = ok ? { at: now, out, okAt: now, failed: false } : { out: null, okAt: 0, ...g, at: now, failed: true };   /* a failed refresh keeps the last good reply, and says so */
    renderAfterFetch(econBigSync);
  });
}
/* Why the readings on screen are not a fresh reply, or ''. */
function econBigAged(row) {
  const own = econState.shown && econState.shown.range === econBig.tf, g = own ? { failed: econState.failed, okAt: econState.landedAt } : econBig.got[econBig.tf];
  if (g && g.failed) return 'The last refresh failed; these readings were fetched ' + fmtShortDate(ptDateKey(new Date(g.okAt))) + ', ' + fmtClockBare(new Date(g.okAt).toISOString()) + ' PT.';
  return row.status === 'stale' ? 'The source could not be refreshed; these are its last good readings.' : '';
}
/* { row, pts, bars, note, why }: what the window's span has to draw. `why` is the sentence shown when that is nothing. */
function econBigData() {
  const { id, tf } = econBig, now = Date.now(), demo = DESK.mode === 'demo', fut = Object.hasOwn(ECON_CRUDE, id);
  const clean = pts => (Array.isArray(pts) ? pts : []).filter(p => Array.isArray(p) && Number.isFinite(fmtToNum(p[1])));
  let note = '', aged = '';
  /* a futures row that has aged out (econCrudeRows) takes its chart with it, on every span */
  const held = fut && !demo ? econCrudeRows(now, tf).find(r => r.id === id) : null;
  if (fut && !demo && (!held || held.status === 'missing')) return { pts: [], why: held ? 'No chart: ' + held.why + '.' : 'Loading…' };
  if (tf === '1d' || (tf === '1w' && econHasBars(id))) {
    const wk = tf === '1w', m = econCrude.m[id] || {};
    const e = !fut ? econBarsFor(id, tf) : demo ? { pts: buildDemoCrudeBars(id, now, wk) }
      : { pts: (wk ? m.week : m.pts) || [], why: m.why, detail: m.why ? m.detail : 'the quote feed sent no intraday prices' };
    if (e && e.pts.length >= 2) return { pts: e.pts, bars: true, note: e.why ? 'The last refresh failed (' + e.detail + '); these are the last good prices.' : '' };
    if (!wk) return { pts: [], why: e ? 'No 1-day chart: ' + e.detail + '.' : 'Loading…' };
    note = e ? 'Daily closes: the 5-day prices are unavailable (' + e.detail + ').' : 'Daily closes while the 5-day prices load.';
  }
  let row = null;
  if (held) {
    row = held;
    if (row.crude.histWhy) aged = row.crude.histWhy[0].toUpperCase() + row.crude.histWhy.slice(1) + '.';
  } else {
    const p = econBigPayload(), r = p && p.rows.find(x => x.id === id);
    if (!p) return { pts: [], why: econBig.got[tf] ? 'This span is unavailable right now. Trying again shortly.' : 'Loading…' };
    if (r) { row = econLiveRow(r, now); if (!demo) aged = econBigAged(r); }
  }
  const pts = clean(row && row.points);
  if (pts.length < 2) return { pts: [], why: aged && held ? aged : 'There are no readings to draw for this span.' };
  if (row.pointsNote) note = 'Shows ' + String(row.pointsNote).replace(' - ', ', ') + '.';
  return { pts, bars: false, note: [note, aged].filter(Boolean).join(' ') };
}
/* One reading's date, in full: a bar carries its Pacific clock, a monthly reading names its month. */
function econBigWhen(key) {
  if (econBig.bars) { const d = new Date(key); return fmtShortDate(ptDateKey(d)) + ', ' + fmtClockBare(d.toISOString()) + ' PT'; }
  const s = String(key);
  return econBig.row.cadence === 'monthly' ? MONTHS[+s.slice(5, 7) - 1] + ' ' + s.slice(0, 4) : fmtShortDate(s) + ', ' + s.slice(0, 4);
}
const econBigVal = v => econValueText({ ...econBig.row, value: v });
/* the move between two readings: dollars, or points (a yield going from 5.35% to 5.22% did not move "0.13%"); neutral ink — it is a span's change, not the panel's change figure */
function econBigMove(a, b) {
  const { pre } = econBig.row, t = econDeltaText({ ...econBig.row, delta: Number((b - a).toFixed(econDec(econBig.row))) });
  return pre ? t.replace(' ', ' ' + pre) : t + ' pts';
}
/* Bring the open window up to date: its header from the panel's own row, its chart when the data under it changed. */
function econBigSync() {
  if (!econBig.id || econBig.drag != null) return;   /* never redrawn under a drag: its end syncs */
  const li = document.querySelector('#econList .econ-row[data-id="' + econBig.id + '"]');
  const shown = econWithCrude((econState.shown && econState.shown.rows) || [], econCrudeRows(Date.now())).find(r => r.id === econBig.id);
  if (li && shown) {
    econBigEl('Title').textContent = String(shown.label || shown.id);
    const copy = ['.econ-figs', '.econ-date', '.econ-tag', '.econ-src'].flatMap(q => [...li.querySelectorAll(q)].map(n => n.cloneNode(true)));
    econBigEl('Now').replaceChildren(...copy);
    econBig.row = shown;
  }
  if (!econBig.row) return;
  econBigLoad();
  const d = econBigData();
  if (d.bars !== undefined) econBig.bars = d.bars;
  /* CNBC's bars carry a third decimal the daily rate does not */
  if (d.bars && Object.hasOwn(ECON_LIVE, econBig.id)) econBig.row = { ...econBig.row, decimals: 3 };
  const sig = JSON.stringify([econBig.tf, d.why || '', d.note || '', econBig.row.decimals, d.pts]);
  if (sig === econBig.sig) return;
  econBig.sig = sig;
  econBig.pts = d.pts;
  econBig.why = d.why || '';
  econBig.note = d.note || '';
  econBigDraw();
}
/* the points inside the zoom; a zoom the data has moved out from under is dropped */
function econBigShown() {
  const { pts, win } = econBig;
  if (!win) return pts;
  const cut = pts.filter(p => p[0] >= win[0] && p[0] <= win[1]);
  if (cut.length >= ECON_BIG_MIN) return cut;
  econBig.win = null;
  return pts;
}
function econBigDraw() {
  const chart = econBigEl('Chart'), pts = econBigShown(), n = pts.length, held = document.activeElement;
  let hadFocus = chart.contains(held);
  chart.textContent = '';
  chart.classList.toggle('is-px', !!econBig.row.pre);
  econBigEl('In').disabled = n <= ECON_BIG_MIN;
  econBigEl('Out').disabled = econBigEl('All').disabled = !econBig.win;
  if (held && held.disabled) hadFocus = true;   /* Reset turns itself off: focus goes to the chart, never to nothing */
  const stats = econBigEl('Stats');
  stats.textContent = '';
  stats.hidden = n < 2;
  econBigEl('Note').textContent = econBig.note;
  if (n < 2) { chart.appendChild(el('p', 'econ-big-empty', econBig.why)); if (hadFocus) econBigEl('CloseBtn').focus(); return; }

  const max = Math.max(3, Math.floor((chart.clientWidth - 52) / 64)), r = econBig.row, a = pts[0], b = pts[n - 1];
  const ticks = !econBig.bars ? econXTicksDates(pts, r.cadence, max) : b[0] - a[0] <= 36 * 3600000 ? econXTicksIntraday(pts, max) : econXTicksWeek(pts, max);
  const span = econBigWhen(a[0]) + ' – ' + econBigWhen(b[0]);
  econPlot(chart, pts, (r.label || r.id) + ', ' + n + (econBig.bars ? ' prices' : ' readings'), r, ticks, span, { yMax: 7 });

  /* the reading layer is a slider to a keyboard or a screen reader: the arrows walk the readings and each is announced */
  const hit = el('div', 'econ-hit');
  hit.tabIndex = 0;
  for (const [k, v] of Object.entries({ role: 'slider', 'aria-label': (r.label || r.id) + ' reading', 'aria-valuemin': 0, 'aria-valuemax': n - 1 })) hit.setAttribute(k, v);
  for (const c of ['econ-pick', 'econ-cross', 'econ-dot', 'econ-tip']) { const m = el('div', c); m.hidden = true; hit.appendChild(m); }
  chart.querySelector('.econ-plot').appendChild(hit);
  econBigWireHit(hit, pts);
  econBigRead(hit, pts);
  if (hadFocus) hit.focus({ preventScroll: true });

  /* thinning keeps every bucket's extremes, so the high and the low are the span's true ones */
  let hi = a, lo = a;
  for (const p of pts) { if (p[1] > hi[1]) hi = p; if (p[1] < lo[1]) lo = p; }
  for (const [k, v, when] of [['Change', econBigMove(a[1], b[1]), span], ['High', econBigVal(hi[1]), econBigWhen(hi[0])], ['Low', econBigVal(lo[1]), econBigWhen(lo[0])]]) {
    const s = el('span');
    s.append(el('b', '', k), v + ' ', el('span', 'wl-detail-muted', when));
    stats.appendChild(s);
  }
}
/* Put the crosshair, its dot and its label on the reading held (`cur`) — or, during a drag, the picked stretch and the move across it. */
function econBigRead(hit, pts) {
  const n = pts.length, at = pts.findIndex(p => p[0] === econBig.cur), i = at < 0 ? n - 1 : at;
  const [pick, cross, dot, tip] = hit.children, vals = pts.map(p => fmtToNum(p[1])), lo = Math.min(...vals), span = Math.max(...vals) - lo;
  const x = k => 1 + 98 * k / (n - 1);   /* the svg's own x for a point, in % (econSpark) */
  const from = econBig.drag, dragged = from != null && from !== i;
  hit.setAttribute('aria-valuenow', i);
  hit.setAttribute('aria-valuetext', econBigWhen(pts[i][0]) + ', ' + econBigVal(pts[i][1]));
  cross.hidden = dot.hidden = tip.hidden = at < 0;
  pick.hidden = !dragged;
  if (at < 0) return;
  cross.style.left = dot.style.left = x(i) + '%';
  dot.style.top = econSparkY(vals[i], lo, span) / ECON_SPARK_H * 100 + '%';
  if (dragged) {
    const [p, q] = from < i ? [from, i] : [i, from];
    pick.style.left = x(p) + '%'; pick.style.width = x(q) - x(p) + '%';
    tip.replaceChildren(el('b', '', econBigMove(vals[p], vals[q])), econBigWhen(pts[p][0]) + ' – ' + econBigWhen(pts[q][0]));
  } else tip.replaceChildren(el('b', '', econBigVal(vals[i])), econBigWhen(pts[i][0]));
  /* beside the crosshair, on the side with room, always inside the plot, and in the half the line is not in */
  const W = hit.clientWidth, w = tip.offsetWidth, px = x(i) / 100 * W;
  tip.style.left = Math.max(0, Math.min(W - w, px + 12 + w > W ? px - 12 - w : px + 12)) + 'px';
  tip.classList.toggle('is-low', parseFloat(dot.style.top) < 50);
}
function econBigWireHit(hit, pts) {
  const n = pts.length;
  const near = ev => { const b = hit.getBoundingClientRect(); return Math.max(0, Math.min(n - 1, Math.round(((ev.clientX - b.left) / b.width * 100 - 1) / 98 * (n - 1)))); };
  const read = i => { econBig.cur = pts[i][0]; econBigRead(hit, pts); };
  const end = (ev, zoom) => {
    const from = econBig.drag, to = near(ev);
    if (from == null) return;
    econBig.drag = null;
    if (zoom && Math.abs(to - from) + 1 >= ECON_BIG_MIN) econBigZoom(pts[Math.min(from, to)][0], pts[Math.max(from, to)][0]);
    else econBigRead(hit, pts);
    econBigSync();   /* whatever landed during the drag */
  };
  hit.addEventListener('pointerdown', ev => {
    if (ev.button !== 0) return;
    if (ev.pointerType === 'mouse') { econBig.drag = near(ev); hit.setPointerCapture(ev.pointerId); }   /* a finger reads; the buttons zoom */
    read(near(ev));
  });
  hit.addEventListener('pointermove', ev => read(near(ev)));
  hit.addEventListener('pointerup', ev => end(ev, true));
  hit.addEventListener('pointercancel', ev => end(ev, false));
  hit.addEventListener('pointerleave', ev => { if (ev.pointerType === 'mouse' && econBig.drag == null) { econBig.cur = null; econBigRead(hit, pts); } });
  hit.addEventListener('dblclick', () => econBigZoom());
  hit.addEventListener('keydown', ev => {
    const at = pts.findIndex(p => p[0] === econBig.cur), i = at < 0 ? n - 1 : at;
    const to = { ArrowLeft: at < 0 ? i : i - 1, ArrowDown: at < 0 ? i : i - 1, ArrowRight: i + 1, ArrowUp: i + 1, PageDown: i - 10, PageUp: i + 10, Home: 0, End: n - 1 }[ev.key];
    if (to !== undefined) read(Math.max(0, Math.min(n - 1, to)));
    else if (ev.key === '+' || ev.key === '=') econBigStep(0.5);
    else if (ev.key === '-') econBigStep(2);
    else return;
    ev.preventDefault();
  });
}
/* Zoom to the stretch between two point keys; with none, back to the whole span. */
function econBigZoom(a, b) {
  econBig.win = a === undefined || (a === econBig.pts[0][0] && b === econBig.pts[econBig.pts.length - 1][0]) ? null : [a, b];
  econBigDraw();
}
/* The buttons and keys: `k` times as many points, around the reading held, else against the newest end. */
function econBigStep(k) {
  const all = econBig.pts, pts = econBigShown(), size = Math.min(all.length, Math.max(ECON_BIG_MIN, Math.round(pts.length * k)));
  if (!all.length) return;
  const key = pts.some(p => p[0] === econBig.cur) ? econBig.cur : null, c = all.findIndex(p => p[0] === key);
  const from = c < 0 ? all.indexOf(pts[pts.length - 1]) - size + 1 : c - Math.floor(size / 2);
  const i = Math.max(0, Math.min(all.length - size, from));
  econBigZoom(all[i][0], all[i + size - 1][0]);
}
function wireEconBig() {
  econBigEl('CloseBtn').addEventListener('click', closeEconBig);
  econBigEl('In').addEventListener('click', () => econBigStep(0.5));
  econBigEl('Out').addEventListener('click', () => econBigStep(2));
  econBigEl('All').addEventListener('click', () => econBigZoom());
  econWatchAxes(econBigEl('Chart'));
  window.addEventListener('resize', () => { if (econBig.id && econBig.drag == null && econBig.row) econBigDraw(); });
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

/* ── market widgets: embedded third-party (TradingView) widgets. Each loads as
   a DIRECT cross-origin iframe on tradingview-widget.com — NOT a srcdoc doc.
   That matters for isolation: a srcdoc frame inherits the PARENT's origin, so
   `allow-same-origin` there would make the vendor script same-origin with the
   desk (able to read sessionStorage/the PIN). A real cross-origin src gives the
   frame TradingView's own origin, so the browser's same-origin policy walls it
   off from the desk entirely — it can't reach our DOM, the PIN, or account
   data. Roster is owner-editable (config/widgets.json); these are the fallback.
   Mode-independent: live external data in demo and live. */
const WIDGET_PATHS = {
  'ticker-tape': 'ticker-tape',
  'events': 'events',
  'market-overview': 'market-overview',
  'mini-symbol-overview': 'mini-symbol-overview',
  'advanced-chart': 'advanced-chart',
  'timeline': 'timeline',
  'screener': 'screener',
};
/* Fallback when config/widgets.json cannot be read. EMPTY on purpose since the embeds
   were retired (owner ruling 2026-08-07): the old TradingView + FRED pair here meant a
   transient fetch failure brought vendor iframes — and their JS — back onto a desk
   that promises to run none. Re-adding a widget is a config edit, not a code edit. */
const WIDGET_DEFAULTS = [];

function widgetSrc(path, config) {
  /* the URL TradingView's own loader builds: widget name in the path, the
     config as a URL-encoded JSON fragment */
  return 'https://www.tradingview-widget.com/embed-widget/' + path + '/?locale=en#'
    + encodeURIComponent(JSON.stringify(config || {}));
}

/* FRED's "Economy at a glance" widget — a self-contained cross-origin iframe on
   research.stlouisfed.org (a SECOND embed provider beside TradingView). Same
   isolation as the TradingView frames: a real cross-origin src, so the browser
   same-origin policy walls the frame off from the desk; it's a standalone iframe
   with no parent-page vendor script, and no desk data ever crosses. */
const FRED_GLANCE_SRC = 'https://research.stlouisfed.org/fred-glance-widget.php';

/* Resolve a widget spec to its iframe src. TradingView widgets build a
   tradingview-widget.com URL from the widget name + config; a FRED widget uses
   the provider's own URL (spec.src lets the owner paste a configure-generated
   one to pick a custom set of series). Returns null for an unknown type. */
function widgetFrameSrc(spec) {
  if (spec.type === 'fred-glance') return spec.src || FRED_GLANCE_SRC;
  const path = WIDGET_PATHS[spec.type];
  return path ? widgetSrc(path, spec.config) : null;
}

/* Build a widget's bare iframe — no card, no caption (owner mock, 2026-07-16).
   The src is stashed on _src, NOT set yet: loadWidgets defers it to the first
   user interaction so no vendor frame ever loads on initial paint (perf +
   privacy, and keeps the S1 console gate clean). */
function buildWidgetFrame(spec) {
  const src = widgetFrameSrc(spec);
  if (!src) return null;
  const frame = document.createElement('iframe');
  frame.className = 'widget-frame';
  frame.title = spec.title || spec.type;
  frame.setAttribute('referrerpolicy', 'no-referrer');
  /* cross-origin src (below) already isolates via same-origin policy; the
     sandbox is defence-in-depth. allow-same-origin here refers to the frame's
     OWN vendor origin (TradingView or FRED, so its widget storage works), NOT
     the desk's. */
  frame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox');
  /* Permissions-Policy grant for the vendor frame: TradingView's widgets probe
     the motion sensors, so without this Chromium logs "accelerometer is not
     allowed" on hydrate (harmless to the widget, but it trips the S3 console
     gate). Grant ONLY the motion sensors — deliberately NOT camera/microphone/
     geolocation/clipboard/payment, which the widgets never need and which would
     be a real surface. Scoped to this frame's own vendor origin. */
  frame.setAttribute('allow', 'accelerometer; gyroscope; magnetometer');
  frame.style.height = (Number(spec.height) || 400) + 'px';
  /* per-widget width for the accounts row, read by the --widget-w CSS hook
     (strip frames ignore it — their CSS width stays 100%) */
  if (spec.width) frame.style.setProperty('--widget-w', Number(spec.width) + 'px');
  frame._src = src;
  return frame;
}

async function loadWidgets() {
  const row   = document.getElementById('acctWidgets');
  const strip = document.getElementById('widgetStrip');
  if (!row && !strip) return;
  /* An EMPTY roster means "no widgets", not "use the defaults" (owner ruling
     2026-08-07, when both embeds were retired). The old test was `cfg.length`,
     which made [] indistinguishable from a missing file and silently restored
     the built-in pair — so there was no way to turn the embeds off from config
     at all. Only a fetch/parse failure falls back now; a valid array is
     authoritative whatever its length. */
  let specs = WIDGET_DEFAULTS;
  try {
    const cfg = await fetchPublic('config/widgets.json');
    if (Array.isArray(cfg)) specs = cfg;
  } catch { /* committed config missing/unreachable → built-in defaults */ }
  /* slot:'strip' widgets (the ticker tape) render in the full-width top strip;
     everything else renders as a bare compact frame in the row under the
     account cards (owner mock 2026-07-16 — the two widget panels are gone;
     the row's static stamp in the markup names both sources, and CSS hides
     row + stamp when nothing renders). */
  const isStrip = s => s && s.slot === 'strip';
  const rowSpecs   = specs.filter(s => s && !isStrip(s)).slice(0, 6);
  const stripSpecs = specs.filter(isStrip).slice(0, 2);

  const hydrate = f => { if (f._src) { f.src = f._src; f._src = null; } };
  const renderInto = (container, specList) => {
    const frames = [];
    if (!container) return frames;
    while (container.firstChild) container.removeChild(container.firstChild);
    for (const spec of specList) {
      const frame = buildWidgetFrame(spec);
      if (frame) { container.appendChild(frame); frames.push(frame); }
    }
    return frames;
  };
  const frames = [...renderInto(row, rowSpecs), ...renderInto(strip, stripSpecs)];

  /* Strip AND row both sit ABOVE the fold now (the row is directly under the
     account cards), so an IntersectionObserver would fire on paint and run
     vendor JS immediately — tripping the S1 console gate. Defer every frame to
     the first genuine user interaction (which the load-time S1 check never
     performs); a real visitor triggers it within a moment of arriving, and it
     hydrates once. */
  if (frames.length) {
    const EVTS = ['pointerdown', 'pointermove', 'wheel', 'keydown', 'touchstart', 'scroll'];
    const OPTS = { passive: true };
    let done = false;
    const fire = () => {
      if (done) return;
      done = true;
      frames.forEach(hydrate);
      EVTS.forEach(ev => window.removeEventListener(ev, fire, OPTS));
    };
    EVTS.forEach(ev => window.addEventListener(ev, fire, OPTS));
  }
}

/* Watchlists loader. Demo seeds from the committed bootstrap roster (read
   client-side, same as the widget config); live pulls the batched quote feed.
   A failure lamps the panel Stale and keeps the last good render — never
   fabricated rows (live is real-data-or-nothing). */
async function loadWatchlist(force) {
  if (DESK.mode === 'demo') {
    try {
      const cfg = await fetchPublic('config/watchlists.json');
      renderWatchlist(buildDemoWatchlist(cfg.lists || [], wlTf), { cls: 'lamp--demo', text: 'Demo' });
      if (lyData) renderLayers();   /* the Strategies Chart's watchlist picker reads these lists */
    } catch {
      renderWatchlist({ ok: true, lists: [] }, { cls: 'lamp--demo', text: 'Demo' });
    }
    return;
  }
  if (!DESK_DB.url) return;
  const asked = wlTf;
  let out;
  try {
    out = await deskWatchlist(force, asked);
  } catch {
    renderWatchlist(null, { cls: 'lamp--stale', text: 'Stale' });
    return;
  }
  /* Two switches in quick succession race: a 5Y sweep is slower than a 1D
     cache hit, so the older reply can land last and repaint every tile with
     the wrong window under the right label. The feed echoes what it drew, so
     drop anything that isn't the range still selected. */
  if (wlTf !== asked) return;
  if (out && out.range && out.range !== asked) return;
  /* Version skew (Codex review, PR #195). Pages publishes automatically but
     the edge function is deployed by hand, so between a merge and that deploy
     the PREVIOUS desk-watchlist is live — and it ignores `range` entirely,
     answering a 5Y request with a perfectly successful 1D payload that has no
     `range` field. Rendering that would put today's line under a 5Y label,
     which is exactly the class of quiet mislabelling this panel keeps getting
     bitten by. A missing `range` on a non-1D ask means the backend predates
     the control, so refuse it. */
  if (out && out.ok && !out.range && asked !== '1d') {
    renderWatchlist(null, { cls: 'lamp--stale', text: 'Stale' });
    return;
  }
  if (out && out.ok) {
    /* Price-bound lamps read EOD + "at close" the moment the regular session
       ends — correct for every other panel, wrong here: this feed keeps
       quoting through pre/post, so an EXT price would sit beside an "at
       close" stamp (Codex review, PR #188). Only relax it when BOTH hold —
       we're inside the 4am–8pm window AND rows really carry extended prints.
       Yahoo still returns last night's postMarketPrice at 2am, so the clock
       alone would lie. */
    const anyExt = (out.lists || []).some(l => (l.rows || []).some(r => r.ext));
    const streaming = anyExt && extendedSessionOpen();
    renderAfterFetch(() => renderWatchlist(out, liveLampFor(out.generatedAt, out.asOf, !streaming)));
  } else renderWatchlist(null, { cls: 'lamp--stale', text: 'Stale' });
}

/* ── Layers Heat Map (owner rulings A–H, 2026-11-13) ─────────────────────────────────────────────────────────────
   The rules and the layout are ONE file, specs/layers-heat-map/LAYERS_HEAT_MAP.md; the scoring is scripts/layers.js
   (LAYERS_RULES). This block only draws what layersScore() returns.
   STEP 1 IS DEMO ONLY: under ?demo=1 the panel draws made-up numbers; in live the section stays `hidden` (real data or
   nothing) until its daily feed exists — that feed is step 2 and needs the owner's approval before any deploy.
   Ruling A: green and red mean BUY and SELL here, this panel only. B: tight sizes on a computer, full sizes on a phone.
   C: names cut with "…" and no visible filter labels. D: no overscroll-behavior (the desk's own table and dialog).
   E: the write-up is a dialog through openModal(). Every text is set with textContent. */
const LY_STORE = 'layers_ui_v1';
let lyData = null;
/* the input lyData was scored from (demo: buildDemoLayersInput; live: the decoded desk-layers payload), kept for the
   hover cards' pictures and the Trading signals rows' bars (an ETF is in it, not in lyData); set only where lyData is */
let lyInput = null;
const lySgCache = new Map();   /* sym → { b, wk, name } for a signal row's card, built on first hover, dropped with the input */
function lySetInput(input) { lyInput = input || null; lySgCache.clear(); }

/* ── the tier measurement (ruling K, 2026-12-09): the same scorer over the payload's own past, in a BACKGROUND WORKER ──
   The server gathers and the browser scores (the rules live only in scripts/layers.js), so the hit rates behind the
   horizon tiers are measured where the rules are: scripts/layers-worker.js loads the same config.js / data.js /
   layers.js under the page's own ?v token and runs layersTierMeasure over the day's payload once, off the main thread
   (about 12 s in Node for the live feed at every 5th session; the demo's few dozen stocks take about a second). A LIVE
   result is kept in localStorage under its session and rules version, so a reload or a second tab measures nothing
   again; the demo keeps nothing. A browser without workers, or a worker that fails, leaves the tiers as ranks and the
   write-up says so — never an invented rate. A new payload ends a run still going (its reply is ignored by id).
   THE DEMO MEASURES LAZILY — on the first write-up opened (lyMeasureWanted), not at page load: its numbers are made up, so
   a measurement of them at every load bought nothing and cost every demo page a CPU thread for seconds (on WebKit the
   worker ran ~20 s a load, and with ~300 demo loads in the UI suite the slower iPhone scenarios tipped over their budgets:
   DISMISS and S69, PR #390). Live keeps measuring as soon as a payload is scored, once a day, cached. */
const LY_MEASURE_KEY = 'ly_measure_v1';
let lyMeasure = null, lyMeasureState = 'idle', lyMeasureWhy = '', lyMeasureWorker = null, lyMeasureId = 0, lyDetailSt = null;
/* The page's shared cache-bust token, read off its own layers.js tag so the worker loads the same files. */
function lyAssetQuery() {
  const s = document.querySelector('script[src*="scripts/layers.js"]'), src = s ? s.getAttribute('src') || '' : '';
  const i = src.indexOf('?');
  return i >= 0 ? src.slice(i) : '';
}
function lyMeasureFits(m, input) {
  const H = LAYERS_RULES.horizons;
  return !!m && m.asOf === input.asOf && m.version === LAYERS_RULES.version && m.stride === H.measure.stride
    && !!m.per && H.order.every(h => m.per[h] && typeof m.per[h] === 'object');
}
function lyMeasureFor(input) {
  if (lyMeasureWorker) { lyMeasureWorker.terminate(); lyMeasureWorker = null; }
  const id = ++lyMeasureId, live = input.source === 'live';
  lyMeasure = null; lyMeasureWhy = '';
  if (live) {
    try { const c = JSON.parse(localStorage.getItem(LY_MEASURE_KEY) || 'null'); if (lyMeasureFits(c, input)) { lyMeasure = c; lyMeasureState = 'done'; lyMeasurePaint(); return; } }
    catch { /* storage blocked or junk: measured afresh */ }
  }
  const fail = why => { lyMeasureState = 'failed'; lyMeasureWhy = why; lyMeasurePaint(); };
  if (typeof Worker !== 'function') { fail('this browser has no background workers'); return; }
  let w;
  try { w = new Worker('scripts/layers-worker.js' + lyAssetQuery()); } catch (e) { fail('the worker could not start'); return; }
  lyMeasureWorker = w; lyMeasureState = 'running'; lyMeasurePaint();
  const settle = (state, why) => {
    if (id !== lyMeasureId) return;   /* a newer payload took over */
    if (lyMeasureWorker === w) { w.terminate(); lyMeasureWorker = null; }
    lyMeasureState = state; lyMeasureWhy = why || '';
    lyMeasurePaint();
  };
  w.onmessage = ev => {
    const d = ev.data || {};
    if (d.id !== id) return;
    if (!d.ok || !lyMeasureFits(d.measure, input)) { settle('failed', d.error || 'the measurement did not fit this payload'); return; }
    lyMeasure = d.measure;
    if (live) { try { localStorage.setItem(LY_MEASURE_KEY, JSON.stringify(d.measure)); } catch { /* storage full or blocked: measured again next load */ } }
    settle('done');
  };
  w.onerror = ev => { if (ev && ev.preventDefault) ev.preventDefault(); settle('failed', (ev && ev.message) || 'the worker failed'); };
  w.postMessage({ id, input, stride: LAYERS_RULES.horizons.measure.stride });
}
/* The demo's measurement starts here, when a write-up first asks for a record; live has measured at payload time. */
function lyMeasureWanted() { if (lyMeasureState === 'idle' && lyInput && lyInput.source !== 'live') lyMeasureFor(lyInput); }
/* A measurement landing repaints what shows it: the not-yet list and an open write-up's Horizons block, in place. */
function lyMeasurePaint() {
  renderLayersNotYet();
  if (!lyData) return;
  const cal = document.getElementById('layersCal');
  if (cal) cal.textContent = lyCalText();
  document.querySelectorAll('#layersGrid .ly-tierh .ly-hzrec').forEach(r => r.replaceWith(lyTierRec(lyState.h, Number(r.dataset.tier))));
  const body = document.getElementById('layersDetailBody'), old = body && lyDetailSt ? body.querySelector('.ly-horizons') : null;
  if (old) old.replaceWith(lyLadder(lyDetailSt));
}
/* A tier's measured record in words for the page's state: the floors' words once measured, else what is happening. */
function lyMeasureWords(cell, tier) {
  if (lyMeasureState === 'done') return layersTierWord(cell, tier);
  if (lyMeasureState === 'running') return 'measuring the hit rate…';
  if (lyMeasureState === 'failed') return 'hit rate not measured: ' + lyMeasureWhy;
  return 'hit rate not measured yet';
}
const lyNth = n => n === 1 ? 'every session' : 'every ' + n + (n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : n % 10 === 1 && n % 100 !== 11 ? 'st' : 'th') + ' session';

/* ── the options market (redesign step 2b, ruling L, 2026-12-09): desk-options' READINGS, printed in a stock's write-up ──
   The feed gathers each stock's chain once a session (the day's put/call, volume, ATM implied volatility, skew, the
   ATM straddle's expected move, premium traded, unusual strikes, and a ring of its last 60 sessions); the page reads
   today against the stock's own past (layersOptionsRead) and prints it. Nothing here scores: the options LEAN — how the
   readings become points — is a scoring rule, ruled on 2026-12-09 (ruling M, "Shadow first, then count"): the three rows
   Flow / Unusual / Skew are read (layersOptionsApply, once a body lands and again after a rescore) and SHOWN in the
   stock card's Why block with the points they would add, while lyHzWeights keeps spreading the options weight over the
   other layers until the 30-session record is in and the owner rules it on. Its own poll (deskOptions), its own switch (DESK_OPTIONS_LIVE,
   on since the owner's deploy of 2026-12-09), so a day the options feed is behind never holds the Strategies Chart back. */
const LY_OPT_POLL_BEHIND_MS = 60_000, LY_OPT_POLL_CURRENT_MS = 30 * 60_000;
let lyOpt = null, lyOptLive = { ok: false, answered: false, target: null, done: null, total: null }, lyOptTimer = 0, lyOptPolling = false;
function lyOptStart(input) {
  if (DESK.mode === 'demo') { lyOpt = buildDemoOptions(input); if (lyData) layersOptionsApply(lyData, lyOpt); return; }
  lyOpt = null;
  if (DESK_OPTIONS_LIVE) lyOptPoll();
}
function lyOptSchedule(ms) {
  clearTimeout(lyOptTimer);
  lyOptTimer = setTimeout(() => {
    if (document.hidden) document.addEventListener('visibilitychange', function back() {
      if (document.hidden) return;
      document.removeEventListener('visibilitychange', back);
      lyOptPoll();
    });
    else lyOptPoll();
  }, ms);
}
async function lyOptPoll() {
  if (lyOptPolling) return;
  lyOptPolling = true;
  let r = null, fresh = false;
  try { r = await deskOptions(); } catch (e) { r = null; }
  lyOptPolling = false;
  /* a body of the same session built again is another body: the feed replaces a session's body once its stocks have
     been gathered again with what an older version left out (the plan chain), and `built` is what tells the two apart */
  if (r && r.payload && (!lyOpt || lyOpt.asOf !== r.payload.asOf || lyOpt.built !== (r.payload.built || null))) {
    try { lyOpt = layersOptionsDecode(r.payload); fresh = true; if (lyData) layersOptionsApply(lyData, lyOpt); } catch (e) { console.warn('Options: the feed did not decode', e && e.message); }
  }
  const was = lyOptLive.ok;
  lyOptLive = { ok: !!r && !r.failed, answered: !!r, target: r ? r.target : lyOptLive.target, done: r ? r.done : null, total: r ? r.total : null };
  if (fresh || was !== lyOptLive.ok) lyOptPaint();
  /* behind: also while the feed says its sweep of the session is unfinished though the body served is already of that
     session — the feed gathering a session again (an older version's rows). Each request moves that sweep one step, so
     the slow pace would leave the replacement hours away with one page driving it (Codex P2, PR #406). */
  const gathering = !!r && r.total > 0 && r.done !== null && r.done < r.total;
  const behind = !lyOptLive.ok || !lyOpt || (r.target && lyOpt.asOf < r.target) || gathering;
  lyOptLive.behind = behind;
  lyOptSchedule(behind ? LY_OPT_POLL_BEHIND_MS : LY_OPT_POLL_CURRENT_MS);
}
/* A payload landing repaints what shows it: the not-yet list and an open write-up's Options market block, in place.
   The card's blocks are rebuilt only while its stock is in the CURRENT scored result, whose objects the readings were
   applied to (lyCardRefresh keeps it there when a session lands; a stock the new session left out keeps the card it had,
   every block from the same day, until it is reopened — Codex P2, PR #395). */
function lyOptPaint() {
  renderLayersNotYet();
  if (lyData) renderLayers();
  const body = document.getElementById('layersDetailBody'), cur = lyDetailSt && lyData && lyData.stocks.includes(lyDetailSt);
  const old = body && cur ? body.querySelector('.ly-options') : null;
  if (old) old.replaceWith(lyOptionsBlock(lyDetailSt));
  const plan = body && cur ? body.querySelector('.ly-plan') : null;   /* the Options plan reads the same body (ruling P) */
  if (plan) plan.replaceWith(lyPlanBlock(lyDetailSt.sym, layersOptionsOne(lyData, lyOpt, lyDetailSt)));
  const back = document.getElementById('layersDetailBackdrop');
  if (lyDetailFund && lyData && lyOpt && back && !back.hidden && !lyDetailSt) { const top = body.scrollTop; lyFundFill(lyDetailFund); body.scrollTop = top; }
  const why = body && cur ? body.querySelector('.ly-why') : null;   /* the Why block's options rows read the same body */
  if (why) why.replaceWith(lyWhyBlock(lyDetailSt));
}
/* The feed's state in one sentence, for the not-yet list and a write-up with nothing to show. */
function lyOptState() {
  if (lyOpt) return null;
  if (DESK.mode === 'demo') return 'the demo carries no options readings';
  if (!DESK_OPTIONS_LIVE) return 'its feed (desk-options) is not connected yet';
  if (!lyOptLive.answered) return 'its feed has not answered yet';
  if (!lyOptLive.ok) return 'its feed is failing';
  return 'its feed has not served a session yet' + (lyOptLive.target && lyOptLive.total ? ' (gathering ' + lyDay(lyOptLive.target) + ': ' + lyOptLive.done + ' of ' + lyOptLive.total + ')' : '');
}
const lyOptK = n => Number.isFinite(n) ? Math.round(n).toLocaleString('en-US') : '—';
const lyOptMoney = v => !Number.isFinite(v) ? '—' : v >= 1e6 ? '$' + (v / 1e6).toFixed(1) + 'M' : v >= 1e3 ? '$' + Math.round(v / 1e3) + 'k' : fmtUsd(v);
const lyOptPct = v => Number.isFinite(v) ? Math.round(v * 100) + '%' : '—';
const lyOptX = v => Number.isFinite(v) ? (v >= 10 ? Math.round(v) : v.toFixed(1)) + '×' : null;
function lyOptRow(b, label, value, note) {
  const row = el('div', 'ly-optrow');
  row.append(el('span', null, label), el('span', 'ly-num', value));
  if (note) row.appendChild(el('span', 'ly-optnote', note));
  b.appendChild(row);
}
/* The card's Options plan (owner ruling P): whether a new call passes the rules today and, when the chain names one,
   the contract, what one costs, the line as two prices, what a 5% fall costs it, the target as two prices and what a
   10% rise pays it (ruling R), and the last day to hold. `sym` is the
   stock's or the fund's ticker, `x` its { row, plan, check } (layersOptionsOne). The numbers are the feed's closing
   quotes; the trade's own line is set from the price paid when it is opened (simLineFor). */
function lyPlanBlock(sym, x) {
  const b = el('div', 'ly-block ly-plan'), P = LAYERS_RULES.optionsPlan, plan = x.plan, ck = x.check;
  b.dataset.pass = String(!!ck.pass);
  const h = el('div', 'ly-layer-h');
  h.append(el('h3', null, 'Options plan'), el('span', 'ly-muted', 'The options rules, for paper trading'));
  b.appendChild(h);
  const state = lyOptState();
  if (state) { b.appendChild(el('p', 'ly-muted ly-optstate', 'No options readings: ' + state + '.')); return b; }
  const gate = ck.checks.gate;
  b.appendChild(el('p', 'ly-planv', ck.pass ? 'Passes the options rules today' + (gate ? ': ' + gate.text + '.' : '.')
    : (ck.fund || (gate && gate.ok) ? 'Held back today: ' : 'Not on the options list: ') + ck.fails.map(f => f.text).join('; ').replace(/\d{4}-\d{2}-\d{2}/g, d => lyDay(d)) + '.'));
  if (plan.ok) {
    lyOptRow(b, 'Contract', lyOplStrike(plan.strike) + ' call, ' + lyDay(plan.exp), plan.days + ' days out'
      + (plan.steps ? ' · ' + plan.steps + ' strike' + (plan.steps === 1 ? '' : 's') + ' under the one nearest ' + Math.round(P.below * 100) + '% below the price, so that a ' + Math.round(P.fall * 100) + '% fall costs it no more than ' + P.cost[1] + '%'
        : ' · the strike nearest ' + Math.round(P.below * 100) + '% below the price'));
    lyOptRow(b, 'One contract', lyOplMoney(plan.cost), 'the mid of ' + fmtUsd(plan.bid) + ' bid and ' + fmtUsd(plan.ask) + ' ask, × 100 shares · open interest ' + lyOptK(plan.oi)
      + ' · put in ' + P.stake + '× the loss you accept: the line stops this one near ' + lyOplMoney(plan.cost * P.optLine));
    lyOptRow(b, 'The line', 'stock ' + fmtUsd(plan.stockLine) + ' or option ' + fmtUsd(plan.optLine), 'sell at whichever comes first: ' + sym + ' ' + Math.round(P.fall * 100) + '% under ' + fmtUsd(plan.spot)
      + ', or the option at half its price. If the stock opens under its line, sell at the open.');
    lyOptRow(b, 'A ' + Math.round(P.fall * 100) + '% fall costs', plan.fallCost == null ? '—' : Math.round(plan.fallCost) + '%',
      plan.fallCost == null ? 'the chain has no strike high enough to read it' : 'of this call, read off its own chain'
        + (plan.fallCost > P.cost[1] ? ' · over ' + P.cost[1] + '%: the option\'s line comes before the stock\'s' : plan.fallCost < P.cost[0] ? ' · under ' + P.cost[0] + '%: the stock\'s line comes first' : ' · the two lines sit close together'));
    lyOptRow(b, 'The target', 'stock ' + fmtUsd(plan.stockTarget) + ' or option ' + fmtUsd(plan.optTarget), 'at whichever comes first, sell ' + simPartWords(P.target.part) + ': ' + sym + ' ' + Math.round(P.target.stock * 100) + '% over ' + fmtUsd(plan.spot)
      + ', or the option at ' + (P.target.opt === 1 ? 'double' : (1 + P.target.opt) + '×') + ' its price. Then sell more or hold by your own call; the rest stays on the line and the clock'
      + (P.target.rest > 0 ? ', and once a part is sold it is sold if the option falls back to ' + (P.target.rest === 1 ? 'the price paid' : Math.round(P.target.rest * 100) + '% of the price paid') : '') + '.');
    lyOptRow(b, 'A ' + Math.round(P.target.stock * 100) + '% rise pays', plan.riseGain == null ? '—' : (plan.riseEst ? 'about ' : '') + Math.round(plan.riseGain) + '%',
      plan.riseGain == null ? 'the chain could not be read for it' : (plan.riseEst ? 'on this call, estimated: the chain gathered has no strike low enough to read it exactly' : 'on this call, read off its own chain')
        + (plan.riseGain < P.target.opt * 100 ? ' · under ' + Math.round(P.target.opt * 100) + '%: the stock\'s target comes before the option\'s' : ' · the option\'s target comes first'));
    lyOptRow(b, 'Last day to hold', lyDay(ck.lastDay), 'the ' + P.clock + 'st session after a purchase on ' + lyDay(ck.buyDay));
  }
  if (ck.checks.earn) lyOptRow(b, 'Earnings', ck.checks.earn.ok ? 'clear' : 'held', ck.checks.earn.text.replace(/\d{4}-\d{2}-\d{2}/g, d => lyDay(d)));
  if (ck.checks.spread) lyOptRow(b, 'Bid/ask gap', plan.spread.toFixed(1) + '%', ck.checks.spread.ok ? 'under ' + ck.checks.spread.max + '% of the option\'s price' : ck.checks.spread.max + '% or more of the option\'s price: too wide to trade well');
  if (!plan.ok) lyOptRow(b, 'Contract', 'none', ck.checks.contract.text);
  lyOptRow(b, 'Weather', lyData && ck.checks.weather ? (layersWeatherLight(lyData).word || 'not read') : '—', ck.checks.weather.text);
  if (plan.ok && ck.checks.contract.ok && simOn()) {
    const occ = simOcc(sym, plan.exp, 'C', plan.strike);
    if (occ) { const sb = el('button', 'ly-btn ly-plansim', 'Simulate this call'); sb.type = 'button'; sb.dataset.occ = occ; b.appendChild(sb); }
  }
  b.appendChild(el('p', 'ly-muted', 'Closing quotes of ' + lyDay(lyOpt.asOf) + (lyOpt.source === 'demo' ? ' (demo: made-up numbers)' : '')
    + '. The line and the clock of a trade are set from the price actually paid. Paper trade first: the past option prices behind these rules were modelled, not measured.'));
  return b;
}
/* A fund's card (SPY, QQQ): the same dialog as a stock's, with the two blocks a fund has — its Options plan and the
   options market's readings — and no ladder, since a fund is not scored. */
let lyDetailFund = null;
function lyFundFill(sym) {
  const body = document.getElementById('layersDetailBody'), x = layersOptionsOne(lyData, lyOpt, null, sym, LAYERS_RULES, lyLineSales());
  const name = (LAYERS_RULES.optionsPlan.funds.find(f => f[0] === sym) || [sym, ''])[1];
  document.getElementById('layersDetailTitle').textContent = sym;
  document.getElementById('layersDetailName').textContent = name;
  const simBtn = document.getElementById('layersSimBtn');
  if (simBtn) { simBtn.dataset.sym = sym; simBtn.hidden = !simOn(); }
  body.textContent = '';
  const meta = el('div', 'ly-meta');
  meta.append(el('p', null, 'Index fund · not scored: it has no tier, no earnings report and no sector'),
    el('p', 'ly-num', x.row && Number.isFinite(x.row.spot) ? fmtUsd(x.row.spot) + ' at the close of ' + lyDay(lyOpt.asOf) : 'No price read'));
  body.append(meta, lyPlanBlock(sym, x), lyOptionsBlock({ sym }, true));
}
function openLayersFund(sym, opener) {
  const back = document.getElementById('layersDetailBackdrop'), body = document.getElementById('layersDetailBody');
  if (!back || !body || !lyData || !lyOpt) return;
  lyDetailSt = null; lyDetailFund = sym;
  lyFundFill(sym);
  openModal(back, { initialFocus: document.getElementById('layersDetailClose'), restoreFocusTo: opener && opener.isConnected ? opener : null });
  body.scrollTop = 0;
}
function lyOptionsBlock(st, fund) {
  const b = el('div', 'ly-block ly-options');
  const h = el('div', 'ly-layer-h');
  h.append(el('h3', null, 'Options market'), el('span', 'ly-muted', fund ? 'Readings of the fund\'s own chain; a fund is not scored' : 'Readings; the points they would add are in Why above, in shadow'));
  b.appendChild(h);
  const note = t => { b.appendChild(el('p', 'ly-muted ly-optstate', t)); return b; };
  const state = lyOptState();
  if (state) return note('No options readings: ' + state + '.');
  const row = lyOpt.stocks.get(st.sym);
  if (!row) return note('No options chain was gathered for ' + st.sym + ' on ' + lyDay(lyOpt.asOf) + '.');
  if (row.missed) return note('Missed: ' + st.sym + '\'s chain had already rolled to the next session when the feed read it on ' + lyDay(lyOpt.asOf) + ', so there is no reading for that close.');
  const o = layersOptionsRead(row, lyOpt.asOf);
  /* the average is of the sessions in the ten-session window that HAVE the reading, and says how many (Codex P2, PR #391) */
  const past = n => n + ' of its last ' + Math.min(10, o.days) + ' sessions';
  lyOptRow(b, 'Put/call', o.pc == null ? '—' : o.pc.toFixed(2),
    o.pc10 == null ? 'by volume; no average yet (' + o.pcN + ' past session' + (o.pcN === 1 ? '' : 's') + ' with a ratio, of ' + o.days + ')'
      : o.pc10 === 0 ? 'by volume; not one put traded in ' + past(o.pcN) + (o.pc > 0 ? ', so more puts than usual' : '')   /* a zero average is a fact (Codex P2, PR #395) */
      : 'by volume · ' + lyOptX(o.pcX) + ' the ' + o.pc10.toFixed(2) + ' average of ' + past(o.pcN));
  lyOptRow(b, 'Volume', lyOptK(o.vol) + ' contracts', 'calls ' + lyOptK(row.read.cv) + ' · puts ' + lyOptK(row.read.pv) + (o.vol10 == null ? '' : ' · ' + lyOptX(o.volX) + ' the ' + lyOptK(o.vol10) + ' average of ' + past(o.volN)));
  lyOptRow(b, 'Expected move', o.move == null ? '—' : '±' + o.move.toFixed(1) + '%',
    o.move == null ? 'no at-the-money straddle to read' : 'by ' + lyDay(o.moveExp) + (o.moveDays != null ? ' (' + o.moveDays + ' days)' : '') + ', the at-the-money straddle\'s price');
  lyOptRow(b, 'Implied volatility', lyOptPct(o.iv), (o.iv == null ? 'no near expiry to read' : 'at the money, about two weeks out')
    + (o.ivPct == null ? '' : ' · ' + o.ivPct + 'th percentile of its last ' + o.days + ' sessions') + (o.ivM == null ? '' : ' · about a month out ' + lyOptPct(o.ivM)));
  lyOptRow(b, 'Skew', o.skew == null ? '—' : (o.skew > 0 ? '+' : o.skew < 0 ? '−' : '') + Math.abs(o.skew).toFixed(1) + ' pts',
    o.skew == null ? 'no 5%-out-of-the-money pair to read' : o.skew > 0 ? '5%-out-of-the-money puts priced over calls (downside protection bid)' : o.skew < 0 ? '5%-out-of-the-money calls priced over puts (upside bid)' : 'puts and calls priced alike');
  lyOptRow(b, 'Premium traded', lyOptMoney(o.cp + o.pp), 'calls ' + lyOptMoney(o.cp) + ' · puts ' + lyOptMoney(o.pp));
  const un = el('div', 'ly-optrow');
  un.append(el('span', null, 'Unusual strikes'), el('span', 'ly-num', o.un.length ? String(o.un.length) : 'none'));
  if (o.un.length) {
    const ul = el('ul', 'ly-unusual');
    o.un.forEach(u => ul.appendChild(el('li', null, (u.t === 'C' ? 'CALL ' : 'PUT ') + u.k + ' ' + lyDay(u.e) + ' · ' + lyOptK(u.v) + ' traded vs ' + lyOptK(u.oi) + ' open · ' + lyOptMoney(u.pm) + ' · ' + (u.ask === true ? 'at the ask' : u.ask === false ? 'at or under the mid' : 'side unknown'))));
    un.appendChild(ul);
  } else un.appendChild(el('span', 'ly-optnote', 'no strike traded 500+ contracts at 3× its open interest for $250k+ today'));
  b.appendChild(un);
  const idx = Object.entries(lyOpt.idx || {}).map(([k, a]) => a.length ? k.replace('^', '') + ' ' + a[a.length - 1].v : null).filter(Boolean);
  b.appendChild(el('p', 'ly-muted', 'Read from ' + lyOptK(o.n) + ' contracts across ' + o.exps.length + ' expir' + (o.exps.length === 1 ? 'y' : 'ies') + ' at the close of ' + lyDay(lyOpt.asOf)
    + (lyData && lyOpt.asOf !== lyData.asOf ? ' (the Strategies Chart is scored on ' + lyDay(lyData.asOf) + ')' : '') + (idx.length ? ' · market: ' + idx.join(' · ') : '')
    + (lyOpt.source === 'demo' ? ' · demo: made-up numbers' : '') + '.'));
  return b;
}
/* ── the panel: three decks (redesign step 3, owner "Yes to all" 2026-12-09; specs/layers-heat-map/LAYERS_HEAT_MAP.md
   section 6). Picks — the Likely and Lean stocks on each side at the horizon showing, each row its price and the
   readings that pull its score, in words (no letters: owner 2026-12-08, "I don't need the lettering back"); Weather —
   the market readings (A–D), the sectors ranked (E+F) and the options market, each block with its weight at the
   horizon; the Stock card — the horizon ladder and WHY, layer by layer, each row a one-word label, the reading and its
   points, with the evidence card on hover. A horizon switch (1W/1M/3M/6M), Stocks or Options mode, the watchlist
   picker and a search that opens any stock's card. The panel never changes size on a click (owner 2026-11-15): the
   picks scroll inside a box the Weather deck's height sets (lyMatchWeather); under 900px of panel the two decks share
   one box and a button swaps them. */
const lyState = { h: 'w1', kind: 'stocks', hover: true, wl: 'all', sec: -1, q: '', more: {}, wx: false, cardH: null };
let lyWired = false;
let lyWxObs = null;

function lyLoadPrefs() {
  try {
    const v = JSON.parse(localStorage.getItem(LY_STORE) || '{}') || {};
    if (LAYERS_RULES.horizons.order.includes(v.h)) lyState.h = v.h;
    if (['stocks', 'options'].includes(v.kind)) lyState.kind = v.kind;
    if (v.hover === false) lyState.hover = false;
  } catch { /* storage blocked: the defaults stand */ }
}
function lySavePrefs() {
  try { localStorage.setItem(LY_STORE, JSON.stringify({ h: lyState.h, kind: lyState.kind, hover: lyState.hover })); } catch { /* not kept */ }
}
/* The dashboard's own seven heat stops (HEAT.stops), t in −1…+1 spread over −3…+3. */
function lyHeat(t) {
  const s = HEAT.stops, p = Math.max(-3, Math.min(3, (Number.isFinite(t) ? t : 0) * 3));
  let i = 0;
  while (i < s.length - 2 && p > s[i + 1][0]) i++;
  const [p0, c0] = s[i], [p1, c1] = s[i + 1], f = (p - p0) / (p1 - p0);
  return 'rgb(' + c0.map((c, k) => Math.round(c + (c1[k] - c) * f)).join(',') + ')';
}
const lySgn = n => (n > 0 ? '+' + n : n < 0 ? '−' + Math.abs(n) : '0');
const lyDay = iso => { const [y, m, d] = String(iso).split('-').map(Number); return MONTHS[m - 1] + ' ' + d + ', ' + y; };
const lyShortDay = iso => { const [, m, d] = String(iso).split('-').map(Number); return m + '/' + d; };
const lyMax = k => LAYERS_RULES.max[k];
function lyGet(st, k) {
  if ('ABCD'.includes(k)) return lyData.outer[k];
  if ('EF'.includes(k)) return lyData.sectors[st.sec][k];
  return st.g[k];
}
function lyTiming(st) {
  const dk = Number.isFinite(st.dk) ? Math.round(st.dk) : null;
  return st.tm === 'peak' ? 'Daily stochastic ' + dk + ', peaking' : st.tm === 'trough' ? 'Daily stochastic ' + dk + ', bottoming'
    : 'Daily stochastic ' + (dk == null ? 'not available' : dk) + ', mid-range';
}
/* A trade saved before 2026-11-17 recorded "Leans BUY/SELL"; it reads in today's words (owner: "Mild"). */
const lyVerdictWords = v => (typeof v === 'string' ? v.replace(/^Leans (BUY|SELL)$/, 'Mild $1') : v);
const lyTierWord = t => LAYERS_TIER_WORDS[t] || 'Toss-up';
const lyHzNum = v => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(1);   /* one decimal, always: +4.0, not +4 */
const lyHzPts = v => Number.isFinite(v) ? lyHzNum(v) : '—';
function lyHzLine(st) {
  const hz = lyData && lyData.horizons;
  if (!hz || !st.hz) return '—';
  return hz.order.map(h => hz.short[h] + ' ' + lyTierWord(st.hz[h].tier).replace('-', '‑')).join(' · ');   /* a pair never breaks inside itself */
}
const lySigBuy = g => g[0].includes('BUY');
const lyHzName = h => LAYERS_RULES.horizons.names[h] || h;
/* The evidence card for an options row of the Why block (ruling M): the row's reading, the numbers it was read from
   (the stock's own feed row and the day's median skew) and that it is in shadow. No picture: the ring is a month old at most. */
function lyTipOptions(st, k) {
  const tip = lyTipEl(); tip.textContent = '';
  const r = ((st.opt && st.opt.rows) || []).find(x => x.k === k), x = lyOpt && lyOpt.stocks ? layersOptionsRead(lyOpt.stocks.get(st.sym), lyOpt.asOf) : null;
  const sh = lyData && lyData.horizons ? lyData.horizons.optionsShadow : null;
  const h = el('div', 'ly-tip-h');
  h.append(el('span', null, st.sym + ' · Options: ' + (r ? r.word : k)), el('span', 'ly-tp', r ? 'B ' + r.b + ' · S ' + r.s + ' of ' + r.max : '—'));
  tip.appendChild(h);
  if (r) lyTipRow(tip, r.label, '', r.value);
  const n = v => Number.isFinite(v) ? v.toLocaleString('en-US') : '—';
  if (x && k === 'flow') {
    lyTipRow(tip, 'Put/call today', x.pc == null ? '—' : x.pc.toFixed(2), n(x.pv) + ' puts · ' + n(x.cv) + ' calls traded');
    lyTipRow(tip, '10-session average', x.pc10 == null ? 'none yet (' + x.pcN + ' of ' + LAYERS_RULES.horizons.options.flow.minDays + ' sessions)' : x.pc10.toFixed(2) + ' over ' + x.pcN + ' sessions');
    lyTipRow(tip, 'Volume against usual', x.volX == null ? '—' : x.volX.toFixed(2) + '×', n(x.vol) + ' contracts' + (x.vol10 ? ' · usual ' + n(x.vol10) : ''));
  } else if (x && k === 'unusual') {
    if (!(x.un || []).length) lyTipRow(tip, 'Unusual strikes', 'none today');
    (x.un || []).forEach(u => lyTipRow(tip, (u.t === 'C' ? 'CALL ' : 'PUT ') + u.k + ' · ' + lyDay(u.e), lyMoney(u.pm), n(u.v) + ' traded · ' + n(u.oi) + ' open' + (u.ask === true ? ' · at or above the mid' : u.ask === false ? ' · under the mid' : '')));
  } else if (x && k === 'skew') {
    lyTipRow(tip, 'This stock', x.skew == null ? '—' : lySignedPts(x.skew) + ' pts', '5%-out put IV minus 5%-out call IV');
    lyTipRow(tip, 'The day\'s median', sh && sh.medSkew != null ? lySignedPts(sh.medSkew) + ' pts' : '—', sh ? 'across ' + sh.n + ' stocks read' : '');
  }
  tip.appendChild(el('div', 'ly-tip-f', 'In shadow (ruling M, 2026-12-09): shown with the points it would add, counted in no score yet.'));
}
/* The layer weights in force at the horizon: the options share is spread over the others while the options lean is in shadow (ruling M). */
const lyWeights = h => lyHzWeights(h, LAYERS_RULES, !!(lyData && lyData.horizons && lyData.horizons.options));
const lyWPct = w => Math.round(w) + '%';

/* Watchlist membership comes from the watchlists panel's own roster (wlState), read when drawn. */
function lyLists() {
  const lists = (wlState.payload && wlState.payload.lists) || [];
  const by = new Map();
  for (const l of lists) for (const raw of l.symbols || []) {
    const sym = String(raw).toUpperCase().replace('-', '.');
    if (!by.has(sym)) by.set(sym, []);
    if (!by.get(sym).includes(l.title)) by.get(sym).push(l.title);
  }
  return { titles: lists.map(l => l.title), by };
}
const lyOnLists = (st, L) => L.by.get(st.sym) || [];
/* The filters on the Picks deck: the watchlist picker, a sector chosen in the Weather deck, the search box. */
function lyPasses(st, L) {
  const w = lyState.wl, on = lyOnLists(st, L), q = lyState.q.trim().toLowerCase();
  if (w === 'sp' && !st.sp) return false;
  if (w === 'any' && !on.length) return false;
  if (w.startsWith('wl:') && !on.includes(w.slice(3))) return false;
  if (lyState.sec >= 0 && st.sec !== lyState.sec) return false;
  return !q || st.sym.toLowerCase().startsWith(q) || st.name.toLowerCase().includes(q);
}
const lyFiltered = () => !!(lyState.q.trim() || lyState.sec >= 0 || lyState.wl !== 'all');
function lyClearFilters() { lyState.q = ''; lyState.sec = -1; lyState.wl = 'all'; renderLayers(); }
const LY_SEC_ABBR = { 'Information Technology': 'Tech', 'Communication Services': 'Comm', 'Consumer Discretionary': 'Disc',
  'Consumer Staples': 'Staples', 'Health Care': 'Health', 'Financials': 'Fin', 'Industrials': 'Ind', 'Energy': 'Energy',
  'Utilities': 'Util', 'Real Estate': 'RE', 'Materials': 'Mat' };
const lySecAbbr = i => { const n = lyData.sectors[i].name; return LY_SEC_ABBR[n] || n.slice(0, 7); };
/* The options readings of a stock at the close showing, or null (no feed, missed, not gathered). */
const lyKind = () => (lyState.kind === 'options' && lyOpt ? 'options' : 'stocks');

/* ── the head: the horizon switch, Stocks / Options, the watchlist picker, the weights line ── */
function renderLayersControls() {
  const hz = lyData.horizons, H = LAYERS_RULES.horizons;
  const seg = document.getElementById('layersHz');
  if (seg && !seg.children.length) {
    for (const h of H.order) { const b = el('button', null, H.names[h]); b.type = 'button'; b.dataset.h = h; b.title = 'Score and tiers for the next ' + H.sessions[h] + ' sessions'; seg.appendChild(b); }
  }
  if (seg) seg.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.h === lyState.h)));
  const kind = lyKind();
  document.querySelectorAll('#layersKind button').forEach(b => {
    b.setAttribute('aria-pressed', String(b.dataset.kind === kind));
    if (b.dataset.kind === 'options') {
      const why = lyOptState();
      b.disabled = !!why;
      b.title = why ? 'No options readings: ' + why : 'The options rules: the two index funds and the stocks that pass, each with its call and its line';
    }
  });
  const wl = document.getElementById('layersWl');
  if (wl) {
    const L = lyLists();
    const opts = [['all', 'All stocks'], ['sp', 'S&P 500 only'], ['any', 'Any watchlist (' + lyData.stocks.filter(s => lyOnLists(s, L).length).length + ')']];
    L.titles.forEach(tl => { const n = lyData.stocks.filter(s => lyOnLists(s, L).includes(tl)).length; if (n) opts.push(['wl:' + tl, tl + ' (' + n + ')']); });
    const sig = opts.map(o => o.join('\u0001')).join('\u0002');
    if (wl.dataset.k !== sig) {
      wl.textContent = '';
      opts.forEach(([v, t]) => wl.appendChild(new Option(t, v)));
      wl.dataset.k = sig;
    }
    if (![...wl.options].some(o => o.value === lyState.wl)) lyState.wl = 'all';
    wl.value = lyState.wl;
  }
  const q = document.getElementById('layersQ');
  if (q && q.value !== lyState.q) q.value = lyState.q;
  const cal = document.getElementById('layersCal');
  if (cal) cal.textContent = lyCalText();
  const sub = document.getElementById('layersSub');
  if (sub) {
    const sp = lyData.stocks.filter(s => s.sp).length, ex = lyData.stocks.length - sp;
    sub.textContent = sp + ' S&P 500 + ' + ex + ' watchlist stocks · close of ' + lyDay(lyData.asOf) + ' · rules ' + lyData.version + (hz ? ' · ' + hz.n + ' ranked' : '');
  }
}
/* What the horizon weighs and what its Likely tiers have done (ruling K's measured record), in one line. */
function lyCalText() {
  if (lyKind() === 'options') {   /* ruling P: the Options side reads its own rules, whatever horizon is showing */
    const P = LAYERS_RULES.optionsPlan;
    return 'Options rules, for paper trading: a call ' + P.expiry.min + ' to ' + P.expiry.max + ' days out, struck about ' + Math.round(P.below * 100) + '% under the price. Sell when the option is down '
      + Math.round(P.optLine * 100) + '% or the stock ' + Math.round(P.fall * 100) + '%, whichever comes first, and by the ' + P.clock + 'st session. When the option is up ' + Math.round(P.target.opt * 100) + '% or the stock ' + Math.round(P.target.stock * 100)
      + '%, sell ' + simPartWords(P.target.part) + ', then more or hold by your own call.' + (P.target.rest > 0 ? ' Once a part is sold, the rest is sold if the option falls back to the price paid.' : '') + ' No new call in greed weather; never a put. A stock\'s call needs a bid/ask gap under ' + P.spreadMaxStock + '%; after a fund\'s call is sold at its line, no new call on it for ' + P.wait + ' sessions. The list reads the 1-month tier whatever horizon is showing.';
  }
  const h = lyState.h, w = lyWeights(h), M = LAYERS_RULES.horizons;
  let t = 'At ' + lyHzName(h) + ' the score weighs the stock ' + lyWPct(w.stock) + ', its sector ' + lyWPct(w.sector) + ' and the market ' + lyWPct(w.macro);
  t += w.options ? ' and the options market ' + lyWPct(w.options) + '.' : '; the options market\'s ' + M.layers[h].options + '% is in shadow, spread over them until its record is in.';
  const rec = tier => { const cell = lyMeasure && lyMeasure.per && lyMeasure.per[h] ? lyMeasure.per[h][tier] : null; return lyMeasureWords(cell, tier); };
  t += ' ' + lyTierWord(2) + ': ' + rec(2) + '. ' + lyTierWord(-2) + ': ' + rec(-2) + '.';
  const note = layersHzNote(h);   /* ruling O: a horizon that has shown no edge says so beside its scores */
  if (note) t += ' ' + note.short;
  return t;
}

/* ── the Picks deck ── */
const LY_PICK_ROWS = 6;   /* rows shown a tier before "N more" */
function lyPickRow(st, h, L) {
  const b = el('button', 'ly-tile');
  b.type = 'button'; b.dataset.sym = st.sym;
  const x = st.hz && st.hz[h];
  b.setAttribute('aria-label', st.sym + ', ' + st.name + ', ' + (x ? lyTierWord(x.tier) + ' at ' + lyHzName(h) + ', score ' + lyHzNum(x.score) : '') + '. Opens the stock card.');
  const who = el('span', 'ly-who');
  who.append(el('span', 'ly-tk', st.sym), el('span', 'ly-nm', st.name));
  const px = el('span', 'ly-px');
  const c = el('span', 'ly-num ly-chg' + (st.chg > 0 ? ' ly-p--buy' : st.chg < 0 ? ' ly-p--sell' : ''), fmtPct(st.chg));
  px.append(el('span', 'ly-num', fmtUsd(st.px)), c);
  const chips = el('span', 'ly-chips');
  const add = (cls, text, title) => { const c = el('span', 'ly-chip' + (cls ? ' ly-chip--' + cls : ''), text); if (title) c.title = title; chips.appendChild(c); };
  if (st.sig.length) { const g = st.sig[st.sig.length - 1]; add('rule', g[0] + ' · ' + lyShortDay(g[1]), st.sig.map(s => s[0] + ' fired ' + lyDay(s[1])).join('; ')); }
  for (const c of layersPickChips(st, lyData, h, 4).filter(c => c.k !== 'rule').slice(0, 3)) add(c.pts > 0 ? 'buy' : 'sell', c.word + ' · ' + c.short, c.word + ': ' + lyHzPts(c.pts) + ' pts toward the ' + lyHzName(h) + ' score');
  const on = lyOnLists(st, L);
  if (on.length) b.title = 'On your ' + on.join(', ') + ' list' + (on.length > 1 ? 's' : '');
  b.append(who, px, chips);
  return b;
}
/* The record of a tier at the horizon, for a tier heading; repainted in place when the measurement lands (lyMeasurePaint). */
function lyTierRec(h, tier) {
  const cell = lyMeasure && lyMeasure.per && lyMeasure.per[h] ? lyMeasure.per[h][tier] : null;
  const s = el('span', 'ly-hzrec', lyMeasureWords(cell, tier));
  s.dataset.tier = tier;
  return s;
}
function lyTierHead(h, tier, n) {
  const M = LAYERS_RULES.horizons, d = el('div', 'ly-tierh ly-tierh--' + (tier > 0 ? 'up' : 'down'));
  const t = el('span', 'ly-tiern', lyTierWord(tier));
  t.append(el('span', 'ly-muted', ' · ' + (Math.abs(tier) === 2 ? 'top ' + Math.round(M.tiers.likely * 100) + '%' : 'next ' + Math.round(M.tiers.lean * 100) + '%') + ' · ' + n + (n === 1 ? ' stock' : ' stocks')));
  d.append(t, lyTierRec(h, tier));
  return d;
}
function lyPickColumn(side, picks, h, L, full) {
  const col = el('div', 'ly-col ly-col--' + side), up = side === 'up';
  col.appendChild(el('h3', 'ly-colh', lyTierWord(up ? 2 : -2)));
  let shown = 0, hidden = 0;
  const key = side + ':' + h, more = !!lyState.more[key];
  for (const [tier, list] of [[up ? 2 : -2, picks.likely], [up ? 1 : -1, picks.lean]]) {
    if (!list.length) continue;
    col.appendChild(lyTierHead(h, tier, list.length));
    for (const st of list) {
      if (!more && shown >= LY_PICK_ROWS) { hidden++; continue; }
      col.appendChild(lyPickRow(st, h, L)); shown++;
    }
  }
  if (!shown && !hidden) col.appendChild(el('p', 'ly-muted ly-none', (full ? 'No stock is Likely or Lean ' + (up ? 'up' : 'down') : 'None of the filtered stocks is Likely or Lean ' + (up ? 'up' : 'down')) + ' at ' + lyHzName(h) + '.'));
  if (hidden) {
    const b = el('button', 'ly-link ly-more', hidden + ' more ▸'); b.type = 'button'; b.dataset.side = side;
    col.appendChild(b);
  }
  return col;
}
/* ── the Options side (owner ruling P, 2026-12-24, "Build it, funds and stocks"; rules file section 4): the two index
   funds on top, then only the stocks that pass the options rules, each with the call the rules name, what one costs and
   the line as two prices; the stocks another step holds back are counted by that step and listed on request. In greed
   weather the list says no new call. A row opens the stock's card (its Options plan block) or the fund's. ── */
const lyOplMoney = v => (Number.isFinite(v) ? '$' + Math.round(v).toLocaleString('en-US') : '—');
const lyOplStrike = k => '$' + (+Number(k).toFixed(2));
const lyOplHeldWords = { weather: 'greed weather', earn: 'earnings inside the hold or no date', contract: 'no contract to name', spread: 'a bid/ask gap of ' + LAYERS_RULES.optionsPlan.spreadMaxStock + '% or more', gate: 'not Likely up or oversold', wait: 'a wait after a call sold at its line' };
/* Ruling S: the day each fund's latest call was sold at its line, read off the simulated trades this page holds
   (null until they are loaded, or where the panel is off: nothing is then held back on a guess). */
function lyLineSales() {
  if (!simOn() || !simLoaded) return null;
  return simLineSales(simTrades.filter(t => t.closedAt).map(t => {
    const p = simParsed(t), ls = simLineOf(t) ? simLineState(t) : null;
    return { kind: p.kind, right: p.right, side: t.side, under: p.under, closedDay: simNyDay(new Date(t.closedAt)), state: ls ? ls.state : null, which: ls && ls.hit ? ls.hit.which : null };
  }));
}
/* The trades load, close and lock on their own clock, after the Strategies Chart has drawn. `lySalesDrawn` is what the
   Options side last drew from; when the trades come to say something else (a call sold at its line, the trades
   arriving after an unlock, a lock) renderSim() has the Options side drawn again, so the wait never waits on a click. */
let lySalesDrawn = 'null';
const lySalesKey = () => JSON.stringify(lyLineSales());
function lyLineSalesCheck() {
  if (lyData && lyKind() === 'options' && lySalesKey() !== lySalesDrawn) renderLayers();
}
function lyOplRow(x) {
  const b = el('button', 'ly-tile ly-opl'), st = x.st || null, sym = st ? st.sym : x.sym, plan = x.plan, ck = x.check;
  b.type = 'button';
  if (st) b.dataset.sym = sym; else b.dataset.fund = sym;
  b.dataset.pass = String(!!ck.pass);
  const who = el('span', 'ly-who');
  who.append(el('span', 'ly-tk', sym), el('span', 'ly-nm', st ? st.name : x.name));
  const px = el('span', 'ly-px'), spot = st ? st.px : x.row && x.row.spot;
  px.append(el('span', 'ly-num', Number.isFinite(spot) ? fmtUsd(spot) : '—'), el('span', 'ly-mv', plan.ok ? lyOplStrike(plan.strike) + ' call · ' + lyShortDay(plan.exp) : 'no contract'));
  const chips = el('span', 'ly-chips');
  const add = (cls, text, title) => { const c = el('span', 'ly-chip' + (cls ? ' ly-chip--' + cls : ''), text); if (title) c.title = title; chips.appendChild(c); };
  if (st && ck.checks.gate.ok) add('buy', ck.checks.gate.likely ? 'Likely up 1M' + (ck.checks.gate.low ? ' · %K ' + Math.round(st.k) : '') : '%K ' + (Math.round(st.k * 10) / 10), ck.checks.gate.text);
  if (plan.ok) {
    add('opt', 'One contract ' + lyOplMoney(plan.cost), 'The mid of ' + fmtUsd(plan.bid) + ' bid and ' + fmtUsd(plan.ask) + ' ask, × 100 shares');
    add('opt', 'Line ' + fmtUsd(plan.stockLine) + ' or option ' + fmtUsd(plan.optLine), 'Sell when the stock is 5% under its price or the option is at half its price, whichever comes first');
    if (plan.fallCost != null) add('opt', '5% fall costs ' + Math.round(plan.fallCost) + '%', 'What a 5% fall in the stock takes off this call, read off its own chain');
    add('opt', 'Target ' + fmtUsd(plan.stockTarget) + ' or option ' + fmtUsd(plan.optTarget), 'Sell ' + simPartWords(LAYERS_RULES.optionsPlan.target.part) + ' when the stock is 10% over its price or the option at double its price, whichever comes first; then more or hold by your own call' + (LAYERS_RULES.optionsPlan.target.rest > 0 ? '. Once a part is sold, the rest is sold if the option falls back to the price paid' : ''));
  }
  for (const f of ck.fails) add('rule', 'Held: ' + f.text.replace(/\d{4}-\d{2}-\d{2}/g, d => lyDay(d)), 'This step of the options rules holds it back');
  b.setAttribute('aria-label', sym + ', ' + (st ? st.name : x.name) + ', ' + (plan.ok ? lyOplStrike(plan.strike) + ' call expiring ' + lyDay(plan.exp) + ', one contract ' + lyOplMoney(plan.cost) : 'no contract')
    + (ck.pass ? ', passes the options rules' : ', held back: ' + ck.fails.map(f => f.text).join('; ')) + '. Opens the card.');
  b.append(who, px, chips);
  return b;
}
function renderLayersOptionsList(grid) {
  const L = lyLists(), O = layersOptionsList(lyData, lyOpt, LAYERS_RULES, lyLineSales()), P = LAYERS_RULES.optionsPlan, state = O.light.state;
  const keep = l => l.filter(x => lyPasses(x.st, L));
  const pass = keep(O.pass), held = keep(O.held), full = !lyFiltered();
  grid.textContent = '';
  const box = el('div', 'ly-oplist');
  box.dataset.weather = state || 'unread';
  const ban = el('p', 'ly-oplban' + (state === 'greed' ? ' is-greed' : ''),
    state === 'greed' ? 'Greed weather: no new call today. The contracts below are what the rules would name, for reference.'
      : state === 'fear' ? 'Fear weather: the rules go on. Buy in two or three parts over several days; each part is its own trade with its own line.'
      : state === 'ordinary' ? 'Ordinary weather: the rules go on.' : 'The weather could not be read today (' + (O.light.why || 'no reading') + '), so the greed rule is not checked.');
  box.appendChild(ban);
  if (O.gathered && O.stale) box.appendChild(el('p', 'ly-oplban is-wait', 'The options quotes are of ' + lyDay(O.optAsOf) + ' and the scores of ' + lyDay(O.asOf) + ': no contract passes until both are of the same close. The contracts below are for reference.'));
  if (!O.gathered) box.appendChild(el('p', 'ly-oplban is-wait', 'The options feed has not gathered the 2 to 3 month chain or the earnings dates for this close, so no contract can be named.'));
  const fh = el('h3', 'ly-colh', 'Index funds');
  fh.appendChild(el('span', 'ly-muted', ' · the default'));
  box.appendChild(fh);
  O.funds.forEach(f => box.appendChild(lyOplRow(f)));
  const sh = el('h3', 'ly-colh', 'Stocks that pass');
  sh.appendChild(el('span', 'ly-muted', ' · ' + pass.length + (full ? '' : ' of ' + O.pass.length) + ' · Likely up at 1 month or 13-week %K ' + P.gate.kMax + ' or less, no earnings before ' + lyShortDay(O.lastDay) + ', bid/ask gap under ' + P.spreadMaxStock + '%'));
  box.appendChild(sh);
  const moreP = !!lyState.more['opl:pass'];
  pass.forEach((x, i) => { if (moreP || i < LY_PICK_ROWS) box.appendChild(lyOplRow(x)); });
  if (!pass.length) box.appendChild(el('p', 'ly-muted ly-none', state === 'greed' ? 'No new call in greed weather.' : full ? 'No stock passes the options rules today.' : 'None of the filtered stocks passes the options rules.'));
  if (!moreP && pass.length > LY_PICK_ROWS) { const m = el('button', 'ly-link ly-oplmore', (pass.length - LY_PICK_ROWS) + ' more ▸'); m.type = 'button'; m.dataset.more = 'opl:pass'; box.appendChild(m); }
  if (held.length) {
    const by = {};
    held.forEach(x => { const k = x.check.fails[0].k; by[k] = (by[k] || 0) + 1; });
    const hh = el('h3', 'ly-colh ly-oplheldh', 'Held back');
    hh.appendChild(el('span', 'ly-muted', ' · ' + held.length + ' · ' + Object.entries(by).map(([k, n]) => n + ' ' + lyOplHeldWords[k]).join(', ')));
    box.appendChild(hh);
    if (lyState.more['opl:held']) held.forEach(x => box.appendChild(lyOplRow(x)));
    else { const m = el('button', 'ly-link ly-oplmore', 'Show them ▸'); m.type = 'button'; m.dataset.more = 'opl:held'; box.appendChild(m); }
  }
  /* a search reaches any stock: one that is not on the list shows why (the gate), and opens its card like the rest */
  const q = lyState.q.trim();
  if (q) {
    const on = new Set([...pass, ...held].map(x => x.st.sym));
    const others = lyData.stocks.filter(s => !on.has(s.sym) && lyPasses(s, L)).sort((a, b) => (a.sym.toLowerCase().startsWith(q.toLowerCase()) ? 0 : 1) - (b.sym.toLowerCase().startsWith(q.toLowerCase()) ? 0 : 1) || (a.sym < b.sym ? -1 : 1));
    if (others.length) {
      box.appendChild(el('h3', 'ly-colh', 'Other matches · not on the options list'));
      others.slice(0, 12).forEach(st => box.appendChild(lyOplRow(Object.assign({ st }, layersOptionsOne(lyData, lyOpt, st)))));
      if (others.length > 12) box.appendChild(el('p', 'ly-muted ly-none', (others.length - 12) + ' more match: type more of the name.'));
    }
  }
  grid.appendChild(box);
  const cnt = document.getElementById('layersCount');
  if (cnt) {
    cnt.textContent = O.funds.length + ' funds · ' + (full ? O.pass.length : pass.length + ' of ' + O.pass.length) + ' stocks pass · ' + O.held.length + ' held back';
    cnt.title = 'The options rules on the close of ' + lyDay(O.asOf) + ': bought ' + lyDay(O.buyDay) + ', the last day to hold would be ' + lyDay(O.lastDay);
  }
  const clr = document.getElementById('layersClear');
  if (clr) clr.classList.toggle('is-off', !lyFiltered());
}
function renderLayersPicks(grid) {
  if (lyKind() === 'options') { renderLayersOptionsList(grid); return; }
  const h = lyState.h, L = lyLists(), all = layersPicks(lyData, h);
  const keep = l => l.filter(s => lyPasses(s, L));
  const picks = { up: { likely: keep(all.up.likely), lean: keep(all.up.lean) }, down: { likely: keep(all.down.likely), lean: keep(all.down.lean) } };
  const nAll = [all.up.likely, all.up.lean, all.down.likely, all.down.lean].reduce((s, l) => s + l.length, 0);
  const nShown = [picks.up.likely, picks.up.lean, picks.down.likely, picks.down.lean].reduce((s, l) => s + l.length, 0);
  const q = lyState.q.trim();
  const inPicks = new Set([...picks.up.likely, ...picks.up.lean, ...picks.down.likely, ...picks.down.lean].map(s => s.sym));
  const others = q ? lyData.stocks.filter(s => !inPicks.has(s.sym) && lyPasses(s, L)).sort((a, b) => (a.sym.toLowerCase().startsWith(q.toLowerCase()) ? 0 : 1) - (b.sym.toLowerCase().startsWith(q.toLowerCase()) ? 0 : 1) || (a.sym < b.sym ? -1 : 1)) : [];
  grid.textContent = '';
  if (q && !nShown && !others.length) { lyEmpty(grid); }
  else {
    const cols = el('div', 'ly-cols');
    cols.append(lyPickColumn('up', picks.up, h, L, !lyFiltered()), lyPickColumn('down', picks.down, h, L, !lyFiltered()));
    grid.appendChild(cols);
    if (others.length) {
      const o = el('div', 'ly-others');
      o.appendChild(el('h3', 'ly-colh', 'Other matches · toss-up at ' + lyHzName(h)));
      others.slice(0, 12).forEach(st => o.appendChild(lyPickRow(st, h, L)));
      if (others.length > 12) o.appendChild(el('p', 'ly-muted ly-none', (others.length - 12) + ' more match: type more of the name.'));
      grid.appendChild(o);
    }
  }
  const cnt = document.getElementById('layersCount');
  if (cnt) {
    cnt.textContent = (lyFiltered() ? nShown + ' of ' + nAll + ' picks' : nAll + ' picks') + ' · ' + lyData.stocks.length + ' stocks';
    cnt.title = nAll + ' Likely and Lean stocks of ' + lyData.stocks.length + ' at ' + lyHzName(h) + (lyFiltered() ? ' · ' + nShown + ' pass the filters' : '');
  }
  const clr = document.getElementById('layersClear');
  // Kept in its place while off (visibility, not [hidden]): a filter never re-wraps the row (owner 2026-11-15: no resize on a click).
  if (clr) clr.classList.toggle('is-off', !lyFiltered());
}
function lyEmpty(grid) {
  const p = el('div', 'ly-empty');
  p.appendChild(el('p', null, 'No stocks match your search.'));
  const b = el('button', 'legacy-btn legacy-btn-secondary ly-clear-search', 'Clear search');
  b.type = 'button';
  b.addEventListener('click', () => { lyClearFilters(); const q = document.getElementById('layersQ'); if (q) q.focus(); });
  p.appendChild(b);
  grid.appendChild(p);
}

/* ── the Weather deck: the market (A–D), the sectors ranked (E+F), the options market ── */
function lyWxHead(name, note) {
  const h = el('h3', 'ly-wh', name);
  h.appendChild(el('span', 'ly-muted', note));
  return h;
}
function lyWxTile(k, word, value, pts, title) {
  const t = el(k ? 'button' : 'div', 'ly-wtile');
  if (k) { t.type = 'button'; t.dataset.out = k; }
  t.append(el('span', 'ly-wk', word), el('span', 'ly-wv ly-num', value));
  if (pts !== undefined) t.appendChild(el('span', 'ly-wp ly-num' + (pts > 0 ? ' ly-p--buy' : pts < 0 ? ' ly-p--sell' : ''), lyHzPts(pts) + ' pts'));
  if (title) t.title = title;
  return t;
}
function renderLayersWeather(box) {
  const h = lyState.h, w = lyWeights(h), M = LAYERS_RULES.horizons, hz = lyData.horizons;
  box.textContent = '';
  /* Market: one tile a reading of letters A to D (the rows of the macro layer, the same for every stock), its points toward the horizon score */
  const bd = layersHzBreakdown(lyData.stocks[0], lyData, h), mac = bd.layers.macro;
  const mb = el('div', 'ly-wb ly-wb--market');
  mb.appendChild(lyWxHead('Market', 'counts ' + lyWPct(w.macro) + ' at ' + lyHzName(h)));
  const tiles = el('div', 'ly-wtiles');
  for (const r of mac.rows) tiles.appendChild(lyWxTile(r.k, r.word, layersShortReading(r), r.pts, r.label + ': ' + r.value));
  mb.appendChild(tiles);
  const macroMax = Math.round(w.macro * 10) / 10, net = el('div', 'ly-net');
  net.append(el('span', null, 'Market, net'), lyNetBar(mac.pts, macroMax), el('span', 'ly-num' + (mac.pts > 0 ? ' ly-p--buy' : mac.pts < 0 ? ' ly-p--sell' : ''), lyHzPts(mac.pts) + ' of ±' + macroMax));
  mb.appendChild(net);
  box.appendChild(mb);
  /* Sectors: ranked by E + F, best first; a bar on the heat scale; a click filters the picks to that sector */
  const sb = el('div', 'ly-wb ly-wb--sectors');
  sb.appendChild(lyWxHead('Sectors', 'count ' + lyWPct(w.sector) + ' at ' + lyHzName(h) + ' · click one to filter the picks'));
  const list = el('div', 'ly-secs'), secMax = lyMax('E') + lyMax('F');
  layersSectorRank(lyData, h).forEach((s, i) => {
    const b = el('button', 'ly-sec'); b.type = 'button'; b.dataset.sec = s.i;
    b.setAttribute('aria-pressed', String(lyState.sec === s.i));
    b.title = s.name + ' (' + s.fund + '): sector letters E + F ' + lySgn(s.lean) + ' of ±' + secMax + ' · ' + lyHzPts(s.pts) + ' pts toward every ' + s.name + ' stock\'s ' + lyHzName(h) + ' score · ' + s.n + ' stocks';
    const bar = el('span', 'ly-secbar'), fill = el('i');
    fill.style.width = Math.round(Math.abs(s.lean) / secMax * 100) + '%';
    fill.style.background = lyHeat(s.lean / secMax);
    bar.appendChild(fill);
    b.append(el('span', 'ly-rank ly-num', String(i + 1)), el('span', 'ly-secn', lySecAbbr(s.i)), bar, el('span', 'ly-num ly-secv' + (s.lean > 0 ? ' ly-p--buy' : s.lean < 0 ? ' ly-p--sell' : ''), lySgn(s.lean)));
    list.appendChild(b);
  });
  sb.appendChild(list);
  box.appendChild(sb);
  /* Options market: the feed's readings across every stock it read (the lean is in shadow, ruling M: the rows and their would-be points are in each stock's Why block) */
  const ob = el('div', 'ly-wb ly-wb--options');
  /* one short line at every horizon (a second line would move the panel's height on a horizon click, owner 2026-11-15) */
  const oh = lyWxHead('Options market', w.options ? 'counts ' + lyWPct(w.options) + ' at ' + lyHzName(h) : M.layers[h].options + '% at ' + lyHzName(h) + ', in shadow');
  if (!w.options) oh.title = 'The options market\'s ' + M.layers[h].options + '% of the ' + lyHzName(h) + ' score is spread over the other layers while its rule (the options lean, ruling M) runs in shadow: each stock\'s Why block shows the points it would add.';
  ob.appendChild(oh);
  const om = layersOptionsMarket(lyOpt), state = lyOptState();
  if (state || !om || !om.n) ob.appendChild(el('p', 'ly-muted ly-optstate', 'No options readings: ' + (state || 'nothing was read') + '.'));
  else {
    const ot = el('div', 'ly-wtiles ly-wtiles--opt');
    const cmp = om.pc10 != null && om.pcM != null;
    ot.appendChild(lyWxTile(null, 'Put/call', om.pc == null ? '—' : om.pc.toFixed(2), undefined, 'Puts traded over calls traded across ' + om.n + ' stocks today' + (cmp ? '; the ' + om.nM + ' of them read on every one of the last ' + om.pcDays + ' sessions stand at ' + om.pcM.toFixed(2) + ' today against ' + om.pc10.toFixed(2) + ' averaged over those sessions (a stock new to the feed is never compared with a past it had no part in)' : '')));
    ot.lastChild.appendChild(el('span', 'ly-ws', om.pc == null ? 'no volume read' : !cmp ? 'by volume · no average yet' : (om.pcM > om.pc10 * 1.1 ? 'puts heavier than usual' : om.pcM < om.pc10 * 0.9 ? 'calls heavier than usual' : 'about usual') + ' · ' + om.pcDays + '-day ' + om.pc10.toFixed(2)));
    const vix = lyData.outer.vix, ratio = om.vix9d != null && Number.isFinite(vix) && vix > 0 ? om.vix9d / vix : null;
    ot.appendChild(lyWxTile(null, 'VIX9D / VIX', ratio == null ? '—' : ratio.toFixed(2), undefined, '9-day implied volatility over the 30-day: over 1 the next days are priced rougher than the month'));
    ot.lastChild.appendChild(el('span', 'ly-ws', ratio == null ? 'not read' : ratio > 1.05 ? 'near-term stress' : ratio < 0.9 ? 'calm week priced' : 'in line'));
    ot.appendChild(lyWxTile(null, 'SKEW', om.skew == null ? '—' : String(Math.round(om.skew)), undefined, 'CBOE SKEW: how dearly far out-of-the-money S&P puts are priced; about 100 is flat, 150 very steep'));
    ot.lastChild.appendChild(el('span', 'ly-ws', om.skew == null ? 'not read' : om.skew >= 140 ? 'tail puts bid' : om.skew <= 115 ? 'tail risk cheap' : 'ordinary'));
    ot.appendChild(lyWxTile(null, 'VVIX', om.vvix == null ? '—' : String(Math.round(om.vvix)), undefined, 'The volatility of the VIX itself'));
    ot.lastChild.appendChild(el('span', 'ly-ws', om.vvix == null ? 'not read' : om.vvix >= 110 ? 'hedging demand high' : om.vvix <= 85 ? 'quiet' : 'ordinary'));
    ob.appendChild(ot);
    const un = el('div', 'ly-net ly-unus');
    un.append(el('span', null, 'Unusual strikes today'), el('span', 'ly-num', ''));
    un.lastChild.append(el('b', null, String(om.callHeavy)), document.createTextNode(' call-heavy · '), el('b', null, String(om.putHeavy)), document.createTextNode(' put-heavy · ' + om.n + ' stocks read'));
    ob.appendChild(un);
    const sh = lyData.horizons && lyData.horizons.optionsShadow, c = sh && sh.counts ? sh.counts[h] : null;
    ob.appendChild(el('p', 'ly-muted ly-wnote', 'Readings at the close of ' + lyDay(lyOpt.asOf) + (lyOpt.source === 'demo' ? ' · demo: made-up numbers' : '') + '. In shadow' + (c ? ': ' + c.up + ' stocks lean up, ' + c.down + ' down on their options rows at ' + lyHzName(h) : '') + '; nothing counts yet.'));
  }
  box.appendChild(ob);
}
/* The weather light (owner ruling N, 2026-12-24): Fear, Ordinary or Greed in the panel's head, read by
   layersWeatherLight off the day's VIX close and breadth, with what the S&P 500 did after such days (the record is
   LAYERS_LIGHT_RECORD, measured once on ten years; nothing here scores). The line names the state in words, never by
   colour alone; green marks fear because the record favours a BUY there (ruling A), and no state wears the SELL ink:
   none gave a short better than even odds. Its text follows the DAY, never a button, so no click changes its length
   (owner 2026-11-15: the panel's size never moves on a click). */
function lyLightN(n) { return Number(n).toLocaleString('en-US'); }
function lyLightAvg(v) { return (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(1) + '%'; }
function lyLightWhen(k) { return k === 'ordinary' ? 'On ordinary days' : 'After ' + k + ' days'; }
function lyLightDays(r) { return lyLightN(r.days) + ' days' + (r.episodes ? ' in ' + r.episodes + ' episodes' : ''); }
function renderLayersLight() {
  const box = document.getElementById('layersLight');
  if (!box || !lyData) return;
  const w = layersWeatherLight(lyData), L = LAYERS_RULES.light, REC = LAYERS_LIGHT_RECORD;
  box.hidden = false;
  box.dataset.state = w.state || 'none';
  const st = document.getElementById('layersLightState'), rd = document.getElementById('layersLightRead'), rc = document.getElementById('layersLightRec');
  if (st) { st.textContent = 'Weather: ' + (w.word || 'not read'); st.className = 'ly-lstate' + (w.state ? ' ly-lstate--' + w.state : ''); }
  if (rd) rd.textContent = 'VIX ' + (w.vix == null ? '—' : w.vix.toFixed(1)) + ' · ' + (w.breadth == null ? '—' : Math.round(w.breadth) + '%') + ' of S&P 500 stocks above their 50-day';
  if (rc) {
    const r = w.record;
    rc.textContent = !r ? 'No weather today: ' + w.why + '.'
      : lyLightWhen(w.state) + ' the S&P 500 rose over the next month ' + r.m1.up + '% of the time, ' + lyLightAvg(r.m1.avg) + ' on average (' + lyLightDays(r) + '); over the next week ' + r.w1.up + '%. Recipe: ' + w.size + '.';
  }
  const pop = document.getElementById('layersNoteLight');
  if (pop && pop.dataset.k !== REC.measured) {
    pop.textContent = '';
    pop.dataset.k = REC.measured;
    const line = (k) => { const r = REC[k]; return 'higher a month later on ' + r.m1.up + '% of them (' + lyLightAvg(r.m1.avg) + ' on average) and a week later on ' + r.w1.up + '% (' + lyLightAvg(r.w1.avg) + ')'; };
    pop.appendChild(el('span', 'ly-pp', 'What the S&P 500 did after each kind of day, measured once on ten years of daily closes (sessions ' + lyDay(REC.from) + ' to ' + lyDay(REC.to) + '), the breadth read on the index\'s members as they stood on each day.'));
    pop.appendChild(el('span', 'ly-li', 'Fear — the VIX at ' + L.fearVix + ' or more, or under ' + L.fearBreadth + '% of S&P 500 stocks above their 50-day: ' + lyLightDays(REC.fear) + ', ' + line('fear') + '. A month after an episode\'s first day the index was higher in ' + REC.fear.first + ' of ' + REC.fear.episodes + '; averaged over the episode\'s days, in ' + REC.fear.spread + ' of ' + REC.fear.episodes + ': fear paid over several days, not on its first.'));
    pop.appendChild(el('span', 'ly-li', 'Ordinary — neither fear nor greed: ' + lyLightDays(REC.ordinary) + ', ' + line('ordinary') + '.'));
    pop.appendChild(el('span', 'ly-li', 'Greed — ' + L.greedBreadth + '% or more above their 50-day, and no fear: ' + lyLightDays(REC.greed) + ', ' + line('greed') + '.'));
    pop.appendChild(el('span', 'ly-li', 'Every day: ' + lyLightN(REC.all.days) + ' days, ' + line('all') + '.'));
    pop.appendChild(el('span', 'ly-li', 'The days overlap, so the episodes are the honest count, and ' + REC.fear.episodes + ' fear episodes is a thin record. No state gave a short on the index better than even odds. The recipe beside the light is the deep dive\'s reading of this record (measured ' + lyDay(REC.measured) + '), never an order.'));
  }
}
/* The account limits (owner ruling S, 2026-12-25; rules v29): a row under the weather light with one entry a strategy
   — Index, Options, Single stocks — and one for the whole account, each its limit and its exit in short; the note
   beside them says every rule and exit in full and the replay behind them. The words are layersLimits': they follow
   the day's weather (the index's size today), never a button, so no click changes the row's length. */
function renderLayersLimits() {
  const box = document.getElementById('layersLimits'), list = document.getElementById('layersLimitsList'), pop = document.getElementById('layersNoteLimits');
  if (!box || !list || !lyData) return;
  const M = layersLimits(layersWeatherLight(lyData)), REC = M.record, key = M.all.map(x => x.short).join('|');
  box.hidden = false;
  box.dataset.state = M.state || 'none';
  if (list.dataset.k === key) return;
  list.dataset.k = key;
  list.textContent = '';
  for (const x of M.all) {
    const it = el('span', 'ly-lm');
    it.dataset.k = x.k;
    it.append(el('b', 'ly-lmk', x.head), el('span', 'ly-lmv', x.short));
    list.appendChild(it);
  }
  if (!pop) return;
  pop.textContent = '';
  pop.appendChild(el('span', 'ly-pp', 'Your limits for a worst account drop of about ' + M.drop + '%, chosen ' + lyDay(REC.measured) + '. Every figure is a share of the account\'s value. The dashboard does not know the account\'s size and places no trade.'));
  for (const x of M.all) {
    pop.appendChild(el('span', 'ly-ph', x.head));
    pop.appendChild(el('span', 'ly-li', x.rule));
    if (x.exit) pop.appendChild(el('span', 'ly-li', 'Exit: ' + x.exit));
  }
  pop.appendChild(el('span', 'ly-pp ly-prec', 'Replayed together as one account from ' + lyDay(REC.from) + ' to ' + lyDay(REC.to) + ', these limits grew ' + REC.growth + '% a year (cash ' + REC.cash + '%) and fell ' + REC.drop + '% at worst, '
    + REC.dropWorst + '% on the worst of ' + REC.runs + ' runs; a fall like 2008 would cost about ' + REC.crisis + '%. The S&P 500 held in full grew ' + REC.spx.growth + '% a year and fell ' + REC.spx.drop + '%, and ' + REC.spx.crisis
    + '% in 2008. Past option prices in the replay are modelled, so the calls\' part is the least certain.'));
}
/* A centred bar: zero in the middle, the fill to the right for BUY points and to the left for SELL. */
function lyNetBar(v, max) {
  const bar = el('span', 'ly-netbar'), fill = el('i');
  const f = max > 0 ? Math.max(-1, Math.min(1, v / max)) : 0;
  fill.style.left = (f >= 0 ? 50 : 50 + f * 50) + '%';
  fill.style.width = Math.abs(f) * 50 + '%';
  fill.className = f > 0 ? 'ly-fill--buy' : f < 0 ? 'ly-fill--sell' : '';
  bar.appendChild(fill);
  return bar;
}

function renderLayers() {
  const sec = document.getElementById('layersPanel'), grid = document.getElementById('layersGrid'), wx = document.getElementById('layersWeather');
  if (!sec || !grid || !lyData) return;
  if (lyState.kind === 'options' && !lyOpt) lyState.kind = 'stocks';
  lySalesDrawn = lySalesKey();
  renderLayersControls();
  renderLayersLight();
  renderLayersLimits();
  renderLayersPicks(grid);
  if (wx) renderLayersWeather(wx);
  sec.classList.toggle('ly-wx-open', lyState.wx);
  const wb = document.getElementById('layersWxBtn');
  if (wb) { wb.setAttribute('aria-expanded', String(lyState.wx)); wb.textContent = lyState.wx ? '◂ Back to the picks' : 'Market weather ▸'; }
  lySyncHover();
  lyAlignAsk();
  lyMatchWeather();
}
/* Side by side (a panel of 900px or more) the Weather deck sets the height and the picks scroll inside a box of the
   same height (--ly-wx-h), so no horizon, filter or mode changes the panel's size (owner 2026-11-15). The weather's
   own box is what is observed: its height follows its content and the panel's width only, never the property this
   writes, so the write cannot re-size an observed box (a "ResizeObserver loop", which WebKit raises on the page). */
function lyMatchWeather() {
  const sec = document.getElementById('layersPanel'), wx = document.getElementById('layersWeather');
  if (!sec || !wx) return;
  if (!lyWxObs && typeof ResizeObserver === 'function') {
    lyWxObs = new ResizeObserver(() => lyMatchWeather());
    lyWxObs.observe(wx);
  }
  const h = Math.round(wx.getBoundingClientRect().height);
  lySetVar(sec, '--ly-wx-h', h > 0 ? h + 'px' : '');
}
/* Writes a layout property on the panel ONLY when its value changes: a custom property is inherited, so every write
   restyles the whole panel, and WebKit pays for it even when the value is the same. */
function lySetVar(sec, name, v) {
  if (sec.style.getPropertyValue(name) === v) return;
  if (v) sec.style.setProperty(name, v);
  else sec.style.removeProperty(name);
}
/* From the desk row's 1120px gate up, the panel ends where Ask the desk ends (owner 2026-11-13: "shrink its width so
   that it lines up with the ask desk"). The width is MEASURED (Ask's right edge depends on the Economy column's clamp
   and the shell's cap) and published as --ly-w, which only the stylesheet's >=1120px rule reads, never an inline
   width; below the gate the desk row stacks and the panel keeps its full width. */
let lyAskObs = null;
function lyAlignAsk() {
  const sec = document.getElementById('layersPanel'), ask = document.querySelector('section[aria-labelledby="askTitle"]');
  if (!sec || !ask) return;
  if (!lyAskObs && typeof ResizeObserver === 'function') {
    // Ask's right edge moves with Ask's own box and with the window's width, never with the page's height: the page
    // grows and shrinks on every panel repaint, so it is the window's resize that is listened to, not <html>.
    lyAskObs = new ResizeObserver(() => lyAlignAsk());
    lyAskObs.observe(ask);
    window.addEventListener('resize', lyAlignAsk);
  }
  const w = Math.round(ask.getBoundingClientRect().right - sec.getBoundingClientRect().left);
  lySetVar(sec, '--ly-w', w > 0 ? w + 'px' : '');
}
function lySyncHover() {
  const b = document.getElementById('layersHover'), sec = document.getElementById('layersPanel');
  if (b) { b.setAttribute('aria-pressed', String(lyState.hover)); b.textContent = lyState.hover ? 'Hover on' : 'Hover off'; }
  if (sec) sec.classList.toggle('ly-nohover', !lyState.hover);
  if (!lyState.hover) lyHideTip();
}
function renderLayersNotYet() {
  const ul = document.getElementById('layersNotYet');
  if (!ul || !lyData) return;
  ul.textContent = '';
  const add = t => ul.appendChild(el('span', 'ly-li', t));
  add('Earnings dates (flag L): the earnings calendar is not connected yet.');
  add('Economic release dates (flag N) and a sector leader\'s report date (flag O): no confirmed source yet.');
  add('The Fed and AAII labels: each needs a real source first.');
  if (lyMeasureState !== 'done') add('The measured hit rate of each horizon tier: ' + (lyMeasureState === 'running' ? 'being measured in this browser now (a background worker over the feed\'s own past sessions).' : lyMeasureState === 'failed' ? 'not measured (' + lyMeasureWhy + '), so a tier is a rank only.' : DESK.mode === 'demo' ? 'the demo measures its made-up numbers when the panel is first used.' : 'not measured yet.'));
  else {
    const M = LAYERS_RULES.horizons, m = lyMeasure;
    const thin = M.order.reduce((k, h) => k + [-2, -1, 1, 2].filter(t => !m.per[h][t] || m.per[h][t].n < M.measure.minCases).length, 0);
    if (thin) add('Hit rates under ' + M.measure.minCases + ' cases (' + thin + ' of the 16 Likely and Lean cells) read "not enough history": the feed keeps about a year of sessions and the measurement cuts it ' + lyNth(m.stride) + ' (' + m.cuts + ' cuts), so the long horizons have few cases until a deeper history is pulled (the redesign\'s later step).');
  }
  { const st = lyOptState();
    add('The options market layer counts nothing yet: its rule (the options lean, ruling M of 2026-12-09) runs in SHADOW — each stock\'s Why block shows the points its Flow, Unusual and Skew rows would add — and its weight is spread over the other layers until the 30-session record is in and the owner rules it on. '
      + (st ? 'No readings: ' + st + '.' : 'Readings for ' + lyOpt.n + ' stocks at the close of ' + lyDay(lyOpt.asOf) + (lyOpt.missed ? ' (' + lyOpt.missed + ' missed)' : '') + ' are in each stock\'s write-up.')); }
  const ex = lyData.excluded;
  if (ex.length) add('Left out: ' + ex.map(e => e.sym + ' (' + e.why + ')').join(', ') + '. The letters are built for single stocks priced in dollars with at least ' + LAYERS_RULES.minSessions + ' sessions of history.');
  add('Every Nasdaq and Dow stock outside the S&P 500 (the owner\'s "not now, but later").');
  if (lyData.source === 'demo') add('Real data: this is the demo, made-up numbers. The live panel waits for its daily feed.');
  if (lyData.source === 'live') {
    const fg = lyLive.fgLast;
    if (!fg) add('CNN Fear & Greed: no reading came with the feed, so its line in the Mood tile is not available.');
    else if ((Date.parse(lyData.asOf) - Date.parse(fg)) / 86400000 > 7) add('CNN Fear & Greed is STALE: its history file stopped on ' + lyDay(fg) + ', and the Mood reading still uses that last reading.');
  }
}

/* ── the hover readings (Hover switch; never on touch, which opens the write-up instead) ── */
function lyTipEl() { return document.getElementById('layersTip'); }
function lyHideTip() { const t = lyTipEl(); if (t) t.hidden = true; }
/* Focus shows a card only when the focus came from the KEYBOARD (Codex P2, PR #387): a tap focuses a row too, and
   closeModal() hands focus back to the row that opened a write-up, so a card drawn on every focusin would appear on a
   touch screen with nothing to dismiss it. The last input is remembered page-wide: a key arms it, a pointer disarms it
   (a touch is a pointer too). */
let lyKeyInput = false;
document.addEventListener('keydown', () => { lyKeyInput = true; }, true);
document.addEventListener('pointerdown', () => { lyKeyInput = false; }, true);
const lyFocusShows = () => lyKeyInput && lyState.hover;
function lyTipRow(tip, a, b, v) {
  const d = el('div', 'ly-tr'), s = el('span');
  s.appendChild(el('span', null, a));
  if (v) { s.appendChild(el('br')); s.appendChild(el('span', 'ly-v', v)); }
  d.append(s, el('span', 'ly-tp', b));
  tip.appendChild(d);
}
function lyTipStock(st, k) {
  if (k === 'sec') { lyTipSector(st.sec); return; }
  const tip = lyTipEl(); tip.textContent = '';
  const h = el('div', 'ly-tip-h');
  if (k === 'lean' || k === 'L' || k === 'S' || k === 'tile') {
    h.appendChild(el('span', null, st.sym + ' · ' + st.name));
    tip.appendChild(h);
    [['Today', layersVerdict(st.eff)], ['Timing', lyTiming(st)], ['BUY score', st.L + ' of 100'], ['SELL score', st.S + ' of 100'],
      ['Bias (BUY minus SELL)', lySgn(st.lean)], ['Outer layers A to F', 'BUY ' + (st.L - st.sl) + ' · SELL ' + (st.S - st.ss) + ' of 40'],
      ['Stock letters G to K', 'BUY ' + st.sl + ' · SELL ' + st.ss + ' of 60']].forEach(([a, b]) => lyTipRow(tip, a, b));
    { const d = el('div', 'ly-tr'); d.append(el('span', null, 'Horizon tiers'), el('span', 'ly-tp ly-tp--wrap', lyHzLine(st))); tip.appendChild(d); }   /* four tiers wrap; never clipped */
    /* each stock reading in words with its points (owner 2026-12-08), then the 13-week strip the rule 3 line is read on */
    'GHIJK'.split('').forEach(x => { const g = lyGet(st, x); lyTipRow(tip, LAYERS_NAMES[x], 'B ' + g.L + ' · S ' + g.S + ' of ' + lyMax(x)); });
    lyPics(tip, layersPicLetter(st, 'J', lyInput).slice(0, 1));
    const on = lyOnLists(st, lyLists());
    if (on.length || !st.sp) tip.appendChild(el('div', 'ly-tip-f', (st.sp ? '' : 'Not in the S&P 500. ') + (on.length ? 'On your ' + on.join(', ') + ' list' + (on.length > 1 ? 's' : '') + '.' : '')));
    if (st.sig.length) tip.appendChild(el('div', 'ly-tip-f', st.sig.map(g => g[0] + ' fired ' + lyDay(g[1])).join('; ') + '.'));
  } else {
    const g = lyGet(st, k);
    h.append(el('span', null, k + ' · ' + LAYERS_NAMES[k]), el('span', 'ly-tp', 'B ' + g.L + ' · S ' + g.S + ' of ' + lyMax(k)));
    tip.appendChild(h);
    g.comps.forEach(c => lyTipRow(tip, c[0], 'B ' + c[2] + ' · S ' + c[3], c[1]));
    lyPics(tip, 'EF'.includes(k) ? layersPicSector(lyData.sectors[st.sec], lyInput) : layersPicLetter(st, k, lyInput));
    tip.appendChild(el('div', 'ly-tip-f', 'EF'.includes(k) ? 'Same for every stock in ' + lyData.sectors[st.sec].name + '.' : st.sym + ' only.'));
  }
}
function lyTipOuter(k) {
  const tip = lyTipEl(); tip.textContent = '';
  if (k === 'labels') {
    const h = el('div', 'ly-tip-h'); h.append(el('span', null, 'Labels'), el('span', 'ly-tp', 'no points')); tip.appendChild(h);
    lyData.outer.labels.forEach(([a, b]) => lyTipRow(tip, a, '', b));
    lyPics(tip, layersPicOuter('labels', lyInput));
    tip.appendChild(el('div', 'ly-tip-f', 'Shown for context. They change no score.'));
    return;
  }
  const o = lyData.outer[k], h = el('div', 'ly-tip-h');
  h.append(el('span', null, k + ' · ' + o.name), el('span', 'ly-tp', 'B ' + o.L + ' · S ' + o.S + ' of ' + o.max));
  tip.appendChild(h);
  o.comps.forEach(c => lyTipRow(tip, c[0], 'B ' + c[2] + ' · S ' + c[3], c[1]));
  lyPics(tip, layersPicOuter(k, lyInput));
  tip.appendChild(el('div', 'ly-tip-f', LAYERS_EVIDENCE[k]));
  tip.appendChild(el('div', 'ly-tip-f', 'Same for every stock.'));
}
function lyTipSector(i) {
  const tip = lyTipEl(), sec = lyData.sectors[i]; tip.textContent = '';
  for (const k of ['E', 'F']) {
    const g = sec[k], h = el('div', 'ly-tip-h');
    h.append(el('span', null, (k === 'E' ? sec.name + ' · ' : '') + k + ' · ' + LAYERS_NAMES[k]), el('span', 'ly-tp', 'B ' + g.L + ' · S ' + g.S + ' of ' + lyMax(k)));
    tip.appendChild(h);
    g.comps.forEach(c => lyTipRow(tip, c[0], 'B ' + c[2] + ' · S ' + c[3], c[1]));
  }
  lyPics(tip, layersPicSector(sec, lyInput));
  tip.appendChild(el('div', 'ly-tip-f', 'Same for every stock in ' + sec.name + ' (' + sec.fund + ').'));
}
function lyPlaceTip(x, y) {
  const tip = lyTipEl();
  tip.hidden = false;
  lyFitTip(tip);
  const r = tip.getBoundingClientRect(), W = document.documentElement.clientWidth, H = window.innerHeight;
  let L = x + 14, T = y + 16;
  if (L + r.width > W - 8) L = Math.max(8, x - r.width - 14);
  if (T + r.height > H - 8) T = Math.max(8, y - r.height - 14);
  tip.style.left = L + 'px'; tip.style.top = T + 'px';
}
/* A card never clips in silence (Codex P2, PR #387): it is capped at the window's height, and when a short window cannot
   hold the readings AND the pictures, the pictures go, last first, and a line says so. The readings always stay; the
   cap's `overflow: hidden` is the last resort behind that, for a window too short even for them. */
function lyFitTip(tip) {
  if (tip.scrollHeight <= tip.clientHeight) return;
  const pics = tip.querySelectorAll('.ly-tip-pic');
  if (!pics.length) return;
  tip.insertBefore(el('div', 'ly-tip-f ly-tip-cut', 'Pictures left out: the window is too short for them.'), tip.querySelector('.ly-tip-f'));
  for (let i = pics.length - 1; i >= 0 && tip.scrollHeight > tip.clientHeight; i--) pics[i].remove();
}
const lyStock = sym => lyData && lyData.stocks.find(s => s.sym === sym);

/* ── the evidence pictures (owner 2026-12-08: the readings behind every rating "as a hover over ... in each of the
   pertinent display boxes"). layersPic* (scripts/layers.js) says WHAT to draw — the series the rule read, its levels,
   the window it scores — and this draws it: one small SVG per picture, 320 units wide, a legend in words under it,
   first and last dates under the plot. Every text is textContent; a null is a gap, never a point. Green and red stay
   BUY and SELL (ruling A): the volume bars wear them because letter H itself scores up-day volume to BUY and down-day
   volume to SELL. */
const lyPicDay = iso => { const [, m, d] = String(iso).split('-').map(Number); return m ? MONTHS[m - 1] + ' ' + d : ''; };
function lyPicFmt(v, pic) {
  if (v == null || !Number.isFinite(v)) return '—';
  if (pic.kind === 'strip') return String(Math.round(v));
  if (pic.pct) return (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(1) + '%';
  if (pic.kind === 'bars') return v >= 1e9 ? (v / 1e9).toFixed(1) + 'B' : v >= 1e6 ? (v / 1e6).toFixed(1) + 'M' : v >= 1e3 ? Math.round(v / 1e3) + 'K' : String(Math.round(v));
  return Math.abs(v) >= 1000 ? v.toFixed(0) : Math.abs(v) >= 100 ? v.toFixed(1) : v.toFixed(2);
}
function lyPicSvg(pic) {
  const W = 320, H = pic.kind === 'lines' ? 84 : 64, l = 4, r = 44, top = 8, bot = 13, n = pic.t.length;
  const box = el('div', 'ly-tip-pic');
  box.appendChild(el('div', 'ly-tip-pl', pic.label));
  const all = [];
  pic.series.forEach(sr => sr.v.forEach(v => { if (v != null && Number.isFinite(v)) all.push(v); }));
  if (!n || !all.length) { box.appendChild(el('div', 'ly-tip-f', 'Not enough history to draw.')); return box; }
  let lo, hi;
  if (pic.kind === 'strip') { lo = 0; hi = 100; }
  else {
    pic.levels.forEach(x => all.push(x.v));
    lo = Math.min(...all); hi = Math.max(...all);
    if (pic.kind === 'bars') lo = 0;
    const pad = (hi - lo) * 0.08 || Math.abs(hi) * 0.01 || 1;
    if (pic.kind !== 'bars') lo -= pad;
    hi += pad;
  }
  const X = i => l + (n > 1 ? i / (n - 1) * (W - l - r) : (W - l - r) / 2), Y = v => top + (hi - v) / (hi - lo) * (H - top - bot);
  const svg = svgEl('svg', { class: 'ly-pic ly-pic--' + pic.kind, viewBox: '0 0 ' + W + ' ' + H, role: 'img', 'aria-label': pic.label });
  if (pic.from != null && pic.from >= 0 && pic.from < n - 1) svg.appendChild(svgEl('rect', { class: 'ly-win', x: X(pic.from).toFixed(1), y: top, width: (X(n - 1) - X(pic.from)).toFixed(1), height: H - top - bot }));
  const label = (x, y, text, anchor) => { const tx = svgEl('text', { x, y, 'text-anchor': anchor || 'start' }); tx.textContent = text; svg.appendChild(tx); };
  pic.levels.forEach(lv => {
    if (!(lv.v >= lo && lv.v <= hi)) return;
    svg.appendChild(svgEl('line', { class: 'ly-lvl', x1: l, x2: W - r, y1: Y(lv.v).toFixed(1), y2: Y(lv.v).toFixed(1) }));
    label(W - r + 4, Y(lv.v) + 3, lv.label);
  });
  if (pic.kind !== 'strip') {
    const dmax = Math.max(...all.filter(v => pic.levels.every(x => x.v !== v) || true)), dmin = pic.kind === 'bars' ? 0 : Math.min(...all);
    const yT = Y(dmax), yB = Y(dmin);
    const clear = y => pic.levels.every(lv => !(lv.v >= lo && lv.v <= hi) || Math.abs(Y(lv.v) - y) > 9);
    if (clear(yT)) label(W - r + 4, yT + 3, lyPicFmt(dmax, pic));
    if (pic.kind !== 'bars' && clear(yB) && yB - yT > 9) label(W - r + 4, yB + 3, lyPicFmt(dmin, pic));
  }
  if (pic.kind === 'bars') {
    const sr = pic.series[0], bw = Math.max(1, (W - l - r) / Math.max(1, n) * 0.7);
    sr.v.forEach((v, i) => {
      if (v == null || !Number.isFinite(v)) return;
      const side = sr.side ? sr.side[i] : 0;
      svg.appendChild(svgEl('rect', { class: 'ly-vol' + (side > 0 ? ' ly-vol--buy' : side < 0 ? ' ly-vol--sell' : ''), x: (X(i) - bw / 2).toFixed(1), y: Y(v).toFixed(1), width: bw.toFixed(1), height: Math.max(0.5, Y(0) - Y(v)).toFixed(1) }));
    });
  } else {
    pic.series.forEach(sr => {
      let d = '', pen = false;
      sr.v.forEach((v, i) => {
        if (v == null || !Number.isFinite(v)) { pen = false; return; }
        d += (pen ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(v).toFixed(1); pen = true;
        if (sr.dots) svg.appendChild(svgEl('circle', { class: 'ly-' + sr.key, cx: X(i).toFixed(1), cy: Y(v).toFixed(1), r: 2 }));
      });
      if (d) svg.appendChild(svgEl('path', { class: 'ly-' + sr.key, d }));
    });
  }
  pic.marks.forEach(mk => {
    if (!(mk.i >= 0 && mk.i < n)) return;
    const x = X(mk.i).toFixed(1);
    svg.appendChild(svgEl('line', { class: 'ly-mark', x1: x, x2: x, y1: top - 2, y2: H - bot }));
    label(Math.min(W - r - 2, Math.max(l, X(mk.i))), top - 1, mk.label, X(mk.i) > (W - r) / 2 ? 'end' : 'start');
  });
  const first = pic.t.find(Boolean), last = [...pic.t].reverse().find(Boolean);
  if (first) label(l, H - 3, lyPicDay(first));
  if (last && last !== first) label(W - r, H - 3, lyPicDay(last), 'end');
  box.appendChild(svg);
  const leg = el('div', 'ly-tip-leg');
  pic.series.forEach(sr => leg.appendChild(el('span', 'ly-k-' + sr.key, sr.label + (sr.v.length ? ' ' + lyPicFmt(sr.v[sr.v.length - 1], pic) : ''))));
  if (pic.fromLabel && pic.from != null && pic.from < n - 1) leg.appendChild(el('span', 'ly-k-win', 'shaded: ' + pic.fromLabel));
  box.appendChild(leg);
  return box;
}
function lyPics(tip, pics) { (pics || []).forEach(p => tip.appendChild(lyPicSvg(p))); }
function lyPlaceTipAt(node) {
  const r = node.getBoundingClientRect();
  lyPlaceTip(r.left, r.bottom - 12);
}
/* the bars a Trading signals row is drawn from: a stock's or a watchlist ETF's, out of the kept input */
function lySgBars(sym) {
  if (!lyInput) return null;
  let e = lySgCache.get(sym);
  if (e === undefined) {
    const s = (lyInput.stocks || []).find(x => x.sym === sym) || (lyInput.etfs || []).find(x => x.sym === sym);
    e = s && s.bars && Array.isArray(s.bars.c) ? { b: s.bars, wk: stochSeries(s.bars, WSTOCH), name: String(s.name || sym) } : null;
    lySgCache.set(sym, e);
  }
  return e;
}
/* a Trading signals row's card: the rule in words, the close then and now, the %K then and now, today's verdict, the pictures */
function lyTipSignal(sym, d, rule, side) {
  const tip = lyTipEl(); if (!tip) return;
  tip.textContent = '';
  const e = lySgBars(sym), h = el('div', 'ly-tip-h');
  h.append(el('span', null, sym + (e ? ' · ' + e.name : '') + ' · ' + SG_WORDS[side]), el('span', 'ly-tp', 'rule ' + rule + ' · ' + lyDay(d)));
  tip.appendChild(h);
  lyTipRow(tip, 'Rule ' + rule + ' ' + (side === 'LONG' ? 'BUY' : 'warning'), '', layersRuleWords(rule, side));
  const i = e ? e.b.t.indexOf(d) : -1;
  if (e && i >= 0) {
    const last = e.b.c.length - 1, px = lyNum(e.b.c[i]), now = lyNum(e.b.c[last]);
    const fk = v => (Number.isFinite(lyNum(v)) ? String(Math.round(lyNum(v))) : '—');
    lyTipRow(tip, 'Close on ' + lyDay(d), fmtUsd(px));
    if (last > i) lyTipRow(tip, 'Close now (' + lyDay(e.b.t[last]) + ')', fmtUsd(now) + ' · ' + fmtPct(lyPct(now, px)) + ' since');
    lyTipRow(tip, '13-week %K', fk(e.wk.k[i - 1]) + ' the session before → ' + fk(e.wk.k[i]) + ' that day' + (last > i ? ' · ' + fk(e.wk.k[last]) + ' now' : ''));
    const st = lyStock(sym);
    if (st) lyTipRow(tip, 'Today on the Strategies Chart', layersVerdict(st.eff) + ' · B ' + st.L + ' · S ' + st.S);
    lyPics(tip, layersPicSignal(e.b, e.wk, i));
  }
  if (side === 'WARN') tip.appendChild(el('div', 'ly-tip-f', 'A warning not to buy it now, not a cue to short it: no single-stock short tested made money overall.'));
  tip.appendChild(el('div', 'ly-tip-f', 'The Strategies Chart\'s own rule, read on that session\'s close.'));
}
/* a Simulated trade row's card: the readings when it opened against today's, and the price and the %K since */
function lyTipSim(t) {
  const tip = lyTipEl(); if (!tip || !t) return;
  tip.textContent = '';
  const p = simParsed(t), s = simSnapOf(t), st = lyData ? lyStock(p.under) : null, now = st ? simSnapshot(p.under) : null;
  const h = el('div', 'ly-tip-h');
  h.append(el('span', null, p.under + (p.kind === 'option' ? ' ' + simContractLabel(p) : '') + ' · ' + (t.side === 'sell' ? 'SELL ' : 'BUY ') + t.qty),
    el('span', 'ly-tp', 'opened ' + ((askWhen(t.openedAt) || {}).t || '—')));
  tip.appendChild(h);
  if (!s && !now) { tip.appendChild(el('div', 'ly-tip-f', p.under + ' is not on the Strategies Chart, so no readings were recorded.')); return; }
  const g = (x, f) => (x ? f(x) : '—'), both = (f) => g(s, f) + ' → ' + g(now, f);
  lyTipRow(tip, 'Then → now', 'close of ' + (s ? lyDay(s.asOf) : '—') + ' → ' + (now ? lyDay(now.asOf) : '—'));
  lyTipRow(tip, 'Verdict', both(x => lyVerdictWords(x.verdict) + (x.held ? ' (held)' : '')));
  lyTipRow(tip, 'BUY score', both(x => String(x.buy)));
  lyTipRow(tip, 'SELL score', both(x => String(x.sell)));
  lyTipRow(tip, 'Bias (BUY − SELL)', both(x => lySgn(x.lean)));
  lyTipRow(tip, 'Price on the chart', both(x => simPx(x.px)));
  lyTipRow(tip, '13-week %K', both(x => (x.k == null ? '—' : String(Math.round(x.k)))));
  'GHIJK'.split('').forEach(k => lyTipRow(tip, LAYERS_NAMES[k], both(x => (x.letters && x.letters[k] ? 'B ' + x.letters[k][0] + ' · S ' + x.letters[k][1] : '—'))));
  if (st && st.bars) {
    const i = layersIndexOn(st.bars, simNyDay(new Date(t.openedAt)));
    if (i >= 0) lyPics(tip, layersPicSince(st.bars, st.wk, i));
  }
  tip.appendChild(el('div', 'ly-tip-f', (s ? 'Then = the chart as of the close of ' + lyDay(s.asOf) + '. ' : '') + (now ? 'Now = the close of ' + lyDay(now.asOf) + '.' : 'Not on the chart today.')));
}
/* The same hover rules for another panel of the ly-scope: a pointer that hovers (never a touch), the Strategies Chart's
   Hover switch, the card hidden when the pointer leaves or Escape is pressed; KEYBOARD focus on `focusSel` shows the
   card under the element (`lyFocusShows`: a tap's focus, or focus handed back by a dialog after one, draws nothing). `resolve(node)` draws the card for a node and says whether it did. */
function lyHoverOn(sec, resolve, focusSel) {
  if (!sec || sec.dataset.lyHover) return;
  sec.dataset.lyHover = '1';
  sec.addEventListener('pointermove', ev => {
    if (ev.pointerType === 'touch') return;
    if (!lyState.hover) { lyHideTip(); return; }
    if (resolve(ev.target)) lyPlaceTip(ev.clientX, ev.clientY); else lyHideTip();
  });
  sec.addEventListener('pointerleave', lyHideTip);
  sec.addEventListener('keydown', ev => { if (ev.key === 'Escape') lyHideTip(); });
  if (focusSel) {
    sec.addEventListener('focusin', ev => {
      const f = ev.target.closest && ev.target.closest(focusSel);
      if (!f || !lyFocusShows()) return;
      if (resolve(f)) lyPlaceTipAt(f);
    });
    sec.addEventListener('focusout', lyHideTip);
  }
}

function wireLayers() {
  if (lyWired) return;
  lyWired = true;
  const sec = document.getElementById('layersPanel');
  if (!sec) return;
  /* what a hover (or a keyboard focus) on the panel resolves to: a pick's card, a market tile's reading, a sector's */
  const resolve = t => {
    if (!lyData) return false;
    const tile = t.closest('.ly-tile');
    if (tile) { const st = lyStock(tile.dataset.sym); if (!st) return false; lyTipStock(st, 'tile'); return true; }
    const wt = t.closest('.ly-wtile[data-out]');
    if (wt) { lyTipOuter(wt.dataset.out); return true; }
    const sb = t.closest('.ly-sec[data-sec]');
    if (sb) { lyTipSector(Number(sb.dataset.sec)); return true; }
    return false;
  };
  lyHoverOn(sec, resolve, '.ly-tile, .ly-wtile[data-out], .ly-sec[data-sec]');
  /* the demo's tier measurement starts on the panel's first use (a worker at every demo load cost the WebKit suite its budgets) */
  const wanted = () => { lyMeasureWanted(); sec.removeEventListener('pointerdown', wanted); sec.removeEventListener('keydown', wanted); };
  sec.addEventListener('pointerdown', wanted);
  sec.addEventListener('keydown', wanted);
  sec.addEventListener('click', ev => {
    const t = ev.target;
    const open = t.closest('.ly-tile');
    if (open) { lyHideTip(); if (open.dataset.fund) openLayersFund(open.dataset.fund, open); else openLayersDetail(lyStock(open.dataset.sym), open); return; }
    const oplMore = t.closest('.ly-oplmore');
    if (oplMore) {
      lyState.more[oplMore.dataset.more] = true;
      const at = oplMore.previousElementSibling;
      renderLayers();
      const rows = [...document.querySelectorAll('#layersGrid .ly-opl')], nb = oplMore.dataset.more === 'opl:pass' ? rows.filter(r => r.dataset.sym && r.dataset.pass === 'true')[LY_PICK_ROWS] : rows.find(r => r.dataset.sym && r.dataset.pass === 'false');
      if (nb) nb.focus({ preventScroll: true }); else if (at && at.isConnected) at.focus({ preventScroll: true });
      return;
    }
    const more = t.closest('.ly-more');
    if (more) {
      lyState.more[more.dataset.side + ':' + lyState.h] = true;
      renderLayers();
      const first = document.querySelector('#layersGrid .ly-col--' + more.dataset.side + ' .ly-tile:nth-of-type(' + (LY_PICK_ROWS + 1) + ')') || document.querySelector('#layersGrid .ly-col--' + more.dataset.side + ' .ly-tile');
      if (first) first.focus({ preventScroll: true });
      return;
    }
    const hz = t.closest('#layersHz button');
    if (hz) {
      if (lyState.h !== hz.dataset.h) { lyState.h = hz.dataset.h; lyState.more = {}; lySavePrefs(); renderLayers(); }
      return;
    }
    const kind = t.closest('#layersKind button');
    if (kind && !kind.disabled) { lyState.kind = kind.dataset.kind; lySavePrefs(); renderLayers(); return; }
    const sb = t.closest('.ly-sec[data-sec]');
    if (sb) {
      lyHideTip();
      const i = Number(sb.dataset.sec);
      lyState.sec = lyState.sec === i ? -1 : i;
      renderLayers();
      const nb = document.querySelector('#layersWeather .ly-sec[data-sec="' + i + '"]');
      if (nb) nb.focus({ preventScroll: true });
      return;
    }
    if (t.closest('#layersWxBtn')) { lyState.wx = !lyState.wx; renderLayers(); return; }
    const note = t.closest('.ly-note > button');
    if (note) {
      const was = note.getAttribute('aria-expanded') === 'true';
      sec.querySelectorAll('.ly-note > button').forEach(b => b.setAttribute('aria-expanded', 'false'));
      note.setAttribute('aria-expanded', String(!was));
      return;
    }
  });
  document.addEventListener('click', ev => {
    if (!ev.target.closest || ev.target.closest('.ly-note')) return;
    sec.querySelectorAll('.ly-note > button[aria-expanded="true"]').forEach(b => b.setAttribute('aria-expanded', 'false'));
  });
  sec.addEventListener('keydown', ev => {
    if (ev.key !== 'Escape') return;
    const open = sec.querySelector('.ly-note > button[aria-expanded="true"]');
    if (open) { open.setAttribute('aria-expanded', 'false'); open.focus(); return; }
    lyHideTip();
  });
  const hov = document.getElementById('layersHover');
  if (hov) hov.addEventListener('click', () => { lyState.hover = !lyState.hover; lySavePrefs(); lySyncHover(); });
  const q = document.getElementById('layersQ');
  if (q) {
    q.addEventListener('input', () => { lyState.q = q.value; renderLayers(); });
    /* Enter opens the first match's card (owner: "search/click opens any stock's card") */
    q.addEventListener('keydown', ev => {
      if (ev.key !== 'Enter' || !lyState.q.trim()) return;
      ev.preventDefault();
      const first = document.querySelector('#layersGrid .ly-tile[data-sym]');
      if (first) openLayersDetail(lyStock(first.dataset.sym), q);
    });
  }
  const w = document.getElementById('layersWl');
  if (w) w.addEventListener('change', () => { lyState.wl = w.value; renderLayers(); });
  const c = document.getElementById('layersClear');
  if (c) c.addEventListener('click', () => { lyClearFilters(); const qq = document.getElementById('layersQ'); if (qq) qq.focus(); });
  const close = document.getElementById('layersDetailClose');
  if (close) close.addEventListener('click', () => closeModal(document.getElementById('layersDetailBackdrop')));
  /* the stock card: a Why row's evidence on hover or keyboard focus (the row names the letter it came from), the ladder switches the horizon */
  const dlg = document.getElementById('layersDetailPanel');
  if (dlg) {
    lyHoverOn(dlg, t => {
      const ln = t.closest('.ly-ln[data-k]');
      if (!ln || !lyDetailSt || !lyData) return false;
      const k = ln.dataset.k;
      if (k === 'rule') lyTipStock(lyDetailSt, 'J');
      else if (k === 'flow' || k === 'unusual' || k === 'skew') lyTipOptions(lyDetailSt, k);
      else if ('ABCD'.includes(k)) lyTipOuter(k);
      else lyTipStock(lyDetailSt, k);
      return true;
    }, '.ly-ln[data-k]');
    dlg.addEventListener('click', ev => {
      const sim = ev.target.closest('.ly-plansim');
      if (sim) { closeModal(document.getElementById('layersDetailBackdrop')); openSimTrade(sim.dataset.occ, document.getElementById('simAddBtn'), 'Options plan (ruling P)'); return; }
      const lad = ev.target.closest('.ly-lad[data-h]');
      if (!lad || !lyDetailSt) return;
      lyState.cardH = lad.dataset.h;
      lyCardPaintH();
      const nb = dlg.querySelector('.ly-lad[data-h="' + lad.dataset.h + '"]');
      if (nb) nb.focus({ preventScroll: true });
    });
  }
}

/* Demo draws made-up data at once; live shows the section only once the daily feed (desk-layers) has served a real payload. */
function startLayers() {
  const sec = document.getElementById('layersPanel');
  if (!sec) return;
  if (DESK.mode !== 'demo') {
    /* Live is REAL DATA OR NOTHING: hidden until a real payload has been scored, and never asked at all until the
       feed is switched on (DESK_LAYERS_LIVE, on since the owner's deploy of 2026-11-14). */
    sec.hidden = true;
    if (DESK_LAYERS_LIVE) lyLivePoll();
    lyOptStart(null);   /* the options readings: their own feed and switch (step 2b) */
    return;
  }
  sec.hidden = false;
  lyWireOnce();
  /* scored off the first paint: the rest of the page draws first, then ~50 demo stocks are scored in the browser */
  setTimeout(() => {
    const input = buildDemoLayersInput(new Date());
    lyData = layersScore(input);
    lySetInput(input);   /* the tier hit rates are measured when a write-up first opens (lyMeasureWanted) */
    lyOptStart(input);   /* the demo's made-up options readings (step 2b) */
    const lamp = document.getElementById('layersLamp'), stamp = document.getElementById('layersStamp');
    if (lamp) { lamp.className = 'lamp lamp--demo'; lamp.textContent = 'Demo'; }
    if (stamp) stamp.textContent = 'Demo data · close of ' + lyDay(lyData.asOf);
    renderLayersNotYet();
    renderLayers();
    simRepaint();   /* the simulated trades' demo trades are opened on these demo stocks */
    sgSetInput(input);   /* the Trading signals panel: the same input, every session of the last year */
  }, 0);
}

let lyStarted = false;
function lyWireOnce() {
  if (lyStarted) return;
  lyStarted = true;
  lyLoadPrefs();
  wireLayers();
  lySyncHover();
}
/* ── the live feed (step 2): desk-layers, polled while today's sweep is behind ──
   One request a minute while the feed is still gathering today's session (each request also moves that sweep on), and
   every 30 minutes once it is current; nothing while the tab is hidden. A payload is decoded and scored only when its
   session is new, so a poll that changes nothing repaints nothing but the lamp line. A failed poll keeps the last good
   render under a STALE lamp; with no render yet the panel stays hidden. */
const LY_POLL_BEHIND_MS = 60_000, LY_POLL_CURRENT_MS = 30 * 60_000;
let lyPollTimer = 0, lyPollDueAt = 0, lyPolling = false, lyLive = { fgLast: null, target: null, done: null, total: null, ok: false };
function lyLiveSchedule(ms) {
  clearTimeout(lyPollTimer);
  lyPollDueAt = Date.now() + ms;
  lyPollTimer = setTimeout(() => {
    if (document.hidden) document.addEventListener('visibilitychange', function back() {
      if (document.hidden) return;
      document.removeEventListener('visibilitychange', back);
      lyLivePoll();
    });
    else lyLivePoll();
  }, ms);
}
async function lyLivePoll() {
  if (lyPolling) return;
  lyPolling = true;
  let r = null, fresh = false, input = null;
  try { r = await deskLayers(); } catch (e) { r = null; }
  lyPolling = false;
  if (r && r.payload && (!lyData || lyData.asOf !== r.payload.asOf)) {
    try {
      input = layersDecode(r.payload);
      const scored = layersScore(input);
      if (scored.stocks.length) { lyData = scored; lySetInput(input); lyLive.fgLast = input.fgLast; fresh = true; lyMeasureFor(input); if (lyOpt) layersOptionsApply(lyData, lyOpt); }
    } catch (e) { console.warn('Layers: the feed did not decode', e && e.message); }
  }
  lyLive = { ...lyLive, ok: !!r && !r.failed, answered: !!r, target: r ? r.target : lyLive.target, done: r ? r.done : null, total: r ? r.total : null };
  const sec = document.getElementById('layersPanel');
  const behind = !lyLive.ok || !lyData || (r.target && lyData.asOf < r.target);
  if (lyData && sec) {
    const first = sec.hidden;
    sec.hidden = false;
    lyWireOnce();
    lyPaintLiveLamp();
    /* Rebuild only for a NEW scored day (or the first reveal): the same day comes
       back on every poll while the next one gathers, and a rebuild would throw
       the reader back to the top and drop keyboard focus each minute. */
    if (first || fresh) { renderLayersNotYet(); renderLayers(); lyCardRefresh(); }
    /* the Trading signals panel reads the same payload, once per new session (off the paint: ~600 tickers × a year) */
    if (fresh && input) { const inp = input; setTimeout(() => { sgSetInput(inp); sgPaintLamp(); }, 0); }
  }
  lyLiveSchedule(behind ? LY_POLL_BEHIND_MS : LY_POLL_CURRENT_MS);
}
function lyPaintLiveLamp() {
  const lamp = document.getElementById('layersLamp'), stamp = document.getElementById('layersStamp');
  if (!lyData || !lamp || !stamp) return;
  lamp.className = 'lamp ' + (lyLive.ok ? 'lamp--eod' : 'lamp--stale');
  lamp.textContent = lyLive.ok ? 'EOD' : 'STALE';
  const gathering = lyLive.ok && lyLive.target && lyData.asOf < lyLive.target && lyLive.total
    ? ' · gathering ' + lyDay(lyLive.target) + ': ' + lyLive.done + ' of ' + lyLive.total : '';
  stamp.textContent = 'Close of ' + lyDay(lyData.asOf) + gathering + (lyLive.ok ? '' : lyLive.answered ? ' · feed failing' : ' · feed unreachable');
  sgPaintLamp();
}

/* ── Trading signals (owner 2026-11-17: INVEST's 10 AM "Trading this week" email as a panel, "keep a history of 1 year",
   "I don't want to use a toggle to flip through the different days of the week and weeks") ──────────────────────────
   ONE list, newest week first, each week drawn the way the email reads: "This week: 8 LONG, 5 DON'T BUY", then the LONG
   and "Don't buy this now" lists side by side (the SELL rules are a warning, never a cue to short: owner ruling Q,
   2026-12-24), each row `APP · $399.32 · rule 3 · Tue 11/17 · %K 31`. "Jump to week" scrolls the list; the
   side and rule filters narrow it. The rows are layersSignalHistory() over the SAME input the Strategies Chart scores
   (demo: buildDemoLayersInput; live: the desk-layers payload), so the two panels can never disagree about a signal. It
   rides on that feed: hidden in live until it has served a real payload, its lamp and stamp follow the Strategies
   Chart's. Green means LONG, the Strategies Chart's own BUY ink (ruling A's scope); a warning wears amber, never the SELL red. Every
   text is set with textContent. */
let sgHist = null, sgWeeks = [], sgWired = false;
const sgState = { side: 'all', rule: 0 };
const SG_WORDS = { LONG: 'LONG', WARN: 'Don\'t buy this now' };   /* a side as the panel says it */
/* Collapsed by default (owner 2026-12-09: "Can you make it close? The switch off and on."), remembered per browser like
   the heatmap's hm_open_v1. Only the BODY (sub-line, filters, the year of rows) hides: the head keeps the title, the
   lamp and the stamp, so the strip and the panel still say the feed's state. The rows are still rendered while closed
   (they are the Strategies Chart's own input, already in memory; a render is a few ms), so Show costs no work. */
const SG_OPEN_KEY = 'sig_open_v1';
let sgOpen = false;
try { sgOpen = localStorage.getItem(SG_OPEN_KEY) === '1'; } catch { /* private mode */ }
function renderSigToggle() {
  const btn = document.getElementById('sigToggle'), body = document.getElementById('sigBody');
  if (!btn || !body) return;
  btn.textContent = sgOpen ? 'Hide' : 'Show';
  btn.setAttribute('aria-label', (sgOpen ? 'Hide' : 'Show') + ' the trading signals');
  btn.setAttribute('aria-expanded', sgOpen ? 'true' : 'false');
  body.hidden = !sgOpen;
}
const SG_DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const sgDay = iso => SG_DOW[new Date(iso + 'T00:00:00Z').getUTCDay()] + ' ' + lyShortDay(iso);
/* Called with every NEW scored input (demo once; live once per new session). */
function sgSetInput(input) {
  const sec = document.getElementById('sigPanel');
  if (!sec || !input) return;
  try { sgHist = layersSignalHistory(input); } catch (e) { console.warn('Trading signals: history failed', e && e.message); return; }
  sgWeeks = layersSignalWeeks(sgHist);
  sec.hidden = false;
  sgWireOnce();
  renderSignals();
  sgPaintLamp();
}
function sgPaintLamp() {
  const lamp = document.getElementById('sigLamp'), stamp = document.getElementById('sigStamp');
  const ll = document.getElementById('layersLamp'), ls = document.getElementById('layersStamp');
  if (!lamp || !stamp || !sgHist) return;
  /* the same feed as the Strategies Chart, so the same lamp and stamp */
  if (ll) { lamp.className = ll.className; lamp.textContent = ll.textContent; }
  if (ls) stamp.textContent = ls.textContent;
}
function sgRowsOf(list) {
  return list.filter(r => (sgState.side === 'all' || r.side === sgState.side) && (!sgState.rule || r.rule === sgState.rule));
}
function sgRow(r, n) {
  const li = el('li', 'sig-row sig-row--' + r.side.toLowerCase());
  li.value = n;
  li.dataset.sym = r.sym;
  li.dataset.d = r.d;
  li.dataset.rule = String(r.rule);
  const b = el('button', 'sig-tk', r.sym);
  b.type = 'button';
  b.title = r.name + (r.etf ? ' (ETF)' : '') + ': chart it';
  b.setAttribute('aria-label', r.sym + ', ' + SG_WORDS[r.side] + ', rule ' + r.rule + ', ' + lyDay(r.d) + ' — chart ' + r.sym);
  /* the separators are text (they copy, and a line can break at them); each item itself never breaks */
  li.append(b, ' · ', el('span', 'sig-px', fmtUsd(r.px)), ' · ', el('span', 'sig-rule', 'rule ' + r.rule), ' · ', el('span', 'sig-day', sgDay(r.d)),
    ' · ', el('span', 'sig-k', '%K ' + (Number.isFinite(r.k) ? Math.round(r.k) : '—')));
  li.title = r.name + ' · ' + SG_WORDS[r.side] + ' · rule ' + r.rule + ' · close ' + fmtUsd(r.px) + ' on ' + lyDay(r.d) + ' · 13-week slow %K ' + (Number.isFinite(r.k) ? r.k.toFixed(1) : '—');
  return li;
}
function sgColumn(side, rows, start) {
  const col = el('div', 'sig-col sig-col--' + side.toLowerCase());
  col.appendChild(el('h4', 'sig-ch', SG_WORDS[side] + ' · ' + rows.length));
  if (!rows.length) { col.appendChild(el('p', 'sig-none', 'None')); return col; }
  const ol = el('ol', 'sig-ol');
  ol.start = start;
  rows.forEach((r, i) => ol.appendChild(sgRow(r, start + i)));
  col.appendChild(ol);
  return col;
}
function renderSignals() {
  const list = document.getElementById('sigList'), sub = document.getElementById('sigSub');
  if (!list || !sgHist) return;
  if (sub) sub.textContent = 'Rules 1–3 on ' + sgHist.symbols + ' S&P 500 and watchlist tickers · close of each day · since ' + lyDay(sgHist.since || sgHist.asOf) + ' · newest first';
  const keepTop = list.scrollTop;
  list.textContent = '';
  const thisWeek = layersWeekStart(sgHist.asOf);
  let total = 0;
  const pick = document.getElementById('sigWeek');
  const prev = pick ? pick.value : '';
  if (pick) pick.textContent = '';
  for (const w of sgWeeks) {
    const L = sgRowsOf(w.long), W = sgRowsOf(w.warn);
    total += L.length + W.length;
    const sec = el('section', 'sig-week');
    sec.dataset.week = w.week;
    const label = (w.week === thisWeek ? 'This week' : 'Week of ' + lyDay(w.week).replace(/, \d{4}$/, w.week.slice(0, 4) === sgHist.asOf.slice(0, 4) ? '' : ', ' + w.week.slice(0, 4)));
    const h = el('h3', 'sig-wh', label + ': ' + L.length + ' LONG, ' + W.length + ' DON\'T BUY');
    sec.appendChild(h);
    if (!L.length && !W.length) sec.appendChild(el('p', 'sig-none', 'No signals' + (sgState.side !== 'all' || sgState.rule ? ' that match' : '') + '.'));
    else {
      const cols = el('div', 'sig-cols');
      if (sgState.side !== 'WARN') cols.appendChild(sgColumn('LONG', L, 1));
      if (sgState.side !== 'LONG') cols.appendChild(sgColumn('WARN', W, sgState.side === 'WARN' ? 1 : L.length + 1));
      sec.appendChild(cols);
    }
    list.appendChild(sec);
    if (pick) {
      const o = el('option', null, label + ' · ' + L.length + ' LONG, ' + W.length + ' DON\'T BUY');
      o.value = w.week;
      pick.appendChild(o);
    }
  }
  if (pick && prev && sgWeeks.some(w => w.week === prev)) pick.value = prev;
  const cnt = document.getElementById('sigCount');
  if (cnt) cnt.textContent = total + (total === 1 ? ' signal' : ' signals') + ' in ' + sgWeeks.length + ' weeks';
  list.scrollTop = keepTop;
}
function sgJump(week) {
  const list = document.getElementById('sigList');
  const sec = list && [...list.querySelectorAll('.sig-week')].find(s => s.dataset.week === week);
  if (!sec) return;
  list.scrollTop = sec.offsetTop - list.offsetTop;
}
/* The week whose heading sits at the top of the list, so the picker follows a scroll. */
function sgSyncPick() {
  const list = document.getElementById('sigList'), pick = document.getElementById('sigWeek');
  if (!list || !pick) return;
  const top = list.scrollTop + list.offsetTop + 4;
  let cur = null;
  for (const s of list.querySelectorAll('.sig-week')) { if (s.offsetTop <= top) cur = s.dataset.week; else break; }
  if (cur && pick.value !== cur) pick.value = cur;
}
function sgWireOnce() {
  if (sgWired) return;
  sgWired = true;
  const pick = document.getElementById('sigWeek'), list = document.getElementById('sigList');
  const toggle = document.getElementById('sigToggle');
  if (toggle) toggle.addEventListener('click', () => {
    sgOpen = !sgOpen;
    try { localStorage.setItem(SG_OPEN_KEY, sgOpen ? '1' : '0'); } catch { /* private mode */ }
    renderSigToggle();
    if (sgOpen) sgSyncPick();   /* the list keeps its scroll while hidden; the week picker follows it */
  });
  renderSigToggle();
  if (pick) pick.addEventListener('change', () => sgJump(pick.value));
  /* the hover card (owner 2026-12-08): a row's rule in words, its close and %K then and now, the pictures */
  lyHoverOn(document.getElementById('sigPanel'), node => {
    const li = node.closest && node.closest('.sig-row');
    if (!li) return false;
    lyTipSignal(li.dataset.sym, li.dataset.d, Number(li.dataset.rule), li.classList.contains('sig-row--long') ? 'LONG' : 'WARN');
    return true;
  }, '.sig-tk');
  if (list) {
    list.addEventListener('scroll', () => sgSyncPick(), { passive: true });
    /* ONE delegated listener: a ticker charts the stock and brings the charts into view */
    list.addEventListener('click', ev => {
      const b = ev.target.closest('.sig-tk');
      if (!b) return;
      const li = b.closest('.sig-row');
      if (!li) return;
      wbLoadSymbol(li.dataset.sym);
      const charts = document.querySelector('.area-charts');
      if (charts) charts.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    });
  }
  const side = document.getElementById('sigSide');
  if (side) side.addEventListener('click', ev => {
    const b = ev.target.closest('button[data-side]');
    if (!b) return;
    sgState.side = b.dataset.side;
    side.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
    renderSignals();
  });
  const rule = document.getElementById('sigRule');
  if (rule) rule.addEventListener('change', () => { sgState.rule = Number(rule.value) || 0; renderSignals(); });
}

/* ── the write-up (ruling E: a dialog through openModal, like the symbol window) ── */
function lyFlagList(st) {
  const ul = el('ul', 'ly-flags');
  const add = (k, on, text) => { const li = el('li', on ? 'is-on' : ''); li.append(el('span', 'ly-badge', k), el('span', null, text)); ul.appendChild(li); };
  add('L', false, 'Earnings: not in yet. The earnings calendar is not connected.');
  const dv = Number.isFinite(st.dv) ? (st.dv >= 1e9 ? '$' + (st.dv / 1e9).toFixed(2) + ' billion' : '$' + Math.round(st.dv / 1e6) + ' million') : 'not available';
  add('M', st.thin, 'Thin trading: ' + (st.thin ? 'yes' : 'no') + ', about ' + dv + ' traded a day over 20 sessions.');
  add('N', false, 'Economic release: not in yet. Release dates still need a confirmed source.');
  add('O', false, 'Sector leader: not in yet. A leader\'s report date still needs a source.');
  const vix = lyData.outer.vix;
  add('P', lyData.outer.panic, 'Panic: ' + (lyData.outer.panic ? 'yes' : 'no') + ', VIX ' + (Number.isFinite(vix) ? vix.toFixed(2) : '—') + ' (the flag starts at ' + LAYERS_RULES.flags.panicVix + ').');
  if (st.tm) add('·', true, lyTiming(st) + '.');
  return ul;
}
/* The horizon ladder (rulings J and K, 2026-12-09): one rung per horizon — its name, the tier in words on the heat colour
   of its score, the score, and under it the tier's MEASURED record (lyMeasureWords: the hit rate against the S&P 500
   over the feed's own past under the honesty floors, or what the measurement is doing). A rung is a button: it picks
   the horizon the Why block explains (the panel's horizon when the card opens). Nothing here is a number nothing measured. */
const lyCardH = () => (lyState.cardH && LAYERS_RULES.horizons.order.includes(lyState.cardH) ? lyState.cardH : lyState.h);
function lyLadder(st) {
  const hz = lyData.horizons, b = el('div', 'ly-block ly-horizons'), cur = lyCardH();
  const h = el('div', 'ly-layer-h');
  h.append(el('h3', null, 'Horizons'), el('span', 'ly-muted', 'Where this stock ranks for the weeks ahead · pick one for its Why'));
  b.appendChild(h);
  if (!hz || !st.hz) { b.appendChild(el('p', 'ly-muted', 'Not scored for the horizons.')); return b; }
  const lad = el('div', 'ly-ladder');
  for (const k of hz.order) {
    const x = st.hz[k], row = el('button', 'ly-lad');
    row.type = 'button'; row.dataset.h = k; row.setAttribute('aria-pressed', String(k === cur));
    const chip = el('span', 'ly-leanchip ly-hzchip', lyTierWord(x.tier));
    chip.style.background = lyHeat(x.score / 50);
    row.title = 'Tier at ' + hz.names[k] + ': ' + lyTierWord(x.tier) + ', score ' + lyHzNum(x.score) + '. Shows why.';
    const cell = lyMeasure && lyMeasure.per && lyMeasure.per[k] ? lyMeasure.per[k][x.tier] : null;
    row.append(el('span', 'ly-ladh', hz.names[k]), chip, el('span', 'ly-num', lyHzNum(x.score)), el('span', 'ly-hzrec', lyMeasureWords(cell, x.tier)));
    lad.appendChild(row);
  }
  b.appendChild(lad);
  const M = LAYERS_RULES.horizons, m = lyMeasure;
  const how = lyMeasureState === 'done' && m
    ? ' The record under each tier: the same scorer run on ' + lyNth(m.stride) + (m.cuts ? ' from ' + lyDay(m.from) + ' to ' + lyDay(m.to) + ' (' + m.cuts + ' cuts)' : '') + ' of this feed\'s own history, each stock against the S&P 500 over the horizon; a rate is printed only on '
      + M.measure.minCases + ' or more cases and reads "no measured edge" under ' + M.measure.minBeat + '%.'
    : ' The record under each tier is measured in this browser from the feed\'s own history; until it is in, a tier is a rank only.';
  b.appendChild(el('p', 'ly-muted', 'A tier is a rank across the ' + hz.n + ' scored stocks: Likely is the top or bottom ' + Math.round(M.tiers.likely * 100) + '%, Lean the next '
    + Math.round(M.tiers.lean * 100) + '%. The down side is named for what its record measures: trailing the S&P 500, not a fall in price. The score weighs the stock\'s own readings, its sector and the market differently at each horizon.' + how));
  const note = layersHzNote('w1');
  if (note) b.appendChild(el('p', 'ly-muted ly-hznote', note.long));
  return b;
}
/* WHY the stock scores what it scores at the horizon (owner 2026-12-08: readings in words with their points, no letters;
   a one-word label a row; the evidence card on hover): the score split into its four layers, each with its weight and
   its points, and each layer into its rows. The options layer's rows are in SHADOW (ruling M): drawn with the points they
   would add at the ruled weight, in muted ink and italics, counted in nothing; its header says so. */
function lyWhyBlock(st) {
  const h = lyCardH(), bd = layersHzBreakdown(st, lyData, h), b = el('div', 'ly-block ly-why');
  const hd = el('div', 'ly-layer-h');
  hd.append(el('h3', null, 'Why, at ' + lyHzName(h)), el('span', 'ly-muted', bd.score == null ? 'not scored' : 'score ' + lyHzNum(bd.score) + ' · ' + lyNthRank(bd.rank) + ' of ' + bd.n + ' · ' + lyTierWord(bd.tier)));
  b.appendChild(hd);
  const grid = el('div', 'ly-lays');
  for (const name of ['stock', 'options', 'sector', 'macro']) {
    const L = bd.layers[name], lay = el('div', 'ly-lay ly-lay--' + name), lh = el('div', 'ly-lh');
    const title = LAYERS_LAYER_NAMES[name] + (name === 'sector' ? ': ' + lyData.sectors[st.sec].name : '');
    lh.append(el('b', null, title), el('span', 'ly-muted', L.w ? lyWPct(L.w) + ' of the score' : lyWPct(L.wRuled) + ' in shadow'));
    if (L.rows.length && L.shadow) lh.appendChild(el('span', 'ly-num ly-lpts ly-muted', 'would add ' + lyHzPts(L.would)));
    else if (L.rows.length) lh.appendChild(el('span', 'ly-num ly-lpts' + (L.pts > 0 ? ' ly-p--buy' : L.pts < 0 ? ' ly-p--sell' : ''), lyHzPts(L.pts)));
    lay.appendChild(lh);
    const bar = el('div', 'ly-wbar'), fill = el('i'); fill.style.width = Math.round(L.w) + '%'; bar.appendChild(fill); lay.appendChild(bar);
    if (name === 'options') {
      const os = lyOptState();
      lay.appendChild(el('p', 'ly-muted ly-lnote', (os ? 'No options readings: ' + os + '. ' : L.state === 'missed' ? 'Missed: the feed read this stock\'s chain for another date, so no row today. ' : '')
        + (L.shadow ? 'In shadow (ruling M, 2026-12-09): the rows show the points they would add at the ruled ' + lyWPct(L.wRuled) + '; the weight stays spread over the other layers until the 30-session record is in and the owner rules it on.' : 'Its weight is in the score.')));
    }
    for (const r of L.rows) {
      const ln = el('button', 'ly-ln' + (r.shadow ? ' is-shadow' : '')); ln.type = 'button'; ln.dataset.k = r.k; ln.dataset.i = r.i;
      ln.title = r.label + (r.shadow ? ' — would add ' + lyHzPts(r.pts) + ' once the options lean counts; the evidence behind it on hover' : ' — the evidence behind it on hover');
      ln.append(el('em', 'ly-lb', r.word), el('span', 'ly-lv', r.value), el('b', 'ly-lp ly-num' + (r.shadow ? ' ly-muted' : r.pts > 0 ? ' ly-p--buy' : r.pts < 0 ? ' ly-p--sell' : ''), lyHzPts(r.pts)));
      lay.appendChild(ln);
    }
    grid.appendChild(lay);
  }
  b.appendChild(grid);
  b.appendChild(el('p', 'ly-muted', 'Points are on the horizon score\'s scale (−100 to +100): each row\'s BUY points less its SELL points, scaled by its layer\'s weight. The rows of a layer add up to the layer, the layers to the score. Hover a row for the series it was read on.'));
  return b;
}
const lyNthRank = n => n == null ? '—' : n + (n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th');
/* The ladder's pick changed: the ladder's pressed rung and the Why block, in place (the card keeps its scroll). */
function lyCardPaintH() {
  const body = document.getElementById('layersDetailBody');
  if (!body || !lyDetailSt) return;
  const cur = lyCardH();
  body.querySelectorAll('.ly-lad[data-h]').forEach(r => r.setAttribute('aria-pressed', String(r.dataset.h === cur)));
  const old = body.querySelector('.ly-why');
  if (old) old.replaceWith(lyWhyBlock(lyDetailSt));
}
function openLayersDetail(st, opener) {
  const back = document.getElementById('layersDetailBackdrop'), body = document.getElementById('layersDetailBody');
  if (!st || !back || !body) return;
  lyDetailSt = st; lyDetailFund = null;   /* a measurement landing while the card is open repaints its ladder */
  lyState.cardH = lyState.h;
  lyMeasureWanted();
  const charts = lyCardFill(st);
  openModal(back, { initialFocus: document.getElementById('layersDetailClose'), restoreFocusTo: opener && opener.isConnected ? opener : null });
  body.scrollTop = 0;
  lyDrawCharts(charts, st);
}
/* A new session landed while the card is open: the card moves to that session's object for the same stock, every block
   rebuilt from it in place (its scroll kept), so the Why and Options blocks a later options body repaints read the objects
   the readings were applied to — lyData's — and not the day's the card opened on (Codex P2, PR #395). A stock the new
   session did not score keeps the card it had, whole, until it is reopened. */
function lyCardRefresh() {
  const back = document.getElementById('layersDetailBackdrop'), body = document.getElementById('layersDetailBody');
  if (!lyDetailSt || !lyData || !back || back.hidden || !body || lyData.stocks.includes(lyDetailSt)) return;
  const cur = lyData.stocks.find(s => s.sym === lyDetailSt.sym);
  if (!cur) return;
  lyDetailSt = cur;
  const top = body.scrollTop;
  lyDrawCharts(lyCardFill(cur), cur);
  body.scrollTop = top;
}
/* The card's body for `st`: meta, ladder, Why, Options market, Today, flags and the charts box (returned, drawn by the caller). */
function lyCardFill(st) {
  const body = document.getElementById('layersDetailBody');
  const sec = lyData.sectors[st.sec], on = lyOnLists(st, lyLists());
  document.getElementById('layersDetailTitle').textContent = st.sym;
  document.getElementById('layersDetailName').textContent = st.name;
  const simBtn = document.getElementById('layersSimBtn');
  if (simBtn) { simBtn.dataset.sym = st.sym; simBtn.hidden = !simOn(); }
  body.textContent = '';
  const meta = el('div', 'ly-meta');
  meta.append(el('p', null, sec.name + (st.sub ? ' · ' + st.sub : '')),
    el('p', null, (st.sp ? 'S&P 500' : 'Not in the S&P 500') + (on.length ? ' · on your ' + on.join(', ') + ' list' + (on.length > 1 ? 's' : '') : '')),
    el('p', 'ly-num', fmtUsd(st.px) + ' · ' + fmtPct(st.chg) + ' on ' + lyDay(lyData.asOf)));
  body.appendChild(meta);
  body.appendChild(lyLadder(st));
  body.appendChild(lyWhyBlock(st));
  body.appendChild(lyPlanBlock(st.sym, layersOptionsOne(lyData, lyOpt, st)));   /* ruling P: the options rules for this stock */
  body.appendChild(lyOptionsBlock(st));
  /* today's BUY and SELL scores (rules v21, the verdict a simulated trade records in its snapshot) */
  const vb = el('div', 'ly-block ly-verdict');
  const vh = el('div', 'ly-layer-h'); vh.append(el('h3', null, 'Today'), el('span', 'ly-muted', 'the BUY and SELL scores every letter adds up to')); vb.appendChild(vh);
  const vt = el('p', 'ly-vline', layersVerdict(st.eff) + ' ');
  const chip = el('span', 'ly-leanchip', lySgn(st.lean));
  chip.style.background = lyHeat(st.eff / LAYERS_RULES.colour.lean);
  chip.title = 'Bias: BUY minus SELL';
  vt.appendChild(chip);
  vb.appendChild(vt);
  for (const [lab, v, cls] of [['BUY', st.L, 'buy'], ['SELL', st.S, 'sell']]) {
    const row = el('div', 'ly-sbar'), track = el('span', 'ly-track'), fill = el('span', 'ly-fill ly-fill--' + cls);
    fill.style.width = Math.max(0, Math.min(100, v)) + '%';
    track.appendChild(fill);
    row.append(el('span', null, lab), track, el('span', 'ly-num', v + ' / 100'));
    vb.appendChild(row);
  }
  body.appendChild(vb);
  const fb = el('div', 'ly-block');
  const fh = el('div', 'ly-layer-h'); fh.append(el('h3', null, 'Flags'), el('span', 'ly-muted', 'No points; named in every write-up'));
  fb.append(fh, lyFlagList(st));
  body.appendChild(fb);
  const cb = el('div', 'ly-block');
  const ch = el('div', 'ly-layer-h'); ch.append(el('h3', null, 'Price, 13-week stochastic and daily stochastic'), el('span', 'ly-muted', 'last 180 sessions'));
  const charts = el('div', 'ly-charts');
  cb.append(ch, charts);
  body.appendChild(cb);
  return charts;
}
/* Price with the 25, 50 and 200-day averages, and the two stochastics, from the same bars that were scored (no fetch). */
function lyDrawCharts(box, st) {
  const b = st.bars, n0 = b.c.length, n = Math.min(180, n0), off = n0 - n;
  const ma = w => { const out = []; for (let j = off; j < n0; j++) { if (j < w - 1) { out.push(null); continue; } let s = 0; for (let i = j - w + 1; i <= j; i++) s += b.c[i]; out.push(s / w); } return out; };
  const px = b.c.slice(off), m25 = ma(25), m50 = ma(50), m200 = ma(200);
  const wk = st.wk.k.slice(off), dk = st.dl.k.slice(off), dates = b.t.slice(off);
  const W = 640, H = 220, l = 6, r = 50, t = 8, bt = 20, X = i => l + i / Math.max(1, n - 1) * (W - l - r), xs = px.map((_, i) => X(i));
  const all = px.concat(m25, m50, m200).filter(v => v != null);
  let lo = Math.min(...all), hi = Math.max(...all);
  const pad = (hi - lo) * 0.05 || 1; lo -= pad; hi += pad;
  const Y = v => (v == null ? null : t + (hi - v) / (hi - lo) * (H - t - bt));
  const path = (ys) => { let d = '', pen = false; ys.forEach((y, i) => { if (y == null || !Number.isFinite(y)) { pen = false; return; } d += (pen ? 'L' : 'M') + xs[i].toFixed(1) + ' ' + y.toFixed(1); pen = true; }); return d; };
  const ro = el('div', 'ly-readout');
  const s1 = svgEl('svg', { class: 'ly-ch', viewBox: '0 0 ' + W + ' ' + H, role: 'img', 'aria-label': st.sym + ' daily close with the 25, 50 and 200-day averages, last ' + n + ' sessions' });
  const raw = (hi - lo) / 4, mag = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / mag, step = (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * mag;
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) {
    s1.appendChild(svgEl('line', { class: 'ly-grid', x1: l, x2: W - r, y1: Y(v), y2: Y(v) }));
    const tx = svgEl('text', { x: W - r + 6, y: Y(v) + 3.5 }); tx.textContent = v >= 100 ? v.toFixed(0) : v.toFixed(2); s1.appendChild(tx);
  }
  let lastM = null;
  dates.forEach((d, i) => { const m = d.slice(0, 7); if (m !== lastM) { if (lastM !== null && X(i) < W - r - 20) { const tx = svgEl('text', { x: X(i), y: H - 5 }); tx.textContent = MONTHS[Number(d.slice(5, 7)) - 1]; s1.appendChild(tx); } lastM = m; } });
  s1.append(svgEl('path', { class: 'ly-ma200', d: path(m200.map(Y)) }), svgEl('path', { class: 'ly-ma50', d: path(m50.map(Y)) }),
    svgEl('path', { class: 'ly-ma25', d: path(m25.map(Y)) }), svgEl('path', { class: 'ly-px', d: path(px.map(Y)) }));
  const c1 = svgEl('line', { class: 'ly-cross', y1: t, y2: H - bt, x1: -9, x2: -9 });
  s1.appendChild(c1);
  const H2 = 120, t2 = 8, b2 = 8, Y2 = v => (v == null ? null : t2 + (100 - v) / 100 * (H2 - t2 - b2));
  const s2 = svgEl('svg', { class: 'ly-ch', viewBox: '0 0 ' + W + ' ' + H2, role: 'img', 'aria-label': st.sym + ' 13-week stochastic and daily stochastic with the 20, 30 and 80 lines' });
  [20, 30, 80].forEach(v => {
    s2.appendChild(svgEl('line', { class: 'ly-lvl', x1: l, x2: W - r, y1: Y2(v), y2: Y2(v) }));
    const tx = svgEl('text', { x: W - r + 6, y: Y2(v) + 3.5 }); tx.textContent = String(v); s2.appendChild(tx);
  });
  s2.append(svgEl('path', { class: 'ly-dk', d: path(dk.map(Y2)) }), svgEl('path', { class: 'ly-wk', d: path(wk.map(Y2)) }));
  const c2 = svgEl('line', { class: 'ly-cross', y1: t2, y2: H2 - b2, x1: -9, x2: -9 });
  s2.appendChild(c2);
  const fx = v => (v == null || !Number.isFinite(v) ? '—' : v.toFixed(2));
  const fk = v => (v == null || !Number.isFinite(v) ? '—' : String(Math.round(v)));
  const setRO = i => {
    ro.textContent = '';
    ro.appendChild(el('span', null, lyDay(dates[i])));
    [['ly-k-px', 'Close', fx(px[i])], ['ly-k-25', '25-day', fx(m25[i])], ['ly-k-50', '50-day', fx(m50[i])], ['ly-k-200', '200-day', fx(m200[i])],
      ['ly-k-wk', '13-week stochastic', fk(wk[i])], ['ly-k-dk', 'Daily stochastic', fk(dk[i])]].forEach(([cls, a, v]) => {
      const s = el('span', 'ly-key ' + cls); s.appendChild(el('b', null, a + ' ' + v)); ro.appendChild(s);
    });
  };
  setRO(n - 1);
  const move = (ev, svg) => {
    const bb = svg.getBoundingClientRect(), x = (ev.clientX - bb.left) / bb.width * W;
    const i = Math.max(0, Math.min(n - 1, Math.round((x - l) / (W - l - r) * (n - 1))));
    [c1, c2].forEach(c => { c.setAttribute('x1', X(i)); c.setAttribute('x2', X(i)); });
    setRO(i);
  };
  [s1, s2].forEach(s => {
    s.addEventListener('pointermove', ev => move(ev, s));
    s.addEventListener('pointerdown', ev => move(ev, s));
    s.addEventListener('pointerleave', () => { [c1, c2].forEach(c => { c.setAttribute('x1', -9); c.setAttribute('x2', -9); }); setRO(n - 1); });
  });
  box.append(ro, s1, s2);
}

/* ── Simulated trades (owner 2026-11-15) ───────────────────────────────────────────────────────────────────────────
   "Basically, it's a non-funded testing of our strategies, both options and stock purchases": the owner opens a
   made-up trade, the panel keeps the moment it was opened, its entry price and EVERY Strategies Chart reading for that
   stock at that moment (the snapshot), and shows how it has done since, in dollars and percent: today, this week, this
   month, this year and since it was opened, per trade and for the whole simulation. The sums are scripts/sim.js.
   Private: drawn only for the unlocked desk (demo draws made-up trades). In live it waits for its table (DESK_SIM_LIVE,
   step 2), and never fabricates a price: an unpriced trade says so, a total that misses one says so. */
let simTrades = [];                 /* [{ id, sym, side, qty, mult, entry, note, openedAt, snap, closedAt, exit, exitSnap }] */
const simQuotes = new Map();        /* sym → { price, prev, bid, ask, series, seriesDay (NY day the bars were read), at, err } */
let simLoadAgain = false;
/* the period the summary and each trade's second figure show (owner 2026-11-16: "a selector of day, week, year, month",
   not all five at once); a per-viewer convenience, so it is kept in this browser and a bad stored value falls back */
const SIM_PERIOD_KEY = 'sim_period_v1';
let simPeriod = (() => { try { const v = localStorage.getItem(SIM_PERIOD_KEY); return SIM_PERIODS.some(([k]) => k === v) ? v : 'day'; } catch (_) { return 'day'; } })();
const simPeriodLabel = (k) => (SIM_PERIODS.find(([x]) => x === k) || [k, k])[1];
let simTab = 'open', simLoaded = false, simLoading = null, simErr = '', simDemoId = 0, simTimer = 0, simDueAt = 0, simWired = false;
let simFor = '';                    /* the mode simTrades was read for: demo trades never stay in memory once the page runs live */
const SIM_POLL_OPEN_MS = 60_000, SIM_POLL_SHUT_MS = 15 * 60_000;

const simOn = () => DESK.mode === 'demo' || (DESK_SIM_LIVE && DESK.authed);
const simPin = () => { try { return DESK.authed ? sessionStorage.getItem('desk_pin') : null; } catch { return null; } };
const simNyDay = d => etClock(d).date;
const simMoney = v => (v == null || !Number.isFinite(v) ? '—' : (v < 0 ? '−' : '') + Math.abs(v).toLocaleString('en-US', { maximumFractionDigits: Math.abs(v) >= 1000 ? 0 : 2, minimumFractionDigits: Math.abs(v) >= 1000 ? 0 : 2 }));
const simSignedMoney = v => (v == null || !Number.isFinite(v) ? '—' : (v >= 0 ? '+' : '−') + simMoney(Math.abs(v)));
const simPx = v => (v == null || !Number.isFinite(v) ? '—' : v.toFixed(v < 1 ? 3 : 2));
const simTone = v => (v == null || !Number.isFinite(v) || v === 0 ? '' : v > 0 ? 'sim-up' : 'sim-down');
const simParsed = tr => simParseSym(tr.sym) || { kind: 'stock', sym: tr.sym, under: tr.sym, mult: 1 };
/* A trade's snapshot holds two things: the Strategies Chart readings of its stock when it was opened (absent for a
   ticker the chart does not score, a fund among them) and, for a bought call, its line and clock (owner ruling P). */
const simSnapOf = t => (t && t.snap && t.snap.asOf ? t.snap : null);
const simLineOf = t => (t && t.snap && t.snap.line && [1, 2, 3].includes(t.snap.line.v) ? t.snap.line : null);   /* v 2 carries the target (ruling R), v 3 the floor of the rest too (rules v28) */
/* Where the trade stands against its line and its clock (simLineStatus): an open trade as of today on the prices the
   panel holds; a closed one as of the day it closed, on its exit price and the bars up to that day. */
function simLineState(t) {
  const line = simLineOf(t);
  if (!line || !t.openedAt) return null;
  const p = simParsed(t), oq = simQuotes.get(t.sym) || {}, uq = simQuotes.get(p.under) || {};
  const openedDay = simNyDay(new Date(t.openedAt)), key = simSeenKey(t);
  /* a closed row also reads what was stored with its exit (simExitSnap); simLineStatus checks the kind and the day */
  const stored = k => (t.closedAt && t.exitSnap && t.exitSnap[k] && typeof t.exitSnap[k] === 'object' ? t.exitSnap[k] : null);
  const seen = simSeenMap().get(key) || stored('cross') || null, seenT = simSeenMap().get(key + SIM_SEEN_T) || stored('tgt') || null;
  const seenF = simSeenMap().get(key + SIM_SEEN_F) || stored('floor') || null;
  const partDay = simFirstPartDay(t);   /* the floor of the rest counts from the first part sale (rules v28) */
  if (t.closedAt) return simLineStatus(line, { openedDay, today: simNyDay(new Date(t.closedAt)), opt: { price: Number(t.exit), series: oq.series, seriesDay: oq.seriesDay }, und: { series: uq.series, seriesDay: uq.seriesDay }, seen, seenT, seenF, partDay, closed: true });
  const st = simLineStatus(line, { openedDay, today: simNyDay(new Date()), opt: oq, und: uq, seen, seenT, seenF, partDay });
  /* the first crossing of a line is kept: a later poll that finds the price back above it must not unsay "sell" */
  const first = st && st.hits.find(h => h.which !== 'clock' && h.which !== 'floor');
  if (first && (!seen || first.on < seen.on)) { simSeenMap().set(key, { which: first.which, on: first.on, at: first.at }); simSeenSave(); }
  /* The rest falling back to its cost (rules v28) is kept the same way, but APART from the line (under the id + ':f'):
     a floor stops applying when its part sale is removed, and it must then take no line crossing with it, nor stand
     in the way of one (Codex P2s, PR #416). A kept fall back counts only while a floor applies and from the day it
     applies from (that day moves when the first of several part sales is removed): one that does not count is replaced
     by the next fall back, whatever its date, and dropped when there is none. */
  const firstF = st && st.hits.find(h => h.which === 'floor');
  const keptF = seenF && st && st.floor && seenF.on >= st.floor.from ? seenF : null;
  if (firstF && (!keptF || firstF.on < keptF.on)) { simSeenMap().set(key + SIM_SEEN_F, { which: 'floor', on: firstF.on, at: firstF.at }); simSeenSave(); }
  else if (st && seenF && !keptF && simSeenMap().delete(key + SIM_SEEN_F)) simSeenSave();
  /* and so is the first reach of the target (ruling R): a price that falls back must not unsay "sell a part" */
  const firstT = st && st.tHits[0];
  if (firstT && (!seenT || firstT.on < seenT.on)) { simSeenMap().set(key + SIM_SEEN_T, { which: firstT.which, on: firstT.on, at: firstT.at }); simSeenSave(); }
  return st;
}
/* The crossings this device has seen, by trade (`sim_line_seen_v1`; the demo's are kept for the page only). The table
   has no door that rewrites an open trade, so this is a device's memory, not the trade's: another device finds a
   crossing again from the daily bars, which hold every day's low but the opening day's. */
const SIM_SEEN_KEY = 'sim_line_seen_v1', SIM_SEEN_T = ':t', SIM_SEEN_F = ':f';   /* a trade's target is kept beside its line under its id + ':t', the rest's fall back to its cost (rules v28) under its id + ':f' */
const SIM_SEEN_KINDS = { '': ['stock', 'gap', 'option'], [SIM_SEEN_T]: ['tstock', 'tgap', 'toption'], [SIM_SEEN_F]: ['floor'] };
const simSeenTail = k => (String(k).endsWith(SIM_SEEN_T) ? SIM_SEEN_T : String(k).endsWith(SIM_SEEN_F) ? SIM_SEEN_F : '');
let simSeen = null;
const simSeenKey = t => (DESK.mode === 'demo' ? 'demo:' : '') + t.id;
function simSeenMap() {
  if (simSeen) return simSeen;
  simSeen = new Map();
  try {
    const raw = JSON.parse(localStorage.getItem(SIM_SEEN_KEY) || '{}');
    for (const [k, v] of Object.entries(raw && typeof raw === 'object' ? raw : {})) {
      if (v && typeof v === 'object' && SIM_SEEN_KINDS[simSeenTail(k)].includes(v.which) && /^\d{4}-\d{2}-\d{2}$/.test(String(v.on))) simSeen.set(String(k), { which: v.which, on: v.on, at: Number.isFinite(Number(v.at)) ? Number(v.at) : null });
    }
  } catch (e) { /* no storage, or not ours: start empty */ }
  return simSeen;
}
function simSeenSave() {
  if (DESK.mode === 'demo') return;
  const ids = new Set(simTrades.map(t => String(t.id))), out = {};
  for (const [k, v] of simSeenMap()) if (!k.startsWith('demo:') && ids.has(k.slice(0, k.length - simSeenTail(k).length))) out[k] = v;
  try { localStorage.setItem(SIM_SEEN_KEY, JSON.stringify(out)); } catch (e) { /* kept for the page only */ }
}

/* The Strategies Chart readings of a stock at this moment, as a plain object stored with the trade (an option takes
   its UNDERLYING's readings). null when the stock is not on the chart (not scored today, or the chart has no data). */
function simSnapshot(sym) {
  const p = simParseSym(sym);
  const st = p && lyData ? lyStock(p.under) : null;
  if (!st) return null;
  const letters = {};
  for (const k of LAYERS_LETTERS) { const x = lyGet(st, k); if (x) letters[k] = [x.L, x.S]; }
  return {
    asOf: lyData.asOf, source: lyData.source || '', version: lyData.version || LAYERS_RULES.version,
    sym: st.sym, sector: (lyData.sectors[st.sec] || {}).name || '', px: st.px,
    buy: st.L, sell: st.S, lean: st.lean, eff: st.eff, verdict: layersVerdict(st.eff), held: !!st.held, tm: st.tm || '',
    k: Number.isFinite(st.k) ? Math.round(st.k * 10) / 10 : null, letters, sig: (st.sig || []).map(([n, d]) => [n, d]),
    hz: st.hz ? Object.fromEntries(Object.entries(st.hz).map(([h, x]) => [h, [x.score, x.tier]])) : null,
  };
}

/* Live is real data or nothing: trades (and their prices) read for one mode are dropped the moment the page runs in
   another, so made-up demo trades are never drawn, or priced through the real quote feed, on a live page. */
function simModeCheck() {
  if (simFor === DESK.mode) return;
  simTrades = []; simLoaded = false; simQuotes.clear(); simErr = ''; simFor = DESK.mode;
  if (simSeen) for (const k of [...simSeen.keys()]) if (k.startsWith('demo:')) simSeen.delete(k);   /* a made-up trade's crossing goes with it */
}

/* ── storage: demo in memory, live through the PIN RPCs (step 2) ── */
async function simLoad() {
  if (!simOn()) return;
  simModeCheck();
  if (DESK.mode === 'demo') {
    if (!simLoaded && lyData) { simTrades = simDemoTrades(); simLoaded = true; }
    return;
  }
  /* One read at a time; a read asked for while one is out runs once it lands, so a save always sees its own row. */
  if (simLoading) { simLoadAgain = true; return simLoading; }
  simLoading = (async () => {
    try {
      do {
        simLoadAgain = false;
        const out = await deskSimList(simPin());
        if (out.ok) { simTrades = out.trades; simLoaded = true; simErr = ''; }
        else simErr = out.error || 'Could not read the trades.';
      } while (simLoadAgain && simOn());
    } finally { simLoading = null; }
  })();
  return simLoading;
}
async function simSave(trade) {
  if (DESK.mode === 'demo') { simTrades.push({ ...trade, id: 'd' + (++simDemoId) }); return { ok: true }; }
  const out = await deskSimOpen(simPin(), trade);
  if (out.ok) await simLoad();
  return out;
}
async function simCloseTrade(id, exit, exitSnap) {
  if (DESK.mode === 'demo') {
    const t = simTrades.find(x => x.id === id);
    if (t) Object.assign(t, { closedAt: new Date().toISOString(), exit, exitSnap });
    return { ok: !!t };
  }
  const out = await deskSimClose(simPin(), id, exit, exitSnap);
  if (out.ok) await simLoad();
  return out;
}
/* Sell `qty` of an open trade and keep the rest open (desk_030, owner 2026-12-25): the part is a closed row of its own,
   `partOf` its trade. The demo does the same in the page. */
async function simClosePart(id, qty, exit, exitSnap) {
  if (DESK.mode === 'demo') {
    const t = simTrades.find(x => x.id === id);
    if (!t || t.closedAt || !(qty > 0 && qty < t.qty)) return { ok: false };
    simTrades.push({ ...t, id: 'd' + (++simDemoId), qty, closedAt: new Date().toISOString(), exit, exitSnap, partOf: t.id });
    t.qty -= qty;
    return { ok: true };
  }
  const out = await deskSimClosePart(simPin(), id, qty, exit, exitSnap);
  if (out.ok) await simLoad();
  return out;
}
/* The New York day of the first part sold out of a trade (null when none was): from then on the rest of a trade at
   its target is sold if the option falls back to the price paid (rules v28; simLineStatus's `partDay`). A PART is
   read by the trade it was sold out of: every part is a row beside the others (`partOf` = that trade), so a later
   part, sold after the rest fell back to its cost, says so too (Codex P2, PR #416); the first part's day is its own. */
function simFirstPartDay(t) {
  let first = null;
  const of = String(t.partOf != null ? t.partOf : t.id);
  for (const x of simTrades) if (x.partOf != null && String(x.partOf) === of) { const at = Date.parse(x.closedAt); if (Number.isFinite(at) && (first == null || at < first)) first = at; }
  return first == null ? null : simNyDay(new Date(first));
}
/* How many shares or contracts have been sold out of a trade in parts, and in how many sales. */
function simPartsOf(t) {
  let sold = 0, n = 0;
  for (const x of simTrades) if (x.partOf != null && String(x.partOf) === String(t.id)) { sold += Number(x.qty) || 0; n++; }
  return { sold, n };
}
/* What is stored with an exit: the chart's readings then and, for a trade with a line, what this device knows of it at
   that moment — the first crossing of the line (`cross`), the target's reach (`tgt`) and the rest's fall back to its
   cost (`floor`, rules v28). The device's memory of them
   is kept under the trade's id, and a part sold out of it is a row with an id of its own, read from bars that leave its
   closing day out: without these the part of a trade whose line was crossed would read "inside its line" (Codex P2,
   PR #412). A closed row reads them back wherever it is opened (simLineState). */
function simExitSnap(t) {
  const snap = simSnapshot(t.sym), ls = simLineOf(t) ? simLineState(t) : null;
  const g = ls && ls.target, c = ls && ls.hits.find(h => h.which !== 'clock' && h.which !== 'floor'), f = ls && ls.hits.find(h => h.which === 'floor');
  if (!g && !c && !f) return snap;
  const keep = h => ({ which: h.which, on: h.on, at: h.at });
  return Object.assign({}, snap || {}, c ? { cross: keep(c) } : {}, g ? { tgt: keep(g) } : {}, f ? { floor: keep(f) } : {});
}
async function simRemoveTrade(id) {
  if (DESK.mode === 'demo') { simTrades = simTrades.filter(x => x.id !== id); return { ok: true }; }
  const out = await deskSimRemove(simPin(), id);
  if (out.ok) await simLoad();
  return out;
}

/* Made-up trades for ?demo=1, opened on demo stocks at their demo prices of a few sessions ago. */
function simDemoTrades() {
  const pick = (i, back) => {
    const st = lyData.stocks[i % lyData.stocks.length], b = st.bars, j = Math.max(0, b.c.length - 1 - back);
    return { st, day: b.t[j], px: Number(b.c[j]) };
  };
  const at = day => day + 'T14:45:00.000Z';
  const out = [];
  const a = pick(3, 4), b = pick(11, 18), c = pick(20, 9), d = pick(7, 30);
  out.push({ id: 'd1', sym: a.st.sym, side: 'buy', qty: 100, mult: 1, entry: a.px, note: 'Strong BUY on the chart', openedAt: at(a.day), snap: simSnapshot(a.st.sym), closedAt: null, exit: null, exitSnap: null });
  out.push({ id: 'd2', sym: b.st.sym, side: 'sell', qty: 50, mult: 1, entry: b.px, note: 'Mild SELL, weekly %K over 80', openedAt: at(b.day), snap: simSnapshot(b.st.sym), closedAt: null, exit: null, exitSnap: null });
  const exp = new Date(Date.UTC(new Date().getUTCFullYear() + 1, 0, 15)).toISOString().slice(0, 10);
  const occ = simOcc(c.st.sym, exp, 'C', Math.round(c.px / 5) * 5);
  if (occ) {
    const ser = simDemoOptionSeries(simParseSym(occ), c.st.bars);
    const entry = simCloseOn(ser, c.day), line = simLineFor(entry, c.px, c.day);   /* a bought call carries its line (ruling P) */
    out.push({ id: 'd3', sym: occ, side: 'buy', qty: 2, mult: 100, entry, note: 'Call on a rule 3 BUY signal', openedAt: at(c.day), snap: Object.assign({}, simSnapshot(c.st.sym) || {}, line ? { line } : {}), closedAt: null, exit: null, exitSnap: null });
  }
  const dEnd = d.st.bars.t[d.st.bars.t.length - 12];
  out.push({ id: 'd4', sym: d.st.sym, side: 'buy', qty: 30, mult: 1, entry: d.px, note: 'Closed early', openedAt: at(d.day), snap: simSnapshot(d.st.sym),
    closedAt: dEnd + 'T19:30:00.000Z', exit: Number(d.st.bars.c[d.st.bars.c.length - 12]), exitSnap: null });
  simDemoId = 4;
  return out;
}

/* ── prices: demo from the demo bars, live from the quote feed (stocks today; options once step 3 is deployed) ── */
function simDemoQuote(sym) {
  const p = simParseSym(sym);
  const st = p && lyData ? lyStock(p.under) : null;
  /* the demo's options body carries the funds and a plan chain a stock (ruling P): a contract of that chain is priced
     off it, so the form shows the price the Options plan named, and a fund has a price at all */
  const row = p && lyOpt && lyOpt.source === 'demo' ? lyOpt.stocks.get(p.under) : null;
  const leg = row && row.plan && p.kind === 'option' && p.right === 'C' && p.exp === row.plan.e ? row.plan.c.find(c => c.k === p.strike) : null;
  if (leg) {
    const series = st ? simDemoOptionSeries(p, st.bars) : null, mid = Math.round((leg.b + leg.a) / 2 * 100) / 100;
    return { price: mid, prev: mid, bid: leg.b, ask: leg.a, series, at: Date.now(), err: '' };
  }
  if (!st && row && p.kind === 'stock' && Number.isFinite(row.spot)) return { price: row.spot, prev: row.spot, bid: NaN, ask: NaN, series: null, at: Date.now(), err: '' };
  if (!st) return { err: 'not in the demo' };
  const series = p.kind === 'option' ? simDemoOptionSeries(p, st.bars) : { t: st.bars.t, c: st.bars.c };
  const n = series.c.length, price = Number(series.c[n - 1]), prev = Number(series.c[n - 2]);
  return { price, prev, bid: Math.round(price * 0.985 * 100) / 100, ask: Math.round(price * 1.015 * 100) / 100, series, at: Date.now(), err: '' };
}
async function simQuote(sym, force) {
  if (DESK.mode === 'demo') { const q = simDemoQuote(sym); simQuotes.set(sym, q); return q; }
  const old = simQuotes.get(sym);
  /* The daily bars are asked for ONCE per New York day (dashboard review E5, owner 2026-12-09): they only give the
     closes BEFORE a period starts (week, month, year — simTradeNumbers), and none of those moves during the day, while
     the price comes from `info` on every poll. A forced refresh asks again; a failed one is asked again next poll. */
  const day = simNyDay(new Date());
  const haveDaily = !force && old && old.series && old.seriesDay === day;
  try {
    const [info, daily] = await Promise.all([deskQuote(sym, 'info', false, { force }), haveDaily ? null : deskQuote(sym, 'daily', false, { force }).catch(() => null)]);
    const i = info && info.ok ? info.info : null;
    const price = i && Number.isFinite(i.price) ? i.price : NaN;
    const prev = i && Number.isFinite(i.price) && Number.isFinite(i.change) ? i.price - i.change : NaN;
    const got = !!(daily && daily.ok);
    const series = got ? daily.series : (old && old.series) || null;
    const seriesDay = got ? day : (old && old.seriesDay) || null;
    if (!Number.isFinite(price)) throw new Error((info && info.error) || 'no price');
    const q = { price, prev, bid: i.bid, ask: i.ask, series, seriesDay, at: Date.now(), err: '' };
    simQuotes.set(sym, q);
    return q;
  } catch (e) {
    /* a failed refresh keeps the last good price, marked; with none the trade is unpriced (real data or nothing) */
    const q = old && old.price ? { ...old, err: String(e && e.message || e) } : { err: String(e && e.message || e) };
    simQuotes.set(sym, q);
    return q;
  }
}
async function simRefreshQuotes(force) {
  const syms = new Set(simTrades.filter(t => !t.closedAt).map(t => t.sym));
  /* a closed trade still needs its daily bars for the week, month and year that began before it closed */
  for (const t of simTrades) if (t.closedAt && !simQuotes.has(t.sym)) syms.add(t.sym);
  /* a call with a line (ruling P) is watched on its STOCK too: the stock's price and bars, open or closed */
  for (const t of simTrades) if (simLineOf(t)) { const u = simParsed(t).under; if (!t.closedAt || !simQuotes.has(u)) syms.add(u); }
  await Promise.all([...syms].map(s => simQuote(s, force)));
}
function simSchedule() {
  clearTimeout(simTimer);
  if (!simOn() || DESK.mode === 'demo' || document.hidden) return;
  const ms = marketSessionOpen(new Date()) ? SIM_POLL_OPEN_MS : SIM_POLL_SHUT_MS;
  simDueAt = Date.now() + ms;
  simTimer = setTimeout(async () => { await simRefreshQuotes(false); renderSim(); simSchedule(); }, ms);
}

/* ── numbers ── */
function simNumbersOf(tr, today) {
  const q = simQuotes.get(tr.sym) || {};
  const p = simParsed(tr);
  return simTradeNumbers({
    side: tr.side, qty: tr.qty, mult: tr.mult || p.mult, entry: tr.entry,
    openedDay: simNyDay(new Date(tr.openedAt)), closedDay: tr.closedAt ? simNyDay(new Date(tr.closedAt)) : null, exit: tr.exit,
  }, q, today);
}

/* ── the panel ── */
function renderSim() {
  const sec = document.getElementById('simPanel');
  if (!sec) return;
  lyLineSalesCheck();   /* ruling S: the Options side's wait reads these trades */
  const show = DESK.mode === 'demo' || DESK_SIM_LIVE;
  sec.hidden = !show;
  if (!show) return;
  const lamp = document.getElementById('simLamp'), stamp = document.getElementById('simStamp');
  const list = document.getElementById('simList'), sum = document.getElementById('simSum'), add = document.getElementById('simAddBtn');
  const tabs = document.getElementById('simTabs');
  if (!simOn()) {
    lamp.className = 'lamp lamp--locked'; lamp.textContent = 'Locked';
    stamp.textContent = 'Private — unlock the desk to see and open simulated trades.';
    sum.textContent = ''; list.textContent = ''; add.hidden = true; tabs.hidden = true; if (document.getElementById('simPeriod')) document.getElementById('simPeriod').hidden = true;
    return;
  }
  add.hidden = false; tabs.hidden = false; if (document.getElementById('simPeriod')) document.getElementById('simPeriod').hidden = false;
  if (DESK.mode === 'demo') { lamp.className = 'lamp lamp--demo'; lamp.textContent = 'Demo'; }
  else if (simErr) { lamp.className = 'lamp lamp--stale'; lamp.textContent = 'Stale'; }
  else { lamp.className = 'lamp ' + (marketSessionOpen(new Date()) ? 'lamp--live' : 'lamp--eod'); lamp.textContent = marketSessionOpen(new Date()) ? 'Delayed' : 'EOD'; }
  const today = simNyDay(new Date());
  const nums = new Map(simTrades.map(t => [t.id, simNumbersOf(t, today)]));
  const first = simTrades.reduce((m, t) => (!m || t.openedAt < m ? t.openedAt : m), null);
  stamp.textContent = (DESK.mode === 'demo' ? 'Demo data · ' : simErr ? simErr + ' · ' : 'Prices ~15 min delayed · ')
    + (first ? 'started ' + fmtShortDate(simNyDay(new Date(first))) + ', ' + first.slice(0, 4) : 'no trades yet');
  /* the whole simulation, for the ONE period picked above it: the gain or loss in dollars and in percent */
  const per = document.getElementById('simPeriod');
  if (per) per.querySelectorAll('[data-period]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.period === simPeriod)));
  sum.textContent = '';
  const tot = simTotals([...nums.values()], simPeriod);
  const totName = el('span', 'sim-rl', simPeriodLabel(simPeriod));
  const totD = el('span', 'sim-big ' + simTone(tot.pnl), simSignedMoney(tot.pnl));
  const totP = el('span', 'sim-big ' + simTone(tot.pct), tot.pct == null ? '—' : fmtPct(tot.pct));
  if (tot.missing) sum.title = tot.missing + ' trade(s) could not be priced and are left out';
  else sum.removeAttribute('title');
  sum.append(totName, totD, totP);
  /* the list */
  tabs.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.tab === simTab)));
  const keep = list.scrollTop;
  list.textContent = '';
  const rows = simTrades.filter(t => (simTab === 'open' ? !t.closedAt : !!t.closedAt))
    .sort((a, b) => (simTab === 'open' ? (a.openedAt < b.openedAt ? 1 : -1) : (a.closedAt < b.closedAt ? 1 : -1)));
  if (!simLoaded && DESK.mode !== 'demo') list.appendChild(el('p', 'sim-empty', simErr || 'Loading the trades…'));
  else if (!rows.length) list.appendChild(el('p', 'sim-empty', simTab === 'open' ? 'No open trades. Press + Trade, or "Simulate trade" in a stock\'s write-up on the Strategies Chart.' : 'No closed trades yet.'));
  for (const t of rows) list.appendChild(simRow(t, nums.get(t.id)));
  list.scrollTop = keep;
}
function simRow(t, n) {
  const p = simParsed(t), q = simQuotes.get(t.sym) || {};
  const b = el('button', 'sim-row');
  b.type = 'button'; b.dataset.id = t.id;
  const name = el('span', 'sim-sym', p.under);
  /* a part sold out of a trade says so, and the trade it came out of says how many it has sold (desk_030) */
  const parts = t.closedAt ? { sold: 0, n: 0 } : simPartsOf(t);
  name.appendChild(el('span', 'sim-side', (t.side === 'sell' ? 'SELL ' : 'BUY ') + t.qty + (t.partOf != null ? ' · part' : parts.sold > 0 ? ' · ' + parts.sold + ' sold' : '')));
  b.append(name, el('span', 'sim-r sim-mv', simMoney(n.value)));
  const line = p.kind === 'option' ? simContractLabel(p) : ((lyData && lyStock(p.under)) || {}).name || '';
  const now = t.closedAt ? 'closed ' + simPx(Number(t.exit)) : simPx(q.price) + (Number.isFinite(q.bid) && Number.isFinite(q.ask) ? ' (' + simPx(q.bid) + '–' + simPx(q.ask) + ')' : '');
  b.append(el('span', 'sim-muted', line || ' '), el('span', 'sim-r', q.err && !q.price ? 'no price' : now));
  const pl = el('span', simTone(n.pnl), simSignedMoney(n.pnl) + ' ' + (n.pct == null ? '' : fmtPct(n.pct)));
  const pd = n.periods[simPeriod];
  const pdTxt = simPeriodLabel(simPeriod).toLowerCase() + ' ' + (pd && pd.pct != null ? fmtPct(pd.pct) : '—');
  b.append(pl, el('span', 'sim-r ' + simTone(pd && pd.pnl), t.closedAt ? 'avg ' + simPx(Number(t.entry)) : pdTxt));
  const when = askWhen(t.openedAt);
  const s = simSnapOf(t);
  const snapTxt = (when ? 'Opened ' + when.t : 'Opened —') + (s ? ' · BUY ' + s.buy + ' / SELL ' + s.sell + ' then' : ' · not on the chart then');
  const st = lyData ? lyStock(p.under) : null;
  b.appendChild(el('span', 'sim-muted sim-snapl', snapTxt + (s && st ? ', ' + st.L + ' / ' + st.S + ' now' : '')));
  /* the line and the clock of a bought call (owner ruling P): where it stands, and loudly once either is crossed */
  const tl = simLineOf(t), ls = tl ? simLineState(t) : null;
  if (ls) { const ll = el('span', 'sim-linel', simLineWords(tl, ls, !!t.closedAt, parts.sold)); ll.dataset.state = t.closedAt ? 'closed' : ls.target && !ls.hit ? 'target' : ls.state; b.appendChild(ll); }
  b.setAttribute('aria-label', p.under + (p.kind === 'option' ? ' ' + simContractLabel(p) : '') + ', ' + (t.side === 'sell' ? 'sell ' : 'buy ') + t.qty
    + ', result ' + simSignedMoney(n.pnl) + (n.pct == null ? '' : ' ' + fmtPct(n.pct)) + '. Open the details.');
  if (q.err && q.price) b.title = 'The last refresh failed (' + q.err + '); this is the price read ' + Math.round((Date.now() - q.at) / 60000) + ' min ago.';
  return b;
}

/* ── the detail window: numbers per period, the readings then and now, close or remove ── */
function openSimDetail(id, opener) {
  const t = simTrades.find(x => String(x.id) === String(id));
  const back = document.getElementById('simDetailBackdrop'), body = document.getElementById('simDetailBody');
  if (!t || !back || !body) return;
  const p = simParsed(t), q = simQuotes.get(t.sym) || {}, n = simNumbersOf(t, simNyDay(new Date()));
  document.getElementById('simDetailTitle').textContent = p.under + (t.side === 'sell' ? ' · SELL ' : ' · BUY ') + t.qty + (p.kind === 'option' ? ' contract' + (t.qty === 1 ? '' : 's') : ' share' + (t.qty === 1 ? '' : 's'));
  document.getElementById('simDetailSub').textContent = p.kind === 'option' ? simContractLabel(p) + ' (' + t.sym + ')' : (((lyData && lyStock(p.under)) || {}).name || '');
  body.textContent = '';
  const facts = el('table', 'sim-tbl');
  const fb = el('tbody');
  const fact = (a, b, cls) => { const r = el('tr'); r.append(el('td', null, a), el('td', cls || null, b)); fb.appendChild(r); };
  const op = askWhen(t.openedAt);
  fact('Opened', op ? op.full || op.t : '—');
  if (t.note) fact('Strategy', t.note);
  const unit = p.kind === 'option' ? 'contract' : 'share', parts = t.closedAt ? { sold: 0, n: 0 } : simPartsOf(t);
  if (t.partOf != null) fact('Part sale', 'Sold out of a larger trade; the rest of it is its own row.');
  if (parts.sold > 0) fact('Sold in parts', parts.sold + ' ' + unit + (parts.sold === 1 ? '' : 's') + ' in ' + parts.n + ' sale' + (parts.n === 1 ? '' : 's') + ', each on the Closed tab');
  fact('Entry price', simPx(Number(t.entry)));
  fact('Cost basis', simMoney(n.cost));
  if (t.closedAt) { const cl = askWhen(t.closedAt); fact('Closed', cl ? cl.full || cl.t : '—'); fact('Exit price', simPx(Number(t.exit))); }
  else fact('Last price', simPx(q.price) + (Number.isFinite(q.bid) && Number.isFinite(q.ask) ? '  (bid ' + simPx(q.bid) + ', ask ' + simPx(q.ask) + ')' : ''));
  fact('Market value', simMoney(n.value));
  fact(t.closedAt ? 'Realized P&L' : 'Unrealized P&L', simSignedMoney(n.pnl) + '  ' + (n.pct == null ? '' : fmtPct(n.pct)), simTone(n.pnl));
  facts.appendChild(fb);
  body.appendChild(facts);
  /* per period */
  /* one row a period, like the panel's summary: it fits a phone where five columns did not */
  const pt = el('table', 'sim-tbl'), ph = el('thead'), hr = el('tr');
  hr.append(el('th', null, 'Period'), el('th', null, '$'), el('th', null, '%'));
  ph.appendChild(hr); pt.appendChild(ph);
  const pb = el('tbody');
  for (const [k, lab] of SIM_PERIODS) {
    const x = n.periods[k], r = el('tr');
    r.appendChild(el('td', null, lab));
    if (!x) r.append(el('td', 'sim-muted', 'closed before'), el('td', 'sim-muted', '—'));
    else r.append(el('td', simTone(x.pnl), simSignedMoney(x.pnl)), el('td', simTone(x.pct), x.pct == null ? '—' : fmtPct(x.pct)));
    pb.appendChild(r);
  }
  pt.appendChild(pb);
  const pw = el('div', 'sim-wrap'); pw.append(el('h3', null, 'How it has done'), pt);
  body.appendChild(pw);
  /* the line and the clock (owner ruling P): what a bought call was opened with, and where it stands */
  const line = simLineOf(t), ls = line ? simLineState(t) : null;
  if (ls) {
    const lw = el('div', 'sim-wrap sim-linebox'), lt = el('table', 'sim-tbl'), lb = el('tbody');
    lw.dataset.state = t.closedAt ? 'closed' : ls.target && !ls.hit ? 'target' : ls.state;
    lw.appendChild(el('h3', null, 'The line and the clock'));
    lw.appendChild(el('p', 'sim-linenow', simLineWords(line, ls, !!t.closedAt, parts.sold) + '.'));
    const lr = (a, v) => { const r = el('tr'); r.append(el('td', null, a), el('td', null, v)); lb.appendChild(r); };
    lr('Option line', simPx(line.o) + ' (half the ' + simPx(Number(t.entry)) + ' paid)');
    lr('Stock line', line.s == null ? 'not drawn: ' + p.under + ' had no price when the trade was opened' : simPx(line.s) + ' (5% under ' + p.under + ' at ' + simPx(line.u) + ' when opened)');
    lr('Last day to hold', lyDay(line.last) + ' (session ' + line.n + ')');
    lr('Rule', 'Sell at whichever line comes first, and by the last day. A stock that opens under its line is sold at the open.');
    if (line.to > 0) {   /* the target (owner ruling R): a trade opened before it carries none */
      lr('Option target', simPx(line.to) + ' (double the ' + simPx(Number(t.entry)) + ' paid)');
      lr('Stock target', line.ts == null ? 'not set: ' + p.under + ' had no price when the trade was opened' : simPx(line.ts) + ' (10% over ' + p.under + ' at ' + simPx(line.u) + ' when opened)');
      lr('At the target', 'Sell ' + simPartWords(line.part) + ' at whichever target comes first, then more or hold by your own call. The rest stays on its line and its clock' + (line.f > 0 ? ', and once a part is sold it is sold if the option falls back to the ' + simPx(line.f) + ' paid' : '') + '.' + (t.closedAt ? '' : t.qty >= 2 ? ' Sell part of it below: the rest stays open.' : ' One ' + unit + ' cannot be sold in parts.'));
    }
    lt.appendChild(lb); lw.appendChild(lt);
    body.appendChild(lw);
  }
  /* the Strategies Chart readings: at the moment it was opened, and now */
  const rw = el('div', 'sim-wrap');
  rw.appendChild(el('h3', null, 'Strategies Chart readings: when opened and now'));
  const s = simSnapOf(t), st = lyData ? lyStock(p.under) : null, now = st ? simSnapshot(p.under) : null;
  if (!s && !now) rw.appendChild(el('p', 'sim-muted', p.under + ' is not on the Strategies Chart, so no readings were recorded.'));
  else {
    const rt = el('table', 'sim-tbl'), rh = el('thead'), rr = el('tr');
    rw.appendChild(el('p', 'sim-muted', 'Opened = the chart as of the close of ' + (s ? lyDay(s.asOf) : '—') + '; now = as of the close of ' + (now ? lyDay(now.asOf) : '—') + '.'));
    rr.append(el('th', null, 'Reading'), el('th', null, 'Opened'), el('th', null, 'Now'));
    rh.appendChild(rr); rt.appendChild(rh);
    const rb = el('tbody');
    const row = (lab, a, b) => { const r = el('tr'); r.append(el('td', null, lab), el('td', null, a), el('td', null, b)); rb.appendChild(r); };
    const g = (x, f) => (x ? f(x) : '—');
    row('Verdict', g(s, x => lyVerdictWords(x.verdict) + (x.held ? ' (held back)' : '')), g(now, x => lyVerdictWords(x.verdict) + (x.held ? ' (held back)' : '')));
    row('BUY score', g(s, x => x.buy + ' / 100'), g(now, x => x.buy + ' / 100'));
    row('SELL score', g(s, x => x.sell + ' / 100'), g(now, x => x.sell + ' / 100'));
    row('Bias (BUY − SELL)', g(s, x => lySgn(x.lean)), g(now, x => lySgn(x.lean)));
    row('Price on the chart', g(s, x => simPx(x.px)), g(now, x => simPx(x.px)));
    row('13-week %K', g(s, x => (x.k == null ? '—' : String(x.k))), g(now, x => (x.k == null ? '—' : String(x.k))));
    for (const k of LAYERS_LETTERS) row('Letter ' + k + ' B / S', g(s, x => (x.letters[k] ? x.letters[k].join(' / ') : '—')), g(now, x => (x.letters[k] ? x.letters[k].join(' / ') : '—')));
    const sg = x => (x.sig.length ? x.sig.map(([nm, d]) => nm + ' ' + lyShortDay(d)).join('; ') : 'none');
    row('Signals that week', g(s, sg), g(now, sg));
    rt.appendChild(rb);
    rw.appendChild(rt);
  }
  body.appendChild(rw);
  /* close / remove */
  const act = el('div', 'sim-close');
  if (!t.closedAt) {
    const lab = el('label', 'sim-field'), inp = el('input');
    inp.type = 'number'; inp.step = '0.01'; inp.min = '0'; inp.id = 'simExitPx';
    if (Number.isFinite(q.price)) inp.value = String(q.price);
    lab.append(el('span', null, 'Exit price'), inp);
    /* how many to sell (desk_030, owner 2026-12-25): all of it closes the trade, fewer sells a part and keeps the rest
       open. A trade at its target with nothing sold yet starts at the rule's part (ruling R: a quarter). */
    const whole = Number.isInteger(t.qty) && t.qty >= 2, cb = el('button', 'legacy-btn', 'Close trade');
    cb.type = 'button'; cb.id = 'simCloseBtn';
    let qin = null;
    if (whole) {
      const ql = el('label', 'sim-field'), atTarget = !!(ls && ls.target && !ls.hit && parts.sold === 0), sug = atTarget ? simPartQty(t.qty, line.part) : null;
      qin = el('input'); qin.type = 'number'; qin.step = '1'; qin.min = '1'; qin.max = String(t.qty); qin.id = 'simExitQty'; qin.inputMode = 'numeric';
      qin.value = String(sug || t.qty);
      ql.append(el('span', null, 'Sell how many'), qin);
      const paint = () => { const k = Number(qin.value); cb.textContent = Number.isInteger(k) && k >= 1 && k < t.qty ? 'Sell ' + k + ' of ' + t.qty : 'Close trade'; };
      qin.addEventListener('input', paint); paint();
      act.append(lab, ql);
    } else act.appendChild(lab);
    cb.addEventListener('click', async () => {
      const v = Number(inp.value), k = qin ? Number(qin.value) : t.qty;
      if (!(v > 0)) { simDetailErr('Enter the exit price.'); inp.focus(); return; }
      if (qin && !(Number.isInteger(k) && k >= 1 && k <= t.qty)) { simDetailErr('Sell a whole number from 1 to ' + t.qty + '.'); qin.focus(); return; }
      cb.disabled = true;
      const part = k < t.qty, out = part ? await simClosePart(t.id, k, v, simExitSnap(t)) : await simCloseTrade(t.id, v, simExitSnap(t));
      cb.disabled = false;
      if (!out.ok) { simDetailErr(out.error || (part ? 'The part was not sold.' : 'The trade was not closed.')); return; }
      closeModal(back); renderSim();
    });
    act.appendChild(cb);
    if (whole) {
      const hint = el('p', 'sim-muted sim-parthint', 'Fewer than all ' + t.qty + ' sells a part: it becomes a closed trade of its own and the rest stays open'
        + (line ? ' on its line and its clock' : '') + '.' + (line && line.part > 0 && simPartQty(t.qty, line.part) ? ' ' + simPartWords(line.part).replace(/^a /, 'A ') + ' of ' + t.qty + ' is ' + simPartQty(t.qty, line.part) + '.' : ''));
      hint.id = 'simPartHint';
      act.appendChild(hint);
    }
  }
  const rm = el('button', 'legacy-btn legacy-btn-secondary', 'Remove'); rm.type = 'button'; rm.id = 'simRemoveBtn';
  rm.title = 'Delete this trade from the record (for a mistake — closing keeps it)';
  rm.addEventListener('click', async () => {
    if (rm.dataset.armed !== '1') { rm.dataset.armed = '1'; rm.textContent = 'Remove for good?'; return; }
    rm.disabled = true;
    const out = await simRemoveTrade(t.id);
    rm.disabled = false;
    if (!out.ok) { simDetailErr(out.error || 'The trade was not removed.'); return; }
    closeModal(back); renderSim();
  });
  act.appendChild(rm);
  body.appendChild(act);
  const err = el('p', 'lock-error sim-err'); err.id = 'simDetailErr'; err.setAttribute('role', 'alert'); err.hidden = true;
  body.appendChild(err);
  openModal(back, { restoreFocusTo: opener });
}
function simDetailErr(msg) { const e = document.getElementById('simDetailErr'); if (e) { e.textContent = msg; e.hidden = false; } }

/* ── the open-a-trade dialog ── */
const simForm = { kind: 'stock', side: 'buy', seq: 0, under: '', underPx: NaN };   /* under/underPx: the option's stock and its price, for the line */
/* The line a bought call would carry (owner ruling P), said under the price before the trade is opened; a put or a
   sold option carries none, and the form says so. */
function simFormLine() {
  const out = document.getElementById('simLineNote');
  if (!out) return null;
  const sym = simFormSym(), p = sym ? simParseSym(sym) : null, entry = Number(document.getElementById('simEntry').value);
  if (!p || p.kind !== 'option') { out.hidden = true; out.textContent = ''; return null; }
  out.hidden = false;
  if (p.right !== 'C' || simForm.side !== 'buy') { out.textContent = 'The options rules cover bought calls only: no line or clock is kept for this trade.'; return null; }
  const line = simLineFor(entry, simForm.under === p.under ? simForm.underPx : NaN, simNyDay(new Date()));
  if (!line) { out.textContent = 'The line and the clock are set once the entry price is in.'; return null; }
  out.textContent = 'Line: sell at option ' + simPx(line.o) + (line.s == null ? ' (no price for ' + p.under + ', so no stock line)' : ' or ' + p.under + ' ' + simPx(line.s)) + ', whichever comes first. Last day to hold: ' + lyDay(line.last)
    + '. Target: sell ' + simPartWords(line.part) + ' at option ' + simPx(line.to) + (line.ts == null ? '' : ' or ' + p.under + ' ' + simPx(line.ts)) + '.'
    + (line.f > 0 ? ' Once a part is sold, the rest is sold if the option falls back to ' + simPx(line.f) + '.' : '');
  return line;
}
function simFormSym() {
  if (simForm.kind === 'stock') { const p = simParseSym(document.getElementById('simSym').value); return p && p.kind === 'stock' ? p.sym : null; }
  return simOcc(document.getElementById('simUnder').value, document.getElementById('simExp').value, document.getElementById('simRight').value, document.getElementById('simStrike').value);
}
function simFormPaint() {
  document.querySelectorAll('#simTradeForm [data-kind]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.kind === simForm.kind)));
  document.querySelectorAll('#simTradeForm [data-side]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.side === simForm.side)));
  document.getElementById('simSymRow').hidden = simForm.kind !== 'stock';
  document.getElementById('simOptRow').hidden = simForm.kind !== 'option';
  document.getElementById('simQtyLab').textContent = simForm.kind === 'option' ? 'Contracts (100 shares each)' : 'Shares';
  const sym = simFormSym(), snapEl = document.getElementById('simSnapNote');
  const p = sym ? simParseSym(sym) : null, snap = sym ? simSnapshot(sym) : null;
  snapEl.textContent = !p ? 'The Strategies Chart readings for the stock are recorded with the trade.'
    : snap ? 'Recorded with the trade: ' + p.under + ' on the Strategies Chart (close of ' + lyDay(snap.asOf) + ') — ' + snap.verdict + ', BUY ' + snap.buy + ' / SELL ' + snap.sell + ', every letter and signal.'
      : p.under + ' is not on the Strategies Chart today, so no readings will be recorded.';
}
/* The size follows the entry price (owner 2026-11-16: about $100,000 of stock, about $10,000 of options, in whole
   shares or contracts — simSizeQty) until the owner types a quantity of their own; the line under the price says
   what the trade is worth either way. */
function simFormSize() {
  const qtyEl = document.getElementById('simQty'), out = document.getElementById('simSize');
  const entry = Number(document.getElementById('simEntry').value), mult = simForm.kind === 'option' ? 100 : 1;
  if (!qtyEl.dataset.typed) { const q = simSizeQty(entry, mult); qtyEl.value = q == null ? '' : String(q); }
  const qty = Number(qtyEl.value);
  if (!(entry > 0 && Number.isInteger(qty) && qty > 0)) {
    out.textContent = 'Sized to about ' + fmtUsd0(mult > 1 ? SIM_BUDGET.option : SIM_BUDGET.stock) + ' once the entry price is in.';
    simFormLine();
    return;
  }
  out.textContent = 'Worth ' + fmtUsd0(qty * entry * mult) + ' (' + qty + (mult > 1 ? ' contract' : ' share') + (qty === 1 ? '' : 's')
    + ' × ' + simPx(entry) + (mult > 1 ? ' × 100' : '') + ')' + (qtyEl.dataset.typed ? ', your size.'
      : qty === SIM_QTY_MAX && qty * entry * mult < (mult > 1 ? SIM_BUDGET.option : SIM_BUDGET.stock) ? ', the most a simulated trade can hold.'
      : ', sized to about ' + fmtUsd0(mult > 1 ? SIM_BUDGET.option : SIM_BUDGET.stock) + '.');
  simFormLine();
}
async function simFormLookup() {
  const sym = simFormSym(), out = document.getElementById('simQuote'), entry = document.getElementById('simEntry');
  simFormPaint();
  if (!sym) { out.textContent = ''; return; }
  const seq = ++simForm.seq;
  out.textContent = 'Looking up ' + sym + '…';
  /* an option's line is drawn on its stock too (ruling P): the stock's price is read with the contract's */
  const p0 = simParseSym(sym);
  const [q, uq] = await Promise.all([simQuote(sym, false), p0 && p0.kind === 'option' ? simQuote(p0.under, false) : null]);
  if (seq !== simForm.seq) return;
  simForm.under = p0 && p0.kind === 'option' ? p0.under : ''; simForm.underPx = uq && Number.isFinite(uq.price) ? uq.price : NaN;
  simFormLine();
  if (!Number.isFinite(q.price)) {
    const p = simParseSym(sym);
    out.textContent = 'No price for ' + sym + (p && p.kind === 'option' && DESK.mode !== 'demo' ? ' — check the contract: expiry, strike and call or put.' : '.') + ' Type the entry price yourself.';
    return;
  }
  out.textContent = 'Last ' + simPx(q.price) + (Number.isFinite(q.bid) && Number.isFinite(q.ask) ? ' · bid ' + simPx(q.bid) + ' · ask ' + simPx(q.ask) : '') + (DESK.mode === 'demo' ? ' (demo)' : ' (~15 min delayed)');
  if (!entry.dataset.typed) { entry.value = String(q.price); simFormSize(); }
}
function openSimTrade(sym, opener, note) {
  const back = document.getElementById('simTradeBackdrop');
  if (!back || !simOn()) return;
  simForm.under = ''; simForm.underPx = NaN;
  const p = sym ? simParseSym(sym) : null;
  simForm.kind = p && p.kind === 'option' ? 'option' : 'stock'; simForm.side = 'buy';
  document.getElementById('simTradeForm').reset();
  document.getElementById('simEntry').dataset.typed = '';
  const qtyEl = document.getElementById('simQty'); qtyEl.value = ''; qtyEl.dataset.typed = '';
  if (p && p.kind === 'stock') document.getElementById('simSym').value = p.sym;
  if (p && p.kind === 'option') {
    document.getElementById('simUnder').value = p.under; document.getElementById('simExp').value = p.exp;
    document.getElementById('simStrike').value = String(p.strike); document.getElementById('simRight').value = p.right;
  }
  document.getElementById('simQuote').textContent = '';
  if (note) document.getElementById('simNote').value = note;
  const err = document.getElementById('simTradeErr'); err.hidden = true; err.textContent = '';
  simFormPaint();
  simFormSize();
  openModal(back, { restoreFocusTo: opener, initialFocus: p ? document.getElementById('simQty') : document.getElementById('simSym') });
  if (p) simFormLookup();
}
async function submitSimTrade(ev) {
  ev.preventDefault();
  const err = document.getElementById('simTradeErr'), btn = document.getElementById('simTradeSubmit');
  const say = (m, f) => { err.textContent = m; err.hidden = false; if (f) document.getElementById(f).focus(); };
  const sym = simFormSym();
  if (!sym) return say(simForm.kind === 'stock' ? 'Type a ticker.' : 'Fill in the underlying, expiry, strike and call or put.', simForm.kind === 'stock' ? 'simSym' : 'simUnder');
  const p = simParseSym(sym);
  if (p.kind === 'option' && p.exp < simNyDay(new Date())) return say('That contract has already expired.', 'simExp');
  const qty = Number(document.getElementById('simQty').value);
  if (!(Number.isInteger(qty) && qty > 0 && qty <= SIM_QTY_MAX)) return say('The quantity is a whole number from 1 to 1,000,000.', 'simQty');
  const entry = Number(document.getElementById('simEntry').value);
  if (!(entry > 0)) return say('Enter the entry price.', 'simEntry');
  const note = document.getElementById('simNote').value.trim().slice(0, 200);
  btn.disabled = true;
  /* a bought call is opened with its line and its clock (owner ruling P), kept in the snapshot beside the readings; the
     stock's price is the one the form read with the contract (none read: the option's line and the clock alone) */
  const line = p.kind === 'option' && p.right === 'C' && simForm.side === 'buy' ? simLineFor(entry, simForm.under === p.under ? simForm.underPx : NaN, simNyDay(new Date())) : null;
  const readings = simSnapshot(sym), snap = line ? Object.assign({}, readings || {}, { line }) : readings;
  const out = await simSave({ sym, side: simForm.side, qty, mult: p.mult, entry, note, openedAt: new Date().toISOString(), snap, closedAt: null, exit: null, exitSnap: null });
  btn.disabled = false;
  if (!out.ok) return say(out.error || 'The trade was not saved.');
  closeModal(document.getElementById('simTradeBackdrop'));
  simTab = 'open';
  await simRefreshQuotes(false);
  renderSim();
}

function wireSim() {
  if (simWired) return;
  simWired = true;
  const add = document.getElementById('simAddBtn');
  if (add) add.addEventListener('click', () => openSimTrade(null, add));
  const tabs = document.getElementById('simTabs');
  if (tabs) tabs.addEventListener('click', ev => { const b = ev.target.closest('[data-tab]'); if (b) { simTab = b.dataset.tab; renderSim(); } });
  const per = document.getElementById('simPeriod');
  if (per) per.addEventListener('click', ev => {
    const b = ev.target.closest('[data-period]');
    if (!b || b.dataset.period === simPeriod) return;
    simPeriod = b.dataset.period;
    try { localStorage.setItem(SIM_PERIOD_KEY, simPeriod); } catch (_) { /* kept for this page only */ }
    renderSim();
  });
  const list = document.getElementById('simList');
  if (list) list.addEventListener('click', ev => { const r = ev.target.closest('.sim-row'); if (r) openSimDetail(r.dataset.id, r); });
  /* the hover card (owner 2026-12-08): the readings when the trade opened against today's, the price and %K since */
  lyHoverOn(document.getElementById('simPanel'), node => {
    const r = node.closest && node.closest('.sim-row');
    const t = r && simTrades.find(x => String(x.id) === String(r.dataset.id));
    if (!t) return false;
    lyTipSim(t);
    return true;
  }, '.sim-row');
  const form = document.getElementById('simTradeForm');
  if (form) {
    form.addEventListener('submit', submitSimTrade);
    form.addEventListener('click', ev => {
      const k = ev.target.closest('[data-kind]'), s = ev.target.closest('[data-side]');
      /* only a real switch resets the owner's typed quantity: pressing the kind already chosen changes nothing (Codex P2, PR #379) */
      if (k && k.dataset.kind !== simForm.kind) { simForm.kind = k.dataset.kind; document.getElementById('simQty').dataset.typed = ''; simFormPaint(); simFormSize(); simFormLookup(); }
      if (s) { simForm.side = s.dataset.side; simFormPaint(); simFormLine(); }
    });
    for (const id of ['simSym', 'simUnder', 'simExp', 'simStrike', 'simRight']) {
      const f = document.getElementById(id);
      if (f) f.addEventListener('change', simFormLookup);
    }
    document.getElementById('simEntry').addEventListener('input', ev => { ev.target.dataset.typed = ev.target.value ? '1' : ''; simFormSize(); });
    /* any edit of the quantity makes it the owner's own (emptying it too: refilling it under the caret would turn a
       typed 5 into 8115); switching stock/option or reopening the form sizes it again */
    document.getElementById('simQty').addEventListener('input', ev => { ev.target.dataset.typed = '1'; simFormSize(); });
  }
  const close = () => closeModal(document.getElementById('simTradeBackdrop'));
  document.getElementById('simTradeClose').addEventListener('click', close);
  document.getElementById('simTradeCancel').addEventListener('click', close);
  document.getElementById('simDetailClose').addEventListener('click', () => closeModal(document.getElementById('simDetailBackdrop')));
  const fromChart = document.getElementById('layersSimBtn');
  if (fromChart) fromChart.addEventListener('click', () => {
    const sym = fromChart.dataset.sym;
    closeModal(document.getElementById('layersDetailBackdrop'));
    openSimTrade(sym, document.getElementById('simAddBtn'));
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { clearTimeout(simTimer); return; }
    if (simOn() && DESK.mode !== 'demo') simRefreshQuotes(false).then(() => { renderSim(); simSchedule(); });
  });
}
/* Every road that changes what the panel may show (boot, the Strategies Chart's first scoring, unlock, Lock) comes here. */
async function simRepaint() {
  wireSim();
  if (!simOn()) {
    clearTimeout(simTimer);
    if (DESK.mode !== 'demo') { simTrades = []; simLoaded = false; simQuotes.clear(); simErr = ''; }
    renderSim();
    return;
  }
  simModeCheck();
  renderSim();
  await simLoad();
  await simRefreshQuotes(false);
  renderSim();
  simSchedule();
}

/* ── The desk lock (owner 2026-11-15: "the pin we're using to access my accounts will be used to lock the entire
   dashboard"; "a small button, on or off, red or green"; "time out after an hour") ───────────────────────────────
   A LIVE page draws nothing but the masthead and the lock screen until the desk PIN is checked by desk_login (the one
   door desk_026's lockout guards: ten misses an hour lock every PIN door for an hour). It then runs the whole desk and
   locks itself DESK_UNLOCK_MS after the moment of unlocking (sessionStorage 'desk_pin_at'), however busy the tab is.
   Locking forgets the PIN and RELOADS, so nothing the unlocked desk fetched stays in memory or on screen. Demo is made-up
   data and is never locked. The server still checks the PIN on every private call; this lock is the page's half. */
const DESK_UNLOCK_MS = 60 * 60_000;
let deskLockTimer = 0, deskUnlockBusy = false;
function deskUnlockedAt() { try { return Number(sessionStorage.getItem('desk_pin_at')) || 0; } catch { return 0; } }
function deskUnlockLeft(now = Date.now()) { const at = deskUnlockedAt(); return at ? at + DESK_UNLOCK_MS - now : 0; }
function deskLockNow() {
  clearTimeout(deskLockTimer);
  deskPinForget();
  DESK.authed = false;
  if (resolveMode() !== 'demo') { location.reload(); return; }
  /* a ?demo=1 page a test forced live has no lock screen to reload into: it locks in place, as Lock did before */
  renderPrivate(); renderMasthead(); renderWatchlist();
}
function deskLockArm() {
  clearTimeout(deskLockTimer);
  if (!DESK.authed || DESK.mode === 'demo') return;
  const left = deskUnlockLeft();
  if (left <= 0) { deskLockNow(); return; }
  deskLockTimer = setTimeout(deskLockArm, Math.min(left, 60_000));   /* re-checked each minute: a throttled timer runs late */
  renderDeskLockBtn();
}
function renderDeskLockBtn() {
  const b = document.getElementById('deskLockBtn');
  if (!b) return;
  b.hidden = DESK.mode === 'demo';
  const open = !!DESK.authed;
  b.classList.toggle('is-open', open);
  b.textContent = open ? 'Unlocked' : 'Locked';
  const until = open ? fmtClock(new Date(deskUnlockedAt() + DESK_UNLOCK_MS).toISOString()) : '';
  b.title = open ? 'Unlocked in this tab — it locks itself at ' + until + '. Press to lock now.' : 'Locked — enter the desk PIN or passphrase below.';
  b.setAttribute('aria-label', open ? 'Desk unlocked until ' + until + '. Lock it now' : 'Desk locked. Go to the PIN field');
}
function deskShowLockScreen(msg) {
  const main = document.getElementById('main'), screen = document.getElementById('deskLockScreen'), note = document.getElementById('deskLockMsg');
  if (main) main.hidden = true;
  if (screen) screen.hidden = false;
  if (note) note.textContent = msg || '';
  renderDeskLockBtn();
  const f = document.getElementById('deskUnlockInput');
  if (f) f.focus({ preventScroll: true });
}
async function submitDeskUnlock() {
  if (deskUnlockBusy) return;
  const input = document.getElementById('deskUnlockInput'), btn = document.getElementById('deskUnlockSubmit'), note = document.getElementById('deskLockMsg');
  const pin = input ? input.value : '';
  const say = t => { if (note) note.textContent = t; };
  if (!pin) { say('Enter the desk PIN or passphrase.'); if (input) input.focus(); return; }
  deskUnlockBusy = true;
  if (btn) { btn.disabled = true; btn.textContent = 'Checking…'; }
  say('');
  const res = await deskLogin(pin).catch(() => null);
  deskUnlockBusy = false;
  if (btn) { btn.disabled = false; btn.textContent = 'Unlock'; }
  if (!res) { say('Could not reach the data service — try again in a moment.'); return; }
  if (!res.ok) { say(res.error || 'PIN not recognized — try again.'); input.select(); return; }
  if (!deskPinKeep(pin)) { say('This browser will not keep the PIN for the tab (storage is blocked), so the desk cannot stay unlocked.'); return; }
  input.value = '';
  location.reload();   /* boot checks it again and starts the whole desk, from a clean page */
}
let deskLockWired = false;
function wireDeskLock() {
  if (deskLockWired) return;
  deskLockWired = true;
  const b = document.getElementById('deskLockBtn');
  /* locked, the button takes you to the PIN field on the lock screen; unlocked, it locks */
  if (b) b.addEventListener('click', () => { if (DESK.authed) deskLockNow(); else { const f = document.getElementById('deskUnlockInput'); if (f) f.focus(); } });
  const form = document.getElementById('deskUnlockForm');
  if (form) form.addEventListener('submit', ev => { ev.preventDefault(); submitDeskUnlock(); });
  /* a hidden tab's timers run late or not at all: coming back past the hour locks at once */
  document.addEventListener('visibilitychange', () => { if (!document.hidden && DESK.authed && DESK.mode !== 'demo') deskLockArm(); });
}

/* ── The panel strip (dashboard review U3, owner 2026-12-09 "Yes to all") ───────────────────────────────────────────
   A slim strip that stays at the top of the page while it scrolls: one link per panel, in page order, each with a dot
   mirroring that panel's own lamp. A click (or Enter) brings the panel up under the strip and puts focus on its title.
   A panel that is hidden (the Strategies Chart, Simulated trades and Trading signals before their feeds answer) has
   no link. STALE and NO DATA say their word in the strip, so a stale panel shows from anywhere on the page; every
   other state is the dot alone, with the word, what it means and when the next refresh is due in the link's tooltip —
   one wording for all eleven lamps (STRIP_MEANS). The strip only READS the lamps: a MutationObserver on each lamp and
   on each panel's `hidden` repaints it, so no render path has to remember it. Its dots are NOT `.lamp` elements (S5
   counts every lamp on the page). The page's scroll-padding-top follows the strip's height (--strip-h), so anything
   scrolled into view — a jump, a focused control, the test runner's clicks — lands below it, not under it. */
const STRIP_PANELS = [
  /* key, label, lamp selector (several: the worst one counts), title id */
  ['markets', 'Markets', '#mktLamp', 'mktTitle'],
  ['news', 'News', '#newsLamp', 'newsTitle'],
  ['ask', 'Ask', '#askLamp', 'askTitle'],
  ['econ', 'Economy', '#econLamp', 'econTitle'],
  ['layers', 'Strategies', '#layersLamp', 'layersTitle'],
  ['sim', 'Sim trades', '#simLamp', 'simTitle'],
  ['signals', 'Signals', '#sigLamp', 'sigTitle'],
  ['charts', 'Charts', '#chartsLamp', 'chartsTitle'],
  ['watchlists', 'Watchlists', '#wlLamp', 'wlTitle'],
  ['heatmap', 'Heatmap', '#heatLamp', 'heatTitle'],
  ['accounts', 'Accounts', '#accountGrid .lamp', 'accountsTitle'],
];
const STRIP_MEANS = {
  'LIVE': 'updating while the market is open',
  'DELAYED': 'updating while the market is open, about 15 minutes behind',
  'EOD': 'the market is shut; these are the last session’s closing numbers',
  'STALE': 'the last refresh failed or is overdue, so what is shown is older than it should be',
  'NO DATA': 'nothing usable has arrived yet',
  'UNAVAILABLE': 'the data could not be read; nothing is shown in its place',
  'LOCKED': 'private; unlock the desk to see it',
  'DEMO': 'made-up data for the demo',
  'LOADING': 'the first read has not landed yet',
};
const STRIP_MEANS_ASK = { 'LIVE': 'the assistant is ready to answer' };
const STRIP_LOUD = new Set(['STALE', 'NO DATA', 'UNAVAILABLE']);
function stripLampOf(sel) {
  const all = [...document.querySelectorAll(sel)];
  return all.find(l => l.classList.contains('lamp--stale')) || all[0] || null;
}
function stripState(lamp) {
  if (!lamp) return 'none';
  for (const k of ['live', 'eod', 'demo', 'locked', 'stale']) if (lamp.classList.contains('lamp--' + k)) return k;
  return 'wait';
}
/* When the panel's next refresh is due: the timers that feed it, or a sentence where no timer does. */
function stripDue(key) {
  if (DESK.mode === 'demo') return '';
  const now = Date.now(), at = t => (Number.isFinite(t) && t > now ? 'Next refresh about ' + fmtClock(new Date(t).toISOString()) + '.' : '');
  switch (key) {
    case 'markets': return at(Math.min(...[marketPollDueAt, feedPollDueAt].filter(t => t > now)));
    case 'news': case 'charts': case 'watchlists': return at(feedPollDueAt);
    case 'heatmap': return hmOpen ? at(feedPollDueAt) : 'Read when you open it.';
    case 'econ': return at(econState.dueAt);
    case 'layers': case 'signals': return at(lyPollDueAt);
    case 'sim': return at(simDueAt);
    case 'ask': return 'Answers when asked.';
    case 'accounts': return 'Read when the desk is unlocked; the broker statement syncs twice a day.';
    default: return '';
  }
}
let stripWired = false;
function stripUpdate() {
  const nav = document.getElementById('panelStrip');
  if (!nav) return;
  for (const [key, label, sel, titleId] of STRIP_PANELS) {
    const a = nav.querySelector('[data-strip="' + key + '"]');
    const title = document.getElementById(titleId);
    if (!a || !title) continue;
    const hidden = !!title.closest('section[hidden], aside[hidden]');
    a.hidden = hidden;
    if (hidden) continue;
    const lamp = stripLampOf(sel), state = stripState(lamp);
    const word = lamp ? lamp.textContent.trim().replace(/\s+/g, ' ') : '';
    const W = word.toUpperCase() === 'DEMO DATA' ? 'DEMO' : word.toUpperCase();
    const mean = (key === 'ask' && STRIP_MEANS_ASK[W]) || STRIP_MEANS[W] || '';
    const due = stripDue(key);
    a.dataset.state = state;
    a.querySelector('.strip-dot').className = 'strip-dot strip-dot--' + state;
    const loud = STRIP_LOUD.has(W);
    const wEl = a.querySelector('.strip-word');
    wEl.textContent = loud ? word : '';
    wEl.hidden = !loud;
    const tip = label + (word ? ': ' + word + (mean ? ' — ' + mean : '') + '.' : '.') + (due ? ' ' + due : '') + ' Click to go to it.';
    if (a.title !== tip) a.title = tip;
    const name = label + (word ? ', ' + word : '');
    if (a.getAttribute('aria-label') !== name) a.setAttribute('aria-label', name);
  }
}
function stripJump(ev) {
  const a = ev.target.closest('a[data-strip]');
  if (!a) return;
  ev.preventDefault();
  const title = document.getElementById(a.getAttribute('href').slice(1));
  if (!title) return;
  const target = title.closest('section, aside') || title;
  const smooth = !matchMedia('(prefers-reduced-motion: reduce)').matches;
  target.scrollIntoView({ block: 'start', behavior: smooth ? 'smooth' : 'auto' });
  if (!title.hasAttribute('tabindex')) title.setAttribute('tabindex', '-1');
  title.focus({ preventScroll: true });
}
function wirePanelStrip() {
  const nav = document.getElementById('panelStrip');
  if (!nav || stripWired) return;
  stripWired = true;
  for (const [key, label, , titleId] of STRIP_PANELS) {
    const a = el('a', 'strip-link');
    a.href = '#' + titleId;
    a.dataset.strip = key;
    const dot = el('span', 'strip-dot strip-dot--none');
    dot.setAttribute('aria-hidden', 'true');
    const w = el('span', 'strip-word');
    w.hidden = true;
    w.setAttribute('aria-hidden', 'true');
    a.append(dot, el('span', 'strip-name', label), w);
    nav.appendChild(a);
  }
  nav.addEventListener('click', stripJump);
  /* the tooltip's "next refresh" is read when it is about to be seen */
  nav.addEventListener('pointerover', stripUpdate);
  nav.addEventListener('focusin', stripUpdate);
  const mo = new MutationObserver(stripUpdate);
  for (const [, , sel, titleId] of STRIP_PANELS) {
    const lamp = sel.startsWith('#') && !sel.includes(' ') ? document.querySelector(sel) : null;
    if (lamp) mo.observe(lamp, { attributes: true, attributeFilter: ['class'], childList: true, characterData: true, subtree: true });
    const title = document.getElementById(titleId);
    const sec = title && title.closest('section, aside');
    if (sec) mo.observe(sec, { attributes: true, attributeFilter: ['hidden'] });
  }
  const grid = document.getElementById('accountGrid');
  if (grid) mo.observe(grid, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['class'] });
  /* the page's scroll-padding follows the strip (0 while the lock screen hides <main>) */
  const pad = () => document.documentElement.style.setProperty('--strip-h', nav.offsetHeight + 'px');
  if (window.ResizeObserver) new ResizeObserver(pad).observe(nav);
  pad();
  stripUpdate();
}

async function boot() {
  /* The PIN lives in THIS TAB only (owner 2026-11-11). A device copy an earlier version wrote to
     localStorage is wiped FIRST, unread, in demo and live alike, so it never unlocks anything again. */
  deskPinDeviceWipe();
  DESK.mode = resolveMode();
  if (DESK.mode === 'demo') {
    DESK.data = buildDemoData();
    renderMasthead();
    mktState.series = DESK.data.markets ? DESK.data.markets.series : null;
    renderMarkets(DESK.data.market, { cls: 'lamp--demo', text: 'Demo' });
    renderNews(DESK.data.news, { cls: 'lamp--demo', text: 'Demo' });
    renderPrivate();
    wireHeatToggle();
    loadHeatmap();
    startLayers();
    loadCharts();
    loadWatchlist();
    startEcon();
    loadWidgets();
    return;
  }
  /* live: NOTHING runs until the desk PIN is checked (owner 2026-11-15: "the entire app dashboard, no matter what
     the access gets blocked"). A stored PIN past its hour is forgotten unasked; a definite refusal forgets it; a lock
     (desk_026) or a failed call keeps it and says why, and the lock button asks again. */
  wireDeskLock();
  let pin = null;
  try { pin = sessionStorage.getItem('desk_pin'); } catch { /* storage blocked — locked below */ }
  if (pin && deskUnlockLeft() <= 0) { deskPinForget(); pin = null; }
  if (!pin) { deskShowLockScreen(''); return; }
  const login = await deskLogin(pin).catch(() => null);
  if (!login) { deskShowLockScreen('Could not reach the data service to check the PIN — press Locked to try again.'); return; }
  if (login.locked) { deskShowLockScreen(login.error); return; }
  if (!login.ok) { deskPinForget(); deskShowLockScreen('The PIN this tab held is no longer right — enter it again.'); return; }
  DESK.authed = true;
  deskLockArm();
  DESK.data = buildDemoData(); /* placeholder series shapes until the accounts land */
  /* Owner ruling 2026-07-22: live is REAL DATA OR NOTHING. Blank the demo
     market tiles + headlines so a failed first fetch renders an empty strip/
     Markets/news (Stale lamp) instead of fabricated prices labeled Stale —
     and so the demo tiles can never leak into the ask context either. */
  DESK.data.market = [];
  DESK.data.news = [];
  /* ACCOUNTS too (Codex review, PR #201). The rule above always covered these —
     buildAskContext() sends the held TICKERS (it stopped sending nav, cash and
     position sizes on 2026-08-12) — but only market and
     news were actually blanked, so buildDemoData()'s fabricated holdings sat in
     memory through a live boot. Harmless only while a dashboard failure also
     revoked auth and locked the assistant; the moment that stopped being true,
     a failed first fetch could have handed invented positions to an assistant
     told they are the owner's real portfolio. Blank at the source so the class
     of bug cannot come back through some other path. */
  DESK.data.accounts = [];
  /* The panels that read neither the Markets nor the News feed start FIRST, beside those two fetches (dashboard review
     E6, owner 2026-12-09): boot used to await both before starting any of them, so the News topic helper's wait (up to
     NEWS_AI_WAIT_MS) and a slow market reply held back the charts, the Strategies Chart, the watchlists and the
     economy. renderMasthead (the desk lamp and Refresh now) still waits for the market stamp it is drawn from. */
  wireHeatToggle();
  loadHeatmap();
  startLayers();
  loadCharts();
  loadWatchlist();
  startEcon();
  loadWidgets();
  await Promise.all([refreshMarket(), refreshNews()]);
  renderMasthead();
  startFeedPolling();
  await loadPrivate(pin);
  renderMasthead();
  renderWatchlist();
}

wireCharts();
wireMapFilter();
wireNewsTopic();
wireWatchlistEditor();
wireWatchlistQuickEdits();
wireWatchlistDetail();
wireEconBig();
wireSysPromptModal();
wirePinChange();
wirePanelStrip();
boot();
