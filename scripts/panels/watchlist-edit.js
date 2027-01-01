'use strict';
/* scripts/panels/watchlist-edit.js — Watchlists: roster writes, quick add and remove, create and delete a list, the editor dialog.
   One of the page's scripts: index.html loads them in order and they share one scope. */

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
const WL_UNSURE = 'No answer came. It may have been saved all the same: press again and the page checks first.';
const WL_DONE = 'Done: it had gone through the first time.';
/* The roster writes whose answer was lost: `key` names the act, `done(lists)` tells from the desk's own lists whether it went through. Pressed
   again, the same act looks there first, so it is never done twice, nor refused as a list that exists or a change made elsewhere. `once` (a move, a
   split): pressed again after the panel has SHOWN it, it is a new act, so loadWatchlist forgets it then. `from` (Delete, Remove): the window it was
   pressed in; once shown, another window means another list of the same name. */
const wlUnsure = new Map();   /* by `key` */
const wlSame = lists => JSON.stringify(lists.map(l => [String(l.title || '').trim().slice(0, 60), [...new Set((l.symbols || []).map(s => String(s).trim().toUpperCase()))]]).filter(l => l[0]));
function wlSeen(lists) {
  for (const [key, u] of wlUnsure) {
    if (!u.went && !u.done(lists)) continue;
    u.seen = true;
    if (u.once) wlUnsure.delete(key);
  }
}
const WL_LATE = 'The answer came late: it was saved, and the panel shows it.';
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

/* `key`: this very act (what is pressed, and on what); `done(lists)`: it is true of the lists once done (left out: they are exactly the ones sent). */
async function wlMutate(mutate, key, done, from) {
  wlInFlight++;
  /* NEVER rejects. The four roster dialogs reset `wlBusy` in straight-line code
     after this await, and their close functions refuse while it is set, so one
     throw (the mutation callback, or the repaint inside loadWatchlist) used to
     leave the dialog unclosable, the page behind it inert and every later
     write refused in silence (audit I10). The save may or may not have landed
     before the throw, so the message says to check. */
  try { return await wlMutateRun(mutate, key, done, from); }
  catch { return { ok: false, err: 'Something went wrong saving that — reload the page and check the list.' }; }
  finally { wlInFlight--; }
}
async function wlMutateRun(mutate, key, done, from) {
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
  } catch (e) {
    return { ok: false, err: deskWhy(e, 'Could not reach the desk.', 'No answer came, so nothing was changed. Try again.') };
  }
  for (const u of wlUnsure.values()) if (u.once && u.done(lists)) u.went = true;   /* seen done here, before anything else changes the lists */
  const last = wlUnsure.get(key), again = last && !(last.seen && last.from !== from) ? last : null;
  const wasDone = async () => { if (again.once) wlUnsure.delete(key); await loadWatchlist(true); return { ok: true, done: true, err: null }; };
  if (again && (again.went || again.done(lists))) return wasDone();
  if (!mutate(lists)) return { ok: false, err: null };   /* no-op, not a failure */
  const want = wlSame(lists);
  try {
    /* The version read a moment ago rides along, so the replace-all can only
       land on the roster it was computed from (desk_014). A conflict is
       near-impossible here — the read and the write are milliseconds apart —
       but it costs nothing and this is the ONE write path that must never lose
       an edit made elsewhere. */
    const out = await deskSetWatchlists(pin, lists.filter(l => String(l.title || '').trim()), version);
    if (!out || !out.ok) {
      if (out && out.error === 'conflict') {
        /* the first press landing between the read and this write is his own change, not somebody else's */
        const now = again && await deskGetWatchlists(pin).catch(() => null);
        if (now && now.ok && again.done(now.lists || [])) return wasDone();
        /* Repaint from the truth before telling the owner to retry, or the
           next attempt is built from the same stale render that just lost. */
        await loadWatchlist(true);
        return { ok: false, err: 'Your watchlists changed elsewhere — the panel has been refreshed. Try that again.' };
      }
      return { ok: false, err: 'The desk rejected the change.' };
    }
  } catch (e) {
    /* it may have been saved: the panel is read again meanwhile, so that it shows the desk's own list (`again`: true when it shows this done) */
    const mine = { done: done || (l => wlSame(l) === want), once: !done, from };
    wlUnsure.set(key, mine);
    return { ok: false, err: deskWhy(e, 'Could not reach the desk to save. Press again: the page checks first whether it was saved.', WL_UNSURE), late: e && e.late,
      again: loadWatchlist(true).then(() => mine.once && mine.seen) };
  }
  wlUnsure.delete(key);
  /* force: past the feed cache AND every timeframe's slot, since the roster
     just changed for all of them */
  await loadWatchlist(true);
  return { ok: true, err: null };
}

