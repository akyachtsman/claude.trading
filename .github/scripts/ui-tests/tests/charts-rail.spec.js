// Scenarios for the Charts rail: its shape, the POSITIONS and roster columns, the Load box (the table of all scenarios: docs/testing/scenarios.md).
// Shared fixtures and helpers: lib/desk.js. Scenario numbers never change, whichever file holds them.

import { test, expect, gotoDemo, storedSyms, fitChecked, installFakeRoster, rosterWrites } from './lib/desk.js';

/* S40 — the charts rail's shape and its ROSTER half: THREE columns (POSITIONS | SYMBOL | ROSTER, owner 2026-10-12) that start on the same line, each headed
   by one 20px control or label on that line, a ticker that never abbreviates in ANY of them at the validator's ten characters (the type steps down by
   length: 10px to eight characters, 8px at nine and ten), every watchlist offered, a click charting without writing anything into the SYMBOL column, and
   the chosen roster surviving a reload. The SYMBOL column's own behaviour is S45's — the two were one scenario until 2026-08-26, when that column
   stopped being a stack the Load box pushed into and became 100 slots edited in place. The POSITIONS column's own behaviour is S68's. */
test('S40: charts rail — roster picker and column shape', async ({ page, renderWitness }) => {
  renderWitness();
  test.setTimeout(90_000);
  await gotoDemo(page, '#wbSidebar .wb-rail-col', 15000);
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));

  // three columns, side by side, POSITIONS leftmost (owner 2026-10-12); the label heads POSITIONS, the entry box the SYMBOL column and the roster picker the
  // ROSTER column, on the SAME line (owner 2026-10-09: "align everything nicely so that the radar will line up with the second column and not expand the columns")
  expect(await page.locator('#wbSidebar .wb-rail-col').count(), 'three rail columns').toBe(3);
  expect(await page.evaluate(() => [...document.querySelectorAll('#wbSidebar .wb-rail-col')].map(c => c.className.replace('wb-rail-col ', ''))),
    'in the order POSITIONS, SYMBOL, ROSTER').toEqual(['wb-rail-pos', 'wb-rail-manual', 'wb-rail-roster']);
  const geom = await page.evaluate(() => {
    const r = (sel) => document.querySelector(sel).getBoundingClientRect();
    const cols = [...document.querySelectorAll('#wbSidebar .wb-rail-col')].map(c => c.getBoundingClientRect());
    const entry = r('.wb-rail-manual .wb-rail-head .wb-entry-input'), pick = r('.wb-rail-roster .wb-rail-head .wb-rail-pick'), name = r('.wb-rail-pos .wb-rail-posname');
    return { lefts: cols.map(c => c.left), tops: cols.map(c => c.top), ws: cols.map(c => c.width), left0: cols[1].left, left1: cols[2].left, top0: cols[1].top, top1: cols[2].top, w0: cols[1].width, w1: cols[2].width,
             name: { l: name.left, t: name.top, w: name.width, h: name.height }, nameClip: (() => { const n = document.querySelector('.wb-rail-pos .wb-rail-posname'); return n.scrollWidth > n.clientWidth + 0.5; })(),
             entry: { l: entry.left, t: entry.top, w: entry.width, h: entry.height }, pick: { l: pick.left, t: pick.top, w: pick.width, h: pick.height },
             oldTop: !!document.querySelector('.wb-rail-top'), plus: document.querySelectorAll('.wb-rail-add').length,
             active: document.querySelectorAll('.wb-rail-sub, .wb-rail-manual > .wb-side-btn').length,
             slotsT: r('.wb-rail-manual .wb-slots').top,
             pickIn: !!document.querySelector('.wb-rail-roster .wb-rail-pick'), pickOutside: !document.querySelector('.wb-rail-manual .wb-rail-pick') };
  });
  expect(geom.lefts[0] < geom.lefts[1] && geom.lefts[1] < geom.lefts[2], 'the columns sit side by side, not stacked').toBe(true);
  expect(Math.max(...geom.tops) - Math.min(...geom.tops) < 2, 'and all three start on the same line').toBe(true);
  expect(Math.abs(geom.name.t - geom.entry.t) < 1.5 && Math.abs(geom.name.h - geom.entry.h) < 1.5, 'the POSITIONS label sits on that line too, at the same height').toBe(true);
  expect(Math.abs(geom.name.l - geom.lefts[0]) < 1.5 && geom.name.w <= geom.ws[0] + 1.5, 'lined up with its own column').toBe(true);
  // beside the chart (not stacked) the three columns are the NARROW ones the owner asked for — 54px each — so a column that grew back to 68–78px fails here, not in the owner's screenshot
  const side = await page.evaluate(() => window.innerWidth > 860);
  if (side) expect(geom.ws.map(w => Math.round(w)), 'three 54px columns beside the chart (owner 2026-10-12: narrow enough for one more)').toEqual([54, 54, 54]);
  expect(geom.nameClip, 'and the word fits its column — a label cut to "Positio…" names nothing').toBe(false);
  expect(geom.oldTop, 'there is no full-width row above the columns any more').toBe(false);
  expect([geom.pickIn, geom.pickOutside], 'the picker is the ROSTER column\'s own head').toEqual([true, true]);
  expect(Math.abs(geom.pick.t - geom.entry.t) < 1.5 && Math.abs(geom.pick.h - geom.entry.h) < 1.5, 'it sits on the SAME line as the entry box over the SYMBOL column, at the same height').toBe(true);
  expect(Math.abs(geom.pick.l - geom.left1) < 1.5 && geom.pick.w <= geom.w1 + 1.5, 'and lines up with the second column — it does not span or widen the two').toBe(true);
  expect(Math.abs(geom.entry.l - geom.left0) < 1.5 && geom.entry.w <= geom.w0 + 1.5, 'the entry box lines up with the first').toBe(true);
  expect(geom.plus, 'the + is gone: the entry box replaces it').toBe(0);
  // owner 2026-10-09, with a screenshot of HOOD drawn twice: the ACTIVE row repeated slot 0 after every push, so it is gone — the 100 slots start right under the entry box
  expect(geom.active, 'no ACTIVE label or button in the SYMBOL column (it repeated the first slot)').toBe(0);
  expect(geom.slotsT - (geom.entry.t + geom.entry.h) < 12, 'the slot list starts right under the entry box').toBe(true);

  /* THE WIDTH BUDGET — the rule the whole rail width is derived from: a ticker
     never abbreviates. Budgeted against the VALIDATOR's ten characters, never
     against demo's three-letter names: a budget that admits less than
     WL_SYM_RE accepts is not a budget, and DX-Y.NYB (8) is already in the
     roster. Since 2026-10-12 every column is 54px (52px of text room) and the rule is
     kept by stepping the TYPE down by length: 10px up to eight characters (48.2px),
     8px at nine and ten (48.2px at ten). The probes go in through the page's OWN
     builders in ALL THREE columns — a ten-, a nine- and an eight-character name in the
     SYMBOL slots (the sticky store, then a repaint), in the POSITIONS column (an
     account holding them, then a repaint) and in the ROSTER column (`wbRailBtn`) — and
     the font is read off each LIVE element rather than hardcoded, so a type-size
     change re-derives the expectation instead of needing a test edit. Narrower than
     the widest case is a clipped ticker; wider is a column that grew again. */
  const budget = await page.evaluate(() => {
    const cv = document.createElement('canvas').getContext('2d');
    const probes = ['WWWWWWWWWW', 'WWWWWWWWW', 'WWWWWWWW', 'DX-Y.NYB'];
    const syms = Array(100).fill(''); probes.forEach((p, i) => { syms[i] = p; });
    writeWbSticky({ syms });
    const saved = DESK.data.accounts;
    DESK.data.accounts = [{ key: 1, positions: probes.map(sym => ({ sym, qty: 1 })) }];
    wbRepaintRail();
    const roster = document.querySelector('.wb-rail-roster');
    probes.forEach(p => roster.appendChild(wbRailBtn(p)));
    const out = [];
    for (const [col, row] of [['pos', '.wb-rail-pos .wb-pos-btn'], ['manual', '.wb-slots .wb-slot'], ['roster', '.wb-rail-roster .wb-side-btn']]) {
      for (const p of probes) {
        const btn = [...document.querySelectorAll(row)].find(b => b.querySelector('.wb-side-sym') && b.querySelector('.wb-side-sym').textContent === p);
        const sym = btn.querySelector('.wb-side-sym'), f = getComputedStyle(sym), c = getComputedStyle(btn);
        cv.font = `${f.fontWeight} ${f.fontSize} ${f.fontFamily}`;
        out.push({ col, sym: p, size: f.fontSize, need: cv.measureText(p).width,
                   room: btn.clientWidth - parseFloat(c.paddingLeft) - parseFloat(c.paddingRight),
                   clipped: sym.scrollWidth > sym.clientWidth + 0.5 });
      }
    }
    DESK.data.accounts = saved;
    writeWbSticky({ syms: Array(100).fill('') });
    wbRepaintRail();
    return { out, clipped: [...document.querySelectorAll('#wbSidebar .wb-side-sym')].filter(e => e.scrollWidth > e.clientWidth + 1).map(e => e.textContent) };
  });
  expect(budget.out.length, 'three columns × four probes').toBe(12);
  for (const r of budget.out) {
    expect(r.need, `${r.col}: ${r.sym} at ${r.size} needs ${r.need.toFixed(1)}px of the ${r.room}px the column leaves`).toBeLessThanOrEqual(r.room - 1);
    expect(r.clipped, `${r.col}: ${r.sym} is not clipped — a clipped symbol names no instrument`).toBe(false);
    expect(r.size, `${r.col}: ${r.sym} is on its length tier (10px up to 8 characters, 8px from 9)`).toBe(r.sym.length >= 9 ? '8px' : '10px');
  }
  expect(budget.clipped, 'and no rendered ticker anywhere in the rail is clipped').toEqual([]);

  /* The picker offers the charts roster AND every watchlist. The watchlist feed
     lands after the charts one, so a picker with a single entry means the rail
     never repainted when the lists arrived. */
  const opts = await page.evaluate(() => [...document.querySelector('.wb-rail-pick').options].map(o => o.textContent));
  expect(opts[0], 'the charts roster is first').toBe('Charts roster');
  expect(opts.length, 'and every watchlist follows it').toBeGreaterThan(1);
  /* "every watchlist" is asserted against the panel's own lists, not against
     "more than one": a picker that stopped repainting after the first list
     landed would still offer two entries. */
  expect(opts.slice(1), 'the picker names exactly the panel\'s watchlists, in order')
    .toEqual(await page.evaluate(() => wlState.payload.lists.map(l => l.title)));
  expect(await page.evaluate(() => document.querySelector('.wb-rail-pick').title),
    'the tooltip carries the human name, never the WB_ROSTER_CHARTS sentinel').toBe('Charts roster');

  /* Clicking a ROSTER name charts it and writes NOTHING into the SYMBOL column
     — nothing pins there any more (owner ruling 2026-08-26). */
  const filled = async () => (await storedSyms(page))
    .map((s, i) => (s ? i + ':' + s : null)).filter(Boolean).join('|');
  /* Read the FILLED slots, not the raw array: the store is written lazily (the
     click itself persists the selected roster), so the array goes from absent
     to 100 empty strings without a slot gaining anything. Comparing the raw
     join would fail on that alone and say nothing about the guarantee. */
  const slotsBefore = await filled();
  const pick = page.locator('.wb-rail-roster .wb-side-btn').nth(1);
  const picked = (await pick.textContent()).trim();
  await pick.click();
  await page.waitForTimeout(700);
  expect(await page.evaluate(() => wbState.sym), 'a roster click charts it').toBe(picked);
  expect(await filled(), 'and leaves the SYMBOL slots untouched').toBe(slotsBefore);
  expect((await storedSyms(page)).length, 'the column is still exactly 100 slots').toBe(100);

  // the chosen roster survives a reload
  // (unconditional: the picker was just asserted to offer more than one entry,
  // so an `if (lists.length > 1)` here could only ever be a way to skip silently)
  const lists = await page.evaluate(() => [...document.querySelector('.wb-rail-pick').options].map(o => o.value));
  expect(lists.length, 'there is a watchlist to choose').toBeGreaterThan(1);
  await page.selectOption('.wb-rail-pick', lists[1]);
  await page.waitForTimeout(500);
  await page.reload();
  await expect(page.locator('.wb-rail-pick')).toBeVisible({ timeout: 15000 });
  await page.waitForTimeout(1200);
  expect(await page.evaluate(() => document.querySelector('.wb-rail-pick').value),
    'the chosen roster survives a reload').toBe(lists[1]);
  expect(errs, 'no page errors').toEqual([]);
});

