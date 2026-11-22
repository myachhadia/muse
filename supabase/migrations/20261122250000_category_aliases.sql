-- Optional backfill. Do not run this unless you want stored category text rewritten.
-- The rack already treats denim, jean, and jeans as Jeans when it filters, so the
-- storefront is correct without this update.

update public.items
set category = 'Jeans'
where category is not null
  and lower(regexp_replace(btrim(category), '\s+', ' ', 'g')) in ('denim', 'jean', 'jeans');
