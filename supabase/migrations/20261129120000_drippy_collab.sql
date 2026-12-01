-- Drippy Beats live co-producing: rooms with members, one private Realtime channel per room
-- (`collab:<room id>`), and a private `collab` storage bucket for the room snapshot and samples.
-- Only signed-in members of a room can read or write any of it. Safe to run more than once.

-- ── rooms and members ─────────────────────────────────────────────────────────────────────────────────
create table if not exists public.collab_rooms (
    id          uuid primary key default gen_random_uuid(),
    owner       uuid not null default auth.uid() references auth.users (id) on delete cascade,
    name        text not null check (char_length(btrim(name)) between 1 and 80),
    -- the invite link carries this code; 122 random bits, only members can read it
    invite_code text not null default replace(gen_random_uuid()::text, '-', ''),
    created_at  timestamptz not null default now(),
    updated_at  timestamptz not null default now()
);
comment on table public.collab_rooms is 'A live co-producing room: one shared project edited by its members.';

create table if not exists public.collab_members (
    room_id   uuid not null references public.collab_rooms (id) on delete cascade,
    user_id   uuid not null references auth.users (id) on delete cascade,
    role      text not null default 'editor' check (role in ('owner', 'editor')),
    joined_at timestamptz not null default now(),
    primary key (room_id, user_id)
);
create index if not exists collab_members_user on public.collab_members (user_id);

alter table public.collab_rooms enable row level security;
alter table public.collab_members enable row level security;

-- membership check used by every policy below (security definer: reads members without recursing into RLS)
create or replace function public.is_collab_member(room uuid) returns boolean
    language sql stable security definer set search_path = '' as
$$
    select exists (select 1 from public.collab_members m where m.room_id = room and m.user_id = (select auth.uid()))
$$;

-- the same for a Realtime topic (`collab:<uuid>`) or a storage folder name; malformed names are never members
create or replace function public.is_collab_member_text(room text) returns boolean
    language plpgsql stable security definer set search_path = '' as
$$
begin
    if room is null or room !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
        return false;
    end if;
    return public.is_collab_member(room::uuid);
end;
$$;

create or replace function public.is_collab_owner(room uuid) returns boolean
    language sql stable security definer set search_path = '' as
$$
    select exists (select 1 from public.collab_rooms r where r.id = room and r.owner = (select auth.uid()))
$$;

-- whoever creates a room is its first member
create or replace function public.collab_add_owner() returns trigger
    language plpgsql security definer set search_path = '' as
$$
begin
    insert into public.collab_members (room_id, user_id, role) values (new.id, new.owner, 'owner')
    on conflict (room_id, user_id) do nothing;
    return new;
end;
$$;
drop trigger if exists collab_rooms_owner on public.collab_rooms;
create trigger collab_rooms_owner after insert on public.collab_rooms
    for each row execute function public.collab_add_owner();

drop trigger if exists collab_rooms_touch on public.collab_rooms;
create trigger collab_rooms_touch before update on public.collab_rooms
    for each row execute function public.touch_updated_at();

drop policy if exists "members read their rooms" on public.collab_rooms;
create policy "members read their rooms"
    on public.collab_rooms for select to authenticated using (public.is_collab_member(id));
drop policy if exists "signed-in users create rooms" on public.collab_rooms;
create policy "signed-in users create rooms"
    on public.collab_rooms for insert to authenticated with check ((select auth.uid()) = owner);
drop policy if exists "owners rename rooms" on public.collab_rooms;
create policy "owners rename rooms"
    on public.collab_rooms for update to authenticated
    using ((select auth.uid()) = owner) with check ((select auth.uid()) = owner);
drop policy if exists "owners delete rooms" on public.collab_rooms;
create policy "owners delete rooms"
    on public.collab_rooms for delete to authenticated using ((select auth.uid()) = owner);

drop policy if exists "members see each other" on public.collab_members;
create policy "members see each other"
    on public.collab_members for select to authenticated using (public.is_collab_member(room_id));
