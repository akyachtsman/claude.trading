-- desk_030 — a simulated trade can be sold in parts (owner 2026-12-25: "Add part sales", on the card that asked
-- "Add part sales to Simulated trades, which needs a database change?").
--
-- WHY. The options strategy's target (owner ruling R, 2026-12-25) is: near a 100% gain, sell a QUARTER, then more or
-- hold by his own call. desk_028's close door closes the WHOLE trade (it takes no quantity), so the paper record could
-- not show what selling a part does. NOTHING here is money the owner holds: a row is a made-up trade (desk_028).
--
--   desk_sim_trades.part_of                                  the trade a part was sold out of (null on every other
--                                                            row). A part is always a CLOSED row (a check says so).
--   desk_sim_close_part(pin, p_id, p_qty, p_exit, p_exit_snap) -> {ok, id}: sells p_qty of an OPEN trade of the
--                                                            caller's. The sold part becomes a NEW closed row (the
--                                                            parent's symbol, side, multiplier, entry, note, snapshot
--                                                            and opening time; its own quantity, exit and closing
--                                                            time = the SERVER's now()), and the parent keeps the
--                                                            rest, still open on the same line and clock. p_qty must
--                                                            be more than 0 and LESS than the trade holds: selling
--                                                            all of it is desk_sim_close's job, so one trade is never
--                                                            closed two ways.
--   desk_sim_row(t)                                          now also hands back part_of (never user_id).
--
-- The door asks public.desk_sim_who(pin) FIRST, as every desk_028 door does (so desk_pin_who: a wrong PIN is a counted
-- miss, a locked desk answers {ok:false, locked_until}, and only the owner — a NON-test desk_users row — is admitted).
-- It locks the parent row before it reads its quantity, so two part sales at once cannot sell more than the trade
-- holds (desk_pin_who's lock on the PIN guard row already takes the PIN doors one at a time; this does not lean on it). The 2,000-trades cap of desk_028 counts a part as a trade. Both rows change in ONE statement block: a refused
-- exit price leaves the parent untouched.
--
-- Apply: no statement in this file starts with DROP, DELETE or TRUNCATE, so it goes through the Supabase connector's
-- apply_migration from a thread, WITHOUT the begin/commit lines (the tool wraps its own transaction). Owner approval
-- first, every time. The DO block at the end refuses to commit unless the grants are as described.
-- ORDER: it is additive. A page from before it never calls the new door and ignores part_of; the page that offers
-- "Sell part" gets a plain refusal until this is applied.
--
-- Verify after applying: tools/sim-part-verify.sql (one DO block that always rolls back; every step must pass).
--
-- revert: revoke execute on function public.desk_sim_close_part(text, bigint, numeric, numeric, jsonb) from anon,
--   authenticated, service_role (the page then gets a refusal and says so). Dropping the function or the column is
--   destructive: hand that to the owner, never run it from a thread. Parts already sold stay ordinary closed trades.

begin;

alter table public.desk_sim_trades add column if not exists part_of bigint references public.desk_sim_trades (id);

do $$
begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.desk_sim_trades'::regclass and conname = 'desk_sim_trades_part_closed') then
    alter table public.desk_sim_trades add constraint desk_sim_trades_part_closed check (part_of is null or closed_at is not null);
  end if;
end $$;

-- the row a door hands back (never user_id): desk_028's, plus part_of
create or replace function public.desk_sim_row(t public.desk_sim_trades)
 returns jsonb
 language sql
 immutable
 set search_path to 'public'
as $function$
  select jsonb_build_object('id', t.id, 'opened_at', t.opened_at, 'sym', t.sym, 'side', t.side, 'qty', t.qty, 'mult', t.mult,
    'entry', t.entry, 'note', t.note, 'snap', t.snap, 'closed_at', t.closed_at, 'exit', t.exit, 'exit_snap', t.exit_snap,
    'part_of', t.part_of);
$function$;
revoke all on function public.desk_sim_row(public.desk_sim_trades) from public, anon, authenticated, service_role;

create or replace function public.desk_sim_close_part(pin text, p_id bigint, p_qty numeric, p_exit numeric, p_exit_snap jsonb)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  w    jsonb := public.desk_sim_who(pin);
  t    public.desk_sim_trades;
  v_id bigint;
begin
  if not (w->>'ok')::boolean then return w; end if;
  select * into t from public.desk_sim_trades
   where id = p_id and user_id = (w->>'id')::uuid and closed_at is null and removed_at is null
     for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'No such open trade.'); end if;
  if p_qty is null or p_qty <= 0 or p_qty >= t.qty then
    return jsonb_build_object('ok', false, 'error', 'A part is more than nothing and less than the whole trade.');
  end if;
  if (select count(*) from public.desk_sim_trades where user_id = (w->>'id')::uuid) >= 2000 then
    return jsonb_build_object('ok', false, 'error', 'At most 2,000 simulated trades.');
  end if;
  begin
    insert into public.desk_sim_trades (user_id, opened_at, sym, side, qty, mult, entry, note, snap, closed_at, exit, exit_snap, part_of)
    values (t.user_id, t.opened_at, t.sym, t.side, p_qty, t.mult, t.entry, t.note, t.snap, now(), p_exit, p_exit_snap, t.id)
    returning id into v_id;
    update public.desk_sim_trades set qty = t.qty - p_qty where id = t.id;
  exception when check_violation or not_null_violation then
    return jsonb_build_object('ok', false, 'error', 'The exit price is not valid.');
  end;
  return jsonb_build_object('ok', true, 'id', v_id);
