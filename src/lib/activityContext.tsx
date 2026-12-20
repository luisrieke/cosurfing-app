import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';

import type { ActivityCounts } from './activity';
import { useAuth } from './auth';
import { isSupabaseConfigured } from './env';
import { getActivityCounts, markActivitySeen } from './queries';

const POLL_MS = 60_000;
const NONE: ActivityCounts = { likes: 0, follows: 0, trips: 0 };

interface ActivityState {
  /** Likes, new followers and trip invites since the member last opened their activity. */
  counts: ActivityCounts;
  refresh: () => void;
  /** Clears the badge, here and on the server. */
  markSeen: () => Promise<void>;
}

const ActivityContext = createContext<ActivityState>({
  counts: NONE,
  refresh: () => undefined,
  markSeen: async () => undefined,
});

/** Keeps the heart's badge up to date for signed-in members: on sign-in, every minute and when the app comes back. */
export function ActivityProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const userId = user?.id ?? null;
  // Counts belong to the member they were loaded for, so signing out or switching accounts never shows stale ones.
  const [state, setState] = useState<{ userId: string | null; counts: ActivityCounts }>({ userId: null, counts: NONE });
  const counts = state.userId === userId && userId ? state.counts : NONE;
  const runId = useRef(0);

  const refresh = useCallback(() => {
    if (!userId || !isSupabaseConfigured) return;
    const id = ++runId.current;
    getActivityCounts()
      .then((next) => {
        if (id === runId.current) setState({ userId, counts: next });
      })
      .catch(() => undefined);
  }, [userId]);

  useEffect(() => {
    runId.current++;
    if (!userId) return;
    refresh();
    const timer = setInterval(refresh, POLL_MS);
    const sub = AppState.addEventListener('change', (s) => s === 'active' && refresh());
    const onVisible = () => document.visibilityState === 'visible' && refresh();
    if (Platform.OS === 'web' && typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      sub.remove();
      if (Platform.OS === 'web' && typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisible);
    };
  }, [userId, refresh]);

  const markSeen = useCallback(async () => {
    if (!userId) return;
    runId.current++;
    setState({ userId, counts: NONE });
    await markActivitySeen().catch(() => undefined);
  }, [userId]);

  const value = useMemo(() => ({ counts, refresh, markSeen }), [counts, refresh, markSeen]);
  return <ActivityContext.Provider value={value}>{children}</ActivityContext.Provider>;
}

export function useActivity() {
  return useContext(ActivityContext);
}
