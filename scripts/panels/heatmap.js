'use strict';
/* scripts/panels/heatmap.js — Heatmap: treemap, legend, table, map filter, the extra universes.
   One of the page's scripts: index.html loads them in order and they share one scope. */

/* ── S&P 500 heatmap (squarified treemap) ──────────────────────────────────
   Size = market cap, color = day % on a diverging ramp with a NEUTRAL slate
   midpoint (dataviz rule); gain/loss hues are P&L semantics here, not
   decoration. The panel is a deliberate dark inset (finviz-parity, owner
   request 2026-07-11): saturated poles on slate, white ink ≥3:1 across the
   whole ramp. CVD/contrast relief: printed labels + movers table. */
const HEAT = {
  /* finviz's published 7-stop map scale (legend: −3…+3), interpolated
     piecewise so small moves already carry color — a straight slate→pole
     lerp leaves sub-1% movers gray, which is why the panel read muted
     next to finviz (owner screenshot comparison, 2026-07-12). */
  stops: [
    [-3, [246, 53, 56]],   /* #F63538 */
    [-2, [191, 64, 69]],   /* #BF4045 */
    [-1, [139, 68, 78]],   /* #8B444E */
    [0, [65, 69, 84]],     /* #414554 slate — 0% */
    [1, [53, 118, 78]],    /* #35764E */
    [2, [47, 158, 79]],    /* #2F9E4F */
    [3, [48, 204, 90]],    /* #30CC5A */
  ],
  cap: 3,                    /* the stop DOMAIN (±3) — legend/tiles scale to activeCap below */
  canvas: '#020305',         /* mosaic backdrop, and the sector head's fill: the Stochastic charts' canvas (owner 2026-12-28) */
  label: '#CBD2DE',          /* sector/band captions on the dark canvas */
  band: '#0D141D',           /* sub-industry band fill: the charts' raised surface */
  focus: '#FDE047',          /* hover outline for the industry group */
  ink: '#FFFFFF',            /* tile label ink — consistently white (owner, 2026-07-12) */
  halo: '#23262D',           /* solid stroke behind every glyph; white-vs-halo is the AA pair */
};

/* Color scale cap is PER-UNIVERSE (owner ruling 2026-07-14): large caps use
   the finviz-standard ±3%; small caps (Russell 2000) move far harder — a ±3%
   cap saturates ~26% of tiles, so they use ±5% (median mover still tinted,
   only the ~11% tail clips). The 7 stops always span [−activeCap, +activeCap];
   a pct is normalized into the stops' ±3 domain before interpolation. */
let activeCap = HEAT.cap;
function heatRGB(pct) {
  const s = HEAT.stops;
  const norm = pct * HEAT.cap / activeCap;        /* map ±activeCap → the ±3 stop domain */
  const p = Math.max(s[0][0], Math.min(s[s.length - 1][0], norm));
  let i = 0;
  while (i < s.length - 2 && p > s[i + 1][0]) i++;
  const [p0, c0] = s[i], [p1, c1] = s[i + 1];
  const t = (p - p0) / (p1 - p0);
  return c0.map((c, k) => Math.round(c + (c1[k] - c) * t));
}
const heatColor = pct => 'rgb(' + heatRGB(pct).join(',') + ')';
const HEAT_CAP_FOR = key => (key === 'r2k' ? 5 : HEAT.cap);
/* Tile labels are consistently WHITE (owner directive 2026-07-12 — the earlier
   per-tile black flip on bright poles read inconsistent next to finviz). AA is
   carried by a solid dark halo painted under every glyph (paint-order:stroke),
   exactly finviz's trick: the glyph's contrast pair is ink-vs-halo (15.9:1),
   independent of tile color. check-contrast.js asserts that pair. */
const heatText = (attrs, fs) => svgEl('text', {
  ...attrs, fill: HEAT.ink, stroke: HEAT.halo, 'paint-order': 'stroke',
  /* halo stays a shadow, not an outline: ~1px at small sizes, capped so
     display-size tickers don't read as cartoon-stroked */
  'stroke-width': Math.min(1.8, Math.max(0.8, fs / 12)).toFixed(2), 'stroke-linejoin': 'round',
  /* `heat-label` is a TEST MARKER and is load-bearing (Codex P2, PR #283).
     S46 asserts these labels carry a painted halo, and it used to identify them
     by "has a stroke" — the property under test, so deleting the halo emptied the
     set and passed. A marker stamped by the renderer cannot be derived from the
     thing being checked: every element carrying it MUST have the halo, whatever
     its colours become. Do not delete it for having no styling — it is the
     selector, not a hook for CSS.
     AFTER the spread, and MERGED with any caller class, both deliberately: placed
     BEFORE `...attrs` a caller passing its own `class` silently removed that whole
     cohort from the scenario's membership while the rest still cleared its floor —
     a presentation class quietly narrowing what gets tested. Nothing passes `class`
     today; this is what keeps that true. */
  class: ['heat-label', attrs.class].filter(Boolean).join(' '),
});
const fmtCap = v => !Number.isFinite(v) ? '—' : v >= 1e12 ? '$' + (v / 1e12).toFixed(1) + 'T' : v >= 1e9 ? '$' + Math.round(v / 1e9) + 'B' : '$' + Math.round(v / 1e6) + 'M';
const fmtPrice = v => Number.isFinite(v) ? v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '';

