-- Drippy Beats: version history with restore, sync revisions (conflict detection), share links with a listen page
-- and timestamped comments. Needs 20261129000000_drippy_cloud.sql first. Safe to run more than once.
--
-- Free-plan budget (1 GB storage for the whole Supabase project): each user keeps at most 5 autosaves + 10 saves
-- + 10 named versions per project and at most 300 MB of versions in total (oldest go first, the current one never);
-- at most 20 share links per user, one preview of up to 15 MB each.

-- ── projects: a revision number for conflict detection ────────────────────────────────────────────────
alter table public.projects add column if not exists revision integer not null default 0;
alter table public.projects add column if not exists saved_by_device text check (char_length(saved_by_device) <= 80);
-- the current bundle may now be a version file (<owner>/<project uuid>/v/<revision>-<stamp>.odb)
alter table public.projects drop constraint if exists projects_check;
alter table public.projects drop constraint if exists projects_storage_path_owned;
alter table public.projects add constraint projects_storage_path_owned
    check (storage_path = owner::text || '/' || project_uuid || '.odb'
        or storage_path like owner::text || '/' || project_uuid || '/v/%.odb');

-- ── version history ───────────────────────────────────────────────────────────────────────────────────
create table if not exists public.project_versions (
    id           uuid primary key default gen_random_uuid(),
    project_id   uuid not null references public.projects (id) on delete cascade,
    owner        uuid not null default auth.uid() references auth.users (id) on delete cascade,
    revision     integer not null check (revision > 0),
    kind         text not null default 'manual' check (kind in ('auto', 'manual', 'restore')),
    label        text check (label is null or char_length(btrim(label)) between 1 and 80),
    name         text not null check (char_length(name) between 1 and 200),
    bpm          real,
    size_bytes   bigint not null default 0 check (size_bytes >= 0),
    storage_path text not null check (storage_path like owner::text || '/%'),
    device       text check (char_length(device) <= 80),
    created_at   timestamptz not null default now(),
    unique (project_id, revision)
);
comment on table public.project_versions is 'Every cloud save of a project (autosave, save, restore); pruned to fit the free plan.';
create index if not exists project_versions_project on public.project_versions (project_id, revision desc);
create index if not exists project_versions_owner on public.project_versions (owner, created_at);

alter table public.project_versions enable row level security;
drop policy if exists "owners read their versions" on public.project_versions;
create policy "owners read their versions"
    on public.project_versions for select to authenticated using ((select auth.uid()) = owner);
drop policy if exists "owners add versions of their projects" on public.project_versions;
create policy "owners add versions of their projects"
    on public.project_versions for insert to authenticated
    with check ((select auth.uid()) = owner
        and exists (select 1 from public.projects p where p.id = project_id and p.owner = (select auth.uid())));
drop policy if exists "owners name their versions" on public.project_versions;
create policy "owners name their versions"
    on public.project_versions for update to authenticated
    using ((select auth.uid()) = owner) with check ((select auth.uid()) = owner);
drop policy if exists "owners delete their versions" on public.project_versions;
create policy "owners delete their versions"
    on public.project_versions for delete to authenticated using ((select auth.uid()) = owner);
-- only the label can change after a save
revoke update on public.project_versions from authenticated, anon;
grant update (label) on public.project_versions to authenticated;

-- Deletes versions over the budget and returns the storage files nobody references any more (the app removes them;
-- SQL cannot delete Storage objects). Never touches a project's current version.
create or replace function public.prune_project_versions(project uuid) returns text[]
    language plpgsql security invoker set search_path = '' as
$$
declare
    uid      uuid := (select auth.uid());
    doomed   text[] := '{}';
    budget   bigint := 300 * 1024 * 1024;
    total    bigint;
    victim   record;
