'use strict';
/* scripts/panels/ask.js — Ask the desk: context, scheduled asks, model switch, the panel, the system prompt dialog.
   One of the page's scripts: index.html loads them in order and they share one scope. */

/* ── ask the desk (PIN-gated Claude Q&A over the page content) ─────────── */
function buildAskContext() {
  const d = DESK.data || {};
  return {
    mode: DESK.mode,
    asOf: DESK.mode === 'demo' ? lastLabel() : (DESK.privateAsOf || null),
    /* HOLDINGS ARE TICKERS ONLY — no money reaches the assistant (owner ruling
       2026-08-12: "I don't want this guy to be concerned about my liquidity or
       look at my account balance. Just give me cold, hard fact regarding buy or
       sell the stock"). nav, cash, dayPnl, totalUnrealized and the per-position
       qty/mkt/unrl are all withheld.

       WITHHOLDING IS THE ENFORCEMENT POINT, NOT THE SYSTEM PROMPT. A prompt rule
       asks the model not to dwell on a number it can still read; removing the
       number means there is nothing to weigh. This is why the assistant used to
       answer "your position is the largest thing in the account going in" — it
       was handed the sizes and reasoned from them, exactly as it should have.

       The SYMBOLS stay, so "should I sell my GDX" still knows GDX is held and
       judges the stock on its merits. dayPct stays with them because it is the
       ticker's own market move — public data about the stock, not a fact about
       the account. Anything derived from a balance or a share count is gone. */
    accounts: (d.accounts || []).map(a => ({
      label: a.label,
      positions: (a.positions || []).map(p => ({ sym: p.sym, dayPct: p.dayPct })),
    })),
    /* The extended print rides along when there is one (Codex review, PR #199).
       Without it the assistant answers "how did the market close" with the
       regular close while the panel beside it shows a later after-hours price —
       two different numbers for the same question. Named fields, never folded
       into `last`, so the model can tell the two sessions apart; absent means
       the instrument did not trade after hours, which is not the same as flat.
       `extProxy` names the ETF standing in for an index, so the model reports
       "SPY −1.14% after hours" rather than attributing it to the S&P itself. */
    market: (d.market || []).map(m => {
      /* Same two rules the RENDER path applies (see mk-ext at the Markets tiles
         and mk-sec-ext at the sector cells) — the context had neither, which
         put two wrong numbers in front of the model (both reviews of PR #207):

         1. POST ONLY. `desk-market` tags each print `kind: 'pre' | 'post'`, and
            the desk deliberately shows nothing pre-market (owner: "not
            premarket"). Without this filter, between 04:00 and 09:30 ET the
            model was told a PRE-market move was an after-hours one — and the
            panel beside it renders nothing, so there was no way to catch it.
         2. PROXY WINS. An index tile can carry BOTH its own `ext` (the index
            repeating its close — indices have no extended session) and
            `extProxy` (the ETF's real move). Sending both let the model
            attribute SPY's move to the S&P itself, which is the exact
            instrument-wearing-the-wrong-name trap `extProxy` exists to stop. */
      const post = x => (x && x.kind === 'post' && x.chg != null ? x : null);
      const proxy = post(m.extProxy);
      const own = proxy ? null : post(m.ext);
      return {
        name: m.name, last: m.last, dayChgPct: m.chg,
        ...(own ? { afterHoursLast: own.last, afterHoursChgPct: own.chg } : {}),
        ...(proxy ? { afterHoursProxy: proxy.sym, afterHoursProxyChgPct: proxy.chg } : {}),
      };
    }),
    /* Pre-converted to Pacific here (fmtStampDateTime) rather than sending the
       raw UTC ISO string — every other clock on the desk is pinned to Pacific
       by a formatter before it reaches a screen (owner ruling 2026-07-22); the
       model shouldn't be doing that timezone math itself either (owner report
       2026-07-23: it was echoing UTC straight from the feed). */
    marketAsOf: DESK.mode === 'demo' ? lastLabel() : (DESK.liveStamp ? fmtStampDateTime(DESK.liveStamp.generatedAt) : null),
    headlines: (d.news || []).slice(0, 10).map(n => n.h),
    /* ── the rest of the desk (owner ruling 2026-08-10) ──────────────────────
       "The desk AI has to be aware of my entire dashboard — that's the whole
       purpose, so I can control which stocks it can focus on." Until now the
       assistant saw accounts, the Markets tiles and headlines, so a question
       about "my watchlist" had nothing to answer from — it did not know what
       was on it.
       The WATCHLIST goes in FULL: it is the owner's focus list, and a summary
       would defeat the point of curating it. Names only where a quote is
       missing, so an unresolved ticker is visible as such rather than silently
       dropped.
       The HEATMAP goes in SUMMARY: the sp500 cut alone is ~500 tiles and r2k is
       2000, which would dominate the payload of every question for a panel the
       owner reads as a picture. Sector aggregates plus the strongest movers
       carry the shape of the tape; anything more specific the assistant can
       pull itself with get_quote / get_technicals, which reach any symbol and
       return the SAME stochastics the chart panes draw. */
    watchlist: (wlState.payload && Array.isArray(wlState.payload.lists))
      ? wlState.payload.lists.map(l => ({
        title: l.title,
        symbols: (l.rows || []).map(r => ({ sym: r.sym, last: r.last, dayChgPct: r.pct })),
        ...askUnresolved(l, wlState.payload.missing),
      }))
      : null,
    watchlistRange: wlState.range || null,
    heatmap: buildHeatmapContext(),
    /* the Pro panes as rendered — same numbers the owner is looking at */
    charts: wbReadings,
  };
}

/* A list's own tickers the feed could not price: its saved symbols that are in the feed's one `missing` list. */
function askUnresolved(list, missing) {
  const gone = new Set(Array.isArray(missing) ? missing : []);
  const mine = (Array.isArray(list.symbols) ? list.symbols : []).filter(s => gone.has(s));
  return mine.length ? { unresolved: mine } : {};
}

/* Sector aggregates + the sharpest movers from whichever cut is on screen —
   never the whole tile set (see buildAskContext). `cut` is named so the model
   says "in the S&P 500 cut" rather than implying it looked at everything. */
function buildHeatmapContext() {
  const hm = heatState && heatState.hm;
  if (!hm || !Array.isArray(hm.sectors)) return null;
  const tiles = [];
  const sectors = [];
  for (const sec of hm.sectors) {
    const list = (sec.tiles || []).filter(t => Number.isFinite(t.pct));
    if (!list.length) continue;
    const avg = list.reduce((a, t) => a + t.pct, 0) / list.length;
    sectors.push({ name: sec.name, avgChgPct: Number(avg.toFixed(2)), names: list.length });
    for (const t of list) tiles.push({ sym: t.sym, chgPct: t.pct, sector: sec.name });
  }
  if (!sectors.length) return null;
  const byMove = [...tiles].sort((a, b) => b.chgPct - a.chgPct);
  /* `pct` is NOT always a day move: recolorForPeriod() rewrites it to the
     selected period's return (pctW/pctM/pctYtd) before renderHeatmap() stores
     the dataset here, so on 1W/1M/YTD these are weekly, monthly or
     year-to-date figures. They were being labelled avgDayChgPct/dayChgPct
     regardless, which told the model a monthly move was a daily one — wrong
     analysis stated confidently, with nothing in the answer to reveal it
     (Codex review, PR #241). The fields are therefore period-NEUTRAL and the
     period is named alongside them; a period-specific key would have to be
     read correctly to be safe, whereas a neutral one cannot be misread at
     all. `periodLabel` carries the panel's own wording so the model can say
     "1-Month Performance" in the owner's terms rather than inventing a
     phrasing for the token. */
  const period = (mapView && mapView.period) || '1d';
  const label = (MAP_PERIODS.find(p => p[0] === period) || [])[1] || null;
  return {
    cut: mapView.label || mapView.key || null,
    period,
    periodLabel: label,
    measures: period === '1d'
      ? 'chgPct is each name\'s move on the day'
      : `chgPct is each name's return over ${label}, NOT a daily move`,
    asOf: hm.asOf || null,
    names: tiles.length,
    sectors: sectors.sort((a, b) => b.avgChgPct - a.avgChgPct),
    topGainers: byMove.slice(0, 10),
    topLosers: byMove.slice(-10).reverse(),
  };
}

/* ── scheduled asks (owner request 2026-07-31; moved SERVER-side 2026-08-11) ──
   Questions the desk asks ITSELF on a timer, answered into the same thread a
   typed question lands in.

   The first version was a setInterval right here, which meant it only fired
   while the dashboard was OPEN — exactly the case where the owner is already at
   the desk and could just type the question. The owner's ruling: "the only
   value a cron task has for me is to be able to wake ITSELF up at a certain
   time each day and give me a market summary. Otherwise it's of no use."

   So the roster moved into desk_ask_schedule (desk_017 — RLS deny-all + PIN
   RPCs, same shape as the system prompt and the watchlists), pg_cron ticks
   every 5 minutes, and desk-cron-ask fires whatever is due: it assembles the
   whole dashboard server-side (there is no browser to read it from) and hands
   it to desk-ask, which appends the exchange to desk_chat_memory as usual. That
   is the table this thread already replays from, so the 8am summary is simply
   sitting there when the desk is opened.

   NOTHING on this page is required for any of that to happen. What follows is
   only the editor for the roster — no timer, no firing, no local state. */
