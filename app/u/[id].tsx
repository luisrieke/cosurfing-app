import Head from 'expo-router/head';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Linking, Platform, Pressable, StyleSheet, View } from 'react-native';

import { ActivityHeart } from '@/components/activity/ActivityHeart';
import { MakeGuideForm } from '@/components/admin/MakeGuideForm';
import { FollowButton } from '@/components/follow/FollowButton';
import { FollowListModal } from '@/components/follow/PeopleListModal';
import { BlockButton } from '@/components/BlockButton';
import { ImageViewer } from '@/components/ImageViewer';
import { CollectionHighlights, CollectionsTab } from '@/components/profile/CollectionsTab';
import { CheckInsList } from '@/components/profile/CheckInsList';
import { CollectionStory } from '@/components/profile/CollectionStory';
import { PhotoGrid } from '@/components/profile/PhotoGrid';
import { PhotoPostViewer } from '@/components/profile/PhotoPostViewer';
import { ScratchMapTab } from '@/components/profile/ScratchMapTab';
import { TravelsTab } from '@/components/profile/TravelsTab';
import { Stars } from '@/components/Reviews';
import { ReportButton } from '@/components/ReportButton';
import { LevelMark, UserAvatar } from '@/components/UserBadge';
import { type MapHandle, PlacesMap } from '@/components/map';
import {
  Badge,
  Button,
  CategoryBadge,
  EmptyState,
  Icon,
  type IconName,
  Notice,
  Screen,
  Skeleton,
  Text,
  TopBar,
} from '@/components/ui';
import { useBlocksVersion } from '@/hooks/useBlocksVersion';
import { useCollectionsVersion } from '@/hooks/useCollectionsVersion';
import { useQuery } from '@/hooks/useQuery';
import { useSlowConnection } from '@/hooks/useSlowConnection';
import { useAuth } from '@/lib/auth';
import { localIsoDate } from '@/lib/retreats';
import { formatDate } from '@/lib/format';
import { signUpHref } from '@/lib/funnel';
import {
  adminRemoveLocalGuide,
  getFollowInfo,
  getProfileCheckIns,
  getProfilePhotos,
  getProfilePlaces,
  getProfileReviews,
  getProfileTrips,
  getPublicProfile,
  getScratchPoints,
  getUserCollections,
  isUserBlocked,
  setPhotoLike,
  setUserBlock,
  unlockReview,
} from '@/lib/queries';
import { shareLink, siteLink } from '@/lib/share';
import { cellsOfPoints, formatPercent, scratchStats } from '@/lib/scratchMap';
import { compactCount, formatTripDates, tripPlace, visibleProfileLinks } from '@/lib/social';
import { avatarUrl, signedPhotoUrls, signedTripPhotoUrls } from '@/lib/storage';
import { strings } from '@/lib/strings';
import { colors, radius, spacing } from '@/lib/theme';
import type { PlaceCategory, ProfileGridPhoto, ProfileLinkKey, ProfilePhotoRow } from '@/lib/types';

type Tab = 'photos' | 'world' | 'travels' | 'collections' | 'places' | 'reviews';

const TABS: { key: Tab; icon: IconName; label: string }[] = [
  { key: 'photos', icon: 'grid', label: strings.profile.tabPhotos },
  { key: 'world', icon: 'map', label: strings.scratch.tab },
  { key: 'travels', icon: 'globe', label: strings.profile.tabTravels },
  { key: 'collections', icon: 'bookmark', label: strings.profile.tabCollections },
  { key: 'places', icon: 'map-pin', label: strings.profile.tabPlaces },
  { key: 'reviews', icon: 'star', label: strings.profile.tabReviews },
];

const LINK_ICONS: Record<ProfileLinkKey, IconName> = {
  instagram: 'instagram',
  tiktok: 'music',
  youtube: 'youtube',
  linkedin: 'linkedin',
  x: 'twitter',
  website: 'link',
};

function isTab(value: unknown): value is Tab {
  return typeof value === 'string' && TABS.some((t) => t.key === value);
}

export default function ProfileRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const userId = typeof id === 'string' ? id : '';
  return <ProfileScreen userId={userId} />;
}

