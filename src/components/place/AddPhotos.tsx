import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { MAX_VIDEO_MB, MediaDropZone, useMediaUpload } from '@/components/place/useMediaUpload';
import { Button, Notice, Text } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { MAX_PLACE_MEDIA_PER_UPLOAD } from '@/lib/photoUpload';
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
 * "Add photos & videos" for signed-in users: whole shoots at once, videos included. Members' uploads
 * wait for review; the place's owners, local guides and admins go live right away.
 * Usage rights are covered by the Terms accepted at sign-up.
 */
export function AddPhotos({ placeId, userId, onSignIn, onUploaded }: AddPhotosProps) {
  const { isAdmin, isLocalGuide, ownedPlaceIds } = useAuth();
  const goesLive = isAdmin || isLocalGuide || ownedPlaceIds.has(placeId);
  const limit = MAX_PLACE_MEDIA_PER_UPLOAD;
  const [open, setOpen] = useState(false);
  const upload = useMediaUpload({ placeId, userId, limit, videos: true, onUploaded });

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
        <Button title={strings.photos.add} icon="camera" variant="secondary" size="sm" onPress={start} style={styles.selfStart} />
      </View>
    );
  }

  return (
    <View style={styles.panel}>
      <Text variant="bodyStrong">{strings.photos.title}</Text>
      <Text variant="small" tone="muted">
        {strings.photos.rules} {strings.photos.mediaRules(limit, MAX_VIDEO_MB)}
        {goesLive ? '' : ` ${strings.photos.reviewNote}`}
      </Text>
      {upload.sent > 0 ? (
        <Notice tone="success" body={goesLive ? strings.photos.thanksMedia(upload.sent) : strings.photos.thanksMediaReview(upload.sent)} />
      ) : null}
      {upload.status}
      <MediaDropZone onFiles={upload.drop} videos disabled={upload.busy}>
        <View style={styles.actions}>
          <Button
            title={strings.photos.choose}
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
