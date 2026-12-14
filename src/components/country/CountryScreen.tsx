import { Image } from 'expo-image';
import { Link, useRouter } from 'expo-router';
import Head from 'expo-router/head';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  View,
} from 'react-native';

import { AdSlot } from '@/components/AdSlot';
import { RankedPlaceRow } from '@/components/city/RankedPlaceRow';
import { Shade } from '@/components/Shade';
import { SignupBanner } from '@/components/SignupBanner';
import { SignupGate } from '@/components/SignupGate';
import { SiteFooter } from '@/components/SiteFooter';
import { SiteHeader, SiteHeaderSpacer } from '@/components/SiteHeader';
import { SuggestPlaceCta } from '@/components/SuggestPlaceCta';
import { Button, Chip, EmptyState, ErrorState, Glass, Icon, Notice, Skeleton, Text } from '@/components/ui';
import { useBreakpoint } from '@/hooks/useBreakpoint';
import { usePaged } from '@/hooks/usePaged';
import { useQuery } from '@/hooks/useQuery';
import { useSlowConnection } from '@/hooks/useSlowConnection';
import { useAuth } from '@/lib/auth';
import { env } from '@/lib/env';
import { formatMbps } from '@/lib/format';
import { boundsView } from '@/lib/geo';
import { getAreaCities, getAreaRanking, getCountryCities, getCountryRanking, listCountryAreas } from '@/lib/queries';
import {
  areaPath,
  categoryFromSlug,
  countryDescription,
  countryPath,
  countryTitle,
  RANKING_COPY,
  RANKING_SLUGS,
  type RankedCategory,
  slugForCategory,
} from '@/lib/rankingCategories';
import { coverUrl } from '@/lib/storage';
import { strings } from '@/lib/strings';
import { colors, fontFamily, layout, radius, spacing, typography } from '@/lib/theme';
import type { Area, Country, GlobalRankedPlace, PlaceCategory } from '@/lib/types';

const PAGE_SIZE = 30;
const GATE_AFTER = 10;
const TOWNS_SHOWN = 24;
const SKELETON_KEYS = ['s1', 's2', 's3', 's4', 's5', 's6'];
const TABS: (PlaceCategory | 'all')[] = ['all', 'coworking', 'cafe', 'library', 'coliving', 'active', 'hotel'];
const OPTIONAL_TABS = new Set<PlaceCategory | 'all'>(['coliving', 'active', 'hotel']);

/**
 * The best places across one country (/country/sri-lanka) or one island or region (/area/bali): one
 * ranking over all its towns, filtered by category and province, and every town with a link to its own
 * ranking. The URL follows the category tab, so a shared link opens the same list.
 */
