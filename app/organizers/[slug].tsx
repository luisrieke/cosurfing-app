import Head from 'expo-router/head';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { ContactDisclosure, type ContactRow, ContactRows, InquiryButton } from '@/components/Inquiry';
import { type MapHandle, type MapMarker, PlacesMap } from '@/components/map';
import { Stars } from '@/components/Reviews';
import { retreatPhaseLabel } from '@/components/map/RetreatSheet';
import {
  Badge,
  Button,
  Card,
  categoryIcon,
  categoryLabel,
  EmptyState,
  ExternalLink,
  Icon,
  Notice,
  Screen,
  Section,
  Skeleton,
  Text,
  TopBar,
} from '@/components/ui';
import { useQuery } from '@/hooks/useQuery';
import { formatRating, hostFromUrl, telUrl } from '@/lib/format';
import {
  getOrganizerPastRetreats,
  getOrganizerPlaces,
  getOrganizerRetreatRatings,
  getOrganizerRetreats,
  getRetreatOrganizer,
  type OrganizerPlace,
} from '@/lib/queries';
import {
  currentRetreats,
  formatRetreatDates,
  localIsoDate,
  organizerRating,
  popUpRating,
  popUpRatingsOutside,
  retreatHref,
  spreadRetreatPins,
  type Retreat,
  type RetreatOrganizer,
} from '@/lib/retreats';
import { env } from '@/lib/env';
import { coverUrl } from '@/lib/storage';
import { strings } from '@/lib/strings';
import { colors, radius, shadow, spacing } from '@/lib/theme';
import type { PlaceCategory } from '@/lib/types';

const RETREAT_PREFIX = 'retreat:';
const COVER_HEIGHT = 260;
const AVATAR_SIZE = 84;

export default function OrganizerRoute() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  return <OrganizerScreen slug={typeof slug === 'string' ? slug : ''} />;
}

function contactRows(org: RetreatOrganizer): ContactRow[] {
  const c = strings.contact;
  const s = strings.retreats.organizer;
  const rows: ContactRow[] = [];
  if (org.email) rows.push({ key: 'email', icon: 'mail', label: c.email, value: org.email, url: `mailto:${org.email}` });
  if (org.phone) rows.push({ key: 'phone', icon: 'phone', label: c.phone, value: org.phone, url: telUrl(org.phone) });
  if (org.website) rows.push({ key: 'website', icon: 'globe', label: c.website, value: hostFromUrl(org.website), url: org.website });
  if (org.address) {
    rows.push({
      key: 'address',
      icon: 'map-pin',
      label: s.office,
      value: org.address,
      url: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(org.address)}`,
    });
  }
  if (org.instagram) {
    rows.push({ key: 'instagram', icon: 'instagram', label: c.instagram, value: `@${org.instagram}`, url: `https://www.instagram.com/${org.instagram}/` });
  }
  if (org.facebook) {
    rows.push({ key: 'facebook', icon: 'facebook', label: c.facebook, value: org.facebook, url: `https://www.facebook.com/${org.facebook}` });
  }
  if (org.linkedin) {
    rows.push({ key: 'linkedin', icon: 'linkedin', label: s.linkedin, value: org.linkedin, url: `https://www.linkedin.com/company/${org.linkedin}/` });
  }
  return rows;
}

function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  return (words.length > 0 ? words.slice(0, 2).map((w) => [...w][0]).join('') : '?').toUpperCase();
}

/** The category most of their places share; it colours the avatar. */
function mainCategory(places: OrganizerPlace[]): PlaceCategory | null {
  const counts = new Map<PlaceCategory, number>();
  for (const p of places) counts.set(p.category, (counts.get(p.category) ?? 0) + 1);
  let best: PlaceCategory | null = null;
  for (const [category, n] of counts) if (best === null || n > (counts.get(best) ?? 0)) best = category;
  return best;
}

