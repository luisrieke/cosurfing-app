-- Shared trips: members invite others onto a trip ("Paris with Anna and Ben"). Once they accept,
-- the trip is theirs too: it shows on every member's profile and everyone adds photos to it.
--
-- * public.trip_members: who was invited onto which trip and who accepted. The trip's creator
--   (trips.user_id) is its owner and has no row here. Writes only go through the functions below.
-- * invite_to_trip / respond_to_trip_invite / remove_trip_member: invite (owner and members),
--   accept or decline, leave, remove a member or take back a pending invite. A member who leaves
--   or is removed takes their photos of the trip along; the function returns the files to delete.
-- * get_my_trip_invites: the viewer's pending invites, for the Travels tab.
-- * search_trip_invitees: members to invite, people the viewer follows or is followed by first.
-- * Trip details (place, dates, note, links) stay with the owner; members add photos.
-- * get_profile_trips also returns trips the member joined, plus the owner and the people on each
--   trip; get_trip returns the people; trip photos carry who uploaded them. Both are recreated.
-- * get_activity / get_activity_counts also report trip invites ('trip_invite') and members who
--   joined your trip ('trip_joined'); both are recreated with trip columns.
-- * get_public_profile counts joined trips in trips and countries.
-- * The trip owner can delete any photo of the trip (rows and files), so deleting a shared trip
--   also clears the members' photo files.

create table if not exists public.trip_members (
  trip_id uuid not null references public.trips (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  invited_by uuid references auth.users (id) on delete set null,
  status text not null default 'invited' check (status in ('invited', 'accepted')),
  created_at timestamptz not null default now(),
  accepted_at timestamptz,
  primary key (trip_id, user_id)
);

create index if not exists trip_members_user_idx on public.trip_members (user_id, status);

alter table public.trip_members enable row level security;

drop policy if exists "read own trip memberships" on public.trip_members;
create policy "read own trip memberships" on public.trip_members
  for select to authenticated using (
    user_id = (select auth.uid())
    or (select public.is_admin())
    or exists (select 1 from public.trips t where t.id = trip_id and t.user_id = (select auth.uid()))
  );

grant select on public.trip_members to authenticated;

-- Owner or accepted member. Security definer so storage policies can call it for any trip.
create or replace function public.is_trip_member(p_trip uuid, p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select p_trip is not null and p_user is not null and (
    exists (select 1 from public.trips t where t.id = p_trip and t.user_id = p_user)
    or exists (select 1 from public.trip_members m
                where m.trip_id = p_trip and m.user_id = p_user and m.status = 'accepted')
  );
$$;

revoke all on function public.is_trip_member(uuid, uuid) from public, anon;
grant execute on function public.is_trip_member(uuid, uuid) to authenticated;

-- The people on a trip: the owner, then members by when they joined, then pending invites.
-- Pending invites are only listed for the owner, members and the invited member themselves.
create or replace function public.trip_people(p_trip uuid, p_owner uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'avatar_path', x.avatar_path, 'status', x.status)
                            order by x.ord, x.at, x.id), '[]'::jsonb)
    from (
      select pr.id, coalesce(pr.display_name, 'Cosurfer') as name, pr.avatar_path, 'owner'::text as status,
             0 as ord, null::timestamptz as at
        from public.profiles pr
       where pr.id = p_owner
      union all
      select pr.id, coalesce(pr.display_name, 'Cosurfer'), pr.avatar_path, m.status,
             case when m.status = 'accepted' then 1 else 2 end, coalesce(m.accepted_at, m.created_at)
        from public.trip_members m
        join public.profiles pr on pr.id = m.user_id
       where m.trip_id = p_trip
         and (m.status = 'accepted'
              or m.user_id = auth.uid()
              or public.is_trip_member(p_trip, auth.uid()))
    ) x;
$$;

