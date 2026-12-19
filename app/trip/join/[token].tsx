import Head from 'expo-router/head';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { SiteFooter } from '@/components/SiteFooter';
import { SiteHeader, SiteHeaderSpacer } from '@/components/SiteHeader';
import { Button, EmptyState, ErrorState, Icon, Notice, Skeleton, Text } from '@/components/ui';
import { UserAvatar } from '@/components/UserBadge';
import { useQuery } from '@/hooks/useQuery';
import { useAuth } from '@/lib/auth';
import { isSupabaseConfigured } from '@/lib/env';
import { signUpHref } from '@/lib/funnel';
import { firstName, tokenFromSegment, tripJoinPath } from '@/lib/invites';
import { getTripJoinPreview, joinTrip } from '@/lib/queries';
import { flagEmoji, formatTripDates, tripPlace } from '@/lib/social';
import { strings } from '@/lib/strings';
import { colors, radius, spacing } from '@/lib/theme';

function joinError(err: unknown): string {
  const message = err instanceof Error ? err.message : '';
  if (message.includes('too_many_trip_members')) return strings.tripJoin.full;
  if (message.includes('rate_limited')) return strings.tripJoin.rateLimited;
  if (message.includes('invite_used')) return strings.tripJoin.used;
  if (message.includes('not_found')) return strings.tripJoin.invalid;
  return strings.tripJoin.failed;
}

/**
 * Where a trip's invite link and personal email invites land: "<name> invited you on a trip to <place>".
 * Signed-out visitors see the trip and sign up first; joining is always a tap of the member.
 */
export default function TripJoinScreen() {
  const params = useLocalSearchParams<{ token: string }>();
  const token = tokenFromSegment(params.token);
  const router = useRouter();
  const { user, ready } = useAuth();
  const s = strings.tripJoin;

  const preview = useQuery(`trip-join:${token}:${user?.id ?? ''}`, () => getTripJoinPreview(token!), Boolean(token) && isSupabaseConfigured && ready);
  const trip = preview.data ?? null;
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const here = token ? tripJoinPath(token) : '/';
  const place = trip ? tripPlace(trip) : '';
  const name = trip ? firstName(trip.inviter_name) : '';
  const flag = trip ? flagEmoji(trip.country_code) : null;
  const onTrip = trip?.viewer_status === 'owner' || trip?.viewer_status === 'accepted';

  const join = async () => {
    if (!token) return;
    setJoining(true);
    setError(null);
    try {
      const tripId = await joinTrip(token);
      router.replace(`/trip/${tripId}`);
    } catch (err) {
      setError(joinError(err));
      setJoining(false);
    }
  };

  return (
    <View style={styles.root}>
      <Head>
        <title>{trip ? `${s.invited(name, place)} · Cosurfing` : `${s.title} · Cosurfing`}</title>
        <meta name="robots" content="noindex" />
      </Head>
      <SiteHeader back />
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <SiteHeaderSpacer />
        <View style={styles.page}>
          {!isSupabaseConfigured ? (
            <Notice tone="warning" body={strings.common.backendNotConfigured} />
          ) : !token ? (
            <EmptyState icon="link" title={s.invalid} actionLabel={s.home} onAction={() => router.replace('/')} />
          ) : preview.error && !trip ? (
            <ErrorState body={preview.error.message} onAction={() => void preview.refetch()} />
          ) : !ready || (preview.loading && !trip) ? (
            <Skeleton height={360} />
          ) : !trip ? (
            <EmptyState icon="link" title={s.invalid} actionLabel={s.home} onAction={() => router.replace('/')} />
          ) : (
            <View style={styles.card}>
              <View style={styles.inviter}>
                <UserAvatar name={trip.inviter_name} path={trip.inviter_avatar_path} size={44} />
                <Text variant="title" style={styles.shrink}>
                  {s.invited(name, place)}
                </Text>
              </View>

              <View style={styles.tripRow}>
                <View style={styles.flag}>
                  {flag ? <Text style={styles.flagText}>{flag}</Text> : <Icon name="globe" size={22} color={colors.textMuted} />}
                </View>
                <View style={styles.tripText}>
                  <Text variant="bodyStrong">{place}</Text>
                  <Text variant="small" tone="muted">
                    {formatTripDates(trip.starts_on, trip.ends_on)}
                  </Text>
                  <Text variant="small" tone="muted">
                    {s.going(trip.member_count)}
                  </Text>
                </View>
              </View>
              {trip.note ? <Text>{trip.note}</Text> : null}

              {onTrip ? (
                <>
                  <Notice tone="success" body={trip.viewer_status === 'owner' ? s.own : s.joined} />
                  <Button title={s.openTrip} icon="arrow-right" size="lg" fullWidth onPress={() => router.replace(`/trip/${trip.trip_id}`)} />
                </>
              ) : trip.used ? (
                <Notice tone="warning" body={s.used} />
              ) : !user ? (
                <>
                  <Text tone="muted">{s.hint}</Text>
                  <Button title={s.signUpToJoin} icon="user-plus" size="lg" fullWidth onPress={() => router.push(signUpHref(here))} />
                  <Button title={s.signIn} variant="ghost" onPress={() => router.push(signUpHref(here, 'login'))} />
                  <Text variant="caption" tone="muted" align="center">
                    {s.signedOutHint}
                  </Text>
                </>
              ) : (
                <>
                  <Text tone="muted">{s.hint}</Text>
                  <Button title={s.join} icon="check" size="lg" fullWidth loading={joining} onPress={() => void join()} />
                </>
              )}
              {error ? <Notice tone="warning" body={error} /> : null}
            </View>
          )}
        </View>
        <SiteFooter />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  scroll: {
    flexGrow: 1,
  },
  page: {
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.xxl,
    gap: spacing.lg,
  },
  card: {
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  inviter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  shrink: {
    flexShrink: 1,
  },
  tripRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.bgSubtle,
  },
  flag: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.bgMuted,
  },
  flagText: {
    fontSize: 24,
    lineHeight: 30,
  },
  tripText: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
});
