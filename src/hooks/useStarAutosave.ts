import { useCallback, useEffect, useRef, useState } from 'react';

import { saveReviewStars, saveReviewText } from '@/lib/queries';
import type { ReviewStars } from '@/lib/reviewStars';
import type { ReviewSource } from '@/lib/types';

export type StarSaveStatus = 'idle' | 'saving' | 'saved' | 'error';

/**
 * Saves review stars right after each tap. Taps go out one after another and only the latest stars are
 * sent, so quick taps end up as the last one; `onSaved` runs once everything is through.
 * `saveText` goes through the same line, so a text save and a star save never overwrite each other.
 */
export function useStarAutosave(
  userId: string | undefined,
  placeId: string | undefined,
  source: ReviewSource,
  onSaved?: () => void,
) {
  const [status, setStatus] = useState<StarSaveStatus>('idle');
  const [textStatus, setTextStatus] = useState<StarSaveStatus>('idle');
  const queue = useRef<Promise<void>>(Promise.resolve());
  const latest = useRef<ReviewStars | null>(null);
  const open = useRef(0);
  const failed = useRef(false);
  const fade = useRef<ReturnType<typeof setTimeout> | null>(null);
  const textFade = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onSavedRef = useRef(onSaved);

  useEffect(() => {
    onSavedRef.current = onSaved;
  }, [onSaved]);

  useEffect(() => () => {
    if (fade.current) clearTimeout(fade.current);
    if (textFade.current) clearTimeout(textFade.current);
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

  /** Saves the review text on its own; needs a review, so call it only after an overall rating. Resolves to whether it went through. */
  const saveText = useCallback(
    (body: string): Promise<boolean> => {
      if (!userId || !placeId) return Promise.resolve(false);
      if (textFade.current) clearTimeout(textFade.current);
      setTextStatus('saving');
      const done = queue.current.then(() => saveReviewText(userId, placeId, body)).then(
        () => true,
        () => false,
      );
      queue.current = done.then(() => undefined);
      return done.then((ok) => {
        setTextStatus(ok ? 'saved' : 'error');
        if (ok) {
          textFade.current = setTimeout(() => setTextStatus('idle'), 2500);
          onSavedRef.current?.();
        }
        return ok;
      });
    },
    [userId, placeId],
  );

  return { save, status, saveText, textStatus };
}
