import { Image } from 'expo-image';
import { usePathname, useRouter } from 'expo-router';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, Glass, Icon, IconButton, Text } from '@/components/ui';
import { useBreakpoint } from '@/hooks/useBreakpoint';
import { useMyProgress } from '@/hooks/useMyProgress';
import { useQuery } from '@/hooks/useQuery';
import { useAuth } from '@/lib/auth';
import { signUpHref } from '@/lib/funnel';
import { confirmedPoints, levelFor } from '@/lib/levels';
import { adminGetCounts } from '@/lib/queries';
import { avatarUrl } from '@/lib/storage';
import { strings } from '@/lib/strings';
import { colors, layout, radius, spacing } from '@/lib/theme';

const BAR_HEIGHT = 56;
const BAR_MARGIN = spacing.sm;

/** Height the floating header covers on web, where there is no top inset. */
export const SITE_HEADER_HEIGHT = BAR_HEIGHT + BAR_MARGIN * 2;

function useTopInset() {
  const insets = useSafeAreaInsets();
  return insets.top + (Platform.OS === 'web' ? 0 : spacing.xs);
}

/** Space the floating header covers; render it at the top of the content below the header. */
export function SiteHeaderSpacer() {
  const top = useTopInset();
  return <View style={{ height: top + BAR_HEIGHT + BAR_MARGIN * 2 }} />;
}

/**
 * Floating glass navigation for public pages. It overlays the content, so screens put a
 * `SiteHeaderSpacer` first in their scroll content. Signed-out visitors always see the sign-up button.
 */
export function SiteHeader({ back }: { back?: boolean }) {
  const router = useRouter();
  const pathname = usePathname();
  const top = useTopInset();
  const { isDesktop, width } = useBreakpoint();
  const { user, profile, isPlus, isAdmin } = useAuth();
  const counts = useQuery(`header-admin-counts:${user?.id}`, adminGetCounts, isAdmin);
  const narrow = width < (user ? 480 : 420);
  const points = profile?.points ?? 0;
  const pending = profile?.points_pending ?? 0;
  const openAdmin = (counts.data?.reports ?? 0) + (counts.data?.toVerify ?? 0) + (counts.data?.contributions ?? 0);
  const progress = useMyProgress();
  const streakWeeks = progress.data?.streak_weeks ?? 0;
  const streakActive = progress.data?.active_this_week ?? false;

  const goBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/');
  };

  return (
    <View pointerEvents="box-none" style={[styles.wrap, { paddingTop: top + BAR_MARGIN }]}>
      <Glass variant="strong" style={styles.bar}>
        <View style={styles.left}>
          {back && !isDesktop ? (
            <IconButton
              icon="arrow-left"
              accessibilityLabel={strings.common.back}
              onPress={goBack}
              size={40}
              background="transparent"
              style={styles.noBorder}
            />
          ) : null}
          <Pressable onPress={() => router.push('/')} accessibilityRole="link" style={styles.brand}>
            <Image source={require('../../assets/logo-mark.png')} style={styles.logo} accessibilityIgnoresInvertColors />
            {!narrow ? <Text variant="heading">{strings.app.name}</Text> : null}
          </Pressable>
          {isDesktop ? (
            <View style={styles.nav}>
              <NavLink label={strings.nav.map} active={pathname === '/'} onPress={() => router.push('/')} />
              <NavLink label={strings.nav.cities} active={pathname === '/cities' || pathname.startsWith('/rankings')} onPress={() => router.push('/cities')} />
              <NavLink label={strings.nav.suggest} active={pathname === '/suggest'} onPress={() => router.push('/suggest')} />
              <NavLink label={strings.nav.leaderboard} active={pathname === '/leaderboard'} onPress={() => router.push('/leaderboard')} />
              {!isPlus ? (
                <NavLink label={strings.nav.plus} active={pathname.startsWith('/plus')} onPress={() => router.push('/plus')} />
              ) : null}
            </View>
          ) : null}
        </View>
        <View style={styles.right}>
          {!isDesktop ? (
            <>
              <IconButton
                icon="list"
                accessibilityLabel={strings.nav.cities}
                onPress={() => router.push('/cities')}
                size={40}
                background="transparent"
                style={styles.noBorder}
              />
              <IconButton
                icon="plus-circle"
                accessibilityLabel={strings.nav.suggest}
                onPress={() => router.push('/suggest')}
                size={40}
                background="transparent"
                style={styles.noBorder}
              />
              <IconButton
                icon="trophy"
                accessibilityLabel={strings.nav.leaderboard}
                onPress={() => router.push('/leaderboard')}
                size={40}
                background="transparent"
                style={styles.noBorder}
              />
            </>
          ) : null}
          {user && isAdmin ? (
            <Pressable
              onPress={() => router.push('/admin')}
              accessibilityRole="button"
              accessibilityLabel={strings.nav.admin}
              style={({ pressed }) => [
                styles.adminPill,
                !isDesktop && styles.adminPillCompact,
                pressed && { opacity: 0.85 },
              ]}
            >
              <Icon name="shield" size={isDesktop ? 14 : 16} color={colors.onAccent} />
              {isDesktop ? (
                <Text variant="smallStrong" tone="inverse">
                  {strings.nav.admin}
                </Text>
              ) : null}
              {openAdmin > 0 ? (
                <View style={[styles.adminCount, !isDesktop && styles.adminCountBadge]}>
                  <Text variant="caption" style={{ color: colors.accent }}>
                    {openAdmin > 99 ? '99+' : openAdmin}
                  </Text>
                </View>
              ) : null}
            </Pressable>
          ) : null}
          {user ? (
            <Pressable
              onPress={() => router.push('/account')}
              accessibilityRole="button"
              accessibilityLabel={strings.nav.account}
              style={({ pressed }) => [styles.accountPill, pressed && { backgroundColor: colors.glassStrong }]}
            >
              {streakWeeks > 0 ? (
                <View style={styles.streak}>
                  <Icon name="flame" size={16} color={streakActive ? colors.streak : colors.textFaint} />
                  <Text variant="smallStrong" style={{ color: streakActive ? colors.streak : colors.textMuted }}>
                    {streakWeeks}
                  </Text>
                </View>
              ) : null}
              <Icon name="award" size={16} color={colors.accent} />
              <Text variant="smallStrong">{points}</Text>
              {isDesktop ? (
                <Text variant="small" tone="muted">
                  {levelFor(confirmedPoints(points, pending)).name}
                </Text>
              ) : null}
              <View style={styles.avatar}>
                {profile?.avatar_path ? (
                  <Image source={{ uri: avatarUrl(profile.avatar_path) }} style={styles.avatarImage} contentFit="cover" />
                ) : (
                  <Icon name="user" size={14} color={colors.onAccent} />
                )}
              </View>
            </Pressable>
          ) : (
            <>
              {isDesktop ? (
                <Button
                  title={strings.nav.logIn}
                  variant="ghost"
                  size="sm"
                  onPress={() => router.push(signUpHref(pathname, 'login'))}
                />
              ) : null}
              <Button title={strings.nav.signUp} size="sm" onPress={() => router.push(signUpHref(pathname))} />
            </>
          )}
        </View>
      </Glass>
    </View>
  );
}

