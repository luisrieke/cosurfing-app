/** Points per contribution. Reviews must match public.review_points() and contribution_totals(). */
export const POINTS = {
  stars: 3,
  text: 10,
  longTextBonus: 10,
  longTextChars: 200,
  firstReview: 5,
  photo: 5,
  fact: 2,
} as const;

export type RewardKey = 'rating' | 'text' | 'longText' | 'first' | 'photos' | 'facts';

export interface RewardLine {
  key: RewardKey;
  points: number;
  /** How many items the line counts (photos, facts). */
  count?: number;
}

export interface ReviewRewardInput {
  body: string;
  /** The place had no review yet when this one was written. */
  first: boolean;
  photos?: number;
  facts?: number;
}

/** Points for the review alone (no photos or facts). */
export function reviewPoints(body: string | null | undefined, first = false): number {
  const len = (body ?? '').trim().length;
  const base = len === 0 ? POINTS.stars : len >= POINTS.longTextChars ? POINTS.text + POINTS.longTextBonus : POINTS.text;
  return base + (first ? POINTS.firstReview : 0);
}

/** The lines of the thank-you screen, in the order Google shows them. */
export function reviewReward(input: ReviewRewardInput): { lines: RewardLine[]; total: number } {
  const len = input.body.trim().length;
  const lines: RewardLine[] = [{ key: 'rating', points: POINTS.stars }];
  if (len > 0) lines.push({ key: 'text', points: POINTS.text - POINTS.stars });
  if (len >= POINTS.longTextChars) lines.push({ key: 'longText', points: POINTS.longTextBonus });
  if (input.first) lines.push({ key: 'first', points: POINTS.firstReview });
  if (input.photos) lines.push({ key: 'photos', points: input.photos * POINTS.photo, count: input.photos });
  if (input.facts) lines.push({ key: 'facts', points: input.facts * POINTS.fact, count: input.facts });
  return { lines, total: lines.reduce((sum, l) => sum + l.points, 0) };
}

/** Points for facts added to a review that already exists. */
export function factsReward(facts: number): { lines: RewardLine[]; total: number } | null {
  if (facts <= 0) return null;
  const points = facts * POINTS.fact;
  return { lines: [{ key: 'facts', points, count: facts }], total: points };
}

/**
 * Short score for tight spots like the header: 950, 1.2k, 4k, 12k, 1.5M. Rounds down, so it never
 * shows more points than someone has.
 */
export function compactPoints(n: number): string {
  const v = Math.max(0, Math.floor(n));
  if (v < 1000) return String(v);
  const [div, unit] = v < 1_000_000 ? [1000, 'k'] : [1_000_000, 'M'];
  const whole = v / div;
  const shown = whole < 10 ? Math.floor(whole * 10) / 10 : Math.floor(whole);
  return `${String(shown)}${unit}`;
}

/** Kinds of rows in the points history, as public.points_history_events() names them. */
export type PointsKind =
  | 'review'
  | 'retreat_review'
  | 'retreat_details'
  | 'photos'
  | 'suggestion'
  | 'speed_test'
  | 'facts'
  | 'menu'
  | 'offers';

export interface PointsHistoryEntry {
  kind: PointsKind;
  created_at: string;
  points: number;
  /** Photos, facts, offers and pop-up details of one place and day are one row. */
  item_count: number;
  /** Still under review: counted in the score, not yet for the level. */
  pending: boolean;
  /** Includes the first-review bonus. */
  first: boolean;
  place_name: string | null;
  /** Only for published places. */
  place_slug: string | null;
  retreat_name: string | null;
  retreat_slug: string | null;
}

export interface PointsBreakdownEntry {
  kind: PointsKind;
  items: number;
  points: number;
  points_pending: number;
}
