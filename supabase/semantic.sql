-- Module F: Semantic Search Memory (pgvector)
-- Run this in Supabase -> SQL Editor after supabase/notes.sql

create extension if not exists vector;

alter table notes add column if not exists embedding vector(768);
create index if not exists notes_embedding_hnsw on notes using hnsw (embedding vector_cosine_ops);

alter table memories add column if not exists embedding vector(768);
create index if not exists memories_embedding_hnsw on memories using hnsw (embedding vector_cosine_ops);

create or replace function match_notes(query_embedding vector(768), match_count int default 8)
returns table (
  id uuid,
  title text,
  summary text,
  kind text,
  tags text[],
  created_at timestamptz,
  similarity float
)
language sql stable as $$
  select id, title, summary, kind, tags, created_at,
         1 - (embedding <=> query_embedding) as similarity
  from notes
  where deleted_at is null and embedding is not null
  order by embedding <=> query_embedding
  limit match_count;
$$;

create or replace function match_memories(query_embedding vector(768), match_count int default 10)
returns table (
  id uuid,
  key text,
  value text,
  created_at timestamptz,
  similarity float
)
language sql stable as $$
  select id, key, value, created_at,
         1 - (embedding <=> query_embedding) as similarity
  from memories
  where embedding is not null
  order by embedding <=> query_embedding
  limit match_count;
$$;

grant execute on function public.match_notes(vector(768), int) to service_role;
grant execute on function public.match_memories(vector(768), int) to service_role;
