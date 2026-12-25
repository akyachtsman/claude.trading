#!/usr/bin/env python3
"""Mutation run for the News topic AI helper's CLIENT guards (specs/news-topic-ai): break each guard in the page's scripts
(scripts/core, scripts/panels, scripts/shell), index.html or styles/legacy.css, run scenario S75 on the desktop and mobile-chrome projects, and require it to FAIL. A guard whose removal
leaves S75 green is a guard nothing checks.

    python3 tools/news-topic-client-mutants.py            # every mutant
    python3 tools/news-topic-client-mutants.py --list     # names only
    python3 tools/news-topic-client-mutants.py yesterday  # only mutants whose name contains "yesterday"
    python3 tools/news-topic-client-mutants.py --shard=2/4  # every 4th mutant from the 2nd (CI splits the run into shards)

Projects: desktop and mobile-chrome (the touch one, for the 44px target; MUT_PROJECTS overrides, comma-separated; mobile-chrome, tablet-chromium and iphone-chromium are the kit's
other projects run as CHROMIUM — the sandbox cannot launch WebKit). Needs the kit's node_modules
(`npm ci --prefix .github/scripts/ui-tests`) and a Chromium: set PW_CHROMIUM to a browser binary (default
/opt/pw-browsers/chromium). The runner starts its own static server on MUT_PORT (default 8792) and writes a throwaway
config next to the kit's playwright.config.js (removed afterwards). Each file is restored after every mutant, also on an
error, and checked byte-identical at the end. Run by CI: qa.yml's news-client-mutants job, in shards. The count quoted in
docs/architecture/edge-feeds-and-heatmap.md comes from this file."""
import glob, hashlib, os, re, subprocess, sys, tempfile, time
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
KIT = os.path.join(ROOT, '.github/scripts/ui-tests')
F = {'html': 'index.html', 'css': 'styles/legacy.css', 'layout': 'styles/layout.css'}
# 'app' is the page's own scripts (scripts/core, scripts/panels, scripts/shell): an anchor must occur exactly once across them.
APP = sorted(p for d in ('core', 'panels', 'shell') for p in glob.glob(os.path.join(ROOT, 'scripts', d, '*.js')))
def targets(key): return APP if key == 'app' else [os.path.join(ROOT, F[key])]
PORT = os.environ.get('MUT_PORT', '8792')
CHROMIUM = os.environ.get('PW_CHROMIUM', '/opt/pw-browsers/chromium')
PROJECTS = os.environ.get('MUT_PROJECTS', 'desktop,mobile-chrome').split(',')
SCEN = 'S75'

