'use strict';
/* scripts/shell/boot.js — private data load, start-up, wiring.
   One of the page's scripts: index.html loads them in order and they share one scope. */

/* ── render orchestration ──────────────────────────────────────────────── */
function renderPrivate(late) {   /* `late`: nobody pressed for this redraw just now */
  if (DESK.mode === 'demo' || DESK.authed) {
    accountsPaint();
    if (!late || !askInUse()) renderAsk();
    wbRepaintRail();   /* the charts rail's POSITIONS column reads the same accounts */
    if (DESK.mode !== 'demo') simRepaint();   /* demo starts it from the Strategies Chart's first scoring */
    if (DESK.mode === 'demo') closeSysPromptModal(); /* demo has no live assistant to configure */
  } else {
    renderLockedPanels(); /* renders the OPEN ask panel too — only the accounts are locked */
  }
}

function accountsPaint(same) {   /* `same`: these very accounts are on the screen, and only how old they are is told again */
  const lamp = DESK.mode === 'demo'
    ? { cls: 'lamp--demo', text: 'Demo' }
    : accountsLampFor(DESK.privateAsOf, DESK.privateSyncedAt, new Date());
  const acctStamp = document.getElementById('accountsStamp');
  if (acctStamp) acctStamp.classList.toggle('stamp--alert', !!lamp.alert);   /* the IBKR token is about to expire, or has */
  if (acctStamp) acctStamp.textContent = lamp.stamp || (DESK.mode === 'demo' ? fmtUpdated(null, lastLabel()).replace('Last updated', 'Accounts synced') : '');
  const lamps = document.querySelectorAll('#accountGrid .account .lamp');
  if (!same || !lamps.length) { renderAccounts(DESK.data.accounts, lamp); return; }
  for (const n of lamps) { n.className = 'lamp ml-auto ' + lamp.cls; n.textContent = lamp.text; }
}
function accountsKeep(payload) {
  const { accounts, labels, asOf, syncedAt } = mapDashboardPayload(payload);
  DESK.data = { ...DESK.data, accounts, labels };
  DESK.privateAsOf = asOf;
  DESK.privateSyncedAt = syncedAt;
}
/* The accounts, and all that is read from them: the charts' POSITIONS column, the real side of Trades and its limits, the
   News panel's held names (core/live.js). The broker's import runs twice a day, with nobody at the page. */
liveJoin({
  data: ['accounts'], area: '#accountGrid, #simPanel, #simDetailBackdrop', held: () => simWinHeld() || livePressIn('#wbSidebar'), now: () => DESK.data.accounts,
  read: () => deskGetDashboard(deskTabPin()),
  show: payload => {
    const had = JSON.stringify([DESK.data.accounts, DESK.privateSyncedAt]);
    accountsKeep(payload);
    const same = JSON.stringify([DESK.data.accounts, DESK.privateSyncedAt]) === had;
    accountsPaint(same);
    if (same) return;
    wbRepaintRail();
    renderSim();
    simRefreshQuotes(false).then(renderSim);
    newsHeldChanged();
  },
});
/* What the screens' check asks first (core/live.js): the lists, which any PIN of the desk may read. A refusal means this
   tab's PIN is no longer right: the desk locks at once, and no other door is asked with it (each would be a counted miss). */
liveFirst = async () => {
  const out = await deskGetWatchlists();
  if (out && out.ok) return out;
  if (out && out.ok === false && !out.locked_until && !out.error) deskPinRefused();
  return null;
};

async function loadPrivate(pin, late) {
  let why = '';
  const payload = await deskGetDashboard(pin).catch(e => { why = deskWhy(e, '', 'but no answer came with your accounts'); return null; });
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
    renderAccountsUnavailable(why);
    if (!late || !askInUse()) renderAsk();
    wbRepaintRail();   /* and the POSITIONS column says so rather than keeping the last list */
    simRepaint();      /* the simulated trades need nothing from the accounts: a failed accounts load must not hide them */
    return;
  }
  accountsKeep(payload);
  renderPrivate(late);
  newsHeldChanged();   /* the News panel looks up what the desk holds, and only now is that known */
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
    return;
  }
  /* live: NOTHING runs until the desk PIN is checked (owner 2026-11-15: "the entire app dashboard, no matter what
     the access gets blocked"). A stored PIN past its hour is forgotten unasked; a definite refusal forgets it; a lock
     (desk_026) or a failed call keeps it and says why, and the lock button asks again. */
  wireDeskLock();
  let pin = null;
  try { pin = sessionStorage.getItem('desk_pin'); } catch { /* storage blocked — locked below */ }
  if (pin && deskUnlockLeft() <= 0) { deskPinForget(); pin = null; }
  const why = deskLockWhy();
  if (!pin) { deskShowLockScreen(why); return; }
  const login = await deskLogin(pin).catch(deskFailed);
  if (!login.ok && !login.error) {
    deskShowLockScreen(deskWhy(login, 'Could not reach the data service', 'No answer came') + ' to check the PIN — press Locked to try again.');
    /* a late yes, with nothing pressed since: start after all */
    deskLate(login, document.getElementById('deskLockMsg'), '', (v, ok, stands) => { if (ok && stands && !deskUnlockBusy && deskTabPin() === pin) location.reload(); });
    return;
  }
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
  await Promise.all([refreshMarket(), refreshNews()]);
  renderMasthead();
  startFeedPolling();
  await loadPrivate(pin);
  renderMasthead();
  renderWatchlist();
  liveStart();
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