const ASK_CADENCES = [
  /* key         label              cadence          everyHours */
  ['hourly',    'Every hour',      'hourly',        null],
  ['h2',        'Every 2 hours',   'every_n_hours', 2],
  ['h3',        'Every 3 hours',   'every_n_hours', 3],
  ['h4',        'Every 4 hours',   'every_n_hours', 4],
  ['h6',        'Every 6 hours',   'every_n_hours', 6],
  ['h8',        'Every 8 hours',   'every_n_hours', 8],
  ['h12',       'Every 12 hours',  'every_n_hours', 12],
  ['daily',     'Every day at',    'daily',         null],
  ['weekdays',  'Weekdays at',     'weekdays',      null],
];
/* The two cadence families need DIFFERENT time controls, and conflating them is
   how a scheduler starts lying: an "every 4 hours" row has no meaningful hour
   (it fires at 00/04/08/12/16/20 PT), only a minute past the hour, so offering
   it a full clock would let the owner set 8:00 and watch it fire at midnight. */
const askAtTheHour = r => r.cadence === 'hourly' || r.cadence === 'every_n_hours';
const askCadenceKey = r => (r.cadence === 'every_n_hours' ? 'h' + r.everyHours : r.cadence);
const ASK_SCHED_MAX = 10;   /* each firing is a real Claude tool-loop call */

let askSched = [];          /* the server's roster, as last read */

let askBusy = false;      /* a scheduled run must never collide with a typed one */
/* The in-flight question's AbortController, or null when idle. Module-scoped
   because Stop lives in renderAsk's form while runAsk owns the request. */
let askAbort = null;
let askRun = null;        /* set by renderAsk() — the shared send path */
/* The model switch (desk_021; owner request 2026-10-14). Module-level on purpose: renderAsk() rebuilds the
   whole panel on every unlock and refresh, and a save still in flight must land THROUGH this state and the
   paint function, never through a node captured by a render that no longer exists.
   phase: unread (asked, no answer yet) | failed (refused or unreachable — also a PIN that is not the owner's)
          | empty (the read worked and nothing is stored) | stored | saving.
   Only `stored` and `saving` carry a model; every other phase selects NOTHING. */
let askTier = { phase: 'unread', stored: null, note: '' };
let askTierGen = 0;       /* bumped by every read and write: a reply that is no longer the latest lands nowhere */
let askTierPaint = null;  /* set by an authed renderAsk(): repaints the control FROM askTier — the one place the DOM is derived */


/* A row as the RPC returns it, clamped to what the table will accept. Clamping
   on the way IN as well as on the way out matters: the cron writes last_run_at
   to these same rows, and a value this editor could not represent would be
   quietly rewritten by the next Save. */
function askSchedRow(raw) {
  const cadence = ['hourly', 'every_n_hours', 'daily', 'weekdays'].includes(raw && raw.cadence)
    ? raw.cadence : 'daily';
  const every = [2, 3, 4, 6, 8, 12].includes(Number(raw && raw.everyHours)) ? Number(raw.everyHours) : 4;
  const min = Math.min(55, Math.max(0, Number(raw && raw.atMin) || 0));
  return {
    id: raw && raw.id != null ? raw.id : null,
    prompt: String((raw && raw.prompt) || '').slice(0, 500),
    cadence, everyHours: every,
    atHour: Math.min(23, Math.max(0, Number(raw && raw.atHour) || 0)),
    atMin: min - (min % 5),                       /* the cron ticks on 5s */
    marketOnly: !!(raw && raw.marketOnly),
    enabled: !(raw && raw.enabled === false),
    lastRunAt: (raw && raw.lastRunAt) || null,
    lastStatus: (raw && raw.lastStatus) || null,
  };
}

/* The questions as the server compares them: what a person sets, never when one last ran. */
const askSchedSeen = rows => (rows || []).map(({ lastRunAt, lastStatus, ...set }) => set);
/* Is what is stored what was sent? A question sent as new has no id yet. */
const askSchedSame = (stored, sent) => stored.length === sent.length
  && sent.every((r, i) => (r.id == null || r.id === stored[i].id) && ['prompt', 'cadence', 'everyHours', 'atHour', 'atMin', 'marketOnly', 'enabled'].every(k => r[k] === stored[i][k]));

/* When a cadence actually fires, spelled out. The "every N hours" family fires
   at the hours DIVISIBLE by N in Pacific — which is not what "every 4 hours"
   reads like on its own, so it is stated rather than left for the owner to
   discover at midnight. */
/* "08:00 PDT" for a run earlier today, "Aug 12, 08:00 PDT" for anything older.
   Both compared on the PACIFIC calendar day, not the viewer's and not UTC —
   every clock on this desk is Pacific, and a UTC comparison would call this
   morning's 5pm-UTC run "yesterday" for half the day. */
function fmtSchedRun(iso) {
  const clock = fmtClock(iso);
  const day = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: DESK_TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  const t = new Date(iso);
  if (!Number.isFinite(t.getTime())) return clock;
  if (day(t) === day(new Date())) return clock;
  const md = new Intl.DateTimeFormat('en-US', { timeZone: DESK_TZ, month: 'short', day: 'numeric' }).format(t);
  return md + ', ' + clock;
}

function askSchedWhen(r) {
  const mm = String(r.atMin).padStart(2, '0');
  if (r.cadence === 'hourly') return `fires every hour at :${mm} PT`;
  if (r.cadence === 'every_n_hours') {
    const hrs = [];
    for (let h = 0; h < 24; h += r.everyHours) hrs.push(String(h).padStart(2, '0') + ':' + mm);
    return 'fires at ' + hrs.join(', ') + ' PT';
  }
  return 'fires at ' + String(r.atHour).padStart(2, '0') + ':' + mm + ' PT, ' +
    (r.cadence === 'weekdays' ? 'Mon–Fri' : 'every day');
}

/* Roster editor for scheduled asks (desk_017). Built in JS like the rest of
   this panel rather than as static markup, because the row count is data.
   The draft is local until Save: a write REPLACES the whole roster, so saving
   on every field would mean a round trip per keystroke. */
