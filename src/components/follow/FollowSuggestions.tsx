import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { ProfileLink, UserAvatar } from '@/components/UserBadge';
import { Card, Text } from '@/components/ui';
import { useQuery } from '@/hooks/useQuery';
import { useAuth } from '@/lib/auth';
import { type FollowSuggestion, getFollowSuggestions } from '@/lib/queries';
import { strings } from '@/lib/strings';
import { spacing } from '@/lib/theme';

import { FollowButton } from './FollowButton';

function reasonLabel(s: FollowSuggestion): string {
  if (s.reason === 'follows_you') return strings.follow.followsYou;
  if (s.reason === 'friends') return strings.follow.followedByFriends(s.mutual_count);
  return strings.follow.activeMember;
}

/**
 * "People to follow": a horizontal row of members, people who follow you first, then friends of
 * friends, then active contributors. Members stay in the row after a tap (so it can be undone)
 * and are left out the next time it loads.
 */
export function FollowSuggestions({ onFollow }: { onFollow?: () => void }) {
  const { user } = useAuth();
  const suggestions = useQuery(`follow-suggestions:${user?.id ?? ''}`, () => getFollowSuggestions(15), Boolean(user));
  const [followed, setFollowed] = useState<Record<string, boolean>>({});
  const rows = suggestions.data ?? [];
  if (!user || rows.length === 0) return null;

  return (
    <View style={styles.root}>
      <Text variant="smallStrong" tone="muted">
        {strings.follow.suggestionsTitle}
      </Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
        {rows.map((s) => (
          <Card key={s.id} style={styles.card}>
            <ProfileLink userId={s.id}>
              <View style={styles.person}>
                <UserAvatar name={s.display_name} path={s.avatar_path} size={56} />
                <Text variant="smallStrong" numberOfLines={1} style={styles.center}>
                  {s.display_name}
                </Text>
                <Text variant="caption" tone="muted" numberOfLines={2} style={styles.center}>
                  {reasonLabel(s)}
                </Text>
              </View>
            </ProfileLink>
            <FollowButton
              userId={s.id}
              following={followed[s.id] ?? false}
              onChange={(next, count) => {
                setFollowed((f) => ({ ...f, [s.id]: next }));
                if (count !== null && next) onFollow?.();
              }}
              style={styles.button}
            />
          </Card>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    gap: spacing.sm,
  },
  row: {
    gap: spacing.md,
    paddingBottom: spacing.xs,
  },
  card: {
    width: 156,
    gap: spacing.md,
    alignItems: 'stretch',
  },
  person: {
    alignItems: 'center',
    gap: spacing.xs,
  },
  center: {
    textAlign: 'center',
  },
  button: {
    alignSelf: 'stretch',
  },
});
