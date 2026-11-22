-- Optional subcategory under items.category. Accessories uses Hats, Bags, Belts, and Other.
-- The column is free text with a length check, same as category. Row level security is unchanged.

alter table public.items
  add column subcategory text;

alter table public.items
  add constraint items_subcategory_len check (
    subcategory is null
    or char_length(btrim(subcategory)) between 1 and 80
  );

comment on column public.items.subcategory is
  'Storefront pill under category. For Accessories: Hats, Bags, Belts, or Other. Null when unknown.';
