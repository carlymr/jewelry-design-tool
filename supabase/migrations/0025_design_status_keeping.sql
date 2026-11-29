-- The Keeping status (GRA-67): a finished piece that isn't for sale, kept for
-- personal use or given as a gift. Widens the check from migration 0023;
-- existing rows keep their statuses.
--
-- Widening only, so it can be applied before or after the code deploys.

alter table public.designs drop constraint if exists designs_status_check;
alter table public.designs
  add constraint designs_status_check
  check (status in ('design', 'construction', 'finished', 'listed', 'keeping', 'sold', 'archived'));