begin
    with ranked as (
        select v.id, v.storage_path,
               row_number() over (partition by case when v.label is not null then 'named'
                                                    when v.kind = 'auto' then 'auto' else 'saved' end
                                  order by v.revision desc) as rank,
               case when v.label is not null then 10 when v.kind = 'auto' then 5 else 10 end as keep
        from public.project_versions v
        join public.projects p on p.id = v.project_id
        where v.project_id = project and v.owner = uid
    ), gone as (
        delete from public.project_versions v using ranked r, public.projects p
        where v.id = r.id and r.rank > r.keep and p.id = v.project_id
          and v.storage_path <> p.storage_path and v.revision <> p.revision
        returning v.storage_path
    )
    select coalesce(array_agg(storage_path), '{}') into doomed from gone;
    -- the user's whole history must fit the storage budget: drop the oldest non-current versions first
    select coalesce(sum(size_bytes), 0) into total from public.project_versions where owner = uid;
    for victim in
        select v.id, v.storage_path, v.size_bytes from public.project_versions v
        join public.projects p on p.id = v.project_id
        where v.owner = uid and v.storage_path <> p.storage_path and v.revision <> p.revision
        order by (v.label is not null), v.created_at
    loop
        exit when total <= budget;
        delete from public.project_versions where id = victim.id;
        doomed := doomed || victim.storage_path;
        total := total - victim.size_bytes;
    end loop;
    -- a file is only gone once no version and no project points at it (restores share files)
    return coalesce((select array_agg(distinct d) from unnest(doomed) d
        where not exists (select 1 from public.project_versions v where v.owner = uid and v.storage_path = d)
          and not exists (select 1 from public.projects p where p.owner = uid and p.storage_path = d)), '{}');
end;
$$;
revoke all on function public.prune_project_versions(uuid) from public, anon;
grant execute on function public.prune_project_versions(uuid) to authenticated;

-- One cloud save: records the uploaded bundle as the next revision, unless someone saved in between
-- (base_revision differs and force is off): then nothing changes and the answer says conflict.
create or replace function public.commit_project_save(project_uuid text, name text, bpm real, size_bytes bigint,
                                                      path text, base_revision integer, kind text default 'manual',
                                                      label text default null, device text default null,
                                                      force boolean default false) returns jsonb
    language plpgsql security invoker set search_path = '' as
$$
declare
    uid     uuid := (select auth.uid());
    current public.projects;
    old_path text;
    version uuid;
    pruned  text[] := '{}';
begin
    if uid is null then
        raise exception 'sign in first' using errcode = '28000';
    end if;
    if path not like uid::text || '/' || project_uuid || '/v/%.odb' then
        raise exception 'bundle path must be <your id>/<project uuid>/v/<file>.odb' using errcode = '22023';
    end if;
    if kind not in ('auto', 'manual', 'restore') then
        raise exception 'unknown save kind' using errcode = '22023';
    end if;
    select * into current from public.projects p where p.owner = uid and p.project_uuid = commit_project_save.project_uuid
        for update;
    if found and not force and base_revision is distinct from current.revision then
        return jsonb_build_object('conflict', true, 'revision', current.revision, 'updated_at', current.updated_at,
            'device', current.saved_by_device, 'name', current.name);
    end if;
    if not found then
        insert into public.projects as p (owner, project_uuid, name, bpm, size_bytes, storage_path, revision, saved_by_device)
        values (uid, commit_project_save.project_uuid, left(coalesce(nullif(btrim(commit_project_save.name), ''), 'Untitled'), 200),
                commit_project_save.bpm, commit_project_save.size_bytes, path, 1, left(device, 80))
        returning * into current;
    else
        old_path := current.storage_path;
        update public.projects p set name = left(coalesce(nullif(btrim(commit_project_save.name), ''), 'Untitled'), 200),
            bpm = commit_project_save.bpm, size_bytes = commit_project_save.size_bytes, storage_path = path,
            revision = p.revision + 1, saved_by_device = left(device, 80)
        where p.id = current.id returning * into current;
    end if;
    insert into public.project_versions as v (project_id, owner, revision, kind, label, name, bpm, size_bytes, storage_path, device)
    values (current.id, uid, current.revision, kind, nullif(btrim(left(label, 80)), ''), current.name, current.bpm,
            current.size_bytes, path, left(device, 80))
    returning v.id into version;
    pruned := public.prune_project_versions(current.id);
    -- the bundle from before version history (<owner>/<uuid>.odb) is not needed once a version replaces it
    if old_path is not null and old_path = uid::text || '/' || current.project_uuid || '.odb' then
        pruned := pruned || old_path;
    end if;
    return jsonb_build_object('conflict', false, 'version', version, 'pruned', to_jsonb(pruned),
        'project', jsonb_build_object('id', current.id, 'project_uuid', current.project_uuid, 'name', current.name,
            'bpm', current.bpm, 'size_bytes', current.size_bytes, 'storage_path', current.storage_path,
            'updated_at', current.updated_at, 'revision', current.revision));
