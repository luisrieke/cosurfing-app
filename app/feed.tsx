import { Image } from 'expo-image';
import Head from 'expo-router/head';
import { usePathname, useRouter } from 'expo-router';
import { useState } from 'react';
import {
  ActivityIndicator,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';

import { ImageViewer } from '@/components/ImageViewer';
import { Stars } from '@/components/Reviews';
import { SignupBanner } from '@/components/SignupBanner';
import { SiteFooter } from '@/components/SiteFooter';
import { SiteHeader, SiteHeaderSpacer } from '@/components/SiteHeader';
import { LevelMark, ProfileLink, UserAvatar } from '@/components/UserBadge';
import { Badge, Button, Card, CategoryBadge, EmptyState, ErrorState, Icon, Notice, Skeleton, Text } from '@/components/ui';
import { usePaged } from '@/hooks/usePaged';
import { useQuery } from '@/hooks/useQuery';
import { useSlowConnection } from '@/hooks/useSlowConnection';
import { useAuth } from '@/lib/auth';
import { env, isSupabaseConfigured } from '@/lib/env';
import { formatMbps, formatTimeAgo } from '@/lib/format';
import { signUpHref } from '@/lib/funnel';
import { type FeedPhoto, type FeedPost, getFeed } from '@/lib/queries';
import { previewUrl, signedPhotoUrls } from '@/lib/storage';
import { strings } from '@/lib/strings';
import { colors, radius, spacing } from '@/lib/theme';
import type { PlaceCategory } from '@/lib/types';

const PAGE_SIZE = 12;

export default function FeedScreen() {
  const { user, ready } = useAuth();
  const slow = useSlowConnection();
  // The feed differs for signed-in members (names, texts, speed tests), so the list reloads on sign-in.
  const feed = usePaged<FeedPost>(`feed:${user?.id ?? ''}`, getFeed, PAGE_SIZE, isSupabaseConfigured && ready);

  // Full photos live in a private bucket: sign every photo of the loaded posts at once (signatures are cached).
  const paths = feed.items.flatMap((p) => p.photos.map((ph) => ph.full_path));
  const full = useQuery(`feed-photos:${paths.join(',')}`, () => signedPhotoUrls(paths), paths.length > 0 && !slow);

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
            <Text tone="muted">{strings.feed.subtitle}</Text>
          </View>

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
            <FeedEmpty />
          ) : (
            feed.items.map((post) => <FeedCard key={post.id} post={post} fullUrls={full.data ?? null} />)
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

function FeedCard({ post, fullUrls }: { post: FeedPost; fullUrls: Map<string, string> | null }) {
  const router = useRouter();
  const pathname = usePathname();
  const target = post.place_slug ? `/place/${post.place_slug}` : post.retreat_slug ? `/retreat/${post.retreat_slug}` : null;
  const title = post.place_name ?? post.retreat_name ?? '';
  const where = post.place_slug
    ? [post.city_name, post.country_name].filter(Boolean).join(', ')
    : (post.retreat_location ?? '');
  const open = () => {
    if (target) router.push(target as never);
  };
  const name = post.author_name ?? strings.feed.anonymous;

  return (
    <Card padded={false} style={styles.card}>
      <View style={styles.cardHead}>
        <ProfileLink userId={post.author_id}>
          <UserAvatar name={post.author_name ?? '?'} path={post.author_avatar_path} size={40} />
          <View style={styles.headText}>
            <Text variant="bodyStrong" numberOfLines={1}>
              {name}
            </Text>
            {post.author_points !== null ? (
              <LevelMark points={post.author_points} pending={post.author_points_pending ?? 0} guide={post.author_is_guide} />
            ) : null}
          </View>
        </ProfileLink>
        <Text variant="caption" tone="faint">
          {formatTimeAgo(post.posted_at)}
        </Text>
      </View>

      {post.photos.length > 0 ? <PhotoCarousel photos={post.photos} fullUrls={fullUrls} /> : null}

      <View style={styles.body}>
        <Pressable onPress={open} accessibilityRole="link" style={({ pressed }) => [styles.placeRow, pressed && { opacity: 0.75 }]}>
          <Icon name="map-pin" size={16} color={colors.accent} />
          <View style={styles.flex}>
            <Text variant="bodyStrong" numberOfLines={1}>
              {title}
            </Text>
            {where ? (
              <Text variant="caption" tone="muted" numberOfLines={1}>
                {where}
              </Text>
            ) : null}
          </View>
          {post.place_category ? (
            <CategoryBadge category={post.place_category as PlaceCategory} />
          ) : post.retreat_slug ? (
            <Badge label={strings.feed.retreat} tone="accent" icon="sun" />
          ) : null}
        </Pressable>

        {post.review ? (
          <View style={styles.review}>
            <View style={styles.inline}>
              <Stars value={post.review.rating} size={16} />
              {post.review.is_first ? <Badge label={strings.review.firstBadge} tone="warning" icon="flag" /> : null}
            </View>
            {post.review.body ? (
              <Text>
                {post.author_name ? <Text variant="bodyStrong">{`${post.author_name} `}</Text> : null}
                {post.review.body}
              </Text>
            ) : null}
          </View>
        ) : null}

        {post.speed_tests.map((t) => (
          <View key={t.id} style={styles.speed}>
            <Icon name={t.kind === 'mobile' ? 'smartphone' : 'wifi'} size={16} color={colors.accent} />
            <Text variant="smallStrong">{strings.feed.speedTest(t.kind)}</Text>
            <Text variant="small" tone="muted">
              {strings.feed.speedValues(formatMbps(t.download_mbps), formatMbps(t.upload_mbps), t.ping_ms)}
            </Text>
          </View>
        ))}

        {post.is_locked && post.review?.has_body ? (
          <View style={styles.locked}>
            <Icon name="lock" size={14} color={colors.textMuted} />
            <Text variant="small" tone="muted" style={styles.flex}>
              {strings.feed.signInToRead}
            </Text>
            <Button title={strings.feed.signUp} size="sm" onPress={() => router.push(signUpHref(pathname))} />
          </View>
        ) : null}
      </View>
    </Card>
  );
}

/** Swipeable photos with dots, like an Instagram carousel. Blurred public previews show until the full photo is signed. */
function PhotoCarousel({ photos, fullUrls }: { photos: FeedPhoto[]; fullUrls: Map<string, string> | null }) {
  const [width, setWidth] = useState(0);
  const [index, setIndex] = useState(0);
  const [viewer, setViewer] = useState<string | null>(null);
  const onLayout = (e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width);
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (width > 0) setIndex(Math.round(e.nativeEvent.contentOffset.x / width));
  };
  const height = width > 0 ? Math.round(width * 0.8) : 0;
  const many = photos.length > 1;

  return (
    <View onLayout={onLayout} style={[styles.carousel, { height: height || 320 }]}>
      {width > 0 ? (
        <ScrollView
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={many}
          onScroll={onScroll}
          scrollEventThrottle={100}
          style={StyleSheet.absoluteFill}
        >
          {photos.map((p) => {
            const fullUrl = fullUrls?.get(p.full_path) ?? null;
            return (
              <Pressable
                key={p.id}
                onPress={() => fullUrl && setViewer(fullUrl)}
                accessibilityRole="imagebutton"
                style={{ width, height }}
              >
                <Image source={{ uri: previewUrl(p.preview_path) }} style={StyleSheet.absoluteFill} contentFit="cover" blurRadius={8} />
                {fullUrl ? (
                  <Image
                    source={{ uri: fullUrl }}
                    style={StyleSheet.absoluteFill}
                    contentFit="cover"
                    transition={200}
                    recyclingKey={p.id}
                  />
                ) : null}
              </Pressable>
            );
          })}
        </ScrollView>
      ) : null}
      {many ? (
        <>
          <View style={styles.counter} pointerEvents="none">
            <Text variant="caption" style={styles.counterText}>
              {`${Math.min(index, photos.length - 1) + 1}/${photos.length}`}
            </Text>
          </View>
          <View style={styles.dots} pointerEvents="none">
            {photos.slice(0, 10).map((p, i) => (
              <View key={p.id} style={[styles.dot, i === Math.min(index, 9) && styles.dotActive]} />
            ))}
          </View>
        </>
      ) : null}
      <ImageViewer uri={viewer} onClose={() => setViewer(null)} />
    </View>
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
  card: {
    overflow: 'hidden',
  },
  cardHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.md,
  },
  headText: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  carousel: {
    width: '100%',
    backgroundColor: colors.bgMuted,
    overflow: 'hidden',
  },
  counter: {
    position: 'absolute',
    top: spacing.md,
    right: spacing.md,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  counterText: {
    color: '#fff',
  },
  dots: {
    position: 'absolute',
    bottom: spacing.md,
    left: 0,
    right: 0,
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 6,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: 'rgba(255,255,255,0.55)',
  },
  dotActive: {
    backgroundColor: '#fff',
  },
  body: {
    padding: spacing.md,
    gap: spacing.md,
  },
  placeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  flex: {
    flex: 1,
    minWidth: 0,
  },
  review: {
    gap: spacing.xs,
  },
  inline: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  speed: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: spacing.sm,
    padding: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.bgMuted,
  },
  locked: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingTop: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  more: {
    alignSelf: 'center',
    marginTop: spacing.md,
  },
});