/* Squarified treemap (Bruls et al.): items [{value}] DESC → rects. */
function squarify(items, x, y, w, h) {
  const total = items.reduce((s, it) => s + it.value, 0) || 1;
  const scale = (w * h) / total;
  const out = [];
  let row = [], rowSum = 0, i = 0;
  const worst = (sum, min, max, side) => {
    const s2 = sum * sum, side2 = side * side;
    return Math.max((side2 * max) / s2, s2 / (side2 * min));
  };
  const layoutRow = () => {
    const horiz = w < h;                       /* lay along the shorter side */
    const side = horiz ? w : h;
    const thick = (rowSum * scale) / side;
    let off = 0;
    for (const it of row) {
      const len = (it.value * scale) / thick;
      out.push(horiz
        ? { ...it, x: x + off, y, w: len, h: thick }
        : { ...it, x, y: y + off, w: thick, h: len });
      off += len;
    }
    if (horiz) { y += thick; h -= thick; } else { x += thick; w -= thick; }
  };
  while (i < items.length) {
    const it = { ...items[i], value: items[i].value * 1 };
    const side = Math.min(w, h);
    const areas = row.map(r => r.value * scale);
    const cur = row.length
      ? worst(rowSum * scale, Math.min(...areas), Math.max(...areas), side) : Infinity;
    const nextSum = rowSum + it.value;
    const nextAreas = [...areas, it.value * scale];
    const nxt = worst(nextSum * scale, Math.min(...nextAreas), Math.max(...nextAreas), side);
    if (row.length && nxt > cur) { layoutRow(); row = []; rowSum = 0; }
    else { row.push(it); rowSum = nextSum; i++; }
  }
  if (row.length) layoutRow();
  return out;
}

let heatState = null;   /* last-rendered data, so a resize can re-render */

/* Canvas height that lets a panel sit within the viewport with a half-inch gap
   all around (owner request 2026-07-18: "shorten the chart to fit my screen
   minus 1/2 inch all around, resize the heatmap to the same measurements").
   We MEASURE the panel's non-canvas chrome (everything above + below the SVG:
   header, toolbar, per-pane bars, caption, padding) rather than guess it, then
   size the canvas to fill the rest of `viewport − 1in`. Because each panel's
   total = canvas + its own chrome = (vh − 1in − chrome) + chrome = vh − 1in,
   the stochastic-charts panel and the heatmap panel end up the exact same outer
   height — and both full-width with the same 0.5in inset, so identical boxes.
   The chrome offsets are independent of the SVG's current height, so measuring
   the live (even placeholder-sized) SVG is safe. Both renderers re-run on
   resize, so this re-fits live; clamped for tiny laptops / tall monitors. */
const DESK_VMARGIN = 96;   /* 0.5in top + 0.5in bottom */
/* Owner 2026-07-19: run the panels TALLER than the viewport-fit base — the
   stochastic chart by 2in, the heatmap by 1in (96px = 1in). They no longer
   match; both now extend past one screen and scroll. */
const DESK_CHART_BOOST = 96;    /* +1in on the stochastic chart (owner request 2026-07-24, was +2in) */
const DESK_HEAT_BOOST = 96;     /* +1in on the heatmap */
const DESK_HEAT_LENGTHEN = 1.1; /* +10% heatmap length (owner request 2026-07-21) */
function deskChartHeight(svg) {
  const vh = window.innerHeight || 800;
  let chrome = 320;   /* fallback if the panel isn't laid out yet */
  const panel = svg && svg.closest('.area-charts, .heat-panel');
  if (panel) {
    const pr = panel.getBoundingClientRect(), sr = svg.getBoundingClientRect();
    const above = sr.top - pr.top;        /* header + toolbar + pane bars */
    const below = pr.bottom - sr.bottom;  /* caption + panel padding */
    if (above >= 0 && below >= 0) chrome = above + below;
  }
  /* Clamp the OUTER panel height — a viewport-only target both panels share — so
     the two boxes stay identical even at the clamp bounds (a per-canvas clamp
     would leave panels with different chrome at different outer heights). Each
     panel then subtracts its own chrome; the canvas floor only guards a
     pathologically short window. */
  const outer = Math.max(560, Math.min(vh - DESK_VMARGIN, 1000));
  return Math.max(260, outer - chrome);
}

/* renderHeatmap draws the map in this order, which is also the paint order:
   lamp and stamp, legend, canvas, then each sector (header strip, industry
   bands, tiles), and the two hover frames last so they sit above the tiles.
   Each part below is one function; `map` carries what they share. */
const HEAT_HEAD = 16;   /* sector header strip, px */
const HEAT_BAND = 11;   /* industry band, px */

function renderHeatmap(hm, lamp) {
  heatState = { hm, lamp };
  activeCap = (hm && hm.scaleCap) || HEAT.cap;   /* per-universe color scale */
  const svg = document.getElementById('heatmapSvg');
  while (svg.firstChild) svg.removeChild(svg.firstChild);
  heatLampAndStamp(hm, lamp);
  if (!hm || !hm.sectors || !hm.sectors.length) {
    document.getElementById('heatSource').textContent = 'No heatmap in the latest snapshot — it fills in after the next refresh.';
    return;
  }
  /* Populate the legend BEFORE measuring the chrome — it sits below the canvas,
     and an empty legend row would under-measure the panel on the first render,
     leaving the heatmap a touch too tall to match the chart (Codex #131). */
  renderHeatLegend();
  const { W, H } = heatCanvas(svg);
  const map = { svg, W, H, hover: heatHover(svg, document.getElementById('heatTip'), W, H) };
  for (const s of squarify(hm.sectors.map(s => ({ ...s, value: s.cap })), 0, 0, W, H)) heatDrawSector(map, s);
  svg.appendChild(map.hover.focusGroup);
  svg.appendChild(map.hover.focusTile);
  renderHeatTable(hm);   /* legend was rendered up-front, before the measure */
}

function heatLampAndStamp(hm, lamp) {
  const lampEl = document.getElementById('heatLamp');
  lampEl.className = 'lamp ' + lamp.cls; lampEl.textContent = lamp.text;
  /* Heatmap tiles ARE price data, so they get the same price-bound treatment as
     the Markets panel: a live delay figure while the session is open, "at close"
     once it shuts (owner ruling 2026-07-28) — otherwise the two panels would
     disagree about the same closing prices. */
  applyLampStamp(
    document.getElementById('heatStamp'),
    /* a cut that trades around the clock (crypto, futures, world) is lamped by the age of its quotes alone */
    hm ? liveLampFor(hm.generatedAt, hm.asOf, !hm.aroundClock) : null,
  );
}

