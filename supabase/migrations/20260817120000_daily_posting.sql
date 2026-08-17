-- Daily posting workflow: post from Telegram, fan out to every configured network.
--
-- Additive only. The existing `ideas` and `likes` tables keep their shape and data;
-- this adds the columns and side tables the syndication + reminder loop needs.

-- Where a post came in from: 'web' (the composer) or 'telegram' (the bot).
alter table public.ideas
  add column if not exists source text not null default 'web';

-- Telegram retries a webhook until it gets a 200. Recording the origin message id
-- lets us treat a redelivery as a no-op instead of publishing the same thing twice.
alter table public.ideas
  add column if not exists telegram_message_id bigint;

create unique index if not exists ideas_telegram_message_id_key
  on public.ideas (telegram_message_id)
  where telegram_message_id is not null;

create index if not exists ideas_created_at_idx
  on public.ideas (created_at desc);

-- One row per (post, network). The unique constraint is the double-post guard:
-- a retry of the fan-out can only ever move an existing row from pending to sent.
create table if not exists public.syndications (
  id           bigint generated always as identity primary key,
  idea_id      bigint not null references public.ideas (id) on delete cascade,
  target       text   not null,
  -- 'sending' is a lock, not a phase: a worker moves a row into it with a
  -- conditional update, and only the worker that wins that update publishes.
  status       text   not null default 'pending'
                 check (status in ('pending', 'sending', 'sent', 'failed', 'skipped')),
  external_id  text,
  external_url text,
  error        text,
  attempts     int    not null default 0,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (idea_id, target)
);

create index if not exists syndications_retry_idx
  on public.syndications (status, updated_at)
  where status in ('pending', 'sending', 'failed');

-- Long-lived OAuth tokens that the provider makes us rotate (Threads, today).
-- These cannot live in env vars because the refresh job has to write the new value back.
create table if not exists public.integration_tokens (
  provider     text primary key,
  access_token text not null,
  expires_at   timestamptz,
  updated_at   timestamptz not null default now()
);

-- Lets the reminder say "day 12" instead of the same flat nudge every morning,
-- and stops a retried cron tick from pinging twice in one day.
create table if not exists public.reminder_log (
  id      bigint generated always as identity primary key,
  chat_id bigint not null,
  kind    text   not null default 'daily',
  sent_on date   not null default (now() at time zone 'utc')::date,
  unique (chat_id, kind, sent_on)
);

-- RLS on, no policies: unreachable with the anon key, service_role bypasses it.
-- Only the Edge Functions ever touch these three.
alter table public.syndications      enable row level security;
alter table public.integration_tokens enable row level security;
alter table public.reminder_log      enable row level security;

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists syndications_touch_updated_at on public.syndications;
create trigger syndications_touch_updated_at
  before update on public.syndications
  for each row execute function public.touch_updated_at();

drop trigger if exists integration_tokens_touch_updated_at on public.integration_tokens;
create trigger integration_tokens_touch_updated_at
  before update on public.integration_tokens
  for each row execute function public.touch_updated_at();

-- Consecutive days ending today (UTC) that have at least one post.
-- Used by the reminder to show the streak you would be breaking.
-- Length of the current run of consecutive posting days.
--
-- Consecutive dates share the same (date - row_number) value, so grouping on that
-- yields one group per unbroken run. Take the most recent run, and count it only if
-- it reaches today or yesterday — yesterday still counts, or the streak would read
-- zero every morning until you'd posted.
-- The timezone argument matters: a post written at 00:30 local belongs to that
-- local day, and counting it in UTC would credit it to the previous one. Callers
-- pass the same zone the reminder uses so both agree on what "today" means.
create or replace function public.posting_streak(tz text default 'UTC')
returns int
language sql
stable
as $$
  with days as (
    select distinct (created_at at time zone tz)::date as d
    from public.ideas
    where created_at <= now()
  ),
  runs as (
    select d, d - (row_number() over (order by d))::int as run_id
    from days
  ),
  latest as (
    select count(*)::int as length, max(d) as last_day
    from runs
    group by run_id
    order by max(d) desc
    limit 1
  ),
  today as (
    select (now() at time zone tz)::date as d
  )
  select coalesce(
    (select length from latest where last_day >= (select d from today) - 1),
    0
  );
$$;
