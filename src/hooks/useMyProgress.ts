import { useQuery } from '@/hooks/useQuery';
import { useAuth } from '@/lib/auth';
import { isSupabaseConfigured } from '@/lib/env';
import { getMyProgress } from '@/lib/queries';

/** Streak and ranks of the signed-in user; refetches whenever their points change. */
export function useMyProgress() {
  const { user, profile } = useAuth();
  const points = profile?.points ?? 0;
  return useQuery(`my-progress:${user?.id}:${points}`, getMyProgress, Boolean(user) && isSupabaseConfigured);
}
