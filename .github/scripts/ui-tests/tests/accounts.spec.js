// Scenarios for the Accounts panel (the table of all scenarios: docs/testing/scenarios.md).
// Shared fixtures and helpers: lib/desk.js. Scenario numbers never change, whichever file holds them.

import { test, expect, gotoDemo } from './lib/desk.js';

// S6 — Positions sort: header click reorders rows and flips aria-sort.
test('S6: positions table sorts on header click', async ({ page, renderWitness }) => {
  renderWitness();
  await page.goto('./?demo=1');
  // Positions collapse closed by default (2026-08-07, the accounts-area cut),
  // so the table has to be disclosed before it can be sorted. Asserting the
  // toggle is CLOSED first is the point: it guards the cut itself, and a
  // regression that reopened positions by default would silently give the
  // accounts area its 176px back.
  const posBtn = page.locator('#accountGrid .acct-pos-toggle').first();
  await expect(posBtn).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('#accountGrid table').first()).toBeHidden();
  await posBtn.click();
  const table = page.locator('#accountGrid table').first();
  await expect(table).toBeVisible();
  const header = table.locator('th', { hasText: 'Unrl P&L' });
  // The WHOLE column, in row order — comparing only the first cell passes for
  // any reshuffle that happens to move a different row to the top.
  const column = () => table.locator('tbody tr').evaluateAll(
    rows => rows.map(r => Number(r.querySelectorAll('td')[3].getAttribute('data-sort'))));
  await header.click();
  const dir1 = await header.getAttribute('aria-sort');
  const col1 = await column();
  await header.click();
  const dir2 = await header.getAttribute('aria-sort');
  const col2 = await column();
  expect([dir1, dir2].sort()).toEqual(['ascending', 'descending']);
  expect(col1.length, 'a table with rows to order').toBeGreaterThan(2);
  expect(col1.every(Number.isFinite), 'every row carries a numeric sort key').toBe(true);
  // each click leaves the rows in the order aria-sort claims
  const ordered = (col, dir) => col.every((v, i) => i === 0 || (dir === 'ascending' ? col[i - 1] <= v : col[i - 1] >= v));
  expect(ordered(col1, dir1), `after the first click the rows run ${dir1}`).toBe(true);
  expect(ordered(col2, dir2), `after the second click the rows run ${dir2}`).toBe(true);
  // ...and it is the same rows both times, flipped, not a different selection
  expect([...col1].sort((a, b) => a - b), 'the same values in both orders')
    .toEqual([...col2].sort((a, b) => a - b));
  expect(col1, 'the second click reverses the first').not.toEqual(col2);
});

// S24 — A failed ACCOUNTS fetch must not revoke authentication (owner report
// 2026-07-30, reported three times before it was traced). deskGetDashboard
// collapses every failure to null, and loadPrivate treated that as a bad PIN:
// it cleared DESK.authed straight after a CORRECT unlock, so the watchlist's +
// and ✎ silently vanished with no error shown anywhere.
test('S24: a failed accounts load keeps the desk authenticated', async ({ page, renderWitness }) => {
  renderWitness();
  await gotoDemo(page, '.wl-strip .wl-tile', 10000);

  const state = await page.evaluate(async () => {
    // Stand in for the live desk holding a validated PIN, then make the
    // ACCOUNTS payload fetch fail the way a network blip or empty table does.
    DESK.mode = 'live';
    DESK.authed = true;
    sessionStorage.setItem('desk_pin', '0000');
    window.deskGetDashboard = async () => null;
    await loadPrivate('0000');
    return {
      authed: DESK.authed,
      canEdit: wlCanEdit(),
      // the panel must explain what actually failed, not imply a bad PIN
      explain: document.querySelector('.panel-lock .lock-explain')?.textContent || '',
      // ...and must NOT re-present the auth gate, which is both wrong and useless
      pinFields: document.querySelectorAll('.panel-lock .lock-form input').length,
      hasRetry: !![...document.querySelectorAll('.panel-lock button')]
        .find(b => /retry/i.test(b.textContent)),
      // THE ONE THAT MATTERS: no fabricated holdings may survive into the
      // context the assistant is told is the owner's real portfolio.
      acctCount: (DESK.data.accounts || []).length,
      askAccounts: (buildAskContext()?.accounts || []).length,
    };
  });

  expect(state.authed, 'a data failure must not clear authentication').toBe(true);
  expect(state.canEdit, 'the watchlist stays editable — its writes only need the PIN').toBe(true);
  expect(state.explain, 'the message must not imply the PIN was wrong').toMatch(/PIN worked/i);
  expect(state.pinFields, 'unavailable is not locked — do not re-ask for a valid PIN').toBe(0);
  expect(state.hasRetry, 'offer a retry that reuses the validated PIN').toBe(true);
  expect(state.acctCount, 'no demo accounts may linger in live mode').toBe(0);
  expect(state.askAccounts, 'the assistant must never receive fabricated holdings').toBe(0);

  // and the edit controls really do render in that state
  await page.evaluate(() => renderWatchlist());
  expect(await page.locator('.wl-add').count(), '+ survives a failed accounts load')
    .toBeGreaterThan(0);
});

