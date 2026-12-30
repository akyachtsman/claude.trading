/* The app's own code under test: supabase/functions/desk-ask and desk-news as committed, each question in a fresh `vm` context (a cold
   isolate), transpiled by the pinned esbuild. Nothing about how the app talks to the model is re-written here: the prompts, tools, limits
   and loops are the functions' own.

   Where each host the functions reach really goes:
     api.anthropic.com   the provider, through `net.model` (the one place the test key is, and the one place money is counted)
     quote-proxy         the app's live public price feed (`net.quote`): prices anyone can read, nothing is written by asking
     the rest of the database   the stand-ins below. No account, saved question, stored prompt or counter is read or written anywhere
     news feeds          `feeds` of the case, or the public feeds themselves (`net.feed`) when the case says `live`
   Any other host is refused. */
import vm from 'node:vm';
import path from 'node:path';
import { ROOT, transpile } from '../unit/lib.mjs';

export const SITE = 'https://akyachtsman.github.io';
const DB = 'https://db.supabase.test';
const PIN = 'test-pin';
const OWNER = '11111111-1111-1111-1111-111111111111';
const json = (v, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });

function boot(name, env, fetch, extra = {}) {
  let handler = null;
  const logs = [];
  const log = (...a) => logs.push(a.map(String).join(' ').slice(0, 1000));
  const mod = { exports: {} };
  const sandbox = {
    module: mod, exports: mod.exports,
    require: (id) => { if (id === 'npm:fast-xml-parser@4') return { XMLParser: FeedParser }; throw new Error('unexpected require ' + id); },
    Deno: { serve: (h) => { handler = h; }, env: { get: (k) => (Object.hasOwn(env, k) ? env[k] : undefined) } },
    fetch, Response, Request, Headers, AbortSignal, AbortController, URL, URLSearchParams, Intl, TextEncoder, TextDecoder,
    crypto: globalThis.crypto, setTimeout, clearTimeout, Date,
    console: { log, info: log, warn: log, error: log }, ...extra,
  };
  vm.createContext(sandbox);
  vm.runInContext(transpile(path.join(ROOT, 'supabase/functions', name, 'index.ts')), sandbox, { filename: name + '.cjs' });
  if (typeof handler !== 'function') throw new Error(name + ' did not start');
  const call = async (body) => {
    const res = await handler(new Request(`https://x.supabase.co/functions/v1/${name}`, {
      method: 'POST', headers: { 'content-type': 'application/json', origin: SITE }, body: JSON.stringify(body),
    }));
    return { status: res.status, body: await res.json().catch(() => null) };
  };
  return { call, logs };
}

/* One question to Ask the desk, as the page sends it with the PIN. `history` is the saved conversation it replays (made up). */
export async function askDesk({ model, prompt, question, context, verify = false, history = [] }, net) {
  const turns = [];   // every model request of the question, with its reply
  const stored = [];
  const fetch = async (url, init = {}) => {
    const u = new URL(String(url));
    if (u.hostname === 'api.anthropic.com') {
      const sent = JSON.parse(init.body);
      const got = await net.model(sent, init.signal);
      turns.push({ sent, got: got.data, status: got.status });
      return json(got.data, got.status);
    }
    if (u.origin === DB) {
      if (u.pathname === '/functions/v1/quote-proxy') return net.quote(JSON.parse(init.body), init.signal);
      if (u.pathname === '/rest/v1/rpc/desk_pin_who') return json(JSON.parse(init.body).pin === PIN ? { ok: true, id: OWNER, is_test: false } : { ok: false });
      if (u.pathname === '/rest/v1/desk_ask_model') return json([{ model }]);
      if (u.pathname === '/rest/v1/desk_system_prompt') return json([{ content: prompt }]);
      if (u.pathname === '/rest/v1/desk_chat_memory') {
        if ((init.method || 'GET') === 'GET') return json([...history].reverse());   // the function asks for the newest first
        stored.push(JSON.parse(init.body));
        return new Response(null, { status: 201 });
      }
    }
    throw new TypeError('refused host ' + u.hostname);
  };
  const app = boot('desk-ask', { SUPABASE_URL: DB, SUPABASE_SERVICE_ROLE_KEY: 'stand-in', ANTHROPIC_API_KEY: 'stand-in', OPEN_ASK_DAILY_CAP: '0' }, fetch);
  const t0 = Date.now();
  const r = await app.call({ pin: PIN, question, context, verify });
  const sys = turns[0]?.sent.system;
  return { system: Array.isArray(sys) ? sys.map((b) => b.text).join('\n\n') : sys, ...readTurns(turns), status: r.status, reply: r.body, ms: Date.now() - t0, logs: app.logs, stored: stored.length };
}