let askSchedGen = 0;   /* the newest read of the schedule: a late answer to an earlier one draws nothing */
function openAskSched(pin, opener) {
  const back = document.getElementById('askSchedBackdrop');
  const list = document.getElementById('askSchedList');
  if (!back || !list) return;
  const noteEl = document.getElementById('askSchedNote');
  const errEl = document.getElementById('askSchedErr');
  let dirty = false;
  let closeArmed = false;

  const note = (msg, warn) => {
    if (!noteEl) return;
    noteEl.textContent = msg || '';
    noteEl.classList.toggle('ask-sched-note--warn', !!warn);
  };
  const fail = (msg) => deskErr(errEl, msg);
  let edits = 0;
  const touch = () => { edits++; dirty = true; closeArmed = false; note('Unsaved changes', true); };

  const draw = () => {
    list.textContent = '';
    /* Says outright whether anything is going to fire. Counting the rows is not
       the same question as counting the ACTIVE ones, and a roster of two paused
       questions looks identical to a working one until you read every checkbox
       — which is how a desk goes quiet without anybody noticing.
       Updated in place by the toggles rather than by redrawing: a redraw
       rebuilds every input and would take the focus off the control that was
       just clicked. */
    let summaryEl = null;
    const syncSummary = () => {
      if (!summaryEl) return;
      const live = askSched.filter(r => r.enabled).length;
      summaryEl.className = 'ask-sched-summary' + (live ? '' : ' ask-sched-summary--off');
      summaryEl.textContent = live === 0
        ? 'All paused — the desk will not send anything.'
        : live === askSched.length
          ? (live === 1 ? '1 question is active.' : `All ${live} questions are active.`)
          : `${live} of ${askSched.length} active — the rest are paused.`;
    };
    if (!askSched.length) list.appendChild(el('p', 'lock-explain', 'Nothing scheduled yet.'));
    else {
      summaryEl = el('p', 'ask-sched-summary');
      list.appendChild(summaryEl);
      syncSummary();
    }
    askSched.forEach((r, i) => list.appendChild(askSchedRowEl(r, i, { back, touch, draw, syncSummary })));
  };

  /* A write REPLACES the whole roster, so it is only allowed on top of a read
     that landed: after a failed load the draft is an empty list that never
     reflected the real one, and Save (or Add, then Save) would wipe every
     scheduled question — the same rule the watchlist editor follows (PR #188). */
  let loaded = false, seen = null;   /* `seen`: the questions as this window read them, which the server compares before it saves (desk_031) */
  let sent = null;                   /* what a save that got no answer sent: { rows, payload } */
  let saving = false, freeSave = () => {};
  const syncButtons = () => {
    if (saveBtn) saveBtn.disabled = saving || !loaded;
    if (add) add.disabled = !loaded;
  };
  const load = async () => {
    fail(''); note('Loading…');
    loaded = false; syncButtons();
    const mine = ++askSchedGen;
    const out = await deskGetAskSchedule(pin);
    if (!out || !out.ok) {
      askSched = []; draw();
      note('');
      fail(deskWhy(out, 'Could not load the schedule, so Save is off. Unlock the desk, then close this and reopen it.', 'No answer came with the schedule, so Save is off. Close this and open it again to try again.'));
      deskLate(out, null, '', (v, ok) => { if (ok && mine === askSchedGen && !back.hidden) { fail(''); show(v); } });
      return;
    }
    show(out);
  };
  const show = out => {
    askSched = (out.rows || []).map(askSchedRow);
    seen = askSchedSeen(out.rows); sent = null;
    dirty = false; closeArmed = false;
    loaded = true; syncButtons();
    draw(); note('');
  };

  /* One save in flight at a time. A row with no id is an INSERT, so a fast
     double-click sent the same draft twice and wrote a twin of every new row —
     and each twin fires (and bills) on its own timer. Cleared in `finally`, so
     a failed or thrown save cannot leave the button dead. */
  const save = async () => {
    if (saving || !loaded) return;
    saving = true;
    freeSave = deskBusy(saveBtn, 'Saving…');
    syncButtons();
    try {
      fail(''); note('Saving…');
      /* Blank rows are dropped rather than rejected — the RPC skips them too, and
         failing the whole save over a row the owner has not filled in yet would
         throw away the edits they did make. `id` goes back UNCHANGED so the
         server updates in place and each row keeps its own timer. */
      const rows = askSched.filter(r => r.prompt.trim()).slice(0, ASK_SCHED_MAX);
      const draft = () => rows.map(r => ({
          id: r.id, prompt: r.prompt.trim().slice(0, 500), cadence: r.cadence,
          everyHours: r.everyHours, atHour: r.atHour, atMin: r.atMin,
          marketOnly: r.marketOnly, enabled: r.enabled,
        }));
      let payload = draft(), out = await deskSetAskSchedule(pin, seen, payload);
      if (out.changed && sent && askSchedSame(out.changed.rows, sent.payload)) {
        /* what stands there is this window's own save, whose answer was lost: its new questions get their ids, and it goes on */
        sent.rows.forEach((r, i) => { r.id = out.changed.rows[i].id; });
        seen = out.changed.rows;
        payload = draft();
        out = askSchedSame(seen, payload) ? { ok: true } : await deskSetAskSchedule(pin, seen, payload);
      }
      if (out.changed) {
        note('');
        fail('Not saved: the schedule was changed on another device since this window was opened. Copy what you need, then close this and open it again to see it as it is now.');
        return;
      }
      if (out.lost) {
        /* a new row has no id until it is read back: saving it again unread would write it twice */
        note('');
        sent = { rows, payload };
        fail(deskWhy(out, 'Could not reach the desk.', 'No answer came.') + ' The schedule may have been saved all the same. Saving again does no harm.');
        const was = edits, gen = askSchedGen;
        deskLate(out, errEl, '', async (v, ok, stands) => {
          if (!ok || gen !== askSchedGen || back.hidden) return;
          if (stands && was === edits) { await load(); note('Saved'); return; }
          fail('The answer came late: the schedule was saved as it was then. Press Save again for what you have changed since.');
        });
        return;
      }
      if (!out.ok) {
        note('');
        fail('Could not save the schedule — nothing was changed. Check the desk is unlocked and try again.');
        return;
      }
      await load();               /* re-read: new rows come back with their ids */
      note('Saved');
    } finally {
      saving = false;
      freeSave();
      syncButtons();
    }
  };

  const add = document.getElementById('askSchedAdd');
  const saveBtn = document.getElementById('askSchedSave');
  const close = document.getElementById('askSchedCloseBtn');
  /* Assigned, not addEventListener'd: the modal reopens with a fresh `pin` and
     a fresh draft each time, and a second listener would run against the first
     open's closure. */
  if (add) {
    add.onclick = () => {
      if (!loaded) return;
      if (askSched.length >= ASK_SCHED_MAX) { fail(`Ten scheduled questions is the limit — each firing costs real quota.`); return; }
      fail('');
      askSched.push(askSchedRow({ cadence: 'daily', atHour: 8, atMin: 0, enabled: true }));
      touch(); draw();
      const inputs = list.querySelectorAll('.ask-sched-q');
      if (inputs.length) inputs[inputs.length - 1].focus();
    };
  }
  if (saveBtn) saveBtn.onclick = () => save();
  /* Two-stage rather than a discard-confirm dialog: the roster is small and
     the cost of losing an edit is retyping it, but losing it SILENTLY is the
     part that reads as a bug. Escape takes the same road as ✕. */
  const requestClose = () => {
    if (dirty && !closeArmed) {
      closeArmed = true;
      note('Unsaved changes — press Save, or ✕ again to discard', true);
      return;
    }
    closeModal(back);
  };
  if (close) close.onclick = requestClose;

  /* no backdrop dismissal: an off-target click must not throw away an edited roster */
  openModal(back, { restoreFocusTo: opener, dismissOnBackdrop: false, onDismiss: requestClose });
  load();
}

/* One question's row in the roster editor. `ctl` is the dialog's own: its backdrop, `touch` (mark the draft
   unsaved), `draw` (redraw every row) and `syncSummary` (the line that says how many are active). */
function askSchedRowEl(r, i, ctl) {
  const { back, touch, draw, syncSummary } = ctl;
  const row = el('div', 'ask-sched-row');

  /* The on/off switch, LABELLED and stating which state it is in (owner
     request 2026-08-18: "provide a way for me to turn on and off the daily
     reports"). The capability was already here, but as a bare checkbox
     carrying only an aria-label — on screen it was an unmarked box at the
     head of the row, so the one control that stops the desk emailing you
     was the least findable thing in the dialog. It now says On or Paused
     beside itself, and a paused row dims so the roster shows at a glance
     which questions are actually going to fire. */
  const on = document.createElement('input');
  on.type = 'checkbox'; on.checked = r.enabled;
  on.id = 'askSchedOn' + i;
  const onLbl = el('label', 'ask-sched-lbl ask-sched-on', r.enabled ? 'On' : 'Paused');
  onLbl.htmlFor = on.id;
  onLbl.title = 'Turn this scheduled question on or off. A paused question stays in the roster and fires nothing.';
  on.addEventListener('change', () => {
    r.enabled = on.checked;
    onLbl.textContent = r.enabled ? 'On' : 'Paused';
    row.classList.toggle('ask-sched-row--off', !r.enabled);
    syncSummary();
    touch();
  });
  if (!r.enabled) row.classList.add('ask-sched-row--off');

  const q = document.createElement('input');
  q.type = 'text'; q.className = 'legacy-input ask-sched-q'; q.value = r.prompt; q.maxLength = 500;
  q.placeholder = 'e.g. Summarise the market and my watchlist, and name the best setups';
  q.setAttribute('aria-label', 'Question');
  q.addEventListener('input', () => { r.prompt = q.value.slice(0, 500); touch(); });

  const cad = document.createElement('select');
  cad.className = 'legacy-input ask-sched-cad';
  cad.setAttribute('aria-label', 'How often');
  for (const [key, label] of ASK_CADENCES) {
    const o = document.createElement('option');
    o.value = key; o.textContent = label;
    cad.appendChild(o);
  }
  cad.value = askCadenceKey(r);
  cad.addEventListener('change', () => {
    const spec = ASK_CADENCES.find(c => c[0] === cad.value);
    if (!spec) return;
    r.cadence = spec[2];
    if (spec[3]) r.everyHours = spec[3];
    touch();
    draw();          /* the time control itself changes shape — see askAtTheHour */
  });

  const when = askSchedWhenInput(r, touch, draw);

  const mkt = document.createElement('input');
  mkt.type = 'checkbox'; mkt.checked = r.marketOnly;
  mkt.id = 'askSchedMkt' + i;
  mkt.addEventListener('change', () => { r.marketOnly = mkt.checked; touch(); });
  const mktLbl = el('label', 'ask-sched-lbl', 'market hrs only');
  mktLbl.htmlFor = mkt.id;
  mktLbl.title = 'Skip the firing unless the US market is in session (pre-market through after-hours, weekdays). Exchange holidays are not excluded.';

  /* Run now uses the DRAFT prompt and does not save — it is how you find out
     what the 8am answer will look like without waiting until 8am. */
  const now = el('button', 'legacy-btn legacy-btn-secondary', 'Run now'); now.type = 'button';
  now.disabled = !r.prompt.trim() || !askRun || askBusy;
  now.title = 'Ask this question right now, in the thread. Does not save the schedule.';
  now.addEventListener('click', () => {
    if (!askRun || !r.prompt.trim()) return;
    closeModal(back);
    askRun(r.prompt.trim(), { scheduled: true });
  });

  const del = el('button', 'legacy-btn legacy-btn-secondary', '✕'); del.type = 'button';
  del.setAttribute('aria-label', 'Remove this question');
  del.addEventListener('click', () => { askSched.splice(i, 1); touch(); draw(); });

  const head = el('div', 'ask-sched-head');
  head.appendChild(on); head.appendChild(onLbl); head.appendChild(q); head.appendChild(del);
  const foot = el('div', 'ask-sched-foot');
  foot.appendChild(cad); foot.appendChild(when);
  foot.appendChild(mkt); foot.appendChild(mktLbl);
  foot.appendChild(now);
  foot.appendChild(el('span', 'ask-sched-when', askSchedStateLine(r)));
  row.appendChild(head); row.appendChild(foot);
  return row;
}

