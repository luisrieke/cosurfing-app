// @ts-types="npm:@modelcontextprotocol/sdk@1.32.3/server/mcp"
import type { McpServer } from 'npm:@modelcontextprotocol/sdk@1.32.3/server/mcp.js';
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { z } from 'npm:zod@4.6.7';

const SITE_URL = 'https://cosurfing.app';
const CATEGORIES = ['coworking', 'cafe', 'library', 'coliving', 'active', 'hotel'] as const;
const DETAIL_COLUMNS =
  'id, slug, name, category, address, lat, lng, website, description, work_score, rating_avg, review_count, wifi, ' +
  'download_median_mbps, upload_median_mbps, speed_test_count, power_outlets, focus, calls, laptop_rules, price_level, ' +
  'day_pass_price_cents, access, access_note, non_guest_work, non_guest_note, min_stay, season_note, outdoor_seating, ' +
  'wheelchair, no_work_reason, hours, hours_note, opening_hours, last_verified_at, city:cities(name, country_name, slug, timezone)';

type Row = Record<string, unknown>;

/** An error whose text is meant for the assistant; anything else is logged and hidden. */
class ToolError extends Error {}

function must<T>(res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data;
}

async function run(work: () => Promise<unknown>) {
  try {
    return { content: [{ type: 'text' as const, text: JSON.stringify(await work()) }] };
  } catch (e) {
    if (!(e instanceof ToolError)) console.error('mcp tool', e instanceof Error ? e.message : e);
    const text = e instanceof ToolError ? e.message : 'Cosurfing could not answer this right now. Please try again.';
    return { content: [{ type: 'text' as const, text }], isError: true };
  }
}

/** Leaves out what nobody has filled in, so answers stay short. */
function compact(row: Row): Row {
  return Object.fromEntries(Object.entries(row).filter(([, v]) => v !== null && v !== undefined && v !== '' && v !== 'unknown'));
}

const clock = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

/** {"mo": [[540, 1200]]} (minutes since midnight) → {"mo": "09:00-20:00"} */
function readableHours(hours: unknown): Record<string, string> | null {
  if (!hours || typeof hours !== 'object') return null;
  return Object.fromEntries(
    ['mo', 'tu', 'we', 'th', 'fr', 'sa', 'su'].flatMap((day) => {
      const ranges = (hours as Record<string, unknown>)[day];
      if (!Array.isArray(ranges)) return [];
      const text = (ranges as [number, number][])
        .map(([from, to]) => (from === 0 && to === 1440 ? 'all day' : `${clock(from)}-${clock(to)}`))
        .join(', ');
      return [[day, text || 'closed']];
    }),
  );
}

function describePlace(p: Row): Row {
  const { id: _id, slug, hours, opening_hours, day_pass_price_cents, city, ...rest } = p;
  const c = city as { name: string; country_name: string; timezone: string | null } | null;
  return compact({
    ...rest,
    slug,
    url: `${SITE_URL}/place/${slug}`,
    city: c?.name,
    country: c?.country_name,
    timezone: c?.timezone,
    // The currency is not stored, so none is claimed here.
    day_pass_price: typeof day_pass_price_cents === 'number' ? day_pass_price_cents / 100 : null,
    opening_hours: readableHours(hours) ?? opening_hours,
  });
}

function distanceKm(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((bLat - aLat) * rad) / 2) ** 2 +
    Math.cos(aLat * rad) * Math.cos(bLat * rad) * Math.sin(((bLng - aLng) * rad) / 2) ** 2;
  return 12742 * Math.asin(Math.min(1, Math.sqrt(h)));
}

async function placeBySlug(db: SupabaseClient, slug: string): Promise<Row> {
  const place = must(await db.from('places').select(DETAIL_COLUMNS).eq('slug', slug).eq('status', 'published').maybeSingle());
  if (!place) throw new ToolError(`No place with the slug "${slug}". Use search_places to find the right one.`);
  return place as unknown as Row;
}

const slugInput = z.string().min(1).max(200).describe('The place slug from a search result, e.g. "station-f-paris"');

