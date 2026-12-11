import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button, Input, Text } from '@/components/ui';
import { adminGetSuggestionCityText, adminSearchCities, adminSetSuggestionCity } from '@/lib/queries';
import { strings } from '@/lib/strings';
import { spacing } from '@/lib/theme';
import type { City } from '@/lib/types';

/**
 * Lets an admin link a suggestion that was entered with a free-text city to an existing city,
 * so it can be approved. The first word of the typed city is used as the starting search.
 */
export function SuggestionCityPicker({
  suggestionId,
  cityText,
  onAssigned,
}: {
  suggestionId: string;
  cityText?: string | null;
  onAssigned: () => void | Promise<void>;
}) {
  const [typed, setTyped] = useState<string | null>(cityText ?? null);
  const [query, setQuery] = useState(() => firstPart(cityText));
  const [results, setResults] = useState<City[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (cityText !== undefined) return;
    let live = true;
    adminGetSuggestionCityText(suggestionId)
      .then((t) => {
        if (!live) return;
        setTyped(t);
        setQuery((q) => q || firstPart(t));
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [suggestionId, cityText]);

  useEffect(() => {
    let live = true;
    const t = setTimeout(() => {
      if (query.trim().length < 2) {
        if (live) setResults([]);
        return;
      }
      adminSearchCities(query, 8)
        .then((rows) => live && setResults(rows))
        .catch((e) => live && setError(e instanceof Error ? e.message : String(e)));
    }, 250);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [query]);

  const pick = async (city: City) => {
    setBusy(city.id);
    setError(null);
    try {
      await adminSetSuggestionCity(suggestionId, city.id);
      await onAssigned();
    } catch (e) {
      setError(e instanceof Error ? e.message : strings.common.somethingWentWrong);
    } finally {
      setBusy(null);
    }
  };

  return (
    <View style={styles.wrap}>
      <Text variant="caption" tone="danger">
        No city linked{typed ? ` (suggester typed “${typed}”)` : ''}. Pick the city it belongs to, then approve. If the city is not listed,
        add it under Cities first.
      </Text>
      <Input value={query} onChangeText={setQuery} placeholder="Search cities" autoCapitalize="none" />
      {results.length > 0 ? (
        <View style={styles.results}>
          {results.map((c) => (
            <Button
              key={c.id}
              title={`${c.name}, ${c.country_code}${c.region ? ` · ${c.region}` : ''}${c.status !== 'active' ? ` · ${c.status}` : ''}`}
              size="sm"
              variant="secondary"
              loading={busy === c.id}
              disabled={busy !== null}
              onPress={() => void pick(c)}
            />
          ))}
        </View>
      ) : query.trim().length >= 2 ? (
        <Text variant="caption" tone="muted">
          No matching city.
        </Text>
      ) : null}
      {error ? (
        <Text variant="caption" tone="danger">
          {error}
        </Text>
      ) : null}
    </View>
  );
}

function firstPart(text: string | null | undefined): string {
  return (text ?? '')
    .split(',')[0]!
    .replace(/\(.*\)/, '')
    .trim();
}

const styles = StyleSheet.create({
  wrap: {
    gap: spacing.sm,
  },
  results: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
});