function askSchedWhenInput(r, touch, draw) {
  /* Two different controls, deliberately: an at-the-hour cadence has only a
     minute to set, and a clock face there would invite an hour it ignores. */
  let when;
  if (askAtTheHour(r)) {
    when = document.createElement('select');
    when.className = 'legacy-input ask-sched-min';
    when.setAttribute('aria-label', 'Minutes past the hour');
    for (let m = 0; m < 60; m += 5) {
      const o = document.createElement('option');
      o.value = String(m); o.textContent = ':' + String(m).padStart(2, '0');
      when.appendChild(o);
    }
    when.value = String(r.atMin);
    when.addEventListener('change', () => { r.atMin = Number(when.value) || 0; touch(); draw(); });
  } else {
    when = document.createElement('input');
    when.type = 'time'; when.step = '300'; when.className = 'legacy-input ask-sched-time';
    when.setAttribute('aria-label', 'Time (Pacific)');
    when.value = String(r.atHour).padStart(2, '0') + ':' + String(r.atMin).padStart(2, '0');
    when.addEventListener('change', () => {
      const m = /^(\d{2}):(\d{2})$/.exec(when.value || '');
      if (!m) { when.value = String(r.atHour).padStart(2, '0') + ':' + String(r.atMin).padStart(2, '0'); return; }
      r.atHour = Math.min(23, Number(m[1]));
      const mins = Math.min(55, Number(m[2]));
      r.atMin = mins - (mins % 5);            /* snap to the grid the cron ticks on */
      touch(); draw();
    });
  }
  return when;
}

function askSchedStateLine(r) {
  /* The schedule in words, and whether it has actually run. A roster that
     showed only what was CONFIGURED could not tell a working row from one
     that has been failing quietly since it was written. */
  const state = [askSchedWhen(r)];
  if (r.lastRunAt) {
    /* DATE as well as clock (Codex review, PR #241). A daily row prints the
       same plausible "last run 08:00" whether it fired this morning or
       stopped a week ago, and this line is the only place the roster says
       whether cron is alive at all — a stale row that reads healthy is
       worse than one that reads blank. Today stays clock-only, so the
       common case is not made noisier to cover the rare one. */
    state.push('last run ' + fmtSchedRun(r.lastRunAt) +
      (r.lastStatus && r.lastStatus !== 'ok' ? ' — ' + r.lastStatus : ''));
  } else if (r.id != null) {
    state.push('not run yet');
  }
  return state.join(' · ');
}

/* THE GUARD for the model switch. The control being drawn `disabled` is the picture of this rule and not the
   rule: paint() derives `disabled` from it, and askTierWrite() asks it again before sending anything — so
   an unread, failed, empty or saving switch is inert even if a button's attribute is removed, and the
   unread state is held BY this function, not by a stray `disabled` in the markup.
   The page is a convenience; the database is the gate (desk_021): a request made without this page is
   refused there unless it carries the owner's PIN. */
const askTierCanChoose = t => t.phase === 'stored';
/* The PIN of the session that is on screen now — the same source renderAsk() reads — or null when the desk is locked
   (or storage is blocked). A save that settles late must never speak with a PIN remembered from an earlier render. */
/* A question is out or being typed: a redraw nobody pressed for must wait. */
const askInUse = () => { const f = document.querySelector('#askBody form input[type="text"]'); return askBusy || !!(f && f.value.trim()); };
function askTierSessionPin() {
  try { return DESK.authed ? sessionStorage.getItem('desk_pin') : null; } catch { return null; }
}
function askTierSet(patch) {
  askTier = { ...askTier, ...patch };
  if (askTierPaint) askTierPaint();
}
function askTierReset() {
  askTierGen++;
  askTierPaint = null;
  askTier = { phase: 'unread', stored: null, note: '' };
}
/* The read has THREE outcomes and they are different facts: refused/unreachable (nobody here knows what
   the setting says), readable-and-empty (it says nothing), and a stored value. The built-in default is
   NEVER drawn as though it were stored. `refused` = this read follows a write that did not go through, so
   the screen reverts to whatever the row says NOW (the truth after a failed write is unknown). */
const ASK_UNSAVED = 'Not saved', ASK_SAVED = 'Saved — applies from your next question.';
async function askTierRead(pin, refused, wanted) {   /* `wanted`: the model the save asked for. Stored all the same, only its answer was lost */
  const gen = ++askTierGen;
  askTierSet({ phase: 'unread', stored: null, note: refused ? refused + ' — checking what is stored…' : '' });
  const out = await deskGetAskModel(pin);
  if (gen !== askTierGen) return;
  const lead = refused ? refused + '. ' : '';
  if (!out || out.ok !== true) {
    askTierSet({ phase: 'failed', stored: null, note: lead + 'Could not read the model setting — or this PIN is not the owner’s.' });
  } else if (out.model === null || out.model === undefined) {
    askTierSet({ phase: 'empty', stored: null, note: lead + 'No model setting exists in the database, so the desk is on its built-in default — it cannot be changed from here until the setting is restored.' });
  } else if (ASK_MODELS.some(m => m.id === out.model)) {
    askTierSet({ phase: 'stored', stored: out.model, note: refused && out.model === wanted ? ASK_SAVED : refused ? refused + ' — the stored model is ' + (refused === ASK_UNSAVED ? 'still ' : '') + askModelLabel(out.model) + '.' : '' });
  } else {
    askTierSet({ phase: 'failed', stored: null, note: lead + 'The stored model (' + String(out.model).slice(0, 40) + ') is not one this page offers.' });
  }
}
/* A write claims ONLY that the row moved: "Saved — applies from your next question". Not "in use" — the
   proof that the server honours it is the model named under the next answer. The selection stays on the
   stored model until the server answers, then follows the model the SERVER stored (not the one clicked). */
async function askTierWrite(pin, id) {
  if (!askTierCanChoose(askTier)) return;
  if (!ASK_MODELS.some(m => m.id === id) || id === askTier.stored) return;
  const gen = ++askTierGen;
  askTierSet({ phase: 'saving', note: 'Saving…' });
  const out = await deskSetAskModel(pin, id);
  if (gen !== askTierGen) {
    /* SUPERSEDED: the panel was rebuilt (an unlock, the Accounts "Retry") or locked while this save was out. Its reply is
       not drawn — the rebuild owns the screen — but the rebuild's own read can have been answered BEFORE this write
       committed, and would then be the last word on a row that has since moved: the switch would enable on the old model
       while the database holds the new one (Codex P2, PR #328). So once the write has settled, an UNLOCKED panel asks
       the row again, and the answer is whatever it says now. A locked or demo panel has no repaint hook and asks
       nothing: there is no panel to be wrong, and no PIN to ask with.
       It asks with the PIN of the session that is on screen NOW, and only when that is the SAME credential that made
       the write (Codex P2, round 2): the `pin` this function closed over belongs to the render that started the save, and
       if the desk was locked and a DIFFERENT credential (the CI test user) unlocked it before the save settled, reading with
       the old PIN would paint the production tier into a panel whose own, denied, read was the truth. */
    const cur = askTierSessionPin();
    if (askTierPaint && cur && cur === pin) askTierRead(cur);
    return;
  }
  if (out && out.ok === true && ASK_MODELS.some(m => m.id === out.model)) {
    askTierSet({ phase: 'stored', stored: out.model, note: ASK_SAVED });
  } else {
    await askTierRead(pin, deskWhy(out, ASK_UNSAVED), id);
  }
}

/* renderAsk draws the panel in this order: the demo note or the live lamp, the composer (askComposer), the model
   switch (askTierSwitch), their places on the page (askLayout), the saved conversation (askReplay), then the
   wiring: Clear (askWireClear) and the one send path (askSender). The parts follow in that order. */
function renderAsk() {
  const body = document.getElementById('askBody');
  const lampEl = document.getElementById('askLamp');
  /* The panel keeps its height until it is filled again (an unlocked one: until the conversation is back). Emptied, it moved
     everything under it, and Safari does not hold the view: the accounts' Retry, which draws this panel again, was pushed off
     the screen. */
  body.style.minHeight = body.offsetHeight + 'px';
  while (body.firstChild) body.removeChild(body.firstChild);
  askTierReset();   /* an unlocked render re-reads below; a demo, open or locked one leaves nothing behind */

  if (DESK.mode === 'demo') {
    body.style.minHeight = '';
    lampEl.className = 'lamp lamp--demo'; lampEl.textContent = 'Demo';
    body.appendChild(el('p', 'lock-explain',
      'Ask Claude about anything on this page — positions, moves, headlines. In live mode anyone can ask, and the desk PIN adds saved history, your positions and scheduled questions; demo data has nothing private to discuss.'));
    return;
  }

  /* OPEN to visitors (owner ruling 2026-10-04: "remove the PIN for ask the desk"). The composer is
     here whether or not the desk is unlocked; what the PIN adds is everything PRIVATE — the saved
     conversation and its Clear, the Verify pass, ⏱ schedules and the ⚙ prompt editor. An open
     question is sent with no PIN at all (deskAsk), is capped per day on the server, is saved
     nowhere and is shown no accounts. `authed` decides which of the two panels this is; `pin` is
     read only when it is true, so a blocked sessionStorage cannot take the open panel down. */
  const authed = DESK.authed;
  lampEl.className = 'lamp lamp--live'; lampEl.textContent = 'Live';
  /* The PIN is read when each control is USED, never captured once at render: the owner can change it to a passphrase
     (desk_027) while this panel stays up, and a captured copy would keep sending the old one — refused, and counted
     toward the desk-wide lockout (Codex P2, PR #366). */
  const pinNow = () => (authed ? askTierSessionPin() : null);

  const ui = askComposer(pinNow);
  const tier = askTierSwitch(ui.thread, pinNow);
  askLayout(body, ui, tier, authed, pinNow);
  const write = askThreadWriters(ui.thread, authed);

  /* replay the stored conversation on load (FR-MEM5). Hold input until the
     replay settles: a question submitted mid-hydration would append above the
     replayed history and land the transcript out of chronological order. */
  /* An open visitor has no saved conversation to replay (a PIN RPC), so nothing is held back. */
  askOn = authed ? { ui, write } : null;
  if (authed) askReplay(ui, write, pinNow); else body.style.minHeight = '';

  askWireClear(ui, pinNow);

  const runAsk = askSender(ui, write, authed, pinNow);
  askRun = runAsk;

  const { form, input } = ui;
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const q = input.value.trim();
    if (!q) return;
    await runAsk(q);
    input.focus();
  });
}

