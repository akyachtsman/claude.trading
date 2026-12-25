// Scenarios for the Heat Map panel (the table of all scenarios: docs/testing/scenarios.md).
// Shared fixtures and helpers: lib/desk.js. Scenario numbers never change, whichever file holds them.

import { test, expect } from './lib/desk.js';

/** Opens the demo desk with the heatmap expanded and its `.heat-label` tiles drawn (S46/S47 read the labels). */
async function openHeatmap(page) {
  await page.goto('./?demo=1');
  await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
  const toggle = page.locator('#heatToggle');
  if (await toggle.count()) await toggle.click();
  await page.waitForFunction(
    () => document.querySelectorAll('#heatmapSvg text.heat-label').length > 20,
    null, { timeout: 20000 },
  );
}

// S13 — Heatmap MAP FILTER rail: index cuts re-render the treemap, the ETF cut
// draws one tile per banded ETF and unlocks multi-period performance,
// unfetched feeds stay disabled.
test('S13: heatmap map-filter cuts and period select respond', async ({ page, renderWitness }) => {
  renderWitness();
  await page.goto('./?demo=1');
  // The panel is COLLAPSED by default now (owner request 2026-07-31, load
  // time) and fetches nothing until opened, so the cut/period assertions below
  // have to open it first. Asserted rather than just clicked through: "closed
  // on arrival" is the behaviour that keeps the desk's heaviest feed off the
  // boot path, and a regression there would otherwise show up only as a slow
  // dashboard, which no test would catch.
  await expect(page.locator('#heatBody'), 'heatmap starts collapsed').toBeHidden();
  await expect(page.locator('#heatToggle')).toHaveAttribute('aria-expanded', 'false');
  await page.locator('#heatToggle').click();
  await expect(page.locator('#heatBody')).toBeVisible();

  const svg = page.locator('#heatmapSvg');
  await expect(svg.locator('rect').first()).toBeVisible({ timeout: 10000 });
  const allCount = await svg.locator('rect').count();

  // Dow 30 cut: fewer tiles, aria-current moves, title updates
  await page.locator('.map-filter-btn', { hasText: 'Dow Jones 30' }).click();
  await expect(page.locator('#heatTitle')).toContainText('Dow Jones 30');
  const djCount = await svg.locator('rect').count();
  expect(djCount, 'Dow 30 cut must shrink the map').toBeLessThan(allCount);
  await expect(page.locator('.map-filter-btn', { hasText: 'Dow Jones 30' })).toHaveAttribute('aria-current', 'true');

  // period select gated: stock cuts are 1-day only
  const periodOpts = page.locator('#heatPeriod option');
  expect(await periodOpts.count()).toBe(4);
  expect(await periodOpts.nth(2).isDisabled(), '1-Month must be disabled on a stock cut').toBe(true);

  // ETF map: its own desk-heatmap universe since 2026-08-06 (was assembled
  // client-side from the charts payload, which could only draw the names that
  // panel happened to carry — 25 of 35 banded ETFs, for its whole life).
  //
  // The assertion that guards that bug is EVERY BANDED ETF GETS A TILE, read
  // off the dataset rather than counted in the SVG: tiles are bare <rect>s
  // with no class, sub-3px tiles are skipped by design, and the gloss overlay
  // adds a second rect per tile — so a DOM count would be both ambiguous and
  // flaky at small viewports, exactly where a dropped tile matters least and a
  // false failure matters most.
  await page.locator('.map-filter-btn', { hasText: 'ETFs' }).click();
  await expect(page.locator('#heatTitle')).toContainText('ETFs');
  await expect(svg.locator('rect').first()).toBeVisible();
  const etf = await page.evaluate(() => ({
    roster: Object.keys((mapView.filters || {}).etfCats || {}).length,
    tiles: heatEtf ? heatEtf.hm.sectors.reduce((a, s) => a + s.tiles.length, 0) : 0,
    bands: heatEtf ? heatEtf.hm.sectors.map(s => s.name) : [],
    withPeriods: heatEtf
      ? heatEtf.hm.sectors.reduce((a, s) => a + s.tiles.filter(t => Number.isFinite(t.pctW)).length, 0)
      : 0,
  }));
  expect(etf.roster, 'etfCats roster must be non-empty').toBeGreaterThan(0);
  expect(etf.tiles, 'every banded ETF must get a tile — this is the 2026-08-06 fix')
    .toBe(etf.roster);
  // No catch-all band. The old client build grouped unknown symbols under a
  // literal 'ETFs' bucket, so a roster/band mismatch hid inside a junk drawer
  // instead of failing visibly.
  const known = await page.evaluate(() => [...new Set(Object.values((mapView.filters || {}).etfCats || {}))]);
  expect(etf.bands.filter(b => !known.includes(b)), 'no catch-all band').toEqual([]);
  expect(etf.withPeriods, 'ETF tiles must carry sweep periods').toBe(etf.roster);

  expect(await periodOpts.nth(2).isDisabled(), '1-Month must be enabled on the ETF cut').toBe(false);
  await page.locator('#heatPeriod').selectOption('1m');
  await expect(page.locator('#heatSource')).toContainText(/1-month/i);
  await expect(page.locator('#heatSource')).toContainText(/dollar volume/i);
  await page.locator('#heatPeriod').selectOption('1d');

  // Themes regroups the S&P dataset client-side
  await page.locator('.map-filter-btn', { hasText: 'Themes' }).click();
  await expect(page.locator('#heatTitle')).toContainText('Themes');
  expect(await svg.locator('rect').count()).toBeGreaterThan(10);

  // feeds that need the nightly maps run stay disabled in demo
  for (const label of ['Russell 2000', 'World', 'Crypto', 'Futures']) {
    await expect(page.locator('.map-filter-btn', { hasText: label })).toBeDisabled();
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO 46 — heatmap label halo, measured on the RENDERED page
//
// WHY THIS IS A BROWSER TEST. Heatmap tile labels sit on a DYNAMIC colour ramp,
// so AA is carried by a halo stroke under each glyph rather than by a token
// pair. check-contrast.js asserted that by READING scripts/app.js, and over five
// review rounds on PR #283 that produced seventeen ways for valid source to
// satisfy the check while the rendered labels lost their halo — ending with an
// entirely UNUSED object literal of the right shape, and a `stroke-width: 0`
// that specifies a perfect halo and paints nothing. No source analysis closes
// either: a check satisfied by dead code is not a check.
//
// SELECTION IS BY MARKER, NEVER BY THE PROPERTY UNDER TEST. The first version
// selected "labels that have a stroke" and asserted they have a halo — which
// passes vacuously when the halo is deleted, and (Codex P2, round 7) still
// passed when SOME labels regressed: changing fill and stroke TOGETHER on half
// of them kept the survivors satisfying every clause, because the inferred ink
// was tallied from the haloed set itself. `heatText` now stamps `.heat-label`,
// so membership is decided by the renderer and cannot move with the colours.
// Sector and industry captions are correctly excluded — they sit on a FIXED band
// fill and are covered by the token gate.
//
// A HALO IS ONLY A HALO IF IT PAINTS A SOLID OUTLINE UNDER THE GLYPH. Each of
// these was a separate way to keep every colour reading correctly while
// rendering no halo (rounds 6-7):
//   * stroke-width 0                → nothing drawn
//   * stroke-opacity, opacity or fill-opacity, or alpha in either colour
//   * stroke-dasharray '0 10000'    → a dash pattern with no visible dash
//   * paint-order 'fill stroke'     → contains "stroke", paints it OVER the glyph
//   * display:none, visibility:hidden, empty text, a zero-size box, a transform
//     putting the label off-canvas → every
//     computed colour still reads correctly on an element painting nothing
// Opacity is required to be FULL rather than merely non-zero, on the same rule
// check-contrast.js applies to tokens: a translucent colour has no contrast
// ratio of its own, and compositing needs a background this page does not have
// (the tile beneath is the dynamic ramp — which is the whole reason the halo
// exists).
//
// RESIDUAL, stated rather than implied: this asserts the properties that decide
// whether a stroke paints a solid outline. It does not sample pixels, so a
// mechanism that defeats all of them at once (a filter, a mask, a clip) would
// pass. Pixel sampling is the only thing above this rung.
test('S46: heatmap tile labels carry a painted halo meeting AA, as rendered', async ({ page, renderWitness }) => {
  renderWitness();
  await openHeatmap(page);

  const report = await page.evaluate(() => {
    const lin = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
    // Colour parsing has a CANVAS FALLBACK, and it is a FALSE-FAILURE fix rather
    // than an evasion fix (Codex P2, round 12). getComputedStyle may preserve a
    // functional syntax — `oklch()`, `color(display-p3 …)`, `lab()` — instead of
    // serialising to rgb(). The regex returned null on those, so a legitimate,
    // fully-opaque, high-contrast palette would have failed this blocking gate as
    // "unreadable". The browser is the only thing that knows every syntax it
    // supports, so ask it: a 1x1 canvas normalises anything assignable to
    // fillStyle. The regex stays as the fast path so the common case is exact.
    const cv = document.createElement('canvas');
    cv.width = 1; cv.height = 1;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    // Reads an alpha component out of a colour STRING, or null when the syntax
    // carries none. Handles both the modern `f(a b c / alpha)` slash form and the
    // legacy `f(a, b, c, alpha)` fourth argument, plus 4-/8-digit hex (whose
    // alpha is 8-bit at source, so no precision is lost there).
    const pctOrNum = (t) => {
      const m = /^\s*([\d.]+)(%?)\s*$/.exec(t);
      return m ? +m[1] / (m[2] ? 100 : 1) : null;
    };
    const explicitAlpha = (s) => {
      const v = (s || '').trim();
      const fn = /^[a-z-]+\((.*)\)$/is.exec(v);
      if (fn) {
        const halves = fn[1].split('/');
        if (halves.length === 2) return pctOrNum(halves[1]);
        const args = fn[1].split(',');
        if (args.length === 4) return pctOrNum(args[3]);
        return null;
      }
      const hex = /^#([0-9a-f]{4}|[0-9a-f]{8})$/i.exec(v);
      if (hex) {
        const h = hex[1];
        return h.length === 8 ? parseInt(h.slice(6), 16) / 255
                              : parseInt(h[3] + h[3], 16) / 255;
      }
      return null;
    };
    const parse = (s) => {
      const v = (s || '').trim();
      if (!v || v === 'none' || v === 'transparent') return null;
      const m = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,/\s]+([\d.]+))?/.exec(v);
      if (m) return { r: +m[1], g: +m[2], b: +m[3], a: m[4] === undefined ? 1 : +m[4] };
      if (!ctx) return null;
      // Canvas silently KEEPS the previous fillStyle when a value is not
      // assignable, so a sentinel is the only way to tell "parsed to black" from
      // "rejected". Two different sentinels, because either one alone is
      // ambiguous for its own colour.
      ctx.fillStyle = '#000000';
      ctx.fillStyle = v;
      const asBlack = ctx.fillStyle;
      ctx.fillStyle = '#ffffff';
      ctx.fillStyle = v;
      if (asBlack === '#000000' && ctx.fillStyle === '#ffffff') return null;
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillRect(0, 0, 1, 1);
      const d = ctx.getImageData(0, 0, 1, 1).data;
      // Alpha comes from the SOURCE STRING at full precision whenever the syntax
      // states one, NEVER from the rasterized byte (Codex P2, round 13):
      // getImageData quantizes alpha to 8 bits, so `oklch(... / 99.99%)` rounds
      // to 255 and reads as fully opaque, slipping past the full-opacity check
      // below. Measured in Chromium: /0.9999 -> byte 255, /0.99 -> byte 252, so
      // the hole admits everything above ~0.998. RGB still comes from the canvas
      // — that quantization is harmless, since a colour this check ACCEPTS is
      // opaque and its channels are only ever used for a contrast ratio.
      // Falling back to the byte when no explicit alpha is found is the safe
      // direction: it never INVENTS opacity, it only declines to override.
      return { r: d[0], g: d[1], b: d[2], a: explicitAlpha(v) ?? d[3] / 255 };
    };
    const lum = (c) => 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
    const ratio = (a, b) => {
      const la = lum(a), lb = lum(b);
      return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
    };
    const num = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : null; };

    const svgBox = document.querySelector('#heatmapSvg').getBoundingClientRect();
    const labels = [...document.querySelectorAll('#heatmapSvg text.heat-label')];
    const failures = [];
    let worst = null;

    for (const el of labels) {
      const cs = getComputedStyle(el);
      const raw = (el.textContent || '').trim();
      const txt = raw.slice(0, 12) || '(blank)';
      const fill = parse(cs.fill);
      const stroke = parse(cs.stroke);

      // A marked element that paints NO GLYPH has no halo either, and every
      // computed-style assertion below would still pass on it (Codex P2, round 9).
      // Each of these is DOM state the render already resolved — no pixel
      // sampling — which is the line these checks are drawn on.
      if (!raw) { failures.push('(blank): a marked label with no text content paints no glyph'); continue; }
      if (cs.display === 'none') { failures.push(`${txt}: display:none — nothing is painted`); continue; }
      if (cs.visibility === 'hidden' || cs.visibility === 'collapse') {
        failures.push(`${txt}: visibility:${cs.visibility} — nothing is painted`); continue;
      }
      // Zero-size covers the remaining geometric ways to paint nothing (a zero
      // font-size, a degenerate transform) without reaching for pixels. Measured,
      // not inferred: a label scrolled out of view still has a box.
      const box = el.getBoundingClientRect();
      if (!(box.width > 0 && box.height > 0)) {
        failures.push(`${txt}: renders a ${box.width}x${box.height} box — nothing is painted`); continue;
      }
      // A box with real dimensions can still be nowhere near the map: a transform
      // on the label or any group above it (`translateX(10000px)`) preserves the
      // size and every paint property while putting the glyph off-canvas (Codex
      // P2, round 11). Tested as INTERSECTION with #heatmapSvg, not containment —
      // a label may legitimately straddle the edge of its own tile — and against
      // the SVG rather than the viewport, so a heatmap scrolled below the fold
      // still passes: both rects move together.
      const onMap = box.right > svgBox.left && box.left < svgBox.right
                 && box.bottom > svgBox.top && box.top < svgBox.bottom;
      if (!onMap) {
        failures.push(
          `${txt}: renders outside #heatmapSvg — label x[${Math.round(box.left)},${Math.round(box.right)}] ` +
          `vs map x[${Math.round(svgBox.left)},${Math.round(svgBox.right)}]`);
        continue;
      }

      // ANCESTOR OPACITY (Codex P2, round 10, and the case that proved my
      // boundary was in the wrong place). `opacity` does NOT inherit and does
      // NOT appear in a descendant's computed value, so `#heatmapSvg { opacity:
      // 0 }` paints the whole subtree transparently while every label below it
      // still reports opacity 1, a valid box, and correct colours. Every other
      // check in this loop reads the ELEMENT; this is the only one that has to
      // walk up. Note the neighbouring hazards do NOT need it and are already
      // covered: `visibility` inherits, and an ancestor `display: none` collapses
      // the descendant's box to 0x0.
      let anc = el.parentElement, faded = null;
      while (anc) {
        const acs = getComputedStyle(anc);
        const av = acs.opacity === '' ? 1 : num(acs.opacity);
        if (av !== null && av !== 1) {
          faded = { on: anc.tagName.toLowerCase() + (anc.id ? '#' + anc.id : ''), v: av };
          break;
        }
        anc = anc.parentElement;
      }
      if (faded) {
        failures.push(`${txt}: ancestor <${faded.on}> has opacity ${faded.v} — the subtree is not fully painted`);
        continue;
      }

      if (!fill) { failures.push(`${txt}: unreadable fill "${cs.fill}"`); continue; }
      if (!stroke) { failures.push(`${txt}: no halo — stroke is "${cs.stroke}"`); continue; }

      // Opacity, in all three places it can be lost.
      if (fill.a !== 1) { failures.push(`${txt}: fill is translucent (alpha ${fill.a})`); continue; }
      if (stroke.a !== 1) { failures.push(`${txt}: halo colour is translucent (alpha ${stroke.a}) — it has no contrast ratio of its own`); continue; }
      const so = cs.strokeOpacity === '' ? 1 : num(cs.strokeOpacity);
      if (so !== 1) { failures.push(`${txt}: stroke-opacity ${so} — the halo is not fully painted`); continue; }
      // `opacity` and `fill-opacity` are the remaining ways to make the label or
      // its ink invisible while every colour above still reads as opaque RGB
      // (Codex P2, round 8). Same computed style, no pixel sampling needed.
      const op = cs.opacity === '' ? 1 : num(cs.opacity);
      if (op !== 1) { failures.push(`${txt}: opacity ${op} — the label is not fully painted`); continue; }
      const fo = cs.fillOpacity === '' ? 1 : num(cs.fillOpacity);
      if (fo !== 1) { failures.push(`${txt}: fill-opacity ${fo} — the ink is not fully painted`); continue; }

      // Width.
      const sw = num(cs.strokeWidth) ?? 0;
      if (!(sw > 0)) { failures.push(`${txt}: stroke-width ${cs.strokeWidth} — nothing is drawn`); continue; }

      // A dash pattern can leave no visible outline while every colour reads
      // correctly (`0 10000`). But rejecting every non-`none` value is a FALSE
      // FAILURE (Codex P2, round 12): `0 0` is an all-zero pattern that renders
      // SOLID, and a blocking gate must not reject a valid render. So the list is
      // parsed and judged on what it paints — a zero-length dash, or any positive
      // gap, means the outline is broken; all-zero means solid.
      const dashRaw = (cs.strokeDasharray || 'none').trim();
      if (dashRaw && dashRaw !== 'none') {
        const parts = dashRaw.split(/[\s,]+/).map(parseFloat).filter((n) => Number.isFinite(n));
        const solid = parts.length === 0 || parts.every((n) => n === 0);
        if (!solid) {
          // An odd-length list repeats doubled, so normalise before pairing.
          const seq = parts.length % 2 ? parts.concat(parts) : parts;
          // The outline is broken IFF some GAP is positive. A zero-length DASH
          // removes nothing, so `5 0 0 0` paints continuously — rejecting it was
          // a false failure (Codex P2, round 13).
          const openGap = seq.some((n, i) => i % 2 === 1 && n > 0);
          if (openGap) {
            failures.push(`${txt}: stroke-dasharray "${dashRaw}" — the halo is not a solid outline`);
            continue;
          }
        }
      }

      // paint-order must put the stroke FIRST: "fill stroke" still contains
      // "stroke" but paints it OVER the glyph, which is the opposite mechanism.
      const first = (cs.paintOrder || 'normal').trim().split(/\s+/)[0];
      if (first !== 'stroke') { failures.push(`${txt}: paint-order "${cs.paintOrder}" — the halo paints OVER the glyph`); continue; }

      const r = ratio(fill, stroke);
      if (worst === null || r < worst) worst = r;
      if (r < 4.5) failures.push(`${txt}: ink/halo contrast ${r.toFixed(2)} (need 4.5)`);
    }

    return { marked: labels.length, failures, worst };
  });

  // The panel must actually have rendered. Demo draws ~101 marked labels; 40
  // leaves room for a narrower viewport without admitting "the heatmap is gone".
  // This is a FLOOR on the panel, not a sample — every marked label is asserted.
  expect(
    report.marked,
    `Only ${report.marked} labels carry the .heat-label marker. Either the heatmap ` +
    'did not render, or heatText stopped stamping the class the selector depends on.',
  ).toBeGreaterThanOrEqual(40);

  expect(
    report.failures,
    `${report.failures.length} of ${report.marked} heatmap labels fail the halo contract:\n  ` +
    report.failures.slice(0, 12).join('\n  '),
  ).toEqual([]);

  test.info().attach('heatmap-label-halo', {
    body: JSON.stringify({ marked: report.marked, worstRatio: report.worst }, null, 2),
    contentType: 'application/json',
  });
});

