import Head from 'expo-router/head';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useRef } from 'react';
import { Linking, Pressable, StyleSheet, View } from 'react-native';

import { type MapHandle, PlacesMap } from '@/components/map';
import { retreatPhaseLabel } from '@/components/map/RetreatSheet';
import { Badge, Button, Card, CategoryBadge, EmptyState, Icon, Notice, Screen, Section, Skeleton, Text, TopBar } from '@/components/ui';
import { useQuery } from '@/hooks/useQuery';
import { getOrganizerPlaces, getOrganizerRetreats, getRetreatOrganizer } from '@/lib/queries';
import { currentRetreats, formatRetreatDates, localIsoDate, spreadRetreatPins, type Retreat } from '@/lib/retreats';
import { strings } from '@/lib/strings';
import { colors, radius, spacing } from '@/lib/theme';

const RETREAT_PREFIX = 'retreat:';

export default function OrganizerRoute() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  return <OrganizerScreen slug={typeof slug === 'string' ? slug : ''} />;
}

function OrganizerScreen({ slug }: { slug: string }) {
  const router = useRouter();
  const s = strings.retreats.organizer;
  const back = () => (router.canGoBack() ? router.back() : router.replace('/'));
  const today = localIsoDate(new Date());
  const organizer = useQuery(`retreat-organizer:${slug}`, () => getRetreatOrganizer(slug), Boolean(slug));
  const organizerId = organizer.data?.id ?? null;
  const retreatsQuery = useQuery(
    `organizer-retreats:${organizerId}:${today}`,
    () => getOrganizerRetreats(organizerId!, today),
    Boolean(organizerId),
  );
  const placesQuery = useQuery(`organizer-places:${organizerId}`, () => getOrganizerPlaces(organizerId!), Boolean(organizerId));
  const retreats = useMemo(() => currentRetreats(retreatsQuery.data ?? [], today), [retreatsQuery.data, today]);
  const mapRef = useRef<MapHandle>(null);

  const markers = useMemo(() => {
    const spots = spreadRetreatPins(retreats, [], 6);
    return retreats.map((r) => ({
      id: `${RETREAT_PREFIX}${r.id}`,
      ...(spots.get(r.id) ?? { lat: r.lat, lng: r.lng }),
      category: 'retreat' as const,
      name: r.name,
    }));
  }, [retreats]);

  useEffect(() => {
    if (markers.length < 2) return;
    const timer = setTimeout(() => mapRef.current?.fitMarkers({ top: 40, right: 40, bottom: 40, left: 40 }), 400);
    return () => clearTimeout(timer);
  }, [markers]);

  const showOnMap = (r: Retreat) => router.push(`/?lat=${r.lat}&lng=${r.lng}&zoom=12&retreat=${r.id}`);

  if (organizer.loading && !organizer.data) {
    return (
      <Screen>
        <TopBar title={s.title} onBack={back} />
        <Skeleton height={140} />
      </Screen>
    );
  }
  if (organizer.error) {
    return (
      <Screen>
        <TopBar title={s.title} onBack={back} />
        <Notice tone="danger" body={organizer.error.message} />
      </Screen>
    );
  }
  if (!organizer.data) {
    return (
      <Screen>
        <TopBar title={s.title} onBack={back} />
        <EmptyState icon="users" title={s.notFound} actionLabel={strings.notFound.home} onAction={() => router.replace('/')} />
      </Screen>
    );
  }

  const org = organizer.data;
  const first = retreats[0];
  const center = first ? { lat: first.lat, lng: first.lng } : { lat: 48.5, lng: 10 };
  const places = placesQuery.data ?? [];
  const website = org.website;

  return (
    <Screen>
      <Head>
        <title>{`${org.name} · Retreats · Cosurfing`}</title>
        {org.description ? <meta name="description" content={org.description} /> : null}
      </Head>
      <TopBar title={org.name} onBack={back} />

      <Card style={styles.header}>
        <View style={styles.identity}>
          <View style={styles.avatar}>
            <Icon name="users" size={26} color={colors.retreat} />
          </View>
          <View style={styles.flex}>
            <Text variant="title">{org.name}</Text>
            {retreatsQuery.data ? (
              <Text variant="caption" tone="muted">
                {s.upcomingCount(retreats.length)}
              </Text>
            ) : null}
          </View>
        </View>
        {org.description ? <Text>{org.description}</Text> : null}
        {website ? (
          <Button
            title={s.website}
            icon="external-link"
            size="sm"
            variant="secondary"
            onPress={() => void Linking.openURL(website)}
            style={styles.selfStart}
          />
        ) : null}
      </Card>

      <Section title={s.upcoming}>
        {retreatsQuery.loading && !retreatsQuery.data ? (
          <Skeleton height={200} />
        ) : retreatsQuery.error ? (
          <Notice tone="danger" body={retreatsQuery.error.message} />
        ) : retreats.length === 0 ? (
          <Text tone="muted">{s.noUpcoming}</Text>
        ) : (
          <>
            <PlacesMap
              ref={mapRef}
              center={center}
              zoom={markers.length === 1 ? 9 : 4}
              markers={markers}
              selectedId={null}
              onSelect={(id) => {
                const r = retreats.find((x) => `${RETREAT_PREFIX}${x.id}` === id);
                if (r) showOnMap(r);
              }}
              userLocation={null}
              showControls
              style={styles.map}
            />
            <View style={styles.list}>
              {retreats.map((r) => {
                const phase = retreatPhaseLabel(r, today);
                const link = r.url ?? r.source_url;
                return (
                  <View key={r.id} style={styles.row}>
                    <Pressable
                      onPress={() => showOnMap(r)}
                      accessibilityRole="link"
                      accessibilityLabel={`${r.name}, ${s.showOnMap}`}
                      style={({ pressed }) => [styles.rowMain, pressed && styles.pressed]}
                    >
                      <View style={styles.dateBox}>
                        <Icon name="calendar" size={18} color={colors.retreat} />
                      </View>
                      <View style={styles.flex}>
                        <Text variant="bodyStrong" numberOfLines={2}>
                          {r.name}
                        </Text>
                        <Text variant="caption" style={{ color: colors.retreat }}>
                          {formatRetreatDates(r.starts_on, r.ends_on)}
                        </Text>
                        <Text variant="caption" tone="muted" numberOfLines={1}>
                          {[r.location_name, r.price_note].filter(Boolean).join(' · ')}
                        </Text>
                        {phase ? (
                          <View style={styles.inline}>
                            <Badge label={phase} tone="retreat" />
                          </View>
                        ) : null}
                      </View>
                      <Icon name="map-pin" size={16} color={colors.textMuted} />
                    </Pressable>
                    {link ? (
                      <Button
                        title={strings.retreats.details}
                        icon="external-link"
                        size="sm"
                        variant="ghost"
                        onPress={() => void Linking.openURL(link)}
                        style={styles.selfStart}
                      />
                    ) : null}
                  </View>
                );
              })}
            </View>
          </>
        )}
      </Section>

      {places.length > 0 ? (
        <Section title={s.places}>
          <View style={styles.list}>
            {places.map((p) => (
              <Pressable
                key={p.id}
                style={({ pressed }) => [styles.rowMain, pressed && styles.pressed]}
                onPress={() => router.push(`/place/${p.slug}`)}
                accessibilityRole="link"
              >
                <Text variant="bodyStrong" style={styles.flex} numberOfLines={1}>
                  {p.name}
                </Text>
                <CategoryBadge category={p.category} />
              </Pressable>
            ))}
          </View>
        </Section>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: {
    gap: spacing.md,
  },
  identity: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  avatar: {
    width: 56,
    height: 56,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.retreatSoft,
  },
  flex: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  map: {
    height: 280,
    borderRadius: radius.lg,
  },
  list: {
    gap: spacing.sm,
  },
  row: {
    gap: spacing.xs,
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  rowMain: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.xs,
  },
  dateBox: {
    width: 40,
    height: 40,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.retreatSoft,
  },
  inline: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginTop: 2,
  },
  pressed: {
    opacity: 0.7,
  },
  selfStart: {
    alignSelf: 'flex-start',
  },
});
