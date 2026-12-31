// Scenarios for Ask the desk (the table of all scenarios: docs/testing/scenarios.md).
// Shared fixtures and helpers: lib/desk.js. Scenario numbers never change, whichever file holds them.

import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { test, expect, AUTH_CREDENTIAL, NO_CREDENTIAL, blockRosterWrites, gotoDemo, liveBackendConfigured } from './lib/desk.js';

// ─────────────────────────────────────────────────────────────────────────────
// S15–S19 — Live desk assistant (memory + research + live data + advice + clear).
// Each makes a REAL desk-ask Claude tool-loop call (slow, nondeterministic, costs
// quota), so they are OPT-IN via RUN_ASSISTANT_TESTS in addition to the usual
// live + auth gates — never run in normal CI to keep it green and cheap.
// The ask form is also .lock-form, so all selectors are scoped to #askBody.
// ─────────────────────────────────────────────────────────────────────────────
async function unlockDesk(page) {
  await page.goto('./');
  // Enter the PIN ONLY when the login gate is actually showing. After a reload
  // the PIN persists in sessionStorage and the desk auto-authenticates — the page
  // then renders the Ask form, which is ALSO .lock-form. Filling the global
  // .lock-form selector there would type the PIN into the assistant box and submit
  // it (leaking the real PIN to Anthropic + desk_chat_memory). The login gate is
  // uniquely identifiable: its input is type=password inside #accountGrid.
  const gate = page.locator('#accountGrid .lock-form input.legacy-input[type="password"]');
  // wait until the desk has rendered EITHER state (locked gate or authed accounts)
  await page.locator('#accountGrid .lock-form input.legacy-input[type="password"], #accountGrid .hero-number')
    .first().waitFor({ timeout: 15000 });
  if (await gate.count()) {
    await gate.first().fill(AUTH_CREDENTIAL);
    await page.locator('#accountGrid .lock-form button').first().click();
  }
  await expect(page.locator('#accountGrid .hero-number').first()).toBeVisible({ timeout: 15000 });
  await expect(page.locator('#askBody form input.legacy-input')).toBeVisible({ timeout: 10000 });
}

async function askDesk(page, q) {
  await page.locator('#askBody form input.legacy-input').fill(q);
  await page.locator('#askBody form button[type="submit"]').click();
  await expect(page.locator('#askBody .ask-a').last()).toBeVisible({ timeout: 90000 });
}

/** The shared opening of S15–S19: skip unless live + opted in + credentialed, size the timeout, unlock the desk. */
async function assistantSession(page) {
  test.skip(!(await liveBackendConfigured(page)), 'demo-only: DESK_DB is empty');
  test.skip(!process.env.RUN_ASSISTANT_TESTS, 'assistant tests are opt-in (real Claude calls) — set RUN_ASSISTANT_TESTS=1');
  test.skip(!AUTH_CREDENTIAL, NO_CREDENTIAL);
  /* The config's 30s test timeout is shorter than ONE askDesk (its own wait is
     90s), so every one of these scenarios died on the clock before an answer
     could arrive, whatever the assistant did. Sized to the longest path, S15:
     unlockDesk (its waits sum to 40s) + askDesk (90s) + a second unlockDesk
     (40s) + the 10s replay check is 180s only if every wait runs to its limit,
     so a healthy run has headroom. Set here rather than per test because all
     five open with this session, and a sixth added later gets it for free. */
  test.setTimeout(180_000);
  await unlockDesk(page);
}

test('S15: assistant remembers across a reload (opt-in, live only)', async ({ page, renderWitness }) => {
  renderWitness();
  await assistantSession(page);
  await askDesk(page, 'Remember the codeword is HELIX. Reply with just: noted.');
  await unlockDesk(page); // fresh render → transcript replays from desk_chat_memory
  await expect(page.locator('#askBody .ask-thread')).toContainText(/HELIX/i, { timeout: 10000 });
});

test('S16: a research question renders an answer (opt-in, live only)', async ({ page, renderWitness }) => {
  renderWitness();
  await assistantSession(page);
  await askDesk(page, 'What was the most recent US CPI year-over-year figure? One sentence, name the source.');
  await expect(page.locator('#askBody .ask-a').last()).toBeVisible();
});

test('S17: an off-page ticker returns an answer via live data (opt-in, live only)', async ({ page, renderWitness }) => {
  renderWitness();
  await assistantSession(page);
  await askDesk(page, 'What is the current price of KO? One line.');
  await expect(page.locator('#askBody .ask-a').last()).toBeVisible();
});

test('S18: gives a directional view, not a refusal; disclaimer stays (opt-in, live only)', async ({ page, renderWitness }) => {
  renderWitness();
  await assistantSession(page);
  await askDesk(page, 'One-word lean on SPY right now: buy, sell, or hold?');
  await expect(page.locator('#askBody .lock-error')).toBeHidden();
  await expect(page.locator('#askBody .ai-disclaimer')).toContainText(/not financial advice/i);
});