// ─────────────────────────────────────────────────────────────────────────────
// S53 — the charts rail's height follows the LAYOUT it is in. Below 861px the
// rail is stacked ABOVE the chart, and its cap is a fixed 220px; beside the chart
// (861px and up) its cap is the chart column's own height. The stacked cap was
// dead for a long time — an earlier `#wbSidebar { max-height: 220px }` sat BEFORE
// the base rule at equal specificity, and the script then wrote the chart's
// height as an INLINE max-height, which beats every stylesheet rule — so a phone
// carried a 460px list over its chart and an iPad an 891px one. Nothing in S40 or
// S45 could see it: they assert what is IN the rail, never how tall it stands.
//
// The branch is taken off THIS PROJECT'S width, so each of the four projects
// checks the side of the breakpoint it actually renders (desktop = beside; tablet
// 810, mobile-chrome and iphone = stacked). Both branches are asserted from
// rendered geometry, and the inline style must stay EMPTY: a max-height written
// inline is precisely how the stacked cap was defeated.
test('S53: the charts rail is capped at 220px when stacked and at the chart column\'s height when beside it', async ({ page, renderWitness }) => {
  renderWitness();
  test.setTimeout(90_000);
  await gotoDemo(page, '#wbSidebar .wb-slots', 15000);
  await page.locator('#wbChart').scrollIntoViewIfNeeded();
  // the chart has drawn (the rail is capped from the chart's height on the render that draws it);
  // waited on by what is VISIBLE, never by how the cap is implemented, so the assertions below stay
  // meaningful against any implementation
  await expect.poll(() => page.evaluate(() => document.getElementById('wbChart').childElementCount),
    'the chart has drawn').toBeGreaterThan(20);
  await page.waitForTimeout(400);

  const m = await page.evaluate(() => {
    const rail = document.getElementById('wbSidebar');
    const bars = document.getElementById('wbPaneBars');
    const svg = document.getElementById('wbChart');
    const rr = rail.getBoundingClientRect(), br = bars.getBoundingClientRect(), sr = svg.getBoundingClientRect();
    const slots = rail.querySelector('.wb-slots');
    return {
      vw: window.innerWidth,
      rail: rr.height, railBottom: rr.bottom, railRight: rr.right,
      chartColumn: sr.bottom - br.top, barsTop: br.top, barsLeft: br.left,
      inline: rail.style.maxHeight,
      cssCap: getComputedStyle(rail).maxHeight,
      slotsScrolls: slots.scrollHeight > slots.clientHeight + 1,
    };
  });

  expect(m.inline, 'the cap is never written inline — an inline max-height beats every stylesheet rule, which is how the 220px cap died').toBe('');
  expect(m.slotsScrolls, 'the 100-slot list scrolls INSIDE the rail whichever way it is capped').toBe(true);

  if (m.vw <= 860) {
    expect(m.cssCap, `stacked at ${m.vw}px: the stylesheet caps the rail at 220px`).toBe('220px');
    expect(m.rail, 'and it stands no taller than that').toBeLessThanOrEqual(220 + 1);
    expect(m.railBottom, 'the rail is ABOVE the chart, not beside it').toBeLessThanOrEqual(m.barsTop + 1);
  } else {
    expect(m.railRight, `beside the chart at ${m.vw}px: the rail is a SIDE rail`).toBeLessThanOrEqual(m.barsLeft + 1);
    expect(m.cssCap, 'and the stacked 220px cap has not leaked into the wide layout').not.toBe('220px');
    expect(m.rail, 'it is capped at the chart column (pane bars + canvas), so a long roster scrolls rather than growing the row')
      .toBeLessThanOrEqual(m.chartColumn + 1);
    expect(m.rail, 'and fills it rather than collapsing').toBeGreaterThan(m.chartColumn * 0.9);
  }
});

