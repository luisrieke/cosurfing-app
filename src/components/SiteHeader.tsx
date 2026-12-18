import { Image } from "expo-image";
import { usePathname, useRouter } from "expo-router";
import { useState } from "react";
import { Platform, Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import {
  ActivityBubble,
  ActivityHeart,
} from "@/components/activity/ActivityHeart";
import {
  Button,
  Glass,
  Icon,
  type IconName,
  IconButton,
  Text,
} from "@/components/ui";
import { useBreakpoint } from "@/hooks/useBreakpoint";
import { useAuth } from "@/lib/auth";
import { signUpHref } from "@/lib/funnel";
import { confirmedPoints, levelFor } from "@/lib/levels";
import { avatarUrl } from "@/lib/storage";
import { strings } from "@/lib/strings";
import { colors, layout, radius, spacing } from "@/lib/theme";

const BAR_HEIGHT = 56;
const BAR_MARGIN = spacing.sm;

/** Height the floating header covers on web, where there is no top inset. */
export const SITE_HEADER_HEIGHT = BAR_HEIGHT + BAR_MARGIN * 2;

function useTopInset() {
  const insets = useSafeAreaInsets();
  return insets.top + (Platform.OS === "web" ? 0 : spacing.xs);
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
  const { user, profile } = useAuth();
  const narrow = width < (user ? 480 : 420);
  const points = profile?.points ?? 0;
  const pending = profile?.points_pending ?? 0;

  const [barLayout, setBarLayout] = useState<{
    x: number;
    y: number;
    height: number;
  } | null>(null);
  const [rightX, setRightX] = useState<number | null>(null);
  const [heartLayout, setHeartLayout] = useState<{
    x: number;
    width: number;
  } | null>(null);

  const goBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace("/");
  };

  return (
    <View
      pointerEvents="box-none"
      style={[styles.wrap, { paddingTop: top + BAR_MARGIN }]}
    >
      <Glass
        variant="strong"
        style={styles.bar}
        onLayout={(e) =>
          setBarLayout({
            x: e.nativeEvent.layout.x,
            y: e.nativeEvent.layout.y,
            height: e.nativeEvent.layout.height,
          })
        }
      >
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
          <Pressable
            onPress={() => router.push("/")}
            accessibilityRole="link"
            style={styles.brand}
          >
            <Image
              source={require("../../assets/logo-mark.png")}
              style={styles.logo}
              accessibilityIgnoresInvertColors
            />
            {!narrow ? <Text variant="heading">{strings.app.name}</Text> : null}
          </Pressable>
          {isDesktop ? (
            <View style={styles.nav}>
              <NavLink
                icon="map"
                label={strings.nav.map}
                active={pathname === "/"}
                onPress={() => router.push("/")}
              />
              <NavLink
                icon="bookmark"
                label={strings.nav.saved}
                active={pathname === "/saved"}
                onPress={() => router.push("/saved")}
              />
              <NavLink
                icon="list"
                label={strings.nav.cities}
                active={
                  pathname === "/cities" || pathname.startsWith("/rankings")
                }
                onPress={() => router.push("/cities")}
              />
              <NavLink
                icon="image"
                label={strings.nav.feed}
                active={pathname === "/feed"}
                onPress={() => router.push("/feed")}
              />
              <NavLink
                icon="plus-circle"
                label={strings.nav.suggest}
                active={pathname === "/suggest"}
                onPress={() => router.push("/suggest")}
              />
            </View>
          ) : null}
        </View>
        <View
          style={styles.right}
          onLayout={(e) => setRightX(e.nativeEvent.layout.x)}
        >
          {!isDesktop ? (
            <IconButton
              icon="plus-square"
              accessibilityLabel={strings.nav.suggest}
              onPress={() => router.push("/suggest")}
              size={40}
              background="transparent"
              style={styles.noBorder}
            />
          ) : null}
          {user ? (
            <ActivityHeart
              onLayout={(e) =>
                setHeartLayout({
                  x: e.nativeEvent.layout.x,
                  width: e.nativeEvent.layout.width,
                })
              }
            />
          ) : null}
          {user ? (
            <Pressable
              onPress={() => router.push("/account")}
              accessibilityRole="button"
              accessibilityLabel={strings.nav.account}
              style={({ pressed }) => [
                styles.accountPill,
                !isDesktop && styles.accountPillCompact,
                pressed && { backgroundColor: colors.glassStrong },
              ]}
            >
              <Icon name="award" size={16} color={colors.accent} />
              <Text variant="smallStrong">{points}</Text>
              {isDesktop ? (
                <>
                  <Text variant="small" tone="muted">
                    {levelFor(confirmedPoints(points, pending)).name}
                  </Text>
                  <View style={styles.avatar}>
                    {profile?.avatar_path ? (
                      <Image
                        source={{ uri: avatarUrl(profile.avatar_path) }}
                        style={styles.avatarImage}
                        contentFit="cover"
                      />
                    ) : (
                      <Icon name="user" size={14} color={colors.onAccent} />
                    )}
                  </View>
                </>
              ) : null}
            </Pressable>
          ) : (
            <>
              {isDesktop ? (
                <Button
                  title={strings.nav.logIn}
                  variant="ghost"
                  size="sm"
                  onPress={() => router.push(signUpHref(pathname, "login"))}
                />
              ) : null}
              <Button
                title={strings.nav.signUp}
                size="sm"
                onPress={() => router.push(signUpHref(pathname))}
              />
            </>
          )}
        </View>
      </Glass>
      {user ? (
        <ActivityBubble
          centerX={
            barLayout && rightX !== null && heartLayout
              ? barLayout.x + rightX + heartLayout.x + heartLayout.width / 2
              : null
          }
          top={(barLayout?.y ?? 0) + (barLayout?.height ?? BAR_HEIGHT) + 6}
        />
      ) : null}
    </View>
  );
}

function NavLink({
  icon,
  label,
  active,
  onPress,
}: {
  icon: IconName;
  label: string;
  active: boolean;
  onPress: () => void;
}) {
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
      <Icon
        name={icon}
        size={16}
        color={active ? colors.accent : colors.textMuted}
      />
      <Text variant="smallStrong" tone={active ? "default" : "muted"}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    alignItems: "center",
    paddingHorizontal: spacing.md,
    zIndex: 30,
  },
  bar: {
    width: "100%",
    maxWidth: layout.maxWideWidth,
    height: BAR_HEIGHT,
    borderRadius: radius.pill,
    paddingLeft: spacing.lg,
    paddingRight: spacing.sm,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  left: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  brand: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingVertical: spacing.sm,
  },
  logo: {
    width: 30,
    height: 30,
    borderRadius: 8,
  },
  nav: {
    flexDirection: "row",
    gap: spacing.xs,
    marginLeft: spacing.lg,
  },
  navLink: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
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
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  accountPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    height: 40,
    paddingLeft: spacing.md,
    paddingRight: 6,
    borderRadius: radius.pill,
    borderWidth: 1,
    minWidth: 40,
    justifyContent: "center",
    borderColor: colors.glassBorder,
  },
  accountPillCompact: {
    paddingRight: spacing.md,
  },
  avatar: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: colors.accent,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  avatarImage: {
    width: "100%",
    height: "100%",
  },
  noBorder: {
    borderWidth: 0,
  },
});
