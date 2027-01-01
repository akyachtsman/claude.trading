// Scenarios for screens left open: each updates itself after a save made elsewhere (scripts/core/live.js; design.md, "A
// screen left open"), and a save from an older window is refused (supabase/migrations/desk_031). The table of all
// scenarios: docs/testing/scenarios.md. Shared fixtures and helpers: lib/desk.js.

import { test, expect, LIVE_BACKEND, benignPageError } from './lib/desk.js';

// ─────────────────────────────────────────────────────────────────────────────
// SHARED: one made-up desk behind two sessions. `desk` is what the database holds; every door answers from it, so what one
// session saves is what the other reads. `desk.fail` names the doors that give no answer, `desk.slow` holds one open until
// `desk.go()`. Nothing reaches a server. WATCHER = the test's own page, with a clock the scenario moves; ACTOR = a second
// browser, as another device is.
// ─────────────────────────────────────────────────────────────────────────────
const NOW = '2026-11-18T15:30:00Z';   // a Wednesday, 10:30 in New York
const trade = (id, sym, more = {}) => ({ id, opened_at: '2026-11-16T15:00:00+00:00', sym, side: 'buy', qty: 20, mult: 1, entry: 50, note: '', snap: null, closed_at: null, exit: null, exit_snap: null, part_of: null, ...more });
const account = (day, positions) => ({ account_key: 'a', label: 'Made-up', nav: 100000, day_pnl: 0, total_unrl: 0, cash: 1000, as_of: day, created_at: day + 'T22:40:00Z', positions });
function newDesk() {
  return {
    pin: 'stub-pin', fail: [], says: {}, slow: '', waiting: [], asked: [], press: {},
    go() { this.slow = ''; for (const f of this.waiting.splice(0)) f(); },
    trades: [trade(1, 'ZZQA')], next: 50,
    accounts: [account('2026-11-17', [{ sym: 'ZZPOS', qty: 100, mkt: 5000, dayPct: 1, unrl: 100 }, { sym: 'ZZTWO', qty: 10, mkt: 900, dayPct: 0, unrl: -5 }])],
    lists: [{ title: 'Radar', symbols: ['ZZWA', 'ZZWB'] }], v: 1,
    chat: [{ question: 'What moved?', answer: 'Little.', created_at: '2026-11-17T15:00:00Z', model: null, sources: [] }], model: 'claude-haiku-5-5',
    prompt: 'Be brief.', rows: [{ id: 5, prompt: 'Morning summary', cadence: 'daily', everyHours: 4, atHour: 8, atMin: 0, marketOnly: false, enabled: true, lastRunAt: null, lastStatus: null }],
    price: 60,
  };
}
const setOf = (rows) => JSON.stringify(rows.map(({ id, prompt, cadence, everyHours, atHour, atMin, marketOnly, enabled }) => ({ id, prompt, cadence, everyHours, atHour, atMin, marketOnly, enabled })));
const DOORS = {
  desk_login: () => ({ ok: true }),
  desk_get_watchlists_pin: (d) => ({ ok: true, version: 'v' + d.v, lists: d.lists }),
  desk_get_dashboard: (d) => ({ ok: true, accounts: d.accounts, equity: [] }),
  desk_sim_list: (d) => ({ ok: true, trades: d.trades }),
  desk_sim_open_once(d, b) {
    if (!d.press[b.p_press]) { const id = d.next++; d.press[b.p_press] = id; d.trades = [...d.trades, trade(id, b.p_sym, { qty: b.p_qty, entry: b.p_entry, side: b.p_side })]; return { ok: true, id }; }
    return { ok: true, id: d.press[b.p_press], repeat: true };
  },
  desk_sim_part_once(d, b) {
    if (d.press[b.p_press]) return { ok: true, id: d.press[b.p_press], repeat: true };
    const t = d.trades.find((x) => x.id === b.p_id);
    if (!t || t.closed_at || t.qty !== b.p_seen_qty) return { ok: false, error: 'changed', qty: t && !t.closed_at ? t.qty : 0 };
    const id = d.next++;
    d.press[b.p_press] = id;
    d.trades = [...d.trades.map((x) => (x === t ? { ...t, qty: t.qty - b.p_qty } : x)), { ...t, id, qty: b.p_qty, closed_at: NOW, exit: b.p_exit, part_of: t.id }];
    return { ok: true, id };
  },
  desk_sim_close(d, b) { d.trades = d.trades.map((x) => (x.id === b.p_id ? { ...x, closed_at: NOW, exit: b.p_exit } : x)); return { ok: true }; },
  desk_sim_remove(d, b) { d.trades = d.trades.filter((x) => x.id !== b.p_id); return { ok: true }; },
  desk_chat_history: (d) => d.chat,
  'desk-ask'(d, b) {   // stores the question as the real one does: without its /verify, its spaces single
    const question = b.question.replace(/\/verify/, ' ').replace(/\s+/g, ' ').trim(), row = { question, answer: 'Re: ' + question, created_at: NOW, model: null, sources: [] };
    d.chat = [...d.chat, row];
    return { ok: true, answer: row.answer, sources: [], memoryStored: true };
  },
  desk_get_ask_model: (d) => ({ ok: true, model: d.model }),
  desk_set_ask_model(d, b) { d.model = b.new_model; return { ok: true, model: d.model }; },
  desk_get_system_prompt: (d) => ({ ok: true, content: d.prompt, updatedAt: NOW }),
  desk_save_system_prompt(d, b) { if (b.seen_content !== d.prompt) return { ok: false, error: 'changed', content: d.prompt }; d.prompt = b.new_content; return { ok: true, updatedAt: NOW }; },
  desk_get_ask_schedule: (d) => ({ ok: true, rows: d.rows }),
  desk_save_ask_schedule(d, b) {
    if (JSON.stringify(b.seen_rows) !== setOf(d.rows)) return { ok: false, error: 'changed', rows: JSON.parse(setOf(d.rows)) };
    d.rows = b.new_rows.map((r) => ({ lastRunAt: null, lastStatus: null, ...r, id: r.id || d.next++ }));
    return { ok: true, rows: JSON.parse(setOf(d.rows)) };
  },
  'desk-watchlist': (d, b) => ({ ok: true, range: b.range, generatedAt: NOW, missing: [], lists: d.lists.map((l) => ({ ...l, rows: l.symbols.map((sym) => ({ sym, last: 100, pct: 1, spark: [1, 2] })) })) }),
  'quote-proxy'(d, b) {
    if (b.kind === 'info' && d.half) return { ok: false };
    if (b.kind === 'info') return { ok: true, asOf: NOW, info: { price: d.price, change: 1, changePct: 1 } };
    const t = Array.from({ length: 30 }, (_, i) => new Date(Date.parse('2026-10-19T00:00:00Z') + i * 864e5).toISOString().slice(0, 10));
    const c = t.map(() => d.price);
    return { ok: true, asOf: NOW, splits: [], series: { t, o: c, h: c, l: c, c, v: c, x: t.map(() => 0) } };
  },
};
async function session(p, desk) {
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
  await p.route(`${LIVE_BACKEND}/**`, async (r) => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    const name = r.request().url().split('?')[0].split('/').pop(), body = JSON.parse(r.request().postData() || '{}');
    desk.asked.push(name);
    if (desk.fail.includes(name)) return r.abort();
    let out = DOORS[name] ? (!name.startsWith('desk_') || body.pin === desk.pin ? DOORS[name](desk, body) : { ok: false }) : null;
    if (desk.says[name]) out = desk.says[name];
    if (desk.slow === name) { desk.slow = ''; await new Promise((go) => desk.waiting.push(go)); }
    if (desk.lose === name) { desk.lose = ''; return; }   // done, and its answer never comes
    return r.fulfill({ status: out ? 200 : 503, contentType: 'application/json', headers: cors, body: JSON.stringify(out || {}) }).catch(() => {});
  });
  await p.route(/cnbc\.com/, (r) => r.abort());
  await p.addInitScript(() => {
    try {
      localStorage.setItem('sim_kind_v1', 'sim');
      if (sessionStorage.getItem('unlocked_once')) return;   // the page's own lock, and its reload, stand
      for (const [k, v] of [['unlocked_once', '1'], ['desk_pin', 'stub-pin'], ['desk_pin_at', String(Date.now())]]) sessionStorage.setItem(k, v);
    } catch {}
  });
}
const ready = async (p, base) => {
  await p.goto(base);
  await p.waitForFunction(() => typeof DESK !== 'undefined' && DESK.authed && DESK.privateAsOf && simLoaded && wlState.payload && askTier.phase === 'stored', null, { timeout: 25000 });
};
/** The two sessions. The watcher's clock is stopped once the page is up, and moves only by what the scenario adds. */
async function two(page, browser) {
  const desk = newDesk(), errs = [];
  page.on('pageerror', (e) => { if (!benignPageError(e.message)) errs.push(e.message); });   // WebKit raises a feed request cut off by a reload as a page error
  await page.clock.install({ time: new Date(NOW) });
  await session(page, desk);
  await ready(page, './');
  await page.clock.pauseAt(new Date(Date.parse(NOW) + 60_000));
  await page.evaluate(() => { DESK_WAIT.usual = 9e8; });   // the clock runs ahead of the real answers: a jump of a minute is no answer lost
  const context = await browser.newContext({ viewport: page.viewportSize() }), actor = await context.newPage();
  await actor.clock.setFixedTime(new Date(NOW));
  await session(actor, desk);
  actor.on('dialog', (d) => d.accept());
  await ready(actor, page.url());
  return { desk, errs, actor, context };
}
/** Nobody touches the watcher: a minute goes by. */
const minute = (page) => page.clock.runFor(61_000);
/** Every read that was out has landed, and what it brought is drawn. */
const settled = (page) => page.waitForFunction(() => !liveScreens.some((s) => s.out));
/** The server does the act and its answer never comes: pressed, then the time limit (cut to half a second here) goes by. The next press has the usual one. */
async function lost(page, desk, name, press) {
  await page.evaluate((n) => { DESK_WAIT['rpc:' + n] = 500; }, name);
  desk.lose = name;
  await press();
  await expect.poll(() => desk.lose).toBe('');
  await page.clock.runFor(600);
  await page.evaluate((n) => { delete DESK_WAIT['rpc:' + n]; }, name);
}
const rows = (page) => page.locator('#simList .sim-row');
const sell = async (p, qty) => { await p.locator('#simExitQty').fill(String(qty)); await p.locator('#simExitPx').fill('60'); await p.locator('#simCloseBtn').click(); };

