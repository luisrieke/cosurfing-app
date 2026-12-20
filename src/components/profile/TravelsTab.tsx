import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, type StyleProp, StyleSheet, View, type ViewStyle } from 'react-native';

import { ImageViewer } from '@/components/ImageViewer';
import { UserAvatar } from '@/components/UserBadge';
import { Button, Icon, Notice, Text } from '@/components/ui';
import { useQuery } from '@/hooks/useQuery';
import { getMyTripInvites, respondToTripInvite } from '@/lib/queries';
import { flagEmoji, formatTripDates, splitTrips, todayIso, tripPlace } from '@/lib/social';
import { signedTripPhotoUrls } from '@/lib/storage';
import { strings } from '@/lib/strings';
import { colors, radius, spacing } from '@/lib/theme';
import type { ProfileTrip, TripInvite, TripPhoto } from '@/lib/types';

function TripPhotos({
  trip,
  thumbs,
  onOpen,
}: {
  trip: ProfileTrip;
  thumbs: Map<string, string> | undefined;
  onOpen: (photo: TripPhoto) => void;
}) {
  const photos = trip.photos ?? [];
  if (photos.length === 0) return null;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.photos}>
      {photos.map((p, i) => (
        <Pressable
          key={p.id}
          onPress={() => onOpen(p)}
          accessibilityRole="imagebutton"
          accessibilityLabel={strings.profile.tripPhoto(trip.name, i + 1)}
          style={({ pressed }) => [styles.photo, pressed && styles.photoPressed]}
        >
          <Image source={thumbs?.get(p.thumb_path)} style={styles.photoImage} contentFit="cover" transition={150} />
        </Pressable>
      ))}
    </ScrollView>
  );
}

