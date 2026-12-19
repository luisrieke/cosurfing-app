// Reads a member's photo of a menu or price list and saves the prices it shows.
// Called by the database (public.request_menu_photo_read via pg_net) once a menu photo is approved.
// Runs in the background: long menus take longer to read than a synchronous function may run.
// The Supabase RPCs check the shared secret from Vault, so a call without it costs no model tokens.
// Model calls go through the Netlify AI Gateway, which injects ANTHROPIC_API_KEY / ANTHROPIC_BASE_URL.
import Anthropic from '@anthropic-ai/sdk';

const MODEL = 'claude-sonnet-5-5';

const SUPABASE_URL = (process.env.SUPABASE_URL || process.env.EXPO_PUBLIC_SUPABASE_URL || '').replace(/\/$/, '');
const SUPABASE_KEY = process.env.SUPABASE_ANON_KEY || process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || '';

const PROMPT = `This photo was uploaded as the menu or price list of "{place}", a {category}{city}.
Read every item with a price and call save_menu.
- Keep item names as written, in the menu's language. Put the menu heading an item is listed under in section.
- price is a number in the menu's currency, e.g. 3.5 for "3,50 €". Use a separate item for each size or variant with its own price and put the size in note (e.g. "0,4 l").
- currency is the ISO 4217 code of the prices; if the menu shows no symbol, use the currency of {country}.
- day_pass, week_pass, month_pass and meeting_room_hour are only for prices the menu lists for exactly that: one day, one week or one month of desk use, or one hour in a meeting room.
- price_range rates the place compared with similar places in {country}: 1 cheap, 2 average, 3 above average, 4 expensive. A regular coffee is a good guide.
- Set readable to false if the photo is not a menu or price list or you cannot read the prices with confidence.`;

const TOOL: Anthropic.Tool = {
  name: 'save_menu',
  description: 'Save the prices read from the menu.',
  input_schema: {
    type: 'object',
    properties: {
      readable: { type: 'boolean' },
      currency: { type: 'string', description: 'ISO 4217, e.g. EUR' },
      items: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            section: { type: ['string', 'null'] },
            name: { type: 'string' },
            price: { type: 'number' },
            note: { type: ['string', 'null'] },
          },
          required: ['name', 'price'],
        },
      },
      price_range: { type: 'integer', enum: [1, 2, 3, 4] },
      day_pass: { type: 'number' },
      week_pass: { type: 'number' },
      month_pass: { type: 'number' },
      meeting_room_hour: { type: 'number' },
    },
    required: ['readable', 'currency', 'items'],
  },
};

const PASS_KEYS = ['day_pass', 'week_pass', 'month_pass', 'meeting_room_hour'] as const;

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

const clean = (v: unknown, max: number): string | null => {
  const s = typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : '';
  return s ? s.slice(0, max) : null;
};

type Item = { section: string | null; name: string; price: number; note: string | null };

function toItems(input: unknown): Item[] {
  if (!Array.isArray(input)) return [];
  const out: Item[] = [];
  for (const raw of input.slice(0, 300)) {
    const r = (raw ?? {}) as Record<string, unknown>;
    const name = clean(r.name, 120);
    const price = typeof r.price === 'number' ? Math.round(r.price * 100) / 100 : NaN;
    if (!name || !Number.isFinite(price) || price < 0 || price > 100000) continue;
    out.push({ section: clean(r.section, 80), name, price, note: clean(r.note, 120) });
  }
  return out;
}

function toFacts(input: Record<string, unknown>, currency: string): Record<string, unknown> {
  const facts: Record<string, unknown> = {};
  if (typeof input.price_range === 'number' && [1, 2, 3, 4].includes(input.price_range)) facts.price_range = input.price_range;
  for (const key of PASS_KEYS) {
    const amount = input[key];
    if (typeof amount === 'number' && amount > 0 && amount <= 10000) facts[key] = { amount: Math.round(amount * 100) / 100, currency };
  }
  return facts;
}

type Photo = { path: string; place_name: string; category: string; city_name: string | null; country_name: string | null };

export default async (req: Request) => {
  if (!SUPABASE_URL || !SUPABASE_KEY) return;
  const secret = req.headers.get('x-hours-reader-secret') ?? '';
  const body = (await req.json().catch(() => ({}))) as { menu_id?: string };
  const menuId = body.menu_id ?? '';

  let photo: Photo | undefined;
  try {
    [photo] = await rpc<Photo[]>('menu_photo_to_read', { p_secret: secret, p_menu: menuId });
  } catch {
    return;
  }
  if (!photo) return;

  let currency: string | null = null;
  let items: Item[] | null = null;
  let facts: Record<string, unknown> = {};
  let error: string | null = null;
  try {
    const image = await fetch(`${SUPABASE_URL}/storage/v1/object/public/place-menus/${photo.path}`);
    if (!image.ok) throw new Error(`image ${image.status}`);
    const data = Buffer.from(await image.arrayBuffer()).toString('base64');
    const country = photo.country_name ?? 'the place’s country';
    const message = await new Anthropic().messages.create({
      model: MODEL,
      max_tokens: 16000,
      tools: [TOOL],
      tool_choice: { type: 'tool', name: 'save_menu' },
      messages: [
        {
          role: 'user',
          content: [
            { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data } },
            {
              type: 'text',
              text: PROMPT.replace('{place}', photo.place_name)
                .replace('{category}', photo.category)
                .replace('{city}', photo.city_name ? ` in ${photo.city_name}` : '')
                .replaceAll('{country}', country),
            },
          ],
        },
      ],
    });
    const call = message.content.find((c) => c.type === 'tool_use');
    if (call?.type !== 'tool_use') throw new Error('no save_menu call');
    const input = call.input as Record<string, unknown>;
    currency = typeof input.currency === 'string' && /^[A-Z]{3}$/.test(input.currency.trim()) ? input.currency.trim() : null;
    items = toItems(input.items);
    if (input.readable !== true) error = 'unreadable';
    else if (!currency) error = 'no_currency';
    else if (items.length === 0) error = 'no_prices';
    else facts = toFacts(input, currency);
  } catch (e) {
    error = `failed: ${e instanceof Error ? e.message : String(e)}`.slice(0, 300);
  }

  await rpc('save_menu_photo_reading', {
    p_secret: secret,
    p_menu: menuId,
    p_currency: currency,
    p_items: error ? null : items,
    p_facts: facts,
    p_error: error,
    p_model: MODEL,
  });
};

export const config = { path: '/api/read-menu-photo', method: 'POST', background: true };