/* What the turns show: the searches and pages asked for, what the web gave back, and what the app's own tools answered. */
export function readTurns(turns) {
  const queries = [], fetches = [], cites = [], tools = [], webErrors = [], blankCalls = [];
  const names = new Map();
  for (const t of turns) {
    for (const b of t.got?.content ?? []) {
      // a web call with nothing to look up is refused by the provider: what it held instead, and who made it
      if (b.type === 'server_tool_use' && /^web_/.test(b.name) && !String(b.input?.query ?? b.input?.url ?? '').trim()) blankCalls.push({ tool: b.name, input: b.input, caller: b.caller?.type });
      if (b.type === 'server_tool_use' && b.name === 'web_search') queries.push(String(b.input?.query ?? ''));
      if (b.type === 'server_tool_use' && b.name === 'web_fetch') fetches.push(String(b.input?.url ?? ''));
      if (b.type === 'tool_use') names.set(b.id, { tool: b.name, input: b.input });
      if (/^web_(search|fetch)_tool_result$/.test(b.type) && b.content && !Array.isArray(b.content) && b.content.error_code) webErrors.push(b.content.error_code);
      for (const c of (b.type === 'text' && b.citations) || []) cites.push({ title: c.title, url: c.url, text: c.cited_text });
    }
    const last = t.sent.messages[t.sent.messages.length - 1];
    if (Array.isArray(last?.content)) for (const b of last.content) {
      if (b.type === 'tool_result' && names.has(b.tool_use_id)) tools.push({ ...names.get(b.tool_use_id), out: JSON.parse(b.content) });
    }
  }
  return { queries, fetches, cites, tools, webErrors, blankCalls, calls: turns.length, served: [...new Set(turns.map((t) => t.got?.model).filter(Boolean))], stops: turns.map((t) => t.got?.stop_reason ?? t.status) };
}

function newsApp(net, { feeds, live } = {}) {
  const seen = [];
  const fetch = async (url, init = {}) => {
    const u = new URL(String(url));
    if (u.hostname === 'api.anthropic.com') {
      const sent = JSON.parse(init.body);
      const got = await net.model(sent, init.signal);
      seen.push({ sent, got: got.data, status: got.status });
      return json(got.data, got.status);
    }
    if (u.origin === DB && u.pathname === '/rest/v1/rpc/desk_news_ai_take') return json(true);
    if (u.origin === SITE) return live ? net.feed(u.href, init) : json({ watch: feeds.map((f, i) => ({ group: f.group, src: f.src, url: `https://feed${i}.test/rss` })) });
    const mine = /^feed(\d+)\.test$/.exec(u.hostname);
    if (mine && feeds) return new Response(rss(feeds[Number(mine[1])].items), { status: 200 });
    if (live) return net.feed(u.href, init);
    throw new TypeError('refused host ' + u.hostname);
  };
  return { ...boot('desk-news', { SUPABASE_URL: DB, SUPABASE_SERVICE_ROLE_KEY: 'stand-in', ANTHROPIC_API_KEY: 'stand-in' }, fetch), seen };
}
/* The News box's helper: what was typed in, the search phrase out. */
export async function newsTopic(topic, net) {
  const app = newsApp(net);
  const t0 = Date.now();
  const r = await app.call({ action: 'interpret', topic });
  return { ...r.body, raw: app.seen[0]?.got?.content?.map((b) => b.text ?? '').join('') ?? null, ms: Date.now() - t0, logs: app.logs };
}
/* The Gauges panel's news watch over the case's headlines. */
export async function newsWatch(source, net) {
  const app = newsApp(net, source);
  const t0 = Date.now();
  const r = await app.call({ action: 'watch' });
  return { watch: r.body?.watch ?? null, listing: app.seen[0]?.sent?.messages?.[0]?.content ?? null, ms: Date.now() - t0, logs: app.logs };
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
const rss = (items) => `<rss><channel>${items.map((it, i) => `<item><title>${esc(it.title)}</title><link>https://news.example/${i}</link><pubDate>${new Date(it.at).toUTCString()}</pubDate></item>`).join('')}</channel></rss>`;

/* A stand-in for the XML package the function loads (nothing is downloaded): the plain RSS and Atom fields the function reads. */
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const text = (s) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e) => (
  e[0] === '#' ? String.fromCodePoint(/^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ENT[e.toLowerCase()] ?? m)).trim();
export class FeedParser {
  parse(xml) {
    const items = [...String(xml).matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)].map(([, body]) => {
      const f = (tag) => { const m = new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`, 'i').exec(body); return m ? text(m[1]) : undefined; };
      return { title: f('title'), link: f('link'), pubDate: f('pubDate'), source: f('source') };
    });
    return { rss: { channel: { item: items } } };
  }
}
