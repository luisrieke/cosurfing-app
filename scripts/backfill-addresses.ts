#!/usr/bin/env -S deno run -A
/**
 * One-off backfill of street addresses for places without one, with the same lookup as the
 * lookup-addresses Edge Function (which then keeps new places covered), but in large batches with
 * parallel Overpass requests, so tens of thousands of places take a few hours instead of days.
 *
 * 1. Export the places (Supabase SQL editor or MCP), save the JSON array as /tmp/addr/targets.json:
 *      select json_agg(json_build_object('id', p.id, 'lat', p.lat, 'lng', p.lng, 'osm_type', p.osm_type,
 *                                        'osm_id', p.osm_id, 'country_code', ci.country_code)
 *                      order by p.city_id, p.lat, p.lng)
 *        from public.places p
 *        left join public.cities ci on ci.id = p.city_id
 *       where p.status = 'published' and p.address is null and p.lat is not null
 *         and not ('address' = any(coalesce(p.locked_fields, '{}')));
 * 2. deno run -A scripts/backfill-addresses.ts lookup /tmp/addr/targets.json /tmp/addr/found.jsonl
 *    Resumable: places already in found.jsonl (or in done.txt next to it) are skipped.
 * 3. deno run -A scripts/backfill-addresses.ts sql /tmp/addr/found.jsonl /tmp/addr/sql
 *    writes save_address_lookup calls of at most ~1 MB each; run them one by one.
 */
import { dirname, join } from 'node:path';

import { lookupAddresses, OVERPASS_ENDPOINTS, type Target } from '../supabase/functions/lookup-addresses/lookup.ts';

const BATCH = 300;

async function lookup(targetsPath: string, outPath: string) {
  const targets = JSON.parse(await Deno.readTextFile(targetsPath)) as Target[];
  const donePath = join(dirname(outPath), 'done.txt');
  const done = new Set<string>();
  for (const path of [outPath, donePath]) {
    const text = await Deno.readTextFile(path).catch(() => '');
    for (const line of text.split('\n')) {
      if (!line) continue;
      done.add(line.startsWith('{') ? (JSON.parse(line) as { id: string }).id : line);
    }
  }
  const todo = targets.filter((t) => !done.has(t.id));
  const batches: Target[][] = [];
  for (let i = 0; i < todo.length; i += BATCH) batches.push(todo.slice(i, i + BATCH));
  console.log(`${targets.length} places, ${todo.length} to do in ${batches.length} batches`);

  const out = await Deno.open(outPath, { append: true, create: true });
  const doneFile = await Deno.open(donePath, { append: true, create: true });
  const enc = new TextEncoder();
  let next = 0;
  let found = 0;
  let checked = 0;
  const started = Date.now();

  // The overpass-api.de hosts (the main name, lz4., z.) share one queue that allows two requests per
  // client; the mirrors are separate servers that come and go.
  const main = ['https://overpass-api.de/api/interpreter', 'https://lz4.overpass-api.de/api/interpreter', 'https://z.overpass-api.de/api/interpreter'];
  const mirrors = OVERPASS_ENDPOINTS.filter((e) => !e.includes('overpass-api.de'));

  async function worker(hosts: string[], maxFailuresInRow: number) {
    let attempt = 0;
    let failuresInRow = 0;
    while (next < batches.length && failuresInRow < maxFailuresInRow) {
      const batch = batches[next++]!;
      const endpoint = hosts[attempt++ % hosts.length]!;
      try {
        const res = await lookupAddresses(batch, endpoint, 280_000);
        await out.write(enc.encode(res.map((r) => JSON.stringify(r) + '\n').join('')));
        await doneFile.write(enc.encode(batch.map((t) => t.id + '\n').join('')));
        found += res.length;
        checked += batch.length;
        failuresInRow = 0;
        const min = (Date.now() - started) / 60_000;
        console.log(`${checked}/${todo.length} checked, ${found} found, ${min.toFixed(1)} min (${new URL(endpoint).host})`);
      } catch (e) {
        failuresInRow++;
        console.error(`${new URL(endpoint).host}: ${(e instanceof Error ? e.message : String(e)).replace(/\s+/g, ' ').slice(0, 160)}`);
        batches.push(batch);
        await new Promise((r) => setTimeout(r, Math.min(120_000, 15_000 * failuresInRow)));
      }
    }
  }

  await Promise.all([worker(main, 30), worker(main, 30), ...mirrors.map((m) => worker([m], 8))]);
  out.close();
  doneFile.close();
  console.log(`done: ${checked} checked, ${found} found`);
}

async function sql(foundPath: string, outDir: string) {
  const rows = (await Deno.readTextFile(foundPath))
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l) as { id: string; address: string; source: string | null });
  await Deno.mkdir(outDir, { recursive: true });
  const quote = (s: string) => `'${s.replace(/'/g, "''")}'`;
  let part = 0;
  for (let i = 0; i < rows.length; ) {
    const chunk: typeof rows = [];
    let size = 0;
    while (i < rows.length && size < 900_000) {
      const r = rows[i++]!;
      chunk.push({ id: r.id, address: r.address, source: r.source });
      size += r.address.length * 3 + 80;
    }
    await Deno.writeTextFile(join(outDir, `part-${String(++part).padStart(3, '0')}.sql`), `select public.save_address_lookup(${quote(JSON.stringify(chunk))}::jsonb);\n`);
  }
  console.log(`${rows.length} rows in ${part} files under ${outDir}`);
}

const [mode, a, b] = Deno.args;
if (mode === 'lookup' && a && b) await lookup(a, b);
else if (mode === 'sql' && a && b) await sql(a, b);
else {
  console.error('usage: backfill-addresses.ts lookup <targets.json> <found.jsonl> | sql <found.jsonl> <outdir>');
  Deno.exit(1);
}
