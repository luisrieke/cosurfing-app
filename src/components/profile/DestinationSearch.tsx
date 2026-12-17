import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { Icon, Input, Text } from '@/components/ui';
import { useDebounced } from '@/hooks/useDebounced';
import { searchCities } from '@/lib/citySearch';
import { flagEmoji } from '@/lib/social';
import { strings } from '@/lib/strings';
import { colors, radius, spacing } from '@/lib/theme';
import type { CitySearchResult } from '@/lib/types';

/** City search for a trip destination; shows its results inline under the field. */
export function DestinationSearch({
  value,
  onPick,
  error,
}: {
  value: CitySearchResult | null;
  onPick: (result: CitySearchResult | null) => void;
  error?: string | null;
}) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<CitySearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const debounced = useDebounced(query.trim(), 300);

  useEffect(() => {
    if (debounced.length < 2) return;
    const controller = new AbortController();
    void (async () => {
      setLoading(true);
      try {
        const res = await searchCities(debounced, controller.signal);
        if (!controller.signal.aborted) setResults(res);
      } catch {
        if (!controller.signal.aborted) setResults([]);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();
    return () => controller.abort();
  }, [debounced]);

  if (value) {
    return (
      <View style={styles.picked}>
        <Text style={styles.flag}>{flagEmoji(value.countryCode) || '📍'}</Text>
        <View style={styles.flex}>
          <Text variant="bodyStrong">{value.name}</Text>
          <Text variant="small" tone="muted">
            {[value.region, value.countryName].filter(Boolean).join(', ')}
          </Text>
        </View>
        <Pressable onPress={() => onPick(null)} hitSlop={8} accessibilityRole="button" accessibilityLabel={strings.editProfile.cancel}>
          <Icon name="x" size={18} color={colors.textMuted} />
        </Pressable>
      </View>
    );
  }

  const shown = query.trim().length >= 2 ? results : [];
  return (
    <View style={styles.wrap}>
      <Input
        label={strings.editProfile.destination}
        value={query}
        onChangeText={(t) => {
          setQuery(t);
          if (t.trim().length < 2) setResults([]);
        }}
        placeholder={strings.editProfile.destinationPlaceholder}
        autoCapitalize="words"
        autoCorrect={false}
        error={error}
      />
      {loading ? <ActivityIndicator size="small" color={colors.textMuted} style={styles.spinner} /> : null}
      {shown.length > 0 ? (
        <View style={styles.results}>
          {shown.map((r) => (
            <Pressable
              key={`${r.name}-${r.countryCode}-${r.region ?? ''}-${r.lat}`}
              onPress={() => {
                onPick(r);
                setQuery('');
                setResults([]);
              }}
              style={({ pressed }) => [styles.result, pressed && styles.pressed]}
              accessibilityRole="button"
            >
              <Text style={styles.flag}>{flagEmoji(r.countryCode) || '📍'}</Text>
              <View style={styles.flex}>
                <Text variant="bodyStrong">{r.name}</Text>
                <Text variant="small" tone="muted">
                  {[r.region, r.countryName].filter(Boolean).join(', ')}
                </Text>
              </View>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: spacing.xs,
  },
  spinner: {
    alignSelf: 'flex-start',
  },
  results: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    overflow: 'hidden',
  },
  result: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  pressed: {
    backgroundColor: colors.bgMuted,
  },
  picked: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.bgMuted,
  },
  flag: {
    fontSize: 22,
    lineHeight: 28,
  },
  flex: {
    flex: 1,
    minWidth: 0,
  },
});
