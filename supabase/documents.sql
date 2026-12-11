-- Module E: Ask Your Documents
-- Run this in Supabase -> SQL Editor after supabase/notes.sql

create table if not exists documents (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  mime text not null,
  size_bytes bigint not null default 0,
  storage_path text not null,
  pages int,
  gemini_file_uri text,
  gemini_file_expires_at timestamptz,
  text_content text, -- used for URL / TXT / MD quick access
  created_at timestamptz default now()
);

alter table documents enable row level security;

insert into storage.buckets (id, name, public)
values ('documents', 'documents', false)
on conflict (id) do nothing;

grant all privileges on table public.documents to service_role;
