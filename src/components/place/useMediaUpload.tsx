import { type ComponentRef, type ReactNode, useEffect, useRef, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';

import { Icon, Notice, ProgressBar, Text } from '@/components/ui';
import { MAX_VIDEO_BYTES, mediaFromFiles, type PickedMedia, pickMedia, uploadPlaceMedia } from '@/lib/photoUpload';
import { strings } from '@/lib/strings';
import { colors, radius, spacing } from '@/lib/theme';

export const MAX_VIDEO_MB = Math.round(MAX_VIDEO_BYTES / (1024 * 1024));

interface Options {
  placeId: string;
  userId: string | null;
  /** Most files per round. */
  limit: number;
  /** Lets people pick videos too (owners, organizers, admins). */
  videos: boolean;
  /** Called once a round put at least one file up, so the page can refetch its gallery. */
  onUploaded?: () => void | Promise<void>;
}

/**
 * Pick (or, on web, drop) many photos and videos and upload them a few at a time with one
 * progress bar. Shared by "Add photos" on place pages and the owner dashboard.
 */
export function useMediaUpload({ placeId, userId, limit, videos, onUploaded }: Options) {
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notes, setNotes] = useState<{ skipped: number; rejected: string[]; failed: string[] }>({ skipped: 0, rejected: [], failed: [] });
  const [sent, setSent] = useState(0);

  const run = async (picked: PickedMedia | Promise<PickedMedia>) => {
    if (!userId || busy) return;
    setError(null);
    setSent(0);
    setNotes({ skipped: 0, rejected: [], failed: [] });
    try {
      const { items, skipped, rejected } = await picked;
      setNotes({ skipped, rejected, failed: [] });
      if (items.length === 0) return;
      setBusy(true);
      const result = await uploadPlaceMedia(placeId, items, { userId, rightsAcceptedAt: new Date().toISOString() }, (done, total) =>
        setProgress({ done, total }),
      );
      setSent(result.done);
      setNotes({ skipped, rejected, failed: result.failed.map((f) => f.name) });
      // A file the server refused for a reason that applies to all (e.g. the review cap) is worth showing in full.
      if (result.done === 0 && result.failed[0]) setError(result.failed[0].message);
      if (result.done > 0) await onUploaded?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : strings.common.somethingWentWrong);
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  return {
    busy,
    sent,
    choose: () => run(pickMedia(limit, videos)),
    drop: (files: File[]) => run(mediaFromFiles(files, limit, videos)),
    reset: () => {
      setSent(0);
      setError(null);
      setNotes({ skipped: 0, rejected: [], failed: [] });
    },
    status: (
      <>
        {error ? <Notice tone="danger" body={error} /> : null}
        {notes.skipped > 0 ? <Notice tone="warning" body={strings.photos.skipped(limit, notes.skipped)} /> : null}
        {notes.rejected.length > 0 ? <Notice tone="warning" body={strings.photos.rejected(notes.rejected, MAX_VIDEO_MB)} /> : null}
        {notes.failed.length > 0 && sent > 0 ? <Notice tone="warning" body={strings.photos.failed(notes.failed)} /> : null}
        {progress ? (
          <View style={styles.progress}>
            <ProgressBar
              value={progress.total ? progress.done / progress.total : 0}
              label={strings.photos.uploadingMedia(Math.min(progress.done + (progress.done < progress.total ? 1 : 0), progress.total), progress.total)}
            />
            <Text variant="caption" tone="muted">
              {videos ? strings.photos.keepOpenMedia : strings.photos.keepOpen}
            </Text>
          </View>
        ) : null}
      </>
    ),
  };
}

/** Web only: a dashed area that takes files dragged from the desktop or a folder. Renders `children` alone elsewhere. */
export function MediaDropZone({ onFiles, videos, disabled, children }: { onFiles: (files: File[]) => void; videos: boolean; disabled?: boolean; children?: ReactNode }) {
  const ref = useRef<ComponentRef<typeof View>>(null);
  const [over, setOver] = useState(false);

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const el = ref.current as unknown as HTMLElement | null;
    if (!el) return;
    const onDragOver = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes('Files')) return;
      e.preventDefault();
      setOver(true);
    };
    const onDragLeave = () => setOver(false);
    const onDrop = (e: DragEvent) => {
      e.preventDefault();
      setOver(false);
      const files = Array.from(e.dataTransfer?.files ?? []);
      if (files.length > 0 && !disabled) onFiles(files);
    };
    el.addEventListener('dragover', onDragOver);
    el.addEventListener('dragleave', onDragLeave);
    el.addEventListener('drop', onDrop);
    return () => {
      el.removeEventListener('dragover', onDragOver);
      el.removeEventListener('dragleave', onDragLeave);
      el.removeEventListener('drop', onDrop);
    };
  }, [onFiles, disabled]);

  if (Platform.OS !== 'web') return <>{children}</>;
  return (
    <View ref={ref} style={[styles.zone, over && styles.zoneOver]}>
      {children}
      <View style={styles.zoneHint} pointerEvents="none">
        <Icon name="upload" size={16} color={over ? colors.accent : colors.textFaint} />
        <Text variant="small" tone={over ? 'accent' : 'faint'}>
          {videos ? strings.photos.dropHere : strings.photos.dropHerePhotos}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  progress: {
    gap: spacing.xs,
  },
  zone: {
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: colors.border,
  },
  zoneOver: {
    borderColor: colors.accent,
    backgroundColor: colors.accentSoft,
  },
  zoneHint: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
});