function NavLink({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="link"
      style={({ pressed, hovered }) => [
        styles.navLink,
        (pressed || hovered) && { backgroundColor: colors.glass },
        active && styles.navLinkActive,
      ]}
    >
      <Text variant="smallStrong" tone={active ? 'default' : 'muted'}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    zIndex: 30,
  },
  bar: {
    width: '100%',
    maxWidth: layout.maxWideWidth,
    height: BAR_HEIGHT,
    borderRadius: radius.pill,
    paddingLeft: spacing.lg,
    paddingRight: spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  left: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  brand: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.sm,
  },
  logo: {
    width: 30,
    height: 30,
    borderRadius: 8,
  },
  nav: {
    flexDirection: 'row',
    gap: spacing.xs,
    marginLeft: spacing.lg,
  },
  navLink: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.pill,
  },
  navLinkActive: {
    backgroundColor: colors.accentSoft,
    borderWidth: 1,
    borderColor: colors.sunny,
    paddingHorizontal: spacing.md - 1,
    paddingVertical: spacing.sm - 1,
  },
  right: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  adminPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 36,
    paddingLeft: spacing.md,
    paddingRight: spacing.sm,
    borderRadius: radius.pill,
    backgroundColor: colors.accent,
  },
  adminCount: {
    minWidth: 18,
    height: 18,
    paddingHorizontal: 5,
    borderRadius: radius.pill,
    backgroundColor: colors.onAccent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  adminPillCompact: {
    width: 36,
    paddingLeft: 0,
    paddingRight: 0,
    justifyContent: 'center',
  },
  adminCountBadge: {
    position: 'absolute',
    top: -4,
    right: -6,
    borderWidth: 1.5,
    borderColor: colors.accent,
  },
  accountPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 40,
    paddingLeft: spacing.md,
    paddingRight: 6,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.glassBorder,
  },
  streak: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    marginRight: 2,
  },
  avatar: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  avatarImage: {
    width: '100%',
    height: '100%',
  },
  noBorder: {
    borderWidth: 0,
  },
});
