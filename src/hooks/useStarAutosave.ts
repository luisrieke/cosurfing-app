import { useCallback, useEffect, useRef, useState } from 'react';

import { saveReviewStars } from '@/lib/queries';
import type { ReviewStars } from '@/lib/reviewStars';
import type { ReviewSource } from '@/lib/types';

export type StarSaveStatus = 'idle' | 'saving' | 'saved' | 'error';

/**
 * Saves review stars right after each tap. Taps go out one after another and only the latest stars are
 * sent, so quick taps end up as the last one; `onSaved` runs once everything is through.
 */
export function useStarAutosave(
  userId: string | undefined,
  placeId: string | undefined,
  source: ReviewSource,
  onSaved?: () => void,
) {
  const [status, setStatus] = useState<StarSaveStatus>('idle');
  const queue = useRef<Promise<void>>(Promise.resolve());
  const latest = useRef<ReviewStars | null>(null);
  const open = useRef(0);
  const failed = useRef(false);
  const fade = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onSavedRef = useRef(onSaved);

  useEffect(() => {
    onSavedRef.current = onSaved;
  }, [onSaved]);

  useEffect(() => () => {
    if (fade.current) clearTimeout(fade.current);
  }, []);

  const save = useCallback(
    (stars: ReviewStars) => {
      if (!userId || !placeId || stars.rating < 1) return;
      latest.current = stars;
      if (fade.current) clearTimeout(fade.current);
      setStatus('saving');
      open.current += 1;
      queue.current = queue.current
        .then(async () => {
          const next = latest.current;
          latest.current = null;
          if (next) await saveReviewStars(userId, placeId, next, source);
        })
        .catch(() => {
          failed.current = true;
        })
        .then(() => {
          open.current -= 1;
          if (open.current > 0) return;
          const error = failed.current;
          failed.current = false;
          setStatus(error ? 'error' : 'saved');
          if (!error) fade.current = setTimeout(() => setStatus('idle'), 2000);
          onSavedRef.current?.();
        });
    },
    [userId, placeId, source],
  );

  return { save, status };
}