// S108 — Trades and the window of one trade follow what another device does, and one sale is recorded once.
test('S108: a trade opened, part sold or closed on another device shows without a press, and the same sale is never taken twice', async ({ page, browser, renderWitness }) => {
  renderWitness();
  test.setTimeout(90_000);
  const { desk, errs, actor, context } = await two(page, browser);
  await expect(rows(page)).toHaveCount(1);

  // opened over there
  await actor.locator('#simAddBtn').click();
  await actor.locator('#simSym').fill('ZZNEW');
  await actor.locator('#simQty').fill('30');
  await actor.locator('#simEntry').fill('40');
  await actor.locator('#simTradeSubmit').click();
  await expect(rows(actor)).toHaveCount(2);
  await rows(page).first().focus();
  await minute(page);
  await expect(rows(page), 'the watcher shows it').toHaveCount(2);
  await expect(page.locator('#simList')).toContainText('ZZNEW');
  await expect(page.locator('#simList .sim-row[data-id="1"]'), 'and the focus is where it was').toBeFocused();

  // the window of one trade: part sold over there, then closed
  await page.locator('.sim-row[data-id="1"]').click();
  await expect(page.locator('#simDetailTitle')).toContainText('BUY 20 shares');
  const box = await page.locator('#simDetailPanel').boundingBox();
  await actor.locator('.sim-row[data-id="1"]').click();
  await sell(actor, 5);
  await expect(actor.locator('#simDetailBackdrop')).toBeHidden();
  await minute(page);
  await expect(page.locator('#simDetailTitle'), 'the open window holds what is held').toContainText('BUY 15 shares');
  await expect(page.locator('#simDetailBody')).toContainText('Sold in parts');
  await expect(page.locator('#simExitQty')).toHaveValue('15');
  expect((await page.locator('#simDetailPanel').boundingBox()).width, 'at the same width').toBe(box.width);

  // a window that still shows fifteen: something typed holds it back, and the sale from it is refused and not taken
  await page.locator('#simExitQty').fill('5');
  await actor.locator('.sim-row[data-id="1"]').click();
  await sell(actor, 5);
  await expect(actor.locator('#simDetailBackdrop')).toBeHidden();
  await minute(page);
  await expect(page.locator('#simDetailTitle'), 'nothing moves under what is being typed').toContainText('BUY 15 shares');
  await page.evaluate(() => simLoad());   // the list behind it knows of ten by now: what counts is what the window showed
  await page.locator('#simExitPx').fill('60');
  await page.locator('#simCloseBtn').click();
  await expect(page.locator('#simDetailErr')).toContainText('Nothing was sold: this trade has changed');
  await expect(page.locator('#simDetailTitle'), 'and the window shows what is held now').toContainText('BUY 10 shares');
  expect(desk.trades.filter((t) => t.part_of === 1).length, 'two sales, not three').toBe(2);

  // the person's own second press, after an answer that was lost: done, and done once
  await lost(page, desk, 'desk_sim_part_once', () => page.evaluate(() => {   // nothing typed, which would hold the window by itself
    for (const [id, v] of [['simExitQty', '4'], ['simExitPx', '60']]) document.getElementById(id).value = v;
    liveTyped.clear();
    document.getElementById('simCloseBtn').click();
  }));
  await expect(page.locator('#simDetailErr')).toContainText('pressing again does no harm');
  await minute(page);
  await expect(page.locator('#simDetailTitle'), 'the window keeps what was sent').toContainText('BUY 10 shares');
  await page.locator('#simCloseBtn').click();
  await expect(page.locator('#simDetailBackdrop'), 'the second press is answered as done').toBeHidden();
  expect(desk.trades.filter((t) => t.part_of === 1).map((t) => t.qty)).toEqual([5, 5, 4]);

  // but the same numbers typed into the window opened again are a new sale, not that press once more
  await page.locator('.sim-row[data-id="1"]').click();
  await lost(page, desk, 'desk_sim_part_once', () => sell(page, 2));
  await page.keyboard.press('Escape');
  await minute(page);
  await page.locator('.sim-row[data-id="1"]').click();
  await expect(page.locator('#simDetailTitle')).toContainText('BUY 4 shares');
  await sell(page, 2);
  await expect(page.locator('#simDetailBackdrop')).toBeHidden();
  expect(desk.trades.filter((t) => t.part_of === 1).map((t) => t.qty)).toEqual([5, 5, 4, 2, 2]);
  // what was typed in that window holds nothing back once it is shut
  desk.trades = [...desk.trades, trade(90, 'ZZAFTER')];
  await minute(page);
  await expect(page.locator('#simList')).toContainText('ZZAFTER');
  desk.trades = desk.trades.filter((t) => t.id !== 90);
  await minute(page);
  await expect(page.locator('#simList')).not.toContainText('ZZAFTER');

  // the same for a trade opened: one press, one trade; the form filled in again, another
  const open = async () => { await page.locator('#simSym').fill('ZZTWICE'); await page.locator('#simQty').fill('3'); await page.locator('#simEntry').fill('9'); await page.locator('#simTradeSubmit').click(); };
  const twice = () => desk.trades.filter((t) => t.sym === 'ZZTWICE').length;
  await page.locator('#simAddBtn').click();
  await lost(page, desk, 'desk_sim_open_once', open);
  await expect(page.locator('#simTradeErr')).toContainText('pressing again does no harm');
  await page.locator('#simTradeSubmit').click();
  await expect(page.locator('#simTradeBackdrop'), 'pressed again: it is done').toBeHidden();
  expect(twice()).toBe(1);
  await page.locator('#simAddBtn').click();
  await lost(page, desk, 'desk_sim_open_once', open);
  await page.keyboard.press('Escape');
  await page.locator('#simAddBtn').click();
  await open();
  await expect(page.locator('#simTradeBackdrop')).toBeHidden();
  expect(twice(), 'opened again on purpose').toBe(3);
  desk.trades = desk.trades.filter((t) => t.sym !== 'ZZTWICE');

  // a part sale whose answer comes late, then closed and removed over there, with the window open here
  await page.locator('.sim-row[data-id="1"]').click();
  await page.evaluate(() => { DESK_WAIT['rpc:desk_sim_part_once'] = 500; });
  desk.slow = 'desk_sim_part_once';
  await sell(page, 1);
  await expect.poll(() => desk.waiting.length).toBe(1);
  await page.clock.runFor(600);
  await expect(page.locator('#simDetailErr')).toContainText('pressing again does no harm');
  desk.go();
  await expect(page.locator('#simDetailErr')).toContainText('The answer came late: it went through');
  await page.evaluate(() => { delete DESK_WAIT['rpc:desk_sim_part_once']; liveTyped.clear(); });
  desk.trades = desk.trades.map((t) => (t.id === 1 ? { ...t, closed_at: NOW, exit: 61 } : t));
  await minute(page);
  await expect(page.locator('#simDetailErr')).toHaveText('This trade has been closed since the window was opened.');
  await expect(page.locator('#simCloseBtn')).toHaveCount(0);
  desk.trades = desk.trades.filter((t) => t.id !== 1);
  await page.locator('#simRemoveBtn').focus();
  await minute(page);
  await expect(page.locator('#simDetailErr')).toContainText('has been removed');
  await expect(page.locator('#simDetailClose'), 'the button it was on is gone: Close has the focus').toBeFocused();
  const said = () => page.evaluate(() => document.getElementById('simDetailErr').deskSaid), once = await said();
  desk.asked.length = 0;
  await minute(page);
  await expect.poll(() => desk.asked).toContain('desk_sim_list');
  await settled(page);
  expect(await said(), 'said once: each time it is said, the window scrolls to it').toBe(once);
  await page.keyboard.press('Escape');
  await expect(rows(page)).toHaveCount(1);
  expect(errs).toEqual([]);
  await context.close();
});