// ─────────────────────────────────────────────────────────────────────────────
// S49 — a position whose day-% is UNKNOWN says so: it stays null through the
// payload mapper, renders as an em dash, and sorts LAST in both directions.
//
// The sync stores null when the feeds could not price a symbol (option OCC
// symbols, thin tickers). Three separate layers used to turn that into a number:
// `Number(null)` is 0, so the mapper made it a flat +0.00% before the renderer
// could dash it; fmtPct(null) answered "+0.00%" (null >= 0); and the sort key
// -Infinity led an ascending click and printed "-Infinity" into data-sort. The
// result was four option positions reading 0.00% while AVAV was down 38% — the
// largest moves in the account claiming they had not moved. A GENUINE flat 0
// must survive all of it, which is what stops "dash everything falsy" passing.
//
// Demo, in-page: mapDashboardPayload and renderAccounts are fed a hand-built
// payload, so nothing here touches a backend.
// ─────────────────────────────────────────────────────────────────────────────
test('S49: a position with an unknown day-% renders a dash and sorts last in both directions', async ({ page, renderWitness }) => {
  renderWitness();
  await gotoDemo(page, '#accountGrid .lamp', 10000);

  const out = await page.evaluate(() => {
    const payload = { accounts: [{ account_key: 'A', label: 'L', nav: '100', day_pnl: '1', total_unrl: '2', cash: '3', as_of: '2026-09-25', created_at: null,
      positions: [{ sym: 'UNK', qty: 1, mkt: 10, dayPct: null, unrl: 1 }, { sym: 'LOSS', qty: 1, mkt: 10, dayPct: -38.4, unrl: 1 },
                  { sym: 'FLAT', qty: 1, mkt: 10, dayPct: 0, unrl: 1 }, { sym: 'UP', qty: 1, mkt: 10, dayPct: 1.2, unrl: 1 }] }],
      equity: [{ account_key: 'A', as_of: '2026-09-25', nav: '100' }] };
    const m = mapDashboardPayload(payload);
    renderAccounts(m.accounts, { cls: 'lamp--eod', text: 'EOD' });
    const table = [...document.querySelectorAll('.acct-positions table')].pop();
    const rows = () => [...table.tBodies[0].rows];
    const th = [...table.tHead.rows[0].cells].find(c => c.textContent === 'Day %');
    const order = () => rows().map(r => r.cells[0].textContent.split(' ')[0]).join(',');
    const cell = sym => { const c = rows().find(r => r.cells[0].textContent.startsWith(sym + ' ')).cells[2]; return { text: c.textContent, sort: c.dataset.sort }; };
    const mapped = Object.fromEntries(m.accounts[0].positions.map(p => [p.sym, p.dayPct]));
    const cells = { UNK: cell('UNK'), FLAT: cell('FLAT'), LOSS: cell('LOSS') };
    const found = !!th;
    th.click(); const asc = order();
    th.click(); const desc = order();
    return { mapped, cells, found, asc, desc };
  });

  expect(out.found, 'the positions table has a Day % column to sort').toBe(true);
  expect(out.mapped.UNK, 'an unknown day-% stays null through the mapper — Number(null) is a fabricated flat 0').toBeNull();
  expect(out.mapped.FLAT, 'a GENUINE flat day stays 0, so "unknown" is not "anything falsy"').toBe(0);
  expect(out.mapped.LOSS, 'and a real move is untouched').toBe(-38.4);
  expect(out.cells.UNK.text, 'an unknown day-% renders an em dash, never +0.00%').toBe('—');
  expect(out.cells.FLAT.text, 'a real flat day still reads +0.00%').toBe('+0.00%');
  expect(out.cells.LOSS.text, 'and the 38% loser reads as one').toBe('−38.40%');
  expect(out.cells.UNK.sort, 'the unknown carries a BLANK sort key — not -Infinity, which printed into data-sort').toBe('');
  expect(out.asc, 'ascending: the unknown is parked LAST, not first').toBe('LOSS,FLAT,UP,UNK');
  expect(out.desc, 'descending: still LAST — an unknown never ranks between a loser and a winner').toBe('UP,FLAT,LOSS,UNK');
});

