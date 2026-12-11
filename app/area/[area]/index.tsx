import { useLocalSearchParams, useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CountryScreen } from '@/components/country/CountryScreen';
import { EmptyState, ErrorState, Notice, Skeleton, TopBar } from '@/components/ui';
import { useQuery } from '@/hooks/useQuery';
import { isSupabaseConfigured } from '@/lib/env';
import { titleFromSlug } from '@/lib/format';
import { getArea } from '@/lib/queries';
import type { RankedCategory } from '@/lib/rankingCategories';
import { strings } from '@/lib/strings';
import { spacing } from '@/lib/theme';

export default function AreaRoute() {
  return <AreaPage category={null} />;
}

/** /area/bali, and /area/bali/cafes opened on one category: an island, travel region or province. */
export function AreaPage({ category }: { category: RankedCategory | null }) {
  const { area: slug } = useLocalSearchParams<{ area: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const query = useQuery(`area:${slug}`, () => getArea(slug!), Boolean(slug) && isSupabaseConfigured);
  const fallbackTitle = titleFromSlug(slug ?? '');

  if (!isSupabaseConfigured) {
    return (
      <View style={styles.root}>
        <TopBar title={fallbackTitle} onBack={() => router.replace('/cities')} />
        <Notice tone="warning" body={strings.common.backendNotConfigured} style={styles.notice} />
      </View>
    );
  }

  if (query.loading && !query.data) {
    return (
      <View style={[styles.root, { paddingTop: insets.top + spacing.lg }]}>
        <View style={styles.skeletons}>
          <Skeleton height={220} />
          <Skeleton width="60%" height={28} />
          <Skeleton height={96} />
          <Skeleton height={96} />
        </View>
      </View>
    );
  }

  if (query.error && !query.data) {
    return (
      <View style={styles.root}>
        <TopBar title={fallbackTitle} onBack={() => router.replace('/cities')} />
        <ErrorState body={query.error.message} onAction={() => query.refetch()} />
      </View>
    );
  }

  const area = query.data ?? null;
  if (!area) {
    return (
      <View style={styles.root}>
        <TopBar title={fallbackTitle} onBack={() => router.replace('/cities')} />
        <EmptyState
          icon="map"
          title={strings.area.notFoundTitle}
          body={strings.area.notFoundBody}
          actionLabel={strings.notFound.home}
          onAction={() => router.replace('/cities')}
        />
      </View>
    );
  }
  return <CountryScreen key={`${area.slug}:${category ?? ''}`} country={area} initialCategory={category} />;
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  notice: {
    margin: spacing.lg,
  },
  skeletons: {
    padding: spacing.lg,
    gap: spacing.lg,
  },
});
