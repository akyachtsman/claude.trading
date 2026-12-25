#!/usr/bin/env python3
"""Checks for supabase/migrations/desk_030_sim_close_part.sql (a simulated trade sold in parts, owner 2026-12-25),
against a SCRATCH Postgres.

    python3 tools/sim-part-check.py             # the baseline, then every mutant of the migration
    python3 tools/sim-part-check.py --list

What it proves, on a FRESH database each time (supabase/migrations/desk_001..desk_029 replayed, then the migration):
tools/sim-part-verify.sql passes, and tools/sim-trades-verify.sql (desk_028's probe) still does. A mutant is CAUGHT when
a probe fails or the migration no longer applies (its own DO block refuses to commit). The replay skips desk_004 and
desk_005 (pg_net and pg_cron) and, below Postgres 17, desk_025 — as tools/pin-lockout-check.py does, which also says
how to start a scratch Postgres. It never touches a Supabase project.

A BURST follows the probes: twelve parallel sessions each sell 1 of a 4-contract trade as anon. Exactly three are
sold, the trade keeps one, and the quantities still add up to four. The probes are one transaction each and cannot show
this. Two locks make it hold: desk_pin_who locks the PIN guard row for the whole call (desk_026), which already takes
every PIN door one at a time, and the door locks the trade's own row before it reads the quantity. With the first in
place a mutant without the second is not caught by the burst (tried 2026-12-25), so it is not listed; the second stays
so that the door does not depend on how the guard happens to lock."""
import glob, json, os, re, subprocess, sys
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
MIG = open(os.path.join(ROOT, 'supabase/migrations/desk_030_sim_close_part.sql')).read()
VERIFY = os.path.join(ROOT, 'tools/sim-part-verify.sql')
VERIFY_028 = os.path.join(ROOT, 'tools/sim-trades-verify.sql')
DB = 'sim_part_chk'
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

M = {
 'helper_bypassed': ("  w    jsonb := public.desk_sim_who(pin);\n  t    public.desk_sim_trades;",
                     "  w    jsonb := jsonb_build_object('ok', true, 'id', (select id from public.desk_users where label = 'probe-owner')); -- public.desk_sim_who(pin)\n  t    public.desk_sim_trades;"),
 'refusal_ignored': ("  if not (w->>'ok')::boolean then return w; end if;\n  select * into t", "  select * into t"),
 'part_any_user': ("   where id = p_id and user_id = (w->>'id')::uuid and closed_at is null and removed_at is null\n     for update;",
                   "   where id = p_id and closed_at is null and removed_at is null\n     for update;"),
 'part_of_closed': ("   where id = p_id and user_id = (w->>'id')::uuid and closed_at is null and removed_at is null\n     for update;",
                    "   where id = p_id and user_id = (w->>'id')::uuid and removed_at is null\n     for update;"),
 'part_of_removed': ("   where id = p_id and user_id = (w->>'id')::uuid and closed_at is null and removed_at is null\n     for update;",
                     "   where id = p_id and user_id = (w->>'id')::uuid and closed_at is null\n     for update;"),
 'whole_allowed': ("  if p_qty is null or p_qty <= 0 or p_qty >= t.qty then", "  if p_qty is null or p_qty <= 0 or p_qty > t.qty then"),
 'more_allowed': ("  if p_qty is null or p_qty <= 0 or p_qty >= t.qty then", "  if p_qty is null or p_qty <= 0 or p_qty = t.qty then"),
 'nothing_allowed': ("  if p_qty is null or p_qty <= 0 or p_qty >= t.qty then", "  if p_qty is null or p_qty < 0 or p_qty >= t.qty then"),
 'cap_ignored': ("  if (select count(*) from public.desk_sim_trades where user_id = (w->>'id')::uuid) >= 2000 then\n    return jsonb_build_object('ok', false, 'error', 'At most 2,000 simulated trades.');\n  end if;\n", ""),
 'parent_not_reduced': ("    update public.desk_sim_trades set qty = t.qty - p_qty where id = t.id;\n", ""),
 'parent_closed_too': ("    update public.desk_sim_trades set qty = t.qty - p_qty where id = t.id;", "    update public.desk_sim_trades set qty = t.qty - p_qty, closed_at = now(), exit = p_exit where id = t.id;"),
 'part_not_linked': ("values (t.user_id, t.opened_at, t.sym, t.side, p_qty, t.mult, t.entry, t.note, t.snap, now(), p_exit, p_exit_snap, t.id)",
                     "values (t.user_id, t.opened_at, t.sym, t.side, p_qty, t.mult, t.entry, t.note, t.snap, now(), p_exit, p_exit_snap, null)"),
 'part_whole_qty': ("values (t.user_id, t.opened_at, t.sym, t.side, p_qty, t.mult,", "values (t.user_id, t.opened_at, t.sym, t.side, t.qty, t.mult,"),
 'part_opened_now': ("values (t.user_id, t.opened_at, t.sym,", "values (t.user_id, now() + interval '1 second', t.sym,"),
 'part_loses_snapshot': ("t.entry, t.note, t.snap, now(), p_exit, p_exit_snap, t.id)", "t.entry, t.note, null, now(), p_exit, p_exit_snap, t.id)"),
 'part_may_be_open': ("    alter table public.desk_sim_trades add constraint desk_sim_trades_part_closed check (part_of is null or closed_at is not null);",
                      "    alter table public.desk_sim_trades add constraint desk_sim_trades_part_closed check (true);"),
 'row_hides_part_of': (",\n    'part_of', t.part_of);", ");"),
 'row_leaks_user': ("    'part_of', t.part_of);", "    'part_of', t.part_of, 'user_id', t.user_id);"),
 'row_open_to_anon': ("revoke all on function public.desk_sim_row(public.desk_sim_trades) from public, anon, authenticated, service_role;",
                      "grant execute on function public.desk_sim_row(public.desk_sim_trades) to anon;"),
 'not_definer': (" language plpgsql\n security definer\n set search_path to 'public'\nas $function$\ndeclare\n  w    jsonb", " language plpgsql\n set search_path to 'public'\nas $function$\ndeclare\n  w    jsonb"),
}

