// Sends queued contributor emails (public.contributor_emails): "your review is live", "How was X?",
// the monthly impact digest, "X started following you" and the Local Guide welcome, plus trip invites
// (public.trip_invite_emails, kind trip_invite) and review requests (public.review_invites, kind
// review_invite). POST is invoked by pg_cron through invoke_crawler,
// authenticated with the crawler secret; ?only=kind1,kind2 limits the kinds sent.
// GET ?unsubscribe=<token>&type=<kind> is the one-click unsubscribe link of one email type; without
// type it is the old link that turns off all contribution emails.

import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';

import { emailConfigured, sendEmail } from '../_shared/email.ts';
import {
  type Email,
  EMAIL_TYPE_LABELS,
  type EmailType,
  type Follower,
  guideWelcomeEmail,
  impactDigestEmail,
  newFollowerEmail,
  reviewInviteEmail,
  reviewLiveEmail,
  type Suggestion,
  tripInviteEmail,
  type Unsubscribe,
  unsubscribedPage,
  visitPromptEmail,
} from './templates.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const SITE_URL = (Deno.env.get('SITE_URL') ?? 'https://cosurfing.app').replace(/\/$/, '');
const BATCH = 50;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Kind = 'review_live' | 'visit_prompt' | 'impact_digest' | 'guide_welcome' | 'new_follower';
type OptOutKind = Exclude<EmailType, 'all'>;

interface Row {
  id: string;
  kind: Kind;
  user_id: string;
  place_id: string | null;
  place_name: string | null;
  place_slug: string | null;
  city_id: string | null;
  city_name: string | null;
  city_slug: string | null;
  display_name: string;
  email_token: string;
  payload: { views?: number; unlocks?: number; reviews?: number; message?: string; follower_id?: string };
  attempts: number;
}

interface TripInviteRow {
  id: string;
  kind: 'member' | 'email';
  attempts: number;
  trip_id: string;
  trip_name: string;
  trip_region: string | null;
  trip_country_name: string | null;
  starts_on: string;
  ends_on: string | null;
  note: string | null;
  inviter_name: string;
  inviter_avatar_path: string | null;
  user_id: string | null;
  display_name: string;
  email_token: string | null;
  email: string | null;
  join_token: string | null;
}

function tripPlace(row: TripInviteRow): string {
  const country = row.trip_country_name?.trim();
  return country && country !== row.trip_name ? `${row.trip_name}, ${country}` : row.trip_name;
}

