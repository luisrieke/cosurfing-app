import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { MAX_VIDEO_MB, MediaDropZone, useMediaUpload } from '@/components/place/useMediaUpload';
import { Button, Notice, Text } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { MAX_OWNER_MEDIA_PER_UPLOAD, MAX_PLACE_PHOTOS_PER_UPLOAD } from '@/lib/photoUpload';
import { strings } from '@/lib/strings';
import { colors, radius, spacing } from '@/lib/theme';

interface AddPhotosProps {
  placeId: string;
  userId: string | null;
  /** Called instead of the upload flow when nobody is signed in. */
  onSignIn: () => void;
  /** Called after at least one photo was uploaded, so the page can refetch its gallery. */
  onUploaded?: () => void;
}

/**
 * "Add photos" for signed-in users: pick, upload as pending (admins and local guides go live right away).
 * The place's owners (organizers, venues) and admins can add whole shoots, videos included.
 * Usage rights are covered by the Terms accepted at sign-up.
 */
export function AddPhotos({ placeId, userId, onSignIn, onUploaded }: AddPhotosProps) {
  const { isAdmin, isLocalGuide, ownedPlaceIds } = useAuth();
  const isOwner = isAdmin || ownedPlaceIds.has(placeId);
  const goesLive = isOwner || isLocalGuide;
  const limit = isOwner ? MAX_OWNER_MEDIA_PER_UPLOAD : MAX_PLACE_PHOTOS_PER_UPLOAD;
  const [open, setOpen] = useState(false);
  const upload = useMediaUpload({ placeId, userId, limit, videos: isOwner, onUploaded });

  const start = () => {
    if (!userId) {
      onSignIn();
      return;
    }
    upload.reset();
    setOpen(true);
  };

  if (!open) {
    return (
      <View style={styles.wrap}>
        <Button title={isOwner ? strings.photos.addMedia : strings.photos.add} icon="camera" variant="secondary" size="sm" onPress={start} style={styles.selfStart} />
      </View>
    );
  }

  return (
    <View style={styles.panel}>
      <Text variant="bodyStrong">{isOwner ? strings.photos.titleMedia : strings.photos.title}</Text>
      <Text variant="small" tone="muted">
        {isOwner ? strings.photos.mediaRules(limit, MAX_VIDEO_MB) : `${strings.photos.rules} ${strings.photos.perUpload(limit)}`}
        {goesLive ? '' : ` ${strings.photos.reviewNote}`}
      </Text>
      {upload.sent > 0 ? (
        <Notice tone="success" body={isOwner ? strings.photos.thanksMedia(upload.sent) : goesLive ? strings.photos.thanksLive(upload.sent) : strings.photos.thanks(upload.sent)} />
      ) : null}
      {upload.status}
      <MediaDropZone onFiles={upload.drop} videos={isOwner} disabled={upload.busy}>
        <View style={styles.actions}>
          <Button
            title={isOwner ? strings.photos.chooseMedia : strings.photos.choose}
            icon="image"
            loading={upload.busy}
            disabled={upload.busy}
            onPress={() => void upload.choose()}
          />
          <Button title={upload.sent > 0 ? strings.common.close : strings.common.cancel} variant="ghost" onPress={() => setOpen(false)} disabled={upload.busy} />
        </View>
      </MediaDropZone>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: spacing.sm,
  },
  selfStart: {
    alignSelf: 'flex-start',
  },
  panel: {
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bgSubtle,
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
});
