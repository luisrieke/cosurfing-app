import { Image } from 'expo-image';
import Head from 'expo-router/head';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';

import { FollowButton } from '@/components/follow/FollowButton';
import { Heart } from '@/components/profile/PhotoPostViewer';
import { SiteHeader, SiteHeaderSpacer } from '@/components/SiteHeader';
import { UserAvatar } from '@/components/UserBadge';
import { EmptyState, ErrorState, Glass, Icon, Notice, Skeleton, Text } from '@/components/ui';
import { activityNames, type ActivityEvent, type ActivityGroup, groupActivity } from '@/lib/activity';
import { useActivity } from '@/lib/activityContext';
import { useAuth } from '@/lib/auth';
import { isSupabaseConfigured } from '@/lib/env';
import { formatTimeAgo } from '@/lib/format';
import { signUpHref } from '@/lib/funnel';
import { getActivity } from '@/lib/queries';
import { previewUrl } from '@/lib/storage';
import { strings } from '@/lib/strings';
import { colors, layout, radius, spacing } from '@/lib/theme';

export default function ActivityScreen() {
  const router = useRouter();
  const { user, ready } = useAuth();
  const { markSeen } = useActivity();
  const [events, setEvents] = useState<ActivityEvent[] | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const runId = useRef(0);
  const userId = user?.id ?? null;

  // Loads first, then marks everything seen, so this visit still shows what was new.
  const load = useCallback(async () => {
    if (!userId || !isSupabaseConfigured) return;
    const id = ++runId.current;
    try {
      const rows = await getActivity();
      if (id !== runId.current) return;
      setEvents(rows);
      setError(null);
      await markSeen();
    } catch (e) {
      if (id === runId.current) setError(e instanceof Error ? e : new Error(String(e)));
    }
  }, [userId, markSeen]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const refresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const sections = events ? groupActivity(events) : [];

  let content;
  if (!isSupabaseConfigured) {
    content = <Notice tone="warning" body={strings.common.backendNotConfigured} />;
  } else if (ready && !user) {
    content = (
      <EmptyState
        icon="heart"
        title={strings.activity.signedOut}
        actionLabel={strings.nav.signUp}
        onAction={() => router.push(signUpHref('/activity'))}
      />
    );
  } else if (error && !events) {
    content = <ErrorState body={error.message} onAction={() => void load()} />;
  } else if (!events) {
    content = (
      <View style={styles.skeletons}>
        <Skeleton height={56} />
        <Skeleton height={56} />
        <Skeleton height={56} />
      </View>
    );
  } else if (sections.length === 0) {
    content = (
      <EmptyState
        icon="heart"
        title={strings.activity.empty}
        body={strings.activity.emptyBody}
        actionLabel={strings.activity.emptyAction}
        onAction={() => router.push('/feed')}
      />
    );
  } else {
    content = sections.map((section) => (
      <View key={section.key} style={styles.section}>
        <Text variant="heading" style={styles.sectionTitle}>
          {strings.activity.sections[section.key]}
        </Text>
        <Glass variant="strong" style={styles.card}>
          {section.groups.map((g) => (
            <ActivityRow key={g.key} group={g} />
          ))}
        </Glass>
      </View>
    ));
  }

  return (
    <View style={styles.root}>
      <Head>
        <title>{strings.activity.metaTitle}</title>
        <meta name="robots" content="noindex" />
      </Head>
      <ScrollView
        contentContainerStyle={styles.scroll}
        refreshControl={user ? <RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} tintColor={colors.accent} /> : undefined}
      >
        <SiteHeaderSpacer />
        <View style={styles.page}>
          <View style={styles.titleBlock}>
            <Text variant="title">{strings.activity.title}</Text>
            <Text tone="muted">{strings.activity.intro}</Text>
          </View>
          {content}
        </View>
      </ScrollView>
      <SiteHeader back />
    </View>
  );
}