export function TripLinks({ trip, style }: { trip: ProfileTrip; style?: StyleProp<ViewStyle> }) {
  const router = useRouter();
  const places = trip.places ?? [];
  const organizers = trip.organizers ?? [];
  if (places.length + organizers.length === 0) return null;
  const links = [
    ...places.map((p) => ({ key: `p-${p.id}`, icon: 'map-pin' as const, name: p.name, href: `/place/${p.slug}` })),
    ...organizers.map((o) => ({ key: `o-${o.id}`, icon: 'users' as const, name: o.name, href: `/organizers/${o.slug}` })),
  ];
  return (
    <View style={[styles.links, style]}>
      {links.map((l) => (
        <Pressable
          key={l.key}
          onPress={() => router.push(l.href)}
          accessibilityRole="link"
          accessibilityLabel={l.name}
          style={({ pressed }) => [styles.link, pressed && styles.pressed]}
        >
          <Icon name={l.icon} size={13} color={colors.textMuted} />
          <Text variant="smallStrong" numberOfLines={1} style={styles.linkLabel}>
            {l.name}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

/** The other people on a trip (everyone but the profile's member), pending invites left out. */
function companions(trip: ProfileTrip, profileId: string) {
  return (trip.members ?? []).filter((m) => m.status !== 'invited' && m.id !== profileId);
}

function TripRow({ trip, highlight, profileId }: { trip: ProfileTrip; highlight?: boolean; profileId: string }) {
  const router = useRouter();
  const flag = flagEmoji(trip.country_code);
  const others = companions(trip, profileId);
  const content = (
    <>
      <View style={[styles.flag, highlight && styles.flagNow]}>
        {flag ? <Text style={styles.flagText}>{flag}</Text> : <Icon name="globe" size={20} color={colors.textMuted} />}
      </View>
      <View style={styles.text}>
        <Text variant="bodyStrong" numberOfLines={1}>
          {tripPlace(trip)}
        </Text>
        <Text variant="small" tone="muted">
          {formatTripDates(trip.starts_on, trip.ends_on)}
        </Text>
        {trip.note ? (
          <Text variant="small" numberOfLines={2}>
            {trip.note}
          </Text>
        ) : null}
        {others.length > 0 ? (
          <View style={styles.with}>
            <View style={styles.withAvatars}>
              {others.slice(0, 3).map((m, i) => (
                <View key={m.id} style={[styles.withAvatar, i > 0 && styles.withAvatarStacked]}>
                  <UserAvatar name={m.name} path={m.avatar_path} size={20} />
                </View>
              ))}
            </View>
            <Text variant="small" tone="muted" numberOfLines={1} style={styles.withText}>
              {strings.profile.tripWith(others.map((m) => m.name))}
            </Text>
          </View>
        ) : null}
      </View>
      <Icon name="chevron-right" size={18} color={colors.textFaint} />
    </>
  );
  return (
    <Pressable
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
      onPress={() => router.push(`/trip/${trip.id}`)}
      accessibilityRole="link"
      accessibilityLabel={strings.profile.openTrip(tripPlace(trip))}
    >
      {content}
    </Pressable>
  );
}

function Group({
  title,
  trips,
  highlight,
  thumbs,
  onOpen,
  profileId,
}: {
  title: string;
  trips: ProfileTrip[];
  highlight?: boolean;
  thumbs: Map<string, string> | undefined;
  onOpen: (photo: TripPhoto) => void;
  profileId: string;
}) {
  if (trips.length === 0) return null;
  return (
    <View style={styles.group}>
      <Text variant="smallStrong" tone="muted" style={styles.groupTitle}>
        {title.toUpperCase()}
      </Text>
      {trips.map((t) => (
        <View key={t.id}>
          <TripRow trip={t} highlight={highlight} profileId={profileId} />
          <TripLinks trip={t} />
          <TripPhotos trip={t} thumbs={thumbs} onOpen={onOpen} />
        </View>
      ))}
    </View>
  );
}

function InviteRow({ invite, onResponded }: { invite: TripInvite; onResponded: (accepted: boolean) => void }) {
  const router = useRouter();
  const s = strings.trip;
  const [busy, setBusy] = useState<'accept' | 'decline' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const respond = async (accept: boolean) => {
    setBusy(accept ? 'accept' : 'decline');
    setError(null);
    try {
      await respondToTripInvite(invite.id, accept);
      onResponded(accept);
    } catch (err) {
      setError(err instanceof Error ? err.message : strings.common.somethingWentWrong);
      setBusy(null);
    }
  };
  return (
    <View style={styles.invite}>
      <Pressable
        onPress={() => router.push(`/trip/${invite.id}`)}
        accessibilityRole="link"
        accessibilityLabel={strings.profile.openTrip(tripPlace(invite))}
        style={({ pressed }) => [styles.inviteLink, pressed && styles.pressed]}
      >
        <UserAvatar name={invite.invited_by_name} path={invite.invited_by_avatar_path} size={40} />
        <View style={styles.text}>
          <Text variant="bodyStrong" numberOfLines={1}>
            {`${flagEmoji(invite.country_code) || '📍'} ${tripPlace(invite)}`}
          </Text>
          <Text variant="small" tone="muted" numberOfLines={1}>
            {`${strings.profile.tripInviteFrom(invite.invited_by_name)} · ${formatTripDates(invite.starts_on, invite.ends_on)}`}
          </Text>
        </View>
      </Pressable>
      <View style={styles.inviteActions}>
        <Button title={s.accept} icon="check" size="sm" loading={busy === 'accept'} disabled={busy !== null} onPress={() => void respond(true)} />
        <Button title={s.decline} variant="ghost" size="sm" loading={busy === 'decline'} disabled={busy !== null} onPress={() => void respond(false)} />
      </View>
      {error ? <Notice tone="warning" body={error} /> : null}
    </View>
  );
}

export function TravelsTab({
  trips,
  profileId,
  own,
  signedIn,
  onAdd,
  onEdit,
  onSignUp,
  onTripsChanged,
}: {
  trips: ProfileTrip[];
  /** The member whose profile this is; shared trips list everyone else on them. */
  profileId: string;
  own: boolean;
  signedIn: boolean;
  onAdd: () => void;
  onEdit: () => void;
  onSignUp: () => void;
  /** A trip invite was accepted, so the list of trips changed. */
  onTripsChanged?: () => void;
}) {
  const invites = useQuery(`trip-invites:${profileId}`, getMyTripInvites, own && signedIn);
  const pendingInvites = own ? (invites.data ?? []) : [];
  const [open, setOpen] = useState<string | null>(null);
  const thumbPaths = trips.flatMap((t) => (t.photos ?? []).map((p) => p.thumb_path));
  const thumbs = useQuery(`trip-thumbs:${thumbPaths.join(',')}`, () => signedTripPhotoUrls(thumbPaths), signedIn && thumbPaths.length > 0);

  const openPhoto = (photo: TripPhoto) => {
    // Show the thumbnail right away and swap in the full size once it is signed.
    setOpen(thumbs.data?.get(photo.thumb_path) ?? null);
    void signedTripPhotoUrls([photo.path]).then((urls) => {
      const url = urls.get(photo.path);
      if (url) setOpen((current) => (current === null ? current : url));
    });
  };

  if (!signedIn) {
    return (
      <View style={styles.empty}>
        <Icon name="lock" size={22} color={colors.textMuted} />
        <Text tone="muted" align="center">
          {strings.profile.signInToSeeTravels}
        </Text>
        <Button title={strings.common.signIn} size="sm" onPress={onSignUp} style={styles.center} />
      </View>
    );
  }
  const { now, upcoming, past } = splitTrips(trips, todayIso());
  return (
    <View style={styles.wrap}>
      {pendingInvites.length > 0 ? (
        <View style={styles.group}>
          <Text variant="smallStrong" tone="muted" style={styles.groupTitle}>
            {strings.profile.tripInvites.toUpperCase()}
          </Text>
          {pendingInvites.map((inv) => (
            <InviteRow
              key={inv.id}
              invite={inv}
              onResponded={(accepted) => {
                void invites.refetch(true);
                if (accepted) onTripsChanged?.();
              }}
            />
          ))}
        </View>
      ) : null}
      {own ? (
        <View style={styles.actions}>
          <Button title={strings.profile.addTrip} icon="plus" variant="secondary" size="sm" onPress={onAdd} />
          {trips.length > 0 ? <Button title={strings.profile.editTrips} icon="edit-2" variant="ghost" size="sm" onPress={onEdit} /> : null}
        </View>
      ) : null}
      {trips.length === 0 ? (
        <View style={styles.empty}>
          <Icon name="globe" size={22} color={colors.textMuted} />
          <Text tone="muted" align="center">
            {own ? strings.profile.emptyTravelsOwn : strings.profile.emptyTravels}
          </Text>
        </View>
      ) : null}
      <Group title={strings.profile.travelsNow} trips={now} highlight thumbs={thumbs.data} onOpen={openPhoto} profileId={profileId} />
      <Group title={strings.profile.travelsUpcoming} trips={upcoming} thumbs={thumbs.data} onOpen={openPhoto} profileId={profileId} />
      <Group title={strings.profile.travelsPast} trips={past} thumbs={thumbs.data} onOpen={openPhoto} profileId={profileId} />
      <ImageViewer uri={open} onClose={() => setOpen(null)} />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: spacing.lg,
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  center: {
    alignSelf: 'center',
  },
  group: {
    gap: spacing.xs,
  },
  groupTitle: {
    letterSpacing: 0.6,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
  },
  pressed: {
    backgroundColor: colors.bgMuted,
  },
  flag: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.bgMuted,
  },
  flagNow: {
    borderWidth: 2,
    borderColor: colors.accent,
  },
  flagText: {
    fontSize: 22,
    lineHeight: 28,
  },
  text: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  links: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    paddingLeft: 44 + spacing.md,
    paddingBottom: spacing.sm,
  },
  link: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    maxWidth: '100%',
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: 5,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
  },
  linkLabel: {
    flexShrink: 1,
  },
  photos: {
    gap: spacing.sm,
    paddingLeft: 44 + spacing.md,
    paddingBottom: spacing.sm,
  },
  photo: {
    width: 96,
    height: 96,
    borderRadius: radius.md,
    overflow: 'hidden',
    backgroundColor: colors.bgMuted,
  },
  photoPressed: {
    opacity: 0.8,
  },
  photoImage: {
    width: '100%',
    height: '100%',
  },
  empty: {
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.xl,
  },
  with: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    marginTop: 2,
  },
  withAvatars: {
    flexDirection: 'row',
  },
  withAvatar: {
    borderRadius: 11,
    borderWidth: 1,
    borderColor: colors.surface,
  },
  withAvatarStacked: {
    marginLeft: -6,
  },
  withText: {
    flexShrink: 1,
  },
  invite: {
    gap: spacing.sm,
    padding: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.accent,
    backgroundColor: colors.surface,
  },
  inviteLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    borderRadius: radius.md,
  },
  inviteActions: {
    flexDirection: 'row',
    gap: spacing.sm,
    paddingLeft: 40 + spacing.md,
  },
});
