-- 20261219114931_collection_full_photos.sql and 20261219115440_collection_story_photos.sql both
-- redefined these reads; the second dropped the rule that cafe full photos are for members.
-- Both together: get_collection returns each place's five best photos for the story, and cafe
-- full paths (also the cover's) stay null unless the viewer has Plus, as in get_place_cards.

drop function if exists public.get_user_collections(uuid);
create function public.get_user_collections(p_user uuid)
returns table (
  id uuid,
  slug text,
  title text,
  description text,
  place_count integer,
  hidden boolean,
  updated_at timestamptz,
  cover_preview_path text,
  cover_full_path text
)
language sql
stable
security definer
set search_path = public
as $$
  select c.id, c.slug, c.title, c.description, c.place_count, c.hidden, c.updated_at, cover.preview_path,
         case when cover.category <> 'cafe' or public.is_plus() or public.is_admin() then cover.full_path end
    from public.collections c
    left join lateral (
      select x.preview_path, x.full_path, p.category
        from public.collection_places cp
        join public.places p on p.id = cp.place_id and p.status = 'published'
        join public.place_photos x on x.place_id = p.id and x.status = 'approved'
       where cp.collection_id = c.id
       order by cp.created_at, x.stars desc, x.sort_order
       limit 1
    ) cover on true
   where c.user_id = p_user
     and (not c.hidden or c.user_id = auth.uid() or public.is_admin())
   order by c.updated_at desc
   limit 100;
$$;
revoke all on function public.get_user_collections(uuid) from public;
grant execute on function public.get_user_collections(uuid) to anon, authenticated;

create or replace function public.get_collection(p_slug text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
           'id', c.id,
           'slug', c.slug,
           'title', c.title,
           'description', c.description,
           'place_count', c.place_count,
           'hidden', c.hidden,
           'created_at', c.created_at,
           'updated_at', c.updated_at,
           'owner', jsonb_build_object(
             'id', c.user_id,
             'display_name', coalesce(pr.display_name, 'Cosurfer'),
             'avatar_path', pr.avatar_path
           ),
           'places', coalesce((
             select jsonb_agg(jsonb_build_object(
                      'id', p.id,
                      'slug', p.slug,
                      'name', p.name,
                      'category', p.category,
                      'subtype', p.subtype,
                      'address', p.address,
                      'lat', p.lat,
                      'lng', p.lng,
                      'city_name', ci.name,
                      'city_slug', ci.slug,
                      'country_name', ci.country_name,
                      'work_score', p.work_score,
                      'rating_avg', p.rating_avg,
                      'review_count', p.review_count,
                      'download_median_mbps', p.download_median_mbps,
                      'cover_preview_path', ph.photos -> 0 ->> 'preview_path',
                      'cover_full_path', ph.photos -> 0 ->> 'full_path',
                      'photos', ph.photos,
                      'note', cp.note,
                      'added_at', cp.created_at
                    ) order by cp.created_at, p.name)
               from public.collection_places cp
               join public.places p on p.id = cp.place_id and p.status = 'published'
               join public.cities ci on ci.id = p.city_id
               left join lateral (
                 select coalesce(jsonb_agg(jsonb_build_object(
                          'preview_path', t.preview_path,
                          'full_path', case when p.category <> 'cafe' or public.is_plus() or public.is_admin() then t.full_path end
                        ) order by t.rn), '[]'::jsonb) as photos
                   from (
                     select x.preview_path, x.full_path,
                            row_number() over (order by x.stars desc, x.sort_order asc, x.created_at asc) as rn
                       from public.place_photos x
                      where x.place_id = p.id and x.status = 'approved'
                      order by rn
                      limit 5
                   ) t
               ) ph on true
              where cp.collection_id = c.id
           ), '[]'::jsonb)
         )
    from public.collections c
    left join public.profiles pr on pr.id = c.user_id
   where c.slug = p_slug
     and (not c.hidden or c.user_id = auth.uid() or public.is_admin());
$$;
revoke all on function public.get_collection(text) from public;
grant execute on function public.get_collection(text) to anon, authenticated;