/* ── quick add ─────────────────────────────────────────────────────────── */
let wlQuickList = null;   /* {idx, title} — which band's + was pressed */

/* The error line every dialog carries: text in, hidden when empty. Focus goes
   back to the opener on close (Codex review, PR #196) — see openModal. */
/* `res`: a roster write that got no answer, so that a late one corrects the line. */
function modalErr(id, msg, res) {
  const p = document.getElementById(id);
  deskErr(p, msg);
  deskLate(res, p, WL_LATE);
}
function wlQuickErr(msg, res) { modalErr('wlQuickErr', msg, res); }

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
  /* the Enter path has to be shut too, not just the button; and Close would be refused until the write is done */
  const free = deskBusy(btn, 'Adding…', [input, document.getElementById('wlQuickCloseBtn')]);
  let already = [], found = true, had = 0;
  const named = l => (idx === null ? (l.title || '').trim().toLowerCase() === title.toLowerCase() : l.title === title);
  const held = lists => lists.filter(l => named(l) && syms.every(s => l.symbols.includes(s))).length;   /* two lists can have one name */
  const res = await wlMutate(lists => {
    had = held(lists);
    const l = wlPick(lists, idx, title);
    if (!l) { found = false; return false; }
    const have = new Set(l.symbols);
    already = syms.filter(s => have.has(s));
    const fresh = syms.filter(s => !have.has(s));
    if (!fresh.length) return false;
    l.symbols.push(...fresh);
    return true;
  }, 'add ' + [idx, title, syms], lists => held(lists) > had);
  wlBusy = false;
  free();
  if (res.ok) { closeWlQuickAdd(); wlSaid(title, res); return; }
  input.focus();
  /* A pure duplicate is not an error worth a scary message, but it must not
     look like a successful add either. */
  wlQuickErr(res.err || (!found
    ? 'That list moved or was renamed — reload and try again.'
    : already.length === 1 ? already[0] + ' is already in ' + title + '.'
    : 'Already in ' + title + '.'), res);
}

/* ── double-click to remove ────────────────────────────────────────────── */
let wlRmTarget = null;            /* {sym, idx, title} awaiting confirmation */

function wlRmErr(msg, res) { modalErr('wlRmErr', msg, res); }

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
  const free = deskBusy(btn, 'Removing…', [document.getElementById('wlRmCancelBtn')]);
  let found = true, had = 0;
  const held = lists => lists.filter(l => l.title === title && l.symbols.includes(sym)).length;   /* two lists can have one name */
  const res = await wlMutate(lists => {
    had = held(lists);
    const l = wlPick(lists, idx, title);
    if (!l) { found = false; return false; }
    const i = l.symbols.indexOf(sym);
    if (i < 0) return false;
    l.symbols.splice(i, 1);
    return true;
  }, 'remove ' + [idx, title, sym], lists => held(lists) < had, wlRmTarget);
  wlBusy = false;
  free();
  if (res.ok) { closeWlRemove(); wlSaid(title, res); return; }
  wlRmErr(res.err || (!found
    ? 'That list moved or was renamed — reload and try again.'
    : sym + ' was already gone from that list.'), res);
}

/* ── create / delete a whole list ──────────────────────────────────────────
   Both were reachable only inside the ✎ editor, which meant opening a modal
   and saving a draft to do the two commonest roster edits (owner request
   2026-08-01). Each routes through wlMutate() like every other write: an
   authoritative read, a mutation, one atomic replace-all. Never a patch of the
   rendered payload — that omits unresolved symbols and can be an hour stale
   when the market is shut. */
let wlDelTarget = null;   /* {idx, title} — which band's × was pressed */

