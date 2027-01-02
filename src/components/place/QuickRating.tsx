import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Stars } from '@/components/Reviews';
import { Button, Icon, Input, Text } from '@/components/ui';
import { useQuery } from '@/hooks/useQuery';
import type { StarSaveStatus } from '@/hooks/useStarAutosave';
import { POINTS } from '@/lib/points';
import { getMyReview } from '@/lib/queries';
import { DETAIL_RATINGS, NO_STARS, pickStars, type DetailRatingKey, type ReviewStars } from '@/lib/reviewStars';
import { strings } from '@/lib/strings';
import { colors, spacing } from '@/lib/theme';
import type { PlaceReview } from '@/lib/types';

/**
 * Stars right on the place page: a tap saves the rating (and creates the review if there is none yet),
 * no form and no save button. Once rated, a comment field opens right below; it saves on blur or with
 * its button. Photos and facts stay on the review screen.
 */
export function QuickRating({
  placeId,
  userId,
  ownReview,
  autosave,
  onSignIn,
  onWriteReview,
}: {
  placeId: string;
  userId: string | null;
  ownReview: PlaceReview | undefined;
  /** From `useStarAutosave`, owned by the page so its toast sits on the screen, not in this card. */
  autosave: {
    save: (stars: ReviewStars) => void;
    status: StarSaveStatus;
    saveText: (body: string) => Promise<boolean>;
    textStatus: StarSaveStatus;
  };
  /** Signed out: sends the visitor to sign up, then on to the review form with this rating picked. */
  onSignIn: (rating: number) => void;
  onWriteReview: () => void;
}) {
  const mineQuery = useQuery(`my-review:${placeId}:${userId}`, () => getMyReview(userId!, placeId), Boolean(userId));
  const [stars, setStars] = useState<ReviewStars>(NO_STARS);
  const [hydrated, setHydrated] = useState(false);
  const [showDetails, setShowDetails] = useState(false);
  const [body, setBody] = useState('');
  const [savedBody, setSavedBody] = useState('');
  const [bodyError, setBodyError] = useState<string | null>(null);

  if (!hydrated && mineQuery.data !== undefined) {
    if (mineQuery.data) {
      setStars(pickStars(mineQuery.data));
      setBody(mineQuery.data.body);
      setSavedBody(mineQuery.data.body.trim());
    }
    setHydrated(true);
  }

  const rate = (next: ReviewStars) => {
    setStars(next);
    autosave.save(next);
  };
  const setOverall = (value: number) => {
    if (!userId) return onSignIn(value);
    // Tapping the current star again keeps it: a review always needs an overall rating.
    rate({ ...stars, rating: value });
  };
  const setDetail = (key: DetailRatingKey, value: number) => rate({ ...stars, [key]: stars[key] === value ? null : value });

  const saveBody = async () => {
    const text = body.trim();
    if (text === savedBody || autosave.textStatus === 'saving') return;
    if (text.length > 0 && text.length < 3) {
      setBodyError(strings.review.minBody);
      return;
    }
    setBodyError(null);
    if (await autosave.saveText(text)) setSavedBody(text);
  };

  const loading = Boolean(userId) && !hydrated;
  const rated = stars.rating > 0;
  const pending = Boolean(ownReview && (ownReview.status === 'pending' || ownReview.edit_status === 'pending'));
  const detailCount = DETAIL_RATINGS.filter((d) => stars[d.key] !== null).length;
  const bodyLength = body.trim().length;
  const bodyDirty = body.trim() !== savedBody;

  return (
    <View style={styles.root}>
      <View style={styles.head}>
        <Text variant="bodyStrong">{rated ? strings.place.yourRating : strings.place.rateThis}</Text>
        {autosave.status === 'saving' || autosave.status === 'saved' ? (
          <View style={styles.status}>
            {autosave.status === 'saved' ? <Icon name="check" size={14} color={colors.success} /> : null}
            <Text variant="caption" style={{ color: autosave.status === 'saved' ? colors.success : colors.textMuted }}>
              {autosave.status === 'saved' ? strings.place.ratingSaved : strings.place.ratingSaving}
            </Text>
          </View>
        ) : null}
      </View>
      <View style={[styles.stars, loading && styles.loading]} pointerEvents={loading ? 'none' : 'auto'}>
        <Stars value={stars.rating} size={34} onChange={setOverall} />
        {rated ? (
          <Text variant="small" tone="muted">
            {stars.rating} / 5
          </Text>
        ) : null}
      </View>
      {autosave.status === 'error' ? (
        <Text variant="caption" tone="danger">
          {strings.place.ratingSaveError}
        </Text>
      ) : pending && autosave.status !== 'saving' ? (
        <Text variant="caption" tone="muted">
          {strings.place.ratingPending}
        </Text>
      ) : !rated ? (
        <Text variant="caption" tone="muted">
          {strings.place.quickRateHint}
        </Text>
      ) : null}

      {rated && userId ? (
        <>
          <View style={styles.comment}>
            <Input
              label={strings.place.quickRateTextLabel}
              optional
              value={body}
              onChangeText={(v) => {
                setBody(v);
                if (bodyError) setBodyError(null);
              }}
              onBlur={() => void saveBody()}
              placeholder={strings.review.bodyPlaceholder}
              multiline
              maxLength={2000}
              error={bodyError ?? (autosave.textStatus === 'error' ? strings.place.quickRateTextSaveError : null)}
              hint={
                ownReview?.has_body || savedBody
                  ? `${bodyLength} / 2000`
                  : `${bodyLength} / 2000 · ${strings.review.pointsHintText(bodyLength, POINTS.longTextChars)}`
              }
            />
            {bodyDirty || autosave.textStatus === 'saving' ? (
              <Button
                title={strings.place.quickRateTextSave}
                icon="check"
                size="sm"
                loading={autosave.textStatus === 'saving'}
                onPress={() => void saveBody()}
                style={styles.selfStart}
              />
            ) : autosave.textStatus === 'saved' ? (
              <View style={styles.status} accessibilityLiveRegion="polite">
                <Icon name="check" size={14} color={colors.success} />
                <Text variant="caption" style={{ color: colors.success }}>
                  {strings.place.quickRateTextSaved}
                </Text>
              </View>
            ) : null}
          </View>
          <Pressable
            onPress={() => setShowDetails((v) => !v)}
            accessibilityRole="button"
            accessibilityState={{ expanded: showDetails }}
            hitSlop={6}
            style={styles.toggle}
          >
            <Text variant="smallStrong" tone="accent">
              {showDetails ? strings.place.quickRateHideDetails : strings.place.quickRateDetails}
              {!showDetails && detailCount > 0 ? ` (${detailCount}/${DETAIL_RATINGS.length})` : ''}
            </Text>
            <Icon name={showDetails ? 'chevron-up' : 'chevron-down'} size={14} color={colors.accent} />
          </Pressable>
          {showDetails ? (
            <View style={styles.details}>
              {DETAIL_RATINGS.map((d) => (
                <View key={d.key} style={styles.detailRow}>
                  <Text variant="small" style={styles.detailLabel}>
                    {d.label}
                  </Text>
                  <Stars value={stars[d.key] ?? 0} size={22} onChange={(v) => setDetail(d.key, v)} />
                </View>
              ))}
            </View>
          ) : null}
        </>
      ) : null}

      <Button
        title={ownReview?.has_body ? strings.place.editReview : strings.place.quickRateAddText}
        icon="edit-3"
        variant="secondary"
        size="sm"
        onPress={onWriteReview}
        style={styles.selfStart}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    gap: spacing.sm,
  },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  status: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  stars: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  loading: {
    opacity: 0.4,
  },
  toggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    alignSelf: 'flex-start',
  },
  details: {
    gap: spacing.sm,
  },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  detailLabel: {
    flex: 1,
  },
  comment: {
    gap: spacing.xs,
  },
  selfStart: {
    alignSelf: 'flex-start',
  },
});
