-- Extra retailer image URLs for one item. image_url stays the primary.
-- Muse stores the links and does not download the files.
-- Row level security on items is unchanged.

alter table public.items
  add column image_urls text[];

comment on column public.items.image_urls is
  'Https retailer image URLs, at most 8, with the primary first when it is https. Muse stores the links and does not download the files.';

alter table public.items
  add constraint items_image_urls_https check (
    image_urls is null
    or (
      cardinality(image_urls) <= 8
      and not exists (
        select 1
        from unnest(image_urls) as extra_url
        where extra_url !~ '^https://'
          or char_length(extra_url) > 2000
          or extra_url ~ '://[^/]*@'
      )
    )
  );
