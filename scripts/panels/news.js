'use strict';
/* scripts/panels/news.js — News: the list, the topic box and its AI cleanup, the refresher.
   One of the page's scripts: index.html loads them in order and they share one scope. */

/* A search the owner asked for (a topic typed or cleared, "Search as typed") can take seconds, so the list says so from the
   press until rows for it land or it fails: this line on top, the earlier rows dimmed under it. '' = no search is out.
   A poll in the background sets nothing here. */
let newsSearching = '', newsSearchSeq = 0;
function paintNewsSearch(failed) {
  const list = document.getElementById('newsList');
  for (const n of list.querySelectorAll('.news-searching')) n.remove();
  if (newsSearching) list.setAttribute('aria-busy', 'true'); else list.removeAttribute('aria-busy');
  if (!newsSearching && !failed) return;
  const line = el('p', 'stamp news-searching' + (failed ? ' is-error' : ''), failed || newsSearching);
  line.setAttribute('role', failed ? 'alert' : 'status');
  list.prepend(line);
}
function searchNews() {
  const q = newsQueryInForce();
  newsSearching = q ? 'Searching for “' + q + '”…' : 'Loading all the headlines…';
  newsSearchSeq++;
  paintNewsSearch();
  document.getElementById('newsList').scrollTop = 0;
  /* force:true so the change is answered NOW. Without it a topic typed while
     the market is shut would sit behind the 60-minute cache and look dead. */
  refreshNews(true);
}
function renderNews(news, lamp) {
  /* the Gauges panel's news line runs today's headlines after its events: tell it the rows are new */
  if (typeof ggNewsLanded === 'function') ggNewsLanded();
  const list = document.getElementById('newsList');
  while (list.firstChild) list.removeChild(list.firstChild);
  paintNewsSearch();
  const lampEl = document.getElementById('newsLamp');
  lampEl.className = 'lamp ' + lamp.cls; lampEl.textContent = lamp.text;
  const stampEl = document.getElementById('newsStamp');
  if (stampEl) {
    if (DESK.mode === 'demo') applyStamp(stampEl, '', lastLabel(), '');
    else applyLampStamp(stampEl, lamp);
  }
  if (!news || !news.length) {
    /* An empty TOPIC search is an answer, not a fault — say which topic drew a
       blank rather than blaming the refresh, or the owner retries a sweep that
       is working. Read from the payload's echoed topic, never the input box:
       the box holds what they are typing now, the panel shows what came back. */
    const t = DESK.data.newsQuery || DESK.data.newsTopic;
    list.appendChild(el('p', 'stamp', t
      ? `No headlines for “${t}” — try a broader phrase, or clear the topic for the full sweep.`
      : 'No headlines in the latest snapshot — check back after the next refresh.'));
    return;
  }
  for (const n of news) {
    const row = el('div', 'news-row');
    /* The when-column stacks a DATE over the clock, and only when the row is
       not from today (see newsWhen). A bare clock on an old headline is what
       misled the owner: sorted by recency, a Jun 29 story sat fourth in an
       August feed reading "14:19", which is indistinguishable from this
       afternoon. The tooltip carries the exact instant either way. */
    const when = el('span', 'news-time');
    /* RECOMPUTED here, not read off the mapped row: `d` is a comparison against
       *now*, so one baked at 23:30 still says "today" after Pacific midnight.
       Demo rows carry no `ts` and keep their literal `d`. */
    const dLabel = n.ts ? newsDateLabel(n.ts) : n.d;
    if (n.ts) when.dataset.newsTs = n.ts; /* so the rollover tick can repaint it */
    if (dLabel) when.appendChild(el('span', 'news-date', dLabel));
    when.appendChild(el('span', '', n.t));
    if (n.full) when.title = n.full;
    row.appendChild(when);
    const main = el('div', 'news-main');
    /* headline links to the source article when the feed carried one; only
       http(s) — never a javascript:/data: URL from a tampered/odd feed item
       (same guard as the ask-the-desk sources footer). */
    let href = null;
    if (n.url) {
      try { const u = new URL(n.url); if (u.protocol === 'https:' || u.protocol === 'http:') href = u.href; } catch { /* not a URL */ }
    }
    if (href) {
      const link = document.createElement('a');
      link.className = 'news-headline'; link.href = href;
      link.target = '_blank'; link.rel = 'noopener noreferrer';
      link.textContent = n.h;
      main.appendChild(link);
    } else {
      main.appendChild(el('p', 'news-headline', n.h));
    }
    const meta = el('div', 'news-meta');
    meta.appendChild(el('span', '', n.src));
    for (const [sym, chg] of (n.chips || [])) {
      const chip = el('span', 'chip');
      chip.appendChild(el('span', '', sym));
      if (chg !== null && chg !== undefined) chip.appendChild(el('span', chg >= 0 ? 'up' : 'down', fmtPct(chg)));
      meta.appendChild(chip);
    }
    main.appendChild(meta);
    row.appendChild(main);
    list.appendChild(row);
  }
}

