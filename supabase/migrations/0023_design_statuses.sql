-- Design statuses for the design list (GRA-55): adds `construction` (being
-- strung) and `archived` (hidden from the list by default) to the check from
-- migration 0013. Existing rows keep their statuses.
--
-- Widening only, so it can be applied before or after the code deploys.

alter table public.designs drop constraint if exists designs_status_check;
alter table public.designs
  add constraint designs_status_check
  check (status in ('design', 'construction', 'finished', 'listed', 'sold', 'archived'));