M = [
 ('a stored reading is ignored: every refresh asks again', 'app', [("  if (newsInterpFor(topic)) return null;\n", "")]),
 ('no single-flight: overlapping refreshes each ask', 'app', [("  if (newsInterpFlight && newsInterpFlight.t === topic) return newsInterpFlight.p;\n", "")]),
 ('the search never sends the phrase it was given', 'app', [("    if (topic && query && query !== cleanNewsTopic(topic)) body.query = query;\n", "")]),
 ('the interpret request carries more than {action, topic}', 'app', [("{ action: 'interpret', topic }", "{ action: 'interpret', topic, force: true }")]),
 ('a stored reading is trusted for another topic', 'app', [("if (!v || !topic || v.t !== topic || !v.q) return null;", "if (!v || !topic || !v.q) return null;")]),
 ("yesterday's failure is trusted", 'app', [("  if (!NEWS_AI_KEEP.includes(v.ai) && v.day !== ptDateKey(new Date())) return null;\n", "")]),
 ("`none` (an old server) is kept across days", 'app', [("const NEWS_AI_KEEP = ['rewrote', 'same'];", "const NEWS_AI_KEEP = ['rewrote', 'same', 'none'];")]),
 ('storage is the source of truth (a failed write makes every poll ask again)', 'app', [("  if (!newsInterpLoaded) { newsInterp = readNewsInterp(); newsInterpLoaded = true; }", "  { newsInterp = readNewsInterp(); newsInterpLoaded = true; }")]),
 ('a reading that lands after a retype is stored', 'app', [("      if (cleanNewsTopic(readNewsTopic()) !== topic) return null;     /* retyped while it was out: not this topic's reading any more */\n", "")]),
 ('an abandoned request speaks for a newer one for the same topic (retyped and typed back)', 'app', [("      if (newsInterpFlight !== flight) return null;", "      if (false) return null;")]),
 ('a reply with no `ai` is kept as `same`, not `none`', 'app', [("let ai = typeof r.ai === 'string' && r.ai ? r.ai : 'none';", "let ai = typeof r.ai === 'string' && r.ai ? r.ai : 'same';")]),
 ('a rewrite with no phrase is accepted', 'app', [("      if (ai === 'rewrote' && !q) ai = 'unusable';                    /* a rewrite with no phrase is no rewrite */\n", "")]),
 ('a late search reply for a replaced phrase repaints', 'app', [("    if (news.query !== undefined && (news.query || '') !== newsQueryInForce()) return;\n", "")]),
 ('a new typing keeps the old reading', 'app', [("    setNewsInterp(null);   /* a reading belongs to ONE typing; the next refresh asks for this topic's */\n", "")]),
 ('"Search as typed" does nothing', 'app', [("    b.addEventListener('click', searchNewsAsTyped);\n", "")]),
 ('"Search as typed" does not stick (the next refresh goes back to the rewrite)', 'app', [("  setNewsInterp({ t, q: t, ai: 'same', day: ptDateKey(new Date()) });\n  paintNewsNote();\n  const list", "  setNewsInterp(null);\n  paintNewsNote();\n  const list")]),
 ('focus is dropped when the button leaves the page', 'app', [("  if (list) list.focus({ preventScroll: true });", "")]),
 ('the empty state names the typed topic, not the phrase searched', 'app', [("const t = DESK.data.newsQuery || DESK.data.newsTopic;", "const t = DESK.data.newsTopic;")]),
 ('demo asks the helper', 'app', [("  if (!topic || DESK.mode === 'demo') return null;\n  if (newsInterpFor(topic)) return null;", "  if (!topic) return null;\n  if (newsInterpFor(topic)) return null;")]),
 ('demo shows a stored reading', 'app', [("const v = t && DESK.mode !== 'demo' ? newsInterpFor(t) : null;", "const v = t ? newsInterpFor(t) : null;")]),
 ('an unknown verdict code reads as nothing', 'app', [("NEWS_AI_WHY[v.ai] : NEWS_AI_WHY.unavailable}", "NEWS_AI_WHY[v.ai] : ''}")]),
 ('the note is toggled with `hidden` (a live region that comes and goes)', 'html', [('<p id="newsTopicNote" class="stamp news-topic-note" role="status"></p>', '<p id="newsTopicNote" class="stamp news-topic-note" role="status" hidden></p>')]),
 ('the note is painted in the loss colour', 'css', [(".news-topic-note { margin: 4px 10px 0;", ".news-topic-note { color: var(--color-loss); margin: 4px 10px 0;")]),
 ('the note cannot wrap (it overruns the rail)', 'css', [("overflow-wrap: anywhere; }\n.news-topic-note:empty", "overflow-wrap: anywhere; white-space: nowrap; }\n.news-topic-note:empty")]),
 ('the note is drawn when the reading lands, whatever rows are on screen (FR3: it must describe the rows)', 'app', [
   ("      return newsInterp;   /* no note yet: it is drawn when the rows for this phrase land (refreshNews), never before */", "      paintNewsNote();\n      return newsInterp;"),
   ("    && DESK.data.newsTopic === v.t && DESK.data.newsQuery === (v.ai === 'rewrote' ? v.q : v.t);", ";")]),
 ('a poll that changes nothing rebuilds the live region (focus lost, re-announced)', 'app', [("  if ((note.dataset.k || '') === key) return;\n", "")]),
 ('a refresh keeps searching a topic that was retyped while its reading was out', 'app', [("    if (cleanNewsTopic(readNewsTopic()) !== cleanNewsTopic(topic)) return;\n", "")]),
 ('a verdict named like an Object property reads as its value ([object Object])', 'app', [("Object.prototype.hasOwnProperty.call(NEWS_AI_WHY, v.ai) ? NEWS_AI_WHY[v.ai] : NEWS_AI_WHY.unavailable", "NEWS_AI_WHY[v.ai] || NEWS_AI_WHY.unavailable")]),
 ('leaving the box unchanged re-sweeps and re-asks', 'app', [("    if (next === readNewsTopic()) { paint(); return; }   /* nothing changed — don't re-sweep */\n", "")]),
 ('a real reload never reads the stored reading', 'app', [("let newsInterp = null, newsInterpLoaded = false, newsInterpFlight = null;", "let newsInterp = null, newsInterpLoaded = true, newsInterpFlight = null;")]),
 ('a held reading still makes the search wait a tick (a resolved promise instead of null)', 'app', [("  if (newsInterpFor(topic)) return null;\n  if (newsInterpFlight", "  if (newsInterpFor(topic)) return Promise.resolve(null);\n  if (newsInterpFlight")]),
 ('a retry during an outage asks the helper again', 'app', [("  if (newsInterpFor(topic)) return null;\n  if (newsInterpFlight", "  if (newsLive && newsInterpFor(topic)) return null;\n  if (newsInterpFlight")]),
 ('a corrupt storage value stops the news', 'app', [("  } catch { /* private mode, or a corrupt value */ }", "  } catch (e) { throw e; }")]),
 ('retyping leaves the old note up until the new rows land', 'app', [("    paint();\n    paintNewsNote();\n    /* force:true", "    paint();\n    /* force:true")]),
 ('an empty note keeps its margin', 'css', [(".news-topic-note:empty { margin: 0; }\n", "")]),
 ('no stopwatch: a slow helper still holds the search up', 'app', [("        const timer = setTimeout(() => resolve(NEWS_AI_SLOW), NEWS_AI_WAIT_MS);\n", "        const timer = 0;\n")]),
 ('the stopwatch is 10 s, not 3', 'app', [("const NEWS_AI_WAIT_MS = 3000;", "const NEWS_AI_WAIT_MS = 10000;")]),
 ('the stopwatch is 1 s, not 3 (a typical answer is cut off)', 'app', [("const NEWS_AI_WAIT_MS = 3000;", "const NEWS_AI_WAIT_MS = 1000;")]),
 ('a slow reading is not stored (a poll asks the helper again)', 'app', [("        setNewsInterp({ t: topic, q: topic, ai: 'slow', day: ptDateKey(new Date()) });\n        return newsInterp;\n", "        return null;\n")]),
 ('a late answer after the stopwatch is stored over the slow reading', 'app', [
   ("        const timer = setTimeout(() => resolve(NEWS_AI_SLOW), NEWS_AI_WAIT_MS);\n", "        let late = false; const timer = setTimeout(() => { late = true; resolve(NEWS_AI_SLOW); }, NEWS_AI_WAIT_MS);\n"),
   ("(v) => { clearTimeout(timer); resolve(v); }", "(v) => { clearTimeout(timer); resolve(v); if (late && v && v.ai === 'rewrote' && cleanNewsTopic(readNewsTopic()) === topic) setNewsInterp({ t: topic, q: cleanNewsTopic(v.query), ai: 'rewrote', day: ptDateKey(new Date()) }); }")]),
 ('a slow reading is kept across days', 'app', [("const NEWS_AI_KEEP = ['rewrote', 'same'];", "const NEWS_AI_KEEP = ['rewrote', 'same', 'slow'];")]),
 ('the touch target is back under 44px', 'layout', [(".news-topic-raw { padding: 15px 8px; margin: -15px -4px; }", ".news-topic-raw { padding: 14px 8px; margin: -14px -4px; }")]),
]

