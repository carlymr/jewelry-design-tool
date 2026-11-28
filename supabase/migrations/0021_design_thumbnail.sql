-- A small picture of each design for the list (GRA-56): a few beads of the
-- strand, centred on a cabochon when there is one. The board writes it on
-- every explicit Save.
--
-- `thumbnail_path` is an object in the design-photos bucket, in the design's
-- own folder ({user_id}/{design_id}/...), so the existing policies and the
-- design-folder cleanup in deleteDesign already cover it. Nullable: designs
-- saved before this ships have none until they're next saved from the board.
--
-- Additive, so it can be applied before or after the code deploys.

alter table public.designs
  add column if not exists thumbnail_path text;
