-- public.admin_online_day(p_day, p_store): the online rows of /admin/today's "מה שיחקו" table, counted in MATCHES
-- (Chen, 2026-12-04: the row "אונליין" read "התחילו 0 · סיימו 8" - the game sends no mode_start for online, and
-- online_end comes once per PHONE, so 4 matches of 2 phones read as 8 finished).
--
-- NOT APPLIED. Written in the website repository (Tools-4all/futchy-website, tools/sql/) beside the page that calls it;
-- it belongs with the game repository's Backend/supabase/migrations when it is applied. Until it exists the page keeps
-- the old phone-based row, labelled "אונליין (טלפונים)" with "התחילו –" - nothing else changes.
-- Needs analytics.online_today_store_copy (20261204120000_admin_online_today, already on prod).
--
-- One additive, admin-only, read-only function. No table, no write, no schedule, no other function changed.
-- security definer, search_path '', analytics.is_admin() first, execute for authenticated only (as admin_online_today).
--
-- The day: exactly admin_played_day's - p_day (null = today), clamped to the last 90 days, Israel midnight to midnight
-- (Asia/Jerusalem). The page passes the same p_day and p_store it passes to admin_played_day.
--
-- Source: analytics.mp_matches, the multiplayer diagnostics' one row per online match (footvolley and circles).
--   started   matches whose first_at falls in the day
--   finished  of those, outcome = 'completed' (the client's mp_summary of a match that reached its end; the other
--             values are 'abandoned' (a player left), other client words, or null = no summary arrived). A match is
--             counted on the day it STARTED, so finished <= started always.
--   avg_seconds  last_at - first_at of the finished ones, 1 s .. 2 h (as admin_played_day's own cap: a late telemetry
--             upload can stretch last_at by hours)
--   players   distinct phones (devices keys = install ids) of the started matches that are store copies themselves
--   outcomes  every started match by its outcome ('open' = null), so the page can say what it did not count
-- Store copies: a match counts when at least one of its devices is a store copy (as admin_online_today);
-- p_store null = every match. analytics.online_today_store_copy is the page's L.store.is rule.
--
-- data_from: the Israel day of the first match this filter counts at all. mp_matches has data only since ~2026-12-02
-- for store copies (from 2026-11-18 for TestFlight/dev), so a day before data_from says covered = false and the page
-- keeps its phone-based row for it (online matches were played then, but they are not in mp_matches).
--
-- Reads: analytics.mp_matches only (a small table: one row per online match), the day's part by its (last_at) index;
-- data_from is one pass over the table.
-- Rollback: tools/sql/20261204170000_admin_online_day.down.sql

create or replace function public.admin_online_day(p_day date default null, p_store jsonb default null) returns jsonb
    language plpgsql stable security definer set search_path = '' as
$function$
declare
    v_tz    constant text := 'Asia/Jerusalem';
    v_today date := (now() at time zone v_tz)::date;
    v_day   date;
    v_from  timestamptz;
    v_to    timestamptz;
    v_first date;
begin
    if not analytics.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
    if p_store is not null and jsonb_typeof(p_store) <> 'object' then raise exception 'bad p_store' using errcode = '22023'; end if;
    v_day  := greatest(v_today - 89, least(coalesce(p_day, v_today), v_today));
    v_from := v_day::timestamp at time zone v_tz;
    v_to   := (v_day + 1)::timestamp at time zone v_tz;

    select (min(m.first_at) at time zone v_tz)::date into v_first
      from analytics.mp_matches m
     where exists (select 1 from jsonb_each(m.devices) d
                    where analytics.online_today_store_copy(p_store, d.value ->> 'app_version', d.value ->> 'build_number',
                                                            m.env, d.value ->> 'platform', d.value ->> 'model'));

    return (
        with m as materialized (
            select coalesce(nullif(x.mode, ''), '?') as mode, x.outcome, x.devices, x.env,
                   extract(epoch from x.last_at - x.first_at) as seconds
              from analytics.mp_matches x
             where x.last_at >= v_from and x.first_at >= v_from and x.first_at < v_to
               and exists (select 1 from jsonb_each(x.devices) d
                            where analytics.online_today_store_copy(p_store, d.value ->> 'app_version',
                                      d.value ->> 'build_number', x.env, d.value ->> 'platform', d.value ->> 'model'))),
        modes as (
            select k.mode,
                   count(m.mode) as started,
                   count(m.mode) filter (where m.outcome = 'completed') as finished,
                   round(avg(m.seconds) filter (where m.outcome = 'completed' and m.seconds between 1 and 7200)) as avg_seconds,
                   (select count(distinct d.key)
                      from m m2, jsonb_each(m2.devices) d
                     where m2.mode = k.mode
                       and analytics.online_today_store_copy(p_store, d.value ->> 'app_version', d.value ->> 'build_number',
                                                             m2.env, d.value ->> 'platform', d.value ->> 'model')) as players,
                   coalesce((select jsonb_object_agg(o.outcome, o.n)
                               from (select coalesce(m3.outcome, 'open') as outcome, count(*) as n
                                       from m m3 where m3.mode = k.mode group by 1) o), '{}'::jsonb) as outcomes
              from (select unnest(array['footvolley', 'circles']) as mode union select m.mode from m) k
              left join m on m.mode = k.mode
             group by k.mode)
        select jsonb_build_object(
            'generated_at', now(),
            'tz', v_tz,
            'day', v_day,
            'today', v_today,
            'is_today', v_day = v_today,
            'since', v_from,
            'until', v_to,
            'data_from', v_first,
            'covered', v_first is not null and v_day >= v_first,
            'modes', (select coalesce(jsonb_agg(to_jsonb(x) order by x.mode = 'footvolley' desc, x.mode = 'circles' desc, x.mode),
                                      '[]'::jsonb)
                        from modes x)));
end
$function$;
revoke all on function public.admin_online_day(date, jsonb) from public, anon;
grant execute on function public.admin_online_day(date, jsonb) to authenticated;
