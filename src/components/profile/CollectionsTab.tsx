import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { Badge, Icon, Text } from '@/components/ui';
import { shareLink, siteLink } from '@/lib/share';
import { previewUrl } from '@/lib/storage';
import { strings } from '@/lib/strings';
import { colors, radius, spacing } from '@/lib/theme';
import type { UserCollection } from '@/lib/types';

export function collectionPath(slug: string): string {
  return `/collections/${slug}`;
}

function useShareCollection(ownerName: string) {
  const [copied, setCopied] = useState<string | null>(null);
  const share = async (c: UserCollection) => {
    const result = await shareLink(siteLink(collectionPath(c.slug)), c.title, strings.profile.collectionShareText(c.title, ownerName));
    if (result === 'copied') {
      setCopied(c.id);
      setTimeout(() => setCopied((id) => (id === c.id ? null : id)), 1800);
    }
  };
  return { copied, share };
}

function Cover({ collection, size }: { collection: UserCollection; size: number }) {
  const preview = collection.cover_preview_path;
  return (
    <View style={[styles.cover, { width: size, height: size, borderRadius: size / 2 }]}>
      {preview ? (
        <>
          {/* The preview is a 24px placeholder: blurred it reads as a soft colour wash, not as pixels. */}
          <Image source={{ uri: previewUrl(preview) }} style={StyleSheet.absoluteFill} contentFit="cover" blurRadius={6} />
          {collection.cover_full_url ? (
            <Image source={{ uri: collection.cover_full_url }} style={StyleSheet.absoluteFill} contentFit="cover" transition={150} />
          ) : null}
        </>
      ) : (
        <Icon name="bookmark" size={Math.round(size * 0.38)} color={colors.accent} />
      )}
    </View>
  );
}

/** Round collection covers under the bio, like story highlights: a tap plays the collection as a story. */
export function CollectionHighlights({ collections, onOpen }: { collections: UserCollection[]; onOpen: (slug: string) => void }) {
  if (collections.length === 0) return null;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.highlights}>
      {collections.map((c) => (
        <Pressable
          key={c.id}
          style={styles.highlight}
          onPress={() => onOpen(c.slug)}
          accessibilityRole="button"
          accessibilityLabel={`${c.title}: ${strings.collections.playStory}`}
        >
          <View style={styles.ring}>
            <Cover collection={c} size={64} />
          </View>
          <Text variant="caption" numberOfLines={1} align="center" style={styles.highlightLabel}>
            {c.title}
          </Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}

/** Every collection as a row with a one-tap share button. */
export function CollectionsTab({ collections, own, ownerName }: { collections: UserCollection[]; own: boolean; ownerName: string }) {
  const router = useRouter();
  const { copied, share } = useShareCollection(ownerName);
  if (collections.length === 0) {
    return (
      <View style={styles.empty}>
        <Icon name="bookmark" size={22} color={colors.textMuted} />
        <Text tone="muted" align="center">
          {own ? strings.profile.emptyCollectionsOwn : strings.profile.emptyCollections}
        </Text>
      </View>
    );
  }
  return (
    <View style={styles.list}>
      {collections.map((c) => (
        <View key={c.id} style={styles.row}>
          <Pressable
            style={({ pressed }) => [styles.rowMain, pressed && styles.pressed]}
            onPress={() => router.push(collectionPath(c.slug) as never)}
            accessibilityRole="link"
          >
            <Cover collection={c} size={56} />
            <View style={styles.rowText}>
              <Text variant="bodyStrong" numberOfLines={1}>
                {c.title}
              </Text>
              <View style={styles.meta}>
                <Text variant="small" tone="muted">
                  {strings.profile.collectionPlaces(c.place_count)}
                </Text>
                {c.hidden ? <Badge label={strings.profile.hiddenCollection} tone="danger" /> : null}
              </View>
              {c.description ? (
                <Text variant="small" numberOfLines={2}>
                  {c.description}
                </Text>
              ) : null}
            </View>
          </Pressable>
          <Pressable
            onPress={() => void share(c)}
            style={({ pressed }) => [styles.share, pressed && styles.pressed]}
            accessibilityRole="button"
            accessibilityLabel={strings.profile.shareCollection(c.title)}
            hitSlop={6}
          >
            <Icon name={copied === c.id ? 'check' : 'share'} size={18} color={copied === c.id ? colors.success : colors.text} />
            <Text variant="caption" tone={copied === c.id ? 'success' : 'muted'}>
              {copied === c.id ? strings.profile.linkCopied : strings.common.share}
            </Text>
          </Pressable>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  highlights: {
    gap: spacing.lg,
    paddingVertical: spacing.xs,
  },
  highlight: {
    width: 76,
    alignItems: 'center',
    gap: spacing.xs,
  },
  ring: {
    padding: 3,
    borderRadius: 40,
    borderWidth: 2,
    borderColor: colors.sunny,
  },
  highlightLabel: {
    width: 76,
  },
  cover: {
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accentSoft,
  },
  list: {
    gap: spacing.xs,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  rowMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
    minWidth: 0,
  },
  rowText: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  meta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  share: {
    alignItems: 'center',
    gap: 2,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: radius.md,
    minWidth: 64,
  },
  pressed: {
    backgroundColor: colors.bgMuted,
  },
  empty: {
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.xl,
  },
});