/* Owner-typed topic that narrows the SWEEP, not the rendered list (owner
   request 2026-08-14). Persisted because it is a standing reading preference,
   like the watchlist timeframe — a topic that vanished on reload would have to
   be retyped every morning. */
const NEWS_TOPIC_KEY = 'news_topic_v1';
function readNewsTopic() {
  try { return (localStorage.getItem(NEWS_TOPIC_KEY) || '').slice(0, 60); } catch { return ''; }
}
/* Mirror of desk-news's cleanTopic(): the function echoes the CLEANED topic, so a
   reply can only be matched against the box after the same cleaning. Comparing the
   echo to the raw text made any topic with `$ ? : ( "`, non-ASCII or a double space
   look like a stale reply and drop silently. Keep the character class, the
   whitespace collapse and the 60 cap identical to the function's. */
function cleanNewsTopic(raw) {
  return String(raw || '').replace(/[^A-Za-z0-9 &.,'+-]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
}
function writeNewsTopic(v) {
  try { v ? localStorage.setItem(NEWS_TOPIC_KEY, v) : localStorage.removeItem(NEWS_TOPIC_KEY); } catch { /* private mode */ }
}

/* ── the AI helper's reading of the typed topic (owner request 2026-10-17, specs/news-topic-ai) ──
   Typing `cerebres` finds nothing; desk-news can turn what was typed into the phrase most likely meant
   (`Cerebras`). The page asks ONCE per typing — a request of its own, {action:'interpret', topic}, that never
   searches — keeps the answer, and every search after that sends {topic, query}. So a refresh, a reload, a retry
   or "Refresh now" never spends the helper again, and a lost search reply can neither lose nor repeat a reading.

   `newsInterp` = {t: the topic it was made for, q: the phrase searched, ai: the verdict, day: the Pacific day} is
   the SOURCE OF TRUTH; localStorage only carries it across a reload, so a failed write cannot make every poll ask
   again. Rows and note both read it, which is what keeps the note describing the search the rows came from. A
   FAILURE noted on an earlier Pacific day is ignored ("daily limit reached" must not outlive its day), and a reply
   with no `ai` (the function not yet deployed) is kept as 'none', so an old server is asked once a day, not once a
   poll. Demo never asks: it has no news search and no network. */
const NEWS_AI_KEY = 'news_topic_ai_v1';
const NEWS_AI_WAIT_MS = 3000;                /* the page's OWN stopwatch on the helper (owner 2026-10-19, "build the 3 second version"): desk-news bounds itself at about 8 s (counter 3 s, then the model 5 s) and boot() awaits the first news fetch, so a slow helper held the whole page start. Typical answer ~1 s. */
const NEWS_AI_SLOW = { slow: true };        /* what the stopwatch resolves to: never a server reply */
const NEWS_AI_KEEP = ['rewrote', 'same'];    /* verdicts that stay true across days; every other one (a failure, or 'none' from a server that does not know the action) is asked again on a new Pacific day */
const NEWS_AI_WHY = {
  off: 'the AI helper is switched off',
  unconfigured: 'the AI helper is not set up',
  origin: 'the AI helper only works on the desk page',
  limit: 'the AI helper’s daily limit was reached',
  slow: 'the AI helper was too slow',
  error: 'the AI helper had an error',
  unusable: 'the AI helper’s answer was not usable',
  unavailable: 'the AI helper was unavailable',      /* also what the counter being unreachable, and any code this page does not know, read as */
};
let newsInterp = null, newsInterpLoaded = false, newsInterpFlight = null;
function readNewsInterp() {
  try {
    const o = JSON.parse(localStorage.getItem(NEWS_AI_KEY) || 'null');
    if (o && typeof o.t === 'string' && typeof o.q === 'string' && typeof o.ai === 'string' && typeof o.day === 'string') {
      return { t: o.t, q: cleanNewsTopic(o.q), ai: o.ai, day: o.day };
    }
  } catch { /* private mode, or a corrupt value */ }
  return null;
}
function setNewsInterp(v) {
  newsInterp = v; newsInterpLoaded = true;
  try { v ? localStorage.setItem(NEWS_AI_KEY, JSON.stringify(v)) : localStorage.removeItem(NEWS_AI_KEY); } catch { /* the in-memory copy stands */ }
}
/* the stored reading, only if it is FOR this topic and still true today */
function newsInterpFor(topic) {
  if (!newsInterpLoaded) { newsInterp = readNewsInterp(); newsInterpLoaded = true; }
  const v = newsInterp;
  if (!v || !topic || v.t !== topic || !v.q) return null;
  if (!NEWS_AI_KEEP.includes(v.ai) && v.day !== ptDateKey(new Date())) return null;
  return v;
}
/* the phrase the rows on screen must have been searched for: the topic's reading when it rewrote it, else the topic */
function newsQueryInForce() {
  const t = cleanNewsTopic(readNewsTopic());
  if (!t) return '';
  const v = DESK.mode === 'demo' ? null : newsInterpFor(t);
  return v && v.ai === 'rewrote' ? v.q : t;
}
/* one request per topic at a time: a poll or "Refresh now" that arrives while it is out waits for the same answer.
   Returns null when there is NOTHING TO WAIT FOR (demo, no topic, a reading already held) so the caller does not
   await at all and the search goes out in the same tick it always did; otherwise the promise of the reading, which
   never rejects (a failed request resolves null and the search simply runs as typed). It waits at most
   NEWS_AI_WAIT_MS: after that the reading is 'slow' and the search runs as typed. */
function ensureNewsInterp(topic) {
  if (!topic || DESK.mode === 'demo') return null;
  if (newsInterpFor(topic)) return null;
  if (newsInterpFlight && newsInterpFlight.t === topic) return newsInterpFlight.p;
  const flight = { t: topic, p: null };
  flight.p = (async () => {
    try {
      /* The request races the stopwatch. When the stopwatch wins the typed text is searched AT ONCE and the reading is noted as
         'slow' (the server's own word for it, same day-long memory, so a slow helper is not asked again every poll); the reply
         that lands later is IGNORED, never stored — a late rewrite would change the phrase in force while the as-typed search
         is out, the query guard would drop that search's rows as stale, and they would stay missing until the next poll. */
      const r = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => resolve(NEWS_AI_SLOW), NEWS_AI_WAIT_MS);
        deskFeed('desk-news', { action: 'interpret', topic }).then((v) => { clearTimeout(timer); resolve(v); }, (e) => { clearTimeout(timer); reject(e); });
      });
      if (cleanNewsTopic(readNewsTopic()) !== topic) return null;     /* retyped while it was out: not this topic's reading any more */
      if (newsInterpFlight !== flight) return null;                    /* retyped AND typed back while it was out: the newer request for this topic owns the reading, so this one's stopwatch must not write 'slow' over it */
      if (r === NEWS_AI_SLOW) {
        setNewsInterp({ t: topic, q: topic, ai: 'slow', day: ptDateKey(new Date()) });
        return newsInterp;
      }
      let ai = typeof r.ai === 'string' && r.ai ? r.ai : 'none';
      const q = ai === 'rewrote' ? cleanNewsTopic(r.query) : '';
      if (ai === 'rewrote' && !q) ai = 'unusable';                    /* a rewrite with no phrase is no rewrite */
      setNewsInterp({ t: topic, q: q || topic, ai, day: ptDateKey(new Date()) });
      return newsInterp;   /* no note yet: it is drawn when the rows for this phrase land (refreshNews), never before */
    } catch { return null; }
    finally { if (newsInterpFlight === flight) newsInterpFlight = null; }
  })();
  newsInterpFlight = flight;
  return flight.p;
}
/* The note: what was SEARCHED when that is not what was typed (with the way back), or why the typed text was searched
   as typed. Built from the stored reading, never from a reply. The <p> is a live region that stays in the DOM — its
   text is replaced or emptied, never toggled with `hidden`, so a screen reader announces each change. */
