-- Charms become the new 'pendant' shape: a ready-made piece that hangs, with
-- an outline for its shape and (unset) a loop at the top. Their outline comes
-- from a shape word in the name, else from the bead shape they were drawn
-- as. They move to Pendants & charms. Stone pendants stay cabochons: they
-- can be set into bezels, which a pendant can't. Bezel settings and bails
-- named "pendant" are untouched. Apply after the code that knows the
-- 'pendant' shape deploys (and after 0026).
update public.materials m
set category = 'Pendants & charms',
    visual = m.visual || jsonb_build_object(
      'shape', 'pendant',
      'outline', c.outline,
      'drill', null,
      'turn', null
    )
from (
  select id, case
      when name ~* 'hexagon|honeycomb' then 'hexagon'
      when name ~* '\mleaf' then 'leaf'
      when name ~* '\mheart' then 'heart'
      when name ~* '\mstar\M' then 'star'
      when name ~* 'triangle' then 'triangle'
      when name ~* 'butterfly|\mbow\M' then 'butterfly'
      when name ~* 'flower|snowflake' then 'flower'
      when name ~* '\m(oval|round|oyster)\M' then 'oval'
      when visual->>'shape' in ('octagon', 'triangle', 'teardrop', 'oval', 'flower') then visual->>'shape'
    end as outline
  from public.materials
  where name ~* '\mcharms?\M'
    and visual is not null
    and visual->>'shape' not in ('bezel', 'bail', 'cabochon', 'pendant')
    and not is_lot
    and generic_key is null
) c
where m.id = c.id;
