-- desk_031 — a save from an older window is refused, and a sale or an opened trade is never recorded twice
-- (.main/SAME_MOMENT_CONFLICTS.md; asked for by arash through code.DIR, 2026-12-31: "Fix all.").
--
-- WHY. The scheduled questions and the assistant's instructions were each written over whatever stood in the table: a
-- window left open on one device undid what another had saved since. A part sale took any quantity under what the trade
-- holds, so the same sale sent twice (two devices, or a second press after "No answer came") was recorded twice; so was
-- an opened trade. The watchlists have had their guard since desk_014.
--
-- Four NEW doors, each a guard in front of the door that already does the work (which is called unchanged):
--
--   desk_save_ask_schedule(pin, seen_rows, new_rows)          seen_rows = the questions as the window read them (id,
--                                                             prompt, cadence, everyHours, atHour, atMin, marketOnly,
--                                                             enabled; when a question last ran is not compared). Not
--                                                             what the table holds now: {ok:false, error:'changed', rows}.
--   desk_save_system_prompt(pin, seen_content, new_content)   the same: {ok:false, error:'changed', content}.
--   desk_sim_part_once(pin, p_press, p_id, p_seen_qty, p_qty, p_exit, p_exit_snap)
--                                                             p_press = the id of the person's press (a uuid), kept on
--                                                             the sold part. Seen again: {ok:true, id, repeat:true} and
--                                                             nothing is written. p_seen_qty = what the window showed
--                                                             the trade to hold: not what it holds now, or the trade is
--                                                             closed or gone: {ok:false, error:'changed', qty}.
--   desk_sim_open_once(pin, p_press, p_sym, p_side, p_qty, p_mult, p_entry, p_note, p_snap)
--                                                             the same press id for an opened trade.
--   desk_sim_trades.press                                     the press that wrote the row (null on every older row);
--                                                             unique for its owner. Never handed back.
--
-- Each door asks desk_pin_who / desk_sim_who FIRST (a wrong PIN is one counted miss; the inner door is not reached),
-- then LOCKS what it compares, then decides: the schedule's table (SHARE ROW EXCLUSIVE: it waits for the cron's run
-- stamps and holds them off until the save is in), the prompt's one row, the trade's own row. Lock order: the PIN guard
-- row, then these. Compared, not versioned: "last ran" moves on its own and must not refuse a save.
--
-- Apply: no statement in this file starts with DROP, DELETE or TRUNCATE, so it goes through the Supabase connector's
-- apply_migration from a thread, WITHOUT the begin/commit lines (the tool wraps its own transaction). Owner approval
-- first. ORDER: additive, so it goes in BEFORE the page that calls it; the live page keeps using the old doors.
-- desk_032 then closes the old doors to the browser, once that page is live.
--
-- Verify: tools/older-saves-check.py (scratch Postgres, with sessions that really run at the same moment).
--
-- revert: revoke execute on the four functions from anon, authenticated, service_role, after desk_032 is reverted and
--   the page before this one is live again. Dropping them, the index or the column is destructive: hand that to the owner.

begin;

alter table public.desk_sim_trades add column if not exists press uuid;
create unique index if not exists desk_sim_trades_press on public.desk_sim_trades (user_id, press) where press is not null;

-- The questions as a window compares them: what a person sets, in order. No door.
create or replace function public.desk_ask_schedule_set()
 returns jsonb
 language sql
 stable
 set search_path to 'public'
as $function$
  select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'prompt', r.prompt, 'cadence', r.cadence, 'everyHours', r.every_hours,
           'atHour', r.at_hour, 'atMin', r.at_min, 'marketOnly', r.market_only, 'enabled', r.enabled) order by r.pos, r.id), '[]'::jsonb)
    from public.desk_ask_schedule r;
$function$;

create or replace function public.desk_save_ask_schedule(pin text, seen_rows jsonb, new_rows jsonb)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  w   jsonb := public.desk_pin_who(pin);
  cur jsonb;
  out jsonb;
begin
  if not coalesce((w->>'ok')::boolean, false) or coalesce((w->>'is_test')::boolean, true) then
    return jsonb_strip_nulls(jsonb_build_object('ok', false, 'locked_until', w->'locked_until'));
  end if;
  lock table public.desk_ask_schedule in share row exclusive mode;
  cur := public.desk_ask_schedule_set();
  if seen_rows is distinct from cur then
    return jsonb_build_object('ok', false, 'error', 'changed', 'rows', cur);
  end if;
  out := public.desk_set_ask_schedule(pin, new_rows);
  if not coalesce((out->>'ok')::boolean, false) then return out; end if;
  return jsonb_build_object('ok', true, 'rows', public.desk_ask_schedule_set());
end;
$function$;

