import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { LevelMark, UserAvatar } from '@/components/UserBadge';
import { EmptyState, Icon, Skeleton, Text } from '@/components/ui';
import { useQuery } from '@/hooks/useQuery';
import { useAuth } from '@/lib/auth';
import { type FollowMember, getFollows, getPostLikers } from '@/lib/queries';
import { strings } from '@/lib/strings';
import { colors, radius, spacing } from '@/lib/theme';

import { FollowButton } from './FollowButton';

/** Followers or followed members of a profile, each with a follow button. */
export function FollowListModal({
  userId,
  kind,
  onClose,
  onChange,
}: {
  userId: string;
  kind: 'followers' | 'following' | null;
  onClose: () => void;
  onChange?: () => void;
}) {
  return (
    <PeopleListModal
      visible={kind !== null}
      title={kind === 'following' ? strings.follow.followingTitle : strings.follow.followersTitle}
      queryKey={`follows:${userId}:${kind ?? ''}`}
      load={() => getFollows(userId, kind ?? 'followers')}
      emptyIcon="users"
      emptyText={kind === 'following' ? strings.follow.emptyFollowing : strings.follow.emptyFollowers}
      signedOutText={strings.follow.signInToSeeList}
      onClose={onClose}
      onChange={onChange}
    />
  );
}

/** Members who liked a feed post. */
export function LikersModal({ postKey, onClose }: { postKey: string | null; onClose: () => void }) {
  return (
    <PeopleListModal
      visible={postKey !== null}
      title={strings.feed.likedBy}
      queryKey={`post-likers:${postKey ?? ''}`}
      load={() => getPostLikers(postKey ?? '')}
      emptyIcon="heart"
      emptyText={strings.feed.noLikes}
      signedOutText={strings.feed.signInToSeeLikes}
      onClose={onClose}
    />
  );
}

/** A list of members, each with a follow button, in a centered sheet. */
export function PeopleListModal({
  visible,
  title,
  queryKey,
  load,
  emptyIcon,
  emptyText,
  signedOutText,
  onClose,
  onChange,
}: {
  visible: boolean;
  title: string;
  queryKey: string;
  load: () => Promise<FollowMember[]>;
  emptyIcon: 'users' | 'heart';
  emptyText: string;
  signedOutText: string;
  onClose: () => void;
  onChange?: () => void;
}) {
  const router = useRouter();
  const { user } = useAuth();
  // The list last opened stays on screen while the sheet fades out, instead of flashing the empty state.
  const [shown, setShown] = useState<{ key: string; load: () => Promise<FollowMember[]>; title: string; emptyText: string } | null>(null);
  const [opens, setOpens] = useState(0);
  const [wasVisible, setWasVisible] = useState(false);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) setOpens((n) => n + 1);
  }
  if (visible && shown?.key !== queryKey) setShown({ key: queryKey, load, title, emptyText });
  // Every opening loads the list again, so follows changed elsewhere show up.
  const list = useQuery(`${shown?.key ?? ''}:${user?.id ?? ''}:${opens}`, () => shown!.load(), Boolean(shown && user));
  const rows = list.data ?? [];

  const open = (id: string) => {
    onClose();
    router.push(`/u/${id}`);
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel={strings.common.close}>
        <Pressable style={styles.sheet} onPress={() => undefined}>
          <View style={styles.head}>
            <Text variant="heading" style={styles.title}>
              {shown?.title ?? title}
            </Text>
            <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel={strings.common.close}>
              <Icon name="x" size={20} color={colors.textMuted} />
            </Pressable>
          </View>
          {!user ? (
            <Text tone="muted">{signedOutText}</Text>
          ) : list.loading && !list.data ? (
            <Skeleton height={160} />
          ) : rows.length === 0 ? (
            <EmptyState icon={emptyIcon} title={shown?.emptyText ?? emptyText} />
          ) : (
            <ScrollView style={styles.list} contentContainerStyle={styles.listContent}>
              {rows.map((m) => (
                <View key={m.id} style={styles.row}>
                  <Pressable onPress={() => open(m.id)} accessibilityRole="link" style={styles.person}>
                    <UserAvatar name={m.display_name} path={m.avatar_path} size={44} />
                    <View style={styles.flex}>
                      <Text variant="bodyStrong" numberOfLines={1}>
                        {m.display_name}
                      </Text>
                      <LevelMark points={m.points} pending={m.points_pending} guide={m.is_guide} />
                    </View>
                  </Pressable>
                  <FollowButton userId={m.id} following={m.is_following} onChange={(_, count) => count !== null && onChange?.()} />
                </View>
              ))}
            </ScrollView>
          )}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: colors.overlay,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.lg,
  },
  sheet: {
    width: '100%',
    maxWidth: 440,
    maxHeight: '80%',
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    padding: spacing.lg,
    gap: spacing.md,
  },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  title: {
    flex: 1,
  },
  list: {
    flexGrow: 0,
  },
  listContent: {
    gap: spacing.md,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  person: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  flex: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
});
