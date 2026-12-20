import { Image } from 'expo-image';
import { useRef, useState } from 'react';
import {
  Alert,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Platform,
  Pressable,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  View,
} from 'react-native';

import { PlaceVideo } from '@/components/PlaceVideo';
import { ReportButton } from '@/components/ReportButton';
import { Button, Icon, Text, categoryIcon } from '@/components/ui';
import { useBreakpoint } from '@/hooks/useBreakpoint';
import { useSlowConnection } from '@/hooks/useSlowConnection';
import { useAuth } from '@/lib/auth';
import { deletePlacePhoto } from '@/lib/photoUpload';
import { adminStarPhoto } from '@/lib/queries';
import { strings } from '@/lib/strings';
import { colors, radius, spacing } from '@/lib/theme';
import type { PlaceCategory, PlacePhoto } from '@/lib/types';

interface PhotoGalleryProps {
  photos: PlacePhoto[];
  category: PlaceCategory;
  width: number;
  height: number;
  loading?: boolean;
  /** Called after an admin deleted a photo. */
  onDeleted?: () => void;
  /** Opens sign-in; photos past FREE_PHOTOS are blurred for signed-out visitors. */
  onSignIn?: () => void;
}

const FREE_PHOTOS = 2;

function confirm(message: string, onYes: () => void) {
  if (Platform.OS === 'web') {
    if (window.confirm(message)) onYes();
    return;
  }
  Alert.alert(message, undefined, [
    { text: strings.common.cancel, style: 'cancel' },
    { text: strings.common.delete, style: 'destructive', onPress: onYes },
  ]);
}

