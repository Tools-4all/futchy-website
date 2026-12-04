-- Rollback of 20261204120000_admin_online_today: both functions are new, so dropping them leaves the database as it was.
-- The website's /admin/live then hides its "אונליין היום" line; nothing else calls them.
drop function if exists public.admin_online_today(jsonb);
drop function if exists analytics.online_today_store_copy(jsonb, text, text, text, text, text);
