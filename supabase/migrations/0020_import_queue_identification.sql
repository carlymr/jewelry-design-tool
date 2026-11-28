-- Identify ahead of time (GRA-54): a queued set is identified while the queue
-- page is open, and the result is kept on its row so opening it for review
-- doesn't wait on the model.
--
-- `identification` is the identify-piece result (lib/identify.ts) and
-- `identified_at` says when it was saved. Both are null until the set has been
-- identified. Results match against the inventory as it was at that time; the
-- review still shows every match for the owner to change.
--
-- Additive: nothing reads these columns before the code that writes them, so it
-- can be applied before or after the code deploys. The owner can update their
-- own rows (only to save these columns, from the app).

alter table public.import_queue
  add column if not exists identification jsonb,
  add column if not exists identified_at timestamptz;

drop policy if exists "Own import queue update" on public.import_queue;
create policy "Own import queue update"
  on public.import_queue for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());
