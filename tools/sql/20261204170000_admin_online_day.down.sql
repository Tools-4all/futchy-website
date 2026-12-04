-- Rollback of 20261204170000_admin_online_day: the function is new, so dropping it leaves the database as it was.
-- The website's /admin/today then shows its phone-based "אונליין (טלפונים)" row again; nothing else calls it.
-- analytics.online_today_store_copy belongs to 20261204120000_admin_online_today and stays.
drop function if exists public.admin_online_day(date, jsonb);