function unique<T>(items: (T | null)[]): T[] {
  return [...new Set(items.filter((x): x is T => x !== null))];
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
  const pastQuery = useQuery(
    `organizer-past-retreats:${organizerId}:${today}`,
    () => getOrganizerPastRetreats(organizerId!, today),
    Boolean(organizerId),
  );
  const popUpRatingsQuery = useQuery(
    `organizer-retreat-ratings:${organizerId}`,
    () => getOrganizerRetreatRatings(organizerId!),
    Boolean(organizerId),
  );
  const retreats = useMemo(() => currentRetreats(retreatsQuery.data ?? [], today), [retreatsQuery.data, today]);
  const places = useMemo(() => placesQuery.data ?? [], [placesQuery.data]);
  const pastRetreats = pastQuery.data ?? [];
  const popUpRatings = popUpRatingsQuery.data ?? [];
  const mapRef = useRef<MapHandle>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const markers = useMemo<MapMarker[]>(() => {
    const spots = spreadRetreatPins(retreats, [], 6);
    return [
      ...places.map((p) => ({ id: p.id, lat: p.lat, lng: p.lng, category: p.category, name: p.name })),
      ...retreats.map((r) => ({
        id: `${RETREAT_PREFIX}${r.id}`,
        ...(spots.get(r.id) ?? { lat: r.lat, lng: r.lng }),
        category: 'retreat' as const,
        name: r.name,
      })),
    ];
  }, [places, retreats]);

  useEffect(() => {
    if (markers.length < 2) return;
    const timer = setTimeout(() => mapRef.current?.fitMarkers({ top: 64, right: 56, bottom: 72, left: 56 }), 400);
    return () => clearTimeout(timer);
  }, [markers]);

  const showOnMap = (r: Retreat) => router.push(`/?lat=${r.lat}&lng=${r.lng}&zoom=12&retreat=${r.id}`);

  if (organizer.loading && !organizer.data) {
    return (
      <Screen>
        <TopBar title={s.title} onBack={back} />
        <Skeleton height={COVER_HEIGHT + 200} />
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
  const rating = organizerRating([...places, ...popUpRatingsOutside(popUpRatings, places.map((p) => p.id))]);
  const category = mainCategory(places);
  const tint = category ? colors[category] : colors.retreat;
  const cities = unique(places.map((p) => p.city_name));
  const tagline = [unique(places.map((p) => p.category)).map(categoryLabel).join(', '), cities.slice(0, 3).join(', ')]
    .filter(Boolean)
    .join(' · ');
  const contacts = contactRows(org);
  const inquirySubject = { slug: `organizers/${org.slug}`, name: org.name, city: cities.join(', ') };
  const center =
    markers.length > 0
      ? { lat: markers.reduce((sum, m) => sum + m.lat, 0) / markers.length, lng: markers.reduce((sum, m) => sum + m.lng, 0) / markers.length }
      : null;
  const selectedPlace = places.find((p) => p.id === selectedId) ?? null;
  const dataLoading = (placesQuery.loading && !placesQuery.data) || (retreatsQuery.loading && !retreatsQuery.data);
  // Organizers that only run places (Corners) get no empty pop-up section.
  const showRetreats = places.length === 0 || retreats.length > 0 || pastRetreats.length > 0 || !retreatsQuery.data;

  const stats = [
    places.length > 0 ? { key: 'places', value: String(places.length), label: s.statPlaces(places.length) } : null,
    cities.length > 0 ? { key: 'cities', value: String(cities.length), label: s.statCities(cities.length) } : null,
    retreats.length > 0 || places.length === 0
      ? { key: 'popups', value: String(retreats.length), label: s.statPopups(retreats.length) }
      : null,
    places.length > 0 || rating
      ? rating
        ? { key: 'rating', value: formatRating(rating.avg), label: s.statReviews(rating.count), star: true }
        : { key: 'rating', value: '–', label: s.statNoRating }
      : null,
  ].filter((x): x is { key: string; value: string; label: string; star?: boolean } => x !== null);

  const selectOnMap = (id: string | null) => {
    if (id?.startsWith(RETREAT_PREFIX)) {
      const r = retreats.find((x) => `${RETREAT_PREFIX}${x.id}` === id);
      if (r) showOnMap(r);
      return;
    }
    setSelectedId(id);
  };

  return (
    <Screen>
      <Head>
        <title>{`${org.name} · ${retreats.length > 0 ? 'Pop-ups, dates & reviews' : places.length > 0 ? 'Places & reviews' : 'Pop-ups & reviews'} · Cosurfing`}</title>
        {org.description ? <meta name="description" content={org.description} /> : null}
        <link rel="canonical" href={`${env.siteUrl}/organizers/${org.slug}`} />
      </Head>
      <TopBar title={org.name} onBack={back} />

      <Card padded={false} style={styles.profile}>
        <View style={styles.cover}>
          {center ? (
            <PlacesMap
              ref={mapRef}
              center={center}
              zoom={markers.length === 1 ? 13 : 11}
              markers={markers}
              selectedId={selectedId}
              onSelect={selectOnMap}
              userLocation={null}
              showControls
              style={StyleSheet.absoluteFill}
            />
          ) : dataLoading ? (
            <Skeleton height={COVER_HEIGHT} />
          ) : (
            <LinearGradient
              colors={[colors.ambientSky, colors.ambientPeach]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={StyleSheet.absoluteFill}
            />
          )}
          {selectedPlace ? (
            <Pressable
              onPress={() => router.push(`/place/${selectedPlace.slug}`)}
              accessibilityRole="link"
              accessibilityLabel={`${s.openPlace}: ${selectedPlace.name}`}
              style={({ pressed }) => [styles.mapCard, pressed && styles.pressed]}
            >
              <View style={[styles.placeIcon, { backgroundColor: colors[`${selectedPlace.category}Soft`] }]}>
                <Icon name={categoryIcon(selectedPlace.category)} size={16} color={colors[selectedPlace.category]} />
              </View>
              <View style={styles.flex}>
                <Text variant="smallStrong" numberOfLines={1}>
                  {selectedPlace.name}
                </Text>
                <Text variant="caption" tone="muted" numberOfLines={1}>
                  {selectedPlace.address ?? selectedPlace.city_name ?? ''}
                </Text>
              </View>
              <Text variant="smallStrong" style={{ color: colors.accent }}>
                {s.openPlace}
              </Text>
              <Icon name="chevron-right" size={16} color={colors.accent} />
            </Pressable>
          ) : null}
        </View>

        <View style={styles.body}>
          <View style={[styles.avatar, { backgroundColor: org.logo_url ? colors.surface : tint }]}>
            {org.logo_url ? (
              <Image
                source={{ uri: coverUrl(org.logo_url, AVATAR_SIZE * 3) }}
                style={styles.avatarImage}
                contentFit="cover"
                accessibilityLabel={org.name}
              />
            ) : (
              <Text style={styles.avatarText}>{initials(org.name)}</Text>
            )}
          </View>
          <View style={styles.nameBlock}>
            <Text variant="display">{org.name}</Text>
            {tagline ? (
              <View style={styles.taglineRow}>
                <Icon name="map-pin" size={14} color={colors.textMuted} />
                <Text variant="small" tone="muted" style={styles.flex}>
                  {tagline}
                </Text>
              </View>
            ) : null}
          </View>

          {stats.length > 0 ? (
            <View style={styles.stats}>
              {stats.map((stat) => (
                <View key={stat.key} style={styles.stat}>
                  <View style={styles.statValue}>
                    {stat.star ? <Icon name="star" size={16} color={colors.star} /> : null}
                    <Text variant="heading">{stat.value}</Text>
                  </View>
                  <Text variant="caption" tone="muted" numberOfLines={1}>
                    {stat.label}
                  </Text>
                </View>
              ))}
            </View>
          ) : null}

          {org.description ? <Text>{org.description}</Text> : null}

          <InquiryButton subject={inquirySubject} hint={false} />
        </View>
      </Card>

      {places.length > 0 ? (
        <Section title={s.places}>
          {markers.length > 0 ? (
            <Text variant="caption" tone="muted">
              {s.mapHint}
            </Text>
          ) : null}
          <View style={styles.list}>
            {places.map((p) => (
              <View key={p.id} style={styles.placeRow}>
                <Pressable
                  style={({ pressed }) => [styles.rowMain, styles.rowMainFlex, pressed && styles.pressed]}
                  onPress={() => router.push(`/place/${p.slug}`)}
                  accessibilityRole="link"
                >
                  <View style={[styles.placeIcon, { backgroundColor: colors[`${p.category}Soft`] }]}>
                    <Icon name={categoryIcon(p.category)} size={18} color={colors[p.category]} />
                  </View>
                  <View style={styles.flex}>
                    <Text variant="bodyStrong" numberOfLines={1}>
                      {p.name}
                    </Text>
                    {p.address || p.city_name ? (
                      <Text variant="caption" tone="muted" numberOfLines={1}>
                        {p.address ?? p.city_name}
                      </Text>
                    ) : null}
                    {p.season === 'year_round' || p.season === 'seasonal' ? (
                      <Text variant="caption" tone="muted">
                        {p.season === 'year_round' ? s.placeYearRound : s.placeSeasonal}
                      </Text>
                    ) : null}
                    {p.review_count > 0 && p.rating_avg !== null ? (
                      <View style={styles.ratingRow}>
                        <Stars value={Math.round(p.rating_avg)} size={12} />
                        <Text variant="caption" tone="muted">
                          {`${formatRating(p.rating_avg)} · ${strings.place.reviewCount(p.review_count)}`}
                        </Text>
                      </View>
                    ) : (
                      <Text variant="caption" tone="faint">
                        {strings.ranking.noReviews}
                      </Text>
                    )}
                  </View>
                </Pressable>
                <Button
                  title={s.rate}
                  icon="star"
                  size="sm"
                  variant="secondary"
                  accessibilityLabel={`${s.rate}: ${p.name}`}
                  onPress={() => router.push(`/place/${p.slug}/review`)}
                />
              </View>
            ))}
          </View>
          <Text variant="caption" tone="muted">
            {rating ? s.ratingHint : s.noRating}
          </Text>
        </Section>
      ) : null}

      {showRetreats ? (
        <Section title={s.upcoming}>
          {retreatsQuery.loading && !retreatsQuery.data ? (
            <Skeleton height={120} />
          ) : retreatsQuery.error ? (
            <Notice tone="danger" body={retreatsQuery.error.message} />
          ) : retreats.length === 0 ? (
            <Text tone="muted">{s.noUpcoming}</Text>
          ) : (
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
                      <View style={[styles.placeIcon, { backgroundColor: colors.retreatSoft }]}>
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
                    {link ? <ExternalLink url={link} style={styles.rowLink} /> : null}
                  </View>
                );
              })}
            </View>
          )}
        </Section>
      ) : null}

      {pastRetreats.length > 0 ? (
        <Section title={s.past}>
          <Text variant="caption" tone="muted">
            {s.pastHint}
          </Text>
          <View style={styles.list}>
            {pastRetreats.map((r) => {
              const href = retreatHref(r.slug);
              const pastRating = popUpRating(r, popUpRatings);
              return (
                <View key={r.id} style={styles.placeRow}>
                  <Pressable
                    style={({ pressed }) => [styles.rowMain, styles.rowMainFlex, pressed && styles.pressed]}
                    onPress={() => router.push(href)}
                    accessibilityRole="link"
                  >
                    <View style={[styles.placeIcon, { backgroundColor: colors.bgMuted }]}>
                      <Icon name="calendar" size={18} color={colors.textMuted} />
                    </View>
                    <View style={styles.flex}>
                      <Text variant="bodyStrong" numberOfLines={2}>
                        {r.name}
                      </Text>
                      <Text variant="caption" tone="muted" numberOfLines={1}>
                        {[formatRetreatDates(r.starts_on, r.ends_on), r.location_name].join(' · ')}
                      </Text>
                      {pastRating ? (
                        <View style={styles.ratingRow}>
                          <Stars value={Math.round(pastRating.rating_avg)} size={12} />
                          <Text variant="caption" tone="muted">
                            {`${formatRating(pastRating.rating_avg)} · ${strings.place.reviewCount(pastRating.review_count)}`}
                          </Text>
                        </View>
                      ) : (
                        <Text variant="caption" tone="faint">
                          {strings.ranking.noReviews}
                        </Text>
                      )}
                    </View>
                  </Pressable>
                  <Button
                    title={s.rate}
                    icon="star"
                    size="sm"
                    variant="secondary"
                    accessibilityLabel={`${s.rate}: ${r.name}`}
                    onPress={() => router.push(`${href}/review`)}
                  />
                </View>
              );
            })}
          </View>
        </Section>
      ) : null}

      <Section title={s.contactTitle}>
        <View style={styles.contactCard}>
          <InquiryButton subject={inquirySubject} variant="secondary" />
          {contacts.length > 0 ? (
            <ContactDisclosure>
              <ContactRows rows={contacts} />
              <Text variant="caption" tone="faint">
                {s.contactNote}
              </Text>
            </ContactDisclosure>
          ) : null}
        </View>
      </Section>
    </Screen>
  );
}