export function registerPublicTools(server: McpServer, db: SupabaseClient) {
  const readOnly = { readOnlyHint: true, openWorldHint: false };

  server.registerTool(
    'find_workspaces',
    {
      title: 'Find places to work',
      description:
        'Places to work in or near a city or a point, best work score (0-10) first, with Wi-Fi, power, prices and opening hours where known. ' +
        'Give either city or lat and lng.',
      inputSchema: {
        city: z.string().min(2).max(100).optional().describe('City name in any language, e.g. "Lisbon"'),
        lat: z.number().min(-90).max(90).optional(),
        lng: z.number().min(-180).max(180).optional(),
        radius_km: z.number().min(0.2).max(30).optional().describe('Default 8 for a city, 2 for a point'),
        categories: z.array(z.enum(CATEGORIES)).min(1).optional().describe('Default: all'),
        open_now: z.boolean().optional().describe('Only places known to be open now, in their local time'),
        work_now: z.boolean().optional().describe('Only places known to be open and to welcome laptops now'),
        limit: z.number().int().min(1).max(25).optional().describe('Default 10'),
      },
      annotations: readOnly,
    },
    (input) =>
      run(async () => {
        let center: { lat: number; lng: number };
        let near: string | undefined;
        if (input.lat !== undefined && input.lng !== undefined) {
          center = { lat: input.lat, lng: input.lng };
        } else if (input.city) {
          const [match] = must(await db.rpc('list_cities', { p_q: input.city, p_limit: 1 })) as Row[];
          if (!match) throw new ToolError(`Cosurfing does not know a city called "${input.city}".`);
          const city = must(await db.from('cities').select('lat, lng').eq('id', match.id as string).single()) as { lat: number; lng: number };
          center = city;
          near = `${match.name}, ${match.country_name}`;
        } else {
          throw new ToolError('Give a city, or both lat and lng.');
        }

        const radius = input.radius_km ?? (near ? 8 : 2);
        const dLat = radius / 111;
        const dLng = Math.min(180, radius / (111 * Math.max(0.01, Math.cos((center.lat * Math.PI) / 180))));
        const wrap = (lng: number) => ((((lng + 180) % 360) + 360) % 360) - 180;
        const rows = must(
          await db.rpc('get_places_in_bounds', {
            p_south: center.lat - dLat,
            p_north: center.lat + dLat,
            p_west: wrap(center.lng - dLng),
            p_east: wrap(center.lng + dLng),
            p_categories: input.categories ?? [...CATEGORIES],
            p_limit: 500,
            p_open_now: input.open_now ?? false,
            p_work_now: input.work_now ?? false,
          }),
        ) as { id: string; lat: number; lng: number; no_work_reason: string | null }[];
        const picked = rows
          .map((r) => ({ id: r.id, km: distanceKm(center.lat, center.lng, r.lat, r.lng), forbidden: r.no_work_reason !== null }))
          .filter((r) => r.km <= radius && !r.forbidden)
          .slice(0, input.limit ?? 10);
        if (picked.length === 0) return { near, radius_km: radius, places: [] };

        const details = must(await db.from('places').select(DETAIL_COLUMNS).in('id', picked.map((r) => r.id))) as unknown as Row[];
        const byId = new Map(details.map((d) => [d.id as string, d]));
        return {
          near,
          radius_km: radius,
          places: picked.flatMap((r) => {
            const d = byId.get(r.id);
            return d ? [{ ...describePlace(d), distance_km: Math.round(r.km * 10) / 10 }] : [];
          }),
        };
      }),
  );

  server.registerTool(
    'search_places',
    {
      title: 'Search places by name',
      description: 'Find places by name, optionally with the city, e.g. "Station F Paris". Tolerates typos.',
      inputSchema: {
        query: z.string().min(2).max(100),
        limit: z.number().int().min(1).max(25).optional().describe('Default 8'),
      },
      annotations: readOnly,
    },
    ({ query, limit }) =>
      run(async () => {
        const rows = must(await db.rpc('search_places', { p_q: query, p_limit: limit ?? 8 })) as Row[];
        return {
          places: rows.map(({ id: _id, city_slug: _citySlug, city_name, country_name, ...p }) =>
            compact({ ...p, city: city_name, country: country_name, url: `${SITE_URL}/place/${p.slug}` }),
          ),
        };
      }),
  );

  server.registerTool(
    'get_place',
    {
      title: 'Get place details',
      description: 'Everything Cosurfing knows about one place, including facts added by members (value formats vary by fact).',
      inputSchema: { slug: slugInput },
      annotations: readOnly,
    },
    ({ slug }) =>
      run(async () => {
        const place = await placeBySlug(db, slug);
        const facts = must(await db.rpc('get_place_facts', { p_place_id: place.id })) as Row[];
        return {
          ...describePlace(place),
          member_facts: facts.map((f) => ({ key: f.key, value: f.value, updated_at: f.updated_at })),
        };
      }),
  );

  server.registerTool(
    'search_cities',
    {
      title: 'Search and rank cities',
      description: 'Cities on Cosurfing with place counts, median Wi-Fi speed and city score. Without a query: the top cities.',
      inputSchema: {
        query: z.string().min(2).max(100).optional().describe('City, region or country'),
        sort: z.enum(['score', 'wifi', 'places', 'reviews', 'name']).optional().describe('Default score'),
        limit: z.number().int().min(1).max(25).optional().describe('Default 10'),
      },
      annotations: readOnly,
    },
    ({ query, sort, limit }) =>
      run(async () => {
        const rows = must(await db.rpc('list_cities', { p_q: query ?? null, p_sort: sort ?? 'score', p_limit: limit ?? 10 })) as Row[];
        return {
          cities: rows.map((c) =>
            compact({
              name: c.name,
              country: c.country_name,
              region: c.region,
              url: `${SITE_URL}/${c.slug}`,
              city_score: c.city_score,
              median_download_mbps: c.median_download_mbps,
              place_count: c.place_count,
              coworking_count: c.coworking_count,
              cafe_count: c.cafe_count,
              library_count: c.library_count,
              review_count: c.review_count,
            }),
          ),
        };
      }),
  );
}

