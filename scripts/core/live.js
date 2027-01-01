'use strict';
/* scripts/core/live.js — a screen left open updates itself: the ONE way every screen and window of the desk uses.
   One of the page's scripts: index.html loads them in order and they share one scope. */

/* The shared rule is design.md → "A screen left open". No screen keeps a timer or a listener of its own for this: it
   joins, once, naming the data it shows, and the check here (every minute, and at once when the tab or the connection
   comes back) reads it again and hands over the answer:
     liveJoin({ data: ['trades'],          the names of what it shows; liveDue(['trades']) says that data has changed
                area: '#simPanel',         where it is: a press, a wait or typing in there holds the update back
                read: async first => …,    the new answer; null = no answer, tried again (`first`: what liveFirst read)
                now:  () => simStored,     what the screen holds; another one after the read = the person's own request
                                           got there first, and this answer is dropped
                show: answer => …,         puts it on the screen, keeping what is chosen, open, scrolled to and in focus
                open: () => …,             optional: a window that is shut asks for nothing
                held: () => … });          optional: any other reason to wait
   It only ever reads. `liveFirst` (shell/boot.js) is asked before the screens are, once a round: the one call that says
   whether this tab may still see the desk. It answers null (no answer) or what the screens' reads may use. */
const LIVE_EVERY_MS = 60_000, LIVE_HELD_MS = 250, LIVE_AGAIN_MS = [5_000, 15_000, 30_000, 60_000];
const liveScreens = [], liveTyped = new Set();
let liveFirst = async () => ({}), liveAsking = null, liveTimer = 0, livePressed = null, liveDragged = null;
const liveOn = () => DESK.mode !== 'demo' && DESK.authed && !document.hidden;
function liveJoin(screen) { liveScreens.push(Object.assign(screen, { due: false, out: false, hit: false, fails: 0, at: 0 })); }
function liveDue(names) {
  for (const s of liveScreens) if (!names || s.data.some(d => names.includes(d))) Object.assign(s, { due: true, at: 0 });
  liveRound(!names);
}
const livePressIn = area => [livePressed, liveDragged].some(n => !!n && !!n.closest && !!n.closest(area));
/* Is the person at work in `area`: a press held or waiting for its answer, something typed there and not sent (not in a window since shut), or a
   form or a question open over the page (every dialog that is not opened as a plain `view`, core/modal.js)? */
function liveHands(area) {
  if (modalStack.some(m => !m.view)) return true;
  for (const f of liveTyped) if (!f.isConnected || !f.value) liveTyped.delete(f);
  return livePressIn(area) || [...liveTyped].some(f => f.closest(area) && !f.closest('[hidden]')) || [...document.querySelectorAll('[aria-busy="true"]')].some(b => b.closest(area));
}
const liveHeld = s => liveHands(s.area) || !!(s.held && s.held());
/* One question at a time, however many rounds start while it is out: a PIN that is no longer right is one counted miss, not three. */
function liveAsk() {
  liveAsking = liveAsking || liveFirst().catch(() => null).finally(() => { liveAsking = null; });
  return liveAsking;
}
/* `ask`: a round of the minute asks `liveFirst` even when every screen has to wait, so that access that has ended is noticed
   with a form open too. */
function liveRound(ask) {
  clearTimeout(liveTimer);
  if (!liveOn()) return;   /* what is due stays due: coming back starts a round */
  let first = ask ? liveAsk() : null;
  for (const s of liveScreens) {
    if (!s.due || s.out || s.at > Date.now() || (s.open && !s.open()) || liveHeld(s)) continue;
    first = first || liveAsk();
    liveRead(s, first);
  }
  const waiting = liveScreens.filter(s => s.due && !s.out && (!s.open || s.open()));
  if (waiting.length) liveTimer = setTimeout(() => liveRound(), Math.max(LIVE_HELD_MS, Math.min(...waiting.map(s => s.at)) - Date.now()));
}
async function liveRead(s, first) {
  const had = s.now();
  Object.assign(s, { due: false, out: true, hit: false });   /* a change that lands meanwhile makes it due again */
  let out = null;
  try { const f = await first; out = f && liveOn() ? await s.read(f) : null; } catch { /* no answer: below */ }
  s.out = false;
  if (!out) Object.assign(s, { due: true, at: Date.now() + LIVE_AGAIN_MS[Math.min(s.fails++, LIVE_AGAIN_MS.length - 1)] });
  else if (!liveOn() || s.hit || liveHeld(s) || s.now() !== had) s.due = true;
  else { s.fails = 0; try { liveStill(() => s.show(out)); } catch (e) { console.error(e); } }
  liveRound();
}
/* Redraw `box` with `draw` and put the focus back on the same control: the one `key` names alike. */
function liveKeepFocus(box, key, draw) {
  const held = document.activeElement, was = held && held !== box && box.contains(held) ? key(held) : null;
  draw();
  const again = !was || held.isConnected ? null : [...box.querySelectorAll('button, input, a, summary, [tabindex]')].find(n => key(n) === was);
  if (again) again.focus({ preventScroll: true });
}
/* A panel above the view that grows or shrinks moves what is being read; most browsers hold the page themselves, Safari does not.
   What is being read = the first panel that reaches into the upper third of the screen and past it. */
function liveStill(draw) {
  const top = CSS.supports('overflow-anchor', 'auto') ? null : [...document.querySelectorAll('#main section.panel:not(.modal-panel)')].find(n => n.getBoundingClientRect().bottom > innerHeight / 3);
  const at = top ? top.getBoundingClientRect().top : 0;
  draw();
  const by = top && top.isConnected ? top.getBoundingClientRect().top - at : 0;
  if (by) scrollBy(0, by);   /* never without need: it would stop a page still gliding */
}
function liveStart() {
  setInterval(() => liveDue(), LIVE_EVERY_MS);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) liveDue(); });
  window.addEventListener('online', () => liveDue());
  window.addEventListener('pageshow', ev => { if (ev.persisted) liveDue(); });
}
/* The person's hands, for every screen at once. */
const liveHit = ev => { for (const s of liveScreens) if (s.out && !s.hit && ev.target.closest && ev.target.closest(s.area)) s.hit = true; };
for (const kind of ['pointerdown', 'click', 'keydown', 'input', 'dragstart']) document.addEventListener(kind, liveHit, true);
document.addEventListener('pointerdown', ev => { livePressed = ev.target; }, true);
document.addEventListener('dragstart', ev => { liveDragged = ev.target; }, true);
for (const kind of ['pointerup', 'pointercancel', 'dragend']) document.addEventListener(kind, () => { livePressed = null; if (kind !== 'pointercancel') liveDragged = null; }, true);
window.addEventListener('blur', () => { livePressed = null; });
document.addEventListener('input', ev => { if (/^(INPUT|TEXTAREA)$/.test(ev.target.tagName) && !/^(checkbox|radio)$/.test(ev.target.type)) liveTyped.add(ev.target); }, true);