export function PhotoGallery({ photos: allPhotos, category, width, height, loading, onDeleted, onSignIn }: PhotoGalleryProps) {
  const [deleted, setDeleted] = useState<Set<string>>(new Set());
  const [deleting, setDeleting] = useState<string | null>(null);
  const photos = deleted.size > 0 ? allPhotos.filter((p) => !deleted.has(p.id)) : allPhotos;
  const [index, setIndex] = useState(0);
  const [reached, setReached] = useState(0);
  const [stars, setStars] = useState<Record<string, number>>({});
  const [playing, setPlaying] = useState<string | null>(null);
  const scrollRef = useRef<ScrollViewInstance>(null);
  const { isDesktop } = useBreakpoint();
  const { isAdmin, user } = useAuth();
  const isLocked = (i: number) => !user && i >= FREE_PHOTOS;
  const lockedCount = user ? 0 : Math.max(0, photos.length - FREE_PHOTOS);
  const reach = useSlowConnection() ? 0 : 1;
  const loadUpTo = Math.max(reached, index) + reach;
  const showArrows = Platform.OS === 'web' && isDesktop && photos.length > 1;

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const i = Math.round(e.nativeEvent.contentOffset.x / Math.max(width, 1));
    if (i !== index) {
      setIndex(i);
      setPlaying(null);
    }
    if (i > reached) setReached(i);
  };

  const current = photos[Math.min(index, photos.length - 1)];
  const starOf = (photo: PlacePhoto) => stars[photo.id] ?? photo.stars ?? 0;

  // Optimistic so fast repeated taps each count; the order only changes on the next load.
  const star = (photo: PlacePhoto) => {
    setStars((s) => ({ ...s, [photo.id]: (s[photo.id] ?? photo.stars ?? 0) + 1 }));
    adminStarPhoto(photo.id).catch(() => {
      setStars((s) => ({ ...s, [photo.id]: (s[photo.id] ?? 1) - 1 }));
    });
  };

  const remove = (photo: PlacePhoto) =>
    confirm(strings.place.confirmDeletePhoto, async () => {
      setDeleting(photo.id);
      try {
        await deletePlacePhoto(photo);
        setDeleted((d) => new Set(d).add(photo.id));
        setIndex((i) => Math.max(0, Math.min(i, photos.length - 2)));
        onDeleted?.();
      } catch (e) {
        const message = e instanceof Error ? e.message : strings.common.somethingWentWrong;
        if (Platform.OS === 'web') window.alert(message);
        else Alert.alert(message);
      } finally {
        setDeleting(null);
      }
    });

  const goTo = (i: number) => {
    const next = Math.max(0, Math.min(photos.length - 1, i));
    scrollRef.current?.scrollTo({ x: next * width, animated: true });
  };

  if (loading) {
    return <View style={[styles.frame, { width, height }, styles.placeholder]} />;
  }

  if (photos.length === 0) {
    return (
      <View style={[styles.frame, { width, height }, styles.placeholder]}>
        <Icon name={categoryIcon(category)} size={32} color={colors.textFaint} />
        <Text variant="small" tone="faint">
          {strings.place.noPhotos}
        </Text>
      </View>
    );
  }

  return (
    <View style={[styles.frame, { width, height }]}>
      <ScrollView
        ref={scrollRef}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onScroll={onScroll}
        scrollEventThrottle={32}
        style={{ width, height }}
      >
        {photos.map((photo, i) =>
          isLocked(i) ? (
            <View key={photo.id} style={{ width, height }}>
              <Image source={{ uri: photo.preview_url }} style={StyleSheet.absoluteFill} contentFit="cover" blurRadius={30} />
              <View style={styles.lockScrim}>
                <View style={styles.lockCard}>
                  <Icon name="lock" size={22} color="#fff" />
                  <Text variant="heading" style={styles.lockText}>
                    {strings.place.photosLockedTitle}
                  </Text>
                  <Text variant="small" style={styles.lockSubtext}>
                    {strings.place.photosLockedBody(lockedCount)}
                  </Text>
                  {onSignIn ? <Button title={strings.place.photosLockedCta} size="sm" onPress={onSignIn} /> : null}
                </View>
              </View>
            </View>
          ) : (
            <View key={photo.id} style={{ width, height }}>
              <Image source={{ uri: photo.preview_url }} style={StyleSheet.absoluteFill} contentFit="cover" blurRadius={8} />
              {photo.full_url && i <= loadUpTo ? (
                <Image
                  source={{ uri: photo.full_url }}
                  style={StyleSheet.absoluteFill}
                  contentFit="cover"
                  transition={200}
                  priority={i === index ? 'high' : 'low'}
                />
              ) : null}
              {photo.video_url && playing === photo.id ? (
                <PlaceVideo uri={photo.video_url} style={[StyleSheet.absoluteFill, styles.video]} />
              ) : photo.video_url ? (
                <Pressable
                  onPress={() => setPlaying(photo.id)}
                  accessibilityRole="button"
                  accessibilityLabel={strings.photos.playVideo}
                  style={styles.playScrim}
                >
                  <View style={styles.playButton}>
                    <Icon name="play" size={28} color={colors.text} />
                  </View>
                </Pressable>
              ) : null}
            </View>
          ),
        )}
      </ScrollView>
      {showArrows && index > 0 ? (
        <Pressable
          onPress={() => goTo(index - 1)}
          accessibilityRole="button"
          accessibilityLabel={strings.place.prevPhoto}
          style={({ hovered }: { hovered?: boolean }) => [styles.arrow, styles.arrowLeft, hovered && styles.arrowHovered]}
        >
          <Icon name="chevron-left" size={22} color={colors.text} />
        </Pressable>
      ) : null}
      {showArrows && index < photos.length - 1 ? (
        <Pressable
          onPress={() => goTo(index + 1)}
          accessibilityRole="button"
          accessibilityLabel={strings.place.nextPhoto}
          style={({ hovered }: { hovered?: boolean }) => [styles.arrow, styles.arrowRight, hovered && styles.arrowHovered]}
        >
          <Icon name="chevron-right" size={22} color={colors.text} />
        </Pressable>
      ) : null}
      {current && !isLocked(Math.min(index, photos.length - 1)) ? (
        <View style={styles.actions}>
          {isAdmin ? (
            <Pressable
              onPress={() => star(current)}
              accessibilityRole="button"
              accessibilityLabel={strings.place.starPhoto}
              hitSlop={8}
              style={[styles.chip, styles.starChip]}
            >
              <Icon name="star" size={13} color="#fff" />
              <Text variant="caption" style={styles.starCount}>
                {starOf(current)}
              </Text>
            </Pressable>
          ) : null}
          {isAdmin ? (
            <Pressable
              onPress={() => remove(current)}
              disabled={deleting === current.id}
              accessibilityRole="button"
              accessibilityLabel={strings.place.deletePhoto}
              hitSlop={8}
              style={[styles.chip, deleting === current.id && styles.chipBusy]}
            >
              <Icon name="trash-2" size={13} color="#fff" />
            </Pressable>
          ) : null}
          <View style={styles.chip}>
            <ReportButton type="photo" id={current.id} color="#fff" />
          </View>
        </View>
      ) : null}
      {photos.length > 1 ? (
        <View style={styles.dots} pointerEvents="none">
          {photos.map((p, i) => (
            <View key={p.id} style={[styles.dot, i === index && styles.dotActive]} />
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    backgroundColor: colors.bgMuted,
    overflow: 'hidden',
  },
  actions: {
    position: 'absolute',
    top: spacing.md,
    right: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  chip: {
    padding: 6,
    borderRadius: 14,
    backgroundColor: 'rgba(0,0,0,0.35)',
  },
  chipBusy: {
    opacity: 0.5,
  },
  starChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
  },
  starCount: {
    color: '#fff',
  },
  lockScrim: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.lg,
    backgroundColor: 'rgba(0,0,0,0.35)',
  },
  lockCard: {
    alignItems: 'center',
    gap: spacing.sm,
    maxWidth: 320,
  },
  lockText: {
    color: '#fff',
    textAlign: 'center',
  },
  lockSubtext: {
    color: 'rgba(255,255,255,0.85)',
    textAlign: 'center',
    marginBottom: spacing.xs,
  },
  video: {
    backgroundColor: '#000',
  },
  playScrim: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playButton: {
    width: 64,
    height: 64,
    borderRadius: 32,
    paddingLeft: 4,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.9)',
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
  },
  placeholder: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
  },
  arrow: {
    position: 'absolute',
    top: '50%',
    marginTop: -20,
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.85)',
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
  },
  arrowLeft: {
    left: spacing.md,
  },
  arrowRight: {
    right: spacing.md,
  },
  arrowHovered: {
    backgroundColor: '#fff',
  },
  dots: {
    position: 'absolute',
    bottom: spacing.md,
    left: 0,
    right: 0,
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 6,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: 'rgba(255,255,255,0.6)',
  },
  dotActive: {
    backgroundColor: '#fff',
    width: 16,
    borderRadius: radius.pill,
  },
});
