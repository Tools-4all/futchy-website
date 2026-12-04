-- public.admin_online_today(p_store): the /admin/live line "אונליין היום: X משחקים · Y חיפשו" (Chen, 2026-12-04: the
-- "אונליין" chip of "מי משחק עכשיו" is almost always 0 - online matches are a few a day, 3-7 minutes each - so the page
-- also shows what today held).
--
-- NOT APPLIED. Written in the website repository (Tools-4all/futchy-website, tools/sql/) beside the page that calls it;
-- it belongs with the game repository's Backend/supabase/migrations when it is applied. Until it exists the page hides
-- the line (the call fails quietly) - nothing else changes.
--
-- One additive, admin-only, read-only function plus one pure helper. No table, no write, no schedule, no other function
-- changed. security definer, search_path '', analytics.is_admin() first, execute for authenticated only (as
-- admin_live_now / admin_mp_*).
--
-- "Today" = since midnight Israel time (Asia/Jerusalem), as every other admin page.
--   matches   online matches that started today (analytics.mp_matches.first_at, the multiplayer diagnostics' one row a
--             match - footvolley and circles) with at least one store copy among its devices (mp_matches.devices:
--             app_version, build_number, platform, model per device; env per match)
--   searched  phones (installs) that started a search today: an online_stage event with stage 'Searching', from a
--             store copy (the event's own app_version, build_number, env, platform, device_model)
--   players   phones that finished an online match today (online_end), from a store copy - for comparison with matches
--             (a match has 2-4 phones); not shown on the page
--
-- Store copies: p_store is the page's own filter (admin-labels.js L.store.server, the same object admin_played_day's
-- p_store gets): {"versions": {"1.0.3": ["31", ""], "1.0.1": null, ...}, "test_devices": ["sdk_gphone", "emulator"]}.
-- A copy counts when (exactly as L.store.is on the page):
--   its version is listed; the version's builds are null (any build) or list its build ("" = no build, Android's - not
--   on a phone that says iOS); its env is 'production', or none at all on a version whose builds are null (1.0.1 / 1.0.2
--   send no env); its platform is 'iOS' or 'Android'; its device matches none of test_devices (case-insensitive).
-- p_store null = every copy (no filter).
--
-- Reads: analytics.mp_matches by its (last_at) index, since midnight; analytics.events since midnight for one event
-- name (the (event, time) index), the received_at partition key bounding the scan.
-- Rollback: tools/sql/20261204120000_admin_online_today.down.sql

create or replace function analytics.online_today_store_copy(p_store jsonb, p_version text, p_build text, p_env text,
                                                            p_platform text, p_device text)
    returns boolean
    language sql immutable set search_path = '' as
$$
    select p_store is null or (
        coalesce(p_store -> 'versions', '{}'::jsonb) ? coalesce(p_version, '')
        and (jsonb_typeof(p_store -> 'versions' -> p_version) = 'null'
             or ((p_store -> 'versions' -> p_version) ? coalesce(p_build, '')
                 and not (coalesce(p_build, '') = '' and coalesce(p_platform, '') ~ '^iOS')))
        and (p_env = 'production'
             or (coalesce(p_env, '') in ('', '?') and jsonb_typeof(p_store -> 'versions' -> p_version) = 'null'))
        and p_platform in ('iOS', 'Android')
        and not exists (select 1 from jsonb_array_elements_text(coalesce(p_store -> 'test_devices', '[]'::jsonb)) r(re)
                         where coalesce(p_device, '') ~* r.re))
$$;
revoke all on function analytics.online_today_store_copy(jsonb, text, text, text, text, text) from public, anon;

create or replace function public.admin_online_today(p_store jsonb default null) returns jsonb
    language plpgsql stable security definer set search_path = '' as
$function$
declare
    v_now timestamptz := now();
    v_il  timestamptz := ((now() at time zone 'Asia/Jerusalem')::date)::timestamp at time zone 'Asia/Jerusalem';
begin
    if not analytics.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
    if p_store is not null and jsonb_typeof(p_store) <> 'object' then raise exception 'bad p_store' using errcode = '22023'; end if;

    return jsonb_build_object(
        'generated_at', v_now,
        'tz', 'Asia/Jerusalem',
        'day', (v_now at time zone 'Asia/Jerusalem')::date,
        'since', v_il,
        'matches', (select count(*)
                      from analytics.mp_matches m
                     where m.last_at >= v_il and m.first_at >= v_il
                       and exists (select 1 from jsonb_each(m.devices) d
                                    where analytics.online_today_store_copy(p_store, d.value ->> 'app_version',
                                              d.value ->> 'build_number', m.env, d.value ->> 'platform', d.value ->> 'model'))),
        'searched', (select count(distinct e.install_id)
                       from analytics.events e
                      where e.event = 'online_stage' and e.received_at >= v_il
                        and e.props ->> 'stage' = 'Searching'
                        and analytics.online_today_store_copy(p_store, e.app_version, e.build_number, e.env, e.platform,
                                                              e.device_model)),
        'players', (select count(distinct e.install_id)
                      from analytics.events e
                     where e.event = 'online_end' and e.received_at >= v_il
                       and analytics.online_today_store_copy(p_store, e.app_version, e.build_number, e.env, e.platform,
                                                             e.device_model)));
end
$function$;
revoke all on function public.admin_online_today(jsonb) from public, anon;
grant execute on function public.admin_online_today(jsonb) to authenticated;
