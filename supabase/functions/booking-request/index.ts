// Tally webhook for the request forms that reach a venue through Cosurfing:
// - "Check availability" (AVAILABILITY_FORM_ID), shown on every coworking page: the request goes to the
//   venue's email address (place_contacts, from its website) with the guest as reply-to and a note that
//   it came through https://cosurfing.app/. Luis gets a copy that says whether it was forwarded.
// - "Platz anfragen über Cosurfing" (older per-venue forms): only venues that opted in get the email;
//   they need a venue offer whose booking_url is that form. Everything else goes to Luis only.
// Deployed with verify_jwt = false (Tally sends no Supabase JWT); authenticity is established by the
// Tally-Signature header: HMAC-SHA256 of the raw body with TALLY_SIGNING_SECRET or the vault secret
// 'tally_signing_secret' (read through public.tally_signing_secret()).
// Spam guard: a guest email reaches at most GUEST_DAILY_LIMIT venues a day and a venue gets at most
// PLACE_DAILY_LIMIT requests a day; requests over the limit go to Luis only.

import { createClient } from 'npm:@supabase/supabase-js@2';

import { sendEmail } from '../_shared/email.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const ENV_SECRET = Deno.env.get('TALLY_SIGNING_SECRET') ?? '';
const SITE_URL = (Deno.env.get('SITE_URL') ?? 'https://cosurfing.app').replace(/\/$/, '');
const COPY_TO = Deno.env.get('BOOKING_COPY_TO')?.trim() || 'luis@cosurfing.app';
const AVAILABILITY_FORM_ID = Deno.env.get('AVAILABILITY_FORM_ID')?.trim() || 'WJoVja';
const GUEST_DAILY_LIMIT = 5;
const PLACE_DAILY_LIMIT = 10;
const GERMAN_COUNTRIES = new Set(['DE', 'AT', 'CH', 'LI']);

interface TallyField {
  key: string;
  label: string | null;
  type: string;
  value: unknown;
  options?: { id: string; text: string }[];
}

interface TallyPayload {
  eventType?: string;
  data?: { submissionId?: string; responseId?: string; formId?: string; fields?: TallyField[] };
}

const sb = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false } });

let vaultSecret: string | null | undefined;
async function signingSecrets(): Promise<string[]> {
  if (vaultSecret === undefined) {
    const { data } = await sb.rpc('tally_signing_secret');
    vaultSecret = typeof data === 'string' && data ? data : null;
  }
  return [ENV_SECRET, vaultSecret ?? ''].filter(Boolean);
}

async function hmac(secret: string, body: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body)));
  return btoa(String.fromCharCode(...mac));
}

function sameString(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function validSignature(body: string, header: string | null): Promise<boolean> {
  if (!header) return false;
  for (const secret of await signingSecrets()) {
    if (sameString(await hmac(secret, body), header)) return true;
  }
  return false;
}

function fieldText(f: TallyField): string {
  const v = f.value;
  if (v == null) return '';
  if (Array.isArray(v)) {
    return v
      .map((x) => f.options?.find((o) => o.id === x)?.text ?? String(x))
      .filter(Boolean)
      .join(', ');
  }
  return String(v).trim();
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function formatDate(iso: string, german: boolean): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return iso;
  return german ? `${m[3]}.${m[2]}.${m[1]}` : `${m[1]}-${m[2]}-${m[3]}`;
}

function isEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value) && value.length <= 254;
}

