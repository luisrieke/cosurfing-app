import Head from 'expo-router/head';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { TripForm } from '@/components/profile/TripForm';
import { RequireAuth } from '@/components/RequireAuth';
import { Button, Icon, Notice, Screen, Skeleton, Text, TopBar } from '@/components/ui';
import { useQuery } from '@/hooks/useQuery';
import { useAuth } from '@/lib/auth';
import { deleteTripPhotoFiles } from '@/lib/photoUpload';
import { deleteTrip, getProfileTrips } from '@/lib/queries';
import { flagEmoji, formatTripDates, tripPlace } from '@/lib/social';
import { strings } from '@/lib/strings';
import { colors, radius, spacing } from '@/lib/theme';
import type { ProfileTrip } from '@/lib/types';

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
  const { new: startNew, edit: editId } = useLocalSearchParams<{ new?: string; edit?: string }>();
  const e = strings.editProfile;
  const goBack = () => (router.canGoBack() ? router.back() : router.replace(user ? `/u/${user.id}` : '/account'));

  return (
    <Screen>
      <Head>
        <title>{`${e.trips} · Cosurfing`}</title>
      </Head>
      <TopBar title={e.trips} onBack={goBack} />
      {user ? (
        <TripsEditor
          userId={user.id}
          startAdding={startNew === '1'}
          editId={editId}
          // Opened for one trip (?edit=<id>): once that trip is saved or the edit is cancelled, return there.
          onDone={editId ? goBack : undefined}
        />
      ) : null}
    </Screen>
  );
}

function TripsEditor({
  userId,
  startAdding,
  editId,
  onDone,
}: {
  userId: string;
  startAdding: boolean;
  editId?: string;
  onDone?: () => void;
}) {
  const e = strings.editProfile;
  const router = useRouter();
  const trips = useQuery(`profile-trips:${userId}:${userId}`, () => getProfileTrips(userId), true);
  /** `trip` is undefined while adding a new one. */
  const [editing, setEditing] = useState<{ trip?: ProfileTrip } | null>(startAdding ? {} : null);
  const [pendingEdit, setPendingEdit] = useState(editId);
  if (pendingEdit && trips.data) {
    const trip = trips.data.find((t) => t.id === pendingEdit);
    setPendingEdit(undefined);
    if (trip) setEditing({ trip });
  }
  const [deleting, setDeleting] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const saved = async (_tripId: string, savedNotice: string | null) => {
    setEditing(null);
    setNotice(savedNotice);
    await trips.refetch();
    if (!savedNotice) onDone?.();
  };

  const remove = async (trip: ProfileTrip) => {
    const id = trip.id;
    setDeleting(id);
    try {
      await deleteTrip(id);
      await deleteTripPhotoFiles(trip.photos ?? []).catch(() => undefined);
      await trips.refetch();
    } finally {
      setDeleting(null);
    }
  };

  // Trips you joined are edited by whoever created them; you can leave them on the trip page.
  const ordered = (trips.data ?? []).filter((t) => t.user_id === userId).sort(
    (a, b) => a.starts_on.localeCompare(b.starts_on) || (a.ends_on ?? '9999').localeCompare(b.ends_on ?? '9999'),
  );

  return (
    <>
      <Text tone="muted">{e.tripsHint}</Text>
      {editing ? (
        <TripForm key={editing.trip?.id ?? 'new'} userId={userId} trip={editing.trip} onSaved={(id, savedNotice) => void saved(id, savedNotice)} onCancel={() => {
            setEditing(null);
            onDone?.();
          }}
        />
      ) : (
        <Button
          title={e.addTrip}
          icon="plus"
          variant="secondary"
          onPress={() => {
            setNotice(null);
            setEditing({});
          }}
          style={styles.selfStart}
        />
      )}
      {notice ? <Notice tone="warning" body={notice} /> : null}

      {trips.loading && !trips.data ? (
        <Skeleton height={80} />
      ) : ordered.length === 0 ? (
        <Text tone="muted">{e.noTrips}</Text>
      ) : (
        <View style={styles.trips}>
          {ordered.map((t) => (
            <View key={t.id} style={styles.trip}>
              <Pressable
                onPress={() => router.push(`/trip/${t.id}`)}
                accessibilityRole="link"
                accessibilityLabel={strings.profile.openTrip(tripPlace(t))}
                style={styles.tripLink}
              >
                <Text style={styles.flag}>{flagEmoji(t.country_code) || '📍'}</Text>
                <View style={styles.flex}>
                  <Text variant="bodyStrong" numberOfLines={1}>
                    {tripPlace(t)}
                  </Text>
                  <Text variant="small" tone="muted">
                    {formatTripDates(t.starts_on, t.ends_on)}
                    {t.photos?.length ? ` · ${e.tripPhotoCount(t.photos.length)}` : ''}
                  </Text>
                  {t.places?.length || t.organizers?.length ? (
                    <Text variant="small" tone="muted" numberOfLines={1}>
                      {[...(t.places ?? []), ...(t.organizers ?? [])].map((x) => x.name).join(' · ')}
                    </Text>
                  ) : null}
                </View>
              </Pressable>
              <Pressable
                onPress={() => {
                  setNotice(null);
                  setEditing({ trip: t });
                }}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={`${e.editTrip} ${t.name}`}
                style={styles.iconBtn}
              >
                <Icon name="edit-2" size={16} color={colors.textMuted} />
              </Pressable>
              <Pressable
                onPress={() => void remove(t)}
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
  tripLink: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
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
