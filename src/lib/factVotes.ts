import type { FactKey, FactValue, PlaceFactEntry } from './types';

export interface FactVotes {
  /** Votes per answer, keyed by `voteId(value)`; includes the user's own answer even while it is under review. */
  counts: Map<string, number>;
  /** The user's own answer, if they gave one. */
  mine: FactValue | null;
  /** Whether the user's answer still waits for moderation, so others do not count it yet. */
  minePending: boolean;
}

export function voteId(value: FactValue): string {
  return JSON.stringify(value);
}

/** The user's current answer: a change under review counts, a removal or a rejected answer does not. */
function ownValue(e: PlaceFactEntry): FactValue | null {
  if (e.pending_delete) return null;
  if (e.pending_value != null) return e.pending_value;
  return e.status === 'rejected' ? null : e.value;
}

/** How many members picked each answer for one fact. */
export function factVotes(entries: PlaceFactEntry[], key: FactKey): FactVotes {
  const counts = new Map<string, number>();
  let mine: FactValue | null = null;
  let minePending = false;
  for (const e of entries) {
    if (e.key !== key) continue;
    let value: FactValue | null;
    if (e.is_own) {
      value = ownValue(e);
      mine = value;
      minePending = value !== null && (e.status !== 'approved' || e.pending_value != null);
    } else {
      value = e.status == null || e.status === 'approved' ? e.value : null;
    }
    if (value === null) continue;
    const id = voteId(value);
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return { counts, mine, minePending };
}

/**
 * The answer most members picked among `options`. Ties go to `fallback` (what the place shows
 * today), then to the order of `options`. Without any votes, `fallback` if it is one of the options.
 */
export function leadingVote(votes: FactVotes, options: FactValue[], fallback: FactValue | null): FactValue | null {
  const ids = options.map(voteId);
  const fallbackId = fallback === null ? null : voteId(fallback);
  let best: number | null = null;
  let bestCount = 0;
  ids.forEach((id, i) => {
    const n = votes.counts.get(id) ?? 0;
    if (n > bestCount || (n === bestCount && n > 0 && id === fallbackId)) {
      best = i;
      bestCount = n;
    }
  });
  if (best !== null) return options[best]!;
  return fallbackId !== null && ids.includes(fallbackId) ? fallback : null;
}

/** The user's entries after picking `value` (or removing their answer with `null`), before the server answers. */
export function withOwnVote(entries: PlaceFactEntry[], key: FactKey, value: FactValue | null): PlaceFactEntry[] {
  const own = entries.find((e) => e.is_own && e.key === key);
  const rest = entries.filter((e) => e !== own);
  if (value === null) return rest;
  return [
    {
      key,
      value,
      pending_value: null,
      status: own?.status === 'approved' ? 'approved' : 'pending',
      pending_delete: false,
      author_name: own?.author_name ?? null,
      is_own: true,
      updated_at: new Date().toISOString(),
    },
    ...rest,
  ];
}
