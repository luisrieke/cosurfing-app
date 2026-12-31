import { useEffect, useRef } from 'react';

import { useQuery } from '@/hooks/useQuery';
import { getPlaceAbout } from '@/lib/queries';

const POLL_MS = 4000;
const MAX_POLLS = 6;

/** The About text of a place; asks again for a short while when it is being written right now. */
export function usePlaceAbout(placeId: string | undefined, enabled: boolean) {
  const query = useQuery(`about:${placeId}`, () => getPlaceAbout(placeId!), enabled && Boolean(placeId));
  const { data, refetch } = query;
  const polls = useRef(0);

  useEffect(() => {
    polls.current = 0;
  }, [placeId]);

  useEffect(() => {
    if (data?.status !== 'pending' || polls.current >= MAX_POLLS) return;
    const timer = setTimeout(() => {
      polls.current++;
      void refetch(true);
    }, POLL_MS);
    return () => clearTimeout(timer);
  }, [data, refetch]);

  return query;
}
