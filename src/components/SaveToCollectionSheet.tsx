import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { Button, Icon, Input, Notice, Text } from '@/components/ui';
import { useBreakpoint } from '@/hooks/useBreakpoint';
import { useAuth } from '@/lib/auth';
import { collectionHref, createCollection, getMyCollectionsForPlace, setCollectionPlace } from '@/lib/queries';
import { strings } from '@/lib/strings';
import { colors, radius, spacing } from '@/lib/theme';
import type { CollectionChoice } from '@/lib/types';

/**
 * Opens whenever a member saves a place. Saving always means picking a collection: the member's
 * collections with a check each, and a quick "New collection" form that creates one with this place
 * in it. The place counts as saved (favorites) while it is in at least one of them.
 */
export function SaveToCollectionSheet({
  visible,
  placeId,
  placeName,
  onClose,
}: {
  visible: boolean;
  placeId: string;
  placeName: string;
  onClose: () => void;
}) {
  const router = useRouter();
  const { isDesktop } = useBreakpoint();
  const { user, favoriteIds, setFavorite } = useAuth();
  const [choices, setChoices] = useState<CollectionChoice[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!visible || !user) return;
    let cancelled = false;
    getMyCollectionsForPlace(placeId)
      .then((rows) => {
        if (cancelled) return;
        setChoices(rows);
        setCreating(rows.length === 0);
      })
      .catch((e: Error) => {
        if (!cancelled) setError(e.message);
      });
    return () => {
      cancelled = true;
    };
  }, [visible, user, placeId]);

  const close = () => {
    setChoices(null);
    setError(null);
    setTitle('');
    setDescription('');
    setCreating(false);
    onClose();
  };

  const toggle = async (c: CollectionChoice) => {
    const on = !c.has_place;
    setBusy(c.id);
    setError(null);
    setChoices((prev) => prev?.map((x) => (x.id === c.id ? { ...x, has_place: on, place_count: x.place_count + (on ? 1 : -1) } : x)) ?? null);
    try {
      await setCollectionPlace(c.id, placeId, on);
      if (on) void setFavorite(placeId, true);
      else if (!choices?.some((x) => x.id !== c.id && x.has_place)) void setFavorite(placeId, false);
    } catch (e) {
      setError((e as Error).message);
      setChoices((prev) => prev?.map((x) => (x.id === c.id ? c : x)) ?? null);
    } finally {
      setBusy(null);
    }
  };

  const create = async () => {
    if (!user || !title.trim()) return;
    setSaving(true);
    setError(null);
    try {
      const created = await createCollection(user.id, { title, description });
      await setCollectionPlace(created.id, placeId, true);
      void setFavorite(placeId, true);
      setChoices((prev) => [
        { id: created.id, slug: created.slug, title: title.trim(), place_count: 1, has_place: true },
        ...(prev ?? []),
      ]);
      setTitle('');
      setDescription('');
      setCreating(false);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  // Saved before collections were required: still saved, but in none of them yet.
  const looseSave = favoriteIds.has(placeId) && choices !== null && !choices.some((c) => c.has_place);

  return (
    <Modal visible={visible} transparent animationType={isDesktop ? 'fade' : 'slide'} onRequestClose={close}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.flex}>
        <Pressable
          style={[styles.backdrop, isDesktop ? styles.backdropCenter : styles.backdropBottom]}
          onPress={close}
          accessibilityLabel={strings.common.close}
        >
          <Pressable style={[styles.sheet, isDesktop ? styles.sheetCenter : styles.sheetBottom]} onPress={() => undefined} accessibilityViewIsModal>
            <View style={styles.header}>
              <View style={styles.headerText}>
                <Text variant="heading">{strings.collections.sheetTitle}</Text>
                <Text variant="small" tone="muted" numberOfLines={1}>
                  {placeName}
                </Text>
              </View>
              <Pressable onPress={close} accessibilityRole="button" accessibilityLabel={strings.common.close} hitSlop={8}>
                <Icon name="x" size={22} color={colors.textMuted} />
              </Pressable>
            </View>

            <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
              <Text variant="smallStrong" tone="muted">
                {strings.collections.addTo}
              </Text>

              {error ? <Notice tone="danger" body={error} /> : null}

              {looseSave ? (
                <Notice body={strings.collections.looseSave}>
                  <Pressable onPress={() => void setFavorite(placeId, false)} accessibilityRole="button" hitSlop={6}>
                    <Text variant="smallStrong" tone="accent">
                      {strings.collections.unsave}
                    </Text>
                  </Pressable>
                </Notice>
              ) : null}

              {choices === null && !error ? (
                <ActivityIndicator color={colors.accent} style={styles.loading} />
              ) : (
                (choices ?? []).map((c) => (
                  <Row
                    key={c.id}
                    title={c.title}
                    subtitle={strings.collections.placeCount(c.place_count)}
                    checked={c.has_place}
                    busy={busy === c.id}
                    onPress={() => void toggle(c)}
                    onOpen={() => {
                      close();
                      router.push(collectionHref(c.slug));
                    }}
                  />
                ))
              )}

              {choices !== null && choices.length === 0 && !creating ? (
                <Text variant="small" tone="muted">
                  {strings.collections.none}
                </Text>
              ) : null}

              {creating ? (
                <View style={styles.form}>
                  <Input
                    label={strings.collections.titleLabel}
                    placeholder={strings.collections.titlePlaceholder}
                    value={title}
                    onChangeText={setTitle}
                    maxLength={80}
                    autoFocus={Platform.OS === 'web'}
                    returnKeyType="done"
                    onSubmitEditing={() => void create()}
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
                  <Button
                    title={strings.collections.createAndAdd}
                    icon="folder-plus"
                    loading={saving}
                    disabled={!title.trim()}
                    onPress={() => void create()}
                    fullWidth
                  />
                </View>
              ) : (
                <Pressable style={styles.newRow} onPress={() => setCreating(true)} accessibilityRole="button">
                  <Icon name="folder-plus" size={20} color={colors.accent} />
                  <Text variant="bodyStrong" tone="accent">
                    {strings.collections.newCollection}
                  </Text>
                </Pressable>
              )}

              <Text variant="caption" tone="faint">
                {strings.collections.publicNote}
              </Text>
            </ScrollView>

            <Button title={strings.common.done} variant="secondary" fullWidth onPress={close} />
          </Pressable>
        </Pressable>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function Row({
  title,
  subtitle,
  checked,
  busy,
  onPress,
  onOpen,
}: {
  title: string;
  subtitle: string;
  checked: boolean;
  busy?: boolean;
  onPress: () => void;
  onOpen?: () => void;
}) {
  return (
    <View style={[styles.row, checked ? styles.rowChecked : null]}>
      <Pressable
        style={styles.rowMain}
        onPress={onPress}
        disabled={busy}
        accessibilityRole="checkbox"
        accessibilityState={{ checked, disabled: busy }}
        accessibilityLabel={title}
      >
        <View style={styles.rowIcon}>
          <Icon name="folder" size={18} color={colors.accent} />
        </View>
        <View style={styles.rowText}>
          <Text variant="bodyStrong" numberOfLines={1}>
            {title}
          </Text>
          <Text variant="caption" tone="muted">
            {subtitle}
          </Text>
        </View>
        {busy ? (
          <ActivityIndicator size="small" color={colors.accent} />
        ) : (
          <Icon name={checked ? 'check-square' : 'square'} size={22} color={checked ? colors.accent : colors.textFaint} />
        )}
      </Pressable>
      {onOpen ? (
        <Pressable onPress={onOpen} accessibilityRole="link" accessibilityLabel={title} hitSlop={6} style={styles.open}>
          <Icon name="chevron-right" size={18} color={colors.textMuted} />
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  backdrop: {
    flex: 1,
    backgroundColor: colors.overlay,
  },
  backdropCenter: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.lg,
  },
  backdropBottom: {
    justifyContent: 'flex-end',
  },
  sheet: {
    width: '100%',
    backgroundColor: colors.surface,
    padding: spacing.lg,
    gap: spacing.md,
    maxHeight: '88%',
  },
  sheetCenter: {
    maxWidth: 480,
    borderRadius: radius.xl,
  },
  sheetBottom: {
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    paddingBottom: spacing.xl,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md,
  },
  headerText: {
    flex: 1,
    gap: 2,
  },
  scroll: {
    flexGrow: 0,
  },
  scrollContent: {
    gap: spacing.sm,
  },
  loading: {
    paddingVertical: spacing.md,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: radius.lg,
    backgroundColor: colors.bgSubtle,
    borderWidth: 1,
    borderColor: colors.border,
  },
  rowChecked: {
    backgroundColor: colors.cafeSoft,
    borderColor: colors.cafeSoft,
  },
  rowMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.md,
  },
  rowIcon: {
    width: 36,
    height: 36,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowText: {
    flex: 1,
    gap: 2,
  },
  open: {
    paddingRight: spacing.md,
    paddingVertical: spacing.md,
  },
  newRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.sm,
  },
  form: {
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
  },
});
