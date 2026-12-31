'use strict';
/* scripts/core/modal.js — the one dialog helper: openModal / closeModal, focus trap, inert page behind.
   One of the page's scripts: index.html loads them in order and they share one scope. */

/* ── shared modal helper ───────────────────────────────────────────────────
   EVERY dialog on the desk opens through openModal() and closes through
   closeModal(), so initial focus, Escape, backdrop click, focus RETURNED to the
   opener and the Tab/Shift+Tab TRAP live once. aria-modal only DECLARES the page
   behind inert and enforces nothing, so syncModalInert() makes it REAL: everything
   outside the top dialog's ancestor chain is `inert` (screen-reader browsing,
   pointer, find-in-page), and the trap keeps Tab from walking out of the dialog.
   opts: initialFocus (element, else the first control), restoreFocusTo (the
   opener, else whatever held focus), dismissOnBackdrop (default true), view (true =
   it only shows: no form and no question, so the screens behind it go on updating,
   core/live.js) and onDismiss — what Escape/backdrop DO. Pass the modal's own close function so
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
    back, panel, view: opts.view === true, backdrop: opts.dismissOnBackdrop !== false,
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
