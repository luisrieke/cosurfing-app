import { Image } from 'expo-image';
import Head from 'expo-router/head';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, Platform, Pressable, StyleSheet, View } from 'react-native';

import { ImageViewer } from '@/components/ImageViewer';
import { TripLinks } from '@/components/profile/TravelsTab';
import { TripForm } from '@/components/profile/TripForm';
import { TripInvitePanel, TripPeople } from '@/components/profile/TripPeople';
import { RequireAuth } from '@/components/RequireAuth';
import { UserAvatar } from '@/components/UserBadge';
import { Badge, Button, EmptyState, ErrorState, Icon, Notice, Screen, Skeleton, Text, TopBar } from '@/components/ui';
import { useQuery } from '@/hooks/useQuery';
import { useAuth } from '@/lib/auth';
import { deleteTripPhotoFiles, MAX_TRIP_PHOTOS, pickImages, releasePickedImage, TripPhotoLimitError, uploadTripPhoto } from '@/lib/photoUpload';
import { cancelTripEmailInvite, deleteTrip, getTrip, getTripEmailInvites, removeTripMember, respondToTripInvite } from '@/lib/queries';
import { flagEmoji, formatTripDates, splitTrips, todayIso, tripPlace } from '@/lib/social';
import { signedTripPhotoUrls } from '@/lib/storage';
import { strings } from '@/lib/strings';
import { colors, radius, spacing } from '@/lib/theme';
import type { TripDetail, TripEmailInvite, TripMember, TripPhoto } from '@/lib/types';

function confirm(message: string, onYes: () => void, yesLabel: string = strings.common.delete) {
  if (Platform.OS === 'web') {
    if (window.confirm(message)) onYes();
    return;
  }
  Alert.alert(message, undefined, [
    { text: strings.common.cancel, style: 'cancel' },
    { text: yesLabel, style: 'destructive', onPress: onYes },
  ]);
}

export default function TripRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <RequireAuth title={strings.trip.title} message={strings.trip.signInToSee} redirect={`/trip/${id}`}>
      <TripScreen id={id!} />
    </RequireAuth>
  );
}

function TripScreen({ id }: { id: string }) {
  const router = useRouter();
  const { user } = useAuth();
  const trip = useQuery(`trip:${id}`, () => getTrip(id), true);
  const t = trip.data;

  const goBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace(t ? `/u/${t.user_id}?tab=travels` : '/');
  };

  return (
    <Screen>
      <Head>
        <title>{`${t ? tripPlace(t) : strings.trip.title} · Cosurfing`}</title>
      </Head>
      <TopBar title={t ? t.name : strings.trip.title} onBack={goBack} />
      {trip.loading && !t ? (
        <View style={styles.loading}>
          <Skeleton height={72} />
          <Skeleton height={220} />
        </View>
      ) : trip.error && !t ? (
        <ErrorState body={trip.error.message} onAction={() => void trip.refetch()} />
      ) : !t ? (
        <EmptyState icon="globe" title={strings.trip.notFound} />
      ) : (
        <TripContent
          trip={t}
          viewerId={user?.id ?? null}
          onChanged={() => void trip.refetch(true)}
          onDeleted={() => router.replace(`/u/${t.user_id}?tab=travels`)}
          onLeft={() => router.replace(user ? `/u/${user.id}?tab=travels` : '/')}
        />
      )}
    </Screen>
  );
}