function ActivityRow({ group }: { group: ActivityGroup }) {
  const router = useRouter();
  const [first] = group.actors;
  const { names, others } = activityNames(group.actors);
  const isTrip = group.kind === 'trip_invite' || group.kind === 'trip_joined';
  const target = isTrip
    ? group.trip_id
      ? `/trip/${group.trip_id}`
      : null
    : group.place_slug
      ? `/place/${group.place_slug}`
      : group.retreat_slug
        ? `/retreat/${group.retreat_slug}`
        : null;
  const where = group.place_name ?? group.retreat_name;
  const isFollow = group.kind === 'follow';
  const action = isFollow
    ? strings.activity.startedFollowing
    : group.kind === 'trip_invite'
      ? strings.activity.invitedToTrip(group.trip_name)
      : group.kind === 'trip_joined'
        ? strings.activity.joinedTrip(group.trip_name)
        : `${group.kind === 'photo_like' ? strings.activity.likedPhoto : strings.activity.likedPost}${
            where ? strings.activity.at(where) : strings.activity.period
          }`;

  if (!first) return null;
  const open = () => {
    if (isFollow || !target) router.push(`/u/${first.id}`);
    else router.push(target as never);
  };

  return (
    <Pressable
      onPress={open}
      accessibilityRole="link"
      style={({ pressed, hovered }) => [
        styles.row,
        group.is_new && styles.rowNew,
        (pressed || hovered) && { backgroundColor: colors.glass },
      ]}
    >
      <Pressable onPress={() => router.push(`/u/${first.id}`)} accessibilityRole="link" accessibilityLabel={first.name}>
        <AvatarStack group={group} />
      </Pressable>
      <View style={styles.text}>
        <Text>
          {names.map((n, i) => (
            <Text key={`${n}-${i}`}>
              {i > 0 ? (others > 0 ? ', ' : strings.activity.and) : null}
              <Text variant="bodyStrong">{n}</Text>
            </Text>
          ))}
          {others > 0 ? (
            <Text>
              {strings.activity.and}
              <Text variant="bodyStrong">{strings.activity.others(others)}</Text>
            </Text>
          ) : null}
          {action}
          <Text variant="small" tone="faint">{`  ${formatTimeAgo(group.latest_at)}`}</Text>
        </Text>
      </View>
      {isFollow ? (
        <FollowButton userId={first.id} following={first.followed} followsYou />
      ) : isTrip ? (
        <View style={[styles.thumb, styles.thumbEmpty]}>
          <Icon name="globe" size={18} color={colors.accent} />
        </View>
      ) : group.thumb_path ? (
        <Image source={{ uri: previewUrl(group.thumb_path) }} style={styles.thumb} contentFit="cover" />
      ) : (
        <View style={[styles.thumb, styles.thumbEmpty]}>
          <Icon name="map-pin" size={18} color={colors.accent} />
        </View>
      )}
    </Pressable>
  );
}

function AvatarStack({ group }: { group: ActivityGroup }) {
  const [a, b] = group.actors;
  if (!a) return null;
  const liked = group.kind === 'post_like' || group.kind === 'photo_like';
  const badge = (
    <View style={[styles.badge, liked ? styles.badgeLike : styles.badgeFollow]}>
      {liked ? (
        <Heart filled size={10} fillColor={colors.onAccent} />
      ) : (
        <Icon name={group.kind === 'follow' ? 'user-plus' : 'map'} size={10} color={colors.onAccent} />
      )}
    </View>
  );
  if (!b) {
    return (
      <View style={styles.avatars}>
        <UserAvatar name={a.name} path={a.avatar_path} size={44} />
        {badge}
      </View>
    );
  }
  return (
    <View style={styles.avatars}>
      <View style={styles.avatarBack}>
        <UserAvatar name={b.name} path={b.avatar_path} size={32} />
      </View>
      <View style={styles.avatarFront}>
        <UserAvatar name={a.name} path={a.avatar_path} size={32} />
      </View>
      {badge}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  scroll: {
    paddingBottom: spacing.xxxl,
  },
  page: {
    width: '100%',
    maxWidth: layout.maxContentWidth,
    alignSelf: 'center',
    paddingHorizontal: spacing.lg,
    gap: spacing.lg,
  },
  titleBlock: {
    gap: spacing.xs,
    paddingTop: spacing.md,
  },
  skeletons: {
    gap: spacing.sm,
  },
  section: {
    gap: spacing.sm,
  },
  sectionTitle: {
    paddingHorizontal: spacing.xs,
  },
  card: {
    paddingVertical: spacing.xs,
    borderRadius: radius.lg,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  rowNew: {
    backgroundColor: colors.unseenSoft,
  },
  text: {
    flex: 1,
    minWidth: 0,
  },
  avatars: {
    width: 44,
    height: 44,
  },
  avatarBack: {
    position: 'absolute',
    top: 0,
    right: 0,
  },
  avatarFront: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    borderRadius: 18,
    borderWidth: 2,
    borderColor: colors.surface,
  },
  badge: {
    position: 'absolute',
    right: -3,
    bottom: -3,
    width: 18,
    height: 18,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: colors.surface,
  },
  badgeLike: {
    backgroundColor: colors.danger,
  },
  badgeFollow: {
    backgroundColor: colors.accent,
  },
  thumb: {
    width: 44,
    height: 44,
    borderRadius: radius.sm,
    backgroundColor: colors.bgMuted,
  },
  thumbEmpty: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
