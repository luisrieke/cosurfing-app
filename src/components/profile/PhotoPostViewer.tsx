import { Image } from 'expo-image';
import { useRef } from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { Icon, Text } from '@/components/ui';
import { formatDate } from '@/lib/format';
import { previewUrl } from '@/lib/storage';
import { strings } from '@/lib/strings';
import { colors, radius, spacing } from '@/lib/theme';
import type { ProfileGridPhoto, ProfilePhotoRow } from '@/lib/types';

const HEART = 'M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z';

export function Heart({
  filled,
  size = 26,
  color = '#fff',
  fillColor = colors.danger,
}: {
  filled: boolean;
  size?: number;
  /** Outline when not filled. */
  color?: string;
  fillColor?: string;
}) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill={filled ? fillColor : 'none'} stroke={filled ? fillColor : color} strokeWidth={2} strokeLinejoin="round">
      <Path d={HEART} />
    </Svg>
  );
}

/**
 * One photo full screen, like a post: the place (or trip) it shows, likes, and arrows to the neighbours.
 * Double-tapping a place photo likes it; trip photos have no likes.
 */
export function PhotoPostViewer({
  photos,
  index,
  fullUrls,
  tripUrls,
  likes,
  onLike,
  onIndex,
  onClose,
  onOpenPlace,
  onOpenTrip,
}: {
  photos: ProfileGridPhoto[];
  index: number | null;
  fullUrls: Map<string, string> | undefined;
  /** Signed trip photo URLs by path, thumbnails and full sizes. */
  tripUrls: Map<string, string> | undefined;
  likes: Record<string, { liked: boolean; count: number }>;
  onLike: (photo: ProfilePhotoRow, liked: boolean) => void;
  onIndex: (index: number) => void;
  onClose: () => void;
  onOpenPlace: (photo: ProfilePhotoRow) => void;
  onOpenTrip: (tripId: string) => void;
}) {
  const lastTap = useRef(0);
  const photo = index !== null ? photos[index] : undefined;
  const place = photo?.kind === 'place' ? photo : null;
  const trip = photo?.kind === 'trip' ? photo : null;
  const state = place ? (likes[place.id] ?? { liked: place.liked, count: place.like_count }) : null;
  const full = place
    ? (fullUrls?.get(place.full_path) ?? null)
    : trip
      ? (tripUrls?.get(trip.path) ?? tripUrls?.get(trip.thumb_path) ?? null)
      : null;
  const canLike = place?.status === 'approved';

  const tapPhoto = () => {
    const now = Date.now();
    if (place && state && canLike && now - lastTap.current < 320) {
      if (!state.liked) onLike(place, true);
      lastTap.current = 0;
      return;
    }
    lastTap.current = now;
  };

  return (
    <Modal visible={Boolean(photo)} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.root}>
        {photo ? (
          <>
            <Pressable
              style={StyleSheet.absoluteFill}
              onPress={tapPhoto}
              accessibilityLabel={trip ? strings.profile.tripPhotoOf(trip.trip_label) : strings.profile.photoOf(place?.place_name ?? '')}
            >
              {place ? (
                <Image source={{ uri: previewUrl(place.preview_path) }} style={StyleSheet.absoluteFill} contentFit="contain" blurRadius={8} />
              ) : null}
              {full ? <Image source={{ uri: full }} style={StyleSheet.absoluteFill} contentFit="contain" transition={150} /> : null}
            </Pressable>

            <View style={styles.top} pointerEvents="box-none">
              <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel={strings.common.close} hitSlop={12} style={styles.round}>
                <Icon name="x" size={22} color="#fff" />
              </Pressable>
            </View>

            {index !== null && index > 0 ? (
              <Pressable
                onPress={() => onIndex(index - 1)}
                accessibilityRole="button"
                accessibilityLabel={strings.common.back}
                hitSlop={12}
                style={[styles.round, styles.prev]}
              >
                <Icon name="chevron-left" size={24} color="#fff" />
              </Pressable>
            ) : null}
            {index !== null && index < photos.length - 1 ? (
              <Pressable
                onPress={() => onIndex(index + 1)}
                accessibilityRole="button"
                accessibilityLabel="Next"
                hitSlop={12}
                style={[styles.round, styles.next]}
              >
                <Icon name="chevron-right" size={24} color="#fff" />
              </Pressable>
            ) : null}

            <View style={styles.bar}>
              {place && canLike && state ? (
                <Pressable
                  onPress={() => onLike(place, !state.liked)}
                  accessibilityRole="button"
                  accessibilityLabel={state.liked ? strings.profile.unlike : strings.profile.like}
                  accessibilityState={{ selected: state.liked }}
                  hitSlop={10}
                  style={styles.likeButton}
                >
                  <Heart filled={state.liked} />
                  <Text variant="bodyStrong" style={styles.white}>
                    {strings.profile.likes(state.count)}
                  </Text>
                </Pressable>
              ) : null}
              {place ? (
                <Pressable onPress={() => onOpenPlace(place)} accessibilityRole="link" style={styles.place}>
                  <Icon name="map-pin" size={16} color="#fff" />
                  <View style={styles.placeText}>
                    <Text variant="bodyStrong" style={styles.white} numberOfLines={1}>
                      {place.place_name}
                    </Text>
                    <Text variant="caption" style={styles.faint} numberOfLines={1}>
                      {[place.city_name, formatDate(place.created_at)].filter(Boolean).join(' · ')}
                    </Text>
                  </View>
                  <Icon name="chevron-right" size={18} color="#fff" />
                </Pressable>
              ) : null}
              {trip ? (
                <Pressable
                  onPress={() => onOpenTrip(trip.trip_id)}
                  accessibilityRole="link"
                  accessibilityLabel={strings.profile.openTrip(trip.trip_label)}
                  style={styles.place}
                >
                  <Icon name="globe" size={16} color="#fff" />
                  <View style={styles.placeText}>
                    <Text variant="bodyStrong" style={styles.white} numberOfLines={1}>
                      {trip.trip_label}
                    </Text>
                    <Text variant="caption" style={styles.faint} numberOfLines={1}>
                      {trip.trip_dates}
                    </Text>
                  </View>
                  <Icon name="chevron-right" size={18} color="#fff" />
                </Pressable>
              ) : null}
            </View>
          </>
        ) : null}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#000',
  },
  top: {
    position: 'absolute',
    top: spacing.xl,
    right: spacing.lg,
  },
  round: {
    padding: spacing.sm,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
  prev: {
    position: 'absolute',
    left: spacing.md,
    top: '50%',
    marginTop: -20,
  },
  next: {
    position: 'absolute',
    right: spacing.md,
    top: '50%',
    marginTop: -20,
  },
  bar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.xl,
    gap: spacing.sm,
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  likeButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    alignSelf: 'flex-start',
  },
  place: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  placeText: {
    flex: 1,
    minWidth: 0,
  },
  white: {
    color: '#fff',
  },
  faint: {
    color: 'rgba(255,255,255,0.7)',
  },
});