revoke all on function public.trip_people(uuid, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Invites
-- ---------------------------------------------------------------------------

create or replace function public.invite_to_trip(p_trip uuid, p_user uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_owner uuid;
begin
  select t.user_id into v_owner from public.trips t where t.id = p_trip;
  if v_uid is null or v_owner is null or not public.is_trip_member(p_trip, v_uid) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if p_user is null or p_user = v_owner or not exists (select 1 from public.profiles pr where pr.id = p_user) then
    raise exception 'invalid_user' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.trip_members m where m.trip_id = p_trip and m.user_id = p_user) then
    return;
  end if;
  if (select count(*) from public.trip_members m where m.trip_id = p_trip) >= 30 then
    raise exception 'too_many_trip_members' using errcode = 'P0001';
  end if;
  if not public.consume_rate_limit('trip_invite:' || v_uid::text, 60, 3600) then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;
  insert into public.trip_members (trip_id, user_id, invited_by) values (p_trip, p_user, v_uid)
  on conflict do nothing;
end;
$$;

revoke all on function public.invite_to_trip(uuid, uuid) from public, anon;
grant execute on function public.invite_to_trip(uuid, uuid) to authenticated;

-- Accept (the trip becomes yours too) or decline (the invite is gone; you can be invited again).
create or replace function public.respond_to_trip_invite(p_trip uuid, p_accept boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null or not exists (
    select 1 from public.trip_members m where m.trip_id = p_trip and m.user_id = v_uid and m.status = 'invited'
  ) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if p_accept then
    update public.trip_members m set status = 'accepted', accepted_at = now()
     where m.trip_id = p_trip and m.user_id = v_uid;
  else
    delete from public.trip_members m where m.trip_id = p_trip and m.user_id = v_uid;
  end if;
end;
$$;

revoke all on function public.respond_to_trip_invite(uuid, boolean) from public, anon;
grant execute on function public.respond_to_trip_invite(uuid, boolean) to authenticated;

-- Leave a trip (p_user = you), remove a member (owner), or take back an invite you sent that is
-- still pending. The removed member's photos of the trip go too; returns their files
-- ([{path, thumb_path}]) so the caller can delete them from storage.
create or replace function public.remove_trip_member(p_trip uuid, p_user uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.trip_members%rowtype;
  v_files jsonb;
begin
  select * into v_row from public.trip_members m where m.trip_id = p_trip and m.user_id = p_user;
  if v_uid is null or v_row.trip_id is null or not (
    p_user = v_uid
    or exists (select 1 from public.trips t where t.id = p_trip and t.user_id = v_uid)
    or (v_row.status = 'invited' and v_row.invited_by = v_uid)
    or public.is_admin()
  ) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;

  with gone as (
    delete from public.trip_photos p where p.trip_id = p_trip and p.user_id = p_user
    returning p.path, p.thumb_path
  )
  select coalesce(jsonb_agg(jsonb_build_object('path', g.path, 'thumb_path', g.thumb_path)), '[]'::jsonb)
    into v_files
    from gone g;
  delete from public.trip_members m where m.trip_id = p_trip and m.user_id = p_user;
  return v_files;
end;
$$;

revoke all on function public.remove_trip_member(uuid, uuid) from public, anon;
grant execute on function public.remove_trip_member(uuid, uuid) to authenticated;

-- The viewer's pending invites, soonest trip first.
create or replace function public.get_my_trip_invites()
returns table (
  id uuid,
  name text,
  region text,
  country_code text,
  country_name text,
  starts_on date,
  ends_on date,
  note text,
  user_id uuid,
  owner_name text,
  owner_avatar_path text,
  invited_by uuid,
  invited_by_name text,
  invited_by_avatar_path text,
  invited_at timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select t.id, t.name, t.region, t.country_code, t.country_name, t.starts_on, t.ends_on, t.note,
         t.user_id, coalesce(op.display_name, 'Cosurfer'), op.avatar_path,
         m.invited_by, coalesce(ip.display_name, 'Cosurfer'), ip.avatar_path, m.created_at
    from public.trip_members m
    join public.trips t on t.id = m.trip_id
    left join public.profiles op on op.id = t.user_id
    left join public.profiles ip on ip.id = m.invited_by
   where auth.uid() is not null
     and m.user_id = auth.uid()
     and m.status = 'invited'
   order by t.starts_on, m.created_at
   limit 100;
$$;

revoke all on function public.get_my_trip_invites() from public, anon;
grant execute on function public.get_my_trip_invites() to authenticated;

-- Members to invite onto a trip. Without a query: people the viewer follows or who follow them.
-- With one: members whose name matches, connections first. Everyone already on the trip is left out.
create or replace function public.search_trip_invitees(p_trip uuid, p_q text default '', p_limit integer default 20)
returns table (id uuid, display_name text, avatar_path text, connected boolean)
language sql
stable
security definer
set search_path = public
as $$
  with q as (
    select btrim(coalesce(p_q, '')) as term
  ),
  candidates as (
    select pr.id, coalesce(pr.display_name, 'Cosurfer') as display_name, pr.avatar_path,
           exists (select 1 from public.follows f
                    where (f.follower_id = auth.uid() and f.followee_id = pr.id)
                       or (f.followee_id = auth.uid() and f.follower_id = pr.id)) as connected
      from public.profiles pr, q
     where pr.id <> auth.uid()
       and (
         (q.term = '' and pr.id in (
            select f.followee_id from public.follows f where f.follower_id = auth.uid()
            union
            select f.follower_id from public.follows f where f.followee_id = auth.uid()))
         or (char_length(q.term) >= 2
             and pr.display_name ilike '%' || replace(replace(replace(q.term, '\', '\\'), '%', '\%'), '_', '\_') || '%')
       )
  )
  select c.id, c.display_name, c.avatar_path, c.connected
    from candidates c, q
   where auth.uid() is not null
     and public.is_trip_member(p_trip, auth.uid())
     and not exists (select 1 from public.trips t where t.id = p_trip and t.user_id = c.id)
     and not exists (select 1 from public.trip_members m where m.trip_id = p_trip and m.user_id = c.id)
   order by c.connected desc,
            (lower(c.display_name) like lower(q.term) || '%') desc,
            c.display_name, c.id
   limit least(greatest(coalesce(p_limit, 20), 1), 50);
$$;

revoke all on function public.search_trip_invitees(uuid, text, integer) from public, anon;
grant execute on function public.search_trip_invitees(uuid, text, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- Trip photos: members add photos, the owner can delete any photo of the trip
-- ---------------------------------------------------------------------------

create or replace function public.trip_photos_before_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_trip_member(new.trip_id, new.user_id) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if (select count(*) from public.trip_photos p where p.trip_id = new.trip_id) >= 30 then
    raise exception 'trip_photo_limit_reached' using errcode = 'P0001';
  end if;
  if not public.consume_rate_limit('trip_photo:' || new.user_id::text, 200, 3600) then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;
  new.created_at := now();
  return new;
end;
$$;

drop policy if exists "read own trip photos" on public.trip_photos;
create policy "read own trip photos" on public.trip_photos
  for select to authenticated using (
    user_id = (select auth.uid())
    or (select public.is_admin())
    or exists (select 1 from public.trips t where t.id = trip_id and t.user_id = (select auth.uid()))
  );
drop policy if exists "delete own trip photos" on public.trip_photos;
create policy "delete own trip photos" on public.trip_photos
  for delete to authenticated using (
    user_id = (select auth.uid())
    or (select public.is_admin())
    or exists (select 1 from public.trips t where t.id = trip_id and t.user_id = (select auth.uid()))
  );

drop policy if exists "users upload own trip photos" on storage.objects;
create policy "users upload own trip photos" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'trip-photos'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and public.is_trip_member(
      case when (storage.foldername(name))[2] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
           then ((storage.foldername(name))[2])::uuid end,
      (select auth.uid())
    )
  );

drop policy if exists "users and admins delete trip photo files" on storage.objects;
create policy "users and admins delete trip photo files" on storage.objects
  for delete to authenticated using (
    bucket_id = 'trip-photos'
    and (
      (storage.foldername(name))[1] = (select auth.uid())::text
      or (select public.is_admin())
      or exists (select 1 from public.trips t
                  where t.id::text = (storage.foldername(objects.name))[2] and t.user_id = (select auth.uid()))
    )
  );

-- ---------------------------------------------------------------------------
-- Profiles and the trip page
-- ---------------------------------------------------------------------------

-- Trips a member made or joined, with photos, places, organizers and the people on the trip.
drop function if exists public.get_profile_trips(uuid);
create function public.get_profile_trips(p_user uuid)
returns table (
  id uuid,
  user_id uuid,
  owner_name text,
  owner_avatar_path text,
  name text,
  region text,
  country_code text,
  country_name text,
  lat double precision,
  lng double precision,
  city_slug text,
  starts_on date,
  ends_on date,
  note text,
  photos jsonb,
  places jsonb,
  organizers jsonb,
  members jsonb
)
language sql
stable
security definer
set search_path = public
as $$
  select t.id, t.user_id, coalesce(op.display_name, 'Cosurfer'), op.avatar_path,
         t.name, t.region, t.country_code, t.country_name, t.lat, t.lng, c.slug,
         t.starts_on, t.ends_on, t.note,
         coalesce((
           select jsonb_agg(jsonb_build_object('id', p.id, 'path', p.path, 'thumb_path', p.thumb_path,
                                               'created_at', p.created_at, 'user_id', p.user_id)
                            order by p.created_at, p.id)
             from public.trip_photos p
            where p.trip_id = t.id
         ), '[]'::jsonb),
         coalesce((
           select jsonb_agg(jsonb_build_object('id', pl.id, 'slug', pl.slug, 'name', pl.name, 'category', pl.category)
                            order by tp.position, pl.name)
             from public.trip_places tp
             join public.places pl on pl.id = tp.place_id and pl.status = 'published'
            where tp.trip_id = t.id
         ), '[]'::jsonb),
         coalesce((
           select jsonb_agg(jsonb_build_object('id', o.id, 'slug', o.slug, 'name', o.name, 'logo_url', o.logo_url)
                            order by tor.position, o.name)
             from public.trip_organizers tor
             join public.retreat_organizers o on o.id = tor.organizer_id
            where tor.trip_id = t.id
         ), '[]'::jsonb),
         public.trip_people(t.id, t.user_id)
    from public.trips t
    left join public.cities c on c.id = t.city_id
    left join public.profiles op on op.id = t.user_id
   where auth.uid() is not null
     and (t.user_id = p_user
          or exists (select 1 from public.trip_members m
                      where m.trip_id = t.id and m.user_id = p_user and m.status = 'accepted'))
   order by t.starts_on desc
   limit 500;
$$;

revoke all on function public.get_profile_trips(uuid) from public;
grant execute on function public.get_profile_trips(uuid) to anon, authenticated;

drop function if exists public.get_trip(uuid);
create function public.get_trip(p_trip uuid)
returns table (
  id uuid,
  user_id uuid,
  owner_name text,
  owner_avatar_path text,
  name text,
  region text,
  country_code text,
  country_name text,
  lat double precision,
  lng double precision,
  city_slug text,
  starts_on date,
  ends_on date,
  note text,
  photos jsonb,
  places jsonb,
  organizers jsonb,
  members jsonb
)
language sql
stable
security definer
set search_path = public
as $$
  select t.id, t.user_id, coalesce(pr.display_name, 'Cosurfer'), pr.avatar_path,
         t.name, t.region, t.country_code, t.country_name, t.lat, t.lng, c.slug,
         t.starts_on, t.ends_on, t.note,
         coalesce((
           select jsonb_agg(jsonb_build_object('id', p.id, 'path', p.path, 'thumb_path', p.thumb_path,
                                               'created_at', p.created_at, 'user_id', p.user_id)
                            order by p.created_at, p.id)
             from public.trip_photos p
            where p.trip_id = t.id
         ), '[]'::jsonb),
         coalesce((
           select jsonb_agg(jsonb_build_object('id', pl.id, 'slug', pl.slug, 'name', pl.name, 'category', pl.category)
                            order by tp.position, pl.name)
             from public.trip_places tp
             join public.places pl on pl.id = tp.place_id and pl.status = 'published'
            where tp.trip_id = t.id
         ), '[]'::jsonb),
         coalesce((
           select jsonb_agg(jsonb_build_object('id', o.id, 'slug', o.slug, 'name', o.name, 'logo_url', o.logo_url)
                            order by tor.position, o.name)
             from public.trip_organizers tor
             join public.retreat_organizers o on o.id = tor.organizer_id
            where tor.trip_id = t.id
         ), '[]'::jsonb),
         public.trip_people(t.id, t.user_id)
    from public.trips t
    left join public.cities c on c.id = t.city_id
    left join public.profiles pr on pr.id = t.user_id
   where auth.uid() is not null
     and t.id = p_trip;
$$;

revoke all on function public.get_trip(uuid) from public;
grant execute on function public.get_trip(uuid) to anon, authenticated;

create or replace function public.get_public_profile(p_user uuid)
returns table (
  id uuid,
  display_name text,
  avatar_path text,
  points integer,
  points_pending integer,
  is_guide boolean,
  review_count integer,
  photo_count integer,
  guide_revoked boolean,
  first_review_count integer,
  bio text,
  relationship_status text,
  links jsonb,
  home_city_name text,
  home_city_slug text,
  joined_at timestamptz,
  like_count integer,
  trip_count integer,
  country_count integer,
  collection_count integer
)
language sql
stable
security definer
set search_path = public
as $$
  with my_trips as (
    select t.id, t.country_code, t.starts_on
      from public.trips t
     where t.user_id = p_user
        or exists (select 1 from public.trip_members m
                    where m.trip_id = t.id and m.user_id = p_user and m.status = 'accepted')
  )
  select pr.id,
         coalesce(pr.display_name, 'Cosurfer'),
         pr.avatar_path,
         pr.points,
         pr.points_pending,
         pr.is_guide,
         pr.review_count,
         (select count(*)::integer from public.place_photos ph where ph.uploaded_by = pr.id and ph.status = 'approved'),
         public.is_admin() and exists (select 1 from public.guide_revokes g where g.user_id = pr.id),
         (select count(*)::integer from public.reviews r where r.user_id = pr.id and r.status = 'visible' and r.first_on_place),
         pr.bio,
         pr.relationship_status,
         pr.links,
         hc.name,
         hc.slug,
         pr.created_at,
         (select coalesce(sum(ph.like_count), 0)::integer from public.place_photos ph where ph.uploaded_by = pr.id and ph.status = 'approved')
           + (select count(*)::integer from public.post_likes l where l.author_id = pr.id and l.user_id <> pr.id),
         (select count(*)::integer from my_trips),
         (select count(distinct t.country_code)::integer from my_trips t where t.starts_on <= current_date),
         (select count(*)::integer from public.collections c
           where c.user_id = pr.id and (not c.hidden or c.user_id = auth.uid() or public.is_admin()))
    from public.profiles pr
    left join public.cities hc on hc.id = pr.home_city_id
   where pr.id = p_user;
$$;

-- ---------------------------------------------------------------------------
-- Activity: trip invites and members who joined your trip
-- ---------------------------------------------------------------------------

drop function if exists public.get_activity_counts();
create function public.get_activity_counts()
returns table (likes integer, follows integer, trips integer)
language sql
stable
security definer
set search_path = public
as $$
  with me as (
    select auth.uid() as uid,
           coalesce((select s.seen_at from public.activity_seen s where s.user_id = auth.uid()), '-infinity'::timestamptz) as seen_at
  )
  select (
           (select count(*) from public.post_likes l, me
             where l.author_id = me.uid and l.user_id <> me.uid and l.created_at > me.seen_at)
           + (select count(*) from public.photo_likes pl
                join public.place_photos ph on ph.id = pl.photo_id and ph.status = 'approved', me
               where ph.uploaded_by = me.uid and pl.user_id <> me.uid and pl.created_at > me.seen_at)
         )::integer,
         (select count(*) from public.follows f, me
           where f.followee_id = me.uid and f.created_at > me.seen_at)::integer,
         (
           (select count(*) from public.trip_members m, me
             where m.user_id = me.uid and m.status = 'invited' and m.invited_by is not null and m.created_at > me.seen_at)
           + (select count(*) from public.trip_members m
                join public.trips t on t.id = m.trip_id, me
               where t.user_id = me.uid and m.status = 'accepted' and m.accepted_at > me.seen_at)
         )::integer
    from me
   where me.uid is not null;
$$;

revoke all on function public.get_activity_counts() from public, anon;
grant execute on function public.get_activity_counts() to authenticated;

-- kind: 'post_like' | 'photo_like' | 'follow' | 'trip_invite' | 'trip_joined'. Trip events carry
-- target_key 'trip:<id>', trip_id and trip_name; 'trip_invite' only while it is still pending.
drop function if exists public.get_activity(integer);
create function public.get_activity(p_limit integer default 150)
returns table (
  kind text,
  created_at timestamptz,
  is_new boolean,
  actor_id uuid,
  actor_name text,
  actor_avatar_path text,
  actor_followed boolean,
  target_key text,
  place_slug text,
  place_name text,
  retreat_slug text,
  retreat_name text,
  thumb_path text,
  trip_id uuid,
  trip_name text
)
language sql
stable
security definer
set search_path = public
as $$
  with me as (
    select auth.uid() as uid,
           coalesce((select s.seen_at from public.activity_seen s where s.user_id = auth.uid()), '-infinity'::timestamptz) as seen_at
  ),
  events as (
    select 'post_like'::text as kind, l.created_at, l.user_id as actor_id, 'post:' || l.post_key as target_key,
           l.place_id, l.retreat_id,
           (select ph.preview_path from public.place_photos ph
             where ph.uploaded_by = l.author_id and ph.place_id = l.place_id and ph.status = 'approved'
               and (ph.created_at at time zone 'UTC')::date = l.posted_on
             order by ph.created_at
             limit 1) as thumb_path,
           l.author_id, l.posted_on, null::uuid as trip_id
      from public.post_likes l, me
     where l.author_id = me.uid and l.user_id <> me.uid
       and l.created_at > now() - interval '180 days'
    union all
    select 'photo_like', pl.created_at, pl.user_id, 'photo:' || ph.id::text,
           ph.place_id, null::uuid, ph.preview_path, null::uuid, null::date, null::uuid
      from public.photo_likes pl
      join public.place_photos ph on ph.id = pl.photo_id and ph.status = 'approved'
      join public.places p on p.id = ph.place_id and p.status = 'published', me
     where ph.uploaded_by = me.uid and pl.user_id <> me.uid
       and pl.created_at > now() - interval '180 days'
    union all
    select 'follow', f.created_at, f.follower_id, null::text, null::uuid, null::uuid, null::text, null::uuid, null::date, null::uuid
      from public.follows f, me
     where f.followee_id = me.uid
       and f.created_at > now() - interval '180 days'
    union all
    select 'trip_invite', m.created_at, m.invited_by, 'trip:' || m.trip_id::text, null::uuid, null::uuid, null::text,
           null::uuid, null::date, m.trip_id
      from public.trip_members m, me
     where m.user_id = me.uid and m.status = 'invited' and m.invited_by is not null
       and m.created_at > now() - interval '180 days'
    union all
    select 'trip_joined', m.accepted_at, m.user_id, 'trip:' || m.trip_id::text, null::uuid, null::uuid, null::text,
           null::uuid, null::date, m.trip_id
      from public.trip_members m
      join public.trips t on t.id = m.trip_id, me
     where t.user_id = me.uid and m.status = 'accepted'
       and m.accepted_at > now() - interval '180 days'
  ),
  recent as (
    select e.* from events e
     order by e.created_at desc
     limit least(greatest(coalesce(p_limit, 150), 1), 300)
  )
  select r.kind,
         r.created_at,
         r.created_at > me.seen_at,
         r.actor_id,
         coalesce(pr.display_name, 'Cosurfer'),
         pr.avatar_path,
         exists (select 1 from public.follows f where f.follower_id = me.uid and f.followee_id = r.actor_id),
         r.target_key,
         p.slug,
         p.name,
         t.slug,
         t.name,
         r.thumb_path,
         r.trip_id,
         case when tr.id is null then null
              when tr.country_name is null or tr.country_name = tr.name then tr.name
              else tr.name || ', ' || tr.country_name end
    from recent r
    cross join me
    join public.profiles pr on pr.id = r.actor_id
    left join public.places p on p.id = r.place_id
    left join public.retreats t on t.id = r.retreat_id
    left join public.trips tr on tr.id = r.trip_id
   where me.uid is not null
     and (r.kind <> 'post_like' or public.feed_post_exists(r.author_id, r.place_id, r.retreat_id, r.posted_on))
   order by r.created_at desc;
$$;

revoke all on function public.get_activity(integer) from public, anon;
grant execute on function public.get_activity(integer) to authenticated;
