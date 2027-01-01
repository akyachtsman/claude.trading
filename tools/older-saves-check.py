#!/usr/bin/env python3
"""Checks for supabase/migrations/desk_031_older_saves_refused.sql and desk_032_old_save_doors_closed.sql, against a
SCRATCH Postgres (tools/pin-lockout-check.py says how to start one). It never touches a Supabase project.

    python3 tools/older-saves-check.py             # the baseline, then every mutant of desk_031
    python3 tools/older-saves-check.py --list

What it proves, on a FRESH database each time (desk_001..desk_030 replayed, then desk_031; desk_032 before the last part):
a save made from what the window read is stored and one made from an older reading is refused and changes nothing; the
cron's own stamps never refuse a save; a sale or an opened trade sent twice with one press id is recorded once and the
second answer says so; and, with two sessions that REALLY overlap (the first holds its transaction open while the second
asks), one is stored and the other refused. The PIN is asked first, a wrong one is one counted miss, the CI test
credential is refused. A mutant is CAUGHT when a check fails or the migration refuses to apply."""
import glob, json, os, subprocess, sys, time
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
MIGS = os.path.join(ROOT, 'supabase/migrations')
MIG = open(os.path.join(MIGS, 'desk_031_older_saves_refused.sql')).read()
CLOSED = os.path.join(MIGS, 'desk_032_old_save_doors_closed.sql')
DB = 'older_saves_chk'
PIN, TEST_PIN = 'older-owner-passphrase', 'older-test-passphrase'
P1, P2 = '11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222'
ROLES = """do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon')          then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role')  then create role service_role nologin bypassrls; end if;
end $$;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
grant usage on schema public to anon, authenticated, service_role;
"""
SEED = f"""insert into public.desk_users (id, label, salt, pin_hash, is_test) values
  (gen_random_uuid(), 'older-owner', 's', encode(extensions.digest('s' || '{PIN}', 'sha256'), 'hex'), false),
  (gen_random_uuid(), 'older-test', 's', encode(extensions.digest('s' || '{TEST_PIN}', 'sha256'), 'hex'), true);
update public.desk_pin_guard set window_start = now(), fails = 0, locked_until = null where id = 1;
update public.desk_system_prompt set content = 'one';
insert into public.desk_ask_schedule (prompt, at_hour, pos) values ('morning', 8, 0), ('evening', 18, 1);"""

M = {
 'schedule_not_compared': ("  if seen_rows is distinct from cur then", "  if false then"),
 'schedule_refuses_all': ("  if seen_rows is distinct from cur then", "  if true then"),
 'schedule_ignores_nothing_seen': ("  if seen_rows is distinct from cur then", "  if seen_rows <> cur then"),
 'schedule_compares_last_run': ("'marketOnly', r.market_only, 'enabled', r.enabled)", "'marketOnly', r.market_only, 'enabled', r.enabled, 'lastRunAt', r.last_run_at)"),
 'schedule_ignores_enabled': (", 'enabled', r.enabled) order by", ") order by"),
 'prompt_not_compared': ("  if not found or seen_content is distinct from cur then", "  if not found then"),
 'prompt_ignores_nothing_seen': ("seen_content is distinct from cur", "seen_content <> cur"),
 'part_quantity_not_compared': (" or round(t.qty, 6) is distinct from round(p_seen_qty, 6) then", " then"),
 'part_repeat_not_known': ("  if done is not null then return jsonb_build_object('ok', true, 'id', done, 'repeat', true); end if;\n", ""),
 'part_repeat_after_compare': ("x.press = p_press and x.part_of = t.id;", "x.press = p_press and x.part_of = t.id and round(t.qty, 6) = round(p_seen_qty, 6);"),
 'part_press_not_kept': ("  if not coalesce((out->>'ok')::boolean, false) then return out; end if;\n  update public.desk_sim_trades set press = p_press where id = (out->>'id')::bigint;\n  return out;\nend;", "  return out;\nend;"),
 'part_any_owner': ("where id = p_id and user_id = (w->>'id')::uuid for update;", "where id = p_id for update;"),
 'open_press_not_kept': ("      update public.desk_sim_trades set press = p_press where id = (out->>'id')::bigint;\n", ""),
 'test_pin_saves': ("""  if not coalesce((w->>'ok')::boolean, false) or coalesce((w->>'is_test')::boolean, true) then
    return jsonb_strip_nulls(jsonb_build_object('ok', false, 'locked_until', w->'locked_until'));
  end if;
  select s.content""", """  if not coalesce((w->>'ok')::boolean, false) then
    return jsonb_strip_nulls(jsonb_build_object('ok', false, 'locked_until', w->'locked_until'));
  end if;
  select s.content"""),
 'pin_not_asked': ("  w   jsonb := public.desk_pin_who(pin);\n  cur text;", "  w   jsonb := '{\"ok\": true, \"is_test\": false}'; -- public.desk_pin_who(pin)\n  cur text;"),
 'press_not_unique': ("create unique index if not exists desk_sim_trades_press", "create index if not exists desk_sim_trades_press"),
}

