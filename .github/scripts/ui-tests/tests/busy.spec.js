// Scenarios for the busy look and the pressed look every control on the page shares (scripts/core/busy.js,
// styles/legacy.css "pressed and busy"; the table of all scenarios: docs/testing/scenarios.md).
// Shared fixtures and helpers: lib/desk.js. Scenario numbers never change, whichever file holds them.

import { test, expect, gotoDemo, installFakeRoster, rosterWrites } from './lib/desk.js';

// ─────────────────────────────────────────────────────────────────────────────
// SHARED: a request that is held open for as long as the scenario wants.
// `net` names the calls to hold (the last part of the address); every call it holds is answered in the page by
// `answers` (`forBody`: only a request that says that; or by the stub below it), or fails, once `release` is called. No call here reaches a server.
// ─────────────────────────────────────────────────────────────────────────────
async function holdable(page, answers = {}) {
  await page.evaluate((given) => {
    const under = window.fetch;
    window.__net = { hold: '', fail: false, asked: [], waiting: [], answers: given };
    window.fetch = async (url, init) => {
      const name = String(url).split('?')[0].split('/').pop(), n = window.__net;
      if (n.hold && n.hold.split(' ').includes(name)) {
        n.asked.push(name);
        await new Promise((r) => n.waiting.push(r));
        if (n.fail) throw new TypeError('Failed to fetch');
      }
      const a = n.answers[name];
      if (a && (!a.forBody || String(init.body).includes(a.forBody))) return new Response(JSON.stringify(a), { headers: { 'content-type': 'application/json' } });
      if (/\/(rpc|functions\/v1)\//.test(String(url)) && !/desk_(get|set)_watchlists_pin|desk-watchlist/.test(name)) return new Response('{"ok":false}', { headers: { 'content-type': 'application/json' } });
      if (/^https?:/.test(String(url)) && !String(url).startsWith(location.origin) && !/watchlist/.test(name)) return new Response('{}', { status: 503 });   // the public price feeds
      return under(url, init);
    };
  }, answers);
}
const hold = (page, names, fail = false) => page.evaluate(([h, f]) => { Object.assign(window.__net, { hold: h, fail: f, asked: [], waiting: [] }); }, [names, fail]);
const release = (page) => page.evaluate(() => { const n = window.__net; n.hold = ''; for (const r of n.waiting.splice(0)) r(); });
const asked = (page) => page.evaluate(() => window.__net.asked.length);
/** Press it and read it back in the SAME turn of the page: the busy look is the handler's first step or it is not there. */
const pressNow = (loc) => loc.evaluate((b) => { b.click(); return { busy: b.getAttribute('aria-busy'), off: b.disabled, text: b.textContent, name: b.getAttribute('aria-label') }; });

/** The rule, once, for one control whose act waits: held, failed and given back with the error; then held and answered. */
async function waits(page, { what, sel, names, label, glyph, error, before, after }) {
  const btn = page.locator(sel).first();
  for (const fail of [true, false]) {
    if (before) await before(fail);
    await expect(btn, `${what}: ready to press`).toBeEnabled();
    await btn.scrollIntoViewIfNeeded();
    const was = await btn.evaluate((b) => ({ text: b.textContent, name: b.getAttribute('aria-label') }));
    await hold(page, names, fail);
    const at = await pressNow(btn);
    expect([at.busy, at.off], `${what}: busy and switched off by the press itself`).toEqual(['true', true]);
    expect(at.text, `${what}: the busy label`).toBe(glyph ? '…' : label);
    if (glyph) expect(at.name, `${what}: a glyph's label is in its name`).toBe(label);
    await expect.poll(() => asked(page), { message: `${what}: the request is out` }).toBe(1);
    await expect(btn, `${what}: still busy while the request is held`).toHaveAttribute('aria-busy', 'true');
    expect(await btn.evaluate((b) => getComputedStyle(b).boxShadow), `${what}: drawn pressed in`).toContain('inset');
    await btn.evaluate((b) => { b.click(); });
    await page.waitForTimeout(50);
    expect(await asked(page), `${what}: a second press sends nothing`).toBe(1);
    await release(page);
    if (fail) {
      await expect(page.locator(error), `${what}: the error shows, on the screen as it stands`).toBeInViewport({ ratio: 0.9 });
      await expect(page.locator(error), `${what}: and is announced`).toHaveAttribute('role', 'alert');
      await expect(btn, `${what}: given back`).toBeEnabled();
      expect(await btn.evaluate((b) => ({ text: b.textContent, name: b.getAttribute('aria-label') })), `${what}: with its own label`).toEqual(was);
      await expect(btn).not.toHaveAttribute('aria-busy', 'true');
    } else await after();
  }
}
const live = (page) => page.evaluate(() => { DESK.mode = 'live'; DESK.authed = true; sessionStorage.setItem('desk_pin', 'stub-pin'); sessionStorage.setItem('desk_pin_at', String(Date.now())); });

// S100 — "Any button in any project should react immediately so that the user knows that the work is in progress."
// The Watchlists panel: the pencil, the arrows, a moved tile, split off, add, new, remove, delete and the editor's Save.
test('S100: every Watchlists button that waits for the desk says so on the press, sends once, and comes back with the error', async ({ page, renderWitness }) => {
  renderWitness();
  test.setTimeout(120_000);
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await gotoDemo(page, '.wl-strip .wl-tile', 15000);
  await installFakeRoster(page);
  await holdable(page);
  await live(page);
  const lots = (page.viewportSize() || { width: 0 }).width >= 1200;
  await page.evaluate(async (n) => {
    window.__roster = [{ title: 'Radar', symbols: ['NVDA', 'AMD', 'TSLA'].concat(Array.from({ length: n }, (_, i) => 'T' + String(i).padStart(3, '0'))) },
      { title: 'Macro', symbols: ['TLT', 'GLD'] }, { title: 'Spare', symbols: ['XLE'] }];
    wlSort = { key: 'manual', dir: 1 };
    await loadWatchlist(true);
  }, lots ? 60 : 0);
  const GET = 'desk_get_watchlists_pin';
  const titles = () => page.evaluate(() => window.__roster.map((l) => l.title));

  // the pencil opens its window on the press and says it is loading; nothing can be saved before the lists are in
  const editor = page.locator('#wlEditBackdrop'), lists = page.locator('#wlEditLists');
  await hold(page, GET);
  expect(await page.locator('#wlEditBtn').evaluate((b) => { b.click(); return [document.getElementById('wlEditBackdrop').hidden, document.getElementById('wlEditLists').textContent]; }),
    'the editor is open, and says so, before the lists are read').toEqual([false, 'Loading…']);
  await expect(page.locator('#wlSaveBtn')).toBeDisabled();
  await expect(page.locator('#wlAddListBtn')).toBeDisabled();
  await expect(page.locator('#wlEditCloseBtn'), 'the window can be left meanwhile').toBeFocused();
  await page.keyboard.press('Escape');
  await expect(editor).toBeHidden();
  await release(page);
  await page.waitForTimeout(100);
  await expect(editor, 'an answer for a window closed meanwhile opens nothing').toBeHidden();
  expect(await page.evaluate(() => wlEdit), 'and leaves no draft behind').toBeNull();
  await hold(page, GET, true);
  await page.locator('#wlEditBtn').click();
  await release(page);
  await expect(page.locator('#wlEditErr')).toHaveText('Could not reach the desk to load your watchlists.');
  await expect(page.locator('#wlSaveBtn'), 'a failed read can never be saved').toBeDisabled();
  await page.keyboard.press('Escape');
  await page.locator('#wlEditBtn').click();
  await expect(lists.locator('.wl-edit-title').first()).toBeFocused();
  await expect(page.locator('#wlSaveBtn')).toBeEnabled();
  await page.keyboard.press('Escape');

  await waits(page, { what: 'editor, Save & exit', sel: '#wlSaveBtn', names: 'desk_set_watchlists_pin', label: 'Saving…', error: '#wlEditErr',
    before: async (first) => { if (first) { await page.locator('#wlEditBtn').click(); await expect(lists.locator('.wl-edit-title').first()).toBeVisible(); } },
    after: async () => { await expect(editor).toBeHidden(); } });

  // ↑ / ↓: a glyph, so it shows "…" and the words are in its name; the reason lands in that list's own band
  await waits(page, { what: '↓ on a list', sel: '#wlStrip .wl-move:not([disabled]), #wlStrip .wl-move[aria-busy]', names: GET, label: 'Moving Radar…', glyph: true,
    error: '#wlStrip .mkt-group[aria-label="Radar"] .wl-band-err', after: async () => { await expect.poll(titles).toEqual(['Macro', 'Radar', 'Spare']); } });
  await expect(page.locator('.wl-band-err'), 'the reason goes with the next edit').toHaveCount(0);

  // a moved tile has no button to carry it: the tile is marked and the panel says "Saving…" until it is done
  for (const fail of [true, false]) {
    const first = () => page.evaluate(() => window.__roster[1].symbols.slice(0, 2).join());
    const order = await first(), tile = page.locator('#wlStrip .mkt-group[aria-label="Radar"] .wl-tile').first();
    await hold(page, GET, fail);
    await tile.focus();
    await tile.evaluate((n) => n.scrollIntoView({ block: 'start' }));   // the top of its list is off the screen
    await page.keyboard.press('Alt+ArrowRight');
    await expect(tile, 'a moved tile is marked while it is saved').toHaveAttribute('aria-busy', 'true');
    await expect(page.locator('#wlNote')).toHaveText('Saving…');
    await page.keyboard.press('Alt+ArrowRight');
    expect(await asked(page), 'moved again meanwhile: nothing more is sent').toBe(1);
    await release(page);
    if (fail) {
      await expect(page.locator('#wlStrip .mkt-group[aria-label="Radar"] .wl-band-err')).toBeInViewport({ ratio: 0.9 });
      await expect(tile).not.toHaveAttribute('aria-busy', 'true');
      expect(await first()).toBe(order);
    } else await expect.poll(first, { message: 'the move is saved' }).not.toBe(order);
    await expect(page.locator('#wlNote'), 'and the note is over with it').not.toHaveText('Saving…');
  }

  if (lots) {
    await waits(page, { what: 'Split off', sel: '#wlStrip .wl-split:not([hidden])', names: GET, label: 'Splitting…',
      error: '#wlStrip .mkt-group[aria-label="Radar"] .wl-band-err', after: async () => { await expect.poll(titles).toEqual(['Macro', 'Radar', 'Radar 2', 'Spare']); } });
  }

  const dialog = (opener, back, fill) => async (first) => {
    if (!first) return;
    await opener();
    await expect(page.locator(back)).toBeVisible();
    if (fill) await page.locator(fill[0]).fill(fill[1]);
  };
  await waits(page, { what: 'Add to Radar', sel: '#wlQuickSaveBtn', names: GET, label: 'Adding…', error: '#wlQuickErr',
    before: dialog(() => page.locator('#wlTrayAdd').click(), '#wlQuickBackdrop', ['#wlQuickInput', 'MSFT']),
    after: async () => { await expect(page.locator('#wlQuickBackdrop')).toBeHidden(); } });
  await waits(page, { what: 'New watchlist', sel: '#wlNewSaveBtn', names: GET, label: 'Creating…', error: '#wlNewErr',
    before: dialog(() => page.locator('#wlNewListBtn').click(), '#wlNewBackdrop', ['#wlNewInput', 'Earnings']),
    after: async () => { await expect(page.locator('#wlNewBackdrop')).toBeHidden(); await expect.poll(titles).toContain('Earnings'); } });
  await waits(page, { what: 'Remove a symbol', sel: '#wlRmConfirmBtn', names: GET, label: 'Removing…', error: '#wlRmErr',
    before: dialog(async () => { await page.locator('#wlStrip .mkt-group[aria-label="Spare"] .wl-tile').first().focus(); await page.keyboard.press('Delete'); }, '#wlRmBackdrop'),
    after: async () => { await expect(page.locator('#wlRmBackdrop')).toBeHidden(); } });
  await waits(page, { what: 'Delete a list', sel: '#wlDelConfirmBtn', names: GET, label: 'Deleting…', error: '#wlDelErr',
    before: dialog(() => page.locator('#wlStrip .mkt-group[aria-label="Spare"] .wl-del').click(), '#wlDelBackdrop'),
    after: async () => { await expect(page.locator('#wlDelBackdrop')).toBeHidden(); expect(await titles()).not.toContain('Spare'); } });

  // while a dialog's write is out its Cancel would be refused, so it is switched off with it, and given back
  await page.locator('#wlNewListBtn').click();
  await page.locator('#wlNewInput').fill('Later');
  await hold(page, GET, true);
  await page.locator('#wlNewSaveBtn').click();
  await expect(page.locator('#wlNewCloseBtn')).toBeDisabled();
  await release(page);
  await expect(page.locator('#wlNewCloseBtn')).toBeEnabled();
  await page.locator('#wlNewCloseBtn').click();
  await expect(page.locator('#wlNewBackdrop')).toBeHidden();
  expect(await rosterWrites(page), 'every answered press wrote once').toBe(lots ? 8 : 7);
  expect(errs, 'no page errors').toEqual([]);
});

// S101 — The simulated trades: open, sell a part, close, remove. Invented tickers.
test('S101: every simulated-trade button that waits for the desk says so on the press, sends once, and comes back with the error', async ({ page, renderWitness }) => {
  renderWitness();
  test.setTimeout(120_000);
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await page.addInitScript(() => { try { localStorage.setItem('sim_kind_v1', 'sim'); } catch {} });
  await gotoDemo(page, '#simList .sim-row', 20000);
  const ROW = { id: 7, opened_at: new Date().toISOString(), sym: 'ZZQA', side: 'buy', qty: 10, mult: 1, entry: 50, note: '', snap: null, closed_at: null, exit: null, exit_snap: null };
  await holdable(page, { desk_sim_list: { ok: true, trades: [ROW, { ...ROW, id: 8, sym: 'ZZQB' }] }, desk_sim_open: { ok: true, id: 9 }, desk_sim_close: { ok: true }, desk_sim_close_part: { ok: true, id: 10 }, desk_sim_remove: { ok: true } });
  await live(page);
  await page.evaluate(async () => { simSplitsKnown = () => true; await simRepaint(); await simLoad(); renderSim(); });
  const row = page.locator('#simList .sim-row').first(), detail = page.locator('#simDetailBackdrop');
  await expect(row).toBeVisible();

  await waits(page, { what: 'Open trade', sel: '#simTradeSubmit', names: 'desk_sim_open', label: 'Opening…', error: '#simTradeErr',
    before: async (first) => {
      if (!first) return;
      await page.locator('#simAddBtn').click();
      await page.locator('#simSym').fill('ZZQC'); await page.locator('#simQty').fill('5'); await page.locator('#simEntry').fill('12');
    },
    after: async () => { await expect(page.locator('#simTradeBackdrop')).toBeHidden(); } });

  // the split check could not be made: the button comes back with the reason, and pressing again sells
  const sell = page.locator('#simCloseBtn');
  await row.click();
  await page.locator('#simExitPx').fill('55');
  await page.evaluate(() => { simSplitsKnown = () => false; });
  await hold(page, 'quote-proxy', true);
  expect((await pressNow(sell)).busy).toBe('true');
  await expect.poll(() => asked(page)).toBeGreaterThan(0);
  await expect(sell).toBeDisabled();
  await release(page);
  await expect(page.locator('#simDetailErr')).toContainText('Could not check');
  await expect(sell, 'given back').toBeEnabled();
  await hold(page, 'desk_sim_close');
  await sell.click();
  await expect.poll(() => asked(page), { message: 'pressed again, it sells' }).toBe(1);
  await release(page);
  await expect(detail).toBeHidden();
  await page.evaluate(() => { simSplitsKnown = () => true; });

  const open = async (first) => { if (first) { await row.click(); await expect(detail).toBeVisible(); await page.locator('#simExitPx').fill('55'); } };
  const closed = async () => { await expect(detail).toBeHidden(); };
  await waits(page, { what: 'Sell 4 of 10', sel: '#simCloseBtn', names: 'desk_sim_close_part', label: 'Selling…', error: '#simDetailErr',
    before: async (first) => { await open(first); await page.locator('#simExitQty').fill('4'); }, after: closed });
  await waits(page, { what: 'Close trade', sel: '#simCloseBtn', names: 'desk_sim_close', label: 'Closing…', error: '#simDetailErr',
    before: async (first) => { await open(first); await page.locator('#simExitQty').fill('10'); }, after: closed });
  await waits(page, { what: 'Remove for good?', sel: '#simRemoveBtn', names: 'desk_sim_remove', label: 'Removing…', error: '#simDetailErr',
    before: async (first) => { await open(first); if (first) { await page.locator('#simRemoveBtn').click(); await expect(page.locator('#simRemoveBtn')).toHaveText('Remove for good?'); } }, after: closed });
  expect(errs, 'no page errors').toEqual([]);
});

// S102 — Ask the desk, the lock, the passphrase and Refresh now.
test('S102: the Ask, lock, passphrase and Refresh buttons say what they are doing on the press, send once, and come back with the error', async ({ page, renderWitness }) => {
  renderWitness();
  test.setTimeout(120_000);
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  page.on('dialog', (d) => d.accept());
  await gotoDemo(page, '#askBody', 15000);
  await holdable(page, {
    desk_chat_history: [{ question: 'q', answer: 'a', created_at: new Date().toISOString() }], desk_chat_clear: { ok: true },
    desk_get_system_prompt: { ok: true, content: 'Be brief.' }, desk_set_system_prompt: { ok: true },
    desk_get_ask_schedule: { ok: true, rows: [] }, desk_set_ask_schedule: { ok: true },
    'desk-ask': { ok: true, answer: 'Fine.', sources: [] }, desk_login: { ok: false }, desk_change_pin: { ok: true },
  });
  await live(page);
  await page.evaluate(() => { renderMasthead(); renderAsk(); });
  await page.addStyleTag({ content: '* { overflow-anchor: none !important; }' });   // as on an iPad: the browser does not hold the view when something above changes

  await waits(page, { what: 'Ask', sel: '#askBody form button[type="submit"]', names: 'desk-ask', label: 'Asking…', error: '#askBody .lock-error',
    before: async () => { await page.locator('#askBody form input[type="text"]').fill('How is it going?'); },
    after: async () => { await expect(page.locator('#askBody .ask-a').last()).toHaveText('Fine.'); } });
  await waits(page, { what: 'Clear the conversation', sel: '#askBody .ask-clear', names: 'desk_chat_clear', label: 'Clearing…', error: '#askBody .lock-error',
    after: async () => { await expect(page.locator('#askBody .ask-a')).toHaveCount(0); } });
  await waits(page, { what: 'system prompt, Save & exit', sel: '#sysPromptSubmit', names: 'desk_set_system_prompt', label: 'Saving…', error: '#sysPromptErr',
    before: async (first) => { if (first) { await page.evaluate(() => { openSysPromptModal('stub-pin', null); }); await expect(page.locator('#sysPromptText')).toHaveValue('Be brief.'); } },
    after: async () => { await expect(page.locator('#sysPromptBackdrop')).toBeHidden(); } });
  await waits(page, { what: 'scheduled questions, Save', sel: '#askSchedSave', names: 'desk_set_ask_schedule', label: 'Saving…', error: '#askSchedErr',
    before: async (first) => { if (first) { await page.evaluate(() => { openAskSched('stub-pin', null); }); await expect(page.locator('#askSchedSave')).toBeEnabled(); } },
    after: async () => { await expect(page.locator('#askSchedNote')).toHaveText('Saved'); await page.keyboard.press('Escape'); } });

  // the passphrase window: the change itself fails to go out, then is refused by the check that asks what happened
  await waits(page, { what: 'Change the passphrase', sel: '#pinChangeSaveBtn', names: 'desk_change_pin', label: 'Changing…', error: '#pinChangeErr',
    before: async (first) => {
      if (first) await page.locator('#pinChangeBtn').click();
      for (const [f, v] of [['Old', 'stub-pin'], ['New', 'an invented passphrase'], ['New2', 'an invented passphrase']]) await page.locator('#pinChange' + f).fill(v);
    },
    after: async () => { await expect(page.locator('#pinChangeOk')).toContainText('Passphrase changed'); await page.keyboard.press('Escape'); } });

  // worked by the keyboard, a refused save hands the focus back to the button it was pressed from
  await page.evaluate(() => { openSysPromptModal('stub-pin', null); });
  await expect(page.locator('#sysPromptText')).toHaveValue('Be brief.');
  await hold(page, 'desk_set_system_prompt', true);
  await page.locator('#sysPromptSubmit').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#sysPromptSubmit')).toBeDisabled();
  await release(page);
  await expect(page.locator('#sysPromptErr')).toBeVisible();
  await expect(page.locator('#sysPromptSubmit')).toBeFocused();
  await page.keyboard.press('Escape');

  // Refresh now: the masthead is rebuilt while it runs, and the new button says the same
  await hold(page, 'desk-market');
  const refresh = page.locator('#refreshNowBtn');
  expect(await pressNow(refresh)).toEqual({ busy: 'true', off: true, text: 'Refreshing…', name: null });
  await page.evaluate(() => renderMasthead());
  await expect(refresh).toHaveText('Refreshing…');
  await expect(refresh).toHaveAttribute('aria-busy', 'true');
  await release(page);
  await expect(refresh).toHaveText('Refresh now', { timeout: 15000 });
  await expect(refresh).toBeEnabled();

  // the accounts' own lock form stays busy past the PIN check, until the accounts it opens are read
  await page.evaluate(() => { DESK.authed = false; renderLockedPanels(); });
  const unlock = page.locator('.panel-lock form button');
  await page.locator('.panel-lock input').fill('stub-pin');
  await hold(page, 'desk_login', true);
  expect(await pressNow(unlock)).toEqual({ busy: 'true', off: true, text: 'Checking…', name: null });
  await release(page);
  await expect(page.locator('.panel-lock .lock-error')).toBeVisible();
  await expect(unlock).toHaveText('Unlock');
  await expect(unlock).toBeEnabled();
  await page.evaluate(() => { window.__net.answers.desk_login = { ok: true }; });
  await hold(page, 'desk_get_dashboard');
  await unlock.click();
  await expect.poll(() => asked(page), { message: 'the PIN is good and the accounts are being read' }).toBe(1);
  await expect(unlock, 'still busy: nothing is on screen yet').toHaveText('Checking…');
  await release(page);
  await expect(page.locator('#accountGrid button', { hasText: 'Retry' }), 'the form gives way to the accounts (here: unavailable)').toBeVisible();
  await waits(page, { what: 'Retry the accounts', sel: '#accountGrid button', names: 'desk_get_dashboard', label: 'Loading…', error: '#accountGrid .lock-explain:not([data-old])',
    before: async (first) => {
      await page.locator('#accountGrid .lock-explain').evaluate((n) => { n.dataset.old = '1'; });   // the error looked for is the one this press brings
      if (!first) await page.evaluate(() => { window.__net.answers.desk_get_dashboard = { ok: true, equity: [], accounts: [{ account_key: 'zz', label: 'Invented account', nav: 1000, day_pnl: 0, total_unrl: 0, cash: 1000, positions: [], as_of: '2026-12-30' }] }; });
    },
    after: async () => { await expect(page.locator('#accountGrid')).toContainText('Invented account'); } });
  expect(errs, 'no page errors').toEqual([]);

  // the lock screen: busy until the page has reloaded, given back with the reason when it is refused
  await page.evaluate(() => { window.__net.answers.desk_login = { ok: false }; deskShowLockScreen(); wireDeskLock(); });
  const door = page.locator('#deskUnlockSubmit');
  await page.locator('#deskUnlockInput').fill('stub-pin');
  await hold(page, 'desk_login');
  expect(await pressNow(door)).toEqual({ busy: 'true', off: true, text: 'Checking…', name: null });
  await release(page);
  await expect(page.locator('#deskLockMsg')).toContainText('not recognized');
  await expect(door).toBeEnabled();
  await expect(door).toHaveText('Unlock');

  // unlocked, and then locked: both end in a reload, and both stay busy until it has happened
  await page.evaluate(() => {
    window.__net.answers.desk_login = { ok: true };
    addEventListener('pagehide', () => { const b = document.getElementById('deskUnlockSubmit'); sessionStorage.setItem('bye', b.textContent + ' ' + b.disabled); });
  });
  await door.click();
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem('bye')).catch(() => null), { message: 'still busy as the page leaves', timeout: 15000 }).toBe('Checking… true');
  await expect(page.locator('#wlStrip .wl-tile').first(), 'the page has started again').toBeVisible({ timeout: 15000 });
  await live(page);
  expect(await page.evaluate(() => { wireDeskLock(); renderDeskLockBtn(); resolveMode = () => 'live'; const b = document.getElementById('deskLockBtn'); b.click(); return [b.textContent, b.disabled, b.getAttribute('aria-busy')]; }),
    'Lock says so on the press').toEqual(['Locking…', true, 'true']);
  await expect.poll(() => page.evaluate(() => window.__net === undefined).catch(() => false), { message: 'and the page reloads', timeout: 15000 }).toBe(true);
  await expect(page.locator('#wlStrip .wl-tile').first(), 'and the page comes back').toBeVisible({ timeout: 15000 });
});

