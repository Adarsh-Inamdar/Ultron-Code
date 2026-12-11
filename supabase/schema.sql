-- ULTRON Level 1 Base Schema
-- Run this in Supabase -> SQL Editor -> New query

create extension if not exists pgcrypto;

-- 1. Long-term memories
create table if not exists memories (
  id uuid primary key default gen_random_uuid(),
  key text not null,
  value text not null,
  created_at timestamptz default now()
);
alter table memories enable row level security;

-- 2. Tasks
create table if not exists tasks (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  due_at timestamptz,
  done boolean default false,
  source text default 'manual',
  created_at timestamptz default now()
);
alter table tasks enable row level security;

-- 3. Approval requests
create table if not exists approvals (
  id uuid primary key default gen_random_uuid(),
  tool text not null,
  title text not null default '',
  summary text not null default '',
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'pending',
  created_at timestamptz default now(),
  decided_at timestamptz
);
alter table approvals enable row level security;

-- 4. Action audit log (secrets redacted)
create table if not exists action_log (
  id uuid primary key default gen_random_uuid(),
  tool text not null,
  input jsonb not null default '{}'::jsonb,
  result jsonb not null default '{}'::jsonb,
  ok boolean not null default true,
  created_at timestamptz default now()
);
alter table action_log enable row level security;

-- 5. Phone receptionist call records
create table if not exists calls (
  id uuid primary key default gen_random_uuid(),
  caller text not null default 'Unknown',
  number text not null default '',
  started_at timestamptz default now(),
  duration_s int not null default 0,
  summary text not null default '',
  intent text not null default 'Other',
  missed boolean not null default false,
  raw jsonb not null default '{}'::jsonb
);
alter table calls enable row level security;

-- 6. Meeting bot sessions
create table if not exists meetings (
  id uuid primary key default gen_random_uuid(),
  event_id text not null,
  bot_id text,
  status text not null default 'joining',
  transcript text,
  summary text,
  action_items jsonb not null default '[]'::jsonb,
  decisions jsonb not null default '[]'::jsonb,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
alter table meetings enable row level security;

-- 7. Stock watchlist (research only)
create table if not exists watchlist (
  id uuid primary key default gen_random_uuid(),
  ticker text not null,
  exchange text not null default 'NSE',
  created_at timestamptz default now(),
  unique (ticker, exchange)
);
alter table watchlist enable row level security;

-- 8. Encrypted Google OAuth tokens (server service_role only)
create table if not exists oauth_tokens (
  email text primary key,
  encrypted_refresh_token text not null,
  scopes text[] default '{}',
  updated_at timestamptz default now()
);
alter table oauth_tokens enable row level security;

-- 9. App settings & security audit metadata
create table if not exists app_settings (
  key text primary key,
  value jsonb not null default '{}'::jsonb,
  updated_at timestamptz default now()
);
alter table app_settings enable row level security;

-- Ensure server service_role always has full access to public tables
grant usage on schema public to service_role;
grant all privileges on all tables in schema public to service_role;
grant all privileges on all sequences in schema public to service_role;
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;
