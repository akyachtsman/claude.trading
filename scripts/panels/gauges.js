'use strict';
/* scripts/panels/gauges.js — the Gauges panel.
   One of the page's scripts: index.html loads them in order and they share one scope. */

/* ── The Gauges panel (owner ruling U, 2026-12-26 and 2026-12-27; the rules file's section 4, "The gauges") ─────────
   "A panel that has these gauge indicators, like the oil level gauge in the car"; "smaller gages for all the
   indicators below, and then one big gauge, which would be a weighted sum of all the other gages on top". One big
   buy-or-short gauge over a small gauge for every market reading, drawn as the classic fuel gauge of his sketch (an
   arc on top, two straight sides running out from a cut-off bottom) in the finish he picked, black and cream: black
   face, cream marks, an orange needle, a chrome rim. 0 straight up is neutral, B on the right is 100 points to the buy
   side and S on the left 100 to the short side; the scale is POINTS, never a percent chance. Green and red on the arc
   are his own words for buy and short (the panel's named exception to "gain and loss colours are P&L only"). Every
   gauge with a reading wears both bands, red on the left and green on the right (the owner, 2026-12-27: "Can you
   include those color tiles on all the gauges?"). A gauge's own reading stands INSIDE its dial, in a small window
   over the needle's foot, and the one label under the dial says how much the gauge counts toward the big needle,
   in the same words on every tile (the owner, 2026-12-27: "You must have a uniform label for that particular
   variable"; "you should mention how much it counts towards the big needle. How much it is, I can tell from the
   gauge. You can display that inside the gauge"). Only the options tile, which has no needle yet, keeps a grey arc.

   Nothing here is a rule: scripts/layers.js layersGauges() computes every number from the Strategies Chart's own daily
   input (desk-layers), so the panel rides that feed — its lamp and stamp are the Strategies Chart's, it is drawn on
   made-up data under ?demo=1, and in live it stays hidden until a real payload has been scored. No feed is added. */
let ggData = null;
let ggInput = null;   /* the scored input and its breadth, kept for the detail list: [input, breadth] */
let ggOpen = null;    /* the gauge whose detail is open ('big' or a gauge's key), null when shut */
let ggOpenList = false;   /* the news is open as a LIST (opened from a line that carried news), not as the News watch's write-up */
let ggOpenLine = false;   /* it was opened from the news line, not from the dial: where Escape takes the focus back to */
const ggRad = d => d * Math.PI / 180;
const ggF = n => (Math.round(n * 10) / 10).toString();
const ggSign = v => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v);
const GG_SIDE = 60, GG_SWEEP = 50;   /* the fan's sides stand 60° off straight up; the scale runs 50° either way */
const GG_BIG = 400, GG_SMALL = 136;   /* the dials' own drawing widths; the stylesheet sets how wide each is shown */
/* The 14th tile: the options market's calls against puts has no measured record yet (the options lean runs in shadow,
   ruling M), so it is named, drawn without a needle and weighs nothing. */
const GG_SHADOW = Object.freeze({ name: 'Calls vs puts', text: 'shadow', unit: 'no record yet', why: 'The options lean is not counted yet.' });
const GG_SHADOW_GROUP = 'Options market';
/* The event alarm's two tiles (owner 2026-12-27: "anticipating geopolitical events around the world. Can you incorporate
   that as a major gauge?"). The first reads the market (the VIX over its 3-month version, layersEventAlarm); the
   second, the news watch, reads the headlines (layersNewsWatch: the server's list of events under way or dated within
   7 days, at his three levels, world, US and sector). Until the watch has answered a list it is named and drawn
   without a needle: real data or nothing. */
const GG_EVENTS_GROUP = 'World events';
const GG_EVENT = Object.freeze({ name: 'Event alarm', unit: 'VIX vs its 3-month' });
const GG_NEWS = Object.freeze({ name: 'News watch', unit: 'no feed yet' });
const GG_NEWS_ENDS = Object.freeze(['!', '']);
/* The news watch's last list (kept across a failed reading, shown with its time) and the state of the latest reading
   when it was not a list. Live asks desk-news about every half hour, the server's own pace; the demo draws a made-up list. */
let ggWatchGood = null, ggWatchFail = null, ggWatchBusy = false, ggWatchOn = false, ggWatchAt = null;
/* With the watch asked for and no list in hand yet, the model says so ('loading'), never "off": the tile and the
   line above the gauges then read "Reading the news now" for the seconds a fresh reading takes. */
const ggWatchModel = () => layersNewsWatch(ggWatchGood, ggWatchFail || (ggWatchOn && !ggWatchGood ? 'loading' : null), Date.now());
/* The last good list is kept in this browser, so a reload or an unlock shows it at once while the server reads the
   news again (a new server instance takes about 7 seconds). Only public headlines are kept. A kept list older than
   the stale limit is not shown: the page says it is reading instead. */
const GG_WATCH_KEY = 'desk_gg_watch_v1';
function ggWatchKept(nowMs) {
  try {
    const o = JSON.parse(localStorage.getItem(GG_WATCH_KEY) || 'null'), w = o && o.v === 1 ? o.watch : null, at = w ? Date.parse(w.at) : NaN;
    if (w && w.state === 'ok' && Array.isArray(w.alerts) && Number.isFinite(at) && at <= nowMs + 300000 && nowMs - at <= LAYERS_NEWS.staleMin * 60000) return w;
  } catch { /* storage blocked, or not this page's JSON */ }
  return null;
}
function ggWatchKeep(w) {
  const kept = { state: w.state, at: w.at, today: w.today, days: w.days, read: w.read, feeds: Array.isArray(w.feeds) ? w.feeds.slice(0, 12) : [], alerts: w.alerts.slice(0, LAYERS_NEWS.max) };
  try { localStorage.setItem(GG_WATCH_KEY, JSON.stringify({ v: 1, watch: kept })); } catch { /* storage blocked: the list lives for this page only */ }
}
/* The 3-month VIX's daily closes ({ t, c }), which the daily feed does not carry: fetched once for each scored close
   through the price proxy (live only; the demo input has its own) and attached to the input the panel reads. */
let ggVix3m = null, ggVix3mFor = null, ggVix3mBusy = false;
const GG_ENDS = Object.freeze(['S', 'B']), GG_EVENT_ENDS = Object.freeze(['!', '']);
let ggUid = 0;

/* One fuel gauge as an SVG. `v` the needle in points (−100…+100; null draws the face without a needle), `kind` which
   part of the arc is coloured ('both' every gauge with a reading, 'none' the options tile; 'warn' the two warning
   dials, the event alarm and the news watch, whose needle runs from straight up to the far left only: red on the left
   and GREEN over the middle, where the needle rests while nothing is wrong, so green there means "no trouble" and
   never "buy"; the right half, which the needle never reaches, stays unpainted), `label` its accessible name, `ends` the letters at
   the scale's two ends (S and B; the event alarm has '!' on the left and nothing on the right). `o.read` is the
   gauge's own reading, shown in a window at the foot of the face, over the needle's foot (the needle's tip and most
   of its length stay in view at every angle). On a big dial `o.marks` ([needle, words] for each step of the gauge's
   own scale, in two rows so neighbours never touch) replace the points, `o.face` names the face, and `o.id` keeps
   the clip's id apart from the panel's own dials. */