def psql(db, *args, **kw):
    return subprocess.run(['psql', '-q', '-X', '-At', '-d', db, *args], capture_output=True, text=True, **kw)

def fresh(mig_text):
    psql('postgres', '-c', f'drop database if exists {DB}')
    r = psql('postgres', '-c', f'create database {DB}')
    if r.returncode: return None, 'cannot create a scratch database: ' + r.stderr.strip()[:200]
    r = psql(DB, '-v', 'ON_ERROR_STOP=1', input=ROLES)
    if r.returncode: return None, 'the roles failed: ' + r.stderr.strip()[:300]
    major = int(psql('postgres', '-c', 'show server_version_num').stdout.strip()) // 10000
    skip = {'desk_004', 'desk_005'} | ({'desk_025'} if major < 17 else set())
    for f in sorted(glob.glob(os.path.join(MIGS, 'desk_0*.sql'))):
        name = os.path.basename(f)
        if name[:8] in skip or name[:8] >= 'desk_031': continue
        r = psql(DB, '-v', 'ON_ERROR_STOP=1', '-f', f)
        if r.returncode: return None, f'{name} failed: ' + r.stderr.strip()[:300]
    r = psql(DB, '-v', 'ON_ERROR_STOP=1', input=mig_text)
    if r.returncode or 'ERROR' in r.stderr: return False, r.stderr.strip()[:200]
    r = psql(DB, '-v', 'ON_ERROR_STOP=1', input=SEED)
    return (True, '') if not r.returncode else (None, 'the seed failed: ' + r.stderr.strip()[:300])

q = lambda v: 'null' if v is None else "'" + (v if isinstance(v, str) else json.dumps(v)).replace("'", "''") + "'"
save_sched = lambda seen, new, pin=PIN: f"public.desk_save_ask_schedule({q(pin)}, {q(seen)}, {q(new)})"
save_prompt = lambda seen, new, pin=PIN: f"public.desk_save_system_prompt({q(pin)}, {q(seen)}, {q(new)})"
part = lambda press, tid, seen, n, pin=PIN: f"public.desk_sim_part_once({q(pin)}, {q(press)}, {tid}, {seen}, {n}, 20, null)"
opened = lambda press, note, pin=PIN: f"public.desk_sim_open_once({q(pin)}, {q(press)}, 'ZZQA', 'buy', 10, 1, 50, {q(note)}, null)"

def call(expr):
    """one door as the browser role; its answer, or the error text"""
    r = psql(DB, '-c', f'set role anon; select {expr}')
    return json.loads(r.stdout) if r.returncode == 0 and r.stdout.strip() else {'raised': r.stderr.strip()[:160]}
def ask(sql): return psql(DB, '-c', sql).stdout.strip()