/* The controls, built and wired but not yet placed. The Verify arm lives here: `verifyArmed` reads it. */
function askComposer(pinNow) {
  const toolbar = el('div', 'ask-toolbar');
  const clearBtn = el('button', 'ask-clear', 'Clear'); clearBtn.type = 'button'; clearBtn.hidden = true;
  clearBtn.setAttribute('aria-label', 'Clear the saved conversation');
  toolbar.appendChild(clearBtn);
  const thread = el('div', 'ask-thread');
  const form = document.createElement('form');
  form.className = 'lock-form'; form.setAttribute('autocomplete', 'off');
  const input = document.createElement('input');
  input.type = 'text'; input.className = 'legacy-input'; input.maxLength = 500;
  input.placeholder = 'Ask about your desk…';
  input.setAttribute('aria-label', 'Ask the desk assistant a question');
  const btn = el('button', 'legacy-btn', 'Ask'); btn.type = 'submit';
  /* Stop (owner request 2026-08-01). A SEPARATE button rather than the Ask
     button changing role: a control that swaps what it does under the cursor is
     how a stop gets pressed as a re-send, and the desk-ask tool loop can run
     long enough (up to 12 tool calls) that the owner is reaching for it while
     the page is still settling. Hidden, not disabled, when idle — an always-on
     Stop with nothing to stop is noise. */
  const stopBtn = el('button', 'legacy-btn legacy-btn-secondary ask-stop', 'Stop'); stopBtn.type = 'button';
  stopBtn.hidden = true;
  stopBtn.setAttribute('aria-label', 'Stop waiting for the current answer');
  stopBtn.title = 'Stop waiting for this answer';
  stopBtn.addEventListener('click', () => { if (askAbort) askAbort.abort(); });
  /* Verify (owner request 2026-08-05). Arms the server's grounding check for
     the NEXT question only — it re-reads the answer against the quote and
     technicals payloads that produced it and forces a rewrite of anything
     those payloads don't support.
     It is off by default and DISARMS ITSELF after each answer, at the owner's
     request, because the check costs real Claude quota on every question it
     runs on. A toggle that stayed on would quietly bill every follow-up, and
     the owner would find out from the invoice rather than the interface.
     It resets on a delivered ANSWER only — not on an error or a Stop. Nothing
     was checked in those cases, the owner is about to re-send, and silently
     dropping the arm between the failure and the retry is how a deliberate
     choice gets lost. */
  let askVerify = false;
  const verifyBtn = el('button', 'legacy-btn legacy-btn-secondary ask-verify', '✓ Verify'); verifyBtn.type = 'button';
  verifyBtn.setAttribute('aria-pressed', 'false');
  verifyBtn.setAttribute('aria-label', 'Verify the next answer against its data');
  verifyBtn.title = 'Check the next answer against the quotes and technicals behind it. Costs extra; turns itself off afterwards.';
  const setVerify = (on) => {
    askVerify = on;
    if (on) askArmed++;
    verifyBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
  };
  verifyBtn.addEventListener('click', () => setVerify(!askVerify));
  /* ⏱ beside ⚙ — same idiom, same place. Opens the schedule roster. */
  const schedBtn = el('button', 'legacy-btn legacy-btn-secondary ask-sched-btn', '⏱'); schedBtn.type = 'button';
  schedBtn.setAttribute('aria-label', 'Scheduled questions');
  schedBtn.title = 'Questions the desk asks itself on a schedule — it runs with this page shut';
  schedBtn.addEventListener('click', () => openAskSched(pinNow(), schedBtn));
  const sysBtn = el('button', 'legacy-btn legacy-btn-secondary', '⚙'); sysBtn.type = 'button';
  sysBtn.setAttribute('aria-label', 'Edit the Ask-the-desk system prompt');
  sysBtn.addEventListener('click', () => openSysPromptModal(pinNow(), sysBtn));
  const err = el('p', 'lock-error', ''); err.setAttribute('role', 'alert'); err.hidden = true;
  return { toolbar, clearBtn, thread, form, input, btn, stopBtn, verifyBtn, schedBtn, sysBtn, err, setVerify, verifyArmed: () => askVerify };
}

function askTierSwitch(thread, pinNow) {
  /* The model switch (desk_021) — the owner's, so only for an unlocked desk. Its OWN row, deliberately NOT
     inside .ask-toolbar: that toolbar is display:none while Clear is hidden, which is every desk with no
     saved history, and a switch nobody can see is the failure to avoid. Toggle buttons in a group
     (aria-pressed), not radios: choosing writes to the database, so arrow keys must not write on the way past. */
  const tierBox = el('div', 'ask-tier');
  tierBox.appendChild(el('span', 'ask-tier-label', 'Model'));
  const tierGroup = el('div', 'ask-tier-group');
  tierGroup.setAttribute('role', 'group'); tierGroup.setAttribute('aria-label', 'Ask-the-desk model');
  let tierRefocus = null;   /* the option the owner used: every option is disabled while a save runs, which drops keyboard focus to <body> */
  const tierBtns = ASK_MODELS.map(m => {
    const b = el('button', 'ask-tier-opt', m.label); b.type = 'button'; b.dataset.model = m.id;
    b.addEventListener('click', () => { if (askTierCanChoose(askTier) && m.id !== askTier.stored) tierRefocus = m.id; askTierWrite(pinNow(), m.id); });   /* only a click that WILL write arms the focus return */
    tierGroup.appendChild(b);
    return b;
  });
  const tierRetry = el('button', 'legacy-btn legacy-btn-secondary ask-tier-retry', 'Try again'); tierRetry.type = 'button';
  tierRetry.addEventListener('click', () => { tierRefocus = '*'; askTierRead(pinNow()); });   /* '*' = whichever option ends up selected */
  const tierNote = el('p', 'ask-tier-note', ''); tierNote.setAttribute('role', 'status');
  tierBox.appendChild(tierGroup); tierBox.appendChild(tierRetry);
  tierBox.appendChild(el('span', 'ask-tier-cap', 'Applies to every question, visitors included.'));
  tierBox.appendChild(tierNote);
  /* Everything below comes FROM askTier. `disabled` is decided here and nowhere else, from the guard. */
  const paintTier = () => {
    /* A note appearing or going changes this row's height, and on a stacked layout the thread gives that room back —
       so a thread scrolled to its newest line would slide that line (the proof line) out of view. Keep it at the end. */
    const atEnd = thread.scrollHeight - thread.scrollTop - thread.clientHeight < 4;
    const can = askTierCanChoose(askTier);
    const shown = askTier.phase === 'stored' || askTier.phase === 'saving' ? askTier.stored : null;
    tierBtns.forEach(b => {
      b.disabled = !can;
      b.setAttribute('aria-pressed', b.dataset.model === shown ? 'true' : 'false');
    });
    tierRetry.hidden = !(askTier.phase === 'failed' || askTier.phase === 'empty');   /* before the focus block below, which may land on it */
    /* give focus back to what the owner was using, once it can take it — but only if focus was LOST (WCAG 2.4.3); a move
       the owner made meanwhile is theirs. A disabled or hidden control drops focus to <body> in some engines and stays
       "active" in others, so a hidden Try again counts as lost too. */
    const a = document.activeElement;
    /* Engines differ on WHEN a focused control that has just been disabled or hidden stops being the active element: older
       Chromium drops it to <body> at once, current Chromium, WebKit and Firefox keep naming the dead control until the next
       rendering update (CI saw exactly this). So "lost" is "nowhere" OR "on a control of THIS switch that can no longer take it". */
    const lost = !a || a === document.body || (tierBox.contains(a) && (a.disabled || a.hidden));
    if (can && tierRefocus) {
      const f = tierBtns.find(x => tierRefocus === '*' ? x.getAttribute('aria-pressed') === 'true' : x.dataset.model === tierRefocus);
      tierRefocus = null;
      if (f && lost) f.focus({ preventScroll: true });
    } else if (askTier.phase === 'failed' || askTier.phase === 'empty') {
      const wanted = tierRefocus;
      tierRefocus = null;   /* a stale target must not pull focus back later */
      if (wanted && lost) tierRetry.focus({ preventScroll: true });   /* the save or the retry failed: Try again is the one control left to use */
    }
    tierNote.textContent = askTier.note;
    if (atEnd) thread.scrollTop = thread.scrollHeight;
  };
  return { tierBox, paintTier };
}

