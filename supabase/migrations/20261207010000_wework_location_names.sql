-- A WeWork is never called just "WeWork": every location carries the building, street or
-- neighbourhood it is in ("WeWork Oskar-von-Miller-Ring 20", "WeWork Colony Square").
--   * The 75 places that were named only "WeWork" (or "Wework", "We Work") get the name of their
--     building (from the wework.com link) or their address; places without an address got it from
--     their coordinates (OpenStreetMap Nominatim, checked 2026-12-07). The names are locked so the
--     crawler keeps them.
--   * disambiguate_place_names() now names every OpenStreetMap WeWork after its location, even when
--     it is the only one in its city: street (with house number when needed), else the building
--     from its wework.com link, else the neighbourhood from its address tags, else the city.

with names(slug, name) as (
  values
    ('wework-amsterdam', 'WeWork Nieuwe Keizersgracht'),
    ('wework-atlanta', 'WeWork Colony Square'),
    ('wework-bangkok', 'WeWork Sukhumvit Soi 40'),
    ('wework-barcelona-521117980', 'WeWork Poblenou Fàbrica Pons'),
    ('wework-barcelona', 'WeWork Passeig de Gràcia'),
    ('wework-barcelona-6747028138', 'WeWork Carrer de Pallars'),
    ('wework-beijing', 'WeWork Longfusi'),
    ('wework-bengaluru-11626785029', 'WeWork Bellary Road Gangenahalli'),
    ('wework-bengaluru-13566150054', 'WeWork Vaishnavi Signature'),
    ('wework-bengaluru-1065216816', 'WeWork Chinnappanahalli'),
    ('wework-berlin', 'WeWork Dircksenstraße 3'),
    ('wework-bogota-875932355', 'WeWork Suba Carrera 59'),
    ('wework-boulder', 'WeWork 1715 28th Street'),
    ('wework-brussels', 'WeWork Rue du Commerce'),
    ('wework-chicago', 'WeWork 330 North Wabash Avenue'),
    ('wework-dallas', 'WeWork 1920 McKinney Avenue'),
    ('wework-detroit-13410045973', 'WeWork 1449 Woodward Avenue'),
    ('wework-edinburgh', 'WeWork 80 George Street'),
    ('wework-fort-worth', 'WeWork 5049 Edwards Ranch Road'),
    ('wework-frankfurt-am-main', 'WeWork Taunusanlage 8'),
    ('wework-fukuoka', 'WeWork Daimyo'),
    ('wework-fukuoka-13094770894', 'WeWork Tenjin Meiji-dori'),
    ('wework-fukuoka-13094770895', 'WeWork Nakasu'),
    ('wework-koln', 'WeWork Pilgrimstraße 6'),
    ('wework-kuala-lumpur', 'WeWork Mercu 2'),
    ('wework-lima', 'WeWork Jockey Plaza'),
    ('wework-london-7191073849', 'WeWork 40 Mitre Street'),
    ('wework-london', 'WeWork 5 Merchant Square'),
    ('wework-london-627894612', 'WeWork South Place'),
    ('wework-london-5641663533', 'WeWork Bishopsgate'),
    ('wework-medellin-854089043', 'WeWork El Poblado Calle 7D'),
    ('we-work-montpellier', 'We Work Avenue du Mas Argelliers'),
    ('wework-montreal', 'WeWork 1010 Sainte-Catherine Ouest'),
    ('wework-mumbai-11522234149', 'WeWork Malad West'),
    ('wework-mumbai', 'WeWork Bandra Kurla Complex'),
    ('wework-munich', 'WeWork Oskar-von-Miller-Ring 20'),
    ('wework-new-york-city-5235048038', 'WeWork 110 Wall Street'),
    ('wework-new-york-city-6791086295', 'WeWork 85 Broad Street'),
    ('wework-new-york-city-6573662340', 'WeWork Dock 72'),
    ('wework-new-york-city-7650105292', 'WeWork 36th Street Queens'),
    ('wework-new-york-city', 'WeWork 8 West 126th Street'),
    ('wework-osaka', 'WeWork Sonezakishinchi'),
    ('wework-paris-6621033977', 'WeWork Cœur Marais'),
    ('wework-paris', 'WeWork 40 rue du Colisée'),
    ('we-work-paris', 'WeWork 92 Champs-Élysées'),
    ('wework-paris-7995703446', 'WeWork Boulevard Haussmann'),
    ('wework-paris-11144335288', 'WeWork 4 rue Jules Lefebvre'),
    ('wework-philadelphia', 'WeWork 1900 Market Street'),
    ('wework-pune', 'WeWork Baner'),
    ('wework-rio-de-janeiro', 'WeWork Barra da Tijuca'),
    ('wework-san-diego', 'WeWork 600 B Street'),
    ('wework-san-francisco-11279873544', 'WeWork 180 Geary Street'),
    ('wework-san-francisco-4631909012', 'WeWork 1161 Mission Street'),
    ('wework-santiago', 'WeWork Apoquindo 5950'),
    ('wework-sendai', 'WeWork Tsutsujigaoka'),
    ('wework-seoul', 'WeWork Samseong'),
    ('wework-seoul-562011017', 'WeWork Seolleung'),
    ('wework-yeoksam-ii-seoul', 'WeWork Yeoksam II'),
    ('wework-shanghai', 'WeWork Middle Huaihai Road'),
    ('wework-shanghai-7418768873', 'WeWork Middle Fuxing Road'),
    ('wework-singapore-9611024039', 'WeWork 107 North Bridge Road'),
    ('wework-singapore-11136144009', 'WeWork China Square'),
    ('wework-sydney', 'WeWork 1 Sussex Street'),
    ('wework-tokyo', 'WeWork Kojimachi 2-chome'),
    ('wework-tokyo-11269005859', 'WeWork Kojimachi 5-chome'),
    ('wework-tokyo-12452551996', 'WeWork Shibuya Scramble Square'),
    ('wework-tokyo-11966070085', 'WeWork Daiwa Harumi'),
    ('wework-toronto', 'WeWork 1050 King Street West'),
    ('wework-warsaw-14026436423', 'WeWork Grzybowska 62'),
    ('wework-warsaw-14026436424', 'WeWork Grzybowska 60'),
    ('wework-warsaw', 'WeWork Prosta 20'),
    ('wework-warsaw-13998245901', 'WeWork Hotel Europejski'),
    ('wework-warsaw-13998252412', 'WeWork Krucza 50'),
    ('wework-washington-6081333410', 'WeWork The Apollo'),
    ('wework-yokohama', 'WeWork Minatomirai')
)
update public.places p
   set name = n.name,
       locked_fields = case when 'name' = any(p.locked_fields) then p.locked_fields else array_append(p.locked_fields, 'name') end
  from names n
 where p.slug = n.slug
   and p.name is distinct from n.name;

