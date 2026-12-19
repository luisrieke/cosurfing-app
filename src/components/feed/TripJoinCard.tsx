import { useRouter } from "expo-router";
import { Pressable, StyleSheet, View } from "react-native";

import { ProfileLink, UserAvatar } from "@/components/UserBadge";
import { Card, Icon, Text } from "@/components/ui";
import { formatTimeAgo } from "@/lib/format";
import type { FeedPost } from "@/lib/queries";
import { flagEmoji, formatTripDates, tripPlace } from "@/lib/social";
import { strings } from "@/lib/strings";
import { colors, radius, spacing } from "@/lib/theme";

/** "Anna joined Luis's trip": a member accepted an invite onto a trip, in the "following" timeline. */
export function TripJoinCard({
  post,
  ownId,
}: {
  post: FeedPost;
  ownId: string | null;
}) {
  const router = useRouter();
  const member =
    post.author_id === ownId
      ? null
      : (post.author_name ?? strings.feed.anonymous);
  const owner = post.trip_owner_id === ownId ? null : post.trip_owner_name;
  const flag = flagEmoji(post.trip_country_code);
  const place = post.trip_name
    ? tripPlace({ name: post.trip_name, country_name: post.trip_country_name })
    : "";
  const open = () => {
    if (post.trip_id) router.push(`/trip/${post.trip_id}` as never);
  };

  return (
    <Card style={styles.card}>
      <View style={styles.head}>
        <View style={styles.avatars}>
          <ProfileLink userId={post.author_id}>
            <UserAvatar
              name={post.author_name ?? "?"}
              path={post.author_avatar_path}
              size={40}
            />
          </ProfileLink>
          <ProfileLink userId={post.trip_owner_id} style={styles.ownerAvatar}>
            <UserAvatar
              name={post.trip_owner_name ?? "?"}
              path={post.trip_owner_avatar_path}
              size={28}
            />
          </ProfileLink>
        </View>
        <Text variant="bodyStrong" style={styles.flex}>
          {strings.feed.joinedTrip(member, owner)}
        </Text>
        <Text variant="caption" tone="faint">
          {formatTimeAgo(post.posted_at)}
        </Text>
      </View>
      <Pressable
        onPress={open}
        accessibilityRole="link"
        accessibilityLabel={`${strings.feed.openTrip}: ${place}`}
        style={({ pressed }) => [styles.trip, pressed && { opacity: 0.75 }]}
      >
        <View style={styles.flag}>
          {flag ? (
            <Text style={styles.flagText}>{flag}</Text>
          ) : (
            <Icon name="globe" size={20} color={colors.textMuted} />
          )}
        </View>
        <View style={styles.flex}>
          <Text variant="bodyStrong" numberOfLines={1}>
            {place}
          </Text>
          {post.trip_starts_on ? (
            <Text variant="small" tone="muted">
              {formatTripDates(post.trip_starts_on, post.trip_ends_on)}
            </Text>
          ) : null}
        </View>
        <Icon name="chevron-right" size={18} color={colors.textFaint} />
      </Pressable>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: spacing.md,
  },
  head: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
  },
  avatars: {
    width: 56,
    height: 48,
  },
  ownerAvatar: {
    position: "absolute",
    right: 0,
    bottom: 0,
    borderRadius: radius.pill,
    borderWidth: 2,
    borderColor: colors.surface,
  },
  flex: {
    flex: 1,
    minWidth: 0,
  },
  trip: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.bgMuted,
  },
  flag: {
    width: 40,
    height: 40,
    borderRadius: radius.pill,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.surface,
  },
  flagText: {
    fontSize: 22,
    lineHeight: 28,
  },
});