function askLayout(body, ui, tier, authed, pinNow) {
  const { toolbar, thread, form, input, btn, stopBtn, verifyBtn, schedBtn, sysBtn, err } = ui;
  const { tierBox, paintTier } = tier;
  form.appendChild(input); form.appendChild(btn); form.appendChild(stopBtn);
  /* Verify costs extra and the server ignores it for an open question; ⏱ and ⚙ are PIN RPCs */
  if (authed) { form.appendChild(verifyBtn); form.appendChild(schedBtn); form.appendChild(sysBtn); }
  if (authed) body.appendChild(toolbar);   /* Clear wipes the saved conversation — a PIN RPC; an open visitor has none */
  body.appendChild(thread); if (authed) body.appendChild(tierBox); body.appendChild(form); body.appendChild(err);
  if (authed) { askTierPaint = paintTier; paintTier(); askTierRead(pinNow()); }
  body.appendChild(el('p', 'ai-disclaimer', authed
    ? 'The desk assistant researches the web and pulls live quotes, and gives directional views on your own positions. AI-generated; can make mistakes. Not financial advice.'
    : 'The desk assistant researches the web and pulls live quotes, and gives directional views. AI-generated; can make mistakes. Not financial advice.'));
  if (!authed) {
    body.appendChild(el('p', 'lock-explain ask-open-note',
      'Open to visitors — a limited number of questions a day, nothing is saved, and it knows nothing about the accounts. Unlock the desk for saved history, your positions and scheduled questions.'));
  }
}

/* What goes under an answer in the thread: its sources, the model that produced it, when it came in. */
function askThreadWriters(thread, authed) {
  /* sources footer (FR-TR2): web citations rendered as safe links (textContent).
     COLLAPSED behind one "Sources (N)" line (owner 2026-10-14: "Collapse them" — six headline links under every
     answer crowded the thread). A native <details>, so Enter/Space and a tap open it with no script, and it is drawn
     CLOSED every time — a new answer and a replayed one alike. N counts the links actually drawn. */
  const appendSources = sources => {
    if (!sources || !sources.length) return;
    const list = el('div', 'ask-sources-list');
    sources.slice(0, 6).forEach(s => {
      if (!s || !s.url) return;
      /* only http(s) — never let a javascript:/data: URL from a web result
         (or tampered memory row) become a clickable href */
      let href = null;
      try { const u = new URL(s.url); if (u.protocol === 'https:' || u.protocol === 'http:') href = u.href; } catch { /* not a URL */ }
      if (!href) return;
      const link = document.createElement('a');
      link.href = href; link.target = '_blank'; link.rel = 'noopener noreferrer';
      link.textContent = s.title || s.url;
      list.appendChild(link);
    });
    const n = list.childElementCount;
    if (!n) return;
    const foot = el('details', 'ask-sources');
    foot.appendChild(el('summary', '', 'Sources (' + n + ')'));
    foot.appendChild(list);
    /* Opening grows the thread under the pointer; keep the links on screen INSIDE the thread (never the page),
       and never push the "Sources" line itself out of view when the list is taller than the thread. */
    foot.addEventListener('toggle', () => {
      if (!foot.open) return;
      const t = thread.getBoundingClientRect(), f = foot.getBoundingClientRect();
      const over = f.bottom - t.bottom;
      if (over > 0) thread.scrollTop += Math.min(over, Math.max(0, f.top - t.top));
    });
    thread.appendChild(foot);
  };

  /* PROOF that the switch is honoured (desk_021): under an answer, the model the PROVIDER says produced it
     and where the choice came from. Only the owner's unlocked desk ever draws it — the server tells nobody
     else, and a reply that carries a model to a visitor anyway renders nothing. Asking the model which model
     it is proves nothing; this is the server saying it. `fallback` is claimed only when the server NAMED a
     source and it was not the stored setting: an older server that sends none must not be made to look wrong. */
  const TIER_SOURCES = { row: 'the stored setting', override: 'the ASK_MODEL secret', default: 'the built-in default' };
  const appendModelProof = res => {
    if (!authed || !res || typeof res.model !== 'string' || !res.model) return;
    const named = typeof res.tierSource === 'string' && res.tierSource;
    const fallback = !!named && named !== 'row';
    const line = el('p', 'ask-model', 'Answered by ' + askModelLabel(res.model) + (fallback ? ' · fallback — the stored model was not used' : ''));
    line.title = 'Reported by the model provider: ' + res.model + (named ? '. Chosen by ' + (TIER_SOURCES[named] || named) + '.' : '.');
    thread.appendChild(line);
  };
  /* WHEN an answer came in (owner 2026-10-15), under every answer — a live one, a replayed one and a visitor's alike
     (the model line is the owner's alone; the time is not private). Pacific, date always drawn (`askWhen`); the exact
     instant with its year is the tooltip. A live answer is stamped when its reply LANDS in this tab; a replayed one
     carries the row's own `created_at` (the moment it was stored, within a second of the same). A missing or junk time
     draws no line. */
  const appendWhen = iso => {
    const w = askWhen(iso);
    if (!w) return;
    const line = el('p', 'ask-when', w.t);
    line.title = 'Answer received ' + w.full;
    thread.appendChild(line);
  };
  /* On a failed question the owner is told which model was asked for, so a provider refusing one model is
     diagnosable from the screen (the server sends it to the owner only). */
  const askedModelTag = res => (authed && res && typeof res.model === 'string' && res.model) ? ' (model: ' + askModelLabel(res.model) + ')' : '';
  return { appendSources, appendModelProof, appendWhen, askedModelTag };
}

let askOn = null;   /* the unlocked panel on the screen: its controls and its writers */
const ASK_UNREAD = 'Could not load your saved conversation — earlier questions may exist but are not shown.';
/* One saved exchange at the end of the thread. Its question is marked `kept`: it stands in the saved conversation. */
function askRowDraw({ thread }, { appendSources, appendModelProof, appendWhen }, r) {
  /* Replay the scheduled marker the live path already draws (desk_019).
     The styling and the intent predate this — what was missing is that
     REPLAYED rows had no way to know, so every brief the desk asked itself
     came back looking like a question the owner had typed and forgotten.
     Rows written before desk_019 have no origin and render unmarked, which
     is honest: nothing recorded where they came from. */
  const sched = r.origin === 'scheduled';
  const qEl = el('p', 'ask-q' + (sched ? ' ask-q--sched' : ''), r.question);
  if (sched) qEl.title = 'Asked automatically on a schedule';
  qEl.dataset.kept = '1';
  thread.appendChild(qEl);
  thread.appendChild(el('p', 'ask-a', r.answer));
  appendWhen(r.created_at);
  /* desk_022: the history now carries `model` for the owner's PIN, and only when it is a real provider id (the
     morning Routine's rows are null). The same line as a live answer, in the same place; no `tierSource` is
     stored, so a replayed line can never claim a fallback. */
  appendModelProof(r);
  appendSources(r.sources);
}
/* The conversation as it is saved now, against the one on the screen: an exchange from elsewhere (another device, a
   scheduled question, one this tab stopped waiting for) comes in, one cleared elsewhere goes, and the rest is not touched. */
const ASK_KEPT_MAX = 40;   /* the saved conversation hands back its last 40 */
function askHistoryShow(rows) {
  const { ui, write } = askOn, { thread, clearBtn, err } = ui;
  const atEnd = thread.scrollHeight - thread.scrollTop - thread.clientHeight < 4, at = thread.scrollTop;
  const top = [...thread.children].find(n => n.offsetTop + n.offsetHeight > thread.offsetTop + at), topAt = top ? top.offsetTop : 0;
  const groups = [];
  for (const n of thread.children) {
    if (n.classList.contains('ask-q')) groups.push({ q: n, nodes: [n], a: null });
    else if (groups.length) {
      const g = groups[groups.length - 1];
      g.nodes.push(n);
      if (n.classList.contains('ask-a') && !n.classList.contains('ask-a--stopped')) g.a = n;
    }
  }
  const same = (g, r) => !g.row && askWords(g.q.textContent) === askWords(r.question) && (g.a ? g.a.textContent === r.answer : null);
  const left = rows.filter(r => { const g = groups.find(x => same(x, r)); if (g) { g.row = r; g.q.dataset.kept = '1'; } return !g; });
  for (const r of left) { const g = groups.find(x => same(x, r) === null); if (g) g.row = r; }   /* asked here, and never answered here */
  for (const g of groups) if (!g.row && g.q.dataset.kept && rows.length < ASK_KEPT_MAX) for (const n of g.nodes) n.remove();
  for (const r of left) {
    const g = groups.find(x => x.row === r), n = thread.childNodes.length;
    askRowDraw(ui, write, r);
    if (!g) {   /* in its place: before the next saved one that is on the screen */
      const next = rows.slice(rows.indexOf(r) + 1).map(x => groups.find(y => y.row === x)).find(Boolean);
      if (next) next.q.before(...[...thread.childNodes].slice(n));
      continue;
    }
    g.q.after(...[...thread.childNodes].slice(n + 1));
    thread.lastChild.remove();   /* the question is on the screen already */
    for (const x of g.nodes) if (x !== g.q) x.remove();
    g.q.dataset.kept = '1';
    const lost = askLost.get(askWords(r.question));
    if (!lost || lost.el !== g.q) continue;
    askLost.delete(askWords(r.question)); err.hidden = true;   /* its lost answer is here: asked again, it is a new question */
    if (lost.verify && lost.verify === askArmed) ui.setVerify(false);
  }
  if (err.textContent === ASK_UNREAD) err.hidden = true;
  clearBtn.hidden = !thread.firstChild;
  thread.scrollTop = atEnd ? thread.scrollHeight : at + (top && top.isConnected ? top.offsetTop - topAt : 0);
}
liveJoin({
  data: ['chat'], area: '#askBody', open: () => !!askOn, held: () => (askInUse() && (askBusy || askOn.ui.input.value.trim() !== askOn.ui.sent)) || askOn.ui.loading,   /* a question sent and left in the box is not being typed */
  now: () => askOn.ui.thread.lastChild,
  read: () => deskChatHistory(deskTabPin()),
  show: askHistoryShow,
});
/* The model switch, turned on another device. A read of it that failed here before is put right too. */
liveJoin({
  data: ['model'], area: '#askBody .ask-tier', open: () => !!askTierPaint, held: () => ['unread', 'saving'].includes(askTier.phase), now: () => askTierGen,
  read: async () => { const out = await deskGetAskModel(deskTabPin()); return out.ok ? out : null; },
  show: ({ model }) => { if (model !== askTier.stored && ASK_MODELS.some(m => m.id === model)) askTierSet({ phase: 'stored', stored: model, note: '' }); },
});

