import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { Icon, Input, Text } from '@/components/ui';
import { useDebounced } from '@/hooks/useDebounced';
import { searchOrganizers, searchPlaces } from '@/lib/queries';
import { strings } from '@/lib/strings';
import { colors, radius, spacing } from '@/lib/theme';
import type { PlaceSearchResult, TripOrganizer, TripPlace } from '@/lib/types';

export const MAX_TRIP_LINKS = 10;

type Result = { kind: 'place'; place: PlaceSearchResult } | { kind: 'organizer'; organizer: TripOrganizer };

/** Places in the trip's city come first, so "Tursi" lists the colivings there before others. */
function rankPlaces(places: PlaceSearchResult[], city: string | null): PlaceSearchResult[] {
  if (!city) return places;
  const c = city.toLowerCase();
  return [...places].sort((a, b) => Number(b.city_name.toLowerCase() === c) - Number(a.city_name.toLowerCase() === c));
}

function LinkChip({ icon, label, onRemove, disabled }: { icon: 'map-pin' | 'users'; label: string; onRemove: () => void; disabled?: boolean }) {
  return (
    <View style={styles.chip}>
      <Icon name={icon} size={14} color={colors.textMuted} />
      <Text variant="smallStrong" numberOfLines={1} style={styles.chipLabel}>
        {label}
      </Text>
      <Pressable
        onPress={onRemove}
        disabled={disabled}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel={strings.editProfile.removeTripLink(label)}
      >
        <Icon name="x" size={14} color={colors.textMuted} />
      </Pressable>
    </View>
  );
}

/** Optional places (where you stay or work) and organizers (who runs it) for a trip. */
export function TripLinksPicker({
  places,
  organizers,
  city,
  onChange,
  disabled,
}: {
  places: TripPlace[];
  organizers: TripOrganizer[];
  /** The trip's destination, to rank places there first. */
  city: string | null;
  onChange: (next: { places: TripPlace[]; organizers: TripOrganizer[] }) => void;
  disabled?: boolean;
}) {
  const e = strings.editProfile;
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Result[] | null>(null);
  const [loading, setLoading] = useState(false);
  const debounced = useDebounced(query.trim(), 300);

  useEffect(() => {
    if (debounced.length < 2) return;
    let cancelled = false;
    void (async () => {
      setLoading(true);
      const [foundPlaces, foundOrganizers] = await Promise.all([
        searchPlaces(debounced, 8).catch(() => [] as PlaceSearchResult[]),
        searchOrganizers(debounced, 5).catch(() => [] as TripOrganizer[]),
      ]);
      if (cancelled) return;
      setResults([
        ...foundOrganizers.map((o): Result => ({ kind: 'organizer', organizer: o })),
        ...rankPlaces(foundPlaces, city).map((p): Result => ({ kind: 'place', place: p })),
      ]);
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [debounced, city]);

  const placeIds = new Set(places.map((p) => p.id));
  const organizerIds = new Set(organizers.map((o) => o.id));
  const shown =
    query.trim().length >= 2 && results
      ? results.filter((r) => (r.kind === 'place' ? !placeIds.has(r.place.id) : !organizerIds.has(r.organizer.id)))
      : [];
  const placesFull = places.length >= MAX_TRIP_LINKS;
  const organizersFull = organizers.length >= MAX_TRIP_LINKS;

  const pick = (r: Result) => {
    if (r.kind === 'place') {
      if (placesFull) return;
      const { id, slug, name, category } = r.place;
      onChange({ places: [...places, { id, slug, name, category }], organizers });
    } else {
      if (organizersFull) return;
      onChange({ places, organizers: [...organizers, r.organizer] });
    }
    setQuery('');
    setResults(null);
  };

  return (
    <View style={styles.wrap}>
      <Text variant="smallStrong">{e.tripLinks}</Text>
      <Text variant="small" tone="muted">
        {e.tripLinksHint}
      </Text>
      {places.length + organizers.length > 0 ? (
        <View style={styles.chips}>
          {organizers.map((o) => (
            <LinkChip
              key={o.id}
              icon="users"
              label={o.name}
              disabled={disabled}
              onRemove={() => onChange({ places, organizers: organizers.filter((x) => x.id !== o.id) })}
            />
          ))}
          {places.map((p) => (
            <LinkChip
              key={p.id}
              icon="map-pin"
              label={p.name}
              disabled={disabled}
              onRemove={() => onChange({ places: places.filter((x) => x.id !== p.id), organizers })}
            />
          ))}
        </View>
      ) : null}
      {placesFull && organizersFull ? (
        <Text variant="small" tone="muted">
          {e.tripLinksLimit(MAX_TRIP_LINKS)}
        </Text>
      ) : (
        <Input
          value={query}
          onChangeText={(t) => {
            setQuery(t);
            if (t.trim().length < 2) setResults(null);
          }}
          placeholder={e.tripLinksPlaceholder}
          autoCapitalize="words"
          autoCorrect={false}
          editable={!disabled}
        />
      )}
      {loading && query.trim().length >= 2 ? <ActivityIndicator size="small" color={colors.textMuted} style={styles.spinner} /> : null}
      {shown.length > 0 ? (
        <View style={styles.results}>
          {shown.map((r) => {
            const full = r.kind === 'place' ? placesFull : organizersFull;
            const title = r.kind === 'place' ? r.place.name : r.organizer.name;
            const sub =
              r.kind === 'place'
                ? [e.tripLinkPlace, strings.explore[r.place.category], [r.place.city_name, r.place.country_name].filter(Boolean).join(', ')]
                    .filter(Boolean)
                    .join(' · ')
                : e.tripLinkOrganizer;
            return (
              <Pressable
                key={`${r.kind}-${r.kind === 'place' ? r.place.id : r.organizer.id}`}
                onPress={() => pick(r)}
                disabled={full || disabled}
                style={({ pressed }) => [styles.result, pressed && styles.pressed, full && styles.disabled]}
                accessibilityRole="button"
              >
                <Icon name={r.kind === 'place' ? 'map-pin' : 'users'} size={18} color={colors.textMuted} />
                <View style={styles.flex}>
                  <Text variant="bodyStrong" numberOfLines={1}>
                    {title}
                  </Text>
                  <Text variant="small" tone="muted" numberOfLines={1}>
                    {sub}
                  </Text>
                </View>
              </Pressable>
            );
          })}
        </View>
      ) : query.trim().length >= 2 && debounced === query.trim() && results && !loading ? (
        <Text variant="small" tone="muted">
          {e.tripLinksNone}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: spacing.sm,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    maxWidth: '100%',
    height: 34,
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  chipLabel: {
    flexShrink: 1,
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
  disabled: {
    opacity: 0.5,
  },
  flex: {
    flex: 1,
    minWidth: 0,
  },
});
