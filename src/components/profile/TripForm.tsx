import { Image } from 'expo-image';
import { useState } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';

import { DestinationSearch } from '@/components/profile/DestinationSearch';
import { TripLinksPicker } from '@/components/profile/TripLinksPicker';
import { Button, Card, DateInput, Icon, Input, Notice, Text } from '@/components/ui';
import { useQuery } from '@/hooks/useQuery';
import { deleteTripPhoto, MAX_TRIP_PHOTOS, pickImages, releasePickedImage, TripPhotoLimitError, uploadTripPhoto } from '@/lib/photoUpload';
import { saveTrip, setTripLinks } from '@/lib/queries';
import { parseTripDate, todayIso } from '@/lib/social';
import { signedTripPhotoUrls } from '@/lib/storage';
import { strings } from '@/lib/strings';
import { colors, radius, spacing } from '@/lib/theme';
import type { CitySearchResult, ProfileTrip, TripOrganizer, TripPhoto, TripPlace } from '@/lib/types';

interface TripDraft {
  destination: CitySearchResult | null;
  from: string;
  to: string;
  note: string;
  /** Saved photos that stay; removals only happen on save, so Cancel keeps them. */
  photos: TripPhoto[];
  removed: TripPhoto[];
  /** Picked local images, uploaded once the trip is saved. */
  added: string[];
  places: TripPlace[];
  organizers: TripOrganizer[];
}

const datePlaceholder = Platform.OS === 'web' ? strings.editProfile.pickDate : strings.editProfile.datePlaceholder;

/** The last start day the database accepts (three years ahead). */
function latestTripStart(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1095);
  return todayIso(d);
}

function draftFromTrip(t: ProfileTrip | undefined): TripDraft {
  if (!t) return { destination: null, from: '', to: '', note: '', photos: [], removed: [], added: [], places: [], organizers: [] };
  return {
    destination: {
      name: t.name,
      countryCode: t.country_code ?? '',
      countryName: t.country_name ?? '',
      lat: t.lat ?? 0,
      lng: t.lng ?? 0,
      region: t.region ?? undefined,
    },
    from: t.starts_on,
    to: t.ends_on ?? '',
    note: t.note ?? '',
    photos: t.photos ?? [],
    removed: [],
    added: [],
    places: t.places ?? [],
    organizers: t.organizers ?? [],
  };
}

/**
 * Adds a trip (no `trip`) or edits one, including its photos. Render it with a `key` per trip so
 * switching trips starts from a fresh draft.
 */