// S109 — The broker's import runs with nobody at the page: the accounts, the charts' positions and the limits follow it.
test('S109: the broker import shows on the accounts, the charts column and the limits without a press, and leaves the panel as it was left', async ({ page, browser, renderWitness }) => {
  renderWitness();
  test.setTimeout(60_000);
  const { desk, errs, context } = await two(page, browser);
  await page.evaluate(() => renderCharts(buildDemoCharts(), { cls: 'lamp--eod', text: 'EOD' }));   // the charts' column, over made-up charts
  await expect(page.locator('.wb-pos-btn')).toHaveCount(2);
  const acct = page.locator('#accountGrid .account');
  await acct.locator('.acct-pos-toggle').click();
  await acct.locator('th', { hasText: 'Symbol' }).click();
  await acct.locator('th', { hasText: 'Symbol' }).click();
  await expect(acct.locator('tbody tr').first()).toContainText('ZZTWO');
  await acct.locator('th', { hasText: 'Symbol' }).focus();
  await page.evaluate(() => { document.querySelector('[data-kind="real"]').click(); });
  // a round with nothing new tells how old the import is, and draws nothing again: what is selected stays selected
  const lamp = await acct.locator('.lamp').textContent();
  await page.evaluate(() => { const a = document.querySelector('#accountGrid .account'); a.kept = true; a.querySelector('.lamp').textContent = 'an old age'; });
  await minute(page);
  await expect(acct.locator('.lamp')).toHaveText(lamp);
  expect(await page.evaluate(() => document.querySelector('#accountGrid .account').kept)).toBe(true);
  desk.accounts = [account('2026-11-18', [{ sym: 'ZZPOS', qty: 400, mkt: 40000, dayPct: 1, unrl: 100 }, { sym: 'ZZTWO', qty: 10, mkt: 900, dayPct: 0, unrl: -5 }, { sym: 'ZZADD', qty: 7, mkt: 700, dayPct: 0, unrl: 0 }])];
  await acct.locator('th', { hasText: 'Symbol' }).focus();
  await page.addStyleTag({ content: '.acct-positions table { min-width: 3000px; }' });   // as on a narrow phone
  // found and read in ONE step of the page: a locator finds it in one trip and reads it in the next, and a redraw between the two leaves it reading the table that was thrown away
  const swiped = (to) => page.evaluate((x) => { const n = document.querySelector('#accountGrid .acct-positions'); if (x) n.scrollLeft = x; return [n.scrollLeft, n.scrollWidth > n.clientWidth]; }, to);
  expect(await swiped(30)).toEqual([30, true]);
  await minute(page);
  await expect(acct.locator('tbody tr')).toHaveCount(3);
  expect(await swiped(), 'the table stays swiped to where it was').toEqual([30, true]);
  await expect(acct.locator('tbody tr').first(), 'still sorted the way it was').toContainText('ZZTWO');
  await expect(acct.locator('.acct-positions'), 'still open').toBeVisible();
  await expect(acct.locator('th', { hasText: 'Symbol' }), 'the focus stays').toBeFocused();
  await expect(page.locator('#simList'), 'the real side of Trades lists it').toContainText('ZZADD');
  await expect(page.locator('#simList .sim-row, #simList [data-alert]').filter({ hasText: 'ZZPOS' }).first(), 'and its size is read against the limits').toContainText('OVER');
  await expect(page.locator('.wb-pos-btn', { hasText: 'ZZADD' })).toHaveCount(1);
  expect(errs).toEqual([]);
  await context.close();
});

