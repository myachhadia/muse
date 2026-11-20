-- Muse user state, slice 1.
-- Requires Supabase auth.users, auth.uid(), and the anon / authenticated roles.
-- The Worker calls PostgREST with the person's access token, so these policies
-- are the privacy boundary. Do not add a key that bypasses row level security.
--
-- Ingestion of a later affiliate feed must not update taste, brands, styles,
-- saves, dismissals, purchase records, closet rows, or approvals.
-- Price null means unknown. There is no stock, rating, or review column.
-- purchase_records stores an approval note. It does not place an order or
-- capture a payment. Stripe is a later seam and has no table here.

create function public.assign_user_id()
returns trigger
language plpgsql
set search_path = pg_catalog, public, auth
as $$
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  new.user_id := auth.uid();
  return new;
end;
$$;

create function public.lock_user_id()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  if new.user_id is distinct from old.user_id then
    raise exception 'user_id_immutable' using errcode = '42501';
  end if;
  return new;
end;
$$;

create function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create function public.own_item_guard()
returns trigger
language plpgsql
set search_path = pg_catalog, public, auth
as $$
begin
  if not exists (
    select 1
    from public.items
    where id = new.item_id
      and user_id = auth.uid()
  ) then
    raise exception 'item_not_found' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create function public.closet_guard()
returns trigger
language plpgsql
set search_path = pg_catalog, public, auth
as $$
begin
  if new.item_id is not null and not exists (
    select 1
    from public.items
    where id = new.item_id
      and user_id = auth.uid()
  ) then
    raise exception 'item_not_found' using errcode = 'P0001';
  end if;
  if new.purchase_record_id is not null and not exists (
    select 1
    from public.purchase_records
    where id = new.purchase_record_id
      and user_id = auth.uid()
  ) then
    raise exception 'purchase_not_found' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create table public.profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  taste_summary text not null default '',
  updated_at timestamptz not null default now(),
  constraint profiles_summary_len check (char_length(taste_summary) <= 2000)
);

create table public.brands (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null,
  created_at timestamptz not null default now(),
  constraint brands_name_len check (char_length(btrim(name)) between 1 and 80)
);

create unique index brands_user_lower_name_idx
  on public.brands (user_id, lower(name));

create table public.styles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null,
  created_at timestamptz not null default now(),
  constraint styles_name_len check (char_length(btrim(name)) between 1 and 80)
);

create unique index styles_user_lower_name_idx
  on public.styles (user_id, lower(name));

create table public.items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  source text not null default 'user',
  external_id text,
  url text not null,
  title text not null,
  price_amount numeric(12, 2),
  price_currency text,
  image_url text,
  brand_name text,
  created_at timestamptz not null default now(),
  constraint items_source_check check (source in ('user', 'affiliate')),
  constraint items_affiliate_id_check check (source = 'user' or external_id is not null),
  constraint items_title_len check (char_length(btrim(title)) between 1 and 200),
  constraint items_url_http check (url ~ '^https?://' and char_length(url) <= 2000),
  constraint items_image_url_http check (
    image_url is null
    or (image_url ~ '^https?://' and char_length(image_url) <= 2000)
  ),
  constraint items_brand_len check (brand_name is null or char_length(btrim(brand_name)) between 1 and 80),
  constraint items_price_pair check (
    (price_amount is null and price_currency is null)
    or (
      price_amount is not null
      and price_currency is not null
      and price_amount >= 0
      and price_currency ~ '^[A-Z]{3}$'
    )
  )
);

create unique index items_user_url_idx on public.items (user_id, url);

comment on column public.items.price_amount is
  'Null means the price is unknown. Do not invent one.';
comment on column public.items.source is
  'user: added by the signed-in person. affiliate: reserved for a later feed.';

create table public.saves (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  item_id uuid not null references public.items (id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (user_id, item_id)
);

create table public.dismissals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  item_id uuid not null references public.items (id) on delete cascade,
  reason text not null,
  created_at timestamptz not null default now(),
  unique (user_id, item_id),
  constraint dismissals_reason_len check (char_length(btrim(reason)) between 1 and 500)
);

create table public.purchase_records (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  item_id uuid not null references public.items (id) on delete cascade,
  note text not null default '',
  recorded_at timestamptz not null default now(),
  kind text not null default 'approval',
  constraint purchase_records_kind_check check (kind = 'approval'),
  constraint purchase_records_note_len check (char_length(note) <= 1000)
);

