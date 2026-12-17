-- Compact cards for a list of places: the map's "places in view" sidebar and the Saved page.
-- Returns published places only, in the order of p_place_ids, at most 100 per call.
create or replace function public.get_place_cards(p_place_ids uuid[])
returns table (
  id uuid,
  slug text,
  name text,
  category text,
  address text,
  lat double precision,
  lng double precision,
  work_score numeric,
  review_count integer,
  rating_avg numeric,
  wifi text,
  internet_fee text,
  power_outlets text,
  calls text,
  outdoor_seating text,
  download_median_mbps numeric,
  city_slug text,
  city_name text,
  timezone text,
  hours jsonb,
  laptop_hours jsonb,
  laptop_source text,
  no_work_reason text,
  cover_preview_path text,
  cover_full_path text
)
language sql
stable
security definer
set search_path = public
as $$
  select p.id, p.slug, p.name, p.category, p.address, p.lat, p.lng, p.work_score, p.review_count, p.rating_avg,
         p.wifi, p.internet_fee, p.power_outlets, p.calls, p.outdoor_seating, p.download_median_mbps,
         c.slug, c.name, c.timezone, p.hours, p.laptop_hours, p.laptop_source, p.no_work_reason,
         ph.preview_path,
         case when p.category <> 'cafe' or public.is_plus() or public.is_admin() then ph.full_path end
    from unnest((p_place_ids)[1:100]) with ordinality as ids(place_id, ord)
    join public.places p on p.id = ids.place_id and p.status = 'published'
    left join public.cities c on c.id = p.city_id
    left join lateral (
      select x.preview_path, x.full_path from public.place_photos x
       where x.place_id = p.id and x.status = 'approved'
       order by x.stars desc, x.sort_order asc, x.created_at asc limit 1
    ) ph on true
   order by ids.ord;
$$;

revoke all on function public.get_place_cards(uuid[]) from public;
grant execute on function public.get_place_cards(uuid[]) to anon, authenticated;