// S103 — A chart symbol that has to be looked up, a news topic, and the heatmap's first opening.
test('S103: a chart lookup, a news search and the heatmap say they are loading on the press, and a failed one says so', async ({ page, renderWitness }) => {
  renderWitness();
  test.setTimeout(90_000);
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await gotoDemo(page, '#wbSidebar .wb-side-btn', 20000);
  await installFakeRoster(page);
  await holdable(page);
  await live(page);

  // the Load button, and every rail name that charts the same symbol
  await page.evaluate(() => { writeWbSticky({ syms: ['ZZQA', 'ZZQB'].concat(Array(98).fill('')) }); wbRepaintRail(); });
  const box = page.locator('#wbSymInput'), load = page.locator('#wbSymForm button[type="submit"]');
  const slot = (s) => page.locator(`#wbSidebar .wb-slot[data-load="${s}"]`);
  await box.fill('ZZQA');
  await hold(page, 'quote-proxy', true);
  expect(await pressNow(load)).toEqual({ busy: 'true', off: true, text: 'Loading…', name: null });
  await expect(page.locator('#wbInfo')).toHaveText('Loading ZZQA…');
  await expect(slot('ZZQA'), 'its name in the rail is marked').toHaveAttribute('aria-busy', 'true');
  await expect(slot('ZZQB'), 'and no other').not.toHaveAttribute('aria-busy', 'true');
  await box.press('Enter');
  expect(await asked(page), 'sent again meanwhile: nothing more goes out').toBe(1);
  await box.fill('ZZQ');
  await expect(load, 'another ticker typed: Load is free for it').toBeEnabled();
  await expect(load).toHaveText('Load');
  await box.fill('ZZQA');
  await expect(load).toHaveText('Loading…');
  await release(page);
  await expect(page.locator('#wbInfo')).toHaveText('Quote service unreachable — try again');
  await expect(load).toHaveText('Load');
  await expect(slot('ZZQA')).not.toHaveAttribute('aria-busy', 'true');
  await hold(page, 'quote-proxy');
  await slot('ZZQB').click();
  await expect(slot('ZZQB'), 'a name pressed in the rail is marked while it loads').toHaveAttribute('aria-busy', 'true');
  await expect(load, 'the box names another symbol: Load stays free').toBeEnabled();
  await page.evaluate(() => { window.__net.answers['quote-proxy'] = { forBody: '"daily"', ok: true, series: wbState.data.symbols[wbState.sym] }; });
  await release(page);
  await expect.poll(() => page.evaluate(() => wbState.sym)).toBe('ZZQB');
  await expect(slot('ZZQB')).not.toHaveAttribute('aria-busy', 'true');

  // a news topic: the list says so over the dimmed old headlines, until the new ones land or the search fails
  const list = page.locator('#newsList'), line = list.locator('.news-searching');
  await page.evaluate(() => {
    window.__news = { ok: true, topic: '', query: '', generatedAt: new Date().toISOString(), asOf: '2026-12-30', items: [{ t: '09:00', ts: new Date().toISOString(), src: 'Wire', h: 'Chips headline', url: 'https://x.test/h', chips: [] }] };
    newsLive = true;
  });
  const topic = page.locator('#newsTopic');
  await hold(page, 'desk-news');   // the reading of the topic, then the search: both are refused once they are let go
  await topic.fill('chips');
  await topic.press('Enter');
  await expect(line).toHaveText('Searching for “chips”…');
  await expect(list).toHaveAttribute('aria-busy', 'true');
  await expect(list.locator('.news-row').first(), 'the earlier headlines stay under it').toBeVisible();
  await release(page);
  await expect(line).toHaveAttribute('role', 'alert');
  await expect(line).toContainText('did not go through');
  await expect(list).not.toHaveAttribute('aria-busy', 'true');
  await hold(page, 'desk-news');
  await page.locator('#newsTopicClear').click();
  await expect(line).toHaveText('Loading all the headlines…');
  await page.evaluate(() => { window.__net.answers['desk-news'] = window.__news; });
  await release(page);
  await expect(list.locator('.news-row').first()).toContainText('Chips headline');
  await expect(line).toHaveCount(0);

  // the heatmap's first opening draws nothing yet, so it says it is loading
  await page.evaluate(() => { heatBase = null; hmOpen = false; renderHeatToggle(); });
  await hold(page, 'desk-heatmap');
  await page.locator('#heatToggle').click();
  await expect(page.locator('#heatSource')).toHaveText('Loading the heatmap…');
  await release(page);
  await expect(page.locator('#heatSource')).toContainText('unreachable');
  // a cut that failed says it is loading when it is pressed again, not that it failed
  const cut = page.locator('#mapFilterNav button', { hasText: 'Russell' });
  await page.evaluate(() => { mapView.key = 'r2k'; heatBase = { hm: { sectors: [], asOf: '2026-12-30' }, lamp: { cls: 'lamp--stale', text: 'Stale' } }; heatR2k = null; heatR2kErr = true; applyMapView();
    for (const b of document.querySelectorAll('#mapFilterNav [data-extra]')) b.disabled = false; });
  await expect(page.locator('#heatSource')).toContainText('unavailable');
  await hold(page, 'desk-heatmap', true);
  await cut.click();
  await expect(page.locator('#heatSource')).toHaveText(/^Loading small caps…/);
  await release(page);
  await expect(page.locator('#heatSource')).toContainText('unavailable');
  expect(errs, 'no page errors').toEqual([]);
});

