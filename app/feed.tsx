import Head from 'expo-router/head';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, type NativeScrollEvent, type NativeSyntheticEvent, ScrollView, StyleSheet, View } from 'react-native';

import { FeedCard } from '@/components/feed/FeedCard';
import { TripJoinCard } from '@/components/feed/TripJoinCard';
import { FollowSuggestions } from '@/components/follow/FollowSuggestions';
import { SignupBanner } from '@/components/SignupBanner';
import { SiteFooter } from '@/components/SiteFooter';
import { SiteHeader, SiteHeaderSpacer } from '@/components/SiteHeader';
import { Button, Chip, EmptyState, ErrorState, Notice, Skeleton, Text } from '@/components/ui';
import { useBlocksVersion } from '@/hooks/useBlocksVersion';
import { usePaged } from '@/hooks/usePaged';
import { useQuery } from '@/hooks/useQuery';
import { useSlowConnection } from '@/hooks/useSlowConnection';
import { useAuth } from '@/lib/auth';
import { env, isSupabaseConfigured } from '@/lib/env';
import { type FeedPost, type FeedScope, getFeed, getPostCommentCounts } from '@/lib/queries';
import { signedPhotoUrls } from '@/lib/storage';
import { strings } from '@/lib/strings';
import { colors, spacing } from '@/lib/theme';

const PAGE_SIZE = 12;

export default function FeedScreen() {
  const { user, ready } = useAuth();
  const router = useRouter();
  const params = useLocalSearchParams<{ tab?: string }>();
  const slow = useSlowConnection();
  // Signed-in members land on their own timeline: the places the people they follow discover and
  // the trips they join, plus their own posts. "Everyone" is the whole community; signed-out visitors only see that.
  const scope: FeedScope = user && params.tab !== 'everyone' ? 'following' : 'all';
  const setScope = (next: FeedScope) => router.setParams({ tab: next === 'all' ? 'everyone' : undefined });
  // The feed differs for signed-in members (names, texts, speed tests), so the list reloads on sign-in.
  const blocks = useBlocksVersion();
  const feed = usePaged<FeedPost>(
    `feed:${scope}:${user?.id ?? ''}:${blocks}`,
    (offset, limit) => getFeed(offset, limit, scope),
    PAGE_SIZE,
    isSupabaseConfigured && ready,
  );
  // Follow taps on one card update every card of the same member.
  const [follows, setFollows] = useState<Record<string, boolean>>({});
  const onFollowChange = (authorId: string, following: boolean, confirmed: boolean) => {
    setFollows((f) => ({ ...f, [authorId]: following }));
    if (confirmed && scope === 'following') void feed.refresh();
  };

  // Full photos live in a private bucket: sign every photo of the loaded posts at once (signatures are cached).
  const paths = feed.items.flatMap((p) => p.photos.map((ph) => ph.full_path));
  const full = useQuery(`feed-photos:${paths.join(',')}`, () => signedPhotoUrls(paths), paths.length > 0 && !slow);
  const keys = feed.items.filter((p) => p.kind === 'post').map((p) => p.id);
  const commentCounts = useQuery(`feed-comments:${keys.join(',')}`, () => getPostCommentCounts(keys), keys.length > 0);

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { layoutMeasurement, contentOffset, contentSize } = e.nativeEvent;
    if (layoutMeasurement.height + contentOffset.y >= contentSize.height - 1200) feed.loadMore();
  };

  return (
    <View style={styles.root}>
      <Head>
        <title>{strings.feed.metaTitle}</title>
        <meta name="description" content={strings.feed.metaDescription} />
        <link rel="canonical" href={`${env.siteUrl}/feed`} />
      </Head>
      <SiteHeader />
      <ScrollView onScroll={onScroll} scrollEventThrottle={200} contentContainerStyle={styles.scroll}>
        <SiteHeaderSpacer />
        <View style={styles.page}>
          <View style={styles.hero}>
            <Text variant="title">{strings.feed.title}</Text>
            <Text tone="muted">{scope === 'following' ? strings.feed.followingSubtitle : strings.feed.subtitle}</Text>
          </View>

          {user ? (
            <View style={styles.tabs} accessibilityRole="tablist">
              <Chip label={strings.feed.tabFollowing} icon="users" selected={scope === 'following'} onPress={() => setScope('following')} />
              <Chip label={strings.feed.tabEveryone} icon="globe" selected={scope === 'all'} onPress={() => setScope('all')} />
            </View>
          ) : null}

          {user && scope === 'following' ? (
            <FollowSuggestions onFollow={() => void feed.refresh()} />
          ) : null}

          {!isSupabaseConfigured ? (
            <Notice tone="warning" body={strings.common.backendNotConfigured} />
          ) : feed.error ? (
            <ErrorState />
          ) : feed.loading && feed.items.length === 0 ? (
            <>
              <Skeleton height={460} />
              <Skeleton height={460} />
            </>
          ) : feed.items.length === 0 ? (
            scope === 'following' ? <FollowingEmpty onBrowse={() => setScope('all')} /> : <FeedEmpty />
          ) : (
            feed.items.map((post) =>
              post.kind === 'trip_join' ? (
                <TripJoinCard key={post.id} post={post} ownId={user?.id ?? null} />
              ) : (
                <FeedCard
                  key={post.id}
                  post={post}
                  fullUrls={full.data ?? null}
                  followed={post.author_id ? follows[post.author_id] : undefined}
                  onFollowChange={onFollowChange}
                  ownId={user?.id ?? null}
                  commentCount={commentCounts.data?.get(post.id) ?? 0}
                />
              ),
            )
          )}

          {feed.loadingMore ? <ActivityIndicator color={colors.accent} style={styles.more} /> : null}
          {!feed.loading && feed.hasMore && !feed.loadingMore ? (
            <Button title={strings.feed.loadMore} variant="secondary" onPress={feed.loadMore} style={styles.more} />
          ) : null}
        </View>
        <SiteFooter />
      </ScrollView>
      <SignupBanner />
    </View>
  );
}

function FeedEmpty() {
  const router = useRouter();
  return (
    <EmptyState
      icon="image"
      title={strings.feed.empty}
      actionLabel={strings.feed.emptyAction}
      onAction={() => router.push('/cities')}
    />
  );
}

function FollowingEmpty({ onBrowse }: { onBrowse: () => void }) {
  return (
    <EmptyState
      icon="users"
      title={strings.feed.followingEmpty}
      body={strings.feed.followingEmptyHint}
      actionLabel={strings.feed.followingEmptyAction}
      onAction={onBrowse}
    />
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  scroll: {
    flexGrow: 1,
  },
  page: {
    width: '100%',
    maxWidth: 600,
    alignSelf: 'center',
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.xxl,
    gap: spacing.lg,
  },
  hero: {
    gap: spacing.xs,
    paddingTop: spacing.md,
  },
  tabs: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  more: {
    alignSelf: 'center',
    marginTop: spacing.md,
  },
});
