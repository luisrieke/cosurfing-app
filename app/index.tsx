import { Image } from 'expo-image';
import Head from 'expo-router/head';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { clusterCities, type MapCluster, type MapHandle, type MapViewport, PlacesMap } from '@/components/map';
import type { MarkerKind } from '@/components/map/types';
import { RetreatSheet } from '@/components/map/RetreatSheet';
import { GlobalSearch } from '@/components/GlobalSearch';
import { HoursStatusLine } from '@/components/hours';
import { PlaceListRow, PlaceListRowSkeleton } from '@/components/PlaceListRow';
import { SaveButton } from '@/components/SaveButton';
import { pinColor } from '@/components/map/pinSvg';
import { ScoreBadge } from '@/components/ScoreBadge';
import { SiteHeader, SiteHeaderSpacer } from '@/components/SiteHeader';
import { suggestRoute, type SuggestTarget } from '@/components/SuggestPlaceCta';
import { Button, CategoryBadge, categoryIcon, Chip, Glass, glassSurface, Icon, IconButton, Notice, Text } from '@/components/ui';
import { useBreakpoint } from '@/hooks/useBreakpoint';
import { useNow, useTimeFilterRefresh } from '@/hooks/useNow';
import { useQuery } from '@/hooks/useQuery';
import { useSlowConnection } from '@/hooks/useSlowConnection';
import { useUserLocation } from '@/hooks/useUserLocation';
import { useAuth } from '@/lib/auth';
import { PLACE_CATEGORIES } from '@/lib/categories';
import { isSupabaseConfigured } from '@/lib/env';
import { distanceKm, formatDistance } from '@/lib/geo';
import { localWeekMinute, matchesTimeFilter, workForbidden } from '@/lib/hours';
import { signUpHref } from '@/lib/funnel';
import { FROM_MAP, placeHref, rememberMapView } from '@/lib/mapReturn';
import { noWorkNotice } from '@/lib/placeReports';
import {
  getCityBySlug,
  getCurrentRetreats,
  getMapCities,
  getMyReviewedPlaces,
  getPlaceCards,
  getPlaceCover,
  getPlacesInBounds,
  getRetreatsOnlyPlaces,
  getScratchPoints,
} from '@/lib/queries';
import { localIsoDate, RETREAT_PIN_SPREAD_ZOOM, retreatSpots, spreadRetreatPins, type RetreatSpot } from '@/lib/retreats';
import { searchAreaPath } from '@/lib/rankingCategories';
import { cellsOfPoints, formatPercent, type ScratchPoint, scratchStats } from '@/lib/scratchMap';
import { strings } from '@/lib/strings';
import { colors, radius, spacing } from '@/lib/theme';
import type { CityListItem, LatLng, MapPlace, PlaceCard, PlaceCategory, PlaceSearchResult, SearchArea } from '@/lib/types';


/** Below this zoom an area holds too many places to load at once. */
const MIN_ZOOM = 9;
// 300 filled up in central Paris before the neighbourhood cafés (no reviews yet) could appear.
const LIMIT = 500;
const NEAR_ME_ZOOM = 15;
/**
 * In dense areas "Near me" zooms in further, up to this level, until at most NEAR_ME_TARGET places are in view
 * and hardly any of their pins cover each other.
 */
const NEAR_ME_MAX_ZOOM = 18;
const NEAR_ME_TARGET = 40;
/** Pins closer than this many pixels cover each other (the round pin body is 32px wide). */
const PIN_PX = 32;
/** Places in the same building never separate, so a few overlapping pins are fine. */
const NEAR_ME_MAX_OVERLAP = 0.2;
// MapLibre (web) uses 512px tiles, react-native-maps' zoom maths 256px.
const TILE_SIZE = Platform.OS === 'web' ? 512 : 256;
const PLACE_ZOOM = 16;
const DISTRICT_MAX_ZOOM = 15;
/** A picked place lands this many pixels below the center: the search and filters on top cover more than the sheet below. */
const PLACE_OFFSET = -100;
const NO_POINTS: ScratchPoint[] = [];
/** Phone: how long the filters stay open once places show, before they fold away. */
const FILTERS_AUTO_COLLAPSE_MS = 4000;
const FOLD_MS = 280;

const DEFAULT_VIEW = { center: { lat: 48.5, lng: 10 }, zoom: 4 };
/** Desktop: the list of places in view sits left of the map. */
const SIDEBAR_WIDTH = 440;
/** Places the sidebar lists at first, and adds with every "Show more". */
const LIST_PAGE = 30;
/** Everything the legend can switch: the place categories, then retreats. */
const MAP_KINDS: MarkerKind[] = [...PLACE_CATEGORIES, 'retreat'];

const SELECTED_HINTS: Partial<Record<PlaceCategory, string>> = {
  coliving: strings.map.colivingsHint,
  active: strings.map.activeHint,
  hotel: strings.map.hotelHint,
};

/** A place that is open anyway keeps its own pin while its next retreat is far off. */
function spotReplacesPlace(s: RetreatSpot): boolean {
  return s.active || Boolean(s.place?.retreats_only);
}

