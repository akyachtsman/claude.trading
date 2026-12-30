/* The money side of the AI answer check: what a model call cost, what one could cost at worst, and the two stops —
   inside a run (Budget) and across all runs ever made (capsUsed). Pure: no network, no clock. */

/* Dollars per million tokens, first-party list prices (platform.claude.com pricing page, read 2026-12-29). `long` applies to a
   request whose whole prompt, cached part included, is over 100,000 tokens. */
export const PRICES = {
  'claude-haiku-5-5': { in: 0.10, write: 0.125, write1h: 0.20, read: 0.01, out: 0.50, long: { in: 0.50, write: 0.625, write1h: 1, read: 0.05, out: 2.50 } },
  'claude-sonnet-5-5': { in: 2, write: 2.5, write1h: 4, read: 0.10, out: 10 },
  'claude-opus-5-5': { in: 4, write: 5, write1h: 8, read: 0.20, out: 20 },
  'claude-opus-5-6': { in: 4, write: 5, write1h: 8, read: 0.20, out: 20 },
};
export const SEARCH_USD = 0.01;      // one web search
export const TOTAL_LIMIT_USD = 36;   // every run of this check together, for good

const priceOf = (model) => {
  if (!Object.hasOwn(PRICES, model)) throw new Error('no price for model ' + String(model).slice(0, 40));
  return PRICES[model];
};

/* What a finished call cost, from the provider's own `usage`. Anything unreadable is null, and the caller then charges the worst case. */
export function costOf(model, usage) {
  const n = (v) => (v == null ? 0 : v);
  if (!usage || !Number.isFinite(usage.input_tokens) || !Number.isFinite(usage.output_tokens)) return null;
  const read = n(usage.cache_read_input_tokens), written = n(usage.cache_creation_input_tokens);
  const oneHour = Math.min(written, n(usage.cache_creation?.ephemeral_1h_input_tokens));
  let p = priceOf(model);
  if (p.long && usage.input_tokens + read + written > 100_000) p = p.long;
  const usd = (usage.input_tokens * p.in + (written - oneHour) * p.write + oneHour * p.write1h + read * p.read + usage.output_tokens * p.out) / 1e6
    + n(usage.server_tool_use?.web_search_requests) * SEARCH_USD;
  return Number.isFinite(usd) ? usd : null;
}

/* The most one call is taken to cost before it is made. With web tools the provider loops on its own inside one request (up to 10
   rounds), reading results that are not in our body: room is held for 200,000 tokens of them, read again on every round. */
export function worstCase(body) {
  const base = priceOf(body.model), p = base.long || base;
  const sent = Math.ceil(JSON.stringify(body).length / 2.5);
  const web = (body.tools || []).some((t) => /^web_/.test(String(t.type || '')));
  const out = (body.max_tokens || 0) * (web ? 3 : 1);
  const found = web ? 200_000 : 0;
  return ((sent + found) * p.write + (web ? 10 * (sent + found) * p.read : 0) + out * p.out) / 1e6 + (web ? 25 * SEARCH_USD : 0);
}

export class BudgetStop extends Error { constructor() { super('the run reached its spending cap'); this.name = 'BudgetStop'; } }

/* One run's cap. A call is made only when what is spent, plus the worst case of every call in flight, plus its own worst case, fits. */
export class Budget {
  constructor(cap) {
    if (!Number.isFinite(cap) || cap < 0 || cap > TOTAL_LIMIT_USD) throw new Error('bad cap');
    this.cap = cap; this.spent = 0; this.held = new Map(); this.next = 1; this.stopped = false;
  }
  get heldUsd() { let s = 0; for (const v of this.held.values()) s += v; return s; }
  fits(usd) { return this.spent + this.heldUsd + usd <= this.cap; }
  hold(body) {
    const usd = worstCase(body);
    if (!this.fits(usd)) { this.stopped = true; throw new BudgetStop(); }
    const id = this.next++;
    this.held.set(id, usd);
    return id;
  }
  /* `usd` null = the call's cost is unknown (it timed out, or its reply could not be read): the worst case is charged. */
  settle(id, usd) {
    const held = this.held.get(id);
    if (held === undefined) throw new Error('settled twice');
    this.held.delete(id);
    this.spent += usd === null ? held : usd;
  }
}

/* A finished run whose own sealed report shows it stayed under a lower figure counts at that figure (an upper bound, not its cost) instead of
   its cap. By run id, only with the user's yes, and never above the cap. A run with no readable report stays at its full cap. */
export const COUNTED_AT = { 52484058199: 14, 52483739662: 1, 52638333039: 5, 52700857355: 4 };

/* Across runs. Every run's cap is in its title, which cannot be edited afterwards, and counts IN FULL (but for COUNTED_AT) whatever the run
   spent, failed or was cancelled: nothing has to be remembered, and a lost record can only stop the check early. A title that cannot be read counts as
   the whole limit. `runs`: every run of the workflow, this one included. */
export const runTitle = (plan, cap) => `AI answer check: ${plan}, cap ${cap}`;
export function capsUsed(runs) {
  return runs.reduce((sum, r) => {
    const m = /^AI answer check: (?:check|small|full|fixes), cap (\d{1,2})$/.exec(String(r?.display_title ?? ''));
    if (!m) return sum + TOTAL_LIMIT_USD;
    return sum + Math.min(Number(m[1]), Object.hasOwn(COUNTED_AT, r.id) ? COUNTED_AT[r.id] : Infinity);
  }, 0);
}