// S110 — The rest: the lists, the conversation and its model, and an open symbol window.
test('S110: the watchlists, the conversation, the model switch and an open symbol window follow another device without a press', async ({ page, browser, renderWitness }) => {
  renderWitness();
  test.setTimeout(60_000);
  const { desk, errs, actor, context } = await two(page, browser);
  desk.lists = [{ title: 'Radar', symbols: ['ZZWA', 'ZZWB', 'ZZWC'] }, { title: 'Second', symbols: ['ZZWD'] }]; desk.v++;
  desk.chat = [...desk.chat, { question: 'Summarise the day', answer: 'Quiet.', created_at: NOW, model: null, sources: [], origin: 'scheduled' }];
  await actor.locator('.ask-tier-opt[data-model="claude-opus-5-5"]').click();
  await expect.poll(() => desk.model).toBe('claude-opus-5-5');
  await page.locator('#wlStrip .wl-tile[data-sym="ZZWB"]').focus();
  // the person reads the heatmap under the lists, which must not move when these grow. In a browser that does not hold the
  // page itself, as Safari does not: `liveStill` has to
  await page.addStyleTag({ content: '* { overflow-anchor: none !important; } body { padding-bottom: 2000px !important; }' });
  await page.evaluate(() => { const was = CSS.supports.bind(CSS); CSS.supports = (...a) => (a[0] === 'overflow-anchor' ? false : was(...a)); });
  const below = page.locator('.heat-panel'), at = () => below.evaluate((n) => n.getBoundingClientRect().top);
  await below.evaluate((n) => scrollTo(0, n.getBoundingClientRect().top + scrollY - 40));
  const top = await at(), tall = await page.locator('.area-watchlist').evaluate((n) => n.offsetHeight);
  expect(Math.abs(top - 40), 'the heatmap is at the top of the screen').toBeLessThan(2);
  await minute(page);
  await expect(page.locator('#wlStrip .wl-tile')).toHaveCount(4);
  expect(await page.locator('.area-watchlist').evaluate((n) => n.offsetHeight)).toBeGreaterThan(tall);
  expect(Math.abs(await at() - top), 'what is being read does not jump').toBeLessThan(2);
  await expect(page.locator('#wlStrip .wl-tile[data-sym="ZZWB"]'), 'the focus stays on its tile').toBeFocused();
  await expect(page.locator('#askBody .ask-a')).toHaveText(['Little.', 'Quiet.']);
  await expect(page.locator('.ask-tier-opt[data-model="claude-opus-5-5"]')).toHaveAttribute('aria-pressed', 'true');

  // asked here with the typed mark and spaces the desk does not store: still one question once it is read back
  const q = page.locator('#askBody form input[type="text"]');
  desk.chat = [...desk.chat, { question: 'Meanwhile', answer: 'Elsewhere.', created_at: NOW, model: null, sources: [] }];   // saved over there just before this one
  await q.fill('And  tomorrow? /verify'); await q.press('Enter');
  await expect(page.locator('#askBody .ask-a')).toHaveCount(3);
  await minute(page);
  await expect.poll(() => desk.asked.filter((n) => n === 'desk_chat_history').length).toBeGreaterThan(1);
  await page.clock.runFor(300);
  await expect(page.locator('#askBody .ask-q'), 'not drawn twice, and each in its place').toHaveText(['What moved?', 'Summarise the day', 'Meanwhile', /^And\s+tomorrow/]);
  await expect(page.locator('#askBody .ask-a').nth(2)).toHaveText('Elsewhere.');
  // one this tab stopped waiting for: its answer takes the note's place, with the question still in the box
  desk.lose = 'desk-ask';
  await q.fill('Slow one'); await q.press('Enter');
  await expect.poll(() => desk.lose).toBe('');
  await page.locator('.ask-stop').click();
  await expect(page.locator('#askBody .ask-a--stopped')).toBeVisible();
  await minute(page);
  await expect(page.locator('#askBody .ask-a').last()).toHaveText('Re: Slow one');
  await expect(page.locator('#askBody .ask-a--stopped')).toHaveCount(0);
  await expect(page.locator('#askBody .ask-q')).toHaveCount(5);
  // and one whose answer comes after the saved conversation has shown it: once, under its question
  await page.evaluate(() => { DESK_WAIT['desk-ask'] = 500; });
  desk.slow = 'desk-ask';
  await q.fill('Very slow'); await q.press('Enter');
  await expect.poll(() => desk.waiting.length).toBe(1);
  await page.clock.runFor(600);
  await expect(page.locator('#askBody .lock-error')).toContainText('No answer came');
  await minute(page);
  await expect(page.locator('#askBody .ask-a').last()).toHaveText('Re: Very slow');
  desk.go();
  await expect.poll(() => page.evaluate(() => deskOwed.size), { message: 'the late answer has come' }).toBe(0);
  await page.clock.runFor(300);
  await expect(page.locator('#askBody .ask-a').filter({ hasText: 'Very slow' })).toHaveCount(1);
  await page.evaluate(() => { delete DESK_WAIT['desk-ask']; });
  await q.fill('');

  // a round with nothing new asks the feed for nothing
  desk.asked.length = 0;
  await page.evaluate(() => { liveDue(['watchlists', 'chat']); });
  await expect.poll(() => desk.asked.filter((n) => n === 'desk_chat_history').length).toBe(1);
  await page.clock.runFor(1000);
  await page.evaluate(() => fetch(location.href).then(() => 0));   // one more trip, by which time a feed request would have been counted
  expect(desk.asked).not.toContain('desk-watchlist');

  // the feed falls back to an older list: not asked every minute, but asked again a while later
  const before = desk.lists, feed = () => desk.asked.filter((n) => n === 'desk-watchlist').length, strip = page.locator('#wlStrip');
  desk.says = { 'desk-watchlist': DOORS['desk-watchlist'](desk, { range: await page.evaluate(() => wlTf) }) };
  desk.lists = [...before, { title: 'Third', symbols: ['ZZWE'] }]; desk.v++;
  await page.evaluate(() => clearTimeout(feedPollTimer));   // the quotes' own round would put it right by itself, in the session
  desk.asked.length = 0;
  await minute(page);
  await expect.poll(feed).toBe(1);
  await settled(page);
  desk.says = {};
  await minute(page);
  await settled(page);
  expect(feed()).toBe(1);
  for (let i = 0; i < 6; i++) { await minute(page); await settled(page); }
  await expect(strip).toContainText('ZZWE');
  desk.lists = before; desk.v++;
  await minute(page);
  await expect(strip).not.toContainText('ZZWE');

  // cleared over there, one just answered here included: gone here
  await q.fill('One more'); await q.press('Enter');
  await expect(page.locator('#askBody .ask-a').last()).toHaveText('Re: One more');
  desk.chat = [];
  await minute(page);
  await expect(page.locator('#askBody .ask-q')).toHaveCount(0);

  // the symbol window
  await page.locator('#wlStrip .wl-tile[data-sym="ZZWA"]').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#wlDetailQuote')).toContainText('60');
  await page.evaluate(() => { document.querySelector('#wlDetailQuote .wl-detail-last').kept = true; document.getElementById('wlDetailStamp').textContent = 'an old age'; });
  await minute(page);
  await expect(page.locator('#wlDetailStamp')).not.toHaveText('an old age');
  expect(await page.evaluate(() => document.querySelector('#wlDetailQuote .wl-detail-last').kept), 'the same answer draws nothing again').toBe(true);
  desk.price = 88; desk.half = true;   // the chart comes and the price does not: neither is shown
  desk.asked.length = 0;
  await minute(page);
  await expect.poll(() => desk.asked.filter((n) => n === 'quote-proxy').length).toBeGreaterThan(1);
  await settled(page);
  await expect(page.locator('#wlDetailQuote')).toContainText('60');
  desk.price = 77; desk.half = false;
  await minute(page);
  await expect(page.locator('#wlDetailQuote')).toContainText('77');
  await expect(page.locator('#wlDetailCloseBtn')).toBeFocused();
  expect(errs).toEqual([]);
  await context.close();
});

