import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { usePathname, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  type GestureResponderEvent,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { type MapHandle, type MapMarker, PlacesMap } from '@/components/map';
import { UserAvatar } from '@/components/UserBadge';
import { CategoryBadge, Icon, Text } from '@/components/ui';
import { useQuery } from '@/hooks/useQuery';
import { useAuth } from '@/lib/auth';
import { signUpHref } from '@/lib/funnel';
import { getCollection } from '@/lib/queries';
import { previewUrl, signedPhotoUrls } from '@/lib/storage';
import { strings } from '@/lib/strings';
import { colors, radius, spacing } from '@/lib/theme';
import type { CollectionPlace } from '@/lib/types';

const SEGMENT_MS = 5000;
const HOLD_MS = 180;
const SWIPE_PX = 60;
const STAGE_MAX_WIDTH = 480;
const MAP_ZOOM = 15;

interface Segment {
  place: CollectionPlace;
  placeIndex: number;
  /** Null shows the place on a still map instead of a photo. */
  photo: { preview_path: string; full_path: string } | null;
  photoIndex: number;
  photoCount: number;
}

function buildSegments(places: CollectionPlace[]): Segment[] {
  return places.flatMap((place, placeIndex): Segment[] => {
    const photos = place.photos.flatMap((p) => (p.full_path ? [{ preview_path: p.preview_path, full_path: p.full_path }] : []));
    if (photos.length === 0) return [{ place, placeIndex, photo: null, photoIndex: 0, photoCount: 1 }];
    return photos.map((photo, photoIndex) => ({ place, placeIndex, photo, photoIndex, photoCount: photos.length }));
  });
}

/**
 * A collection played like an Instagram story: up to five photos per place, or a still map of the
 * place when it has none. Tap right or left to step, swipe sideways to skip a place, hold to pause,
 * swipe down to close. Signed-out viewers get a sign-up page after the last place.
 */
export function CollectionStory({
  slug,
  onClose,
  onOpenPlace,
  onOpenList,
}: {
  slug: string | null;
  onClose: () => void;
  onOpenPlace: (placeSlug: string) => void;
  /** Shows a button that opens the collection page; hidden when not given. */
  onOpenList?: (slug: string) => void;
}) {
  return (
    <Modal visible={Boolean(slug)} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      {slug ? <Story key={slug} slug={slug} onClose={onClose} onOpenPlace={onOpenPlace} onOpenList={onOpenList} /> : null}
    </Modal>
  );
}

function Story({
  slug,
  onClose,
  onOpenPlace,
  onOpenList,
}: {
  slug: string;
  onClose: () => void;
  onOpenPlace: (placeSlug: string) => void;
  onOpenList?: (slug: string) => void;
}) {
  const { user } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const insets = useSafeAreaInsets();
  const screen = useWindowDimensions();
  const stageWidth = Math.min(screen.width, STAGE_MAX_WIDTH, Math.round(screen.height * 0.6));
  const query = useQuery(`collection:${slug}:${user?.id ?? ''}`, () => getCollection(slug), Boolean(slug));
  const collection = query.data ?? null;
  const segments = useMemo(() => buildSegments(collection?.places ?? []), [collection]);

  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [loaded, setLoaded] = useState<number | null>(null);
  const [restart, setRestart] = useState(0);
  const [ended, setEnded] = useState(false);
  const [progress] = useState(() => new Animated.Value(0));
  const progressValue = useRef(0);
  const mapRef = useRef<MapHandle>(null);

  // Signing is slow per request, so only the place on screen and the next one get signed URLs.
  const [signed, setSigned] = useState<Map<string, string>>(() => new Map());
  const [signedPlaces, setSignedPlaces] = useState<Set<number>>(() => new Set());
  const requested = useRef(new Set<number>());

  const segment = segments[index];
  const photoUrl = segment?.photo ? (signed.get(segment.photo.full_path) ?? null) : null;
  // A photo that could not be signed stays as its blurred preview and still moves on.
  const ready = Boolean(segment) && (!segment!.photo || loaded === index || (signedPlaces.has(segment!.placeIndex) && !photoUrl));

  useEffect(() => {
    if (!segment || !collection) return;
    for (const placeIndex of [segment.placeIndex, segment.placeIndex + 1]) {
      const place = collection.places[placeIndex];
      if (!place || requested.current.has(placeIndex)) continue;
      requested.current.add(placeIndex);
      void signedPhotoUrls(place.photos.flatMap((p) => (p.full_path ? [p.full_path] : []))).then((urls) => {
        setSigned((prev) => new Map([...prev, ...urls]));
        setSignedPlaces((prev) => new Set(prev).add(placeIndex));
      });
    }
  }, [segment, collection]);

  const finish = useCallback(() => {
    if (user) onClose();
    else setEnded(true);
  }, [user, onClose]);

  const signUp = useCallback(() => {
    onClose();
    router.push(signUpHref(pathname));
  }, [onClose, router, pathname]);

  const next = useCallback(() => {
    if (segments.length === 0) return;
    if (ended) onClose();
    else if (index < segments.length - 1) setIndex(index + 1);
    else finish();
  }, [index, segments.length, ended, onClose, finish]);

  const prev = useCallback(() => {
    if (ended) {
      setEnded(false);
      setRestart((n) => n + 1);
    } else if (index > 0) setIndex(index - 1);
    else setRestart((n) => n + 1);
  }, [index, ended]);

  const skipPlace = useCallback(
    (direction: 1 | -1) => {
      if (!segment) return;
      const target = segment.placeIndex + direction;
      const first = segments.findIndex((s) => s.placeIndex === target);
      if (first >= 0) setIndex(first);
      else if (direction === 1) finish();
      else setRestart((n) => n + 1);
    },
    [segment, segments, finish],
  );

  // Declared before the timer so that on a step its reset runs after the old timer's cleanup.
  useEffect(() => {
    progress.setValue(0);
    progressValue.current = 0;
  }, [index, restart, progress]);

  useEffect(() => {
    if (!ready || paused || ended) return;
    const animation = Animated.timing(progress, {
      toValue: 1,
      duration: SEGMENT_MS * (1 - progressValue.current),
      easing: Easing.linear,
      useNativeDriver: false,
    });
    animation.start(({ finished }) => {
      if (finished) next();
    });
    return () => progress.stopAnimation((v) => (progressValue.current = v));
  }, [ready, paused, ended, index, restart, next, progress]);

  useEffect(() => {
    const upcoming = segments.slice(index + 1, index + 3).flatMap((s) => {
      const url = s.photo ? signed.get(s.photo.full_path) : undefined;
      return url ? [url] : [];
    });
    if (upcoming.length > 0) void Image.prefetch(upcoming);
  }, [index, segments, signed]);

  useEffect(() => {
    if (segment && !segment.photo) mapRef.current?.flyTo({ lat: Number(segment.place.lat), lng: Number(segment.place.lng) }, MAP_ZOOM);
  }, [segment]);

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') next();
      else if (e.key === 'ArrowLeft') prev();
      else if (e.key === 'Escape') onClose();
    };
    globalThis.addEventListener('keydown', onKey);
    return () => globalThis.removeEventListener('keydown', onKey);
  }, [next, prev, onClose]);

  const touch = useRef<{ x: number; y: number; t: number; hold: ReturnType<typeof setTimeout> | null } | null>(null);
  const endTouch = () => {
    if (touch.current?.hold) clearTimeout(touch.current.hold);
    touch.current = null;
    setPaused(false);
  };
  const onGrant = (e: GestureResponderEvent) => {
    const { pageX, pageY } = e.nativeEvent;
    touch.current = { x: pageX, y: pageY, t: Date.now(), hold: setTimeout(() => setPaused(true), HOLD_MS) };
  };
  const onRelease = (e: GestureResponderEvent) => {
    const start = touch.current;
    endTouch();
    if (!start) return;
    const dx = e.nativeEvent.pageX - start.x;
    const dy = e.nativeEvent.pageY - start.y;
    if (dy > SWIPE_PX * 1.5 && dy > Math.abs(dx)) return onClose();
    if (Math.abs(dx) > SWIPE_PX && Math.abs(dx) > Math.abs(dy)) return skipPlace(dx < 0 ? 1 : -1);
    if (Date.now() - start.t > HOLD_MS) return;
    if (e.nativeEvent.locationX < stageWidth / 3) prev();
    else next();
  };

  const markers = useMemo<MapMarker[]>(
    () =>
      (collection?.places ?? []).map((p) => ({ id: p.id, lat: Number(p.lat), lng: Number(p.lng), category: p.category, name: p.name })),
    [collection],
  );
  const firstMapPlace = segments.find((s) => !s.photo)?.place;

  const barWidth = useMemo(() => progress.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }), [progress]);

  return (
    <View style={styles.root}>
      <View style={[styles.stage, { width: stageWidth }]}>
        {firstMapPlace ? (
          <View style={styles.map} pointerEvents="none">
            <PlacesMap
              ref={mapRef}
              center={{ lat: Number(firstMapPlace.lat), lng: Number(firstMapPlace.lng) }}
              zoom={MAP_ZOOM}
              markers={markers}
              selectedId={segment && !segment.photo ? segment.place.id : null}
              onSelect={() => {}}
              userLocation={null}
              interactive={false}
              style={StyleSheet.absoluteFill}
            />
          </View>
        ) : null}

        {segment?.photo ? (
          <View style={styles.photo} pointerEvents="none">
            <Image source={{ uri: previewUrl(segment.photo.preview_path) }} style={StyleSheet.absoluteFill} contentFit="cover" blurRadius={12} />
            {photoUrl ? (
              <Image
                key={photoUrl}
                source={{ uri: photoUrl }}
                style={StyleSheet.absoluteFill}
                contentFit="cover"
                transition={120}
                onLoad={() => setLoaded(index)}
                onError={() => setLoaded(index)}
                accessibilityLabel={segment.place.name}
              />
            ) : null}
          </View>
        ) : null}

        <View
          style={StyleSheet.absoluteFill}
          onStartShouldSetResponder={() => true}
          onResponderGrant={onGrant}
          onResponderRelease={onRelease}
          onResponderTerminate={endTouch}
          accessibilityHint={strings.collections.storyHint}
        />

        {ended ? (
          <View style={styles.endScrim}>
            <View style={styles.endCard}>
              <Icon name="user-plus" size={28} color="#fff" />
              <Text variant="title" style={[styles.white, styles.centered]}>
                {strings.funnel.storyEndTitle}
              </Text>
              <Text style={[styles.faint, styles.centered]}>{strings.funnel.storyEndBody}</Text>
              <Pressable
                onPress={signUp}
                accessibilityRole="link"
                style={({ pressed }) => [styles.open, styles.endCta, pressed && styles.openPressed]}
              >
                <Text variant="bodyStrong">{strings.funnel.gateCta}</Text>
                <Icon name="chevron-right" size={18} color={colors.text} />
              </Pressable>
              <Pressable onPress={onClose} accessibilityRole="button" hitSlop={8} style={styles.later}>
                <Text variant="smallStrong" style={styles.faint}>
                  {strings.funnel.interstitialLater}
                </Text>
              </Pressable>
            </View>
          </View>
        ) : null}

        <LinearGradient
          colors={['rgba(0,0,0,0.65)', 'rgba(0,0,0,0.3)', 'rgba(0,0,0,0)']}
          style={[styles.top, { paddingTop: insets.top + spacing.sm }]}
          pointerEvents="box-none"
        >
          {segment ? (
            <View style={styles.bars} pointerEvents="none">
              {Array.from({ length: segment.photoCount }, (_, i) => (
                <View key={i} style={styles.bar}>
                  {i < segment.photoIndex || ended ? <View style={[styles.barFill, styles.full]} /> : null}
                  {i === segment.photoIndex && !ended ? <Animated.View style={[styles.barFill, { width: barWidth }]} /> : null}
                </View>
              ))}
            </View>
          ) : null}
          <View style={styles.header} pointerEvents="box-none">
            {collection ? (
              <View style={styles.headerText} pointerEvents="none">
                <UserAvatar name={collection.owner.display_name} path={collection.owner.avatar_path} size={32} />
                <View style={styles.flex}>
                  <Text variant="smallStrong" style={styles.white} numberOfLines={1}>
                    {collection.title}
                  </Text>
                  <Text variant="caption" style={styles.faint} numberOfLines={1}>
                    {collection.owner.display_name}
                    {segment ? ` · ${strings.collections.storyPosition(segment.placeIndex + 1, collection.places.length)}` : ''}
                  </Text>
                </View>
              </View>
            ) : (
              <View style={styles.flex} />
            )}
            {onOpenList ? (
              <Pressable
                onPress={() => onOpenList(slug)}
                accessibilityRole="link"
                accessibilityLabel={strings.collections.viewList}
                hitSlop={10}
                style={styles.round}
              >
                <Icon name="list" size={20} color="#fff" />
              </Pressable>
            ) : null}
            <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel={strings.common.close} hitSlop={10} style={styles.round}>
              <Icon name="x" size={22} color="#fff" />
            </Pressable>
          </View>
        </LinearGradient>

        {segment && !ended ? (
          <LinearGradient
            colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.4)', 'rgba(0,0,0,0.78)']}
            style={[styles.bottom, { paddingBottom: insets.bottom + spacing.xl }]}
            pointerEvents="box-none"
          >
            <View style={styles.placeInfo} pointerEvents="none">
              <Text variant="title" style={styles.white} numberOfLines={2}>
                {segment.place.name}
              </Text>
              <View style={styles.meta}>
                <CategoryBadge category={segment.place.category} subtype={segment.place.subtype} />
                <Text variant="smallStrong" style={styles.white} numberOfLines={1}>
                  {segment.place.city_name}
                </Text>
              </View>
              {segment.place.note ? (
                <Text style={[styles.white, styles.note]} numberOfLines={3}>
                  “{segment.place.note}”
                </Text>
              ) : null}
            </View>
            <Pressable
              onPress={() => onOpenPlace(segment.place.slug)}
              accessibilityRole="link"
              accessibilityLabel={`${strings.collections.openPlace}: ${segment.place.name}`}
              style={({ pressed }) => [styles.open, pressed && styles.openPressed]}
            >
              <Icon name="map-pin" size={18} color={colors.text} />
              <Text variant="bodyStrong">{strings.collections.openPlace}</Text>
              <Icon name="chevron-right" size={18} color={colors.text} />
            </Pressable>
          </LinearGradient>
        ) : null}

        {!collection && query.loading ? (
          <View style={styles.center} pointerEvents="none">
            <ActivityIndicator color="#fff" />
          </View>
        ) : null}
        {collection && segments.length === 0 ? (
          <View style={styles.center} pointerEvents="none">
            <Text style={styles.white}>{strings.collections.storyEmpty}</Text>
          </View>
        ) : null}
        {query.error ? (
          <View style={styles.center} pointerEvents="none">
            <Text style={styles.white}>{query.error.message}</Text>
          </View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#000',
    alignItems: 'center',
  },
  stage: {
    flex: 1,
    overflow: 'hidden',
    backgroundColor: '#111',
  },
  // Its own stacking context, so MapLibre's z-indexed pins stay under the header and the photos.
  map: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 0,
  },
  photo: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: '#111',
  },
  top: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.xxxl,
    gap: spacing.sm,
  },
  bars: {
    flexDirection: 'row',
    gap: 4,
  },
  bar: {
    flex: 1,
    height: 3,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.35)',
    overflow: 'hidden',
  },
  barFill: {
    height: '100%',
    backgroundColor: '#fff',
  },
  full: {
    width: '100%',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  headerText: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minWidth: 0,
  },
  flex: {
    flex: 1,
    minWidth: 0,
  },
  round: {
    padding: spacing.xs,
    borderRadius: radius.pill,
  },
  bottom: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.xxxl * 2,
    gap: spacing.md,
  },
  placeInfo: {
    gap: spacing.xs,
  },
  meta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  note: {
    fontStyle: 'italic',
  },
  open: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    height: 48,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(255,255,255,0.94)',
  },
  openPressed: {
    backgroundColor: 'rgba(255,255,255,0.78)',
  },
  white: {
    color: '#fff',
    textShadowColor: 'rgba(0,0,0,0.45)',
    textShadowRadius: 4,
  },
  faint: {
    color: 'rgba(255,255,255,0.85)',
    textShadowColor: 'rgba(0,0,0,0.45)',
    textShadowRadius: 4,
  },
  endScrim: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl,
    backgroundColor: 'rgba(0,0,0,0.6)',
  },
  endCard: {
    alignItems: 'center',
    gap: spacing.md,
    maxWidth: 340,
    width: '100%',
  },
  endCta: {
    alignSelf: 'stretch',
    marginTop: spacing.sm,
  },
  later: {
    padding: spacing.xs,
  },
  centered: {
    textAlign: 'center',
  },
  center: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl,
  },
});
