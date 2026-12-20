import { StyleSheet, View } from 'react-native';

import { PlacesMap } from '@/components/map';
import { Button, Icon, Skeleton, Text } from '@/components/ui';
import { formatPercent, scratchStats } from '@/lib/scratchMap';
import { strings } from '@/lib/strings';
import { colors, radius, spacing } from '@/lib/theme';

const WORLD = { lat: 25, lng: 10 };

/** A member's scratch map: the world in dark grey fog, cleared where they were active, and how much they have seen. */
export function ScratchMapTab({
  cells,
  loading,
  own,
  name,
  onExplore,
}: {
  cells: number[] | null;
  loading: boolean;
  own: boolean;
  name: string;
  /** Opens the home map with the member's own fog (own profile only). */
  onExplore?: () => void;
}) {
  if (loading && !cells) return <Skeleton height={320} />;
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
        center={WORLD}
        zoom={0.6}
        markers={[]}
        selectedId={null}
        onSelect={() => {}}
        userLocation={null}
        showControls
        fog={cells ?? []}
        style={styles.map}
      />
      {stats.cells === 0 ? (
        <Text tone="muted">{own ? strings.scratch.emptyOwn : strings.scratch.emptyOther}</Text>
      ) : null}
      <Text variant="small" tone="muted">
        {strings.scratch.explain}
      </Text>
      {own && onExplore ? (
        <Button title={strings.scratch.blindSpots} icon="compass" variant="secondary" size="sm" onPress={onExplore} style={styles.selfStart} />
      ) : null}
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
  selfStart: {
    alignSelf: 'flex-start',
  },
});
