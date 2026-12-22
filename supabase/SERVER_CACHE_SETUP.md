# Crypto Journal v7 · Server-cache background Scout refresh — setup

What it does: every 5 minutes Supabase Cron calls the `market-data` Edge
Function (`cronRefreshV1`, service-role only). It batch-prices every saved
coin in one CoinGecko call per 50 coins, refreshes evidence for ~4
oldest/priority coins per run (open trades → watching plans → favourites),
and stores results in `public.market_snapshots`. The app merges snapshots on
open/return, so Scout is already fresh. Price time and evidence time are
labelled separately; a fresh price never makes a verdict ready on its own.

Nothing here activates until every step below is done. Until then the app
falls back to the existing phone-side queue exactly as before.

## Order of operations

1. **Fix the Edge Function deploy token first.**
   GitHub → repo → Settings → Secrets and variables → Actions →
   `SUPABASE_ACCESS_TOKEN`: generate a new token in Supabase
   (Account → Access Tokens) and paste it there only — never in chat.
   Then Actions → "Deploy development market-data function" → Run workflow,
   and confirm it goes green. (This also activates v6 batch prices.)
2. **Merge v7** (only with John's approval). Merging triggers three deploys:
   Cloudflare frontend, the `market-data` function workflow, and the
   migrations workflow (`supabase db push`, needs the `SUPABASE_DB_URL`
   secret — its validity is unproven until it runs). All three must succeed.
   The migration only creates tables; it does not schedule anything.
3. **Enable Cron** in the Supabase Dashboard: Integrations → Cron → enable
   `pg_cron` (the setup SQL also creates `pg_cron`/`pg_net` if missing).
4. **Run the setup SQL**: Dashboard → SQL editor → paste
   `supabase/server-cache-setup.sql`, replace the two placeholders in the
   editor only:
   - `REPLACE_WITH_PROJECT_URL` → `https://<project-ref>.supabase.co`
   - `REPLACE_WITH_LEGACY_SERVICE_ROLE_KEY` → the **legacy service_role JWT**
     from Dashboard → Settings → API Keys (legacy keys; starts with `eyJ`).
     Not an `sb_secret_` key, not the publishable/anon key.
   Run it. It stores both values in Vault as `cj_project_url` /
   `cj_service_role_key` and schedules job `crypto-journal-scout-refresh`
   every 5 minutes. Re-running is safe (existing Vault secrets are kept,
   the job is replaced).
5. **Verify** after ~6 minutes:
   - SQL: `select ticker, quote_at, evidence_at, status from public.market_snapshots order by quote_at desc nulls last;`
     — `quote_at` should be within the last 5 minutes for saved coins.
   - SQL: `select last_run_at, last_status, last_summary from public.market_refresh_state where id = 1;`
   - In the app: Scout shows "Background refresh · Xm ago" and verdicts are
     ready on open without running the queue.
   - `cron.job_run_details` only proves the SQL fired; the snapshot rows and
     `last_summary` prove the function actually refreshed.

## Notes and limits

- CoinGecko load: ~12 batch calls/hour for prices; evidence is mostly Yahoo
  hourly, daily closes refetched only when >20h old. A provider 429 sets a
  persisted 15-minute cooldown instead of hammering.
- Each run is leased (overlap-safe) and time-boxed well under Edge Function
  limits. Caps: 20 users, 120 coins/user, 4 evidence coins/run — so a
  43-coin library cycles evidence in roughly 55 minutes; hourly candles only
  change hourly, and the context gate allows a bar up to 3h old.
- If the Supabase project is on the free plan and pauses for inactivity,
  Cron stops too; Scout will show "Background refresh stale" rather than
  failing silently, and the phone queue still works.
- Optional: a free CoinGecko demo key (`COINGECKO_DEMO_KEY` GitHub secret)
  raises provider limits; the existing workflow stores it as a function
  secret on deploy.

## Disable / rollback

```sql
select cron.unschedule('crypto-journal-scout-refresh');
```

That stops background refresh immediately; the app falls back to the
phone-side queue. Snapshot rows can be left in place (they simply go stale
and are labelled as such) or deleted:
`delete from public.market_snapshots;`