if '--list' in sys.argv:
    print('\n'.join(n for n, *_ in M)); sys.exit(0)

def run(env):
    try:
        return subprocess.run(['node_modules/.bin/playwright', 'test', '-c', '.pw-mutants.config.mjs', '-g', SCEN, *[f'--project={x}' for x in PROJECTS], '--output', OUT],
                              cwd=KIT, env=env, capture_output=True, text=True, timeout=170)
    except subprocess.TimeoutExpired as e:
        return subprocess.CompletedProcess(e.cmd, 124, (e.stdout or b'').decode() if isinstance(e.stdout, bytes) else (e.stdout or ''), 'HARNESS TIMEOUT')

# A non-zero exit only counts as a catch when Playwright reports a FAILED TEST: a browser that would not launch, a server that was
# not listening or a timeout of the whole run says nothing about the guard.
INFRA = re.compile(r"browserType\.launch|Executable doesn't exist|ERR_CONNECTION_REFUSED|ECONNREFUSED|No tests found|HARNESS TIMEOUT|Cannot find module")
def is_catch(out):
    return bool(re.search(r'\b\d+ failed\b', out)) and not INFRA.search(out)
md5 = lambda p: hashlib.md5(open(p, 'rb').read()).hexdigest()

only = [a for a in sys.argv[1:] if not a.startswith('--')]
shard = next((a.split('=', 1)[1] for a in sys.argv[1:] if a.startswith('--shard=')), None)
if shard:
    sm = re.fullmatch(r'([1-9]\d*)/([1-9]\d*)', shard)
    if not sm or int(sm.group(1)) > int(sm.group(2)): print(f'--shard wants K/N with 1 <= K <= N, not {shard!r}'); sys.exit(2)
    k, nshards = int(sm.group(1)), int(sm.group(2))
    M = [m for i, m in enumerate(M) if i % nshards == k - 1]