def together(first, second):
    """`second` asks while `first` holds its transaction open: both answers, and how long the second had to wait"""
    a = subprocess.Popen(['psql', '-q', '-X', '-At', '-d', DB], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    a.stdin.write(f'set role anon; begin; select {first};\n\\echo in\n'); a.stdin.flush()
    got = []
    while True:
        line = a.stdout.readline()
        if line.strip() == 'in' or not line: break
        got.append(line)
    t0 = time.time()
    b = subprocess.Popen(['psql', '-q', '-X', '-At', '-d', DB, '-c', f'set role anon; select {second}'], stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    waited = False
    while not waited and b.poll() is None and time.time() < t0 + 10:   # until the second is seen waiting for the first's lock, or is through
        waited = ask(f"select count(*) from pg_stat_activity where datname = '{DB}' and wait_event_type = 'Lock'") == '1'
    a.stdin.write('commit;\n'); a.stdin.close(); a.wait()
    out = b.communicate()[0]
    return json.loads(''.join(got) or '{}'), json.loads(out or '{}'), waited

def run():
    bad = []
    def want(what, got, exp):
        if got != exp: bad.append(f'{what}: got {str(got)[:110]}, want {str(exp)[:110]}')
    strip = lambda rows: [{k: v for k, v in r.items() if k not in ('lastRunAt', 'lastStatus')} for r in rows]
    read = lambda: strip(call(f'public.desk_get_ask_schedule({q(PIN)})')['rows'])

    # the scheduled questions
    seen = read()
    edited = [dict(seen[0], prompt='morning, edited'), seen[1], {'id': None, 'prompt': 'noon', 'cadence': 'daily', 'everyHours': 4, 'atHour': 12, 'atMin': 0, 'marketOnly': False, 'enabled': True}]
    out = call(save_sched(seen, edited))
    want('schedule, a save from what was read', out.get('ok'), True)
    now = read()
    want('schedule, the answer is what is stored', out.get('rows'), now)
    want('schedule, the new question has an id', [r['prompt'] for r in now if r['id']], ['morning, edited', 'evening', 'noon'])
    out = call(save_sched(seen, [seen[0]]))
    want('schedule, an older window is refused', (out.get('ok'), out.get('error'), out.get('rows')), (False, 'changed', now))
    want('schedule, nothing seen is refused', call(save_sched(None, [seen[0]])).get('error'), 'changed')
    want('schedule, and nothing is changed', read(), now)
    psql(DB, '-c', "update public.desk_ask_schedule set last_run_at = now(), last_status = 'ok'")
    paused = [dict(r, enabled=False) for r in now]
    want("schedule, the cron's stamp refuses no save", call(save_sched(now, paused)).get('ok'), True)
    want('schedule, the stamps stay', ask("select count(*) from public.desk_ask_schedule where last_status = 'ok'"), '3')
    want('schedule, a question paused elsewhere is a change', call(save_sched(now, now)).get('error'), 'changed')

    # the assistant's instructions
    want('prompt, a save from what was read', call(save_prompt('one', 'two')).get('ok'), True)
    out = call(save_prompt('one', 'three'))
    want('prompt, an older window is refused', (out.get('error'), out.get('content')), ('changed', 'two'))
    want('prompt, nothing seen is refused', call(save_prompt(None, 'three')).get('error'), 'changed')
    want('prompt, and nothing is changed', ask('select content from public.desk_system_prompt'), 'two')

    # an opened trade and a part sale, sent twice
    one = call(opened(P1, 'first'))
    two = call(opened(P1, 'first'))
    want('open, the second time is a repeat', (one.get('ok'), two.get('ok'), two.get('repeat'), two.get('id')), (True, True, True, one.get('id')))
    want('open, and one trade is kept', ask("select count(*) from public.desk_sim_trades where note = 'first'"), '1')
    want('open, another press is another trade', call(opened(P2, 'second')).get('repeat'), None)
    tid = one.get('id') or 0
    held = lambda: ask(f"select (select qty from public.desk_sim_trades where id = {tid}) || ' ' || count(*) from public.desk_sim_trades where part_of = {tid}")
    a, b = call(part('33333333-3333-4333-8333-333333333333', tid, 10, 4)), call(part('33333333-3333-4333-8333-333333333333', tid, 10, 4))
    want('part, the second time is a repeat', (a.get('ok'), b.get('ok'), b.get('repeat'), b.get('id')), (True, True, True, a.get('id')))
    want('part, and it is sold once', held(), '6 1')
    out = call(part('44444444-4444-4444-8444-444444444444', tid, 10, 4))
    want('part, a window that still shows ten is refused', (out.get('error'), out.get('qty')), ('changed', 6))
    want('part, and nothing is sold', held(), '6 1')
    want('part, the press is never handed back', 'press' in json.dumps(call(f'public.desk_sim_list({q(PIN)})')), False)
    psql(DB, '-c', f"insert into public.desk_users (id, label, salt, pin_hash, is_test) values (gen_random_uuid(), 'other', 's', encode(extensions.digest('s' || 'other-passphrase-000', 'sha256'), 'hex'), false)")
    want("part, another owner's trade", call(part('55555555-5555-4555-8555-555555555555', tid, 99, 1, 'other-passphrase-000')), {'ok': False, 'error': 'No such open trade.'})

    # two sessions at the same moment: the second asks while the first has not committed. What makes it wait first is the PIN guard row (desk_026);
    # the locks desk_031 takes itself are for writers that ask no PIN (the cron), and no mutant here removes them
    now = read()
    a, b, waited = together(save_sched(now, [dict(now[0], prompt='from A')]), save_sched(now, [dict(now[0], prompt='from B')]))
    want('schedule at the same moment', (a.get('ok'), b.get('error'), waited, [r['prompt'] for r in read()]), (True, 'changed', True, ['from A']))
    a, b, waited = together(save_prompt('two', 'from A'), save_prompt('two', 'from B'))
    want('prompt at the same moment', (a.get('ok'), b.get('error'), waited, ask('select content from public.desk_system_prompt')), (True, 'changed', True, 'from A'))
    a, b, waited = together(part('66666666-6666-4666-8666-666666666666', tid, 6, 2), part('77777777-7777-4777-8777-777777777777', tid, 6, 2))
    want('part at the same moment, two devices', (a.get('ok'), b.get('error'), waited, held()), (True, 'changed', True, '4 2'))
    a, b, waited = together(part('88888888-8888-4888-8888-888888888888', tid, 4, 1), part('88888888-8888-4888-8888-888888888888', tid, 4, 1))
    want('part at the same moment, one press', (a.get('ok'), b.get('repeat'), waited, held()), (True, True, True, '3 3'))
    a, b, waited = together(opened('99999999-9999-4999-8999-999999999999', 'both'), opened('99999999-9999-4999-8999-999999999999', 'both'))
    want('open at the same moment, one press', (a.get('ok'), b.get('repeat'), ask("select count(*) from public.desk_sim_trades where note = 'both'")), (True, True, '1'))
    want('a press is kept once', ask("select count(*) from pg_index i join pg_class c on c.oid = i.indexrelid where c.relname = 'desk_sim_trades_press' and i.indisunique"), '1')

    # who may: the refusal says nothing of what is stored, though what was "seen" is wrong too
    for what, door in (('schedule', save_sched([], [], TEST_PIN)), ('prompt', save_prompt('unseen', 'x', TEST_PIN)), ('part', part(P1, tid, 99, 1, TEST_PIN)), ('open', opened(P1, 'x', TEST_PIN))):
        want(f'{what}, the test credential is refused', call(door), {'ok': False})
    psql(DB, '-c', 'update public.desk_pin_guard set window_start = now(), fails = 0, locked_until = null')
    for i, door in enumerate((save_sched([], [], 'no'), save_prompt('unseen', 'x', 'no'), part(P1, tid, 99, 1, 'no'), opened(P1, 'x', 'no')), 1):
        want(f'a wrong PIN is refused, door {i}', call(door), {'ok': False})
        want(f'a wrong PIN is one miss, door {i}', ask('select fails from public.desk_pin_guard'), str(i))

    # desk_032: the old doors are shut to the browser and the guarded ones still work
    r = psql(DB, '-v', 'ON_ERROR_STOP=1', '-f', CLOSED)
    want('desk_032 applies', r.returncode, 0)
    want('the old door is shut', 'permission denied' in str(call(f"public.desk_set_system_prompt({q(PIN)}, 'x')")), True)
    want('the guarded prompt door still saves', call(save_prompt('from A', 'last')).get('ok'), True)
    want('the guarded schedule door still saves', call(save_sched(read(), [])).get('ok'), True)
    want('the guarded part door still sells', call(part('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', tid, 3, 1)).get('ok'), True)
    want('the guarded open door still opens', call(opened('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'z')).get('ok'), True)
    return bad

def check(mig_text):
    ok, msg = fresh(mig_text)
    if ok is None: return [msg], None
    if not ok: return ['the migration did not apply: ' + msg], False
    try: return run(), True
    except Exception as e: return [f'{type(e).__name__}: {e}'], True

if '--list' in sys.argv: print('\n'.join(M)); sys.exit(0)
only = [a for a in sys.argv[1:] if not a.startswith('--')]
try:
    problems, applied = check(MIG)
    if problems:
        print('BASELINE FAILS\n  ' + '\n  '.join(problems)); sys.exit(2)
    print('baseline: desk_031 applies after desk_030, every check passes, and so it does after desk_032\n')
    n = caught = 0; bad = []
    for name, (a, b) in M.items():
        if only and not any(o in name for o in only): continue
        if MIG.count(a) != 1: print(f'INVALID   {name}  (the anchor is found {MIG.count(a)}x, not once)'); bad.append(name); continue
        n += 1
        problems, applied = check(MIG.replace(a, b))
        if applied is None: print(f'ERROR     {name}  <- the harness could not run: {problems[0][:110]}'); bad.append(name)
        elif problems: caught += 1; print(f'caught    {name}  <- {problems[0][:150]}')
        else: print(f'SURVIVED  {name}'); bad.append(name)
    print(f'\nmutants caught: {caught}/{n}' + (f'   NOT caught / invalid: {bad}' if bad else ''))
    sys.exit(1 if bad else 0)
finally:
    psql('postgres', '-c', f'drop database if exists {DB}')
