// Tally webhook for the "Platz anfragen über Cosurfing" form: forwards each submission as an
// email to the venue ("Anfrage über Cosurfing App"), with the guest as reply-to.
// Deployed with verify_jwt = false (Tally sends no Supabase JWT); authenticity is established by
// the Tally-Signature header (HMAC-SHA256 of the raw body with TALLY_SIGNING_SECRET).
// Only places that opted in get emails: they need a venue offer whose booking_url is this form.

import { createClient } from 'npm:@supabase/supabase-js@2';

import { sendEmail } from '../_shared/email.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const SIGNING_SECRET = Deno.env.get('TALLY_SIGNING_SECRET') ?? '';
const SITE_URL = (Deno.env.get('SITE_URL') ?? 'https://cosurfing.app').replace(/\/$/, '');
const COPY_TO = Deno.env.get('BOOKING_COPY_TO')?.trim() || 'luis@cosurfing.app';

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

async function validSignature(body: string, header: string | null): Promise<boolean> {
  if (!SIGNING_SECRET || !header) return false;
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(SIGNING_SECRET),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body)));
  const expected = btoa(String.fromCharCode(...mac));
  if (expected.length !== header.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ header.charCodeAt(i);
  return diff === 0;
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

function germanDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return m ? `${m[3]}.${m[2]}.${m[1]}` : iso;
}

function isEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value) && value.length <= 254;
}

function ok(body: Record<string, unknown> = { ok: true }, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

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

  const placeId = get('place_id');
  const name = get('Name', 'Dein Name').slice(0, 120);
  const email = get('E-Mail').slice(0, 254);
  const phone = get('Telefon').slice(0, 40);
  const date = get('Datum', 'Wann');
  const duration = get('Wie lange');
  const people = get('Personen', 'Wie viele');
  const message = get('Nachricht').slice(0, 2000);
  const submissionId = payload.data.submissionId ?? payload.data.responseId ?? crypto.randomUUID();
  const formId = payload.data.formId ?? '';

  if (!placeId || !name || !isEmail(email)) return ok({ error: 'missing_fields' }, 422);

  const sb = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false } });

  const { data: place } = await sb
    .from('places')
    .select('id, slug, name, status, place_contacts(email), place_venue_offers(booking_url)')
    .eq('id', placeId)
    .maybeSingle();
  if (!place || place.status !== 'published') return ok({ error: 'unknown_place' }, 404);

  const contacts = place.place_contacts as unknown as { email: string | null } | { email: string | null }[] | null;
  const venueEmail = (Array.isArray(contacts) ? contacts[0]?.email : contacts?.email) ?? null;
  const offers = (place.place_venue_offers ?? []) as { booking_url: string | null }[];
  const optedIn = Boolean(formId) && offers.some((o) => (o.booking_url ?? '').includes(`tally.so/r/${formId}`));

  // Log first; the unique submission id makes Tally's retries idempotent.
  const { error: logError } = await sb.from('place_booking_requests').insert({
    submission_id: submissionId,
    place_id: place.id,
    form_id: formId,
    guest_name: name,
    guest_email: email,
    guest_phone: phone || null,
    requested_date: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null,
    duration: duration || null,
    people: people || null,
    message: message || null,
    forwarded_to: optedIn ? venueEmail : null,
  });
  if (logError?.code === '23505') return ok({ duplicate: true });
  if (logError) throw logError;

  const to = optedIn && venueEmail ? venueEmail : COPY_TO;
  const when = date ? germanDate(date) : 'ohne Datum';
  const subject = `Anfrage über Cosurfing App: ${name} – ${when}`;
  const placeUrl = `${SITE_URL}/place/${place.slug}`;

  const rows: [string, string][] = [
    ['Name', name],
    ['E-Mail', email],
    ['Telefon', phone],
    ['Datum', date ? germanDate(date) : ''],
    ['Dauer', duration],
    ['Personen', people],
    ['Nachricht', message],
  ].filter(([, v]) => v) as [string, string][];

  const text = [
    `Hallo ${place.name}-Team,`,
    '',
    'über die Cosurfing App kam eine neue Anfrage für einen Arbeitsplatz bei euch:',
    '',
    ...rows.map(([k, v]) => `${k}: ${v}`),
    '',
    `Bitte antwortet direkt an ${name} (einfach auf diese E-Mail antworten), um die Anfrage zu bestätigen oder abzusagen.`,
    '',
    'Viele Grüße',
    'Luis von Cosurfing',
    placeUrl,
  ].join('\n');

  const html = `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:23px;color:#17150F;max-width:560px;">
<p style="margin:0 0 6px 0;font-size:12px;font-weight:600;letter-spacing:.04em;text-transform:uppercase;color:#0E7C7B;">Anfrage über Cosurfing App</p>
<p>Hallo ${escapeHtml(place.name)}-Team,</p>
<p>über die Cosurfing App kam eine neue Anfrage für einen Arbeitsplatz bei euch:</p>
<table cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:8px 0 16px 0;">
${rows.map(([k, v]) => `<tr><td style="padding:4px 16px 4px 0;color:#6B675E;vertical-align:top;">${k}</td><td style="padding:4px 0;white-space:pre-wrap;">${escapeHtml(v)}</td></tr>`).join('\n')}
</table>
<p>Bitte antwortet direkt an ${escapeHtml(name)} (einfach auf diese E-Mail antworten), um die Anfrage zu bestätigen oder abzusagen.</p>
<p>Viele Grüße<br/>Luis von Cosurfing<br/><a href="${placeUrl}" style="color:#0E7C7B;">${escapeHtml(placeUrl.replace(/^https?:\/\//, ''))}</a></p>
</div>`;

  await sendEmail({ to, subject, text, html, replyTo: email });
  if (to !== COPY_TO) {
    await sendEmail({ to: COPY_TO, subject: `[Kopie an ${place.name}] ${subject}`, text, html, replyTo: email }).catch(() => {});
  }

  return ok({ ok: true, forwarded: to !== COPY_TO });
});