function ggFan(S, v, kind, label, ends = GG_ENDS, o = {}) {
  const big = S > 300, id = o.id || 'ggClip' + (++ggUid);
  const read = o.read == null || o.read === '' ? null : String(o.read), marks = big && Array.isArray(o.marks) ? o.marks.slice().sort((a, b) => a[0] - b[0]) : null;
  const pad = big ? 8 : 5, cx = S / 2, R = (S / 2 - pad) / Math.sin(ggRad(GG_SIDE)), cy = pad + R;
  const pt = (r, deg) => [cx + r * Math.sin(ggRad(deg)), cy - r * Math.cos(ggRad(deg))];
  const deg = x => x / 100 * GG_SWEEP;
  const [ax, ay] = pt(R, -GG_SIDE), [bx, by] = pt(R, GG_SIDE), [dx, dy] = pt(R * 0.3, -GG_SIDE), [ex, ey] = pt(R * 0.3, GG_SIDE);
  const H = dy + pad + (big ? 3 : 2);
  const shape = 'M' + ggF(dx) + ' ' + ggF(dy) + ' L' + ggF(ax) + ' ' + ggF(ay) + ' A' + ggF(R) + ' ' + ggF(R) + ' 0 0 1 ' + ggF(bx) + ' ' + ggF(by) + ' L' + ggF(ex) + ' ' + ggF(ey) + ' Z';
  /* a large dial's words, written round the top outside the rim (`o.words`, [needle, word] pairs: one for each side),
     each centred over the needle position it names; the side the needle leans to is lit */
  const say = big && Array.isArray(o.words) && o.words.length ? o.words : null, sayR = R + 11;
  const top = say ? Math.ceil(sayR + GG_SAY_PX - cy) + 3 : 0;
  const svg = svgEl('svg', { viewBox: '0 ' + (-top) + ' ' + S + ' ' + ggF(H + top), width: S, height: ggF(H + top), role: 'img', 'aria-label': label, class: 'gg-fan' + (big ? ' gg-fan--big' : '') });
  const add = (tag, attrs, text) => { const n = svgEl(tag, attrs); if (text !== undefined) n.textContent = text; svg.appendChild(n); return n; };
  const rim = big ? 7 : 4.5;
  add('path', { d: shape, class: 'gg-face', 'stroke-width': rim });
  const clip = add('clipPath', { id });
  clip.appendChild(svgEl('path', { d: shape }));

  /* the painted band: seven shades, deep red on the left to deep green on the right */
  const rb = R - (big ? 18 : 10), bw = big ? 7 : 4, Z = LAYERS_GAUGES.zones;
  for (let i = 0; i < 7; i++) {
    const a = Z[i], b = Z[i + 1], red = i < 3, green = i > 3;
    const warn = kind === 'warn', on = (red && (kind === 'both' || warn)) || (green && kind === 'both');
    const [x1, y1] = pt(rb, deg(a) + (a > -100 ? 0.6 : 0)), [x2, y2] = pt(rb, deg(b) - (b < 100 ? 0.6 : 0));
    add('path', { d: 'M' + ggF(x1) + ' ' + ggF(y1) + ' A' + ggF(rb) + ' ' + ggF(rb) + ' 0 0 1 ' + ggF(x2) + ' ' + ggF(y2), class: 'gg-band gg-z' + (on ? i : warn && i === 3 ? 'c' : 'n'), 'stroke-width': bw });
  }
  /* the ticks: the big dial one every 5 points (longer at the 10s, bold at the 20s), a small one every 10 */
  const rt = rb - bw / 2 - (big ? 5 : 3), lM = big ? 22 : 10;
  for (let x = -100; x <= 100; x += big ? 5 : 10) {
    const ab = Math.abs(x), end = ab === 100 || ab === 0;
    const k = big ? (ab % 20 === 0 ? 3 : ab % 10 === 0 ? 2 : 1) : (ab % 100 === 0 ? 3 : ab % 50 === 0 ? 2 : 1);
    const len = k === 3 ? lM * (end ? 1 : 0.86) : k === 2 ? lM * 0.6 : lM * 0.36;
    const w = k === 3 ? (end ? (big ? 5 : 2.6) : (big ? 3 : 2)) : k === 2 ? (big ? 1.8 : 1.5) : (big ? 1.1 : 0.9);
    const [x1, y1] = pt(rt, deg(x)), [x2, y2] = pt(rt - len, deg(x));
    add('line', { x1: ggF(x1), y1: ggF(y1), x2: ggF(x2), y2: ggF(y2), class: k === 1 ? 'gg-tick gg-tick--minor' : 'gg-tick', 'stroke-width': w });
  }
  const text = (r, at, str, cls, size) => { const [tx, ty] = pt(r, at); add('text', { x: ggF(tx), y: ggF(ty), class: 'gg-t ' + cls, 'font-size': size }, str); };
  /* the end letters: with a reading in the face they stand a little smaller and further out, clear of its window;
     with the scale's own values on a big dial they stand below the outer row */
  const endR = marks ? rt - lM - 82 : rt - lM - (big ? 17 : read ? 5 : 10), endAt = GG_SWEEP + (marks ? 2 : big || !read ? 0 : 4), endSize = marks ? 20 : big ? 28 : read ? 11 : 16;
  if (ends[0]) text(endR, -endAt, ends[0], 'gg-t--s', endSize);
  if (ends[1]) text(endR, endAt, ends[1], 'gg-t--b', endSize);
  add('path', { d: shape, class: 'gg-gloss' });
  if (v != null) {
    const nw = big ? 4.2 : 2.3, tip = cy - (rt - 1);
    const g = add('g', { 'clip-path': 'url(#' + id + ')' });
    const turn = svgEl('g', { transform: 'rotate(' + ggF(deg(Math.max(-100, Math.min(100, v)))) + ' ' + ggF(cx) + ' ' + ggF(cy) + ')', class: 'gg-needle' });
    turn.appendChild(svgEl('polygon', { points: ggF(cx - nw) + ',' + ggF(cy) + ' ' + ggF(cx + nw) + ',' + ggF(cy) + ' ' + ggF(cx + 0.6) + ',' + ggF(tip) + ' ' + ggF(cx - 0.6) + ',' + ggF(tip) }));
    g.appendChild(turn);
  }
  /* the numbers and the face's name are painted OVER the needle, each with a dark edge: most days the needle stands
     near 0, and a needle that hid the 0 would hide the one number the reader looks for */
  /* a gauge's own values: the ends and every second step on an inner row, the others on an outer one, so that two
     neighbours never share a line however wide they print */
  if (marks) marks.forEach((m, i) => {
    const end = Math.abs(m[0]) === 100, r = rt - lM - (i % 2 ? 14 : 50), at = deg(m[0]) * (end ? 0.93 : 1), str = String(m[1]);
    text(r, at, str, 'gg-t--over gg-t--mark ' + (m[0] === 0 ? 'gg-t--zero' : 'gg-t--num'), 13);
    /* "max" beside the dial's highest number and "min" beside its lowest, on the number's outer side (`o.max`,
       `o.min`: those numbers' needle positions) */
    if (end && (m[0] === o.max || m[0] === o.min)) { const [tx, ty] = pt(r, at), side = m[0] < 0 ? -1 : 1;
      add('text', { x: ggF(tx + side * (str.length * 13 * 0.6 / 2 + 5 + 13)), y: ggF(ty), class: 'gg-t gg-t--over gg-max gg-max--' + (side < 0 ? 'short' : 'buy'), 'font-size': 10 }, m[0] === o.max ? 'MAX' : 'MIN'); }
  });
  else if (big) {
    for (const x of [-80, -60, -40, -20, 0, 20, 40, 60, 80]) text(rt - lM - 15, deg(x), String(Math.abs(x)), 'gg-t--over ' + (x === 0 ? 'gg-t--zero' : 'gg-t--num'), x === 0 ? 19 : 15);
    add('text', { x: ggF(cx), y: ggF(cy - R * 0.46), class: 'gg-t gg-t--over gg-t--face', 'font-size': 13 }, o.face || 'S&P 500');
  }
  if (read) {
    /* the window: as wide as its reading (a long one in smaller figures), its foot just above the bottom rim */
    const n = read.length, fs = big ? (n <= 5 ? 30 : n === 6 ? 26 : 22) : n <= 4 ? 16 : n === 5 ? 15 : n === 6 ? 13 : n === 7 ? 11.5 : 10.5;
    const w = n * fs * 0.6 + (big ? 22 : 6), h = big ? 40 : 14.5, y0 = dy - rim / 2 - (big ? 5 : 6) - h;
    add('rect', { x: ggF(cx - w / 2), y: ggF(y0), width: ggF(w), height: ggF(h), rx: big ? 6 : 3, class: 'gg-win' });
    add('text', { x: ggF(cx), y: ggF(y0 + h / 2 + (big ? 1 : 0.5)), class: 'gg-t gg-val', 'font-size': fs }, read);
  }
  add('path', { d: 'M' + ggF(dx) + ' ' + ggF(dy) + ' L' + ggF(ex) + ' ' + ggF(ey), class: 'gg-rim', 'stroke-width': rim });
  if (say) {
    const defs = add('defs', {}), Z = LAYERS_GAUGES.zones;
    say.forEach((w, i) => {
      const str = String(w[1]).toUpperCase(), half = (str.length * GG_SAY_PX * 0.85 / 2 + 14) / sayR / Math.PI * 180, a = deg(w[0]);
      const [x1, y1] = pt(sayR, a - half), [x2, y2] = pt(sayR, a + half), pid = id + 'Say' + i;
      const tone = w[0] < 0 ? 'short' : 'buy', on = v != null && (w[0] < 0 ? v < Z[3] : v > Z[4]);
      defs.appendChild(svgEl('path', { id: pid, d: 'M' + ggF(x1) + ' ' + ggF(y1) + ' A' + ggF(sayR) + ' ' + ggF(sayR) + ' 0 0 1 ' + ggF(x2) + ' ' + ggF(y2) }));
      const t = add('text', { class: 'gg-say gg-say--' + tone + (on ? ' is-on' : ''), 'font-size': GG_SAY_PX, 'data-at': w[0] });
      const tp = svgEl('textPath', { href: '#' + pid, startOffset: '50%' });
      tp.textContent = str;
      t.appendChild(tp);
    });
  }
  return svg;
}
const GG_SAY_PX = 13;   /* the size of a large dial's two words, in the dial's own units */