end;
$$;
revoke all on function public.commit_project_save(text, text, real, bigint, text, integer, text, text, text, boolean) from public, anon;
grant execute on function public.commit_project_save(text, text, real, bigint, text, integer, text, text, text, boolean) to authenticated;

-- Restore: an old version becomes the newest revision again (no upload, it shares the old file).
create or replace function public.restore_project_version(version uuid, base_revision integer, device text default null,
                                                          force boolean default false) returns jsonb
    language plpgsql security invoker set search_path = '' as
$$
declare
    uid     uuid := (select auth.uid());
    source  public.project_versions;
    current public.projects;
    created uuid;
begin
    if uid is null then
        raise exception 'sign in first' using errcode = '28000';
    end if;
    select * into source from public.project_versions v where v.id = version and v.owner = uid;
    if not found then
        raise exception 'version not found' using errcode = 'P0002';
    end if;
    select * into current from public.projects p where p.id = source.project_id and p.owner = uid for update;
    if not force and base_revision is distinct from current.revision then
        return jsonb_build_object('conflict', true, 'revision', current.revision, 'updated_at', current.updated_at,
            'device', current.saved_by_device, 'name', current.name);
    end if;
    update public.projects p set storage_path = source.storage_path, size_bytes = source.size_bytes, bpm = source.bpm,
        name = source.name, revision = p.revision + 1, saved_by_device = left(device, 80)
    where p.id = current.id returning * into current;
    insert into public.project_versions as v (project_id, owner, revision, kind, label, name, bpm, size_bytes, storage_path, device)
    values (current.id, uid, current.revision, 'restore', null, current.name, current.bpm, current.size_bytes,
            current.storage_path, left(device, 80))
    returning v.id into created;
    return jsonb_build_object('conflict', false, 'version', created, 'pruned', to_jsonb(public.prune_project_versions(current.id)),
        'restored_revision', source.revision,
        'project', jsonb_build_object('id', current.id, 'project_uuid', current.project_uuid, 'name', current.name,
            'bpm', current.bpm, 'size_bytes', current.size_bytes, 'storage_path', current.storage_path,
            'updated_at', current.updated_at, 'revision', current.revision));
end;
$$;
revoke all on function public.restore_project_version(uuid, integer, text, boolean) from public, anon;
grant execute on function public.restore_project_version(uuid, integer, text, boolean) to authenticated;

-- ── share links ───────────────────────────────────────────────────────────────────────────────────────
-- A share is a bounced preview anyone with the link can play and comment on. The token is the only key.
create table if not exists public.shares (
    id             uuid primary key default gen_random_uuid(),
    owner          uuid not null default auth.uid() references auth.users (id) on delete cascade,
    project_id     uuid references public.projects (id) on delete set null,
    project_uuid   text check (project_uuid ~ '^[0-9a-f-]{36}$'),
    token          text not null unique default replace(gen_random_uuid()::text, '-', '') check (token ~ '^[0-9a-f]{32}$'),
    title          text not null check (char_length(btrim(title)) between 1 and 120),
    artist         text check (char_length(artist) <= 40),
    bpm            real,
    duration       real not null check (duration > 0 and duration <= 1800),
    audio_path     text not null check (audio_path like owner::text || '/%'),
    audio_type     text not null check (audio_type in ('audio/mpeg', 'audio/ogg', 'audio/webm', 'audio/wav')),
    audio_bytes    bigint not null default 0 check (audio_bytes between 0 and 15728640),
    peaks          real[] check (cardinality(peaks) <= 1200),
    allow_comments boolean not null default true,
    revision       integer,
    created_at     timestamptz not null default now(),
    updated_at     timestamptz not null default now()
);
comment on table public.shares is 'Listen links: a bounced preview plus comments pinned to times. Read only through get_share(token).';
create index if not exists shares_owner on public.shares (owner, created_at desc);
create index if not exists shares_project on public.shares (owner, project_uuid);

