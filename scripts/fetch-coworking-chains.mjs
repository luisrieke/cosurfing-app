#!/usr/bin/env node
/**
 * Collects the US and Canadian locations of coworking chains that OpenStreetMap barely knows
 * (Industrious, Expansive, Serendipity Labs, iQ Offices) from each operator's own sitemap and
 * location pages, and writes them in the format of scripts/data/flex-offices.json:
 *
 *   node scripts/fetch-coworking-chains.mjs     # -> scripts/data/coworking-chains-north-america.json
 *   node scripts/import-flex-offices.mjs scripts/data/coworking-chains-north-america.json > /tmp/chains.sql
 *
 * Only pages robots.txt allows are read, one request every 1.5 s per site. Venture X and Office
 * Evolution are left out: their robots.txt closes everything but /llms.txt to AI agents. Regus/Spaces
 * (IWG) and WeWork answer with bot challenges. Only locations the operator lists as open are kept.
 * Coordinates come from the operator's page (`coordinates: "operator"`) or, for iQ Offices, from the
 * street address through OpenStreetMap Nominatim (`"nominatim"`).
 */
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const UA = 'Mozilla/5.0 (compatible; CosurfingBot/1.0; +https://cosurfing.app; luis@cosurfing.app)';
const TODAY = new Date().toISOString().slice(0, 10);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const lastFetch = new Map();
async function get(url) {
  const host = new URL(url).host;
  const wait = (lastFetch.get(host) ?? 0) + 1500 - Date.now();
  if (wait > 0) await sleep(wait);
  lastFetch.set(host, Date.now());
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(30_000) });
      if (res.ok) return await res.text();
      if (res.status === 404 || res.status === 410) return null;
    } catch {
      // retried below
    }
    await sleep(3000 * (attempt + 1));
  }
  return null;
}