def psql(db, *args, **kw):
    return subprocess.run(['psql', '-q', '-X', '-d', db, *args], capture_output=True, text=True, **kw)

def server_major():
    return int(psql('postgres', '-At', '-c', 'show server_version_num').stdout.strip()) // 10000

def fresh(mig_text):
    """a new scratch database with the roles, desk_001..029 and `mig_text`; returns (applied_ok, message)"""
    psql('postgres', '-c', f'drop database if exists {DB}')
    r = psql('postgres', '-c', f'create database {DB}')
    if r.returncode: return None, 'cannot create a scratch database: ' + r.stderr.strip()[:200]
    r = subprocess.run(['psql', '-q', '-X', '-d', DB, '-v', 'ON_ERROR_STOP=1'], input=ROLES, capture_output=True, text=True)
    if r.returncode: return None, 'the roles failed: ' + r.stderr.strip()[:300]
    skip = {'desk_004', 'desk_005'} | ({'desk_025'} if server_major() < 17 else set())
    for f in sorted(glob.glob(os.path.join(ROOT, 'supabase/migrations/desk_0*.sql'))):
        name = os.path.basename(f)
        if name[:8] in skip or name[:8] >= 'desk_030': continue
        r = psql(DB, '-v', 'ON_ERROR_STOP=1', '-f', f)
        if r.returncode: return None, f'{name} failed: ' + r.stderr.strip()[:300]
    r = subprocess.run(['psql', '-q', '-X', '-d', DB, '-v', 'ON_ERROR_STOP=1'], input=mig_text, capture_output=True, text=True)
    return (r.returncode == 0 and 'ERROR' not in r.stderr), r.stderr.strip()[:200]

