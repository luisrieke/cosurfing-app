import Head from 'expo-router/head';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { FeedCard } from '@/components/feed/FeedCard';
import { PostComments } from '@/components/feed/PostComments';
import { SignupBanner } from '@/components/SignupBanner';
import { SiteFooter } from '@/components/SiteFooter';
import { SiteHeader, SiteHeaderSpacer } from '@/components/SiteHeader';
import { Button, EmptyState, ErrorState, Notice, Skeleton } from '@/components/ui';
import { useQuery } from '@/hooks/useQuery';
import { useSlowConnection } from '@/hooks/useSlowConnection';
import { useAuth } from '@/lib/auth';
import { isSupabaseConfigured } from '@/lib/env';
import { postKeyFromSegment } from '@/lib/posts';
import { getFeedPost } from '@/lib/queries';
import { signedPhotoUrls } from '@/lib/storage';
import { strings } from '@/lib/strings';
import { spacing } from '@/lib/theme';

/** One community feed post on its own page: where links sent via WhatsApp & co. land. */
export default function PostScreen() {
  const params = useLocalSearchParams<{ key: string; comment?: string }>();
  const postKey = postKeyFromSegment(params.key);
  const router = useRouter();
  const { user, ready } = useAuth();
  const slow = useSlowConnection();
  const query = useQuery(`post:${postKey}:${user?.id ?? ''}`, () => getFeedPost(postKey!), Boolean(postKey) && isSupabaseConfigured && ready);
  const post = query.data ?? null;
  const [followed, setFollowed] = useState<boolean | undefined>(undefined);
  const [focusKey, setFocusKey] = useState(params.comment === '1' ? 1 : 0);
  const [commentCount, setCommentCount] = useState(0);

  const paths = post?.photos.map((p) => p.full_path) ?? [];
  const full = useQuery(`post-photos:${paths.join(',')}`, () => signedPhotoUrls(paths), paths.length > 0 && !slow);

  const title = post ? strings.feed.shareTitle(post.place_name ?? post.retreat_name ?? '') : strings.feed.postTitle;

  return (
    <View style={styles.root}>
      <Head>
        <title>{post ? title : `${strings.feed.postTitle} · Cosurfing`}</title>
        <meta name="robots" content="noindex" />
      </Head>
      <SiteHeader back />
      <ScrollView contentContainerStyle={styles.scroll}>
        <SiteHeaderSpacer />
        <View style={styles.page}>
          {!isSupabaseConfigured ? (
            <Notice tone="warning" body={strings.common.backendNotConfigured} />
          ) : query.error ? (
            <ErrorState onAction={() => query.refetch()} />
          ) : !postKey || (!query.loading && !post) ? (
            <EmptyState
              icon="image"
              title={strings.feed.postNotFound}
              actionLabel={strings.feed.postNotFoundAction}
              onAction={() => router.replace('/feed')}
            />
          ) : !post ? (
            <Skeleton height={460} />
          ) : (
            <>
              <FeedCard
                post={post}
                fullUrls={full.data ?? null}
                followed={followed}
                onFollowChange={(_id, following) => setFollowed(following)}
                ownId={user?.id ?? null}
                commentCount={commentCount}
                onComment={() => setFocusKey((n) => n + 1)}
              />
              <PostComments postKey={post.id} focusKey={focusKey} onCount={setCommentCount} />
              <Button title={strings.feed.morePosts} variant="secondary" icon="image" onPress={() => router.push('/feed')} style={styles.more} />
            </>
          )}
        </View>
        <SiteFooter />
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
  more: {
    alignSelf: 'center',
  },
});