function wlNewErr(msg, res) { modalErr('wlNewErr', msg, res); }
function wlDelErr(msg, res) { modalErr('wlDelErr', msg, res); }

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
  const free = deskBusy(btn, 'Creating…', [input, document.getElementById('wlNewCloseBtn')]);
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
  }, 'new ' + name, lists => lists.some(l => l.title === name));
  wlBusy = false;
  free();
  if (res.ok) { closeWlNewList(); wlSaid(name, res); return; }
  wlNewErr(dupe ? 'You already have a list called “' + name + '”.' : (res.err || 'Could not create that list.'), res);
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
  const free = deskBusy(btn, 'Deleting…', [document.getElementById('wlDelCancelBtn')]);
  let found = true, had = 0;   /* how many lists had this name: two can */
  const res = await wlMutate(lists => {
    had = lists.filter(l => l.title === title).length;
    /* wlPick resolves by index, falling back to a unique title — so a roster
       that shifted under an open dialog deletes the list the owner POINTED AT
       or nothing at all, never whatever now sits at that index. */
    const l = wlPick(lists, idx, title);
    if (!l) { found = false; return false; }
    const at = lists.indexOf(l);
    if (at < 0) { found = false; return false; }
    lists.splice(at, 1);
    return true;
  }, 'delete ' + [idx, title], lists => lists.filter(l => l.title === title).length < had, wlDelTarget);
  wlBusy = false;
  free();
  if (res.ok) { closeWlDelList(); wlSaid(title, res); return; }
  wlDelErr(res.err || (!found
    ? 'That list moved or was renamed — reload and try again.'
    : 'Could not delete that list.'), res);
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

/* Which opening of the editor is on screen: an answer that belongs to an earlier one (closed meanwhile) draws nothing. */
let wlEditGen = 0;
/* Save and Add list work only on a draft that was read. A save still on the way keeps its button (deskBusy). */
function wlEditSync() {
  const save = document.getElementById('wlSaveBtn'), add = document.getElementById('wlAddListBtn');
  if (save) save.disabled = !wlEditLoaded || save.getAttribute('aria-busy') === 'true';
  if (add) add.disabled = !wlEditLoaded;
}

async function openWlEditor() {
  const pin = null;   /* the tab's PIN, read by deskGetWatchlists (desk_029) */
  if (!wlCanEdit()) return;
  const gen = ++wlEditGen;
  const back = document.getElementById('wlEditBackdrop'), host = document.getElementById('wlEditLists'), stamp = document.getElementById('wlEditStamp');
  const closeBtn = document.getElementById('wlEditCloseBtn');
  wlEditErr('');
  /* The window opens on the press, saying it is loading: the read can take seconds, and until 2026-12-30 nothing
     showed until it was done. Nothing can be typed or saved before the lists are in. */
  wlEdit = null; wlEditVersion = null; wlEditLoaded = false;
  wlEditSync();
  if (stamp) stamp.textContent = '—';
  if (host) { const p = el('p', 'stamp', 'Loading…'); p.setAttribute('role', 'status'); host.replaceChildren(p); }
  openModal(back, { initialFocus: closeBtn, restoreFocusTo: document.getElementById('wlEditBtn'), onDismiss: closeWlEditor });
  /* A FAILED read must never become an editable empty draft (Codex review,
     PR #188). Save is a replace-all, so if the load failed and the owner then
     confirmed the empty-state prompt, a recovered connection would delete every
     real list on the strength of a draft that never reflected them. On failure
     the editor stays empty with the reason shown, and Save stays off. */
  let out = null, why = '';
  try { out = await deskGetWatchlists(pin); } catch (e) {
    why = deskWhy(e, 'Could not reach the desk to load your watchlists.', 'No answer came with your watchlists, so nothing can be edited yet. Close this and open it again.');
    deskLate(e, null, '', v => wlEditLand(gen, v, ''));   /* still open when it comes: the lists are drawn after all */
  }
  wlEditLand(gen, out, why);
}
function wlEditLand(gen, out, why) {
  if (gen !== wlEditGen) return;   /* closed (or closed and opened again) while the read was out */
  const back = document.getElementById('wlEditBackdrop'), stamp = document.getElementById('wlEditStamp');
  if (!why && (!out || !out.ok)) why = 'Could not load your watchlists — unlock again before editing.';
  wlEditLoaded = !why;
  wlEdit = why ? [] : (out.lists || []).map(l => ({ title: l.title, symbols: (l.symbols || []).slice() }));
  wlEditVersion = why ? null : out.version ?? null;
  wlEditErr(why);
  wlEditSync();
  renderWlEditor();
  if (stamp) stamp.textContent = why ? '—' : wlEdit.length + (wlEdit.length === 1 ? ' list' : ' lists');
  /* the first list's name takes the focus the window opened with, unless the owner has moved it */
  const first = back.querySelector('.wl-edit-title'), at = document.activeElement;
  if (first && (!at || at === document.body || at === document.getElementById('wlEditCloseBtn'))) first.focus();
}

/* Re-read the roster into the OPEN modal after a conflict. Shares openWlEditor's
   rule that a failed read must never become an editable draft: on failure the
   version is cleared to a sentinel no write can match, so Save stays refused
   rather than falling back to the unguarded last-write-wins path. */
