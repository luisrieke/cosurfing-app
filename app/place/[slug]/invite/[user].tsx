import { Image } from 'expo-image';
import Head from 'expo-router/head';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ScrollView, StyleSheet, View } from 'react-native';

import { InviteToReview } from '@/components/place/InviteToReview';
import { ScoreBadge } from '@/components/ScoreBadge';
import { SiteFooter } from '@/components/SiteFooter';
import { SiteHeader, SiteHeaderSpacer } from '@/components/SiteHeader';
import { Button, CategoryBadge, EmptyState, ErrorState, Notice, Skeleton, Text } from '@/components/ui';
import { UserAvatar } from '@/components/UserBadge';
import { useQuery } from '@/hooks/useQuery';
import { useAuth } from '@/lib/auth';
import { isSupabaseConfigured } from '@/lib/env';
import { displayAddress } from '@/lib/format';
import { signUpHref } from '@/lib/funnel';
import { firstName, inviterFromSegment } from '@/lib/invites';
import { getMyReview, getPlaceBySlug, getPlacePhotos, getPublicProfile } from '@/lib/queries';
import { strings } from '@/lib/strings';
import { colors, radius, spacing } from '@/lib/theme';

/** Where a member's invite link lands: "<name> invited you to review <place>". */
export default function ReviewInviteScreen() {
  const params = useLocalSearchParams<{ slug: string; user: string }>();
  const slug = params.slug!;
  const inviterId = inviterFromSegment(params.user);
  const router = useRouter();
  const { user, ready } = useAuth();

  const placeQuery = useQuery(`place:${slug}`, () => getPlaceBySlug(slug), Boolean(slug) && isSupabaseConfigured);
  const place = placeQuery.data ?? null;
  const inviterQuery = useQuery(`public-profile:${inviterId}`, () => getPublicProfile(inviterId!), Boolean(inviterId) && isSupabaseConfigured);
  const photosQuery = useQuery(`photos:${place?.id}:invite`, () => getPlacePhotos(place!.id), Boolean(place));
  const mineQuery = useQuery(`my-review:${place?.id}:${user?.id}`, () => getMyReview(user!.id, place!.id), Boolean(place && user));

  const inviter = inviterQuery.data ?? null;
  const fullName = inviter?.display_name?.trim() || null;
  const name = fullName ? firstName(fullName) : null;
  const isOwnLink = Boolean(user && inviterId && user.id === inviterId);
  const reviewed = Boolean(mineQuery.data);
  const reviewHref = `/place/${slug}/review?src=invite`;
  const placeHref = `/place/${slug}` as const;
  const cover = photosQuery.data?.[0]?.full_url ?? place?.city.cover_url ?? null;

  const write = () => {
    if (user) router.push({ pathname: '/place/[slug]/review', params: { slug, src: 'invite' } });
    else router.push(signUpHref(reviewHref));
  };

  const loading = placeQuery.loading || (Boolean(inviterId) && inviterQuery.loading) || !ready;

  return (
    <View style={styles.root}>
      <Head>
        <title>{place ? `${strings.invite.title(name, place.name)} · Cosurfing` : 'Cosurfing'}</title>
        <meta name="robots" content="noindex" />
      </Head>
      <SiteHeader back />
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <SiteHeaderSpacer />
        <View style={styles.page}>
          {!isSupabaseConfigured ? (
            <Notice tone="warning" body={strings.common.backendNotConfigured} />
          ) : placeQuery.error ? (
            <ErrorState body={placeQuery.error.message} onAction={() => placeQuery.refetch()} />
          ) : loading ? (
            <Skeleton height={420} />
          ) : !place || place.status !== 'published' ? (
            <EmptyState icon="map-pin" title={strings.invite.notFound} actionLabel={strings.notFound.home} onAction={() => router.replace('/')} />
          ) : (
            <View style={styles.card}>
              {cover ? <Image source={{ uri: cover }} style={styles.cover} contentFit="cover" accessibilityIgnoresInvertColors /> : null}
              <View style={styles.body}>
                <View style={styles.inviter}>
                  {fullName ? <UserAvatar name={fullName} path={inviter?.avatar_path ?? null} size={44} /> : null}
                  <Text variant="title" style={styles.shrink}>
                    {strings.invite.title(name, place.name)}
                  </Text>
                </View>

                <View style={styles.placeRow}>
                  <View style={styles.placeText}>
                    <CategoryBadge category={place.category} subtype={place.subtype} />
                    <Text variant="bodyStrong">{place.name}</Text>
                    <Text variant="small" tone="muted">
                      {displayAddress(place) ?? place.city.name}
                    </Text>
                  </View>
                  <ScoreBadge score={place.work_score} size="sm" />
                </View>

                {isOwnLink ? (
                  <>
                    <Notice tone="info" title={strings.invite.ownLinkTitle} body={strings.invite.ownLinkBody} />
                    <InviteToReview slug={place.slug} placeId={place.id} placeName={place.name} inviterId={inviterId!} compact />
                  </>
                ) : reviewed ? (
                  <>
                    <Notice tone="success" body={strings.invite.alreadyReviewed} />
                    <Button title={strings.invite.editReview} icon="edit-3" variant="secondary" onPress={() => router.push(`/place/${slug}/review`)} />
                  </>
                ) : (
                  <>
                    <Text tone="muted">{strings.invite.body(name)}</Text>
                    <Text variant="caption" tone="muted">
                      {strings.invite.points}
                    </Text>
                    <Button title={strings.invite.cta} icon="star" size="lg" fullWidth onPress={write} />
                  </>
                )}
                <Button title={strings.invite.seePlace} variant="ghost" iconRight="arrow-right" onPress={() => router.push(placeHref)} />
              </View>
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
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    overflow: 'hidden',
  },
  cover: {
    width: '100%',
    aspectRatio: 16 / 9,
    backgroundColor: colors.bgMuted,
  },
  body: {
    gap: spacing.md,
    padding: spacing.lg,
  },
  inviter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  shrink: {
    flexShrink: 1,
  },
  placeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.bgSubtle,
  },
  placeText: {
    flex: 1,
    minWidth: 0,
    gap: 4,
    alignItems: 'flex-start',
  },
});
