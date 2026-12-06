#!/usr/bin/env node
/**
 * Turns scripts/data/transit-workspaces.json into one idempotent SQL statement (run it in the Supabase
 * SQL editor or through the Supabase MCP).
 *
 *   node scripts/import-transit-workspaces.mjs > /tmp/transit-workspaces.sql
 *   node scripts/import-transit-workspaces.mjs --only obb-lounge-wien-hbf > /tmp/one.sql   # some entries only
 *
 * The data file is the counterpart of the DB Lounges outside Germany and at airports, researched by hand
 * from each operator's own pages (every entry keeps the pages it was checked on in `sources`, and what
 * they do not confirm in `unverified`):
 *   kind "rail"     railway lounges (ÖBB, ČD, SJ, DSB, MÁV, SNCF, Eurostar, Trenitalia, Italo, Renfe,
 *                   LNER, Avanti, GWR, Amtrak, VIA Rail, ...) and coworking spaces inside stations
 *   kind "airport"  coworking spaces, work pods and bookable work suites at airports (no ordinary
 *                   waiting lounges)
 * They are coworking spaces whose `access` says how to get in: "members" for lounges that need an
 * eligible ticket or status, "registration" for spaces anyone can book, "open" for free work areas.
 *
 * - A place that is on the map already (same slug, or the same OpenStreetMap object, e.g. crawled as
 *   "FrecciaLounge") is updated in place and keeps its reviews and speed tests.
 * - The rest is added as a published place with source "admin" in the city named by `city_slug`,
 *   linked to its OpenStreetMap object when it has one so the crawler does not add a second pin.
 * - Every field set here is locked, so the city crawler no longer overwrites it.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DAYS = ['mo', 'tu', 'we', 'th', 'fr', 'sa', 'su'];
const DAY_NAMES = { Mo: 0, Tu: 1, We: 2, Th: 3, Fr: 4, Sa: 5, Su: 6 };
const KINDS = new Set(['rail', 'airport']);
const ACCESS = new Set(['open', 'registration', 'members']);
const WIFI = new Set(['yes', 'no', 'unknown']);
const OUTLETS = new Set(['plenty', 'some', 'none', 'unknown']);
const LOCKED = [
  'name', 'category', 'status', 'description', 'address', 'lat', 'lng', 'website', 'access', 'access_note',
  'opening_hours', 'hours', 'laptop_hours', 'wifi', 'power_outlets',
];

function minutes(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

/**
 * Weekly schedule from the simple OSM opening_hours used in the data file: "Mo-Fr 06:00-22:00; Sa,Su,PH 07:00-21:00",
 * one time range per rule (public holidays are skipped).
 */
function weeklyHours(text) {
  const hours = Object.fromEntries(DAYS.map((d) => [d, []]));
  for (const rule of text.split(';').map((r) => r.trim())) {
    const [days, range, extra] = rule.split(' ');
    if (!range || extra) throw new Error(`Cannot read "${text}"`);
    const [start, end] = range.split('-').map(minutes);
    if (!(start >= 0 && start < 1440 && end > start && end <= 1440)) throw new Error(`Bad range in "${text}"`);
    for (const part of days.split(',')) {
      if (part === 'PH') continue;
      const [from, to = from] = part.split('-').map((d) => DAY_NAMES[d]);
      if (from === undefined || to === undefined) throw new Error(`Cannot read "${text}"`);
      for (let d = from; d <= to; d++) hours[DAYS[d]] = [[start, end]];
    }
  }
  return hours;
}

const args = process.argv.slice(2);
const onlyArg = args.indexOf('--only');
const only = onlyArg >= 0 ? new Set(args[onlyArg + 1].split(',')) : null;

const entries = JSON.parse(readFileSync(path.join(root, 'scripts/data/transit-workspaces.json'), 'utf8')).filter(
  (e) => !only || only.has(e.slug),
);
if (only && entries.length === 0) throw new Error('--only matches no entry');
const seen = new Set();
const items = entries.map((e) => {
  if (seen.has(e.slug)) throw new Error(`Duplicate slug ${e.slug}`);
  seen.add(e.slug);
  if (!e.city_slug) throw new Error(`${e.slug}: no city_slug`);
  if (!KINDS.has(e.kind)) throw new Error(`${e.slug}: bad kind`);
  if (!ACCESS.has(e.access)) throw new Error(`${e.slug}: bad access value`);
  if (!WIFI.has(e.wifi) || !OUTLETS.has(e.power_outlets)) throw new Error(`${e.slug}: bad wifi or power_outlets value`);
  if (!Number.isFinite(e.lat) || !Number.isFinite(e.lng)) throw new Error(`${e.slug}: no coordinates`);
  if (!e.access_note || e.access_note.length > 200) throw new Error(`${e.slug}: access_note missing or longer than 200 characters`);
  const hours = e.opening_hours ? weeklyHours(e.opening_hours) : null;
  return {
    slug: e.slug,
    city_slug: e.city_slug,
    name: e.name.slice(0, 120),
    description: [e.description, e.location].filter(Boolean).join(' '),
    address: e.address,
    lat: e.lat,
    lng: e.lng,
    osm_type: e.osm_id ? e.osm_type : null,
    osm_id: e.osm_id ?? null,
    website: e.website,
    access: e.access,
    access_note: e.access_note,
    opening_hours: e.opening_hours ?? null,
    hours,
    laptop_hours: hours ? Object.fromEntries(DAYS.map((d) => [d, { mode: 'all' }])) : null,
    wifi: e.wifi,
    power_outlets: e.power_outlets,
    checked_on: e.checked_on,
  };
});

const json = JSON.stringify(items).replace(/'/g, "''");
const locked = `array[${LOCKED.map((f) => `'${f}'`).join(', ')}]`;

process.stdout.write(`with items as (
  select * from jsonb_to_recordset('${json}'::jsonb) as x(
    slug text, city_slug text, name text, description text, address text, lat double precision,
    lng double precision, osm_type text, osm_id bigint, website text, access text, access_note text,
    opening_hours text, hours jsonb, laptop_hours jsonb, wifi text, power_outlets text, checked_on date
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
         website = i.website,
         access = i.access,
         access_note = i.access_note,
         opening_hours = i.opening_hours,
         hours = i.hours,
         hours_source = case when i.hours is not null then 'venue' end,
         laptop_hours = i.laptop_hours,
         laptop_source = case when i.laptop_hours is not null then 'venue' end,
         wifi = i.wifi,
         power_outlets = i.power_outlets,
         last_verified_at = i.checked_on,
         locked_fields = array(select distinct unnest(p.locked_fields || ${locked}) order by 1)
    from items i
    join matched m on m.slug = i.slug
   where p.id = m.id
  returning p.slug
),
inserted as (
  insert into public.places (
    city_id, slug, name, category, status, source, description, address, lat, lng, website, access, access_note,
    opening_hours, hours, hours_source, laptop_hours, laptop_source, wifi, power_outlets,
    osm_type, osm_id, last_verified_at, locked_fields
  )
  select c.id, i.slug, i.name, 'coworking', 'published', 'admin', i.description, i.address, i.lat, i.lng,
         i.website, i.access, i.access_note,
         i.opening_hours, i.hours, case when i.hours is not null then 'venue' end,
         i.laptop_hours, case when i.laptop_hours is not null then 'venue' end, i.wifi, i.power_outlets,
         i.osm_type, i.osm_id, i.checked_on, ${locked}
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
