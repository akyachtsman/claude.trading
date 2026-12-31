'use strict';
/* scripts/shell/masthead.js — the masthead.
   One of the page's scripts: index.html loads them in order and they share one scope. */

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
      const refreshBtn = el('button', 'legacy-btn legacy-btn-secondary', 'Refresh now');
      if (refreshNowPending) deskBusy(refreshBtn, 'Refreshing…');
      refreshBtn.type = 'button';
      refreshBtn.id = 'refreshNowBtn';
      refreshBtn.addEventListener('click', refreshNowClicked);
      wrap.appendChild(refreshBtn);
      if (refreshNowOwed()) {
        const p = el('span', 'lock-error', 'No answer came for some panels: those marked Stale keep their earlier figures.');
        p.id = 'refreshNowErr'; p.setAttribute('role', 'alert'); wrap.appendChild(p);
      }
    }
    if (DESK.authed) {
      const lock = el('button', 'legacy-btn legacy-btn-secondary', 'Lock');
      lock.type = 'button';
      /* renderWatchlist too: its ✎ and its draggable tiles are auth-gated, and
         leaving them live after a lock would let a drag change the order and
         then silently revert (Codex review, PR #190) */
      /* deskPinForget: the tab's copy (and any retired device copy) — otherwise Lock
         would lock until the next reload and then quietly unlock itself again */
      lock.addEventListener('click', () => deskLockNow('', lock));   /* the whole desk (owner 2026-11-15) */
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
