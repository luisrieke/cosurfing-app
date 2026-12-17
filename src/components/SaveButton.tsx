import { usePathname, useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, StyleSheet, type ViewStyle } from "react-native";
import Svg, { Path } from "react-native-svg";

import { SaveToCollectionSheet } from "@/components/SaveToCollectionSheet";
import { Text } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { signUpHref } from "@/lib/funnel";
import { strings } from "@/lib/strings";
import { colors, radius, spacing } from "@/lib/theme";

const BOOKMARK = "M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z";

export function BookmarkIcon({
  filled,
  size = 20,
  color = colors.text,
}: {
  filled: boolean;
  size?: number;
  color?: string;
}) {
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={filled ? color : "none"}
      stroke={color}
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <Path d={BOOKMARK} />
    </Svg>
  );
}

/**
 * Bookmark that saves a place to the signed-in member's list and then asks which collections it
 * should go in as well (tapping it on a saved place opens the same sheet, where it can be unsaved).
 * Signed-out visitors go to sign up and come back to the page they were on.
 */
export function SaveButton({
  placeId,
  placeName,
  label = false,
  size = 40,
  style,
}: {
  placeId: string;
  placeName: string;
  /** Show "Save" / "Saved" next to the icon. */
  label?: boolean;
  size?: number;
  style?: ViewStyle;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const { user, favoriteIds, toggleFavorite } = useAuth();
  const [sheetOpen, setSheetOpen] = useState(false);
  const saved = favoriteIds.has(placeId);
  const color = saved ? colors.accent : colors.text;

  const onPress = () => {
    if (!user) {
      router.push(signUpHref(pathname));
      return;
    }
    if (!saved) void toggleFavorite(placeId);
    setSheetOpen(true);
  };

  return (
    <>
      <Pressable
        onPress={(e) => {
          // Rows that hold the button are links themselves.
          e.stopPropagation?.();
          e.preventDefault?.();
          onPress();
        }}
        accessibilityRole="button"
        accessibilityState={{ selected: saved }}
        accessibilityLabel={
          saved
            ? strings.saved.manage(placeName)
            : strings.saved.save(placeName)
        }
        hitSlop={6}
        style={({ pressed, hovered }) => [
          styles.button,
          label ? styles.withLabel : { width: size, height: size },
          label && saved && styles.withLabelSaved,
          (pressed || hovered) && {
            backgroundColor: saved ? colors.successSoft : colors.bgMuted,
          },
          style,
        ]}
      >
        <BookmarkIcon
          filled={saved}
          size={label ? 16 : Math.round(size * 0.5)}
          color={color}
        />
        {label ? (
          <Text variant="smallStrong" style={{ color }}>
            {saved ? strings.place.favorited : strings.place.favorite}
          </Text>
        ) : null}
      </Pressable>
      {user ? (
        <SaveToCollectionSheet
          visible={sheetOpen}
          placeId={placeId}
          placeName={placeName}
          onClose={() => setSheetOpen(false)}
        />
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  button: {
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.pill,
  },
  withLabel: {
    flexDirection: "row",
    gap: 6,
    height: 40,
    paddingHorizontal: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  withLabelSaved: {
    borderColor: colors.accent,
    backgroundColor: colors.successSoft,
  },
});