/* A gauge's scale in a sentence, for its tooltip and its accessible name: where the needle stands at S, 0 and B. */
function ggScaleWords(d) {
  const at = n => { const p = d.scale.find(r => r[1] === n); return p ? layersGaugeText(d.k, p[0]) : '—'; };
  return 'S at ' + at(-100) + ', 0 at ' + at(0) + ', B at ' + at(100);
}
/* The one label of every tile: what the gauge counts for in the big needle right now (layersGaugeCounts), in the
   colour of the way it feeds, which is the way its needle leans whenever it counts; grey when it adds nothing. */
function ggCountsChip(c) {
  c = c || layersGaugeCounts(null);
  return el('span', 'gg-w gg-w--' + c.tone, c.text);
}
/* A small dial (its reading is inside it) over its one label. */
function ggDial(fan, chip) {
  const row = el('div', 'gg-dial');
  row.append(fan, chip);
  return row;
}
/* The dial itself is the button that opens the gauge's detail (owner 2026-12-27: "when I click on the gauge, I need
   details of where all the indicators and the sources ... Line by line list"); a click anywhere on its tile presses it. */
function ggOpener(fan, k, name) {
  const b = el('button', 'gg-open');
  b.type = 'button'; b.dataset.open = k;
  b.setAttribute('aria-haspopup', 'dialog');
  b.setAttribute('aria-label', name + ': show its readings and sources, line by line');
  b.appendChild(fan);
  return b;
}
/* The dial's two words on the panel's own small gauges (the owner, 2026-12-28: "I'm not seeing the words on the gauges
   like greed and fear. It should show up even on the smaller gauges on the panel."): the same words as on the large
   dial (`layersGaugeSay`), one over each half, the side the needle leans to in the full shade. A dial with no words
   (the news watch, the options tile) keeps the empty row, so every dial of a row stands at one height. */
function ggSayRow(k, v) {
  const row = el('div', 'gg-sayrow'), words = k ? layersGaugeSay(k).words : [], Z = LAYERS_GAUGES.zones;
  row.setAttribute('aria-hidden', 'true');   /* a legend for the eye: read aloud, two bare words would pass for the reading, which the dial's own label gives */
  for (const at of [-50, 50]) {
    const w = words.find(x => x[0] === at), on = !!w && v != null && (at < 0 ? v < Z[3] : v > Z[4]);
    const s = el('span', 'gg-sayw gg-sayw--' + (at < 0 ? 'short' : 'buy') + (on ? ' is-on' : ''), w ? w[1] : '');
    s.dataset.at = String(at);
    row.appendChild(s);
  }
  return row;
}
function ggTile(g) {
  const d = LAYERS_GAUGES.list.find(x => x.k === g.k), box = el('div', 'gg-tile');
  const old = ggData && (ggData.stale || []).find(x => x.k === g.k);
  const lean = g.needle == null ? 'no reading' : g.needle === 0 ? 'needle at 0' : 'needle ' + ggSign(g.needle) + ' of 100, toward ' + (g.needle > 0 ? 'B (buy)' : 'S (short)');
  box.dataset.k = g.k;
  box.dataset.needle = g.needle == null ? '' : String(g.needle);
  box.title = g.name + ': ' + ggScaleWords(d) + '. Click for its readings and sources.';
  box.dataset.lean = g.needle == null ? '' : g.why === d.why.buy ? 'buy' : g.why === d.why.short ? 'short' : 'flat';
  box.append(el('h4', 'gg-name', g.name), el('p', 'gg-why', g.why || 'No reading today.'), ggSayRow(g.k, g.needle),
    ggDial(ggOpener(ggFan(GG_SMALL, g.needle, 'both', g.name + ': ' + g.text + ', ' + lean + (g.why ? '. ' + g.why : ''), GG_ENDS, { read: g.text }), g.k, g.name), ggCountsChip(g.counts)),
    el('div', 'gg-unit', old ? 'stale: last reading ' + lyDay(old.d) : g.unit));
  return box;
}
function ggEventTile(d) {
  const ev = d.events, box = el('div', 'gg-tile gg-tile--event');
  const lean = ev.needle == null ? 'no reading' : ev.needle === 0 ? 'needle at 0, calm' : 'needle ' + ggSign(ev.needle) + ' of 100, toward alarm';
  box.dataset.k = 'events';
  box.dataset.needle = ev.needle == null ? '' : String(ev.needle);
  box.dataset.level = ev.level == null ? '' : String(ev.level);
  box.title = GG_EVENT.name + ': the VIX divided by its 3-month version. Above ' + LAYERS_GAUGES.events.alarm.toFixed(2) + ' the alarm is on and the big needle is held at Lean buy. Click for its readings and sources.';
  box.dataset.held = d.held ? '1' : '';
  box.append(el('h4', 'gg-name', GG_EVENT.name), el('p', 'gg-why', ev.why || 'No 3-month VIX for this close.'), ggSayRow('events', ev.needle),
    ggDial(ggOpener(ggFan(GG_SMALL, ev.needle, 'warn', GG_EVENT.name + ': ' + ev.text + ', ' + lean + (ev.why ? '. ' + ev.why : ''), GG_EVENT_ENDS, { read: ev.text }), 'events', GG_EVENT.name), ggCountsChip(d.cap)),
    el('div', 'gg-unit', GG_EVENT.unit));
  return box;
}
function ggNewsTile(w) {
  const off = w.state === 'off', box = el('div', 'gg-tile gg-tile--news' + (w.level == null ? ' gg-tile--shadow' : ''));
  const lean = w.level == null ? 'no needle' : w.level === 0 ? 'needle at 0, quiet' : 'needle ' + ggSign(w.needle) + ' of 100, toward alarm';
  const label = GG_NEWS.name + ': ' + (w.on ? w.text + (w.alerts.length === 1 ? ' event listed' : ' events listed') : off ? 'not connected' : 'no reading') + ', ' + lean + '. ' + w.why;
  box.dataset.k = 'news';
  box.dataset.state = w.state;
  box.dataset.level = w.level == null ? '' : String(w.level);
  box.dataset.needle = w.needle == null ? '' : String(w.needle);
  box.title = GG_NEWS.name + ': a watch on world, US and sector headlines for events under way or dated in the next 7 days. ' + (off ? 'Not connected yet, so it has no needle.' : 'It warns only and moves no needle. Click for the list and its sources.');
  const chip = ggCountsChip();
  const fan = ggFan(GG_SMALL, w.needle, w.level == null ? 'none' : 'warn', label, w.level == null ? undefined : GG_NEWS_ENDS, { read: w.text });
  const unit = !w.on ? (off ? GG_NEWS.unit : 'world, US and sectors') : 'World ' + w.counts.world + ' · US ' + w.counts.us + ' · Sector ' + w.counts.sector;
  box.append(el('h4', 'gg-name', GG_NEWS.name), el('p', 'gg-why', w.why), ggSayRow('news', w.needle), ggDial(off ? fan : ggOpener(fan, 'news', GG_NEWS.name), chip), el('div', 'gg-unit', unit));
  return box;
}
/* The alert line across the top of the panel: whatever the news watch lists, dangers first, so it is read before any
   gauge ("so I can see anything before I pull the trigger on any trade"). One button; it opens the whole list. */
