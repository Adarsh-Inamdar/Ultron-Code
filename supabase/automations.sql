-- Module G: Automations ("When X, do Y, send Z")
-- Run this in Supabase -> SQL Editor after supabase/schema.sql

create table if not exists automations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  enabled boolean not null default true,
  trigger jsonb not null,
  steps jsonb not null default '[]'::jsonb,
  output jsonb not null default '{}'::jsonb,
  consecutive_failures int not null default 0,
  last_run_at timestamptz,
  next_run_at timestamptz,
  created_at timestamptz default now()
);

alter table automations enable row level security;

create table if not exists automation_runs (
  id uuid primary key default gen_random_uuid(),
  automation_id uuid references automations(id) on delete cascade,
  started_at timestamptz default now(),
  finished_at timestamptz,
  ok boolean not null default true,
  summary text,
  error text
);

alter table automation_runs enable row level security;

grant all privileges on table public.automations, public.automation_runs to service_role;
