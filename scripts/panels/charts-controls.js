'use strict';
/* scripts/panels/charts-controls.js — Stochastic charts: readings for the assistant, the settings pop-over, wiring, load.
   One of the page's scripts: index.html loads them in order and they share one scope. */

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
    /* Long's SIGNAL strip is the weekly one — it is what colours the candles —
       so report that as the pane's stochastic and label it. Short and Daily
       report their own native strip. */
    const signal = opts.stW || st;
    out.push({
      pane: opts.tier,
      sym: opts.sym,
      caption: title,
      lastClose: bars && bars.c ? last(bars.c) : null,
      stochK: signal ? last(signal.k) : null,
      stochD: signal ? last(signal.d) : null,
      /* the pane's OWN caption, not a guess from the tier: Daily falls back to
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
  cols.appendChild(wbSettingsColumn(wbSetPane));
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

/* One pane's settings column: its title, then what wbSettingsTicker and wbSettingsStyle add, then the checkbox
   groups that pane has. */
function wbSettingsColumn(key) {
  const title = { long: 'LONG STOCHASTIC', short: 'SHORT STOCHASTIC', daily: 'DAILY STOCHASTIC' }[key];
  const cfg = wbState.cfg[key];
  const col = el('div', 'wb-set-col');
  col.appendChild(el('h3', 'wb-set-title', title));
  wbSettingsTicker({ cfg, col, title });
  wbSettingsStyle({ cfg, col, key });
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
  /* Daily (day trading) keeps a slim panel by owner ruling: Bollinger Bands
     / Volume / Stochastic only — no MAs or S/R. Short and Long carry the full set.
     The weekly-stoch overlay now lives on Long ALONE (owner ruling
     2026-07-17); Short/Daily render their native stoch only, so no overlay
     toggle is offered there. */
  const full = key !== 'daily';
  const ind = [
    ['Bollinger Bands', () => cfg.bb, v => { cfg.bb = v; }],
    ['Volume', () => cfg.vol, v => { cfg.vol = v; }],
    ['Stochastic', () => cfg.stoch, v => { cfg.stoch = v; }],
    ...(key === 'long' ? [['Stochastic (weekly)', () => cfg.stochW, v => { cfg.stochW = v; }]] : []),
  ];
  group('Indicators', ind);
  /* Long alone colours by the crossover, so it alone gets this option.
     Off by default: it recolours 21% of bars (measured over ~2y across the
     25 charted symbols), and silently changing what every candle means on a
     pane the owner reads for entries is not a default to assume.
     The label names WHERE the ignored crosses are, not how big they are —
     a cross inside the band always acts, however slight. */
  if (key === 'long') {
    group('Candle colour', [
      ['Steady (ignore crosses in the extremes)', () => cfg.stochSteady, v => { cfg.stochSteady = v; }],
    ]);
  }
  /* Daily alone trades on intraday bars, so it alone can show the extended
     session (owner request 2026-07-29). */
  if (key === 'daily') group('Session', [['Extended hours (4am–8pm ET)', () => cfg.ext, v => {
    /* Rescale the window and pan offset across the flip so the pane keeps the
       same CALENDAR span — 64 bars/day extended vs 26 regular. Without this,
       switching on would shrink the view to well under a single day. */
    const before = cfg.ext ? WB_DAILY_PANE_BARS_EXT : WB_DAILY_PANE_BARS_REG;
    const after = v ? WB_DAILY_PANE_BARS_EXT : WB_DAILY_PANE_BARS_REG;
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
  return col;
}

function wbSettingsTicker({ cfg, col, title }) {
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
    if (cfg.sym) wbPosLoaded.delete(cfg.sym);   /* a pinned ticker is saved in wb_cfg_v4: a remembered, public choice, so Lock no longer owes it a purge */
    renderCharts(wbState.data, wbState.lamp);
  });
  col.appendChild(tsel);
}

function wbSettingsStyle({ cfg, col, key }) {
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
}

/* wireCharts wires the Charts header once, at boot: the two span rows (wbWireZoom), the layout row
   (wbWireLayout), the symbol box with its suggestions (wbWireSymbolBox), the three settings gears
   (wbWireGears) and the three scroll locks (wbWireLocks). */
function wireCharts() {
  wbWireZoom();
  wbWireLayout();
  wbWireSymbolBox();
  wbWireGears();
  wbWireLocks();
}

function wbWireZoom() {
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
  /* Daily has no window presets: its intraday feed only carries ~5 trading
     days of 5-min bars, so discrete day-presets all collapsed to one window.
     Range control is the bottom navigator instead — drag it to zoom anywhere
     within the session (owner ruling 2026-07-14). */
}

function wbWireLayout() {
  const layoutSeg = document.getElementById('chartLayout');
  /* label -> cfg key. The bare word is enough on the button, inside the Stochastic charts panel;
     its accessible name says the whole thing. */
  for (const [label, mode] of [['Split', 'split'], ['Long', 'long'], ['Short', 'short'], ['Daily', 'daily']]) {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = label;
    if (mode !== 'split') b.setAttribute('aria-label', label + ' stochastic');
    b.setAttribute('aria-pressed', String(mode === 'split'));
    b.addEventListener('click', () => {
      if (!wbState) return;
      wbState.layout = mode;
      for (const btn of layoutSeg.children) btn.setAttribute('aria-pressed', String(btn === b));
      renderCharts(wbState.data, wbState.lamp);
    });
    layoutSeg.appendChild(b);
  }
}

function wbWireSymbolBox() {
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
  symInput.addEventListener('input', wbPaintPending);   /* another ticker typed while one loads: Load is free again */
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
}

function wbWireGears() {
  /* one header bar per chart — its gear opens that pane's own popover,
     anchored above the pane like the reference platform */
  const gears = ['short', 'long', 'daily'].map(k => [k, document.getElementById('wbGear-' + k), document.getElementById('wbSettings-' + k)]);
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
}

function wbWireLocks() {
  /* scroll-zoom lock toggle — one small button per pane, next to its gear */
  for (const k of ['short', 'long', 'daily']) {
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
      wbDailyAt.set(sym, Date.now());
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
