-- Module B: Tasks v2 & Web Push Reminders
-- Run this in Supabase -> SQL Editor after supabase/schema.sql

alter table tasks add column if not exists notes text;
alter table tasks add column if not exists priority int not null default 2;
alter table tasks add column if not exists project text;
alter table tasks add column if not exists remind_at timestamptz;
alter table tasks add column if not exists repeat_rule text;
alter table tasks add column if not exists reminded_at timestamptz;
alter table tasks add column if not exists done_at timestamptz;

create index if not exists tasks_remind_idx on tasks (remind_at)
  where reminded_at is null and done = false;

create table if not exists push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  endpoint text unique not null,
  keys jsonb not null,
  created_at timestamptz default now()
);

alter table push_subscriptions enable row level security;

grant all privileges on table public.tasks, public.push_subscriptions to service_role;
