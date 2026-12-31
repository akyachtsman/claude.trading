-- desk_032 — the four old doors desk_031 put a guard in front of are closed to the browser.
--
-- WHY. A page opened before desk_031's page went live still calls them, with no guard: an older window could go on
-- undoing a newer save. The guarded doors call them as their owner, so nothing that is live uses them from outside.
--
-- Apply: AFTER the page that calls the guarded doors is live (GitHub Pages), never before: the page before it saves
-- through these. Through apply_migration from a thread, WITHOUT the begin/commit lines. Owner approval first.
-- A window that still has the old page gets a refusal and says it could not save; the desk locks and reloads an hour
-- after it was unlocked, so none outlives that hour.
--
-- revert: grant execute on function public.desk_set_ask_schedule(text, jsonb), public.desk_set_system_prompt(text, text),
--   public.desk_sim_open(text, text, text, numeric, integer, numeric, text, jsonb),
--   public.desk_sim_close_part(text, bigint, numeric, numeric, jsonb) to anon, authenticated, service_role;

begin;

revoke execute on function public.desk_set_ask_schedule(text, jsonb) from public, anon, authenticated, service_role;
revoke execute on function public.desk_set_system_prompt(text, text) from public, anon, authenticated, service_role;
revoke execute on function public.desk_sim_open(text, text, text, numeric, integer, numeric, text, jsonb) from public, anon, authenticated, service_role;
revoke execute on function public.desk_sim_close_part(text, bigint, numeric, numeric, jsonb) from public, anon, authenticated, service_role;

do $$
declare f text;
begin
  foreach f in array array['public.desk_set_ask_schedule(text,jsonb)', 'public.desk_set_system_prompt(text,text)',
    'public.desk_sim_open(text,text,text,numeric,integer,numeric,text,jsonb)', 'public.desk_sim_close_part(text,bigint,numeric,numeric,jsonb)'] loop
    if has_function_privilege('anon', f, 'execute') or has_function_privilege('authenticated', f, 'execute') then
      raise exception 'desk_032: a browser role can still call %', f;
    end if;
  end loop;
end $$;

commit;