// S54 — Accounts at the bottom, cards side by side (owner request 2026-09-30).
// The accounts used to be a 232px column at the right of the desk row with the
// cards stacked one per row. That column is now the Economy placeholder
// (`.area-econ`, now the Economy panel — see S55), and the WHOLE `.area-accounts`
// section — title, desk lamp, Refresh/Lock, stamp and the cards — is the last block in <main>.
test('S54: the accounts sit at the bottom of the page, side by side, in line with the panels above', async ({ page, renderWitness }) => {
  renderWitness();
  test.setTimeout(90_000);
  await gotoDemo(page, '#accountGrid .account', 15000);

  // Everything is read off the LIVE layout (rects, computed widths, DOM position), never off the
  // stylesheet's text, so it holds for any implementation that puts the page in this shape.
  const measure = () => page.evaluate(() => {
    const rc = (el) => { const b = el.getBoundingClientRect(); return { l: b.left, r: b.right, t: b.top, b: b.bottom, w: b.width, h: b.height }; };
    const one = (sel) => document.querySelector(sel);
    const main = document.getElementById('main');
    const acc = one('.area-accounts');
    const heat = one('.heat-panel');
    const charts = one('.area-charts');
    const grid = document.getElementById('accountGrid');
    const cards = [...grid.querySelectorAll(':scope > .account')].map(rc);
    const head = one('.accounts-side');
    const econ = one('.area-econ');
    const ask = one('.col-rail > .panel');
    const mkt = one('.col-markets > .panel');
    const row = one('.desk-row');
    return {
      vw: window.innerWidth,
      scrollW: document.documentElement.scrollWidth,
      lastIsAccounts: main.lastElementChild === acc,
      accountsInMain: !!acc && acc.parentElement === main,
      accountsAfterHeat: !!(heat && acc && (heat.compareDocumentPosition(acc) & Node.DOCUMENT_POSITION_FOLLOWING)),
      accountsInDeskRow: !!(acc && row && row.contains(acc)),
      inside: Object.fromEntries(['#mastheadState', '#accountsStamp', '#accountsTitle', '#accountGrid']
        .map((s) => [s, !!(acc && acc.querySelector(s))])),
      acc: acc && rc(acc), heat: heat && rc(heat), charts: charts && rc(charts),
      grid: rc(grid), head: head && rc(head), cards,
      title: rc(document.getElementById('accountsTitle')),
      state: rc(document.getElementById('mastheadState')),
      stamp: rc(document.getElementById('accountsStamp')),
      econInRow: !!(econ && row && row.contains(econ)),
      econ: econ && rc(econ), ask: ask && rc(ask), mkt: mkt && rc(mkt), row: row && rc(row),
      boxes: rc(one('.top-boxes')),   /* Ask + the 12px gap + Economy */
    };
  });

  const check = (m, where) => {
    const tag = `[${where} @${m.vw}px]`;
    // ── position in the document
    expect(m.accountsInMain && m.lastIsAccounts, `${tag} the accounts section is the LAST child of <main>`).toBe(true);
    expect(m.accountsAfterHeat, `${tag} it follows the heatmap panel in document order (visual order = DOM order, no CSS order)`).toBe(true);
    expect(m.accountsInDeskRow, `${tag} it is no longer inside the desk row`).toBe(false);
    expect(m.acc.t, `${tag} it is painted BELOW the heatmap panel`).toBeGreaterThanOrEqual(m.heat.b - 1);
    for (const [sel, ok] of Object.entries(m.inside)) expect(ok, `${tag} ${sel} travels with the section`).toBe(true);
    // ── edges line up with the full-bleed panels above it
    expect(Math.abs(m.acc.l - m.charts.l), `${tag} left edge matches .area-charts`).toBeLessThanOrEqual(1);
    expect(Math.abs(m.acc.r - m.charts.r), `${tag} right edge matches .area-charts`).toBeLessThanOrEqual(1);
    expect(Math.abs(m.acc.l - m.heat.l) + Math.abs(m.acc.r - m.heat.r), `${tag} and matches .heat-panel`).toBeLessThanOrEqual(2);
    expect(m.scrollW, `${tag} the page does not scroll sideways`).toBeLessThanOrEqual(m.vw + 1);
    // ── the cards
    expect(m.cards.length, `${tag} demo shows the two accounts`).toBe(2);
    const [a, b] = m.cards;
    expect(a.l, `${tag} the first card starts at the section's left edge`).toBeGreaterThanOrEqual(m.acc.l - 1);
    expect(Math.max(a.r, b.r), `${tag} no card runs past the section's right edge`).toBeLessThanOrEqual(m.acc.r + 1);
    expect(m.head.b, `${tag} the header row sits ABOVE the cards`).toBeLessThanOrEqual(a.t + 1);
    if (m.vw >= 800) {
      expect(Math.abs(a.t - b.t), `${tag} side by side: the two cards' tops are equal`).toBeLessThanOrEqual(1);
      expect(a.r, `${tag} and they do not overlap`).toBeLessThanOrEqual(b.l + 1);
      expect(Math.abs(a.w - b.w), `${tag} and share the width equally`).toBeLessThanOrEqual(1);
      expect(a.w + b.w, `${tag} and fill the section`).toBeGreaterThan(m.acc.w * 0.9);
    } else if (m.vw <= 720) {
      expect(b.t, `${tag} stacked: the second card is BELOW the first`).toBeGreaterThanOrEqual(a.b - 1);
      expect(Math.abs(a.l - b.l), `${tag} and they share a left edge`).toBeLessThanOrEqual(1);
      expect(a.w, `${tag} and each takes the full width`).toBeGreaterThan(m.acc.w * 0.95);
    }
    // ── the header row is ONE line on a wide screen (title, desk lamp and stamp level)
    if (m.vw >= 1120) {
      const cy = (r) => (r.t + r.b) / 2;
      expect(Math.abs(cy(m.title) - cy(m.state)), `${tag} title and desk lamp share a line`).toBeLessThanOrEqual(4);
      expect(Math.abs(cy(m.title) - cy(m.stamp)), `${tag} and so does the synced stamp`).toBeLessThanOrEqual(4);
      expect(m.head.h, `${tag} the header row is one line tall`).toBeLessThan(40);
    }
    // ── the freed desk-row slot holds the Economy panel, right of Ask
    expect(m.econInRow, `${tag} .area-econ is in the top desk row`).toBe(true);
    if (m.vw >= 1120) {
      expect(m.econ.l, `${tag} Economy sits to the RIGHT of Ask`).toBeGreaterThanOrEqual(m.ask.r - 1);
      /* The Economy basis is FLUID — clamp(232px, 100vw - 1067px, 320px): 232 (the accounts column's old
         width) while Ask cannot spare more, growing to 320 only with width Ask can give up, so that
         Ask keeps >= 380px wherever Economy is wider than 232. A fixed 320 would have left Ask at
         146px in the owner's 1152 browser. Read off the LIVE layout, not the stylesheet's text. */
      const want = Math.min(320, Math.max(232, m.vw - 1067));
      expect(Math.abs(m.econ.w - want), `${tag} Economy is clamp(232, vw-1067, 320) = ${want}px wide, got ${m.econ.w}`).toBeLessThanOrEqual(1);
      /* Ask keeps the smaller of 380px and what the old 232px column left it — read off THIS layout's own
         Ask+Economy box (WebKit sets the Markets column ~11px wider than Chromium, so a width computed
         from the viewport would be wrong there) */
      const askFloor = Math.min(379, m.boxes.w - 12 - 232 - 2);
      expect(m.ask.w, `${tag} Economy only takes width Ask can spare: Ask keeps >= ${askFloor}px, got ${m.ask.w}`).toBeGreaterThanOrEqual(askFloor);
      expect(Math.abs(m.econ.b - m.mkt.b), `${tag} and ends on Markets' bottom line`).toBeLessThanOrEqual(2);
      expect(Math.abs(m.ask.b - m.mkt.b), `${tag} as Ask does`).toBeLessThanOrEqual(2);
      expect(Math.abs(m.econ.t - m.ask.t), `${tag} starting on Ask's top line`).toBeLessThanOrEqual(2);
    } else {
      const apart = m.econ.r <= m.ask.l + 1 || m.econ.l >= m.ask.r - 1 || m.econ.t >= m.ask.b - 1 || m.econ.b <= m.ask.t + 1;
      expect(apart, `${tag} stacked: Economy and Ask do not overlap`).toBe(true);
    }
  };

  // 1) this project's own width
  check(await measure(), 'own width');

  // 2) the desk lamp, Refresh and Lock are in the section (forced live + authed — demo renders neither)
  await page.evaluate(() => { DESK_DB.url = DESK_DB.url || 'https://example.invalid'; DESK.mode = 'live'; DESK.authed = true; renderMasthead(); });
  await expect(page.locator('.area-accounts #mastheadState #refreshNowBtn'), 'Refresh now travels with the section').toHaveCount(1);
  await expect(page.locator('.area-accounts #mastheadState button', { hasText: /^Lock$/ }), 'and so does Lock').toHaveCount(1);
  // ...and the locked panel spans every card track, with its wrong-PIN line INSIDE it (min-height, not height)
  await page.evaluate(() => { DESK.authed = false; renderLockedPanels(); const e = document.querySelector('.panel-lock .lock-error'); e.textContent = 'PIN not recognized — try again.'; e.hidden = false; });
  const lock = await page.evaluate(() => {
    const p = document.querySelector('#accountGrid > .panel-lock').getBoundingClientRect();
    const g = document.getElementById('accountGrid').getBoundingClientRect();
    const e = document.querySelector('.panel-lock .lock-error').getBoundingClientRect();
    return { pl: p.left, pr: p.right, gl: g.left, gr: g.right, pb: p.bottom, eb: e.bottom };
  });
  expect(Math.abs(lock.pl - lock.gl) + Math.abs(lock.pr - lock.gr), 'the PIN lock spans the whole card grid').toBeLessThanOrEqual(2);
  expect(lock.eb, 'and the wrong-PIN line stays inside the panel').toBeLessThanOrEqual(lock.pb + 0.5);
  await page.evaluate(() => { DESK.mode = 'demo'; DESK.authed = false; renderMasthead(); renderPrivate(); });
  await expect(page.locator('#accountGrid .account')).toHaveCount(2);

  // 3) Economy cannot push the desk row: Markets is still the ruler when it holds a lot (wide layout only)
  if (await page.evaluate(() => window.innerWidth) >= 1120) {
    const before = await measure();
    await page.evaluate(() => {
      const body = document.getElementById('econBody');
      for (let i = 0; i < 80; i++) { const p = document.createElement('p'); p.className = 's54-probe'; p.textContent = 'Indicator ' + i; body.appendChild(p); }
    });
    const after = await measure();
    await page.evaluate(() => document.querySelectorAll('.s54-probe').forEach((n) => n.remove()));
    expect(Math.abs(after.row.h - before.row.h), 'eighty rows of content do not grow the desk row').toBeLessThanOrEqual(1);
    expect(Math.abs(after.econ.b - after.mkt.b), 'Economy still ends on Markets\' bottom line').toBeLessThanOrEqual(2);
  }

  // 4) other widths: the owner's 1152 browser, and a window wider than the 1880 shell cap — the section
  //    must opt out of that cap with the charts and heatmap or it would be inset from them
  //    A resize is measured once the layout has SETTLED (two identical reads 250ms apart, with no sideways
  //    scroll): WebKit holds the previous width's band for a few hundred ms after setViewportSize
  //    (measured on the untouched base too: scrollWidth 1291 at a 1152 viewport, gone by the next read),
  //    and a check taken inside that window reports a transient rather than the layout. A layout that
  //    NEVER settles returns its last read, and check() then fails on what is actually wrong with it.
  const settle = async () => {
    let prev = null, m;
    for (let i = 0; i < 16; i++) {
      m = await measure();
      if (prev === JSON.stringify(m) && m.scrollW <= m.vw + 1) return m;
      prev = JSON.stringify(m);
      await page.waitForTimeout(250);
    }
    return m;
  };
  for (const w of [1152, 2000]) {
    test.info().annotations.push({ type: 'viewport-override', description: String(w) });
    await page.setViewportSize({ width: w, height: 900 });
    check(await settle(), `resized to ${w}`);
  }
});