// ---------------------------------------------------------------------------
// S47 — the ADVISORY half of the halo contract. S46 asks the DOM what every
// label SAYS it paints; this asks the screen what actually arrived.
//
// Five findings closed PR #283 unfixed, and they are ONE class: `stroke-width:
// 0.01px`, a subpixel intersection sliver, a sub-pixel dash gap,
// `transform: scale(0.001)`, an opaque shape appended after the labels
// (`focusGroup`/`focusTile` really are appended after `drawTiles`), and
// `mix-blend-mode: multiply`. Every one leaves EVERY computed value S46 reads
// correct while the glyph rasterises to nothing or composites against something
// other than the pair that was measured. No DOM property answers them.
//
// The method is a DIFFERENCE, which is what lets one measurement cover all five
// instead of five invented thresholds: screenshot the map, hide the labels,
// screenshot again. Pixels that changed are, by construction, exactly what the
// labels put on the screen — after rasterization, after compositing, after
// whatever painted over them. A label that changes nothing reached nobody.
//
// It is ADVISORY (owner ruling 2026-09-01): per-label findings are reported and
// never fail the run, so antialiasing tolerance and per-viewport flake cannot
// block a merge while this proves itself. What IS blocking is the harness's own
// integrity — see the assertions at the bottom. A check that cannot fail is not
// a check, and an advisory verdict resting on a broken measurement is worse
// than no verdict, so "did the sampling actually work" is asserted for real
// while "did every label pass" is only reported.
// ---------------------------------------------------------------------------
test('S47: heatmap labels reach the screen (advisory pixel sampling)', async ({ page, renderWitness }) => {
  renderWitness();
  await openHeatmap(page);

  const svg = page.locator('#heatmapSvg');
  await svg.scrollIntoViewIfNeeded();

  // THE POINTER MUST LEAVE THE MAP BEFORE ANYTHING IS PHOTOGRAPHED, and this is
  // not housekeeping — without it this scenario reports five false findings on a
  // clean render, every run. `#heatToggle` is clicked to open the panel, which
  // leaves the pointer sitting where the button was; the map then draws itself
  // underneath it, `#heatTip` opens on the tile now under the cursor, and that
  // opaque tooltip covers whatever is behind it. Measured on demo at 1440x900:
  // BRK.B, JPM, BAC and two of their percentage labels sampled rgb(241,238,230)
  // — the tooltip's own background — IDENTICALLY in both shots, so the
  // difference correctly reported that they never reached the screen.
  //
  // Which is the mechanism working, not failing: an opaque overlay hiding labels
  // is precisely the finding this scenario exists for (Codex P2, PR #283, on
  // `focusGroup`/`focusTile` being appended after `drawTiles`). It just happened
  // to be the test's own pointer causing it. The tooltip is dismissed and its
  // absence ASSERTED, because a silent reappearance would put those five
  // findings back and they would read as a real regression.
  await page.mouse.move(2, 2);
  await expect(page.locator('#heatTip')).toBeHidden();

  // Geometry BEFORE hiding anything, in CSS px relative to the SVG's own box —
  // the screenshot is cropped to that box, so a label's rect has to be measured
  // against the same origin. A label moved off-canvas keeps its rect, which is
  // the point: it lands outside the crop and samples zero pixels.
  const geom = await page.evaluate(() => {
    const el = document.querySelector('#heatmapSvg');
    const r = el.getBoundingClientRect();
    // user units -> CSS px, so an UNTRANSFORMED bbox can be sized in the same
    // space as the screenshot. Falls back to 1 if the SVG carries no viewBox.
    const vb = (el.getAttribute('viewBox') || '').split(/\s+/).map(Number);
    const u2c = (vb.length === 4 && vb[2]) ? r.width / vb[2] : 1;
    return {
      svg: { w: r.width, h: r.height },
      u2c,
      labels: [...el.querySelectorAll('text.heat-label')].map((n) => {
        // WHERE the paint is: the transformed, on-screen rect.
        const b = n.getBoundingClientRect();
        // WHAT IT SHOULD HAVE BEEN: getBBox is the element's own geometry in
        // LOCAL user space, before any transform on it or its ancestors.
        const g = n.getBBox();
        return {
          t: (n.textContent || '').trim().slice(0, 12) || '(blank)',
          x: b.x - r.x, y: b.y - r.y, w: b.width, h: b.height,
          bw: g.width, bh: g.height,
        };
      }),
    };
  });

  const shotWith = (await svg.screenshot()).toString('base64');
  // `visibility: hidden` rather than removing the nodes: it takes the glyphs off
  // the screen without reflowing the map, so every other pixel is untouched and
  // the difference isolates the labels alone.
  await page.addStyleTag({
    content: '#heatmapSvg text.heat-label { visibility: hidden !important; }',
  });
  const shotWithout = (await svg.screenshot()).toString('base64');

  const report = await page.evaluate(async ({ a, b, geom }) => {
    // Chromium decodes its own PNGs. Doing this in the page rather than in Node
    // is what keeps this dependency-free — PR #283 removed `acorn` for exactly
    // this reason, and a decoder in package.json would put it straight back.
    const load = async (b64) => {
      const blob = await (await fetch(`data:image/png;base64,${b64}`)).blob();
      const bmp = await createImageBitmap(blob);
      const cv = document.createElement('canvas');
      cv.width = bmp.width; cv.height = bmp.height;
      const cx = cv.getContext('2d', { willReadFrequently: true });
      cx.drawImage(bmp, 0, 0);
      return { d: cx.getImageData(0, 0, bmp.width, bmp.height).data, w: bmp.width, h: bmp.height };
    };

    const A = await load(a);
    const B = await load(b);
    if (A.w !== B.w || A.h !== B.h) {
      return { harness: `screenshot size mismatch: ${A.w}x${A.h} vs ${B.w}x${B.h}` };
    }
    if (!A.w || !A.h) return { harness: 'screenshot is empty' };

    const lin = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
    const lum = (r, g, bl) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(bl);

    // Device pixels per CSS pixel. Derived from the shot rather than read off
    // devicePixelRatio, so a scaled screenshot or a zoomed page still maps.
    const scale = A.w / geom.svg.w;

    // A pixel counts as PAINTED BY THE LABEL when hiding the label changed it.
    // 12, summed across RGB. PNG is lossless so there is no codec noise; what
    // this actually discards is the faint antialiased fringe, and discarding it
    // makes the percentile bands below CLEANER rather than losing signal.
    // Measured share of changed pixels dropped: 8.7% on desktop, 4.8% on Pixel 5.
    const DIFF_TOL = 12;
    // COVERAGE, not an absolute pixel count (Codex P2, #285). An absolute floor
    // cannot see PARTIAL loss: a big label clipped to a one-pixel strip still
    // clears any small constant while being unreadable. A label is judged on
    // the fraction of the footprint it SHOULD have occupied that it actually
    // painted, so losing 90% registers as losing 90% whatever its size.
    //
    // THE DENOMINATOR MUST NOT BE THE DAMAGED RECTANGLE (Codex P2, round 2).
    // `getBoundingClientRect` returns the box AFTER transforms, so a shrunken
    // label shrinks the yardstick with it and the ratio stays healthy — the
    // yardstick has to be independent of the damage it is measuring. Measured
    // under `transform: scale(0.5)`: against the transformed rect every label
    // scores 0.419–0.786 and the regression is SILENT; against the
    // untransformed bbox the same labels score 0.115–0.254.
    //
    // `getBBox()` is the element's own geometry in local user space, before any
    // transform on it or its ancestors, so it survives exactly the case that
    // defeats the rect. Clean-render coverage against it: 0.407–0.784 desktop,
    // 0.498–0.781 Pixel 5.
    //
    // 0.20 is 2x below the worst clean observation (0.407) — the same safety
    // margin the earlier floor carried, kept because a false finding is the
    // worse failure for an advisory check. STATED CONSEQUENCE: coverage falls
    // with AREA, so this catches a shrink below roughly 62% linear and a milder
    // one passes. That is a real gap, not a claim of completeness.
    const MIN_COVERAGE = 0.20;
    // Below this many exclusive pixels a label is too small to judge, and is
    // reported as unattributable rather than failed. The smallest exclusive
    // area measured on a clean map is 161 device px (desktop) / 392 (Pixel 5),
    // so this never fires on a healthy render.
    const MIN_ATTRIBUTABLE = 40;
    // EXTENT: the area of the box actually reached by paint, over the footprint
    // it should have reached. Density alone is not enough (Codex P2, round 3),
    // because ink-per-box varies ~1.9x between a sparse label and a dense one,
    // so ONE global density floor gives each label a different sensitivity — and
    // measured, a 40% clip and a 0.7 shrink are entirely silent under it:
    //
    //   measure   clean desktop   clip 40%        scale(0.7)
    //   density   0.407-0.784     0.244-0.610     0.210-0.401   (floor 0.20)
    //   extent    0.631-0.931     0.385-0.777     0.301-0.517
    //
    // Extent is density-INDEPENDENT: a clip that removes 40% of a label's
    // height removes 40% of its extent whether the glyphs are fat or thin. The
    // two measures fail differently, so both are applied and either can flag.
    // 0.45 is 1.4x below the worst clean observation (0.631 desktop, 0.772 on
    // Pixel 5). The margin is deliberately not spent down to the 0.55 that
    // would catch a 40% clip outright: two of the four CI viewports are WebKit
    // and CANNOT be run in this sandbox, so a floor calibrated to 1.15x here
    // would first misfire somewhere I cannot test.
    const MIN_EXTENT = 0.45;

    // OWNERSHIP. Label boxes genuinely overlap here — 41 pairs on a CLEAN
    // desktop render, 18 on Pixel 5, because a tile's ticker and its percentage
    // sit in one stack and their boxes touch. So overlap is NORMAL and cannot
    // be treated as a fault. It IS a measurement problem though (Codex P2):
    // both screenshots hide every label at once, so a naive per-box count lets
    // a dead label borrow its healthy neighbour's pixels, and summing the boxes
    // counts the shared ones twice (measured: 890 of 74,200 on desktop).
    // Every pixel is therefore attributed to at most ONE label, and a label is
    // judged only on the pixels no other label's box claims. Measured, that
    // still leaves each label 73.7%+ of its own box, so nothing is judged on a
    // scrap.
    // Box edges EXPAND to whole device pixels (floor the near edge, ceil the
    // far one) rather than rounding. Rounding trims up to a pixel off each
    // side, and the outermost ring is where the darkest halo lives — measured,
    // that alone dropped one clean-render label to a 4.20 ratio and produced a
    // false finding. The glyph's own extremes have to be inside the window.
    const boxes = geom.labels.map((L) => ({
      x0: Math.floor(L.x * scale), y0: Math.floor(L.y * scale),
      x1: Math.ceil((L.x + L.w) * scale), y1: Math.ceil((L.y + L.h) * scale),
    }));
    const claims = new Int32Array(A.w * A.h).fill(-1);
    const shared = new Uint8Array(A.w * A.h);
    boxes.forEach((b, i) => {
      for (let y = Math.max(0, b.y0); y < Math.min(A.h, b.y1); y++) {
        for (let x = Math.max(0, b.x0); x < Math.min(A.w, b.x1); x++) {
          const m = y * A.w + x;
          if (claims[m] === -1) claims[m] = i; else shared[m] = 1;
        }
      }
    });

    const painted = new Uint8Array(A.w * A.h);
    let totalChanged = 0;
    const findings = [];
    let worst = null;

    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i];
      const L = geom.labels[i];
      // Two tallies over the on-screen rect: how much of it this label owns
      // outright (`exclusive`), and how much of that it painted (`covered`).
      // The rect is only ever WHERE to look; the yardstick comes from the
      // untransformed bbox below.
      let rectPx = 0;
      let exclusive = 0;
      let covered = 0;
      let minX = Infinity; let maxX = -Infinity;
      let minY = Infinity; let maxY = -Infinity;
      const lums = [];
      for (let y = b.y0; y < b.y1; y++) {
        for (let x = b.x0; x < b.x1; x++) {
          rectPx++;
          const inShot = y >= 0 && y < A.h && x >= 0 && x < A.w;
          if (!inShot) continue;
          const m = y * A.w + x;
          const o = m * 4;
          const delta = Math.abs(A.d[o] - B.d[o])
            + Math.abs(A.d[o + 1] - B.d[o + 1])
            + Math.abs(A.d[o + 2] - B.d[o + 2]);
          const changed = delta > DIFF_TOL;
          // COVERAGE counts only pixels this label owns outright, so a dead
          // label cannot borrow a healthy neighbour's paint.
          if (!shared[m]) {
            exclusive++;
            if (changed) {
              covered++;
              if (x < minX) minX = x;
              if (x > maxX) maxX = x;
              if (y < minY) minY = y;
              if (y > maxY) maxY = y;
            }
          }
          if (changed) {
            if (!painted[m]) { painted[m] = 1; totalChanged++; }
            // CONTRAST samples the whole box, shared pixels included, and that
            // difference is deliberate. The two questions are not the same one:
            // "how much of my footprint did I paint" needs sole ownership, while
            // "what colours did the paint land in" is a property of the pixels.
            // Restricting this sample to the exclusive region shrinks it enough
            // to bias the 5% bands — measured, it put ONE clean-render label at
            // 4.20 and produced a false finding, which is the failure this whole
            // scenario is advisory to avoid. The residual risk is the mirror of
            // it: a heavily overlapped label could borrow a neighbour's extremes
            // and read better than it is. That is bounded — no label shares more
            // than 26.3% of its box — and it is the safer side to err on, since
            // coverage above already catches a label that painted nothing.
            lums.push(lum(A.d[o], A.d[o + 1], A.d[o + 2]));
          }
        }
      }

      // The expectation: the label's untransformed footprint in device pixels,
      // scaled down by how much of its rect it owns outright, so exclusivity
      // and the undamaged yardstick compose instead of contradicting.
      const expected = (L.bw * geom.u2c * scale) * (L.bh * geom.u2c * scale);
      const declared = expected * (rectPx ? exclusive / rectPx : 0);
      if (!(declared >= MIN_ATTRIBUTABLE)) {
        findings.push(`${L.t}: only ${Math.round(declared)}px of footprint is attributable to this label alone — not judged`);
        continue;
      }
      // How far the surviving paint REACHES, against the footprint it should
      // have filled. Uses the same untransformed expectation as coverage.
      const reachW = maxX >= minX ? (maxX - minX + 1) : 0;
      const reachH = maxY >= minY ? (maxY - minY + 1) : 0;
      const extent = (reachW * reachH) / Math.max(1, expected);
      if (extent < MIN_EXTENT) {
        findings.push(
          `${L.t}: paint reaches only ${(extent * 100).toFixed(1)}% of its untransformed footprint `
          + `(need ${MIN_EXTENT * 100}%) — part of the label is clipped, covered or shrunk away`,
        );
        continue;
      }

      const coverage = covered / declared;
      if (coverage < MIN_COVERAGE) {
        findings.push(
          `${L.t}: painted ${covered} of the ${Math.round(declared)}px its own untransformed footprint calls for `
          + `(${(coverage * 100).toFixed(1)}%, need ${MIN_COVERAGE * 100}%)`
          + ' — the label is in the DOM but not on the display',
        );
        continue;
      }

      // Ink and halo AS COMPOSITED. Percentile means rather than min/max, since
      // antialiasing puts a tail of blended pixels at both ends; the extremes
      // would report a ratio no reader ever sees.
      //
      // 5% is MEASURED, not guessed: on a CLEAN demo render the false-finding
      // count is 7 labels at 20%, 3 at 10%, and ZERO at both 5% and 2%. So 5%
      // is the widest setting that reports nothing on a good map, with 2% as
      // headroom rather than a cliff. Corroboration that this measures the right
      // pair at all: the ratios land on 15.14, which is what check-contrast
      // independently computes for #FFFFFF on #23262D.
      lums.sort((p, q) => p - q);
      const band = Math.max(1, Math.floor(lums.length * 0.05));
      const mean = (arr) => arr.reduce((s, v) => s + v, 0) / arr.length;
      const loL = mean(lums.slice(0, band));
      const hiL = mean(lums.slice(-band));
      const r = (hiL + 0.05) / (loL + 0.05);
      if (worst === null || r < worst) worst = r;
      if (r < 4.5) {
        findings.push(`${L.t}: composited ink/halo ${r.toFixed(2)} over ${covered}px (need 4.5) — the measured pair is not the pair on screen`);
      }
    }

    return { sampled: geom.labels.length, totalChanged, findings, worst };
  }, { a: shotWith, b: shotWithout, geom });

  // ---- BLOCKING: the measurement itself has to have worked ----
  expect(report.harness, `pixel sampling could not run: ${report.harness}`).toBeUndefined();

  expect(
    report.sampled,
    `Only ${report.sampled} labels to sample — the heatmap did not render, or heatText stopped stamping .heat-label.`,
  ).toBeGreaterThanOrEqual(40);

  // Non-circularity for the HARNESS, and NOTHING MORE (Codex P2, #285). This
  // asks one question: did hiding the labels change the picture at all? If not,
  // "every label is invisible" and "the difference is broken" are the same
  // observation and no per-label number below can be trusted.
  //
  // It deliberately does NOT scale with the number of labels. A per-label floor
  // measures DAMAGE, not instrument health: with 100 of 101 labels dead and one
  // painting normally, a `sampled * 20` gate fails at ~735 against a 2,020
  // threshold — turning the sharpest partial-loss case there is into a blocking
  // failure, in flat contradiction of the advisory contract. Any non-zero
  // difference proves the instrument works, and how much was lost is then the
  // advisory report's business. PNG is lossless and both shots are of the same
  // page, so a changed pixel is real paint and never noise.
  expect(
    report.totalChanged,
    'Hiding every label changed NO pixels at all across the whole map. Either the labels were '
    + 'never painted, or the screenshot difference is not measuring them — those are the same '
    + 'observation from here, so no per-label result can be trusted.',
  ).toBeGreaterThan(0);

  // ---- ADVISORY: reported, never thrown ----
  if (report.findings.length) {
    // eslint-disable-next-line no-console
    console.warn(
      `S47 (advisory): ${report.findings.length} of ${report.sampled} heatmap labels `
      + `did not survive to the screen:\n  ${report.findings.slice(0, 12).join('\n  ')}`,
    );
  }

  test.info().attach('heatmap-label-pixels', {
    body: JSON.stringify({
      sampled: report.sampled,
      totalChangedPx: report.totalChanged,
      worstCompositedRatio: report.worst,
      advisoryFindings: report.findings,
    }, null, 2),
    contentType: 'application/json',
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// S50 — the heatmap follows its PERIOD: the ETF cut recolours by it, and the
// movers table's last column is named for it.
//
// Two faults, one cause. The ETF cut was exempt from recolorForPeriod, so 1-Month
// Performance drew a map coloured by DAY % under a "1-Month" label (desk-heatmap's
// etf universe carries pctW/pctM/pctYtd, and the period select already unlocked
// them for it). And the movers table hard-coded its header "Day %" while its rows
// carried the selected period's figure. Either way the reader is told a number
// means something it does not.
//
// The tiles are read off what renderHeatmap is HANDED (the map is bare rects with
// no class, so a DOM read cannot say which figure coloured them). The period is
// driven through the panel's own select. At 1-Day the same read must show tiles
// whose day-% differs from their period figure — otherwise "pct === pctM" would
// be true of a demo dataset where the two happen to agree, and the check would
// pass whatever the code did.
// ─────────────────────────────────────────────────────────────────────────────
test('S50: the heatmap follows its period — ETF tiles recolour and the movers header names it', async ({ page, renderWitness }) => {
  renderWitness();
  await page.goto('./?demo=1');
  await page.locator('#heatToggle').click();
  await expect(page.locator('#heatBody')).toBeVisible();
  await page.waitForFunction(() => !!heatBase && !!heatEtf, null, { timeout: 15000 });
  await page.locator('.map-filter-btn', { hasText: 'ETFs' }).click();
  await expect(page.locator('#heatTitle')).toContainText('ETFs');
  await page.evaluate(() => {
    const render = renderHeatmap;
    renderHeatmap = (hm, lamp) => { window.__hm = hm; return render(hm, lamp); };
  });

  const FIELD = { '1w': 'pctW', '1m': 'pctM', ytd: 'pctYtd' };
  const read = async (period) => {
    await page.locator('#heatPeriod').selectOption(period);
    return page.evaluate((field) => {
      const tiles = window.__hm.sectors.flatMap(s => s.tiles);
      return {
        head: [...document.querySelectorAll('#heatTable thead th')].pop().textContent,
        n: tiles.length,
        onPeriod: field ? tiles.filter(t => t.pct === t[field]).length : null,
        onDay: field ? null : tiles.filter(t => t.pct !== t.pctM).length,
      };
    }, FIELD[period] || null);
  };

  const day = await read('1d');
  expect(day.head, 'at 1-Day the movers column reads Day %').toBe('Day %');
  expect(day.n, 'the ETF cut draws tiles').toBeGreaterThan(0);
  expect(day.onDay, 'and at 1-Day they are coloured by the DAY move — it differs from the 1-Month figure, so the checks below can fail').toBeGreaterThan(0);
  for (const [period, head] of [['1w', '1W %'], ['1m', '1M %'], ['ytd', 'YTD %']]) {
    const r = await read(period);
    expect(r.head, `at ${period} the movers column is named ${head}, not Day %`).toBe(head);
    expect(r.n, `${period}: the ETF cut still draws tiles`).toBeGreaterThan(0);
    expect(r.onPeriod, `${period}: EVERY ETF tile is coloured by its ${FIELD[period]}, not left on the day move`).toBe(r.n);
  }
  expect((await read('1d')).head, 'and back at 1-Day the header returns to Day %').toBe('Day %');
});