create or replace function public.disambiguate_place_names(p_city_id uuid default null)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
begin
  perform set_config('cosurfing.bulk', 'on', true);

  with cand as (
    select p.id,
           p.city_id,
           p.name,
           p.name_local,
           p.osm_tags ->> 'name' as osm_name,
           'name' = any(p.locked_fields) as locked,
           nullif(btrim(split_part(coalesce(p.address, ''), ',', 1)), '') as line1,
           nullif(btrim(initcap(replace(substring(
             coalesce(p.osm_tags ->> 'website', p.osm_tags ->> 'contact:website', p.website, '')
             from 'wework\.com/(?:[a-z]{2}-[A-Za-z]{2}/)?buildings/([a-z0-9]+(?:-[a-z0-9]+)*)--'
           ), '-', ' '))), '') as building,
           nullif(btrim(coalesce(
             p.osm_tags ->> 'addr:suburb', p.osm_tags ->> 'addr:neighbourhood',
             p.osm_tags ->> 'addr:quarter', p.osm_tags ->> 'addr:district'
           )), '') as area,
           ci.name as city_name
      from public.places p
      left join public.cities ci on ci.id = p.city_id
     where p.source = 'osm'
       and p.status <> 'archived'
       and (p_city_id is null or p.city_id = p_city_id)
  ),
  streets as (
    select c.*,
           nullif(
             btrim(
               regexp_replace(
                 regexp_replace(c.line1, '\s+\d+[[:alpha:]]?(\s*[-–/]\s*\d+[[:alpha:]]?)*$', ''),
                 '^\d+[[:alpha:]]?\s+', ''
               )
             ),
             ''
           ) as street
      from cand c
  ),
  raw_based as (
    select s.*,
           case
             when s.locked then s.name
             when s.name_local is null and nullif(btrim(s.osm_name), '') is not null then left(btrim(s.osm_name), 120)
             when s.line1 is not null and right(s.name, length(' – ' || s.line1)) = ' – ' || s.line1
               then left(s.name, length(s.name) - length(' – ' || s.line1))
             when s.street is not null and right(s.name, length(' – ' || s.street)) = ' – ' || s.street
               then left(s.name, length(s.name) - length(' – ' || s.street))
             else s.name
           end as raw_base
      from streets s
  ),
  based as (
    select r.*,
           (not r.locked and r.raw_base ~* '^\s*we ?work\s*$') as chain_only,
           case when not r.locked and r.raw_base ~* '^\s*we ?work\s*$' then 'WeWork' else r.raw_base end as base
      from raw_based r
  ),
  by_street as (
    select b.*,
           case
             when b.locked then b.name
             when b.street is not null
              and (b.chain_only or count(*) over (partition by b.city_id, lower(b.base)) > 1)
               then b.base || ' – ' || b.street
             when b.chain_only
               then b.base || ' – ' || coalesce(b.building, b.area, b.city_name, 'unknown location')
             else b.base
           end as cand1
      from based b
  ),
  final as (
    select y.*,
           case
             when y.locked then y.name
             when y.line1 is not null
              and y.line1 is distinct from y.street
              and y.street is not null
              and y.cand1 <> y.base
              and count(*) over (partition by y.city_id, lower(y.cand1)) > 1
               then y.base || ' – ' || y.line1
             else y.cand1
           end as new_name
      from by_street y
  ),
  changed as (
    update public.places p
       set name = left(f.new_name, 120)
      from final f
     where p.id = f.id
       and not f.locked
       and p.name is distinct from left(f.new_name, 120)
    returning 1
  )
  select count(*) into v_count from changed;

  perform set_config('cosurfing.bulk', 'off', true);
  return v_count;
end;
$$;

revoke all on function public.disambiguate_place_names(uuid) from public, anon, authenticated;

select public.disambiguate_place_names(null);
