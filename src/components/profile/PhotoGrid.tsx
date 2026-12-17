import { Image } from 'expo-image';
import { Pressable, StyleSheet, View } from 'react-native';

import { Icon, Text } from '@/components/ui';
import { compactCount } from '@/lib/social';
import { previewUrl } from '@/lib/storage';
import { strings } from '@/lib/strings';
import { colors } from '@/lib/theme';
import type { ProfilePhotoRow } from '@/lib/types';

/** Three square photos per row, edge to edge, like a profile grid. */
export function PhotoGrid({
  photos,
  fullUrls,
  likes,
  own,
  onOpen,
}: {
  photos: ProfilePhotoRow[];
  fullUrls: Map<string, string> | undefined;
  likes: Record<string, { liked: boolean; count: number }>;
  own: boolean;
  onOpen: (index: number) => void;
}) {
  return (
    <View style={styles.grid}>
      {photos.map((p, i) => {
        const full = fullUrls?.get(p.full_path) ?? null;
        const count = likes[p.id]?.count ?? p.like_count;
        return (
          <Pressable
            key={p.id}
            style={styles.cell}
            onPress={() => onOpen(i)}
            accessibilityRole="imagebutton"
            accessibilityLabel={strings.profile.photoOf(p.place_name)}
          >
            {({ pressed }) => (
              <View style={[styles.tile, pressed && styles.pressed]}>
                <Image source={{ uri: previewUrl(p.preview_path) }} style={StyleSheet.absoluteFill} contentFit="cover" blurRadius={8} />
                {full ? (
                  <Image
                    source={{ uri: full }}
                    style={StyleSheet.absoluteFill}
                    contentFit="cover"
                    transition={200}
                    loading="lazy"
                    recyclingKey={p.id}
                  />
                ) : null}
                {count > 0 ? (
                  <View style={styles.likes}>
                    <Icon name="heart" size={12} color="#fff" />
                    <Text variant="caption" style={styles.likesText}>
                      {compactCount(count)}
                    </Text>
                  </View>
                ) : null}
                {own && p.status === 'pending' ? (
                  <View style={styles.pending}>
                    <Text variant="caption" style={styles.likesText}>
                      {strings.account.underReview}
                    </Text>
                  </View>
                ) : null}
              </View>
            )}
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginHorizontal: -1,
  },
  cell: {
    width: '33.3333%',
    padding: 1,
  },
  tile: {
    width: '100%',
    aspectRatio: 1,
    overflow: 'hidden',
    backgroundColor: colors.bgMuted,
  },
  pressed: {
    opacity: 0.85,
  },
  likes: {
    position: 'absolute',
    left: 6,
    bottom: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 999,
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  likesText: {
    color: '#fff',
  },
  pending: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    paddingVertical: 2,
    alignItems: 'center',
    backgroundColor: 'rgba(201,134,18,0.85)',
  },
});
