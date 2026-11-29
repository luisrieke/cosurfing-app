#!/usr/bin/env node
/**
 * Turns editor research in scripts/data/discovery/*.json (active spaces, hotel lobbies) into one
 * SQL statement for the discovery pipeline (run it in the Supabase SQL editor or through the
 * Supabase MCP). Every fact needs a source: each entry lists the pages it was checked on in
 * `evidence` ({ signal, url, snippet }) and what could not be confirmed in `facts.unverified`.
 *
 *   node scripts/import-discoveries.mjs > /tmp/discoveries.sql
 *   node scripts/import-discoveries.mjs --hold > /tmp/discoveries.sql        # assess, do not publish
 *   node scripts/import-discoveries.mjs scripts/data/discovery/active-spaces.json
 *
 * Entries go through the same evidence gate as crawled candidates (discovery_apply): an entry only
 * becomes a place when its evidence shows people can work there. Re-running updates the candidates
 * (matched by OSM id, then name and position) and replaces their manual evidence.
 */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const publish = !args.includes('--hold');
const dataDir = path.join(root, 'scripts/data/discovery');
const files = args.filter((a) => !a.startsWith('--'));
const paths = files.length
  ? files.map((f) => path.resolve(f))
  : readdirSync(dataDir).filter((f) => f.endsWith('.json')).sort().map((f) => path.join(dataDir, f));

const CATEGORIES = new Set(['active', 'hotel']);
const YES_NO = new Set(['yes', 'no', 'unknown']);
const OUTLETS = new Set(['plenty', 'some', 'none', 'unknown']);
const CALLS = new Set(['yes', 'limited', 'no', 'unknown']);
const ACCESS = new Set(['open', 'registration', 'on_request', 'application', 'members', 'unknown']);
const SIGNALS = new Set([
  'coworking_space', 'laptop_friendly', 'work_without_membership', 'wifi', 'power_outlets',
  'phone_booth', 'day_pass', 'seating', 'members_only', 'no_laptops',
]);

function check(cond, entry, message) {
  if (!cond) throw new Error(`${entry.name ?? '(no name)'}: ${message}`);
}

const items = paths.flatMap((file) => {
  const entries = JSON.parse(readFileSync(file, 'utf8'));
  return entries.map((e) => {
    const f = e.facts ?? {};
    check(CATEGORIES.has(e.category), e, 'category must be active or hotel');
    check(typeof e.name === 'string' && e.name.length > 0 && e.name.length <= 120, e, 'bad name');
    check(Number.isFinite(e.lat) && Number.isFinite(e.lng), e, 'no coordinates');
    check(/^\d{4}-\d{2}-\d{2}$/.test(e.checked_on ?? ''), e, 'checked_on must be YYYY-MM-DD');
    check(!e.website || /^https?:\/\//.test(e.website), e, 'website must be an http(s) URL');
    check(!e.osm_id || ['node', 'way', 'relation'].includes(e.osm_type), e, 'osm_type missing');
    check(!f.wifi || YES_NO.has(f.wifi), e, 'bad wifi');
    check(!f.non_guest_work || YES_NO.has(f.non_guest_work), e, 'bad non_guest_work');
    check(!f.power_outlets || OUTLETS.has(f.power_outlets), e, 'bad power_outlets');
    check(!f.calls || CALLS.has(f.calls), e, 'bad calls');
    check(!f.access || ACCESS.has(f.access), e, 'bad access');
    check(!f.access_note || f.access_note.length <= 200, e, 'access_note over 200 characters');
    check(!f.non_guest_note || f.non_guest_note.length <= 200, e, 'non_guest_note over 200 characters');
    check(Array.isArray(e.evidence) && e.evidence.length > 0, e, 'needs evidence');
    for (const ev of e.evidence) {
      check(SIGNALS.has(ev.signal), e, `unknown signal ${ev.signal}`);
      check(/^https?:\/\//.test(ev.url ?? ''), e, `evidence for ${ev.signal} needs a URL`);
      check(!ev.snippet || ev.snippet.length <= 300, e, `snippet for ${ev.signal} over 300 characters`);
    }
    return e;
  });
});

const json = JSON.stringify(items).replace(/'/g, "''");
process.stdout.write(`select public.discovery_import_curated('${json}'::jsonb, ${publish});\n`);