// S105 — Two things under way at once: an answer never closes, frees or fails what it was not asked for.
test('S105: an answer that lands after its window was opened again, or beside another request, leaves the newer one alone', async ({ page, renderWitness }) => {
  renderWitness();
  test.setTimeout(90_000);
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  page.on('dialog', (d) => d.accept());
  await gotoDemo(page, '#wbSidebar .wb-side-btn', 20000);
  await installFakeRoster(page);
  await holdable(page, { desk_get_system_prompt: { ok: true, content: 'Be brief.' }, desk_set_system_prompt: { ok: true }, desk_chat_history: [], 'desk-ask': { ok: true, answer: 'Fine.', sources: [] } });
  await live(page);
  await page.evaluate(async () => { window.__roster = [{ title: 'Radar', symbols: ['NVDA', 'AMD'] }]; await loadWatchlist(true); renderAsk(); });

  // the watchlist editor and the system prompt: closed and opened again while a save is out
  for (const fail of [false, true]) {
    const title = page.locator('#wlEditLists .wl-edit-title').first(), save = page.locator('#wlSaveBtn');
    await page.locator('#wlEditBtn').click();
    await expect(title).toBeVisible();
    await hold(page, 'desk_set_watchlists_pin', fail);
    await save.click();
    await expect.poll(() => asked(page)).toBe(1);
    await page.keyboard.press('Escape');
    await page.locator('#wlEditBtn').click();
    await expect(title).toBeVisible();
    await expect(save, 'the save is still out').toBeDisabled();
    await title.fill('Typed since');
    await release(page);
    await expect(save, 'the save has ended').toBeEnabled();
    await expect(page.locator('#wlEditBackdrop'), 'the window opened since stays open').toBeVisible();
    await expect(title, 'with what was typed in it').toHaveValue('Typed since');
    if (fail) await expect(page.locator('#wlNote[role="alert"]'), 'the reason goes to the panel').toContainText('Could not reach the desk');
    await page.keyboard.press('Escape');
    await expect(page.locator('#wlEditBackdrop')).toBeHidden();
  }
  const text = page.locator('#sysPromptText'), submit = page.locator('#sysPromptSubmit');
  const openPrompt = () => page.evaluate(() => { openSysPromptModal('stub-pin', null); });
  for (const fail of [false, true]) {
    await openPrompt();
    await expect(text).toHaveValue('Be brief.');
    await hold(page, 'desk_set_system_prompt', fail);
    await submit.click();
    await expect.poll(() => asked(page)).toBe(1);
    await page.keyboard.press('Escape');
    await openPrompt();
    await expect(text).toHaveValue('Be brief.');
    await text.fill('Typed since');
    await expect(submit).toBeDisabled();
    await release(page);
    await expect(submit).toBeEnabled();
    await expect(page.locator('#sysPromptBackdrop')).toBeVisible();
    await expect(text).toHaveValue('Typed since');
    await expect(page.locator('#sysPromptErr'), 'the new window is not blamed for the old save').toBeHidden();
    await page.keyboard.press('Escape');
    if (fail) await expect(page.locator('#askBody .lock-error'), 'the reason goes to the panel').toContainText('was not saved');
  }

  // a refused move of a list the owner has scrolled away from says so there, and leaves the page where it is
  await page.evaluate(async () => { window.__roster = [{ title: 'Radar', symbols: ['NVDA'] }, { title: 'Macro', symbols: ['TLT'] }]; await loadWatchlist(true); });
  await page.locator('#wlStrip').scrollIntoViewIfNeeded();
  await hold(page, 'desk_get_watchlists_pin', true);
  await page.locator('#wlStrip .wl-move:not([disabled])').first().click();
  await expect.poll(() => asked(page)).toBe(1);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await release(page);
  await expect(page.locator('.wl-band-err')).toHaveCount(1);
  expect(await page.evaluate(() => window.scrollY), 'the page stays where it was put').toBe(0);

  // a scheduled question run while the history still loads: Ask is busy until its answer, and free after it
  const ask = page.locator('#askBody form button[type="submit"]');
  await hold(page, 'desk_chat_history desk-ask');
  await page.evaluate(() => { renderAsk(); askRun('How is it going?', { scheduled: true }); });
  await expect.poll(() => asked(page)).toBe(2);
  await page.evaluate(() => { window.__net.waiting.shift()(); });   // the history lands first
  await expect(page.locator('#askBody form input[type="text"]')).toBeEnabled();
  await page.waitForTimeout(50);
  expect(await ask.evaluate((b) => [b.disabled, b.textContent]), 'the history does not free it').toEqual([true, 'Asking…']);
  await release(page);
  await expect(page.locator('#askBody .ask-a').last()).toHaveText('Fine.');
  await expect(ask, 'the answer does').toBeEnabled();
  await expect(ask).toHaveText('Ask');
  // the answer first: nothing can be typed above a history that is still on its way
  await hold(page, 'desk_chat_history desk-ask');
  await page.evaluate(() => { renderAsk(); askRun('How is it going?', { scheduled: true }); });
  await expect.poll(() => asked(page)).toBe(2);
  await page.evaluate(() => { window.__net.waiting.pop()(); });
  await expect(ask).toHaveText('Ask');
  await expect(ask, 'the history is still loading').toBeDisabled();
  await release(page);
  await expect(ask).toBeEnabled();
  // the panel drawn again while a question is out: its new button does not wait for the old one's answer
  await hold(page, 'desk-ask');
  await page.evaluate(() => { askRun('How is it going?'); renderAsk(); });
  await expect(ask, 'the new panel is ready').toBeEnabled();
  await page.locator('#askBody form input[type="text"]').fill('And now?');
  await ask.click();
  await expect(page.locator('#askBody .lock-error'), 'a press that cannot be taken yet says why').toContainText('still being answered');
  expect(await asked(page), 'and sends nothing').toBe(1);
  await release(page);

  // a background refresh that was out before the search fails: the search is still on its way
  await page.evaluate(() => { newsLive = true; });
  await hold(page, 'desk-news', true);
  await page.evaluate(() => { refreshNews(); searchNews(); });
  const line = page.locator('#newsList .news-searching');
  await expect.poll(() => asked(page)).toBe(2);
  await page.evaluate(() => { window.__net.waiting.shift()(); });
  await page.waitForTimeout(100);
  await expect(line, 'the older request says nothing').toHaveText('Loading all the headlines…');
  await release(page);
  await expect(line, 'the search itself does').toContainText('did not go through');
  // nor does one that brings rows: they are drawn, the search is still out, and its own failure is still told
  await page.evaluate(() => { window.__net.answers['desk-news'] = { ok: true, topic: '', query: '', generatedAt: new Date().toISOString(), asOf: '2026-12-30', items: [{ t: '09:00', ts: new Date().toISOString(), src: 'Wire', h: 'Earlier headline', url: 'https://x.test/h', chips: [] }] }; });
  await hold(page, 'desk-news');
  await page.evaluate(() => { refreshNews(); searchNews(); });
  await expect.poll(() => asked(page)).toBe(2);
  await page.evaluate(() => { window.__net.waiting.shift()(); });
  await expect(page.locator('#newsList .news-row').first()).toContainText('Earlier headline');
  await expect(line).toHaveText('Loading all the headlines…');
  await page.evaluate(() => { window.__net.fail = true; });
  await release(page);
  await expect(line).toContainText('did not go through');

  // the chart redrawn under a lookup puts its own symbol back in the box: Load is free for it
  await page.locator('#wbSymInput').fill('ZZQA');
  await hold(page, 'quote-proxy', true);
  await page.locator('#wbSymForm button[type="submit"]').click();
  await expect.poll(() => asked(page)).toBe(1);
  await page.evaluate(() => { document.activeElement.blur(); renderCharts(wbState.data, { cls: 'lamp--eod', text: 'EOD' }); });
  await expect(page.locator('#wbSymInput')).not.toHaveValue('ZZQA');
  await expect(page.locator('#wbSymForm button[type="submit"]')).toBeEnabled();
  await release(page);
  expect(errs, 'no page errors').toEqual([]);
});

