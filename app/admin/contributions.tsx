import { Image } from 'expo-image';
import Head from 'expo-router/head';
import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';

import { AdminShell } from '@/components/admin/AdminShell';
import { SuggestionCityPicker } from '@/components/admin/SuggestionCityPicker';
import { ImageViewer } from '@/components/ImageViewer';
import { UserAvatar } from '@/components/UserBadge';
import { Button, Card, Chip, Icon, Notice, Skeleton, Text } from '@/components/ui';
import { useQuery } from '@/hooks/useQuery';
import { useAuth } from '@/lib/auth';
import { formatDateTime } from '@/lib/format';
import { getPendingContributions, getPendingPhotoUrls, moderateContribution } from '@/lib/queries';
import { menuUrl, previewUrl } from '@/lib/storage';
import { strings } from '@/lib/strings';
import { colors, radius, spacing } from '@/lib/theme';
import type { ModerationReason, PendingContribution } from '@/lib/types';

function itemKey(item: PendingContribution): string {
  return `${item.kind}:${item.id ?? ''}:${item.place_id ?? ''}:${item.user_id}:${item.fact_key ?? ''}`;
}

/** The server refuses suggestions it cannot publish with one error; the summary tells whether the city or the pin is missing. */
function approveError(e: unknown, item: PendingContribution | undefined): string {
  const message = e instanceof Error ? e.message : '';
  if (!item || !message.includes('suggestion_needs_city')) return message || strings.common.somethingWentWrong;
  return item.summary.includes('city missing')
    ? `“${item.place_name}” has no city linked yet. Pick its city below, then approve again.`
    : `“${item.place_name}” has no pin yet. Approve it under ${strings.admin.suggestions} and enter its coordinates there.`;
}

