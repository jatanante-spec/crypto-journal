-- Crypto Journal · v7 server-cache Cron setup
-- =====================================================================
-- RUN THIS BY HAND in the Supabase Dashboard SQL editor, ONLY after:
--   1. the SUPABASE_ACCESS_TOKEN GitHub secret is fixed and the
--      market-data Edge Function deploy succeeds (v7 function live), and
--   2. the v7 migration has been applied (market_snapshots exists).
-- Full step-by-step: supabase/SERVER_CACHE_SETUP.md
--
-- Before running, replace the two placeholders below IN THE SQL EDITOR:
--   REPLACE_WITH_PROJECT_URL            -> https://<project-ref>.supabase.co
--   REPLACE_WITH_LEGACY_SERVICE_ROLE_KEY -> the legacy service_role JWT from
--      Dashboard -> Settings -> API Keys (legacy keys). It must be the
--      service_role JWT (starts with eyJ...), NOT an sb_secret_ key and NOT
--      the publishable/anon key: the function compares the bearer token
--      against its injected SUPABASE_SERVICE_ROLE_KEY, and verify_jwt is on.
-- Never paste the real key into chat, git, or a migration. This file only
-- ever contains placeholders; the edited copy lives only in the SQL editor.
-- The guard below refuses to run while placeholders are still present.
-- =====================================================================

do $$
begin
  if 'REPLACE_WITH_PROJECT_URL' like 'REPLACE_WITH_%'
     or 'REPLACE_WITH_LEGACY_SERVICE_ROLE_KEY' like 'REPLACE_WITH_%' then
    raise exception 'Replace both placeholders in the SQL editor before running server-cache setup.';
  end if;
end $$;

-- 1. Extensions (Supabase Cron = pg_cron + pg_net).
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net;

-- 2. Vault secrets (idempotent: existing secrets are left untouched).
do $$
begin
  if not exists (select 1 from vault.decrypted_secrets where name = 'cj_project_url') then
    perform vault.create_secret('REPLACE_WITH_PROJECT_URL', 'cj_project_url');
  end if;
  if not exists (select 1 from vault.decrypted_secrets where name = 'cj_service_role_key') then
    perform vault.create_secret('REPLACE_WITH_LEGACY_SERVICE_ROLE_KEY', 'cj_service_role_key');
  end if;
end $$;

-- 3. (Re)schedule the 5-minute refresh. Re-running replaces the job.
do $$
begin
  if exists (select 1 from cron.job where jobname = 'crypto-journal-scout-refresh') then
    perform cron.unschedule('crypto-journal-scout-refresh');
  end if;
end $$;

select cron.schedule(
  'crypto-journal-scout-refresh',
  '*/5 * * * *',
  $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'cj_project_url')
           || '/functions/v1/market-data',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'cj_service_role_key'),
      'apikey', (select decrypted_secret from vault.decrypted_secrets where name = 'cj_service_role_key')
    ),
    body := jsonb_build_object('operation', 'cronRefreshV1', 'args', '[]'::jsonb),
    timeout_milliseconds := 120000
  );
  $$
);

-- 4. Verify: the job exists and is active.
select jobid, jobname, schedule, active
from cron.job
where jobname = 'crypto-journal-scout-refresh';

-- Later checks (run manually):
--   select * from cron.job_run_details order by start_time desc limit 10;
--   select ticker, quote_at, evidence_at, status, error
--     from public.market_snapshots order by quote_at desc nulls last limit 50;
--   select last_run_at, last_status, last_summary, cooldown_until
--     from public.market_refresh_state where id = 1;
--
-- Disable / rollback (stops background refresh; app falls back to phone queue):
--   select cron.unschedule('crypto-journal-scout-refresh');
