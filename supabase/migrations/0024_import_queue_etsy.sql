-- Queue Etsy listings for later review (GRA-58): a queued set can come from an
-- Etsy listing as well as from phone photos. `etsy` holds what the design will
-- carry once it's reviewed: the listing URL, the name (the listing title), and
-- the listing as it stands on Etsy (null when it has no single price). Null
-- for phone sets.
--
-- A set can also hold six photos now, the most a design keeps, so a queued
-- listing loses none that a direct import would keep.
--
-- Additive and widening only, so it can be applied before or after the deploy.

alter table public.import_queue
  add column if not exists etsy jsonb;

alter table public.import_queue
  drop constraint if exists import_queue_photo_paths_check;
alter table public.import_queue
  add constraint import_queue_photo_paths_check
  check (cardinality(photo_paths) between 1 and 6);