alter table public.shares enable row level security;
drop policy if exists "owners read their shares" on public.shares;
create policy "owners read their shares"
    on public.shares for select to authenticated using ((select auth.uid()) = owner);
drop policy if exists "owners create shares" on public.shares;
create policy "owners create shares"
    on public.shares for insert to authenticated with check ((select auth.uid()) = owner);
drop policy if exists "owners update shares" on public.shares;
create policy "owners update shares"
    on public.shares for update to authenticated
    using ((select auth.uid()) = owner) with check ((select auth.uid()) = owner);
drop policy if exists "owners delete shares" on public.shares;
create policy "owners delete shares"
    on public.shares for delete to authenticated using ((select auth.uid()) = owner);
-- the token and owner are set once (the token is minted by the database)
revoke update on public.shares from authenticated, anon;
grant update (project_id, project_uuid, title, artist, bpm, duration, audio_path, audio_type, audio_bytes, peaks,
    allow_comments, revision) on public.shares to authenticated;

drop trigger if exists shares_touch on public.shares;
create trigger shares_touch before update on public.shares
    for each row execute function public.touch_updated_at();

create or replace function public.shares_limit() returns trigger language plpgsql set search_path = '' as
$$
begin
    if (select count(*) from public.shares s where s.owner = new.owner) >= 20 then
        raise exception 'You can have 20 share links. Delete an old one first.' using errcode = '54000';
    end if;
    return new;
end;
$$;
drop trigger if exists shares_limit on public.shares;
create trigger shares_limit before insert on public.shares for each row execute function public.shares_limit();

-- ── comments pinned to a time in the preview ──────────────────────────────────────────────────────────
create table if not exists public.share_comments (
    id          uuid primary key default gen_random_uuid(),
    share_id    uuid not null references public.shares (id) on delete cascade,
    author      uuid references auth.users (id) on delete set null,
    author_name text not null check (char_length(btrim(author_name)) between 1 and 40),
    body        text not null check (char_length(btrim(body)) between 1 and 500),
    at_seconds  real not null check (at_seconds >= 0 and at_seconds <= 1800),
    resolved    boolean not null default false,
    created_at  timestamptz not null default now()
);
create index if not exists share_comments_share on public.share_comments (share_id, at_seconds);

alter table public.share_comments enable row level security;
-- the share's owner reads, resolves and deletes; signed-in authors delete their own. Adding goes through add_share_comment.
drop policy if exists "share owners read comments" on public.share_comments;
create policy "share owners read comments"
    on public.share_comments for select to authenticated
    using (exists (select 1 from public.shares s where s.id = share_id and s.owner = (select auth.uid())));
drop policy if exists "authors read their comments" on public.share_comments;
create policy "authors read their comments"
    on public.share_comments for select to authenticated using (author = (select auth.uid()));
drop policy if exists "share owners resolve comments" on public.share_comments;
create policy "share owners resolve comments"
    on public.share_comments for update to authenticated
    using (exists (select 1 from public.shares s where s.id = share_id and s.owner = (select auth.uid())))
    with check (exists (select 1 from public.shares s where s.id = share_id and s.owner = (select auth.uid())));
drop policy if exists "owners and authors delete comments" on public.share_comments;
create policy "owners and authors delete comments"
    on public.share_comments for delete to authenticated
    using (author = (select auth.uid())
        or exists (select 1 from public.shares s where s.id = share_id and s.owner = (select auth.uid())));
revoke update on public.share_comments from authenticated, anon;
grant update (resolved) on public.share_comments to authenticated;

