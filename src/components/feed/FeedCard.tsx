import { Image } from 'expo-image';
import { usePathname, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import {
  Animated,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';

import { PostActions } from '@/components/feed/PostActions';
import { FollowButton } from '@/components/follow/FollowButton';
import { LikersModal } from '@/components/follow/PeopleListModal';
import { ImageViewer } from '@/components/ImageViewer';
import { Heart } from '@/components/profile/PhotoPostViewer';
import { Stars } from '@/components/Reviews';
import { LevelMark, ProfileLink, UserAvatar } from '@/components/UserBadge';
import { Badge, Button, Card, CategoryBadge, Icon, Text } from '@/components/ui';
import { formatMbps, formatTimeAgo } from '@/lib/format';
import { signUpHref } from '@/lib/funnel';
import { postPath } from '@/lib/posts';
import { type FeedPhoto, type FeedPost, setPostLike } from '@/lib/queries';
import { previewUrl } from '@/lib/storage';
import { strings } from '@/lib/strings';
import { colors, radius, spacing } from '@/lib/theme';
import type { PlaceCategory } from '@/lib/types';

const DOUBLE_TAP_MS = 280;
const clock = () => Date.now();

/** One community feed post: photos, review and speed tests of one member about one place on one day. */
export function FeedCard({
  post,
  fullUrls,
  followed,
  onFollowChange,
  ownId,
  commentCount = 0,
  onComment,
}: {
  post: FeedPost;
  fullUrls: Map<string, string> | null;
  /** Set once the viewer tapped follow on this member during the visit. */
  followed: boolean | undefined;
  onFollowChange: (authorId: string, following: boolean, confirmed: boolean) => void;
  ownId: string | null;
  commentCount?: number;
  /** Defaults to opening the post's page with the comment box focused. */
  onComment?: () => void;
}) {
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
  const openComments = onComment ?? (() => router.push(`${postPath(post.id)}?comment=1` as never));

  const [like, setLike] = useState<{ liked: boolean; count: number } | null>(null);
  const [likersOpen, setLikersOpen] = useState(false);
  const [likeBusy, setLikeBusy] = useState(false);
  const likeState = like ?? { liked: post.liked, count: post.like_count };
  const setLiked = async (next: boolean) => {
    if (!ownId) {
      router.push(signUpHref(pathname));
      return;
    }
    if (likeBusy || next === likeState.liked) return;
    const before = likeState;
    setLike({ liked: next, count: Math.max(0, before.count + (next ? 1 : -1)) });
    setLikeBusy(true);
    try {
      const result = await setPostLike(post.id, next);
      setLike({ liked: result.liked, count: result.like_count });
    } catch {
      setLike(before);
    } finally {
      setLikeBusy(false);
    }
  };

  return (
    <Card padded={false} style={styles.card}>
      {post.reposted_by_id ? (
        <ProfileLink userId={post.reposted_by_id}>
          <View style={styles.repostedBy}>
            <Icon name="repeat" size={14} color={colors.textMuted} />
            <Text variant="caption" tone="muted" numberOfLines={1}>
              {post.reposted_by_id === ownId ? strings.feed.youReposted : strings.feed.repostedBy(post.reposted_by_name ?? '')}
            </Text>
          </View>
        </ProfileLink>
      ) : null}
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
        {post.author_id && post.author_id !== ownId && (followed !== undefined || !post.author_followed) ? (
          <FollowButton
            userId={post.author_id}
            following={followed ?? post.author_followed}
            onChange={(next, count) => onFollowChange(post.author_id as string, next, count !== null)}
          />
        ) : null}
        <Text variant="caption" tone="faint">
          {formatTimeAgo(post.posted_at)}
        </Text>
      </View>

      {post.photos.length > 0 ? (
        <PhotoCarousel photos={post.photos} fullUrls={fullUrls} onDoubleTap={() => void setLiked(true)} />
      ) : null}

      <View style={styles.body}>
        <PostActions
          post={post}
          ownId={ownId}
          liked={likeState.liked}
          likeCount={likeState.count}
          onLike={() => void setLiked(!likeState.liked)}
          onShowLikers={() => setLikersOpen(true)}
          commentCount={commentCount}
          onComment={openComments}
        />
        <LikersModal postKey={likersOpen ? post.id : null} onClose={() => setLikersOpen(false)} />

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

        {commentCount > 0 && !onComment ? (
          <Pressable onPress={openComments} accessibilityRole="link">
            <Text variant="small" tone="muted">
              {strings.feed.viewComments(commentCount)}
            </Text>
          </Pressable>
        ) : null}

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
function PhotoCarousel({
  photos,
  fullUrls,
  onDoubleTap,
}: {
  photos: FeedPhoto[];
  fullUrls: Map<string, string> | null;
  /** Double-tapping a photo likes the post, like on Instagram. */
  onDoubleTap: () => void;
}) {
  const [width, setWidth] = useState(0);
  const [index, setIndex] = useState(0);
  const [viewer, setViewer] = useState<string | null>(null);
  const lastTap = useRef(0);
  const singleTap = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [burst] = useState(() => new Animated.Value(0));
  useEffect(() => () => {
    if (singleTap.current) clearTimeout(singleTap.current);
  }, []);
  const tap = (fullUrl: string | null) => {
    const now = clock();
    if (now - lastTap.current < DOUBLE_TAP_MS) {
      lastTap.current = 0;
      if (singleTap.current) clearTimeout(singleTap.current);
      singleTap.current = null;
      onDoubleTap();
      burst.setValue(0);
      Animated.sequence([
        Animated.spring(burst, { toValue: 1, useNativeDriver: Platform.OS !== 'web', friction: 4 }),
        Animated.timing(burst, { toValue: 0, duration: 250, delay: 350, useNativeDriver: Platform.OS !== 'web' }),
      ]).start();
      return;
    }
    lastTap.current = now;
    if (singleTap.current) clearTimeout(singleTap.current);
    singleTap.current = setTimeout(() => {
      singleTap.current = null;
      if (fullUrl) setViewer(fullUrl);
    }, DOUBLE_TAP_MS);
  };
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
                onPress={() => tap(fullUrl)}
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
      <Animated.View
        pointerEvents="none"
        style={[styles.burst, { opacity: burst, transform: [{ scale: burst.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] }) }] }]}
      >
        <Heart filled size={96} />
      </Animated.View>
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
  card: {
    overflow: 'hidden',
  },
  repostedBy: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.md,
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
  burst: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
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
});