/** `db` bypasses RLS here: every query must be limited to `userId`. */
export function registerPersonalTools(server: McpServer, db: SupabaseClient, userId: string) {
  server.registerTool(
    'list_saved_places',
    {
      title: 'List saved places',
      description: "The member's saved places, most recently saved first (at most 200).",
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    () =>
      run(async () => {
        const rows = must(
          await db
            .from('favorites')
            .select('created_at, place:places!inner(slug, name, category, address, work_score, city:cities(name, country_name))')
            .eq('user_id', userId)
            .eq('place.status', 'published')
            .order('created_at', { ascending: false })
            .limit(200),
        ) as unknown as { created_at: string; place: Row }[];
        return { places: rows.map((r) => ({ ...describePlace(r.place), saved_at: r.created_at })) };
      }),
  );

  server.registerTool(
    'list_trips',
    {
      title: 'List trips',
      description: "The member's past and upcoming trips, their own and those they joined, latest first.",
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    () =>
      run(async () => {
        const joined = must(await db.from('trip_members').select('trip_id').eq('user_id', userId).eq('status', 'accepted')) as { trip_id: string }[];
        const columns = 'id, name, region, country_name, starts_on, ends_on, note';
        const [own, others] = await Promise.all([
          db.from('trips').select(columns).eq('user_id', userId).order('starts_on', { ascending: false }).limit(200),
          db.from('trips').select(columns).in('id', joined.slice(0, 200).map((j) => j.trip_id)),
        ]);
        const trips = [
          ...(must(own) as Row[]).map((t) => ({ ...t, own: true })),
          ...(must(others) as Row[]).map((t) => ({ ...t, own: false })),
        ] as Row[];
        trips.sort((a, b) => String(b.starts_on).localeCompare(String(a.starts_on)));
        return { trips: trips.map(({ id: _id, country_name, ...t }) => compact({ ...t, country: country_name })) };
      }),
  );

  server.registerTool(
    'save_place',
    {
      title: 'Save a place',
      description: "Adds a place to the member's private saved places. Only when they ask for it.",
      inputSchema: { slug: slugInput },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    ({ slug }) =>
      run(async () => {
        const place = await placeBySlug(db, slug);
        const { error } = await db
          .from('favorites')
          .upsert({ user_id: userId, place_id: place.id }, { onConflict: 'user_id,place_id', ignoreDuplicates: true });
        if (error) throw new Error(error.message);
        return { saved: true, name: place.name, url: `${SITE_URL}/place/${slug}` };
      }),
  );

  server.registerTool(
    'remove_saved_place',
    {
      title: 'Remove a saved place',
      description: "Removes a place from the member's saved places. Only when they ask for it.",
      inputSchema: { slug: slugInput },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    ({ slug }) =>
      run(async () => {
        const place = await placeBySlug(db, slug);
        // Saved means "in at least one collection" in the app, so a place in a collection stays saved.
        const inCollections = must(
          await db
            .from('collection_places')
            .select('collection:collections!inner(title, user_id)')
            .eq('place_id', place.id as string)
            .eq('collection.user_id', userId),
        ) as unknown as { collection: { title: string } }[];
        if (inCollections.length > 0) {
          const titles = inCollections.map((c) => `"${c.collection.title}"`).join(', ');
          throw new ToolError(`This place is in the collection ${titles}. Remove it there first, on ${SITE_URL}/place/${slug}`);
        }
        const { error } = await db.from('favorites').delete().eq('user_id', userId).eq('place_id', place.id as string);
        if (error) throw new Error(error.message);
        return { saved: false, name: place.name };
      }),
  );
}
