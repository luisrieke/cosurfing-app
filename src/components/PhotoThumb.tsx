import { Image } from 'expo-image';
import { StyleSheet } from 'react-native';

import { useSlowConnection } from '@/hooks/useSlowConnection';

/** A 24px public preview, blurred, under the signed full photo; the full photo is skipped on a slow connection. */
export function PhotoThumb({ previewUrl, fullUrl, recyclingKey }: { previewUrl: string | null; fullUrl: string | null; recyclingKey?: string }) {
  const slow = useSlowConnection();
  const full = slow ? null : fullUrl;
  return (
    <>
      {previewUrl ? (
        <Image source={{ uri: previewUrl }} style={StyleSheet.absoluteFill} contentFit="cover" blurRadius={6} accessibilityIgnoresInvertColors />
      ) : null}
      {full ? (
        <Image
          source={{ uri: full }}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          transition={200}
          loading="lazy"
          priority="low"
          recyclingKey={recyclingKey}
          accessibilityIgnoresInvertColors
        />
      ) : null}
    </>
  );
}
