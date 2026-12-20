// Reads the public website of crawled places and extracts hard facts that the venue states itself
// (day pass price, advertised internet speed, phone booths, laptop policy, 24/7 access, opening hours)
// and its contact details (phone, email, social accounts), which go to the signed-in-only place_contacts table.
// Every fact is stored with the sentence it came from and the page URL, so the app can show its source.
// Respects robots.txt, only fetches public http(s) hosts, caps size and time per page.
// Parked (domain for sale) and dead websites are reported as such; save_web_facts drops the website and keeps the place.
// Called every 2 minutes by pg_cron (public.invoke_crawler). Deployed with verify_jwt = false.

import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';
import {
  allowedByRobots,
  AMOUNT,
  classifyParked,
  CURRENCY,
  decodeEntities,
  type Fact,
  fetchPage,
  fetchText,
  findDayPass,
  findFlag,
  findLink,
  findLinks,
  findMbps,
  htmlToText,
  isFailure,
  json,
  jsonLdNodes,
  metaContent,
  normCurrency,
  openingHoursFromLd,
  parseAmount,
  RE_LAPTOP_OK,
  RE_NO_LAPTOP,
  RE_PHONE_BOOTH,
  RE_WIFI,
  robotsRules,
  runPool,
  SKIP_HOSTS,
  snippetAround,
} from '../_shared/web.ts';
import { findPlanPrices, type PriceKind } from '../_shared/prices.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
// Edge requests are cut off at 150 s: batches start until START_BUDGET_MS, each place is capped.
const START_BUDGET_MS = 60_000;
const PLACE_TIMEOUT_MS = 30_000;
const BATCH = 10;
const CONCURRENCY = 5;

interface Place {
  id: string;
  name: string;
  category: 'coworking' | 'cafe' | 'library' | 'coliving' | 'active' | 'hotel';
  website: string;
}

type Facts = Record<string, Fact>;

const RE_MEETING = /(meeting[\s-]?rooms?|conference[\s-]?rooms?|besprechungsr[äa]ume?|konferenzr[äa]ume?|meetingr[äa]ume?|salas? de reuni(?:ón|ones)|salles? de r[ée]union|sale riunioni|salas? de reuni[ãa]o)/i;
const HOUR_UNIT = String.raw`(?:/|per|pro|por|par|la|an|the|each|a)?\s?(?:hour|hr|stunde|std|hora|heure|ora|h)\b`;

/** "Meeting room €25 per hour": the hourly price named close to a meeting room mention. */
function findMeetingRoomHour(text: string, url: string): Fact<{ amount: number; currency: string }> | null {
  const rooms = new RegExp(RE_MEETING.source, 'gi');
  for (const m of text.matchAll(rooms)) {
    const start = m.index!;
    const nl = text.indexOf('\n', start);
    const window = text.slice(start, Math.min(nl === -1 ? text.length : nl, start + 220));
    const patterns = [
      new RegExp(`${CURRENCY}\\s?${AMOUNT}[^\\n\\d]{0,12}?${HOUR_UNIT}`, 'i'),
      new RegExp(`${AMOUNT}\\s?${CURRENCY}[^\\n\\d]{0,12}?${HOUR_UNIT}`, 'i'),
    ];
    for (let i = 0; i < patterns.length; i++) {
      const hit = window.match(patterns[i]!);
      if (!hit) continue;
      const [a, b] = hit.slice(1);
      const amount = parseAmount(i === 0 ? b! : a!);
      const currency = normCurrency(i === 0 ? a! : b!);
      if (!amount) continue;
      // Plausibility: not a few cents and not a monthly rent.
      if (['EUR', 'USD', 'GBP', 'CHF'].includes(currency) && (amount < 3 || amount > 500)) continue;
      return { value: { amount, currency }, snippet: snippetAround(text, start, hit.index! + hit[0].length), url };
    }
  }
  return null;
}

const RE_24_7 =
  /((?:24\/7|24 ?h(?:ours|rs)?|24 horas|24h\/24|rund um die uhr)[\s-]*(?:access|zugang|zugriff|acesso|acceso|accès|accesso|open|ge[öo]ffnet|aberto|abierto|ouvert|aperto)|(?:access|zugang|zugriff|acesso|acceso|accès|accesso|open|ge[öo]ffnet|aberto|abierto|ouvert|aperto)[\s:-]*(?:24\/7|24 ?h(?:ours)?|24 horas|rund um die uhr))/i;