function Stat({ value, label, onPress }: { value: number; label: string; onPress?: () => void }) {
  return (
    <Pressable onPress={onPress} disabled={!onPress} style={styles.stat} accessibilityRole={onPress ? 'button' : undefined}>
      <Text variant="heading">{compactCount(value)}</Text>
      <Text variant="caption" tone="muted">
        {label}
      </Text>
    </Pressable>
  );
}

function ProfileScreen({ userId }: { userId: string }) {
  const router = useRouter();
  const params = useLocalSearchParams<{ tab?: string; list?: string }>();
  const tab: Tab = isTab(params.tab) ? params.tab : 'photos';
  const setTab = (next: Tab) => router.setParams({ tab: next === 'photos' ? undefined : next });

  const { user, isAdmin } = useAuth();
  const viewer = user?.id ?? '';
  const profile = useQuery(`profile:${userId}:${viewer}`, () => getPublicProfile(userId), Boolean(userId));
  const places = useQuery(`profile-places:${userId}:${viewer}`, () => getProfilePlaces(userId), Boolean(userId));
  const reviews = useQuery(`profile-reviews:${userId}:${viewer}`, () => getProfileReviews(userId), Boolean(userId));
  const photos = useQuery(`profile-photos:${userId}:${viewer}`, () => getProfilePhotos(userId), Boolean(userId));
  const checkIns = useQuery(`profile-check-ins:${userId}:${viewer}`, () => getProfileCheckIns(userId), Boolean(userId && user));
  const trips = useQuery(`profile-trips:${userId}:${viewer}`, () => getProfileTrips(userId), Boolean(userId && user));
  const scratch = useQuery(`profile-scratch:${userId}:${viewer}`, () => getScratchPoints(userId), Boolean(userId));
  const blocked = useQuery(
    `profile-blocked:${userId}:${viewer}:${useBlocksVersion()}`,
    () => isUserBlocked(viewer, userId),
    Boolean(userId && viewer && viewer !== userId),
  );
  const [unblocking, setUnblocking] = useState(false);
  const [unblockFailed, setUnblockFailed] = useState(false);
  const refetchTrips = trips.refetch;
  const ownProfile = Boolean(viewer) && viewer === userId;
  // Coming back from a trip page or the editor: show the new photos and details without a spinner.
  useFocusEffect(
    useCallback(() => {
      if (ownProfile) void refetchTrips(true);
    }, [ownProfile, refetchTrips]),
  );
  const collectionsVersion = useCollectionsVersion();
  const collections = useQuery(
    `profile-collections:${userId}:${viewer}:${collectionsVersion}`,
    () => getUserCollections(userId),
    Boolean(userId),
  );
  const follow = useQuery(`profile-follow:${userId}:${viewer}`, () => getFollowInfo(userId), Boolean(userId));
  const [followList, setFollowList] = useState<'followers' | 'following' | null>(
    params.list === 'followers' || params.list === 'following' ? params.list : null,
  );
  const photoRows = useMemo(() => photos.data ?? [], [photos.data]);
  const slow = useSlowConnection();
  // Public previews are 24px placeholders. Full files live in a private bucket, so the grid
  // signs them after the blur is on screen and skips them on a slow connection.
  const fullPhotos = useQuery(
    `profile-photo-full:${userId}:${viewer}:${photoRows.map((p) => p.id).join(',')}`,
    () => signedPhotoUrls(photoRows.map((p) => p.full_path)),
    photoRows.length > 0 && !slow,
  );
  // Trip photos join the grid for signed-in visitors (trips are members-only), newest first.
  // On shared trips only the photos this member added count as theirs.
  const gridPhotos = useMemo<ProfileGridPhoto[]>(() => {
    const tripPhotos = (trips.data ?? []).flatMap((t) =>
      (t.photos ?? []).filter((p) => (p.user_id ?? t.user_id) === userId).map((p) => ({
        kind: 'trip' as const,
        id: p.id,
        trip_id: t.id,
        trip_label: tripPlace(t),
        trip_dates: formatTripDates(t.starts_on, t.ends_on),
        path: p.path,
        thumb_path: p.thumb_path,
        created_at: p.created_at ?? t.starts_on,
      })),
    );
    const placePhotos = photoRows.map((p) => ({ kind: 'place' as const, ...p }));
    if (tripPhotos.length === 0) return placePhotos;
    return [...placePhotos, ...tripPhotos].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  }, [photoRows, trips.data, userId]);
  const tripPhotoCount = gridPhotos.length - photoRows.length;
  const tripThumbPaths = gridPhotos.flatMap((p) => (p.kind === 'trip' ? [p.thumb_path] : []));
  // Same key as the Travels tab, so both share the signed thumbnails.
  const tripThumbs = useQuery(
    `trip-thumbs:${tripThumbPaths.join(',')}`,
    () => signedTripPhotoUrls(tripThumbPaths),
    Boolean(user) && tripThumbPaths.length > 0,
  );
  const mapRef = useRef<MapHandle>(null);
  const [revoking, setRevoking] = useState(false);
  const [composingGuide, setComposingGuide] = useState(false);
  const [guideNote, setGuideNote] = useState<string | null>(null);
  const [unlocking, setUnlocking] = useState<string | null>(null);
  const [avatarOpen, setAvatarOpen] = useState(false);
  const [openPhoto, setOpenPhoto] = useState<number | null>(null);
  const openedPhoto = openPhoto !== null ? gridPhotos[openPhoto] : undefined;
  const openTripPath = openedPhoto?.kind === 'trip' ? openedPhoto.path : '';
  const tripFull = useQuery(`trip-photo-full:${openTripPath}`, () => signedTripPhotoUrls([openTripPath]), Boolean(openTripPath));
  const tripUrls = useMemo(
    () => new Map([...(tripThumbs.data ?? []), ...(tripFull.data ?? [])]),
    [tripThumbs.data, tripFull.data],
  );
  const [likes, setLikes] = useState<Record<string, { liked: boolean; count: number }>>({});
  const [shareNote, setShareNote] = useState<string | null>(null);
  const [story, setStory] = useState<string | null>(null);

  const markers = useMemo(
    () =>
      (places.data ?? []).map((p) => ({
        id: p.id,
        lat: Number(p.lat),
        lng: Number(p.lng),
        category: p.category,
        name: p.name,
      })),
    [places.data],
  );
  const center = markers[0] ? { lat: markers[0].lat, lng: markers[0].lng } : { lat: 48.5, lng: 10 };

  useEffect(() => {
    if (tab !== 'places' || markers.length === 0) return;
    const timer = setTimeout(() => mapRef.current?.fitMarkers({ top: 32, right: 32, bottom: 32, left: 32 }), 400);
    return () => clearTimeout(timer);
  }, [markers, tab]);

  const back = () => (router.canGoBack() ? router.back() : router.replace('/'));

  if (!userId) {
    return (
      <Screen>
        <TopBar title={strings.profile.title} onBack={back} />
        <EmptyState icon="user" title={strings.profile.notFound} />
      </Screen>
    );
  }
  if (profile.loading && !profile.data) {
    return (
      <Screen>
        <TopBar title={strings.profile.title} onBack={back} />
        <Skeleton height={160} />
        <Skeleton height={320} />
      </Screen>
    );
  }
  if (profile.error) {
    return (
      <Screen>
        <TopBar title={strings.profile.title} onBack={back} />
        <Notice tone="danger" body={profile.error.message} />
      </Screen>
    );
  }
  if (!profile.data) {
    return (
      <Screen>
        <TopBar title={strings.profile.title} onBack={back} />
        <EmptyState icon="user" title={strings.profile.notFound} actionLabel={strings.notFound.home} onAction={() => router.replace('/')} />
      </Screen>
    );
  }

  const person = profile.data;
  const own = user?.id === person.id;
  const links = visibleProfileLinks(person.links);
  const collectionRows = collections.data ?? [];
  const seen = scratch.data ? formatPercent(scratchStats(cellsOfPoints(scratch.data)).percent) : null;

  if (blocked.data && !own) {
    const unblock = async () => {
      setUnblocking(true);
      setUnblockFailed(false);
      try {
        await setUserBlock(person.id, false);
        await follow.refetch();
      } catch {
        setUnblockFailed(true);
      } finally {
        setUnblocking(false);
      }
    };
    return (
      <Screen>
        <TopBar title={person.display_name} onBack={back} />
        <Notice tone="info" title={strings.blocks.blockedTitle(person.display_name)} body={strings.blocks.blockedBody}>
          <Button title={strings.blocks.unblock} variant="secondary" size="sm" loading={unblocking} onPress={() => void unblock()} style={styles.selfStart} />
        </Notice>
        {unblockFailed ? <Notice tone="danger" body={strings.blocks.failed} /> : null}
        <ReportButton type="profile" id={person.id} label />
      </Screen>
    );
  }

  const removeGuide = () => {
    const run = async () => {
      setRevoking(true);
      try {
        await adminRemoveLocalGuide(person.id);
        setGuideNote(null);
        await profile.refetch();
      } finally {
        setRevoking(false);
      }
    };
    const question = strings.admin.members.removeConfirm(person.display_name);
    if (Platform.OS === 'web') {
      if (window.confirm(question)) void run();
      return;
    }
    Alert.alert(question, undefined, [
      { text: strings.common.cancel, style: 'cancel' },
      { text: strings.profile.removeGuide, style: 'destructive', onPress: () => void run() },
    ]);
  };

  const unlock = async (reviewId: string) => {
    setUnlocking(reviewId);
    try {
      await unlockReview(reviewId);
      await reviews.refetch();
    } finally {
      setUnlocking(null);
    }
  };

  const like = async (photo: ProfilePhotoRow, liked: boolean) => {
    if (!user) {
      setOpenPhoto(null);
      router.push(signUpHref(`/u/${userId}`));
      return;
    }
    const before = likes[photo.id] ?? { liked: photo.liked, count: photo.like_count };
    if (before.liked === liked) return;
    setLikes((l) => ({ ...l, [photo.id]: { liked, count: Math.max(0, before.count + (liked ? 1 : -1)) } }));
    try {
      const result = await setPhotoLike(photo.id, liked);
      setLikes((l) => ({ ...l, [photo.id]: { liked: result.liked, count: result.like_count } }));
    } catch {
      setLikes((l) => ({ ...l, [photo.id]: before }));
    }
  };

  const shareProfile = async () => {
    const result = await shareLink(siteLink(`/u/${person.id}`), person.display_name, strings.profile.profileShareText(person.display_name));
    if (result === 'shared') return;
    setShareNote(result === 'copied' ? strings.profile.linkCopied : strings.profile.shareFailed);
    setTimeout(() => setShareNote(null), 2000);
  };

  const followInfo = follow.data ?? { follower_count: 0, following_count: 0, is_following: false, follows_you: false };

  const totalLikes =
    person.like_count +
    Object.entries(likes).reduce((sum, [id, s]) => {
      const p = photoRows.find((r) => r.id === id);
      return p ? sum + (s.count - p.like_count) : sum;
    }, 0);

  return (
    <Screen>
      <Head>
        <title>{`${person.display_name} · Cosurfing`}</title>
        {person.bio ? <meta name="description" content={person.bio} /> : null}
      </Head>
      <TopBar title={person.display_name} onBack={back} right={own ? <ActivityHeart /> : undefined} />

      <View style={styles.header}>
        <View style={styles.identity}>
          <Pressable
            onPress={() => setAvatarOpen(true)}
            disabled={!person.avatar_path}
            accessibilityRole="imagebutton"
            accessibilityLabel={strings.profile.openAvatar}
            style={styles.avatarRing}
          >
            <UserAvatar name={person.display_name} path={person.avatar_path} size={88} />
          </Pressable>
          <View style={styles.stats}>
            <Stat value={person.photo_count + tripPhotoCount} label={strings.profile.statPhotos} onPress={() => setTab('photos')} />
            <Stat value={followInfo.follower_count} label={strings.follow.followers} onPress={() => setFollowList('followers')} />
            <Stat value={followInfo.following_count} label={strings.follow.followingStat} onPress={() => setFollowList('following')} />
            <Stat value={person.country_count} label={strings.profile.statCountries} onPress={() => setTab('travels')} />
          </View>
        </View>

        <View style={styles.about}>
          <Text variant="heading">{person.display_name}</Text>
          <View style={styles.inline}>
            <LevelMark points={person.points} pending={person.points_pending} guide={person.is_guide} />
            {followInfo.follows_you && !own ? <Badge label={strings.follow.followsYou} tone="neutral" icon="user-check" /> : null}
            {person.first_review_count > 0 ? (
              <Badge label={strings.profile.firstReviews(person.first_review_count)} tone="warning" icon="flag" />
            ) : null}
          </View>
          {person.bio ? <Text style={styles.bio}>{person.bio}</Text> : null}
          {seen ? (
            <Pressable onPress={() => setTab('world')} accessibilityRole="button" style={styles.meta}>
              <Icon name="globe" size={14} color={colors.text} />
              <Text variant="smallStrong">{strings.scratch.seen(seen)}</Text>
            </Pressable>
          ) : null}
          <View style={styles.inline}>
            {person.home_city_name && person.home_city_slug ? (
              <Pressable onPress={() => router.push(`/${person.home_city_slug}`)} accessibilityRole="link" style={styles.meta}>
                <Icon name="home" size={14} color={colors.textMuted} />
                <Text variant="small" tone="muted">
                  {strings.profile.livesIn(person.home_city_name)}
                </Text>
              </Pressable>
            ) : null}
            {person.relationship_status ? (
              <View style={styles.meta}>
                <Icon name="heart" size={14} color={colors.textMuted} />
                <Text variant="small" tone="muted">
                  {strings.relationship[person.relationship_status]}
                </Text>
              </View>
            ) : null}
            {totalLikes > 0 ? (
              <View style={styles.meta}>
                <Icon name="thumbs-up" size={14} color={colors.textMuted} />
                <Text variant="small" tone="muted">
                  {strings.profile.likes(totalLikes)}
                </Text>
              </View>
            ) : null}
            {person.joined_at ? (
              <View style={styles.meta}>
                <Icon name="calendar" size={14} color={colors.textMuted} />
                <Text variant="small" tone="muted">
                  {strings.profile.joined(formatDate(person.joined_at))}
                </Text>
              </View>
            ) : null}
          </View>
          {links.length > 0 ? (
            <View style={styles.inline}>
              {links.map((l) => (
                <Pressable
                  key={l.key}
                  onPress={() => void Linking.openURL(l.url)}
                  accessibilityRole="link"
                  accessibilityLabel={`${strings.profileLinks[l.key]}: ${l.label}`}
                  style={({ pressed }) => [styles.link, pressed && styles.linkPressed]}
                >
                  <Icon name={LINK_ICONS[l.key]} size={14} color={colors.accent} />
                  <Text variant="smallStrong" tone="accent" numberOfLines={1} style={styles.linkText}>
                    {l.key === 'website' ? l.label : `${strings.profileLinks[l.key]} ${l.label}`}
                  </Text>
                </Pressable>
              ))}
            </View>
          ) : null}
        </View>

        <View style={styles.actions}>
          {!own ? (
            <FollowButton
              userId={person.id}
              following={followInfo.is_following}
              followsYou={followInfo.follows_you}
              onChange={(following, count) =>
                follow.setData((prev) => {
                  const base = prev ?? followInfo;
                  const delta = following === base.is_following ? 0 : following ? 1 : -1;
                  return { ...base, is_following: following, follower_count: count ?? Math.max(0, base.follower_count + delta) };
                })
              }
              style={styles.action}
            />
          ) : null}
          {own ? (
            <Button title={strings.profile.editProfile} variant="secondary" size="sm" onPress={() => router.push('/account/profile')} style={styles.action} />
          ) : null}
          <Button
            title={shareNote ?? strings.profile.shareProfile}
            icon={shareNote === strings.profile.linkCopied ? 'check' : 'share'}
            variant="secondary"
            size="sm"
            onPress={() => void shareProfile()}
            style={styles.action}
          />
          {!own ? <ReportButton type="profile" id={person.id} /> : null}
          {!own ? <BlockButton userId={person.id} name={person.display_name} /> : null}
        </View>
        {guideNote ? <Notice tone="success" body={guideNote} /> : null}
        {isAdmin && !own ? (
          composingGuide ? (
            <MakeGuideForm
              userId={person.id}
              onDone={() => {
                setComposingGuide(false);
                setGuideNote(strings.admin.members.done(person.display_name));
                void profile.refetch();
              }}
              onCancel={() => setComposingGuide(false)}
            />
          ) : person.is_guide ? (
            <Button
              title={strings.profile.removeGuide}
              icon="x"
              variant="ghost"
              size="sm"
              loading={revoking}
              onPress={removeGuide}
              style={styles.selfStart}
            />
          ) : (
            <Button
              title={strings.admin.members.makeGuide}
              icon="award"
              size="sm"
              onPress={() => {
                setGuideNote(null);
                setComposingGuide(true);
              }}
              style={styles.selfStart}
            />
          )
        ) : null}

        <CollectionHighlights collections={collectionRows} onOpen={setStory} />
      </View>

      <FollowListModal userId={person.id} kind={followList} onClose={() => setFollowList(null)} onChange={() => void follow.refetch()} />

      <ImageViewer uri={avatarOpen && person.avatar_path ? avatarUrl(person.avatar_path) : null} onClose={() => setAvatarOpen(false)} />

      <View style={styles.tabs} accessibilityRole="tablist">
        {TABS.map((t) => {
          const active = t.key === tab;
          return (
            <Pressable
              key={t.key}
              onPress={() => setTab(t.key)}
              style={[styles.tab, active && styles.tabActive]}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              accessibilityLabel={t.label}
            >
              <Icon name={t.icon} size={20} color={active ? colors.text : colors.textFaint} />
              <Text variant="caption" style={{ color: active ? colors.text : colors.textFaint }} numberOfLines={1}>
                {t.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {tab === 'photos' ? (
        photos.loading && !photos.data ? (
          <Skeleton height={240} />
        ) : gridPhotos.length === 0 ? (
          <View style={styles.empty}>
            <Icon name="camera" size={22} color={colors.textMuted} />
            <Text tone="muted">{strings.profile.emptyPhotos}</Text>
          </View>
        ) : (
          <PhotoGrid
            photos={gridPhotos}
            fullUrls={fullPhotos.data}
            tripThumbs={tripThumbs.data}
            likes={likes}
            own={own}
            onOpen={setOpenPhoto}
          />
        )
      ) : null}

      {tab === 'world' ? (
        <ScratchMapTab
          points={scratch.data ?? null}
          loading={scratch.loading}
          own={own}
          name={person.display_name}
        />
      ) : null}

      {tab === 'travels' ? (
        trips.loading && !trips.data ? (
          <Skeleton height={160} />
        ) : (
          <TravelsTab
            trips={trips.data ?? []}
            profileId={userId}
            own={own}
            signedIn={Boolean(user)}
            onAdd={() => router.push('/account/trips?new=1')}
            onEdit={() => router.push('/account/trips')}
            onSignUp={() => router.push(signUpHref(`/u/${userId}?tab=travels`))}
            onTripsChanged={() => void refetchTrips(true)}
          />
        )
      ) : null}
      {tab === 'travels' && user ? <CheckInsList items={checkIns.data ?? []} today={localIsoDate(new Date())} /> : null}

      {tab === 'collections' ? (
        collections.loading && !collections.data ? (
          <Skeleton height={160} />
        ) : (
          <CollectionsTab collections={collectionRows} own={own} ownerName={person.display_name} />
        )
      ) : null}

      {tab === 'places' ? (
        <View style={styles.list}>
          {places.loading && !places.data ? (
            <Skeleton height={280} />
          ) : markers.length === 0 ? (
            <Text tone="muted">{strings.profile.emptyPlaces}</Text>
          ) : (
            <PlacesMap
              ref={mapRef}
              center={center}
              zoom={markers.length === 1 ? 13 : 4}
              markers={markers}
              selectedId={null}
              onSelect={(placeId) => {
                const place = (places.data ?? []).find((p) => p.id === placeId);
                if (place) router.push(`/place/${place.slug}`);
              }}
              userLocation={null}
              showControls
              style={styles.map}
            />
          )}
          {(places.data ?? []).map((p) => (
            <Pressable key={p.id} style={styles.row} onPress={() => router.push(`/place/${p.slug}`)} accessibilityRole="link">
              <View style={styles.rowText}>
                <Text variant="bodyStrong">{p.name}</Text>
                <View style={styles.inline}>
                  {p.rating ? <Stars value={p.rating} size={12} /> : null}
                  {own && p.review_status === 'pending' ? <Badge label={strings.account.underReview} tone="warning" /> : null}
                  {own && p.review_status === 'rejected' ? <Badge label={strings.account.notAccepted} tone="danger" /> : null}
                </View>
              </View>
              <CategoryBadge category={p.category as PlaceCategory} />
            </Pressable>
          ))}
        </View>
      ) : null}

      {tab === 'reviews' ? (
        reviews.loading && !reviews.data ? (
          <Skeleton height={80} />
        ) : (reviews.data ?? []).length === 0 ? (
          <Text tone="muted">{strings.profile.emptyReviews}</Text>
        ) : (
          <View style={styles.list}>
            {(reviews.data ?? []).map((r) => (
              <View key={r.id} style={styles.review}>
                <Pressable onPress={() => router.push(`/place/${r.place_slug}`)} accessibilityRole="link" style={styles.reviewHead}>
                  <Text variant="bodyStrong" style={styles.flex}>
                    {r.place_name}
                  </Text>
                  <Text variant="caption" tone="faint">
                    {formatDate(r.created_at)}
                  </Text>
                </Pressable>
                <View style={styles.inline}>
                  <Stars value={r.rating} size={14} />
                  {r.is_first && r.status === 'visible' ? <Badge label={strings.review.firstBadge} tone="warning" icon="flag" /> : null}
                  {own && r.status === 'pending' ? <Badge label={strings.account.underReview} tone="warning" /> : null}
                  {own && r.status === 'rejected' ? <Badge label={strings.account.notAccepted} tone="danger" /> : null}
                  {own && r.edit_status === 'pending' ? <Badge label={strings.account.underReview} tone="warning" /> : null}
                </View>
                {r.body ? <Text>{r.body}</Text> : null}
                {r.body_locked ? (
                  user ? (
                    <Button
                      title={strings.place.unlockReview}
                      icon="unlock"
                      size="sm"
                      variant="secondary"
                      loading={unlocking === r.id}
                      onPress={() => void unlock(r.id)}
                      style={styles.selfStart}
                    />
                  ) : (
                    <Button
                      title={strings.profile.signInToRead}
                      size="sm"
                      variant="secondary"
                      onPress={() => router.push(signUpHref(`/u/${userId}`))}
                      style={styles.selfStart}
                    />
                  )
                ) : null}
              </View>
            ))}
          </View>
        )
      ) : null}

      <CollectionStory
        slug={story}
        onClose={() => setStory(null)}
        onOpenPlace={(placeSlug) => {
          setStory(null);
          router.push(`/place/${placeSlug}`);
        }}
        onOpenList={(slug) => {
          setStory(null);
          router.push(`/collections/${slug}`);
        }}
      />

      <PhotoPostViewer
        photos={gridPhotos}
        index={openPhoto}
        fullUrls={fullPhotos.data}
        tripUrls={tripUrls}
        likes={likes}
        onLike={(photo, liked) => void like(photo, liked)}
        onIndex={setOpenPhoto}
        onClose={() => setOpenPhoto(null)}
        onOpenPlace={(photo) => {
          setOpenPhoto(null);
          router.push(`/place/${photo.place_slug}`);
        }}
        onOpenTrip={(tripId) => {
          setOpenPhoto(null);
          router.push(`/trip/${tripId}`);
        }}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: {
    gap: spacing.md,
    paddingTop: spacing.sm,
  },
  identity: {
    flexDirection: 'row',
    gap: spacing.lg,
    alignItems: 'center',
  },
  avatarRing: {
    padding: 3,
    borderRadius: 52,
    borderWidth: 2,
    borderColor: colors.sunny,
  },
  stats: {
    flex: 1,
    flexDirection: 'row',
    justifyContent: 'space-around',
    minWidth: 0,
  },
  stat: {
    alignItems: 'center',
    minWidth: 56,
  },
  about: {
    gap: spacing.xs,
  },
  bio: {
    marginTop: 2,
  },
  meta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  link: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 2,
    borderRadius: radius.sm,
    maxWidth: '100%',
  },
  linkPressed: {
    opacity: 0.6,
  },
  linkText: {
    flexShrink: 1,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  action: {
    flex: 1,
  },
  tabs: {
    flexDirection: 'row',
    borderTopWidth: 1,
    borderTopColor: colors.border,
    marginTop: spacing.sm,
  },
  tab: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
    paddingVertical: spacing.sm,
    borderTopWidth: 2,
    borderTopColor: 'transparent',
    marginTop: -1,
  },
  tabActive: {
    borderTopColor: colors.text,
  },
  empty: {
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.xl,
  },
  map: {
    height: 280,
    borderRadius: radius.lg,
  },
  list: {
    gap: spacing.sm,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.sm,
  },
  rowText: {
    flex: 1,
    gap: 2,
    minWidth: 0,
  },
  inline: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  review: {
    gap: spacing.xs,
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  reviewHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  flex: {
    flex: 1,
  },
  selfStart: {
    alignSelf: 'flex-start',
  },
});