function TripContent({
  trip,
  viewerId,
  onChanged,
  onDeleted,
  onLeft,
}: {
  trip: TripDetail;
  viewerId: string | null;
  onChanged: () => void;
  onDeleted: () => void;
  onLeft: () => void;
}) {
  const router = useRouter();
  const s = strings.trip;
  const own = viewerId === trip.user_id;
  const me = trip.members.find((m) => m.id === viewerId);
  const member = own || me?.status === 'accepted';
  const invitedMe = me?.status === 'invited';
  const [editing, setEditing] = useState(false);
  const [inviting, setInviting] = useState(false);
  const [busyMember, setBusyMember] = useState<string | null>(null);
  const [responding, setResponding] = useState<'accept' | 'decline' | null>(null);
  const [uploading, setUploading] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  const emailInvitesQuery = useQuery(`trip-email-invites:${trip.id}`, () => getTripEmailInvites(trip.id), member);
  const emailInvites = emailInvitesQuery.data ?? [];

  const photos = trip.photos ?? [];
  const thumbPaths = photos.map((p) => p.thumb_path);
  const thumbs = useQuery(`trip-thumbs:${thumbPaths.join(',')}`, () => signedTripPhotoUrls(thumbPaths), thumbPaths.length > 0);

  const { now, upcoming } = splitTrips([trip], todayIso());
  const when = now.length > 0 ? s.now : upcoming.length > 0 ? s.upcoming : s.past;
  const flag = flagEmoji(trip.country_code);

  const openPhoto = (photo: TripPhoto) => {
    // Show the thumbnail right away and swap in the full size once it is signed.
    setOpen(thumbs.data?.get(photo.thumb_path) ?? null);
    void signedTripPhotoUrls([photo.path]).then((urls) => {
      const url = urls.get(photo.path);
      if (url) setOpen((current) => (current === null ? current : url));
    });
  };

  const addPhotos = async () => {
    setError(null);
    const room = MAX_TRIP_PHOTOS - photos.length;
    if (room <= 0) {
      setError(strings.editProfile.tripPhotoLimit(MAX_TRIP_PHOTOS));
      return;
    }
    let uris: string[] = [];
    try {
      const picked = await pickImages(room, (n) => setUploading(strings.editProfile.uploadingTripPhotos(0, n)));
      uris = picked.uris;
      if (picked.skipped > 0) setError(strings.editProfile.tripPhotoLimit(MAX_TRIP_PHOTOS));
    } catch (err) {
      setError(err instanceof Error ? err.message : strings.common.somethingWentWrong);
    }
    let failed = false;
    for (const [i, uri] of uris.entries()) {
      setUploading(strings.editProfile.uploadingTripPhotos(i + 1, uris.length));
      try {
        await uploadTripPhoto(trip.id, viewerId!, uri);
      } catch (err) {
        failed = true;
        if (err instanceof TripPhotoLimitError) break;
      }
    }
    for (const uri of uris) releasePickedImage(uri);
    setUploading(null);
    if (failed) setError(s.photosFailed);
    if (uris.length > 0) onChanged();
  };

  const respond = async (accept: boolean) => {
    setResponding(accept ? 'accept' : 'decline');
    setError(null);
    try {
      await respondToTripInvite(trip.id, accept);
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : strings.common.somethingWentWrong);
    } finally {
      setResponding(null);
    }
  };

  const removeMember = (m: TripMember) => {
    const leaving = m.id === viewerId;
    const run = async () => {
      setBusyMember(m.id);
      setError(null);
      try {
        const files = await removeTripMember(trip.id, m.id);
        await deleteTripPhotoFiles(files).catch(() => undefined);
        if (leaving) onLeft();
        else onChanged();
      } catch (err) {
        setError(err instanceof Error ? err.message : strings.common.somethingWentWrong);
      } finally {
        setBusyMember(null);
      }
    };
    if (m.status === 'invited') void run();
    else confirm(leaving ? s.confirmLeave : s.confirmRemoveMember(m.name), () => void run(), leaving ? s.leaveLabel : strings.common.delete);
  };

  const cancelEmailInvite = async (inv: TripEmailInvite) => {
    setBusyMember(inv.id);
    setError(null);
    try {
      await cancelTripEmailInvite(inv.id);
      await emailInvitesQuery.refetch(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : strings.common.somethingWentWrong);
    } finally {
      setBusyMember(null);
    }
  };

  const invited = () => {
    onChanged();
    void emailInvitesQuery.refetch(true);
  };

  const remove = () =>
    confirm(s.confirmDelete, () => {
      setDeleting(true);
      void (async () => {
        try {
          await deleteTrip(trip.id);
          await deleteTripPhotoFiles(photos).catch(() => undefined);
          onDeleted();
        } catch (err) {
          setError(err instanceof Error ? err.message : strings.common.somethingWentWrong);
          setDeleting(false);
        }
      })();
    });

  if (editing) {
    return (
      <TripForm
        userId={trip.user_id}
        trip={trip}
        onSaved={(_id, notice) => {
          setEditing(false);
          setError(notice);
          onChanged();
        }}
        onCancel={() => setEditing(false)}
      />
    );
  }

  return (
    <View style={styles.wrap}>
      <View style={styles.header}>
        <View style={[styles.flag, now.length > 0 && styles.flagNow]}>
          {flag ? <Text style={styles.flagText}>{flag}</Text> : <Icon name="globe" size={26} color={colors.textMuted} />}
        </View>
        <View style={styles.headerText}>
          <Text variant="title">{tripPlace(trip)}</Text>
          <Text tone="muted">{formatTripDates(trip.starts_on, trip.ends_on)}</Text>
          <Badge label={when} tone={now.length > 0 ? 'accent' : 'neutral'} style={styles.badge} />
        </View>
      </View>

      {trip.note ? <Text>{trip.note}</Text> : null}
      <TripLinks trip={trip} style={styles.links} />

      {invitedMe ? (
        <View style={styles.invite}>
          <View style={styles.inviteText}>
            <UserAvatar name={trip.owner_name} path={trip.owner_avatar_path} size={36} />
            <View style={styles.flex}>
              <Text variant="bodyStrong">{s.invitedYou(trip.owner_name)}</Text>
              <Text variant="small" tone="muted">
                {s.invitedYouHint}
              </Text>
            </View>
          </View>
          <View style={styles.inviteActions}>
            <Button
              title={s.accept}
              icon="check"
              size="sm"
              loading={responding === 'accept'}
              disabled={responding !== null}
              onPress={() => void respond(true)}
            />
            <Button
              title={s.decline}
              variant="ghost"
              size="sm"
              loading={responding === 'decline'}
              disabled={responding !== null}
              onPress={() => void respond(false)}
            />
          </View>
        </View>
      ) : null}

      {own || trip.members.length > 1 ? null : (
        <Pressable
          onPress={() => router.push(`/u/${trip.user_id}?tab=travels`)}
          accessibilityRole="link"
          accessibilityLabel={s.viewProfile}
          style={({ pressed }) => [styles.owner, pressed && styles.pressed]}
        >
          <UserAvatar name={trip.owner_name} path={trip.owner_avatar_path} size={32} />
          <Text variant="smallStrong" style={styles.flex} numberOfLines={1}>
            {s.by(trip.owner_name)}
          </Text>
          <Icon name="chevron-right" size={16} color={colors.textFaint} />
        </Pressable>
      )}

      <View style={styles.actions}>
        {member ? (
          <Button
            title={s.addPhotos}
            icon="camera"
            size="sm"
            loading={uploading !== null}
            disabled={photos.length >= MAX_TRIP_PHOTOS || deleting}
            onPress={() => void addPhotos()}
          />
        ) : null}
        {member ? (
          <Button title={s.invite} icon="user-plus" variant="secondary" size="sm" disabled={inviting} onPress={() => setInviting(true)} />
        ) : null}
        {own ? (
          <Button title={s.editTrip} icon="edit-2" variant="secondary" size="sm" disabled={uploading !== null || deleting} onPress={() => setEditing(true)} />
        ) : null}
        {trip.city_slug ? (
          <Button
            title={strings.profile.openCity(trip.name)}
            icon="map-pin"
            variant="secondary"
            size="sm"
            onPress={() => router.push(`/${trip.city_slug}`)}
          />
        ) : null}
      </View>
      {uploading ? (
        <Text variant="small" tone="muted">
          {uploading}
        </Text>
      ) : null}
      {error ? <Notice tone="warning" body={error} /> : null}

      {inviting ? (
        <TripInvitePanel tripId={trip.id} place={tripPlace(trip)} isOwner={own} onInvited={invited} onClose={() => setInviting(false)} />
      ) : null}

      {trip.members.length > 1 || emailInvites.length > 0 ? (
        <View style={styles.section}>
          <Text variant="heading">
            {s.people}
            <Text tone="muted"> · {trip.members.filter((m) => m.status !== 'invited').length}</Text>
          </Text>
          <TripPeople
            members={trip.members}
            emailInvites={emailInvites}
            viewerId={viewerId}
            onRemove={own ? removeMember : undefined}
            onCancelEmail={(inv) => void cancelEmailInvite(inv)}
            busyId={busyMember}
          />
        </View>
      ) : null}

      <View style={styles.section}>
        <Text variant="heading">
          {s.photos}
          {photos.length > 0 ? <Text tone="muted"> · {photos.length}</Text> : null}
        </Text>
        {photos.length === 0 ? (
          <Text tone="muted">{member ? s.noPhotosOwn : s.noPhotos}</Text>
        ) : (
          <View style={styles.grid}>
            {photos.map((p, i) => (
              <Pressable
                key={p.id}
                onPress={() => openPhoto(p)}
                accessibilityRole="imagebutton"
                accessibilityLabel={strings.profile.tripPhoto(trip.name, i + 1)}
                style={({ pressed }) => [styles.cell, pressed && styles.cellPressed]}
              >
                <View style={styles.cellInner}>
                  <Image source={thumbs.data?.get(p.thumb_path)} style={styles.cellImage} contentFit="cover" transition={150} />
                </View>
              </Pressable>
            ))}
          </View>
        )}
      </View>

      {own ? (
        <Button
          title={s.deleteTrip}
          icon="trash-2"
          variant="ghost"
          size="sm"
          loading={deleting}
          disabled={uploading !== null}
          onPress={remove}
          style={styles.delete}
        />
      ) : me?.status === 'accepted' ? (
        <Button
          title={s.leave}
          icon="log-out"
          variant="ghost"
          size="sm"
          loading={busyMember === me.id}
          disabled={uploading !== null}
          onPress={() => removeMember(me)}
          style={styles.delete}
        />
      ) : null}
      <ImageViewer uri={open} onClose={() => setOpen(null)} />
    </View>
  );
}

