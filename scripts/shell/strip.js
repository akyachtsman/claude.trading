'use strict';
/* scripts/shell/strip.js — the panel strip.
   One of the page's scripts: index.html loads them in order and they share one scope. */

/* ── The panel strip (dashboard review U3, owner 2026-12-09 "Yes to all") ───────────────────────────────────────────
   A slim strip that stays at the top of the page while it scrolls: one link per panel, in page order, each with a dot
   mirroring that panel's own lamp. A click (or Enter) brings the panel up under the strip and puts focus on its title.
   A panel that is hidden (Gauges, the Strategies Chart, Trades and Trading signals before their feeds answer) has
   no link. STALE and NO DATA say their word in the strip, so a stale panel shows from anywhere on the page; every
   other state is the dot alone, with the word, what it means and when the next refresh is due in the link's tooltip —
   one wording for all twelve lamps (STRIP_MEANS). The strip only READS the lamps: a MutationObserver on each lamp and
   on each panel's `hidden` repaints it, so no render path has to remember it. Its dots are NOT `.lamp` elements (S5
   counts every lamp on the page). The page's scroll-padding-top follows the strip's height (--strip-h), so anything
   scrolled into view — a jump, a focused control, the test runner's clicks — lands below it, not under it. */
const STRIP_PANELS = [
  /* key, label, lamp selector (several: the worst one counts), title id */
  ['markets', 'Markets', '#mktLamp', 'mktTitle'],
  ['news', 'News', '#newsLamp', 'newsTitle'],
  ['ask', 'Ask', '#askLamp', 'askTitle'],
  ['econ', 'Economy', '#econLamp', 'econTitle'],
  ['gauges', 'Gauges', '#ggLamp', 'ggTitle'],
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
    case 'gauges': case 'layers': case 'signals': return at(lyPollDueAt);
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