test('S19: clear empties the conversation (opt-in, live only)', async ({ page, renderWitness }) => {
  renderWitness();
  await assistantSession(page);
  await askDesk(page, 'Reply with just: ok.');
  page.on('dialog', d => d.accept()); // the clear confirmation
  await page.locator('#askBody .ask-clear').click();
  await expect(page.locator('#askBody .ask-a')).toHaveCount(0, { timeout: 10000 });
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO 29 — Scheduled asks: the roster round-trips to the SERVER, and the
// guards that bound cost hold at the write boundary.
//
// The roster moved out of localStorage into desk_ask_schedule (desk_017) so
// pg_cron could fire it with the page shut — which makes `id` load-bearing in
// exactly the way the watchlist's `version` is (S30). The write is an
// upsert-by-id and the cron stamps `last_run_at` on those same rows, so a save
// that dropped the id would INSERT a duplicate and reset the timer, re-firing
// whatever was already answered today. Exercised against a stateful fake store,
// since the real refusal lives in the RPC.
// ─────────────────────────────────────────────────────────────────────────────
test('S29: the scheduled-ask roster round-trips by id, and the row cap holds', async ({ page, renderWitness }) => {
  renderWitness();
  await gotoDemo(page, '#askBody', 15000);

  // Demo has no backend to write to, so no roster control is offered at all.
  await expect(page.locator('.ask-sched-btn'), 'no ⏱ in demo').toHaveCount(0);

  await page.evaluate(() => {
    let seq = 1;
    window.__store = [];
    window.__writes = [];
    window.deskGetAskSchedule = async () => ({ ok: true, rows: window.__store.map(r => ({ ...r })) });
    window.deskSetAskSchedule = async (_pin, _seen, rows) => {
      window.__writes.push(JSON.parse(JSON.stringify(rows)));
      const next = [];
      for (const r of rows.slice(0, 10)) {
        if (!String(r.prompt || '').trim()) continue;
        const known = r.id != null && window.__store.some(s => s.id === r.id);
        const id = known ? r.id : seq++;
        const prev = window.__store.find(s => s.id === id);
        // The real RPC updates in place and never touches the timer.
        next.push({ ...r, id, lastRunAt: prev ? prev.lastRunAt : null, lastStatus: prev ? prev.lastStatus : null });
      }
      window.__store = next;
      return { ok: true, rows: next.length };
    };
    DESK.mode = 'live'; DESK.authed = true; renderAsk();
  });

  await expect(page.locator('.ask-sched-btn'), 'the ⏱ opens the roster in live mode').toHaveCount(1);
  await page.locator('.ask-sched-btn').click();
  await expect(page.locator('#askSchedBackdrop')).toBeVisible();
  await expect(page.locator('#askSchedList .lock-explain'), 'an empty roster says so').toHaveText(/Nothing scheduled/);

  await page.locator('#askSchedAdd').click();
  await expect(page.locator('.ask-sched-row')).toHaveCount(1);
  await page.locator('.ask-sched-q').fill('Summarise the market and my watchlist');

  // A daily row offers a clock; an at-the-hour cadence offers minutes only —
  // a clock there would let you set 08:00 and watch it fire at midnight.
  await expect(page.locator('.ask-sched-time'), 'daily gets a clock').toHaveCount(1);
  /* EVERY cadence the control offers, not one representative of each family:
     the two families are separated by a predicate (askAtTheHour) that names
     them individually, so a cadence dropped from it — "Every hour" is the easy
     one to lose — falls into the clock family unnoticed. The offered set is
     pinned too, so a cadence added later cannot escape this check. */
  const cadences = { hourly: 'min', h2: 'min', h3: 'min', h4: 'min', h6: 'min', h8: 'min', h12: 'min',
                     daily: 'time', weekdays: 'time' };
  expect(await page.locator('.ask-sched-cad option').evaluateAll(os => os.map(o => o.value)),
    'the cadence control offers exactly the cadences this scenario checks').toEqual(Object.keys(cadences));
  for (const [key, control] of Object.entries(cadences)) {
    await page.locator('.ask-sched-cad').selectOption(key);
    await expect(page.locator('.ask-sched-time'),
      control === 'time' ? `${key} gets a clock` : `${key} has no meaningful hour`)
      .toHaveCount(control === 'time' ? 1 : 0);
    await expect(page.locator('.ask-sched-min'),
      control === 'min' ? `${key} gets a minutes-past-the-hour picker` : `${key} has no minutes-only picker`)
      .toHaveCount(control === 'min' ? 1 : 0);
  }
  await page.locator('.ask-sched-cad').selectOption('daily');
  await page.locator('.ask-sched-time').fill('08:00');

  await page.locator('#askSchedSave').click();
  await expect(page.locator('#askSchedNote')).toHaveText('Saved');

  const first = await page.evaluate(() => ({
    stored: window.__store.length,
    id: window.__store[0].id,
    prompt: window.__store[0].prompt,
    cadence: window.__store[0].cadence,
    atHour: window.__store[0].atHour,
    sentId: window.__writes[0][0].id,
    drawn: askSched[0].id,
  }));
  expect(first.stored, 'the row reached the store').toBe(1);
  expect(first.prompt).toBe('Summarise the market and my watchlist');
  expect(first.cadence).toBe('daily');
  expect(first.atHour, '08:00 PT is what was set').toBe(8);
  expect(first.sentId, 'a brand-new row has no id to send').toBeNull();
  expect(first.drawn, 'the saved id is read back, or the next save inserts a twin').toBe(first.id);

  // A second save of the SAME row must carry its id back, not mint another.
  await page.locator('.ask-sched-q').fill('Summarise the market, my watchlist and the heatmap');
  await page.locator('#askSchedSave').click();
  await expect(page.locator('#askSchedNote')).toHaveText('Saved');
  const second = await page.evaluate(() => ({
    stored: window.__store.length,
    id: window.__store[0].id,
    sentId: window.__writes[1][0].id,
  }));
  expect(second.sentId, 'an existing row sends its id').toBe(first.id);
  expect(second.stored, 'an edit updates in place').toBe(1);
  expect(second.id, 'and keeps its identity, so its timer survives').toBe(first.id);

  // The 10-row cap is a cost guard: every firing is a real Claude tool loop.
  // Asserted on a DIRECT assignment, because that is where it has to hold —
  // not only when the rows came through the + button.
  await page.evaluate(() => {
    for (let i = 0; i < 30; i++) askSched.push(askSchedRow({ prompt: 'row ' + i, cadence: 'daily' }));
  });
  await page.locator('#askSchedSave').click();
  await expect(page.locator('#askSchedNote')).toHaveText('Saved');
  /* EXACTLY ten, off 31 rows: `<= 10` also passes a save that sent nothing.
     Only the wire is measured — the stand-in RPC above slices to ten itself, so
     the size of ITS store says nothing about the client. */
  const sent = await page.evaluate(() => window.__writes[2].length);
  expect(sent, 'the cap holds on the wire, not just server-side').toBe(10);

  // Closing with unsaved edits must not discard them silently — the first ✕
  // warns, the second obeys.
  await page.locator('.ask-sched-q').first().fill('an unsaved edit');
  await page.locator('#askSchedCloseBtn').click();
  await expect(page.locator('#askSchedBackdrop'), 'the first ✕ warns instead of discarding').toBeVisible();
  await expect(page.locator('#askSchedNote')).toHaveText(/Unsaved changes/);
  await page.locator('#askSchedCloseBtn').click();
  await expect(page.locator('#askSchedBackdrop')).toBeHidden();
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO 32 — Interrupting a question in flight (owner request 2026-08-01).
// The desk-ask tool loop can run to 12 tool calls, so "wait it out" is not an
// answer. Stop severs THIS TAB's wait only — the server run completes and its
// answer still reaches desk_chat_memory — so the two things that must hold are
// that the composer comes back immediately, and that the thread SAYS the answer
// is still coming. A silent stop would look like a lost question on reload.
// ─────────────────────────────────────────────────────────────────────────────
test('S32: a question can be interrupted, and the stop is not silent', async ({ page, renderWitness }) => {
  renderWitness();
  await gotoDemo(page, '#askBody', 15000);

  // Demo has no backend to ask, so no Stop should exist to press.
  await expect(page.locator('.ask-stop'), 'no Stop in demo — there is nothing in flight').toHaveCount(0);

  /* Forced live+authed with deskAsk replaced by a request that never settles on
     its own, so the ONLY way out is the abort — exactly the state the owner is
     in when a research question stalls. The stub honours the signal itself
     because that is the contract runAsk depends on. */
  await page.evaluate(() => {
    DESK.mode = 'live'; DESK.authed = true;
    sessionStorage.setItem('desk_pin', '0000');
    /* renderAsk holds the composer disabled until the stored conversation
       replays, so the history RPC is stubbed empty — otherwise this test waits
       on a real backend call it is not about. */
    window.deskChatHistory = () => Promise.resolve([]);
    window.deskAsk = (pin, q, ctx, signal) => new Promise((_res, rej) => {
      if (signal) signal.addEventListener('abort', () => {
        const e = new Error('aborted'); e.name = 'AbortError'; rej(e);
      });
    });
    renderAsk();
  });

  const form = page.locator('#askBody form');
  await form.locator('input.legacy-input').fill('what is SMH doing?');
  await expect(page.locator('.ask-stop'), 'Stop stays hidden until a question is in flight').toBeHidden();
  await form.locator('button[type=submit]').click();

  // In flight: Stop offered, and the composer is NOT taken away.
  await expect(page.locator('.ask-stop')).toBeVisible();
  await expect(page.locator('#askBody form button[type=submit]')).toHaveText('Asking…');
  await expect(page.locator('#askBody form input.legacy-input'),
    'the composer stays usable — someone reaching for Stop wants to retype').toBeEnabled();

  await page.locator('.ask-stop').click();

  // After the stop: composer restored, Stop gone, and the outcome is stated.
  await expect(page.locator('#askBody form button[type=submit]')).toHaveText('Ask');
  await expect(page.locator('.ask-stop')).toBeHidden();
  await expect(page.locator('#askBody form input.legacy-input')).toBeEnabled();
  const note = page.locator('.ask-a--stopped');
  await expect(note, 'a stop must say the answer is still coming').toHaveCount(1);
  await expect(note).toContainText(/still|appear|history|reload/i);
  /* A deliberate stop is not a failure: the red error line must stay hidden, or
     the owner reads their own action as a fault. */
  /* toBeHidden() also passes for an element that is not there, so the error
     line's existence is pinned first — a renamed class would otherwise turn
     this whole check into one that cannot fail. */
  await expect(page.locator('#askBody .lock-error'), 'the panel has its error line').toHaveCount(1);
  await expect(page.locator('#askBody .lock-error')).toBeHidden();
  await expect(page.locator('#askBody .lock-error')).toHaveText('');

  // And the panel is genuinely reusable, not wedged behind a stuck askBusy.
  const busy = await page.evaluate(() => askBusy);
  expect(busy, 'askBusy must clear on abort or the panel is dead').toBe(false);
});

test('S33: verify is armed per question and disarms itself after an answer', async ({ page, renderWitness }) => {
  renderWitness();
  await gotoDemo(page, '#askBody', 15000);

  // Demo has no backend, so there is no answer to check and no control to offer.
  await expect(page.locator('.ask-verify'), 'no verify toggle in demo').toHaveCount(0);

  /* Forced live+authed. deskAsk is stubbed to RECORD the verify argument it was
     handed and answer immediately — the toggle's whole job is what reaches the
     wire, so asserting on aria-pressed alone would pass even if the flag were
     never sent. */
  await page.evaluate(() => {
    DESK.mode = 'live'; DESK.authed = true;
    sessionStorage.setItem('desk_pin', '0000');
    window.deskChatHistory = () => Promise.resolve([]);
    window.__verifyArgs = [];
    window.__askFails = false;
    window.deskAsk = (pin, q, ctx, signal, verify) => {
      window.__verifyArgs.push(verify);
      return Promise.resolve(window.__askFails
        ? { ok: false, error: 'boom' }
        : { ok: true, answer: 'answered', sources: [] });
    };
    renderAsk();
  });

  const form = page.locator('#askBody form');
  const verify = page.locator('.ask-verify');
  const send = async (text) => {
    await form.locator('input.legacy-input').fill(text);
    await form.locator('button[type=submit]').click();
  };

  await expect(verify, 'off by default — the check costs quota').toHaveAttribute('aria-pressed', 'false');

  // Armed, then sent: the flag must actually reach deskAsk.
  await verify.click();
  await expect(verify).toHaveAttribute('aria-pressed', 'true');
  await send('is HOOD oversold?');
  await expect.poll(() => page.evaluate(() => window.__verifyArgs)).toEqual([true]);

  // Disarms itself once an answer lands, so the next question isn't billed for it.
  await expect(verify, 'auto-off after an answer').toHaveAttribute('aria-pressed', 'false');
  await send('and NVDA?');
  await expect.poll(() => page.evaluate(() => window.__verifyArgs),
    'the second question goes unverified — the reset is real, not cosmetic').toEqual([true, false]);

  /* A FAILED question keeps the arm. Nothing was checked, the owner is about to
     re-send, and dropping their choice in between is how it gets lost silently. */
  await page.evaluate(() => { window.__askFails = true; });
  await verify.click();
  await expect(verify).toHaveAttribute('aria-pressed', 'true');
  await send('third question');
  /* WAIT FOR THE FAILURE TO LAND before reading the arm. The toggle is already
     armed the instant Send is pressed, so a bare aria-pressed check right after
     the click passes at once — before deskAsk has rejected and before the code
     that could wrongly disarm has run — and cannot fail whatever the error path
     does. The request went out armed, and the panel is idle again with the
     error line showing: only then is the arm's fate settled. */
  await expect.poll(() => page.evaluate(() => window.__verifyArgs),
    'the failing question went out armed').toEqual([true, false, true]);
  await expect(page.locator('#askBody form button[type=submit]'), 'the failed question has finished')
    .toHaveText('Ask');
  await expect(page.locator('#askBody .lock-error'), 'and it surfaced as an error, not an answer')
    .toBeVisible();
  await expect(verify, 'an error must not disarm — no answer was ever checked')
    .toHaveAttribute('aria-pressed', 'true');
});

// ─────────────────────────────────────────────────────────────────────────────
// S59 — Ask the desk is OPEN to visitors (owner ruling 2026-10-04: "remove the PIN for
// ask the desk, keep it for accounts at the bottom"). With the desk LOCKED the composer is
// still there, and a question goes out with NO pin at all; the PIN adds what is private —
// the saved conversation and its Clear, Verify, ⏱ schedules and the ⚙ prompt editor. The
// server's gate (Origin + a daily cap, desk_020) is checked by tools/ask-gate-check.mjs,
// not here: a PR runner cannot reach Supabase.
// ─────────────────────────────────────────────────────────────────────────────
test('S59: Ask the desk takes a question without the PIN, and only the PIN adds the private parts', async ({ page, renderWitness }) => {
  renderWitness();
  await gotoDemo(page, '#askBody', 15000);

  // ── 1. live, desk LOCKED: the panel is the open one ───────────────────────────
  await page.evaluate(() => {
    DESK.mode = 'live'; DESK.authed = false;
    sessionStorage.removeItem('desk_pin');
    window.__realDeskAsk = deskAsk;
    window.__hist = []; window.__asks = []; window.__reply = null;
    window.deskChatHistory = (pin) => { window.__hist.push(pin); return Promise.resolve([]); };
    window.deskAsk = (pin, q, ctx, signal, verify) => {
      window.__asks.push({ pin, q, verify });
      return Promise.resolve(window.__reply || { ok: true, answer: 'open answer', sources: [] });
    };
    renderAsk();
  });
  const form = page.locator('#askBody form');
  const sysBtn = page.locator('#askBody button[aria-label="Edit the Ask-the-desk system prompt"]');
  await expect(page.locator('#askLamp'), 'a locked desk no longer locks the Ask panel').toHaveText('Live');
  await expect(form.locator('input.legacy-input'), 'the composer is offered with no PIN').toBeEnabled();
  await expect(page.locator('#askBody .ask-open-note'), 'and the panel says what an open question is').toContainText(/nothing is saved/i);
  for (const [sel, what] of [['.ask-verify', 'Verify (costs extra; the server ignores it for a visitor)'], ['.ask-sched-btn', '⏱ schedules (a PIN RPC)'], ['.ask-clear', 'Clear (wipes the saved conversation)']]) {
    await expect(page.locator('#askBody ' + sel), `no ${what} for a visitor`).toHaveCount(0);
  }
  await expect(sysBtn, 'no ⚙ prompt editor for a visitor').toHaveCount(0);
  expect(await page.evaluate(() => window.__hist), 'a visitor has no saved conversation, so none is requested (it is a PIN RPC)').toEqual([]);

  await form.locator('input.legacy-input').fill('how is NVDA doing?');
  await form.locator('button[type=submit]').click();
  await expect(page.locator('#askBody .ask-a').last()).toHaveText('open answer');
  const first = await page.evaluate(() => window.__asks);
  expect(first, 'the question went to deskAsk with NO pin, and unverified').toEqual([{ pin: null, q: 'how is NVDA doing?', verify: false }]);
  await expect(page.locator('#askBody .ask-clear'), 'an answer does not summon Clear: nothing was saved').toHaveCount(0);

  // the cap (or any refusal) is shown as the red line, the composer stays usable
  await page.evaluate(() => { window.__reply = { ok: false, error: 'Today’s open questions are used up — unlock the desk with its PIN, or try again tomorrow (Pacific time).' }; });
  await form.locator('input.legacy-input').fill('and AMD?');
  await form.locator('button[type=submit]').click();
  await expect(page.locator('#askBody .lock-error'), 'the daily cap is said out loud').toContainText(/used up/i);
  await expect(form.locator('input.legacy-input')).toBeEnabled();

  // a stopped open question does not promise a history it will never have
  await page.evaluate(() => {
    window.deskAsk = (pin, q, ctx, signal) => new Promise((_res, rej) => {
      signal.addEventListener('abort', () => { const e = new Error('aborted'); e.name = 'AbortError'; rej(e); });
    });
    renderAsk();
  });
  await form.locator('input.legacy-input').fill('a slow one');
  await form.locator('button[type=submit]').click();
  await page.locator('.ask-stop').click();
  const stopped = page.locator('.ask-a--stopped');
  await expect(stopped).toContainText(/not saved/i);
  await expect(stopped, 'and does not point at a history').not.toContainText(/history|reload/i);

  // ── 2. what actually goes on the wire: no pin KEY for a visitor, the PIN for the owner ──
  const bodies = [];
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
  await page.route('https://stub.invalid/functions/v1/desk-ask', async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    bodies.push(JSON.parse(req.postData() || '{}'));
    return route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: '{"ok":true,"answer":"x","sources":[]}' });
  });
  await page.evaluate(async () => {
    const real = DESK_DB.url;
    DESK_DB.url = 'https://stub.invalid';
    try {
      await window.__realDeskAsk(null, 'open q', { a: 1 }, undefined, true);
      await window.__realDeskAsk('', 'empty pin q', {}, undefined, false);
      await window.__realDeskAsk('0000', 'owner q', {}, undefined, true);
    } finally { DESK_DB.url = real; }
  });
  expect(bodies.map((b) => Object.keys(b)), 'a visitor\'s body carries no pin key at all; the owner\'s carries it first')
    .toEqual([['question', 'context', 'verify'], ['question', 'context', 'verify'], ['pin', 'question', 'context', 'verify']]);
  expect(bodies.map((b) => b.verify), 'verify is passed through as given (the server decides who may use it)').toEqual([true, false, true]);
  expect(bodies[2].pin, 'the owner\'s PIN is sent as typed').toBe('0000');

  // ── 3. the desk UNLOCKED: the same panel gains the private parts, and the PIN goes with the question ──
  await page.evaluate(() => {
    DESK.authed = true; sessionStorage.setItem('desk_pin', '0000');
    window.__hist = []; window.__asks = [];
    window.deskAsk = (pin, q, ctx, signal, verify) => { window.__asks.push({ pin, q, verify }); return Promise.resolve({ ok: true, answer: 'owner answer', sources: [] }); };
    renderAsk();
  });
  await expect(page.locator('#askBody .ask-open-note'), 'no open-visitor note once unlocked').toHaveCount(0);
  for (const sel of ['.ask-verify', '.ask-sched-btn', '.ask-clear']) await expect(page.locator('#askBody ' + sel), sel + ' appears with the PIN').toHaveCount(1);
  await expect(sysBtn, '⚙ appears with the PIN').toHaveCount(1);
  await expect.poll(() => page.evaluate(() => window.__hist), 'the saved conversation is requested with the PIN').toEqual(['0000']);
  await form.locator('input.legacy-input').fill('owner question');
  await form.locator('button[type=submit]').click();
  await expect(page.locator('#askBody .ask-a').last()).toHaveText('owner answer');
  expect((await page.evaluate(() => window.__asks))[0].pin, 'an unlocked question carries the PIN').toBe('0000');

  await page.evaluate(() => { sessionStorage.removeItem('desk_pin'); });
});

// ──────────────────────────────────────────────────────────────────
// S69 — the Ask panel's MODEL SWITCH (desk_021; owner request 2026-10-14). The owner chooses which
// of three models answers the desk (Haiku 5.5 / Sonnet 5.5 / Opus 5.5) from the Ask panel; the
// choice is a database row the server reads on every question. What this scenario holds the PAGE to:
//   * the switch is VISIBLE on a desk with no saved history (it once would have lived inside
//     .ask-toolbar, which is display:none while Clear is hidden — which is exactly that desk);
//   * the read has three outcomes and the control never shows a guess as a fact: unread, failed,
//     empty — nothing selected, every option disabled — and only a stored value selects anything;
//   * a refused save REVERTS the selection (it re-reads what the row says now), and a save claims
//     only that the setting moved — "Saved — applies from your next question", never "in use";
//   * the unread state is held BY THE GUARD, not by a stray `disabled` attribute: with the
//     attributes stripped the handler still sends nothing;
//   * the answer carries PROOF (the model the provider reported, and a fallback marker only when the
//     server named a source that was not the stored setting), and a visitor / locked desk sees none
//     of it even if a reply carries a model;
//   * the three declarations of the model list (the migration's CHECK, desk-ask's TIER_IDS, this
//     page's ASK_MODELS) are one list, in one order.
// The SERVER's side (which model is asked, precedence, admin-only proof, no caching) is
// tools/ask-gate-check.mjs, and the database's side (grants, denials, stamps) is
// tools/ask-model-tier-verify.sql — a PR runner can reach neither Supabase nor Anthropic.
// ──────────────────────────────────────────────────────────────────
test('S69: the owner switches which model answers Ask the desk — four honest states, a refused save reverts, "Saved" never says "in use", the answer names the model, a visitor sees none of it', async ({ page, renderWitness }) => {
  renderWitness();
  // On the iPhone project this scenario takes 15-20 s beside a Chromium file and 25-31 s beside another WebKit file, which is
  // what it runs beside since the suite was filed by panel: the 30s default left no room, and it ran out mid-click.
  test.setTimeout(90_000);

  // ── 0. one list in three files (read from the checkout, not from whatever a server serves) ──
  const root = fileURLToPath(new URL('../../../../', import.meta.url));
  const { checkParity, readRepo } = await import(pathToFileURL(join(root, 'tools/ask-model-parity.mjs')).href);
  const parity = checkParity(readRepo(root));
  expect(parity.problems, 'the model list is the same list, in the same order, in the migration, desk-ask and scripts/data.js').toEqual([]);
  expect(parity.lists.server, 'and it is the three the owner asked for, cheapest first').toEqual(['claude-haiku-5-5', 'claude-sonnet-5-5', 'claude-opus-5-5']);

  await gotoDemo(page, '#askBody', 15000);
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));

  const LABELS = ['Haiku 5.5', 'Sonnet 5.5', 'Opus 5.5'];
  const NONE = ['false', 'false', 'false'];
  const snap = () => page.evaluate(() => {
    const o = [...document.querySelectorAll('#askBody .ask-tier-opt')];
    const retry = document.querySelector('#askBody .ask-tier-retry');
    return {
      labels: o.map((b) => b.textContent), pressed: o.map((b) => b.getAttribute('aria-pressed')), disabled: o.map((b) => b.disabled),
      note: (document.querySelector('#askBody .ask-tier-note') || {}).textContent || '', retry: !!retry && !retry.hidden,
    };
  });
  const gets = () => page.evaluate(() => window.__calls.get.length);
  // how much of the Ask panel the owner can actually USE: the answers' own box, and whether the disclaimer is cut off by the panel's cap
  const room = () => page.evaluate(() => {
    const th = document.querySelector('#askBody .ask-thread');
    const panel = document.getElementById('askBody').closest('.panel');
    const disc = document.querySelector('#askBody .ai-disclaimer');
    return { thread: th ? th.clientHeight : -1, discClipped: Math.round(disc.getBoundingClientRect().bottom - panel.getBoundingClientRect().bottom) };
  });
  const sets = () => page.evaluate(() => window.__calls.set);
  const answerGet = (v, i = 0) => page.evaluate(([v, i]) => window.__getQ[i](v), [v, i]);
  const answerSet = (v) => page.evaluate((v) => window.__setQ.shift()(v), v);
  const pend = (what) => page.evaluate((w) => window[w].length, what);
  const ownerPanel = () => page.evaluate(() => {
    DESK.mode = 'live'; DESK.authed = true; sessionStorage.setItem('desk_pin', '0000');
    window.__getQ = []; window.__setQ = []; window.__calls = { get: [], set: [] };
    window.renderAsk();
  });

  // ── 1. live, desk UNLOCKED, NO saved history (the toolbar is hidden on exactly this desk) ──
  await page.evaluate(() => {
    window.__realGet = deskGetAskModel; window.__realSet = deskSetAskModel; window.__realAsk = deskAsk;
    window.__getQ = []; window.__setQ = []; window.__calls = { get: [], set: [] }; window.__askReply = null;
    window.deskChatHistory = () => Promise.resolve([]);
    window.deskGetAskModel = (pin) => { window.__calls.get.push(pin); return new Promise((resolve) => window.__getQ.push(resolve)); };
    window.deskSetAskModel = (pin, model) => { window.__calls.set.push({ pin, model }); return new Promise((resolve) => window.__setQ.push(resolve)); };
    window.deskAsk = () => Promise.resolve(window.__askReply || { ok: true, answer: 'the answer', sources: [] });
  });
  await ownerPanel();
  const tier = page.locator('#askBody .ask-tier');
  const opts = tier.locator('.ask-tier-opt');
  await expect(tier, 'the switch is drawn for an unlocked desk even with NO saved history').toBeVisible();
  await expect(page.locator('#askBody .ask-toolbar'), '(and that desk has no toolbar — the switch must not live in it)').toBeHidden();
  await expect(tier.locator('[role=group]'), 'a named group').toHaveAttribute('aria-label', 'Ask-the-desk model');
  await expect(tier.locator('[role=status]'), 'its note is announced').toHaveCount(1);
  await expect(tier, 'it says who it applies to').toContainText('Applies to every question, visitors included.');

  // A. UNREAD — nothing known: nothing selected, every option disabled, no default shown as if stored
  let s = await snap();
  expect(s.labels, 'the three models, cheapest first').toEqual(LABELS);
  expect([s.pressed, s.disabled, s.retry], 'unread: NOTHING selected, everything disabled').toEqual([NONE, [true, true, true], false]);
  expect(await gets(), 'one read, with the PIN').toBe(1);
  expect(await page.evaluate(() => window.__calls.get[0])).toBe('0000');
  await opts.nth(2).click({ force: true, timeout: 2000 }).catch(() => {});
  expect(await sets(), 'a click on a disabled option sends nothing').toEqual([]);
  // THE GUARD, not the attribute: strip every `disabled` and press them all — the unread control is still inert
  await page.evaluate(() => document.querySelectorAll('#askBody .ask-tier-opt').forEach((b) => { b.disabled = false; b.click(); }));
  expect(await sets(), 'with the disabled attributes REMOVED the handler still sends nothing: the guard holds the unread state').toEqual([]);

  // B. FAILED — refused or unreachable (also what the CI test credential gets): nothing selected, says why, can retry
  await answerGet({ ok: false });
  await expect(tier.locator('.ask-tier-note')).toContainText(/Could not read the model setting/i);
  s = await snap();
  expect([s.pressed, s.disabled, s.retry], 'failed: nothing selected, everything disabled, a way to try again').toEqual([NONE, [true, true, true], true]);
  expect(s.note, 'and it names the other possible cause (a PIN that is not the owner\'s)').toMatch(/not the owner/i);
  await expect(tier.locator('.ask-tier-retry'), 'the retry button is actually SHOWN (layout, not just the hidden flag)').toBeVisible();
  expect((await room()).discClipped, 'the failed state (a taller row: note + retry) does not push the panel\'s own footer out of its box').toBeLessThanOrEqual(0);
  await page.evaluate(() => { document.querySelectorAll('#askBody .ask-tier-opt').forEach((b) => { b.disabled = false; b.click(); }); });
  expect(await sets(), 'a failed switch is inert too').toEqual([]);

  // retry → EMPTY (the row is missing: the setting cannot be created from here)
  await tier.locator('.ask-tier-retry').click();
  expect(await gets(), 'Try again asks again').toBe(2);
  await page.evaluate(() => window.__getQ[1]({ ok: true, model: null }));
  await expect(tier.locator('.ask-tier-note')).toContainText(/built-in default/i);
  s = await snap();
  expect([s.pressed, s.disabled, s.retry], 'empty: nothing selected (the default is not drawn as stored), disabled, retry offered').toEqual([NONE, [true, true, true], true]);
  expect((await room()).discClipped, 'the empty state (the tallest note) does not push the panel\'s footer out of its box either').toBeLessThanOrEqual(0);

  // a stored value this page does not offer is a failed read, never guessed at
  await tier.locator('.ask-tier-retry').click();
  await page.evaluate(() => window.__getQ[2]({ ok: true, model: 'claude-fable-9' }));
  await expect(tier.locator('.ask-tier-note')).toContainText(/not one this page offers/i);
  s = await snap();
  expect([s.pressed, s.disabled], 'an unrecognised stored model selects nothing').toEqual([NONE, [true, true, true]]);

  // C. STORED — exactly one selected, all enabled
  await tier.locator('.ask-tier-retry').click();
  await page.evaluate(() => window.__getQ[3]({ ok: true, model: 'claude-sonnet-5-5' }));
  await expect(opts.nth(1)).toHaveAttribute('aria-pressed', 'true');
  await expect(opts.nth(1), 'Try again hid itself: focus went to the selected option, not to <body>').toBeFocused();
  s = await snap();
  expect([s.pressed, s.disabled, s.retry, s.note], 'stored: Sonnet selected, nothing else, all enabled, nothing to retry, no note').toEqual([['false', 'true', 'false'], [false, false, false], false, '']);
  await expect(tier.locator('.ask-tier-retry'), 'and the retry button is actually HIDDEN (a class that sets display must not outrank [hidden])').toBeHidden();

  // choosing what is already chosen, or something that is not a model, sends nothing
  await opts.nth(1).click();
  await page.evaluate(() => window.askTierWrite('0000', 'gpt-4'));
  await page.evaluate(() => window.askTierWrite('0000', ''));
  expect(await sets(), 'the already-selected model, an unknown id and an empty one are never written').toEqual([]);
  // ...and the click on the already-selected one armed nothing: a later repaint with focus on <body> must not pull focus onto it
  await page.evaluate(() => { document.activeElement.blur(); askTierSet({ note: 'x' }); askTierSet({ note: '' }); });
  await expect(opts.nth(1), 'a click that wrote nothing does not arm the focus return').not.toBeFocused();

  // ── 2. SAVE: claims only that the row moved; the selection follows what the SERVER stored ──
  await opts.nth(2).click();
  await expect.poll(() => pend('__setQ'), 'the write is sent').toBe(1);
  expect(await sets(), 'with the PIN and the model clicked').toEqual([{ pin: '0000', model: 'claude-opus-5-5' }]);
  s = await snap();
  expect([s.pressed, s.disabled, s.note], 'while saving: still on the STORED model, everything disabled').toEqual([['false', 'true', 'false'], [true, true, true], 'Saving…']);
  await answerSet({ ok: true, model: 'claude-opus-5-5' });
  await expect(opts.nth(2)).toHaveAttribute('aria-pressed', 'true');
  s = await snap();
  expect([s.pressed, s.disabled], 'saved: Opus selected, enabled again').toEqual([['false', 'false', 'true'], [false, false, false]]);
  expect(s.note, 'it says the setting moved and when it applies').toBe('Saved — applies from your next question.');
  expect(s.note, 'and NEVER that the model is in use (only the next answer can prove that)').not.toMatch(/in use|active|using|live|now/i);
  // the selection follows the model the server stored, not the one clicked
  await opts.nth(0).click();
  await expect.poll(() => pend('__setQ')).toBe(1);
  await answerSet({ ok: true, model: 'claude-sonnet-5-5' });
  await expect(opts.nth(1)).toHaveAttribute('aria-pressed', 'true');
  expect((await snap()).pressed, 'clicked Haiku, the server stored Sonnet: the control shows Sonnet').toEqual(['false', 'true', 'false']);
  // keyboard: focus + Enter chooses, like a click
  await opts.nth(2).focus();
  await page.keyboard.press('Enter');
  await expect.poll(() => pend('__setQ')).toBe(1);
  expect((await sets()).at(-1), 'Enter on a focused option sends it').toEqual({ pin: '0000', model: 'claude-opus-5-5' });
  await answerSet({ ok: true, model: 'claude-opus-5-5' });
  await expect(opts.nth(2)).toHaveAttribute('aria-pressed', 'true');
  await expect(opts.nth(2), 'every option was disabled while the save ran, which drops keyboard focus to <body>: it comes back to the option used (WCAG 2.4.3)').toBeFocused();

  // ── 3. a REFUSED save reverts the selection to what the row says now ──
  const getsBefore = await gets();
  await opts.nth(0).click();
  await expect.poll(() => pend('__setQ')).toBe(1);
  await answerSet({ ok: false });
  await expect.poll(() => gets(), 'a refusal re-reads the row (after a failed write the truth is unknown)').toBe(getsBefore + 1);
  s = await snap();
  expect([s.pressed, s.disabled], 'while it re-reads: nothing selected, disabled').toEqual([NONE, [true, true, true]]);
  await answerGet({ ok: true, model: 'claude-opus-5-5' }, getsBefore);
  await expect(opts.nth(2)).toHaveAttribute('aria-pressed', 'true');
  s = await snap();
  expect(s.pressed, 'reverted: Opus again — the screen says what the row says').toEqual(['false', 'false', 'true']);
  expect(s.note, 'and the refusal is said').toMatch(/^Not saved — the stored model is still Opus 5\.5\.$/);
  // refused, and the row turns out to have changed elsewhere: the control shows THAT
  await opts.nth(0).click();
  await expect.poll(() => pend('__setQ')).toBe(1);
  await answerSet({ ok: false, error: 'unknown model' });
  await expect.poll(() => gets()).toBe(getsBefore + 2);
  await answerGet({ ok: true, model: 'claude-sonnet-5-5' }, getsBefore + 1);
  await expect(opts.nth(1)).toHaveAttribute('aria-pressed', 'true');
  // refused, and the re-read fails too: nothing is claimed
  await opts.nth(2).click();
  await expect.poll(() => pend('__setQ')).toBe(1);
  await answerSet({ ok: false });
  await expect.poll(() => gets()).toBe(getsBefore + 3);
  await answerGet({ ok: false }, getsBefore + 2);
  await expect(tier.locator('.ask-tier-note')).toContainText(/Not saved\. Could not read/i);
  await expect(tier.locator('.ask-tier-retry'), 'refused and unreadable: focus lands on Try again — the one control left — not on <body>').toBeFocused();
  expect((await snap()).pressed, 'refused and unreadable: nothing selected').toEqual(NONE);

  // ── 3b. the same flow in an engine that keeps naming a control that became disabled as the ACTIVE element ──
  // Older Chromium (the sandbox's) drops focus to <body> the moment a focused button is disabled; current Chromium, WebKit and Firefox
  // keep reporting it until the next rendering update — CI failed the assertion above on three projects while a local run passed.
  // The focus return must not depend on which, so it is emulated here: while the used option is disabled, `document.activeElement` names it.
  await ownerPanel();
  await answerGet({ ok: true, model: 'claude-opus-5-5' });
  await expect(opts.nth(2)).toHaveAttribute('aria-pressed', 'true');
  await page.evaluate(() => {
    const real = Object.getOwnPropertyDescriptor(Document.prototype, 'activeElement').get;
    let stale = null;
    document.addEventListener('focusin', (e) => { stale = e.target; }, { capture: true });
    Object.defineProperty(document, 'activeElement', { configurable: true, get() {
      const r = real.call(document);
      return (!r || r === document.body) && stale && stale.isConnected && stale.disabled ? stale : r;
    } });
  });
  await opts.nth(0).click();
  await expect.poll(() => pend('__setQ')).toBe(1);
  expect(await page.evaluate(() => String(document.activeElement && document.activeElement.className)), '(precondition) the engine under test names the disabled option as active').toContain('ask-tier-opt');
  const gets3b = await gets();
  await answerSet({ ok: false });
  await expect.poll(() => gets()).toBe(gets3b + 1);
  await answerGet({ ok: false }, gets3b);
  await expect(tier.locator('.ask-tier-note')).toContainText(/Not saved\. Could not read/i);
  expect(await page.evaluate(() => { const a = Object.getOwnPropertyDescriptor(Document.prototype, 'activeElement').get.call(document); return String(a && a.className); }),
    'a disabled control that is still REPORTED as active does not stop the focus moving to Try again').toContain('ask-tier-retry');
  await page.evaluate(() => { delete document.activeElement; });

  // ── 4. a save in flight, then the panel is rebuilt (an unlock or refresh): the old reply lands nowhere ──
  await ownerPanel();
  await answerGet({ ok: true, model: 'claude-sonnet-5-5' });
  await expect(opts.nth(1)).toHaveAttribute('aria-pressed', 'true');
  await opts.nth(0).click();
  await expect.poll(() => pend('__setQ')).toBe(1);
  const getsBefore4 = await gets();
  await page.evaluate(() => window.renderAsk());                       // the panel is rebuilt: a new read begins
  expect((await snap()).pressed, 'the rebuilt panel starts unread').toEqual(NONE);
  expect(await gets(), 'the rebuilt panel asked the row (read #1)').toBe(getsBefore4 + 1);
  await answerSet({ ok: true, model: 'claude-haiku-5-5' });          // the OLD save replies now
  expect((await snap()).pressed, 'the superseded save claims nothing').toEqual(NONE);
  // Codex P2, PR #328: the rebuild's read can be answered BEFORE the write committed. It must not be the last word on a row
  // that has since moved — once the superseded write has settled, the panel asks the row again.
  await expect.poll(() => gets(), 'a superseded save that settled makes the panel read the row again (read #2)').toBe(getsBefore4 + 2);
  await answerGet({ ok: true, model: 'claude-sonnet-5-5' }, getsBefore4);      // read #1 lands LATE with the OLD value (it overtook the write)
  await page.waitForTimeout(150);
  expect((await snap()).pressed, 'the stale read is superseded by the re-read: it changes nothing, the switch is still not offered on the old model').toEqual(NONE);
  expect((await snap()).disabled, 'and stays disabled until the row has answered').toEqual([true, true, true]);
  await answerGet({ ok: true, model: 'claude-haiku-5-5' }, getsBefore4 + 1);   // read #2: the truth after the write
  await expect(opts.nth(0)).toHaveAttribute('aria-pressed', 'true');
  expect((await snap()).pressed, 'the screen says what the database says: the model that was saved').toEqual(['true', 'false', 'false']);
  // ...but a LOCK that supersedes a save leaves nothing to ask with and no panel to be wrong: its late reply reads nothing
  await opts.nth(2).click();
  await expect.poll(() => pend('__setQ')).toBe(1);
  const getsLock = await gets();
  await page.evaluate(() => { DESK.authed = false; sessionStorage.removeItem('desk_pin'); window.renderAsk(); });
  await answerSet({ ok: true, model: 'claude-opus-5-5' });
  await page.waitForTimeout(150);
  expect(await gets(), 'a save superseded by a Lock asks the database nothing').toBe(getsLock);
  expect(await page.evaluate(() => [askTier, askTierPaint]), 'and leaves no admin state or repaint hook behind').toEqual([{ phase: 'unread', stored: null, note: '' }, null]);
  await page.evaluate(() => { DESK.authed = true; sessionStorage.setItem('desk_pin', '0000'); window.__getQ = []; window.__calls.get = []; window.renderAsk(); });
  await answerGet({ ok: true, model: 'claude-opus-5-5' }, 0);
  await expect(opts.nth(2)).toHaveAttribute('aria-pressed', 'true');
  // ...and a DIFFERENT credential that unlocks before the save settles (Codex P2, PR #328, round 2: the CI test user is a valid
  // PIN the database refuses) must never be read with the OLD PIN: a late save recovers only for the session on screen NOW, and
  // only when that is the SAME credential that wrote. Otherwise the former owner's read would paint the production tier into a
  // panel whose own, denied, read was the truth.
  await opts.nth(0).click();                                                    // Haiku: a save by PIN 0000 is out
  await expect.poll(() => pend('__setQ')).toBe(1);
  await page.evaluate(() => {
    DESK.authed = false; sessionStorage.removeItem('desk_pin'); window.renderAsk();                  // locked...
    DESK.authed = true; sessionStorage.setItem('desk_pin', '1111');                                  // ...and another credential unlocks
    window.__getQ = []; window.__calls.get = []; window.renderAsk();                                 // its own read is out
  });
  expect(await page.evaluate(() => window.__calls.get), 'the new session reads with ITS OWN PIN').toEqual(['1111']);
  await answerSet({ ok: true, model: 'claude-haiku-5-5' });                      // the OLD save (PIN 0000) settles now
  await page.waitForTimeout(150);
  expect(await page.evaluate(() => window.__calls.get), 'the late save did not read with the former owner\'s PIN, nor with the new session\'s as its own').toEqual(['1111']);
  await answerGet({ ok: false }, 0);                                             // the new credential's own read: refused
  await expect(tier.locator('.ask-tier-note')).toContainText(/Could not read/i);
  expect((await snap()).pressed, 'the refused credential is shown nothing of the production tier').toEqual(NONE);
  expect((await snap()).disabled, '...and cannot choose').toEqual([true, true, true]);
  await page.evaluate(() => { sessionStorage.setItem('desk_pin', '0000'); window.__getQ = []; window.__calls.get = []; window.renderAsk(); });   // back to the owner
  await answerGet({ ok: true, model: 'claude-opus-5-5' }, 0);
  await expect(opts.nth(2)).toHaveAttribute('aria-pressed', 'true');
  // two reads in flight: the OLDER one landing last must not win
  await page.evaluate(() => { window.__getQ = []; window.__calls.get = []; window.renderAsk(); window.renderAsk(); });
  await answerGet({ ok: true, model: 'claude-sonnet-5-5' }, 1);
  await expect(opts.nth(1)).toHaveAttribute('aria-pressed', 'true');
  await answerGet({ ok: true, model: 'claude-haiku-5-5' }, 0);
  await page.waitForTimeout(150);
  expect((await snap()).pressed, 'a late reply from an older read changes nothing').toEqual(['false', 'true', 'false']);

  // ── 5. PROOF under an answer, and the owner told which model a failed question asked for ──
  const form = page.locator('#askBody form');
  const ask = async (reply, q) => {
    await page.evaluate((r) => { window.__askReply = r; }, reply);
    await form.locator('input.legacy-input').fill(q);
    await form.locator('button[type=submit]').click();
  };
  expect(await page.evaluate(() => ['claude-haiku-5-5', 'claude-opus-5-5-20261001', 'claude-sonnet-5-5-x', 'claude-haiku-5-50', 'claude-opus-5', '', null, undefined].map((x) => askModelLabel(x))),
    'a label is found by id, or by id plus a dash (the provider\'s dated ids); anything else is shown as given').toEqual(['Haiku 5.5', 'Opus 5.5', 'Sonnet 5.5', 'claude-haiku-5-50', 'claude-opus-5', '', '', '']);
  await ask({ ok: true, answer: 'a1', sources: [], model: 'claude-haiku-5-5-20261001', tierSource: 'row' }, 'one');
  await expect(page.locator('#askBody .ask-model').last()).toHaveText('Answered by Haiku 5.5');
  await expect(page.locator('#askBody .ask-model').last(), 'the title carries what the provider said and who chose').toHaveAttribute('title', /claude-haiku-5-5-20261001.*stored setting/);
  await ask({ ok: true, answer: 'a2', sources: [], model: 'claude-haiku-5-5', tierSource: 'default' }, 'two');
  await expect(page.locator('#askBody .ask-model').last()).toContainText(/Answered by Haiku 5\.5 · fallback/);
  await ask({ ok: true, answer: 'a3', sources: [], model: 'claude-sonnet-5-5', tierSource: 'override' }, 'three');
  await expect(page.locator('#askBody .ask-model').last()).toContainText(/Answered by Sonnet 5\.5 · fallback/);
  await ask({ ok: true, answer: 'a4', sources: [], model: 'claude-opus-5-5' }, 'four (an older server names no source)');
  await expect(page.locator('#askBody .ask-model').last(), 'no source named: the model is shown and nothing is claimed about a fallback').toHaveText('Answered by Opus 5.5');
  await ask({ ok: true, answer: 'a5', sources: [], model: 'claude-future-9', tierSource: 'row' }, 'five');
  await expect(page.locator('#askBody .ask-model').last(), 'an id the page does not know is shown as the provider said it').toHaveText('Answered by claude-future-9');
  await ask({ ok: true, answer: 'a6', sources: [] }, 'six (no model in the reply)');
  await expect(page.locator('#askBody .ask-a').last()).toHaveText('a6');
  await expect(page.locator('#askBody .ask-model'), 'no model in the reply, no proof line: still the five from before').toHaveCount(5);
  // The switch row's NOTE appearing or going changes its height, and on a stacked layout the thread gives that room back: a
  // thread scrolled to its newest line (the proof line!) must stay there, and one the owner scrolled UP to read must not move.
  const gap = () => page.evaluate(() => { const t = document.querySelector('#askBody .ask-thread'); return t.scrollHeight - t.scrollTop - t.clientHeight; });
  await page.evaluate(() => {
    const t = document.querySelector('#askBody .ask-thread');
    for (let i = 0; i < 60; i++) { const f = document.createElement('p'); f.className = 'filler69'; f.textContent = 'filler ' + i; t.appendChild(f); }
    t.scrollTop = t.scrollHeight;
  });
  expect(await gap(), 'precondition: the thread overflows and is scrolled to its newest line').toBeLessThan(4);
  await page.evaluate(() => askTierSet({ note: 'Saved — applies from your next question.' }));
  expect(await gap(), 'a note appearing under the switch keeps a thread that was at its end AT its end').toBeLessThan(4);
  await page.evaluate(() => askTierSet({ note: '' }));
  expect(await gap(), '...and so does the note going away').toBeLessThan(4);
  await page.evaluate(() => { document.querySelector('#askBody .ask-thread').scrollTop = 0; askTierSet({ note: 'x' }); });
  expect(await page.evaluate(() => document.querySelector('#askBody .ask-thread').scrollTop), 'a thread the owner scrolled up is left where it was').toBe(0);
  await page.evaluate(() => { askTierSet({ note: '' }); document.querySelectorAll('#askBody .filler69').forEach((f) => f.remove()); });
  // the owner's switch row lives INSIDE the stacked panel's fixed height budget: it must leave the answers room to be read.
  // Measured BEFORE the failed question below, whose red error line comes out of the same budget (at tablet width it takes a
  // further ~47px, and a 74px thread there is better than main's, which is 2px): the regressions this guards were 0px at 810
  // and 61px at 390; the fixed layout gives ~121 and ~191 with a healthy panel.
  const r = await room();
  expect(r.thread, 'with the switch drawn and answers in the thread, the thread keeps at least 90px (the stacked 420px cap once squeezed it to 0 at 810 and 61 at 390)').toBeGreaterThanOrEqual(90);
  expect(r.discClipped, 'and the footer is inside the panel').toBeLessThanOrEqual(0);
  await ask({ ok: false, error: 'model call failed (HTTP 400) — tools not supported', model: 'claude-haiku-5-5', tierSource: 'row' }, 'seven');
  await expect(page.locator('#askBody .lock-error'), 'a failed question tells the owner which tier it asked for').toContainText(/HTTP 400.*\(model: Haiku 5\.5\)/);
  expect((await room()).discClipped, 'and with the error line showing the footer is still inside the panel').toBeLessThanOrEqual(0);
  // the owner's error line now carries the PROVIDER's words, which can be one long unbroken path: it wraps inside the panel (ui-tester round 3, N3)
  await ask({ ok: false, error: 'model call failed (HTTP 400) — messages.3.content.0.web_search_tool_result.content.0.encrypted_content: Invalid signature', model: 'claude-haiku-5-5', tierSource: 'row' }, 'eight (an unbroken provider path)');
  await expect(page.locator('#askBody .lock-error')).toContainText('encrypted_content');
  expect(await page.evaluate(() => { const e = document.querySelector('#askBody .lock-error'); return { clipped: e.scrollWidth > e.clientWidth + 1, pageScroll: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1 }; }),
    'a long unbroken provider path wraps: no clipped text, no sideways page scroll').toEqual({ clipped: false, pageScroll: false });

  // ── 6. the same panel for everyone else: nothing, even when a reply carries a model ──
  const gcount = await gets();
  await page.evaluate(() => { DESK.authed = false; sessionStorage.removeItem('desk_pin'); window.renderAsk(); });
  await expect(page.locator('#askBody .ask-tier'), 'a visitor (locked desk) has no switch').toHaveCount(0);
  expect(await gets(), 'and it asked the database for nothing').toBe(gcount);
  await page.evaluate(() => { window.__askReply = { ok: true, answer: 'open answer', sources: [], model: 'claude-opus-5-5', tierSource: 'row' }; });
  await form.locator('input.legacy-input').fill('open question');
  await form.locator('button[type=submit]').click();
  await expect(page.locator('#askBody .ask-a').last()).toHaveText('open answer');
  await expect(page.locator('#askBody .ask-model'), 'a reply that carries a model to a visitor renders no proof line').toHaveCount(0);
  await ask({ ok: false, error: 'model call failed (HTTP 400)', model: 'claude-haiku-5-5', tierSource: 'row' }, 'a failed open question');
  await expect(page.locator('#askBody .lock-error'), 'a failed question shows a visitor the error').toContainText('model call failed (HTTP 400)');
  await expect(page.locator('#askBody .lock-error'), 'and never the model it asked for (that tag is the owner\'s)').not.toContainText('(model:');
  // Lock while a read is still in flight: the late reply lands nowhere, and the panel holds no admin state
  await page.evaluate(() => { DESK.authed = true; sessionStorage.setItem('desk_pin', '0000'); window.__getQ = []; window.__calls.get = []; window.renderAsk(); });
  expect(await pend('__getQ'), 'an unlocked render has a read in flight').toBe(1);
  await page.evaluate(() => { DESK.authed = false; sessionStorage.removeItem('desk_pin'); window.renderAsk(); });
  await page.evaluate(() => window.__getQ[0]({ ok: true, model: 'claude-opus-5-5' }));
  await page.waitForTimeout(100);
  expect(await page.evaluate(() => [askTier, askTierPaint]), 'a reply that lands after Lock changes nothing and no repaint hook is left pointing at the old panel')
    .toEqual([{ phase: 'unread', stored: null, note: '' }, null]);
  // unlocking again starts from UNREAD: nothing of the earlier owner session is kept
  await page.evaluate(() => { DESK.authed = true; sessionStorage.setItem('desk_pin', '0000'); window.__getQ = []; window.__calls.get = []; window.renderAsk(); });
  expect((await snap()).pressed, 'a re-unlocked desk starts unread (Lock left nothing behind)').toEqual(NONE);
  expect(await gets(), 'and reads afresh').toBe(1);
  // demo has no live assistant: no switch
  await page.evaluate(() => { DESK.mode = 'demo'; window.renderAsk(); });
  await expect(page.locator('#askBody .ask-tier')).toHaveCount(0);
  await page.evaluate(() => { DESK.mode = 'live'; });

  // ── 7. what the REAL wrappers put on the wire ──
  const calls = [];
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
  let mode = 'ok';
  await page.route('https://stub.invalid/rest/v1/rpc/*', async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const fn = new URL(req.url()).pathname.split('/').pop();
    calls.push([fn, JSON.parse(req.postData() || '{}')]);
    if (mode === 'down') return route.fulfill({ status: 503, headers: cors, contentType: 'application/json', body: '{}' });
    const body = mode === 'empty' ? { ok: true, model: null } : mode === 'refused' ? { ok: false } : { ok: true, model: 'claude-opus-5-5', updatedAt: '2026-10-14T00:00:00Z' };
    return route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify(body) });
  });
  const wire = await page.evaluate(async () => {
    const real = DESK_DB.url;
    DESK_DB.url = 'https://stub.invalid';
    try {
      const out = {};
      out.get = await window.__realGet('0000');
      out.set = await window.__realSet('0000', 'claude-sonnet-5-5');
      return out;
    } finally { DESK_DB.url = real; }
  });
  expect(calls, 'the right functions, with the PIN and the argument named as the database names it').toEqual([
    ['desk_get_ask_model', { pin: '0000' }],
    ['desk_set_ask_model', { pin: '0000', new_model: 'claude-sonnet-5-5' }],
  ]);
  expect(wire.get, 'a stored model passes through').toMatchObject({ ok: true, model: 'claude-opus-5-5' });
  for (const [m, want] of [['empty', { ok: true, model: null }], ['refused', { ok: false }], ['down', { ok: false }]]) {
    mode = m;
    const got = await page.evaluate(async () => {
      const real = DESK_DB.url; DESK_DB.url = 'https://stub.invalid';
      try { return await window.__realGet('0000'); } finally { DESK_DB.url = real; }
    });
    expect(got, `the read answers ${JSON.stringify(want)} when the database says ${m} (empty is NOT a refusal)`).toEqual(want);
  }
  // the seam between the server and the proof line: the REAL deskAsk hands the owner's `model` and `tierSource` through whole,
  // for an answer and for a provider failure alike (a rewrite that rebuilt the result would drop them with everything else green)
  let askReply = null;
  await page.route('https://stub.invalid/functions/v1/desk-ask', async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    return route.fulfill({ status: askReply.status, headers: cors, contentType: 'application/json', body: JSON.stringify(askReply.json) });
  });
  for (const [status, json] of [
    [200, { ok: true, answer: 'a', sources: [], model: 'claude-opus-5-5-20261001', tierSource: 'row' }],
    [502, { ok: false, error: 'model call failed (HTTP 400)', model: 'claude-haiku-5-5', tierSource: 'default' }],
  ]) {
    askReply = { status, json };
    const got = await page.evaluate(async () => {
      const real = DESK_DB.url; DESK_DB.url = 'https://stub.invalid';
      try { return await window.__realAsk('0000', 'q', {}, undefined, false); } finally { DESK_DB.url = real; }
    });
    expect(got, `the real deskAsk returns the ${status} body whole: \`model\` and \`tierSource\` survive`).toEqual(json);
  }

  // ── 8. it fits: nothing runs past the panel, no label is cut (phone width included) ──
  await ownerPanel();
  await answerGet({ ok: true, model: 'claude-sonnet-5-5' });
  await expect(opts.nth(1)).toHaveAttribute('aria-pressed', 'true');
  const fit = await page.evaluate(() => {
    const box = document.getElementById('askBody').getBoundingClientRect();
    const t = document.querySelector('#askBody .ask-tier').getBoundingClientRect();
    const o = [...document.querySelectorAll('#askBody .ask-tier-opt')];
    return {
      insideX: t.left >= box.left - 1 && t.right <= box.right + 1,
      clipped: o.filter((b) => b.scrollWidth > b.clientWidth).map((b) => b.textContent),
      tall: o.map((b) => Math.round(b.getBoundingClientRect().height)),
      pageScroll: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
    };
  });
  expect(fit.insideX, 'the switch sits inside the Ask panel').toBe(true);
  expect(fit.clipped, 'no label is cut').toEqual([]);
  expect(Math.min(...fit.tall), 'each option is a usable tap target').toBeGreaterThanOrEqual(30);
  if (await page.evaluate(() => matchMedia('(hover: none)').matches)) {
    expect(Math.min(...fit.tall), 'on a touch screen (a mis-tap rewrites the model for every question) it is as tall as the buttons beside it').toBeGreaterThanOrEqual(40);
  }
  expect(fit.pageScroll, 'the page does not scroll sideways because of it').toBe(false);
  // an enabled, unchosen option answers a pointer like the span controls beside it do (where there is a pointer to answer)
  if (await page.evaluate(() => matchMedia('(hover: hover)').matches)) {
    const bg = (i) => opts.nth(i).evaluate((b) => getComputedStyle(b).backgroundColor);
    const [rest0, rest1] = [await bg(0), await bg(1)];
    await opts.nth(0).hover();
    expect(await bg(0), 'an enabled option that is not the chosen one is tinted under the pointer').not.toBe(rest0);
    await opts.nth(1).hover();
    expect(await bg(1), 'the chosen option keeps its own colour under the pointer').toBe(rest1);
    await page.mouse.move(0, 0);
  }
  // Windows High Contrast drops author colours: the chosen model must still differ from the others (it says which model answers every question)
  await page.emulateMedia({ forcedColors: 'active' });
  if (await page.evaluate(() => matchMedia('(forced-colors: active)').matches)) {
    expect(await page.evaluate(() => [...document.querySelectorAll('#askBody .ask-tier-opt')].map((b) => getComputedStyle(b).textDecorationLine)),
      'in forced colours the chosen model is underlined and the others are not').toEqual(['none', 'underline', 'none']);
  }
  await page.emulateMedia({ forcedColors: 'none' });

  // ── 9. the live sweeps (S3, NAV, CTRL) click every control on an authenticated desk: none may be able to move the PRODUCTION tier ──
  // The shared helper answers a write of the model with a refusal and counts it apart from the roster writes (it is what stands
  // between a sweep and the model every visitor is answered by if the credential it runs with were ever an admin's).
  const guard = await blockRosterWrites(page);
  const refused = await page.evaluate(() => fetch('/rest/v1/rpc/desk_set_ask_model', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pin: 'x', new_model: 'claude-haiku-5-5' }) }).then((r) => r.json()));
  expect([guard.tierWrites, guard.count, refused], 'a write of the model tier is intercepted and refused, and not counted as a roster write').toEqual([1, 0, { ok: false }]);
  // …and the same for the owner's global settings the test PIN could write before desk_024: the ⚙ prompt and the ⏱ schedule
  const ownerRefused = await page.evaluate(() => Promise.all([['desk_save_system_prompt', { pin: 'x', seen_content: '', new_content: 'PROBE' }], ['desk_save_ask_schedule', { pin: 'x', seen_rows: [], new_rows: [] }]]
    .map(([rpc, body]) => fetch(`/rest/v1/rpc/${rpc}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json()))));
  expect([guard.ownerWrites, guard.tierWrites, guard.count, ownerRefused], 'a write of the system prompt or the schedule is intercepted, refused and counted apart').toEqual([2, 1, 0, [{ ok: false }, { ok: false }]]);

  // tidy: put the real functions back
  await page.evaluate(() => { DESK.mode = 'demo'; DESK.authed = false; sessionStorage.removeItem('desk_pin'); window.deskGetAskModel = window.__realGet; window.deskSetAskModel = window.__realSet; window.deskAsk = window.__realAsk; });
  expect(errs, 'no page errors through any of it').toEqual([]);
});

// ─────────────────────────────────────────────────────────────────────────────
// S70 — the sources under an answer are COLLAPSED (owner 2026-10-14, looking at six CPI headline links under
// one answer: "How do I get rid of all these?" — then "Collapse them"). Each answer that cites the web gets ONE
// muted "Sources (N)" line, a native <details> drawn CLOSED, in the same way for an answer that has just arrived and
// for one replayed from the saved conversation. N counts the links actually drawn; a link that is not http(s) is
// still never drawn. Opening it must not push the links out of the thread or scroll the page.
// ─────────────────────────────────────────────────────────────────────────────
test('S70: the sources under an answer sit behind one "Sources (N)" line, closed until it is opened — a new answer and a replayed one alike', async ({ page, renderWitness }) => {
  renderWitness();
  // 7 s on the iPhone project alone, over 30 s (the default budget) when the tablet project is still running beside it:
  // the two are both WebKit, each capped at one worker, and on a slower runner the tablet's files outlast desktop and
  // mobile-chrome together, so the iPhone's start beside them (PR #432's run: S69 1.0 min for 14 s, this one timed out twice).
  test.setTimeout(90_000);
  await gotoDemo(page, '#askBody', 15000);
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));

  // Seven sources; of the FIRST SIX (the page draws no more) two are not http(s), so four links are drawn and N is 4.
  const SRC = [
    { title: 'September CPI Report: What the Inflation Data Is Expected to Show', url: 'https://example.com/a' },
    { title: 'Consumer inflation rose faster than expected', url: 'https://example.com/b' },
    { title: 'a script link', url: 'javascript:alert(1)' },
    { url: 'http://example.com/untitled' },
    { title: 'Bureau of Labor Statistics', url: 'https://example.com/e' },
    { title: 'a data link', url: 'data:text/html,x' },
    { title: 'beyond the sixth', url: 'https://example.com/g' },
  ];
  await page.evaluate((src) => {
    window.__real = { ask: deskAsk, hist: deskChatHistory, get: deskGetAskModel, set: deskSetAskModel };
    window.__src = src; window.__n = 0;
    window.deskChatHistory = () => Promise.resolve([]);
    window.deskGetAskModel = () => Promise.resolve({ ok: true, model: 'claude-haiku-5-5' });
    window.deskSetAskModel = () => Promise.resolve({ ok: false });
    window.deskAsk = () => Promise.resolve({ ok: true, answer: 'answer ' + (++window.__n) + ' — ' + 'a long line of reasoning that fills the thread. '.repeat(3), sources: window.__src });
    DESK.mode = 'live'; DESK.authed = false; sessionStorage.removeItem('desk_pin');
    renderAsk();
  }, SRC);

  const thread = page.locator('#askBody .ask-thread');
  const foot = page.locator('#askBody .ask-thread details.ask-sources');
  const form = page.locator('#askBody form');
  const ask = async (q) => {
    await form.locator('input.legacy-input').fill(q);
    await form.locator('button[type=submit]').click();
  };
  const state = () => page.evaluate(() => [...document.querySelectorAll('#askBody .ask-thread details.ask-sources')].map((d) => ({
    open: d.open, summary: d.querySelector(':scope > summary').textContent, links: [...d.querySelectorAll('a')].map((a) => ({ text: a.textContent, href: a.getAttribute('href'), target: a.target, rel: a.rel })),
    height: Math.round(d.getBoundingClientRect().height),
  })));

  // ── 1. a NEW answer (an open visitor's, so no saved history is involved): one closed line, four links behind it ──
  await ask('inflation today?');
  await expect(page.locator('#askBody .ask-a').last()).toContainText('answer 1');
  await expect(foot, 'ONE sources footer, a <details> (not a row of links)').toHaveCount(1);
  let [s] = await state();
  expect(s.open, 'drawn CLOSED').toBe(false);
  expect(s.summary, 'the line says how many links are drawn (4), not how many were sent (7) or looked at (6)').toBe('Sources (4)');
  expect(s.links.map((l) => l.href), 'every http(s) link is there; the javascript:/data: ones and the seventh are not').toEqual(['https://example.com/a', 'https://example.com/b', 'http://example.com/untitled', 'https://example.com/e']);
  expect(s.links.map((l) => l.text)[2], 'a source with no title reads as its URL').toBe('http://example.com/untitled');
  expect(s.links.every((l) => l.target === '_blank' && /noopener/.test(l.rel) && /noreferrer/.test(l.rel)), 'and each opens in a new tab without the opener').toBe(true);
  for (const a of await foot.locator('a').all()) await expect(a, 'no link is on screen while it is closed').toBeHidden();
  expect(s.height, 'the closed footer is one short line').toBeLessThan(44);
  const quiet = await page.evaluate(() => {
    const sum = document.querySelector('#askBody details.ask-sources > summary');
    const probe = (v) => { const p = document.createElement('span'); p.style.color = `var(${v})`; document.body.appendChild(p); const c = getComputedStyle(p).color; p.remove(); return c; };
    const c = getComputedStyle(sum).color;
    return { muted: c === probe('--color-text-secondary'), accent: c === probe('--color-accent'), gain: c === probe('--color-gain'), loss: c === probe('--color-loss'), cursor: getComputedStyle(sum).cursor };
  });
  expect(quiet, 'the line is muted text — not the accent the links wear, and never the P&L green/red — and invites a click').toEqual({ muted: true, accent: false, gain: false, loss: false, cursor: 'pointer' });

  // ── 2. a click opens it, a second closes it; the keyboard does the same (Enter and Space) ──
  const summary = foot.first().locator('> summary');
  await summary.click();
  [s] = await state();
  expect(s.open, 'a click opens it').toBe(true);
  for (const a of await foot.locator('a').all()) await expect(a, 'and now the links are on screen').toBeVisible();
  expect(s.height, 'open it is taller than the closed line').toBeGreaterThan(44);
  await summary.click();
  expect((await state())[0].open, 'a second click closes it again').toBe(false);
  await summary.focus();
  await page.keyboard.press('Enter');
  expect((await state())[0].open, 'Enter opens it').toBe(true);
  await page.keyboard.press('Space');
  expect((await state())[0].open, 'Space closes it').toBe(false);

  // ── 3. every NEW answer is drawn closed, whatever the owner did with the one above ──
  await summary.click();   // leave the first one OPEN
  await ask('and core CPI?');
  await expect(page.locator('#askBody .ask-a').last()).toContainText('answer 2');
  expect((await state()).map((x) => x.open), 'the older one stays as the owner left it; the new one is closed').toEqual([true, false]);

  // ── 4. opening the newest one at the foot of a full thread keeps the "Sources" line on screen INSIDE the thread (and its links too,
  //      when the thread is tall enough for them), and does not scroll the page. Run as the OWNER: the stacked Ask panel gives a
  //      visitor's thread almost no height at 810px, a layout limit older than this change and not what this step checks. ──
  await page.evaluate(() => { DESK.authed = true; sessionStorage.setItem('desk_pin', '0000'); renderAsk(); });
  await expect(form.locator('input.legacy-input')).toBeEnabled();
  for (let i = 3; i <= 7; i++) { await ask('question ' + i); await expect(page.locator('#askBody .ask-a').last()).toContainText('answer ' + i); }
  const last = foot.last();
  const scrollable = await thread.evaluate((t) => t.scrollHeight > t.clientHeight + 4);
  expect(scrollable, 'five answers fill the thread, so it is a scroller').toBe(true);
  const measure = () => page.evaluate(() => {
    const th = document.querySelector('#askBody .ask-thread'), t = th.getBoundingClientRect();
    const d = [...document.querySelectorAll('#askBody details.ask-sources')].pop();
    const sum = d.querySelector(':scope > summary').getBoundingClientRect(), a = [...d.querySelectorAll('a')].pop().getBoundingClientRect();
    return { tall: d.getBoundingClientRect().height > th.clientHeight, linkBelow: Math.round(a.bottom - t.bottom), summaryAbove: Math.round(t.top - sum.top), summaryBelow: Math.round(sum.bottom - t.bottom) };
  });
  const y0 = await page.evaluate(() => Math.round(window.scrollY));
  /* The page moves the opened list into the thread from the <details>'s `toggle` event, which the browser fires a task AFTER
     the click returns. Wait for that event before measuring (the page's own listener was added first, so it has run by then):
     measuring in the same breath raced it and failed about one run in eight. */
  const openSources = async () => {
    const toggled = last.evaluate((d) => new Promise((done) => {
      const heard = () => { if (d.open) { d.removeEventListener('toggle', heard); done(); } };
      d.addEventListener('toggle', heard);
    }));
    await last.locator('> summary').click();
    await toggled;
  };
  await openSources();
  await expect(last.locator('a').last()).toBeAttached();
  const fit = await measure();
  expect(fit.summaryAbove, 'the "Sources" line is not pushed above the thread\'s top').toBeLessThanOrEqual(1);
  expect(fit.summaryBelow, 'nor left below its bottom').toBeLessThanOrEqual(1);
  if (!fit.tall) expect(fit.linkBelow, 'and, with room for them, the last link is inside the thread too').toBeLessThanOrEqual(1);
  expect(await page.evaluate(() => Math.round(window.scrollY)), 'the PAGE did not move').toBe(y0);

  // ...and again with a thread TOO SHORT for the whole list (forced, so every width takes this path): the line stays in view, the links scroll
  await last.locator('> summary').click();
  await thread.evaluate((t) => { t.style.flex = 'none'; t.style.height = '60px'; t.style.maxHeight = '60px'; t.scrollTop = t.scrollHeight; });
  await openSources();
  await expect(last.locator('a').last()).toBeAttached();
  const tall = await measure();
  expect(tall.tall, 'the open list is now taller than its thread').toBe(true);
  expect(tall.summaryAbove, 'the "Sources" line is still not above the top of the thread').toBeLessThanOrEqual(1);
  expect(tall.summaryBelow, 'nor below its bottom').toBeLessThanOrEqual(1);
  expect(await page.evaluate(() => Math.round(window.scrollY)), 'the PAGE still did not move').toBe(y0);
  await thread.evaluate((t) => { t.style.flex = ''; t.style.height = ''; t.style.maxHeight = ''; });

  // ── 5. a REPLAYED answer (the owner's saved conversation) is closed too; no links, or none that are safe, draws no line at all ──
  await page.evaluate(() => {
    window.deskChatHistory = () => Promise.resolve([
      { id: 1, question: 'q1', answer: 'saved answer one', sources: window.__src, origin: 'typed', created_at: '2026-10-14T17:34:14Z' },
      { id: 2, question: 'q2', answer: 'saved answer two', sources: [], origin: 'typed', created_at: '2026-10-14T17:35:14Z' },
      { id: 3, question: 'q3', answer: 'saved answer three', sources: [{ title: 'unsafe', url: 'javascript:alert(1)' }], origin: 'scheduled', created_at: '2026-10-14T17:36:14Z' },
    ]);
    renderAsk();
  });
  await expect(page.locator('#askBody .ask-a'), 'all three saved answers are replayed').toHaveCount(3);
  const replay = await state();
  expect(replay.length, 'only the answer with a drawable link gets a footer').toBe(1);
  expect([replay[0].open, replay[0].summary], 'drawn closed, counting what is drawn').toEqual([false, 'Sources (4)']);
  await foot.first().locator('> summary').click();
  expect((await state())[0].open, 'and it opens like the others').toBe(true);

  // tidy: put the real functions back
  await page.evaluate(() => { DESK.mode = 'demo'; DESK.authed = false; sessionStorage.removeItem('desk_pin'); window.deskAsk = window.__real.ask; window.deskChatHistory = window.__real.hist; window.deskGetAskModel = window.__real.get; window.deskSetAskModel = window.__real.set; });
  expect(errs, 'no page errors through any of it').toEqual([]);
});

// ─────────────────────────────────────────────────────────────────�
// S72 — a REPLAYED answer names the model that gave it (desk_022, owner 2026-10-15: "apply desk_022"). Until then the
// panel printed `Answered by Haiku 5.5` under an answer AS IT ARRIVED, but a saved one replayed after a reload showed
// nothing, because the history RPC never returned `model`. It now does — for the owner's PIN only, and only for a real
// provider id (the morning Routine's rows are null) — and the replay draws the SAME line, in the same place (answer,
// proof, sources). No tierSource is stored, so a replayed line can never claim a fallback.
// ─────────────────────────────────────────────────────────────────�
test('S72: a replayed answer says which model gave it — the same line as a live one, none where the server sent no model, none for a locked desk', async ({ page, renderWitness }) => {
  renderWitness();
  await gotoDemo(page, '#askBody', 15000);
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));

  const when = (m) => `2026-10-14T17:${String(m).padStart(2, '0')}:14Z`;
  const ROWS = [
    { id: 1, question: 'q-haiku',   answer: 'a1', sources: [{ title: 'one source', url: 'https://example.com/a' }], origin: 'typed',     model: 'claude-haiku-5-5-20260301', created_at: when(30) },
    { id: 2, question: 'q-routine', answer: 'a2', sources: [], origin: 'scheduled', model: null,                        created_at: when(31) },
    { id: 3, question: 'q-opus',    answer: 'a3', sources: [], origin: 'scheduled', model: 'claude-opus-5-5',           created_at: when(32) },
    { id: 4, question: 'q-future',  answer: 'a4', sources: [], origin: 'typed',     model: 'claude-future-9',           created_at: when(33) },
    { id: 5, question: 'q-nokey',   answer: 'a5', sources: [], origin: 'typed',                                        created_at: when(34) },   // an older server: no `model` key at all
    { id: 6, question: 'q-number',  answer: 'a6', sources: [], origin: 'typed',     model: 123,                         created_at: when(35) },   // not a string: nothing to print
    { id: 7, question: 'q-empty',   answer: 'a7', sources: [], origin: 'typed',     model: '',                          created_at: when(36) },
  ];
  await page.evaluate((rows) => {
    window.__real = { ask: deskAsk, hist: deskChatHistory, get: deskGetAskModel, set: deskSetAskModel };
    window.__rows = rows; window.__calls = 0;
    window.deskChatHistory = () => { window.__calls++; return Promise.resolve(window.__rows); };
    window.deskGetAskModel = () => Promise.resolve({ ok: true, model: 'claude-haiku-5-5' });
    window.deskSetAskModel = () => Promise.resolve({ ok: false });
    window.deskAsk = () => Promise.resolve({ ok: false, error: 'not used' });
    DESK.mode = 'live';
  }, ROWS);

  const shape = () => page.evaluate(() => {
    const th = document.querySelector('#askBody .ask-thread'), out = [];
    let cur = null;
    for (const c of th.children) {
      if (c.matches('p.ask-q')) { cur = { q: c.textContent, kinds: [] }; out.push(cur); }
      else if (cur) cur.kinds.push(c.matches('p.ask-a') ? 'a' : c.matches('p.ask-when') ? 'when' : c.matches('p.ask-model') ? 'model:' + c.textContent + '|' + c.title : c.matches('details.ask-sources') ? 'sources' : c.tagName);
    }
    return out;
  });

  // ── 1. the OWNER's desk (unlocked): the line sits between the answer and its sources, exactly as for a live answer
  //       (S73's time stamp, `when`, sits between the answer and the model line; every row here carries a created_at) ──
  await page.evaluate(() => { DESK.authed = true; sessionStorage.setItem('desk_pin', '0000'); renderAsk(); });
  await expect(page.locator('#askBody .ask-q'), 'all seven saved exchanges are replayed').toHaveCount(7);
  expect(await shape()).toEqual([
    { q: 'q-haiku',   kinds: ['a', 'when', 'model:Answered by Haiku 5.5|Reported by the model provider: claude-haiku-5-5-20260301.', 'sources'] },
    { q: 'q-routine', kinds: ['a', 'when'] },
    { q: 'q-opus',    kinds: ['a', 'when', 'model:Answered by Opus 5.5|Reported by the model provider: claude-opus-5-5.'] },
    { q: 'q-future',  kinds: ['a', 'when', 'model:Answered by claude-future-9|Reported by the model provider: claude-future-9.'] },
    { q: 'q-nokey',   kinds: ['a', 'when'] },
    { q: 'q-number',  kinds: ['a', 'when'] },
    { q: 'q-empty',   kinds: ['a', 'when'] },
  ]);
  // a dated provider id resolves to its label, an id the page does not know is shown as given, and a null / missing / non-string / empty model prints nothing
  await expect(page.locator('#askBody p.ask-model'), 'three of the seven rows carry a model').toHaveCount(3);
  expect(await page.locator('#askBody p.ask-model').allTextContents(), 'and not one of them claims a fallback (no tierSource is stored)').toEqual(
    ['Answered by Haiku 5.5', 'Answered by Opus 5.5', 'Answered by claude-future-9']);
  const style = await page.evaluate(() => {
    const m = document.querySelector('#askBody p.ask-model'), a = document.querySelector('#askBody p.ask-a');
    return { sameClass: m.className, muted: getComputedStyle(m).color === (() => { const p = document.createElement('span'); p.style.color = 'var(--color-text-secondary)'; document.body.appendChild(p); const c = getComputedStyle(p).color; p.remove(); return c; })(), smaller: parseFloat(getComputedStyle(m).fontSize) < parseFloat(getComputedStyle(a).fontSize) };
  });
  expect(style, 'it is the live line\'s own style — quiet and smaller than the answer').toEqual({ sameClass: 'ask-model', muted: true, smaller: true });

  // ── 2. a LOCKED desk (an open visitor) never asks for the saved conversation, so it can draw no line, whatever a stub would send ──
  await page.evaluate(() => { DESK.authed = false; sessionStorage.removeItem('desk_pin'); window.__calls = 0; renderAsk(); });
  await expect(page.locator('#askBody form')).toBeVisible();
  expect(await page.evaluate(() => window.__calls), 'the history is a PIN RPC: not asked for without a PIN').toBe(0);
  await expect(page.locator('#askBody .ask-q'), 'no saved exchange is drawn for a visitor').toHaveCount(0);
  await expect(page.locator('#askBody p.ask-model'), 'and so no model line').toHaveCount(0);

  // tidy: put the real functions back
  await page.evaluate(() => { DESK.mode = 'demo'; DESK.authed = false; sessionStorage.removeItem('desk_pin'); window.deskAsk = window.__real.ask; window.deskChatHistory = window.__real.hist; window.deskGetAskModel = window.__real.get; window.deskSetAskModel = window.__real.set; renderAsk(); });
  expect(errs, 'no page errors through any of it').toEqual([]);
});

// ─────────────────────────────────────────────────────────────────────────────
// S73 — every answer says WHEN it came in (owner 2026-10-15, looking at a thread of answers with no times on them:
// "I'd like a timestamp on when the answers came in"). One quiet line under each answer — a live one (stamped when
// its reply lands in the tab), a replayed one (the saved row's own created_at) and a visitor's alike; the model line
// is the owner's alone, the time is not. Pacific like every other clock on the desk (never the viewer's zone), the
// DATE always drawn (a thread runs across days, and an omitted "today" goes stale across midnight), the exact
// instant with its year in the tooltip. A missing or junk time draws NO line — never "Invalid Date".
// ─────────────────────────────────────────────────────────────────────────────
test('S73: each answer carries the Pacific time it came in — live, replayed and a visitor\'s; nothing where the time is missing', async ({ page, renderWitness }) => {
  renderWitness();
  await gotoDemo(page, '#askBody', 15000);
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));

  // Expected strings are worked out HERE with Intl, not with the page's own helpers.
  const pt = (iso) => {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZoneName: 'short' })
      .formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
    return `${p.month} ${p.day}, ${p.hour}:${p.minute} ${p.timeZoneName}`;
  };
  // What Postgres hands back (microseconds, +00:00), a plain Z stamp, and a December one (PST, and a UTC date that is
  // still the evening before in Pacific).
  const T1 = '2026-10-14T19:32:51.560011+00:00', T2 = '2026-12-05T01:03:56.487577+00:00', T3 = '2026-10-14T17:34:14Z';
  expect([pt(T1), pt(T2), pt(T3)], 'the expectation itself is the Pacific clock').toEqual(['Oct 14, 12:32 PDT', 'Dec 4, 17:03 PST', 'Oct 14, 10:34 PDT']);

  const ROWS = [
    { id: 1, question: 'q-one',    answer: 'a1', sources: [{ title: 'one source', url: 'https://example.com/a' }], origin: 'typed',     model: 'claude-haiku-5-5', created_at: T1 },
    { id: 2, question: 'q-two',    answer: 'a2', sources: [], origin: 'scheduled', model: null,                created_at: T2 },
    { id: 3, question: 'q-three',  answer: 'a3', sources: [], origin: 'typed',     model: 'claude-opus-5-5',   created_at: T3 },
    { id: 4, question: 'q-null',   answer: 'a4', sources: [], origin: 'typed',                                created_at: null },
    { id: 5, question: 'q-nokey',  answer: 'a5', sources: [], origin: 'typed' },
    { id: 6, question: 'q-junk',   answer: 'a6', sources: [], origin: 'typed',                                created_at: 'not a time' },
    { id: 7, question: 'q-number', answer: 'a7', sources: [], origin: 'typed',                                created_at: 1760470371000 },
    { id: 8, question: 'q-empty',  answer: 'a8', sources: [], origin: 'typed',                                created_at: '' },
    { id: 9, question: 'q-year',   answer: 'a9', sources: [], origin: 'typed',                                created_at: '2026' },   // a valid Date, not a timestamp
    { id: 10, question: 'q-month', answer: 'a10', sources: [], origin: 'typed',                               created_at: '2026-13-45T25:99:00Z' },   // shaped like one, not a date
  ];
  await page.evaluate((rows) => {
    window.__real = { ask: deskAsk, hist: deskChatHistory, get: deskGetAskModel, set: deskSetAskModel };
    window.__rows = rows; window.__reply = null;
    window.deskChatHistory = () => Promise.resolve(window.__rows);
    window.deskGetAskModel = () => Promise.resolve({ ok: true, model: 'claude-haiku-5-5' });
    window.deskSetAskModel = () => Promise.resolve({ ok: false });
    window.deskAsk = () => Promise.resolve(window.__reply || { ok: true, answer: 'a live answer', sources: [], model: 'claude-haiku-5-5', tierSource: 'row' });
    DESK.mode = 'live';
  }, ROWS);

  const shape = () => page.evaluate(() => {
    const th = document.querySelector('#askBody .ask-thread'), out = [];
    let cur = null;
    for (const c of th.children) {
      if (c.matches('p.ask-q')) { cur = { q: c.textContent, kinds: [] }; out.push(cur); }
      else if (cur) cur.kinds.push(c.matches('p.ask-a') ? 'a' : c.matches('p.ask-when') ? 'when:' + c.textContent + '|' + c.title : c.matches('p.ask-model') ? 'model' : c.matches('details.ask-sources') ? 'sources' : c.tagName);
    }
    return out;
  });

  // ── 1. the OWNER's desk, REPLAYED: the time sits right under the answer, before the model line and the sources ──
  await page.evaluate(() => { DESK.authed = true; sessionStorage.setItem('desk_pin', '0000'); renderAsk(); });
  await expect(page.locator('#askBody .ask-q'), 'all ten saved exchanges are replayed').toHaveCount(10);
  expect(await shape()).toEqual([
    { q: 'q-one',    kinds: ['a', 'when:Oct 14, 12:32 PDT|Answer received 2026-10-14 12:32 PDT', 'model', 'sources'] },
    { q: 'q-two',    kinds: ['a', 'when:Dec 4, 17:03 PST|Answer received 2026-12-04 17:03 PST'] },
    { q: 'q-three',  kinds: ['a', 'when:Oct 14, 10:34 PDT|Answer received 2026-10-14 10:34 PDT', 'model'] },
    { q: 'q-null',   kinds: ['a'] },
    { q: 'q-nokey',  kinds: ['a'] },
    { q: 'q-junk',   kinds: ['a'] },
    { q: 'q-number', kinds: ['a'] },
    { q: 'q-empty',  kinds: ['a'] },
    { q: 'q-year',   kinds: ['a'] },
    { q: 'q-month',  kinds: ['a'] },
  ]);
  for (const t of await page.locator('#askBody .ask-when').allTextContents()) {
    expect(t, 'every time drawn is a real one — a time that cannot be read says nothing, never "Invalid Date" or NaN').toMatch(/^[A-Z][a-z]{2} \d{1,2}, \d{2}:\d{2} P[DS]T$/);
  }
  // quiet and smaller than the answer, in the model line's own muted ink, left-aligned with it and sitting tight on it
  const look = await page.evaluate(() => {
    const w = document.querySelector('#askBody p.ask-when'), m = document.querySelector('#askBody p.ask-when + p.ask-model'), a = document.querySelector('#askBody p.ask-a');
    const ink = (() => { const p = document.createElement('span'); p.style.color = 'var(--color-text-secondary)'; document.body.appendChild(p); const c = getComputedStyle(p).color; p.remove(); return c; })();
    const wr = w.getBoundingClientRect(), mr = m.getBoundingClientRect(), ar = a.getBoundingClientRect();
    return { muted: getComputedStyle(w).color === ink, smaller: parseFloat(getComputedStyle(w).fontSize) < parseFloat(getComputedStyle(a).fontSize),
      belowAnswer: wr.top >= ar.bottom - 1, pairGap: Math.round(mr.top - wr.bottom), sameLeft: Math.abs(mr.left - wr.left) < 1 };
  });
  expect(look.muted, 'the muted secondary ink').toBe(true);
  expect(look.smaller, 'smaller than the answer').toBe(true);
  expect(look.belowAnswer, 'under the answer, not above it').toBe(true);
  expect(look.sameLeft, 'left-aligned with the model line').toBe(true);
  expect(look.pairGap, 'the time and the model line read as one pair (no full gap between them)').toBeLessThan(5);

  // ── 2. a LIVE answer on the owner's desk is stamped when its reply lands (the Pacific time NOW) ──
  const form = page.locator('#askBody form');
  const before = pt(new Date().toISOString());
  await form.locator('input.legacy-input').fill('what now');
  await form.locator('button[type=submit]').click();
  await expect(page.locator('#askBody .ask-a').last()).toHaveText('a live answer');
  const after = pt(new Date().toISOString());
  const live = await page.locator('#askBody .ask-when').last().textContent();
  expect([before, after], 'the live line is the Pacific time the reply landed').toContain(live);
  expect((await shape()).at(-1).kinds.map((k) => k.split(':')[0]), 'between the answer and the model line, like a replayed one').toEqual(['a', 'when', 'model']);
  await expect(page.locator('#askBody .ask-when').last(), 'its tooltip holds the year').toHaveAttribute('title', /^Answer received 20\d\d-\d\d-\d\d \d\d:\d\d P[DS]T$/);

  // ── 3. a failed question and a stopped one are not answers: no time is drawn for them ──
  const whens = await page.locator('#askBody .ask-when').count();
  await page.evaluate(() => { window.__reply = { ok: false, error: 'the model could not answer' }; });
  await form.locator('input.legacy-input').fill('this one fails');
  await form.locator('button[type=submit]').click();
  await expect(page.locator('#askBody .lock-error')).toContainText(/could not answer/);
  await expect(page.locator('#askBody .ask-when'), 'a refused question gets no time').toHaveCount(whens);

  // ── 4. a VISITOR (locked): no saved conversation and no model line — but a live answer is still stamped ──
  await page.evaluate(() => { window.__reply = null; DESK.authed = false; sessionStorage.removeItem('desk_pin'); renderAsk(); });
  await expect(form.locator('input.legacy-input')).toBeEnabled();
  await expect(page.locator('#askBody .ask-q'), 'nothing saved is drawn for a visitor').toHaveCount(0);
  const vBefore = pt(new Date().toISOString());
  await form.locator('input.legacy-input').fill('visitor question');
  await form.locator('button[type=submit]').click();
  await expect(page.locator('#askBody .ask-a').last()).toHaveText('a live answer');
  const vAfter = pt(new Date().toISOString());
  expect([vBefore, vAfter], 'a visitor sees the time too').toContain(await page.locator('#askBody .ask-when').last().textContent());
  await expect(page.locator('#askBody p.ask-model'), 'but never the model line').toHaveCount(0);

  // ── 5. the midnight hour reads 00:xx, never 24:xx (Codex, PR #334). Some engines read `hour12: false` as the h24 cycle
  //       (older Safari/Chrome did), so the page asks for h23 by name. Chromium here already answers 00 for hour12:false,
  //       so the engine is EMULATED: a toLocaleTimeString that turns a bare `hour12: false` into h24 — the tell of the
  //       quirk — and passes an explicit hourCycle through. 08:03Z on Jan 1 is 00:03 PST, the hour the quirk misprints
  //       as "24:03" under a date that then reads a day late. ──
  const midnight = await page.evaluate(() => {
    const real = Date.prototype.toLocaleTimeString;
    Date.prototype.toLocaleTimeString = function (loc, o) {
      return real.call(this, loc, o && o.hour12 === false && !o.hourCycle ? Object.assign({}, o, { hour12: undefined, hourCycle: 'h24' }) : o);
    };
    try {
      const probe = new Date('2026-01-01T08:03:00Z').toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Los_Angeles' });
      return { probe, when: askWhen('2026-01-01T08:03:00.123456+00:00'), noon: askWhen('2026-10-14T19:32:51Z') };
    } finally { Date.prototype.toLocaleTimeString = real; }
  });
  expect(midnight.probe, 'the emulation really does misprint the midnight hour for a bare hour12:false').toBe('24:03');
  expect(midnight.when, 'Pacific 00:03 reads 00:03 under its own date, in the line and in the tooltip').toEqual({ t: 'Jan 1, 00:03 PST', full: '2026-01-01 00:03 PST' });
  expect(midnight.noon.t, 'and the rest of the day is untouched').toBe('Oct 14, 12:32 PDT');

  // tidy: put the real functions back
  await page.evaluate(() => { DESK.mode = 'demo'; DESK.authed = false; sessionStorage.removeItem('desk_pin'); window.deskAsk = window.__real.ask; window.deskChatHistory = window.__real.hist; window.deskGetAskModel = window.__real.get; window.deskSetAskModel = window.__real.set; renderAsk(); });
  expect(errs, 'no page errors through any of it').toEqual([]);
});
