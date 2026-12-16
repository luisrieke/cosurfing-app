import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button, Notice, ProgressBar, Text } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { MAX_PLACE_PHOTOS_PER_UPLOAD, pickImages, uploadPlacePhoto } from '@/lib/photoUpload';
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

interface Progress {
  label: string;
  value: number;
}

/**
 * "Add photos" for signed-in users: pick, upload as pending (admins and local guides go live right away).
 * Usage rights are covered by the Terms accepted at sign-up.
 */
export function AddPhotos({ placeId, userId, onSignIn, onUploaded }: AddPhotosProps) {
  const { isAdmin, isLocalGuide } = useAuth();
  const goesLive = isAdmin || isLocalGuide;
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(0);
  const [skipped, setSkipped] = useState(0);

  const start = () => {
    if (!userId) {
      onSignIn();
      return;
    }
    setOpen(true);
    setSent(0);
    setSkipped(0);
    setError(null);
  };

  const upload = async () => {
    if (!userId) return;
    setError(null);
    setSkipped(0);
    // On web, reading and converting the picked files is the first half of the bar; native pickers return them ready.
    let prepares = false;
    try {
      const { uris, skipped: left } = await pickImages(
        MAX_PLACE_PHOTOS_PER_UPLOAD,
        (count) => {
          setBusy(true);
          setProgress({ label: strings.photos.preparing(1, count), value: 0 });
        },
        (done, total) => {
          prepares = true;
          setProgress({ label: strings.photos.preparing(Math.min(done + 1, total), total), value: (done / total) * 0.5 });
        },
      );
      if (uris.length === 0) return;
      setSkipped(left);
      const base = prepares ? 0.5 : 0;
      const rightsAcceptedAt = new Date().toISOString();
      let done = 0;
      try {
        for (const uri of uris) {
          setProgress({ label: strings.photos.uploading(done + 1, uris.length), value: base + (done / uris.length) * (1 - base) });
          await uploadPlacePhoto(placeId, uri, 1000 + done, { userId, rightsAcceptedAt });
          done += 1;
        }
        setProgress({ label: strings.photos.uploading(done, uris.length), value: 1 });
      } finally {
        // Also covers a partial upload: whatever went through should show up right away.
        if (done > 0) onUploaded?.();
      }
      setSent(done);
      setOpen(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : strings.common.somethingWentWrong);
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  if (!open) {
    return (
      <View style={styles.wrap}>
        {sent > 0 ? <Notice tone="success" body={goesLive ? strings.photos.thanksLive(sent) : strings.photos.thanks(sent)} /> : null}
        {skipped > 0 ? <Notice tone="warning" body={strings.photos.skipped(MAX_PLACE_PHOTOS_PER_UPLOAD, skipped)} /> : null}
        <Button title={strings.photos.add} icon="camera" variant="secondary" size="sm" onPress={start} style={styles.selfStart} />
      </View>
    );
  }

  return (
    <View style={styles.panel}>
      <Text variant="bodyStrong">{strings.photos.title}</Text>
      <Text variant="small" tone="muted">
        {strings.photos.rules} {strings.photos.perUpload(MAX_PLACE_PHOTOS_PER_UPLOAD)}
        {goesLive ? '' : ` ${strings.photos.reviewNote}`}
      </Text>
      {error ? <Notice tone="danger" body={error} /> : null}
      {skipped > 0 ? <Notice tone="warning" body={strings.photos.skipped(MAX_PLACE_PHOTOS_PER_UPLOAD, skipped)} /> : null}
      {progress ? (
        <View style={styles.progress}>
          <ProgressBar value={progress.value} label={progress.label} />
          <Text variant="caption" tone="muted">
            {strings.photos.keepOpen}
          </Text>
        </View>
      ) : null}
      <View style={styles.actions}>
        <Button title={strings.photos.choose} icon="image" loading={busy} disabled={busy} onPress={upload} />
        <Button title={strings.common.cancel} variant="ghost" onPress={() => setOpen(false)} disabled={busy} />
      </View>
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
  progress: {
    gap: spacing.xs,
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
});