BURST = 12
def burst():
    """BURST sessions each sell 1 of a committed 4-contract trade at once; returns (sold, left, total, parts) or a message"""
    setup = """insert into public.desk_users (id, label, salt, pin_hash, is_test) values
      (gen_random_uuid(), 'burst-owner', 'burst-salt', encode(extensions.digest('burst-salt' || 'burst-owner-passphrase', 'sha256'), 'hex'), false);
    update public.desk_pin_guard set window_start = now(), fails = 0, locked_until = null where id = 1;
    select public.desk_sim_open('burst-owner-passphrase', 'AMD261218C00195000', 'buy', 4, 100, 10, 'burst', null)->>'ok';"""
    r = subprocess.run(['psql', '-q', '-At', '-X', '-d', DB, '-v', 'ON_ERROR_STOP=1'], input=setup, capture_output=True, text=True)
    if r.returncode or 'true' not in r.stdout: return 'the burst could not be set up: ' + (r.stderr or r.stdout).strip()[:200]
    tid = psql(DB, '-At', '-c', "select id from public.desk_sim_trades where note = 'burst' and part_of is null").stdout.strip()
    stmt = f"set role anon; select public.desk_sim_close_part('burst-owner-passphrase', {tid}, 1, 20, null)->>'ok';"
    ps = [subprocess.Popen(['psql', '-At', '-X', '-d', DB, '-c', stmt], stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True) for _ in range(BURST)]
    outs = [p.communicate()[0] for p in ps]
    sold = sum('true' in o for o in outs)
    g = psql(DB, '-At', '-c', f"select (select qty from public.desk_sim_trades where id = {tid}) || ' ' || sum(qty) || ' ' || count(*) filter (where part_of is not null) from public.desk_sim_trades where note = 'burst'").stdout.strip().split()
    return (sold, *g)

def check(mig_text):
    """run the probe on a fresh database; returns (problems, applied)"""
    ok, msg = fresh(mig_text)
    if ok is None: return [msg], None
    if not ok: return ['the migration did not apply: ' + msg], False
    out = []
    for path, tag, what in ((VERIFY, 'SIM_PART_PROBE', 'probe'), (VERIFY_028, 'SIM_TRADES_PROBE', "desk_028's probe")):
        v = psql(DB, '-At', '-f', path)
        m = re.search(tag + r' (\{.*\})', v.stdout + v.stderr, re.S)
        if not m: out.append(f'the {what} gave no verdict: ' + (v.stdout + v.stderr).strip()[:200]); continue
        j = json.loads(m.group(1))
        if not j['all_pass']:
            out.append(f'{what}: ' + '; '.join(f"{f['step'][:60]} (got {str(f['got'])[:40]})" for f in j['failed'][:2]) + (f" (+{len(j['failed']) - 2})" if len(j['failed']) > 2 else ''))
    if not out:
        b = burst()
        if isinstance(b, str): out.append(b)
        elif (b[0], *b[1:]) != (3, '1', '4', '3'): out.append(f'burst: {b[0]} sold, the trade keeps {b[1]}, {b[2]} in all, {b[3]} parts (want 3 sold, 1 kept, 4 in all, 3 parts)')
    return out, True

if '--list' in sys.argv: print('\n'.join(M)); sys.exit(0)
only = [a for a in sys.argv[1:] if not a.startswith('--')]
try:
    problems, applied = check(MIG)
    if problems:
        print('BASELINE FAILS —', '; '.join(problems)); sys.exit(2)
    print('baseline: desk_030 applies after desk_029, both probes pass and a burst sells no more than the trade holds\n')
    n = caught = 0; bad = []
    for name, (a, b) in M.items():
        if only and not any(o in name for o in only): continue
        if not a or MIG.count(a) != 1: print(f'INVALID   {name}  (the anchor is found {MIG.count(a) if a else 0}x, not once)'); bad.append(name); continue
        n += 1
        problems, applied = check(MIG.replace(a, b))
        if applied is None: print(f'ERROR     {name}  <- the harness could not run: {problems[0][:110]}'); bad.append(name)   # not a catch
        elif problems: caught += 1; print(f'caught    {name}  <- {problems[0][:130]}')
        else: print(f'SURVIVED  {name}'); bad.append(name)
    print(f'\nmutants caught: {caught}/{n}' + (f'   NOT caught / invalid: {bad}' if bad else ''))
    sys.exit(1 if bad else 0)
finally:
    psql('postgres', '-c', f'drop database if exists {DB}')