/* S68 — the POSITIONS column of the Stochastic rail (owner 2026-10-12: "add one more column, the leftmost column … my current positions, whether options or
   stocks"). A READ-ONLY list of what the accounts hold, charted by ticker in one click. It reads the PIN-gated accounts payload, so it is drawn ONLY while
   the desk is unlocked (or in demo) and a locked desk shows a note and not one held name; an OPTION is its underlying with the contract under it and charts
   the UNDERLYING; the same holding in two accounts is one row; nothing in it is money; and nothing it shows is ever written — not to the SYMBOL column, not to
   the browser's storage. The column's WIDTH and the ticker rule across all three columns are S40's. Held names are private, so every name below is invented. */
test('S68: the POSITIONS column lists what the accounts hold — an option under its underlying, charted by ticker — only while the desk is unlocked, with no money and nothing stored', async ({ page, renderWitness }) => {
  renderWitness();
  test.setTimeout(120_000);
  await gotoDemo(page, '#wbSidebar .wb-rail-pos', 15000);
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  const rows = () => page.evaluate(() => [...document.querySelectorAll('.wb-rail-pos .wb-pos-btn')].map(b => b.innerText.replace(/\s*\n\s*/g, ' | ')));
  const note = () => page.evaluate(() => { const n = document.querySelector('.wb-rail-pos .wb-rail-empty'); return n ? n.textContent : ''; });
  const railText = () => page.evaluate(() => document.getElementById('wbSidebar').innerText);
  const filledBefore = (await storedSyms(page)).map((s, i) => (s ? i + ':' + s : null)).filter(Boolean).join('|');

  // ── 1. demo: both accounts, merged, an option under its underlying ──────────────────────────────────────────────────────────────────────────────────
  expect(await page.evaluate(() => document.querySelector('.wb-rail-pos .wb-rail-posname').textContent), 'the column is headed Positions').toBe('Positions');
  expect(await page.evaluate(() => { const c = document.querySelector('.wb-rail-pos'); return [c.getAttribute('role'), c.getAttribute('aria-label')]; }),
    'and named for a screen reader').toEqual(['group', 'Open positions']);
  expect(await rows(), 'demo: every holding of both accounts once, by ticker, the option under its underlying').toEqual(
    ['AAPL', 'AMD | 12/18 195C', 'AMZN', 'BRK.B', 'MSFT', 'NVDA', 'SCHD', 'SPY', 'TLT', 'VTI']);
  expect(await note(), 'and no note over a list that exists').toBe('');
  const opt = page.locator('.wb-rail-pos .wb-pos-btn.is-opt');
  await expect(opt, 'the option row says what contract it is in full').toHaveAttribute('title', /AMD Dec 18 2026 195 Call \(option\) — click to chart AMD/);
  await expect(opt, 'and names the stock it charts for a screen reader').toHaveAttribute('aria-label', /AMD Dec 18 2026 195 Call \(option\) — chart AMD/);

  // nothing in it is money: no $ and no %, and no element in the column is painted the gain or the loss colour (red is P&L on this desk)
  const dressed = await page.evaluate(() => {
    const col = document.querySelector('.wb-rail-pos');
    const colour = (v) => { const p = document.createElement('i'); p.style.color = 'var(' + v + ')'; col.appendChild(p); const c = getComputedStyle(p).color; p.remove(); return c; };
    const gain = colour('--color-gain'), loss = colour('--color-loss'), lossText = colour('--color-loss-text');
    const painted = [...col.querySelectorAll('*')].filter(e => [gain, loss, lossText].includes(getComputedStyle(e).color)).map(e => e.className);
    return { money: /[$%]/.test(col.innerText), painted };
  });
  expect(dressed.money, 'no price, no day-% and no size on a position row — the rail carries none').toBe(false);
  expect(dressed.painted, 'and nothing in the column is a gain or loss colour').toEqual([]);

  // ── 2. a click charts it; an option charts its UNDERLYING; the SYMBOL column is never written ───────────────────────────────────────────────────────
  await page.evaluate(() => { window.__realLoad = window.wbLoadSymbol; window.__loads = []; const real = window.wbLoadSymbol; window.wbLoadSymbol = (...a) => { window.__loads.push(a[0]); return real(...a); }; });
  const sel = () => page.evaluate(() => JSON.parse(localStorage.getItem('wb_sticky_v1') || '{}').sel || '');
  // control: a ROSTER click does remember what it charts, so the checks below can tell a holding that is not remembered from nothing being remembered at all
  await page.locator('.wb-rail-roster .wb-side-btn', { hasText: /^DIA$/ }).click();
  await page.waitForTimeout(300);
  expect(await sel(), 'control: a roster click stores its pick').toBe('DIA');
  await page.evaluate(() => { window.__loads = []; });
  await page.locator('.wb-rail-pos .wb-pos-btn', { hasText: /^TLT$/ }).click();
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => [window.__loads, wbState.sym]), 'a click charts that ticker').toEqual([['TLT'], 'TLT']);
  expect(await page.evaluate(() => [...document.querySelectorAll('.wb-rail-pos .wb-pos-btn')].filter(b => b.getAttribute('aria-current') === 'true').map(b => b.querySelector('.wb-side-sym').textContent)),
    'the charted ticker is marked, and only it').toEqual(['TLT']);
  await opt.click();
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => window.__loads), 'the option asks for its UNDERLYING (AMD), never the contract').toEqual(['TLT', 'AMD']);
  expect(await sel(), 'a holding is charted and NOT remembered: a reload restores the stored selection before any PIN, so a held ticker would come back on a locked visit (Codex P1, PR #325)').toBe('DIA');
  expect(await page.evaluate(() => wbState.sym), 'demo cannot look AMD up, and nothing else is charted in its place').toBe('TLT');
  expect(await page.evaluate(() => document.getElementById('wbInfo').textContent), 'and it says so').toContain('Live ticker lookups are off in demo mode');
  expect((await storedSyms(page)).map((s, i) => (s ? i + ':' + s : null)).filter(Boolean).join('|'), 'neither click wrote a slot into the SYMBOL column').toBe(filledBefore);
  const sticky = await page.evaluate(() => localStorage.getItem('wb_sticky_v1') || '');
  for (const held of ['NVDA', 'MSFT', 'AAPL', 'AMZN', 'BRK.B', 'SCHD', 'VTI', 'TLT', 'SPY', 'AMD']) expect(sticky, `${held} is shown, never stored`).not.toContain(held);

  // ── 3. how a holding is read (the page's own parser) ───────────────────────────────────────────────────────────────────────────────────────────────
  const parsed = await page.evaluate(() => ['ABC   261218C00195000', 'abc261218c00195000', 'ABCD  261218P00005500', 'BRK.B 261218C01250500', 'ABCDEF261218P00100000',
    'ABC   261318C00195000', 'ABC   261232C00195000', 'ABC 26121C00195000', 'PLAIN', ' plain ', '', null, '912810TN8']
    .map(s => { const d = wbParsePosition(s); return [d.key, d.chart, d.opt, d.sub]; }));
  expect(parsed, 'padded, unpadded, lower-case, fractional strike, four-digit strike, six-letter root; a month 13, a day 32 and a short date are NOT options').toEqual([
    ['ABC261218C00195000', 'ABC', true, '12/18 195C'],
    ['ABC261218C00195000', 'ABC', true, '12/18 195C'],
    ['ABCD261218P00005500', 'ABCD', true, '12/18 5.5P'],
    ['BRK.B261218C01250500', 'BRK.B', true, '12/18 1250.5C'],
    ['ABCDEF261218P00100000', 'ABCDEF', true, '12/18 100P'],
    ['ABC   261318C00195000', 'ABC   261318C00195000', false, ''],
    ['ABC   261232C00195000', 'ABC   261232C00195000', false, ''],
    ['ABC 26121C00195000', 'ABC 26121C00195000', false, ''],
    ['PLAIN', 'PLAIN', false, ''],
    ['PLAIN', 'PLAIN', false, ''],
    ['', '', false, ''],
    ['', '', false, ''],
    ['912810TN8', '912810TN8', false, ''],
  ]);

  // ── 4. live and UNLOCKED: merged across accounts, a closed position skipped, sorted, an unchartable name disabled ────────────────────────────────────
  await page.evaluate(() => {
    DESK.mode = 'live'; DESK.authed = true;
    window.deskChatHistory = () => Promise.resolve([]);
    window.__loads = []; window.wbLoadSymbol = (s) => { window.__loads.push(s); return Promise.resolve(true); };
    DESK.data.accounts = [
      { key: 1, label: 'A', positions: [{ sym: 'ZZB', qty: 10 }, { sym: 'ZZA  261218C00100000', qty: 1 }, { sym: 'ZZA', qty: 5 }, { sym: 'ZZZ', qty: 0 }, { sym: 'ZZC  261218P00005500', qty: 2 }] },
      { key: 2, label: 'B', positions: [{ sym: 'ZZA   261218C00100000', qty: 3 }, { sym: 'zzb', qty: 1 }, { sym: 'ZZA  270115C00100000', qty: 1 }, { sym: 'BAD NAME!', qty: 1 }, { sym: 'WWWWWWWWWW', qty: 1 }, { sym: 'ZZD  261218C00100000', qty: 1 }] },
    ];
    renderMasthead(); renderPrivate();
  });
  expect(await rows(), 'one row per holding (ZZB in both accounts, the same option padded two ways), a stock before its options, none for a closed position').toEqual(
    ['BAD NAME!', 'WWWWWWWWWW', 'ZZA', 'ZZA | 12/18 100C', 'ZZA | 1/15 100C', 'ZZB', 'ZZC | 12/18 5.5P', 'ZZD | 12/18 100C']);
  expect(await note(), 'no note over a list').toBe('');
  expect(await page.locator('.wb-rail-pos .wb-pos-btn', { hasText: 'BAD NAME!' }).isDisabled(), 'a name that is not a ticker is listed but cannot be charted').toBe(true);
  await page.locator('.wb-rail-pos .wb-pos-btn', { hasText: /^BAD NAME!$/ }).click({ force: true });
  await page.locator('.wb-rail-pos .wb-pos-btn', { hasText: '12/18 5.5P' }).click();
  await page.locator('.wb-rail-pos .wb-pos-btn', { hasText: /^ZZB$/ }).click();
  expect(await page.evaluate(() => window.__loads), 'a put charts its underlying too; the unchartable row did nothing').toEqual(['ZZC', 'ZZB']);

  // a long portfolio scrolls inside its column, and a repaint (a click on a lower holding, a chart drag, the feed poll) must not throw it back to the first row (Codex P2, PR #325)
  const longScroll = await page.evaluate(() => {
    DESK.data.accounts = [{ key: 1, positions: Array.from({ length: 60 }, (_, i) => ({ sym: 'ZY' + String(i).padStart(2, '0'), qty: 1 })) }];
    wbRepaintRail();
    const col = document.querySelector('.wb-rail-pos');
    const room = col.scrollHeight - col.clientHeight;
    col.scrollTop = 150;
    const set = col.scrollTop;
    wbRepaintRail();
    wbRepaintRail();
    return { room, set, after: document.querySelector('.wb-rail-pos').scrollTop };
  });
  expect(longScroll.room, 'sixty holdings overflow the column').toBeGreaterThan(150);
  expect([longScroll.set, longScroll.after], 'and a repaint keeps the place the owner scrolled to').toEqual([150, 150]);
  await page.evaluate(() => { DESK.data.accounts = [
    { key: 1, label: 'A', positions: [{ sym: 'ZZB', qty: 10 }, { sym: 'ZZA  261218C00100000', qty: 1 }, { sym: 'ZZA', qty: 5 }] },
    { key: 2, label: 'B', positions: [{ sym: 'ZZD  261218C00100000', qty: 1 }] }]; wbRepaintRail(); });

  // ── 5. LOCK: the real button empties the column even though the accounts are still held in memory ───────────────────────────────────────────────────
  expect(await page.evaluate(() => DESK.data.accounts.length), 'the accounts are in memory').toBe(2);
  await page.locator('#mastheadState button', { hasText: /^Lock$/ }).click();
  await page.waitForTimeout(200);
  expect(await rows(), 'after Lock the column draws no holding').toEqual([]);
  expect(await note(), 'and says why').toBe('Unlock the desk to list your positions.');
  expect(await page.evaluate(() => DESK.data.accounts.length > 0), 'although the accounts never left memory — the gate is the lock, not the data').toBe(true);
  expect(await railText(), 'no held name is on the rail at all').not.toMatch(/ZZA|ZZB|ZZC|ZZD|WWWWWWWWWW|BAD NAME/);

  // ── 5b. LOCK also takes back a holding the charts feed never carried, and a keyboard click keeps its focus (Codex P1 and P2, PR #325) ────────────────
  // Run through the REAL loader this time (the stub above would miss it): the quote feed answers with a copy of SPY's bars for the invented name, so the holding
  // lands in `wbState.data.symbols`, which the ROSTER column lists and a poll keeps.
  const rosterSyms = () => page.evaluate(() => [...document.querySelectorAll('.wb-rail-roster .wb-side-sym')].map(e => e.textContent));
  const unlockLive = () => page.evaluate(() => {
    DESK.mode = 'live'; DESK.authed = true;
    DESK.data.accounts = [{ key: 1, positions: [{ sym: 'ZZNEW', qty: 1 }, { sym: 'SPY', qty: 1 }] }];
    renderMasthead(); renderPrivate();
  });
  await page.evaluate(() => {
    window.wbLoadSymbol = window.__realLoad;
    window.__realUrl = DESK_DB.url; DESK_DB.url = DESK_DB.url || 'https://stub.invalid';
    window.__base = JSON.parse(JSON.stringify(wbState.data.symbols.SPY));
    window.__hold = false; window.__gate = null;
    window.deskQuote = (sym, kind) => kind !== 'daily' ? Promise.resolve({ ok: false })
      : (window.__hold ? new Promise((res) => { window.__gate = () => res({ ok: true, series: window.__base }); }) : Promise.resolve({ ok: true, series: window.__base }));
  });
  await unlockLive();
  const holding = page.locator('.wb-rail-pos .wb-pos-btn', { hasText: /^ZZNEW$/ });
  await page.locator('.wb-rail-pos .wb-pos-btn', { hasText: /^SPY$/ }).click();   // a holding the feed DOES carry, clicked first: Lock must leave it alone
  await expect.poll(() => page.evaluate(() => wbState.sym)).toBe('SPY');
  await holding.click();
  await expect.poll(() => page.evaluate(() => wbState.sym), 'a holding the feed never carried is fetched and charted').toBe('ZZNEW');
  expect(await rosterSyms(), 'and it is listed in the ROSTER column, which shows every symbol the charts hold').toContain('ZZNEW');
  expect(await sel(), 'though not remembered').toBe('DIA');
  await page.locator('#mastheadState button', { hasText: /^Lock$/ }).click();
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => ['ZZNEW' in wbState.data.symbols, wbState.sym]), 'Lock takes the holding out of the charts and puts the stored selection back on screen').toEqual([false, 'DIA']);
  expect(await rosterSyms(), 'it is gone from the ROSTER column').not.toContain('ZZNEW');
  expect(await page.evaluate(() => document.getElementById('wbChart').textContent + ' ' + document.getElementById('wbPaneBars').textContent), 'and from the panes').not.toContain('ZZNEW');
  expect(await page.evaluate(() => 'SPY' in wbState.data.symbols), 'a symbol the feed DID carry stays').toBe(true);

  // a lookup still in flight when Lock lands must not chart the holding afterwards
  await unlockLive();
  await page.evaluate(() => { window.__hold = true; });
  await holding.click();
  await page.locator('#mastheadState button', { hasText: /^Lock$/ }).click();
  await page.evaluate(() => window.__gate && window.__gate());
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => ['ZZNEW' in wbState.data.symbols, wbState.sym]), 'a lookup that lands after Lock is taken straight back out').toEqual([false, 'DIA']);
  expect(await rosterSyms(), 'and is not in the ROSTER column').not.toContain('ZZNEW');

  // a keyboard activation keeps its place: Enter on a holding charts it, the rail is rebuilt, focus must land on the same holding
  await page.evaluate(() => { window.__hold = false; });
  await unlockLive();
  await page.locator('.wb-rail-pos .wb-pos-btn', { hasText: /^SPY$/ }).focus();
  await page.keyboard.press('Enter');
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => { const a = document.activeElement; return [wbState.sym, a && a.classList.contains('wb-pos-btn') ? a.dataset.pkey : (a && a.tagName)]; }),
    'Enter on a holding charts it and focus stays on that holding after the rebuild').toEqual(['SPY', 'SPY']);

  // a holding the owner then picks by a REMEMBERED route (the roster, a slot, the Load box) is a public choice from then on: Lock leaves it where it is
  await page.locator('.wb-rail-pos .wb-pos-btn', { hasText: /^ZZNEW$/ }).click();
  await expect.poll(() => page.evaluate(() => wbState.sym)).toBe('ZZNEW');
  await page.locator('.wb-rail-roster .wb-side-btn', { hasText: /^ZZNEW$/ }).click();
  expect(await sel(), 'picked from the roster, it IS remembered').toBe('ZZNEW');
  await page.locator('#mastheadState button', { hasText: /^Lock$/ }).click();
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => ['ZZNEW' in wbState.data.symbols, wbState.sym]), 'and Lock does not take back what the owner chose').toEqual([true, 'ZZNEW']);

  // the same three corners, one each: a pane's own pinned ticker, a ticker the public feed then supplies, and a pane already drawn with a holding (Codex P1/P2 round 3)
  const resetHolding = () => page.evaluate(() => {
    delete wbState.data.symbols.ZZNEW; wbPosLoaded.clear(); wbFeedRoster.delete('ZZNEW');
    wbState.cfg.daily.sym = null; saveWbCfg();
    wbState.sym = 'DIA'; writeWbSticky({ sel: 'DIA' });
    renderCharts(wbState.data, wbState.lamp);
  });
  const lockNow = async () => { await page.locator('#mastheadState button', { hasText: /^Lock$/ }).click(); await page.waitForTimeout(300); };
  const inSyms = () => page.evaluate(() => 'ZZNEW' in wbState.data.symbols);
  //  a) pinning it to a pane through the gear is a remembered choice (it is saved in wb_cfg_v4), so Lock leaves the series alone
  await resetHolding(); await unlockLive();
  await holding.click();
  await expect.poll(() => page.evaluate(() => wbState.sym)).toBe('ZZNEW');
  await page.locator('#wbGear-daily').click();
  await page.locator('#wbSettings-daily select.wb-set-sym').selectOption('ZZNEW');
  await lockNow();
  expect([await inSyms(), await page.evaluate(() => wbState.cfg.daily.sym)], 'a holding the owner pins to a pane is theirs: Lock keeps its series and the pin').toEqual([true, 'ZZNEW']);
  //  b) a pane already drawn with a holding it was pinned to earlier is repainted when Lock takes the holding out, even though the desk symbol is elsewhere
  await resetHolding(); await unlockLive();
  await holding.click();
  await expect.poll(() => page.evaluate(() => wbState.sym)).toBe('ZZNEW');
  await page.locator('.wb-rail-pos .wb-pos-btn', { hasText: /^SPY$/ }).click();
  await page.evaluate(() => { wbState.cfg.daily.sym = 'ZZNEW'; renderCharts(wbState.data, wbState.lamp); });
  expect(await page.evaluate(() => document.getElementById('wbChart').textContent), 'precondition: the pinned pane is drawn with the holding').toContain('ZZNEW');
  await lockNow();
  expect([await inSyms(), await page.evaluate(() => document.getElementById('wbChart').textContent.includes('ZZNEW'))], 'Lock takes it out and the pinned pane no longer shows it').toEqual([false, false]);
  //  c) a ticker the public feed then carries is public: a partial first response that omitted it, a later complete one that has it
  await resetHolding(); await unlockLive();
  await holding.click();
  await expect.poll(() => page.evaluate(() => wbState.sym)).toBe('ZZNEW');
  await page.evaluate(async () => {
    window.__realFeed = window.deskFeed;
    window.deskFeed = async () => ({ generatedAt: new Date().toISOString(), asOf: wbState.data.asOf, symbols: { SPY: wbState.data.symbols.SPY, ZZNEW: window.__base } });
    await loadCharts();
    window.deskFeed = window.__realFeed;
  });
  await lockNow();
  expect([await inSyms(), await rosterSyms()], 'once the feed carries it, Lock leaves it in the roster').toEqual([true, expect.arrayContaining(['ZZNEW'])]);
  //  d) the opposite order: the feed delivers the ticker WHILE the holding's own lookup is still out; the marker must not be added after the fact
  await resetHolding(); await unlockLive();
  await page.evaluate(() => { window.__hold = true; });
  await holding.click();
  await page.evaluate(async () => {
    window.__realFeed = window.deskFeed;
    window.deskFeed = async () => ({ generatedAt: new Date().toISOString(), asOf: wbState.data.asOf, symbols: { SPY: wbState.data.symbols.SPY, ZZNEW: window.__base } });
    await loadCharts();
    window.deskFeed = window.__realFeed;
    window.__hold = false;
    window.__gate && window.__gate();
  });
  await page.waitForTimeout(400);
  await lockNow();
  expect([await inSyms(), await rosterSyms()], 'a feed that landed while the lookup was out owns the symbol: Lock leaves it').toEqual([true, expect.arrayContaining(['ZZNEW'])]);
  await resetHolding();
  await page.evaluate(() => { writeWbSticky({ sel: 'DIA' }); DESK_DB.url = window.__realUrl; });

  // ── 6. the moment a remembered PIN is being validated: an EMPTY column, not a note telling the owner to unlock a desk that is unlocking itself ───────
  await page.evaluate(() => { wbPosLocked = false; DESK.authed = false; wbRepaintRail(); });
  expect([await rows(), await note()], 'validating: nothing drawn and nothing said').toEqual([[], '']);
  await page.evaluate(() => renderLockedPanels());
  expect(await note(), 'the lock gate on screen: the note').toBe('Unlock the desk to list your positions.');

  // ── 7. unlocked but the accounts did not arrive, or hold nothing: each says so, and none keeps the last list ────────────────────────────────────────
  await page.evaluate(async () => {
    sessionStorage.setItem('desk_pin', '0000'); DESK.authed = true;
    DESK.data.accounts = [{ key: 1, positions: [{ sym: 'ZZA', qty: 1 }] }]; wbRepaintRail();
    window.deskGetDashboard = async () => null;
    await loadPrivate('0000');
  });
  expect([await rows(), await note()], 'a failed load: the last list is not kept').toEqual([[], 'Positions not loaded.']);
  await page.evaluate(() => { DESK.data.accounts = [{ key: 1, positions: [{ sym: 'ZZA', qty: 0 }] }]; wbRepaintRail(); });
  expect([await rows(), await note()], 'accounts with nothing open').toEqual([[], 'No open positions.']);

  // ── 8. and none of it was written ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────
  const stickyEnd = await page.evaluate(() => localStorage.getItem('wb_sticky_v1') || '');
  expect(stickyEnd, 'no live holding reached the browser storage').not.toMatch(/ZZ[A-D]|WWWWWWWWWW/);
  await page.evaluate(() => { DESK.mode = 'demo'; DESK.authed = false; sessionStorage.removeItem('desk_pin'); });
  expect(errs, 'no page errors through any of it').toEqual([]);
});