/* The alert line is a ticker (the owner, 2026-12-28: "I'd like this to be turned into a scroll. Scroll slowly so I can
   read all of the news. You don't have to say plus, whatever, at the right side."): EVERY event of the reading runs
   across the line at one slow, constant speed, and loops; nothing is counted off at the right. It ALWAYS moves, a list
   short enough to fit too (the owner, 2026-12-28, of a line of three that stood still: "I'm not seeing the top news
   for today scrolling, which you should"); it holds still only under the pointer or the keyboard's focus, and with
   reduced motion it wraps instead. A click anywhere on the line opens the list with each event's headline and source. */
const GG_TICK_PX_S = 40;        /* pixels a second: a headline takes about ten seconds to pass a point (code.TRADE's, not ruled) */
const GG_TICK_NEWS = 6, GG_STILL_NEWS = 2, GG_TURN_PX = 40;         /* today's headlines that follow the events on the line (code.TRADE's, not ruled) */
let ggAlertSig = '', ggAlertEv = '', ggAlertWatch = null;
let ggWatchDrawn = '';      /* the news watch's state and level as the dials last showed them */
const ggWatchKey = w => w.state + '|' + w.level;
let ggAlertLate = false;   /* newer headlines are waiting for the pass now on the line to end */
/* Today's headlines for the line (the owner, 2026-12-28: "I'm not seeing the top news for today scrolling, which you
   should"; read by the coordinator as today's headlines running after the threats). They are the News panel's own
   rows, newest first as it lists them, dated today on the Pacific calendar, six at most (so the events come round
   again within about a minute and a half). None while a topic search is in force (those rows answer the search, not
   the day), and none in live mode from a row with no date. They are headlines, not threats: each wears its source's
   name in plain ink, after a "Today's headlines" mark. The reading and the six are not ruled. */
function ggHeadlines(max = GG_TICK_NEWS) {
  if (typeof DESK === 'undefined' || !DESK.data || !Array.isArray(DESK.data.news) || DESK.data.newsTopic) return [];
  const today = ptDateKey(new Date()), out = [];
  for (const n of DESK.data.news) {
    if (!n || !n.h) continue;
    const d = n.ts ? new Date(n.ts) : null;
    if (d ? isNaN(d.getTime()) || ptDateKey(d) !== today : DESK.mode !== 'demo') continue;
    /* no source named: the headline alone, under the tag every headline has. The link (the list's, never the line's) only when it is an https one, as an event's is */
    out.push({ src: String(n.src || ''), what: String(n.h), t: typeof n.t === 'string' ? n.t : '', url: typeof n.url === 'string' && /^https:\/\/[^\s]+$/.test(n.url) ? n.url : null });
    if (out.length >= max) break;
  }
  return out;
}
function ggAlertRun(alerts, copy, news) {
  const run = el('span', 'gg-alert-run');
  if (copy) run.setAttribute('aria-hidden', 'true');   /* the second copy only closes the loop: readers and tests read the first */
  for (const a of alerts) {
    const it = el('span', 'gg-alert-it' + (a.threat ? ' gg-alert-it--threat' : ''));
    it.append(el('b', '', a.whenWord), ' ' + a.what);
    run.appendChild(it);
  }
  if (news && news.length) {
    if (alerts.length) run.appendChild(el('span', 'gg-alert-sep', 'Today\u2019s headlines'));   /* where the events end: what follows is news, not a threat */
    for (const [i, n] of news.entries()) {
      /* a still line (reduced motion) wraps onto the page, so it shows the first GG_STILL_NEWS headlines only (styles); the News panel has them all */
      const it = el('span', 'gg-alert-hl' + (i >= GG_STILL_NEWS ? ' gg-alert-hl--more' : ''));
      it.append(...(n.src ? [el('b', '', n.src), ' ' + n.what] : [n.what]));
      run.appendChild(it);
    }
  }
  return run;
}
/* The News panel has new rows, or (`turn`) the Pacific date turned or a pass on the line came round: the line takes
   today's headlines from the News panel. This runs at every refresh of that panel, so it draws ONLY the line: no dial
   is built again and an open list is left as it is, with whatever is focused or selected in it. The one exception
   is a reading that has passed its two hours since the dials were drawn (`ggWatchDrawn`): the whole panel is then
   drawn again, as after a reply of the news watch, so the News watch dial and the line never disagree. If the line's
   button was replaced under a list opened from it, that list gets its way back (to the new button, or to the dial). */
function ggNewsLanded(turn) {
  const bar = document.getElementById('ggAlert');
  if (!ggData || !bar) return;
  const w = ggWatchModel();
  if (ggWatchKey(w) !== ggWatchDrawn) { ggRedraw(); return; }
  const was = bar.querySelector('.gg-alert-btn');
  ggPaintAlert(w, turn === true);
  if (ggOpen === 'news' && bar.querySelector('.gg-alert-btn') !== was) ggDetailRebind();   /* wherever it was opened from: the line can be the way back for a list opened from a dial that lost its button */
}
function ggRedraw() {
  /* a dial's button under the keyboard is drawn anew with every dial: the focus goes to its successor, not to the page */
  const held = document.activeElement, key = held && held.classList && held.classList.contains('gg-open') && held.closest('#gaugesPanel') ? held.dataset.open : null;
  const body = document.getElementById('ggDetailBody'), at = body && held && body.contains(held) && held.getAttribute ? held.getAttribute('href') : null;
  renderGauges();
  const next = key && !held.isConnected ? document.querySelector('#gaugesPanel .gg-open[data-open="' + key + '"]') : null;
  if (next) next.focus({ preventScroll: true });
  if (ggOpen && (ggOpen !== 'news' || ggDetailFill('news', ggOpenList))) {
    /* the news list was filled again: a headline's link under the keyboard hands the focus to the same link in the new list */
    const link = at ? [...body.querySelectorAll('a[href]')].find(a => a.getAttribute('href') === at) : null;
    if (link) link.focus({ preventScroll: true });
    ggDetailRebind();
  }
}
/* The pass on the line has come round: headlines that arrived during it go on now, at the start of the next pass.
   A real turn finds the line at its start, give or take a late frame (`GG_TURN_PX`, a second of travel). The browser
   also reports a turn in the MIDDLE of a pass when the pass's length changes under it (the window resized, so
   `ggAlertFit` set another duration): that is none, and the rows go on waiting for a real one. */
