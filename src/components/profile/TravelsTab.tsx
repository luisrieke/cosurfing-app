import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { ImageViewer } from '@/components/ImageViewer';
import { Button, Icon, Text } from '@/components/ui';
import { useQuery } from '@/hooks/useQuery';
import { flagEmoji, formatTripDates, splitTrips, todayIso, tripPlace } from '@/lib/social';
import { signedTripPhotoUrls } from '@/lib/storage';
import { strings } from '@/lib/strings';
import { colors, radius, spacing } from '@/lib/theme';
import type { ProfileTrip, TripPhoto } from '@/lib/types';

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

function TripLinks({ trip }: { trip: ProfileTrip }) {
  const router = useRouter();
  const places = trip.places ?? [];
  const organizers = trip.organizers ?? [];
  if (places.length + organizers.length === 0) return null;
  const links = [
    ...places.map((p) => ({ key: `p-${p.id}`, icon: 'map-pin' as const, name: p.name, href: `/place/${p.slug}` })),
    ...organizers.map((o) => ({ key: `o-${o.id}`, icon: 'users' as const, name: o.name, href: `/organizers/${o.slug}` })),
  ];
  return (
    <View style={styles.links}>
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

function TripRow({ trip, highlight, onEdit }: { trip: ProfileTrip; highlight?: boolean; onEdit?: (trip: ProfileTrip) => void }) {
  const router = useRouter();
  const pressable = Boolean(onEdit || trip.city_slug);
  const flag = flagEmoji(trip.country_code);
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
      </View>
      {pressable ? <Icon name="chevron-right" size={18} color={colors.textFaint} /> : null}
    </>
  );
  if (!pressable) return <View style={styles.row}>{content}</View>;
  return (
    <Pressable
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
      onPress={() => (onEdit ? onEdit(trip) : router.push(`/${trip.city_slug}`))}
      accessibilityRole={onEdit ? 'button' : 'link'}
      accessibilityLabel={onEdit ? strings.profile.editTrip(trip.name) : strings.profile.openCity(trip.name)}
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
  onEditTrip,
}: {
  title: string;
  trips: ProfileTrip[];
  highlight?: boolean;
  thumbs: Map<string, string> | undefined;
  onOpen: (photo: TripPhoto) => void;
  onEditTrip?: (trip: ProfileTrip) => void;
}) {
  if (trips.length === 0) return null;
  return (
    <View style={styles.group}>
      <Text variant="smallStrong" tone="muted" style={styles.groupTitle}>
        {title.toUpperCase()}
      </Text>
      {trips.map((t) => (
        <View key={t.id}>
          <TripRow trip={t} highlight={highlight} onEdit={onEditTrip} />
          <TripLinks trip={t} />
          <TripPhotos trip={t} thumbs={thumbs} onOpen={onOpen} />
        </View>
      ))}
    </View>
  );
}

export function TravelsTab({
  trips,
  own,
  signedIn,
  onAdd,
  onEdit,
  onEditTrip,
  onSignUp,
}: {
  trips: ProfileTrip[];
  own: boolean;
  signedIn: boolean;
  onAdd: () => void;
  onEdit: () => void;
  onEditTrip: (trip: ProfileTrip) => void;
  onSignUp: () => void;
}) {
  const editTrip = own ? onEditTrip : undefined;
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
      <Group title={strings.profile.travelsNow} trips={now} highlight thumbs={thumbs.data} onOpen={openPhoto} onEditTrip={editTrip} />
      <Group title={strings.profile.travelsUpcoming} trips={upcoming} thumbs={thumbs.data} onOpen={openPhoto} onEditTrip={editTrip} />
      <Group title={strings.profile.travelsPast} trips={past} thumbs={thumbs.data} onOpen={openPhoto} onEditTrip={editTrip} />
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
});