-- members can leave; owners can remove anyone. Joining only goes through join_collab_room (invite code).
drop policy if exists "members leave, owners remove" on public.collab_members;
create policy "members leave, owners remove"
    on public.collab_members for delete to authenticated
    using (user_id = (select auth.uid()) or public.is_collab_owner(room_id));

-- create a room (and become its owner/member) in one call
create or replace function public.create_collab_room(room_name text)
    returns table (id uuid, name text, owner uuid, invite_code text, created_at timestamptz)
    language plpgsql security definer set search_path = '' as
$$
declare
    uid uuid := (select auth.uid());
begin
    if uid is null then
        raise exception 'sign in first' using errcode = '28000';
    end if;
    return query
        insert into public.collab_rooms as r (name, owner)
        values (coalesce(nullif(btrim(left(room_name, 80)), ''), 'Beat session'), uid)
        returning r.id, r.name, r.owner, r.invite_code, r.created_at;
end;
$$;
revoke all on function public.create_collab_room(text) from public, anon;
grant execute on function public.create_collab_room(text) to authenticated;

-- join with the invite code from the link
create or replace function public.join_collab_room(room uuid, code text) returns uuid
    language plpgsql security definer set search_path = '' as
$$
declare
    uid uuid := (select auth.uid());
begin
    if uid is null then
        raise exception 'sign in first' using errcode = '28000';
    end if;
    if not exists (select 1 from public.collab_rooms r where r.id = room and r.invite_code = code) then
        raise exception 'invalid or expired invite' using errcode = '28000';
    end if;
    insert into public.collab_members (room_id, user_id) values (room, uid)
    on conflict (room_id, user_id) do nothing;
    return room;
end;
$$;
revoke all on function public.join_collab_room(uuid, text) from public, anon;
grant execute on function public.join_collab_room(uuid, text) to authenticated;

-- ── realtime: one private channel per room ────────────────────────────────────────────────────────────
drop policy if exists "collab members receive room messages" on realtime.messages;
create policy "collab members receive room messages"
    on realtime.messages for select to authenticated
    using ((select realtime.topic()) like 'collab:%'
        and public.is_collab_member_text(substring((select realtime.topic()) from 8)));
drop policy if exists "collab members send room messages" on realtime.messages;
create policy "collab members send room messages"
    on realtime.messages for insert to authenticated
    with check ((select realtime.topic()) like 'collab:%'
        and public.is_collab_member_text(substring((select realtime.topic()) from 8)));

-- ── storage: room snapshot and samples at collab/<room id>/... ───────────────────────────────────────
insert into storage.buckets (id, name, public, file_size_limit)
values ('collab', 'collab', false, 52428800)
on conflict (id) do nothing;

drop policy if exists "collab members read room files" on storage.objects;
create policy "collab members read room files"
    on storage.objects for select to authenticated
    using (bucket_id = 'collab' and public.is_collab_member_text((storage.foldername(name))[1]));
drop policy if exists "collab members add room files" on storage.objects;
create policy "collab members add room files"
    on storage.objects for insert to authenticated
    with check (bucket_id = 'collab' and public.is_collab_member_text((storage.foldername(name))[1]));
drop policy if exists "collab members update room files" on storage.objects;
create policy "collab members update room files"
    on storage.objects for update to authenticated
    using (bucket_id = 'collab' and public.is_collab_member_text((storage.foldername(name))[1]))
    with check (bucket_id = 'collab' and public.is_collab_member_text((storage.foldername(name))[1]));
drop policy if exists "collab owners delete room files" on storage.objects;
create policy "collab owners delete room files"
    on storage.objects for delete to authenticated
    using (bucket_id = 'collab' and (storage.foldername(name))[1] ~ '^[0-9a-f-]{36}$'
        and public.is_collab_owner(((storage.foldername(name))[1])::uuid));
