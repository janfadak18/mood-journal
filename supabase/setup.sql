-- DATABASE SETUP. Paste this whole file into Supabase's SQL Editor and press Run.
-- It is safe to run more than once. It only ever deletes entries that are not encrypted,
-- which can only be left over from testing.

-- One table holds everything: check-ins, meditation sessions and custom lists.
create table if not exists public.items (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind text not null,
  id text not null check (length(id) between 1 and 100),
  payload text check (length(payload) <= 200000),
  deleted boolean not null default false,
  version bigint not null default 0,
  primary key (user_id, kind, id),
  check (deleted = (payload is null))
);
create index if not exists items_by_version on public.items (user_id, version);

-- "keycheck" is a locked "hello" that lets the app tell whether a recovery key is right.
alter table public.items drop constraint if exists items_kind_check;
alter table public.items add constraint items_kind_check
  check (kind in ('entry', 'session', 'lists') or (kind = 'keycheck' and id = 'main'));

-- Refuse anything that isn't encrypted. Locked items always start with "v1."
delete from public.items where payload is null or payload not like 'v1.%';
alter table public.items drop constraint if exists items_encrypted;
alter table public.items add constraint items_encrypted check (payload is not null and payload like 'v1.%');

-- ROW LEVEL SECURITY: you can only see or change rows that belong to you.
alter table public.items enable row level security;
drop policy if exists "Own items only" on public.items;
create policy "Own items only" on public.items for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- People who aren't signed in ("anon") get no access at all.
revoke all on public.items from anon, authenticated;
grant select, insert, update, delete on public.items to authenticated;

-- Number every change 1, 2, 3... per person, so a device can ask "what's new since 57?"
create or replace function public.number_item() returns trigger
language plpgsql set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(new.user_id::text, 0)); -- one save at a time per person
  select coalesce(max(i.version), 0) + 1 into new.version from public.items i where i.user_id = new.user_id;
  return new;
end $$;
drop trigger if exists number_item on public.items;
create trigger number_item before insert or update on public.items
  for each row execute function public.number_item();

-- Save changes, but only where the device had seen the latest version ("base").
-- Anything out of date is skipped, so one device can't silently overwrite another.
create or replace function public.save_items(changes jsonb) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  change jsonb;
  new_version bigint;
  saved jsonb := '[]'::jsonb;
begin
  if (select auth.uid()) is null then raise exception 'Not signed in'; end if;
  if jsonb_array_length(changes) > 200 then raise exception 'Too many changes at once'; end if;
  perform pg_advisory_xact_lock(hashtextextended((select auth.uid())::text, 0));
  for change in select value from jsonb_array_elements(changes) loop
    new_version := null;
    if (change ->> 'base')::bigint = 0 then
      insert into public.items as i (user_id, kind, id, payload, deleted)
      values ((select auth.uid()), change ->> 'kind', change ->> 'id', change ->> 'payload', (change ->> 'payload') is null)
      on conflict do nothing
      returning i.version into new_version;
    else
      update public.items as i
      set payload = change ->> 'payload', deleted = (change ->> 'payload') is null
      where i.user_id = (select auth.uid()) and i.kind = change ->> 'kind' and i.id = change ->> 'id'
        and i.version = (change ->> 'base')::bigint
      returning i.version into new_version;
    end if;
    if new_version is not null then
      saved := saved || jsonb_build_object('kind', change ->> 'kind', 'id', change ->> 'id', 'version', new_version);
    end if;
  end loop;
  return saved;
end $$;
revoke execute on function public.save_items(jsonb) from public, anon;
grant execute on function public.save_items(jsonb) to authenticated;
revoke execute on function public.number_item() from public, anon, authenticated;

-- Lets people delete their own account, and only their own. Their items go with it,
-- because of "on delete cascade" at the top.
create or replace function public.delete_my_account() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null then raise exception 'Not signed in'; end if;
  delete from auth.users where id = (select auth.uid());
end $$;
revoke execute on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
