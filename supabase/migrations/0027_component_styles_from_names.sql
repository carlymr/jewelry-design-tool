-- Fill the new component fields from the names of existing rows: a
-- connector's outline, a chain's link style, and the hook and spring-ring
-- clasps that were stored as lobster clasps. Only an unset field is filled,
-- and only from a word in the name; anything else is left for the owner.
-- Visuals are jsonb, so this needs no schema change, but apply it after the
-- code that draws these fields deploys (older code draws them unchanged).

-- S-shaped connectors were stored as figure-eight links.
update public.materials
set visual = jsonb_set(jsonb_set(visual, '{shape}', '"connector"'), '{outline}', '"s-shape"')
where visual->>'shape' in ('connector', 'figure-eight') and name ~* 's-shape';

update public.materials
set visual = jsonb_set(visual, '{outline}', to_jsonb(o.outline))
from (
  select id, case
      when name ~* '\mflower' then 'flower'
      when name ~* '\mleaf' then 'leaf'
      when name ~* 'butterfly' then 'butterfly'
      when name ~* 'octagon' then 'octagon'
      when name ~* 'hexagon' then 'hexagon'
      when name ~* '\mheart' then 'heart'
      when name ~* '\mstar\M' then 'star'
      when name ~* '\m(oval|round)\M' then 'oval'
    end as outline
  from public.materials
  where visual->>'shape' = 'connector' and coalesce(visual->>'outline', '') = ''
) o
where materials.id = o.id and o.outline is not null;

update public.materials
set visual = jsonb_set(visual, '{chain_style}', to_jsonb(c.style))
from (
  select id, case
      when name ~* 'snake' then 'snake'
      when name ~* 'curb' then 'curb'
      when name ~* 'cable' then 'cable'
      when name ~* 'rope' then 'rope'
      when name ~* 'figure ?8|figure.eight' then 'figure-eight'
      when name ~* 'rolo' then 'rolo'
      when name ~* 'figaro' then 'figaro'
      when name ~* '\mbox\M' then 'box'
      when name ~* '\mball\M' then 'ball'
    end as style
  from public.materials
  where visual->>'shape' = 'chain' and coalesce(visual->>'chain_style', '') = ''
) c
where materials.id = c.id and c.style is not null;

update public.materials
set visual = jsonb_set(visual, '{shape}', '"hook-clasp"')
where visual->>'shape' in ('lobster-clasp', 'toggle-clasp') and name ~* 'hook';

update public.materials
set visual = jsonb_set(visual, '{shape}', '"spring-ring-clasp"')
where visual->>'shape' in ('lobster-clasp', 'toggle-clasp') and name ~* 'spring ring';
