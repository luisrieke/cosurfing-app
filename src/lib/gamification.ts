/** Streaks and leaderboard, read from public.get_my_progress() and public.get_leaderboard(). */

export type LeaderboardPeriod = 'week' | 'all';

export interface MyProgress {
  streak_weeks: number;
  active_this_week: boolean;
  best_streak: number;
  week_points: number;
  week_rank: number | null;
  /** Points needed to pass the person directly above; null at first place or when unranked. */
  week_gap: number | null;
  week_players: number;
  all_rank: number | null;
  all_gap: number | null;
  all_players: number;
  /** Admins are not ranked. */
  ranked: boolean;
}

export interface LeaderboardEntry {
  rank: number;
  /** Only for signed-in viewers. */
  user_id: string | null;
  display_name: string;
  avatar_path: string | null;
  /** Points in the period: this week, or all time. */
  points: number;
  total_points: number;
  points_pending: number;
  is_guide: boolean;
  streak_weeks: number;
  is_me: boolean;
}

/**
 * none: no streak running. safe: already contributed this week.
 * at_risk: the streak ends on Sunday night unless they contribute this week.
 */
export type StreakState = 'none' | 'safe' | 'at_risk';

export function streakState(p: Pick<MyProgress, 'streak_weeks' | 'active_this_week'>): StreakState {
  if (p.streak_weeks <= 0) return 'none';
  return p.active_this_week ? 'safe' : 'at_risk';
}

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/** Days left in the streak week (Monday to Sunday, Berlin time), counting today: Monday 7, Sunday 1. */
export function daysLeftInWeek(now: Date = new Date()): number {
  const day = new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: 'Europe/Berlin' }).format(now);
  const index = WEEKDAYS.indexOf(day);
  return index < 0 ? 7 : 7 - index;
}

/** Milestones that get a badge on the streak card. */
export const STREAK_MILESTONES = [2, 4, 8, 12, 26, 52] as const;

export function nextMilestone(weeks: number): number | null {
  return STREAK_MILESTONES.find((m) => m > weeks) ?? null;
}