function askReplay(ui, write, pinNow) {
  const { thread, input, btn, clearBtn, err } = ui;
  ui.loading = true;
  input.disabled = true; btn.disabled = true;
  deskChatHistory(pinNow()).then(rows => {
    /* A failed read is not an empty history — an empty thread would tell the
       owner there is nothing saved when it may all still be there. */
    if (rows === null) {
      err.textContent = ASK_UNREAD;
      err.hidden = false;
    }
    (rows || []).forEach(r => askRowDraw(ui, write, r));
    clearBtn.hidden = !(rows && rows.length);
    thread.scrollTop = thread.scrollHeight;
  }).catch(() => {}).finally(() => {
    ui.loading = false;
    if (btn.isConnected) document.getElementById('askBody').style.minHeight = '';   /* drawn again meanwhile: that drawing lets go of it */
    input.disabled = false;
    if (btn.getAttribute('aria-busy') !== 'true') btn.disabled = false;   /* a scheduled question run meanwhile gives it back itself */
  });
}

function askWireClear(ui, pinNow) {
  const { thread, clearBtn, err } = ui;
  clearBtn.addEventListener('click', async () => {
    if (!confirm('Clear the entire saved conversation? This permanently deletes all stored history.')) return;
    const free = deskBusy(clearBtn, 'Clearing…');
    err.hidden = true;
    const held = [...thread.childNodes];   /* what this press clears: a question asked after a late answer stays */
    const out = await deskChatClear(pinNow()).catch(deskFailed);
    free();
    if (out && out.ok) {
      err.hidden = true;
      while (thread.firstChild) thread.removeChild(thread.firstChild); clearBtn.hidden = true;
    } else {
      /* Say so: nothing was deleted, and a silent no-op reads as a dead button. */
      deskErr(err, deskWhy(out, 'Could not clear the saved conversation — nothing was deleted. Try again.', 'No answer came. The conversation may still be cleared: it goes from here when the desk answers. Pressing Clear again does no harm.'), clearBtn);
      deskLate(out, err, 'The answer came late: the conversation is cleared.', (v, ok) => { if (ok) { for (const n of held) n.remove(); clearBtn.hidden = !thread.firstChild; } });
    }
  });
}

/* ONE send path for a typed question and a scheduled one. They differ only in
   where the text came from and whether the question line is marked, so
   sharing this keeps a scheduled answer identical to a typed one in the
   thread, in desk_chat_memory, and in how failures surface. */
/* The questions whose answer was lost, by their words: { at, ran, el, verify, told } = when it went out, how long it was out, its line in the thread, the Verify arm it used up, and whether
   he was told that it may still be running. */
const askLost = new Map();
let askArmed = 0;   /* which press of Verify is armed: an answer disarms only its own */
/* A lost question may still be running: `most` is the desk's own limit on one (350 s), and a little; one that failed within `quick` never got there. */
const ASK_RUN = { quick: 3_000, most: 360_000 };
/* as the desk stores it: without the typed "check this one" mark (VERIFY_MARK, supabase/functions/desk-ask) */
const askWords = q => String(q || '').replace(/(?:^|\s)[/!]?ask[_-]?verify\b|(?:^|\s)[/!]verify\b/i, ' ').replace(/\s+/g, ' ').trim();
function askSender(ui, write, authed, pinNow) {
  const { thread, input, btn, stopBtn, clearBtn, err, setVerify } = ui;
  const { appendSources, appendModelProof, appendWhen, askedModelTag } = write;
  async function runAsk(q, { scheduled = false } = {}) {
    if (askBusy && btn.getAttribute('aria-busy') !== 'true') deskErr(err, 'Your last question is still being answered. Ask this one when it is done.', btn);   /* the panel was drawn again meanwhile: its button does not say "Asking…" */
    if (!q || askBusy) return;
    askBusy = true;
    ui.sent = q;
    err.hidden = true;
    /* The composer STAYS ENABLED while a question is in flight (owner request
       2026-08-01). Disabling it was the old way of saying "busy", but it also
       took away the one thing someone reaching for Stop wants next: typing the
       question they meant. askBusy still guards against a second send. */
    const free = deskBusy(btn, 'Asking…');
    askAbort = new AbortController();
    stopBtn.hidden = false;
    const qEl = el('p', 'ask-q' + (scheduled ? ' ask-q--sched' : ''), q);
    /* Marked so the owner can tell at a glance what they asked from what the
       desk asked on their behalf — otherwise a scheduled answer reads as a
       question they forgot writing. */
    if (scheduled) qEl.title = 'Asked automatically on a schedule';
    thread.appendChild(qEl);
    thread.scrollTop = thread.scrollHeight;
    /* Read once, here, so a mid-flight toggle can't change what THIS question
       was sent with — the arm the owner set when they pressed Ask is the arm
       that applies to the answer they get back. */
    const verifyThis = ui.verifyArmed();
    const answered = (r, at) => { thread.appendChild(el('p', 'ask-a', r.answer)); appendWhen(at); appendModelProof(r); appendSources(r.sources); clearBtn.hidden = false;
      if (r.memoryStored || r.created_at) qEl.dataset.kept = '1';   /* it is in the saved conversation: cleared there, it goes here too (askHistoryShow) */
    };
    const words = askWords(q), last = askLost.get(words), disarm = arm => { if (arm && arm === askArmed) setVerify(false); };
    const again = authed && last && Date.now() - last.at < 3_600_000 ? last : null;   /* an hour on, he wants a new answer */
    if (again) {
      /* the same question again after its answer was lost: the desk may have it, and asking twice costs twice */
      const rows = await Promise.race([deskChatHistory(pinNow()), new Promise(r => askAbort.signal.addEventListener('abort', () => r(null)))]);
      const stopped = askAbort.signal.aborted;   /* Stop, pressed while it only looked: nothing has been asked */
      /* an answer already on the screen is not the lost one; the same words can be the answer twice, so each one drawn stands for one stored */
      const drawn = [...thread.querySelectorAll('.ask-q + .ask-a')].filter(a => askWords(a.previousElementSibling.textContent) === words).map(a => a.textContent);
      const had = (rows || []).filter(r => {
        if (askWords(r.question) !== words) return false;
        const k = drawn.indexOf(r.answer);
        if (k >= 0) drawn.splice(k, 1);
        return k < 0 && Date.parse(r.created_at) > again.at - 600_000;
      }).pop();
      const landed = askLost.get(words) !== again;   /* its late answer came while this looked: it is drawn under its own line */
      const running = rows && !had && !again.told && again.ran >= ASK_RUN.quick && Date.now() - again.at < ASK_RUN.most;
      if (landed || stopped || !rows || had || running) {
        free(); input.disabled = btn.disabled = !!ui.loading; stopBtn.hidden = true; askAbort = null; askBusy = false;
        if (landed) {
          qEl.remove();
          if (!scheduled) input.value = '';
          deskErr(err, 'Done: the answer has just come. It is under its question.', btn, true);
          return { ok: true };
        }
        if (stopped) { qEl.remove(); deskErr(err, 'Stopped before it was asked again.', btn, true); return { ok: false, stopped: true }; }
        if (!rows) { qEl.remove(); deskErr(err, 'Could not check whether the desk has already answered this. Try again in a moment.', btn); return { ok: false }; }
        if (running) { again.told = true; qEl.remove(); deskErr(err, 'No answer is saved yet: the desk may still be working on it. Wait a little and press again to look; if there is still none, it is asked a second time.', btn); return { ok: false }; }
        askLost.delete(words);
        if (again.el.isConnected) again.el.remove();   /* asked once: one line, with its answer under it */
        answered(had, had.created_at);
        disarm(again.verify);
        if (!scheduled) input.value = '';
        deskErr(err, 'Done: the desk had answered this the first time.', btn, true);
        thread.scrollTop = thread.scrollHeight;
        return { ok: true, ...had };
      }
    }
    const askedAt = Date.now(), arm = verifyThis ? askArmed : 0;
    const res = await deskAsk(pinNow(), q, buildAskContext(), askAbort.signal, verifyThis)
      .catch(e => (e && e.name === 'AbortError')
        ? { ok: false, stopped: true }
        : { ...deskFailed(e), error: deskWhy(e, 'Could not reach the ask service — try again in a moment.', authed
          ? 'No answer came. The desk may still finish this one: ask it again and the page checks first.'
          : 'No answer came. The desk may still finish this one, and it counts toward today’s open questions either way.') });
    const arrivedAt = new Date().toISOString();   // when the reply landed, read before anything is drawn
    if (input.value.trim() === q) liveTyped.delete(input);
    if (res && res.lost) askLost.set(words, { at: askedAt, ran: Date.now() - askedAt, el: qEl, verify: arm }); else askLost.delete(words);
    free(); input.disabled = btn.disabled = !!ui.loading;   /* the history's load gives them back if it is still out */
    stopBtn.hidden = true;
    askAbort = null;
    askBusy = false;
    if (res && res.ok) {
      answered(res, arrivedAt);
      /* Disarm on a delivered answer — see the note where the button is built. */
      disarm(arm);
      if (!scheduled) input.value = '';
    } else if (res && res.stopped) {
      /* Not an error line — the owner did this on purpose, and a red error for
         a deliberate act reads as a fault. It is also NOT silent: the run keeps
         going on the server, so the answer lands in desk_chat_memory and WILL
         replay on the next reload. Saying so here is the only thing that stops
         that looking like a bug later. */
      const note = el('p', 'ask-a ask-a--stopped', authed
        ? 'Stopped. The desk finishes this one anyway — its answer will appear here once it is in.'
        : 'Stopped. The desk finishes this one anyway — it still counts toward today’s open questions, and the answer is not saved.');
      note.title = 'Stopping ends the wait in this tab; it cannot call back a question already sent.';
      thread.appendChild(note);
      clearBtn.hidden = false;
    } else {
      deskErr(err, ((res && res.error) || 'Something went wrong — try again.') + askedModelTag(res), btn);
      /* late, it goes under its own question, whatever has been asked since */
      deskLate(res, err, (v, ok) => (ok ? 'The answer came late: it is under its question.' : 'The answer came late: ' + ((v && v.error) || 'something went wrong — try again.')), (v, ok) => {
        if (!ok) return;
        disarm(arm);
        if (!qEl.isConnected) { if (authed && !askInUse()) renderAsk(); return; }   /* the panel was drawn again meanwhile: the saved conversation has it */
        if (askLost.has(words) && askLost.get(words).el === qEl) askLost.delete(words);
        for (let x = qEl.nextElementSibling; x && !x.classList.contains('ask-q'); x = x.nextElementSibling) if (x.matches('.ask-a:not(.ask-a--stopped)')) return;   /* read from the saved conversation meanwhile (askHistoryShow) */
        const n = thread.childNodes.length;
        answered(v, new Date().toISOString());
        qEl.after(...[...thread.childNodes].slice(n));
      });
    }
    thread.scrollTop = thread.scrollHeight;
    return res;
  }
  return runAsk;
}

