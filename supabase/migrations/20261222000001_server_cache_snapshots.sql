-- Crypto Journal · v7 server-cache Scout snapshots
-- Additive only. This migration deliberately does NOT enable pg_cron/pg_net,
-- create Vault secrets, or schedule anything: scheduling is a separate,
-- explicit setup step (supabase/server-cache-setup.sql) run by John in the
-- Supabase SQL editor after the Edge Function deploy works. That keeps
-- `supabase db push` safe even before Cron/Vault exist, and no secret value
-- ever appears in git or migration SQL.
--
-- market_snapshots is written ONLY by the market-data Edge Function using the
-- service role (which bypasses RLS). Signed-in clients may read their own
-- rows; there are intentionally no client insert/update/delete policies.
-- Snapshots live in their own table, never in user_settings.legacy_state,
-- because the client overwrites that whole blob on every save.

begin;

create table if not exists public.market_snapshots (
  user_id uuid not null references auth.users(id) on delete cascade,
  ticker text not null check (ticker ~ '^[A-Z0-9]{2,12}$'),
  coin_id text check (coin_id is null or coin_id ~ '^[a-z0-9-]{2,60}$'),
  quote jsonb,
  quote_at timestamptz,
  evidence jsonb,
  evidence_at timestamptz,
  hourly_bar_at timestamptz,
  status text not null default 'pending',
  error text,
  next_retry_at timestamptz,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  primary key (user_id, ticker)
);

create index if not exists market_snapshots_user_quote_idx
  on public.market_snapshots (user_id, quote_at desc);
create index if not exists market_snapshots_user_evidence_idx
  on public.market_snapshots (user_id, evidence_at asc nulls first);
create index if not exists market_snapshots_next_retry_idx
  on public.market_snapshots (next_retry_at)
  where next_retry_at is not null;

drop trigger if exists market_snapshots_set_updated_at on public.market_snapshots;
create trigger market_snapshots_set_updated_at
before update on public.market_snapshots
for each row execute function public.set_crypto_journal_updated_at();

alter table public.market_snapshots enable row level security;

drop policy if exists market_snapshots_select_own on public.market_snapshots;
create policy market_snapshots_select_own
on public.market_snapshots for select
using (auth.uid() = user_id);

-- No client writes: only the service role (RLS-bypassing) upserts snapshots.
revoke all on public.market_snapshots from anon, authenticated;
grant select on public.market_snapshots to authenticated;

comment on table public.market_snapshots is
  'v7 server-cache Scout snapshots. Written only by the market-data Edge Function cronRefreshV1 operation via the service role; clients read their own rows. quote_at and evidence_at are separate on purpose: a fresh price never implies fresh evidence.';
comment on column public.market_snapshots.quote is
  'Batch quote fields (price/range/changes/source/vs). Quote-only upserts never touch evidence columns.';
comment on column public.market_snapshots.evidence is
  'Hourly pack + daily closes evidence object. Evidence upserts never touch quote columns.';

-- Singleton lease/cooldown state for the cron refresh. Service-role only:
-- RLS is enabled with no policies and no grants to anon/authenticated.
create table if not exists public.market_refresh_state (
  id integer primary key check (id = 1),
  lease_until timestamptz,
  lease_token text,
  cooldown_until timestamptz,
  last_run_at timestamptz,
  last_status text,
  last_summary jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

insert into public.market_refresh_state (id)
values (1)
on conflict (id) do nothing;

drop trigger if exists market_refresh_state_set_updated_at on public.market_refresh_state;
create trigger market_refresh_state_set_updated_at
before update on public.market_refresh_state
for each row execute function public.set_crypto_journal_updated_at();

alter table public.market_refresh_state enable row level security;
revoke all on public.market_refresh_state from anon, authenticated;

comment on table public.market_refresh_state is
  'v7 cron refresh lease + provider cooldown. Service-role only; no client access.';

commit;