function paintNewsNote() {
  const note = document.getElementById('newsTopicNote');
  if (!note) return;
  const t = cleanNewsTopic(readNewsTopic());
  const v = t && DESK.mode !== 'demo' ? newsInterpFor(t) : null;
  /* The note describes the search the headlines ON SCREEN came from (spec FR3) — so it is drawn only once the rows
     for this reading's phrase have landed, and never while a slower search is still out or after one failed. */
  const shown = v && v.ai !== 'same' && v.ai !== 'none'
    && DESK.data.newsTopic === v.t && DESK.data.newsQuery === (v.ai === 'rewrote' ? v.q : v.t);
  /* Idempotent: a poll that changes nothing must not rebuild the live region (a screen reader would announce the same
     sentence every few minutes, and a focused "Search as typed" button would lose its focus mid-press). */
  const key = shown ? `${v.ai}|${v.t}|${v.q}` : '';
  if ((note.dataset.k || '') === key) return;
  note.dataset.k = key;
  while (note.firstChild) note.removeChild(note.firstChild);
  if (!shown) return;
  if (v.ai === 'rewrote') {
    note.appendChild(document.createTextNode(`Showing news for “${v.q}” — you typed “${v.t}”. `));
    const b = el('button', 'news-topic-raw', 'Search as typed');
    b.type = 'button';
    b.addEventListener('click', searchNewsAsTyped);
    note.appendChild(b);
    return;
  }
  note.appendChild(document.createTextNode(`Searched as typed — ${Object.prototype.hasOwnProperty.call(NEWS_AI_WHY, v.ai) ? NEWS_AI_WHY[v.ai] : NEWS_AI_WHY.unavailable}.`));
}
/* the way back from a wrong reading: search exactly what was typed, and keep it that way until the topic changes */
function searchNewsAsTyped() {
  const t = cleanNewsTopic(readNewsTopic());
  if (!t) return;
  setNewsInterp({ t, q: t, ai: 'same', day: ptDateKey(new Date()) });
  paintNewsNote();
  const list = document.getElementById('newsList');
  if (list) list.focus({ preventScroll: true });     /* the button just left the page; keep focus somewhere sensible without raising a phone keyboard */
  searchNews();
}

