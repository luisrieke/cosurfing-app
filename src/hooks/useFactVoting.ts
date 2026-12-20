import { useCallback, useEffect, useRef, useState } from 'react';

import { withOwnVote } from '@/lib/factVotes';
import { savePlaceFact } from '@/lib/queries';
import type { FactKey, FactValue, PlaceFactEntry } from '@/lib/types';

export type FactVoteStatus = 'idle' | 'saving' | 'saved' | 'error';

/**
 * Saves one-tap fact answers right away. The answer shows at once; taps are sent one after another
 * so the last one wins, and the facts are reloaded once all of them are through.
 */
export function useFactVoting(
  placeId: string | undefined,
  setEntries: (updater: (prev: PlaceFactEntry[] | undefined) => PlaceFactEntry[] | undefined) => void,
  reload: (silent?: boolean) => Promise<void>,
) {
  const [status, setStatus] = useState<FactVoteStatus>('idle');
  const queue = useRef<Promise<void>>(Promise.resolve());
  const open = useRef(0);
  const failed = useRef(false);
  const fade = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (fade.current) clearTimeout(fade.current);
  }, []);

  const vote = useCallback(
    (key: FactKey, value: FactValue | null) => {
      if (!placeId) return;
      setEntries((prev) => withOwnVote(prev ?? [], key, value));
      if (fade.current) clearTimeout(fade.current);
      setStatus('saving');
      open.current += 1;
      queue.current = queue.current
        .then(() => savePlaceFact(placeId, key, value))
        .catch(() => {
          failed.current = true;
        })
        .then(async () => {
          open.current -= 1;
          if (open.current > 0) return;
          const error = failed.current;
          failed.current = false;
          setStatus(error ? 'error' : 'saved');
          if (!error) fade.current = setTimeout(() => setStatus('idle'), 2000);
          await reload(true);
        });
    },
    [placeId, setEntries, reload],
  );

  return { vote, status };
}
