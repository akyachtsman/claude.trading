'use strict';
/* scripts/core/tables.js — sortable tables.
   One of the page's scripts: index.html loads them in order and they share one scope. */

/* ── sortable tables (design.md standard) ──────────────────────────────── */
/* The ONE comparator every sortable table uses (design.md): a blank sorts last, numbers as numbers, text A–Z with
   numeric runs read as numbers. Returns the ascending order; a caller multiplies by its direction. */
const sortBlank = v => v === '' || v === '—' || v == null;
function sortCompare(x, y, num) {
  if (sortBlank(x) && sortBlank(y)) return 0;
  if (sortBlank(x)) return 1;
  if (sortBlank(y)) return -1;
  return num ? x - y : ('' + x).localeCompare(y, undefined, { sensitivity: 'base', numeric: true });
}
function makeSortable(table) {
  const heads = [...table.tHead.rows[0].cells], body = table.tBodies[0];
  const go = th => {
    const i = th.cellIndex, num = th.dataset.type === 'number';
    const dir = th.getAttribute('aria-sort') === 'ascending' ? 'descending' : 'ascending';
    const s = dir === 'ascending' ? 1 : -1;
    heads.forEach(h => h.setAttribute('aria-sort', 'none'));
    th.setAttribute('aria-sort', dir);
    const val = tr => { const c = tr.cells[i]; return c.dataset.sort ?? c.textContent.trim(); };
    [...body.rows].sort((a, b) => {
      const x = val(a), y = val(b);
      /* a blank stays last in both directions */
      return sortBlank(x) || sortBlank(y) ? sortCompare(x, y, num) : sortCompare(x, y, num) * s;
    }).forEach(tr => body.appendChild(tr));
  };
  heads.forEach(th => {
    th.onclick = () => go(th);
    th.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(th); } };
  });
}
