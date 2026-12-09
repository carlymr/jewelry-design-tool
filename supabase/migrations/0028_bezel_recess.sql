-- Bezel settings get their recess as its own fields (recess_length_mm,
-- recess_width_mm, recess_outline), and length_mm/width_mm become the whole
-- piece. Rows saved before this stored the recess as their size; that moves
-- to the recess fields, and the outer size is estimated as the recess plus
-- the wall the board has always drawn (bezelRimMm in lib/bead-visual.ts: 12%
-- of the recess's short side, at least 1 mm, at most 30%). The outer outline
-- stays the recess's. The app reads unconverted rows the same way
-- (normalizeBezel), so this only stores what it already shows; apply it after
-- the code deploys, since older code would read the outer size as the recess.
update public.materials m
set visual = m.visual
  || jsonb_build_object(
    'recess_length_mm', r.l,
    'recess_width_mm', r.w,
    'recess_outline', m.visual->'outline',
    'length_mm', round((r.l + 2 * r.rim)::numeric, 1),
    'width_mm', round((r.w + 2 * r.rim)::numeric, 1)
  )
from (
  select id,
    (visual->>'length_mm')::float8 as l,
    (visual->>'width_mm')::float8 as w,
    least(
      greatest(1, least((visual->>'length_mm')::float8, (visual->>'width_mm')::float8) * 0.12),
      least((visual->>'length_mm')::float8, (visual->>'width_mm')::float8) * 0.3
    ) as rim
  from public.materials
  where visual->>'shape' = 'bezel'
    and coalesce((visual->>'recess_length_mm')::float8, 0) <= 0
) r
where m.id = r.id;
