-- Apply only after connecting the intended Supabase project. No email or SMS is sent by this migration.
-- Profile email is intentionally read from GET /auth/v1/user, not duplicated here.
create table if not exists public.price_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null unique check (username ~ '^[a-z0-9_]{3,24}$'),
  favorite_stores text[] not null default '{}' check (
    cardinality(favorite_stores) <= 30 and array_position(favorite_stores, null) is null
  ),
  phone text check (phone is null or phone ~ '^\+[1-9][0-9]{7,14}$'),
  phone_verified boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Also constrain direct REST caller field sizes and syntax.
-- The application validates exact current retailer IDs and hides discontinued/unknown IDs on reads.
create or replace function public.pd_check_profile_fields()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if exists (select 1 from unnest(new.favorite_stores) as store where length(store) > 48 or store !~ '^[a-z0-9][a-z0-9-]*$')
     or cardinality(new.favorite_stores) <> (select count(distinct store) from unnest(new.favorite_stores) as store) then
    raise exception 'Invalid favorite stores' using errcode = '23514';
  end if;
  if TG_OP = 'INSERT' then
    new.phone_verified := false;
  elsif new.phone is distinct from old.phone then
    new.phone_verified := false;
  end if;
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function public.pd_check_profile_fields() from public, anon, authenticated;
drop trigger if exists pd_profile_fields on public.price_profiles;
create trigger pd_profile_fields before insert or update on public.price_profiles
for each row execute function public.pd_check_profile_fields();

alter table public.price_profiles enable row level security;
revoke all on public.price_profiles from public, anon, authenticated;
grant select on public.price_profiles to authenticated;
grant insert (id, username, favorite_stores, phone) on public.price_profiles to authenticated;
-- PostgREST merge-upsert also updates the conflict column. RLS prevents moving a row to another id.
grant update (id, username, favorite_stores, phone) on public.price_profiles to authenticated;
grant all on public.price_profiles to service_role;

drop policy if exists pd_profile_read on public.price_profiles;
create policy pd_profile_read on public.price_profiles for select to authenticated
using ((select auth.uid()) = id and coalesce((select auth.jwt())->>'email', '') <> '' and coalesce((select auth.jwt())->>'is_anonymous', 'false') = 'false');
drop policy if exists pd_profile_create on public.price_profiles;
create policy pd_profile_create on public.price_profiles for insert to authenticated
with check ((select auth.uid()) = id and coalesce((select auth.jwt())->>'email', '') <> '' and coalesce((select auth.jwt())->>'is_anonymous', 'false') = 'false');
drop policy if exists pd_profile_update on public.price_profiles;
create policy pd_profile_update on public.price_profiles for update to authenticated
using ((select auth.uid()) = id and coalesce((select auth.jwt())->>'email', '') <> '' and coalesce((select auth.jwt())->>'is_anonymous', 'false') = 'false')
with check ((select auth.uid()) = id and coalesce((select auth.jwt())->>'email', '') <> '' and coalesce((select auth.jwt())->>'is_anonymous', 'false') = 'false');

-- phone_verified, timestamps, and id ownership cannot be changed by profile payloads.
-- A future verified SMS service may update phone_verified via a trusted server role only.
notify pgrst, 'reload schema';