/* Sizes the SVG, paints its background and defines the tile bevel. Returns the
   canvas size in px. */
function heatCanvas(svg) {
  /* Render at the container's true pixel size (the panel now spans the full
     width): 1 viewBox unit = 1 rendered px, so label px thresholds are honest
     and text isn't stretched by aspect mismatch. */
  const W = Math.max(320, Math.round(svg.parentElement.clientWidth || 1200));
  const H = Math.round((deskChartHeight(svg) + DESK_HEAT_BOOST) * DESK_HEAT_LENGTHEN);   /* viewport-fit + 1in, +10% length (owner 2026-07-21) */
  svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
  svg.style.height = H + 'px';
  svg.appendChild(svgEl('rect', { x: 0, y: 0, width: W, height: H, fill: HEAT.canvas }));

  /* shared tile bevel: a corner-weighted vignette (clear center → shaded
     rim; r=70.7% puts the full shade exactly at the corners). Text-safe on
     every tile because glyph contrast is carried by the label halo, not the
     tile fill (see heatText). */
  const defs = svgEl('defs', {});
  const gloss = svgEl('radialGradient', { id: 'heatGloss', r: '70.7%' });
  for (const [off, op] of [[0, 0], [0.72, 0], [1, 0.16]]) {
    gloss.appendChild(svgEl('stop', { offset: off, 'stop-color': '#000000', 'stop-opacity': op }));
  }
  defs.appendChild(gloss);
  svg.appendChild(defs);
  return { W, H };
}

/* Puts a hover frame on a box (a tile or a whole sector), 1px inside it. */
function heatFrame(frame, box) {
  frame.setAttribute('x', box.x + 1); frame.setAttribute('y', box.y + 1);
  frame.setAttribute('width', Math.max(box.w - 2, 1)); frame.setAttribute('height', Math.max(box.h - 2, 1));
  frame.setAttribute('visibility', 'visible');
}

/* The hover state of one render: a yellow outline around the hovered stock's
   whole sector, a white outline on the tile itself, the sector's header strip
   lit, and the hover card — the finviz interaction. The caller appends
   focusGroup and focusTile last so they paint above the tiles. */
function heatHover(svg, tip, W, H) {
  const sectorGeo = new Map();   /* sector name → full rect, for the sector-wide focus frame */
  const sectorHead = new Map();  /* sector name → {rect, text} header strip, lit on hover */
  let litHead = null;
  const focusGroup = svgEl('rect', { fill: 'none', stroke: HEAT.focus, 'stroke-width': 2, rx: 2, visibility: 'hidden', 'pointer-events': 'none' });
  const focusTile = svgEl('rect', { fill: 'none', stroke: '#FFFFFF', 'stroke-width': 1.5, rx: 2, visibility: 'hidden', 'pointer-events': 'none' });
  const unlightHead = () => {
    if (!litHead) return;
    litHead.rect.setAttribute('fill', HEAT.canvas);
    litHead.text.setAttribute('fill', '#D9DEE8');
    litHead = null;
  };

  const show = (t, sector) => {
    clearTimeout(tip._hideTimer);
    /* new sector under the pointer ⇒ scroll the peer list back to the top
       (moving between tiles of the SAME sector keeps the reading position) */
    const sectorChanged = tip._sectorShown !== sector.name;
    tip._sectorShown = sector.name;
    unlightHead();
    const head = sectorHead.get(sector.name);   /* light the whole sector's header strip */
    if (head) {
      head.rect.setAttribute('fill', HEAT.focus);
      head.text.setAttribute('fill', '#111111');
      litHead = head;
    }
    const g = sectorGeo.get(sector.name);        /* frame the WHOLE sector */
    if (g) heatFrame(focusGroup, g);
    heatFrame(focusTile, t);
    heatTipFill(tip, t, sector);
    tip.style.display = 'block';
    if (sectorChanged) tip.scrollTop = 0;
    heatTipPlace(tip, svg.parentElement.getBoundingClientRect(), W, H, g || t, t.y);
  };
  const hideHover = () => {
    tip.style.display = 'none';
    tip.scrollTop = 0;
    tip._sectorShown = null;
    unlightHead();
    focusGroup.setAttribute('visibility', 'hidden');
    focusTile.setAttribute('visibility', 'hidden');
  };
  /* leaving a tile schedules the hide instead of firing it, so the pointer
     can travel INTO the tip and wheel-scroll the full peer list. State
     lives ON the tip element: the listeners are wired once, but hideHover
     is a fresh closure every render. */
  tip._hide = hideHover;
  const scheduleHide = () => { clearTimeout(tip._hideTimer); tip._hideTimer = setTimeout(hideHover, 140); };
  if (!tip.dataset.wired) {
    tip.dataset.wired = '1';
    tip.addEventListener('pointerenter', () => clearTimeout(tip._hideTimer));
    tip.addEventListener('pointerleave', () => { if (tip._hide) tip._hide(); });
  }
  return { sectorGeo, sectorHead, focusGroup, focusTile, show, scheduleHide };
}

/* finviz-style hover card: SECTOR header, the hovered stock in bold with
   last price + full name, then EVERY stock in the sector by cap. */
