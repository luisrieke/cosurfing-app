import { Image } from 'expo-image';
import Head from 'expo-router/head';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, Platform, Pressable, ScrollView, Share, StyleSheet, View } from 'react-native';

import { CollectionStory } from '@/components/profile/CollectionStory';
import { ReportButton } from '@/components/ReportButton';
import { ScoreBadge } from '@/components/ScoreBadge';
import { SiteHeader, SiteHeaderSpacer } from '@/components/SiteHeader';
import { UserAvatar } from '@/components/UserBadge';
import {
  Button,
  Card,
  CategoryBadge,
  EmptyState,
  ErrorState,
  Icon,
  IconButton,
  Input,
  Notice,
  Skeleton,
  Text,
  categoryIcon,
} from '@/components/ui';
import { useQuery } from '@/hooks/useQuery';
import { useAuth } from '@/lib/auth';
import { COLLECTION_INDEX_MIN_PLACES, collectionSeoDescription, collectionSeoTitle, collectionWhere } from '@/lib/collections';
import { env, isSupabaseConfigured } from '@/lib/env';
import { formatMbps } from '@/lib/format';
import {
  deleteCollection,
  getCollection,
  setCollectionPlace,
  setCollectionPlaceNote,
  updateCollection,
} from '@/lib/queries';
import { previewUrl, signedPhotoUrls } from '@/lib/storage';
import { strings } from '@/lib/strings';
import { colors, layout, radius, spacing } from '@/lib/theme';
import type { Collection, CollectionPlace } from '@/lib/types';

