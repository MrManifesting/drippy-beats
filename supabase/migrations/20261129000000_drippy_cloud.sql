-- Drippy Beats cloud: profiles, saved projects, project storage and room channels.
-- Every table has row-level security; the anon key alone can read nothing private.

-- ── profiles ──────────────────────────────────────────────────────────────────────────────────────────
create table public.profiles (
    id           uuid primary key references auth.users (id) on delete cascade,
    display_name text not null check (char_length(btrim(display_name)) between 1 and 40),
    color        text not null default '#59d38a' check (color ~ '^#[0-9a-fA-F]{6}$'),
    created_at   timestamptz not null default now(),
    updated_at   timestamptz not null default now()
);
comment on table public.profiles is 'Public face of a Drippy Beats user: the name shown in rooms and on video tiles.';

alter table public.profiles enable row level security;

-- signed-in users see each other's names (rooms, video tiles); guests see nothing
create policy "profiles are readable by signed-in users"
    on public.profiles for select to authenticated using (true);
create policy "users insert their own profile"
    on public.profiles for insert to authenticated with check ((select auth.uid()) = id);
create policy "users update their own profile"
    on public.profiles for update to authenticated
    using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

-- a profile for every new account: the Google name, else the part of the email before the @
create function public.handle_new_user() returns trigger
    language plpgsql security definer set search_path = '' as
$$
begin
    insert into public.profiles (id, display_name)
    values (new.id, left(coalesce(
        nullif(btrim(new.raw_user_meta_data ->> 'display_name'), ''),
        nullif(btrim(new.raw_user_meta_data ->> 'full_name'), ''),
        nullif(btrim(new.raw_user_meta_data ->> 'name'), ''),
        nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
        'Drippy friend'), 40))
    on conflict (id) do nothing;
    return new;
end;
$$;
create trigger on_auth_user_created
    after insert on auth.users for each row execute function public.handle_new_user();

create function public.touch_updated_at() returns trigger language plpgsql set search_path = '' as
$$
begin
    new.updated_at = now();
    return new;
end;
$$;
create trigger profiles_touch before update on public.profiles
    for each row execute function public.touch_updated_at();

-- ── projects ──────────────────────────────────────────────────────────────────────────────────────────
-- One row per project saved to the cloud. The bundle (.odb: project, samples, cover) lives in the
-- private `projects` storage bucket at <owner id>/<project uuid>.odb.
create table public.projects (
    id           uuid primary key default gen_random_uuid(),
    owner        uuid not null default auth.uid() references auth.users (id) on delete cascade,
    project_uuid text not null check (project_uuid ~ '^[0-9a-f-]{36}$'),
    name         text not null check (char_length(name) between 1 and 200),
    bpm          real,
    size_bytes   bigint not null default 0 check (size_bytes >= 0),
    storage_path text not null,
    created_at   timestamptz not null default now(),
    updated_at   timestamptz not null default now(),
    unique (owner, project_uuid),
    check (storage_path = owner::text || '/' || project_uuid || '.odb')
);
create index projects_owner_updated on public.projects (owner, updated_at desc);

alter table public.projects enable row level security;

create policy "owners read their projects"
    on public.projects for select to authenticated using ((select auth.uid()) = owner);
create policy "owners add projects"
    on public.projects for insert to authenticated with check ((select auth.uid()) = owner);
create policy "owners update their projects"
    on public.projects for update to authenticated
    using ((select auth.uid()) = owner) with check ((select auth.uid()) = owner);
create policy "owners delete their projects"
    on public.projects for delete to authenticated using ((select auth.uid()) = owner);

create trigger projects_touch before update on public.projects
    for each row execute function public.touch_updated_at();

-- ── storage: private project bundles ──────────────────────────────────────────────────────────────────
-- 50 MB per bundle is the free plan's upload limit
insert into storage.buckets (id, name, public, file_size_limit)
values ('projects', 'projects', false, 52428800)
on conflict (id) do nothing;

create policy "owners read their bundles"
    on storage.objects for select to authenticated
    using (bucket_id = 'projects' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "owners upload their bundles"
    on storage.objects for insert to authenticated
    with check (bucket_id = 'projects' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "owners replace their bundles"
    on storage.objects for update to authenticated
    using (bucket_id = 'projects' and (storage.foldername(name))[1] = (select auth.uid())::text)
    with check (bucket_id = 'projects' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "owners delete their bundles"
    on storage.objects for delete to authenticated
    using (bucket_id = 'projects' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- ── realtime: room channels (presence + video call signaling) ─────────────────────────────────────────
-- Rooms use private Realtime channels named `room:<name>`. Only signed-in users may join, listen or send.
create policy "signed-in users receive room messages"
    on realtime.messages for select to authenticated
    using ((select realtime.topic()) like 'room:%');
create policy "signed-in users send room messages"
    on realtime.messages for insert to authenticated
    with check ((select realtime.topic()) like 'room:%');