function heatTipFill(tip, t, sector) {
  while (tip.firstChild) tip.removeChild(tip.firstChild);
  tip.appendChild(el('div', 'tip-head', sector.name.toUpperCase()));
  const dir = p => p > 0 ? 'up' : p < 0 ? 'down' : '';
  const cur = el('div', 'tip-main');
  cur.appendChild(el('span', 'tip-sym', t.sym));
  if (Number.isFinite(t.last)) cur.appendChild(el('span', 'tip-price ' + dir(t.pct), fmtPrice(t.last)));
  cur.appendChild(el('span', dir(t.pct), fmtPct(t.pct)));
  tip.appendChild(cur);
  /* Post-market print (owner request 2026-07-30). It goes in the TOOLTIP, not
     on the tile: ~2000 tiles means a tile is a few pixels tall at the tail and
     a second number simply will not fit. The TINT also stays keyed to the
     regular day-% — re-tinting only the names that happen to have an
     after-hours trade would make the map compare two different measurements
     side by side, which is the whole failure mode this desk keeps fixing.
     Re-tinting the WHOLE map by extended % is a separate control, not built. */
  if (t.extPct != null) {
    const x = el('div', 'tip-ext');
    x.appendChild(el('span', 'tip-ext-tag', 'After hours'));
    if (Number.isFinite(t.extLast)) x.appendChild(el('span', 'tip-price ' + dir(t.extPct), fmtPrice(t.extLast)));
    x.appendChild(el('span', dir(t.extPct), fmtPct(t.extPct)));
    tip.appendChild(x);
  }
  tip.appendChild(el('div', 'tip-name', (t.name && t.name !== t.sym ? t.name + ' · ' : '') + fmtCap(t.cap)));
  /* EVERY member of the hovered SECTOR (owner ruling 2026-07-14, extended
     to the whole sector) — the tip scrolls when the list outgrows its max
     height */
  const peers = sector.tiles.slice().sort((a, b) => b.cap - a.cap);
  for (const p of peers) {
    const row = el('div', 'tip-row' + (p.sym === t.sym ? ' tip-cur' : ''));
    row.appendChild(el('span', '', p.sym));
    row.appendChild(el('span', 'tip-price', Number.isFinite(p.last) ? fmtPrice(p.last) : ''));
    row.appendChild(el('span', dir(p.pct), fmtPct(p.pct)));
    tip.appendChild(row);
  }
}

/* Places the shown hover card beside `box` (the hovered sector, or the tile
   when the sector has no box), at the height of the tile's top `py`. `wrap` is
   the map container's rect; W and H are the canvas size. */
function heatTipPlace(tip, wrap, W, H, box, py) {
  const sx = wrap.width / W, sy = wrap.height / H;
  /* The card lists the WHOLE sector and frames the whole sector group, so it
     must sit OUTSIDE that sector's box — otherwise it buries the very tiles
     the reader is trying to pick (right-edge sectors like Energy). Anchor to
     the sector's right edge; flip to the left of its left edge when the card
     would overrun the container. Measured width beats the old fixed clamp,
     which pinned the card back over right-hand sectors. */
  const gap = 8;
  const tipW = tip.offsetWidth;
  const secRight = (box.x + box.w) * sx;
  const secLeft = box.x * sx;
  let left = secRight + gap;
  if (left + tipW > wrap.width) {
    const flipped = secLeft - gap - tipW;
    left = flipped >= 0 ? flipped : Math.max(0, wrap.width - tipW);
  }
  tip.style.left = left + 'px';
  tip.style.top = Math.min(Math.max(py * sy - 8, 0), wrap.height - 40) + 'px';
}

/* One sector: its header strip, then its tiles, nested by industry when the
   sector has the room and the data. */
function heatDrawSector(map, s) {
  const { svg, hover } = map;
  if (s.w < 4 || s.h < HEAT_HEAD + 6) return;
  hover.sectorGeo.set(s.name, { x: s.x, y: s.y, w: s.w, h: s.h });
  if (s.w > 64 && s.h > 40) {
    /* solid header strip (finviz) instead of a floating caption */
    const headRect = svgEl('rect', { x: s.x + 1, y: s.y + 1, width: Math.max(s.w - 2, 1), height: HEAT_HEAD - 2, fill: HEAT.canvas });
    svg.appendChild(headRect);
    const label = svgEl('text', { x: s.x + 5, y: s.y + 12, fill: '#D9DEE8', 'font-size': '10', 'font-weight': '600', 'font-family': 'var(--font-sans)', 'letter-spacing': '.05em' });
    label.textContent = s.name.toUpperCase().slice(0, Math.floor(s.w / 7));
    svg.appendChild(label);
    hover.sectorHead.set(s.name, { rect: headRect, text: label });
  }
  const body = { x: s.x, y: s.y + HEAT_HEAD, w: s.w, h: s.h - HEAT_HEAD };

  /* finviz-style sub-industry nesting when the sector has room + data */
  const byInd = new Map();
  for (const t of s.tiles) {
    const k = t.ind || '';
    if (!byInd.has(k)) byInd.set(k, []);
    byInd.get(k).push(t);
  }
  const groups = [...byInd.entries()].map(([ind, tiles]) => ({
    ind, tiles, cap: tiles.reduce((c, t) => c + t.cap, 0),
  }));
  if (groups.length > 1 && groups.every(g => g.ind) && body.h > 76 && body.w > 100) {
    for (const g of squarify(groups.map(g => ({ ...g, value: g.cap })), body.x, body.y, body.w, body.h)) {
      const hasBand = g.w > 58 && g.h > 40;
      if (hasBand) {
        const bandRect = svgEl('rect', { x: g.x + 1, y: g.y + 1, width: Math.max(g.w - 2, 1), height: HEAT_BAND, fill: HEAT.band });
        svg.appendChild(bandRect);
        const bl = svgEl('text', { x: g.x + 4, y: g.y + 9, fill: HEAT.label, 'font-size': '7', 'font-weight': '600', 'font-family': 'var(--font-sans)', 'letter-spacing': '.04em' });
        bl.textContent = g.ind.toUpperCase().slice(0, Math.floor(g.w / 5));
        svg.appendChild(bl);
      }
      heatDrawTiles(map, g.tiles, g.x, g.y + (hasBand ? HEAT_BAND + 1 : 0), g.w, g.h - (hasBand ? HEAT_BAND + 1 : 0), s);
    }
  } else {
    heatDrawTiles(map, s.tiles, body.x, body.y, body.w, body.h, s);
  }
}

/* The tiles of one sector or industry group, laid out by market cap inside the
   given box, each wired to the hover card. */