function ggAlertTurn() {
  if (!ggAlertLate) return;
  const track = document.querySelector('#ggAlert .gg-alert-track'), run = track && track.firstElementChild;
  if (!run || track.parentNode.getBoundingClientRect().left - run.getBoundingClientRect().left > GG_TURN_PX) return;
  ggNewsLanded(true);
}
function ggAlertFit() {
  const bar = document.getElementById('ggAlert'), view = bar && bar.querySelector('.gg-alert-view'), track = view && view.firstElementChild, run = track && track.firstElementChild;
  if (!run) return;
  /* It ALWAYS runs (the owner, 2026-12-28, of three events that fitted and stood still: "I'm not seeing the top news
     for today scrolling, which you should"). A copy of the list is at least as wide as the line (`--gg-run-min`), so a
     short list crosses the line and comes round again with no second copy of itself in sight. */
  const min = view.clientWidth + 'px';
  if (track.style.getPropertyValue('--gg-run-min') !== min) track.style.setProperty('--gg-run-min', min);
  const w = run.getBoundingClientRect().width, secs = Math.max(8, w / GG_TICK_PX_S).toFixed(1) + 's';
  /* reduced motion: nothing moves, the events wrap (styles), and the flag says so */
  const flag = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches ? '0' : '1';
  if (bar.dataset.scroll !== flag) bar.dataset.scroll = flag;
  if (track.style.getPropertyValue('--gg-tick-s') !== secs) track.style.setProperty('--gg-tick-s', secs);   /* one copy's width at the fixed speed: a longer list takes longer, never runs faster */
  /* a line stopped by reduced motion has no pass to end: headlines that were waiting for one go on now (last, so
     that what this drew is not measured again above) */
  if (flag === '0' && ggAlertLate) ggAlertTurn();
}
function ggPaintAlert(w, turn) {
  const bar = document.getElementById('ggAlert');
  if (!bar) return;
  /* a list of events, or, with the watch on and nothing listed, today's headlines alone; never headlines where the
     watch has no list that counts (off, too old, or failed with nothing kept) and the line has to say that instead.
     A request that failed while a list under two hours old is kept leaves that list standing, quiet or not, and the
     news watch's own list says the last request failed. */
  const events = w.on && !w.stale && w.alerts.length > 0, news = w.on && !w.stale ? ggHeadlines() : [];
  const show = events || news.length > 0, say = show ? null : w.line;
  const held = bar.contains(document.activeElement);   /* the keyboard is on the line: a button drawn anew takes the focus over, so it is not dropped */
  bar.hidden = !show && !say;
  bar.dataset.level = events ? String(w.level) : show ? '0' : '';
  bar.dataset.state = show ? 'list' : say ? say.kind : '';
  if (!show) { ggAlertSig = ggAlertEv = ''; ggAlertLate = false; delete bar.dataset.scroll; if (ggAlertWatch) ggAlertWatch.disconnect(); }
  if (!show && !say) {   /* nothing to show: the line goes, and a keyboard that was on it moves to the news watch's own dial, not to the page */
    bar.replaceChildren();
    const dial = held ? document.querySelector('#gaugesPanel .gg-tile[data-k="news"] .gg-open') : null;
    if (dial) dial.focus({ preventScroll: true });
    return;
  }
  const btn = el('button', 'gg-alert-btn');
  btn.type = 'button'; btn.dataset.open = 'news';
  btn.setAttribute('aria-haspopup', 'dialog');
  if (say) {   /* no list to show: the line says why (reading now, failed, too old) and never goes blank, which would read as "no threats" */
    btn.append(el('span', 'gg-w gg-w--zero', GG_NEWS.name), el('span', 'gg-alert-list gg-alert-list--say', say.text), ...(say.kind === 'wait' ? [] : [el('span', 'gg-alert-more', 'see why')]));
    bar.replaceChildren(btn);
    if (held) btn.focus({ preventScroll: true });
    return;
  }
  /* the same events as on the line already: leave it running. A redraw of the panel must not send the ticker back to its start. */
  const ev = JSON.stringify([w.level, w.threats, w.alerts.map(a => [a.whenWord, a.what, !!a.threat])]), sig = ev + JSON.stringify(news);
  const old = bar.querySelector('.gg-alert-track');
  if (sig === ggAlertSig && old) { ggAlertLate = false; ggAlertFit(); return; }   /* the line says just this: nothing is waiting */
  /* Only the headlines changed, which the News panel's own refresh does many times a day. The line's text NEVER changes
     in the middle of a pass: the newer headlines wait (`ggAlertLate`) until the pass comes round (`ggAlertTurn`, on the
     track's `animationiteration`) and go on at the start of the next one, so what is being read, moving or held under a
     pointer, stays as it is, the line is never sent back to its start for a headline, and the newest one is not put
     on behind the reader's back. This holds for as long as the line is held still (a pointer on it, or the keyboard):
     a reader's text is not changed under them. Headlines that leave for a topic search wait the same way, while a
     line left with nothing to show goes at once. The ONE change that does not wait is the Pacific date turning
     (`retickNewsDate` passes `turn`): a row of yesterday never stays under "Today's headlines". The button stays, and the keyboard's focus with it. A line that is not under way
     (still holding at its start, or standing still under reduced motion) takes them at once. New EVENTS do not wait:
     they start the line afresh, so a new danger is read first. */
  if (ev === ggAlertEv && old && old.firstElementChild) {
    const view = old.parentNode, under = view.getBoundingClientRect().left - old.firstElementChild.getBoundingClientRect().left > 0.5;   /* a pass is under way */
    if (under && !turn) { ggAlertLate = true; return; }
    ggAlertSig = sig; ggAlertLate = false;
    old.replaceChildren(ggAlertRun(w.alerts, false, news), ggAlertRun(w.alerts, true, news));
    ggAlertFit();
    /* the new list is another width, so a pass takes another time: a line past its hold starts this pass at its start.
       That is where it is when a pass has just ended; the date's turn, once a day, sends it there. */
    const anim = typeof old.getAnimations === 'function' ? old.getAnimations()[0] : null, t = anim && anim.effect && anim.effect.getComputedTiming();
    if (t && typeof anim.currentTime === 'number' && anim.currentTime > t.delay) anim.currentTime = t.delay;
    if (ggAlertWatch) { ggAlertWatch.disconnect(); ggAlertWatch.observe(view); ggAlertWatch.observe(old.firstElementChild); }
    return;
  }
  ggAlertSig = sig; ggAlertEv = ev; ggAlertLate = false;
  const view = el('span', 'gg-alert-view'), track = el('span', 'gg-alert-track');
  btn.title = 'Open the news as a list: every threat, event and headline of today, one after another';   /* (a line that only says the watch has no list keeps its "see why" and opens the write-up) */
  track.append(ggAlertRun(w.alerts, false, news), ggAlertRun(w.alerts, true, news));
  track.addEventListener('animationiteration', ggAlertTurn);
  view.appendChild(track);
  btn.append(el('span', 'gg-w ' + (!events ? 'gg-w--zero' : w.level === 2 ? 'gg-w--alarm' : 'gg-w--short'), !events ? 'Headlines' : w.level === 2 ? (w.threats === 1 ? 'Threat' : w.threats + ' threats') : 'Events ahead'), view);
  bar.replaceChildren(btn);
  if (held) btn.focus({ preventScroll: true });
  ggAlertFit();
  if (typeof ResizeObserver === 'function') {   /* the window's width, or the font arriving, changes whether it fits */
    /* on the next frame, never inside the observer's own delivery: what ggAlertFit sets can change a size it watches
       (reduced motion wraps the events), and the browser reports that as a "ResizeObserver loop" page error */
    if (!ggAlertWatch) ggAlertWatch = new ResizeObserver(() => requestAnimationFrame(ggAlertFit));
    ggAlertWatch.disconnect(); ggAlertWatch.observe(view); ggAlertWatch.observe(track.firstElementChild);
  }
}
function ggShadowTile() {
  const box = el('div', 'gg-tile gg-tile--shadow');
  box.dataset.k = 'options';
  box.title = GG_SHADOW.name + ': read by the options feed, with no measured record yet, so it has no needle and no weight.';
  box.append(el('h4', 'gg-name', GG_SHADOW.name), el('p', 'gg-why', GG_SHADOW.why), ggSayRow(null, null),
    ggDial(ggFan(GG_SMALL, null, 'none', GG_SHADOW.name + ': in shadow, no needle', GG_ENDS, { read: GG_SHADOW.text }), ggCountsChip()),
    el('div', 'gg-unit', GG_SHADOW.unit));
  return box;
}
const ggPct = v => fmtPct(v).replace(/\.(\d)\d%$/, '.$1%');   /* the record's own one decimal */
function ggRecord(d) {
  const r = d.record, short = d.recordZone < 3, wrap = el('div', 'gg-rec');
  const cell = (k, v) => { const c = el('div', 'gg-rec-cell'); c.append(el('span', 'gg-rec-k', k), el('b', 'gg-rec-v', v)); wrap.appendChild(c); };
  cell('S&P rose over a month', r.up + '%');
  cell('Average', ggPct(r.avg));
  cell(short ? 'A short, 5% stop' : 'A buy, 7% stop', r.trade[0] + '% · ' + ggPct(r.trade[1]));
  cell('Stop was hit', r.trade[2] + '%');
  if (short && r.sinceTrade) cell('Since 2010, a short', r.sinceTrade[0] + '% · ' + ggPct(r.sinceTrade[1]));
  else cell('Since 2010', r.since[0] + '% · ' + ggPct(r.since[1]));
  return wrap;
}
function ggBar(name, v, cls) {
  const track = el('span', 'gg-track'), fill = el('i', 'gg-fill ' + cls);
  fill.style.width = Math.max(0, Math.min(100, v || 0)) + '%';
  track.appendChild(fill);
  return [el('span', 'gg-bar-k', name), track, el('span', 'gg-bar-v', v == null ? '—' : String(v))];
}

