import Head from 'expo-router/head';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { MenuGallery } from '@/components/place/PlaceSections';
import { RequireAuth } from '@/components/RequireAuth';
import { Button, CategoryBadge, EmptyState, Notice, Screen, Skeleton, Text, TopBar } from '@/components/ui';
import { useQuery } from '@/hooks/useQuery';
import { useAuth } from '@/lib/auth';
import { placeHref, withFrom } from '@/lib/mapReturn';
import { deletePlaceMenu, MAX_MENU_PHOTOS_PER_UPLOAD, MenuLimitError, pickImages, uploadPlaceMenu } from '@/lib/photoUpload';
import { getPlaceBySlug, getPlaceMenus } from '@/lib/queries';
import { strings } from '@/lib/strings';
import { colors, radius, spacing } from '@/lib/theme';
import type { PlaceMenu } from '@/lib/types';

export default function HoursRoute() {
  const { slug, from } = useLocalSearchParams<{ slug: string; from?: string }>();
  return (
    <RequireAuth title={strings.hours.editTitle} message={strings.hours.editSignIn} redirect={withFrom(`/place/${slug}/hours`, from)}>
      <HoursScreen key={slug} slug={slug!} />
    </RequireAuth>
  );
}

function HoursScreen({ slug }: { slug: string }) {
  const router = useRouter();
  const { from } = useLocalSearchParams<{ from?: string }>();
  const { user, isAdmin, isLocalGuide } = useAuth();
  const placeQuery = useQuery(`place:${slug}`, () => getPlaceBySlug(slug));
  const place = placeQuery.data ?? null;
  const menusQuery = useQuery(`menus:${place?.id}:${user?.id}`, () => getPlaceMenus(place!.id), Boolean(place && user));
  const myHoursPhotos = (menusQuery.data ?? []).filter((m) => m.kind === 'hours' && m.is_own);
  const [photoBusy, setPhotoBusy] = useState<string | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [photosSaved, setPhotosSaved] = useState(0);

  const back = () => (router.canGoBack() ? router.back() : router.replace(placeHref(slug, from)));

  if (placeQuery.loading) {
    return (
      <Screen>
        <TopBar title={strings.hours.editTitle} onBack={back} />
        <Skeleton height={28} width="60%" />
        <Skeleton height={160} />
      </Screen>
    );
  }
  if (!place || place.status !== 'published') {
    return (
      <Screen>
        <TopBar title={strings.hours.editTitle} onBack={back} />
        <EmptyState icon="map-pin" title={strings.place.notFound} actionLabel={strings.notFound.home} onAction={() => router.replace('/')} />
      </Screen>
    );
  }

  const h = strings.hours;

  const uploadPhotos = async () => {
    if (!user) return;
    setPhotoError(null);
    setPhotosSaved(0);
    let done = 0;
    try {
      const { uris, skipped } = await pickImages(MAX_MENU_PHOTOS_PER_UPLOAD, (count) => setPhotoBusy(h.photoUploading(1, count)));
      if (uris.length === 0) return;
      if (skipped > 0) setPhotoError(strings.photos.skipped(MAX_MENU_PHOTOS_PER_UPLOAD, skipped));
      for (const uri of uris) {
        setPhotoBusy(h.photoUploading(done + 1, uris.length));
        await uploadPlaceMenu(place.id, user.id, uri, 'hours');
        done += 1;
      }
    } catch (e) {
      setPhotoError(e instanceof MenuLimitError ? h.photoLimit : e instanceof Error ? e.message : strings.common.somethingWentWrong);
    } finally {
      setPhotoBusy(null);
      setPhotosSaved(done);
      if (done > 0) void menusQuery.refetch(true);
    }
  };

  const removePhoto = async (m: PlaceMenu) => {
    setPhotoError(null);
    try {
      await deletePlaceMenu(m);
      void menusQuery.refetch(true);
    } catch (e) {
      setPhotoError(e instanceof Error ? e.message : strings.common.somethingWentWrong);
    }
  };

  return (
    <Screen>
      <Head>
        <title>{`${h.editTitle} · ${place.name} · Cosurfing`}</title>
      </Head>
      <TopBar title={h.editTitle} onBack={back} />
      <View style={styles.intro}>
        <CategoryBadge category={place.category} />
        <Text variant="title">{place.name}</Text>
        <Text tone="muted">{h.editIntro}</Text>
      </View>

      <View style={styles.card}>
        <Text variant="bodyStrong">{h.title}</Text>
        {place.hours_source === 'team' ? <Notice tone="info" body={h.editTeamChecked} /> : null}
        {place.hours_source === 'venue' ? <Notice tone="info" body={h.editVenueChecked} /> : null}
        <Text tone="muted">{h.photoHint}</Text>
        {myHoursPhotos.length > 0 ? (
          <MenuGallery kind="hours" showHint={false} menus={myHoursPhotos} onDelete={removePhoto} canDelete={() => true} />
        ) : null}
        {photoError ? <Notice tone="danger" body={photoError} /> : null}
        {photosSaved > 0 ? (
          <Notice tone="success" body={isAdmin || isLocalGuide ? h.photoSaved(photosSaved) : h.photoSavedPending(photosSaved)} />
        ) : null}
        <Button
          title={photoBusy ?? h.photoAdd}
          icon="camera"
          variant="secondary"
          size="sm"
          loading={photoBusy !== null}
          disabled={photoBusy !== null}
          onPress={uploadPhotos}
          style={styles.selfStart}
        />
      </View>

      <Button title={strings.review.backToPlace} variant="ghost" onPress={() => router.replace(placeHref(slug, from))} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  intro: {
    gap: spacing.xs,
    alignItems: 'flex-start',
  },
  card: {
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: radius.lg,
    backgroundColor: colors.bgSubtle,
    borderWidth: 1,
    borderColor: colors.border,
  },
  selfStart: {
    alignSelf: 'flex-start',
  },
});