export default function CollectionScreen() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const router = useRouter();
  const { user, isAdmin } = useAuth();
  const query = useQuery(`collection:${slug}:${user?.id ?? ''}`, () => getCollection(slug!), Boolean(slug) && isSupabaseConfigured);
  const [flash, setFlash] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [story, setStory] = useState(false);

  const collection = query.data ?? null;
  const coverPaths = (collection?.places ?? []).flatMap((p) => (p.cover_full_path ? [p.cover_full_path] : []));
  const covers = useQuery(`collection-covers:${coverPaths.join(',')}`, () => signedPhotoUrls(coverPaths), coverPaths.length > 0);
  const pageUrl = `${env.siteUrl}/collections/${slug}`;

  if (query.loading && !collection) {
    return (
      <View style={styles.root}>
        <SiteHeader back />
        <SiteHeaderSpacer />
        <View style={[styles.page, styles.skeletons]}>
          <Skeleton width="60%" height={32} />
          <Skeleton width="40%" height={16} />
          <Skeleton height={96} />
          <Skeleton height={96} />
        </View>
      </View>
    );
  }
  if (query.error) {
    return (
      <View style={styles.root}>
        <SiteHeader back />
        <SiteHeaderSpacer />
        <ErrorState body={query.error.message} onAction={() => query.refetch()} />
      </View>
    );
  }
  if (!collection) {
    return (
      <View style={styles.root}>
        <Head>
          <title>{`${strings.collections.notFound} · Cosurfing`}</title>
          <meta name="robots" content="noindex" />
        </Head>
        <SiteHeader back />
        <SiteHeaderSpacer />
        <EmptyState icon="folder" title={strings.collections.notFound} actionLabel={strings.notFound.home} onAction={() => router.replace('/')} />
      </View>
    );
  }

  const own = user?.id === collection.owner.id;
  const where = collectionWhere(collection.places);
  const seoTitle = collectionSeoTitle(collection.title, where);
  const description =
    collection.description ?? collectionSeoDescription(collection.places.length, where, collection.owner.display_name);

  const share = async () => {
    if (Platform.OS === 'web') {
      const nav = typeof navigator !== 'undefined' ? navigator : null;
      if (nav && 'share' in nav && typeof nav.share === 'function') {
        try {
          await nav.share({ title: collection.title, url: pageUrl });
          return;
        } catch {
          /* fall through to clipboard */
        }
      }
      if (nav?.clipboard) {
        await nav.clipboard.writeText(pageUrl);
        setFlash(strings.common.linkCopied);
        setTimeout(() => setFlash(null), 2500);
      }
      return;
    }
    await Share.share({ message: `${collection.title} · ${pageUrl}`, url: pageUrl, title: collection.title });
  };

  const remove = async () => {
    const go = async () => {
      await deleteCollection(collection.id);
      router.replace('/account');
    };
    if (Platform.OS === 'web') {
      if (typeof window !== 'undefined' && window.confirm(strings.collections.deleteConfirm)) await go();
      return;
    }
    Alert.alert(strings.collections.deleteConfirm, undefined, [
      { text: strings.common.cancel, style: 'cancel' },
      { text: strings.common.delete, style: 'destructive', onPress: () => void go() },
    ]);
  };

  return (
    <View style={styles.root}>
      <Head>
        <title>{`${seoTitle} · Cosurfing`}</title>
        <meta name="description" content={description} />
        {collection.hidden || collection.places.length < COLLECTION_INDEX_MIN_PLACES ? <meta name="robots" content="noindex" /> : null}
      </Head>
      <SiteHeader back />
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <SiteHeaderSpacer />
        <View style={styles.page}>
          {collection.hidden ? <Notice tone="warning" body={strings.collections.hidden} /> : null}
          {flash ? <Notice tone="success" body={flash} /> : null}

          {editing ? (
            <EditForm
              collection={collection}
              onDone={async () => {
                setEditing(false);
                await query.refetch(true);
              }}
              onCancel={() => setEditing(false)}
            />
          ) : (
            <View style={styles.titleBlock}>
              <View style={styles.titleRow}>
                <Text variant="title" style={styles.flex} accessibilityRole="header">
                  {collection.title}
                </Text>
                {collection.places.length > 0 ? (
                  <IconButton icon="play" accessibilityLabel={strings.collections.playStory} onPress={() => setStory(true)} />
                ) : null}
                <IconButton icon="share" accessibilityLabel={strings.common.share} onPress={() => void share()} />
                {own ? <IconButton icon="edit-3" accessibilityLabel={strings.collections.edit} onPress={() => setEditing(true)} /> : null}
              </View>
              {collection.description ? <Text tone="muted">{collection.description}</Text> : null}
              <Pressable
                style={styles.curator}
                onPress={() => router.push(`/u/${collection.owner.id}`)}
                accessibilityRole="link"
                accessibilityLabel={strings.collections.by(collection.owner.display_name)}
              >
                <UserAvatar name={collection.owner.display_name} path={collection.owner.avatar_path} size={28} />
                <Text variant="small" tone="muted">
                  {strings.collections.curatedBy}{' '}
                  <Text variant="smallStrong">{collection.owner.display_name}</Text>
                  {' · '}
                  {strings.collections.placeCount(collection.places.length)}
                </Text>
              </Pressable>
            </View>
          )}

          {collection.places.length === 0 ? (
            <EmptyState
              icon="folder"
              title={strings.collections.emptyCollection}
              body={own ? strings.collections.emptyCollectionOwn : undefined}
              actionLabel={strings.collections.explore}
              onAction={() => router.push('/')}
            />
          ) : (
            <View style={styles.list}>
              {collection.places.map((p) => (
                <PlaceItem
                  key={p.id}
                  place={p}
                  coverUrl={p.cover_full_path ? (covers.data?.get(p.cover_full_path) ?? null) : null}
                  own={own}
                  collectionId={collection.id}
                  onOpen={() => router.push(`/place/${p.slug}`)}
                  onChanged={() => void query.refetch(true)}
                />
              ))}
            </View>
          )}

          <Pressable style={styles.explore} onPress={() => router.push('/')} accessibilityRole="link">
            <Icon name="search" size={18} color={colors.accent} />
            <Text variant="bodyStrong" tone="accent">
              {strings.collections.explore}
            </Text>
          </Pressable>

          <View style={styles.footer}>
            {own || isAdmin ? (
              <Button title={strings.collections.deleteCollection} icon="trash-2" variant="ghost" size="sm" onPress={() => void remove()} />
            ) : null}
            {!own ? <ReportButton type="collection" id={collection.id} label /> : null}
          </View>
        </View>
      </ScrollView>
      <CollectionStory
        slug={story ? collection.slug : null}
        onClose={() => setStory(false)}
        onOpenPlace={(placeSlug) => {
          setStory(false);
          router.push(`/place/${placeSlug}`);
        }}
      />
    </View>
  );
}

function EditForm({ collection, onDone, onCancel }: { collection: Collection; onDone: () => Promise<void>; onCancel: () => void }) {
  const [title, setTitle] = useState(collection.title);
  const [description, setDescription] = useState(collection.description ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      await updateCollection(collection.id, { title, description });
      await onDone();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card style={styles.form}>
      <Input label={strings.collections.titleLabel} value={title} onChangeText={setTitle} maxLength={80} />
      <Input
        label={strings.collections.descriptionLabel}
        optional
        placeholder={strings.collections.descriptionPlaceholder}
        value={description}
        onChangeText={setDescription}
        maxLength={500}
        multiline
      />
      <Text variant="caption" tone="faint">
        {strings.collections.publicNote}
      </Text>
      {error ? <Notice tone="danger" body={error} /> : null}
      <View style={styles.formActions}>
        <Button title={strings.common.cancel} variant="secondary" onPress={onCancel} />
        <Button title={strings.collections.saveChanges} loading={saving} disabled={!title.trim()} onPress={() => void save()} style={styles.flex} />
      </View>
    </Card>
  );
}

