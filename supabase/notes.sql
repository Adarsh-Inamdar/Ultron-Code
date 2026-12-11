-- Module A: Smart Notes
-- Run this in Supabase -> SQL Editor after supabase/schema.sql

create table if not exists notes (
  id uuid primary key default gen_random_uuid(),
  title text,
  body text not null,
  summary text,
  kind text default 'general',
  tags text[] default '{}',
  action_items jsonb default '[]'::jsonb,
  pinned boolean default false,
  source text default 'manual', -- manual | voice | meeting | telegram | document | research | briefing | review | journal
  source_ref text,              -- e.g. meeting id, file name, ticker
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  deleted_at timestamptz        -- not null = in Trash (emptied after 30 days)
);

alter table notes enable row level security;

create index if not exists notes_search on notes using gin (
  to_tsvector('simple', coalesce(title, '') || ' ' || coalesce(body, ''))
);

create or replace function set_notes_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_notes_updated_at on notes;
create trigger trg_notes_updated_at
  before update on notes
  for each row
  execute function set_notes_updated_at();

grant all privileges on table public.notes to service_role;