// S77 — The ticker list that opens as you type in the charts' Load box fits the screen and
// scrolls by finger (design.md → iPhone and iPad, owner ruling 2026-10-25; test.md → UI
// coverage gates, *Overlays fit and scroll*). DISMISS cannot reach it: it opens by TYPING,
// not from a button. The iphone project is WebKit, the engine of every iPhone browser.
test('S77: the Load box ticker list fits the screen and scrolls by finger', async ({ page, renderWitness }) => {
  renderWitness();
  test.setTimeout(90_000);
  const errs = [];
  page.on('pageerror', e => errs.push(String(e)));
  await gotoDemo(page, '#wbChart', 20000, 800);

  const input = page.locator('#wbSymInput');
  const list = page.locator('#wbSuggest');
  await input.scrollIntoViewIfNeeded();
  await input.click();
  await input.fill('');
  // 'A' prefix-matches the most of the curated roster, so the list is at its fullest (8 rows).
  await input.pressSequentially('A');
  await expect(list, 'typing opens the list').toBeVisible();
  await expect(input, 'the combobox says it is open').toHaveAttribute('aria-expanded', 'true');
  expect(await list.locator('[role="option"]').count(), 'the list holds suggestions').toBeGreaterThan(3);

  expect(await fitChecked(list), 'the ticker list fits the screen and scrolls by finger').toEqual([]);

  // fitProblems reads OFF SCREEN only for a PINNED overlay, and this list is position: absolute
  // under its box — so also ask the page itself: the list's box sits inside the visible screen
  // sideways, and nothing an ancestor clips is drawn over its four corners (the hit at each
  // corner is the list or something inside it).
  const box = await list.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const vv = window.visualViewport;
    const view = vv ? { left: vv.offsetLeft, right: vv.offsetLeft + vv.width } : { left: 0, right: innerWidth };
    const inset = 3;
    const corners = [[r.left + inset, r.top + inset], [r.right - inset, r.top + inset],
      [r.left + inset, r.bottom - inset], [r.right - inset, r.bottom - inset]];
    const covered = corners.filter(([x, y]) => {
      if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) return false;   // below the fold: scrolls into view
      const hit = document.elementFromPoint(x, y);
      return !(hit && el.contains(hit));
    }).map(([x, y]) => `${Math.round(x)},${Math.round(y)}`);
    return { left: r.left, right: r.right, view, covered };
  });
  expect(box.left, 'the list starts inside the screen').toBeGreaterThanOrEqual(box.view.left - 1);
  expect(box.right, 'the list ends inside the screen').toBeLessThanOrEqual(box.view.right + 1);
  expect(box.covered, 'nothing covers or clips a corner of the list').toEqual([]);

  // A finger scroll of the page itself must still work with the list open.
  const pageTouch = await page.evaluate(() => getComputedStyle(document.documentElement).touchAction
    + '|' + getComputedStyle(document.body).touchAction);
  expect(pageTouch, 'the page carries no touch-action lock').toMatch(/^(auto|manipulation)\|(auto|manipulation)$/);

  // And nowhere else (design.md → iPhone and iPad; removed 2026-10-25): no stylesheet rule and
  // no inline style anywhere on the page sets touch-action: none — the charts' resize grips
  // included, which are drawn into the SVG with an inline style — and the viewport never stops
  // zooming. The touchmove half is S64's step 12.
  const locks = await page.evaluate(() => {
    const out = [];
    const walk = (rules) => {
      for (const r of rules) {
        if (r.style && /none/.test(r.style.touchAction || '')) out.push(`rule ${r.selectorText}`);
        if (r.cssRules) walk(r.cssRules);
      }
    };
    for (const sh of document.styleSheets) { try { walk(sh.cssRules); } catch { /* cross-origin sheet */ } }
    for (const n of document.querySelectorAll('[style]')) {
      if (/none/.test(n.style.touchAction || '')) out.push(`inline ${n.tagName.toLowerCase()}${n.id ? '#' + n.id : ''}`);
    }
    const vp = document.querySelector('meta[name="viewport"]');
    return { out, viewport: vp ? vp.content : null };
  });
  expect(locks.out, 'no rule or inline style sets touch-action: none').toEqual([]);
  expect(await page.locator('[data-grip-hit]').count(), 'the resize grips were drawn, so the inline scan saw them').toBeGreaterThan(0);
  expect(locks.viewport, 'the viewport never stops zooming').not.toMatch(/maximum-scale\s*=\s*1(\.0*)?\b|user-scalable\s*=\s*(no|0)/i);
  expect(locks.viewport).toMatch(/width=device-width/);

  await page.keyboard.press('Escape');
  await expect(list, 'Escape closes it').toBeHidden();
  expect(errs, 'no page errors').toEqual([]);
});

