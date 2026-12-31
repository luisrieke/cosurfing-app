// Reads a member's photo of an opening hours sign and saves the weekly hours it shows.
// Called by the database (public.request_hours_photo_read via pg_net) once an hours photo is approved.
// The Supabase RPCs check the shared secret from Vault, so a call without it costs no model tokens.
// Model calls go through the Netlify AI Gateway, which injects ANTHROPIC_API_KEY / ANTHROPIC_BASE_URL.
import Anthropic from '@anthropic-ai/sdk';

const MODEL = 'claude-sonnet-5-5';
const DAYS = ['mo', 'tu', 'we', 'th', 'fr', 'sa', 'su'] as const;
type Day = (typeof DAYS)[number];

const SUPABASE_URL = (process.env.SUPABASE_URL || process.env.EXPO_PUBLIC_SUPABASE_URL || '').replace(/\/$/, '');
const SUPABASE_KEY = process.env.SUPABASE_ANON_KEY || process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || '';

const PROMPT = `This photo was uploaded as the opening hours sign of "{place}"{city}.
Read the regular weekly opening hours shown on it and call save_hours.
- Times are 24-hour HH:MM in the place's local time. "8h30" is 08:30, "jusqu'à 15h" means it closes at 15:00 that day.
- A day with a lunch break has two ranges. A range that closes after midnight ends at the closing time (e.g. 20:00-02:00).
- Days the sign does not list are closed. Ignore holidays, seasonal or one-off exceptions.
- Set real_photo to true only if this is a camera photo of a physical sign, door, window, menu or similar at the place. Set it to false for a screenshot or a photo of a screen (Google Maps, a website, an app, a chat) and for digital graphics. Judge this separately: still read the hours from a screenshot.
- Set readable to false if the photo does not show the regular weekly hours or you cannot read them with confidence.`;

const TOOL: Anthropic.Tool = {
  name: 'save_hours',
  description: 'Save the regular weekly opening hours read from the sign.',
  input_schema: {
    type: 'object',
    properties: {
      real_photo: { type: 'boolean' },
      readable: { type: 'boolean' },
      ...Object.fromEntries(
        DAYS.map((d) => [d, { type: 'array', items: { type: 'string', description: 'HH:MM-HH:MM' } }]),
      ),
    },
    required: ['real_photo', 'readable', ...DAYS],
  },
};

async function rpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${name}: ${res.status} ${text.slice(0, 200)}`);
  return (text ? JSON.parse(text) : null) as T;
}

function minutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

/** Week in the places.hours shape; null when a range is not a valid time. */
function toWeek(input: Record<string, unknown>): Record<Day, [number, number][]> | null {
  const week = {} as Record<Day, [number, number][]>;
  for (const d of DAYS) {
    const ranges = Array.isArray(input[d]) ? (input[d] as unknown[]) : [];
    week[d] = [];
    for (const r of ranges) {
      const m = typeof r === 'string' ? /^(\d{2}:\d{2})-(\d{2}:\d{2})$/.exec(r.trim()) : null;
      if (!m) return null;
      const start = minutes(m[1]!);
      let end = minutes(m[2]!);
      if (start >= 1440 || end > 1440) return null;
      if (end <= start) end += 1440;
      week[d].push([start, end]);
    }
    week[d].sort((a, b) => a[0] - b[0]);
  }
  return week;
}

type Photo = { path: string; place_name: string; city_name: string | null };

export default async (req: Request) => {
  if (!SUPABASE_URL || !SUPABASE_KEY) return Response.json({ error: 'supabase_not_configured' }, { status: 500 });
  const secret = req.headers.get('x-hours-reader-secret') ?? '';
  const body = (await req.json().catch(() => ({}))) as { menu_id?: string };
  const menuId = body.menu_id ?? '';

  let photo: Photo | undefined;
  try {
    [photo] = await rpc<Photo[]>('hours_photo_to_read', { p_secret: secret, p_menu: menuId });
  } catch {
    return Response.json({ error: 'forbidden' }, { status: 403 });
  }
  if (!photo) return Response.json({ skipped: true });

  let hours: Record<Day, [number, number][]> | null = null;
  let error: string | null = null;
  // Only real photos are shown on the place page; null (not known) counts as not real.
  let realPhoto: boolean | null = null;
  try {
    const image = await fetch(`${SUPABASE_URL}/storage/v1/object/public/place-menus/${photo.path}`);
    if (!image.ok) throw new Error(`image ${image.status}`);
    const data = Buffer.from(await image.arrayBuffer()).toString('base64');
    const message = await new Anthropic().messages.create({
      model: MODEL,
      max_tokens: 1024,
      tools: [TOOL],
      messages: [
        {
          role: 'user',
          content: [
            { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data } },
            {
              type: 'text',
              text: PROMPT.replace('{place}', photo.place_name).replace('{city}', photo.city_name ? ` in ${photo.city_name}` : ''),
            },
          ],
        },
      ],
    });
    const call = message.content.find((c) => c.type === 'tool_use');
    if (call?.type !== 'tool_use') throw new Error('no save_hours call');
    const input = call.input as Record<string, unknown>;
    if (typeof input.real_photo === 'boolean') realPhoto = input.real_photo;
    if (input.readable !== true) error = 'unreadable';
    else if (!(hours = toWeek(input))) error = 'invalid_times';
    else if (DAYS.every((d) => hours![d].length === 0)) {
      hours = null;
      error = 'no_open_days';
    }
  } catch (e) {
    error = `failed: ${e instanceof Error ? e.message : String(e)}`.slice(0, 300);
  }

  await rpc('save_hours_photo_reading', { p_secret: secret, p_menu: menuId, p_hours: hours, p_error: error, p_model: MODEL, p_real_photo: realPhoto });
  return Response.json({ hours, error, realPhoto });
};

export const config = { path: '/api/read-hours-photo', method: 'POST' };