OUT = tempfile.mkdtemp(prefix='news-topic-mut-')
cfg = os.path.join(KIT, '.pw-mutants.config.mjs')
open(cfg, 'w').write(f"""import base from './playwright.config.js';
const by = (n) => base.projects.find((p) => p.name === n);
const chromium = (p, name) => ({{ ...p, name, use: {{ ...p.use, browserName: 'chromium', defaultBrowserType: 'chromium', launchOptions: {{ executablePath: {CHROMIUM!r}, args: ['--no-sandbox'] }} }} }});
export default {{ ...base, retries: 0, reporter: [['list']],
  projects: [chromium(by('desktop'), 'desktop'), chromium(by('mobile-chrome'), 'mobile-chrome'), chromium(by('tablet'), 'tablet-chromium'), chromium(by('iphone'), 'iphone-chromium')] }};
""")
WATCHED = APP + [os.path.join(ROOT, v) for v in F.values()]
before = {p: md5(p) for p in WATCHED}
server = subprocess.Popen([os.path.join(KIT, 'node_modules/.bin/http-server'), '-p', PORT, '-c-1', '-s', ROOT], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
env = dict(os.environ, APP_URL=f'http://127.0.0.1:{PORT}/')
n = caught = 0; bad = []
try:
    time.sleep(1.5)
    base = run(env)
    if base.returncode != 0:
        print(f'BASELINE FAILS — {SCEN} is not green on the unmutated tree; fix that first.\n' + (base.stdout + base.stderr)[-1500:]); sys.exit(2)
    print(f'baseline: {SCEN} green on ' + ', '.join(PROJECTS) + '\n')
    for name, key, edits in M:
        if only and not any(o in name for o in only): continue
        orig = {p: open(p).read() for p in targets(key)}; mut = dict(orig); ok = True
        for a, b in edits:
            hits = [p for p in mut if a in mut[p]]; cnt = sum(mut[p].count(a) for p in hits)
            if cnt != 1: ok = False; print(f'INVALID   {name}  (anchor x{cnt})'); bad.append(name); break
            mut[hits[0]] = mut[hits[0]].replace(a, b)
        if not ok: continue
        changed = [p for p in mut if mut[p] != orig[p]]
        n += 1
        try:
            for p in changed: open(p, 'w').write(mut[p])
            r = run(env)
        finally:
            for p in changed: open(p, 'w').write(orig[p])
        out = r.stdout + r.stderr
        if r.returncode == 0: print(f'SURVIVED  {name}'); bad.append(name)
        elif not is_catch(out): print(f'ERROR     {name}  (the run failed without a failing test — not counted as a catch)'); bad.append(name)
        else:
            caught += 1; m = re.search(r'Error: ([^\n]{0,100})', out)
            print(f'caught    {name}  <- {m.group(1) if m else "failed"}')
finally:
    server.terminate(); server.wait(timeout=10)
    if os.path.exists(cfg): os.remove(cfg)
after = {p: md5(p) for p in WATCHED}
if after != before: print('FILES NOT RESTORED:', [os.path.relpath(p, ROOT) for p in WATCHED if after[p] != before[p]]); sys.exit(3)
print(f'\nmutants caught: {caught}/{n}   (every file restored byte-identical)' + (f'   NOT caught / invalid: {bad}' if bad else ''))
sys.exit(1 if bad else 0)