function ok(body: Record<string, unknown> = { ok: true }, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

// Answers of the availability form, translated for German-speaking venues.
const DE_ANSWERS: Record<string, string> = {
  'Day pass': 'Tagespass',
  'Flex desk': 'Flexibler Arbeitsplatz',
  'Fixed desk': 'Fester Arbeitsplatz',
  'Private office': 'Privatbüro',
  'Meeting room': 'Meetingraum',
  'Not sure yet': 'Noch offen',
  '1 day': '1 Tag',
  'A few days': 'Ein paar Tage',
  '1 week': '1 Woche',
  '1 month': '1 Monat',
  '3 months': '3 Monate',
  '6 months or longer': '6 Monate oder länger',
};

const COPY = {
  de: {
    labels: { name: 'Name', email: 'E-Mail', phone: 'Telefon', plan: 'Gesucht', date: 'Ab', duration: 'Dauer', people: 'Personen', message: 'Nachricht' },
    kicker: 'Anfrage über Cosurfing',
    hello: (venue: string) => `Hallo ${venue}-Team,`,
    intro: 'über Cosurfing kam eine neue Anfrage für einen Platz bei euch:',
    reply: (guest: string) => `Bitte antwortet direkt an ${guest} (einfach auf diese E-Mail antworten), ob etwas frei ist.`,
    via: (site: string) => `Diese Anfrage kam über ${site}/ – die Plattform, auf der Remote Worker Coworking Spaces und Cafés zum Arbeiten finden. Für euch ist das kostenlos.`,
    bye: 'Viele Grüße',
    subject: (guest: string, when: string) => `Anfrage über Cosurfing: ${guest} – ${when}`,
    noDate: 'ohne Datum',
  },
  en: {
    labels: { name: 'Name', email: 'Email', phone: 'Phone', plan: 'Looking for', date: 'From', duration: 'Duration', people: 'People', message: 'Message' },
    kicker: 'Request via Cosurfing',
    hello: (venue: string) => `Hello ${venue} team,`,
    intro: 'a new request for a space at your place came in through Cosurfing:',
    reply: (guest: string) => `Please reply to ${guest} directly (just answer this email) to let them know whether you have space.`,
    via: (site: string) => `This request was sent via ${site}/, where remote workers find coworking spaces and cafés to work from. It is free for you.`,
    bye: 'Best regards',
    subject: (guest: string, when: string) => `Request via Cosurfing: ${guest} – ${when}`,
    noDate: 'no date',
  },
};

Deno.serve(async (req) => {
  if (req.method !== 'POST') return ok({ error: 'method_not_allowed' }, 405);

  const raw = await req.text();
  if (!(await validSignature(raw, req.headers.get('tally-signature')))) return ok({ error: 'bad_signature' }, 401);

  let payload: TallyPayload;
  try {
    payload = JSON.parse(raw);
  } catch {
    return ok({ error: 'bad_json' }, 400);
  }
  if (payload.eventType !== 'FORM_RESPONSE' || !payload.data?.fields) return ok({ ignored: true });

  const fields = payload.data.fields;
  // Hidden fields carry their name as label; visible questions are matched by label prefix.
  const get = (...labels: string[]) => {
    const f = fields.find((x) => labels.some((l) => (x.label ?? '').toLowerCase().startsWith(l.toLowerCase())));
    return f ? fieldText(f) : '';
  };

  const formId = payload.data.formId ?? '';
  const availability = formId === AVAILABILITY_FORM_ID;
  const placeId = get('place_id');
  const name = get('Your name', 'Name', 'Dein Name').slice(0, 120);
  const email = get('Your email', 'E-Mail').slice(0, 254);
  const phone = get('Phone', 'Telefon').slice(0, 40);
  const plan = get('What are you looking for').slice(0, 60);
  const date = get('Start date', 'Datum', 'Wann');
  const duration = get('How long', 'Wie lange').slice(0, 60);
  const people = get('How many people', 'Personen', 'Wie viele').slice(0, 20);
  const message = get('Message', 'Nachricht').slice(0, 2000);
  const submissionId = payload.data.submissionId ?? payload.data.responseId ?? crypto.randomUUID();

  if (!placeId || !name || !isEmail(email)) return ok({ error: 'missing_fields' }, 422);

  const { data: place } = await sb
    .from('places')
    .select('id, slug, name, status, category, cities(country_code), place_contacts(email), place_venue_offers(booking_url)')
    .eq('id', placeId)
    .maybeSingle();
  if (!place || place.status !== 'published') return ok({ error: 'unknown_place' }, 404);

  const one = <T>(v: T | T[] | null): T | null => (Array.isArray(v) ? (v[0] ?? null) : v);
  const venueEmail = one(place.place_contacts as unknown as { email: string | null } | null)?.email ?? null;
  const country = one(place.cities as unknown as { country_code: string | null } | null)?.country_code ?? '';
  const offers = (place.place_venue_offers ?? []) as { booking_url: string | null }[];
  const optedIn = Boolean(formId) && offers.some((o) => (o.booking_url ?? '').includes(`tally.so/r/${formId}`));

  // Spam guard for the open availability form.
  let limited = false;
  if (availability && venueEmail) {
    const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
    const [byGuest, byPlace] = await Promise.all([
      sb.from('place_booking_requests').select('id', { count: 'exact', head: true }).eq('guest_email', email.toLowerCase()).not('forwarded_to', 'is', null).gte('created_at', since),
      sb.from('place_booking_requests').select('id', { count: 'exact', head: true }).eq('place_id', place.id).not('forwarded_to', 'is', null).gte('created_at', since),
    ]);
    limited = (byGuest.count ?? 0) >= GUEST_DAILY_LIMIT || (byPlace.count ?? 0) >= PLACE_DAILY_LIMIT;
  }
  const forwardTo = venueEmail && !limited && (availability || optedIn) ? venueEmail : null;

  // Log first; the unique submission id makes Tally's retries idempotent.
  const { error: logError } = await sb.from('place_booking_requests').insert({
    submission_id: submissionId,
    place_id: place.id,
    form_id: formId,
    guest_name: name,
    guest_email: email.toLowerCase(),
    guest_phone: phone || null,
    requested_date: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null,
    duration: duration || null,
    people: people || null,
    request_type: plan || null,
    message: message || null,
    forwarded_to: forwardTo,
  });
  if (logError?.code === '23505') return ok({ duplicate: true });
  if (logError) throw logError;

  const german = GERMAN_COUNTRIES.has(country) || (!availability && !country);
  const t = german ? COPY.de : COPY.en;
  const answer = (v: string) => (german ? (DE_ANSWERS[v] ?? v) : v);
  const placeUrl = `${SITE_URL}/place/${place.slug}`;
  const when = date ? formatDate(date, german) : t.noDate;
  const subject = t.subject(name, when);

  const rows = (
    [
      [t.labels.name, name],
      [t.labels.email, email],
      [t.labels.phone, phone],
      [t.labels.plan, answer(plan)],
      [t.labels.date, date ? formatDate(date, german) : ''],
      [t.labels.duration, answer(duration)],
      [t.labels.people, people],
      [t.labels.message, message],
    ] as [string, string][]
  ).filter(([, v]) => v);

  const text = [
    t.hello(place.name),
    '',
    t.intro,
    '',
    ...rows.map(([k, v]) => `${k}: ${v}`),
    '',
    t.reply(name),
    '',
    t.via(SITE_URL),
    '',
    t.bye,
    'Luis, Cosurfing',
    placeUrl,
  ].join('\n');

  const html = `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:23px;color:#17150F;max-width:560px;">
<p style="margin:0 0 6px 0;font-size:12px;font-weight:600;letter-spacing:.04em;text-transform:uppercase;color:#0E7C7B;">${t.kicker}</p>
<p>${escapeHtml(t.hello(place.name))}</p>
<p>${escapeHtml(t.intro)}</p>
<table cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:8px 0 16px 0;">
${rows.map(([k, v]) => `<tr><td style="padding:4px 16px 4px 0;color:#6B675E;vertical-align:top;">${k}</td><td style="padding:4px 0;white-space:pre-wrap;">${escapeHtml(v)}</td></tr>`).join('\n')}
</table>
<p>${escapeHtml(t.reply(name))}</p>
<p style="margin:16px 0;padding:10px 12px;border-radius:8px;background:#F1F7F6;color:#3D3A33;font-size:13px;line-height:20px;">${escapeHtml(t.via(SITE_URL)).replace(`${SITE_URL}/`, `<a href="${SITE_URL}/" style="color:#0E7C7B;">${SITE_URL}/</a>`)}</p>
<p>${t.bye}<br/>Luis, Cosurfing<br/><a href="${placeUrl}" style="color:#0E7C7B;">${escapeHtml(placeUrl.replace(/^https?:\/\//, ''))}</a></p>
</div>`;

  if (forwardTo) await sendEmail({ to: forwardTo, subject, text, html, replyTo: email });

  const status = forwardTo
    ? `Forwarded to ${forwardTo}`
    : limited
      ? 'NOT forwarded: daily limit for this guest or venue reached'
      : venueEmail
        ? 'NOT forwarded: venue has not opted in for this form'
        : 'NOT forwarded: no email address known for this venue – please pass it on by hand';
  await sendEmail({
    to: COPY_TO,
    subject: `[${forwardTo ? 'Kopie' : 'Nicht weitergeleitet'}: ${place.name}] ${subject}`,
    text: `${status}\n\n${text}`,
    html: `<p style="font-family:sans-serif;font-size:13px;color:#6B675E;">${escapeHtml(status)}</p>${html}`,
    replyTo: email,
  }).catch(() => {});

  return ok({ ok: true, forwarded: Boolean(forwardTo) });
});