// S104 — The pressed look: whatever is held down sinks in, whatever it is drawn as, and moves nothing beside it.
test('S104: every kind of control sinks in while it is held, on the light panels and the dark ones, and nothing beside it moves', async ({ page, renderWitness }) => {
  renderWitness();
  test.setTimeout(90_000);
  await gotoDemo(page, '#simList .sim-row, #simPanel', 20000);
  await expect(page.locator('#gaugesPanel .gg-tile').first()).toBeVisible({ timeout: 20000 });
  const kinds = await page.evaluate(() => {
    /* one of every kind that can be pressed: by class where it has one, else by the group it sits in */
    const seen = new Set(), out = [];
    for (const n of document.querySelectorAll('button, summary, a[href], [role="button"], .wl-tile, .gg-tile, .data-table th[aria-sort]')) {
      if (n.disabled || !n.getClientRects().length || n.closest('[inert]') || getComputedStyle(n).cursor === 'default') continue;
      const g = n.parentElement, key = n.tagName + '.' + ([...n.classList].filter((c) => !/^is-/.test(c)).join('.') || (g.id || g.className));
      if (seen.has(key)) continue;
      seen.add(key);
      n.dataset.kind = String(out.length);
      out.push(key);
    }
    return out;
  });
  expect(kinds.length, `the sweep found the page's controls (${kinds.join(' ')})`).toBeGreaterThan(30);
  /* a press let go elsewhere must not become the browser's own drag, and no poll may redraw what is being held */
  await page.evaluate(() => {
    document.addEventListener('dragstart', (e) => e.preventDefault(), true);
    for (let id = setTimeout(() => {}, 0); id > 0; id--) { clearTimeout(id); clearInterval(id); }
  });
  const bad = [], skipped = [];
  for (let i = 0; i < kinds.length; i++) {
    const n = page.locator(`[data-kind="${i}"]`);
    if (!(await n.count())) { skipped.push(kinds[i]); continue; }   // redrawn by a poll since the sweep
    await n.scrollIntoViewIfNeeded();
    const at = await n.evaluate((e) => {
      const r = e.getClientRects()[0];
      for (const [fx, fy] of [[.5, .5], [.2, .5], [.8, .5], [.5, .2], [.5, .8]]) {
        const x = r.left + r.width * fx, y = r.top + r.height * fy, h = document.elementFromPoint(x, y);
        if (h && e.contains(h) && !h.closest('button button')) return { x, y };
      }
      return null;
    });
    if (!at) { skipped.push(kinds[i]); continue; }                  // covered by something else at this width
    const look = () => n.evaluate((e) => ({ shadow: getComputedStyle(e).boxShadow, moves: ['transform', 'translate', 'scale', 'filter'].map((k) => getComputedStyle(e)[k]).join(), size: [e.offsetWidth, e.offsetHeight], next: e.nextElementSibling ? e.nextElementSibling.offsetLeft + ',' + e.nextElementSibling.offsetTop : '' }));
    await page.mouse.move(at.x, at.y);
    const rest = await look();
    await page.mouse.down();
    const held = await look();
    await page.mouse.move(1, 1);     // let go elsewhere: nothing is clicked
    await page.mouse.up();
    if (!/inset/.test(held.shadow) || held.shadow === rest.shadow) bad.push(`${kinds[i]}: no pressed look (${held.shadow})`);
    if (JSON.stringify([rest.size, rest.next]) !== JSON.stringify([held.size, held.next])) bad.push(`${kinds[i]}: it or its neighbour moved`);
    if (held.moves !== rest.moves) bad.push(`${kinds[i]}: pressed by more than a shadow (${held.moves}), which can lose the press`);
  }
  expect(bad, 'every kind sinks in, and only that').toEqual([]);
  expect(skipped.length, `few were out of reach (${skipped.join(' ')})`).toBeLessThan(8);

  // a dark panel's shadow is light: black on black would show nothing
  const press = (sel) => page.evaluate((s) => getComputedStyle(document.querySelector(s)).getPropertyValue('--color-press').trim(), sel);
  for (const s of ['.area-charts', '#layersPanel', '#gaugesPanel', '#simPanel']) expect(await press(s), `${s} presses in light`).toMatch(/255/);
  expect(await press('.area-watchlist')).toMatch(/0,\s*0,\s*0/);

  // a press on a button's very edge is a press
  const btn = page.locator('#heatToggle');
  await btn.scrollIntoViewIfNeeded();
  const was = await btn.textContent(), b = await btn.boundingBox();
  await page.mouse.move(b.x + 0.5, b.y + b.height / 2);
  await page.mouse.down();
  await page.mouse.up();
  await expect(btn, 'the outer edge still presses').not.toHaveText(was);
});
