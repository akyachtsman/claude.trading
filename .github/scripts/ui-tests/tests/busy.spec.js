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
      if (n.guard && name === 'desk_set_watchlists_pin') {   // as the real one: a save made from an older version is refused
        const version = 'v' + window.__rosterWrites.length;
        if (JSON.parse(init.body).expected_version !== version) return new Response(JSON.stringify({ ok: false, error: 'conflict', version }), { headers: { 'content-type': 'application/json' } });
      }
      if (n.lose === name) {   // the server does it, and its answer never gets here: dropped at once, or silence (`mute`)
        n.lose = '';
        if (n.acts && n.acts[name]) n.acts[name](JSON.parse(init.body)); else await under(url, init);
        if (n.mute) return new Promise(() => {});
        throw new TypeError('Failed to fetch');
      }
      if (n.body && n.hold === name) {   // the headers at once, the body when it is let go
        n.asked.push(name); n.body = false;
        return new Response(new ReadableStream({ start: (c) => { n.waiting.push(() => { c.enqueue(new TextEncoder().encode(JSON.stringify(n.answers[name]))); c.close(); }); } }));
      }
      if (n.hold && n.hold.split(' ').includes(name)) {
        n.asked.push(name);
        await new Promise((r) => n.waiting.push(r));
        if (n.fail) throw new TypeError('Failed to fetch');
      }
      const a = n.answers[name] || (name === 'desk_get_watchlists_pin' && !window.__rosterWrites && { ok: true, version: 'v0', lists: [] });   // the desk accepts this page's PIN: a refusal locks it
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
  await holdable(page, { desk_sim_list: { ok: true, trades: [ROW, { ...ROW, id: 8, sym: 'ZZQB' }] }, desk_sim_open_once: { ok: true, id: 9 }, desk_sim_close: { ok: true }, desk_sim_part_once: { ok: true, id: 10 }, desk_sim_remove: { ok: true } });
  await live(page);
  await page.evaluate(async () => { simSplitsKnown = () => true; await simRepaint(); await simLoad(); renderSim(); });
  const row = page.locator('#simList .sim-row').first(), detail = page.locator('#simDetailBackdrop');
  await expect(row).toBeVisible();

  await waits(page, { what: 'Open trade', sel: '#simTradeSubmit', names: 'desk_sim_open_once', label: 'Opening…', error: '#simTradeErr',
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
  await waits(page, { what: 'Sell 4 of 10', sel: '#simCloseBtn', names: 'desk_sim_part_once', label: 'Selling…', error: '#simDetailErr',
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
    desk_get_system_prompt: { ok: true, content: 'Be brief.' }, desk_save_system_prompt: { ok: true },
    desk_get_ask_schedule: { ok: true, rows: [] }, desk_save_ask_schedule: { ok: true },
    'desk-ask': { ok: true, answer: 'Fine.', sources: [] }, desk_login: { ok: false }, desk_change_pin: { ok: true },
  });
  await live(page);
  await page.evaluate(() => { renderMasthead(); renderAsk(); });
  await page.addStyleTag({ content: '* { overflow-anchor: none !important; }' });   // as on an iPad: the browser does not hold the view when something above changes

  await waits(page, { what: 'Ask', sel: '#askBody form button[type="submit"]', names: 'desk-ask', label: 'Asking…', error: '#askBody .lock-error',
    before: async (first) => { await page.locator('#askBody form input[type="text"]').fill(first ? 'How is it going?' : 'And now?'); },   // the same words again are looked up first: S107
    after: async () => { await expect(page.locator('#askBody .ask-a').last()).toHaveText('Fine.'); } });
  await waits(page, { what: 'Clear the conversation', sel: '#askBody .ask-clear', names: 'desk_chat_clear', label: 'Clearing…', error: '#askBody .lock-error',
    after: async () => { await expect(page.locator('#askBody .ask-a')).toHaveCount(0); } });
  await waits(page, { what: 'system prompt, Save & exit', sel: '#sysPromptSubmit', names: 'desk_save_system_prompt', label: 'Saving…', error: '#sysPromptErr',
    before: async (first) => { if (first) { await page.evaluate(() => { openSysPromptModal('stub-pin', null); }); await expect(page.locator('#sysPromptText')).toHaveValue('Be brief.'); } },
    after: async () => { await expect(page.locator('#sysPromptBackdrop')).toBeHidden(); } });
  await waits(page, { what: 'scheduled questions, Save', sel: '#askSchedSave', names: 'desk_save_ask_schedule', label: 'Saving…', error: '#askSchedErr',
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
  await hold(page, 'desk_save_system_prompt', true);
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
  await page.evaluate(() => { mapView.key = 'r2k'; heatBase = { hm: { sectors: [], asOf: '2026-12-30' }, lamp: { cls: 'lamp--stale', text: 'Stale' } }; heatR2k = null; heatR2kErr = 'Small-cap quotes unavailable right now'; applyMapView();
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
  await holdable(page, { desk_get_system_prompt: { ok: true, content: 'Be brief.' }, desk_save_system_prompt: { ok: true }, desk_chat_history: [], 'desk-ask': { ok: true, answer: 'Fine.', sources: [] } });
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
    await hold(page, 'desk_save_system_prompt', fail);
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

// S106 — No answer comes: every act that waits has a time limit. At it the control is given back with "No answer came"
// beside it (and what to check, where pressing again could do it twice), and an answer that comes after all is still shown.
test('S106: with no answer until the time limit every button comes back and says so, and a late answer still reaches the screen', async ({ page, renderWitness }) => {
  renderWitness();
  test.setTimeout(150_000);
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  page.on('dialog', (d) => d.accept());
  await page.addInitScript(() => { try { localStorage.setItem('sim_kind_v1', 'sim'); } catch {} });
  await gotoDemo(page, '#simList .sim-row', 20000);
  await installFakeRoster(page);
  const ROW = { id: 7, opened_at: new Date().toISOString(), sym: 'ZZQA', side: 'buy', qty: 10, mult: 1, entry: 50, note: '', snap: null, closed_at: null, exit: null, exit_snap: null };
  await holdable(page, {
    desk_sim_list: { ok: true, trades: [ROW] }, desk_sim_open_once: { ok: true, id: 9 }, desk_sim_close: { ok: true }, desk_sim_part_once: { ok: true, id: 10 }, desk_sim_remove: { ok: true },
    desk_chat_clear: { ok: true }, desk_get_system_prompt: { ok: true, content: 'Be brief.' }, desk_save_system_prompt: { ok: true },
    desk_get_ask_schedule: { ok: true, rows: [] }, desk_save_ask_schedule: { ok: true }, 'desk-ask': { ok: true, answer: 'Fine.', sources: [] },
    desk_login: { ok: true }, desk_change_pin: { ok: true },
  });

  // the limits as they ship: one for the whole app, and a longer one for a question to Ask, which the server lets run for 350 s
  const limits = await page.evaluate(() => ({ ...DESK_WAIT }));
  expect(limits).toEqual({ usual: 30_000, 'desk-ask': 400_000 });

  // only the calls a step holds are given a short limit; the rest keep theirs, so a slow runner cannot trip them
  const LIMIT = 700;
  const stall = async (names) => {
    await page.evaluate(([given, list, ms]) => {
      for (const k of Object.keys(DESK_WAIT)) delete DESK_WAIT[k];
      Object.assign(DESK_WAIT, given);
      for (const n of list) DESK_WAIT[/^desk_/.test(n) ? 'rpc:' + n : n] = ms;
    }, [limits, names.split(' '), LIMIT]);
    await hold(page, names);
  };
  await live(page);
  await page.evaluate(async () => {
    window.__roster = [{ title: 'Radar', symbols: ['NVDA', 'AMD', 'TSLA'] }, { title: 'Macro', symbols: ['TLT', 'GLD'] }, { title: 'Spare', symbols: ['XLE'] }];
    wlSort = { key: 'manual', dir: 1 };
    simSplitsKnown = () => true;
    renderMasthead(); renderAsk();
    await loadWatchlist(true); await simRepaint(); await simLoad(); renderSim();
  });
  const GET = 'desk_get_watchlists_pin', SET = 'desk_set_watchlists_pin';
  const titles = () => page.evaluate(() => window.__roster.map((l) => l.title));
  const panel = () => page.locator('#wlStrip .mkt-group').evaluateAll((n) => n.map((g) => g.getAttribute('aria-label')));

  /** Press, hold the request past its limit: busy until then, given back with `error` saying `says`; then the answer comes. */
  const late = async ({ what, sel, names, error, says, then, after, body }) => {
    const btn = page.locator(sel).first();
    await expect(btn, `${what}: ready to press`).toBeEnabled();
    await btn.scrollIntoViewIfNeeded();
    const was = await btn.textContent();
    await stall(names);
    if (body) await page.evaluate(() => { window.__net.body = true; });
    const t = Date.now();
    expect((await pressNow(btn)).busy, `${what}: busy from the press`).toBe('true');
    await expect(page.locator(error).filter({ hasText: 'No answer came' }), `${what}: no answer came, and it says so beside the button`).toBeInViewport({ ratio: 0.9 });
    expect(Date.now() - t, `${what}: not before its limit`).toBeGreaterThan(LIMIT * 0.8);
    await expect(page.locator(error)).toContainText(says);
    await expect(page.locator(error), `${what}: and it is announced`).toHaveAttribute(error === '#wbInfo' ? 'aria-live' : 'role', /polite|alert/);
    await expect(btn, `${what}: given back`).toBeEnabled();
    await expect(btn).not.toHaveAttribute('aria-busy', 'true');
    await expect(btn, `${what}: with its own label`).toHaveText(was);
    await release(page);
    if (!then) { if (after) await after(); return; }
    await expect(page.locator(error), `${what}: the late answer puts the line right`).toContainText(then);
    const red = await page.locator(error).evaluate((p) => { const c = getComputedStyle(p).color, was = p.className; p.classList.remove('is-done'); const r = getComputedStyle(p).color; p.className = was; return c === r; });
    expect(red, `${what}: drawn as an error only when it was refused`).toBe(/refused/.test(await page.locator(error).textContent()));
    if (after) await after();
  };

  // the roster: a read with no answer changed nothing, a save with no answer may have been done
  const band = '#wlStrip .mkt-group[aria-label="Radar"] .wl-band-err', down = '#wlStrip .mkt-group[aria-label="Radar"] .wl-move:not([disabled])';
  await late({ what: '↓ on a list, its read', sel: down, names: GET, error: band, says: 'nothing was changed' });
  await page.waitForTimeout(150);
  expect(await titles(), 'a read that comes late saves nothing').toEqual(['Radar', 'Macro', 'Spare']);
  await late({ what: '↓ on a list, its save', sel: down, names: SET, error: band, says: 'press again and the page checks first',
    after: async () => { await expect.poll(panel, { message: 'saved after all: the panel shows it' }).toEqual(['Macro', 'Radar', 'Spare']); await expect(page.locator('.wl-band-err')).toHaveCount(0); } });

  await page.locator('#wlNewListBtn').click();
  await page.locator('#wlNewInput').fill('Earnings');
  await late({ what: 'New watchlist', sel: '#wlNewSaveBtn', names: SET, error: '#wlNewErr', says: 'the page checks first', then: 'it was saved',
    after: async () => { await expect.poll(panel).toContain('Earnings'); } });
  await expect(page.locator('#wlNewCloseBtn'), 'and the window can be left').toBeEnabled();
  await page.locator('#wlNewCloseBtn').click();
  expect((await titles()).filter((t) => t === 'Earnings'), 'made once').toHaveLength(1);

  // the editor: its lists come late and are drawn after all; a save with no answer frees Save, and a second one is not refused
  await stall(GET);
  await page.locator('#wlEditBtn').click();
  await expect(page.locator('#wlEditErr')).toContainText('No answer came');
  await expect(page.locator('#wlSaveBtn'), 'nothing was read, so nothing can be saved').toBeDisabled();
  await release(page);
  await expect(page.locator('#wlEditLists .wl-edit-title').first(), 'the late lists are drawn').toBeVisible();
  await expect(page.locator('#wlEditErr')).toBeHidden();
  await late({ what: 'editor, Save & exit', sel: '#wlSaveBtn', names: SET, error: '#wlEditErr', says: 'press Save again and the page checks first', then: 'your lists were saved' });
  await page.locator('#wlSaveBtn').click();
  await expect(page.locator('#wlEditBackdrop'), 'saved again from the same window: not refused as somebody else’s change').toBeHidden();
  await page.locator('#wlStrip .mkt-group[aria-label="Spare"] .wl-del').click();
  await page.evaluate(() => { window.__net.answers.desk_set_watchlists_pin = { ok: false, error: 'conflict' }; });
  await late({ what: 'Delete a list', sel: '#wlDelConfirmBtn', names: SET, error: '#wlDelErr', says: 'the page checks first', then: 'it was refused, and nothing was changed',
    after: async () => { expect(await titles()).toContain('Spare'); } });
  await page.locator('#wlDelCancelBtn').click();
  await late({ what: '↓ on a list, refused late', sel: down, names: SET, error: band, says: 'the page checks first', then: 'it was refused' });
  await page.evaluate(() => { delete window.__net.answers.desk_set_watchlists_pin; });

  // the simulated trades: pressing again could do each of these twice
  await page.locator('#simAddBtn').click();
  await page.locator('#simSym').fill('ZZQC'); await page.locator('#simQty').fill('5'); await page.locator('#simEntry').fill('12');
  await late({ what: 'Open trade', sel: '#simTradeSubmit', names: 'desk_sim_open_once', error: '#simTradeErr', says: 'does no harm', then: 'it went through' });
  await page.locator('#simTradeCancel').click();
  const row = page.locator('#simList .sim-row').first(), detail = page.locator('#simDetailBackdrop');
  await row.click();
  await page.locator('#simExitPx').fill('55'); await page.locator('#simExitQty').fill('4');
  await late({ what: 'Sell 4 of 10', sel: '#simCloseBtn', names: 'desk_sim_part_once', error: '#simDetailErr', says: 'does no harm', then: 'it went through' });
  await page.locator('#simExitQty').fill('10');
  await stall('desk_sim_close');
  await page.locator('#simCloseBtn').click();
  await expect(page.locator('#simDetailErr')).toContainText('No answer came');
  await expect.poll(() => page.evaluate(() => simLoading === null), { message: 'the list has been read again at once' }).toBe(true);
  await expect(row, 'and it is still open').toBeAttached();
  await page.evaluate((r) => { window.__net.answers.desk_sim_list = { ok: true, trades: [{ ...r, closed_at: new Date().toISOString(), exit: 55 }] }; }, ROW);
  await release(page);
  await expect(page.locator('#simDetailErr')).toContainText('it went through');
  await expect(page.locator('#simList .sim-row'), 'closed after all: it leaves the open trades').toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(detail).toBeHidden();
  // the headers came and the answer's body never did: the limit covers both
  await page.evaluate(async (r) => { window.__net.answers.desk_sim_list = { ok: true, trades: [r] }; await simLoad(); renderSim(); }, ROW);
  await row.click();
  await page.locator('#simRemoveBtn').click();
  await expect(page.locator('#simRemoveBtn')).toHaveText('Remove for good?');
  await late({ what: 'Remove for good?', sel: '#simRemoveBtn', names: 'desk_sim_remove', error: '#simDetailErr', says: 'the page checks first', then: 'it went through', body: true });
  await page.keyboard.press('Escape');
  await expect(detail).toBeHidden();

  // Ask: the late answer goes under its own question, and the next one is not kept waiting
  const input = page.locator('#askBody form input[type="text"]'), ask = '#askBody form button[type="submit"]', askErr = '#askBody .lock-error';
  await input.fill('First?');
  await stall('desk-ask');
  await page.locator(ask).click();
  await expect(page.locator(askErr)).toContainText('No answer came. The desk may still finish this one');
  await expect(page.locator(ask)).toBeEnabled();
  await expect(page.locator('#askBody .ask-stop')).toBeHidden();
  await page.evaluate(() => { window.__net.first = window.__net.waiting.splice(0); window.__net.hold = ''; });
  await input.fill('Second?');
  await page.locator(ask).click();
  await expect(page.locator('#askBody .ask-a')).toHaveCount(1);
  await page.evaluate(() => window.__net.first.forEach((r) => r()));
  await expect.poll(() => page.locator('#askBody .ask-q, #askBody .ask-a').allTextContents()).toEqual(['First?', 'Fine.', 'Second?', 'Fine.']);
  const letGo = (which) => page.evaluate((k) => window.__net[k].forEach((r) => r()), which);
  const keep = (as) => page.evaluate((k) => { window.__net[k] = window.__net.waiting.splice(0); }, as);
  await stall('desk-ask');
  const verify = page.locator('#askBody button[aria-pressed]', { hasText: 'Verify' });
  await verify.click();
  await input.fill('Third?'); await page.locator(ask).click();
  await expect(page.locator(askErr)).toContainText('No answer came');
  await keep('third');
  await input.fill('Fourth?'); await page.locator(ask).click();
  await expect(page.locator(askErr)).toBeHidden();
  await expect(page.locator(askErr)).toContainText('No answer came');
  await expect(page.locator(ask), 'the fourth has run out too').toBeEnabled();
  await expect(verify).toHaveAttribute('aria-pressed', 'true');
  await letGo('third');
  await expect(page.locator('#askBody .ask-a')).toHaveCount(3);
  await expect(verify, 'armed for one answer, and it came late').toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator(askErr), 'the fourth is still owed, and the line still says so').toContainText('No answer came');
  await release(page);
  await expect(page.locator('#askBody .ask-a')).toHaveCount(4);
  await late({ what: 'Clear the conversation', sel: '#askBody .ask-clear', names: 'desk_chat_clear', error: askErr, says: 'does no harm', then: 'is cleared',
    after: async () => { await expect(page.locator('#askBody .ask-a')).toHaveCount(0); } });

  // the system prompt and the schedule: a late text or roster is drawn, a save with no answer gives Save back
  await stall('desk_get_system_prompt');
  await page.evaluate(() => { openSysPromptModal('stub-pin', null); });
  await expect(page.locator('#sysPromptErr')).toContainText('No answer came');
  await expect(page.locator('#sysPromptSubmit')).toBeDisabled();
  await release(page);
  await expect(page.locator('#sysPromptText')).toHaveValue('Be brief.');
  await expect(page.locator('#sysPromptErr')).toBeHidden();
  await late({ what: 'system prompt, Save & exit', sel: '#sysPromptSubmit', names: 'desk_save_system_prompt', error: '#sysPromptErr', says: 'does no harm', then: 'it was saved' });
  await page.keyboard.press('Escape');
  await stall('desk_get_ask_schedule');
  await page.evaluate(() => { openAskSched('stub-pin', null); });
  await expect(page.locator('#askSchedErr')).toContainText('No answer came');
  await release(page);
  await expect(page.locator('#askSchedSave'), 'the late roster is drawn, and can be saved').toBeEnabled();
  await late({ what: 'scheduled questions, Save', sel: '#askSchedSave', names: 'desk_save_ask_schedule', error: '#askSchedErr', says: 'does no harm' });
  await expect(page.locator('#askSchedNote'), 'saved after all: read again').toHaveText('Saved');
  await page.keyboard.press('Escape');

  // a chart lookup, a news search and the heatmap
  await page.locator('#wbSymInput').fill('ZZQA');
  await page.evaluate(() => { window.__net.answers['quote-proxy'] = { forBody: '"daily"', ok: true, series: wbState.data.symbols[wbState.sym] }; });
  await late({ what: 'Load', sel: '#wbSymForm button[type="submit"]', names: 'quote-proxy', error: '#wbInfo', says: 'try again',
    after: async () => { await expect.poll(() => page.evaluate(() => wbState.sym), { message: 'charted after all' }).toBe('ZZQA'); } });
  const list = page.locator('#newsList'), line = list.locator('.news-searching');
  await page.evaluate(() => {
    newsLive = true;
    window.__net.answers['desk-news'] = { ok: true, topic: 'chips', generatedAt: new Date().toISOString(), asOf: '2026-12-30', items: [{ t: '09:00', ts: new Date().toISOString(), src: 'Wire', h: 'Chips headline', url: 'https://x.test/h', chips: [] }] };
  });
  await stall('desk-news');
  await page.locator('#newsTopic').fill('chips');
  await page.locator('#newsTopic').press('Enter');
  await expect(line).toContainText('No answer came to the search');
  await expect(list).not.toHaveAttribute('aria-busy', 'true');
  await release(page);
  await expect(list.locator('.news-row').first(), 'the late headlines are drawn').toContainText('Chips headline');
  await expect(line).toHaveCount(0);
  await page.evaluate(() => { heatBase = null; hmOpen = false; renderHeatToggle(); });
  await stall('desk-heatmap');
  await page.locator('#heatToggle').click();
  await expect(page.locator('#heatSource')).toContainText('No answer came from the heatmap feed');
  await page.evaluate(() => { window.__net.answers['desk-heatmap'] = { ok: true, sectors: [], asOf: '2026-12-30', generatedAt: new Date().toISOString() }; });
  await release(page);
  await expect(page.locator('#heatSource'), 'the late map is drawn').toContainText('Sized by market cap');

  // Refresh now: given back when the last of its calls has had its time, and the line goes when the answers come
  const refresh = page.locator('#refreshNowBtn'), owed = page.locator('#refreshNowErr');
  await page.evaluate(() => { hmOpen = false; renderHeatToggle(); window.__net.answers['desk-market'] = { ok: true, tiles: [], generatedAt: new Date().toISOString(), asOf: '2026-12-30' }; });
  await page.evaluate(() => refreshEcon(true));   // the demo's economy goes now, not under the press: Safari does not hold the page when a panel above shrinks
  await stall('desk-market');
  await refresh.click();
  await expect(refresh).toHaveText('Refreshing…');
  await expect(owed).toContainText('No answer came for some panels', { timeout: 15000 });
  await expect(owed).toBeInViewport({ ratio: 0.9 });
  await expect(refresh).toBeEnabled();
  await page.evaluate(() => window.__net.waiting.splice(0).forEach((r) => r()));   // still held: a second request would find no answer either
  await expect(owed, 'answered after all').toHaveCount(0);
  await expect.poll(() => page.evaluate(() => DESK.liveStamp && DESK.liveStamp.generatedAt === window.__net.answers['desk-market'].generatedAt), { message: 'that very answer is drawn' }).toBe(true);
  expect(await asked(page), 'and the slow server is not asked again').toBe(1);
  await page.evaluate(() => { window.__net.answers['desk-market'] = { ok: false }; });
  await stall('desk-market');
  await refresh.click();
  await expect(owed).toBeVisible({ timeout: 15000 });
  await release(page);
  await expect(owed, 'an answer that is a refusal is an answer too: the panel says Stale').toHaveCount(0);

  // a PIN check that ran out during a refresh is not the refresh's: its line goes with the panels' own answers
  await stall('desk-market desk_login');
  await refresh.click();
  await page.evaluate(() => { deskLogin('an invented try').catch(() => {}); });
  await expect(owed).toBeVisible({ timeout: 15000 });
  await page.evaluate(() => { const n = window.__net; n.hold = ''; n.waiting.forEach((r, k) => n.asked[k] === 'desk-market' && r()); });
  await expect(owed, 'the PIN check is still owed').toHaveCount(0);
  await release(page);

  // the passphrase: changed after all, so this tab holds the new one; no reload and no second press needed
  const changed = 'an invented passphrase';
  await page.locator('#pinChangeBtn').click();
  for (const [f, v] of [['Old', 'stub-pin'], ['New', changed], ['New2', changed]]) await page.locator('#pinChange' + f).fill(v);
  await page.evaluate(() => { window.__net.answers.desk_login = { ok: false }; });
  await late({ what: 'Change the passphrase', sel: '#pinChangeSaveBtn', names: 'desk_change_pin', error: '#pinChangeErr', says: 'not in force yet', then: 'the passphrase is changed',
    after: async () => { expect(await page.evaluate(() => sessionStorage.getItem('desk_pin')), 'the tab holds the new one').toBe(changed); } });
  await page.keyboard.press('Escape');

  // both locks: with nothing pressed since, a late yes unlocks
  await page.evaluate(() => { window.__net.answers.desk_login = { ok: true }; DESK.authed = false; renderLockedPanels(); });
  // pressed again meanwhile: the first press's late yes does not unlock over the second
  const pinBox = page.locator('.panel-lock input'), unlock = page.locator('.panel-lock form button'), lockErr = page.locator('.panel-lock .lock-error');
  await stall('desk_login');
  await pinBox.fill('an earlier try'); await unlock.click();
  await expect(lockErr).toContainText('No answer came');
  await keep('early');
  await pinBox.fill('stub-pin'); await unlock.click();
  await expect(unlock).toBeDisabled();
  await expect(lockErr).toContainText('No answer came');
  await letGo('early');
  await page.waitForTimeout(150);
  expect(await page.evaluate(() => [DESK.authed, sessionStorage.getItem('desk_pin')]), 'still locked').toEqual([false, changed]);
  await page.evaluate(() => { window.__net.waiting.length = 0; window.__net.hold = ''; });
  await late({ what: 'Unlock the accounts', sel: '.panel-lock form button', names: 'desk_login', error: '.panel-lock .lock-error', says: 'try again',
    after: async () => { await expect(page.locator('#accountGrid button', { hasText: 'Retry' })).toBeVisible(); expect(await page.evaluate(() => DESK.authed)).toBe(true); } });
  await stall('desk_get_dashboard');
  await page.locator('#accountGrid button', { hasText: 'Retry' }).click();
  await expect(page.locator('#accountGrid .lock-explain')).toContainText('no answer came with your accounts');
  await expect(page.locator('#accountGrid button', { hasText: 'Retry' })).toBeEnabled();
  await page.locator('#askBody form input[type="text"]').fill('Half a question');
  await page.evaluate(() => { window.__net.answers.desk_get_dashboard = { ok: true, equity: [], accounts: [{ account_key: 'zz', label: 'Invented account', nav: 1000, day_pnl: 0, total_unrl: 0, cash: 1000, positions: [], as_of: '2026-12-30' }] }; });
  await page.evaluate(() => window.__net.waiting.splice(0).forEach((r) => r()));   // still held: it is this answer that is drawn, not a second one
  await expect(page.locator('#accountGrid'), 'the late accounts are drawn').toContainText('Invented account');
  await expect(page.locator('#askBody form input[type="text"]'), 'and what was being typed in Ask stays').toHaveValue('Half a question');
  await page.evaluate(() => { DESK.authed = false; deskShowLockScreen(); wireDeskLock(); addEventListener('pagehide', () => sessionStorage.setItem('bye', '1')); });
  await page.locator('#deskUnlockInput').fill('stub-pin');
  await late({ what: 'Unlock the desk', sel: '#deskUnlockSubmit', names: 'desk_login', error: '#deskLockMsg', says: 'try again' });
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem('bye')).catch(() => null), { message: 'unlocked after all: the page starts', timeout: 15000 }).toBe('1');
  expect(errs, 'no page errors').toEqual([]);
});

// S107 — Pressed again after the act went through and its answer was lost, a button says that it is done: it never does it
// twice, and never says that it exists already or that somebody else changed it. The server does the act; its answer is
// dropped, or never comes until the time limit.
test('S107: an act that went through with its answer lost is said to be done when it is pressed again, and is never done twice', async ({ page, renderWitness }) => {
  renderWitness();
  test.setTimeout(150_000);
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  page.on('dialog', (d) => d.accept());
  await page.addInitScript(() => { try { localStorage.setItem('sim_kind_v1', 'sim'); } catch {} });
  await gotoDemo(page, '#simList .sim-row', 20000);
  await installFakeRoster(page);
  const ROW = { id: 7, opened_at: new Date().toISOString(), sym: 'ZZQA', side: 'buy', qty: 10, mult: 1, entry: 50, note: '', snap: null, closed_at: null, exit: null, exit_snap: null };
  await holdable(page, { desk_sim_list: { ok: true, trades: [ROW, { ...ROW, id: 8, sym: 'ZZQB' }] }, desk_chat_history: [], 'desk-ask': { ok: true, answer: 'Asked twice.', sources: [] } });
  await live(page);
  await page.evaluate(() => { window.__net.guard = true; });
  const lists = (n) => page.evaluate(async (l) => { window.__roster = l; await loadWatchlist(true); }, n);
  await page.evaluate(async () => { wlSort = { key: 'manual', dir: 1 }; simSplitsKnown = () => true; renderMasthead(); renderAsk(); await simRepaint(); await simLoad(); renderSim(); });
  await lists([{ title: 'Radar', symbols: ['NVDA', 'AMD', 'TSLA'] }, { title: 'Macro', symbols: ['TLT', 'GLD'] }, { title: 'Spare', symbols: ['XLE'] }]);
  const roster = () => page.evaluate(() => window.__roster.map((l) => l.title + ':' + l.symbols.join()).join(' '));
  const WRONG = /already have|already in|already gone|changed elsewhere|has been closed since|was not|moved or was renamed|List changed|That list changed/i;
  const SET = 'desk_set_watchlists_pin';

  /** The next `name` is done by the server and its answer lost: `mute` = it never comes, and the act runs to its limit. */
  const lose = (name, mute) => page.evaluate(([n, m]) => {
    if (m) DESK_WAIT[/^desk_/.test(n) ? 'rpc:' + n : n] = 600;
    Object.assign(window.__net, { lose: n, mute: m, hold: '' });
  }, [name, mute]);
  const again = async ({ what, sel, name, err, say, mute = true, state = roster, press }) => {
    const btn = page.locator(sel).first(), before = await state();
    await lose(name, mute);
    if (press) await press(); else await btn.click();
    await expect(page.locator(err), `${what}: the answer is lost`).toContainText(mute ? 'No answer came' : 'Could not reach');
    const went = await state();
    expect(went, `${what}: the server did it`).not.toBe(before);
    if (press) await press(); else await btn.click();
    const line = page.locator(say || err).filter({ hasText: 'Done:' });
    await expect(line, `${what}: pressed again, it is done`).toBeVisible();
    await expect(line).toBeInViewport({ ratio: 0.9 });
    expect(await line.textContent(), `${what}: and nothing else is said`).not.toMatch(WRONG);
    await expect(line, `${what}: and not as an error`).toHaveClass(/is-done|^wl-note$/);
    expect(await state(), `${what}: not done twice`).toBe(went);
  };
  const band = (t) => `#wlStrip .mkt-group[aria-label="${t}"] .wl-band-err`;

  for (const mute of [true, false]) {
    const n = mute ? 'A' : 'B';
    await page.locator('#wlNewListBtn').click();
    await page.locator('#wlNewInput').fill('Earnings ' + n);
    await again({ what: 'New watchlist', sel: '#wlNewSaveBtn', name: SET, err: '#wlNewErr', say: band('Earnings ' + n), mute });
    await expect(page.locator('#wlNewBackdrop')).toBeHidden();
    if (!mute) await page.evaluate(async () => { window.__roster.find((l) => l.title === 'Radar').title = 'radar'; await loadWatchlist(true); });   // found by name, however it is written
    await page.locator('#wlTrayAdd').click();
    await page.locator('#wlQuickInput').fill(mute ? 'MSFT' : 'ORCL, NVDA');
    await again({ what: 'Add to Radar', sel: '#wlQuickSaveBtn', name: SET, err: '#wlQuickErr', say: band(mute ? 'Radar' : 'radar'), mute });
    await page.locator('#wlStrip .mkt-group[aria-label="Macro"] .wl-tile').first().focus();
    await page.keyboard.press('Delete');
    await again({ what: 'Remove a symbol', sel: '#wlRmConfirmBtn', name: SET, err: '#wlRmErr', say: band('Macro'), mute });
    await page.locator(`#wlStrip .mkt-group[aria-label="Earnings ${n}"] .wl-del`).click();
    await again({ what: 'Delete a list', sel: '#wlDelConfirmBtn', name: SET, err: '#wlDelErr', say: '.wl-note', mute });
  }

  await lists([{ title: 'Radar', symbols: ['NVDA', 'AMD', 'TSLA'] }, { title: 'Macro', symbols: ['TLT', 'GLD'] }, { title: 'Spare', symbols: ['XLE'] }]);
  // two lists of one name: pressed again, the second one stays
  await lists([{ title: 'Spare', symbols: ['XLE'] }, { title: 'Macro', symbols: ['TLT'] }, { title: 'Spare', symbols: ['XLF'] }]);
  await page.evaluate(() => openWlQuickAdd(0, 'Spare', null));
  await page.locator('#wlQuickInput').fill('XLF');   // the other Spare has it already
  await hold(page, SET, true);
  await page.locator('#wlQuickSaveBtn').click();
  await expect.poll(() => page.evaluate(() => window.__net.waiting.length)).toBe(1);
  await release(page);
  await expect(page.locator('#wlQuickErr')).not.toHaveText('');
  await page.locator('#wlQuickSaveBtn').click();
  await expect.poll(roster, { message: 'it never got there, so it is done now' }).toBe('Spare:XLE,XLF Macro:TLT Spare:XLF');
  await expect(page.locator('#wlQuickBackdrop')).toBeHidden();
  await page.locator('#wlStrip .mkt-group[aria-label="Spare"] .wl-del').first().click();
  await again({ what: 'Delete one of two lists of one name', sel: '#wlDelConfirmBtn', name: SET, err: '#wlDelErr', say: band('Spare') });
  expect(await roster()).toBe('Macro:TLT Spare:XLF');
  await page.locator('#wlStrip .mkt-group[aria-label="Spare"] .wl-del').click();
  await page.locator('#wlDelConfirmBtn').click();
  await expect.poll(roster, { message: 'the second one, chosen in a window of its own, is a new act' }).toBe('Macro:TLT');
  await lists([{ title: 'Radar', symbols: ['NVDA', 'AMD', 'TSLA'] }, { title: 'Macro', symbols: ['TLT', 'GLD'] }, { title: 'Spare', symbols: ['XLE'] }]);
  // a move is read back at once: once the list shows it, the line says so, and pressing again is a new move
  const down = page.locator('#wlStrip .mkt-group[aria-label="Radar"] .wl-move:not([disabled])').first();
  const names = async () => (await roster()).replace(/:\S*/g, '');
  await lose(SET, true);
  await down.click();
  await expect(page.locator(band('Radar'))).toContainText('It went through after all: the list shows it.');
  expect(await names()).toBe('Macro Radar Spare');
  await page.locator('#wlStrip .mkt-group[aria-label="Radar"] .wl-move:not([disabled])').last().click();
  await expect.poll(names, { message: 'shown, then pressed: a second move' }).toBe('Macro Spare Radar');
  // the list could not be read back, so the panel still shows the old order: pressed again, it is done, not moved twice
  const blind = (on) => page.evaluate((b) => { window.__net.answers['desk-watchlist'] = b ? { ok: false } : undefined; }, on);
  await lists([{ title: 'Radar', symbols: ['NVDA', 'AMD', 'TSLA'] }, { title: 'Macro', symbols: ['TLT', 'GLD'] }, { title: 'Spare', symbols: ['XLE'] }]);
  await blind(true);
  await again({ what: '↓ on a list', sel: '#wlStrip .mkt-group[aria-label="Radar"] .wl-move:not([disabled])', name: SET, err: band('Radar') });
  expect(await names()).toBe('Macro Radar Spare');
  const tile = page.locator('#wlStrip .mkt-group[aria-label="Radar"] .wl-tile').first();
  await again({ what: 'a moved tile', sel: '#wlStrip .mkt-group[aria-label="Radar"] .wl-tile', name: SET, err: band('Radar'), press: async () => { await tile.focus(); await page.keyboard.press('Alt+ArrowRight'); } });
  await blind(false);
  if ((page.viewportSize() || { width: 0 }).width >= 1200) {
    await lists([{ title: 'Radar', symbols: Array.from({ length: 60 }, (_, k) => 'T' + String(k).padStart(3, '0')) }, { title: 'Macro', symbols: ['TLT', 'GLD'] }]);
    await blind(true);
    await again({ what: 'Split off', sel: '#wlStrip .wl-split:not([hidden])', name: SET, err: band('Radar') });
    await blind(false);
  }

  // the charts' side list
  await lists([{ title: 'Radar', symbols: ['NVDA', 'AMD', 'TSLA'] }, { title: 'Macro', symbols: ['TLT', 'GLD'] }, { title: 'Spare', symbols: ['XLE'] }]);
  for (const act of ['wbRosterAdd', 'wbRosterRemove']) {
    const go = () => page.evaluate(async ([a]) => { writeWbSticky({ roster: 'Radar' }); wbRosterMsg = ''; window.eval(a)('MSFT'); while (!wbRosterMsg) await new Promise((k) => setTimeout(k, 20)); return wbRosterMsg; }, [act]);
    await lose(SET, true);
    expect(await go(), `${act}: the answer is lost`).toContain('No answer came');
    const went = await roster();
    expect(await go(), `${act}: pressed again`).toContain('Done:');
    expect(await roster()).toBe(went);
  }

  // the editor: the same draft again is done; one edited since is saved on top; somebody else's change is still refused
  const edit = page.locator('#wlEditBackdrop'), title = page.locator('#wlEditLists .wl-edit-title').last(), save = page.locator('#wlSaveBtn');
  await page.locator('#wlEditBtn').click();
  await title.fill('Oils');
  await again({ what: 'editor, Save & exit', sel: '#wlSaveBtn', name: SET, err: '#wlEditErr', say: '.wl-note' });
  await expect(edit).toBeHidden();
  await page.locator('#wlEditBtn').click();
  await title.fill('Oil');
  await lose(SET, true);
  await save.click();
  await expect(page.locator('#wlEditErr')).toContainText('No answer came');
  await title.fill('Gas');
  await page.evaluate((n) => { DESK_WAIT['rpc:' + n] = 30_000; }, SET);
  await hold(page, SET, true);   // the next one does not even reach the desk
  await save.click();
  await expect.poll(() => page.evaluate(() => window.__net.waiting.length)).toBe(1);
  await release(page);
  await expect(page.locator('#wlEditErr')).toContainText('Could not reach the desk to save');
  await title.fill('Energy');
  await save.click();
  await expect(edit, 'edited since: saved on top of his own first save').toBeHidden();
  expect(await names()).toBe('Radar Macro Energy');
  await page.locator('#wlEditBtn').click();
  await title.fill('Mine');
  await page.evaluate(() => { window.__roster.push({ title: 'Theirs', symbols: [] }); window.__rosterWrites.push([]); });
  await save.click();
  await expect(page.locator('#wlEditErr'), 'another device’s change is still said to be one').toContainText('changed elsewhere');
  expect(await names()).toBe('Radar Macro Energy Theirs');
  await page.locator('#wlEditCloseBtn').click();

  // the simulated trades: the server refuses the second one, and the page must not show that refusal
  await page.evaluate((r) => {
    window.__sent = [];
    const list = window.__net.answers.desk_sim_list;
    window.__net.acts = {
      desk_sim_close: (b) => { window.__sent.push('close'); Object.assign(list.trades.find((x) => x.id === b.p_id), { closed_at: new Date().toISOString(), exit: b.p_exit }); },
      desk_sim_remove: (b) => { window.__sent.push('remove'); list.trades = list.trades.filter((x) => x.id !== b.p_id); },
      desk_change_pin: () => { window.__sent.push('pin'); window.__net.answers.desk_login = { forBody: 'an invented passphrase', ok: true }; },
      desk_set_ask_model: (b) => { window.__sent.push('model'); window.__net.answers.desk_get_ask_model = { ok: true, model: b.new_model }; },
      'desk-ask': (b) => { window.__sent.push('ask'); window.__net.answers.desk_chat_history = [{ question: b.question.replace(' /verify', ''), answer: 'The first answer.', created_at: new Date().toISOString() }]; },
    };
  }, ROW);
  const sent = () => page.evaluate(() => window.__sent.join());
  const row = (sym) => page.locator('#simList .sim-row', { hasText: sym }).first(), detail = page.locator('#simDetailBackdrop');
  await row('ZZQA').click();
  await page.locator('#simExitPx').fill('55');
  await again({ what: 'Close trade', sel: '#simCloseBtn', name: 'desk_sim_close', err: '#simDetailErr', state: sent });
  await expect(page.locator('#simCloseBtn'), 'the window shows the trade closed').toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(detail).toBeHidden();
  await expect(row('ZZQA')).toHaveCount(0);
  await row('ZZQB').click();
  await page.locator('#simRemoveBtn').click();
  await expect(page.locator('#simRemoveBtn')).toHaveText('Remove for good?');
  await page.evaluate(() => { simUnsure.add('remove 8'); });   // lost before: the list cannot be read, so nothing is sent
  await hold(page, 'desk_sim_list', true);
  const sent0 = await sent();
  await page.locator('#simRemoveBtn').click();
  await expect.poll(() => page.evaluate(() => window.__net.waiting.length)).toBe(1);
  await release(page);
  await expect(page.locator('#simDetailErr')).toContainText('Could not check whether it went through the first time');
  expect(await sent()).toBe(sent0);
  await hold(page, '');
  await page.evaluate(() => { simUnsure.clear(); });
  await again({ what: 'Remove for good?', sel: '#simRemoveBtn', name: 'desk_sim_remove', err: '#simDetailErr', state: sent });
  await page.keyboard.press('Escape');
  await expect(row('ZZQB')).toHaveCount(0);

  // the same question again: its answer is taken from the saved conversation, and it is not asked twice
  const input = page.locator('#askBody form input[type="text"]'), askErr = '#askBody .lock-error';
  await input.fill('How is it going? /verify');   // stored without that mark
  await again({ what: 'Ask', sel: '#askBody form button[type="submit"]', name: 'desk-ask', err: askErr, state: sent });
  expect(await page.locator('#askBody .ask-q, #askBody .ask-a').allTextContents()).toEqual(['How is it going? /verify', 'The first answer.']);
  await input.fill('How is it going?');
  await page.locator('#askBody form button[type="submit"]').click();
  await expect(page.locator('#askBody .ask-a').last(), 'asked once more after that, it is a new question').toHaveText('Asked twice.');
  // lost with nothing saved yet: it may still be running, so the first press only looks. An answer already drawn is never taken for the lost one
  await page.evaluate(() => { ASK_RUN.quick = 0; window.__net.acts['desk-ask'] = () => { window.__sent.push('ask'); }; });
  await input.fill('How is it going?');
  await lose('desk-ask');
  const askBtn = page.locator('#askBody form button[type="submit"]'), asks = async () => (await sent()).split(',').filter((x) => x === 'ask').length;
  const n0 = await asks(), a0 = await page.locator('#askBody .ask-a').count();
  await askBtn.click();
  await expect(page.locator(askErr)).toContainText('Could not reach');
  expect(await asks()).toBe(n0 + 1);
  await hold(page, 'desk_chat_history', true);
  await askBtn.click();
  await page.locator('#askBody button', { hasText: 'Stop' }).click();
  await expect(page.locator(askErr), 'stopped at once, while it only looked').toHaveText('Stopped before it was asked again.');
  await expect(askBtn).toBeEnabled();
  await release(page);
  await hold(page, 'desk_chat_history', true);
  await askBtn.click();
  await release(page);
  await expect(page.locator(askErr), 'it could not look, so it asks nothing').toContainText('Could not check whether the desk has already answered this');
  await hold(page, '');
  expect(await asks()).toBe(n0 + 1);
  await askBtn.click();
  await expect(page.locator(askErr)).toContainText('the desk may still be working on it');
  expect([await asks(), await page.locator('#askBody .ask-a').count()], 'looked, and did not ask again').toEqual([n0 + 1, a0]);
  await askBtn.click();
  await expect(page.locator('#askBody .ask-a'), 'told so once, he asks it a second time').toHaveCount(a0 + 1);
  // one that failed at once never got there: pressed again, it is simply asked
  await page.evaluate(() => { ASK_RUN.quick = 1e9; });
  await input.fill('How is it going?');
  await lose('desk-ask');
  await askBtn.click();
  await expect(page.locator(askErr)).toContainText('Could not reach');
  await askBtn.click();
  await expect(page.locator('#askBody .ask-a')).toHaveCount(a0 + 2);
  // the lost answer has the very words of one already drawn: still found, and not asked again
  await page.evaluate(() => { window.__net.acts['desk-ask'] = (b) => { window.__sent.push('ask'); window.__net.answers.desk_chat_history.push({ question: b.question, answer: 'The first answer.', created_at: new Date().toISOString() }); }; });
  await input.fill('How is it going?');
  const verify = page.locator('#askBody button[aria-pressed]', { hasText: 'Verify' });
  await verify.click();
  await again({ what: 'Ask, the same answer twice', sel: '#askBody form button[type="submit"]', name: 'desk-ask', err: askErr, state: sent, mute: false });
  await expect(verify, 'armed for one answer, and that one is here').toHaveAttribute('aria-pressed', 'false');

  // the Ask model: read back after the lost answer, it is said to be saved
  await page.evaluate(() => { window.__net.answers.desk_get_ask_model = { ok: true, model: ASK_MODELS[0].id }; });
  await page.evaluate(async () => { await askTierRead('stub-pin'); });
  await lose('desk_set_ask_model', true);
  await page.evaluate(async () => { await askTierWrite('stub-pin', ASK_MODELS[1].id); });
  expect(await page.evaluate(() => [askTier.stored === ASK_MODELS[1].id, askTier.note])).toEqual([true, 'Saved — applies from your next question.']);

  // the passphrase: changed the first time, only after the page's own check had said "not yet"; the old PIN is refused now
  const next = 'an invented passphrase';
  await page.evaluate(() => { window.__net.answers.desk_login = { ok: false }; window.__net.answers.desk_change_pin = { ok: false }; window.__net.acts.desk_change_pin = () => { window.__sent.push('pin'); }; });
  await page.locator('#pinChangeBtn').click();
  for (const [f, v] of [['Old', 'stub-pin'], ['New', next], ['New2', next]]) await page.locator('#pinChange' + f).fill(v);
  await lose('desk_change_pin', true);
  await page.locator('#pinChangeSaveBtn').click();
  await expect(page.locator('#pinChangeErr')).toContainText('not in force yet');
  await page.evaluate(() => { window.__net.answers.desk_login = { ok: true }; });
  await page.locator('#pinChangeSaveBtn').click();
  await expect(page.locator('#pinChangeOk')).toContainText('Passphrase changed');
  expect(await page.evaluate(() => sessionStorage.getItem('desk_pin'))).toBe(next);
  expect(errs, 'no page errors').toEqual([]);
});

// S113 — Answers that cross: a second act between a lost one and its repeat, a late answer that is older than what is shown,
// or one that lands while the page is looking. The server here refuses an old version of the lists, as the real one does.
test('S113: a lost act is still known after another act, and an answer that comes late never undoes or repeats anything', async ({ page, renderWitness }) => {
  renderWitness();
  test.setTimeout(120_000);
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  page.on('dialog', (d) => d.accept());
  await page.addInitScript(() => { try { localStorage.setItem('sim_kind_v1', 'sim'); } catch {} });
  await gotoDemo(page, '#simList .sim-row', 20000);
  await installFakeRoster(page);
  const ROW = { id: 7, opened_at: new Date().toISOString(), sym: 'ZZQA', side: 'buy', qty: 10, mult: 1, entry: 50, note: '', snap: null, closed_at: null, exit: null, exit_snap: null };
  await holdable(page, { desk_sim_list: { ok: true, trades: [ROW] }, desk_chat_history: [], 'desk-ask': { ok: true, answer: 'Fine.', sources: [] }, desk_login: { ok: false }, desk_change_pin: { ok: false } });
  await live(page);
  const SET = 'desk_set_watchlists_pin', GET = 'desk_get_watchlists_pin';
  const lists = (n) => page.evaluate(async (l) => { window.__roster = l; await loadWatchlist(true); }, n);
  await page.evaluate(async () => {
    window.__net.guard = true; window.__asks = 0; wlSort = { key: 'manual', dir: 1 }; simSplitsKnown = () => true;
    window.__net.acts = { 'desk-ask': (b) => { window.__asks++; window.__net.answers.desk_chat_history.push({ question: b.question, answer: 'Saved: ' + b.question, created_at: new Date().toISOString() }); } };
    renderMasthead(); renderAsk(); await simRepaint(); await simLoad(); renderSim();
  });
  const roster = () => page.evaluate(() => window.__roster.map((l) => l.title + ':' + l.symbols.join()).join(' '));
  const limit = (names, ms) => page.evaluate(([l, m]) => { for (const n of l.split(' ')) DESK_WAIT[/^desk_/.test(n) ? 'rpc:' + n : n] = m; }, [names, ms]);
  const lose = (name) => page.evaluate((n) => { Object.assign(window.__net, { lose: n, mute: false, hold: '' }); }, name);
  const letGo = () => page.evaluate(() => { for (const r of window.__late.splice(0)) r(); });
  const keep = () => page.evaluate(() => { window.__late = window.__net.waiting.splice(0); window.__net.hold = ''; });

  // Ask: another question answered between
  const input = page.locator('#askBody form input[type="text"]'), ask = page.locator('#askBody form button[type="submit"]'), askErr = page.locator('#askBody .lock-error');
  const say = async (q) => { await input.fill(q); await ask.click(); };
  const drawn = () => page.locator('#askBody .ask-q, #askBody .ask-a').allTextContents();
  await lose('desk-ask');
  await say('First?');
  await expect(askErr).toContainText('Could not reach');
  await say('Second?');
  await expect.poll(drawn).toEqual(['First?', 'Second?', 'Fine.']);
  await say('First?');
  await expect(askErr).toHaveText('Done: the desk had answered this the first time.');
  expect(await drawn()).toEqual(['Second?', 'Fine.', 'First?', 'Saved: First?']);
  // the late answer lands while the page is looking for it
  await limit('desk-ask', 600);
  await hold(page, 'desk-ask');
  await say('Third?');
  await expect(askErr).toBeVisible();
  await expect(askErr).toContainText('No answer came');
  await expect(ask).toBeEnabled();
  await keep();
  await hold(page, 'desk_chat_history');
  await say('Third?');
  await expect.poll(() => page.evaluate(() => window.__net.waiting.length)).toBe(1);
  await letGo();
  await expect(page.locator('#askBody .ask-a')).toHaveCount(3);
  await release(page);
  await expect(askErr).toHaveText('Done: the answer has just come. It is under its question.');
  expect((await drawn()).filter((t) => t === 'Third?')).toHaveLength(1);
  expect(await asked(page), 'and it was not asked again').toBe(1);   // the history
  await limit('desk-ask', 30_000);

  // a feed: the answer to an older request, later than a newer one's, is left alone
  const stamp = (iso) => page.evaluate((g) => { window.__net.answers['desk-market'] = { ok: true, tiles: [], generatedAt: g, asOf: g.slice(0, 10) }; }, iso);
  const market = () => page.evaluate(() => DESK.liveStamp && DESK.liveStamp.generatedAt);
  await limit('desk-market', 400);
  await hold(page, 'desk-market');
  await page.evaluate(() => refreshMarket());
  await keep();
  await stamp('2026-12-31T20:00:00Z');
  await page.evaluate(() => refreshMarket());
  expect(await market()).toBe('2026-12-31T20:00:00Z');
  await stamp('2026-12-31T10:00:00Z');
  await letGo();
  await page.waitForTimeout(200);
  expect(await market(), 'the newer one stands').toBe('2026-12-31T20:00:00Z');

  // the roster, whose panel cannot be read back: a move lost but done, then another act, then the move again
  await lists([{ title: 'Radar', symbols: ['NVDA', 'AMD'] }, { title: 'Macro', symbols: ['TLT'] }, { title: 'Spare', symbols: ['XLE'] }]);
  await page.evaluate(() => { window.__net.answers['desk-watchlist'] = { ok: false }; });
  const down = page.locator('#wlStrip .mkt-group[aria-label="Radar"] .wl-move:not([disabled])').first(), band = page.locator('#wlStrip .mkt-group[aria-label="Radar"] .wl-band-err');
  await lose(SET);
  await down.click();
  await expect(band).toContainText('Could not reach');
  await page.evaluate(() => wlMutate((ls) => { ls.find((l) => l.title === 'Spare').symbols.push('XLF'); return true; }, 'another act'));
  await down.click();
  await expect(band).toContainText('Done:');
  expect(await roster(), 'moved once').toBe('Macro:TLT Radar:NVDA,AMD Spare:XLE,XLF');
  await page.evaluate(() => { window.__net.answers['desk-watchlist'] = undefined; });

  // the editor: the page's own check is the one that gets no answer; its late answer is not taken for a save
  const title = page.locator('#wlEditLists .wl-edit-title').last(), save = page.locator('#wlSaveBtn'), edErr = page.locator('#wlEditErr');
  await lists([{ title: 'Radar', symbols: ['NVDA'] }, { title: 'Spare', symbols: ['XLE'] }]);
  await page.locator('#wlEditBtn').click();
  await title.fill('Oil');
  await lose(SET);
  await save.click();
  await expect(edErr).toContainText('Could not reach the desk to save');
  await expect(save).toBeEnabled();
  await limit(GET, 400);
  await hold(page, GET);
  const version = await page.evaluate(() => wlEditVersion);
  await save.click();
  await expect.poll(() => page.evaluate(() => window.__net.waiting.length)).toBe(1);
  await expect(save).toBeEnabled();
  await release(page);
  await page.waitForTimeout(200);
  await expect(edErr).toContainText('Could not reach the desk to save');
  expect(await page.evaluate(() => wlEditVersion), 'and the draft keeps its own version').toBe(version);
  await limit(GET, 30_000);
  await page.locator('#wlEditCloseBtn').click();
  // closed and opened again before the first save lands: the same edit is done, not "changed elsewhere"
  await lists([{ title: 'Radar', symbols: ['NVDA'] }, { title: 'Spare', symbols: ['XLE'] }]);
  await limit(SET, 400);
  await hold(page, SET);
  await page.locator('#wlEditBtn').click();
  await title.fill('Gas');
  await save.click();
  await expect(edErr).toContainText('No answer came');
  await keep();
  await page.locator('#wlEditCloseBtn').click();
  await page.locator('#wlEditBtn').click();
  await expect(title).toHaveValue('Spare');
  await letGo();
  await expect.poll(roster).toBe('Radar:NVDA Gas:XLE');
  await title.fill('Gas');
  await save.click();
  await expect(page.locator('#wlEditBackdrop')).toBeHidden();
  await expect(page.locator('.wl-note')).toContainText('Done:');

  // a trade: the first Close lands after the page has looked, and the second is refused
  await page.evaluate(() => { simUnsure.add('close 7'); window.__net.answers.desk_sim_close = { ok: false, error: 'No such open trade.' }; });
  await page.locator('#simList .sim-row', { hasText: 'ZZQA' }).first().click();
  await page.locator('#simExitPx').fill('55');
  await hold(page, 'desk_sim_close');
  await page.locator('#simCloseBtn').click();
  await expect.poll(() => page.evaluate(() => window.__net.waiting.length)).toBe(1);
  await page.evaluate(() => { Object.assign(window.__net.answers.desk_sim_list.trades[0], { closed_at: new Date().toISOString(), exit: 55 }); });
  await release(page);
  await expect(page.locator('#simDetailBackdrop'), 'closed, and no refusal is shown').toBeHidden();

  // the passphrase: the first one is in force after all, and he tries another
  const first = 'an invented passphrase', fill = async (v) => { for (const [f, w] of [['Old', 'stub-pin'], ['New', v], ['New2', v]]) await page.locator('#pinChange' + f).fill(w); };
  await page.locator('#pinChangeBtn').click();
  await fill(first);
  await lose('desk_change_pin');
  await page.locator('#pinChangeSaveBtn').click();
  await expect(page.locator('#pinChangeErr')).toContainText('not in force');
  await page.evaluate((p) => { window.__net.answers.desk_login = { forBody: p, ok: true }; }, first);
  await fill('another invented one');
  await page.locator('#pinChangeSaveBtn').click();
  await expect(page.locator('#pinChangeErr')).toContainText('Your first change went through after all');
  expect(await page.evaluate(() => sessionStorage.getItem('desk_pin')), 'this tab holds the one in force').toBe(first);
  expect(errs, 'no page errors').toEqual([]);
});
