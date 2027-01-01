'use strict';
/* scripts/core/busy.js — the busy look: what a pressed control shows while its work is on the way.
   One of the page's scripts: index.html loads them in order and they share one scope. */

/* The shared rule is design.md → "Every press answers at once". Every handler whose act waits (a request, a reload)
   calls deskBusy(button, label) as its FIRST step and calls the function it gets back when the answer is in:
     const free = deskBusy(btn, 'Saving…', [input, cancelBtn]);  …await…  free();
   The button is natively `disabled`, stays pressed in (`aria-busy`, styles/legacy.css) and shows the label; a glyph
   button (✎, ↑, ×: two characters or fewer) shows "…" and carries the label in its name and tooltip (a named button carries it in its name). `held` are the
   controls that must wait with it: a field, a Cancel that would be refused. free() puts everything back as it was, the
   keyboard focus included, and is safe to call twice. A button already busy is left alone. */
function deskBusy(btn, label, held = []) {
  if (!btn || btn.getAttribute('aria-busy') === 'true') return () => {};
  const focused = document.activeElement;
  const kids = [...btn.childNodes], glyph = [...btn.textContent.trim()].length <= 2;
  const names = ['aria-label', 'title'].filter(n => glyph || (n === 'aria-label' && btn.hasAttribute(n))).map(n => [n, btn.getAttribute(n)]);
  const off = [btn, ...held].filter(Boolean).map(n => [n, n.disabled]);
  for (const [n] of off) n.disabled = true;
  btn.setAttribute('aria-busy', 'true');
  btn.textContent = glyph ? '…' : label;
  for (const [n] of names) btn.setAttribute(n, label);
  let done = false;
  return () => {
    if (done) return;
    done = true;
    btn.replaceChildren(...kids);
    for (const [n, v] of names) { if (v === null) btn.removeAttribute(n); else btn.setAttribute(n, v); }
    for (const [n, was] of off) n.disabled = was;
    btn.removeAttribute('aria-busy');
    /* a control switched off drops the focus to the page: give it back, unless it has gone somewhere since */
    if (off.some(([n]) => n === focused) && focused.isConnected && !focused.disabled
      && (!document.activeElement || document.activeElement === document.body)) focused.focus({ preventScroll: true });
  };
}
/* The error beside the control: words in the line `p`, hidden when there are none, and brought onto the screen, because the
   line often sits under the last button of a dialog that scrolls. `near`, for work that can take a while on the page itself:
   the control that was pressed; when the owner has scrolled away from it meanwhile, the page is left where it is. */
function deskErr(p, msg, near, done) {   /* `done`: not an error but "it is done", said in the same place */
  if (!p) return;
  p.classList.toggle('is-done', !!done);
  p.deskSaid = (p.deskSaid || 0) + 1;   /* which message this is: the same words can be written twice (deskLate) */
  p.textContent = msg || '';
  p.hidden = !msg;
  if (!msg) return;
  const r = near && near.getBoundingClientRect();
  if (!r || (r.bottom > 0 && r.top < innerHeight)) p.scrollIntoView({ block: 'nearest' });
}
/* When no answer came within the act's time limit (`noAnswer` and `late`, scripts/data.js deskWithin): `words` for the
   error line, or `other` for any other failure. */
const deskWhy = (e, other, words = 'No answer came') => (e && e.noAnswer ? words : other);
/* The answer that comes after that: `land(answer, ok)` puts it on the screen, and the "no answer came" still standing in
   `line` is put right (`done`: what to say when it worked after all, or a function of the answer). Call it once deskErr
   has written the line: only that very message is touched, never one a newer press has brought. */
function deskLate(out, line, done, land) {
  if (!out || !out.late) return;
  const said = line ? line.deskSaid : 0, stood = () => !!line && line.isConnected && !line.hidden && line.deskSaid === said;
  out.late.then(async v => {
    const ok = !!(v && v.ok), stands = stood();
    if (land) await land(v, ok, stands);
    if (!stands || !stood()) return;
    line.classList.toggle('is-done', ok);   /* it worked after all: no longer an error */
    line.textContent = typeof done === 'function' ? done(v, ok) : ok ? done : 'The answer came late: it was refused, and nothing was changed.';
  }).catch(e => console.warn('Late answer', e && e.message));   /* a late failure says nothing new: the line stands */
}
/* Safari on an iPhone draws `:active` (the pressed look) only on a page that listens for touches. */
document.addEventListener('touchstart', () => {}, { passive: true });
