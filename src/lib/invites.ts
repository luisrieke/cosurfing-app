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

/** "Luis" from "Luis Rieke", for the friendlier "Luis invited you …". */
export function firstName(displayName: string): string {
  const trimmed = displayName.trim();
  return trimmed.split(/\s+/)[0] || trimmed;
}