async function sitemap(url) {
  const xml = (await get(url)) ?? '';
  return [...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map((m) => m[1].replace(/&amp;/g, '&'));
}

const decode = (s) =>
  s
    .replace(/\\u([0-9a-f]{4})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&amp;/g, '&')
    .replace(/&#0?39;|&rsquo;|&#8217;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&#8211;|&ndash;/g, '–')
    .replace(/\s+/g, ' ')
    .trim();
const titleOf = (html) => decode(html.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1] ?? '');

let lastGeocode = 0;
async function nominatim(params) {
  const wait = lastGeocode + 1100 - Date.now();
  if (wait > 0) await sleep(wait);
  lastGeocode = Date.now();
  const query = new URLSearchParams({ ...params, format: 'jsonv2', addressdetails: '1', limit: '1', countrycodes: 'us,ca' });
  const res = await fetch(`https://nominatim.openstreetmap.org/search?${query}`, { headers: { 'User-Agent': UA } });
  return res.ok ? ((await res.json())[0] ?? null) : null;
}

/** House number and street at a pin (OSM Nominatim reverse geocoding). */
async function streetAt(lat, lng) {
  const wait = lastGeocode + 1100 - Date.now();
  if (wait > 0) await sleep(wait);
  lastGeocode = Date.now();
  const query = new URLSearchParams({ lat: String(lat), lon: String(lng), format: 'jsonv2', zoom: '18' });
  const res = await fetch(`https://nominatim.openstreetmap.org/reverse?${query}`, { headers: { 'User-Agent': UA } });
  const a = res.ok ? ((await res.json()).address ?? {}) : {};
  return a.road ? [a.house_number, a.road].filter(Boolean).join(' ') : null;
}

/** OSM Nominatim (1 request per second, ODbL): street + city first, free text as a fallback. */
async function geocode(street, city) {
  const hit = (await nominatim({ street, city })) ?? (await nominatim({ q: `${street}, ${city}` }));
  if (!hit) return null;
  const a = hit.address ?? {};
  return {
    lat: Number(Number(hit.lat).toFixed(6)),
    lng: Number(Number(hit.lon).toFixed(6)),
    postal: a.postcode ?? null,
    town: a.city ?? a.town ?? a.village ?? a.hamlet ?? a.suburb ?? null,
    country_code: (a.country_code ?? '').toUpperCase(),
    street: [a.house_number, a.road].filter(Boolean).join(' ') || null,
  };
}

const cleanStreet = (s) =>
  decode(s)
    .replace(/,?\s*(suite|ste\.?|floor|fl\.?|#|unit)\s*[\w-]+.*$/i, '')
    .replace(/\s+\d+(st|nd|rd|th)(\s*&\s*\d+(st|nd|rd|th))?(\s+floor)?$/i, '')
    .trim();

// ---------------------------------------------------------------------------
// Chains
// ---------------------------------------------------------------------------

/** Industrious: every market page (/m/<market>) carries its locations with address, status and pin. */
async function industrious() {
  const out = [];
  for (const url of await sitemap('https://www.industriousoffice.com/markets-sitemap.xml')) {
    const html = await get(url);
    if (!html) continue;
    const text = html.replace(/\\"/g, '"');
    const re =
      /"slug":"([^"]+)","name":"([^"]+)","phase":"([^"]+)","address":"([^"]*)","address2":(?:"[^"]*"|null),"city":"([^"]*)","state":"([^"]*)","country":"([^"]*)","zipCode":"([^"]*)"/g;
    for (const m of text.matchAll(re)) {
      const [, slug, name, phase, street, city, , country, zip] = m;
      if (phase !== 'Open' || !['United States', 'Canada'].includes(country)) continue;
      const rest = text.slice(m.index, m.index + 20_000);
      const next = rest.indexOf('"isExternal"', 1);
      const geo = rest.slice(0, next > 0 ? next : undefined).match(/"geolocalization":\{"lng":(-?[\d.]+),"lat":(-?[\d.]+)\}/);
      out.push({
        chain: 'industrious',
        label: decode(name),
        city: decode(city),
        street: cleanStreet(street),
        postal: zip || null,
        country_code: country === 'Canada' ? 'CA' : 'US',
        lat: geo ? Number(Number(geo[2]).toFixed(6)) : undefined,
        lng: geo ? Number(Number(geo[1]).toFixed(6)) : undefined,
        website: `https://www.industriousoffice.com/locations/${slug}`,
      });
    }
  }
  return out;
}

/** Expansive (also the former Novel Coworking): ACF street address and map pin in the page. */
async function expansive() {
  const out = [];
  for (const url of await sitemap('https://expansive.com/locations-sitemap.xml')) {
    if (url.split('/').filter(Boolean).length < 6) continue; // state and city overview pages
    const html = await get(url);
    if (!html) continue;
    const street = html.match(/"street_address":"([^"]+)"/)?.[1];
    const map = html.match(/"map":\{"address":"[^"]*","lat":(-?[\d.]+),"lng":(-?[\d.]+)/);
    if (!street || !map) continue;
    const label = titleOf(html).match(/\|\s*Expansive\s+(.+)$/i)?.[1] ?? null;
    // "318 W. Adams St., Chicago, IL", "1820 E Ray Rd., Chandler AZ", "227 W 4th St. Charlotte, NC"
    const parts = decode(street.replace(/\\\//g, '/'))
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s && !/^(suite|ste\.?|floor|fl\.?|#|unit)\b/i.test(s));
    const urlCity = url
      .split('/')
      .filter(Boolean)[4]
      .replace(/-[a-z]{2}$/, '')
      .replace(/(^|-)([a-z])/g, (_, sep, ch) => `${sep ? ' ' : ''}${ch.toUpperCase()}`);
    const city =
      parts
        .slice(1)
        .map((s) => s.replace(/\s+[A-Z]{2}(\s+\d{5}(-\d{4})?)?$/, ''))
        .find((s) => s && !/^[A-Z]{2}(\s+\d{5})?$/.test(s) && !/^\d/.test(s)) ?? urlCity;
    let streetPart = cleanStreet(parts[0]);
    if (streetPart.toLowerCase().endsWith(` ${city.toLowerCase()}`)) streetPart = streetPart.slice(0, -city.length - 1);
    out.push({
      chain: 'expansive',
      label,
      city,
      street: streetPart.split(' ').length >= 3 ? streetPart : null,
      lat: Number(Number(map[1]).toFixed(6)),
      lng: Number(Number(map[2]).toFixed(6)),
      website: url,
    });
  }
  return out;
}

/** Serendipity Labs: schema.org LocalBusiness with address and geo on every location page. */
async function serendipity() {
  const out = [];
  const urls = (await sitemap('https://serendipitylabs.com/us-sitemap.xml')).filter((u) => /\/us\/[a-z]{2}\/[^/]+\/$/.test(u));
  for (const url of urls) {
    const html = await get(url);
    if (!html) continue;
    for (const m of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/g)) {
      let data;
      try {
        data = JSON.parse(m[1]);
      } catch {
        continue;
      }
      const nodes = [data, ...(Array.isArray(data['@graph']) ? data['@graph'] : [])];
      const biz = nodes.find((n) => n?.['@type'] === 'LocalBusiness' && n.geo?.latitude && n.address?.streetAddress);
      if (!biz) continue;
      out.push({
        chain: 'serendipity-labs',
        label: decode(biz.name ?? '').replace(/^Serendipity Labs\s*/i, '') || null,
        city: biz.address.addressLocality,
        street: cleanStreet(biz.address.streetAddress),
        postal: biz.address.postalCode ?? null,
        lat: Number(Number(biz.geo.latitude).toFixed(6)),
        lng: Number(Number(biz.geo.longitude).toFixed(6)),
        country_code: (biz.address.addressCountry ?? 'US').toUpperCase(),
        website: url,
      });
      break;
    }
  }
  return out;
}

/** iQ Offices: every product page links its building with the full address. */
async function iqOffices() {
  const out = [];
  const urls = (await sitemap('https://www.iqoffices.com/locations-sitemap.xml')).filter((u) => !u.includes('/fr/'));
  const seen = new Set();
  for (const url of urls) {
    const html = await get(url);
    const m = html?.match(/class="sing-loc-detail-map-loc-link" href="([^"]+)">([^<]+)</);
    if (!m || seen.has(m[1])) continue;
    seen.add(m[1]);
    const address = decode(m[2]);
    const parts = address.split(',').map((s) => s.trim());
    out.push({ chain: 'iq-offices', label: null, city: parts[1] ?? null, street: cleanStreet(parts[0]), website: m[1] });
  }
  return out;
}

const CHAIN_NAMES = { industrious: 'Industrious', expansive: 'Expansive', 'serendipity-labs': 'Serendipity Labs', 'iq-offices': 'iQ Offices' };

async function main() {
  const raw = [];
  for (const [name, fn] of Object.entries({ industrious, expansive, serendipity, iqOffices })) {
    const rows = await fn();
    console.log(`${name}: ${rows.length} location pages with an address`);
    raw.push(...rows);
  }

  const entries = [];
  const skipped = [];
  for (const r of raw) {
    let { lat, lng, postal, country_code: cc } = r;
    let town = r.city;
    let street = r.street;
    let coordinates = 'operator';
    if (!Number.isFinite(lat)) {
      const hit = street && r.city ? await geocode(street, r.city) : null;
      if (!hit) {
        skipped.push(`${CHAIN_NAMES[r.chain]} ${r.label ?? r.street ?? ''} (${r.city}): not geocoded`);
        continue;
      }
      ({ lat, lng } = hit);
      postal ??= hit.postal;
      cc = hit.country_code;
      town = r.city ?? hit.town;
      street ??= hit.street;
      coordinates = 'nominatim';
    }
    cc ??= 'US';
    if (cc !== 'US' && cc !== 'CA') continue;
    street ??= await streetAt(lat, lng);
    const own = r.label?.replace(/\s+with\s+\w+$/i, '');
    const label = own && !own.toLowerCase().includes((street ?? '').toLowerCase()) ? own : street;
    // "Industrious Downtown Nashville", "Industrious Nashville Gulch", never "Serendipity Labs Rye Rye";
    // a street ("790 N. Milwaukee St.") always gets its town.
    const named = label && label !== street && label.toLowerCase().includes(town.toLowerCase());
    const where = named ? label : `${town} ${label ?? ''}`;
    entries.push({
      chain: r.chain,
      name: `${CHAIN_NAMES[r.chain]} ${where}`.replace(/\s+/g, ' ').trim(),
      street: street ?? label,
      postal: postal ?? null,
      town,
      country_code: cc,
      lat,
      lng,
      website: r.website,
      source: r.website,
      coordinates,
      checked_on: TODAY,
    });
  }

  // One entry per building: product pages of one location share its pin.
  const unique = [];
  for (const e of entries) {
    const dup = unique.find(
      (u) => u.chain === e.chain && Math.abs(u.lat - e.lat) < 0.0004 && Math.abs(u.lng - e.lng) < 0.0004,
    );
    if (!dup) unique.push(e);
  }
  const names = new Map();
  for (const e of unique) names.set(e.name, (names.get(e.name) ?? 0) + 1);
  for (const e of unique) if (names.get(e.name) > 1 && !e.name.endsWith(e.street)) e.name = `${e.name} ${e.street}`;

  const file = path.join(root, 'scripts/data/coworking-chains-north-america.json');
  writeFileSync(file, `${JSON.stringify(unique, null, 1)}\n`);
  console.log(`Wrote ${unique.length} locations to ${path.relative(root, file)}`);
  for (const s of skipped) console.log(`  skipped: ${s}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
