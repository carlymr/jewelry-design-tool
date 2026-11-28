-- Import queue (GRA-54): photos of a finished piece taken on a phone and kept
-- until they're reviewed on a laptop. Nothing is identified at queue time.
--
-- The photos live in the owner-scoped design-photos bucket under
-- {user_id}/queue/{queue_id}/{uuid}.{ext}. The bucket policies (0013) check
-- only the first path segment, so no storage change is needed. A queue item
-- is removed once its design is saved (kept if the design's photos failed),
-- or when it's discarded.
--
-- Additive: the queue is new, so nothing else reads it and it can be applied
-- before or after the code deploys.

create table if not exists public.import_queue (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  description text check (char_length(description) <= 300),
  -- Up to four photos, the most identify accepts in one call.
  photo_paths text[] not null default '{}'
    check (cardinality(photo_paths) between 1 and 4),
  created_at timestamptz not null default now()
);

alter table public.import_queue enable row level security;

drop policy if exists "Own import queue select" on public.import_queue;
create policy "Own import queue select"
  on public.import_queue for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "Own import queue insert" on public.import_queue;
create policy "Own import queue insert"
  on public.import_queue for insert to authenticated
  with check (user_id = auth.uid());

drop policy if exists "Own import queue delete" on public.import_queue;
create policy "Own import queue delete"
  on public.import_queue for delete to authenticated
  using (user_id = auth.uid());
