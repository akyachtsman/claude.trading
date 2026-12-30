'use strict';
/* scripts/panels/strategies-evidence.js — Strategies Chart: hover readings and evidence pictures.
   One of the page's scripts: index.html loads them in order and they share one scope. */

/* ── the hover readings (Hover switch; never on touch, which opens the write-up instead) ── */
function lyTipEl() { return document.getElementById('layersTip'); }
function lyHideTip() { const t = lyTipEl(); if (t) t.hidden = true; }
/* Focus shows a card only when the focus came from the KEYBOARD (Codex P2, PR #387): a tap focuses a row too, and
   closeModal() hands focus back to the row that opened a write-up, so a card drawn on every focusin would appear on a
   touch screen with nothing to dismiss it. The last input is remembered page-wide: a key arms it, a pointer disarms it
   (a touch is a pointer too). */
let lyKeyInput = false;
document.addEventListener('keydown', () => { lyKeyInput = true; }, true);
document.addEventListener('pointerdown', () => { lyKeyInput = false; }, true);
const lyFocusShows = () => lyKeyInput && lyState.hover;
function lyTipRow(tip, a, b, v) {
  const d = el('div', 'ly-tr'), s = el('span');
  s.appendChild(el('span', null, a));
  if (v) { s.appendChild(el('br')); s.appendChild(el('span', 'ly-v', v)); }
  d.append(s, el('span', 'ly-tp', b));
  tip.appendChild(d);
}
function lyTipStock(st, k) {
  if (k === 'sec') { lyTipSector(st.sec); return; }
  const tip = lyTipEl(); tip.textContent = '';
  const h = el('div', 'ly-tip-h');
  if (k === 'lean' || k === 'L' || k === 'S' || k === 'tile') {
    h.appendChild(el('span', null, st.sym + ' · ' + st.name));
    tip.appendChild(h);
    [['Today', layersVerdict(st.eff)], ['Timing', lyTiming(st)], ['BUY score', st.L + ' of 100'], ['SELL score', st.S + ' of 100'],
      ['Bias (BUY minus SELL)', lySgn(st.lean)], ['Outer layers A to F', 'BUY ' + (st.L - st.sl) + ' · SELL ' + (st.S - st.ss) + ' of 40'],
      ['Stock letters G to K', 'BUY ' + st.sl + ' · SELL ' + st.ss + ' of 60']].forEach(([a, b]) => lyTipRow(tip, a, b));
    { const d = el('div', 'ly-tr'); d.append(el('span', null, 'Horizon tiers'), el('span', 'ly-tp ly-tp--wrap', lyHzLine(st))); tip.appendChild(d); }   /* four tiers wrap; never clipped */
    /* each stock reading in words with its points (owner 2026-12-08), then the 13-week strip the rule 3 line is read on */
    'GHIJK'.split('').forEach(x => { const g = lyGet(st, x); lyTipRow(tip, LAYERS_NAMES[x], 'B ' + g.L + ' · S ' + g.S + ' of ' + lyMax(x)); });
    lyPics(tip, layersPicLetter(st, 'J', lyInput).slice(0, 1));
    const on = lyOnLists(st, lyLists());
    if (on.length || !st.sp) tip.appendChild(el('div', 'ly-tip-f', (st.sp ? '' : 'Not in the S&P 500. ') + (on.length ? 'On your ' + on.join(', ') + ' list' + (on.length > 1 ? 's' : '') + '.' : '')));
    if (st.sig.length) tip.appendChild(el('div', 'ly-tip-f', st.sig.map(g => g[0] + ' fired ' + lyDay(g[1])).join('; ') + '.'));
  } else {
    const g = lyGet(st, k);
    h.append(el('span', null, k + ' · ' + LAYERS_NAMES[k]), el('span', 'ly-tp', 'B ' + g.L + ' · S ' + g.S + ' of ' + lyMax(k)));
    tip.appendChild(h);
    g.comps.forEach(c => lyTipRow(tip, c[0], 'B ' + c[2] + ' · S ' + c[3], c[1]));
    lyPics(tip, 'EF'.includes(k) ? layersPicSector(lyData.sectors[st.sec], lyInput) : layersPicLetter(st, k, lyInput));
    tip.appendChild(el('div', 'ly-tip-f', 'EF'.includes(k) ? 'Same for every stock in ' + lyData.sectors[st.sec].name + '.' : st.sym + ' only.'));
  }
}
function lyTipOuter(k) {
  const tip = lyTipEl(); tip.textContent = '';
  if (k === 'labels') {
    const h = el('div', 'ly-tip-h'); h.append(el('span', null, 'Labels'), el('span', 'ly-tp', 'no points')); tip.appendChild(h);
    lyData.outer.labels.forEach(([a, b]) => lyTipRow(tip, a, '', b));
    lyPics(tip, layersPicOuter('labels', lyInput));
    tip.appendChild(el('div', 'ly-tip-f', 'Shown for context. They change no score.'));
    return;
  }
  const o = lyData.outer[k], h = el('div', 'ly-tip-h');
  h.append(el('span', null, k + ' · ' + o.name), el('span', 'ly-tp', 'B ' + o.L + ' · S ' + o.S + ' of ' + o.max));
  tip.appendChild(h);
  o.comps.forEach(c => lyTipRow(tip, c[0], 'B ' + c[2] + ' · S ' + c[3], c[1]));
  lyPics(tip, layersPicOuter(k, lyInput));
  tip.appendChild(el('div', 'ly-tip-f', LAYERS_EVIDENCE[k]));
  tip.appendChild(el('div', 'ly-tip-f', 'Same for every stock.'));
}
function lyTipSector(i) {
  const tip = lyTipEl(), sec = lyData.sectors[i]; tip.textContent = '';
  for (const k of ['E', 'F']) {
    const g = sec[k], h = el('div', 'ly-tip-h');
    h.append(el('span', null, (k === 'E' ? sec.name + ' · ' : '') + k + ' · ' + LAYERS_NAMES[k]), el('span', 'ly-tp', 'B ' + g.L + ' · S ' + g.S + ' of ' + lyMax(k)));
    tip.appendChild(h);
    g.comps.forEach(c => lyTipRow(tip, c[0], 'B ' + c[2] + ' · S ' + c[3], c[1]));
  }
  lyPics(tip, layersPicSector(sec, lyInput));
  tip.appendChild(el('div', 'ly-tip-f', 'Same for every stock in ' + sec.name + ' (' + sec.fund + ').'));
}
function lyPlaceTip(x, y) {
  const tip = lyTipEl();
  tip.hidden = false;
  lyFitTip(tip);
  const r = tip.getBoundingClientRect(), W = document.documentElement.clientWidth, H = window.innerHeight;
  let L = x + 14, T = y + 16;
  if (L + r.width > W - 8) L = Math.max(8, x - r.width - 14);
  if (T + r.height > H - 8) T = Math.max(8, y - r.height - 14);
  tip.style.left = L + 'px'; tip.style.top = T + 'px';
}
/* A card never clips in silence (Codex P2, PR #387): it is capped at the window's height, and when a short window cannot
   hold the readings AND the pictures, the pictures go, last first, and a line says so. The readings always stay; the
   cap's `overflow: hidden` is the last resort behind that, for a window too short even for them. */
