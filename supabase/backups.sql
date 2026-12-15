-- Module J: Private Backups Bucket
-- Run this in Supabase -> SQL Editor

insert into storage.buckets (id, name, public)
values ('backups', 'backups', false)
on conflict (id) do nothing;