// S111 — A window opened before somebody else's save must not undo it; the person's own lost save is no somebody else.
test('S111: the scheduled questions and the assistant\'s instructions refuse a save from an older window, and know their own lost one', async ({ page, browser, renderWitness }) => {
  renderWitness();
  test.setTimeout(90_000);
  const { desk, errs, actor, context } = await two(page, browser);
  page.on('dialog', (d) => d.accept());
  const Q = '#askSchedList .ask-sched-q', open = (p) => p.locator('.ask-sched-btn').click(), save = (p) => p.locator('#askSchedSave').click();

  await open(page); await expect(page.locator(Q)).toHaveCount(1);
  await open(actor); await actor.locator(Q).fill('Changed over there'); await save(actor);
  await expect(actor.locator('#askSchedNote')).toHaveText('Saved');
  await page.locator(Q).fill('Older window'); await save(page);
  await expect(page.locator('#askSchedErr')).toContainText('Not saved: the schedule was changed on another device');
  await expect(page.locator(Q), 'what was typed is still there to copy').toHaveValue('Older window');
  expect(desk.rows.map((r) => r.prompt), 'and the newer save stands').toEqual(['Changed over there']);
  await page.keyboard.press('Escape'); await page.keyboard.press('Escape');

  // its own save, answer lost: pressed again, with one more change, it is saved once more and no question is doubled
  await open(page); await expect(page.locator(Q)).toHaveValue('Changed over there');
  await page.locator('#askSchedAdd').click();
  await page.locator(Q).nth(1).fill('Noon check');
  await lost(page, desk, 'desk_save_ask_schedule', () => save(page));
  expect(desk.rows.length).toBe(2);
  await expect(page.locator('#askSchedErr')).toContainText('No answer came');
  await save(page);
  await expect(page.locator('#askSchedNote'), 'pressed again: it is done').toHaveText('Saved');
  await page.locator('#askSchedAdd').click();
  await page.locator(Q).nth(2).fill('Evening check');
  await lost(page, desk, 'desk_save_ask_schedule', () => save(page));
  expect(desk.rows.length).toBe(3);
  await expect(page.locator('#askSchedErr')).toContainText('No answer came');
  await page.locator(Q).nth(2).fill('Evening check, edited');
  await save(page);
  await expect(page.locator('#askSchedNote')).toHaveText('Saved');
  expect(desk.rows.map((r) => r.prompt)).toEqual(['Changed over there', 'Noon check', 'Evening check, edited']);
  await page.keyboard.press('Escape');
  await actor.keyboard.press('Escape');

  // the assistant's instructions
  const gear = (p) => p.getByRole('button', { name: 'Edit the Ask-the-desk system prompt' }).click(), text = '#sysPromptText';
  await gear(page); await expect(page.locator(text)).toHaveValue('Be brief.');
  await gear(actor); await expect(actor.locator(text)).toHaveValue('Be brief.');
  await actor.locator(text).fill('Be exact.'); await actor.locator('#sysPromptSubmit').click();
  await expect(actor.locator('#sysPromptBackdrop')).toBeHidden();
  await page.locator(text).fill('Be older.'); await page.locator('#sysPromptSubmit').click();
  await expect(page.locator('#sysPromptErr')).toContainText('Not saved: these instructions were changed on another device');
  expect(desk.prompt).toBe('Be exact.');
  await page.locator('#sysPromptCloseBtn').click();
  await gear(page); await expect(page.locator(text)).toHaveValue('Be exact.');
  await page.locator(text).fill('Be kind.');
  await lost(page, desk, 'desk_save_system_prompt', () => page.locator('#sysPromptSubmit').click());
  expect(desk.prompt).toBe('Be kind.');
  await expect(page.locator('#sysPromptErr')).toContainText('No answer came');
  await page.locator('#sysPromptSubmit').click();
  await expect(page.locator('#sysPromptBackdrop'), 'pressed again: it is done').toBeHidden();
  await gear(page); await expect(page.locator(text)).toHaveValue('Be kind.');
  await page.locator(text).fill('Be short.');
  await lost(page, desk, 'desk_save_system_prompt', () => page.locator('#sysPromptSubmit').click());
  await page.locator(text).fill('Be short and kind.');
  await page.locator('#sysPromptSubmit').click();
  await expect(page.locator('#sysPromptBackdrop'), 'edited since: saved on top of its own first save').toBeHidden();
  expect(desk.prompt).toBe('Be short and kind.');
  expect(errs).toEqual([]);
  await context.close();
});

