import { usePathname, useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Heart } from '@/components/profile/PhotoPostViewer';
import { Icon, type IconName, Text } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { signUpHref } from '@/lib/funnel';
import { postPath } from '@/lib/posts';
import { type FeedPost, setPostRepost } from '@/lib/queries';
import { shareLink, siteLink } from '@/lib/share';
import { compactCount } from '@/lib/social';
import { strings } from '@/lib/strings';
import { colors, spacing } from '@/lib/theme';

/**
 * The action row under a feed post, like Instagram: like it, comment, repost it into your followers' timelines and send
 * the post's link through the system share sheet (WhatsApp, Messages, ...). There are no in-app
 * messages: sending always leaves the app, so there is nothing private to moderate.
 */
export function PostActions({
  post,
  ownId,
  liked,
  likeCount,
  onLike,
  onShowLikers,
  commentCount,
  onComment,
}: {
  post: FeedPost;
  ownId: string | null;
  liked: boolean;
  likeCount: number;
  onLike: () => void;
  onShowLikers: () => void;
  commentCount: number;
  onComment: () => void;
}) {
  const { user } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const [repost, setRepost] = useState({ on: post.reposted, count: post.repost_count });
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const own = !!ownId && post.author_id === ownId;
  const title = post.place_name ?? post.retreat_name ?? '';

  const flash = (text: string) => {
    setNote(text);
    setTimeout(() => setNote(null), 2000);
  };

  const toggleRepost = async () => {
    if (!user) {
      router.push(signUpHref(pathname));
      return;
    }
    const prev = repost;
    const next = !prev.on;
    setRepost({ on: next, count: Math.max(0, prev.count + (next ? 1 : -1)) });
    setBusy(true);
    try {
      const result = await setPostRepost(post.id, next);
      setRepost({ on: result.reposted, count: result.repost_count });
    } catch {
      setRepost(prev);
      flash(strings.feed.repostFailed);
    } finally {
      setBusy(false);
    }
  };

  const send = async () => {
    const result = await shareLink(siteLink(postPath(post.id)), strings.feed.shareTitle(title), strings.feed.shareText(post.author_name, title));
    if (result === 'copied') flash(strings.feed.linkCopied);
    else if (result === 'failed') flash(strings.feed.shareFailed);
  };

  return (
    <View style={styles.wrap}>
      <View style={styles.row}>
        <Pressable
          onPress={onLike}
          accessibilityRole="button"
          accessibilityState={{ selected: liked }}
          accessibilityLabel={liked ? strings.feed.unlike : strings.feed.like}
          hitSlop={8}
          style={({ pressed }) => [styles.action, pressed && { transform: [{ scale: 0.9 }] }]}
        >
          <Heart filled={liked} size={24} color={colors.text} />
        </Pressable>
        <Action icon="message-circle" label={strings.feed.comment} count={commentCount} onPress={onComment} />
        {own ? null : (
          <Action
            icon="repeat"
            label={repost.on ? strings.feed.undoRepost : strings.feed.repost}
            count={repost.count}
            active={repost.on}
            disabled={busy}
            onPress={() => void toggleRepost()}
          />
        )}
        <Action icon="send" label={strings.feed.sendLabel} onPress={() => void send()} />
        {note ? (
          <Text variant="caption" tone="muted" style={styles.note}>
            {note}
          </Text>
        ) : null}
      </View>
      {likeCount > 0 ? (
        <Pressable onPress={onShowLikers} accessibilityRole="button" hitSlop={6} style={styles.likes}>
          <Text variant="smallStrong">{strings.feed.likes(likeCount)}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

function Action({
  icon,
  label,
  count,
  active = false,
  disabled = false,
  onPress,
}: {
  icon: IconName;
  label: string;
  count?: number;
  active?: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  const color = active ? colors.accent : colors.text;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: active, disabled }}
      hitSlop={8}
      style={({ pressed }) => [styles.action, pressed && styles.pressed]}
    >
      <Icon name={icon} size={22} color={color} />
      {count ? (
        <Text variant="smallStrong" style={{ color }}>
          {compactCount(count)}
        </Text>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: spacing.xs,
  },
  likes: {
    alignSelf: 'flex-start',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.lg,
  },
  action: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 32,
  },
  pressed: {
    opacity: 0.6,
  },
  note: {
    flex: 1,
    textAlign: 'right',
  },
});
