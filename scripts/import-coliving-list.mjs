#!/usr/bin/env node
/**
 * Turns a list of colivings from a location export (scripts/data/colivings-worldwide.json, made by
 * scripts/convert-coliving-csv.mjs) into one idempotent SQL statement (run it in the Supabase SQL
 * editor or through the Supabase MCP). Unlike scripts/import-colivings.mjs (hand-researched,
 * upserts), this only adds what is missing and never changes places that exist already.
 *
 *   node scripts/import-coliving-list.mjs scripts/data/colivings-worldwide.json > /tmp/colivings.sql
 *   node scripts/import-coliving-list.mjs scripts/data/colivings-worldwide.json --matches > /tmp/m.sql   # only list duplicates
 *
 * A coliving counts as already on the map when a place within 2 km has the same name (once the
 * words "coliving", "hostel", ... are left out: one contains the other, or trigram similarity
 * ≥ 0.5), or the same website. The rest is added as a published coliving (season and non-guest
 * access unknown) in the nearest active city within MAX_CITY_KM; entries without such a city are
 * listed in the `skipped` column of the result. A slug that is taken gets the export id appended.
 *
 * The 2026-12-11 run (958 entries) went through staging tables instead, because the generated
 * statement is too large for one MCP call. The automatic match was reviewed by hand:
 *   - 174 entries were treated as already on the map, among them operator-level entries next to
 *     a house of the same operator (Colonies, Cohabs Brussels, Sharies, Tursi Greece) and
 *     operator buildings found under another name within 100 m (K9 Coliving, SOMOS Jaume Ferran,
 *     Palma Coliving Villa Armadans, Komune Living Bangsar South, U-CO, UnionSPACE Ekkamai).
 *   - Matches that were only a shared chain or street name were added anyway: the Aticco Living
 *     houses (vs. the Aticco coworkings), Vonder Shoreditch, UNCLE Manchester, Coliving Prague,
 *     Coliving Vilnius, Columbus Coliving, Roomrs Williamsburg, Stolas Garden, Neighbourgood
 *     Romney and Cape Quarter, Coliving Chingon Suites, Scape Sydney Central, and others.
 *   - Slugs were built from the name plus the slug of the assigned city (not the export's town
 *     field, which is often a region or truncated), with "-coliving" when the name lacks it.
 * 777 were added; 7 without a city within 40 km are an open task in /admin/tasks.
 */
import { readFileSync } from 'node:fs';

const MAX_CITY_KM = 40;
const args = process.argv.slice(2);
const MATCHES_ONLY = args.includes('--matches');
const file = args.find((a) => !a.startsWith('--'));
if (!file) throw new Error('Usage: import-coliving-list.mjs <list.json> [--matches]');

function slugify(input) {
  return input
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ß/g, 'ss')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
    .replace(/-+$/, '');
}

const entries = JSON.parse(readFileSync(file, 'utf8'));
const seen = new Set();
const items = entries.map((e) => {
  if (!Number.isFinite(e.lat) || !Number.isFinite(e.lng)) throw new Error(`${e.name}: no coordinates`);
  // The export's "city" is sometimes cut off ("ünchen") or a postcode: only use it when the
  // address names it as a word.
  const townOk = e.town && new RegExp(`(^|[\\s,])${e.town.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[\\s,])`, 'iu').test(e.address);
  const town = townOk ? slugify(e.town) : '';
  let slug = slugify(e.name) || `coliving-${e.source_id}`;
  // Add the town when the name lacks it (and the export's "city" is a town, not a postcode).
  if (town && /[a-z]{3}/.test(town) && !slug.includes(town)) slug = `${slug}-${town}`.slice(0, 80).replace(/-+$/, '');
  if (!/coliv|co-liv/.test(slug)) slug = `${slug}-coliving`;
  if (seen.has(slug)) slug = `${slug}-${e.source_id}`;
  if (seen.has(slug)) throw new Error(`Duplicate slug ${slug}`);
  seen.add(slug);
  return {
    slug,
    source_id: String(e.source_id),
    name: e.name.slice(0, 120),
    address: e.address,
    lat: e.lat,
    lng: e.lng,
    website: e.website ?? null,
    checked_on: e.checked_on,
  };
});

const json = JSON.stringify(items).replace(/'/g, "''");

/** The name without the words that only say what kind of place it is. */
const core = (col) => `btrim(regexp_replace(regexp_replace(lower(extensions.unaccent(${col})),
      '\\m(co[- ]?living|coliving|colive|co[- ]?working|coworking|hostel|hostels|residences?|pg|space|the|by|and|&)\\M', ' ', 'g'),
      '[^a-z0-9]+', ' ', 'g'))`;

const head = `with items as (
  select x.*, ${core('x.name')} as core
    from jsonb_to_recordset('${json}'::jsonb) as x(
      slug text, source_id text, name text, address text, lat double precision, lng double precision,
      website text, checked_on date
    )
),
matches as (
  select i.slug, i.name as listed, p.name as existing, p.category, p.slug as existing_slug,
         round(public.approx_distance_km(p.lat, p.lng, i.lat, i.lng)::numeric, 2) as km
    from items i
    join lateral (
      select p.* from public.places p
       where p.lat between i.lat - 0.02 and i.lat + 0.02
         and p.lng between i.lng - 0.03 and i.lng + 0.03
         and public.approx_distance_km(p.lat, p.lng, i.lat, i.lng) <= 2
         and (
           (i.website is not null and p.website = i.website)
           or (length(i.core) >= 4 and length(${core('p.name')}) >= 4 and (
                 ${core('p.name')} like '%' || i.core || '%'
                 or i.core like '%' || ${core('p.name')} || '%'
                 or extensions.similarity(${core('p.name')}, i.core) >= 0.5))
         )
       order by public.approx_distance_km(p.lat, p.lng, i.lat, i.lng)
       limit 1
    ) p on true
)`;

if (MATCHES_ONLY) {
  process.stdout.write(`${head}\nselect * from matches order by listed;\n`);
  process.exit(0);
}

process.stdout.write(`${head},
fresh as (
  select i.*,
         case when exists (select 1 from public.places p where p.slug = i.slug)
              then i.slug || '-' || i.source_id else i.slug end as free_slug
    from items i
   where not exists (select 1 from matches m where m.slug = i.slug)
),
located as (
  select f.*, c.id as city_id
    from fresh f
    left join lateral (
      select c.id from public.cities c
       where c.status = 'active'
         and c.lat between f.lat - 0.4 and f.lat + 0.4
         and c.lng between f.lng - 0.8 and f.lng + 0.8
         and public.approx_distance_km(c.lat, c.lng, f.lat, f.lng) <= ${MAX_CITY_KM}
       order by public.approx_distance_km(c.lat, c.lng, f.lat, f.lng)
       limit 1
    ) c on true
),
inserted as (
  insert into public.places (
    city_id, slug, name, category, status, source, address, lat, lng, website,
    season, non_guest_work, last_verified_at
  )
  select city_id, free_slug, name, 'coliving', 'published', 'admin', address, lat, lng, website,
         'unknown', 'unknown', checked_on
    from located
   where city_id is not null
  on conflict (slug) do nothing
  returning slug
)
select (select count(*) from items) as listed,
       (select count(*) from matches) as already_on_map,
       (select count(*) from inserted) as inserted,
       (select coalesce(json_agg(json_build_object('slug', l.slug, 'lat', l.lat, 'lng', l.lng)), '[]'::json)
          from located l where l.city_id is null) as skipped;
`);