// Invite emails are claimed row by row, so a run started by an invite and the cron never send one twice.
async function sendTripInvites(sb: SupabaseClient): Promise<number> {
  const { data, error } = await sb.rpc('claim_trip_invite_emails', { p_limit: BATCH });
  if (error) throw new Error(error.message);
  let sent = 0;
  for (const row of (data ?? []) as TripInviteRow[]) {
    try {
      let to = row.email;
      if (row.kind === 'member' && row.user_id) {
        const { data: user } = await sb.auth.admin.getUserById(row.user_id);
        to = user.user?.email ?? null;
      }
      if (!to) {
        await sb.from('trip_invite_emails').update({ skipped: 'no_recipient' }).eq('id', row.id);
        continue;
      }
      const unsub = row.kind === 'member' && row.email_token ? unsubscribe(row.email_token, 'trip_invite') : null;
      const url =
        row.kind === 'member' ? `${SITE_URL}/trip/${row.trip_id}?src=email_invite` : `${SITE_URL}/trip/join/${row.join_token}?src=email_invite`;
      const email = tripInviteEmail({
        site: SITE_URL,
        name: row.kind === 'member' ? row.display_name : '',
        inviterName: row.inviter_name.trim() || 'A Cosurfer',
        inviterAvatarUrl: row.inviter_avatar_path ? `${SUPABASE_URL}/storage/v1/object/public/avatars/${row.inviter_avatar_path}` : null,
        trip: { place: tripPlace(row), startsOn: row.starts_on, endsOn: row.ends_on, note: row.note?.trim() || null },
        url,
        unsubscribe: unsub,
      });
      const headers = unsub ? { 'List-Unsubscribe': `<${unsub.url}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } : undefined;
      await sendEmail({ to, subject: email.subject, html: email.html, text: email.text, headers });
      await sb.from('trip_invite_emails').update({ sent_at: new Date().toISOString(), last_error: null }).eq('id', row.id);
      sent++;
    } catch (e) {
      const message = (e instanceof Error ? e.message : String(e)).slice(0, 500);
      await sb.from('trip_invite_emails').update({ claimed_at: null, last_error: message }).eq('id', row.id);
    }
  }
  return sent;
}

interface ReviewInviteRow {
  id: string;
  attempts: number;
  place_name: string;
  place_slug: string;
  city_name: string | null;
  inviter_name: string;
  inviter_avatar_path: string | null;
  inviter_rating: number | null;
  user_id: string;
  display_name: string;
  email_token: string;
}

// Claimed row by row like trip invites, so a run started by an invite and the cron never send one twice.
async function sendReviewInvites(sb: SupabaseClient): Promise<number> {
  const { data, error } = await sb.rpc('claim_review_invite_emails', { p_limit: BATCH });
  if (error) throw new Error(error.message);
  let sent = 0;
  for (const row of (data ?? []) as ReviewInviteRow[]) {
    try {
      const { data: user } = await sb.auth.admin.getUserById(row.user_id);
      const to = user.user?.email ?? null;
      if (!to) {
        await sb.from('review_invites').update({ skipped: 'no_recipient' }).eq('id', row.id);
        continue;
      }
      const unsub = unsubscribe(row.email_token, 'review_invite');
      const email = reviewInviteEmail({
        site: SITE_URL,
        name: row.display_name,
        inviterName: row.inviter_name.trim() || 'A Cosurfer',
        inviterAvatarUrl: row.inviter_avatar_path ? `${SUPABASE_URL}/storage/v1/object/public/avatars/${row.inviter_avatar_path}` : null,
        inviterRating: row.inviter_rating,
        place: { name: row.place_name, slug: row.place_slug, city: row.city_name },
        unsubscribe: unsub,
      });
      const headers = { 'List-Unsubscribe': `<${unsub.url}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' };
      await sendEmail({ to, subject: email.subject, html: email.html, text: email.text, headers });
      await sb.from('review_invites').update({ sent_at: new Date().toISOString(), last_error: null }).eq('id', row.id);
      sent++;
    } catch (e) {
      const message = (e instanceof Error ? e.message : String(e)).slice(0, 500);
      await sb.from('review_invites').update({ claimed_at: null, last_error: message }).eq('id', row.id);
    }
  }
  return sent;
}

function isOptOutKind(kind: string | null): kind is OptOutKind {
  return kind !== null && kind !== 'all' && kind in EMAIL_TYPE_LABELS;
}

function unsubscribe(token: string, kind: OptOutKind): Unsubscribe {
  return {
    url: `${SUPABASE_URL}/functions/v1/contributor-emails?unsubscribe=${token}&type=${kind}`,
    settingsUrl: `${SITE_URL}/account/emails`,
  };
}

async function suggestions(sb: SupabaseClient, row: Row): Promise<Suggestion[]> {
  if (!row.city_id) return [];
  const { data } = await sb.rpc('contributor_email_suggestions', {
    p_user: row.user_id,
    p_city: row.city_id,
    p_exclude: row.place_id,
    p_limit: 3,
  });
  return (data ?? []) as Suggestion[];
}

async function followers(sb: SupabaseClient, userId: string, rows: Row[]): Promise<Follower[]> {
  const ids = rows.map((r) => r.payload.follower_id).filter((id): id is string => Boolean(id && UUID.test(id)));
  if (ids.length === 0) return [];
  const [{ data: profiles }, { data: back }] = await Promise.all([
    sb.from('profiles').select('id, display_name, avatar_path').in('id', ids),
    sb.from('follows').select('followee_id').eq('follower_id', userId).in('followee_id', ids),
  ]);
  const followedBack = new Set(((back ?? []) as { followee_id: string }[]).map((f) => f.followee_id));
  type Profile = { id: string; display_name: string | null; avatar_path: string | null };
  const byId = new Map(((profiles ?? []) as Profile[]).map((p) => [p.id, p]));
  return ids
    .map((id) => byId.get(id))
    .filter((p): p is Profile => p !== undefined)
    .map((p) => ({
      id: p.id,
      name: p.display_name?.trim() || 'A Cosurfer',
      avatarUrl: p.avatar_path ? `${SUPABASE_URL}/storage/v1/object/public/avatars/${p.avatar_path}` : null,
      followedBack: followedBack.has(p.id),
    }));
}

// rows holds several queued emails only for new_follower, which bundles everyone who followed
// the member since the last run into one email.
async function compose(sb: SupabaseClient, row: Row, rows: Row[]): Promise<Email | null> {
  const city = row.city_slug && row.city_name ? { name: row.city_name, slug: row.city_slug } : null;
  const place = row.place_slug && row.place_name ? { name: row.place_name, slug: row.place_slug } : null;
  if (row.kind === 'new_follower') {
    const list = await followers(sb, row.user_id, rows);
    if (list.length === 0) return null;
    return newFollowerEmail({
      site: SITE_URL,
      name: row.display_name,
      followers: list,
      followersUrl: `${SITE_URL}/u/${row.user_id}?list=followers&src=email_follow`,
      unsubscribe: unsubscribe(row.email_token, 'new_follower'),
    });
  }
  if (row.kind === 'review_live') {
    if (!place) return null;
    return reviewLiveEmail({
      site: SITE_URL,
      name: row.display_name,
      place,
      city,
      suggestions: await suggestions(sb, row),
      unsubscribe: unsubscribe(row.email_token, 'review_live'),
    });
  }
  if (row.kind === 'guide_welcome') {
    const message = (row.payload.message ?? '').trim();
    if (!message) return null;
    return guideWelcomeEmail({ site: SITE_URL, name: row.display_name, message, city, profileUrl: `${SITE_URL}/u/${row.user_id}` });
  }
  if (row.kind === 'visit_prompt') {
    if (!place) return null;
    return visitPromptEmail({ site: SITE_URL, name: row.display_name, place, unsubscribe: unsubscribe(row.email_token, 'visit_prompt') });
  }
  return impactDigestEmail({
    site: SITE_URL,
    name: row.display_name,
    views: Number(row.payload.views ?? 0),
    unlocks: Number(row.payload.unlocks ?? 0),
    reviews: Number(row.payload.reviews ?? 0),
    city,
    suggestions: await suggestions(sb, row),
    unsubscribe: unsubscribe(row.email_token, 'impact_digest'),
  });
}

function groups(rows: Row[]): Row[][] {
  const out: Row[][] = [];
  const follows = new Map<string, Row[]>();
  for (const row of rows) {
    if (row.kind !== 'new_follower') {
      out.push([row]);
      continue;
    }
    const group = follows.get(row.user_id);
    if (group) group.push(row);
    else {
      const next = [row];
      follows.set(row.user_id, next);
      out.push(next);
    }
  }
  return out;
}

Deno.serve(async (req) => {
  const sb = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false } });

  // GET from the footer link, POST from mail clients' one-click unsubscribe (RFC 8058).
  const params = new URL(req.url).searchParams;
  const token = params.get('unsubscribe');
  if (token !== null && (req.method === 'GET' || req.method === 'POST')) {
    const type = params.get('type');
    const kind = isOptOutKind(type) ? type : null;
    let ok = false;
    if (UUID.test(token)) {
      const { data } = kind
        ? await sb.rpc('email_unsubscribe', { p_token: token, p_kind: kind })
        : await sb.rpc('contributor_unsubscribe', { p_token: token });
      ok = data === true;
    }
    return new Response(unsubscribedPage(SITE_URL, ok, kind), { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
  }
  if (req.method !== 'POST') return new Response('method_not_allowed', { status: 405 });

  const secret = req.headers.get('x-crawler-secret') ?? '';
  const { data: ok } = await sb.rpc('check_crawler_secret', { p_secret: secret });
  if (!secret || ok !== true) return new Response('unauthorized', { status: 401 });

  if (!emailConfigured()) return Response.json({ error: 'email_not_configured' }, { status: 503 });

  const only = params.get('only');
  const requested = only ? only.split(',').map((k) => k.trim()).filter(Boolean) : null;
  const kinds = requested ? requested.filter((k) => k !== 'trip_invite' && k !== 'review_invite') : null;

  let sent = 0;
  if (!requested || requested.includes('trip_invite')) {
    try {
      sent += await sendTripInvites(sb);
    } catch (e) {
      return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
    }
  }
  if (!requested || requested.includes('review_invite')) {
    try {
      sent += await sendReviewInvites(sb);
    } catch (e) {
      return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
    }
  }
  if (kinds && kinds.length === 0) return Response.json({ sent });

  const { data, error } = await sb.rpc('contributor_email_batch', { p_limit: BATCH, p_kinds: kinds });
  if (error) return Response.json({ error: error.message }, { status: 500 });

  for (const rows of groups((data ?? []) as Row[])) {
    const row = rows[0];
    const ids = rows.map((r) => r.id);
    try {
      const { data: user } = await sb.auth.admin.getUserById(row.user_id);
      const to = user.user?.email ?? null;
      const email = to ? await compose(sb, row, rows) : null;
      if (!to || !email) {
        await sb.from('contributor_emails').update({ skipped: to ? 'no_content' : 'no_recipient' }).in('id', ids);
        continue;
      }
      const headers = isOptOutKind(row.kind)
        ? {
            'List-Unsubscribe': `<${unsubscribe(row.email_token, row.kind).url}>`,
            'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
          }
        : undefined;
      await sendEmail({ to, subject: email.subject, html: email.html, text: email.text, headers });
      await sb.from('contributor_emails').update({ sent_at: new Date().toISOString(), last_error: null }).in('id', ids);
      sent++;
    } catch (e) {
      const message = (e instanceof Error ? e.message : String(e)).slice(0, 500);
      for (const r of rows) {
        await sb.from('contributor_emails').update({ attempts: r.attempts + 1, last_error: message }).eq('id', r.id);
      }
    }
  }
  return Response.json({ sent });
});
