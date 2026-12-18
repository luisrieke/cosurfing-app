import Head from 'expo-router/head';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';

import { DestinationSearch } from '@/components/profile/DestinationSearch';
import { RequireAuth } from '@/components/RequireAuth';
import { Button, Card, DateInput, Icon, Input, Notice, Screen, Skeleton, Text, TopBar } from '@/components/ui';
import { useQuery } from '@/hooks/useQuery';
import { useAuth } from '@/lib/auth';
import { deleteTrip, getProfileTrips, saveTrip } from '@/lib/queries';
import { flagEmoji, formatTripDates, parseTripDate, splitTrips, todayIso, tripPlace } from '@/lib/social';
import { strings } from '@/lib/strings';
import { colors, radius, spacing } from '@/lib/theme';
import type { CitySearchResult, ProfileTrip } from '@/lib/types';

export default function EditTripsRoute() {
  return (
    <RequireAuth title={strings.editProfile.trips} message={strings.auth.title} redirect="/account/trips">
      <EditTripsScreen />
    </RequireAuth>
  );
}

function EditTripsScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const { new: startNew } = useLocalSearchParams<{ new?: string }>();
  const e = strings.editProfile;

  return (
    <Screen>
      <Head>
        <title>{`${e.trips} · Cosurfing`}</title>
      </Head>
      <TopBar title={e.trips} onBack={() => (router.canGoBack() ? router.back() : router.replace(user ? `/u/${user.id}` : '/account'))} />
      {user ? <TripsEditor userId={user.id} startAdding={startNew === '1'} /> : null}
    </Screen>
  );
}

interface TripDraft {
  id?: string;
  destination: CitySearchResult | null;
  from: string;
  to: string;
  note: string;
}

const emptyDraft: TripDraft = { destination: null, from: '', to: '', note: '' };

const datePlaceholder = Platform.OS === 'web' ? strings.editProfile.pickDate : strings.editProfile.datePlaceholder;

/** The last start day the database accepts (three years ahead). */
function latestTripStart(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1095);
  return todayIso(d);
}

function draftFromTrip(t: ProfileTrip): TripDraft {
  return {
    id: t.id,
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
  };
}

function TripsEditor({ userId, startAdding }: { userId: string; startAdding: boolean }) {
  const e = strings.editProfile;
  const trips = useQuery(`profile-trips:${userId}:${userId}`, () => getProfileTrips(userId), true);
  const [draft, setDraft] = useState<TripDraft | null>(startAdding ? { ...emptyDraft } : null);
  const [errors, setErrors] = useState<{ destination?: string; from?: string; to?: string; form?: string }>({});
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState<string | null>(null);

  const submit = async () => {
    if (!draft) return;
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
    try {
      const d = draft.destination;
      await saveTrip(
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
        draft.id,
      );
      setDraft(null);
      await trips.refetch();
    } catch (err) {
      const message = err instanceof Error ? err.message : '';
      setErrors({ form: message.includes('three years') ? e.tooFarAhead : message || strings.common.somethingWentWrong });
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: string) => {
    setDeleting(id);
    try {
      await deleteTrip(id);
      await trips.refetch();
    } finally {
      setDeleting(null);
    }
  };

  const { now, upcoming, past } = splitTrips(trips.data ?? [], todayIso());
  const ordered = [...now, ...upcoming, ...past];

  return (
    <>
      <Text tone="muted">{e.tripsHint}</Text>
      {draft ? (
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
          {errors.form ? <Notice tone="danger" body={errors.form} /> : null}
          <View style={styles.saveRow}>
            <Button title={e.saveTrip} loading={busy} onPress={() => void submit()} />
            <Button
              title={e.cancel}
              variant="ghost"
              onPress={() => {
                setDraft(null);
                setErrors({});
              }}
            />
          </View>
        </Card>
      ) : (
        <Button title={e.addTrip} icon="plus" variant="secondary" onPress={() => setDraft({ ...emptyDraft })} style={styles.selfStart} />
      )}

      {trips.loading && !trips.data ? (
        <Skeleton height={80} />
      ) : ordered.length === 0 ? (
        <Text tone="muted">{e.noTrips}</Text>
      ) : (
        <View style={styles.trips}>
          {ordered.map((t) => (
            <View key={t.id} style={styles.trip}>
              <Text style={styles.flag}>{flagEmoji(t.country_code) || '📍'}</Text>
              <View style={styles.flex}>
                <Text variant="bodyStrong" numberOfLines={1}>
                  {tripPlace(t)}
                </Text>
                <Text variant="small" tone="muted">
                  {formatTripDates(t.starts_on, t.ends_on)}
                </Text>
              </View>
              <Pressable
                onPress={() => {
                  setErrors({});
                  setDraft(draftFromTrip(t));
                }}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={`${e.editTrip} ${t.name}`}
                style={styles.iconBtn}
              >
                <Icon name="edit-2" size={16} color={colors.textMuted} />
              </Pressable>
              <Pressable
                onPress={() => void remove(t.id)}
                disabled={deleting === t.id}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={`${e.deleteTrip} ${t.name}`}
                style={styles.iconBtn}
              >
                <Icon name="trash-2" size={16} color={deleting === t.id ? colors.textFaint : colors.danger} />
              </Pressable>
            </View>
          ))}
        </View>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: spacing.lg,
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
  trips: {
    gap: spacing.xs,
  },
  trip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
  },
  flag: {
    fontSize: 22,
    lineHeight: 28,
  },
  iconBtn: {
    padding: spacing.xs,
  },
  selfStart: {
    alignSelf: 'flex-start',
  },
});