function parseNumber(value: string | undefined): number | null {
  if (value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function viewBounds(center: LatLng, zoom: number, width: number, height: number) {
  const lngSpan = (360 * width) / (TILE_SIZE * 2 ** zoom);
  const latSpan = lngSpan * (height / width) * Math.cos((center.lat * Math.PI) / 180);
  return {
    north: center.lat + latSpan / 2,
    south: center.lat - latSpan / 2,
    east: center.lng + lngSpan / 2,
    west: center.lng - lngSpan / 2,
  };
}

function mostCommonCity(places: MapPlace[]): MapPlace['city'] {
  const counts = new Map<string, { city: NonNullable<MapPlace['city']>; n: number }>();
  for (const p of places) {
    if (!p.city) continue;
    const entry = counts.get(p.city.slug) ?? { city: p.city, n: 0 };
    entry.n += 1;
    counts.set(p.city.slug, entry);
  }
  let best: { city: NonNullable<MapPlace['city']>; n: number } | null = null;
  for (const entry of counts.values()) if (!best || entry.n > best.n) best = entry;
  return best?.city ?? null;
}

const chipGlass = glassSurface('strong', { flat: true });

function useFold(open: boolean) {
  const [anim] = useState(() => new Animated.Value(open ? 1 : 0));
  useEffect(() => {
    Animated.timing(anim, {
      toValue: open ? 1 : 0,
      duration: FOLD_MS,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();
  }, [anim, open]);
  return anim;
}

/** Slides its content up into nothing and back, keeping the content's own height when open. */
function Foldable({ open, children }: { open: boolean; children: ReactNode }) {
  const anim = useFold(open);
  const [height, setHeight] = useState(0);
  return (
    <Animated.View
      pointerEvents={open ? 'box-none' : 'none'}
      aria-hidden={!open}
      style={[
        styles.foldable,
        {
          height: height ? anim.interpolate({ inputRange: [0, 1], outputRange: [0, height] }) : undefined,
          // Takes back the gap of the column it sits in, so nothing is left over when folded.
          marginTop: anim.interpolate({ inputRange: [0, 1], outputRange: [-spacing.sm, 0] }),
          opacity: anim,
        },
      ]}
    >
      <Animated.View
        pointerEvents="box-none"
        onLayout={(e) => setHeight(e.nativeEvent.layout.height)}
        style={{ transform: [{ translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [-16, 0] }) }] }}
      >
        {children}
      </Animated.View>
    </Animated.View>
  );
}

function FoldChevron({ open }: { open: boolean }) {
  const anim = useFold(open);
  return (
    <Animated.View style={{ transform: [{ rotate: anim.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '180deg'] }) }] }}>
      <Icon name="chevron-down" size={14} color={colors.textMuted} />
    </Animated.View>
  );
}

/** A map filter that doubles as the legend: it shows the pin color and icon of its category. */
function LegendChip({
  category,
  shown,
  picked,
  filtering,
  onPress,
}: {
  category: MarkerKind;
  shown: boolean;
  picked: boolean;
  filtering: boolean;
  onPress: () => void;
}) {
  const label = strings.map.categories[category];
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked: picked }}
      accessibilityLabel={strings.map.toggleCategory(label, picked, filtering)}
      onPress={onPress}
      style={({ pressed }) => [
        styles.legendChip,
        chipGlass,
        picked && { borderColor: pinColor(category) },
        pressed && { backgroundColor: colors.surface },
      ]}
    >
      <View style={[styles.legendDot, { backgroundColor: shown ? pinColor(category) : colors.bgMuted }]}>
        <Icon name={categoryIcon(category)} size={12} color={shown ? colors.onAccent : colors.textMuted} />
      </View>
      <Text
        variant="smallStrong"
        tone={shown ? undefined : 'muted'}
        style={!shown && styles.legendLabelOff}
      >
        {label}
      </Text>
      {picked ? <Icon name="check" size={14} color={pinColor(category)} /> : null}
    </Pressable>
  );
}

