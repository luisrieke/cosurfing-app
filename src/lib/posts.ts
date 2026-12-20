// Community feed posts are not stored: a post is one member's photos, review and speed tests about
// one place (or retreat) on one UTC day, keyed "<author>:<place or retreat>:<YYYY-MM-DD>" (get_feed).
// Links use "_" instead of ":" so the key reads as one clean path segment: /post/<a>_<b>_<day>.

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const POST_KEY = new RegExp(`^${UUID}:${UUID}:\\d{4}-\\d{2}-\\d{2}$`);

/** The shareable page of one feed post. */
export function postPath(postKey: string): string {
  return `/post/${postKey.replace(/:/g, '_')}`;
}

/** The post key behind a /post/<segment> link, or null when the link is malformed. */
export function postKeyFromSegment(segment: string | null | undefined): string | null {
  if (!segment) return null;
  const key = segment.trim().toLowerCase().replace(/_/g, ':');
  return POST_KEY.test(key) ? key : null;
}
