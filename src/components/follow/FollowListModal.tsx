import { useRouter } from 'expo-router';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { LevelMark, UserAvatar } from '@/components/UserBadge';
import { EmptyState, Icon, Skeleton, Text } from '@/components/ui';
import { useQuery } from '@/hooks/useQuery';
import { useAuth } from '@/lib/auth';
import { getFollows } from '@/lib/queries';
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
  const router = useRouter();
  const { user } = useAuth();
  const list = useQuery(`follows:${userId}:${kind ?? ''}:${user?.id ?? ''}`, () => getFollows(userId, kind ?? 'followers'), Boolean(kind && user));
  const rows = list.data ?? [];

  const open = (id: string) => {
    onClose();
    router.push(`/u/${id}`);
  };

  return (
    <Modal visible={kind !== null} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel={strings.common.close}>
        <Pressable style={styles.sheet} onPress={() => undefined}>
          <View style={styles.head}>
            <Text variant="heading" style={styles.title}>
              {kind === 'following' ? strings.follow.followingTitle : strings.follow.followersTitle}
            </Text>
            <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel={strings.common.close}>
              <Icon name="x" size={20} color={colors.textMuted} />
            </Pressable>
          </View>
          {!user ? (
            <Text tone="muted">{strings.follow.signInToSeeList}</Text>
          ) : list.loading && !list.data ? (
            <Skeleton height={160} />
          ) : rows.length === 0 ? (
            <EmptyState icon="users" title={kind === 'following' ? strings.follow.emptyFollowing : strings.follow.emptyFollowers} />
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
