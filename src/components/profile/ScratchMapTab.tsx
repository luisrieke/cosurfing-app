import { useEffect, useRef } from 'react';
import { StyleSheet, View } from 'react-native';

import { type MapHandle, PlacesMap } from '@/components/map';
import { Icon, Skeleton, Text } from '@/components/ui';
import { cellsBounds, cellsOfPoints, formatPercent, type ScratchPoint, scratchStats } from '@/lib/scratchMap';
import { strings } from '@/lib/strings';
import { colors, radius, spacing } from '@/lib/theme';

const WORLD = { lat: 25, lng: 10 };
const PADDING = { top: 32, right: 32, bottom: 32, left: 32 };

/** A member's scratch map: grey blind spots, clear where they were active, and how much of the Earth they have seen. */
export function ScratchMapTab({ points, loading, own, name }: { points: ScratchPoint[] | null; loading: boolean; own: boolean; name: string }) {
  const mapRef = useRef<MapHandle>(null);
  const cells = points ? cellsOfPoints(points) : null;
  const bounds = cells ? cellsBounds(cells) : null;
  const boundsKey = bounds ? `${bounds.north},${bounds.south},${bounds.east},${bounds.west}` : '';

  // Clearings are a few km wide, too small to see on a world map: frame the discovered areas.
  useEffect(() => {
    if (!bounds) return;
    const timer = setTimeout(() => mapRef.current?.fitBounds(bounds, PADDING, 9), 400);
    return () => clearTimeout(timer);
    // boundsKey stands for bounds, which is a new object on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [boundsKey]);

  if (loading && !points) return <Skeleton height={320} />;
  const stats = scratchStats(cells ?? []);
  const percent = formatPercent(stats.percent);
  return (
    <View style={styles.wrap}>
      <View style={styles.summary}>
        <View style={styles.globe}>
          <Icon name="globe" size={22} color={colors.text} />
        </View>
        <View style={styles.summaryText}>
          <Text variant="title">{percent}</Text>
          <Text variant="small" tone="muted">
            {own ? strings.scratch.seenOwn(percent) : strings.scratch.seenOther(name, percent)}
          </Text>
          {stats.cells > 0 ? (
            <Text variant="caption" tone="faint">
              {strings.scratch.areas(stats.cells, stats.km2)}
            </Text>
          ) : null}
        </View>
      </View>
      <PlacesMap
        ref={mapRef}
        center={WORLD}
        zoom={0.6}
        markers={[]}
        selectedId={null}
        onSelect={() => {}}
        userLocation={null}
        showControls
        fog={points ?? []}
        style={styles.map}
      />
      {stats.cells === 0 ? <Text tone="muted">{own ? strings.scratch.emptyOwn : strings.scratch.emptyOther}</Text> : null}
      <Text variant="small" tone="muted">
        {strings.scratch.explain}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: spacing.md,
  },
  summary: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  globe: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.sunny,
  },
  summaryText: {
    flex: 1,
    gap: 2,
    minWidth: 0,
  },
  map: {
    height: 320,
    borderRadius: radius.lg,
  },
});