/* Ask-the-desk system prompt (desk_009) — an on-demand modal (owner request
   2026-07-23) opened via the ⚙ trigger at the far right of the Ask button
   (see renderAsk()). Editable immediately on open; Save & exit saves via
   desk_save_system_prompt and closes, ✕/backdrop close without saving.
   desk-ask reads this table live on every question, so a saved edit takes
   effect on the very next question — no code change or redeploy needed. */
const SYS_PROMPT_MAX = 20000;   // matches the database's left(new_content, 20000) cap
function updateSysPromptCounter() {
  const textEl = document.getElementById('sysPromptText');
  const counter = document.getElementById('sysPromptCounter');
  const left = SYS_PROMPT_MAX - textEl.value.length;
  counter.textContent = left.toLocaleString() + ' characters left';
  counter.classList.toggle('sys-prompt-counter--low', left < 1000);
}
function closeSysPromptModal() {
  closeModal(document.getElementById('sysPromptBackdrop'));
}
let sysPromptGen = 0;   /* a slow read from an earlier open must not land on a later one */
let sysPromptSeen = null, sysPromptSent = null;   /* the text as this window read it, which the server compares before it saves (desk_031), and one sent that got no answer */
async function openSysPromptModal(pin, opener) {
  const backdrop = document.getElementById('sysPromptBackdrop');
  const textEl = document.getElementById('sysPromptText');
  const stamp = document.getElementById('sysPromptStamp');
  const err = document.getElementById('sysPromptErr');
  const submitBtn = document.getElementById('sysPromptSubmit');
  const gen = ++sysPromptGen;
  err.hidden = true;
  openModal(backdrop, { restoreFocusTo: opener, onDismiss: closeSysPromptModal });
  /* Save stays OFF until a read has actually succeeded. This is a replace of the
     one live row, and the text in the box is only the owner's prompt if the read
     landed: mid-load it is the word "Loading…", and after a failed read it is
     whatever they type into an empty box — either way Save would overwrite the
     real prompt (which exists nowhere else) with the wrong text. */
  submitBtn.disabled = true;
  textEl.value = 'Loading…'; textEl.disabled = true;
  const out = await deskGetSystemPrompt(pin);
  if (gen !== sysPromptGen) return;
  if (!out.ok) {
    textEl.value = '';
    stamp.textContent = '—';
    deskErr(err, deskWhy(out, 'Could not load the system prompt', 'No answer came with the system prompt') + ', so Save is off. Close this and reopen it to try again.');
    updateSysPromptCounter();
    deskLate(out, null, '', (v, ok) => { if (ok && gen === sysPromptGen && !backdrop.hidden) { err.hidden = true; sysPromptShow(v); } });
    return;
  }
  sysPromptShow(out);
}
function sysPromptShow(out) {
  const textEl = document.getElementById('sysPromptText'), stamp = document.getElementById('sysPromptStamp'), submitBtn = document.getElementById('sysPromptSubmit');
  textEl.disabled = false;
  sysPromptSeen = out.content; sysPromptSent = null;
  submitBtn.disabled = submitBtn.getAttribute('aria-busy') === 'true';   /* a save from the last opening may still be out */
  textEl.value = out.content;
  stamp.textContent = out.updatedAt ? 'Saved ' + fmtClock(out.updatedAt) : '—';
  updateSysPromptCounter();
  textEl.focus();
}
function wireSysPromptModal() {
  const textEl = document.getElementById('sysPromptText');
  const stamp = document.getElementById('sysPromptStamp');
  const err = document.getElementById('sysPromptErr');
  const submitBtn = document.getElementById('sysPromptSubmit');

  textEl.addEventListener('input', updateSysPromptCounter);
  document.getElementById('sysPromptCloseBtn').addEventListener('click', () => closeSysPromptModal());

  submitBtn.addEventListener('click', async () => {
    const content = textEl.value.trim();
    if (!content) { deskErr(err, 'System prompt can’t be empty.'); return; }
    if (!confirm('This changes how Ask-the-desk behaves for every future question. Save?')) return;
    const pin = sessionStorage.getItem('desk_pin');
    const free = deskBusy(submitBtn, 'Saving…'), gen = sysPromptGen;
    err.hidden = true;
    let out = await deskSetSystemPrompt(pin, sysPromptSeen, content);
    /* what stands there is this very text: a press before this one, whose answer was lost, saved it */
    if (out.changed && out.changed.content === content) out = { ok: true };
    /* or an earlier text of this window, saved the same way: it goes on from that one */
    else if (out.changed && gen === sysPromptGen && out.changed.content === sysPromptSent) out = await deskSetSystemPrompt(pin, sysPromptSeen = sysPromptSent, content);
    if (gen === sysPromptGen) sysPromptSent = out.lost ? content : null;
    free();
    if (!out.ok && gen !== sysPromptGen) {   /* its window was closed: said on the panel it was opened from */
      deskErr(document.querySelector('#askBody .lock-error'), deskWhy(out, out.changed ? 'The system prompt was not saved: it was changed on another device meanwhile.' : 'The system prompt was not saved. Open it and save it again.', 'No answer came to the system prompt’s save. Open it and check what is stored.'), document.getElementById('askBody'));
    }
    submitBtn.disabled = textEl.disabled;   /* opened again while the save was out: Save stays off until that read is in */
    if (gen !== sysPromptGen) return;   /* closed, or opened again, while the save was out: that window is left alone */
    if (!out.ok) {
      deskErr(err, deskWhy(out, out.changed ? 'Not saved: these instructions were changed on another device since this window was opened. Copy your text, then close this and open it again to see them as they are now.' : out.lost ? 'Could not reach the desk. It may have been saved all the same; saving again does no harm.' : 'Could not save — try again.', 'No answer came. It may have been saved all the same; saving again does no harm.'));
      deskLate(out, err, 'The answer came late: it was saved.', (v, ok) => { if (ok && gen === sysPromptGen && v.updatedAt) stamp.textContent = 'Saved ' + fmtClock(v.updatedAt); });
      return;
    }
    if (out.updatedAt) stamp.textContent = 'Saved ' + fmtClock(out.updatedAt);
    closeSysPromptModal();
  });
}
