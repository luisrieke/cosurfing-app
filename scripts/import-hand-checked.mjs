#!/usr/bin/env node
/**
 * Turns one file of hand-checked places into SQL (run it in the Supabase SQL editor or through the
 * Supabase MCP). For cities that exist already and need hotels, mixed categories or an archive list;
 * see scripts/lib/hand-checked-places.mjs for what the SQL does.
 *
 *   node scripts/import-hand-checked.mjs scripts/data/aarhus.json > /tmp/aarhus.sql
 *
 * The file holds `places` (each with `sources`) and `archive` (slugs with the `reason`).
 */
import { readFileSync } from 'node:fs';
import { handCheckedPlacesSql } from './lib/hand-checked-places.mjs';

const file = process.argv[2];
if (!file) {
  console.error('Usage: node scripts/import-hand-checked.mjs scripts/data/<city>.json');
  process.exit(1);
}
const data = JSON.parse(readFileSync(file, 'utf8'));
process.stdout.write(handCheckedPlacesSql(data.places ?? [], data.archive ?? []));