const styles = StyleSheet.create({
  profile: {
    overflow: 'hidden',
  },
  cover: {
    height: COVER_HEIGHT,
    position: 'relative',
    backgroundColor: colors.bgMuted,
  },
  mapCard: {
    position: 'absolute',
    left: spacing.sm,
    // Leaves the zoom buttons in the top-right corner free.
    right: 52,
    top: spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    ...(shadow.card as object),
  },
  body: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.lg,
    gap: spacing.md,
  },
  avatar: {
    width: AVATAR_SIZE,
    height: AVATAR_SIZE,
    borderRadius: AVATAR_SIZE / 2,
    marginTop: -AVATAR_SIZE / 2,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 4,
    borderColor: colors.surface,
    ...(shadow.card as object),
  },
  avatarImage: {
    width: AVATAR_SIZE - 8,
    height: AVATAR_SIZE - 8,
    borderRadius: (AVATAR_SIZE - 8) / 2,
  },
  avatarText: {
    color: colors.onAccent,
    fontSize: 30,
    lineHeight: 36,
    fontWeight: '700',
    letterSpacing: -0.5,
  },
  nameBlock: {
    gap: 2,
  },
  taglineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  stats: {
    flexDirection: 'row',
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bgSubtle,
    paddingVertical: spacing.md,
  },
  stat: {
    flex: 1,
    minWidth: 0,
    alignItems: 'center',
    gap: 2,
    paddingHorizontal: spacing.xs,
  },
  statValue: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  flex: {
    flex: 1,
    minWidth: 0,
    gap: 2,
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
  rowMainFlex: {
    flex: 1,
    minWidth: 0,
  },
  placeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.xs,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  placeIcon: {
    width: 40,
    height: 40,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ratingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  inline: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginTop: 2,
  },
  contactCard: {
    gap: spacing.sm,
    padding: spacing.lg,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bgSubtle,
  },
  pressed: {
    opacity: 0.7,
  },
  rowLink: {
    marginLeft: 40 + spacing.md,
  },
});