function heatDrawTiles(map, tiles, x, y, w, h, sector) {
  const { svg, hover } = map;
  for (const t of squarify(tiles.map(t => ({ ...t, value: t.cap })), x, y, w, h)) {
    if (t.w < 3 || t.h < 3) continue;
    const geo = { x: t.x + 1, y: t.y + 1, width: Math.max(t.w - 2, 1), height: Math.max(t.h - 2, 1), rx: 2 };
    const rect = svgEl('rect', { ...geo, fill: heatColor(t.pct) });
    svg.appendChild(rect);
    svg.appendChild(svgEl('rect', { ...geo, fill: 'url(#heatGloss)', 'pointer-events': 'none' }));
    heatTileLabel(svg, t);
    rect.addEventListener('pointerenter', () => hover.show(t, sector));
    rect.addEventListener('pointerleave', hover.scheduleHide);
  }
}

/* finviz label scaling: the ticker grows to fill its tile (mega-caps read
   from across the room), tiny tiles still print at 6px. Bold sans glyphs
   run ~0.60em wide. The halo carries glyph contrast on any fill, so the
   bevel overlay is text-safe and every threshold can run tight. */
function heatTileLabel(svg, t) {
  const fs = Math.min(t.h * 0.46, (t.w - 6) / (t.sym.length * 0.64), 38);
  if (fs < 6) return;
  const pfs = Math.max(6, Math.round(fs * 0.42));
  const withPct = fs >= 8 && t.h >= fs + pfs + 7 && t.w >= 30;
  const cy = t.y + t.h / 2;
  const symY = withPct ? cy - 1 : cy + fs * 0.36;
  const sym = heatText({ x: t.x + t.w / 2, y: symY, 'text-anchor': 'middle', 'font-size': fs.toFixed(1), 'font-weight': '700', 'font-family': 'var(--font-sans)' }, fs);
  sym.textContent = t.sym;
  svg.appendChild(sym);
  if (withPct) {
    const pctEl = heatText({ x: t.x + t.w / 2, y: cy + pfs + 2, 'text-anchor': 'middle', 'font-size': pfs, 'font-family': 'var(--font-mono)' }, pfs);
    pctEl.textContent = fmtPct(t.pct);
    svg.appendChild(pctEl);
  }
}

function renderHeatLegend() {
  const lg = document.getElementById('heatLegend');
  while (lg.firstChild) lg.removeChild(lg.firstChild);
  /* 13 swatches evenly across the active cap so the ramp reads the same
     width whether the cap is 3 or 5 (only the end labels change) */
  const STEPS = 12;
  lg.appendChild(el('span', '', '−' + activeCap + '%'));
  for (let k = 0; k <= STEPS; k++) {
    const sw = el('span', 'swatch');
    sw.style.background = heatColor(-activeCap + (2 * activeCap) * k / STEPS);
    lg.appendChild(sw);
  }
  lg.appendChild(el('span', '', '+' + activeCap + '%'));
  lg.appendChild(el('span', '', '· tile size = market cap'));
}

function renderHeatTable(hm) {
  const table = document.getElementById('heatTable');
  while (table.firstChild) table.removeChild(table.firstChild);
  const movers = hm.sectors.flatMap(s => s.tiles.map(t => ({ ...t, sector: s.name })))
    .sort((a, b) => Math.abs(b.pct) - Math.abs(a.pct)).slice(0, 12);
  const thead = document.createElement('thead');
  const hr = document.createElement('tr');
  /* recolorForPeriod() rewrites each tile's `pct` to the selected period, so the
     column must name that period — a 1M return under "Day %" reads as a daily move. */
  const pctHead = ({ '1w': '1W %', '1m': '1M %', ytd: 'YTD %' })[mapView.period] || 'Day %';
  for (const name of ['Symbol', 'Sector', 'Last', 'Mkt cap', pctHead]) {
    const th = document.createElement('th'); th.textContent = name; th.setAttribute('scope', 'col');
    hr.appendChild(th);
  }
  thead.appendChild(hr); table.appendChild(thead);
  const tbody = document.createElement('tbody');
  for (const m of movers) {
    const tr = document.createElement('tr');
    for (const [text, cls] of [[m.sym, ''], [m.sector, ''], [Number.isFinite(m.last) ? fmtPrice(m.last) : '—', ''], [fmtCap(m.cap), ''], [fmtPct(m.pct), m.pct > 0 ? 'up' : m.pct < 0 ? 'down' : '']]) {
      const td = document.createElement('td'); td.textContent = text;
      if (cls) td.className = cls;
      tr.appendChild(td);
    }
    tbody.appendChild(tr);
  }
  table.appendChild(tbody);
}

/* ── MAP FILTER bar (finviz-parity; owner request 2026-07-13) ─────────────
   Roster cuts derive from data already on hand: index rosters and theme
   baskets intersect the S&P dataset (config/map-filters.json, owner-editable).
   Russell 2000 and ETFs are each their own desk-heatmap universe — r2k the
   screener's small-cap band (owner request 2026-07-14), ETFs the etfCats
   roster (2026-08-06, replacing a client-side build off the charts payload
   that could only draw the 25 of 40 names that panel happened to carry).
   Every cut carries pctW/pctM/pctYtd from the feed's daily 1y sweep, so the
   period dropdown works wherever those fields are present. */
const MAP_CUTS = [
  ['sp500', 'S&P 500', 'live'],
  ['dj30', 'Dow Jones 30', 'roster'],
  ['ndx100', 'Nasdaq 100', 'roster'],
  ['etf', 'ETFs', 'live'],
  ['themes', 'Themes', 'roster'],
  ['world', 'World', 'extra'],
  ['crypto', 'Crypto', 'extra'],
  ['futures', 'Futures', 'extra'],
  ['r2k', 'Russell 2000', 'r2k'],
];
const MAP_PERIODS = [['1d', '1-Day Performance'], ['1w', '1-Week Performance'], ['1m', '1-Month Performance'], ['ytd', 'YTD Performance']];
let heatBase = null;                        /* raw dataset + lamp from loadHeatmap */
let heatExtra = null;                       /* desk-maps payload (crypto/futures/world, delayed quotes) */
let heatExtraAt = 0;                        /* fetch timestamp — refetch on cut click when stale */
let heatR2k = null;                         /* desk-heatmap universe:r2k payload + lamp */
let heatR2kAt = 0;
let heatR2kErr = '';
let heatEtf = null;                         /* desk-heatmap universe:etf payload + lamp */
let heatEtfAt = 0;
let heatEtfErr = '';
let mapView = { key: 'sp500', period: '1d', filters: null };