/* One line for each reading left out because it is too old: its own date, and that it is not counted. */
function ggStaleWords(d) {
  return (d.stale || []).map(x => { const p = el('p', 'gg-words gg-stale'); p.dataset.k = x.k;
    p.append(el('b', '', x.name + ' is STALE:'), ' its last reading is from ' + lyDay(x.d) + ', more than ' + LAYERS_GAUGES.fgStaleDays + ' days before this close, so it is left out and not counted.'); return p; });
}
function renderGauges() {
  const d = ggData, big = document.getElementById('ggBig'), side = document.getElementById('ggSide'), rows = document.getElementById('ggRows');
  if (!d || !big || !side || !rows) return;
  ggUid = 0;
  const has = d.big != null, tone = !has || d.zone === 3 ? 'flat' : d.zone > 3 ? 'buy' : 'short';
  const bigLabel = has ? 'Buy or short: ' + ggSign(d.big) + ' of 100, ' + d.word + (d.held ? ', held by the event alarm' : '') : 'Buy or short: no reading';
  const read = el('div', 'gg-read', has ? ggSign(d.big) : '—');
  read.id = 'ggRead';
  if (has) read.appendChild(el('small', '', ' of 100'));
  const word = el('span', 'gg-chip gg-chip--' + tone, has ? d.word : 'No reading');
  word.id = 'ggWord';
  big.replaceChildren(el('div', 'gg-cap', 'Buy or short'), ggOpener(ggFan(GG_BIG, d.big, 'both', bigLabel), 'big', 'Buy or short'), read, word);
  if (d.held) { const h = el('div', 'gg-held', 'Held by the event alarm'); h.id = 'ggHeld'; big.appendChild(h); }
  big.dataset.held = d.held ? '1' : '';
  big.dataset.big = has ? String(d.big) : '';
  big.dataset.zone = has ? String(d.zone) : '';

  /* under the gauges, one strip: the sum in words and bars, the shade's record, what the record says */
  const sum = el('p', 'gg-sum'), how = el('div', 'gg-how'), says = el('div', 'gg-says');
  if (has) {
    sum.append('The big needle is ', el('b', '', 'buy side ' + d.buy), ' minus ', el('b', '', 'short side ' + d.short), d.held ? ', held at ' + ggSign(d.big) + ' by the event alarm. In points' : ', in points', ', not a percent chance: S is −100, B is +100.');
  } else {
    sum.textContent = 'The big needle cannot be read today: ' + (d.missing.length ? d.missing.join(', ') + (d.missing.length > 1 ? ' are' : ' is') + ' not available.' : 'its readings are not available.');
  }
  const bars = el('div', 'gg-bars');
  bars.append(...ggBar('Buy side', d.buy, 'gg-fill--buy'), ...ggBar('Short side', d.short, 'gg-fill--short'));
  how.append(sum, bars);
  if (has) {
    const r = d.record, words = el('p', 'gg-words');
    words.append(el('b', '', r.days.toLocaleString('en-US') + ' days like this in ' + r.spells + (r.spells === 1 ? ' spell' : ' spells') + ' since 1993.'), ' ' + d.note);
    says.append(words);
    const ev = d.events, E = LAYERS_GAUGES_RECORD.events, since = E.from.slice(0, 4);
    if (ev.level === 2) {
      const p = el('p', 'gg-words gg-alarm'), on = d.held ? E.buyOn : E.on, off = d.held ? E.buyOff : E.off;
      p.append(el('b', '', d.held ? 'Held at Lean buy.' : 'The event alarm is on.'), (d.held ? ' Fear alone would read ' + ggSign(d.sum) + ' (' + d.sumWord + '), but the event alarm is on: the' : ' The') + ' VIX is ' + ev.text + ' times its 3-month version, so the market is pricing trouble now. '
        + (d.held ? 'On buy days like this' : 'On days like this') + ' since ' + since + ' the S&P 500 fell 10% or more within a month ' + on.fell10 + '% of the time, against ' + off.fell10 + '% with the alarm off.');
      says.append(p);
    }
    if (d.missing.length) says.append(el('p', 'gg-words', d.missing.join(', ') + (d.missing.length > 1 ? ' are' : ' is') + ' not available today: the big needle is read on the others.'));
  }
  says.append(...ggStaleWords(d));
  side.replaceChildren(how, ...(has ? [ggRecord(d)] : []), ...(says.childNodes.length ? [says] : []));

  /* the small gauges, in the rules' own groups; the groups flow side by side as far as the panel is wide */
  const groups = [];
  let at = 0;
  for (const [name, n] of LAYERS_GAUGES.groups) { groups.push([name, d.list.slice(at, at + n).map(ggTile)]); at += n; }
  groups.push([GG_SHADOW_GROUP, [ggShadowTile()]]);
  const rowOf = (list, cls) => {
    const row = el('div', 'gg-row ' + cls);
    for (const [name, tiles] of list) {
      const grp = el('div', 'gg-grp'), box = el('div', 'gg-tiles');
      grp.style.setProperty('--gg-n', String(tiles.length));
      box.append(...tiles);
      grp.append(el('h3', 'gg-grp-h', name), box);
      row.appendChild(grp);
    }
    return row;
  };
  /* the event alarm leads the second row, right beside the big gauge it can hold */
  const watch = ggWatchModel();
  ggWatchDrawn = ggWatchKey(watch);
  rows.replaceChildren(rowOf(groups.slice(0, 2), 'gg-row--1'), rowOf([[GG_EVENTS_GROUP, [ggEventTile(d), ggNewsTile(watch)]], ...groups.slice(2)], 'gg-row--2'));
  ggPaintAlert(watch);
}

/* Called with every NEW scored input and that day's breadth (demo once; live once per new session, with `live` set:
   only then is the 3-month VIX asked for). */
/* The input with the 3-month VIX attached, where the panel has fetched it and the input lacks it (the demo's has it). */
function ggWithEvents(input) {
  return input && input.market && !input.market.vix3m && ggVix3m ? { ...input, market: { ...input.market, vix3m: ggVix3m } } : input;
}
/* Live only: one request for the 3-month VIX per scored close. A failure, or an answer that does not hold that close
   yet, leaves the alarm without a reading (the tile says so and nothing is held) and is asked again every 5 minutes, 12
   times at most; the next close starts over. */
