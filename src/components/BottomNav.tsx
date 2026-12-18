import { type Href, usePathname, useRouter } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaInsetsContext, useSafeAreaInsets } from 'react-native-safe-area-context';

import { BookmarkIcon } from '@/components/SaveButton';
import { UserAvatar } from '@/components/UserBadge';
import { Glass, Icon, type IconName, Text } from '@/components/ui';
import { useBreakpoint } from '@/hooks/useBreakpoint';
import { useAuth } from '@/lib/auth';
import { signUpHref } from '@/lib/funnel';
import { strings } from '@/lib/strings';
import { colors, spacing } from '@/lib/theme';

const NAV_HEIGHT = 56;

/** Flows with their own navigation (admin, sign-in, onboarding) get the whole screen. */
const HIDDEN_PREFIXES = ['/admin', '/auth', '/welcome', '/waitlist', '/owner'];

function useShowBottomNav() {
  const pathname = usePathname();
  const { isDesktop } = useBreakpoint();
  return !isDesktop && !HIDDEN_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/**
 * Lays the screens out above the mobile tab bar, like Instagram's. Screens below it see no bottom
 * safe-area inset, because the bar already keeps clear of the home indicator.
 */
export function BottomNavFrame({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets();
  const show = useShowBottomNav();
  return (
    <View style={styles.frame}>
      <View style={styles.content}>
        {show ? (
          <SafeAreaInsetsContext.Provider value={{ ...insets, bottom: 0 }}>{children}</SafeAreaInsetsContext.Provider>
        ) : (
          children
        )}
      </View>
      {show ? <BottomNav bottomInset={insets.bottom} /> : null}
    </View>
  );
}

function BottomNav({ bottomInset }: { bottomInset: number }) {
  const router = useRouter();
  const pathname = usePathname();
  const { user, profile } = useAuth();
  const go = (href: Href, active: boolean) => {
    if (!active) router.push(href);
  };
  const ownProfile: Href | null = user ? `/u/${user.id}` : null;
  const profileActive = Boolean(ownProfile && (pathname === ownProfile || pathname.startsWith('/account')));
  const savedActive = pathname === '/saved';

  return (
    <Glass
      variant="strong"
      accessibilityRole="tablist"
      accessibilityLabel={strings.nav.mainNavigation}
      style={[styles.bar, { paddingBottom: bottomInset }]}
    >
      <Tab icon="map" label={strings.nav.map} active={pathname === '/' || pathname === '/map'} onPress={(a) => go('/', a)} />
      <Tab
        icon="list"
        label={strings.nav.cities}
        active={pathname === '/cities' || pathname.startsWith('/rankings')}
        onPress={(a) => go('/cities', a)}
      />
      <Tab icon="image" label={strings.nav.feed} active={pathname === '/feed'} onPress={(a) => go('/feed', a)} />
      <Tab
        label={strings.nav.saved}
        active={savedActive}
        onPress={(a) => go('/saved', a)}
        render={() => <BookmarkIcon filled={savedActive} size={22} color={savedActive ? colors.accent : colors.text} />}
      />
      <Tab
        label={user ? strings.nav.profile : strings.nav.signUp}
        active={profileActive}
        onPress={(a) => go(ownProfile ?? signUpHref(pathname), a)}
        render={() =>
          user ? (
            <View style={[styles.avatarRing, profileActive && styles.avatarRingActive]}>
              <UserAvatar name={profile?.display_name ?? ''} path={profile?.avatar_path} size={24} />
            </View>
          ) : (
            <Icon name="user" size={22} color={colors.text} />
          )
        }
      />
    </Glass>
  );
}

function Tab({
  icon,
  label,
  active,
  onPress,
  render,
}: {
  icon?: IconName;
  label: string;
  active: boolean;
  onPress: (active: boolean) => void;
  render?: () => ReactNode;
}) {
  return (
    <Pressable
      onPress={() => onPress(active)}
      accessibilityRole="tab"
      accessibilityState={{ selected: active }}
      accessibilityLabel={label}
      style={({ pressed }) => [styles.tab, pressed && { opacity: 0.6 }]}
    >
      {render ? render() : <Icon name={icon ?? 'circle'} size={22} color={active ? colors.accent : colors.text} />}
      <Text variant="caption" numberOfLines={1} style={[styles.label, active && styles.labelActive]}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  frame: {
    flex: 1,
  },
  content: {
    flex: 1,
  },
  bar: {
    flexDirection: 'row',
    borderRadius: 0,
    borderLeftWidth: 0,
    borderRightWidth: 0,
    borderBottomWidth: 0,
    zIndex: 50,
  },
  tab: {
    flex: 1,
    height: NAV_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    paddingHorizontal: spacing.xs,
  },
  label: {
    fontSize: 11,
    lineHeight: 14,
    color: colors.textMuted,
  },
  labelActive: {
    color: colors.accent,
    fontWeight: '600',
  },
  avatarRing: {
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: 'transparent',
    padding: 1,
  },
  avatarRingActive: {
    borderColor: colors.accent,
  },
});
