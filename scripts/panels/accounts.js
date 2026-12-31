'use strict';
/* scripts/panels/accounts.js — Accounts and positions.
   One of the page's scripts: index.html loads them in order and they share one scope. */

/* ── account windows ───────────────────────────────────────────────────── */
function renderAccounts(accounts, lamp) {
  const grid = document.getElementById('accountGrid'), was = accountsAsLeft(grid);
  while (grid.firstChild) grid.removeChild(grid.firstChild);
  if (!accounts.length) {
    /* authed but pre-first-refresh: say so plainly instead of a blank grid */
    grid.appendChild(el('p', 'stamp',
      'No account data yet — the first IBKR snapshot lands after the next market close (retried each morning).'));
    return;
  }
  for (const a of accounts) {
    const panel = el('section', 'panel account'), left = was.get(a.key);
    panel.dataset.key = a.key;
    panel.setAttribute('aria-label', a.label + ' account');

    const head = el('div', 'panel-header');
    head.appendChild(el('span', 'key-dot key-dot--' + a.key));
    head.appendChild(el('h3', 'panel-title', a.label));
    head.appendChild(el('span', 'acct-code', a.code));
    head.appendChild(el('span', 'lamp ml-auto ' + lamp.cls, lamp.text));
    panel.appendChild(head);

    const navWrap = el('div', 'acct-nav');
    navWrap.appendChild(el('div', 'stat-label', 'Net liquidation'));
    navWrap.appendChild(el('div', 'hero-number', fmtUsd(a.nav)));
    panel.appendChild(navWrap);

    const stats = el('div', 'acct-stats');
    const dayPct = a.day / (a.nav - a.day) * 100;
    const statDefs = [
      ['Day P&L', fmtSigned(a.day) + ' (' + fmtPct(dayPct) + ')', a.day],
      ['Total unrealized', fmtSigned(a.total), a.total],
      ['Cash', fmtUsd0(a.cash), 0],
      ['Positions', String(a.positions.length), 0],
    ];
    for (const [label, value, sign] of statDefs) {
      const s = el('div', 'stat');
      s.appendChild(el('div', 'stat-label', label));
      s.appendChild(el('div', 'stat-value' + (sign > 0 ? ' up' : sign < 0 ? ' down' : ''), value));
      stats.appendChild(s);
    }
    panel.appendChild(stats);

    if (a.equity && a.equity.length > 1) {
      /* one-year trend window (252 trading days; fewer early on → renders
         what's accumulated). Owner ruling 2026-07-16. */
      const spark = sparkline(a.equity.slice(-252), 360, 56, seriesColor(a.key));
      spark.setAttribute('preserveAspectRatio', 'none');
      spark.classList.add('acct-spark');
      spark.setAttribute('role', 'img');
      spark.removeAttribute('aria-hidden');
      spark.setAttribute('aria-label', a.label + ' equity, recent history');
      panel.appendChild(spark);
    }

    const tblWrap = el('div', 'acct-positions');
    const table = el('table', 'data-table data-table--compact');
    const thead = document.createElement('thead');
    const hr = document.createElement('tr');
    for (const [name, type] of [['Symbol', 'text'], ['Mkt val', 'number'], ['Day %', 'number'], ['Unrl P&L', 'number']]) {
      const th = document.createElement('th');
      th.textContent = name; th.dataset.type = type;
      th.setAttribute('tabindex', '0'); th.setAttribute('aria-sort', 'none');
      th.setAttribute('scope', 'col');
      hr.appendChild(th);
    }
    thead.appendChild(hr); table.appendChild(thead);
    const tbody = document.createElement('tbody');
    const sortKey = v => { const n = fmtToNum(v); return Number.isFinite(n) ? n : ''; };
    for (const p of a.positions) {
      const tr = document.createElement('tr');
      const cells = [
        [p.sym + ' × ' + p.qty, p.sym, ''],
        [fmtUsd0(p.mkt), sortKey(p.mkt), ''],
        /* A missing day-% renders as an em dash, NEVER as 0.00% (fmtPct used to
           answer "+0.00%" for null — null >= 0 — so an unresolved symbol claimed
           the position finished flat: four option positions read 0.00% while one
           was down 38%). Sorted to the bottom rather than treated as zero, so an
           unknown never ranks between a loser and a winner. The sort key is
           BLANK, not -Infinity: makeSortable parks a blank last in BOTH
           directions (-Infinity led the column on an ascending click and printed
           "-Infinity" into data-sort). */
        [fmtPct(p.dayPct), sortKey(p.dayPct),
         p.dayPct > 0 ? 'up' : p.dayPct < 0 ? 'down' : ''],
        [fmtSigned(p.unrl), sortKey(p.unrl), p.unrl > 0 ? 'up' : p.unrl < 0 ? 'down' : ''],
      ];
      for (const [text, sort, cls] of cells) {
        const td = document.createElement('td');
        td.textContent = text; td.dataset.sort = sort;
        if (cls) td.className = cls;
        tr.appendChild(td);
      }
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    tblWrap.appendChild(table);

    /* Positions COLLAPSE, closed by default (owner request 2026-08-07: cut the
       accounts area by ~70%). The table is 176px of a 513px card, the single
       largest block, so the cut is not reachable while it is always open.
       It is a disclosure rather than a deletion: holdings are the account's
       actual contents, and a layout change must not be the thing that puts
       them out of reach. `hidden` (not display:none in CSS) so the state is
       readable from the DOM, and the button owns `aria-expanded`. */
    const posOpenKey = 'acct_pos_' + a.key;
    let posOpen = false;
    try { posOpen = localStorage.getItem(posOpenKey) === '1'; } catch { /* private mode */ }
    if (left) posOpen = left.open;
    const posBtn = el('button', 'acct-pos-toggle');
    posBtn.type = 'button';
    const paintPos = () => {
      posBtn.textContent = (posOpen ? 'Hide' : 'Show') + ' positions (' + a.positions.length + ')';
      posBtn.setAttribute('aria-expanded', posOpen ? 'true' : 'false');
      tblWrap.hidden = !posOpen;
    };
    posBtn.addEventListener('click', () => {
      posOpen = !posOpen;
      try { localStorage.setItem(posOpenKey, posOpen ? '1' : '0'); } catch { /* private mode */ }
      paintPos();
    });
    paintPos();
    panel.appendChild(posBtn);
    panel.appendChild(tblWrap);
    makeSortable(table);
    grid.appendChild(panel);
    if (left) left.put(panel);
  }
}
/* How the person left each account on the screen: its positions open or shut, the column they are sorted by, how far down
   they are scrolled and where the focus is. A redraw nobody asked for puts it all back. */
function accountsAsLeft(grid) {
  const keys = 'button, th', held = document.activeElement;
  return new Map([...grid.querySelectorAll('.account[data-key]')].map(p => {
    const ths = [...p.querySelectorAll('th')], by = ths.findIndex(t => t.getAttribute('aria-sort') !== 'none'), dir = by < 0 ? '' : ths[by].getAttribute('aria-sort');
    const box = p.querySelector('.acct-positions'), at = [box.scrollLeft, box.scrollTop], focus = [...p.querySelectorAll(keys)].indexOf(held);
    return [p.dataset.key, {
      open: !box.hidden,
      put(next) {
        const th = by < 0 ? null : next.querySelectorAll('th')[by];
        while (th && th.getAttribute('aria-sort') !== dir) th.click();
        next.querySelector('.acct-positions').scrollTo(...at);
        if (focus >= 0) next.querySelectorAll(keys)[focus].focus({ preventScroll: true });
      },
    }];
  }));
}

/* ── locked state (live mode, pre-auth) ────────────────────────────────── */
/* The desk is unlocked but the accounts payload did not arrive (Codex review,
   PR #201). Deliberately NOT the lock gate: the PIN is valid, so asking for it
   again is both wrong and useless. Retry re-runs the fetch with the PIN already
   held for this session. No balances are drawn, because there are none to draw. */
function renderAccountsUnavailable(why) {
  const grid = document.getElementById('accountGrid');
  if (!grid) return;
  while (grid.firstChild) grid.removeChild(grid.firstChild);
  const panel = el('section', 'panel panel-lock');
  const head = el('div', 'panel-header');
  head.appendChild(el('h3', 'panel-title', 'Accounts'));
  head.appendChild(el('span', 'lamp ml-auto lamp--stale', 'Unavailable'));
  panel.appendChild(head);
  const body = el('div', 'panel-body');
  const line = el('p', 'lock-explain', 'Your PIN worked — ' + (why || 'the desk just could not load your accounts') + '. Everything else on the page is unaffected.');
  line.setAttribute('role', 'alert');
  body.appendChild(line);
  const btn = el('button', 'legacy-btn', 'Retry');
  btn.type = 'button';
  btn.addEventListener('click', async () => {
    const pin = sessionStorage.getItem('desk_pin');
    if (!pin) return;
    deskBusy(btn, 'Loading…');
    await loadPrivate(pin);
    /* On success loadPrivate has replaced this panel; on failure it re-rendered
       a fresh one, so this node is gone either way — nothing to restore. */
  });
  body.appendChild(btn);
  panel.appendChild(body);
  grid.appendChild(panel);
}