const GG_VIX3M_AGAIN_MS = 5 * 60_000, GG_VIX3M_TRIES = 12;
let ggVix3mTry = { asOf: '', n: 0, timer: 0 };
function ggEventsAgain(input, breadth) {
  if (ggVix3mTry.asOf !== input.asOf) { clearTimeout(ggVix3mTry.timer); ggVix3mTry = { asOf: input.asOf, n: 0, timer: 0 }; }
  if (++ggVix3mTry.n > GG_VIX3M_TRIES) { ggVix3mFor = input.asOf; return; }
  ggVix3mTry.timer = setTimeout(() => { ggVix3mTry.timer = 0; if (ggInput && ggInput[2] === input) ggLoadEvents(input, breadth); }, GG_VIX3M_AGAIN_MS);
}
function ggLoadEvents(input, breadth) {
  if (!input.market || input.market.vix3m || ggVix3mBusy || ggVix3mFor === input.asOf || (ggVix3mTry.timer && ggVix3mTry.asOf === input.asOf) || typeof deskQuote !== 'function') return;
  ggVix3mBusy = true;
  deskQuote('^VIX3M', 'daily').then(out => {
    const s = out && out.ok && out.series;
    if (!s || !Array.isArray(s.t) || !Array.isArray(s.c)) throw new Error((out && out.error) || 'no series');
    ggVix3m = { t: s.t, c: s.c };
    if (s.t.includes(input.asOf)) ggVix3mFor = input.asOf; else ggEventsAgain(input, breadth);
  }).catch(e => { ggEventsAgain(input, breadth); console.warn('Gauges: the 3-month VIX did not load', e && e.message); })
    .finally(() => { ggVix3mBusy = false; if (ggVix3m && ggInput && ggInput[2] === input) ggSetInput(input, breadth, true); });
}
/* Take the server's answer to the news watch: a list replaces the last one; anything else keeps the last list and
   records why, so the tile says what happened instead of going blank. `out` is desk-news's reply, null when the call failed. */
function ggTakeWatch(out) {
  const w = out && out.watch;
  if (w && w.state === 'ok' && Array.isArray(w.alerts)) {
    /* each server instance keeps its own reading, so an answer can be OLDER than the list on screen: the newer one stays */
    if (!(ggWatchGood && Date.parse(w.at) < Date.parse(ggWatchGood.at))) { ggWatchGood = w; ggWatchKeep(w); }
    ggWatchFail = null;
  }
  else ggWatchFail = !out ? 'error' : w && typeof w.state === 'string' ? w.state : 'old';   /* no `watch` in the answer: the function on the server predates it */
  if (!ggData) return;
  ggRedraw();   /* every dial was drawn again, so whichever list is open gets its way back to the new button; the news list also shows the new events */
}
/* Ask the server (live only, and only once the watch's switch is on). A hidden tab waits until it is looked at.
   Each answer sets the one timer for the next request, counted from the reading's own time (layersNewsNext). */
async function ggLoadWatch() {
  if (!DESK_WATCH_LIVE || ggWatchBusy) return;
  if (document.hidden) { document.addEventListener('visibilitychange', function back() { if (document.hidden) return; document.removeEventListener('visibilitychange', back); ggLoadWatch(); }); return; }
  ggWatchBusy = true;
  let out = null;
  try { out = await deskFeed('desk-news', { action: 'watch' }); } catch (e) { console.warn('Gauges: the news watch failed', e && e.message); }
  ggWatchBusy = false;
  const w = out && out.watch;
  setTimeout(ggLoadWatch, layersNewsNext(w, ggWatchAt, Date.now()));
  if (w && w.state === 'ok' && typeof w.at === 'string') ggWatchAt = w.at;
  ggTakeWatch(out);
}
function ggStartWatch() {
  if (ggWatchOn || !DESK_WATCH_LIVE) return;
  ggWatchOn = true;
  if (!ggWatchGood) ggWatchGood = ggWatchKept(Date.now());
  ggLoadWatch();
}
function ggSetInput(input, breadth, live) {
  const sec = document.getElementById('gaugesPanel');
  if (!sec || !input) return;
  const fed = input;
  input = ggWithEvents(input);
  try { ggData = layersGauges(input, breadth); } catch (e) { console.warn('Gauges: the readings failed', e && e.message); return; }
  ggInput = [input, breadth, fed];
  sec.hidden = false;
  if (live) { ggLoadEvents(fed, breadth); ggStartWatch(); }   /* the demo never asks the network: its input has its own 3-month VIX */
  else if (!ggWatchGood) ggWatchGood = layersDemoWatch(Date.now());   /* and its own made-up list of events */
  ggWireDetail();
  renderGauges();
  ggPaintLamp();
  if (ggOpen && ggDetailFill(ggOpen, ggOpenList)) ggDetailRebind();   /* a new close arrived with the list open: it shows the new figures */
}
/* ── A gauge's detail in plain words: what it is, the idea behind it, what its numbers mean (with their dates and
   the needle's arithmetic) and where each number comes from, line by line and numbered (layersGaugeDetail in
   scripts/layers.js gives every line). A `note` line is a sentence on its own, with no figure beside it. ── */
/* The clicked gauge, drawn large at the top of its list (the owner, 2026-12-27: "When I click, can you also show me
   the gauge in more detail?"): the same face and needle, a tick every 5 points, the gauge's OWN values at every step
   of its scale (the big gauge keeps its points), its reading in the window, and beside it where the needle stands,
   the gauge's phrase and its one label. layersGaugeDetail's `dial` gives every figure. */
/* What a click on the NEWS LINE opens (the owner, 2026-12-28, of the News watch's write-up opening there: "can you
   just list all the news?", "I just wanted to see a list of news paragraphs", and of the write-up: "You can show me
   the other one, other places that you click"): the news itself and nothing else, one short paragraph an item, in the
   line's own order. First what the watch listed (each with the headline it came from), then EVERY headline of today in
   the News panel, not the line's first six. No dial and no explanation: those are the News watch dial's own click.
   A watch that loses its list while this is open (a failed reading, a list grown too old) says so first, in the
   line's own words, and today's headlines still follow: in a list its words stay in view above them, which they could
   not on a line that scrolls. A line that only says so opens the write-up instead (`openGaugeDetail`). */
