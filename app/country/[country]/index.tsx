import { useLocalSearchParams, useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CountryScreen } from '@/components/country/CountryScreen';
import { EmptyState, ErrorState, Notice, Skeleton, TopBar } from '@/components/ui';
import { useQuery } from '@/hooks/useQuery';
import { isSupabaseConfigured } from '@/lib/env';
import { titleFromSlug } from '@/lib/format';
import { getCountry } from '@/lib/queries';
import type { RankedCategory } from '@/lib/rankingCategories';
import { strings } from '@/lib/strings';
import { spacing } from '@/lib/theme';

export default function CountryRoute() {
  return <CountryPage category={null} />;
}

/** /country/sri-lanka, and /country/sri-lanka/cafes opened on one category. */
export function CountryPage({ category }: { category: RankedCategory | null }) {
  const { country: slug } = useLocalSearchParams<{ country: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const query = useQuery(`country:${slug}`, () => getCountry(slug!), Boolean(slug) && isSupabaseConfigured);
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

  const country = query.data ?? null;
  if (!country) {
    return (
      <View style={styles.root}>
        <TopBar title={fallbackTitle} onBack={() => router.replace('/cities')} />
        <EmptyState
          icon="flag"
          title={strings.country.notFoundTitle}
          body={strings.country.notFoundBody}
          actionLabel={strings.notFound.home}
          onAction={() => router.replace('/cities')}
        />
      </View>
    );
  }
  // A link by ISO code (/country/lk) shows the page under its name.
  return <CountryScreen key={`${country.country_code}:${category ?? ''}`} country={country} initialCategory={category} />;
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