export function CountryScreen({ country, initialCategory = null }: { country: Country | Area; initialCategory?: RankedCategory | null }) {
  const area = 'kind' in country ? country : null;
  const scopeKey = area ? `area:${area.slug}` : `country:${country.country_code}`;
  const pathFor = (c: RankedCategory | null = null) => (area ? areaPath(area.slug, c) : countryPath(country.slug, c));
  const router = useRouter();
  const { isDesktop, width } = useBreakpoint();
  const slow = useSlowConnection();
  const { user } = useAuth();
  const [category, setCategory] = useState<PlaceCategory | 'all'>(initialCategory ?? 'all');
  const [region, setRegion] = useState<string | null>(null);
  const [allTowns, setAllTowns] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (flashTimer.current) clearTimeout(flashTimer.current);
  }, []);

  const ranking = usePaged<GlobalRankedPlace>(
    `${scopeKey}:${category}:${region ?? ''}`,
    (offset, limit) =>
      area
        ? getAreaRanking(area.slug, category === 'all' ? null : category, region, limit, offset)
        : getCountryRanking(country.country_code, category === 'all' ? null : category, region, limit, offset),
    PAGE_SIZE,
  );
  const towns = useQuery(`towns:${scopeKey}`, () => (area ? getAreaCities(area.slug) : getCountryCities(country.country_code)));
  // A country page links to its islands and regions.
  const areas = useQuery(`country-areas:${country.country_code}`, () => listCountryAreas(country.country_code), !area);

  const compact = width < 640;
  const sideBySide = width >= 1024;
  const categorySlug = slugForCategory(category);
  const rankedCategory = categorySlug ? categoryFromSlug(categorySlug) : null;
  const year = new Date().getFullYear();
  const title = countryTitle(country.name, rankedCategory, year);
  const heading = rankedCategory ? `${RANKING_COPY[rankedCategory].best} in ${country.name}` : strings.country.heading(country.name);
  const path = pathFor(rankedCategory);
  const pageUrl = `${env.siteUrl}${path}`;

  const heroSource = (slow ? country.cover_thumb_url : null) ?? country.cover_url;
  const heroCover = heroSource ? coverUrl(heroSource, slow ? 640 : 1600) : null;
  const heroPlaceholder = country.cover_thumb_url ? coverUrl(country.cover_thumb_url, 480) : null;

  const counts: Record<PlaceCategory | 'all', number> = {
    all: country.place_count,
    coworking: country.coworking_count,
    cafe: country.cafe_count,
    library: country.library_count,
    coliving: country.coliving_count,
    active: country.active_count,
    hotel: country.hotel_count,
  };
  const tabs = TABS.filter((t) => !OPTIONAL_TABS.has(t) || counts[t] > 0 || category === t);
  const regions = country.regions.filter((r) => r.place_count > 0);

  const selectCategory = (t: PlaceCategory | 'all') => {
    setCategory(t);
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const s = slugForCategory(t);
    window.history.replaceState(window.history.state, '', pathFor(s ? categoryFromSlug(s) : null));
  };

  const showFlash = (text: string) => {
    setFlash(text);
    if (flashTimer.current) clearTimeout(flashTimer.current);
    flashTimer.current = setTimeout(() => setFlash(null), 2500);
  };

  const share = async () => {
    const shareTitle = `${heading} · Cosurfing`;
    if (Platform.OS === 'web') {
      const nav = typeof navigator !== 'undefined' ? navigator : null;
      if (nav && 'share' in nav && typeof nav.share === 'function') {
        try {
          await nav.share({ title: shareTitle, url: pageUrl });
          return;
        } catch {
          /* cancelled or not allowed: copy the link instead */
        }
      }
      if (nav?.clipboard) {
        await nav.clipboard.writeText(pageUrl);
        showFlash(strings.country.linkCopied);
      }
      return;
    }
    await Share.share({ message: `${shareTitle} · ${pageUrl}`, url: pageUrl, title: shareTitle });
  };

  const openMap = () => {
    if (country.south === null || country.north === null || country.west === null || country.east === null) {
      router.push('/');
      return;
    }
    const view = boundsView({ south: country.south, north: country.north, west: country.west, east: country.east });
    router.push({ pathname: '/', params: { lat: String(view.center.lat), lng: String(view.center.lng), zoom: String(view.zoom) } });
  };

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (!user) return;
    const { layoutMeasurement, contentOffset, contentSize } = e.nativeEvent;
    if (layoutMeasurement.height + contentOffset.y >= contentSize.height - 1200) ranking.loadMore();
  };

  // Empty facts (no speed tests, no reviews yet) are left out rather than shown as "Unknown" / 0.
  const facts: { label: string; value: string }[] = [
    { label: strings.country.factPlaces, value: country.place_count.toLocaleString('en-US') },
    { label: strings.country.factTowns, value: country.live_city_count.toLocaleString('en-US') },
    { label: strings.country.factCoworking, value: country.coworking_count.toLocaleString('en-US') },
    ...(country.median_download_mbps !== null
      ? [{ label: strings.country.factWifi, value: formatMbps(Number(country.median_download_mbps)) }]
      : []),
    ...(country.review_count > 0
      ? [{ label: strings.country.factReviews, value: country.review_count.toLocaleString('en-US') }]
      : []),
  ];

  const townList = towns.data ?? [];
  const shownTowns = allTowns ? townList : townList.slice(0, TOWNS_SHOWN);

  return (
    <View style={styles.root}>
      <Head>
        <title>{`${title} · Cosurfing`}</title>
        <meta name="description" content={countryDescription(country.name, country.place_count, country.live_city_count, rankedCategory)} />
        <link rel="canonical" href={pageUrl} />
      </Head>
      <SiteHeader />
      <ScrollView onScroll={onScroll} scrollEventThrottle={200} contentContainerStyle={styles.scroll}>
        <SiteHeaderSpacer />
        <View style={[styles.hero, isDesktop && styles.heroDesktop]}>
          {heroCover ? (
            <Image
              source={{ uri: heroCover }}
              placeholder={heroPlaceholder ? { uri: heroPlaceholder } : undefined}
              placeholderContentFit="cover"
              style={StyleSheet.absoluteFill}
              contentFit="cover"
              transition={200}
              priority="high"
            />
          ) : null}
          <Shade colors={['rgba(23,21,15,0.2)', 'rgba(23,21,15,0.35)', 'rgba(23,21,15,0.8)']} locations={[0, 0.45, 1]} />
          <View style={styles.heroInner}>
            <Pressable
              onPress={() => router.push(area ? countryPath(area.country_slug) : '/cities')}
              accessibilityRole="link"
              style={styles.back}
            >
              <Icon name="arrow-left" size={14} color="#fff" />
              <Text variant="smallStrong" style={styles.light}>
                {area ? strings.area.backToCountry(area.country_name) : strings.country.allCountries}
              </Text>
            </Pressable>
            <Text variant={isDesktop ? 'display' : 'title'} style={styles.light} role="heading" aria-level={1}>
              {heading}
            </Text>
            <Text style={styles.lightMuted}>
              {area
                ? strings.area.subtitle(strings.globalSearch.areaKind[area.kind], area.country_name, country.live_city_count, country.place_count)
                : strings.country.subtitle(country.live_city_count, country.place_count)}
            </Text>
          </View>
        </View>

        <View style={styles.page}>
          <View style={styles.factStrip}>
            {facts.map((f) => (
              <Glass key={f.label} style={styles.fact}>
                <Text variant="caption" tone="muted">
                  {f.label}
                </Text>
                <Text variant="bodyStrong">{f.value}</Text>
              </Glass>
            ))}
          </View>

          <View style={styles.actions}>
            <Button title={strings.country.share} icon="share-2" variant="secondary" size="sm" onPress={() => void share()} />
            <Button title={strings.country.showMap} icon="map" variant="secondary" size="sm" onPress={openMap} />
            {flash ? (
              <Text variant="caption" tone="accent">
                {flash}
              </Text>
            ) : null}
          </View>

          {country.crawling_count > 0 ? <Notice tone="info" body={strings.country.collecting(country.crawling_count)} /> : null}

          <View style={[styles.columns, sideBySide && styles.columnsDesktop]}>
            <View style={styles.main}>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
                {tabs.map((t) => (
                  <Chip
                    key={t}
                    label={`${strings.city.tabs[t]} ${counts[t] > 0 ? counts[t].toLocaleString('en-US') : ''}`.trim()}
                    selected={category === t}
                    onPress={() => selectCategory(t)}
                    color={colors.text}
                  />
                ))}
              </ScrollView>
              {regions.length > 1 ? (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
                  <Text variant="caption" tone="muted">
                    {strings.country.regionsLabel}
                  </Text>
                  <Chip label={strings.country.allRegions} selected={region === null} onPress={() => setRegion(null)} />
                  {regions.map((r) => (
                    <Chip key={r.name} label={r.name} selected={region === r.name} onPress={() => setRegion(region === r.name ? null : r.name)} />
                  ))}
                </ScrollView>
              ) : null}

              <Text variant="caption" tone="muted">
                {ranking.loading ? strings.common.loading : `${strings.country.topCount(ranking.total)} · ${strings.country.rankExplainer}`}
              </Text>

              {ranking.loading ? (
                <View style={styles.skeletons}>
                  {SKELETON_KEYS.map((k) => (
                    <Skeleton key={k} height={compact ? 76 : 96} />
                  ))}
                </View>
              ) : ranking.error ? (
                <ErrorState body={ranking.error.message} onAction={() => void ranking.refresh()} />
              ) : ranking.items.length === 0 ? (
                <EmptyState icon="map-pin" title={strings.country.empty} />
              ) : (
                <Glass variant="strong" style={styles.list}>
                  {ranking.items.map((p, i) => (
                    <View key={p.id}>
                      <RankedPlaceRow
                        place={p}
                        rank={i + 1}
                        signedIn={Boolean(user)}
                        compact={compact}
                        location={p.city_name}
                        timezone={p.city_timezone}
                        onPress={() => router.push(`/place/${p.slug}`)}
                      />
                      {!user && i === GATE_AFTER - 1 ? <SignupGate style={styles.gate} /> : null}
                      {i === 19 ? <AdSlot /> : null}
                    </View>
                  ))}
                </Glass>
              )}

              {ranking.loadingMore ? <ActivityIndicator color={colors.accent} style={styles.more} /> : null}
              {!ranking.loading && ranking.hasMore && !ranking.loadingMore ? (
                <Button title={strings.rankings.loadMore} variant="secondary" onPress={ranking.loadMore} style={styles.moreButton} />
              ) : null}
            </View>

            <View style={[styles.sidebar, sideBySide && styles.sidebarDesktop]}>
              <Glass variant="strong" style={styles.towns}>
                <Text variant="heading" role="heading" aria-level={2}>
                  {strings.country.townsTitle(country.name)}
                </Text>
                <Text variant="small" tone="muted">
                  {strings.country.townsBody}
                </Text>
                {towns.loading ? (
                  <Skeleton height={160} />
                ) : towns.error ? (
                  <ErrorState body={towns.error.message} onAction={() => void towns.refetch()} />
                ) : (
                  <View style={styles.townList}>
                    {shownTowns.map((t) => (
                      <Link key={t.id} href={`/${t.slug}`} asChild>
                        <Pressable accessibilityRole="link" style={styles.town}>
                          {t.cover_thumb_url ? (
                            <Image source={{ uri: coverUrl(t.cover_thumb_url, 96) }} style={styles.townThumb} contentFit="cover" />
                          ) : (
                            <View style={[styles.townThumb, styles.townThumbEmpty]}>
                              <Icon name="map-pin" size={14} color={colors.textMuted} />
                            </View>
                          )}
                          <View style={styles.flex}>
                            <Text variant="smallStrong" numberOfLines={1}>
                              {t.name}
                            </Text>
                            <Text variant="caption" tone="muted" numberOfLines={1}>
                              {strings.country.townMeta(t.place_count, t.region)}
                            </Text>
                          </View>
                          <Icon name="chevron-right" size={16} color={colors.textMuted} />
                        </Pressable>
                      </Link>
                    ))}
                    {!allTowns && townList.length > TOWNS_SHOWN ? (
                      <Button
                        title={strings.country.showAllTowns(townList.length)}
                        variant="secondary"
                        size="sm"
                        onPress={() => setAllTowns(true)}
                      />
                    ) : null}
                  </View>
                )}
              </Glass>
              {sideBySide ? <SuggestPlaceCta /> : null}
            </View>
          </View>

          <View style={styles.rankingLinks}>
            <Text variant="heading" role="heading" aria-level={2}>
              {strings.country.rankingsTitle(country.name)}
            </Text>
            <View style={styles.linkRow}>
              <Link href={pathFor()} style={styles.rankingLink}>
                {strings.country.heading(country.name)}
              </Link>
              {RANKING_SLUGS.map((s) => {
                const c = categoryFromSlug(s)!;
                return counts[c] > 0 ? (
                  <Link key={s} href={pathFor(c)} style={styles.rankingLink}>
                    {`${RANKING_COPY[c].best} in ${country.name}`}
                  </Link>
                ) : null;
              })}
            </View>
          </View>
          {!area && (areas.data?.length ?? 0) > 0 ? (
            <View style={styles.rankingLinks}>
              <Text variant="heading" role="heading" aria-level={2}>
                {strings.area.listTitle(country.name)}
              </Text>
              <View style={styles.linkRow}>
                {areas.data!.map((a) => (
                  <Link key={a.slug} href={areaPath(a.slug)} style={styles.rankingLink}>
                    {strings.area.linkLabel(a.name, a.place_count)}
                  </Link>
                ))}
              </View>
            </View>
          ) : null}
          {!sideBySide ? <SuggestPlaceCta style={styles.suggest} /> : null}
        </View>
        <SiteFooter extra={country.cover_attribution ? strings.city.coverCredit(country.cover_attribution) : null} />
      </ScrollView>
      <SignupBanner />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  scroll: {
    alignItems: 'center',
    paddingBottom: 96,
  },
  hero: {
    width: '100%',
    minHeight: 200,
    justifyContent: 'flex-end',
    backgroundColor: colors.text,
    overflow: 'hidden',
  },
  heroDesktop: {
    minHeight: 300,
  },
  heroInner: {
    width: '100%',
    maxWidth: layout.maxWideWidth,
    alignSelf: 'center',
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.xl,
    paddingBottom: spacing.xl,
    gap: spacing.xs,
  },
  back: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: spacing.sm,
    alignSelf: 'flex-start',
  },
  light: {
    color: '#fff',
  },
  lightMuted: {
    color: 'rgba(255,255,255,0.85)',
  },
  page: {
    width: '100%',
    maxWidth: layout.maxWideWidth,
    paddingHorizontal: spacing.lg,
    gap: spacing.lg,
  },
  factStrip: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginTop: spacing.lg,
  },
  fact: {
    flexGrow: 1,
    minWidth: 130,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    gap: 2,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  columns: {
    gap: spacing.xl,
  },
  columnsDesktop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  main: {
    flex: 1,
    minWidth: 0,
    gap: spacing.md,
  },
  chips: {
    gap: spacing.sm,
    alignItems: 'center',
    paddingVertical: 2,
  },
  skeletons: {
    gap: spacing.sm,
  },
  list: {
    borderRadius: radius.lg,
    paddingHorizontal: spacing.sm,
    overflow: 'hidden',
  },
  gate: {
    marginVertical: spacing.lg,
  },
  more: {
    marginVertical: spacing.lg,
  },
  moreButton: {
    alignSelf: 'center',
    marginTop: spacing.md,
  },
  sidebar: {
    gap: spacing.lg,
  },
  sidebarDesktop: {
    width: 340,
  },
  towns: {
    gap: spacing.sm,
    padding: spacing.lg,
    borderRadius: radius.lg,
  },
  townList: {
    gap: 2,
    marginTop: spacing.xs,
  },
  town: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.xs,
  },
  townThumb: {
    width: 36,
    height: 36,
    borderRadius: radius.sm,
  },
  townThumbEmpty: {
    backgroundColor: colors.bgMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  flex: {
    flex: 1,
    minWidth: 0,
  },
  rankingLinks: {
    gap: spacing.sm,
    marginTop: spacing.xl,
  },
  linkRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    columnGap: spacing.lg,
    rowGap: spacing.xs,
  },
  rankingLink: {
    ...typography.small,
    fontFamily,
    color: colors.text,
    textDecorationLine: 'underline',
  },
  suggest: {
    width: '100%',
    maxWidth: layout.maxContentWidth,
    alignSelf: 'center',
  },
});
