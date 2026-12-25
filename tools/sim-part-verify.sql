-- Verification probe for supabase/migrations/desk_030_sim_close_part.sql — run AFTER the migration (and desk_028).
--
-- It sells parts of simulated trades through the door a browser calls (as role `anon`) and reads back what that did.
-- Everything it touches rolls back: ONE DO block ending in a deliberate exception (a statement-level
-- `begin; ... rollback;` would not survive the Supabase MCP). The result is the exception text:
--
--   ERROR:  SIM_PART_PROBE {"all_pass": true, "failed": [], "steps": [...]}
--
-- Run it on a scratch Postgres (tools/sim-part-check.py does, against every mutant there) or on the live project with
-- the Supabase MCP execute_sql once desk_030 is applied. Live, it holds the PIN guard row for the few milliseconds it
-- runs and inserts throwaway desk_users rows and their trades, all inside the transaction that is then aborted.
-- No statement in it starts with DELETE, DROP or TRUNCATE.
--
--   closed     the door is SECURITY DEFINER and anon-callable; the table and desk_sim_row stay shut to the API roles.
--   refusals   a wrong PIN is refused and COUNTED (desk_026); the CI test credential is refused; a locked desk refuses
--              the right PIN and says until when; another owner's trade, a closed or removed trade, a quantity of
--              nothing, of all of it or more, a bad exit price and an oversized snapshot are each refused and change
--              nothing; at the 2,000-trades cap a part is refused.
--   life       the owner sells one of four contracts: the trade keeps three and stays open, the part is a NEW closed
--              row with the parent's symbol, side, multiplier, entry, note, snapshot and opening time, its own exit,
--              the server's time and part_of; the list shows both and never user_id; the last one goes through
--              desk_sim_close; the quantities add up; a part can never be an open row.
--   read-only  a part sale asked in a read-only transaction (a PostgREST GET) gets an error, never an answer.
do $probe$
declare
  salt     constant text := 'probe-salt';
  steps    jsonb := '[]'::jsonb;
  failed   jsonb := '[]'::jsonb;
  s        record;
  got      text;
  n        int := 0;