/* Commit on ENTER or blur, never per keystroke: each submit is a live upstream
   search, so firing one on every letter of "fed rate cut" would be twelve
   sweeps to answer one question. The ✕ is a separate control rather than
   "clear the box and press enter", since emptying a field is not obviously a
   submit and the owner would be left wondering whether it took. */
function wireNewsTopic() {
  const box = document.getElementById('newsTopic');
  const clear = document.getElementById('newsTopicClear');
  if (!box || !clear) return;
  /* The box always shows the CLEANED topic — what is actually searched. A topic of
     only unsupported characters (`???`, non-ASCII) cleans to '' and the server runs
     the unfiltered sweep, so leaving the raw text in the box would present broad
     headlines as though a filter were active. Older saves are re-cleaned here too. */
  const saved = cleanNewsTopic(readNewsTopic());
  if (saved !== readNewsTopic()) writeNewsTopic(saved);
  box.value = saved;
  const paint = () => { clear.hidden = !box.value.trim(); };
  paint();

  const commit = () => {
    const next = cleanNewsTopic(box.value);
    box.value = next;
    if (next === readNewsTopic()) { paint(); return; }   /* nothing changed — don't re-sweep */
    writeNewsTopic(next);
    setNewsInterp(null);   /* a reading belongs to ONE typing; the next refresh asks for this topic's */
    paint();
    paintNewsNote();
    searchNews();
  };

  box.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') { ev.preventDefault(); box.blur(); }
    if (ev.key === 'Escape') { box.value = readNewsTopic(); paint(); box.blur(); }
  });
  box.addEventListener('blur', commit);
  box.addEventListener('input', paint);
  clear.addEventListener('click', () => { box.value = ''; commit(); box.focus(); });
}

/* The stocks the unlocked desk holds, largest first, for the feed to look up and mark (2026-12-29). The function reads no
   account itself any more: marking the owner's holdings on a reply anyone could ask for told anyone what they were. So
   the page sends its own, and only once the PIN door has answered with the real accounts (DESK.privateAsOf). */
