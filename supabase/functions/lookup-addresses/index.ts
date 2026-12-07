// Fills in street addresses for published places that have none (see lookup.ts for the rules).
// Called every 5 minutes by pg_cron (public.invoke_crawler) while places are waiting.
// Overpass answers a whole batch at once but often refuses Supabase's cloud IPs; QLever then looks
// the places up one by one for the rest of the time budget.
// Deployed with verify_jwt = false; callers send the crawler secret.

import { createClient } from 'npm:@supabase/supabase-js@2';
import { json } from '../_shared/web.ts';
import { type Found, lookupAddresses, lookupAddressesQlever, OVERPASS_ENDPOINTS, type Target } from './lookup.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
// Edge requests are cut off at 150 s.
const BUDGET_MS = 135_000;
const BATCH = 80;

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  const sb = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false } });
  const secret = req.headers.get('x-crawler-secret') ?? '';
  const { data: ok } = await sb.rpc('check_crawler_secret', { p_secret: secret });
  if (!secret || ok !== true) return json({ error: 'unauthorized' }, 401);

  const deadline = Date.now() + BUDGET_MS;
  const { data, error } = await sb.rpc('claim_address_lookup', { p_limit: BATCH });
  if (error) return json({ error: error.message }, 500);
  const targets = (data as Target[] | null) ?? [];
  if (!targets.length) return json({ ok: true, claimed: 0 });

  const errors: string[] = [];
  let found: Found[] | null = null;
  let via = '';
  for (const endpoint of OVERPASS_ENDPOINTS) {
    try {
      found = await lookupAddresses(targets, endpoint, 60_000);
      via = new URL(endpoint).host;
      break;
    } catch (e) {
      errors.push((e instanceof Error ? e.message : String(e)).replace(/\s+/g, ' ').slice(0, 120));
    }
  }
  let checked = new Set(targets.map((t) => t.id));
  if (!found) {
    const res = await lookupAddressesQlever(targets, deadline);
    found = res.found;
    checked = res.done;
    via = 'qlever';
  }

  const { data: saved, error: saveError } = await sb.rpc('save_address_lookup', { p_results: found });
  if (saveError) return json({ error: saveError.message }, 500);
  // Places this run did not get to are claimed again by the next one.
  const skipped = targets.filter((t) => !checked.has(t.id)).map((t) => t.id);
  if (skipped.length) await sb.from('place_address_checks').delete().in('place_id', skipped);
  return json({ ok: true, via, claimed: targets.length, checked: checked.size, found: found.length, saved, overpass_errors: errors });
});