/* period support: '1d' always; longer periods need pctW/pctM/pctYtd on the
   tiles (feed's daily 1y sweep — absent for a few minutes after a cold
   function boot, and always absent in demo) */
const PERIOD_FIELD = { '1w': 'pctW', '1m': 'pctM', 'ytd': 'pctYtd' };
/* Unlocks 1W/1M/YTD only if some tile actually carries a usable reading.
   Sampling one tile for `pctW !== undefined` was too weak: the feed records
   symbols it could not price with a null reading, so a single null-valued
   first tile would open the dropdown onto a period that renders nothing. */
function datasetHasPeriods(hm) {
  if (!hm || !hm.sectors) return false;
  return hm.sectors.some(s => s.tiles.some(t => Number.isFinite(t.pctW)));
}
/* re-color a cut by the selected period; tiles without that period drop out */
function recolorForPeriod(hm, period) {
  if (!hm || period === '1d') return hm;
  const field = PERIOD_FIELD[period];
  const sectors = hm.sectors.map(s => {
    const tiles = s.tiles.filter(t => Number.isFinite(t[field])).map(t => ({ ...t, pct: t[field] }));
    return { name: s.name, cap: tiles.reduce((a, t) => a + t.cap, 0), tiles };
  }).filter(s => s.tiles.length);
  return { ...hm, sectors };
}

/* The ETF cut used to be assembled HERE, out of the charts workbench payload —
   which meant a tile existed only if that panel happened to carry the symbol's
   full 800-bar OHLCV series. It did not for 15 of the banded names, so the map
   drew 25 of 40 for its whole life — 20 properly banded plus 5 swept into a
   catch-all bucket, which is what hid the mismatch. It is now its own
   desk-heatmap universe, like r2k: the roster and its bands come from the one
   committed object (map-filters.json → etfCats) read on BOTH sides, and the
   periods ride the same sweep every other cut uses. */

function applyMapView() {
  if (!heatBase) return;
  const label = (MAP_CUTS.find(([k]) => k === mapView.key) || [])[1] || 'S&P 500';
  /* gate first: a period the current cut can't express falls back to 1d
     BEFORE rendering, so a cut switch never paints an empty map */
  const cutDataset = mapView.key === 'r2k' ? (heatR2k && heatR2k.hm)
    : mapView.key === 'etf' ? (heatEtf && heatEtf.hm)
      : heatBase.hm;
  /* ETFs no longer get a free pass here. The cut used to compute its own
     periods from chart bars, so it could always answer 1W/1M/YTD; now it reads
     them off the shared sweep like every other cut, and must be gated on the
     sweep having landed — otherwise picking 1M paints an empty map. */
  const multiOk = ['sp500', 'dj30', 'ndx100', 'themes', 'r2k', 'etf'].includes(mapView.key)
    && datasetHasPeriods(cutDataset);
  if (!multiOk && mapView.period !== '1d') mapView.period = '1d';
  const periodLabel = (MAP_PERIODS.find(([k]) => k === mapView.period) || [])[1] || '';
  const colored = mapView.period === '1d' ? 'day % change' : periodLabel.toLowerCase();
  let out = heatBase.hm;
  let lamp = heatBase.lamp;
  let note = 'Sized by market cap · colored by ' + colored;
  if (mapView.key === 'dj30' || mapView.key === 'ndx100') {
    const set = new Set((mapView.filters || {})[mapView.key] || []);
    const sectors = out.sectors.map(s => {
      const tiles = s.tiles.filter(t => set.has(t.sym) || set.has(t.sym.replace('.', '-')));
      return { name: s.name, cap: tiles.reduce((a, t) => a + t.cap, 0), tiles };
    }).filter(s => s.tiles.length).sort((a, b) => b.cap - a.cap);
    out = { ...out, sectors };
    note = 'Hand-kept roster ∩ dataset (' + sectors.reduce((a, s) => a + s.tiles.length, 0) + ' names) · sized by cap · ' + colored;
  } else if (mapView.key === 'etf') {
    out = heatEtf ? heatEtf.hm : null;
    lamp = heatEtf ? heatEtf.lamp : lamp;
    note = out ? 'Sized by 3-month avg dollar volume · colored by ' + colored
      : heatEtfErr ? heatEtfErr + ' — click again in a minute'
        : 'Loading the ETF map…';
  } else if (mapView.key === 'themes') {
    /* thematic regroup of the S&P dataset — rosters in config/map-filters.json */
    const themes = (mapView.filters || {}).themes || {};
    const bySym = new Map();
    for (const s of heatBase.hm.sectors) for (const t of s.tiles) bySym.set(t.sym, t);
    const sectors = Object.entries(themes).map(([name, syms]) => {
      const tiles = syms.map(sym => bySym.get(sym)).filter(Boolean).map(t => ({ ...t, ind: '' }));
      return { name, cap: tiles.reduce((a, t) => a + t.cap, 0), tiles };
    }).filter(s => s.tiles.length).sort((a, b) => b.cap - a.cap);
    out = { ...heatBase.hm, sectors };
    note = 'Hand-kept theme baskets over the S&P dataset · sized by cap · ' + colored;
  } else if (mapView.key === 'r2k') {
    out = heatR2k ? heatR2k.hm : null;
    lamp = heatR2k ? heatR2k.lamp : lamp;
    note = out ? (heatR2k.hm.note || 'Small-cap band') + ' · screener sectors · sized by cap · ' + colored
      : heatR2kErr ? heatR2kErr + ' — click again in a minute'
      : 'Loading small caps…';
  } else if (mapView.key === 'crypto' || mapView.key === 'futures' || mapView.key === 'world') {
    const cut = heatExtra && heatExtra.cuts && heatExtra.cuts[mapView.key];
    /* the stamp carries the fetch time (local zone) — this cut is delayed-live, not EOD */
    out = cut ? { asOf: heatExtra.asOf, generatedAt: heatExtra.generatedAt, aroundClock: true, sectors: cut.sectors } : null;
    lamp = cut ? liveLampFor(heatExtra.generatedAt, heatExtra.asOf) : lamp;
    note = cut ? 'Hand-weighted tiles (config/map-filters.json) · delayed quotes · day % change'
      : heatExtraErr ? heatExtraErr + ' — click again in a minute'
      : 'Loading delayed quotes…';
  }
  /* every cut re-colors by period from the feed's pctW/pctM/pctYtd fields —
     the ETF cut included: desk-heatmap's etf universe carries them, and multiOk
     above already unlocks 1W/1M/YTD for it (a guard here left the map coloured by
     day-% under a "1-Month Performance" label) */
  /* the feed says when most day-%s could not be refreshed from the quote source and are the screener's, which can lag */
  if (out && /may lag/.test(String(out.source || ''))) note += ' · some day % may lag';
  out = recolorForPeriod(out, mapView.period);
  if (out) out.scaleCap = HEAT_CAP_FOR(mapView.key); /* small caps get the wider ±5% ramp */
  document.getElementById('heatTitle').textContent = 'Heatmap — ' + label;
  renderHeatmap(out, lamp);
  document.getElementById('heatSource').textContent = note;
  /* period choices: ETFs always (own history); stock cuts once the feed's
     period sweep has landed; extras (delayed spot quotes) stay 1-day */
  const sel = document.getElementById('heatPeriod');
  for (const opt of sel.options) opt.disabled = !multiOk && opt.value !== '1d';
  sel.value = mapView.period;
}