async function reloadWlEditorDraft() {
  const gen = wlEditGen;
  try {
    const out = await deskGetWatchlists(null);
    if (gen !== wlEditGen) return false;   /* closed meanwhile: this draft is nobody's */
    if (out && out.ok) {
      wlEdit = (out.lists || []).map(l => ({ title: l.title, symbols: (l.symbols || []).slice() }));
      wlEditVersion = out.version ?? null;
      wlEditLoaded = true;
      renderWlEditor();
      return true;
    }
  } catch { /* fall through to the disabled state below */ }
  if (gen === wlEditGen) { wlEditLoaded = false; wlEditSync(); }
  return false;
}

function closeWlEditor() {
  wlEditGen++;
  closeModal(document.getElementById('wlEditBackdrop'));
  wlEdit = null;
  wlEditVersion = null;
}

/* Every save of the editor whose answer was lost: its lists (wlSame's words) and the opening it was made in (`gen`). Any of them can be what the desk holds. */
let wlEditSent = [];
/* Send the draft. A conflict with the very lists he sent himself is that save having gone through: the same draft is done, and one edited since
   is sent again on top of it. */
async function wlEditSend(lists, gen) {
  const out = await deskSetWatchlists(null, lists, wlEditVersion);
  if (!out || out.error !== 'conflict' || !wlEditSent.length) return out;
  const now = await deskGetWatchlists(null).catch(() => null);
  if (!now) throw new Error('the lists could not be read');   /* the draft stays as it is. Not the read's own error: its late answer is not a save's */
  if (!now || !now.ok) return { ok: false };
  const has = wlSame(now.lists || []), his = wlEditSent.filter(s => s.want === has), same = wlSame(lists) === has;
  if (!his.length || !(same || his.some(s => s.gen === gen))) return out;   /* a draft begun from older lists is not put over them */
  if (gen === wlEditGen) wlEditVersion = now.version ?? null;
  return same ? { ok: true, done: true } : deskSetWatchlists(null, lists, now.version ?? null);
}
async function saveWlEditor() {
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
  const free = deskBusy(btn, 'Saving…');
  /* The window can be dismissed while the save is out, and opened again: the answer then goes to the panel's own note,
     and the new draft is neither closed nor written over. */
  const gen = wlEditGen, fail = msg => { if (gen === wlEditGen) wlEditErr(msg); else wlNote(msg, 'error'); };
  wlEditErr('');
  wlInFlight++;
  try {
    const out = await wlEditSend(lists, gen);
    if (out && out.error === 'conflict') {
      /* The roster moved while this modal was open, so saving would delete
         whatever changed. Reload the draft IN PLACE — closing it would throw
         away the owner's edits, and re-sending the same draft would just lose
         the race again. They see the current lists and can redo the edit. */
      /* Branch on the reload: if THAT read also failed, the draft on screen is
         still the stale one and Save is now disabled, so claiming it was
         refreshed would leave the owner staring at old data with a dead button
         and no idea why (Codex review). Say which of the two happened. */
      const fresh = gen === wlEditGen && await reloadWlEditorDraft();
      if (gen !== wlEditGen) { fail('Your watchlists changed elsewhere, so that edit was not saved. Open the editor and make it again.'); return; }
      wlEditErr(fresh
        ? 'Your watchlists changed elsewhere while this was open. The list below has been refreshed — redo your edit and save again.'
        : 'Your watchlists changed elsewhere while this was open, and the desk could not be reached to reload them. Close this and reopen the editor — the list below is out of date and cannot be saved.');
      return;
    }
    if (!out || !out.ok) { fail('The desk rejected the save — try again.'); return; }
    wlEditSent = [];
    if (gen === wlEditGen) closeWlEditor();
    /* force past the feed's cache so the panel shows the roster just saved */
    await loadWatchlist(true);
    if (out.done) wlSaid('', out);
  } catch (e) {
    wlEditSent.push({ gen, want: wlSame(lists) });
    fail(deskWhy(e, 'Could not reach the desk to save. Press Save again: the page checks first whether it went through.', 'No answer came. Your lists may have been saved all the same: press Save again and the page checks first.'));
    loadWatchlist(true);
    deskLate(e, gen === wlEditGen ? document.getElementById('wlEditErr') : null, 'The answer came late: your lists were saved.',
      (v, ok) => { if (ok && gen === wlEditGen && v.version != null) wlEditVersion = v.version; });
  } finally {
    wlInFlight--;
    free();
    wlEditSync();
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