function ggNewsList(w, N = LAYERS_NEWS) {
  const names = Object.fromEntries(N.levels), sections = [], heads = ggHeadlines(Infinity), counts = w.on && w.level != null;
  const say = w.line ? w.line.text : !w.on ? w.why : w.note ? w.note + ' The list below is the last one read, at ' + w.at + '.' : null;
  if (say) sections.push({ plain: true, rows: [say] });
  if (counts) {
    sections.push({ h: w.alerts.length ? 'Threats and events' : 'Threats and events: none listed', rows: w.alerts.map(a => ({ k: a.what, v: a.whenWord, tag: a.threat ? 'Threat' : 'Scheduled', threat: a.threat,
      sector: a.level === 'sector' && a.sector ? a.sector : names[a.level], link: { h: a.h, url: a.url, by: a.src + (a.ago ? ', ' + a.ago : '') } })) });
  }
  const topic = typeof DESK !== 'undefined' && DESK.data && DESK.data.newsTopic;   /* the News panel's rows answer a search then: they are not the day's news */
  sections.push({ h: heads.length ? 'Today\u2019s headlines' : topic ? 'Today\u2019s headlines: not shown while the News panel is searching a topic' : 'Today\u2019s headlines: none yet', rows: heads.map(n => ({ news: true, h: n.what, url: n.url, by: [n.src, n.t].filter(Boolean).join(', ') })) });
  sections.push({ plain: true, rows: ['Threats and events are picked out of the headlines by an AI model, which can miss one or misjudge one: open the headline before acting on it. The headlines are the News panel\u2019s, newest first.'] });
  return { k: 'news', name: 'News', list: true, sub: counts ? 'threats and events read at ' + w.at : '', asOf: null, sections };
}
function ggDetailFig(k, d) {
  const dl = d.dial;
  if (!dl) return null;
  const fig = el('div', 'gg-dfig'), side = el('div', 'gg-dfig-side');
  const tone = dl.v == null ? 'flat' : dl.v > LAYERS_GAUGES.zones[4] ? 'buy' : dl.v < LAYERS_GAUGES.zones[3] ? 'short' : 'flat';
  const ends = k === 'events' ? GG_EVENT_ENDS : k === 'news' ? GG_NEWS_ENDS : GG_ENDS;
  const at = dl.v == null ? 'no needle' : dl.v === 0 ? 'needle at 0' : 'needle at ' + ggSign(dl.v) + ' of 100';
  fig.dataset.k = k;
  fig.dataset.needle = dl.v == null ? '' : String(dl.v);
  const say = dl.say || { words: [], max: null, min: null, note: null };
  const dial = el('div', 'gg-dfig-dial');
  dial.appendChild(ggFan(GG_BIG, dl.v, dl.kind, d.name + ', drawn large: ' + dl.text + ', ' + at + ', ' + dl.word + (say.words.length ? '. On the dial: ' + say.words.map(w => w[1] + (w[0] < 0 ? ' on the left' : ' on the right')).join(', ') : ''), ends, { read: dl.text, marks: dl.marks, face: dl.face, id: 'ggClipDetail', words: say.words, max: say.max, min: say.min }));
  if (say.note) dial.appendChild(el('p', 'gg-dfig-note', say.note));
  fig.appendChild(dial);
  if (dl.marks && dl.face) side.appendChild(el('span', 'gg-dfig-unit', dl.face));
  side.append(el('span', 'gg-chip gg-chip--' + tone, dl.word), el('span', 'gg-dfig-at', at));
  if (dl.why) side.appendChild(el('p', 'gg-dfig-why', dl.why));
  if (dl.counts) side.append(ggCountsChip(dl.counts), el('p', 'gg-dfig-counts', dl.counts.why));
  fig.appendChild(side);
  return fig;
}
function ggDetailFill(k, list) {
  const body = document.getElementById('ggDetailBody'), title = document.getElementById('ggDetailTitle'), sub = document.getElementById('ggDetailSub');
  if (!body || !ggInput) return false;
  let d = null;
  try { d = k !== 'news' ? layersGaugeDetail(k, ggInput[0], ggInput[1]) : list ? ggNewsList(ggWatchModel()) : layersNewsDetail(ggWatchModel()); } catch (e) { console.warn('Gauges: the detail failed', e && e.message); }
  if (!d) return false;
  title.textContent = d.name;
  sub.textContent = d.list ? d.sub : k === 'news' ? 'events under way or dated in the next 7 days' : (k === 'big' ? 'what the big needle is and how it is summed' : 'what this gauge is and how to read it') + (d.asOf ? ' · close of ' + lyDay(d.asOf) : '');
  let n = 0;
  const fig = ggDetailFig(k, d);
  body.replaceChildren(...(fig ? [fig] : []), ...d.sections.map(sec => {
    const box = el('section', 'gg-dsec'), list = el('ol', 'gg-dl');
    if (sec.plain) { box.append(...sec.rows.map(t => el('p', 'gg-dsay', t))); return box; }   /* a sentence of the list's own, with no number: only the news is counted */
    list.start = n + 1;
    for (const row of sec.rows) {
      n++;
      if (row.news) {   /* a headline of today: itself (a link when the feed gave an https one), then who printed it and when */
        const li = el('li', 'gg-dli gg-dli--news');
        let head = el('span', 'gg-dhead', row.h);
        if (row.url) { head = el('a', 'gg-dhead', row.h); head.href = row.url; head.target = '_blank'; head.rel = 'noopener noreferrer'; }
        li.append(head, ...(row.by ? [el('span', 'gg-dby', row.by)] : []));
        list.appendChild(li);
        continue;
      }
      const li = el('li', 'gg-dli' + (row.note ? ' gg-dli--note' : '') + (row.reading || row.sum ? ' gg-dli--key' : '') + (row.words || sec.src ? ' gg-dli--words' : ''));
      li.append(el('span', 'gg-dk', row.k + (row.d ? ', ' + lyDay(row.d) : '')));
      if (!row.note) li.append(el('span', 'gg-dv', row.v));
      if (row.link) li.classList.add('gg-dli--event');
      if (row.threat) li.classList.add('gg-dli--threat');
      if (row.link) {   /* a listed event: its real headline under it (a link when the feed gave an https one), then who printed it and when */
        const from = el('span', 'gg-dfrom');
        let head = el('span', 'gg-dhead', row.link.h);
        if (row.link.url) { head = el('a', 'gg-dhead', row.link.h); head.href = row.link.url; head.target = '_blank'; head.rel = 'noopener noreferrer'; }
        from.append(el('span', 'gg-w ' + (row.threat ? 'gg-w--alarm' : 'gg-w--zero'), row.tag), ...(row.sector ? [el('span', 'gg-dsector', row.sector)] : []), head, el('span', 'gg-dby', row.link.by));
        li.appendChild(from);
      }
      list.appendChild(li);
    }
    box.append(el('h3', 'gg-dh', sec.h), ...(sec.rows.length ? [list] : []));
    return box;
  }));
  body.dataset.k = k;
  body.dataset.list = d.list ? '1' : '';
  return true;
}
/* renderGauges replaced every dial, so the open list's way back is the NEW button of the same gauge: the dialog is
   opened again where it stands (openModal's own re-open), with the focus left where it is. */
function ggDetailRebind() {
  const back = document.getElementById('ggDetailBackdrop'), held = document.activeElement;
  /* back to where it was opened from: the dial's own button, or the news line's when the list was opened there and
     the line still stands (the line's button comes first in the panel, so the dial's is asked for by its class) */
  const line = document.querySelector('#ggAlert [data-open="' + ggOpen + '"]');   /* also the way back when the dial has no button left (a watch gone off, its line still saying why) */
  const btn = (ggOpenLine && line) || document.querySelector('#gaugesPanel .gg-open[data-open="' + ggOpen + '"]') || line;
  if (!back || back.hidden || !btn) return;
  openModal(back, { view: true, initialFocus: back.contains(held) ? held : document.getElementById('ggDetailClose'), restoreFocusTo: btn, onDismiss: closeGaugeDetail });
}
function closeGaugeDetail() { ggOpen = null; closeModal(document.getElementById('ggDetailBackdrop')); }
function openGaugeDetail(k, opener) {
  /* from a news line that carries news: the news as a list. From a dial, that gauge's write-up; and from a line that
     only says the watch has no list ("see why"), the News watch's write-up too, which is where the why is */
  const line = !!(opener && opener.closest && opener.closest('#ggAlert')), list = line && !opener.querySelector('.gg-alert-list--say');
  if (!ggDetailFill(k, list)) return;
  ggOpen = k; ggOpenLine = line; ggOpenList = list;
  openModal(document.getElementById('ggDetailBackdrop'), { view: true, initialFocus: document.getElementById('ggDetailClose'), restoreFocusTo: opener, onDismiss: closeGaugeDetail });
}
/* One listener for the panel: the dial's own button, or a click anywhere on its tile or on the big gauge. */
function ggWireDetail() {
  const sec = document.getElementById('gaugesPanel'), close = document.getElementById('ggDetailClose');
  if (!sec || !close || sec.dataset.wired) return;
  sec.dataset.wired = '1';
  sec.addEventListener('click', ev => {
    const box = ev.target.closest('.gg-tile, .gg-bigw'), btn = ev.target.closest('.gg-alert-btn') || (box && box.querySelector('.gg-open'));
    if (btn) openGaugeDetail(btn.dataset.open, btn);
  });
  close.addEventListener('click', closeGaugeDetail);
}
function ggPaintLamp() {
  const lamp = document.getElementById('ggLamp'), stamp = document.getElementById('ggStamp');
  const ll = document.getElementById('layersLamp'), ls = document.getElementById('layersStamp');
  if (!lamp || !stamp || !ggData) return;
  /* the same feed as the Strategies Chart, so the same lamp and stamp */
  if (ll) { lamp.className = ll.className; lamp.textContent = ll.textContent; }
  if (ls) stamp.textContent = ls.textContent;
}