-- the listen page: everything a friend with the link may see (no owner id, no project id)
create or replace function public.get_share(share_token text) returns jsonb
    language plpgsql stable security definer set search_path = '' as
$$
declare
    share public.shares;
begin
    if share_token is null or share_token !~ '^[0-9a-f]{32}$' then
        return null;
    end if;
    select * into share from public.shares s where s.token = share_token;
    if not found then
        return null;
    end if;
    return jsonb_build_object('title', share.title, 'artist', share.artist, 'bpm', share.bpm, 'duration', share.duration,
        'audio_path', share.audio_path, 'audio_type', share.audio_type, 'peaks', to_jsonb(share.peaks),
        'allow_comments', share.allow_comments, 'updated_at', share.updated_at,
        'comments', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'author_name', c.author_name, 'body', c.body,
            'at_seconds', c.at_seconds, 'created_at', c.created_at, 'resolved', c.resolved,
            'mine', c.author is not null and c.author = (select auth.uid())) order by c.at_seconds, c.created_at)
            from public.share_comments c where c.share_id = share.id), '[]'::jsonb));
end;
$$;
revoke all on function public.get_share(text) from public;
grant execute on function public.get_share(text) to anon, authenticated;

-- a friend leaves a comment at a time; signed-in friends are remembered as the author
create or replace function public.add_share_comment(share_token text, author_name text, body text, at_seconds real)
    returns jsonb language plpgsql security definer set search_path = '' as
$$
declare
    share public.shares;
    created public.share_comments;
begin
    select * into share from public.shares s where s.token = share_token;
    if not found then
        raise exception 'This share link no longer exists.' using errcode = 'P0002';
    end if;
    if not share.allow_comments then
        raise exception 'Comments are turned off for this beat.' using errcode = '42501';
    end if;
    if (select count(*) from public.share_comments c where c.share_id = share.id) >= 300 then
        raise exception 'This beat has the most comments it can take.' using errcode = '54000';
    end if;
    if (select count(*) from public.share_comments c where c.share_id = share.id
            and c.created_at > now() - interval '1 minute') >= 20 then
        raise exception 'Lots of comments right now, try again in a minute.' using errcode = '54000';
    end if;
    insert into public.share_comments as c (share_id, author, author_name, body, at_seconds)
    values (share.id, (select auth.uid()), btrim(left(author_name, 40)), btrim(left(body, 500)),
            least(greatest(coalesce(at_seconds, 0), 0), share.duration))
    returning * into created;
    return jsonb_build_object('id', created.id, 'author_name', created.author_name, 'body', created.body,
        'at_seconds', created.at_seconds, 'created_at', created.created_at, 'resolved', false, 'mine', created.author is not null);
end;
$$;
revoke all on function public.add_share_comment(text, text, text, real) from public;
grant execute on function public.add_share_comment(text, text, text, real) to anon, authenticated;

-- ── storage: public previews at shares/<owner id>/<token>/preview.<ext> ────────────────────────────────
-- Public bucket: anyone with the exact link can play the file, nobody can list the bucket.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('shares', 'shares', true, 15728640, array['audio/mpeg', 'audio/ogg', 'audio/webm', 'audio/wav'])
on conflict (id) do nothing;

drop policy if exists "owners upload share previews" on storage.objects;
create policy "owners upload share previews"
    on storage.objects for insert to authenticated
    with check (bucket_id = 'shares' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists "owners read share previews" on storage.objects;
create policy "owners read share previews"
    on storage.objects for select to authenticated
    using (bucket_id = 'shares' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists "owners replace share previews" on storage.objects;
create policy "owners replace share previews"
    on storage.objects for update to authenticated
    using (bucket_id = 'shares' and (storage.foldername(name))[1] = (select auth.uid())::text)
    with check (bucket_id = 'shares' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists "owners delete share previews" on storage.objects;
create policy "owners delete share previews"
    on storage.objects for delete to authenticated
    using (bucket_id = 'shares' and (storage.foldername(name))[1] = (select auth.uid())::text);