function extractFacts(html: string, url: string, category: Place['category']): Facts {
  const facts: Facts = {};
  const text = htmlToText(html);
  const ld = jsonLdNodes(html);

  for (const node of ld) {
    if (!facts.opening_hours) {
      const oh = openingHoursFromLd(node);
      if (oh) facts.opening_hours = { value: oh.slice(0, 300), snippet: null, url };
    }
    if (!facts.price_range && typeof node.priceRange === 'string' && node.priceRange.length <= 20) {
      facts.price_range = { value: node.priceRange, snippet: null, url };
    }
  }

  const description = metaContent(html, 'description') ?? metaContent(html, 'og:description');
  if (description) facts.description = { value: description.slice(0, 300), snippet: null, url };

  if (category === 'coworking' || category === 'active') {
    const dayPass = findDayPass(text, url);
    if (dayPass) facts.day_pass = dayPass;
    const kinds: PriceKind[] = ['flex_desk_month', 'fixed_desk_month', 'private_office_month'];
    if (!dayPass) kinds.push('day_pass');
    Object.assign(facts, findPlanPrices(text, url, kinds));
  }
  const mbps = findMbps(text, url);
  if (mbps) facts.advertised_mbps = mbps;

  const phone = findFlag(text, RE_PHONE_BOOTH, url);
  if (phone) facts.phone_booths = phone;
  const meeting = findFlag(text, RE_MEETING, url);
  if (meeting) facts.meeting_rooms = meeting;
  const meetingHour = meeting ? findMeetingRoomHour(text, url) : null;
  if (meetingHour) facts.meeting_room_hour = meetingHour;
  const always = findFlag(text, RE_24_7, url);
  if (always) facts.open_24_7 = always;
  const wifi = findFlag(text, RE_WIFI, url);
  if (wifi) facts.wifi_mentioned = wifi;

  if (category === 'cafe') {
    const no = text.match(RE_NO_LAPTOP);
    const ok = text.match(RE_LAPTOP_OK);
    const m = no ?? ok;
    if (m && m.index !== undefined) {
      facts.laptops = { value: no ? 'not_allowed' : 'welcome', snippet: snippetAround(text, m.index, m[0].length), url };
    }
  }
  return facts;
}

// ---------------------------------------------------------------------------
// Contact details (phone, email, social accounts). Saved to place_contacts, not to the public web_facts.
// ---------------------------------------------------------------------------

type ContactField = 'phone' | 'email' | 'instagram' | 'facebook' | 'whatsapp' | 'tiktok';
type Contacts = Partial<Record<ContactField, { value: string; url: string }>>;

const BAD_EMAIL = /(example\.(com|org)|domain\.com|email\.com|sentry|wixpress|\.(png|jpe?g|gif|webp|svg)$)/i;
const EMAIL_RE = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi;
const OBFUSCATED_AT = /\s*(?:\[at\]|\(at\)|\{at\}|\[ät\]|\(ät\)|\[@\]|\(@\))\s*/gi;
const OBFUSCATED_DOT = /\s*(?:\[dot\]|\(dot\)|\{dot\}|\[punkt\]|\(punkt\)|\[\.\]|\(\.\))\s*/gi;
const IG_RESERVED = new Set(['p', 'reel', 'reels', 'explore', 'stories', 'accounts', 'instagram', 'sharer']);

function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

function goodEmail(raw: string): string | null {
  const e = raw.trim().toLowerCase();
  return /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(e) && !BAD_EMAIL.test(e) ? e : null;
}

