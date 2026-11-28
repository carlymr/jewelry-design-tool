-- A queued set can hold five photos (up from four), so every picture for a
-- listing can be added at once. Identify still takes four; the app sends it
-- the first four and keeps the rest (lib/import-queue.ts).
--
-- Only widens the check, so it can be applied before or after the code deploys.

alter table public.import_queue
  drop constraint if exists import_queue_photo_paths_check;
alter table public.import_queue
  add constraint import_queue_photo_paths_check
  check (cardinality(photo_paths) between 1 and 5);