begin
  insert into public.desk_users (id, label, salt, pin_hash, is_test) values
    (gen_random_uuid(), 'probe-owner', salt, encode(extensions.digest(salt || 'probe-owner-passphrase', 'sha256'), 'hex'), false),
    (gen_random_uuid(), 'probe-other', salt, encode(extensions.digest(salt || 'probe-other-passphrase', 'sha256'), 'hex'), false),
    (gen_random_uuid(), 'probe-test',  salt, encode(extensions.digest(salt || 'probe-test-passphrase',  'sha256'), 'hex'), true);

  for s in
    select * from (values
      -- ── closed ────────────────────────────────────────────────────────────────────────────────
      ('the part door is definer and anon-callable', 'postgres', $q$select (p.prosecdef and has_function_privilege('anon', p.oid, 'execute'))::text from pg_proc p where p.proname = 'desk_sim_close_part'$q$, 'true'),
      ('anon still cannot read the table',         'anon',     $q$select count(*)::text from public.desk_sim_trades$q$, '42501'),
      ('service_role still cannot read the table', 'service_role', $q$select count(*)::text from public.desk_sim_trades$q$, '42501'),
      ('anon cannot call desk_sim_row',            'anon',     $q$select public.desk_sim_row(null::public.desk_sim_trades)::text$q$, '42501'),
      -- ── refusals: who ─────────────────────────────────────────────────────────────────────────
      ('reset the guard (rolled back)',            'postgres', $q$update public.desk_pin_guard set window_start = now(), fails = 0, locked_until = null where id = 1$q$, 'ok'),
      ('a wrong PIN is refused',                   'anon',     $q$select public.desk_sim_close_part('not-the-passphrase', 1, 1, 10, null)::text$q$, '{"ok": false}'),
      ('...and counted as a miss',                 'postgres', $q$select fails::text from public.desk_pin_guard$q$, '1'),
      ('the test credential is refused',           'anon',     $q$select public.desk_sim_close_part('probe-test-passphrase', 1, 1, 10, null)::text$q$, '{"ok": false}'),
      -- ── life ──────────────────────────────────────────────────────────────────────────────────
      ('the owner opens four contracts',           'anon',     $q$select public.desk_sim_open('probe-owner-passphrase', 'AMD261218C00195000', 'buy', 4, 100, 10, 'Options plan', '{"line": {"v": 2}}'::jsonb)->>'ok'$q$, 'true'),
      ('another owner opens ten shares',           'anon',     $q$select public.desk_sim_open('probe-other-passphrase', 'TSLA', 'buy', 10, 1, 300, '', null)->>'ok'$q$, 'true'),
      ('note the ids (the anon role cannot read them)', 'postgres', $q$select ((set_config('probe.tsla', (select id::text from public.desk_sim_trades where sym = 'TSLA' and entry = 300), true) || set_config('probe.amd', (select id::text from public.desk_sim_trades where sym = 'AMD261218C00195000' and note = 'Options plan'), true)) <> '')::text$q$, 'true'),
      ('the owner cannot sell part of another''s trade', 'anon', $q$select public.desk_sim_close_part('probe-owner-passphrase', current_setting('probe.tsla')::bigint, 2, 310, null)->>'error'$q$, 'No such open trade.'),
      ('...it is untouched',                       'postgres', $q$select qty::text || ' ' || (select count(*) from public.desk_sim_trades where part_of is not null)::text from public.desk_sim_trades where id = current_setting('probe.tsla')::bigint$q$, '10 0'),
      ('a part of nothing is refused',             'anon',     $q$select public.desk_sim_close_part('probe-owner-passphrase', current_setting('probe.amd')::bigint, 0, 20, null)->>'error'$q$, 'A part is more than nothing and less than the whole trade.'),
      ('a negative part is refused',               'anon',     $q$select public.desk_sim_close_part('probe-owner-passphrase', current_setting('probe.amd')::bigint, -1, 20, null)->>'error'$q$, 'A part is more than nothing and less than the whole trade.'),
      ('no quantity is refused',                   'anon',     $q$select public.desk_sim_close_part('probe-owner-passphrase', current_setting('probe.amd')::bigint, null, 20, null)->>'error'$q$, 'A part is more than nothing and less than the whole trade.'),
      ('all of it is not a part',                  'anon',     $q$select public.desk_sim_close_part('probe-owner-passphrase', current_setting('probe.amd')::bigint, 4, 20, null)->>'error'$q$, 'A part is more than nothing and less than the whole trade.'),
      ('more than it holds is refused',            'anon',     $q$select public.desk_sim_close_part('probe-owner-passphrase', current_setting('probe.amd')::bigint, 5, 20, null)->>'error'$q$, 'A part is more than nothing and less than the whole trade.'),
      ('a bad exit price is refused',              'anon',     $q$select public.desk_sim_close_part('probe-owner-passphrase', current_setting('probe.amd')::bigint, 1, 0, null)->>'error'$q$, 'The exit price is not valid.'),
      ('an oversized exit snapshot is refused',    'anon',     $q$select public.desk_sim_close_part('probe-owner-passphrase', current_setting('probe.amd')::bigint, 1, 20, jsonb_build_object('x', repeat('s', 8001)))->>'ok'$q$, 'false'),
      ('...none of those changed the trade or stored a part', 'postgres', $q$select qty::text || ' ' || (closed_at is null)::text || ' ' || (select count(*) from public.desk_sim_trades where part_of is not null)::text from public.desk_sim_trades where id = current_setting('probe.amd')::bigint$q$, '4 true 0'),
      ('the owner sells one of the four',          'anon',     $q$select public.desk_sim_close_part('probe-owner-passphrase', current_setting('probe.amd')::bigint, 1, 20, '{"tgt": {"which": "toption"}}'::jsonb)->>'ok'$q$, 'true'),
      ('...the trade keeps three and stays open',  'postgres', $q$select qty::text || ' ' || (closed_at is null and exit is null and part_of is null)::text from public.desk_sim_trades where id = current_setting('probe.amd')::bigint$q$, '3 true'),
      ('...the part is a closed row of one, stamped by the server, pointing at its trade', 'postgres', $q$select p.qty::text || ' ' || p.exit::text || ' ' || (p.closed_at = now())::text || ' ' || (p.opened_at = t.opened_at)::text || ' ' || (p.user_id = t.user_id)::text || ' ' || (p.exit_snap->'tgt'->>'which') from public.desk_sim_trades p join public.desk_sim_trades t on t.id = p.part_of where t.id = current_setting('probe.amd')::bigint$q$, '1 20 true true true toption'),
      ('...with the trade''s symbol, side, multiplier, entry, note and snapshot', 'postgres', $q$select sym || ' ' || side || ' ' || mult::text || ' ' || entry::text || ' ' || note || ' ' || (snap->'line'->>'v') from public.desk_sim_trades where part_of = current_setting('probe.amd')::bigint$q$, 'AMD261218C00195000 buy 100 10 Options plan 2'),
      ('the list shows the trade, then its part, with part_of and no user_id', 'anon', $q$select string_agg((x->>'qty') || ':' || (x ? 'part_of')::text || ':' || ((x->>'part_of') is not null)::text || ':' || ((x->>'closed_at') is not null)::text || ':' || (x ? 'user_id')::text, ',' order by o) from jsonb_array_elements(public.desk_sim_list('probe-owner-passphrase')->'trades') with ordinality as a(x, o)$q$, '3:true:false:false:false,1:true:true:true:false'),
      ('...and the part names its trade',          'anon',     $q$select bool_and((x->>'part_of') = current_setting('probe.amd'))::text || ' ' || count(*)::text from jsonb_array_elements(public.desk_sim_list('probe-owner-passphrase')->'trades') x where (x->>'part_of') is not null$q$, 'true 1'),
      ('note the part''s id',                      'postgres', $q$select (set_config('probe.part', (select id::text from public.desk_sim_trades where part_of = current_setting('probe.amd')::bigint), true) <> '')::text$q$, 'true'),
      ('the owner sells two more',                 'anon',     $q$select public.desk_sim_close_part('probe-owner-passphrase', current_setting('probe.amd')::bigint, 2, 25, null)->>'ok'$q$, 'true'),
      ('...one is left',                           'postgres', $q$select qty::text from public.desk_sim_trades where id = current_setting('probe.amd')::bigint$q$, '1'),
      ('the last one is not a part',               'anon',     $q$select public.desk_sim_close_part('probe-owner-passphrase', current_setting('probe.amd')::bigint, 1, 30, null)->>'ok'$q$, 'false'),
      ('...desk_sim_close closes the rest',        'anon',     $q$select public.desk_sim_close('probe-owner-passphrase', current_setting('probe.amd')::bigint, 30, null)::text$q$, '{"ok": true}'),
      ('a closed trade has no part to sell',       'anon',     $q$select public.desk_sim_close_part('probe-owner-passphrase', current_setting('probe.amd')::bigint, 0.5, 30, null)->>'error'$q$, 'No such open trade.'),
      ('a part has no part to sell',               'anon',     $q$select public.desk_sim_close_part('probe-owner-passphrase', current_setting('probe.part')::bigint, 0.5, 30, null)->>'error'$q$, 'No such open trade.'),
      ('the quantities add up to what was bought', 'postgres', $q$select sum(qty)::text || ' ' || count(*)::text from public.desk_sim_trades where sym = 'AMD261218C00195000'$q$, '4 3'),
      ('a part can never be an open row',          'postgres', $q$update public.desk_sim_trades set closed_at = null, exit = null where part_of is not null$q$, '23514'),
      ('the owner opens ten shares and removes them', 'anon',  $q$select (public.desk_sim_open('probe-owner-passphrase', 'IBM', 'buy', 10, 1, 200, '', null)->>'ok')$q$, 'true'),
      ('note its id',                              'postgres', $q$select (set_config('probe.ibm', (select id::text from public.desk_sim_trades where sym = 'IBM' and entry = 200), true) <> '')::text$q$, 'true'),
      ('...removed',                               'anon',     $q$select public.desk_sim_remove('probe-owner-passphrase', current_setting('probe.ibm')::bigint)::text$q$, '{"ok": true}'),
      ('a removed trade has no part to sell',      'anon',     $q$select public.desk_sim_close_part('probe-owner-passphrase', current_setting('probe.ibm')::bigint, 3, 210, null)->>'error'$q$, 'No such open trade.'),
      ('the other owner sees only theirs, whole',  'anon',     $q$select string_agg((x->>'sym') || ' ' || (x->>'qty'), ',') from jsonb_array_elements(public.desk_sim_list('probe-other-passphrase')->'trades') x$q$, 'TSLA 10'),
      -- ── the cap ───────────────────────────────────────────────────────────────────────────────
      ('fill the other owner to the cap (rolled back)', 'postgres', $q$insert into public.desk_sim_trades (user_id, sym, side, qty, entry) select (select id from public.desk_users where label = 'probe-other'), 'CAP', 'buy', 2, 1 from generate_series(1, 1999)$q$, 'ok'),
      ('at 2,000 trades a part is refused',        'anon',     $q$select public.desk_sim_close_part('probe-other-passphrase', current_setting('probe.tsla')::bigint, 2, 310, null)->>'error'$q$, 'At most 2,000 simulated trades.'),
      ('...and the trade is whole',                'postgres', $q$select qty::text from public.desk_sim_trades where id = current_setting('probe.tsla')::bigint$q$, '10'),
      -- ── the lock ──────────────────────────────────────────────────────────────────────────────
      ('lock the desk (rolled back)',              'postgres', $q$update public.desk_pin_guard set window_start = now(), fails = 10, locked_until = now() + interval '1 hour' where id = 1$q$, 'ok'),
      ('locked: the right PIN is refused and told until when', 'anon', $q$select (r->>'ok') || ' ' || (r ? 'locked_until')::text from (select public.desk_sim_close_part('probe-other-passphrase', current_setting('probe.tsla')::bigint, 2, 310, null) as r) q$q$, 'false true'),
      ('unlock (rolled back)',                     'postgres', $q$update public.desk_pin_guard set window_start = now(), fails = 0, locked_until = null where id = 1$q$, 'ok')
    ) as t(label, as_role, stmt, want)
  loop
    n := n + 1;
    begin
      if s.as_role <> 'postgres' then execute format('set local role %I', s.as_role); end if;
      if s.stmt ~* '^\s*(update|insert) ' then execute s.stmt; got := null;
      else execute s.stmt into got; end if;
      if got is null then got := 'ok'; end if;
    exception when others then
      got := sqlstate;
    end;
    execute 'reset role';
    steps := steps || jsonb_build_array(jsonb_build_object('n', n, 'step', s.label, 'role', s.as_role, 'got', got, 'want', s.want, 'pass', got is not distinct from s.want));
    if got is distinct from s.want then
      failed := failed || jsonb_build_array(jsonb_build_object('n', n, 'step', s.label, 'got', got, 'want', s.want));
    end if;
  end loop;

  -- ── read-only: what PostgREST runs a GET in. A part sale must get an ERROR, never an answer. ──────────────
  n := n + 1;
  begin
    set local transaction_read_only = on;
    execute 'set local role anon';
    execute $q$select public.desk_sim_close_part('probe-other-passphrase', current_setting('probe.tsla')::bigint, 2, 310, null)::text$q$ into got;
    raise exception 'PROBE_ANSWERED %', got;
  exception when others then
    got := case when sqlerrm like 'PROBE_ANSWERED%' then 'answered: ' || substr(sqlerrm, 16) else sqlstate end;
  end;
  execute 'reset role';
  steps := steps || jsonb_build_array(jsonb_build_object('n', n, 'step', 'read-only: a part sale gets an error, not an answer', 'got', got, 'want', '25006', 'pass', got = '25006'));
  if got is distinct from '25006' then
    failed := failed || jsonb_build_array(jsonb_build_object('n', n, 'step', 'read-only: a part sale gets an error, not an answer', 'got', got, 'want', '25006'));
  end if;

  raise exception 'SIM_PART_PROBE %', jsonb_build_object('all_pass', jsonb_array_length(failed) = 0, 'steps_run', n, 'failed', failed, 'steps', steps)::text;
end
$probe$;