/** Normalised by the database (normalize_place_contact); here we only skip links that are clearly not an account. */
function socialFromHref(href: string): [ContactField, string] | null {
  let u: URL;
  try {
    u = new URL(href);
  } catch {
    return null;
  }
  const host = u.hostname.replace(/^(www\.|m\.)/, '').toLowerCase();
  const first = u.pathname.split('/').filter(Boolean)[0] ?? '';
  if (host === 'instagram.com' || host === 'instagr.am') {
    return first && !IG_RESERVED.has(first.toLowerCase()) ? ['instagram', first] : null;
  }
  if (host === 'facebook.com' || host === 'fb.com') {
    if (!first || /^(sharer|share|plugins|tr|dialog|login|sharer\.php)$/i.test(first)) return null;
    return ['facebook', u.toString()];
  }
  if (host === 'tiktok.com') return first.startsWith('@') ? ['tiktok', first] : null;
  if (host === 'wa.me') return first ? ['whatsapp', first] : null;
  if (host === 'api.whatsapp.com' || host === 'whatsapp.com') {
    const phone = u.searchParams.get('phone');
    return phone ? ['whatsapp', phone] : null;
  }
  return null;
}

function extractContacts(html: string, url: string): Contacts {
  const out: Contacts = {};
  const set = (field: ContactField, value: string | null | undefined) => {
    const v = value?.trim();
    if (v && !out[field]) out[field] = { value: v.slice(0, 300), url };
  };

  for (const m of html.matchAll(/href\s*=\s*["']([^"']+)["']/gi)) {
    const href = decodeEntities(m[1]!.trim());
    if (/^mailto:/i.test(href)) set('email', goodEmail(safeDecode(href.slice(7)).split('?')[0]!));
    else if (/^tel:/i.test(href)) set('phone', safeDecode(href.slice(4)));
    else if (/^https?:\/\//i.test(href)) {
      const social = socialFromHref(href);
      if (social) set(social[0], social[1]);
    }
  }

  for (const node of jsonLdNodes(html)) {
    if (typeof node.email === 'string') set('email', goodEmail(node.email.replace(/^mailto:/i, '')));
    if (typeof node.telephone === 'string') set('phone', node.telephone);
    const sameAs = Array.isArray(node.sameAs) ? node.sameAs : [node.sameAs];
    for (const s of sameAs) {
      if (typeof s !== 'string') continue;
      const social = socialFromHref(s);
      if (social) set(social[0], social[1]);
    }
  }

  if (!out.email) {
    // "info [at] example [dot] de", common on imprint pages.
    const text = htmlToText(html);
    const plain = text.replace(OBFUSCATED_AT, '@').replace(OBFUSCATED_DOT, '.');
    for (const m of plain.matchAll(EMAIL_RE)) {
      const e = goodEmail(m[0]);
      if (e) {
        set('email', e);
        break;
      }
    }
  }
  return out;
}

const PRICING_LINK = /(pric|preise|tarif|membership|mitglied|plans|planes|precios|prezzi|pre[çc]os|rates|day-?pass|tagespass|hot-?desk|coworking)/i;
const CONTACT_LINK = /(contact|kontakt|contacto|contatti|contato|impressum|imprint)/i;
const IMPRINT_LINK = /(impressum|imprint|mentions[\s-]?l[ée]gales|aviso[\s-]?legal|legal[\s-]?notice|note[\s-]?legali)/i;
const MONTHLY_KEYS = ['flex_desk_month', 'fixed_desk_month', 'private_office_month'] as const;

// ---------------------------------------------------------------------------
// Job loop
// ---------------------------------------------------------------------------

