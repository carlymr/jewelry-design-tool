-- Split "Findings" into the kinds of hardware it was holding: bezel
-- settings, bails, connectors, chain, and ready-made pendants & charms.
-- Findings keeps the small hardware (jump rings, clasps, crimps, spacers,
-- wire guards), every lot (its contents aren't sorted yet) and the generic
-- catalog rows. Rows move by their stored shape, with charm/pendant and
-- link names as the tiebreak. Data only (category is free text), but apply
-- it after the code that knows the new categories deploys: older code's
-- category dropdown can't show them.
update public.materials set category = case
    when visual->>'shape' = 'bezel' then 'Bezel settings'
    when visual->>'shape' = 'bail' then 'Bails'
    when visual->>'shape' = 'chain' then 'Chain'
    when visual->>'shape' in ('connector', 'figure-eight') and name !~* 'guard' then 'Connectors'
    when name ~* '\mlinks?\M' then 'Connectors'
    when name ~* '\m(charms?|pendants?)\M' then 'Pendants & charms'
    else category
  end
where category = 'Findings'
  and generic_key is null
  and not is_lot;