function PlaceItem({
  place,
  coverUrl,
  own,
  collectionId,
  onOpen,
  onChanged,
}: {
  place: CollectionPlace;
  coverUrl: string | null;
  own: boolean;
  collectionId: string;
  onOpen: () => void;
  onChanged: () => void;
}) {
  const [noteOpen, setNoteOpen] = useState(false);
  const [note, setNote] = useState(place.note ?? '');
  const [busy, setBusy] = useState(false);

  const saveNote = async () => {
    setBusy(true);
    try {
      await setCollectionPlaceNote(collectionId, place.id, note);
      setNoteOpen(false);
      onChanged();
    } finally {
      setBusy(false);
    }
  };

  const removePlace = async () => {
    setBusy(true);
    try {
      await setCollectionPlace(collectionId, place.id, false);
      onChanged();
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.item}>
      <Pressable style={styles.itemMain} onPress={onOpen} accessibilityRole="link" accessibilityLabel={place.name}>
        {place.cover_preview_path ? (
          <View style={styles.thumb}>
            <Image source={{ uri: previewUrl(place.cover_preview_path) }} style={StyleSheet.absoluteFill} contentFit="cover" blurRadius={6} />
            {coverUrl ? (
              <Image
                source={{ uri: coverUrl }}
                style={StyleSheet.absoluteFill}
                contentFit="cover"
                transition={150}
                accessibilityIgnoresInvertColors
              />
            ) : null}
          </View>
        ) : (
          <View style={[styles.thumb, styles.thumbEmpty]}>
            <Icon name={categoryIcon(place.category)} size={22} color={colors.textMuted} />
          </View>
        )}
        <View style={styles.itemText}>
          <Text variant="bodyStrong" numberOfLines={1}>
            {place.name}
          </Text>
          <View style={styles.meta}>
            <CategoryBadge category={place.category} subtype={place.subtype} />
            <Text variant="small" tone="muted" numberOfLines={1}>
              {place.city_name}
            </Text>
          </View>
          {place.download_median_mbps !== null ? (
            <Text variant="caption" tone="accent">
              {formatMbps(place.download_median_mbps)}
            </Text>
          ) : null}
        </View>
        {Number(place.work_score) > 0 ? <ScoreBadge score={Number(place.work_score)} size="sm" /> : null}
      </Pressable>

      {noteOpen ? (
        <View style={styles.noteForm}>
          <Input
            label={strings.collections.noteLabel}
            placeholder={strings.collections.notePlaceholder}
            value={note}
            onChangeText={setNote}
            maxLength={280}
            multiline
          />
          <View style={styles.formActions}>
            <Button title={strings.common.cancel} variant="secondary" size="sm" onPress={() => setNoteOpen(false)} />
            <Button title={strings.common.save} size="sm" loading={busy} onPress={() => void saveNote()} />
          </View>
        </View>
      ) : place.note ? (
        <Text style={styles.note}>“{place.note}”</Text>
      ) : null}

      {own && !noteOpen ? (
        <View style={styles.itemActions}>
          <Pressable onPress={() => setNoteOpen(true)} accessibilityRole="button" hitSlop={6}>
            <Text variant="small" tone="accent">
              {place.note ? strings.collections.editNote : strings.collections.addNote}
            </Text>
          </Pressable>
          <Pressable onPress={() => void removePlace()} disabled={busy} accessibilityRole="button" hitSlop={6}>
            <Text variant="small" tone="muted">
              {strings.collections.remove}
            </Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  scroll: { alignItems: 'center', paddingBottom: 96 },
  page: {
    width: '100%',
    maxWidth: layout.maxContentWidth,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    gap: spacing.lg,
  },
  skeletons: { gap: spacing.md },
  titleBlock: { gap: spacing.sm },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  curator: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, alignSelf: 'flex-start' },
  list: { gap: 0 },
  item: {
    paddingVertical: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
    gap: spacing.sm,
  },
  itemMain: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  thumb: { width: 72, height: 72, borderRadius: radius.md, backgroundColor: colors.bgMuted, overflow: 'hidden' },
  thumbEmpty: { alignItems: 'center', justifyContent: 'center' },
  itemText: { flex: 1, gap: 4 },
  meta: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexWrap: 'wrap' },
  note: { fontStyle: 'italic', color: colors.textMuted, paddingLeft: 72 + spacing.md },
  noteForm: { gap: spacing.sm },
  itemActions: { flexDirection: 'row', gap: spacing.lg, paddingLeft: 72 + spacing.md },
  explore: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.sm },
  footer: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
  form: { gap: spacing.md },
  formActions: { flexDirection: 'row', gap: spacing.sm, justifyContent: 'flex-end' },
});
