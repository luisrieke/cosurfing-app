#!/usr/bin/env node
/**
 * Turns scripts/data/db-lounges.json (every DB Lounge of Deutsche Bahn, taken from
 * https://www.bahn.de/service/zug/db-lounge, geocoded with OpenStreetMap) into one idempotent SQL
 * statement (run it in the Supabase SQL editor or through the Supabase MCP).
 *
 *   node scripts/import-db-lounges.mjs > /tmp/db-lounges.sql
 *
 * DB Lounges are not a category of their own: they are coworking spaces with access "members",
 * because only travellers with a qualifying ticket, BahnCard 100 or BahnBonus status get in. Hours,
 * free Wi-Fi, laptop desks and outlets are as DB states them, so they are stored as venue facts.
 *
 * - A lounge that is on the map already (same slug, or the same OpenStreetMap object, e.g. crawled
 *   as a café) is updated in place and keeps its reviews and speed tests.
 * - The rest is added as a published place with source "admin" in the city named by `city_slug`,
 *   linked to its OpenStreetMap object when it has one so the crawler does not add a second pin.
 * - Every field set here is locked, so the city crawler no longer overwrites it (and an OSM place
 *   is no longer archived when it disappears from OpenStreetMap).
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WEBSITE = 'https://www.bahn.de/service/zug/db-lounge';
const DAYS = ['mo', 'tu', 'we', 'th', 'fr', 'sa', 'su'];
const DAY_NAMES = { Mo: 0, Tu: 1, We: 2, Th: 3, Fr: 4, Sa: 5, Su: 6 };
const ACCESS_NOTE =
  'Entry with a same-day 1st class DB Flexpreis ticket, a BahnCard 100 1st class, or BahnBonus status plus a same-day DB long-distance ticket. BahnCard 100 and status holders may bring one guest.';
const LOCKED = [
  'name', 'category', 'status', 'description', 'address', 'lat', 'lng', 'website', 'access', 'access_note',
  'opening_hours', 'hours', 'laptop_hours', 'wifi', 'internet_fee', 'power_outlets',
];

function minutes(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

/** Weekly schedule from the simple OSM opening_hours used in the data file (public holidays are skipped). */
function weeklyHours(text) {
  const hours = Object.fromEntries(DAYS.map((d) => [d, []]));
  for (const rule of text.split(';').map((r) => r.trim())) {
    const [days, range] = rule.split(' ');
    const [start, end] = range.split('-').map(minutes);
    for (const part of days.split(',')) {
      if (part === 'PH') continue;
      const [from, to = from] = part.split('-').map((d) => DAY_NAMES[d]);
      if (from === undefined || to === undefined) throw new Error(`Cannot read "${text}"`);
      for (let d = from; d <= to; d++) hours[DAYS[d]] = [[start, end]];
    }
  }
  return hours;
}

if (ACCESS_NOTE.length > 200) throw new Error('ACCESS_NOTE is longer than 200 characters');

const entries = JSON.parse(readFileSync(path.join(root, 'scripts/data/db-lounges.json'), 'utf8'));
const seen = new Set();
const items = entries.map((e) => {
  if (seen.has(e.slug)) throw new Error(`Duplicate slug ${e.slug}`);
  seen.add(e.slug);
  if (!Number.isFinite(e.lat) || !Number.isFinite(e.lng)) throw new Error(`${e.name}: no coordinates`);
  const premium = e.premium
    ? ' In the Premium area (BahnBonus Platinum, BahnCard 100 1st class, 1st class Flexpreis) drinks and a small snack are served at your seat.'
    : '';
  return {
    slug: e.slug,
    city_slug: e.city_slug,
    name: e.name,
    description: `Deutsche Bahn's lounge for 1st class and frequent travellers. ${e.location} Laptop desks, free Wi-Fi (network "DB Lounge"), plenty of outlets, departure screens and free hot and cold soft drinks.${premium}`,
    address: e.address,
    lat: e.lat,
    lng: e.lng,
    osm_type: e.osm_type ?? null,
    osm_id: e.osm_id ?? null,
    opening_hours: e.opening_hours,
    hours: weeklyHours(e.opening_hours),
    laptop_hours: Object.fromEntries(DAYS.map((d) => [d, { mode: 'all' }])),
  };
});

const json = JSON.stringify(items).replace(/'/g, "''");
const checkedOn = new Date().toISOString().slice(0, 10);
const locked = `array[${LOCKED.map((f) => `'${f}'`).join(', ')}]`;

process.stdout.write(`with items as (
  select * from jsonb_to_recordset('${json}'::jsonb) as x(
    slug text, city_slug text, name text, description text, address text, lat double precision,
    lng double precision, osm_type text, osm_id bigint, opening_hours text, hours jsonb, laptop_hours jsonb
  )
),
matched as (
  select distinct on (i.slug) i.slug, p.id
    from items i
    join public.places p
      on p.slug = i.slug or (i.osm_id is not null and p.osm_type = i.osm_type and p.osm_id = i.osm_id)
   order by i.slug, (p.slug = i.slug) desc
),
updated as (
  update public.places p
     set name = i.name,
         category = 'coworking',
         status = 'published',
         description = i.description,
         address = i.address,
         lat = i.lat,
         lng = i.lng,
         website = '${WEBSITE}',
         access = 'members',
         access_note = '${ACCESS_NOTE.replace(/'/g, "''")}',
         opening_hours = i.opening_hours,
         hours = i.hours,
         hours_source = 'venue',
         laptop_hours = i.laptop_hours,
         laptop_source = 'venue',
         wifi = 'yes',
         internet_fee = 'no',
         power_outlets = 'plenty',
         last_verified_at = date '${checkedOn}',
         locked_fields = array(select distinct unnest(p.locked_fields || ${locked}) order by 1)
    from items i
    join matched m on m.slug = i.slug
   where p.id = m.id
  returning p.slug
),
inserted as (
  insert into public.places (
    city_id, slug, name, category, status, source, description, address, lat, lng, website, access, access_note,
    opening_hours, hours, hours_source, laptop_hours, laptop_source, wifi, internet_fee, power_outlets,
    osm_type, osm_id, last_verified_at, locked_fields
  )
  select c.id, i.slug, i.name, 'coworking', 'published', 'admin', i.description, i.address, i.lat, i.lng,
         '${WEBSITE}', 'members', '${ACCESS_NOTE.replace(/'/g, "''")}',
         i.opening_hours, i.hours, 'venue', i.laptop_hours, 'venue', 'yes', 'no', 'plenty',
         case when i.osm_id is not null then i.osm_type end, i.osm_id, date '${checkedOn}', ${locked}
    from items i
    join public.cities c on c.slug = i.city_slug and c.status = 'active'
   where not exists (select 1 from matched m where m.slug = i.slug)
  on conflict (slug) do nothing
  returning slug
)
select (select coalesce(json_agg(u.slug order by u.slug), '[]'::json) from updated u) as updated,
       (select coalesce(json_agg(n.slug order by n.slug), '[]'::json) from inserted n) as inserted,
       (select coalesce(json_agg(i.slug), '[]'::json) from items i
         where not exists (select 1 from public.cities c where c.slug = i.city_slug and c.status = 'active')) as no_city;
`);