export default function HomeScreen() {
  const params = useLocalSearchParams<{ lat?: string; lng?: string; zoom?: string; reviewed?: string; retreat?: string; }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { isDesktop } = useBreakpoint();
  const mapRef = useRef<MapHandle | null>(null);
  const location = useUserLocation();
  const { user, favoriteIds } = useAuth();
  const slow = useSlowConnection();
  const sidebar = isDesktop;

  const [initial] = useState(() => {
    const lat = parseNumber(params.lat);
    const lng = parseNumber(params.lng);
    if (lat === null || lng === null) return { ...DEFAULT_VIEW, preset: false };
    return { center: { lat, lng }, zoom: parseNumber(params.zoom) ?? 12, preset: true };
  });

  const [viewport, setViewport] = useState<MapViewport | null>(null);
  const [places, setPlaces] = useState<MapPlace[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // A country picked in the search: the map shows it, and a link leads to its ranking page.
  const [pickedArea, setPickedArea] = useState<SearchArea | null>(null);
  // Nothing picked means every category is shown.
  const [picked, setPicked] = useState<ReadonlySet<MarkerKind>>(() => new Set());
  const [reviewed, setReviewed] = useState(params.reviewed === '1');
  const [openNow, setOpenNow] = useState(false);
  const [workNow, setWorkNow] = useState(false);
  const [savedOnly, setSavedOnly] = useState(false);
  const [requery, setRequery] = useState(0);
  // Phone: the filters show at first, then fold away so the map is not hidden behind them.
  const [filtersOpen, setFiltersOpen] = useState(true);
  const filtersTouched = useRef(false);

  // The stack can hand an already mounted map new coordinates (e.g. "Show map" on a city page).
  const presetKey = `${params.lat ?? ''},${params.lng ?? ''},${params.zoom ?? ''}`;
  const lastPreset = useRef(presetKey);
  useEffect(() => {
    if (presetKey === lastPreset.current) return;
    lastPreset.current = presetKey;
    const lat = parseNumber(params.lat);
    const lng = parseNumber(params.lng);
    if (lat === null || lng === null) return;
    mapRef.current?.flyTo({ lat, lng }, parseNumber(params.zoom) ?? 12);
  }, [presetKey, params.lat, params.lng, params.zoom]);

  const now = useNow();
  const timeFilter = openNow || workNow;
  useTimeFilterRefresh(timeFilter, now, () => setRequery((n) => n + 1));
  const filtering = picked.size > 0;
  const hidden = useMemo(
    () => new Set<MarkerKind>(filtering ? MAP_KINDS.filter((c) => !picked.has(c)) : []),
    [picked, filtering],
  );
  const shownCategories = useMemo(() => PLACE_CATEGORIES.filter((c) => !hidden.has(c)), [hidden]);
  const toggleCategory = (category: MarkerKind) => {
    filtersTouched.current = true;
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(category)) next.delete(category);
      else next.add(category);
      return next.size === MAP_KINDS.length ? new Set() : next;
    });
  };
  const toggleFilter = (set: (on: boolean) => void, on: boolean) => {
    filtersTouched.current = true;
    set(!on);
  };

  // On web the address bar follows the camera, so a copied or shared link opens the same view.
  // The start view is left out of the address: writing the default view would make a reload skip
  // "show me what is around me".
  const onMoveEnd = useCallback(
    (v: MapViewport) => {
      setViewport(v);
      if (Platform.OS !== 'web' || typeof window === 'undefined' || window.location.pathname !== '/') return;
      const lat = v.center.lat.toFixed(5);
      const lng = v.center.lng.toFixed(5);
      const zoom = String(Math.round(v.zoom * 100) / 100);
      const atStart =
        lat === initial.center.lat.toFixed(5) &&
        lng === initial.center.lng.toFixed(5) &&
        zoom === String(Math.round(initial.zoom * 100) / 100);
      if (atStart) return;
      const url = new URL(window.location.href);
      url.searchParams.set('lat', lat);
      url.searchParams.set('lng', lng);
      url.searchParams.set('zoom', zoom);
      window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
    },
    [initial],
  );

  const zoomedIn = viewport !== null && viewport.zoom >= MIN_ZOOM;

  useEffect(() => {
    if (sidebar || !zoomedIn || filtersTouched.current) return;
    const timer = setTimeout(() => {
      if (!filtersTouched.current) setFiltersOpen(false);
      filtersTouched.current = true;
    }, FILTERS_AUTO_COLLAPSE_MS);
    return () => clearTimeout(timer);
  }, [sidebar, zoomedIn]);

  const selectPin = useCallback(
    (id: string | null) => {
      setSelectedId(id);
      if (id && !sidebar) {
        filtersTouched.current = true;
        setFiltersOpen(false);
      }
    },
    [sidebar],
  );

  useEffect(() => {
    if (!viewport || viewport.zoom < MIN_ZOOM || !isSupabaseConfigured) return;
    let active = true;
    const t = setTimeout(async () => {
      setLoading(true);
      try {
        const next = await getPlacesInBounds(viewport.bounds, shownCategories, LIMIT, { reviewed, openNow, workNow });
        if (!active) return;
        setPlaces(next);
        setError(null);
      } catch (e) {
        if (active) setError(e instanceof Error ? e.message : strings.common.somethingWentWrong);
      } finally {
        if (active) setLoading(false);
      }
    }, 250);
    return () => {
      active = false;
      clearTimeout(t);
    };
  }, [viewport, shownCategories, reviewed, openNow, workNow, requery]);

  const cities = useQuery('map-cities', getMapCities, isSupabaseConfigured);
  // Scratch map, always on: a light grey veil over the blind spots. Members see where they have not
  // been yet; visitors without an account see where nobody has been yet.
  const scratch = useQuery(`scratch:${user?.id ?? 'all'}`, () => getScratchPoints(user?.id ?? null), isSupabaseConfigured);
  const refetchScratch = scratch.refetch;
  useFocusEffect(
    useCallback(() => {
      if (user) void refetchScratch(true);
    }, [user, refetchScratch]),
  );
  const fogPoints = isSupabaseConfigured ? (scratch.data ?? NO_POINTS) : null;
  const seenPercent = user && scratch.data ? formatPercent(scratchStats(cellsOfPoints(scratch.data)).percent) : null;
  const placesShown = shownCategories.length > 0;
  const clusters = useMemo(
    () =>
      viewport && !zoomedIn && cities.data
        ? clusterCities(cities.data, shownCategories, viewport.zoom, viewport.bounds, MIN_ZOOM)
        : [],
    [viewport, zoomedIn, shownCategories, cities.data],
  );
  const clusterPlaces = clusters.reduce((sum, c) => sum + c.count, 0);
  const openCluster = (c: MapCluster) => mapRef.current?.flyTo(c.target, c.target.zoom);

  const filterNow = timeFilter ? now : null;
  const visible = useMemo(() => {
    if (!zoomedIn) return [];
    const shown = places.filter(
      (p) => !hidden.has(p.category) && (!reviewed || p.review_count > 0) && (!savedOnly || favoriteIds.has(p.id)),
    );
    if (!filterNow) return shown;
    // The server filtered when the area loaded; drop places that closed since.
    const minutes = new Map<string | null, number | null>();
    const minuteIn = (tz: string | null) => {
      if (!minutes.has(tz)) minutes.set(tz, localWeekMinute(filterNow, tz));
      return minutes.get(tz) ?? null;
    };
    return shown.filter((p) => matchesTimeFilter(p.hours, p.laptop_hours, p.category, minuteIn(p.timezone), { openNow, workNow }));
  }, [zoomedIn, places, hidden, reviewed, savedOnly, favoriteIds, filterNow, openNow, workNow]);
  const mineQuery = useQuery(`my-reviewed-places:${user?.id}`, () => getMyReviewedPlaces(user!.id), Boolean(user) && isSupabaseConfigured);
  const refetchMine = mineQuery.refetch;
  useFocusEffect(
    useCallback(() => {
      if (user) void refetchMine(true);
    }, [user, refetchMine]),
  );
  const mine = mineQuery.data;
  // Retreats are few, so they load once for the whole world. Zoomed out they are pins only while
  // their filter is picked; otherwise the overview is the city bubbles alone. All dates in one spot
  // share a pin, and places that only open for retreats stay on the map, grey while nothing is
  // planned there soon. Opening-hours filters hide them.
  const today = localIsoDate(now);
  const retreatsQuery = useQuery(`retreats:${today}`, () => getCurrentRetreats(today), isSupabaseConfigured);
  const retreatPlacesQuery = useQuery('retreats-only-places', getRetreatsOnlyPlaces, isSupabaseConfigured);
  const spots = useMemo(
    () => retreatSpots(retreatsQuery.data ?? [], retreatPlacesQuery.data ?? [], today),
    [retreatsQuery.data, retreatPlacesQuery.data, today],
  );
  const spotById = useMemo(() => new Map(spots.map((s) => [s.id, s])), [spots]);
  const mapZoom = viewport?.zoom ?? initial.zoom;
  const retreatsShown =
    !hidden.has('retreat') && !reviewed && !savedOnly && !timeFilter && (mapZoom >= MIN_ZOOM || picked.has('retreat'));
  const markers = useMemo(
    () =>
      visible
        .filter((p) => {
          const spot = spotById.get(p.id);
          return !(retreatsShown && spot && spotReplacesPlace(spot));
        })
        .map((p) => {
          const spot = spotById.get(p.id);
          return {
            id: p.id,
            lat: p.lat,
            lng: p.lng,
            category: p.category,
            name: p.name,
            mine: mine?.get(p.id),
            forbidden: workForbidden(p.laptop_hours, p.laptop_source),
            dormant: Boolean(spot && !spot.active && spot.place?.retreats_only),
          };
        }),
    [visible, mine, spotById, retreatsShown],
  );
  const spotMarkers = useMemo(() => {
    if (!retreatsShown) return [];
    const placeShown = new Set(markers.map((m) => m.id));
    const shown = spots.filter((s) => !placeShown.has(s.id));
    // Fixed zoom: a live mapZoom would move the pin at every whole zoom level (see RETREAT_PIN_SPREAD_ZOOM).
    const at = spreadRetreatPins(shown, markers, RETREAT_PIN_SPREAD_ZOOM);
    return shown.map((s) => ({
      id: s.id,
      ...(at.get(s.id) ?? { lat: s.lat, lng: s.lng }),
      category: 'retreat' as const,
      name: s.name,
      dormant: !s.active,
      count: s.retreats.length,
    }));
  }, [spots, markers, retreatsShown]);
  const allMarkers = useMemo(() => [...markers, ...spotMarkers], [markers, spotMarkers]);

  // "Show on map" from an organizer page: open that retreat's spot even if a filter hid retreats.
  const retreatParam = typeof params.retreat === 'string' ? params.retreat : null;
  const [openedRetreat, setOpenedRetreat] = useState<string | null>(null);
  const paramSpot = retreatParam ? spots.find((s) => s.retreats.some((r) => r.id === retreatParam)) : undefined;
  if (retreatParam && openedRetreat !== retreatParam && paramSpot) {
    setOpenedRetreat(retreatParam);
    setPicked((prev) => (prev.size === 0 || prev.has('retreat') ? prev : new Set([...prev, 'retreat'])));
    setReviewed(false);
    setSavedOnly(false);
    setOpenNow(false);
    setWorkNow(false);
    setSelectedId(paramSpot.id);
  }
  const selectedSpot = selectedId && spotMarkers.some((m) => m.id === selectedId) ? (spotById.get(selectedId) ?? null) : null;
  const selected = selectedSpot ? null : (visible.find((p) => p.id === selectedId) ?? null);
  const cover = useQuery(`map-cover:${selected?.id}`, () => getPlaceCover(selected!.id), Boolean(selected));
  // While the next place's photo loads, the previous place's must not linger.
  const coverData = cover.loading ? null : (cover.data ?? null);
  const coverFull = slow ? null : (coverData?.full_url ?? null);
  const reviewedByMe = selected !== null && (mine?.has(selected.id) ?? false);
  const selectedForbidden = selected !== null && workForbidden(selected.laptop_hours, selected.laptop_source);
  const selectedNoWork = selectedForbidden ? noWorkNotice(selected.no_work_reason, selected.laptop_source) : null;
  const selectedRetreatSpot = selected ? (spotById.get(selected.id) ?? null) : null;
  const selectedDormant = Boolean(selectedRetreatSpot && !selectedRetreatSpot.active && selectedRetreatSpot.place?.retreats_only);
  const areaCity = selected?.city ?? mostCommonCity(visible);
  const suggestTarget: SuggestTarget = { city: areaCity?.slug, from: FROM_MAP };

  const openCity = async (c: CityListItem) => {
    setSelectedId(null);
    const known = cities.data?.find((m) => m.slug === c.slug);
    const city = known ?? (await getCityBySlug(c.slug).catch(() => null));
    if (!city) {
      router.push(`/${c.slug}`);
      return;
    }
    // Never stay zoomed out: the places only load from MIN_ZOOM on.
    mapRef.current?.flyTo({ lat: city.lat, lng: city.lng }, Math.max(city.zoom || 12, MIN_ZOOM + 1));
  };

  const openArea = (a: SearchArea) => {
    setSelectedId(null);
    // Neighbourhoods have no area page, so they get no "see the ranking" link.
    setPickedArea(a.kind === 'district' ? null : a);
    mapRef.current?.fitBounds(a, undefined, a.kind === 'district' ? DISTRICT_MAX_ZOOM : undefined);
  };

  const openPlace = (p: PlaceSearchResult) => {
    // Show the place even if a filter or a hidden type would have kept it off the map.
    setPicked((prev) => {
      if (prev.size === 0 || prev.has(p.category)) return prev;
      const next = new Set(prev);
      next.add(p.category);
      return next.size === MAP_KINDS.length ? new Set() : next;
    });
    setReviewed(false);
    setSavedOnly(false);
    setOpenNow(false);
    setWorkNow(false);
    setSelectedId(p.id);
    mapRef.current?.flyTo({ lat: p.lat, lng: p.lng }, PLACE_ZOOM, PLACE_OFFSET);
  };

  const { width, height } = useWindowDimensions();
  const nearMeFilters = useRef({ shownCategories, reviewed, openNow, workNow, width, height });
  nearMeFilters.current = { shownCategories, reviewed, openNow, workNow, width, height };
  const flyNearMe = useCallback(async (here: LatLng) => {
    const f = nearMeFilters.current;
    let zoom = NEAR_ME_ZOOM;
    if (isSupabaseConfigured) {
      try {
        // A full page of results only says "at least LIMIT", so look at a smaller area until the count is complete.
        let found: MapPlace[] = [];
        let fetchedAt = NEAR_ME_ZOOM;
        for (; fetchedAt <= NEAR_ME_MAX_ZOOM; fetchedAt++) {
          found = await getPlacesInBounds(viewBounds(here, fetchedAt, f.width, f.height), f.shownCategories, LIMIT, f);
          if (found.length < LIMIT) break;
        }
        const cosLat = Math.cos((here.lat * Math.PI) / 180);
        const crowded = (z: number) => {
          const b = viewBounds(here, z, f.width, f.height);
          const shown = found.filter((p) => p.lat <= b.north && p.lat >= b.south && p.lng <= b.east && p.lng >= b.west);
          if (shown.length > NEAR_ME_TARGET) return true;
          const pxPerLng = (TILE_SIZE * 2 ** z) / 360;
          const pxPerLat = pxPerLng / cosLat;
          let overlapping = 0;
          for (const a of shown) {
            const covered = shown.some((o) => {
              if (o === a) return false;
              const dy = (o.lat - a.lat) * pxPerLat;
              const dx = (o.lng - a.lng) * pxPerLng;
              return dx * dx + dy * dy < PIN_PX * PIN_PX;
            });
            if (covered) overlapping++;
          }
          return overlapping > shown.length * NEAR_ME_MAX_OVERLAP;
        };
        zoom = Math.min(fetchedAt, NEAR_ME_MAX_ZOOM);
        while (zoom < NEAR_ME_MAX_ZOOM && crowded(zoom)) zoom += 0.5;
      } catch {
        zoom = NEAR_ME_ZOOM;
      }
    }
    mapRef.current?.flyTo(here, zoom);
  }, []);

  const requestLocation = location.request;
  const locate = async () => {
    const here = await requestLocation();
    if (here) await flyNearMe(here);
  };

  // Opening the map without a place to look at means "show me what is around me".
  const autoLocated = useRef(false);
  useEffect(() => {
    if (initial.preset || autoLocated.current) return;
    autoLocated.current = true;
    requestLocation().then((here: LatLng | null) => {
      if (here) void flyNearMe(here);
    });
  }, [initial.preset, requestLocation, flyNearMe]);

  // Desktop list: cards (photo and facts) load for the places in view, a page at a time, and stay cached.
  // "Show more" counts for the current view and filters only.
  const listKey = viewport
    ? `${viewport.center.lat},${viewport.center.lng},${viewport.zoom}|${shownCategories.join()}|${reviewed}|${savedOnly}|${openNow}|${workNow}`
    : '';
  const [listPage, setListPage] = useState({ key: listKey, size: LIST_PAGE });
  const listSize = listPage.key === listKey ? listPage.size : LIST_PAGE;
  const showMore = () => setListPage({ key: listKey, size: listSize + LIST_PAGE });
  const listIds = useMemo(() => (sidebar ? visible.slice(0, listSize).map((p) => p.id) : []), [sidebar, visible, listSize]);
  // Café covers depend on being signed in, so the cache belongs to one user.
  const cacheUser = user?.id ?? null;
  const [cardCache, setCardCache] = useState(() => ({
    user: cacheUser,
    cards: new Map<string, PlaceCard>() as ReadonlyMap<string, PlaceCard>,
    missing: new Set<string>() as ReadonlySet<string>,
  }));
  if (cardCache.user !== cacheUser) setCardCache({ user: cacheUser, cards: new Map(), missing: new Set() });
  const cards = cardCache.cards;
  useEffect(() => {
    if (!isSupabaseConfigured || cardCache.user !== cacheUser) return;
    const missing = listIds.filter((id) => !cardCache.cards.has(id) && !cardCache.missing.has(id));
    if (missing.length === 0) return;
    let active = true;
    const t = setTimeout(async () => {
      try {
        const loaded = await getPlaceCards(missing);
        if (!active) return;
        setCardCache((prev) => {
          if (prev.user !== cacheUser) return prev;
          const nextCards = new Map(prev.cards);
          for (const c of loaded) nextCards.set(c.id, c);
          // Places that are no longer published: no row, and no endless refetching.
          const nextMissing = new Set(prev.missing);
          for (const id of missing) if (!nextCards.has(id)) nextMissing.add(id);
          return { user: prev.user, cards: nextCards, missing: nextMissing };
        });
      } catch {
        // The map still works; the rows stay placeholders until the next move.
      }
    }, 200);
    return () => {
      active = false;
      clearTimeout(t);
    };
  }, [listIds, cardCache, cacheUser]);
  const openListPlace = (slug: string) => {
    if (viewport) rememberMapView({ ...viewport.center, zoom: viewport.zoom });
    router.push(placeHref(slug, FROM_MAP));
  };

  const status = !isSupabaseConfigured
    ? strings.common.backendNotConfigured
    : !zoomedIn
      ? !placesShown && retreatsShown
        ? strings.map.retreatsOverview(spots.length)
        : cities.loading
          ? strings.map.loading
          : clusters.length > 0
            ? strings.map.overview(clusterPlaces)
            : strings.map.zoomIn
      : loading && places.length === 0
        ? strings.map.loading
        : visible.length >= LIMIT
          ? strings.map.countCapped(LIMIT)
          : reviewed
            ? strings.map.countReviewed(visible.length)
            : strings.map.count(visible.length);
  const empty = zoomedIn && !loading && visible.length === 0;
  const emptyTitle = savedOnly ? strings.map.savedEmptyTitle : reviewed ? strings.map.reviewedEmptyTitle : strings.map.emptyTitle;
  const emptyBody = savedOnly ? strings.map.savedEmptyBody : reviewed ? strings.map.reviewedEmptyBody : strings.map.emptyBody;

  const search = (
    <GlobalSearch
      onSelectArea={openArea}
      onSelectCity={(c) => {
        setPickedArea(null);
        void openCity(c);
      }}
      onSelectPlace={(p) => {
        setPickedArea(null);
        openPlace(p);
      }}
    />
  );

  const areaPill = pickedArea ? (
    <View pointerEvents="box-none" style={styles.topRow}>
      <Glass variant="strong" style={styles.countryPill}>
        <Pressable accessibilityRole="link" onPress={() => router.push(searchAreaPath(pickedArea))} style={styles.countryLink}>
          <Icon name={pickedArea.kind === 'country' ? 'flag' : 'map'} size={14} color={colors.accent} />
          <Text variant="smallStrong" numberOfLines={1} style={styles.statusText}>
            {strings.country.countryLink(pickedArea.name)}
          </Text>
          <Icon name="chevron-right" size={14} color={colors.textMuted} />
        </Pressable>
        <IconButton icon="x" size={32} accessibilityLabel={strings.common.close} onPress={() => setPickedArea(null)} />
      </Glass>
    </View>
  ) : null;

  const nearMeButton = (
    <Button
      title={location.status === 'loading' ? strings.map.locating : strings.map.nearMe}
      icon="navigation"
      variant="secondary"
      size="sm"
      loading={location.status === 'loading'}
      onPress={() => void locate()}
    />
  );

  const legend =
    zoomedIn || isSupabaseConfigured ? (
      <View pointerEvents="box-none" style={styles.legend}>
        {MAP_KINDS.map((category) => (
          <LegendChip
            key={category}
            category={category}
            shown={!hidden.has(category)}
            picked={picked.has(category)}
            filtering={filtering}
            onPress={() => toggleCategory(category)}
          />
        ))}
        {/* The city bubbles only count places per category, so these filters wait for the places. */}
        {zoomedIn ? (
          <>
            {user && favoriteIds.size > 0 ? (
              <Chip label={strings.saved.filter} icon="bookmark" selected={savedOnly} onPress={() => toggleFilter(setSavedOnly, savedOnly)} />
            ) : null}
            <Chip label={strings.explore.reviewed} icon="star" selected={reviewed} onPress={() => toggleFilter(setReviewed, reviewed)} />
            <Chip label={strings.hours.filterOpenNow} icon="clock" selected={openNow} onPress={() => toggleFilter(setOpenNow, openNow)} />
            <Chip label={strings.hours.filterWorkNow} icon="monitor" selected={workNow} onPress={() => toggleFilter(setWorkNow, workNow)} />
          </>
        ) : null}
      </View>
    ) : null;

  const activeFilters = picked.size + (zoomedIn ? Number(reviewed) + Number(openNow) + Number(workNow) + Number(savedOnly) : 0);
  const filtersButton = legend ? (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ expanded: filtersOpen }}
      accessibilityLabel={filtersOpen ? strings.map.hideFilters : strings.map.showFilters(activeFilters)}
      onPress={() => {
        filtersTouched.current = true;
        setFiltersOpen((open) => !open);
      }}
      style={({ pressed }) => [
        styles.filtersButton,
        chipGlass,
        activeFilters > 0 && { borderColor: colors.accent },
        pressed && { backgroundColor: colors.surface },
      ]}
    >
      <Icon name="sliders" size={14} color={colors.text} />
      <Text variant="smallStrong">{strings.map.filters}</Text>
      {activeFilters > 0 ? (
        <View style={styles.filtersCount}>
          <Text variant="caption" style={styles.filtersCountText}>
            {activeFilters}
          </Text>
        </View>
      ) : null}
      <FoldChevron open={filtersOpen} />
    </Pressable>
  ) : null;

  const notices = (
    <>
      {zoomedIn && workNow ? <Notice tone="info" body={strings.hours.filterWorkNowHint} style={styles.notice} /> : null}
      {selected && SELECTED_HINTS[selected.category] ? (
        <Notice tone={selected.category === 'coliving' ? 'warning' : 'info'} body={SELECTED_HINTS[selected.category]!} style={styles.notice} />
      ) : null}
      {location.message ? <Notice tone="warning" body={location.message} style={styles.notice} /> : null}
      {error ? <Notice tone="danger" body={error} style={styles.notice} /> : null}
    </>
  );

  const suggestCard = (
    <Glass variant="strong" style={[styles.sheet, sidebar && styles.sidebarSuggest]}>
      <View style={styles.suggestText}>
        <Text variant="bodyStrong">{empty ? emptyTitle : strings.map.missingHere}</Text>
        <Text variant="small" tone="muted">
          {empty ? emptyBody : strings.suggestCta.searchMissBody}
        </Text>
      </View>
      <Button title={strings.map.addPlace} icon="plus" onPress={() => router.push(suggestRoute(suggestTarget))} />
    </Glass>
  );

  const placeSheet = selected ? (
    <Glass variant="strong" style={styles.sheet}>
      <Pressable
        onPress={() => openListPlace(selected.slug)}
        accessibilityRole="link"
        accessibilityLabel={selected.name}
        style={styles.placeRow}
      >
        <View style={styles.thumbWrap}>
          <View style={[styles.thumb, { backgroundColor: `${pinColor(selected.category, selectedForbidden)}18` }]}>
            {coverData ? (
              <>
                <Image source={{ uri: coverData.preview_url }} style={StyleSheet.absoluteFill} contentFit="cover" blurRadius={6} />
                {coverFull ? (
                  <Image source={{ uri: coverFull }} style={StyleSheet.absoluteFill} contentFit="cover" transition={200} recyclingKey={selected.id} />
                ) : null}
              </>
            ) : (
              <Icon name={categoryIcon(selected.category)} size={24} color={pinColor(selected.category, selectedForbidden)} />
            )}
          </View>
          <ScoreBadge score={selected.work_score} size="sm" style={styles.thumbScore} />
        </View>
        <View style={styles.placeText}>
          <Text variant="bodyStrong" numberOfLines={1}>
            {selected.name}
          </Text>
          <View style={styles.placeMeta}>
            <CategoryBadge category={selected.category} />
            <Text variant="caption" tone="muted" numberOfLines={1} style={styles.placeMetaText}>
              {[
                location.location ? formatDistance(distanceKm(location.location, selected)) : null,
                selectedNoWork
                  ? selectedNoWork.short
                  : selected.review_count > 0
                    ? strings.ranking.reviews(selected.review_count)
                    : strings.map.provisional,
              ]
                .filter(Boolean)
                .join(' · ')}
            </Text>
          </View>
          {selected.address ? (
            <Text variant="caption" tone="muted" numberOfLines={1}>
              {selected.address}
            </Text>
          ) : null}
          <HoursStatusLine
            hours={selected.hours}
            laptop={selected.laptop_hours}
            category={selected.category}
            timezone={selected.timezone}
            now={now}
            showWork={workNow || selected.laptop_hours !== null}
          />
          {reviewedByMe ? (
            <View style={styles.reviewedByMe}>
              <Icon name="check-circle" size={13} color={colors.success} />
              <Text variant="caption" numberOfLines={1} style={{ color: colors.success }}>
                {strings.map.reviewedByYou}
              </Text>
            </View>
          ) : null}
        </View>
        <Icon name="chevron-right" size={20} color={colors.textMuted} />
      </Pressable>
      <View style={styles.sheetActions}>
        <IconButton icon="x" accessibilityLabel={strings.common.close} onPress={() => setSelectedId(null)} size={32} />
        <SaveButton placeId={selected.id} placeName={selected.name} size={32} />
      </View>
      {selectedNoWork ? (
        <Notice tone={selectedNoWork.tone} title={selectedNoWork.title} body={selectedNoWork.body} style={styles.sheetNotice} />
      ) : selectedDormant ? (
        <Notice
          tone="info"
          title={strings.retreats.nothingSoonTitle}
          body={selectedRetreatSpot!.retreats.length > 0 ? strings.retreats.nothingSoonBody : strings.retreats.nothingPlannedBody}
          style={styles.sheetNotice}
        />
      ) : null}
    </Glass>
  ) : null;

  const retreatSheet = selectedSpot ? (
    <RetreatSheet
      spot={selectedSpot}
      today={today}
      onClose={() => setSelectedId(null)}
      onOpenPlace={selectedSpot.place ? () => openListPlace(selectedSpot.place!.slug) : undefined}
    />
  ) : null;

  // How much of the world the member has seen, always on the map. Visitors are invited to start their own.
  const seenPill = isSupabaseConfigured ? (
    <Pressable
      // Desktop: left, so it does not cover the map attribution in the bottom right corner.
      style={sidebar ? styles.seenLeft : undefined}
      onPress={() => router.push(user ? `/u/${user.id}?tab=world` : signUpHref('/'))}
      accessibilityRole="link"
      accessibilityLabel={seenPercent ? strings.scratch.seenOwn(seenPercent) : strings.scratch.startOwn}
    >
      <Glass variant="strong" style={styles.seen}>
        <Icon name="globe" size={14} color={colors.text} />
        <Text variant="smallStrong" numberOfLines={1}>
          {user ? strings.scratch.seenShort(seenPercent ?? '…') : strings.scratch.startOwn}
        </Text>
      </Glass>
    </Pressable>
  ) : null;

  const statusPill = (
    <Glass variant="strong" style={styles.status}>
      {loading ? <ActivityIndicator size="small" color={colors.accent} /> : <Icon name="map" size={14} color={colors.textMuted} />}
      <Text variant="smallStrong" numberOfLines={2} style={styles.statusText}>
        {status}
      </Text>
    </Glass>
  );

  const list = zoomedIn && isSupabaseConfigured ? (
    <View style={styles.list}>
      {listIds.map((id) => {
        const card = cards.get(id);
        if (card) {
          return <PlaceListRow key={id} place={card} selected={id === selectedId} onPress={() => openListPlace(card.slug)} />;
        }
        return cardCache.missing.has(id) ? null : <PlaceListRowSkeleton key={id} />;
      })}
      {visible.length > listSize ? (
        <Button
          title={strings.map.showMore}
          variant="secondary"
          size="sm"
          onPress={showMore}
          style={styles.showMore}
        />
      ) : null}
    </View>
  ) : null;

  return (
    <View style={styles.root}>
      <Head>
        <title>Cosurfing · The best places to work in every big city</title>
      </Head>
      <PlacesMap
        ref={mapRef}
        center={initial.center}
        zoom={initial.zoom}
        markers={allMarkers}
        clusters={clusters}
        selectedId={selectedId}
        onSelect={selectPin}
        onClusterPress={openCluster}
        userLocation={location.location}
        onMoveEnd={onMoveEnd}
        showControls={isDesktop}
        fog={fogPoints}
        style={sidebar ? { ...StyleSheet.absoluteFill, left: SIDEBAR_WIDTH } : StyleSheet.absoluteFill}
      />

      {sidebar ? (
        <View style={styles.sidebar}>
          <SiteHeaderSpacer />
          <View style={styles.sidebarSearch}>{search}</View>
          <ScrollView style={styles.sidebarScroll} contentContainerStyle={styles.sidebarContent} keyboardShouldPersistTaps="handled">
            {areaPill}
            {legend}
            {notices}
            <View style={styles.listHeader}>
              <View style={styles.listTitle}>
                {loading ? <ActivityIndicator size="small" color={colors.accent} /> : null}
                <Text variant="heading" numberOfLines={2} style={styles.statusText}>
                  {zoomedIn && !(loading && places.length === 0) && visible.length < LIMIT ? strings.map.inView(visible.length) : status}
                </Text>
              </View>
              {nearMeButton}
            </View>
            {list}
            {zoomedIn ? suggestCard : null}
          </ScrollView>
        </View>
      ) : (
        <View pointerEvents="box-none" style={styles.overlayTop}>
          <SiteHeaderSpacer />
          <View pointerEvents="box-none" style={styles.searchRow}>
            {search}
          </View>
          {areaPill}
          <View pointerEvents="box-none" style={styles.topRow}>
            {statusPill}
            {nearMeButton}
            {filtersButton}
          </View>
          {legend ? <Foldable open={filtersOpen}>{legend}</Foldable> : null}
          {notices}
        </View>
      )}

      <SiteHeader back={initial.preset} />

      <View
        pointerEvents="box-none"
        style={[styles.overlayBottom, sidebar && { left: SIDEBAR_WIDTH }, { paddingBottom: insets.bottom + spacing.lg }]}
      >
        {seenPill}
        {retreatSheet ?? placeSheet ?? (sidebar ? null : suggestCard)}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.bgMuted,
  },
  overlayTop: {
    position: 'absolute',
    // Above the bottom sheet, so the search results can drop over it.
    zIndex: 2,
    top: 0,
    left: 0,
    right: 0,
    paddingHorizontal: spacing.md,
    gap: spacing.sm,
    alignItems: 'center',
  },
  searchRow: {
    width: '100%',
    maxWidth: 720,
    // Above the status row and filters below it, so the results cover them.
    zIndex: 10,
  },
  topRow: {
    width: '100%',
    maxWidth: 720,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  status: {
    flexShrink: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: 36,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radius.pill,
  },
  statusText: {
    flexShrink: 1,
  },
  countryPill: {
    flexShrink: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    minHeight: 36,
    paddingLeft: spacing.md,
    paddingRight: spacing.xs,
    borderRadius: radius.pill,
  },
  countryLink: {
    flexShrink: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.xs,
  },
  notice: {
    width: '100%',
    maxWidth: 720,
  },
  legend: {
    width: '100%',
    maxWidth: 720,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  foldable: {
    width: '100%',
    maxWidth: 720,
    overflow: 'hidden',
  },
  filtersButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 36,
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  filtersCount: {
    minWidth: 18,
    height: 18,
    paddingHorizontal: 5,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accent,
  },
  filtersCountText: {
    color: colors.onAccent,
    fontWeight: '700',
  },
  legendChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 36,
    paddingLeft: 5,
    paddingRight: spacing.sm + 4,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  legendDot: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  legendLabelOff: {
    textDecorationLine: 'line-through',
  },
  overlayBottom: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: spacing.md,
    alignItems: 'center',
    gap: spacing.sm,
  },
  seenLeft: {
    alignSelf: 'flex-start',
  },
  seen: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    minHeight: 32,
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
  },
  sheet: {
    width: '100%',
    maxWidth: 560,
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: radius.lg,
  },
  placeRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minWidth: 0,
  },
  thumbWrap: {
    paddingRight: 6,
    paddingBottom: 6,
  },
  thumb: {
    width: 72,
    height: 72,
    borderRadius: radius.md,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  thumbScore: {
    position: 'absolute',
    right: 0,
    bottom: 0,
  },
  placeText: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  reviewedByMe: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  placeMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  placeMetaText: {
    flexShrink: 1,
  },
  sheetActions: {
    alignSelf: 'flex-start',
    gap: spacing.xs,
  },
  sidebar: {
    position: 'absolute',
    top: 0,
    left: 0,
    bottom: 0,
    width: SIDEBAR_WIDTH,
    zIndex: 2,
    backgroundColor: colors.bg,
    borderRightWidth: 1,
    borderRightColor: colors.border,
  },
  sidebarSearch: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.xs,
    paddingBottom: spacing.sm,
    // Above the list, so the search results cover it.
    zIndex: 10,
  },
  sidebarScroll: {
    flex: 1,
  },
  sidebarContent: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.xs,
    paddingBottom: spacing.xl,
    gap: spacing.md,
  },
  listHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    paddingTop: spacing.sm,
  },
  listTitle: {
    flexShrink: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  list: {
    marginHorizontal: -spacing.sm,
  },
  showMore: {
    alignSelf: 'center',
    marginTop: spacing.sm,
  },
  sidebarSuggest: {
    maxWidth: undefined,
  },
  sheetNotice: {
    width: '100%',
  },
  suggestText: {
    flex: 1,
    minWidth: 200,
    gap: 2,
  },
});