const styles = StyleSheet.create({
  loading: {
    gap: spacing.lg,
  },
  wrap: {
    gap: spacing.lg,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.lg,
  },
  headerText: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  badge: {
    alignSelf: 'flex-start',
    marginTop: spacing.xs,
  },
  flag: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.bgMuted,
  },
  flagNow: {
    borderWidth: 2,
    borderColor: colors.accent,
  },
  flagText: {
    fontSize: 32,
    lineHeight: 40,
  },
  links: {
    paddingLeft: 0,
    paddingBottom: 0,
  },
  owner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
  },
  pressed: {
    backgroundColor: colors.bgMuted,
  },
  flex: {
    flex: 1,
    minWidth: 0,
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  section: {
    gap: spacing.sm,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginHorizontal: -2,
  },
  cell: {
    width: '33.3333%',
    aspectRatio: 1,
    padding: 2,
  },
  cellPressed: {
    opacity: 0.8,
  },
  cellInner: {
    flex: 1,
    borderRadius: radius.sm,
    overflow: 'hidden',
    backgroundColor: colors.bgMuted,
  },
  cellImage: {
    width: '100%',
    height: '100%',
  },
  delete: {
    alignSelf: 'flex-start',
  },
  invite: {
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.accent,
    backgroundColor: colors.surface,
  },
  inviteText: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  inviteActions: {
    flexDirection: 'row',
    gap: spacing.sm,
    paddingLeft: 36 + spacing.md,
  },
});
