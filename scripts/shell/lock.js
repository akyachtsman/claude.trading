'use strict';
/* scripts/shell/lock.js — the desk lock, the locked panels, the passphrase change.
   One of the page's scripts: index.html loads them in order and they share one scope. */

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
let pinChangeSent = null;   /* the new passphrase of a change whose answer was lost; this tab's memory only */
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
  const free = deskBusy(save, 'Changing…', [oldF, newF, againF, close]);
  let res = await deskChangePin(cur, next);
  if (res.unknown || (!res.ok && !res.locked && pinChangeSent === next)) {   /* or refused, after a first press with the same words whose answer was lost: that one may have changed it */
    const refused = res.unknown ? '' : res.error;
    if (res.unknown) pinChangeSent = next;
    /* The answer was lost, not refused: the change may be in the database already. Ask the server ONCE with the new
       passphrase — a yes means it was saved; a definite no means the old one stands (that no is one counted miss, the
       price of not leaving the owner guessing which secret is now in force); anything else stays unknown. */
    const chk = await deskLogin(next).catch(() => null);
    res = chk && chk.ok ? { ok: true }
      : chk && !chk.locked ? { ...res, error: refused || deskWhy(res, 'The connection dropped, and the new passphrase is not in force: nothing changed. Try again in a moment.',
        'No answer came, and the new passphrase is not in force yet. Wait a minute before you try again: this window says so if it changes after all.') }
      : { ...res, error: deskWhy(res, refused ? 'The current PIN was refused,' : 'The connection dropped', 'No answer came') + ' and the desk could not be asked whether the passphrase changed. This tab keeps the old one; if the desk later refuses it, unlock with the new passphrase.' };
  }
  else if (!res.ok && !res.locked && pinChangeSent) {
    /* refused as it stands, after another new passphrase whose answer was lost: that one may be in force. Asked once, for the same price */
    const first = pinChangeSent, chk = await deskLogin(first).catch(() => null);
    if (chk) pinChangeSent = null;
    if (chk && chk.ok) {
      if (deskTabPin() === cur) { try { sessionStorage.setItem('desk_pin', first); } catch { /* storage blocked */ } }
      res = { ok: false, error: 'Your first change went through after all: the passphrase is now the first new one you typed, and this tab holds it. To change it again, enter that one as the current one.' };
    }
  }
  pinChangeBusy = false;
  free();
  if (res.ok) {
    pinChangeSent = null;
    try { sessionStorage.setItem('desk_pin', next); } catch { /* storage blocked: this tab asks again on reload */ }
    for (const f of [oldF, newF, againF]) { f.value = ''; f.disabled = true; }
    if (save) save.hidden = true;
    if (close) { close.textContent = 'Close'; close.focus(); }
    if (ok) ok.textContent = 'Passphrase changed. This tab stays unlocked with it; other tabs will ask for it.';
    return;
  }
  pinChangeErr(res.error || 'The passphrase was not changed.');
  /* changed after all: this tab must hold the new one, or its next poll is refused */
  deskLate(res, document.getElementById('pinChangeErr'), 'The answer came late: the passphrase is changed, and this tab stays unlocked with it.', (v, ok) => {
    if (ok && deskTabPin() === cur) { try { sessionStorage.setItem('desk_pin', next); } catch { /* storage blocked */ } }
  });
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
  const err = el('p', 'lock-error', ''); err.setAttribute('role', 'alert'); err.hidden = true;
  form.appendChild(input); form.appendChild(btn);
  body.appendChild(form); body.appendChild(err);
  lockPanel.appendChild(body);
  grid.appendChild(lockPanel);
  form.addEventListener('submit', async e => {
    e.preventDefault();
    err.hidden = true;
    const free = deskBusy(btn, 'Checking…');
    const pin = input.value;
    const res = await deskLogin(pin).catch(e => ({ ...deskFailed(e), error: deskWhy(e, 'Could not reach the data service', 'No answer came') + ' — try again in a moment.' }));
    const open = async () => {
      deskPinKeep(pin);   /* this tab only (owner 2026-11-11: never localStorage), with the unlock time (2026-11-15) */
      DESK.authed = true;
      await loadPrivate(pin);
      renderMasthead();
      /* the watchlist's ✎ is gated on DESK.authed, and the panel already
         rendered while locked — re-render so unlocking reveals it without a
         reload (Codex review, PR #188) */
      renderWatchlist();
    };
    if (res && res.ok) { await open(); return; }   /* the button stays busy: the accounts are still to be read, and loadPrivate replaces this form */
    free();
    deskErr(err, (res && res.error) || 'PIN not recognized — try again.', btn);
    /* nothing pressed since: it unlocks after all, unless a question is being typed or answered in Ask, which unlocking redraws */
    deskLate(res, err, (v, ok) => (ok ? 'The answer came late: the PIN is right. Press Unlock again.' : deskLoginRead(v).error),
      (v, ok, stands) => (ok && stands && !DESK.authed && !askInUse() ? open() : null));
  });

  /* Ask-the-desk is OPEN while the accounts are locked (owner ruling 2026-10-04) — renderAsk
     draws the visitor's composer; the system-prompt modal only ever opens from an authed
     trigger, so just make sure it's not stuck open */
  renderAsk();
  closeSysPromptModal();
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
/* `why`: shown on the lock screen after the reload, when it was not the Lock button or the hour. */
const DESK_LOCK_WHY_KEY = 'desk_lock_why';
function deskLockWhy() {
  try { const w = sessionStorage.getItem(DESK_LOCK_WHY_KEY) || ''; sessionStorage.removeItem(DESK_LOCK_WHY_KEY); return w; } catch { return ''; }
}
function deskLockNow(why, btn) {
  clearTimeout(deskLockTimer);
  deskPinForget();
  DESK.authed = false;
  if (typeof why === 'string') { try { sessionStorage.setItem(DESK_LOCK_WHY_KEY, why); } catch { /* the lock screen then gives no reason */ } }
  if (resolveMode() !== 'demo') { deskBusy(btn, 'Locking…'); location.reload(); return; }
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
  deskErr(note, msg);
  renderDeskLockBtn();
  const f = document.getElementById('deskUnlockInput');
  if (f) f.focus({ preventScroll: true });
}
async function submitDeskUnlock() {
  if (deskUnlockBusy) return;
  const input = document.getElementById('deskUnlockInput'), btn = document.getElementById('deskUnlockSubmit'), note = document.getElementById('deskLockMsg');
  const pin = input ? input.value : '';
  const say = t => deskErr(note, t);
  if (!pin) { say('Enter the desk PIN or passphrase.'); if (input) input.focus(); return; }
  deskUnlockBusy = true;
  const free = deskBusy(btn, 'Checking…');
  say('');
  const res = await deskLogin(pin).catch(deskFailed);
  deskUnlockBusy = false;
  const kept = res.ok && deskPinKeep(pin);
  if (!kept) free();   /* unlocked, it stays busy until the page has reloaded */
  if (!res.ok && !res.error) {
    say(deskWhy(res, 'Could not reach the data service', 'No answer came') + ' — try again in a moment.');
    /* nothing pressed since: it unlocks after all */
    deskLate(res, note, (v, ok) => (ok ? '' : deskLoginRead(v).error), (v, ok, stands) => { if (ok && stands && !deskUnlockBusy && deskPinKeep(pin)) location.reload(); });
    return;
  }
  if (!res.ok) { say(res.error || 'PIN not recognized — try again.'); input.select(); return; }
  if (!kept) { say('This browser will not keep the PIN for the tab (storage is blocked), so the desk cannot stay unlocked.'); return; }
  input.value = '';
  location.reload();   /* boot checks it again and starts the whole desk, from a clean page */
}
let deskLockWired = false;
function wireDeskLock() {
  if (deskLockWired) return;
  deskLockWired = true;
  const b = document.getElementById('deskLockBtn');
  /* locked, the button takes you to the PIN field on the lock screen; unlocked, it locks */
  if (b) b.addEventListener('click', () => { if (DESK.authed) deskLockNow('', b); else { const f = document.getElementById('deskUnlockInput'); if (f) f.focus(); } });
  const form = document.getElementById('deskUnlockForm');
  if (form) form.addEventListener('submit', ev => { ev.preventDefault(); submitDeskUnlock(); });
  /* a hidden tab's timers run late or not at all: coming back past the hour locks at once */
  document.addEventListener('visibilitychange', () => { if (!document.hidden && DESK.authed && DESK.mode !== 'demo') deskLockArm(); });
}
