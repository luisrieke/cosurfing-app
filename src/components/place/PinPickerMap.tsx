import { useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { PlacesMap, type MapHandle } from '@/components/map';
import { Pin } from '@/components/map/Pin';
import { Button, Text } from '@/components/ui';
import { useUserLocation } from '@/hooks/useUserLocation';
import { strings } from '@/lib/strings';
import { colors, radius, spacing } from '@/lib/theme';
import type { LatLng, PlaceCategory } from '@/lib/types';

const PICKER_ZOOM = 17;
const NO_MARKERS: never[] = [];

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
}

/**
 * Shows where a place will be pinned. The map stays locked while the page scrolls; "Move pin"
 * unlocks it and the visitor drags the map under a pin fixed in the centre, then confirms.
 * "Near me" jumps the map to the visitor's own position, for when they stand at the entrance.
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
}: PinPickerMapProps) {
  const [editing, setEditing] = useState(false);
  const draft = useRef<LatLng>(position);
  const mapRef = useRef<MapHandle | null>(null);
  const location = useUserLocation();

  const startEditing = () => {
    draft.current = position;
    location.clearMessage();
    setEditing(true);
  };
  const confirm = () => {
    setEditing(false);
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
          markers={NO_MARKERS}
          selectedId={null}
          onSelect={() => {}}
          userLocation={editing ? location.location : null}
          interactive={editing}
          showControls={editing}
          onMoveEnd={editing ? (v) => (draft.current = v.center) : undefined}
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