function wireMapFilter() {
  const nav = document.getElementById('mapFilterNav');
  for (const [key, label, kind] of MAP_CUTS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'map-filter-btn';
    b.textContent = label;
    b.setAttribute('aria-current', String(key === mapView.key));
    if (kind === 'extra' || kind === 'r2k') {
      b.disabled = true;                       /* enabled in live mode (loadHeatmap) */
      b.title = 'Loads delayed quotes when the desk is live';
      b.dataset.extra = '1';
      b.addEventListener('click', () => {
        mapView.key = key;
        for (const other of nav.children) other.setAttribute('aria-current', String(other === b));
        applyMapView();                        /* period auto-falls back if unsupported */
        if (kind === 'r2k') refreshR2kMap();
        else refreshExtraMaps();               /* re-pull if the 2-min window lapsed */
      });
    } else {
      b.addEventListener('click', () => {
        mapView.key = key;
        for (const other of nav.children) other.setAttribute('aria-current', String(other === b));
        applyMapView();
        /* Fetched on click, not on load — same reasoning as the extra cuts: a
           feed error at paint would trip the S1 console gate, and most sessions
           never open this cut. In demo the call is a no-op and the dataset is
           already seeded. */
        if (key === 'etf') refreshEtfMap();
      });
    }
    nav.appendChild(b);
  }
  const sel = document.getElementById('heatPeriod');
  for (const [val, label] of MAP_PERIODS) {
    const o = document.createElement('option');
    o.value = val; o.textContent = label;
    sel.appendChild(o);
  }
  sel.value = mapView.period;
  sel.addEventListener('change', () => {
    mapView.period = sel.value;
    applyMapView();
  });
}

/* Crypto/Futures/World: delayed quotes through the desk-maps edge function
   (fixed server-side roster, no PIN). Deliberately NEVER fired on page load —
   an unreachable endpoint would log a resource error and trip the S1
   console-error gate; the fetch is user-initiated (cut click) only, and
   re-fires once the function's 2-min cache window has lapsed. Failures keep
   the last good payload. */
let heatExtraErr = '';
async function refreshExtraMaps() {
  if (DESK.mode === 'demo' || !DESK_DB.url) return;
  if (heatExtra && Date.now() - heatExtraAt < 120000) return;
  if (heatExtraErr) { heatExtraErr = ''; applyMapView(); }   /* pressed again after a failure: it says it is loading, not that it failed */
  try {
    const out = await deskMaps();
    if (!out.ok || !out.cuts) throw new Error(out.error || 'no cuts');
    heatExtra = out;
    heatExtraAt = Date.now();
    heatExtraErr = '';
  } catch (e) { heatExtraErr = heatExtra ? '' : deskWhy(e, 'Delayed quotes unavailable right now'); /* keep last good */ }
  if (mapView.key === 'crypto' || mapView.key === 'futures' || mapView.key === 'world') applyMapView();
}

/* Russell 2000 cut — its own desk-heatmap universe (screener small-cap
   band, top 300). 5-min client window; the function's own session-aware
   cache does the real rate limiting. */
async function refreshR2kMap() {
  if (DESK.mode === 'demo' || !DESK_DB.url) return;
  if (heatR2k && Date.now() - heatR2kAt < 300000) return;
  if (heatR2kErr) { heatR2kErr = ''; applyMapView(); }
  try {
    const out = await deskFeed('desk-heatmap', { universe: 'r2k' });
    heatR2k = { hm: out, lamp: liveLampFor(out.generatedAt, out.asOf, true) };
    heatR2kAt = Date.now();
    heatR2kErr = '';
  } catch (e) { heatR2kErr = heatR2k ? '' : deskWhy(e, 'Small-cap quotes unavailable right now'); /* keep last good */ }
  if (mapView.key === 'r2k') applyMapView();
}

/* ETF cut — its own desk-heatmap universe. 40 names is one quote batch and one
   sweep nudge, so this converges on the first call rather than over hours like
   the stock universes. Demo mode is served locally: the cut must keep working
   under ?demo=1, and nothing may call the live feed there. */
