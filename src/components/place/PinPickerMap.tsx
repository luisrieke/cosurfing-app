import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { PlacesMap, type MapHandle } from '@/components/map';
import { Pin } from '@/components/map/Pin';
import type { MapBounds, MapMarker, MapViewport } from '@/components/map/types';
import { Button, Text } from '@/components/ui';
import { useUserLocation } from '@/hooks/useUserLocation';
import { PLACE_CATEGORIES } from '@/lib/categories';
import { isSupabaseConfigured } from '@/lib/env';
import { workForbidden } from '@/lib/hours';
import { getPlacesInBounds } from '@/lib/queries';
import { strings } from '@/lib/strings';
import { colors, radius, spacing } from '@/lib/theme';
import type { LatLng, PlaceCategory } from '@/lib/types';

const PICKER_ZOOM = 17;
/** Below this zoom the view spans too much of a city for neighbour pins to help. */
const NEARBY_MIN_ZOOM = 13;
const NEARBY_LIMIT = 150;

interface PinPickerMapProps {
  position: LatLng;
  category: PlaceCategory;
  /** The pin was placed by hand instead of by GPS. */
  moved: boolean;
  onChange: (next: LatLng) => void;
  /** Puts the pin back where it started; hidden when not given. */
  onReset?: () => void;
  resetLabel?: string;
  /** Texts under the map while it is locked: before and after the pin was moved. */
  idleHint?: string;
  movedHint?: string;
  height?: number;
  /** Taller map while moving the pin, so it can be placed precisely on a phone. */
  editHeight?: number;
  /** The place being moved: left out of the neighbour pins so its old spot does not compete with the pin. */
  excludeId?: string;
}

/**
 * Shows where a place will be pinned. The map stays locked while the page scrolls; "Move pin"
 * unlocks it and the visitor drags the map under a pin fixed in the centre, then confirms.
 * "Near me" jumps the map to the visitor's own position, for when they stand at the entrance.
 * Places already on the map around the pin are drawn too, so the pin can be set next to them correctly.
 */
export function PinPickerMap({
  position,
  category,
  moved,
  onChange,
  onReset,
  resetLabel = strings.suggest.backToGps,
  idleHint = strings.suggest.checkPin,
  movedHint = strings.suggest.pinMoved,
  height = 200,
  editHeight = height,
  excludeId,
}: PinPickerMapProps) {
  const [editing, setEditing] = useState(false);
  const draft = useRef<LatLng>(position);
  const mapRef = useRef<MapHandle | null>(null);
  const location = useUserLocation();
  const [bounds, setBounds] = useState<MapBounds | null>(null);
  const [nearby, setNearby] = useState<MapMarker[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  useEffect(() => {
    if (!bounds || !isSupabaseConfigured) return;
    let active = true;
    const t = setTimeout(async () => {
      try {
        const places = await getPlacesInBounds(bounds, PLACE_CATEGORIES, NEARBY_LIMIT);
        if (!active) return;
        setNearby(
          places
            .filter((p) => p.id !== excludeId)
            .map((p) => ({
              id: p.id,
              lat: p.lat,
              lng: p.lng,
              category: p.category,
              name: p.name,
              forbidden: workForbidden(p.laptop_hours, p.laptop_source),
            })),
        );
      } catch {
        // Neighbour pins are a help, not required: the picker works without them.
      }
    }, 250);
    return () => {
      active = false;
      clearTimeout(t);
    };
  }, [bounds, excludeId]);

  const onMoveEnd = useCallback(
    (v: MapViewport) => {
      if (editing) draft.current = v.center;
      if (v.zoom >= NEARBY_MIN_ZOOM) setBounds(v.bounds);
    },
    [editing],
  );
  const selected = useMemo(() => nearby.find((m) => m.id === selectedId) ?? null, [nearby, selectedId]);

  const startEditing = () => {
    draft.current = position;
    location.clearMessage();
    setSelectedId(null);
    setEditing(true);
  };
  const confirm = () => {
    setEditing(false);
    setSelectedId(null);
    onChange(draft.current);
  };
  const nearMe = async () => {
    const here = await location.request();
    if (here) mapRef.current?.flyTo(here, PICKER_ZOOM);
  };

  return (
    <View style={[styles.card, editing && styles.cardEditing]}>
      <View style={[styles.mapWrap, { height: editing ? editHeight : height }]}>
        {/* The map reads its center and interactivity on mount, so each mode and pin gets a fresh map. */}
        <PlacesMap
          ref={mapRef}
          key={`${editing ? 'edit' : 'view'}:${position.lat},${position.lng}`}
          center={position}
          zoom={PICKER_ZOOM}
          markers={nearby}
          selectedId={selectedId}
          onSelect={editing ? setSelectedId : () => {}}
          userLocation={editing ? location.location : null}
          interactive={editing}
          showControls={editing}
          onMoveEnd={onMoveEnd}
          style={StyleSheet.absoluteFill}
        />
        <View pointerEvents="none" style={styles.pin}>
          <Pin category={category} selected />
        </View>
        {editing ? (
          <View style={styles.nearMe}>
            <Button
              title={location.status === 'loading' ? strings.map.locating : strings.map.nearMe}
              icon="navigation"
              variant="secondary"
              size="sm"
              loading={location.status === 'loading'}
              onPress={nearMe}
            />
          </View>
        ) : (
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={startEditing}
            accessibilityRole="button"
            accessibilityLabel={strings.suggest.movePin}
          />
        )}
      </View>
      <View style={styles.body}>
        <Text variant="small" tone="muted">
          {editing ? strings.suggest.movePinHint : moved ? movedHint : idleHint}
        </Text>
        {editing && selected ? <Text variant="smallStrong">{strings.suggest.nearbyPlace(selected.name)}</Text> : null}
        {editing && location.message ? (
          <Text variant="small" tone="danger">
            {location.message}
          </Text>
        ) : null}
        <View style={styles.actions}>
          {editing ? (
            <>
              <Button title={strings.suggest.confirmPin} icon="check" size="sm" onPress={confirm} />
              <Button title={strings.common.cancel} variant="ghost" size="sm" onPress={() => setEditing(false)} />
            </>
          ) : (
            <>
              <Button title={strings.suggest.movePin} icon="move" variant="secondary" size="sm" onPress={startEditing} />
              {moved && onReset ? <Button title={resetLabel} icon="crosshair" variant="ghost" size="sm" onPress={onReset} /> : null}
            </>
          )}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    overflow: 'hidden',
  },
  cardEditing: {
    borderColor: colors.accent,
    borderWidth: 2,
  },
  mapWrap: {
    position: 'relative',
    backgroundColor: colors.bgMuted,
  },
  // The pin's tip sits 2 px above the bottom of its 36×44 box; that tip marks the map centre.
  pin: {
    position: 'absolute',
    left: '50%',
    top: '50%',
    marginLeft: -18,
    marginTop: -42,
  },
  nearMe: {
    position: 'absolute',
    left: spacing.sm,
    top: spacing.sm,
  },
  body: {
    gap: spacing.sm,
    padding: spacing.md,
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing.sm,
  },
});