create or replace function public.desk_save_system_prompt(pin text, seen_content text, new_content text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  w   jsonb := public.desk_pin_who(pin);
  cur text;
begin
  if not coalesce((w->>'ok')::boolean, false) or coalesce((w->>'is_test')::boolean, true) then
    return jsonb_strip_nulls(jsonb_build_object('ok', false, 'locked_until', w->'locked_until'));
  end if;
  select s.content into cur from public.desk_system_prompt s where s.id for update;
  if not found or seen_content is distinct from cur then
    return jsonb_build_object('ok', false, 'error', 'changed', 'content', cur);
  end if;
  return public.desk_set_system_prompt(pin, new_content);
end;
$function$;

create or replace function public.desk_sim_part_once(pin text, p_press uuid, p_id bigint, p_seen_qty numeric, p_qty numeric, p_exit numeric,
  p_exit_snap jsonb)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  w    jsonb := public.desk_sim_who(pin);
  t    public.desk_sim_trades;
  done bigint;
  out  jsonb;
begin
  if not (w->>'ok')::boolean then return w; end if;
  if p_press is null then return jsonb_build_object('ok', false, 'error', 'The press has no id.'); end if;
  select * into t from public.desk_sim_trades where id = p_id and user_id = (w->>'id')::uuid for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'No such open trade.'); end if;
  select x.id into done from public.desk_sim_trades x where x.user_id = t.user_id and x.press = p_press and x.part_of = t.id;
  if done is not null then return jsonb_build_object('ok', true, 'id', done, 'repeat', true); end if;
  if t.closed_at is not null or t.removed_at is not null or round(t.qty, 6) is distinct from round(p_seen_qty, 6) then
    return jsonb_build_object('ok', false, 'error', 'changed', 'qty', case when t.closed_at is null and t.removed_at is null then t.qty else 0 end);
  end if;
  out := public.desk_sim_close_part(pin, p_id, p_qty, p_exit, p_exit_snap);
  if not coalesce((out->>'ok')::boolean, false) then return out; end if;
  update public.desk_sim_trades set press = p_press where id = (out->>'id')::bigint;
  return out;
end;
$function$;

create or replace function public.desk_sim_open_once(pin text, p_press uuid, p_sym text, p_side text, p_qty numeric, p_mult integer, p_entry numeric,
  p_note text, p_snap jsonb)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  w    jsonb := public.desk_sim_who(pin);
  done bigint;
  out  jsonb;
begin
  if not (w->>'ok')::boolean then return w; end if;
  if p_press is null then return jsonb_build_object('ok', false, 'error', 'The press has no id.'); end if;
  select x.id into done from public.desk_sim_trades x where x.user_id = (w->>'id')::uuid and x.press = p_press;
  if done is null then
    begin
      out := public.desk_sim_open(pin, p_sym, p_side, p_qty, p_mult, p_entry, p_note, p_snap);
      if not coalesce((out->>'ok')::boolean, false) then return out; end if;
      update public.desk_sim_trades set press = p_press where id = (out->>'id')::bigint;
      return out;
    exception when unique_violation then   /* the same press got in first: its row stands, this one is undone */
      select x.id into done from public.desk_sim_trades x where x.user_id = (w->>'id')::uuid and x.press = p_press;
    end;
  end if;
  return jsonb_build_object('ok', true, 'id', done, 'repeat', true);
end;
$function$;

revoke all on function public.desk_ask_schedule_set() from public, anon, authenticated, service_role;
revoke all on function public.desk_save_ask_schedule(text, jsonb, jsonb) from public, anon, authenticated, service_role;
revoke all on function public.desk_save_system_prompt(text, text, text) from public, anon, authenticated, service_role;
revoke all on function public.desk_sim_part_once(text, uuid, bigint, numeric, numeric, numeric, jsonb) from public, anon, authenticated, service_role;
revoke all on function public.desk_sim_open_once(text, uuid, text, text, numeric, integer, numeric, text, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.desk_save_ask_schedule(text, jsonb, jsonb) to anon, authenticated;
grant execute on function public.desk_save_system_prompt(text, text, text) to anon, authenticated;
grant execute on function public.desk_sim_part_once(text, uuid, bigint, numeric, numeric, numeric, jsonb) to anon, authenticated;
grant execute on function public.desk_sim_open_once(text, uuid, text, text, numeric, integer, numeric, text, jsonb) to anon, authenticated;

-- ── refuse to commit unless the doors ask for the PIN and the tables are still closed ─────────────────────────────
do $$
declare
  bad text;
  f   text;
begin
  foreach f in array array['public.desk_save_ask_schedule(text,jsonb,jsonb)', 'public.desk_save_system_prompt(text,text,text)',
    'public.desk_sim_part_once(text,uuid,bigint,numeric,numeric,numeric,jsonb)',
    'public.desk_sim_open_once(text,uuid,text,text,numeric,integer,numeric,text,jsonb)'] loop
    if not (select prosecdef from pg_proc where oid = f::regprocedure) then raise exception 'desk_031: % must be SECURITY DEFINER', f; end if;
    if (select prosrc from pg_proc where oid = f::regprocedure) !~ 'public\.desk_(pin|sim)_who\(pin\)' then
      raise exception 'desk_031: % must ask for the PIN first', f;
    end if;
    if not has_function_privilege('anon', f, 'execute') then raise exception 'desk_031: the page calls % with the anon key', f; end if;
  end loop;
  if has_function_privilege('anon', 'public.desk_ask_schedule_set()', 'execute')
     or has_function_privilege('authenticated', 'public.desk_ask_schedule_set()', 'execute') then
    raise exception 'desk_031: desk_ask_schedule_set is not a door';
  end if;
  if (select prosrc from pg_proc where oid = 'public.desk_sim_row(public.desk_sim_trades)'::regprocedure) ~ 'press|user_id' then
    raise exception 'desk_031: desk_sim_row hands back neither the owner nor the press';
  end if;
  select string_agg(r || ':' || t || ':' || p, ', ') into bad
    from unnest(array['anon', 'authenticated']) r,
         unnest(array['public.desk_sim_trades', 'public.desk_ask_schedule', 'public.desk_system_prompt']) t,
         unnest(array['select', 'insert', 'update', 'delete', 'truncate', 'references', 'trigger']) p
   where has_table_privilege(r, t, p) and not (select relrowsecurity from pg_class where oid = t::regclass);
  if bad is not null then raise exception 'desk_031: a browser role reaches a table without RLS: %', bad; end if;
end $$;

commit;
