#!/usr/bin/env node
/**
 * Turns a WeWork location export (CSV with name, address, city, postal_code, country, latitude,
 * longitude, url, ...) into the list format of scripts/import-flex-offices.mjs.
 *
 *   node scripts/convert-wework-csv.mjs wework_locations_worldwide.csv > scripts/data/wework-worldwide.json
 *   node scripts/import-flex-offices.mjs scripts/data/wework-worldwide.json > /tmp/wework.sql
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

/** Listings whose address belongs to another building, by WeWork building id. */
const ADDRESS_FIXES = {
  // Menarco Tower is in Bonifacio Global City, Taguig; the export repeats a Bangkok address.
  'b08efd60-f886-49e1-b0a6-985b3a8b728b': 'Menarco Tower, 32nd Street, Bonifacio Global City, Taguig, Metro Manila',
};

const checkedOn = process.env.CHECKED_ON ?? new Date().toISOString().slice(0, 10);
const rows = parseCsv(readFileSync(process.argv[2], 'utf8'));
const out = rows.map((r) => {
  // Chinese listings end in ", 全部10张照片" ("all 10 photos"): not part of the address.
  let address = r.address.replace(/,?\s*全部\d+张照片\s*$/u, '').replace(/\s+/g, ' ').trim();
  // Some listings put opening hours (Japan) or a marketing text (Common Desk) where the address
  // belongs: fall back to city and country, the coordinates are what places the pin.
  if (/^hours of access/i.test(address) || address.length > 160 || /[!?]/.test(address)) address = '';
  if (ADDRESS_FIXES[r.building_id]) address = ADDRESS_FIXES[r.building_id];
  const label = r.name.replace(/\s+-\s+/g, ' – ');
  const name = /^we ?work\b/i.test(label) ? label.replace(/^we ?work\b/i, 'WeWork') : `WeWork ${label}`;
  // The street line (for the duplicate check): the location name when it is an address, else the
  // address up to the first comma.
  const street = /\d/.test(r.name) && !/[\u3000-\u9fff]/u.test(r.name) ? r.name : address.split(',')[0];
  const fallback = [r.city, r.country].filter(Boolean).join(', ');
  return {
    chain: 'wework',
    name,
    street,
    address: address || fallback,
    town: r.city,
    country: r.country,
    lat: Number(r.latitude),
    lng: Number(r.longitude),
    website: r.url || null,
    checked_on: checkedOn,
  };
});
process.stdout.write(JSON.stringify(out, null, 1) + '\n');