export function TripForm({
  userId,
  trip,
  onSaved,
  onCancel,
}: {
  userId: string;
  trip?: ProfileTrip;
  /** `notice`: the trip is saved, but its links or some photos did not go through. */
  onSaved: (tripId: string, notice: string | null) => void;
  onCancel: () => void;
}) {
  const e = strings.editProfile;
  const [draft, setDraft] = useState<TripDraft>(() => draftFromTrip(trip));
  const [errors, setErrors] = useState<{ destination?: string; from?: string; to?: string; form?: string }>({});
  const [busy, setBusy] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [progress, setProgress] = useState<string | null>(null);

  const thumbPaths = (trip?.photos ?? []).map((p) => p.thumb_path);
  const thumbs = useQuery(`trip-thumbs:${thumbPaths.join(',')}`, () => signedTripPhotoUrls(thumbPaths), thumbPaths.length > 0);

  const photoCount = draft.photos.length + draft.added.length;

  const addPhotos = async () => {
    setPhotoError(null);
    const room = MAX_TRIP_PHOTOS - photoCount;
    if (room <= 0) {
      setPhotoError(e.tripPhotoLimit(MAX_TRIP_PHOTOS));
      return;
    }
    try {
      const { uris, skipped } = await pickImages(room, () => setPhotoBusy(true));
      if (uris.length > 0) setDraft((d) => ({ ...d, added: [...d.added, ...uris] }));
      if (skipped > 0) setPhotoError(e.tripPhotoLimit(MAX_TRIP_PHOTOS));
    } catch (err) {
      setPhotoError(err instanceof Error ? err.message : strings.common.somethingWentWrong);
    } finally {
      setPhotoBusy(false);
    }
  };

  const cancel = () => {
    for (const uri of draft.added) releasePickedImage(uri);
    onCancel();
  };

  const submit = async () => {
    const next: typeof errors = {};
    const startsOn = parseTripDate(draft.from, 'start');
    const endsOn = draft.to.trim() ? parseTripDate(draft.to, 'end') : null;
    if (!draft.destination) next.destination = e.pickDestination;
    if (!startsOn) next.from = e.invalidStart;
    if (draft.to.trim() && !endsOn) next.to = e.invalidEnd;
    if (startsOn && endsOn && endsOn < startsOn) next.to = e.endBeforeStart;
    setErrors(next);
    if (Object.keys(next).length > 0 || !draft.destination || !startsOn) return;
    setBusy(true);
    let tripId: string;
    try {
      const d = draft.destination;
      tripId = await saveTrip(
        userId,
        {
          name: d.name,
          region: d.region ?? null,
          country_code: d.countryCode || null,
          country_name: d.countryName || null,
          lat: d.lat || d.lng ? d.lat : null,
          lng: d.lat || d.lng ? d.lng : null,
          starts_on: startsOn,
          ends_on: endsOn,
          note: draft.note.trim() || null,
        },
        trip?.id,
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : '';
      setErrors({ form: message.includes('three years') ? e.tooFarAhead : message || strings.common.somethingWentWrong });
      setBusy(false);
      return;
    }

    // The trip itself is saved; link and photo problems no longer keep the form open.
    let linksFailed = false;
    const linkIds = (xs: { id: string }[]) => xs.map((x) => x.id).join(',');
    const linksChanged = trip
      ? linkIds(trip.places ?? []) !== linkIds(draft.places) || linkIds(trip.organizers ?? []) !== linkIds(draft.organizers)
      : draft.places.length + draft.organizers.length > 0;
    if (linksChanged) {
      await setTripLinks(
        tripId,
        draft.places.map((p) => p.id),
        draft.organizers.map((o) => o.id),
      ).catch(() => {
        linksFailed = true;
      });
    }
    let failed = false;
    for (const photo of draft.removed) {
      await deleteTripPhoto(photo).catch(() => {
        failed = true;
      });
    }
    for (const [i, uri] of draft.added.entries()) {
      setProgress(e.uploadingTripPhotos(i + 1, draft.added.length));
      try {
        await uploadTripPhoto(tripId, userId, uri);
      } catch (err) {
        failed = true;
        if (err instanceof TripPhotoLimitError) break;
      }
    }
    for (const uri of draft.added) releasePickedImage(uri);
    onSaved(tripId, linksFailed ? e.tripLinksFailed : failed ? e.tripPhotosFailed : null);
  };

  return (
    <Card style={styles.card}>
      <DestinationSearch value={draft.destination} onPick={(d) => setDraft({ ...draft, destination: d })} error={errors.destination} />
      <View style={styles.dates}>
        <View style={styles.flex}>
          <DateInput
            label={e.from}
            value={draft.from}
            onChange={(t) => setDraft({ ...draft, from: t })}
            placeholder={datePlaceholder}
            max={latestTripStart()}
            error={errors.from}
          />
        </View>
        <View style={styles.flex}>
          <DateInput
            label={e.toOptional}
            value={draft.to}
            onChange={(t) => setDraft({ ...draft, to: t })}
            placeholder={datePlaceholder}
            min={parseTripDate(draft.from, 'start') ?? undefined}
            clearable
            error={errors.to}
          />
        </View>
      </View>
      <Input
        label={e.note}
        optional
        value={draft.note}
        onChangeText={(t) => setDraft({ ...draft, note: t })}
        placeholder={e.notePlaceholder}
        maxLength={280}
      />
      <TripLinksPicker
        places={draft.places}
        organizers={draft.organizers}
        city={draft.destination?.name ?? null}
        onChange={(links) => setDraft({ ...draft, ...links })}
        disabled={busy}
      />
      <View style={styles.field}>
        <Text variant="smallStrong">{e.tripPhotos}</Text>
        <Text variant="small" tone="muted">
          {e.tripPhotosHint(MAX_TRIP_PHOTOS)}
        </Text>
        {photoCount > 0 ? (
          <View style={styles.thumbs}>
            {draft.photos.map((p) => (
              <View key={p.id} style={styles.thumb}>
                <Image source={thumbs.data?.get(p.thumb_path)} style={styles.thumbImage} contentFit="cover" />
                <Pressable
                  onPress={() => setDraft({ ...draft, photos: draft.photos.filter((x) => x.id !== p.id), removed: [...draft.removed, p] })}
                  disabled={busy}
                  hitSlop={6}
                  accessibilityRole="button"
                  accessibilityLabel={e.removeTripPhoto}
                  style={styles.thumbRemove}
                >
                  <Icon name="x" size={14} color={colors.surface} />
                </Pressable>
              </View>
            ))}
            {draft.added.map((uri) => (
              <View key={uri} style={styles.thumb}>
                <Image source={{ uri }} style={styles.thumbImage} contentFit="cover" />
                <Pressable
                  onPress={() => {
                    releasePickedImage(uri);
                    setDraft({ ...draft, added: draft.added.filter((x) => x !== uri) });
                  }}
                  disabled={busy}
                  hitSlop={6}
                  accessibilityRole="button"
                  accessibilityLabel={e.removeTripPhoto}
                  style={styles.thumbRemove}
                >
                  <Icon name="x" size={14} color={colors.surface} />
                </Pressable>
              </View>
            ))}
          </View>
        ) : null}
        {photoCount < MAX_TRIP_PHOTOS ? (
          <Button
            title={e.addTripPhotos}
            icon="camera"
            variant="secondary"
            size="sm"
            loading={photoBusy}
            disabled={busy}
            onPress={() => void addPhotos()}
            style={styles.selfStart}
          />
        ) : null}
        {photoError ? <Notice tone="danger" body={photoError} /> : null}
      </View>
      {errors.form ? <Notice tone="danger" body={errors.form} /> : null}
      {progress ? (
        <Text variant="small" tone="muted">
          {progress}
        </Text>
      ) : null}
      <View style={styles.saveRow}>
        <Button title={e.saveTrip} loading={busy} disabled={photoBusy} onPress={() => void submit()} />
        <Button title={e.cancel} variant="ghost" disabled={busy} onPress={cancel} />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: spacing.lg,
  },
  field: {
    gap: spacing.sm,
  },
  saveRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  dates: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  flex: {
    flex: 1,
    minWidth: 0,
  },
  thumbs: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  thumb: {
    width: 80,
    height: 80,
    borderRadius: radius.md,
    overflow: 'hidden',
    backgroundColor: colors.bgMuted,
  },
  thumbImage: {
    width: '100%',
    height: '100%',
  },
  thumbRemove: {
    position: 'absolute',
    top: 4,
    right: 4,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: 'rgba(0,0,0,0.6)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  selfStart: {
    alignSelf: 'flex-start',
  },
});