// S84 — The charts rail's ROSTER column edits the watchlist it shows (owner 2026-11-15: "Can the watch list also be editable in the stochastic, basically
// affecting the same list, but editing in two places?" … "add and a remove feature, just like the column next to it. specifically for watch lists.").
// Demo and the Charts roster stay read-only; on a live watchlist a box under the picker pushes a ticker in at the top (one already listed is lifted) and the
// hover × or Delete takes it off — each ONE write to the same saved roster the Watchlists panel draws (a stateful stub, `installFakeRoster`: CI never
// touches the owner's real roster).
test('S84: the charts rail roster column adds to and removes from the watchlist it shows — the same list as the Watchlists panel', async ({ page, renderWitness }) => {
  renderWitness();
  test.setTimeout(120_000);
  await gotoDemo(page, '.wb-slots', 15000, 1200);
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  const R = await page.evaluate(() => Object.keys(wbState.data.symbols).slice(0, 5));   // chartable without a quote lookup
  const pick = page.locator('.wb-rail-pick');
  const box = page.locator('.wb-rail-roster .wb-roster-entry');
  const rosterSyms = () => page.evaluate(() => [...document.querySelectorAll('.wb-rail-roster .wb-side-btn .wb-side-sym')].map((n) => n.textContent));
  const stored = (t) => page.evaluate((title) => (window.__roster.find((l) => l.title === title) || {}).symbols, t);
  const panelSyms = (t) => page.evaluate((title) => { const l = wlState.payload.lists.find((x) => x.title === title); return l && (l.symbols || l.rows.map((r) => r.sym)); }, t);
  const slotsBefore = await page.evaluate(() => readWbSticky().syms.join(','));

  // ── 1. demo: a watchlist in the picker carries no box and no ×
  const demoList = await page.evaluate(() => wlState.payload.lists[0].title);
  await pick.selectOption({ label: demoList });
  await expect(page.locator('.wb-rail-roster .wb-side-btn').first()).toBeVisible();
  expect(await box.count(), 'demo: no add box (nothing to write to)').toBe(0);
  expect(await page.locator('.wb-roster-del').count(), 'demo: no ×').toBe(0);

  // ── 2. live: a watchlist gets the box under the picker and a × per name; the picker stays on the line of the other two heads
  await installFakeRoster(page);
  await page.evaluate(async (r) => {
    window.__roster = [{ title: 'Radar', symbols: [r[0], r[1], r[2]] }, { title: 'Macro', symbols: [r[3]] }];
    DESK.mode = 'live';
    await loadWatchlist(true);
  }, R);
  await pick.selectOption({ label: 'Radar' });
  await expect(box).toBeVisible();
  expect(await box.getAttribute('aria-label'), 'the box names the list it adds to').toContain('Radar');
  expect(await rosterSyms()).toEqual([R[0], R[1], R[2]]);
  expect(await page.locator('.wb-rail-roster .wb-roster-del').count(), 'one × per name').toBe(3);
  const tops = await page.evaluate(() => ['.wb-rail-pick', '.wb-rail-manual .wb-entry-input', '.wb-rail-posname'].map((s) => Math.round(document.querySelector(s).getBoundingClientRect().top)));
  expect(new Set(tops).size, 'the picker still sits on one line with the SYMBOL box and the Positions label').toBe(1);
  const g = await page.evaluate(() => { const p = document.querySelector('.wb-rail-pick').getBoundingClientRect(), b = document.querySelector('.wb-roster-entry').getBoundingClientRect(); return { below: b.top >= p.bottom, h: b.height, w: Math.abs(b.width - p.width) }; });
  expect([g.below, g.h, g.w < 1], 'the box is under the picker, 20px tall, as wide as it').toEqual([true, 20, true]);

  // ── 3. Enter pushes a ticker in at the TOP of the list, in ONE write, and charts it; the other list and the SYMBOL column are untouched
  await box.fill(R[3].toLowerCase());
  await box.press('Enter');
  await expect.poll(() => rosterWrites(page)).toBe(1);
  expect(await stored('Radar'), 'pushed in at the top').toEqual([R[3], R[0], R[1], R[2]]);
  expect(await stored('Macro'), 'the other list is untouched').toEqual([R[3]]);
  await expect.poll(rosterSyms, { message: 'the column redraws from the saved list' }).toEqual([R[3], R[0], R[1], R[2]]);
  expect(await panelSyms('Radar'), 'and so does the Watchlists panel: one list, two places').toEqual([R[3], R[0], R[1], R[2]]);
  expect(await page.evaluate(() => wbState.sym), 'it is charted').toBe(R[3]);
  expect(await box.inputValue(), 'the box is empty again').toBe('');
  expect(await box.evaluate((n) => document.activeElement === n), 'and keeps focus for the next one').toBe(true);
  expect(await page.evaluate(() => readWbSticky().syms.join(',')), 'the SYMBOL column is not written').toBe(slotsBefore);

  // ── 4. a ticker already listed is LIFTED to the top, its older place gone; already first, nothing is written
  await box.fill(R[1]);
  await box.press('Enter');
  await expect.poll(() => rosterWrites(page)).toBe(2);
  expect(await stored('Radar'), 'lifted, not twinned').toEqual([R[1], R[3], R[0], R[2]]);
  await expect.poll(rosterSyms).toEqual([R[1], R[3], R[0], R[2]]);
  await box.fill(R[1]);
  await box.press('Enter');
  await page.waitForTimeout(400);
  expect(await rosterWrites(page), 'already at the top: no write').toBe(2);

  // ── 5. junk is refused out loud and left in the box; Escape empties it
  await box.fill('!!');
  await box.press('Enter');
  await expect(page.locator('.wb-rail-roster .wb-rail-empty[role="status"]')).toContainText('Not a ticker');
  expect(await box.inputValue(), 'left in the box to correct').toBe('!!');
  await box.press('Escape');
  expect(await box.inputValue()).toBe('');
  expect(await rosterWrites(page), 'nothing written').toBe(2);

  // ── 6. one roster write at a time: with another in flight the add is refused, the text kept
  await page.evaluate(() => { wlInFlight++; });
  await box.fill(R[4]);
  await box.press('Enter');
  await expect(page.locator('.wb-rail-roster .wb-rail-empty[role="status"]')).toContainText('Another roster change');
  expect(await box.inputValue(), 'kept to send again').toBe(R[4]);
  await page.evaluate(() => { wlInFlight--; });
  await box.press('Escape');
  expect(await rosterWrites(page)).toBe(2);

  // ── 7. the × takes a name off at once (no confirm), charts nothing; the list closes up
  const chartedBefore = await page.evaluate(() => wbState.sym);
  const row = (s) => page.locator('.wb-rail-roster .wb-roster-row').filter({ has: page.locator('.wb-side-sym', { hasText: new RegExp('^' + s.replace(/[.^$]/g, '\\$&') + '$') }) });
  const canHover = await page.evaluate(() => matchMedia('(hover: hover)').matches);
  if (canHover) await row(R[0]).locator('.wb-side-btn').hover();
  else { await row(R[0]).locator('.wb-side-btn').click(); await page.mouse.move(2, 2); await page.waitForTimeout(900); }
  const x = row(R[0]).locator('.wb-roster-del');
  await expect(x).toBeVisible();
  expect(await x.getAttribute('aria-label')).toBe(`Remove ${R[0]} from Radar`);
  const chartedAtX = await page.evaluate(() => wbState.sym);
  await x.click();
  await expect.poll(() => rosterWrites(page)).toBe(3);
  expect(await stored('Radar'), 'removed').toEqual([R[1], R[3], R[2]]);
  await expect.poll(rosterSyms).toEqual([R[1], R[3], R[2]]);
  expect(await page.evaluate(() => wbState.sym), 'the × charts nothing').toBe(canHover ? chartedBefore : chartedAtX);
  expect(await page.locator('#wlRmBackdrop').isVisible(), 'no confirm dialog: the SYMBOL column\'s rule').toBe(false);
  expect(await panelSyms('Radar')).toEqual([R[1], R[3], R[2]]);

  // ── 8. Delete on a focused name takes it off and leaves focus on the name that took its place; a held key removes ONE
  await row(R[3]).locator('.wb-side-btn').focus();
  await page.keyboard.down('Delete');
  await expect.poll(() => rosterWrites(page)).toBe(4);
  await expect.poll(() => page.evaluate(() => document.activeElement && document.activeElement.textContent)).toBe(R[2]);
  await page.keyboard.down('Delete');   // still held, after the first write landed: Playwright marks a second down of a held key as a repeat
  await page.keyboard.up('Delete');
  await page.waitForTimeout(600);
  expect(await rosterWrites(page), 'a held key removes one name').toBe(4);
  expect(await stored('Radar')).toEqual([R[1], R[2]]);
  await expect.poll(() => page.evaluate(() => document.activeElement && document.activeElement.textContent)).toBe(R[2]);

  // ── 9. the Charts roster stays read-only
  await pick.selectOption({ label: 'Charts roster' });
  await expect(page.locator('.wb-rail-roster .wb-side-btn').first()).toBeVisible();
  expect(await box.count(), 'Charts roster: no box').toBe(0);
  expect(await page.locator('.wb-roster-del').count(), 'Charts roster: no ×').toBe(0);
  expect(await page.evaluate(() => readWbSticky().syms.join(',')), 'nothing here ever wrote the SYMBOL column').toBe(slotsBefore);
  expect(errs, 'no page errors').toEqual([]);
});