async function refreshEtfMap() {
  if (DESK.mode === 'demo' || !DESK_DB.url) return;
  if (heatEtf && Date.now() - heatEtfAt < 300000) return;
  if (heatEtfErr) { heatEtfErr = ''; applyMapView(); }
  try {
    const out = await deskFeed('desk-heatmap', { universe: 'etf' });
    heatEtf = { hm: out, lamp: liveLampFor(out.generatedAt, out.asOf, true) };
    heatEtfAt = Date.now();
    heatEtfErr = '';
  } catch (e) { heatEtfErr = heatEtf ? '' : deskWhy(e, 'ETF quotes unavailable right now'); /* keep last good */ }
  if (mapView.key === 'etf') applyMapView();
}

/* Collapsed by default (owner request 2026-07-31). The gate is deliberately in
   loadHeatmap itself rather than only at the call site: the panel is refreshed
   from the poller too, and a collapsed panel must not quietly keep paying for
   the desk's heaviest feed on a timer. Since 2026-12-09 (dashboard review E8,
   owner "Yes to all") `force` is NOT exempt any more: "Refresh now" with the map
   collapsed fetched a map nobody could see (up to ~5 s upstream); it now only
   marks the map, and the next open asks for it fresh (`hmForceOnOpen`). An
   open is drawn first under a lamp aged from the map's own stamp (relampHeat),
   so a map kept from an earlier open never reads LIVE while its fetch is out. */
const HM_OPEN_KEY = 'hm_open_v1';
let hmOpen = false, hmForceOnOpen = false;
try { hmOpen = localStorage.getItem(HM_OPEN_KEY) === '1'; } catch { /* private mode */ }

function renderHeatToggle() {
  const btn = document.getElementById('heatToggle');
  const body = document.getElementById('heatBody');
  if (!btn || !body) return;
  btn.textContent = hmOpen ? 'Hide' : 'Show';
  btn.setAttribute('aria-expanded', hmOpen ? 'true' : 'false');
  body.hidden = !hmOpen;
}

function wireHeatToggle() {
  const btn = document.getElementById('heatToggle');
  if (!btn) return;
  btn.addEventListener('click', () => {
    hmOpen = !hmOpen;
    try { localStorage.setItem(HM_OPEN_KEY, hmOpen ? '1' : '0'); } catch { /* private mode */ }
    renderHeatToggle();
    /* First open is what triggers the fetch — nothing was loaded while closed. */
    if (hmOpen) {
      relampHeat();
      const force = hmForceOnOpen;
      hmForceOnOpen = false;
      loadHeatmap(force);
    }
  });
  renderHeatToggle();
}

async function loadHeatmap(force) {
  if (!hmOpen) { if (force) hmForceOnOpen = true; return; }   /* collapsed → costs nothing, "Refresh now" included */
  if (!heatBase) document.getElementById('heatSource').textContent = 'Loading the heatmap…';   /* the map below or the failure line replaces it */
  if (!mapView.filters) {
    try { mapView.filters = await fetchPublic('config/map-filters.json'); }
    catch { mapView.filters = {}; }
  }
  /* extra cuts are clickable in live mode; their data loads on first click */
  if (DESK.mode !== 'demo' && DESK_DB.url) {
    for (const b of document.querySelectorAll('.map-filter-btn[data-extra]')) {
      b.disabled = false;
      b.removeAttribute('title');
    }
  }
  if (DESK.mode !== 'demo') {
    let why = '';
    /* the cuts with a feed of their own used to refresh on a click alone: the one on screen now follows the poll too */
    if (heatBase) { if (['crypto', 'futures', 'world'].includes(mapView.key)) refreshExtraMaps(); else if (mapView.key === 'r2k') refreshR2kMap(); else if (mapView.key === 'etf') refreshEtfMap(); }
    try {
      const hm = await deskFeed('desk-heatmap', force ? { force: true } : undefined);
      clearTimeout(heatRetry.timer); heatRetry.wait = 0;
      heatBase = { hm, lamp: liveLampFor(hm.generatedAt, hm.asOf, true) };
      feedLanded.heat = Date.now();
      renderAfterFetch(applyMapView);
      return;
    } catch (e) { why = deskWhy(e, 'Heatmap feed unreachable', 'No answer came from the heatmap feed'); /* failure paths below */ }
    if (heatBase) {   /* poller failure: keep the last good map, under a lamp that has aged with it */
      renderAfterFetch(relampHeat);
      return;
    }
    /* LIVE first-load failure: real data or NOTHING (owner ruling 2026-07-22
       — the old silent buildDemoHeatmap() fallback put FABRICATED prices on a
       live desk). Blank canvas + STALE lamp + a fast retry chain (15s → 30s →
       60s cap), instead of sitting on fake tiles until the 5/60-min poller. */
    renderHeatmap(null, { cls: 'lamp--stale', text: 'STALE' });
    document.getElementById('heatSource').textContent = why + ' — nothing shown until real data arrives. Retrying…';
    armLiveRetry(heatRetry, loadHeatmap, () => Boolean(heatBase));
    return;
  }
  heatBase = { hm: buildDemoHeatmap(), lamp: { cls: 'lamp--demo', text: 'Demo' } };
  /* The ETF cut is a live universe now, so demo has to seed it here — there is
     no charts payload for it to fall out of any more. Built from the same
     etfCats object the live roster uses (loaded just above). */
  const demoEtf = buildDemoEtfMap((mapView.filters || {}).etfCats);
  if (demoEtf) heatEtf = { hm: demoEtf, lamp: { cls: 'lamp--demo', text: 'Demo' } };
  applyMapView();
}

/* re-render the treemap at the new container size (debounced) */
let heatResizeTimer = 0;
window.addEventListener('resize', () => {
  if (!heatState) return;
  clearTimeout(heatResizeTimer);
  heatResizeTimer = setTimeout(() => renderHeatmap(heatState.hm, heatState.lamp), 150);
});
