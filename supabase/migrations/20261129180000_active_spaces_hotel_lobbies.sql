-- Two more kinds of places to work: active spaces (climbing and bouldering gyms and other sports
-- venues with room to work between sessions) and hotel lobbies (hotels and hostels whose lobby or
-- common areas welcome laptops). Unlike colivings both are drop-in places to work, so they count
-- towards the city's place count, city score and median Wi-Fi like coworkings, cafés and libraries.
-- `non_guest_work` now also says whether you can work there without a climbing ticket or membership
-- (active) or without a room booking (hotel). Keep in sync with src/lib/types.ts.

alter table public.places drop constraint if exists places_category_check;
alter table public.places add constraint places_category_check
  check (category in ('coworking', 'cafe', 'library', 'coliving', 'active', 'hotel'));

alter table public.place_suggestions drop constraint if exists place_suggestions_category_check;
alter table public.place_suggestions add constraint place_suggestions_category_check
  check (category in ('coworking', 'cafe', 'library', 'coliving', 'active', 'hotel'));

-- Places published by the discovery pipeline (supabase/functions/discover-places, verify-places).
-- A source of their own keeps the city crawler from archiving them: it only archives 'osm' places.
alter table public.places drop constraint if exists places_source_check;
alter table public.places add constraint places_source_check
  check (source in ('osm', 'user', 'admin', 'discovery'));

alter table public.cities
  add column if not exists active_count integer not null default 0,
  add column if not exists hotel_count integer not null default 0;

create or replace function public.refresh_city_stats(p_city uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.cities c
     set place_count = s.total,
         coworking_count = s.coworking,
         cafe_count = s.cafe,
         library_count = s.library,
         coliving_count = s.coliving,
         active_count = s.active,
         hotel_count = s.hotel,
         review_count = s.reviews,
         speed_test_count = s.tests,
         median_download_mbps = s.median_down,
         top_score = s.top,
         city_score = s.city_score
    from (
      select count(*) filter (where category <> 'coliving')::int as total,
             count(*) filter (where category = 'coworking')::int as coworking,
             count(*) filter (where category = 'cafe')::int as cafe,
             count(*) filter (where category = 'library')::int as library,
             count(*) filter (where category = 'coliving')::int as coliving,
             count(*) filter (where category = 'active')::int as active,
             count(*) filter (where category = 'hotel')::int as hotel,
             coalesce(sum(review_count) filter (where category <> 'coliving'), 0)::int as reviews,
             coalesce(sum(speed_test_count) filter (where category <> 'coliving'), 0)::int as tests,
             round((percentile_cont(0.5) within group (order by download_median_mbps)
               filter (where download_median_mbps is not null and category <> 'coliving'))::numeric, 1) as median_down,
             max(work_score) filter (where category <> 'coliving') as top,
             (
               select case when count(*) = 0 then null else round(sum(t.work_score) / 10, 2) end
               from (
                 select p2.work_score from public.places p2
                 where p2.city_id = p_city and p2.status = 'published' and p2.category <> 'coliving'
                 order by p2.work_score desc
                 limit 10
               ) t
             ) as city_score
      from public.places
      where city_id = p_city and status = 'published'
    ) s
   where c.id = p_city;
end;
$$;

-- Without a stated policy: you can work in an active space or a hotel lobby when the venue says
-- people who do not climb or stay there are welcome ('open'), not when it says they are not.
create or replace function public.default_place_access(p_category text, p_name text, p_non_guest_work text)
returns text
language sql
immutable
set search_path = public
as $$
  select case
    when p_category in ('cafe', 'library') then 'open'
    when p_category = 'coworking' then
      case when coalesce(p_name, '') ~* '^(we ?work|design offices|die macherei|regus|mindspace|industrious|techspace)(\W|$)'
           then 'members' else 'registration' end
    when p_category = 'coliving' then case when p_non_guest_work = 'yes' then 'registration' else 'members' end
    when p_category in ('active', 'hotel') then
      case p_non_guest_work when 'yes' then 'open' when 'no' then 'members' else 'unknown' end
    else 'unknown'
  end;
$$;

-- City ranking pages for the new categories (/paris/active-spaces, /paris/hotel-lobbies).
create or replace function public.get_sitemap(p_page integer default null, p_page_size integer default 40000)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select case
    when p_page is null then jsonb_build_object(
      'cities', (
        select coalesce(jsonb_agg(jsonb_build_object(
                 's', c.slug, 'u', c.crawled_at,
                 'cafe', c.cafe_count, 'coworking', c.coworking_count, 'coliving', c.coliving_count,
                 'active', c.active_count, 'hotel', c.hotel_count
               ) order by c.population desc nulls last), '[]'::jsonb)
          from public.cities c
         where c.status = 'active' and c.place_count + c.coliving_count > 0
      ),
      'place_pages', (
        select ceil(count(*)::numeric / greatest(p_page_size, 1))::integer
          from public.places p
          join public.cities c on c.id = p.city_id
         where p.status = 'published' and c.status = 'active'
      )
    )
    else (
      select coalesce(jsonb_agg(jsonb_build_object('s', x.slug, 'u', x.updated_at) order by x.slug), '[]'::jsonb)
        from (
          select p.slug, p.updated_at
            from public.places p
            join public.cities c on c.id = p.city_id
           where p.status = 'published' and c.status = 'active'
           order by p.slug
           limit greatest(p_page_size, 1)
          offset greatest(p_page, 0) * greatest(p_page_size, 1)
        ) x
    )
  end;
$$;