export default function AdminContributions() {
  const router = useRouter();
  const { isAdmin } = useAuth();
  const queue = useQuery('admin-contributions', getPendingContributions, isAdmin);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reason, setReason] = useState<ModerationReason>('rules');
  const [viewing, setViewing] = useState<{ image: string; video: string | null } | null>(null);
  const photoIds = useMemo(
    () => (queue.data ?? []).filter((item) => item.kind === 'photo' && item.id).map((item) => item.id as string),
    [queue.data],
  );
  const fullPhotos = useQuery(`admin-contribution-photos:${photoIds.join(',')}`, () => getPendingPhotoUrls(photoIds), photoIds.length > 0);

  const groups = useMemo(() => {
    const map = new Map<
      string,
      {
        userId: string;
        name: string;
        avatar: string | null;
        items: PendingContribution[];
      }
    >();
    for (const item of queue.data ?? []) {
      const group = map.get(item.user_id) ?? {
        userId: item.user_id,
        name: item.author_name,
        avatar: item.avatar_path,
        items: [],
      };
      group.items.push(item);
      map.set(item.user_id, group);
    }
    return [...map.values()];
  }, [queue.data]);

  // Someone who uploaded a whole shoot leaves dozens of photos and videos; approve them in one go once checked.
  const approveAll = async (group: { userId: string; items: PendingContribution[] }) => {
    if (Platform.OS === 'web' && !window.confirm(strings.admin.approveAllConfirm(group.items.length))) return;
    setBusy(`all:${group.userId}`);
    setError(null);
    let current: PendingContribution | undefined;
    try {
      for (const item of group.items) {
        current = item;
        await moderateContribution({
          kind: item.kind,
          decision: 'approve',
          id: item.id,
          placeId: item.place_id,
          userId: item.user_id,
          key: item.fact_key,
          reason,
        });
      }
    } catch (e) {
      setError(approveError(e, current));
    } finally {
      setBusy(null);
      await queue.refetch();
    }
  };

  const act = async (item: PendingContribution, decision: 'approve' | 'reject') => {
    const key = `${itemKey(item)}:${decision}`;
    setBusy(key);
    setError(null);
    try {
      await moderateContribution({
        kind: item.kind,
        decision,
        id: item.id,
        placeId: item.place_id,
        userId: item.user_id,
        key: item.fact_key,
        reason,
      });
      await queue.refetch();
    } catch (e) {
      setError(approveError(e, item));
    } finally {
      setBusy(null);
    }
  };

  return (
    <AdminShell title={strings.admin.contributions}>
      <Head>
        <title>Contributions · Admin · Cosurfing</title>
      </Head>
      <Text tone="muted">{strings.admin.contributionsHint}</Text>
      <View style={styles.reasons}>
        <Text variant="smallStrong">{strings.admin.rejectReason}</Text>
        <View style={styles.actions}>
          {(Object.keys(strings.moderationReasons) as ModerationReason[]).map((m) => (
            <Chip key={m} label={strings.moderationReasons[m]} selected={reason === m} onPress={() => setReason(m)} />
          ))}
        </View>
      </View>
      {error ? <Notice tone="danger" body={error} /> : null}
      {queue.loading && !queue.data ? (
        <Skeleton height={160} />
      ) : queue.error ? (
        <Notice tone="danger" body={queue.error.message} />
      ) : groups.length === 0 ? (
        <Text tone="muted">{strings.admin.noItems}</Text>
      ) : (
        groups.map((group) => (
          <Card key={group.userId} style={styles.group}>
            <View style={styles.person}>
              <UserAvatar name={group.name} path={group.avatar} size={36} />
              <View style={styles.personText}>
                <Text variant="bodyStrong">{group.name}</Text>
                <Text variant="caption" tone="muted">
                  {group.items.length} {strings.admin.pending}
                </Text>
              </View>
              {group.items.length > 1 ? (
                <Button
                  title={strings.admin.approveAll(group.items.length)}
                  size="sm"
                  variant="secondary"
                  loading={busy === `all:${group.userId}`}
                  disabled={busy !== null}
                  onPress={() => void approveAll(group)}
                />
              ) : null}
              <Button title={strings.account.viewProfile} size="sm" variant="ghost" onPress={() => router.push(`/u/${group.userId}`)} />
            </View>
            {group.items.map((item) => {
              const key = itemKey(item);
              const image = item.image_path ? (item.kind === 'photo' ? previewUrl(item.image_path) : menuUrl(item.image_path)) : null;
              const media = item.kind === 'photo' && item.id ? fullPhotos.data?.get(item.id) : undefined;
              const full = media?.image ?? null;
              const video = media?.video ?? null;
              return (
                <View key={key} style={styles.item}>
                  {image ? (
                    <Pressable
                      onPress={() => setViewing({ image: full ?? image, video })}
                      accessibilityRole="imagebutton"
                      accessibilityLabel={strings.admin.viewFullscreen}
                      style={styles.image}
                    >
                      <Image source={{ uri: image }} style={StyleSheet.absoluteFill} contentFit="cover" />
                      {full ? <Image source={{ uri: full }} style={StyleSheet.absoluteFill} contentFit="cover" transition={200} /> : null}
                      <View style={styles.expand} pointerEvents="none">
                        <Icon name={video ? 'play' : 'maximize-2'} size={14} color="#fff" />
                      </View>
                    </Pressable>
                  ) : null}
                  <View style={styles.itemText}>
                    <Text variant="smallStrong">{item.summary}</Text>
                    <Text variant="caption" tone="muted">
                      {item.place_name} · {formatDateTime(item.created_at)}
                    </Text>
                    {item.kind === 'suggestion' && item.id && item.summary.includes('city missing') ? (
                      <SuggestionCityPicker
                        suggestionId={item.id}
                        onAssigned={async () => {
                          setError(null);
                          await queue.refetch();
                        }}
                      />
                    ) : null}
                    <View style={styles.actions}>
                      <Button
                        title={strings.admin.approveChange}
                        size="sm"
                        loading={busy === `${key}:approve`}
                        onPress={() => void act(item, 'approve')}
                      />
                      <Button
                        title={strings.admin.rejectChange}
                        size="sm"
                        variant="secondary"
                        loading={busy === `${key}:reject`}
                        onPress={() => void act(item, 'reject')}
                      />
                      {item.place_slug ? (
                        <Button
                          title="Open place in a new tab"
                          size="sm"
                          variant="ghost"
                          onPress={() => {
                            const path = `/place/${item.place_slug}`;
                            if (Platform.OS === 'web') window.open(path, '_blank', 'noopener');
                            else router.push(path);
                          }}
                        />
                      ) : null}
                    </View>
                  </View>
                </View>
              );
            })}
          </Card>
        ))
      )}
      <ImageViewer uri={viewing && !viewing.video ? viewing.image : null} videoUri={viewing?.video} onClose={() => setViewing(null)} />
    </AdminShell>
  );
}

const styles = StyleSheet.create({
  reasons: {
    gap: spacing.sm,
  },
  group: {
    gap: spacing.md,
  },
  person: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  personText: {
    flex: 1,
    minWidth: 0,
  },
  item: {
    flexDirection: 'row',
    gap: spacing.md,
    paddingTop: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  image: {
    width: 96,
    height: 72,
    borderRadius: radius.md,
    backgroundColor: colors.bgMuted,
    overflow: 'hidden',
  },
  expand: {
    position: 'absolute',
    right: spacing.xs,
    bottom: spacing.xs,
    padding: 3,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
  itemText: {
    flex: 1,
    gap: spacing.xs,
    minWidth: 0,
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
});
