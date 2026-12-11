#!/usr/bin/env node
/**
 * Turns a coliving location export (CSV with name, address, city, postal_code, country, latitude,
 * longitude, rating, reviews, url, source_id) into the list format of
 * scripts/import-coliving-list.mjs.
 *
 *   node scripts/convert-coliving-csv.mjs coliving_locations_worldwide.csv > scripts/data/colivings-worldwide.json
 *   node scripts/import-coliving-list.mjs scripts/data/colivings-worldwide.json > /tmp/colivings-worldwide.sql
 *
 * Ratings and review counts of the export are not ours and are dropped.
 */
import { readFileSync } from 'node:fs';

function parseCsv(text) {
  const rows = [];
  let row = [], field = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some((f) => f !== '')) rows.push(row);
      row = [];
    } else field += ch;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  const [head, ...body] = rows;
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h, (r[i] ?? '').trim()])));
}

/** A title part that describes the kind of stay instead of naming the place. */
const GENERIC_PART = new RegExp(
  [
    'co-?\\s?liv', 'colive', 'cowork', 'hostel', '\\bpg\\b', 'paying guest', 'accommodation', 'apartment',
    'appart', 'student', 'étudiant', 'living', 'residen', 'résiden', 'logement', 'serviced', 'furnished',
    'gmbh', '\\bltd\\b', '\\bkost\\b', 'hotel', '\\bgym\\b', 'caf[eé]', '\\bbar\\b', 'community', 'rooms?\\b',
    '\\bstays?\\b', 'séminaire', 'estadias', '\\bbest\\b', 'luxury', 'premium', 'ladies', 'gents', "\\bmen'?s\\b",
    'women', 'co-ed', 'elevating', 'redefining', 'real estate', 'holding', '\\bfor\\b',
  ].join('|'),
  'i',
);

/**
 * Listing titles are often SEO strings ("The Base Munich | Coliving | Hotel | Coworking | Gym",
 * "Zolo Flora - PG in DLF Phase 3 | Ladies & Gents PG"). The name is the first part plus the
 * parts after it up to the first one that only describes the kind of stay.
 */
function cleanName(raw) {
  const parts = raw.replace(/\s+/g, ' ').trim().split(/\s*[|–—]\s*|\s+-\s*|\s*-\s+|\s+[Il]\s+(?=\S)/).filter(Boolean);
  const kept = [parts[0]];
  for (const part of parts.slice(1)) {
    if (GENERIC_PART.test(part)) break;
    kept.push(part);
  }
  let name = kept.join(' – ').replace(/[\s,]+$/, '');
  if (name.length > 80) name = name.slice(0, 80).replace(/[\s,.;:–-]+\S*$/, '');
  return name;
}

/** Strips the words that describe the kind of stay from a title part ("Brooklyn Coliving" → "Brooklyn"). */
function placePart(part) {
  const inPlace = part.match(/\b(?:in|near)\s+(.+)$/i);
  if (inPlace) return inPlace[1].trim();
  return part
    .replace(/[^\p{L}\p{N}'&]+/gu, ' ')
    .split(' ')
    .filter((w) => w && !GENERIC_PART.test(w) && !/^(space|spaces|share|house|housing|rentals?|rent|room|private|co|townhouse|new|york'?|and|&)$/i.test(w))
    .join(' ');
}

/** For listings of one operator that would get the same name: the branch from the title. */
function branchOf(raw) {
  const paren = raw.match(/\(([^)]+)\)\s*$/);
  if (paren) return paren[1].trim();
  const parts = raw.split(/\s*[|–—]\s*|\s+-\s*|\s*-\s+/).slice(1).reverse();
  for (const part of parts) {
    const branch = placePart(part);
    if (branch.length >= 3) return branch;
  }
  return null;
}

const checkedOn = process.env.CHECKED_ON ?? new Date().toISOString().slice(0, 10);
const rows = parseCsv(readFileSync(process.argv[2], 'utf8'));
const out = rows.map((r) => {
  const address = r.address.replace(/\s+/g, ' ').trim();
  const town = r.city.replace(/\s+/g, ' ').trim();
  return {
    source_id: r.source_id,
    name: cleanName(r.name),
    listing_name: r.name,
    address: address || [town, r.country].filter(Boolean).join(', '),
    town,
    country: r.country,
    lat: Number(r.latitude),
    lng: Number(r.longitude),
    // A few listings carry the operator's own site inside the listing URL: use that.
    website: r.url?.match(/^https:\/\/findyourcoliving\.com\/coliving\/(https?:\/\/[^/]+)\//)?.[1] ?? (r.url || null),
    checked_on: checkedOn,
  };
});
// Same name in the same country: add the branch the listing title names.
const byName = new Map();
for (const e of out) {
  const key = `${e.name.toLowerCase()}|${e.country}`;
  byName.set(key, [...(byName.get(key) ?? []), e]);
}
for (const group of byName.values()) {
  if (group.length < 2) continue;
  for (const e of group) {
    const branch = branchOf(e.listing_name);
    if (branch && !e.name.toLowerCase().includes(branch.toLowerCase())) e.name = `${e.name} – ${branch}`;
  }
  // Still the same name (the title names no branch): add the street.
  const names = group.map((e) => e.name.toLowerCase());
  for (const e of group) {
    if (names.filter((n) => n === e.name.toLowerCase()).length < 2) continue;
    const street = e.address.split(',')[0].trim();
    if (street && street !== e.town && !/[\u3000-\u9fff]/u.test(street)) e.name = `${e.name} – ${street}`;
  }
}
// The export lists a few places twice (same name and coordinates).
const seen = new Set();
const unique = out.filter((e) => {
  const key = `${e.name.toLowerCase()}|${e.lat.toFixed(4)}|${e.lng.toFixed(4)}`;
  if (seen.has(key)) return false;
  seen.add(key);
  return true;
});
process.stdout.write(JSON.stringify(unique, null, 1) + '\n');