// S112 — The shared way itself, on Trades: what holds an update back, what drops one, and what a lost read does.
test('S112: an update waits for the hands on the screen, gives way to the person\'s own request, survives failures and leaves when access ends', async ({ page, browser, renderWitness }) => {
  renderWitness();
  test.setTimeout(90_000);
  const { desk, errs, context } = await two(page, browser);
  const add = (id) => { desk.trades = [...desk.trades, trade(id, 'ZZN' + id)]; };
  const reads = () => desk.asked.filter((n) => n === 'desk_sim_list').length;
  /** A minute in which the check runs and Trades is not read: it waits. */
  const waits = async () => {
    desk.asked.length = 0;
    await minute(page);
    await expect.poll(() => desk.asked).toContain('desk_get_watchlists_pin');
    await page.clock.runFor(1000);
    expect(desk.asked).not.toContain('desk_sim_list');
  };

  // a failed read changes nothing and is tried again on its own
  add(101); desk.fail = ['desk_sim_list'];
  await minute(page);
  await expect.poll(reads).toBeGreaterThan(1);
  await expect(rows(page)).toHaveCount(1);
  await expect(page.locator('#simLamp'), 'nor does it call the panel stale').not.toHaveText('Stale');
  desk.fail = [];
  await page.clock.runFor(35_000);
  await expect(rows(page), 'before the next minute').toHaveCount(2);

  // a slow read, overtaken by the watcher's own request: the older answer is dropped, and read again
  const overtaken = async (act) => {
    desk.slow = 'desk_sim_list';
    await page.evaluate(() => liveDue(['trades']));
    await expect.poll(() => desk.waiting.length).toBe(1);
    await act();
    desk.fail = ['desk_sim_list']; desk.asked.length = 0;
    desk.go();
    await expect.poll(async () => { await page.clock.runFor(300); return reads(); }, { message: 'read again' }).toBeGreaterThan(0);
  };
  await overtaken(() => page.evaluate(() => simSave({ sym: 'ZZOWN', side: 'buy', qty: 1, mult: 1, entry: 5, note: '', snap: null }).then(renderSim)));
  await expect(rows(page), 'the older answer has no ZZOWN').toHaveCount(3);
  await expect(page.locator('#simList')).toContainText('ZZOWN');
  desk.fail = [];
  await page.clock.runFor(16_000);
  // pressed in the panel while it was out: the same
  add(106);
  await overtaken(() => page.locator('#simStamp').click());
  await expect(rows(page)).toHaveCount(3);
  desk.fail = [];
  await page.clock.runFor(35_000);
  await expect(rows(page)).toHaveCount(4);
  desk.trades = desk.trades.filter((t) => t.id !== 106);
  await minute(page);
  await expect(rows(page)).toHaveCount(3);

  // a window opened elsewhere on the page while the answer is out: it waits for that too
  add(107); desk.slow = 'desk_sim_list';
  await page.evaluate(() => liveDue(['trades']));
  await expect.poll(() => desk.waiting.length).toBe(1);
  await page.evaluate(() => openModal(document.getElementById('sysPromptBackdrop'), {}));
  desk.go();
  await settled(page);
  await expect(rows(page)).toHaveCount(3);
  await page.keyboard.press('Escape');
  await page.clock.runFor(300);
  await expect(rows(page)).toHaveCount(4);
  desk.trades = desk.trades.filter((t) => t.id !== 107);
  // a button in the panel that waits for its answer
  await page.evaluate(() => { window.__free = deskBusy(document.getElementById('simAddBtn'), 'Opening…'); });
  await waits();
  await expect(rows(page)).toHaveCount(4);
  await page.evaluate(() => window.__free());
  await page.clock.runFor(300);
  await expect(rows(page)).toHaveCount(3);

  // a form open over the page, then a press held: it waits, and comes at once after
  await page.locator('#simAddBtn').click();
  add(102);
  await waits();
  await expect(rows(page)).toHaveCount(3);
  await page.keyboard.press('Escape');
  await page.clock.runFor(300);
  await expect(rows(page), 'at once when the form is shut').toHaveCount(4);
  await page.evaluate(() => { document.getElementById('simAddBtn').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); });
  add(103);
  await waits();
  await expect(rows(page)).toHaveCount(4);
  await page.evaluate(() => { document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true })); });
  await page.clock.runFor(300);
  await expect(rows(page)).toHaveCount(5);

  // typing a question holds the conversation, not the trades
  await page.locator('#askBody form input').fill('half a quest');
  desk.chat = [...desk.chat, { question: 'Later', answer: 'Yes.', created_at: NOW, sources: [] }]; add(104);
  await minute(page);
  await expect(rows(page)).toHaveCount(6);
  await expect(page.locator('#askBody .ask-a')).toHaveCount(1);
  await expect(page.locator('#askBody form input')).toHaveValue('half a quest');
  await page.locator('#askBody form input').fill('');
  await page.clock.runFor(300);
  await expect(page.locator('#askBody .ask-a')).toHaveCount(2);

  // the connection off and back on (the fake server cannot be cut off: it fails meanwhile)
  desk.fail = ['desk_sim_list'];
  await page.context().setOffline(true);
  add(105);
  await minute(page);
  await expect(rows(page)).toHaveCount(6);
  desk.fail = [];
  await page.context().setOffline(false);
  await expect(async () => { await page.clock.runFor(300); await expect(rows(page), 'at once').toHaveCount(7, { timeout: 500 }); }).toPass({ timeout: 4000, intervals: [100] });

  // a tab nobody looks at asks for nothing, and catches up when it is looked at again
  const look = (hidden) => page.evaluate((h) => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => h }); document.dispatchEvent(new Event('visibilitychange')); }, hidden);
  await look(true);
  add(107); desk.asked.length = 0;
  await minute(page); await minute(page);
  expect(desk.asked.filter((n) => n.startsWith('desk_'))).toEqual([]);
  await look(false);
  await page.clock.runFor(300);
  await expect(rows(page)).toHaveCount(8);

  // the desk locked by wrong PINs elsewhere, or no answer: that is no refusal of this tab's PIN, and nothing is locked or lost here
  for (const says of [{ ok: false, locked_until: '2026-11-18T17:00:00Z' }, null]) {
    if (says) desk.says = { desk_get_watchlists_pin: says }; else { desk.says = {}; desk.fail = ['desk_get_watchlists_pin']; }
    desk.asked.length = 0;
    await minute(page);
    await expect.poll(() => desk.asked).toContain('desk_get_watchlists_pin');
    await page.clock.runFor(300);
    await expect(page.locator('#deskLockScreen')).toBeHidden();
    await expect(rows(page)).toHaveCount(8);
  }
  desk.fail = [];

  // a second tab of the same browser saves; the first one follows
  const tab = await page.context().newPage();
  await tab.clock.setFixedTime(new Date(NOW));
  await session(tab, desk);
  await ready(tab, page.url());
  await tab.evaluate(() => simSave({ sym: 'ZZTAB', side: 'buy', qty: 1, mult: 1, entry: 5, note: '', snap: null }));
  await minute(page);
  await expect(page.locator('#simList')).toContainText('ZZTAB');
  await tab.close();

  // the PIN is changed elsewhere: this tab locks at once, whatever is open, having asked one door with the old one
  await page.locator('#simAddBtn').click();
  desk.pin = 'another'; desk.asked.length = 0;
  await page.evaluate(() => { liveDue(); dispatchEvent(new Event('online')); document.dispatchEvent(new Event('visibilitychange')); });   // a computer that wakes up: all at once
  await expect(page.locator('#deskLockScreen')).toBeVisible();
  await expect(page.locator('#deskLockMsg')).toContainText('no longer right');
  await expect(page.locator('#simList .sim-row')).toHaveCount(0);
  expect(desk.asked.filter((n) => /^desk_(get|sim|chat)/.test(n)).length, 'one miss at most').toBe(1);
  expect(errs).toEqual([]);
  await context.close();
});