const NEWS_HELD_MAX = 8;   /* desk-news's MAX_TICKERS */
function newsHeldTickers() {
  if (DESK.mode === 'demo' || !DESK.authed || !DESK.privateAsOf) return [];
  const pos = ((DESK.data && DESK.data.accounts) || []).flatMap(a => a.positions || []);
  const by = pos.filter(p => Number(p.qty) !== 0 && /^[A-Z]{1,6}([.-][A-Z])?$/.test(String(p.sym))).sort((a, b) => Math.abs(b.mkt || 0) - Math.abs(a.mkt || 0));
  return [...new Set(by.map(p => p.sym))].slice(0, NEWS_HELD_MAX);
}
let newsHeldAsked = '';   /* the tickers the last request carried */
/* The accounts landed (or changed) after the news was asked for: ask again with their tickers, only if they differ. */
function newsHeldChanged() { if (DESK.mode !== 'demo' && newsHeldTickers().join() !== newsHeldAsked) refreshNews(); }
async function refreshNews(force) {
  const topic = readNewsTopic(), search = newsSearchSeq;
  let why = '';
  try {
    /* the reading of the typed topic first (once per typing, see above), then the search for the phrase it gave */
    const reading = ensureNewsInterp(cleanNewsTopic(topic));
    if (reading) await reading;
    /* retyped (or cleared) while the reading was out: the retype has its own refresh; this one would search an abandoned topic */
    if (cleanNewsTopic(readNewsTopic()) !== cleanNewsTopic(topic)) return;
    const query = newsQueryInForce();
    const body = {};
    if (force) body.force = true;
    if (topic) body.topic = topic;
    if (topic && query && query !== cleanNewsTopic(topic)) body.query = query;
    const held = newsHeldTickers();
    newsHeldAsked = held.join();
    if (held.length) body.tickers = held;
    const news = await deskFeed('desk-news', Object.keys(body).length ? body : undefined);
    /* Drop a reply whose topic is not the one currently asked for: a slow
       search can otherwise land after the owner has retyped and repaint the
       panel with the abandoned query's headlines. The server echoes `topic`
       for exactly this. Demo has no server echo, so an undefined topic is
       treated as agreeing rather than as a mismatch. Compared against the topic
       CURRENT WHEN THE REPLY LANDS, not the one captured at call time — a stale
       reply always agrees with its own request, so that comparison could never
       drop one. */
    if (news.topic !== undefined && (news.topic || '') !== cleanNewsTopic(readNewsTopic())) return;
    /* ...and the SAME for the phrase: rows for the old reading must not land under a newer one (or under "as typed") */
    if (news.query !== undefined && (news.query || '') !== newsQueryInForce()) return;
    /* ...and the holdings: rows asked for before the accounts landed must not replace the ones asked for with them */
    if (held.join() !== newsHeldTickers().join()) return;
    clearTimeout(newsRetry.timer); newsRetry.wait = 0;
    /* the feed's row clocks are UTC HH:mm — display Pacific (owner ruling) */
    /* newsWhen() overwrites `t` with the Pacific clock and adds `d`/`full`.
       It reads it.ts (full instant) and falls back to the bare it.t when the
       edge function has not been redeployed yet, so the client is safe to ship
       ahead of the function — it simply keeps today's behaviour until `ts`
       starts arriving, rather than rendering blanks. */
    DESK.data.news = (news.items || []).map(it => ({ ...it, ...newsWhen(it.ts, it.t) }));
    /* the topic THESE rows came back for — what the empty state names */
    DESK.data.newsTopic = news.topic || topic;
    DESK.data.newsQuery = news.query || DESK.data.newsTopic;   /* the phrase SEARCHED — what an empty result names */
    paintNewsNote();   /* a reading restored from storage has not painted yet */
    newsStamp = { generatedAt: news.generatedAt, asOf: news.asOf };
    feedLanded.news = Date.now();
    newsLive = true;
    if (search === newsSearchSeq) newsSearching = '';   /* rows from a poll that was out before the search do not end it */
    renderAfterFetch(() => renderNews(DESK.data.news, liveLampFor(news.generatedAt, news.asOf)));
    return;
  } catch (e) { why = deskWhy(e, 'The search did not go through', 'No answer came to the search'); /* keep last good */ }
  /* the search the owner is waiting for: not a poll that was out before it, nor one for a topic retyped since */
  const failed = !!newsSearching && search === newsSearchSeq && cleanNewsTopic(readNewsTopic()) === cleanNewsTopic(topic);
  if (failed) newsSearching = '';
  if (newsLive) {
    renderAfterFetch(relampNews);   /* the rows stay; the lamp must not keep saying LIVE over them */
  } else {
    renderNews(DESK.data.news, { cls: 'lamp--stale', text: 'Stale' });
    armLiveRetry(newsRetry, refreshNews, () => newsLive);
  }
  if (failed) paintNewsSearch(why + '. The desk tries again by itself; until then these are the earlier headlines.');
}