function lyFitTip(tip) {
  if (tip.scrollHeight <= tip.clientHeight) return;
  const pics = tip.querySelectorAll('.ly-tip-pic');
  if (!pics.length) return;
  tip.insertBefore(el('div', 'ly-tip-f ly-tip-cut', 'Pictures left out: the window is too short for them.'), tip.querySelector('.ly-tip-f'));
  for (let i = pics.length - 1; i >= 0 && tip.scrollHeight > tip.clientHeight; i--) pics[i].remove();
}
const lyStock = sym => lyData && lyData.stocks.find(s => s.sym === sym);

/* ── the evidence pictures (owner 2026-12-08: the readings behind every rating "as a hover over ... in each of the
   pertinent display boxes"). layersPic* (scripts/layers.js) says WHAT to draw — the series the rule read, its levels,
   the window it scores — and this draws it: one small SVG per picture, 320 units wide, a legend in words under it,
   first and last dates under the plot. Every text is textContent; a null is a gap, never a point. Green and red stay
   BUY and SELL (ruling A): the volume bars wear them because letter H itself scores up-day volume to BUY and down-day
   volume to SELL. */
const lyPicDay = iso => { const [, m, d] = String(iso).split('-').map(Number); return m ? MONTHS[m - 1] + ' ' + d : ''; };
function lyPicFmt(v, pic) {
  if (v == null || !Number.isFinite(v)) return '—';
  if (pic.kind === 'strip') return String(Math.round(v));
  if (pic.pct) return (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(1) + '%';
  if (pic.kind === 'bars') return v >= 1e9 ? (v / 1e9).toFixed(1) + 'B' : v >= 1e6 ? (v / 1e6).toFixed(1) + 'M' : v >= 1e3 ? Math.round(v / 1e3) + 'K' : String(Math.round(v));
  return Math.abs(v) >= 1000 ? v.toFixed(0) : Math.abs(v) >= 100 ? v.toFixed(1) : v.toFixed(2);
}
function lyPicSvg(pic) {
  const W = 320, H = pic.kind === 'lines' ? 84 : 64, l = 4, r = 44, top = 8, bot = 13, n = pic.t.length;
  const box = el('div', 'ly-tip-pic');
  box.appendChild(el('div', 'ly-tip-pl', pic.label));
  const all = [];
  pic.series.forEach(sr => sr.v.forEach(v => { if (v != null && Number.isFinite(v)) all.push(v); }));
  if (!n || !all.length) { box.appendChild(el('div', 'ly-tip-f', 'Not enough history to draw.')); return box; }
  let lo, hi;
  if (pic.kind === 'strip') { lo = 0; hi = 100; }
  else {
    pic.levels.forEach(x => all.push(x.v));
    lo = Math.min(...all); hi = Math.max(...all);
    if (pic.kind === 'bars') lo = 0;
    const pad = (hi - lo) * 0.08 || Math.abs(hi) * 0.01 || 1;
    if (pic.kind !== 'bars') lo -= pad;
    hi += pad;
  }
  const X = i => l + (n > 1 ? i / (n - 1) * (W - l - r) : (W - l - r) / 2), Y = v => top + (hi - v) / (hi - lo) * (H - top - bot);
  const svg = svgEl('svg', { class: 'ly-pic ly-pic--' + pic.kind, viewBox: '0 0 ' + W + ' ' + H, role: 'img', 'aria-label': pic.label });
  if (pic.from != null && pic.from >= 0 && pic.from < n - 1) svg.appendChild(svgEl('rect', { class: 'ly-win', x: X(pic.from).toFixed(1), y: top, width: (X(n - 1) - X(pic.from)).toFixed(1), height: H - top - bot }));
  const label = (x, y, text, anchor) => { const tx = svgEl('text', { x, y, 'text-anchor': anchor || 'start' }); tx.textContent = text; svg.appendChild(tx); };
  pic.levels.forEach(lv => {
    if (!(lv.v >= lo && lv.v <= hi)) return;
    svg.appendChild(svgEl('line', { class: 'ly-lvl', x1: l, x2: W - r, y1: Y(lv.v).toFixed(1), y2: Y(lv.v).toFixed(1) }));
    label(W - r + 4, Y(lv.v) + 3, lv.label);
  });
  if (pic.kind !== 'strip') {
    const dmax = Math.max(...all.filter(v => pic.levels.every(x => x.v !== v) || true)), dmin = pic.kind === 'bars' ? 0 : Math.min(...all);
    const yT = Y(dmax), yB = Y(dmin);
    const clear = y => pic.levels.every(lv => !(lv.v >= lo && lv.v <= hi) || Math.abs(Y(lv.v) - y) > 9);
    if (clear(yT)) label(W - r + 4, yT + 3, lyPicFmt(dmax, pic));
    if (pic.kind !== 'bars' && clear(yB) && yB - yT > 9) label(W - r + 4, yB + 3, lyPicFmt(dmin, pic));
  }
  if (pic.kind === 'bars') {
    const sr = pic.series[0], bw = Math.max(1, (W - l - r) / Math.max(1, n) * 0.7);
    sr.v.forEach((v, i) => {
      if (v == null || !Number.isFinite(v)) return;
      const side = sr.side ? sr.side[i] : 0;
      svg.appendChild(svgEl('rect', { class: 'ly-vol' + (side > 0 ? ' ly-vol--buy' : side < 0 ? ' ly-vol--sell' : ''), x: (X(i) - bw / 2).toFixed(1), y: Y(v).toFixed(1), width: bw.toFixed(1), height: Math.max(0.5, Y(0) - Y(v)).toFixed(1) }));
    });
  } else {
    pic.series.forEach(sr => {
      let d = '', pen = false;
      sr.v.forEach((v, i) => {
        if (v == null || !Number.isFinite(v)) { pen = false; return; }
        d += (pen ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(v).toFixed(1); pen = true;
        if (sr.dots) svg.appendChild(svgEl('circle', { class: 'ly-' + sr.key, cx: X(i).toFixed(1), cy: Y(v).toFixed(1), r: 2 }));
      });
      if (d) svg.appendChild(svgEl('path', { class: 'ly-' + sr.key, d }));
    });
  }
  pic.marks.forEach(mk => {
    if (!(mk.i >= 0 && mk.i < n)) return;
    const x = X(mk.i).toFixed(1);
    svg.appendChild(svgEl('line', { class: 'ly-mark', x1: x, x2: x, y1: top - 2, y2: H - bot }));
    label(Math.min(W - r - 2, Math.max(l, X(mk.i))), top - 1, mk.label, X(mk.i) > (W - r) / 2 ? 'end' : 'start');
  });
  const first = pic.t.find(Boolean), last = [...pic.t].reverse().find(Boolean);
  if (first) label(l, H - 3, lyPicDay(first));
  if (last && last !== first) label(W - r, H - 3, lyPicDay(last), 'end');
  box.appendChild(svg);
  const leg = el('div', 'ly-tip-leg');
  pic.series.forEach(sr => leg.appendChild(el('span', 'ly-k-' + sr.key, sr.label + (sr.v.length ? ' ' + lyPicFmt(sr.v[sr.v.length - 1], pic) : ''))));
  if (pic.fromLabel && pic.from != null && pic.from < n - 1) leg.appendChild(el('span', 'ly-k-win', 'shaded: ' + pic.fromLabel));
  box.appendChild(leg);
  return box;
}
function lyPics(tip, pics) { (pics || []).forEach(p => tip.appendChild(lyPicSvg(p))); }
function lyPlaceTipAt(node) {
  const r = node.getBoundingClientRect();
  lyPlaceTip(r.left, r.bottom - 12);
}
/* the bars a Trading signals row is drawn from: a stock's or a watchlist ETF's, out of the kept input */
function lySgBars(sym) {
  if (!lyInput) return null;
  let e = lySgCache.get(sym);
  if (e === undefined) {
    const s = (lyInput.stocks || []).find(x => x.sym === sym) || (lyInput.etfs || []).find(x => x.sym === sym);
    e = s && s.bars && Array.isArray(s.bars.c) ? { b: s.bars, wk: stochSeries(s.bars, WSTOCH), name: String(s.name || sym) } : null;
    lySgCache.set(sym, e);
  }
  return e;
}
/* a Trading signals row's card: the rule in words, the close then and now, the %K then and now, today's verdict, the pictures */
function lyTipSignal(sym, d, rule, side) {
  const tip = lyTipEl(); if (!tip) return;
  tip.textContent = '';
  const e = lySgBars(sym), h = el('div', 'ly-tip-h');
  h.append(el('span', null, sym + (e ? ' · ' + e.name : '') + ' · ' + SG_WORDS[side]), el('span', 'ly-tp', 'rule ' + rule + ' · ' + lyDay(d)));
  tip.appendChild(h);
  lyTipRow(tip, 'Rule ' + rule + ' ' + (side === 'LONG' ? 'BUY' : 'warning'), '', layersRuleWords(rule, side));
  const i = e ? e.b.t.indexOf(d) : -1;
  if (e && i >= 0) {
    const last = e.b.c.length - 1, px = lyNum(e.b.c[i]), now = lyNum(e.b.c[last]);
    const fk = v => (Number.isFinite(lyNum(v)) ? String(Math.round(lyNum(v))) : '—');
    lyTipRow(tip, 'Close on ' + lyDay(d), fmtUsd(px));
    if (last > i) lyTipRow(tip, 'Close now (' + lyDay(e.b.t[last]) + ')', fmtUsd(now) + ' · ' + fmtPct(lyPct(now, px)) + ' since');
    lyTipRow(tip, '13-week %K', fk(e.wk.k[i - 1]) + ' the session before → ' + fk(e.wk.k[i]) + ' that day' + (last > i ? ' · ' + fk(e.wk.k[last]) + ' now' : ''));
    const st = lyStock(sym);
    if (st) lyTipRow(tip, 'Today on the Strategies Chart', layersVerdict(st.eff) + ' · B ' + st.L + ' · S ' + st.S);
    lyPics(tip, layersPicSignal(e.b, e.wk, i));
  }
  if (side === 'WARN') tip.appendChild(el('div', 'ly-tip-f', 'A warning not to buy it now, not a cue to short it: no single-stock short tested made money overall.'));
  tip.appendChild(el('div', 'ly-tip-f', 'The Strategies Chart\'s own rule, read on that session\'s close.'));
}
/* a Simulated trade row's card: the readings when it opened against today's, and the price and the %K since */
function lyTipSim(t) {
  const tip = lyTipEl(); if (!tip || !t) return;
  tip.textContent = '';
  const p = simParsed(t), s = simSnapOf(t), st = lyData ? lyStock(p.under) : null, now = st ? simSnapshot(p.under) : null;
  const h = el('div', 'ly-tip-h');
  h.append(el('span', null, p.under + (p.kind === 'option' ? ' ' + simContractLabel(p) : '') + ' · ' + (t.side === 'sell' ? 'SELL ' : 'BUY ') + simQty(t.qty)),
    el('span', 'ly-tp', 'opened ' + ((askWhen(t.openedAt) || {}).t || '—')));
  tip.appendChild(h);
  if (!s && !now) { tip.appendChild(el('div', 'ly-tip-f', p.under + ' is not on the Strategies Chart, so no readings were recorded.')); return; }
  const g = (x, f) => (x ? f(x) : '—'), both = (f) => g(s, f) + ' → ' + g(now, f);
  lyTipRow(tip, 'Then → now', 'close of ' + (s ? lyDay(s.asOf) : '—') + ' → ' + (now ? lyDay(now.asOf) : '—'));
  lyTipRow(tip, 'Verdict', both(x => lyVerdictWords(x.verdict) + (x.held ? ' (held)' : '')));
  lyTipRow(tip, 'BUY score', both(x => String(x.buy)));
  lyTipRow(tip, 'SELL score', both(x => String(x.sell)));
  lyTipRow(tip, 'Bias (BUY − SELL)', both(x => lySgn(x.lean)));
  lyTipRow(tip, 'Price on the chart', both(x => simPx(x.px)));
  lyTipRow(tip, '13-week %K', both(x => (x.k == null ? '—' : String(Math.round(x.k)))));
  'GHIJK'.split('').forEach(k => lyTipRow(tip, LAYERS_NAMES[k], both(x => (x.letters && x.letters[k] ? 'B ' + x.letters[k][0] + ' · S ' + x.letters[k][1] : '—'))));
  if (st && st.bars) {
    const i = layersIndexOn(st.bars, simNyDay(new Date(t.openedAt)));
    if (i >= 0) lyPics(tip, layersPicSince(st.bars, st.wk, i));
  }
  tip.appendChild(el('div', 'ly-tip-f', (s ? 'Then = the chart as of the close of ' + lyDay(s.asOf) + '. ' : '') + (now ? 'Now = the close of ' + lyDay(now.asOf) + '.' : 'Not on the chart today.')));
}
/* The same hover rules for another panel of the ly-scope: a pointer that hovers (never a touch), the Strategies Chart's
   Hover switch, the card hidden when the pointer leaves or Escape is pressed; KEYBOARD focus on `focusSel` shows the
   card under the element (`lyFocusShows`: a tap's focus, or focus handed back by a dialog after one, draws nothing). `resolve(node)` draws the card for a node and says whether it did. */
function lyHoverOn(sec, resolve, focusSel) {
  if (!sec || sec.dataset.lyHover) return;
  sec.dataset.lyHover = '1';
  sec.addEventListener('pointermove', ev => {
    if (ev.pointerType === 'touch') return;
    if (!lyState.hover) { lyHideTip(); return; }
    if (resolve(ev.target)) lyPlaceTip(ev.clientX, ev.clientY); else lyHideTip();
  });
  sec.addEventListener('pointerleave', lyHideTip);
  sec.addEventListener('keydown', ev => { if (ev.key === 'Escape') lyHideTip(); });
  if (focusSel) {
    sec.addEventListener('focusin', ev => {
      const f = ev.target.closest && ev.target.closest(focusSel);
      if (!f || !lyFocusShows()) return;
      if (resolve(f)) lyPlaceTipAt(f);
    });
    sec.addEventListener('focusout', lyHideTip);
  }
}