async function enrichOne(
  sb: SupabaseClient,
  place: Place,
): Promise<{ id: string; status: string; facts?: string[]; contacts?: string[]; error?: string }> {
  let status: 'done' | 'failed' | 'blocked' | 'skipped' | 'parked' | 'dead' = 'failed';
  let facts: Facts = {};
  let contacts: Contacts = {};
  let error: string | undefined;
  let workingUrl: string | null = null;
  let timer: number | undefined;
  try {
    await Promise.race([
      readSite(),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('timeout')), PLACE_TIMEOUT_MS);
      }),
    ]);
  } catch (e) {
    status = 'failed';
    facts = {};
    contacts = {};
    error = (e instanceof Error ? e.message : String(e)).slice(0, 200);
  } finally {
    clearTimeout(timer);
  }
  if (status !== 'done') workingUrl = null;
  if (status === 'done') facts._checked = { value: new Date().toISOString(), snippet: null, url: workingUrl ?? place.website };
  const { error: saveError } = await sb.rpc('save_web_facts', {
    p_place_id: place.id,
    p_status: status,
    p_facts: facts,
    p_website: workingUrl,
    p_contacts: status === 'done' ? contacts : {},
  });
  if (saveError) return { id: place.id, status: 'save_failed', error: saveError.message };
  return {
    id: place.id,
    status,
    facts: Object.keys(facts).filter((k) => k !== '_checked'),
    contacts: Object.keys(contacts),
    error,
  };

  async function readSite() {
    const url = new URL(place.website);
    if (SKIP_HOSTS.test(url.hostname)) {
      status = 'skipped';
    } else {
      const rules = await robotsRules(url.origin);
      if (!allowedByRobots(rules, url)) {
        status = 'blocked';
      } else {
        let page = await fetchPage(url.toString());
        // A moved subpage is not a dead venue: retry the homepage and link to it instead.
        if (isFailure(page) && page.dead && (url.pathname !== '/' || url.search) && /^(http 4|not found page)/.test(page.reason)) {
          const home = await fetchPage(url.origin + '/');
          if (!isFailure(home)) workingUrl = url.origin + '/';
          if (!isFailure(home) || !home.dead) page = home;
        }
        if (isFailure(page)) {
          status = page.dead ? 'dead' : 'failed';
          error = page.reason;
        } else if (!/html|xml/i.test(page.type || 'text/html')) {
          status = 'failed';
          error = 'no html';
        } else if (classifyParked(page.text, page.url)) {
          status = 'parked';
          error = `parked: ${new URL(page.url).hostname}`;
        } else {
          facts = extractFacts(page.text, page.url, place.category);
          const wantsPrices = () =>
            !facts.day_pass || !facts.advertised_mbps || (place.category === 'coworking' && MONTHLY_KEYS.every((k) => !facts[k]));
          if ((place.category === 'coworking' || place.category === 'active') && wantsPrices()) {
            // Up to two pricing pages ("Preise", "Mitgliedschaft"): plans are often split over both.
            for (const link of findLinks(page.text, new URL(page.url), PRICING_LINK, 2)) {
              if (!wantsPrices() || !allowedByRobots(rules, new URL(link))) continue;
              const sub = await fetchText(link).catch(() => null);
              if (sub && !isFailure(sub) && /html/i.test(sub.type || 'text/html')) {
                const more = extractFacts(sub.text, sub.url, place.category);
                for (const [k, v] of Object.entries(more)) if (!facts[k] && k !== 'description') facts[k] = v;
              }
            }
          }
          contacts = extractContacts(page.text, page.url);
          const contactLinks = [findLink(page.text, new URL(page.url), CONTACT_LINK), findLink(page.text, new URL(page.url), IMPRINT_LINK)];
          for (const link of [...new Set(contactLinks)]) {
            if (contacts.email && contacts.phone) break;
            // The imprint is only worth a request for the email address.
            if (link === contactLinks[1] && link !== contactLinks[0] && contacts.email) break;
            if (link && allowedByRobots(rules, new URL(link))) {
              const sub = await fetchText(link).catch(() => null);
              if (sub && !isFailure(sub) && /html/i.test(sub.type || 'text/html')) {
                const more = extractContacts(sub.text, sub.url);
                for (const [k, v] of Object.entries(more) as [ContactField, { value: string; url: string }][]) {
                  if (!contacts[k]) contacts[k] = v;
                }
              }
            }
          }
          status = 'done';
        }
      }
    }
  }
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  const sb = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false } });
  const secret = req.headers.get('x-crawler-secret') ?? '';
  const { data: ok } = await sb.rpc('check_crawler_secret', { p_secret: secret });
  if (!secret || ok !== true) return json({ error: 'unauthorized' }, 401);

  const started = Date.now();
  const results: Awaited<ReturnType<typeof enrichOne>>[] = [];
  while (Date.now() - started < START_BUDGET_MS) {
    const { data, error } = await sb.rpc('claim_enrich_batch', { p_limit: BATCH });
    if (error) return json({ error: error.message, results }, 500);
    const places = (data as Place[] | null) ?? [];
    if (!places.length) break;
    results.push(...(await runPool(places, CONCURRENCY, (p) => enrichOne(sb, p))));
  }
  const counts: Record<string, number> = {};
  for (const r of results) counts[r.status] = (counts[r.status] ?? 0) + 1;
  return json({ ok: true, processed: results.length, ms: Date.now() - started, counts, results });
});
