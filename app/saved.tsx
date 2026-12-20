import Head from 'expo-router/head';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { CollectionList } from '@/components/CollectionList';
import { PlaceListRow, PlaceListRowSkeleton } from '@/components/PlaceListRow';
import { BookmarkIcon } from '@/components/SaveButton';
import { SiteHeader, SiteHeaderSpacer } from '@/components/SiteHeader';
import { Button, EmptyState, ErrorState, Glass, Text } from '@/components/ui';
import { useQuery } from '@/hooks/useQuery';
import { useAuth } from '@/lib/auth';
import { isSupabaseConfigured } from '@/lib/env';
import { signUpHref } from '@/lib/funnel';
import { placeHref } from '@/lib/mapReturn';
import { getFavoriteIdsOrdered, getPlaceCards } from '@/lib/queries';
import { strings } from '@/lib/strings';
import { colors, layout, radius, spacing } from '@/lib/theme';
import type { PlaceCard } from '@/lib/types';

export default function SavedScreen() {
  const router = useRouter();
  const { user, ready, favoriteIds } = useAuth();
  const enabled = Boolean(user) && isSupabaseConfigured;
  // Refetch when a place is saved elsewhere; places removed here stay listed so a slip can be undone.
  const [kept, setKept] = useState<PlaceCard[]>([]);
  const saved = useQuery(
    `saved-places:${user?.id}:${favoriteIds.size}`,
    async () => {
      const cards = await getPlaceCards(await getFavoriteIdsOrdered(user!.id));
      setKept((prev) => {
        const ids = new Set(cards.map((c) => c.id));
        return [...cards, ...prev.filter((p) => !ids.has(p.id))];
      });
      return cards;
    },
    enabled,
  );
  const places = kept;
  const count = places.filter((p) => favoriteIds.has(p.id)).length;

  let content;
  if (!ready || (enabled && saved.loading && places.length === 0)) {
    content = (
      <View>
        <PlaceListRowSkeleton />
        <PlaceListRowSkeleton />
        <PlaceListRowSkeleton />
      </View>
    );
  } else if (!user) {
    content = (
      <View style={styles.empty}>
        <View style={styles.emptyIcon}>
          <BookmarkIcon filled size={26} color={colors.accent} />
        </View>
        <Text variant="heading" align="center">
          {strings.saved.signedOutTitle}
        </Text>
        <Text tone="muted" align="center">
          {strings.saved.signedOutBody}
        </Text>
        <Button title={strings.saved.signIn} onPress={() => router.push(signUpHref('/saved'))} style={styles.emptyAction} />
      </View>
    );
  } else if (saved.error && places.length === 0) {
    content = <ErrorState body={saved.error.message} onAction={() => void saved.refetch()} />;
  } else if (places.length === 0) {
    content = (
      <EmptyState
        icon="bookmark"
        title={strings.saved.emptyTitle}
        body={strings.saved.emptyBody}
        actionLabel={strings.saved.exploreMap}
        onAction={() => router.push('/')}
      />
    );
  } else {
    content = (
      <View>
        {places.map((p) => (
          <PlaceListRow key={p.id} place={p} showCity onPress={() => router.push(placeHref(p.slug))} />
        ))}
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <Head>
        <title>{strings.saved.pageTitle}</title>
      </Head>
      <ScrollView contentContainerStyle={styles.scroll}>
        <SiteHeaderSpacer />
        <View style={styles.page}>
          <View style={styles.titleBlock}>
            <Text variant="title">{strings.saved.title}</Text>
            <Text tone="muted">{user && count > 0 ? strings.saved.count(count) : strings.saved.intro}</Text>
          </View>
          {user ? (
            <View style={styles.section}>
              <Text variant="heading">{strings.collections.yours}</Text>
              <Glass variant="strong" style={[styles.card, styles.collectionsCard]}>
                <CollectionList userId={user.id} own />
              </Glass>
            </View>
          ) : null}
          <View style={styles.section}>
            {user ? <Text variant="heading">{strings.saved.allPlaces}</Text> : null}
            <Glass variant="strong" style={styles.card}>
              {content}
            </Glass>
          </View>
        </View>
      </ScrollView>
      <SiteHeader />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  scroll: {
    paddingBottom: spacing.xxxl,
  },
  page: {
    width: '100%',
    maxWidth: layout.maxContentWidth,
    alignSelf: 'center',
    paddingHorizontal: spacing.lg,
    gap: spacing.lg,
  },
  titleBlock: {
    gap: spacing.xs,
    paddingTop: spacing.md,
  },
  card: {
    padding: spacing.sm,
    borderRadius: radius.lg,
  },
  section: {
    gap: spacing.sm,
  },
  collectionsCard: {
    padding: spacing.md,
  },
  empty: {
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.xl,
  },
  emptyAction: {
    alignSelf: 'center',
  },
  emptyIcon: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.successSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
