const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The link a member shares to ask others to review a place: "/place/<slug>/invite/<their user id>". */
export function reviewInvitePath(slug: string, inviterId: string): string {
  return `/place/${encodeURIComponent(slug)}/invite/${inviterId}`;
}

/** The inviter's user id from the last path segment, or null if it is not a user id. */
export function inviterFromSegment(segment: string | null | undefined): string | null {
  const id = (segment ?? '').trim().toLowerCase();
  return UUID.test(id) ? id : null;
}

/** A trip's join link, either its shared link or a personal email invite: "/trip/join/<token>". */
export function tripJoinPath(token: string): string {
  return `/trip/join/${token}`;
}

/** The token from a join link's last path segment, or null if it cannot be one. */
export function tokenFromSegment(segment: string | null | undefined): string | null {
  return inviterFromSegment(segment);
}

/** Same rule as invite_to_trip_by_email: something@something.tld, no spaces. */
export function looksLikeEmail(value: string): boolean {
  const email = value.trim();
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

/** A WhatsApp link that opens a chat picker with the message and link filled in. */
export function whatsAppShareUrl(text: string, url: string): string {
  return `https://wa.me/?text=${encodeURIComponent(`${text} ${url}`)}`;
}

/** At most this many members per request to invite_to_review; the server refuses more. */
export const REVIEW_INVITE_BATCH = 20;

export interface ReviewInviteOutcome {
  /** Members who now count as asked (newly or before), to show as "Invited". */
  invited: string[];
  sent: number;
  alreadyReviewed: string[];
  /** The first limit hit, if any: 'place_limit' beats 'rate_limited' beats 'recipient_limit'. */
  limit: 'place_limit' | 'rate_limited' | 'recipient_limit' | null;
}

/** Sums up the per-member results of invite_to_review for the invite sheet. */
export function reviewInviteOutcome(rows: { user_id: string; result: string }[]): ReviewInviteOutcome {
  const out: ReviewInviteOutcome = { invited: [], sent: 0, alreadyReviewed: [], limit: null };
  const limits = ['place_limit', 'rate_limited', 'recipient_limit'] as const;
  for (const row of rows) {
    if (row.result === 'invited' || row.result === 'already_invited') out.invited.push(row.user_id);
    if (row.result === 'invited') out.sent++;
    if (row.result === 'already_reviewed') out.alreadyReviewed.push(row.user_id);
    const hit = limits.find((l) => l === row.result);
    if (hit && (out.limit === null || limits.indexOf(hit) < limits.indexOf(out.limit))) out.limit = hit;
  }
  return out;
}

/** "Luis" from "Luis Rieke", for the friendlier "Luis invited you …". */
export function firstName(displayName: string): string {
  const trimmed = displayName.trim();
  return trimmed.split(/\s+/)[0] || trimmed;
}
