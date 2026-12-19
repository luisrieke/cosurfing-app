import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Badge, Button, Icon, Input, Notice, Skeleton, Text } from '@/components/ui';
import { useQuery } from '@/hooks/useQuery';
import { useAuth } from '@/lib/auth';
import { collectionHref, createCollection, getUserCollections } from '@/lib/queries';
import { previewUrl } from '@/lib/storage';
import { strings } from '@/lib/strings';
import { colors, radius, spacing } from '@/lib/theme';

/** A member's collections. On their own account it also offers "New collection". */
export function CollectionList({ userId, own }: { userId: string; own: boolean }) {
  const router = useRouter();
  const { user } = useAuth();
  const query = useQuery(`user-collections:${userId}:${user?.id ?? ''}`, () => getUserCollections(userId), Boolean(userId));
  const [creating, setCreating] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const create = async () => {
    if (!user || !title.trim()) return;
    setSaving(true);
    setError(null);
    try {
      const created = await createCollection(user.id, { title, description });
      router.push(collectionHref(created.slug));
      setCreating(false);
      setTitle('');
      setDescription('');
      void query.refetch(true);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  if (query.loading && !query.data) return <Skeleton height={72} />;
  if (query.error) return <Notice tone="danger" body={query.error.message} />;
  const rows = query.data ?? [];

  return (
    <View style={styles.wrap}>
      {rows.length === 0 ? (
        <Text tone="muted">{own ? strings.collections.emptyOwn : strings.collections.empty}</Text>
      ) : (
        rows.map((c) => (
          <Pressable key={c.id} style={styles.row} onPress={() => router.push(collectionHref(c.slug))} accessibilityRole="link">
            {c.cover_preview_path ? (
              <View style={styles.cover}>
                <Image source={{ uri: previewUrl(c.cover_preview_path) }} style={StyleSheet.absoluteFill} contentFit="cover" blurRadius={6} />
                {c.cover_full_url ? (
                  <Image
                    source={{ uri: c.cover_full_url }}
                    style={StyleSheet.absoluteFill}
                    contentFit="cover"
                    transition={150}
                    accessibilityIgnoresInvertColors
                  />
                ) : null}
              </View>
            ) : (
              <View style={[styles.cover, styles.coverEmpty]}>
                <Icon name="folder" size={22} color={colors.accent} />
              </View>
            )}
            <View style={styles.text}>
              <Text variant="bodyStrong" numberOfLines={1}>
                {c.title}
              </Text>
              <Text variant="small" tone="muted" numberOfLines={1}>
                {c.description ?? strings.collections.placeCount(c.place_count)}
              </Text>
              {c.description ? (
                <Text variant="caption" tone="faint">
                  {strings.collections.placeCount(c.place_count)}
                </Text>
              ) : null}
            </View>
            {c.hidden ? <Badge label="Hidden" tone="danger" /> : <Icon name="chevron-right" size={18} color={colors.textMuted} />}
          </Pressable>
        ))
      )}

      {own ? (
        creating ? (
          <View style={styles.form}>
            <Input
              label={strings.collections.titleLabel}
              placeholder={strings.collections.titlePlaceholder}
              value={title}
              onChangeText={setTitle}
              maxLength={80}
            />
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
            <View style={styles.actions}>
              <Button title={strings.common.cancel} variant="secondary" onPress={() => setCreating(false)} />
              <Button
                title={strings.collections.create}
                loading={saving}
                disabled={!title.trim()}
                onPress={() => void create()}
                style={styles.flex}
              />
            </View>
          </View>
        ) : (
          <Pressable style={styles.newRow} onPress={() => setCreating(true)} accessibilityRole="button">
            <Icon name="folder-plus" size={20} color={colors.accent} />
            <Text variant="bodyStrong" tone="accent">
              {strings.collections.newCollection}
            </Text>
          </Pressable>
        )
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.sm },
  flex: { flex: 1 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.sm,
  },
  cover: { width: 56, height: 56, borderRadius: radius.md, backgroundColor: colors.bgMuted, overflow: 'hidden' },
  coverEmpty: { alignItems: 'center', justifyContent: 'center', backgroundColor: colors.cafeSoft },
  text: { flex: 1, gap: 2 },
  newRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.sm },
  form: { gap: spacing.sm, padding: spacing.md, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border },
  actions: { flexDirection: 'row', gap: spacing.sm },
});