end;
$function$;

revoke all on function public.desk_sim_close_part(text, bigint, numeric, numeric, jsonb) from public;
grant execute on function public.desk_sim_close_part(text, bigint, numeric, numeric, jsonb) to anon, authenticated, service_role;

-- ── refuse to commit unless the table is still closed, the door asks desk_sim_who, and desk_026's rule holds ─────
do $$
declare
  bad text;
  f   constant text := 'public.desk_sim_close_part(text,bigint,numeric,numeric,jsonb)';
begin
  if not (select relrowsecurity from pg_class where oid = 'public.desk_sim_trades'::regclass) then
    raise exception 'desk_030: RLS must be on for desk_sim_trades';
  end if;
  if exists (select 1 from pg_policy where polrelid = 'public.desk_sim_trades'::regclass) then
    raise exception 'desk_030: desk_sim_trades must have no policy';
  end if;
  select string_agg(r || ':' || p, ', ') into bad
    from unnest(array['anon', 'authenticated', 'service_role']) r,
         unnest(array['select', 'insert', 'update', 'delete', 'truncate', 'references', 'trigger']) p
   where has_table_privilege(r, 'public.desk_sim_trades', p);
  if bad is not null then raise exception 'desk_030: an API role holds a privilege on desk_sim_trades: %', bad; end if;
  if not (select prosecdef from pg_proc where oid = f::regprocedure) then raise exception 'desk_030: % must be SECURITY DEFINER', f; end if;
  if (select prosrc from pg_proc where oid = f::regprocedure) not like '%public.desk_sim_who(pin)%' then
    raise exception 'desk_030: % must ask desk_sim_who (and so desk_pin_who) first', f;
  end if;
  if not has_function_privilege('anon', f, 'execute') then raise exception 'desk_030: the page calls % with the anon key', f; end if;
  if has_function_privilege('anon', 'public.desk_sim_row(public.desk_sim_trades)', 'execute')
     or has_function_privilege('authenticated', 'public.desk_sim_row(public.desk_sim_trades)', 'execute') then
    raise exception 'desk_030: desk_sim_row is not a door';
  end if;
  if (select prosrc from pg_proc where oid = 'public.desk_sim_row(public.desk_sim_trades)'::regprocedure) like '%user_id%' then
    raise exception 'desk_030: desk_sim_row must never hand back user_id';
  end if;
  -- desk_026's rule, re-checked: no function an API role can execute touches a hash except desk_pin_who
  select string_agg(p.oid::regprocedure::text, ', ') into bad
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.prosrc like '%pin_hash%'
     and p.oid <> 'public.desk_pin_who(text)'::regprocedure
     and (has_function_privilege('anon', p.oid, 'execute')
       or has_function_privilege('authenticated', p.oid, 'execute')
       or has_function_privilege('service_role', p.oid, 'execute'));
  if bad is not null then raise exception 'desk_030: an API role can reach a hash outside desk_pin_who: %', bad; end if;
end $$;

commit;
