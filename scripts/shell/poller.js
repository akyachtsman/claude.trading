'use strict';
/* scripts/shell/poller.js — feed retries, refreshers and lamps, the stamp ticker, the feed and market pollers, Refresh now.
   One of the page's scripts: index.html loads them in order and they share one scope. */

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
  /* the Gauges panel's news line runs TODAY's headlines: yesterday's leave it on this tick, wherever the line is in its pass */
  if (typeof ggNewsLanded === 'function') ggNewsLanded(true);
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
let refreshNowPending = false, refreshNowLate = [];
/* the line beside the button: something a refresh asked for has gone past its limit (masthead.js draws it; it goes when the answers come) */
const refreshNowOwed = () => !refreshNowPending && refreshNowLate.some(c => deskOwed.has(c));
async function refreshNowClicked() {
  if (refreshNowPending || DESK.mode === 'demo' || !DESK_DB.url) return;
  refreshNowPending = true;
  const from = Date.now();
  refreshNowLate = [];
  const line = document.getElementById('refreshNowErr');
  if (line) line.remove();
  deskBusy(document.getElementById('refreshNowBtn'), 'Refreshing…');
  clearTimeout(feedPollTimer); clearTimeout(marketPollTimer);
  try {
    await Promise.all([feedPollTick(true), refreshEcon(true), econLiveFetch(true), econCrudeFetch(true)]);
    /* 1D picked after the quote had landed but while desk-econ was still out starts its bars on its own: still part of this refresh */
    for (const p of [econBars.p, econBarsWk.p]) if (p) await p.catch(() => {});
  } finally {
    refreshNowPending = false;
    refreshNowLate = [...deskOwed].filter(c => c.at >= from && !/^rpc:|^desk-ask/.test(c.key));   /* not a question or a save that ran out meanwhile */
    renderMasthead();
    scheduleFeedPoll(); scheduleMarketPoll();
  }
}

/* An answer that comes after its limit still reaches the screen: the panel that asked reads again, and the server has it
   ready by then (scripts/data.js, deskWithin). The acts with something of their own to put right do it themselves. */
Object.assign(DESK_LATE, {
  '*': () => { const line = document.getElementById('refreshNowErr'); if (line && !refreshNowOwed()) line.remove(); },
  'desk-market': () => refreshMarket().then(renderMasthead),
  'desk-news': () => refreshNews(),
  'desk-heatmap': () => loadHeatmap(),
  'desk-heatmap:r2k': () => refreshR2kMap(),
  'desk-heatmap:etf': () => refreshEtfMap(),
  'desk-maps': () => refreshExtraMaps(),
  'desk-charts': () => loadCharts(),
  'desk-watchlist': () => loadWatchlist(),
  'desk-econ': () => refreshEcon(),
  'desk-layers': () => lyLivePoll(),
  'desk-options': () => lyOptPoll(),
  'quote-proxy': (out, { symbol }) => { if (wlDetail.sym === symbol) return loadWlDetail(); return MKT_INDEX.some(ix => ix.proxy === symbol) ? fetchMktSeries() : null; },
  'rpc:desk_set_watchlists_pin': () => loadWatchlist(true),
  'rpc:desk_sim_list': () => simRepaint(),
  'rpc:desk_get_dashboard': () => (DESK.authed && !(DESK.data.accounts || []).length ? loadPrivate(deskTabPin(), true) : null),
  'rpc:desk_get_ask_model': () => { const pin = askTierSessionPin(); return askTierPaint && pin ? askTierRead(pin) : null; },
  'rpc:desk_set_ask_model': () => DESK_LATE['rpc:desk_get_ask_model'](),
  /* the conversation could not be drawn: draw it, unless something has been typed or asked since */
  'rpc:desk_chat_history': () => { if (DESK.authed && !askInUse() && !document.querySelector('#askBody .ask-q')) renderAsk(); },
});
