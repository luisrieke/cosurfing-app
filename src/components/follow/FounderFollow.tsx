import { usePathname } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { UserAvatar } from '@/components/UserBadge';
import { Button, Card, Glass, Text } from '@/components/ui';
import { useQuery } from '@/hooks/useQuery';
import { useAuth } from '@/lib/auth';
import { FOUNDER_ID, FOUNDER_NAME, founderAsked, markFounderAsked } from '@/lib/founder';
import { getFollowInfo, getPublicProfile, setFollow } from '@/lib/queries';
import { strings } from '@/lib/strings';
import { TERMS_VERSION } from '@/lib/terms';
import { colors, layout, radius, spacing } from '@/lib/theme';

function useFounderAnswer(onDone?: (followed: boolean) => void) {
  const [busy, setBusy] = useState<'yes' | 'no' | null>(null);
  const answer = async (follow: boolean) => {
    setBusy(follow ? 'yes' : 'no');
    try {
      if (follow) await setFollow(FOUNDER_ID, true).catch(() => undefined);
      await markFounderAsked().catch(() => undefined);
    } finally {
      setBusy(null);
      onDone?.(follow);
    }
  };
  return { busy, answer };
}

/** Onboarding step: "Follow Luis, founder of Cosurfing?" */
export function FounderFollowCard({ onDone }: { onDone: (followed: boolean) => void }) {
  const founder = useQuery(`public-profile:${FOUNDER_ID}`, () => getPublicProfile(FOUNDER_ID));
  const { busy, answer } = useFounderAnswer(onDone);
  return (
    <Card style={styles.card}>
      <UserAvatar name={FOUNDER_NAME} path={founder.data?.avatar_path} size={88} />
      <View style={styles.cardText}>
        <Text variant="heading" style={styles.center}>
          {strings.founder.title}
        </Text>
        <Text tone="muted" style={styles.center}>
          {strings.founder.body}
        </Text>
      </View>
      <Button
        title={strings.founder.follow}
        icon="user-plus"
        size="lg"
        fullWidth
        loading={busy === 'yes'}
        disabled={busy !== null}
        onPress={() => void answer(true)}
      />
      <Button title={strings.founder.notNow} variant="ghost" disabled={busy !== null} onPress={() => void answer(false)} />
    </Card>
  );
}

/** Asks members who finished onboarding before the question existed, once. */
export function FounderFollowPrompt() {
  const pathname = usePathname();
  const insets = useSafeAreaInsets();
  const { ready, user, profile } = useAuth();
  const termsAccepted = (user?.user_metadata as { terms_version?: string } | undefined)?.terms_version === TERMS_VERSION;
  const eligible =
    ready &&
    Boolean(user) &&
    user?.id !== FOUNDER_ID &&
    Boolean(profile?.onboarded_at) &&
    !founderAsked(user) &&
    termsAccepted &&
    !pathname.startsWith('/auth') &&
    !pathname.startsWith('/welcome');
  const info = useQuery(`founder-follow:${user?.id ?? ''}`, () => getFollowInfo(FOUNDER_ID), eligible);
  const founder = useQuery(`public-profile:${FOUNDER_ID}`, () => getPublicProfile(FOUNDER_ID), eligible);
  const [hidden, setHidden] = useState(false);
  const { busy, answer } = useFounderAnswer(() => setHidden(true));
  const alreadyFollowing = Boolean(info.data?.is_following);

  useEffect(() => {
    if (eligible && alreadyFollowing) void markFounderAsked().catch(() => undefined);
  }, [eligible, alreadyFollowing]);

  if (!eligible || hidden || !info.data || alreadyFollowing) return null;

  return (
    <View pointerEvents="box-none" style={[styles.wrap, { paddingBottom: insets.bottom + spacing.md }]}>
      <Glass variant="ink" style={styles.banner}>
        <UserAvatar name={FOUNDER_NAME} path={founder.data?.avatar_path} size={40} />
        <View style={styles.text}>
          <Text variant="smallStrong" style={styles.light}>
            {strings.founder.title}
          </Text>
          <Text variant="caption" style={styles.lightMuted}>
            {strings.founder.body}
          </Text>
        </View>
        <View style={styles.actions}>
          <Button
            title={strings.founder.notNow}
            size="sm"
            variant="secondary"
            disabled={busy !== null}
            onPress={() => void answer(false)}
          />
          <Button
            title={strings.founder.followShort}
            icon="user-plus"
            size="sm"
            loading={busy === 'yes'}
            disabled={busy !== null}
            onPress={() => void answer(true)}
          />
        </View>
      </Glass>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.xl,
  },
  cardText: {
    gap: spacing.xs,
    alignItems: 'center',
  },
  center: {
    textAlign: 'center',
  },
  wrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    zIndex: 50,
  },
  banner: {
    width: '100%',
    maxWidth: layout.maxContentWidth,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.lg,
  },
  text: {
    flex: 1,
    minWidth: 180,
  },
  actions: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  light: {
    color: colors.onAccent,
  },
  lightMuted: {
    color: 'rgba(255,255,255,0.75)',
  },
});
