-- Extra retailer image URLs for one item. image_url stays the primary.
-- Muse stores the links and does not download the files.
-- Row level security on items is unchanged.
-- A CHECK constraint cannot contain a subquery, so the https rules live in
-- an immutable function. The function only looks at its argument.

create function public.valid_image_urls(urls text[])
returns boolean
language sql
immutable
set search_path = ''
as $$
  select urls is null
    or (
      pg_catalog.cardinality(urls) <= 8
      and not exists (
        select 1
        from pg_catalog.unnest(urls) as extra_url
        where extra_url !~ '^https://'
          or pg_catalog.char_length(extra_url) > 2000
          or extra_url ~ '://[^/]*@'
      )
    );
$$;

comment on function public.valid_image_urls(text[]) is
  'True when image_urls is null or at most 8 https links, none with embedded credentials.';

alter table public.items
  add column image_urls text[];

comment on column public.items.image_urls is
  'Https retailer image URLs, at most 8, with the primary first when it is https. Muse stores the links and does not download the files.';

alter table public.items
  add constraint items_image_urls_https check (public.valid_image_urls(image_urls));
