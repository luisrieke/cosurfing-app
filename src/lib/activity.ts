/**
 * Activity inbox (/activity): likes on your posts and photos, new followers and trip invites, grouped like
 * Instagram's notifications. Pure helpers only, so they can be unit tested without the app runtime.
 */

export type ActivityKind = 'post_like' | 'photo_like' | 'follow' | 'trip_invite' | 'trip_joined';

export interface ActivityEvent {
  kind: ActivityKind;
  created_at: string;
  /** Newer than the last time the member opened their activity. */
  is_new: boolean;
  actor_id: string;
  actor_name: string;
  actor_avatar_path: string | null;
  /** The viewer follows the actor. */
  actor_followed: boolean;
  /** 'post:<post key>' or 'photo:<id>' for likes, 'trip:<id>' for trip events; null for follows. */
  target_key: string | null;
  place_slug: string | null;
  place_name: string | null;
  retreat_slug: string | null;
  retreat_name: string | null;
  thumb_path: string | null;
  /** Trip events: the trip and its place ("Paris, France"). Missing on older responses. */
  trip_id?: string | null;
  trip_name?: string | null;
}

export interface ActivityCounts {
  likes: number;
  follows: number;
  /** New trip invites and members who joined your trips. */
  trips: number;
}

export interface ActivityActor {
  id: string;
  name: string;
  avatar_path: string | null;
  followed: boolean;
}

export interface ActivityGroup {
  key: string;
  kind: ActivityKind;
  /** Newest first, each member once. */
  actors: ActivityActor[];
  latest_at: string;
  is_new: boolean;
  place_slug: string | null;
  place_name: string | null;
  retreat_slug: string | null;
  retreat_name: string | null;
  thumb_path: string | null;
  trip_id: string | null;
  trip_name: string | null;
}

export type ActivitySectionKey = 'new' | 'today' | 'yesterday' | 'week' | 'month' | 'earlier';

export interface ActivitySection {
  key: ActivitySectionKey;
  groups: ActivityGroup[];
}

const SECTION_ORDER: ActivitySectionKey[] = ['new', 'today', 'yesterday', 'week', 'month', 'earlier'];
const DAY = 24 * 60 * 60 * 1000;

function startOfDay(t: number): number {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/** Which section an event falls into, by the viewer's local calendar. */
export function activitySection(event: Pick<ActivityEvent, 'created_at' | 'is_new'>, now: number = Date.now()): ActivitySectionKey {
  if (event.is_new) return 'new';
  const t = new Date(event.created_at).getTime();
  const today = startOfDay(now);
  if (t >= today) return 'today';
  if (t >= today - DAY) return 'yesterday';
  if (t >= today - 7 * DAY) return 'week';
  if (t >= today - 30 * DAY) return 'month';
  return 'earlier';
}

/**
 * Groups events into sections, newest first. Within a section, likes on the same post or photo
 * become one row ("Anna, Ben and 3 others liked your post"); every follow is its own row, so it
 * can carry a Follow back button.
 */
export function groupActivity(events: ActivityEvent[], now: number = Date.now()): ActivitySection[] {
  const sorted = [...events].sort((a, b) => b.created_at.localeCompare(a.created_at));
  const sections = new Map<ActivitySectionKey, Map<string, ActivityGroup>>();
  for (const e of sorted) {
    const section = activitySection(e, now);
    let groups = sections.get(section);
    if (!groups) {
      groups = new Map();
      sections.set(section, groups);
    }
    const key = e.kind === 'follow' || !e.target_key ? `${e.kind}:${e.actor_id}:${e.created_at}` : `${e.kind}:${e.target_key}`;
    const actor: ActivityActor = { id: e.actor_id, name: e.actor_name, avatar_path: e.actor_avatar_path, followed: e.actor_followed };
    const group = groups.get(key);
    if (group) {
      if (!group.actors.some((a) => a.id === actor.id)) group.actors.push(actor);
      group.is_new ||= e.is_new;
      group.thumb_path ??= e.thumb_path;
    } else {
      groups.set(key, {
        key: `${section}:${key}`,
        kind: e.kind,
        actors: [actor],
        latest_at: e.created_at,
        is_new: e.is_new,
        place_slug: e.place_slug,
        place_name: e.place_name,
        retreat_slug: e.retreat_slug,
        retreat_name: e.retreat_name,
        thumb_path: e.thumb_path,
        trip_id: e.trip_id ?? null,
        trip_name: e.trip_name ?? null,
      });
    }
  }
  return SECTION_ORDER.flatMap((key) => {
    const groups = sections.get(key);
    return groups && groups.size > 0 ? [{ key, groups: [...groups.values()] }] : [];
  });
}

/**
 * The names a row spells out and how many more members it sums up: one or two names, or two
 * names and "N others" from three members on.
 */
export function activityNames(actors: Pick<ActivityActor, 'name'>[]): { names: string[]; others: number } {
  if (actors.length <= 2) return { names: actors.map((a) => a.name), others: 0 };
  return { names: actors.slice(0, 2).map((a) => a.name), others: actors.length - 2 };
}

/** Badge text: "9+" from ten on. */
export function badgeCount(n: number): string {
  return n > 9 ? '9+' : String(n);
}