comment on table public.purchase_records is
  'Approval or purchase note. Does not place an order or capture payment.';

create index purchase_records_user_recorded_idx
  on public.purchase_records (user_id, recorded_at desc);

create table public.closet_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  item_id uuid references public.items (id) on delete set null,
  purchase_record_id uuid references public.purchase_records (id) on delete set null,
  title text not null,
  url text,
  note text not null default '',
  created_at timestamptz not null default now(),
  constraint closet_items_title_len check (char_length(btrim(title)) between 1 and 200),
  constraint closet_items_url_http check (
    url is null or (url ~ '^https?://' and char_length(url) <= 2000)
  ),
  constraint closet_items_note_len check (char_length(note) <= 1000)
);

create index closet_items_user_created_idx
  on public.closet_items (user_id, created_at desc);

create trigger profiles_assign_user
  before insert on public.profiles
  for each row execute function public.assign_user_id();
create trigger profiles_lock_user
  before update on public.profiles
  for each row execute function public.lock_user_id();
create trigger profiles_touch
  before update on public.profiles
  for each row execute function public.touch_updated_at();

create trigger brands_assign_user
  before insert on public.brands
  for each row execute function public.assign_user_id();
create trigger brands_lock_user
  before update on public.brands
  for each row execute function public.lock_user_id();

create trigger styles_assign_user
  before insert on public.styles
  for each row execute function public.assign_user_id();
create trigger styles_lock_user
  before update on public.styles
  for each row execute function public.lock_user_id();

create trigger items_assign_user
  before insert on public.items
  for each row execute function public.assign_user_id();
create trigger items_lock_user
  before update on public.items
  for each row execute function public.lock_user_id();

create trigger saves_assign_user
  before insert on public.saves
  for each row execute function public.assign_user_id();
create trigger saves_lock_user
  before update on public.saves
  for each row execute function public.lock_user_id();
create trigger saves_own_item
  before insert or update on public.saves
  for each row execute function public.own_item_guard();

create trigger dismissals_assign_user
  before insert on public.dismissals
  for each row execute function public.assign_user_id();
create trigger dismissals_lock_user
  before update on public.dismissals
  for each row execute function public.lock_user_id();
create trigger dismissals_own_item
  before insert or update on public.dismissals
  for each row execute function public.own_item_guard();

create trigger purchase_records_assign_user
  before insert on public.purchase_records
  for each row execute function public.assign_user_id();
create trigger purchase_records_lock_user
  before update on public.purchase_records
  for each row execute function public.lock_user_id();
create trigger purchase_records_own_item
  before insert or update on public.purchase_records
  for each row execute function public.own_item_guard();

create trigger closet_items_assign_user
  before insert on public.closet_items
  for each row execute function public.assign_user_id();
create trigger closet_items_lock_user
  before update on public.closet_items
  for each row execute function public.lock_user_id();
create trigger closet_items_guard
  before insert or update on public.closet_items
  for each row execute function public.closet_guard();

alter table public.profiles enable row level security;
alter table public.profiles force row level security;
alter table public.brands enable row level security;
alter table public.brands force row level security;
alter table public.styles enable row level security;
alter table public.styles force row level security;
alter table public.items enable row level security;
alter table public.items force row level security;
alter table public.saves enable row level security;
alter table public.saves force row level security;
alter table public.dismissals enable row level security;
alter table public.dismissals force row level security;
alter table public.purchase_records enable row level security;
alter table public.purchase_records force row level security;
alter table public.closet_items enable row level security;
alter table public.closet_items force row level security;

create policy profiles_owner on public.profiles
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

create policy brands_owner on public.brands
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

create policy styles_owner on public.styles
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

create policy items_owner on public.items
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

create policy saves_owner on public.saves
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

create policy dismissals_owner on public.dismissals
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

create policy purchase_records_owner on public.purchase_records
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

create policy closet_items_owner on public.closet_items
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

revoke all on schema public from public;
grant usage on schema public to authenticated;

revoke all on all tables in schema public from anon, public;
grant select, insert, update, delete on all tables in schema public to authenticated;

revoke all on all functions in schema public from anon, public;
grant execute on all functions in schema public to authenticated;
